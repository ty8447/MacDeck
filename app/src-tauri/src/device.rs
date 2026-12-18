//! Link to the deck, over USB or Wi-Fi (wifi.rs): framing, CRC, request/ACK matching and hot-plug. See
//! MacDeck_Firmware/PROTOCOL.md. One thread finds the deck, then blocks in the OS serial read, so an
//! idle deck costs no CPU.
//!
//! The port is opened with `serial2`, not `serialport`: on Windows `serialport` handles one operation at
//! a time, so every write would wait for the pending read to time out.
use serialport::SerialPortType;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

pub const VID: u16 = 0x2341;
pub const PIDS: [u16; 2] = [0x005E, 0x005F];
/// V4: the ESP32-S3's own USB, as the Arduino core sets it up.
pub const V4_ID: (u16, u16) = (0x303A, 0x0002);

pub mod msg {
    pub const HELLO: u8 = 0x01;
    pub const BRIGHTNESS: u8 = 0x06;
    pub const SET_ACTION: u8 = 0x07;
    pub const SET_MODE: u8 = 0x08;
    pub const RUN_ACTION: u8 = 0x09;
    pub const SETTINGS: u8 = 0x0B;
    pub const SAVE_ICON: u8 = 0x0D;
    pub const SHOW_PAGE: u8 = 0x0E;
    pub const DELETE: u8 = 0x0F;
    pub const ANIM_BEGIN: u8 = 0x10;
    pub const ANIM_FRAME: u8 = 0x11;
    pub const ANIM_PLAY: u8 = 0x12;
    pub const SET_META: u8 = 0x13;
    pub const GET_META: u8 = 0x14;
    pub const IMAGE: u8 = 0x02;
    pub const REBOOT: u8 = 0x0C;
    pub const FILL: u8 = 0x05;
    pub const SET_LAYOUT: u8 = 0x15;
    pub const GET_CAPS: u8 = 0x17;
    pub const SET_STATES: u8 = 0x18;
    pub const FLASH: u8 = 0x19;
    pub const FW_BEGIN: u8 = 0x1A;
    pub const FW_DATA: u8 = 0x1B;
    pub const FW_END: u8 = 0x1C;
    pub const NET_SETUP: u8 = 0x1D;
    pub const PAGE_ACTIONS: u8 = 0x1E;
    pub const SET_BOARD: u8 = 0x1F;
    pub const BT_SETUP: u8 = 0x20;
    pub const SET_TIME: u8 = 0x21;
    pub const SET_CLOCKS: u8 = 0x22;
    pub const HOME_SETUP: u8 = 0x23;
    pub const CAPS: u8 = 0x84;
    pub const DIAL_PRESS: u8 = 0x92;
    pub const ACK: u8 = 0x80;
    pub const INFO: u8 = 0x81;
    pub const META: u8 = 0x82;
    pub const MIDI_IN: u8 = 0x93;
    pub const KEY: u8 = 0x90;
    pub const DIAL: u8 = 0x91;
}

const ACK_TEXT: [&str; 6] = ["ok", "bad checksum", "bad length", "bad argument", "storage full or failed", "unknown message"];

pub enum Event {
    Key { key: u8, down: bool },
    Dial { dial: u8, clicks: i8 },
    DialPress { dial: u8, down: bool },
    /// A program sent MIDI to the deck.
    Midi([u8; 3]),
    Lost,
}

#[derive(Clone, Debug, serde::Serialize)]
pub struct Info {
    pub firmware: String,
    /// Size of one key in pixels.
    pub tile: (u32, u32),
    pub grid: crate::config::Grid,
    pub storage_total: u32,
    pub storage_used: u32,
    pub froze: bool,
    pub safe_mode: bool,
}

