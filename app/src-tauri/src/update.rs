//! Puts new firmware on the deck without a way to break it.
//!
//! From firmware 0.6 on, the deck does the work: it receives the file, checks it, keeps the version it runs
//! now and tries the new one. If that crashes, freezes or cannot be reached, the deck goes back by itself.
//! Older firmware is replaced through the controller's own updater, which is part of the chip and cannot be
//! overwritten: whatever goes wrong, the deck can be put into it again and repaired.
use crate::device::{msg, Link};
use std::path::PathBuf;
use std::time::{Duration, Instant};

pub const UF2: &[u8] = include_bytes!("../firmware/deck.uf2");
pub const VERSION: &str = include_str!("../firmware/version.txt");
/// The V4 firmware (ESP32-S3): its program as it is, which the deck checks itself.
pub const V4_BIN: &[u8] = include_bytes!("../firmware/deck-v4.bin");
pub const V4_VERSION: &str = include_str!("../firmware/version-v4.txt");

pub fn newer(a: &str, b: &str) -> bool {
    let n = |s: &str| s.split('.').map(|x| x.trim().parse().unwrap_or(0)).collect::<Vec<u32>>();
    n(a) > n(b)
}

/// The program inside a UF2 file. Fails if anything about the file is wrong.
pub fn image(uf2: &[u8]) -> Result<Vec<u8>, String> {
    let damaged = || "The firmware file in this app is damaged. Install the app again".to_string();
    let word = |b: &[u8], i: usize| u32::from_le_bytes(b[i..i + 4].try_into().unwrap());
    if uf2.is_empty() || uf2.len() % 512 != 0 {
        return Err(damaged());
    }
    let count = uf2.len() / 512;
    let mut out = Vec::with_capacity(count * 256);
    for (i, b) in uf2.chunks(512).enumerate() {
        let good = word(b, 0) == 0x0A324655
            && word(b, 4) == 0x9E5D5157
            && word(b, 508) == 0x0AB16F30
            && word(b, 12) == 0x1000_0000 + i as u32 * 256
            && word(b, 16) == 256
            && word(b, 20) == i as u32
            && word(b, 24) == count as u32
            && word(b, 28) == 0xE48BFF56; // made for the RP2040
        if !good {
            return Err(damaged());
        }
        out.extend_from_slice(&b[32..288]);
    }
    Ok(out)
}

fn crc32(d: &[u8]) -> u32 {
    !d.iter().fold(!0u32, |c, b| (0..8).fold(c ^ *b as u32, |c, _| if c & 1 == 1 { c >> 1 ^ 0xEDB88320 } else { c >> 1 }))
}

/// The safe way. `Ok(false)`: the part of the firmware that does the copying is different, so this way is
/// not possible for this version. Nothing on the deck was changed then.
pub fn by_deck(link: &Link, uf2: &[u8], step: impl Fn(&str)) -> Result<bool, String> {
    send(link, &image(uf2)?, step)
}

/// A V4: its firmware goes into the program area that does not run.
pub fn v4_by_deck(link: &Link, step: impl Fn(&str)) -> Result<bool, String> {
    if V4_BIN.len() < 1024 || V4_BIN[0] != 0xE9 {
        return Err("the V4 firmware in this app is damaged".into());
    }
    send(link, V4_BIN, step)
}

fn send(link: &Link, img: &[u8], step: impl Fn(&str)) -> Result<bool, String> {
    let slow = Duration::from_secs(30);
    step("Sending the new firmware");
    let mut p = (img.len() as u32).to_le_bytes().to_vec();
    p.extend(crc32(img).to_le_bytes());
    link.request_for(msg::FW_BEGIN, &p, slow)?;
    for (i, part) in img.chunks(8192).enumerate() {
        step(&format!("Sending the new firmware, {}%", i * 8192 * 100 / img.len()));
        let mut p = ((i * 8192) as u32).to_le_bytes().to_vec();
        p.extend_from_slice(part);
        link.request_for(msg::FW_DATA, &p, slow)?;
    }
    step("Checking it");
    match link.request_for(msg::FW_END, &[], slow) {
        Ok(_) => {
            step("Starting the new version");
            Ok(true)
        }
        Err(e) if e.contains("bad argument") => Ok(false),
        Err(e) => Err(e),
    }
}

