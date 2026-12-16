//! What `system.rs` needs, for Linux. Sound goes through `pactl`, which works with PulseAudio and PipeWire, and
//! media players through `playerctl`. The program in front is known on X11; on Wayland only for programs that
//! still use X11, because Wayland does not tell programs about each other.
use super::{Audio, Media, Play};
use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

/// A program that ends when this is dropped.
pub struct Group(u32);
impl Group {
    pub fn start(c: &mut Command) -> std::io::Result<(Group, std::process::Child)> {
        use std::os::unix::process::CommandExt;
        // a group of its own, so its children end with it
        c.process_group(0).spawn().map(|p| (Group(p.id()), p))
    }
}
impl Drop for Group {
    fn drop(&mut self) {
        let _ = Command::new("kill").args(["-TERM", "--", &format!("-{}", self.0)]).stderr(Stdio::null()).status();
    }
}

/// Runs a program and returns what it printed.
fn ask(program: &str, args: &[&str]) -> Result<String, String> {
    let o = Command::new(program).env("LC_ALL", "C.UTF-8").args(args).stdin(Stdio::null()).output().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => format!("{program} is not installed"),
        _ => e.to_string(),
    })?;
    if o.status.success() { Ok(String::from_utf8_lossy(&o.stdout).trim().to_string()) } else { Err(String::from_utf8_lossy(&o.stderr).trim().to_string()) }
}
fn list(what: &str) -> Vec<serde_json::Value> {
    ask("pactl", &["--format=json", "list", what]).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

/// "firefox" out of "/usr/bin/firefox" or "Firefox".
fn plain(app: &str) -> String {
    let a = app.trim().trim_end_matches('/');
    a.rsplit('/').next().unwrap_or(a).to_ascii_lowercase()
}

/// The programs that run: (process, name).
fn processes() -> impl Iterator<Item = (u32, String)> {
    std::fs::read_dir("/proc").into_iter().flatten().flatten().filter_map(|e| {
        let pid = e.file_name().to_str()?.parse().ok()?;
        Some((pid, process_name(pid)?))
    })
}
fn process_name(pid: u32) -> Option<String> {
    // "comm" is cut off after 15 letters, the link to the program is not but may be unreadable
    let exe = std::fs::read_link(format!("/proc/{pid}/exe")).ok().and_then(|p| Some(p.file_name()?.to_string_lossy().trim_end_matches(" (deleted)").to_string()));
    let comm = || std::fs::read_to_string(format!("/proc/{pid}/comm")).ok().map(|s| s.trim().to_string());
    exe.or_else(comm).filter(|n| !n.is_empty())
}

mod x11 {
    use x11rb::connection::Connection;
    use x11rb::protocol::screensaver::ConnectionExt as _;
    use x11rb::protocol::xproto::{Atom, AtomEnum, ChangeWindowAttributesAux, ConnectionExt, EventMask, Window};
    use x11rb::protocol::Event;
    use x11rb::rust_connection::RustConnection;

    pub struct X {
        c: RustConnection,
        root: Window,
        active: Atom,
        pid: Atom,
    }
    impl X {
        pub fn open() -> Option<X> {
            let (c, screen) = x11rb::connect(None).ok()?;
            let root = c.setup().roots.get(screen)?.root;
            let atom = |n: &str| Some(c.intern_atom(false, n.as_bytes()).ok()?.reply().ok()?.atom);
            let (active, pid) = (atom("_NET_ACTIVE_WINDOW")?, atom("_NET_WM_PID")?);
            Some(X { c, root, active, pid })
        }
        fn number(&self, w: Window, what: Atom) -> Option<u32> {
            let r = self.c.get_property(false, w, what, AtomEnum::ANY, 0, 1).ok()?.reply().ok()?;
            let n = r.value32()?.next();
            n.filter(|n| *n != 0)
        }
        /// The process of the window in front.
        pub fn front(&self) -> Option<u32> {
            self.number(self.number(self.root, self.active)?, self.pid)
        }
        /// Waits until another window may be in front. False if the screen is gone.
        pub fn wait(&self) -> bool {
            loop {
                match self.c.wait_for_event() {
                    Ok(Event::PropertyNotify(e)) if e.atom == self.active => return true,
                    Ok(_) => {}
                    Err(_) => return false,
                }
            }
        }
        pub fn listen(&self) -> Option<()> {
            self.c.change_window_attributes(self.root, &ChangeWindowAttributesAux::new().event_mask(EventMask::PROPERTY_CHANGE)).ok()?.check().ok()
        }
        pub fn idle(&self) -> Option<std::time::Duration> {
            let r = self.c.screensaver_query_info(self.root).ok()?.reply().ok()?;
            Some(std::time::Duration::from_millis(r.ms_since_user_input as u64))
        }
    }
}

/// Is the lock screen up? As the desktop tells the system, which GNOME and KDE do.
pub fn locked() -> bool {
    let session = std::env::var("XDG_SESSION_ID").unwrap_or("auto".into());
    ask("loginctl", &["show-session", &session, "--property", "LockedHint"]).is_ok_and(|t| t.trim() == "LockedHint=yes")
}

pub fn idle() -> Option<Duration> {
    if std::env::var_os("WAYLAND_DISPLAY").is_some() {
        // GNOME can say it. Elsewhere only touching the deck counts.
        let t = ask("gdbus", &["call", "--session", "--dest", "org.gnome.Mutter.IdleMonitor", "--object-path", "/org/gnome/Mutter/IdleMonitor/Core", "--method", "org.gnome.Mutter.IdleMonitor.GetIdletime"]).ok()?;
        return t.trim_matches(|c: char| !c.is_ascii_digit()).rsplit(' ').next()?.parse().ok().map(Duration::from_millis);
    }
    x11::X::open()?.idle()
}

fn front() -> Option<u32> {
    x11::X::open()?.front()
}

/// The name of the program in front whenever it changes.
pub fn watch_foreground(f: impl Fn(String) + Send + Sync + 'static) {
    let _ = std::thread::Builder::new().name("front-app".into()).spawn(move || {
        let Some(x) = x11::X::open() else { return };
        if x.listen().is_none() {
            return;
        }
        let mut last = String::new();
        loop {
            if let Some(n) = x.front().filter(|p| *p != std::process::id()).and_then(process_name).filter(|n| *n != last) {
                last = n.clone();
                f(n);
            }
            if !x.wait() {
                return;
            }
        }
    });
}

/// Does this sound belong to the program?
fn plays(stream: &serde_json::Value, app: &str) -> bool {
    let p = &stream["properties"];
    ["application.process.binary", "application.name"].iter().any(|k| p[k].as_str().is_some_and(|n| plain(n) == app))
}
/// What to look for: the named program, or the one in front.
fn wanted(app: &str) -> Result<String, String> {
    if app.trim().is_empty() { front().and_then(process_name).map(|n| plain(&n)).ok_or("it is not known which program is in front".into()) } else { Ok(plain(app)) }
}
pub fn app_volume(app: &str, change: i32) -> Result<(), String> {
    let app = wanted(app)?;
    let all: Vec<_> = list("sink-inputs").into_iter().filter(|s| plays(s, &app)).collect();
    if all.is_empty() {
        return Err(format!("{app} has no sound open"));
    }
    let muted = all.iter().all(|s| s["mute"] == true);
    for s in all {
        let id = s["index"].to_string();
        if change == 0 {
            ask("pactl", &["set-sink-input-mute", &id, if muted { "0" } else { "1" }])?;
            continue;
        }
        let now = s["volume"].as_object().and_then(|v| v.values().next()).and_then(|v| v["value_percent"].as_str()?.trim().trim_end_matches('%').parse::<i32>().ok()).unwrap_or(100);
        ask("pactl", &["set-sink-input-volume", &id, &format!("{}%", (now + change).clamp(0, 100))])?;
    }
    Ok(())
}
pub fn app_muted(app: &str) -> bool {
    let app = plain(app);
    let mut all = list("sink-inputs").into_iter().filter(|s| plays(s, &app)).peekable();
    all.peek().is_some() && all.all(|s| s["mute"] == true)
}
pub fn audio_apps() -> Vec<String> {
    let name = |s: &serde_json::Value| ["application.process.binary", "application.name"].iter().find_map(|k| Some(s["properties"][k].as_str()?.to_string()));
    let mut all: Vec<String> = list("sink-inputs").iter().filter_map(name).collect();
    all.sort();
    all.dedup();
    all
}

const ONLY: &str = "this action only works on Windows so far";
pub fn scroll(_: i32, _: bool) {}
pub fn click(_: &str, _: bool) -> Result<(), String> {
    Err(ONLY.into())
}
pub fn window(_: &str) -> Result<(), String> {
    Err(ONLY.into())
}

pub fn close_app(app: &str, force: bool) -> Result<(), String> {
    let pids: Vec<u32> = if app.trim().is_empty() {
        vec![front().ok_or("it is not known which program is in front")?]
    } else {
        let app = plain(app);
        processes().filter(|(pid, n)| plain(n) == app && *pid != std::process::id()).map(|p| p.0).collect()
    };
    if pids.is_empty() {
        return Err(format!("{app} is not running"));
    }
    let mut c = Command::new("kill");
    c.arg(if force { "-KILL" } else { "-TERM" }).args(pids.iter().map(u32::to_string)).stderr(Stdio::null());
    if c.status().is_ok_and(|s| s.success()) { Ok(()) } else { Err("it could not be closed".into()) }
}
pub fn running(app: &str) -> bool {
    let app = plain(app);
    processes().any(|(_, n)| plain(&n) == app)
}

pub fn power(op: &str) -> Result<(), String> {
    if cfg!(feature = "sim") {
        println!("power {op}");
        return Ok(());
    }
    let what = match op {
        "sleep" => "suspend",
        "shutdown" => "poweroff",
        _ => "reboot",
    };
    ask("systemctl", &[what]).map(drop)
}
pub fn program_icon(_: &str) -> Option<image::RgbaImage> {
    None
}

/// Plays a file with whatever player there is. It cannot fade.
pub fn play(path: &str, how: &Play, stop: &AtomicBool) -> Result<(), String> {
    if !std::path::Path::new(path).is_file() {
        return Err("the sound file does not exist".into());
    }
    let part = how.volume.min(100) as f32 / 100.0;
    let players: [(&str, Vec<String>); 3] = [
        ("pw-play", vec![format!("--volume={part:.2}")]),
        ("paplay", vec![format!("--volume={}", (part * 65536.0) as u32)]),
        ("ffplay", ["-nodisp", "-autoexit", "-loglevel", "quiet", "-volume", &how.volume.min(100).to_string()].map(String::from).to_vec()),
    ];
    loop {
        let mut done = false;
        for (player, args) in &players {
            let Ok(mut p) = Command::new(player).args(args).arg(path).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() else { continue };
            done = loop {
                if stop.load(Ordering::Relaxed) {
                    let _ = p.kill();
                    let _ = p.wait();
                    return Ok(());
                }
                if let Some(s) = p.try_wait().map_err(|e| e.to_string())? {
                    break s.success();
                }
                std::thread::sleep(Duration::from_millis(40));
            };
            if done {
                break;
            }
        }
        if !done {
            return Err("no player on this computer can play this file".into());
        }
        if !how.repeat {
            return Ok(());
        }
    }
}

pub fn sound_devices(input: bool) -> Vec<(String, String)> {
    let all = list(if input { "sources" } else { "sinks" });
    let one = |d: &serde_json::Value| Some((d["name"].as_str()?.to_string(), d["description"].as_str()?.to_string()));
    // every output also has a "monitor" among the inputs
    all.iter().filter_map(one).filter(|(id, _)| !input || !id.ends_with(".monitor")).collect()
}
pub fn use_device(id: &str, input: bool) -> Result<(), String> {
    ask("pactl", &[if input { "set-default-source" } else { "set-default-sink" }, id]).map(drop)
}
pub fn toggle_mic() -> Result<(), String> {
    ask("pactl", &["set-source-mute", "@DEFAULT_SOURCE@", "toggle"]).map(drop)
}

/// The first percentage in what `pactl get-sink-volume` says.
fn percent(s: &str) -> Option<u8> {
    let upto = s.split('%').next()?;
    upto.rsplit(|c: char| !c.is_ascii_digit()).next()?.parse::<u32>().ok().map(|v| v.min(100) as u8)
}
fn audio() -> Option<Audio> {
    let get = |a: &str, b: &str| ask("pactl", &[a, b]);
    Some(Audio {
        volume: percent(&get("get-sink-volume", "@DEFAULT_SINK@").ok()?)?,
        muted: get("get-sink-mute", "@DEFAULT_SINK@").ok()?.ends_with("yes"),
        mic_muted: get("get-source-mute", "@DEFAULT_SOURCE@").is_ok_and(|s| s.ends_with("yes")),
        output: ask("pactl", &["get-default-sink"]).unwrap_or_default(),
        input: ask("pactl", &["get-default-source"]).unwrap_or_default(),
    })
}
pub fn watch_audio(f: impl Fn(Audio) + Send + 'static) {
    let _ = std::thread::Builder::new().name("audio".into()).spawn(move || {
        let mut last = None;
        loop {
            let mut look = || {
                let now = audio();
                if now.is_some() && now != last {
                    last = now.clone();
                    f(now.unwrap());
                }
            };
            look();
            // it writes a line for every change
            if let Ok(mut p) = Command::new("pactl").env("LC_ALL", "C").arg("subscribe").stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn() {
                for l in BufReader::new(p.stdout.take().unwrap()).lines().map_while(Result::ok) {
                    if [" on sink #", " on source #", " on server"].iter().any(|w| l.contains(w)) {
                        look();
                    }
                }
                let _ = p.wait();
            }
            std::thread::sleep(Duration::from_secs(10));
        }
    });
}

pub fn watch_media(f: impl Fn(Media) + Send + 'static) {
    let _ = std::thread::Builder::new().name("media".into()).spawn(move || {
        let mut last = (String::new(), String::new());
        let mut cover = None;
        loop {
            let now = ask("playerctl", &["metadata", "--format", "{{status}}\n{{title}}\n{{artist}}\n{{mpris:artUrl}}"]);
            if now.as_ref().is_err_and(|e| e.ends_with("not installed")) {
                return;
            }
            let now = now.unwrap_or_default();
            if now != last.0 {
                let l: Vec<&str> = now.lines().collect();
                let get = |i: usize| l.get(i).unwrap_or(&"").to_string();
                if get(3) != last.1 {
                    last.1 = get(3);
                    let bytes = match last.1.strip_prefix("file://") {
                        Some(p) => std::fs::read(super::unescape(p)).ok(),
                        None => super::fetch(&last.1).ok(),
                    };
                    cover = bytes.and_then(|b| crate::render::any_picture(&b)).map(Arc::new);
                }
                f(Media { playing: get(0) == "Playing", title: get(1), artist: get(2), cover: cover.clone() });
                last.0 = now;
            }
            std::thread::sleep(Duration::from_secs(2));
        }
    });
}

fn busy_file() -> Option<std::path::PathBuf> {
    std::fs::read_dir("/sys/class/drm").ok()?.flatten().map(|e| e.path().join("device/gpu_busy_percent")).find(|p| p.is_file())
}
/// AMD cards say it in a file. Others need programs of their maker.
pub fn gpu_load() -> Option<fn() -> f32> {
    busy_file()?;
    Some(|| busy_file().and_then(|p| std::fs::read_to_string(p).ok()?.trim().parse().ok()).unwrap_or(0.0))
}
pub fn peak_meter(_: &str) -> Option<fn() -> f32> {
    None
}
pub fn listen(_: &str, _: &mut dyn FnMut(&[f32]) -> bool) -> Result<(), String> {
    Err("Windows only".into())
}
pub fn ping(host: &str) -> Option<f32> {
    // a name that starts with "-" would be an option
    if host.starts_with('-') {
        return None;
    }
    let o = ask("ping", &["-n", "-c", "1", "-W", "2", host]).ok()?;
    o.split("time=").nth(1)?.split_whitespace().next()?.parse().ok()
}
pub fn type_keys(_: u8, _: &[u8]) -> Result<(), String> {
    Err("without the cable this only works on Windows so far".into())
}
pub fn beep() {
    std::thread::spawn(|| play("/usr/share/sounds/freedesktop/stereo/complete.oga", &Play { volume: 100, ..Default::default() }, &AtomicBool::new(false)));
}

#[cfg(test)]
mod tests {
    #[test]
    fn reads_what_tools_say() {
        assert_eq!(super::percent("Volume: front-left: 28835 /  44% / -21.40 dB,   front-right: 28835 /  44% / -21.40 dB"), Some(44));
        assert_eq!(super::percent("no volume"), None);
        assert_eq!(super::plain("/usr/lib/firefox/Firefox"), "firefox");
    }

    /// A program of our own: is it seen, and can it be closed?
    #[test]
    fn closes_programs() {
        let file = std::env::temp_dir().join("macdeck-test-app");
        std::fs::copy("/bin/sleep", &file).unwrap();
        let mut p = std::process::Command::new(&file).arg("30").spawn().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(200));
        // some systems have one program for many commands, which goes by its own name
        if super::process_name(p.id()).as_deref() == Some("macdeck-test-app") {
            assert!(super::running("macdeck-test-app"));
            super::close_app("macdeck-test-app", false).unwrap();
        } else {
            p.kill().unwrap();
        }
        p.wait().unwrap();
        assert!(!super::running("macdeck-test-app"));
        let _ = std::fs::remove_file(file);
    }
}