/// What this deck is. Newer boards describe themselves here, so one app serves them all.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub struct Caps {
    pub model: String,
    /// The controller's own serial number.
    pub id: String,
    pub dials: u8,
    /// "yes", "no", or "optional": it depends on the encoders that were fitted, so the guide asks.
    pub dial_buttons: String,
    /// Ways to connect: "usb", "wifi".
    pub links: Vec<String>,
    /// "off", "joining" or "joined".
    pub wifi: String,
    pub address: String,
    /// Firmware 0.6: the deck updates itself and goes back if the new version fails.
    pub safe_update: bool,
    /// It just did go back.
    pub rolled_back: bool,
    /// New firmware that still has to prove itself.
    pub trial: bool,
    pub battery: bool,
    /// Firmware 0.5: keys have a second look, and can flash.
    pub states: bool,
    /// The deck is a MIDI device too.
    pub midi: bool,
    /// Firmware 0.10: every page has its own actions, and keys can change pages without the app.
    pub page_actions: bool,
    /// Firmware 0.11: how many functions of a dial the deck switches by itself, and it runs timers and stopwatches. 0 before.
    pub dial_modes: u8,
    /// V3 firmware 0.12 and V4 firmware 0.14: it knows the unlock key and dims the keys that need it.
    pub unlock: bool,
    /// "rp2040" (V3) or "esp32s3" (V4), which takes another firmware file.
    pub chip: String,
    /// A V4 that does not know its board yet: it needs the layout.json of the board maker.
    pub needs_board: bool,
    /// V4: "off", "on" or "paired".
    pub bluetooth: String,
    /// Percent, or -1.
    pub battery_level: i32,
    pub charging: bool,
    /// V4: "chip" when it has a clock chip, "memory" when it keeps the time only while it runs. Empty before.
    pub clock: String,
    pub time_known: bool,
    /// V4: Home Assistant, "off", "connecting" or "connected". Empty before.
    pub home: String,
    /// V4: "chip" or "flash", where the pictures are.
    pub storage: String,
    /// V4: the optional blocks that it found.
    pub blocks: Blocks,
    /// V4 with the temperature sensor: degrees Celsius and percent humidity.
    pub room: Option<(f32, f32)>,
    /// x0, y0, span x, span y, key width, key height. See Layout in the firmware's Config.h.
    pub layout: [i16; 6],
}

#[derive(Clone, Debug, Default, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub struct Blocks {
    pub battery: bool,
    pub sensor: bool,
    pub climate: bool,
    pub buzz: bool,
}

/// Firmware before 0.4 cannot describe itself.
impl Default for Caps {
    fn default() -> Self {
        Caps { model: "Mac Deck".into(), id: "unknown".into(), dials: 2, dial_buttons: "no".into(), links: vec!["usb".into()], wifi: "off".into(), address: String::new(), safe_update: false, rolled_back: false, trial: false, battery: false, states: false, midi: false, page_actions: false, dial_modes: 0, unlock: false, chip: "rp2040".into(), needs_board: false, bluetooth: "off".into(), battery_level: -1, charging: false, clock: String::new(), time_known: false, home: String::new(), storage: String::new(), blocks: Blocks::default(), room: None, layout: [0; 6] }
    }
}

type Reply = Result<Vec<(u8, Vec<u8>)>, String>;

/// The wire. `sim` builds can talk to tools/sim_deck.py over TCP instead of a real deck.
enum Wire {
    Serial(serial2::SerialPort),
    Wifi(crate::wifi::Secure),
    #[cfg(feature = "sim")]
    Tcp(std::net::TcpStream),
}

impl Wire {
    fn open(name: &str) -> std::io::Result<Wire> {
        #[cfg(feature = "sim")]
        if let Some(addr) = name.strip_prefix("tcp:") {
            return std::net::TcpStream::connect(addr).map(Wire::Tcp);
        }
        let mut p = serial2::SerialPort::open(name, 115200)?;
        p.set_read_timeout(Duration::from_secs(30))?;
        p.set_write_timeout(Duration::from_secs(5))?;
        p.set_dtr(true)?; // tells the deck an app is listening
        Ok(Wire::Serial(p))
    }