/// The controller's own updater shows up as a small USB drive.
pub fn updater_drives() -> Vec<PathBuf> {
    #[cfg(windows)]
    let all = (b'D'..=b'Z').map(|c| PathBuf::from(format!("{}:\\", c as char))).filter(|d| crate::system::is_removable(d));
    #[cfg(not(windows))]
    let all = {
        let user = std::env::var("USER").unwrap_or_default();
        let places = if cfg!(target_os = "macos") { vec!["/Volumes".to_string()] } else { vec![format!("/media/{user}"), format!("/run/media/{user}"), "/media".into()] };
        places.into_iter().flat_map(|p| std::fs::read_dir(p).into_iter().flatten().flatten().map(|e| e.path()))
    };
    all.filter(|d| std::fs::read_to_string(d.join("INFO_UF2.TXT")).is_ok_and(|t| t.contains("RPI-RP2"))).collect()
}

/// Copies the firmware to a controller that is in its updater. It only starts once it has all of it.
pub fn to_drive(drive: &std::path::Path) -> Result<(), String> {
    use std::io::Write;
    image(UF2)?;
    let err = |e: std::io::Error| format!("Could not write the firmware: {e}");
    let mut f = std::fs::File::create(drive.join("MACDECK.UF2")).map_err(err)?;
    f.write_all(UF2).map_err(err)?;
    let _ = f.sync_all(); // the deck restarts as soon as it has everything, which can cut this short
    Ok(())
}