    fn read(&self, buf: &mut [u8]) -> std::io::Result<usize> {
        match self {
            Wire::Serial(p) => p.read(buf),
            Wire::Wifi(s) => s.read(buf),
            #[cfg(feature = "sim")]
            Wire::Tcp(t) => match std::io::Read::read(&mut &*t, buf)? {
                0 => Err(std::io::ErrorKind::BrokenPipe.into()),
                n => Ok(n),
            },
        }
    }

    fn write_all(&self, buf: &[u8]) -> std::io::Result<()> {
        match self {
            Wire::Serial(p) => p.write_all(buf),
            Wire::Wifi(s) => s.write_all(buf),
            #[cfg(feature = "sim")]
            Wire::Tcp(t) => std::io::Write::write_all(&mut &*t, buf),
        }
    }
}

pub struct Link {
    wire: Wire,
    write_lock: Mutex<()>,
    pending: Mutex<HashMap<u8, (Sender<Reply>, Vec<(u8, Vec<u8>)>)>>,
    seq: AtomicU8,
    alive: AtomicBool,
    pub port_name: String,
    pub wireless: bool,
    /// Bluetooth: too slow to store pictures, so they are left for the cable or Wi-Fi.
    pub slow: bool,
}

pub fn crc16(data: &[u8], mut crc: u16) -> u16 {
    for &b in data {
        crc ^= (b as u16) << 8;
        for _ in 0..8 {
            crc = if crc & 0x8000 != 0 { (crc << 1) ^ 0x1021 } else { crc << 1 };
        }
    }
    crc
}

/// Every deck that is plugged in: its port, and the serial number of its controller, which is also its id.
pub fn find_ports() -> Vec<(String, Option<String>)> {
    #[cfg(feature = "sim")]
    if let Ok(addrs) = std::env::var("MACDECK_SIM") {
        // the first simulated cable is plugged in while this file exists
        let out = std::env::var("MACDECK_SIM_CABLE").is_ok_and(|f| !std::path::Path::new(&f).exists());
        return addrs.split(',').skip(out as usize).map(|a| (format!("tcp:{a}"), None)).collect();
    }
    let all = serialport::available_ports().unwrap_or_default().into_iter().filter_map(|p| match p.port_type {
        // macOS lists every port twice; "cu" is the one for programs
        SerialPortType::UsbPort(u) if (u.vid == VID && PIDS.contains(&u.pid) || (u.vid, u.pid) == V4_ID) && !p.port_name.contains("/tty.") => Some((p.port_name, u.serial_number)),
        _ => None,
    });
    all.collect()
}

#[cfg(test)]
pub fn find_port() -> Option<String> {
    find_ports().into_iter().next().map(|p| p.0)
}

/// Where a deck's events go.
pub trait Sink {
    fn event(&self, e: Event);
}

impl<T: From<Event>> Sink for Sender<T> {
    fn event(&self, e: Event) {
        let _ = self.send(e.into());
    }
}

impl Link {
    pub fn open(name: &str) -> Result<Arc<Link>, String> {
        Ok(Self::over(Wire::open(name).map_err(|e| e.to_string())?, name.to_string(), false))
    }

    pub fn wireless(s: crate::wifi::Secure, address: &str) -> Arc<Link> {
        Self::over(Wire::Wifi(s), address.to_string(), false)
    }

    /// The same encrypted session as Wi-Fi, over Bluetooth.
    pub fn bluetooth(s: crate::wifi::Secure, id: &str) -> Arc<Link> {
        Self::over(Wire::Wifi(s), format!("ble:{id}"), true)
    }

    fn over(wire: Wire, port_name: String, slow: bool) -> Arc<Link> {
        Arc::new(Link {
            wireless: matches!(wire, Wire::Wifi(_)),
            slow,
            wire,
            write_lock: Mutex::new(()),
            pending: Mutex::new(HashMap::new()),
            seq: AtomicU8::new(0),
            alive: AtomicBool::new(true),
            port_name,
        })
    }

    /// Ends a wireless connection; a cable is pulled out instead.
    pub fn close(&self) {
        if let Wire::Wifi(s) = &self.wire {
            s.close();
        }
    }

    pub fn alive(&self) -> bool {
        self.alive.load(Ordering::Relaxed)
    }

    /// Reads until the deck goes away. Key and dial events, and finally `Lost`, are sent on `events`.
    pub fn read_loop(&self, events: &impl Sink) {
        // A stream parser that keeps partial frames between reads: never drop a frame that has started.
        let mut buf: Vec<u8> = Vec::with_capacity(4096);
        let mut chunk = [0u8; 4096];
        loop {
            match self.wire.read(&mut chunk) {
                Ok(0) => {}
                Ok(n) => buf.extend_from_slice(&chunk[..n]),
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => continue,
                Err(_) => break,
            }
            loop {
                let Some(start) = buf.windows(2).position(|w| w == b"MD") else {
                    let keep = if buf.last() == Some(&b'M') { 1 } else { 0 };
                    buf.drain(..buf.len() - keep);
                    break;
                };
                buf.drain(..start);
                if buf.len() < 8 {
                    break;
                }
                let len = u32::from_le_bytes([buf[4], buf[5], buf[6], buf[7]]) as usize;
                if len > 65536 {
                    buf.drain(..2); // not a real frame: resync
                    continue;
                }
                if buf.len() < 8 + len + 2 {
                    break;
                }
                let crc = u16::from_le_bytes([buf[8 + len], buf[9 + len]]);
                if crc16(&buf[2..8 + len], 0xFFFF) != crc {
                    buf.drain(..2);
                    continue;
                }
                let (t, seq) = (buf[2], buf[3]);
                let payload = buf[8..8 + len].to_vec();
                buf.drain(..8 + len + 2);
                self.dispatch(t, seq, payload, events);
            }
        }
        self.alive.store(false, Ordering::Relaxed);
        for (_, (tx, _)) in self.pending.lock().unwrap().drain() {
            let _ = tx.send(Err("deck disconnected".into()));
        }
        events.event(Event::Lost);
    }

    fn dispatch(&self, t: u8, seq: u8, p: Vec<u8>, events: &impl Sink) {
        match t {
            msg::KEY if p.len() == 2 => {
                events.event(Event::Key { key: p[0], down: p[1] != 0 });
            }
            msg::DIAL if p.len() == 2 => {
                events.event(Event::Dial { dial: p[0], clicks: p[1] as i8 });
            }
            msg::DIAL_PRESS if p.len() == 2 => {
                events.event(Event::DialPress { dial: p[0], down: p[1] != 0 });
            }
            msg::MIDI_IN if p.len() == 3 => events.event(Event::Midi([p[0], p[1], p[2]])),
            msg::ACK if p.len() == 2 => {
                if let Some((tx, extra)) = self.pending.lock().unwrap().remove(&seq) {
                    let r = if p[1] == 0 {
                        Ok(extra)
                    } else {
                        Err(format!("deck refused message 0x{:02X}: {}", p[0], ACK_TEXT.get(p[1] as usize).unwrap_or(&"error")))
                    };
                    let _ = tx.send(r);
                }
            }
            _ => {
                if let Some((_, extra)) = self.pending.lock().unwrap().get_mut(&seq) {
                    extra.push((t, p));
                }
            }
        }
    }

    /// Sends one message and waits for its ACK. Replies sent before the ACK (INFO, META) are returned.
    pub fn request(&self, t: u8, payload: &[u8]) -> Result<Vec<(u8, Vec<u8>)>, String> {
        self.request_for(t, payload, Duration::from_secs(8))
    }