/// Through the controller's updater. `back`: is the deck connected again?
pub fn by_drive(link: std::sync::Arc<Link>, step: impl Fn(&str), back: impl Fn() -> bool) -> Result<(), String> {
    image(UF2)?; // before the deck stops working
    let before = updater_drives(); // another board in that state is not ours to write to
    step("Restarting the deck");
    link.request(msg::REBOOT, &[1])?;
    drop(link); // while the old port is open, Windows may refuse to open it again
    let wait = |secs: u64| {
        let end = Instant::now() + Duration::from_secs(secs);
        while Instant::now() < end {
            std::thread::sleep(Duration::from_millis(500));
            if let Some(d) = updater_drives().into_iter().find(|d| !before.contains(d)) {
                return Some(d);
            }
        }
        None
    };
    let mut drive = wait(25).ok_or("The deck did not start its updater. Unplug it, plug it in again and try once more")?;
    for again in [true, false] {
        step("Copying the new firmware");
        let wrote = to_drive(&drive);
        step("Starting the deck");
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(40) {
            std::thread::sleep(Duration::from_millis(500));
            if back() {
                return Ok(());
            }
            if started.elapsed() > Duration::from_secs(12) && updater_drives().contains(&drive) {
                break; // still in its updater: the copy did not arrive whole
            }
        }
        match wait(1) {
            Some(d) if again => drive = d,
            _ => return Err(wrote.err().unwrap_or_else(|| "The deck did not come back. Press the small button on its controller twice quickly, and this app will offer to repair it".into())),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::device::{find_port, Caps, Event};
    use std::sync::{mpsc::channel, Arc};

    struct Ev;
    impl From<Event> for Ev {
        fn from(_: Event) -> Ev {
            Ev
        }
    }

    fn connect(secs: u64) -> Option<(Arc<Link>, String, Caps)> {
        let end = Instant::now() + Duration::from_secs(secs);
        while Instant::now() < end {
            if let Some(l) = find_port().and_then(|p| Link::open(&p).ok()) {
                let r = l.clone();
                std::thread::spawn(move || r.read_loop(&channel::<Ev>().0));
                if let (Ok(i), Some(c)) = (l.hello(), l.caps()) {
                    println!("   froze {} safe mode {}", i.froze, i.safe_mode);
                    return Some((l, i.firmware, c));
                }
            }
            std::thread::sleep(Duration::from_millis(500));
        }
        None
    }

    /// Puts the bundled firmware on a real deck through the controller's updater. Quit the app first.
    #[test]
    #[ignore]
    fn real_by_drive() {
        let (l, v, _) = connect(5).expect("no deck");
        println!("from {v}");
        let t = Instant::now();
        by_drive(l, |s| println!("{:5.1} {s}", t.elapsed().as_secs_f32()), || find_port().is_some()).unwrap();
        let (_, v, c) = connect(20).expect("it did not come back");
        println!("{:5.1} now {v} {c:?}", t.elapsed().as_secs_f32());
        assert_eq!(v, VERSION.trim());
    }

    /// Lets a real deck look for a network that does not exist: it must keep answering quickly. Ends with
    /// its Wi-Fi off. Not for a deck whose Wi-Fi is in use. Quit the app first.
    #[test]
    #[ignore]
    fn real_wifi_absent_network() {
        let (l, v, c) = connect(5).expect("no deck");
        assert_eq!(c.wifi, "off", "{v}");
        let name = b"macdeck-no-such-net";
        let mut p = vec![1];
        p.extend([7; 32]);
        p.push(name.len() as u8);
        p.extend(name);
        p.push(8);
        p.extend(b"password");
        l.request(msg::NET_SETUP, &p).unwrap();
        let (mut worst, mut n) = (Duration::ZERO, 0u32);
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(50) {
            let t = Instant::now();
            let i = l.hello().unwrap();
            assert!(!i.froze);
            if t.elapsed() > Duration::from_millis(100) {
                println!("{:5.1} answer took {} ms", start.elapsed().as_secs_f32(), t.elapsed().as_millis());
            }
            worst = worst.max(t.elapsed());
            n += 1;
            std::thread::sleep(Duration::from_millis(20));
        }
        println!("{n} answers, slowest {} ms, wifi {}", worst.as_millis(), l.caps().unwrap().wifi);
        l.request(msg::NET_SETUP, &[0]).unwrap();
        assert_eq!(l.caps().unwrap().wifi, "off");
    }

    /// Sends the UF2 file MACDECK_TEST_UF2 the safe way, and follows what becomes of it. Quit the app first.
    #[test]
    #[ignore]
    fn real_by_deck() {
        let uf2 = std::fs::read(std::env::var("MACDECK_TEST_UF2").unwrap()).unwrap();
        let (l, v, c) = connect(5).expect("no deck");
        println!("from {v}, trial {}", c.trial);
        let t = Instant::now();
        let last = std::cell::RefCell::new(String::new());
        assert!(by_deck(&l, &uf2, |s| {
            let s = s.split(',').next().unwrap().to_string();
            if *last.borrow() != s {
                println!("{:5.1} {s}", t.elapsed().as_secs_f32());
                *last.borrow_mut() = s;
            }
        }).unwrap());
        drop(l);
        std::thread::sleep(Duration::from_secs(1));
        while t.elapsed() < Duration::from_secs(240) {
            let Some((l, v, c)) = connect(60) else { panic!("gone") };
            println!("{:5.1} {v}: trial {}, rolled back {}", t.elapsed().as_secs_f32(), c.trial, c.rolled_back);
            while l.alive() {
                std::thread::sleep(Duration::from_secs(1));
                if let Some(c) = l.caps().filter(|c| !c.trial) {
                    println!("{:5.1} settled on {v}, rolled back {}", t.elapsed().as_secs_f32(), c.rolled_back);
                    return;
                }
            }
            println!("{:5.1} it went away", t.elapsed().as_secs_f32());
        }
        panic!("never settled");
    }

    #[test]
    fn versions() {
        assert!(newer("0.10.0", "0.9.3") && !newer("0.5.0", "0.5.0") && !newer("0.4.9", "0.5.0"));
    }

    #[test]
    fn bundled_firmware_is_whole() {
        let img = image(UF2).unwrap();
        assert!(img.len() > 100_000);
        // the version it claims to be is inside it
        assert!(img.windows(VERSION.trim().len()).any(|w| w == VERSION.trim().as_bytes()));
        assert_eq!(crc32(b"123456789"), 0xCBF43926);
        let mut broken = UF2.to_vec();
        broken[512] ^= 1;
        assert!(image(&broken).is_err());
        assert!(image(&UF2[..UF2.len() - 512]).is_err());
    }
}