    pub fn request_for(&self, t: u8, payload: &[u8], wait: Duration) -> Result<Vec<(u8, Vec<u8>)>, String> {
        if !self.alive() {
            return Err("deck disconnected".into());
        }
        // seq 0 is what the deck uses for key and dial events, so requests skip it
        let mut seq = self.seq.fetch_add(1, Ordering::Relaxed).wrapping_add(1);
        if seq == 0 {
            seq = self.seq.fetch_add(1, Ordering::Relaxed).wrapping_add(1);
        }
        let (tx, rx) = channel();
        self.pending.lock().unwrap().insert(seq, (tx, Vec::new()));
        let mut frame = Vec::with_capacity(payload.len() + 10);
        frame.extend_from_slice(b"MD");
        frame.push(t);
        frame.push(seq);
        frame.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        frame.extend_from_slice(payload);
        let crc = crc16(&frame[2..], 0xFFFF);
        frame.extend_from_slice(&crc.to_le_bytes());
        {
            let _one_at_a_time = self.write_lock.lock().unwrap();
            if let Err(e) = self.wire.write_all(&frame) {
                self.pending.lock().unwrap().remove(&seq);
                return Err(e.to_string());
            }
        }
        match rx.recv_timeout(wait) {
            Ok(r) => r,
            Err(_) => {
                self.pending.lock().unwrap().remove(&seq);
                Err(format!("deck did not answer message 0x{:02X}", t))
            }
        }
    }

    pub fn hello(&self) -> Result<Info, String> {
        let extra = self.request(msg::HELLO, &[])?;
        let (_, p) = extra.into_iter().find(|(t, _)| *t == msg::INFO).ok_or("no INFO reply")?;
        if p.len() < 22 {
            return Err("firmware too old: update the deck to 0.2 or later".into());
        }
        let tile = (u16::from_le_bytes([p[4], p[5]]) as u32, u16::from_le_bytes([p[6], p[7]]) as u32);
        if !(16..=480).contains(&tile.0) || !(16..=480).contains(&tile.1) {
            return Err(format!("the deck reports a key size of {}x{}", tile.0, tile.1));
        }
        let grid = crate::config::Grid { cols: p[1], rows: p[2], dials: p[3] };
        if !grid.possible() {
            return Err(format!("this app cannot use a deck with {} x {} keys and {} dials", p[1], p[2], p[3]));
        }
        Ok(Info {
            tile,
            grid,
            storage_total: u32::from_le_bytes([p[8], p[9], p[10], p[11]]),
            storage_used: u32::from_le_bytes([p[12], p[13], p[14], p[15]]),
            froze: p[17] != 0,
            safe_mode: p[20] != 0,
            firmware: String::from_utf8_lossy(&p[22..]).into_owned(),
        })
    }

    /// None if the firmware is too old to say.
    pub fn caps(&self) -> Option<Caps> {
        let extra = self.request(msg::GET_CAPS, &[]).ok()?;
        serde_json::from_slice(&extra.into_iter().find(|(t, _)| *t == msg::CAPS)?.1).ok()
    }

    pub fn get_meta(&self) -> Result<Vec<u8>, String> {
        let extra = self.request(msg::GET_META, &[])?;
        Ok(extra.into_iter().find(|(t, _)| *t == msg::META).map(|(_, p)| p).unwrap_or_default())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn v4_describes_itself() {
        // as the V4 firmware writes it, for a deck that has its board file and one that does not
        let full = r#"{"model":"Mac Deck V4","chip":"esp32s3","id":"3485180A1B2C","cols":5,"rows":3,"dials":4,"dial_buttons":"optional","links":["usb","wifi","bluetooth"],"wifi":"off","address":"","bluetooth":"paired","via":"usb","safe_update":true,"rolled_back":false,"trial":false,"battery":true,"battery_level":81,"charging":false,"states":true,"page_actions":true,"dial_modes":4,"midi":true,"needs_board":false,"clock":"chip","time_known":true,"home":"off","storage":"flash","blocks":{"battery":false,"sensor":true,"climate":true,"buzz":true},"room":[21.5,40],"screen":[800,480],"layout":[96,92,609,296,100,100],"panels":[[10,20,30,40]]}"#;
        let c: Caps = serde_json::from_str(full).unwrap();
        assert_eq!((c.chip.as_str(), c.needs_board, c.battery_level, c.dial_modes, c.layout[4]), ("esp32s3", false, 81, 4, 100));
        let new = r#"{"model":"Mac Deck V4","chip":"esp32s3","id":"3485180A1B2C","cols":0,"rows":0,"dials":0,"dial_buttons":"optional","links":["usb","wifi","bluetooth"],"wifi":"off","address":"","bluetooth":"on","via":"usb","safe_update":true,"rolled_back":false,"trial":false,"battery":false,"battery_level":-1,"charging":false,"states":true,"page_actions":true,"dial_modes":4,"midi":true,"needs_board":true,"room":null,"screen":[0,0],"layout":[100,100,0,0,100,100],"panels":[]}"#;
        assert_eq!((c.storage.as_str(), c.blocks.buzz, c.blocks.battery, c.room), ("flash", true, false, Some((21.5, 40.0))));
        assert!(serde_json::from_str::<Caps>(new).unwrap().needs_board);
        assert_eq!(Caps::default().chip, "rp2040");
    }

    /// How fast a real deck plays the animations stored on it. Changes nothing on the deck. Quit the app
    /// first, then run: cargo test --release anim_speed -- --ignored --nocapture
    #[test]
    #[ignore]
    fn anim_speed() {
        struct Ev;
        impl From<Event> for Ev {
            fn from(_: Event) -> Ev {
                Ev
            }
        }
        let link = Link::open(&find_port().expect("no deck")).unwrap();
        let (l, (tx, _rx)) = (link.clone(), channel::<Ev>());
        std::thread::spawn(move || l.read_loop(&tx));
        println!("firmware {}", link.hello().unwrap().firmware);
        for page in 0..8u8 {
            let t = std::time::Instant::now();
            link.request(msg::SHOW_PAGE, &[page]).unwrap();
            let shown = t.elapsed();
            std::thread::sleep(Duration::from_secs(1));
            link.request(0x16, &[]).unwrap();
            std::thread::sleep(Duration::from_secs(6));
            let r = link.request(0x16, &[]).unwrap();
            let v: Vec<f32> = r[0].1.chunks(4).map(|b| u32::from_le_bytes(b.try_into().unwrap()) as f32).collect();
            let b = &r[0].1;
            println!("flash {:02x?}", b.get(16..));
            println!(
                "page {page}: shown in {} ms, {:.0} frames/s, {:.2} Mpixel/s, drawing {:.0}% of the time, {:.2} ms per frame",
                shown.as_millis(), v[1] / v[0] * 1000.0, v[2] / v[0] / 1000.0, v[3] / v[0] * 100.0, v[3] / v[1].max(1.0)
            );
        }
    }

    /// Writes to the deck's flash 60 times (its own manifest, unchanged), then restarts it, checking that it
    /// keeps answering and stays in fast-read mode. Quit the app first.
    #[test]
    #[ignore]
    fn flash_writes_and_restarts() {
        struct Ev;
        impl From<Event> for Ev {
            fn from(_: Event) -> Ev {
                Ev
            }
        }
        for round in 0..3 {
            let link = (0..20)
                .find_map(|_| {
                    let l = find_port().and_then(|p| Link::open(&p).ok());
                    if l.is_none() {
                        std::thread::sleep(Duration::from_millis(500));
                    }
                    l
                })
                .expect("no deck");
            let (l, (tx, _rx)) = (link.clone(), channel::<Ev>());
            let t = std::thread::spawn(move || l.read_loop(&tx));
            let i = link.hello().unwrap();
            println!("round {round}: froze {}, safe mode {}", i.froze, i.safe_mode);
            assert!(!i.froze && !i.safe_mode);
            let meta = link.get_meta().unwrap();
            for n in 0..20 {
                link.request(msg::SET_META, &meta).unwrap();
                link.request(msg::SHOW_PAGE, &[n % 3]).unwrap();
            }
            assert_eq!(link.get_meta().unwrap(), meta);
            std::thread::sleep(Duration::from_millis(200));
            assert_eq!(link.request(0x16, &[]).unwrap()[0].1[17], 1, "fast mode lost");
            let _ = link.request(0x0C, &[0]);
            t.join().unwrap();
            std::thread::sleep(Duration::from_secs(3));
        }
    }

    /// What a real deck says about itself, and how fast the setup guide can color its keys. Changes nothing
    /// that is stored. Quit the app first.
    #[test]
    #[ignore]
    fn describes_itself() {
        struct Ev;
        impl From<Event> for Ev {
            fn from(_: Event) -> Ev {
                Ev
            }
        }
        let link = Link::open(&find_port().expect("no deck")).unwrap();
        let (l, (tx, _rx)) = (link.clone(), channel::<Ev>());
        std::thread::spawn(move || l.read_loop(&tx));
        let i = link.hello().unwrap();
        println!("{i:?}\n{:?}", link.caps().expect("no caps"));
        assert!(!i.froze);
        let t = std::time::Instant::now();
        for k in 0..15 {
            link.request(msg::FILL, &[k, 0, 0xAC, 0x2D]).unwrap();
        }
        println!("15 keys colored in {} ms", t.elapsed().as_millis());
        link.request(msg::SHOW_PAGE, &[0]).unwrap();
    }

    /// Second looks and flashes on a real deck, on the unused page slot 63, which is emptied afterwards.
    /// Quit the app first.
    #[test]
    #[ignore]
    fn second_looks() {
        struct Ev;
        impl From<Event> for Ev {
            fn from(_: Event) -> Ev {
                Ev
            }
        }
        const SLOT: u8 = 63;
        let link = Link::open(&find_port().expect("no deck")).unwrap();
        let (l, (tx, _rx)) = (link.clone(), channel::<Ev>());
        std::thread::spawn(move || l.read_loop(&tx));
        let i = link.hello().unwrap();
        assert!(!i.froze && link.caps().unwrap().states, "{i:?}");
        let used = link.get_meta().unwrap();
        assert!(!String::from_utf8_lossy(&used).contains(&format!("[{SLOT},")), "slot in use");
        let (w, h) = (i.tile.0 as u16, i.tile.1 as u16);
        let solid = |c: u16| c.to_be_bytes().repeat(w as usize * h as usize);
        for k in 0..15u8 {
            for (flag, color) in [(0, 0x2DACu16), (0x80, 0xE1E7)] {
                let mut p = vec![SLOT, k | flag];
                p.extend(w.to_le_bytes());
                p.extend(h.to_le_bytes());
                p.extend(solid(color));
                link.request(msg::SAVE_ICON, &p).unwrap();
            }
        }
        link.request(msg::SHOW_PAGE, &[SLOT]).unwrap();
        let time = |what: &str, t: u8, p: &[u8]| {
            let s = std::time::Instant::now();
            link.request(t, p).unwrap();
            println!("{what}: {} ms", s.elapsed().as_millis());
        };
        for _ in 0..3 {
            time("one key on", msg::SET_STATES, &[SLOT, 1, 0]);
            time("one key off", msg::SET_STATES, &[SLOT, 0, 0]);
        }
        time("all keys on", msg::SET_STATES, &[SLOT, 0xFF, 0x7F]);
        time("flash", msg::FLASH, &[7, 0xAC, 0x2D, 0xF4, 0x01]);
        let mut live = vec![3, 0];
        live.extend(w.to_le_bytes());
        live.extend(h.to_le_bytes());
        live.extend(solid(0x001F));
        time("live text", msg::IMAGE, &live);
        time("second look deleted", msg::DELETE, &[SLOT, 0x80]);
        std::thread::sleep(Duration::from_millis(800));
        link.request(msg::SHOW_PAGE, &[0]).unwrap();
        link.request(msg::DELETE, &[SLOT, 0xFF]).unwrap();
        assert_eq!(link.get_meta().unwrap(), used);
        println!("{:?}", link.hello().unwrap());
    }
}
