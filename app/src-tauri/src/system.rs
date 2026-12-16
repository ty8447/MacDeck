//! The parts that talk to the operating system: opening programs, which program is in front, per-app
//! volume and the mouse wheel. Windows tells us when the front program changes, so nothing polls, and
//! only a program's file name is ever read.

/// Opens a file, folder, link or program the way a double-click would.
pub fn open(target: &str, again: bool) -> Result<(), String> {
    #[cfg(not(windows))]
    let home = target.strip_prefix("~/").and_then(|t| std::env::var("HOME").ok().map(|h| format!("{h}/{t}")));
    #[cfg(not(windows))]
    let target = home.as_deref().unwrap_or(target);
    // Start programs in their own folder: many games look for their files relative to it.
    #[cfg(windows)]
    {
        let p = std::path::Path::new(target);
        if p.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe")) && p.is_file() {
            if !again && win::bring_to_front(p) {
                return Ok(());
            }
            use std::process::{Command, Stdio};
            let mut c = Command::new(p);
            if let Some(dir) = p.parent() {
                c.current_dir(dir);
            }
            c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
            if c.spawn().is_ok() {
                return Ok(());
            }
            // otherwise it probably needs administrator rights: the shell below can ask for them
        }
    }
    // Windows would pop up its own error box over a full-screen game
    #[cfg(windows)]
    if target.get(1..3) == Some(":\\") && !std::path::Path::new(target).exists() {
        return Err("it does not exist".into());
    }
    open::that_detached(target).map_err(|e| e.to_string())
}

/// How to play a sound. Fades in seconds.
#[derive(Clone, Default)]
pub struct Play {
    pub volume: u8,
    pub repeat: bool,
    pub fade_in: f32,
    pub fade_out: f32,
    pub device: String,
}

fn hidden(c: &mut std::process::Command) -> &mut std::process::Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c
}

/// Calls an address and waits for the answer. Windows and macOS both come with curl.
pub fn web(url: &str, post: bool, body: &str) -> Result<(), String> {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let url = url.trim();
    let url = if url.contains("://") { url.to_string() } else { format!("https://{url}") };
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("the address must start with http:// or https://".into());
    }
    let (curl, nowhere) = if cfg!(windows) { (format!(r"{}\System32\curl.exe", std::env::var("SystemRoot").unwrap_or(r"C:\Windows".into())), "NUL") } else { (if cfg!(target_os = "macos") { "/usr/bin/curl" } else { "curl" }.into(), "/dev/null") };
    let mut c = Command::new(curl);
    c.args(["-q", "--globoff", "--silent", "--show-error", "--fail", "--location", "--proto", "=http,https", "--max-time", "15", "--output", nowhere]);
    if post {
        let json = body.trim_start().starts_with(['{', '[']);
        c.args(["--header", if json { "Content-Type: application/json" } else { "Content-Type: text/plain; charset=utf-8" }, "--data-binary", "@-"]);
    }
    c.args(["--url", &url]).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped());
    let mut p = hidden(&mut c).spawn().map_err(|e| e.to_string())?;
    if let Some(mut i) = p.stdin.take() {
        let _ = i.write_all(if post { body.as_bytes() } else { b"" });
    }
    let r = p.wait_with_output().map_err(|e| e.to_string())?;
    if r.status.success() {
        return Ok(());
    }
    let e = String::from_utf8_lossy(&r.stderr);
    Err(e.trim().split_once(") ").map_or(e.trim(), |x| x.1).to_string())
}

/// Reads a web page or file of up to 5 MB. The address goes in over stdin, because calendar addresses are
/// secret and other programs can see how a program was started.
pub fn fetch(url: &str) -> Result<Vec<u8>, String> {
    curl(url, &["--max-time", "20", "--max-filesize", "5000000", "--proto", "=http,https"])
}

/// Saves a file from the web, over https only.
pub fn download(url: &str, to: &std::path::Path, max: u64) -> Result<(), String> {
    let (max, to) = (max.to_string(), to.to_string_lossy());
    curl(url, &["--connect-timeout", "20", "--speed-limit", "1000", "--speed-time", "30", "--max-filesize", &max, "--proto", "=https", "--output", &to]).map(drop)
}

fn curl(url: &str, more: &[&str]) -> Result<Vec<u8>, String> {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let url = url.trim().replace("webcal://", "https://");
    let url = if url.contains("://") { url } else { format!("https://{url}") };
    if !(url.starts_with("http://") || url.starts_with("https://")) || url.contains(['"', '\\', '\n', '\r']) {
        return Err("bad address".into());
    }
    let curl = if cfg!(windows) { format!(r"{}\System32\curl.exe", std::env::var("SystemRoot").unwrap_or(r"C:\Windows".into())) } else { if cfg!(target_os = "macos") { "/usr/bin/curl" } else { "curl" }.into() };
    let mut c = Command::new(curl);
    c.args(["-q", "--globoff", "--silent", "--fail", "--location", "--compressed", "--config", "-"]).args(more);
    let mut p = hidden(&mut c).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|e| e.to_string())?;
    if let Some(mut i) = p.stdin.take() {
        let _ = writeln!(i, "url = \"{url}\"");
    }
    let o = p.wait_with_output().map_err(|e| e.to_string())?;
    if o.status.success() { Ok(o.stdout) } else { Err("no answer".into()) }
}

/// What a player is playing.
#[derive(Clone, Default)]
pub struct Media {
    pub playing: bool,
    pub title: String,
    pub artist: String,
    pub cover: Option<std::sync::Arc<image::RgbaImage>>,
}

/// Runs a line as the command prompt would. Waits for its end, unless it shows its own window.
pub fn command(line: &str, show: bool) -> Result<(), String> {
    use std::process::{Command, Stdio};
    #[cfg(windows)]
    let mut c = {
        use std::os::windows::process::CommandExt;
        let mut c = Command::new("cmd");
        c.raw_arg(format!("/S /{} \"{}\"", if show { "K" } else { "C" }, line.lines().collect::<Vec<_>>().join(" & ")));
        c.creation_flags(if show { 0x10 } else { 0x0800_0000 });
        c
    };
    #[cfg(not(windows))]
    let mut c = {
        let mut c = Command::new("/bin/sh");
        c.args(["-c", line]);
        c
    };
    if let Some(home) = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }) {
        c.current_dir(home);
    }
    if show && cfg!(windows) {
        return c.spawn().map(|_| ()).map_err(|e| e.to_string());
    }
    let s = c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().map_err(|e| e.to_string())?;
    if s.success() { Ok(()) } else { Err(format!("the command ended with {s}")) }
}

/// What was on the clipboard before.
pub enum Clip {
    Text(String),
    Image(arboard::ImageData<'static>),
    Other,
}

pub fn lend_clipboard(text: &str) -> Result<Clip, String> {
    if cfg!(feature = "sim") {
        println!("clipboard {text:?}");
        return Ok(Clip::Other);
    }
    let mut c = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    let old = match c.get_text() {
        Ok(t) => Clip::Text(t),
        Err(_) => c.get_image().map_or(Clip::Other, Clip::Image),
    };
    let s = c.set();
    #[cfg(windows)]
    let s = arboard::SetExtWindows::exclude_from_history(s);
    s.text(text.to_string()).map_err(|e| e.to_string())?;
    Ok(old)
}

pub fn return_clipboard(old: Clip) {
    let Ok(mut c) = arboard::Clipboard::new() else { return };
    let _ = match old {
        Clip::Text(t) => c.set_text(t),
        Clip::Image(i) => c.set_image(i),
        Clip::Other => Ok(()),
    };
}

/// Volume and mute of the speakers, and mute of the microphone.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Audio {
    /// Percent.
    pub volume: u8,
    pub muted: bool,
    pub mic_muted: bool,
    /// Ids of the default devices.
    pub output: String,
    pub input: String,
}

#[cfg(windows)]
#[allow(non_snake_case)] // Windows' own names
mod win {
    use super::Audio;
    use std::sync::mpsc::{channel, Sender};
    use std::sync::OnceLock;
    use windows::core::{implement, Interface, BOOL, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, PROPERTYKEY};
    use windows::Win32::Media::Audio::Endpoints::{IAudioEndpointVolume, IAudioEndpointVolumeCallback, IAudioEndpointVolumeCallback_Impl};
    use windows::Win32::Media::Audio::{
        IMMDevice, DEVICE_STATE_ACTIVE,
        eCapture, eCommunications, eConsole, eMultimedia, eRender, EDataFlow, ERole, IMMNotificationClient, IMMNotificationClient_Impl, AUDIO_VOLUME_NOTIFICATION_DATA, DEVICE_STATE, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator,
    };
    use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ};
    use windows::Win32::System::Diagnostics::Debug::MessageBeep;
    use windows::Win32::System::SystemInformation::GetTickCount;
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows::Win32::UI::Accessibility::{SetWinEventHook, HWINEVENTHOOK};
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO, SendInput, MOUSE_EVENT_FLAGS, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_HWHEEL, MOUSEEVENTF_WHEEL, MOUSEINPUT};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetWindowLongPtrW, IsZoomed, PostMessageW, SetWindowPos, GWL_EXSTYLE, HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOMOVE, SWP_NOSIZE, SW_MAXIMIZE, SW_MINIMIZE, WM_CLOSE, WS_EX_TOPMOST,
        EnumWindows, GetForegroundWindow, GetMessageW, GetWindow, GetWindowTextLengthW, IsIconic, IsWindowVisible, SetForegroundWindow, ShowWindow, GW_OWNER, SW_RESTORE, GetWindowThreadProcessId, EVENT_SYSTEM_FOREGROUND, MB_ICONINFORMATION, MSG, WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS,
    };

    fn exe_name(pid: u32) -> Option<String> {
        exe_path(pid)?.rsplit('\\').next().map(str::to_string)
    }

    fn exe_path(pid: u32) -> Option<String> {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = [0u16; 1024];
            let mut n = buf.len() as u32;
            let r = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut n);
            let _ = CloseHandle(h);
            r.ok()?;
            Some(String::from_utf16_lossy(&buf[..n as usize]))
        }
    }

    fn exe_of_window(w: HWND) -> Option<String> {
        let mut pid = 0;
        unsafe { GetWindowThreadProcessId(w, Some(&mut pid)) };
        (pid != 0).then(|| exe_name(pid)).flatten()
    }

    /// Shows the main window of a program that is already running. False if it has none.
    pub fn bring_to_front(exe: &std::path::Path) -> bool {
        struct Find {
            exe: String,
            found: Option<HWND>,
        }
        unsafe extern "system" fn each(w: HWND, p: LPARAM) -> BOOL {
            let f = &mut *(p.0 as *mut Find);
            let main = IsWindowVisible(w).as_bool() && GetWindowTextLengthW(w) > 0 && GetWindow(w, GW_OWNER).map_or(true, |o| o.is_invalid());
            if main {
                let mut pid = 0;
                GetWindowThreadProcessId(w, Some(&mut pid));
                if exe_path(pid).is_some_and(|e| e.eq_ignore_ascii_case(&f.exe)) {
                    f.found = Some(w);
                    return false.into(); // stop
                }
            }
            true.into()
        }
        let mut f = Find { exe: exe.to_string_lossy().replace('/', "\\"), found: None };
        unsafe {
            let _ = EnumWindows(Some(each), LPARAM(&mut f as *mut Find as isize));
            let Some(w) = f.found else { return false };
            if IsIconic(w).as_bool() {
                let _ = ShowWindow(w, SW_RESTORE);
            }
            let _ = SetForegroundWindow(w); // Windows may only flash its taskbar button instead
        }
        true
    }

    type Callback = Box<dyn Fn(String) + Send + Sync>;
    static ON_FRONT: OnceLock<Callback> = OnceLock::new();

    unsafe extern "system" fn hook(_: HWINEVENTHOOK, _: u32, w: HWND, _: i32, _: i32, _: u32, _: u32) {
        if let (Some(f), Some(exe)) = (ON_FRONT.get(), exe_of_window(w)) {
            f(exe);
        }
    }

    /// Opening this app's own window does not count as leaving a program (SKIPOWNPROCESS).
    pub fn watch_foreground(f: impl Fn(String) + Send + Sync + 'static) {
        if ON_FRONT.set(Box::new(f)).is_err() {
            return;
        }
        let _ = std::thread::Builder::new().name("front-app".into()).spawn(|| unsafe {
            SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, None, Some(hook), 0, 0, WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
            let mut m = MSG::default();
            while GetMessageW(&mut m, None, 0, 0).0 > 0 {} // sleeps until Windows delivers an event
        });
    }

    /// Programs with an audio session on the default output, each with its volume control.
    fn sessions() -> windows::core::Result<Vec<(String, ISimpleAudioVolume)>> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let mgr: IAudioSessionManager2 = en.GetDefaultAudioEndpoint(eRender, eMultimedia)?.Activate(CLSCTX_ALL, None)?;
            let list = mgr.GetSessionEnumerator()?;
            let mut out = Vec::new();
            for i in 0..list.GetCount()? {
                let Ok(c) = list.GetSession(i).and_then(|s| s.cast::<IAudioSessionControl2>()) else { continue };
                let Ok(pid) = c.GetProcessId() else { continue };
                if let (Some(name), Ok(v)) = (exe_name(pid), c.cast::<ISimpleAudioVolume>()) {
                    out.push((name, v));
                }
            }
            Ok(out)
        }
    }

    pub fn app_volume(app: &str, change: i32) -> Result<(), String> {
        let name = if app.is_empty() {
            exe_of_window(unsafe { GetForegroundWindow() }).ok_or("no program is in front")?
        } else {
            app.to_string()
        };
        let all = sessions().map_err(|e| e.message())?;
        // One program can have several sessions: move them together, from the first one's level.
        let mine: Vec<_> = all.into_iter().filter(|(n, _)| n.eq_ignore_ascii_case(&name)).map(|(_, v)| v).collect();
        let Some(first) = mine.first() else { return Err(format!("{name} is not playing any sound")) };
        unsafe {
            let r = if change == 0 {
                let mute = !first.GetMute().map_err(|e| e.message())?.as_bool();
                mine.iter().try_for_each(|v| v.SetMute(mute, std::ptr::null()))
            } else {
                let level = first.GetMasterVolume().map_err(|e| e.message())? + change as f32 / 100.0;
                mine.iter().try_for_each(|v| v.SetMasterVolume(level.clamp(0.0, 1.0), std::ptr::null()))
            };
            r.map_err(|e| e.message())
        }
    }

    /// True if this program's sound is muted. Empty means the program in front.
    pub fn app_muted(app: &str) -> bool {
        let name = if app.is_empty() { exe_of_window(unsafe { GetForegroundWindow() }) } else { Some(app.to_string()) };
        let Some(name) = name else { return false };
        let all = sessions().unwrap_or_default();
        let m = all.iter().find(|(n, _)| n.eq_ignore_ascii_case(&name)).is_some_and(|(_, v)| unsafe { v.GetMute() }.is_ok_and(|m| m.as_bool()));
        m
    }

    fn devices() -> windows::core::Result<IMMDeviceEnumerator> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
        }
    }

    fn endpoint(en: &IMMDeviceEnumerator, flow: EDataFlow, role: ERole) -> Option<IAudioEndpointVolume> {
        unsafe { en.GetDefaultAudioEndpoint(flow, role).ok()?.Activate(CLSCTX_ALL, None).ok() }
    }

    /// Windows can have one default microphone for calls and one for everything else. They count as one.
    fn mics(en: &IMMDeviceEnumerator) -> Vec<IAudioEndpointVolume> {
        [eConsole, eCommunications].into_iter().filter_map(|r| endpoint(en, eCapture, r)).collect()
    }

    fn all_muted(mics: &[IAudioEndpointVolume]) -> bool {
        !mics.is_empty() && mics.iter().all(|m| unsafe { m.GetMute() }.is_ok_and(|b| b.as_bool()))
    }

    pub fn toggle_mic() -> Result<(), String> {
        let m = mics(&devices().map_err(|e| e.message())?);
        if m.is_empty() {
            return Err("no microphone is connected".into());
        }
        let mute = !all_muted(&m);
        m.iter().try_for_each(|v| unsafe { v.SetMute(mute, std::ptr::null()) }).map_err(|e| e.message())
    }

    fn id_of(d: &IMMDevice) -> Option<String> {
        unsafe {
            let p = d.GetId().ok()?;
            let s = p.to_string().ok();
            CoTaskMemFree(Some(p.0 as _));
            s
        }
    }

    fn default_id(en: &IMMDeviceEnumerator, flow: EDataFlow, role: ERole) -> String {
        unsafe { en.GetDefaultAudioEndpoint(flow, role) }.ok().and_then(|d| id_of(&d)).unwrap_or_default()
    }

    /// (id, name) of every connected output, or microphone if `input`.
    pub fn sound_devices(input: bool) -> Vec<(String, String)> {
        let list = || -> windows::core::Result<Vec<(String, String)>> {
            let all = unsafe { devices()?.EnumAudioEndpoints(if input { eCapture } else { eRender }, DEVICE_STATE_ACTIVE)? };
            let mut out = Vec::new();
            for i in 0..unsafe { all.GetCount()? } {
                let d = unsafe { all.Item(i)? };
                let name = unsafe { d.OpenPropertyStore(STGM_READ)?.GetValue(&PKEY_Device_FriendlyName)? }.to_string();
                out.extend(id_of(&d).map(|id| (id, name)));
            }
            Ok(out)
        };
        list().unwrap_or_default()
    }

    // Windows has no official way to change the default device. Every sound switcher uses this one, which has
    // been the same since Windows 7. Only the second last function matters; the others keep its place.
    #[windows_core::interface("f8679f50-850a-41cf-9c72-430f290290c8")]
    unsafe trait IPolicyConfig: windows_core::IUnknown {
        fn GetMixFormat(&self) -> windows_core::HRESULT;
        fn GetDeviceFormat(&self) -> windows_core::HRESULT;
        fn ResetDeviceFormat(&self) -> windows_core::HRESULT;
        fn SetDeviceFormat(&self) -> windows_core::HRESULT;
        fn GetProcessingPeriod(&self) -> windows_core::HRESULT;
        fn SetProcessingPeriod(&self) -> windows_core::HRESULT;
        fn GetShareMode(&self) -> windows_core::HRESULT;
        fn SetShareMode(&self) -> windows_core::HRESULT;
        fn GetPropertyValue(&self) -> windows_core::HRESULT;
        fn SetPropertyValue(&self) -> windows_core::HRESULT;
        fn SetDefaultEndpoint(&self, id: PCWSTR, role: ERole) -> windows_core::HRESULT;
        fn SetEndpointVisibility(&self) -> windows_core::HRESULT;
    }
    const POLICY_CONFIG: windows_core::GUID = windows_core::GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

    /// Empty id: the device after the current one. Somebody who set up a different device for calls keeps it.
    pub fn use_device(id: &str, input: bool) -> Result<(), String> {
        let all = sound_devices(input);
        let (en, flow) = (devices().map_err(|e| e.message())?, if input { eCapture } else { eRender });
        let (now, calls) = (default_id(&en, flow, eMultimedia), default_id(&en, flow, eCommunications));
        let target = if id.is_empty() {
            let at = all.iter().position(|(i, _)| *i == now).map_or(0, |i| i + 1);
            all.get(at % all.len().max(1))
        } else {
            all.iter().find(|(i, _)| i == id)
        };
        let Some((id, _)) = target else { return Err("that sound device is not connected".into()) };
        let wide = windows_core::HSTRING::from(id.as_str());
        unsafe {
            let p: IPolicyConfig = CoCreateInstance(&POLICY_CONFIG, None, CLSCTX_ALL).map_err(|e| e.message())?;
            let roles = [eConsole, eMultimedia, eCommunications];
            roles[..if calls == now { 3 } else { 2 }].iter().try_for_each(|r| p.SetDefaultEndpoint(PCWSTR(wide.as_ptr()), *r).ok()).map_err(|e| e.message())
        }
    }

    /// Is the lock screen up? If Windows does not say, it counts as locked.
    pub fn locked() -> bool {
        use windows::Win32::System::RemoteDesktop::{WTSFreeMemory, WTSQuerySessionInformationW, WTSSessionInfoEx, WTSINFOEXW, WTS_CURRENT_SESSION};
        let (mut p, mut n) = (windows_core::PWSTR::null(), 0u32);
        unsafe {
            if WTSQuerySessionInformationW(None, WTS_CURRENT_SESSION, WTSSessionInfoEx, &mut p, &mut n).is_err() || p.is_null() {
                return true;
            }
            let i = &*(p.0 as *const WTSINFOEXW);
            // 0 locked, 1 unlocked
            let locked = (n as usize) < std::mem::size_of::<WTSINFOEXW>() || i.Level != 1 || i.Data.WTSInfoExLevel1.SessionFlags != 1;
            WTSFreeMemory(p.0 as *mut _);
            locked
        }
    }

    /// How long nobody has touched the mouse or keyboard.
    pub fn idle() -> Option<std::time::Duration> {
        let mut i = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        unsafe { GetLastInputInfo(&mut i) }.as_bool().then(|| std::time::Duration::from_millis(unsafe { GetTickCount() }.wrapping_sub(i.dwTime) as u64))
    }

    /// Plays a file to its end, or until `stop`. Blocks, so give it its own thread.
    pub fn play(path: &str, how: &super::Play, stop: &std::sync::atomic::AtomicBool) -> Result<(), String> {
        use windows::Devices::Enumeration::DeviceInformation;
        use windows::Foundation::{TypedEventHandler, Uri};
        use windows::Media::{Core::MediaSource, Playback::MediaPlayer};
        use windows_core::HSTRING;
        let file = std::path::Path::new(path);
        if !file.is_file() {
            return Err("the sound file does not exist".into());
        }
        let url = tauri::Url::from_file_path(file).map_err(|_| "the sound file has no full path")?;
        let run = || -> windows::core::Result<Result<(), String>> {
            let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            let p = MediaPlayer::new()?;
            p.CommandManager()?.SetIsEnabled(false)?; // the media keys belong to the music
            if !how.device.is_empty() {
                let id = format!(r"\\?\SWD#MMDEVAPI#{}#{{e6327cad-dcec-4949-ae8a-991e976a79d2}}", how.device);
                let Ok(d) = DeviceInformation::CreateFromIdAsync(&HSTRING::from(id)).and_then(|o| o.join()) else { return Ok(Err("its sound device is not connected".into())) };
                p.SetAudioDevice(&d)?;
            }
            let (tx, rx) = channel();
            let t = tx.clone();
            p.MediaEnded(&TypedEventHandler::new(move |_, _| {
                let _ = t.send(true);
                Ok(())
            }))?;
            p.MediaFailed(&TypedEventHandler::new(move |_, _| {
                let _ = tx.send(false);
                Ok(())
            }))?;
            p.SetIsLoopingEnabled(how.repeat)?;
            let full = how.volume.min(100) as f32 / 100.0;
            p.SetVolume(if how.fade_in > 0.0 { 0.0 } else { full } as f64)?;
            p.SetSource(&MediaSource::CreateFromUri(&Uri::CreateUri(&HSTRING::from(url.as_str()))?)?)?;
            p.Play()?;
            let session = p.PlaybackSession()?;
            let secs = |t: windows::core::Result<windows::Foundation::TimeSpan>| t.map_or(0.0, |t| t.Duration as f32 / 1e7);
            let mut stopped: Option<std::time::Instant> = None;
            let start = std::time::Instant::now();
            let end = loop {
                if let Ok(ok) = rx.recv_timeout(std::time::Duration::from_millis(40)) {
                    break if ok { Ok(()) } else { Err("Windows cannot play this file".into()) };
                }
                if stopped.is_none() && stop.load(std::sync::atomic::Ordering::Relaxed) {
                    stopped = Some(std::time::Instant::now());
                }
                let (at, len) = (secs(session.Position()), secs(session.NaturalDuration()));
                let mut k = 1.0f32;
                if how.fade_in > 0.0 {
                    k = k.min(start.elapsed().as_secs_f32() / how.fade_in);
                }
                if how.fade_out > 0.0 && len > 0.0 && !how.repeat {
                    k = k.min((len - at) / how.fade_out);
                }
                if let Some(t) = stopped {
                    let left = how.fade_out - t.elapsed().as_secs_f32();
                    if left <= 0.0 {
                        break Ok(());
                    }
                    k = k.min(left / how.fade_out);
                }
                if how.fade_in > 0.0 || how.fade_out > 0.0 {
                    p.SetVolume((full * k.clamp(0.0, 1.0)) as f64)?;
                }
            };
            let _ = p.Close();
            Ok(end)
        };
        run().map_err(|e| e.message())?
    }

    /// The program's own icon.
    pub fn program_icon(path: &str) -> Option<image::RgbaImage> {
        use windows::Win32::Foundation::SIZE;
        use windows::Win32::Graphics::Gdi::{DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS};
        use windows::Win32::UI::Shell::{IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_ICONONLY};
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let w = windows_core::HSTRING::from(path.replace('/', "\\"));
            let f: IShellItemImageFactory = SHCreateItemFromParsingName(PCWSTR(w.as_ptr()), None).ok()?;
            let bmp = f.GetImage(SIZE { cx: 160, cy: 160 }, SIIGBF_ICONONLY).ok()?;
            let mut b = BITMAP::default();
            GetObjectW(bmp.into(), std::mem::size_of::<BITMAP>() as i32, Some(&mut b as *mut _ as *mut _));
            let (w, h) = (b.bmWidth, b.bmHeight.abs());
            let mut i = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, ..Default::default() }, ..Default::default() };
            let mut px = vec![0u8; (w * h * 4) as usize];
            let dc = GetDC(None);
            let n = GetDIBits(dc, bmp, 0, h as u32, Some(px.as_mut_ptr() as *mut _), &mut i, DIB_RGB_COLORS);
            ReleaseDC(None, dc);
            let _ = DeleteObject(bmp.into());
            if n == 0 {
                return None;
            }
            for p in px.chunks_mut(4) {
                let a = p[3] as u32;
                let c = |v: u8| if a == 0 { 0 } else { (v as u32 * 255 / a).min(255) as u8 };
                (p[0], p[1], p[2]) = (c(p[2]), c(p[1]), c(p[0]));
            }
            image::RgbaImage::from_raw(w as u32, h as u32, px)
        }
    }

    /// Is a program with this file name running?
    pub fn running(exe: &str) -> bool {
        use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
        let name = exe.rsplit(['\\', '/']).next().unwrap_or(exe);
        unsafe {
            let Ok(s) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return false };
            let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            let mut more = Process32FirstW(s, &mut e).is_ok();
            let mut found = false;
            while more && !found {
                let n = e.szExeFile.iter().position(|c| *c == 0).unwrap_or(0);
                found = String::from_utf16_lossy(&e.szExeFile[..n]).eq_ignore_ascii_case(name);
                more = Process32NextW(s, &mut e).is_ok();
            }
            let _ = CloseHandle(s);
            found
        }
    }

    /// Asks the windows of a program to close, as their X does, or ends it.
    pub fn close_app(app: &str, force: bool) -> Result<(), String> {
        let name = if app.is_empty() { exe_of_window(unsafe { GetForegroundWindow() }).ok_or("no program is in front")? } else { app.rsplit(['\\', '/']).next().unwrap_or(app).to_string() };
        if app.is_empty() && cfg!(feature = "sim") {
            println!("close the program in front");
            return Ok(());
        }
        if !running(&name) {
            return Err(format!("{name} is not running"));
        }
        if force {
            if name.eq_ignore_ascii_case("explorer.exe") {
                return Err("Windows itself needs explorer.exe".into());
            }
            use std::os::windows::process::CommandExt;
            let r = std::process::Command::new("taskkill").args(["/F", "/IM", &name]).creation_flags(0x0800_0000).output().map_err(|e| e.to_string())?;
            return if r.status.success() { Ok(()) } else { Err(format!("Windows does not let this app end {name}")) };
        }
        struct Find {
            exe: String,
            found: Vec<HWND>,
        }
        unsafe extern "system" fn each(w: HWND, p: LPARAM) -> BOOL {
            let f = &mut *(p.0 as *mut Find);
            let main = IsWindowVisible(w).as_bool() && GetWindowTextLengthW(w) > 0 && GetWindow(w, GW_OWNER).map_or(true, |o| o.is_invalid());
            let mut class = [0u16; 64];
            let n = GetClassNameW(w, &mut class) as usize;
            let desktop = ["Progman", "WorkerW", "Shell_TrayWnd"].contains(&String::from_utf16_lossy(&class[..n]).as_str());
            if main && !desktop && exe_of_window(w).is_some_and(|e| e.eq_ignore_ascii_case(&f.exe)) {
                f.found.push(w);
            }
            true.into()
        }
        let mut f = Find { exe: name.clone(), found: Vec::new() };
        unsafe {
            let _ = EnumWindows(Some(each), LPARAM(&mut f as *mut Find as isize));
            if f.found.is_empty() {
                return Err(format!("{name} has no window to close"));
            }
            f.found.iter().try_for_each(|w| PostMessageW(Some(*w), WM_CLOSE, Default::default(), Default::default())).map_err(|_| format!("Windows does not let this app close {name}"))
        }
    }

    /// "sleep", "shutdown" or "restart".
    pub fn power(op: &str) -> Result<(), String> {
        if cfg!(any(feature = "sim", test)) {
            println!("power {op}");
            return Ok(());
        }
        if op == "sleep" {
            let ok = unsafe { windows::Win32::System::Power::SetSuspendState(false, false, false) };
            return if ok { Ok(()) } else { Err("Windows did not go to sleep".into()) };
        }
        use std::os::windows::process::CommandExt;
        let how = if op == "restart" { "/r" } else { "/s" };
        std::process::Command::new("shutdown").args([how, "/t", "3"]).creation_flags(0x0800_0000).spawn().map(|_| ()).map_err(|e| e.to_string())
    }

    pub fn window(op: &str) -> Result<(), String> {
        let none = "no window is in front";
        unsafe {
            let w = GetForegroundWindow();
            let mut class = [0u16; 64];
            let n = GetClassNameW(w, &mut class) as usize;
            // closing the desktop would ask to shut Windows down
            if w.is_invalid() || ["Progman", "WorkerW", "Shell_TrayWnd"].contains(&String::from_utf16_lossy(&class[..n]).as_str()) {
                return Err(none.into());
            }
            let r = match op {
                "minimize" => {
                    let _ = ShowWindow(w, SW_MINIMIZE);
                    Ok(())
                }
                "maximize" => {
                    let _ = ShowWindow(w, if IsZoomed(w).as_bool() { SW_RESTORE } else { SW_MAXIMIZE });
                    Ok(())
                }
                "close" => PostMessageW(Some(w), WM_CLOSE, Default::default(), Default::default()),
                "top" => {
                    let on = GetWindowLongPtrW(w, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0;
                    SetWindowPos(w, Some(if on { HWND_NOTOPMOST } else { HWND_TOPMOST }), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE)
                }
                _ => return Err(format!("unknown window action {op}")),
            };
            r.map_err(|_| "Windows does not let this app change that window. It may run as administrator".into())
        }
    }

    pub fn click(button: &str, double: bool) -> Result<(), String> {
        let (down, up, x) = match button {
            "left" => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, 0),
            "right" => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, 0),
            "middle" => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, 0),
            "back" => (MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, 1),
            "forward" => (MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, 2),
            _ => return Err(format!("unknown mouse button {button}")),
        };
        for _ in 0..if double { 2 } else { 1 } {
            mouse(down, x);
            mouse(up, x);
        }
        Ok(())
    }

    pub fn beep() {
        let _ = unsafe { MessageBeep(MB_ICONINFORMATION) };
    }

    /// Windows calls this on its own threads: pass the news on and return at once. True = other devices.
    #[implement(IAudioEndpointVolumeCallback, IMMNotificationClient)]
    struct Listener(Sender<bool>);

    impl IAudioEndpointVolumeCallback_Impl for Listener_Impl {
        fn OnNotify(&self, _: *mut AUDIO_VOLUME_NOTIFICATION_DATA) -> windows::core::Result<()> {
            let _ = self.0.send(false);
            Ok(())
        }
    }

    impl IMMNotificationClient_Impl for Listener_Impl {
        fn OnDeviceStateChanged(&self, _: &PCWSTR, _: DEVICE_STATE) -> windows::core::Result<()> {
            Ok(())
        }
        fn OnDeviceAdded(&self, _: &PCWSTR) -> windows::core::Result<()> {
            Ok(())
        }
        fn OnDeviceRemoved(&self, _: &PCWSTR) -> windows::core::Result<()> {
            Ok(())
        }
        fn OnDefaultDeviceChanged(&self, _: EDataFlow, _: ERole, _: &PCWSTR) -> windows::core::Result<()> {
            let _ = self.0.send(true);
            Ok(())
        }
        fn OnPropertyValueChanged(&self, _: &PCWSTR, _: &PROPERTYKEY) -> windows::core::Result<()> {
            Ok(())
        }
    }

    /// Reports the volume now and after every change. Windows sends the changes, so nothing polls.
    pub fn watch_audio(f: impl Fn(Audio) + Send + 'static) {
        let _ = std::thread::Builder::new().name("audio".into()).spawn(move || {
            let Ok(en) = devices() else { return };
            let (tx, rx) = channel();
            let on_device: IMMNotificationClient = Listener(tx.clone()).into();
            let on_volume: IAudioEndpointVolumeCallback = Listener(tx).into();
            let _ = unsafe { en.RegisterEndpointNotificationCallback(&on_device) };
            loop {
                let (out, mics) = (endpoint(&en, eRender, eMultimedia), mics(&en));
                let all: Vec<_> = out.iter().chain(&mics).collect();
                all.iter().for_each(|v| drop(unsafe { v.RegisterControlChangeNotify(&on_volume) }));
                loop {
                    f(Audio {
                        volume: out.as_ref().and_then(|v| unsafe { v.GetMasterVolumeLevelScalar() }.ok()).map_or(0, |l| (l * 100.0).round() as u8),
                        muted: out.as_ref().is_some_and(|v| unsafe { v.GetMute() }.is_ok_and(|b| b.as_bool())),
                        mic_muted: all_muted(&mics),
                        output: default_id(&en, eRender, eMultimedia),
                        input: default_id(&en, eCapture, eMultimedia),
                    });
                    let Ok(mut other) = rx.recv() else { return };
                    if other {
                        std::thread::sleep(std::time::Duration::from_millis(300)); // they come in groups
                    }
                    while let Ok(d) = rx.try_recv() {
                        other |= d;
                    }
                    if other {
                        break;
                    }
                }
                all.iter().for_each(|v| drop(unsafe { v.UnregisterControlChangeNotify(&on_volume) }));
            }
        });
    }

    /// Reports what the player that the media keys control is playing, now and after every change. These are
    /// the same players Windows shows in its own volume panel.
    pub fn watch_media(f: impl Fn(super::Media) + Send + 'static) {
        use windows::Foundation::TypedEventHandler;
        use windows::Media::Control::{GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Now};
        use windows::Storage::Streams::DataReader;
        fn cover(s: &Session) -> Option<Vec<u8>> {
            let r = s.TryGetMediaPropertiesAsync().ok()?.join().ok()?.Thumbnail().ok()?.OpenReadAsync().ok()?.join().ok()?;
            let n = r.Size().ok()?.min(8_000_000) as u32;
            let d = DataReader::CreateDataReader(&r.GetInputStreamAt(0).ok()?).ok()?;
            let got = d.LoadAsync(n).ok()?.join().ok()?;
            let mut b = vec![0; got as usize];
            d.ReadBytes(&mut b).ok()?;
            Some(b)
        }
        let run = move || -> windows::core::Result<()> {
            let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            let m = Manager::RequestAsync()?.join()?;
            let (tx, rx) = channel();
            let t = tx.clone();
            m.CurrentSessionChanged(&TypedEventHandler::new(move |_, _| {
                let _ = t.send(true);
                Ok(())
            }))?;
            let mut last: (Vec<u8>, Option<std::sync::Arc<image::RgbaImage>>) = Default::default();
            loop {
                let s = m.GetCurrentSession().ok(); // none while no player is open
                let (t, u) = (tx.clone(), tx.clone());
                let on = s.as_ref().and_then(|s| {
                    s.PlaybackInfoChanged(&TypedEventHandler::new(move |_, _| {
                        let _ = t.send(false);
                        Ok(())
                    }))
                    .ok()
                });
                let on2 = s.as_ref().and_then(|s| {
                    s.MediaPropertiesChanged(&TypedEventHandler::new(move |_, _| {
                        let _ = u.send(false);
                        Ok(())
                    }))
                    .ok()
                });
                loop {
                    let info = s.as_ref().and_then(|s| s.TryGetMediaPropertiesAsync().ok()?.join().ok());
                    let bytes = s.as_ref().and_then(cover).unwrap_or_default();
                    if bytes != last.0 {
                        last.1 = crate::render::any_picture(&bytes).map(|i| std::sync::Arc::new(image::imageops::resize(&i, 160, (160 * i.height() / i.width().max(1)).max(1), image::imageops::FilterType::Triangle)));
                        last.0 = bytes;
                    }
                    f(super::Media {
                        playing: s.as_ref().is_some_and(|s| s.GetPlaybackInfo().and_then(|i| i.PlaybackStatus()).is_ok_and(|p| p == Now::Playing)),
                        title: info.as_ref().and_then(|i| i.Title().ok()).map(|t| t.to_string()).unwrap_or_default(),
                        artist: info.as_ref().and_then(|i| i.Artist().ok()).map(|t| t.to_string()).unwrap_or_default(),
                        cover: last.1.clone(),
                    });
                    let Ok(mut other) = rx.recv() else { return Ok(()) };
                    std::thread::sleep(std::time::Duration::from_millis(60)); // a new song brings several events
                    while let Ok(o) = rx.try_recv() {
                        other |= o;
                    }
                    if other {
                        break;
                    }
                }
                if let Some(s) = &s {
                    on.map(|t| s.RemovePlaybackInfoChanged(t));
                    on2.map(|t| s.RemoveMediaPropertiesChanged(t));
                }
            }
        };
        let _ = std::thread::Builder::new().name("media".into()).spawn(run);
    }

    /// How busy the graphics card is, 0 to 1: its 3D part, as the task manager shows it.
    pub fn gpu_load() -> Option<impl FnMut() -> f32> {
        use windows::Win32::System::Performance::*;
        struct Query(PDH_HQUERY, PDH_HCOUNTER);
        impl Drop for Query {
            fn drop(&mut self) {
                unsafe { PdhCloseQuery(self.0) };
            }
        }
        let mut q = Query(Default::default(), Default::default());
        unsafe {
            if PdhOpenQueryW(PCWSTR::null(), 0, &mut q.0) != 0 || PdhAddEnglishCounterW(q.0, windows::core::w!("\\GPU Engine(*engtype_3D)\\Utilization Percentage"), 0, &mut q.1) != 0 {
                return None;
            }
        }
        Some(move || unsafe {
            let q = &q;
            if PdhCollectQueryData(q.0) != 0 {
                return 0.0;
            }
            let (mut size, mut n) = (0u32, 0u32);
            PdhGetFormattedCounterArrayW(q.1, PDH_FMT_DOUBLE, &mut size, &mut n, None);
            let mut b = vec![0u64; size as usize / 8 + 1]; // u64 so it is aligned
            if size == 0 || PdhGetFormattedCounterArrayW(q.1, PDH_FMT_DOUBLE, &mut size, &mut n, Some(b.as_mut_ptr() as *mut _)) != 0 {
                return 0.0;
            }
            let all = std::slice::from_raw_parts(b.as_ptr() as *const PDH_FMT_COUNTERVALUE_ITEM_W, n as usize);
            (all.iter().map(|i| i.FmtValue.Anonymous.doubleValue).sum::<f64>() / 100.0).clamp(0.0, 1.0) as f32
        })
    }

    /// Milliseconds until a computer answers. None: it does not.
    pub fn ping(host: &str) -> Option<f32> {
        use std::net::ToSocketAddrs;
        use windows::Win32::NetworkManagement::IpHelper::{IcmpCloseHandle, IcmpCreateFile, IcmpSendEcho, ICMP_ECHO_REPLY};
        let ip = (host, 0).to_socket_addrs().ok()?.find_map(|a| match a { std::net::SocketAddr::V4(a) => Some(*a.ip()), _ => None })?;
        unsafe {
            let h = IcmpCreateFile().ok()?;
            let mut b = [0u64; 32];
            let n = IcmpSendEcho(h, u32::from_ne_bytes(ip.octets()), [0u8; 16].as_ptr() as *const _, 16, None, b.as_mut_ptr() as *mut _, 256, 1500);
            let _ = IcmpCloseHandle(h);
            let r = &*(b.as_ptr() as *const ICMP_ECHO_REPLY);
            (n > 0 && r.Status == 0).then_some(r.RoundTripTime as f32)
        }
    }

    /// The output in "dev:<id>". Anything else is the normal output.
    fn output(en: &IMMDeviceEnumerator, from: &str) -> windows::core::Result<IMMDevice> {
        match from.strip_prefix("dev:") {
            Some(id) => unsafe { en.GetDevice(PCWSTR(id.encode_utf16().chain([0]).collect::<Vec<u16>>().as_ptr())) },
            None => unsafe { en.GetDefaultAudioEndpoint(eRender, eMultimedia) },
        }
    }

    /// The loudest sample since the last call, 0 to 1. Windows measures this anyway, so it costs nothing.
    pub fn peak_meter(from: &str) -> Option<impl FnMut() -> f32> {
        use windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation;
        let (en, from) = (devices().ok()?, from.to_string());
        let mut found: Vec<IAudioMeterInformation> = Vec::new();
        let mut due = std::time::Instant::now();
        Some(move || {
            // programs start and end, and the normal output can change
            if std::time::Instant::now() >= due {
                due = std::time::Instant::now() + std::time::Duration::from_secs(2);
                found = match from.strip_prefix("app:") {
                    Some(app) => sessions().unwrap_or_default().into_iter().filter(|(n, _)| n.eq_ignore_ascii_case(app)).filter_map(|(_, v)| v.cast().ok()).collect(),
                    None => {
                        let d = if from == "mic" { unsafe { en.GetDefaultAudioEndpoint(eCapture, eConsole) } } else { output(&en, &from) };
                        d.and_then(|d| unsafe { d.Activate(CLSCTX_ALL, None) }).into_iter().collect()
                    }
                };
            }
            found.iter().filter_map(|m| unsafe { m.GetPeakValue() }.ok()).fold(0.0, f32::max)
        })
    }

    /// Hands over what an output or a program plays, as stereo at 48 kHz, about ten times a second until `heard`
    /// returns false. Nothing is recorded or kept.
    pub fn listen(from: &str, heard: &mut dyn FnMut(&[f32]) -> bool) -> Result<(), String> {
        use windows::Win32::Media::Audio::*;
        let en = devices().map_err(|e| e.message())?;
        loop {
            // a program: wait until it plays something
            let client = match from.strip_prefix("app:") {
                Some(app) => match session_pid(app) {
                    Some(pid) => app_client(pid),
                    None => {
                        if !heard(&[0.0; 48_000]) {
                            return Ok(());
                        }
                        std::thread::sleep(std::time::Duration::from_millis(500));
                        continue;
                    }
                },
                None => output(&en, from).and_then(|d| unsafe { d.Activate::<IAudioClient>(CLSCTX_ALL, None) }),
            }
            .map_err(|e| e.message())?;
            let was = default_id(&en, eRender, eMultimedia);
            // all channels of the output: Windows makes surround quieter when it turns that into stereo itself
            let mask = en_mask(&en, from);
            let all = mask.count_ones().max(1) as usize;
            let f = WAVEFORMATEXTENSIBLE {
                Format: WAVEFORMATEX { wFormatTag: 0xFFFE, nChannels: all as u16, nSamplesPerSec: 48000, nAvgBytesPerSec: 192_000 * all as u32, nBlockAlign: 4 * all as u16, wBitsPerSample: 32, cbSize: 22 },
                Samples: WAVEFORMATEXTENSIBLE_0 { wValidBitsPerSample: 32 },
                dwChannelMask: mask,
                SubFormat: windows::core::GUID::from_u128(0x00000003_0000_0010_8000_00aa00389b71), // float
            };
            let cap: IAudioCaptureClient = unsafe {
                client
                    .Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, 5_000_000, 0, &f as *const _ as *const WAVEFORMATEX, None)
                    .and_then(|_| client.GetService())
                    .and_then(|c| client.Start().map(|_| c))
            }
            .map_err(|e| e.message())?;
            let start = std::time::Instant::now();
            let mut looked = start;
            let mut frames = 0u64;
            let mut buf: Vec<f32> = Vec::new();
            let over = loop {
                buf.clear();
                let mut polls = 0;
                let ok = unsafe {
                    loop {
                        match cap.GetNextPacketSize() {
                            // what one program plays is only kept for a moment, so look often
                            Ok(0) if polls == 10 => break true,
                            Ok(0) => {
                                polls += 1;
                                std::thread::sleep(std::time::Duration::from_millis(10));
                                continue;
                            }
                            Ok(_) => {}
                            Err(_) => break false, // the device went away
                        }
                        let (mut data, mut n, mut flags) = (std::ptr::null_mut(), 0, 0);
                        if cap.GetBuffer(&mut data, &mut n, &mut flags, None, None).is_err() {
                            break false;
                        }
                        if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 {
                            buf.resize(buf.len() + n as usize * 2, 0.0);
                        } else {
                            fold(std::slice::from_raw_parts(data as *const f32, n as usize * all), mask, &mut buf);
                        }
                        let _ = cap.ReleaseBuffer(n);
                    }
                };
                frames += buf.len() as u64 / 2;
                // Windows sends nothing while nothing plays: fill in the silence
                let due = start.elapsed().as_millis() as u64 * 48;
                if due > frames + 12_000 {
                    buf.resize(buf.len() + (due - frames - 4800) as usize * 2, 0.0);
                    frames = due - 4800;
                }
                if !heard(&buf) {
                    break true;
                }
                // every 2 s: is this still the right output, or does the program still play?
                let mut gone = false;
                if looked.elapsed().as_secs() >= 2 {
                    looked = std::time::Instant::now();
                    gone = match from.strip_prefix("app:") {
                        Some(app) => session_pid(app).is_none(),
                        None => !from.starts_with("dev:") && default_id(&en, eRender, eMultimedia) != was,
                    };
                }
                if !ok || gone {
                    break false;
                }
            };
            let _ = unsafe { client.Stop() };
            if over {
                return Ok(());
            }
        }
    }

    /// Which speakers an output has, as Windows' bits. A program's sound has those of the normal output.
    fn en_mask(en: &IMMDeviceEnumerator, from: &str) -> u32 {
        use windows::Win32::Media::Audio::{IAudioClient, WAVEFORMATEXTENSIBLE};
        let mix = output(en, from).and_then(|d| unsafe { d.Activate::<IAudioClient>(CLSCTX_ALL, None)?.GetMixFormat() });
        let Ok(f) = mix else { return 3 };
        unsafe {
            let n = (*f).nChannels as u32;
            let mask = if (*f).wFormatTag == 0xFFFE { (*(f as *const WAVEFORMATEXTENSIBLE)).dwChannelMask } else { 0 };
            CoTaskMemFree(Some(f as *const _));
            if mask.count_ones() == n { mask } else if n == 1 { 4 } else if n == 2 { 3 } else { (1 << n) - 1 }
        }
    }

    /// Any number of speakers to stereo: front as it is, the others 3 dB less, no subwoofer.
    fn fold(samples: &[f32], mask: u32, out: &mut Vec<f32>) {
        let parts: Vec<(f32, f32)> = (0..32)
            .filter(|b| mask >> b & 1 == 1)
            .map(|b| match b {
                0 => (1.0, 0.0),
                1 => (0.0, 1.0),
                3 => (0.0, 0.0),
                2 | 8 | 11 | 13 | 16 if mask.count_ones() == 1 => (1.0, 1.0),
                2 | 8 | 11 | 13 | 16 => (0.707, 0.707),
                4 | 6 | 9 | 12 | 15 => (0.707, 0.0),
                _ => (0.0, 0.707),
            })
            .collect();
        for s in samples.chunks_exact(parts.len()) {
            let (l, r) = s.iter().zip(&parts).fold((0.0, 0.0), |a, (v, p)| (a.0 + v * p.0, a.1 + v * p.1));
            out.extend([l, r]);
        }
    }

    fn session_pid(app: &str) -> Option<u32> {
        sessions().ok()?.into_iter().find(|(n, _)| n.eq_ignore_ascii_case(app)).and_then(|(_, v)| unsafe { v.cast::<IAudioSessionControl2>().ok()?.GetProcessId().ok() })
    }

    /// What one program plays. Windows 10 version 2004 and newer.
    fn app_client(pid: u32) -> windows::core::Result<windows::Win32::Media::Audio::IAudioClient> {
        use windows::Win32::Media::Audio::*;
        use windows::Win32::System::Com::{StructuredStorage::PROPVARIANT, BLOB};
        use windows::Win32::System::Variant::VT_BLOB;
        #[implement(IActivateAudioInterfaceCompletionHandler, windows::Win32::System::Com::IAgileObject)]
        struct Ready(Sender<()>);
        impl IActivateAudioInterfaceCompletionHandler_Impl for Ready_Impl {
            fn ActivateCompleted(&self, _: windows::core::Ref<IActivateAudioInterfaceAsyncOperation>) -> windows::core::Result<()> {
                let _ = self.0.send(());
                Ok(())
            }
        }
        impl windows::Win32::System::Com::IAgileObject_Impl for Ready_Impl {}
        unsafe {
            let mut p = AUDIOCLIENT_ACTIVATION_PARAMS { ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK, ..Default::default() };
            p.Anonymous.ProcessLoopbackParams = AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS { TargetProcessId: pid, ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE };
            // it points at `p`, so it must never free what it holds
            let mut v = std::mem::ManuallyDrop::new(PROPVARIANT::default());
            let inner = &mut *v.Anonymous.Anonymous;
            inner.vt = VT_BLOB;
            inner.Anonymous.blob = BLOB { cbSize: std::mem::size_of_val(&p) as u32, pBlobData: &mut p as *mut _ as *mut u8 };
            let (tx, rx) = channel();
            let h: IActivateAudioInterfaceCompletionHandler = Ready(tx).into();
            let op = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, &IAudioClient::IID, Some(&*v as *const PROPVARIANT), &h)?;
            let _ = rx.recv_timeout(std::time::Duration::from_secs(3));
            let (mut r, mut c) = (windows::core::HRESULT(0), None);
            op.GetActivateResult(&mut r, &mut c)?;
            r.ok()?;
            c.ok_or(windows::core::Error::empty())?.cast()
        }
    }

    /// A program and everything it starts. All of it ends when this is dropped, or when the app does.
    pub struct Group(windows::Win32::Foundation::HANDLE);
    unsafe impl Send for Group {}

    impl Group {
        pub fn start(c: &mut std::process::Command) -> std::io::Result<(Group, std::process::Child)> {
            use std::os::windows::{io::AsRawHandle, process::CommandExt};
            use windows::Win32::System::JobObjects::{AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE};
            let job = unsafe {
                let job = Group(CreateJobObjectW(None, PCWSTR::null())?);
                let mut i = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
                i.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                SetInformationJobObject(job.0, JobObjectExtendedLimitInformation, &i as *const _ as *const _, std::mem::size_of_val(&i) as u32)?;
                job
            };
            let mut child = c.creation_flags(0x0800_0000).spawn()?; // no console window
            if let Err(e) = unsafe { AssignProcessToJobObject(job.0, windows::Win32::Foundation::HANDLE(child.as_raw_handle())) } {
                let _ = child.kill();
                return Err(e.into());
            }
            Ok((job, child))
        }
    }

    impl Drop for Group {
        fn drop(&mut self) {
            let _ = unsafe { CloseHandle(self.0) };
        }
    }

    pub fn is_removable(drive: &std::path::Path) -> bool {
        let w: Vec<u16> = drive.to_string_lossy().encode_utf16().chain([0]).collect();
        unsafe { windows::Win32::Storage::FileSystem::GetDriveTypeW(PCWSTR(w.as_ptr())) == 2 }
    }

    /// What `type_keys` sends for a deck action: scan codes (with 0x100 for the extended ones), which games
    /// understand too, or Windows' own codes for media keys.
    #[derive(Debug, PartialEq, Clone, Copy)]
    pub enum Stroke {
        Scan(u16),
        Vk(u16),
        Char(u16),
    }

    /// USB keyboard code 0x04 and up -> scan code. 0: there is none.
    const SCAN: [u16; 0x70] = [
        0x1E, 0x30, 0x2E, 0x20, 0x12, 0x21, 0x22, 0x23, 0x17, 0x24, 0x25, 0x26, 0x32, 0x31, 0x18, 0x19, 0x10, 0x13, 0x1F, 0x14, 0x16, 0x2F, 0x11, 0x2D, 0x15, 0x2C, // A-Z
        0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0A, 0x0B, // 1-0
        0x1C, 0x01, 0x0E, 0x0F, 0x39, 0x0C, 0x0D, 0x1A, 0x1B, 0x2B, 0x2B, 0x27, 0x28, 0x29, 0x33, 0x34, 0x35, 0x3A, // Enter ... Caps Lock
        0x3B, 0x3C, 0x3D, 0x3E, 0x3F, 0x40, 0x41, 0x42, 0x43, 0x44, 0x57, 0x58, // F1-F12
        0x137, 0x46, 0, 0x152, 0x147, 0x149, 0x153, 0x14F, 0x151, 0x14D, 0x14B, 0x150, 0x148, // Print Screen ... Up
        0x145, 0x135, 0x37, 0x4A, 0x4E, 0x11C, 0x4F, 0x50, 0x51, 0x4B, 0x4C, 0x4D, 0x47, 0x48, 0x49, 0x52, 0x53, 0x56, 0x15D, 0, 0, // number pad, <>, Menu
        0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6A, 0x6B, 0x6C, 0x6D, 0x6E, 0x76, // F13-F24
    ];
    const MODS: [u16; 8] = [0x1D, 0x2A, 0x38, 0x15B, 0x11D, 0x36, 0x138, 0x15C];

    pub fn strokes(blob: &[u8]) -> Result<Vec<Stroke>, String> {
        match blob {
            [1, mods, keys @ ..] => {
                let mut v: Vec<Stroke> = (0..8).filter(|b| mods >> b & 1 == 1).map(|b| Stroke::Scan(MODS[b])).collect();
                for k in keys.iter().filter(|k| **k != 0) {
                    v.push(match (k, (*k as usize).checked_sub(4).and_then(|i| SCAN.get(i))) {
                        (0x48, _) => Stroke::Vk(0x13), // Pause has no scan code of its own
                        (_, Some(&s)) if s != 0 => Stroke::Scan(s),
                        _ => return Err("this key only works with the cable".into()),
                    });
                }
                Ok(v)
            }
            [2, lo, hi, ..] => Ok(vec![Stroke::Vk(match u16::from_le_bytes([*lo, *hi]) {
                0xE9 => 0xAF,
                0xEA => 0xAE,
                0xE2 => 0xAD,
                0xCD => 0xB3,
                0xB5 => 0xB0,
                0xB6 => 0xB1,
                0xB7 => 0xB2,
                0x192 => 0xB7,
                0x194 => 0xB6,
                0x223 => 0xAC,
                _ => return Err("this key only works with the cable".into()),
            })]),
            [3, text @ ..] => Ok(text.iter().map(|c| Stroke::Char(*c as u16)).collect()),
            _ => Ok(Vec::new()),
        }
    }

    /// Presses (1), lets go of (0) or taps (2) the keys of a deck action on this computer.
    pub fn type_keys(phase: u8, blob: &[u8]) -> Result<(), String> {
        use windows::Win32::UI::Input::KeyboardAndMouse::{INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE, KEYEVENTF_UNICODE, VIRTUAL_KEY};
        let keys = strokes(blob)?;
        if cfg!(feature = "sim") {
            // a test must not type on somebody's desktop
            println!("keys {phase} {keys:?}");
            return Ok(());
        }
        let one = |k: &Stroke, up: bool| {
            let (vk, scan, mut flags) = match *k {
                Stroke::Scan(s) => (0, s & 0xFF, KEYEVENTF_SCANCODE | if s & 0x100 != 0 { KEYEVENTF_EXTENDEDKEY } else { KEYBD_EVENT_FLAGS(0) }),
                Stroke::Vk(v) => (v, 0, KEYBD_EVENT_FLAGS(0)),
                Stroke::Char(0x0A) => (0x0D, 0, KEYBD_EVENT_FLAGS(0)),
                Stroke::Char(c) => (0, c, KEYEVENTF_UNICODE),
            };
            if up {
                flags |= KEYEVENTF_KEYUP;
            }
            INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(vk), wScan: scan, dwFlags: flags, ..Default::default() } } }
        };
        let send = |v: &[INPUT]| match unsafe { SendInput(v, std::mem::size_of::<INPUT>() as i32) } as usize == v.len() {
            true => Ok(()),
            false => Err("Windows did not let the app press that key".to_string()),
        };
        if blob.first() == Some(&3) {
            return send(&keys.iter().flat_map(|k| [one(k, false), one(k, true)]).collect::<Vec<_>>());
        }
        if phase != 0 {
            send(&keys.iter().map(|k| one(k, false)).collect::<Vec<_>>())?;
        }
        if phase == 2 {
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        if phase != 1 {
            send(&keys.iter().rev().map(|k| one(k, true)).collect::<Vec<_>>())?;
        }
        Ok(())
    }

    /// Moves the speakers' volume by 1% and back.
    #[cfg(test)]
    pub fn nudge_audio() {
        let en = devices().unwrap();
        let v = endpoint(&en, eRender, eMultimedia).unwrap();
        unsafe {
            let l = v.GetMasterVolumeLevelScalar().unwrap();
            v.SetMasterVolumeLevelScalar(if l < 0.5 { l + 0.01 } else { l - 0.01 }, std::ptr::null()).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(100));
            v.SetMasterVolumeLevelScalar(l, std::ptr::null()).unwrap();
        }
    }

    pub fn audio_apps() -> Vec<String> {
        let mut v: Vec<String> = sessions().unwrap_or_default().into_iter().map(|(n, _)| n).collect();
        v.sort_by_key(|n| n.to_lowercase());
        v.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
        v
    }

    #[cfg(test)]
    pub fn app_level(app: &str) -> Option<f32> {
        let (_, v) = sessions().ok()?.into_iter().find(|(n, _)| n.eq_ignore_ascii_case(app))?;
        unsafe { v.GetMasterVolume().ok() }
    }

    pub fn scroll(amount: i32, horizontal: bool) {
        mouse(if horizontal { MOUSEEVENTF_HWHEEL } else { MOUSEEVENTF_WHEEL }, amount * 120);
    }

    fn mouse(flags: MOUSE_EVENT_FLAGS, data: i32) {
        let input = INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    mouseData: data as u32,
                    dwFlags: flags,
                    ..Default::default()
                },
            },
        };
        unsafe { SendInput(&[input], std::mem::size_of::<INPUT>() as i32) };
    }
}

#[cfg(all(test, windows))]
use win::{app_level, nudge_audio, strokes, Stroke};
#[cfg(windows)]
pub use win::{gpu_load, listen, peak_meter, ping, close_app, power, program_icon, running, Group, is_removable, type_keys, watch_media, idle, locked, click, play, sound_devices, use_device, window, app_muted, app_volume, audio_apps, beep, scroll, toggle_mic, watch_audio, watch_foreground};

#[cfg(target_os = "macos")]
mod other {
    /// A program that ends when this is dropped.
    pub struct Group(u32);
    impl Group {
        pub fn start(c: &mut std::process::Command) -> std::io::Result<(Group, std::process::Child)> {
            c.spawn().map(|p| (Group(p.id()), p))
        }
    }
    impl Drop for Group {
        fn drop(&mut self) {
            let _ = std::process::Command::new("kill").arg(self.0.to_string()).status();
        }
    }

    use std::process::{Command, Stdio};
    use std::sync::atomic::Ordering;
    use std::time::Duration;

    /// Runs a program and returns what it printed.
    fn ask(program: &str, args: &[&str]) -> Result<String, String> {
        let o = Command::new(program).args(args).stdin(Stdio::null()).output().map_err(|e| e.to_string())?;
        if o.status.success() { Ok(String::from_utf8_lossy(&o.stdout).trim().to_string()) } else { Err(String::from_utf8_lossy(&o.stderr).trim().to_string()) }
    }
    fn script(s: &str) -> Result<String, String> {
        ask("/usr/bin/osascript", &["-e", s])
    }

    mod mac {
        use std::ffi::c_void;
        use objc2_app_kit::{NSRunningApplication, NSWorkspace};
        /// The name in the Dock.
        fn name(a: &NSRunningApplication) -> String {
            a.localizedName().map(|n| n.to_string()).unwrap_or_default()
        }
        pub fn front() -> Option<String> {
            NSWorkspace::sharedWorkspace().frontmostApplication().map(|a| name(&a)).filter(|n| !n.is_empty())
        }
        pub fn running(app: &str) -> bool {
            NSWorkspace::sharedWorkspace().runningApplications().iter().any(|a| name(&a).eq_ignore_ascii_case(app))
        }
        pub fn close(app: &str, force: bool) -> bool {
            let mut any = false;
            for a in NSWorkspace::sharedWorkspace().runningApplications().iter().filter(|a| name(a).eq_ignore_ascii_case(app)) {
                any |= if force { a.forceTerminate() } else { a.terminate() };
            }
            any
        }
        #[link(name = "CoreGraphics", kind = "framework")]
        extern "C" {
            fn CGEventSourceSecondsSinceLastEventType(state: i32, kind: u32) -> f64;
            fn CGSessionCopyCurrentDictionary() -> *const c_void;
        }
        #[link(name = "CoreFoundation", kind = "framework")]
        extern "C" {
            fn CFStringCreateWithCString(alloc: *const c_void, s: *const std::ffi::c_char, encoding: u32) -> *const c_void;
            fn CFDictionaryGetValue(dict: *const c_void, key: *const c_void) -> *const c_void;
            fn CFGetTypeID(o: *const c_void) -> usize;
            fn CFBooleanGetTypeID() -> usize;
            fn CFBooleanGetValue(o: *const c_void) -> u8;
            fn CFRelease(o: *const c_void);
        }
        /// Is the lock screen up? macOS only mentions it while it is.
        pub fn locked() -> bool {
            unsafe {
                let d = CGSessionCopyCurrentDictionary();
                if d.is_null() {
                    return true;
                }
                let k = CFStringCreateWithCString(std::ptr::null(), c"CGSSessionScreenIsLocked".as_ptr(), 0x0800_0100);
                let v = if k.is_null() { std::ptr::null() } else { CFDictionaryGetValue(d, k) };
                let locked = !v.is_null() && (CFGetTypeID(v) != CFBooleanGetTypeID() || CFBooleanGetValue(v) != 0);
                if !k.is_null() {
                    CFRelease(k);
                }
                CFRelease(d);
                locked
            }
        }
        pub fn idle() -> Option<std::time::Duration> {
            // any input, of the whole session
            std::time::Duration::try_from_secs_f64(unsafe { CGEventSourceSecondsSinceLastEventType(0, u32::MAX) }).ok()
        }
    }
    pub use mac::{idle, locked};

    /// "Safari", "Safari.app" and a full path all mean the same program.
    fn app_name(a: &str) -> &str {
        let a = a.trim().trim_end_matches('/');
        a.rsplit('/').next().unwrap_or(a).trim_end_matches(".app")
    }
    /// The name of the program in front whenever it changes.
    pub fn watch_foreground(f: impl Fn(String) + Send + Sync + 'static) {
        let _ = std::thread::Builder::new().name("front-app".into()).spawn(move || {
            let mut last = String::new();
            loop {
                std::thread::sleep(Duration::from_millis(700));
                if let Some(n) = mac::front().filter(|n| *n != last && n != "Mac Deck") {
                    last = n.clone();
                    f(n);
                }
            }
        });
    }
    pub fn app_volume(_: &str, _: i32) -> Result<(), String> {
        Err("macOS has no volume per program".into())
    }
    pub fn audio_apps() -> Vec<String> {
        Vec::new()
    }
    pub fn scroll(_: i32, _: bool) {}
    pub fn app_muted(_: &str) -> bool {
        false
    }
    const ONLY: &str = "this action only works on Windows so far";
    pub fn click(_: &str, _: bool) -> Result<(), String> {
        Err(ONLY.into())
    }
    pub fn window(_: &str) -> Result<(), String> {
        Err(ONLY.into())
    }
    pub fn close_app(app: &str, force: bool) -> Result<(), String> {
        let app = if app.is_empty() { mac::front().ok_or("no program is in front")? } else { app_name(app).to_string() };
        if mac::close(&app, force) { Ok(()) } else { Err(format!("{app} is not running")) }
    }
    pub fn power(op: &str) -> Result<(), String> {
        if cfg!(feature = "sim") {
            println!("power {op}");
            return Ok(());
        }
        match op {
            "sleep" => ask("/usr/bin/pmset", &["sleepnow"]),
            "shutdown" => script("tell application \"System Events\" to shut down"),
            _ => script("tell application \"System Events\" to restart"),
        }
        .map(|_| ())
    }
    pub fn program_icon(_: &str) -> Option<image::RgbaImage> {
        None
    }
    pub fn running(app: &str) -> bool {
        mac::running(app_name(app))
    }
    /// Plays a file with macOS's own player. It cannot fade.
    pub fn play(path: &str, how: &super::Play, stop: &std::sync::atomic::AtomicBool) -> Result<(), String> {
        if !std::path::Path::new(path).is_file() {
            return Err("the sound file does not exist".into());
        }
        loop {
            let mut p = Command::new("/usr/bin/afplay").args(["-v", &format!("{:.2}", how.volume.min(100) as f32 / 100.0), path]).stderr(Stdio::null()).spawn().map_err(|e| e.to_string())?;
            let end = loop {
                if stop.load(Ordering::Relaxed) {
                    let _ = p.kill();
                    let _ = p.wait();
                    return Ok(());
                }
                if let Some(s) = p.try_wait().map_err(|e| e.to_string())? {
                    break s;
                }
                std::thread::sleep(Duration::from_millis(40));
            };
            if !end.success() {
                return Err("macOS cannot play this file".into());
            }
            if !how.repeat {
                return Ok(());
            }
        }
    }
    pub fn sound_devices(_: bool) -> Vec<(String, String)> {
        Vec::new()
    }
    pub fn use_device(_: &str, _: bool) -> Result<(), String> {
        Err(ONLY.into())
    }
    static MIC: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(75);
    static LOOK: std::sync::OnceLock<std::sync::Mutex<std::sync::mpsc::Sender<()>>> = std::sync::OnceLock::new();
    /// macOS has no switch for this, so the input volume goes to 0 and back to what it was.
    pub fn toggle_mic() -> Result<(), String> {
        let now = volumes().ok_or("macOS does not say how loud the microphone is")?;
        if !now.mic_muted {
            MIC.store(now.mic.max(1), Ordering::Relaxed);
        }
        script(&format!("set volume input volume {}", if now.mic_muted { MIC.load(Ordering::Relaxed) } else { 0 }))?;
        if let Some(l) = LOOK.get() {
            let _ = l.lock().unwrap().send(());
        }
        Ok(())
    }
    struct Volumes {
        volume: u8,
        muted: bool,
        mic: u8,
        mic_muted: bool,
    }
    fn volumes() -> Option<Volumes> {
        Some(read_volumes(&script("get volume settings").ok()?))
    }
    /// From a line such as: output volume:50, input volume:75, alert volume:100, output muted:false
    fn read_volumes(s: &str) -> Volumes {
        let get = |n: &str| s.split(", ").find_map(|p| p.strip_prefix(n)).map(str::to_string);
        let mic = get("input volume:").and_then(|v| v.parse().ok());
        Volumes { volume: get("output volume:").and_then(|v| v.parse().ok()).unwrap_or(0), muted: get("output muted:").as_deref() == Some("true"), mic: mic.unwrap_or(75), mic_muted: mic == Some(0) }
    }
    pub fn watch_audio(f: impl Fn(super::Audio) + Send + 'static) {
        let (tx, rx) = std::sync::mpsc::channel();
        let _ = LOOK.set(std::sync::Mutex::new(tx));
        let _ = std::thread::Builder::new().name("audio".into()).spawn(move || {
            let mut last = None;
            loop {
                if let Some(v) = volumes() {
                    let now = (v.volume, v.muted, v.mic_muted);
                    if last != Some(now) {
                        last = Some(now);
                        f(super::Audio { volume: v.volume, muted: v.muted, mic_muted: v.mic_muted, output: String::new(), input: String::new() });
                    }
                }
                let _ = rx.recv_timeout(Duration::from_secs(2));
            }
        });
    }
    /// macOS does not tell programs what is playing, but Spotify and Music can be asked.
    pub fn watch_media(f: impl Fn(super::Media) + Send + 'static) {
        let _ = std::thread::Builder::new().name("media".into()).spawn(move || {
            let mut last = (String::new(), String::new());
            let mut cover = None;
            loop {
                let app = ["Spotify", "Music"].into_iter().find(|a| mac::running(a));
                let art = if app == Some("Spotify") { "artwork url of current track" } else { "\"\"" };
                let now = app.and_then(|a| script(&format!("tell application \"{a}\" to return (player state as string) & linefeed & (name of current track) & linefeed & (artist of current track) & linefeed & ({art})")).ok()).unwrap_or_default();
                if now != last.0 {
                    let l: Vec<&str> = now.lines().collect();
                    let get = |i: usize| l.get(i).unwrap_or(&"").to_string();
                    if get(3) != last.1 {
                        last.1 = get(3);
                        cover = super::fetch(&last.1).ok().and_then(|b| crate::render::any_picture(&b)).map(std::sync::Arc::new);
                    }
                    f(super::Media { playing: get(0) == "playing", title: get(1), artist: get(2), cover: cover.clone() });
                    last.0 = now;
                }
                std::thread::sleep(Duration::from_secs(2));
            }
        });
    }
    pub fn gpu_load() -> Option<fn() -> f32> {
        None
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
        let o = ask("/sbin/ping", &["-n", "-c", "1", "-t", "2", host]).ok()?;
        o.split("time=").nth(1)?.split_whitespace().next()?.parse().ok()
    }

    #[cfg(test)]
    mod tests {
        #[test]
        fn mac_volumes() {
            let v = super::read_volumes("output volume:44, input volume:0, alert volume:100, output muted:true");
            assert_eq!((v.volume, v.muted, v.mic_muted), (44, true, true));
            let v = super::read_volumes("output volume:missing value, input volume:missing value, alert volume:100, output muted:missing value");
            assert_eq!((v.volume, v.muted, v.mic_muted), (0, false, false));
            assert_eq!(super::app_name("/Applications/Visual Studio Code.app/"), "Visual Studio Code");
        }

        /// Looks at this Mac. Changes nothing.
        #[test]
        #[ignore]
        fn asks_this_mac() {
            println!("in front: {:?}, idle: {:?}, Finder runs: {}", super::mac::front(), super::idle(), super::running("Finder"));
            println!("locked: {}", super::locked());
            println!("volumes: {:?}", super::script("get volume settings"));
            println!("ping: {:?}", super::ping("127.0.0.1"));
            assert!(super::ping("127.0.0.1").is_some());
        }
    }
    pub fn type_keys(_: u8, _: &[u8]) -> Result<(), String> {
        Err("without the cable this only works on Windows so far".into())
    }
    pub fn beep() {
        let _ = Command::new("/usr/bin/afplay").arg("/System/Library/Sounds/Glass.aiff").spawn();
    }
}
#[cfg(target_os = "linux")]
#[path = "linux.rs"]
mod other;
/// Undoes the %20 in the address of a file.
#[cfg(target_os = "linux")]
fn unescape(p: &str) -> String {
    let b = p.as_bytes();
    let (mut out, mut i) = (Vec::new(), 0);
    while i < b.len() {
        let code = (b[i] == b'%').then(|| p.get(i + 1..i + 3)).flatten().and_then(|h| u8::from_str_radix(h, 16).ok());
        out.push(code.unwrap_or(b[i]));
        i += if code.is_some() { 3 } else { 1 };
    }
    String::from_utf8_lossy(&out).into_owned()
}
#[cfg(not(windows))]
pub use other::{gpu_load, listen, peak_meter, ping, close_app, power, program_icon, running, Group, type_keys, watch_media, idle, locked, click, play, sound_devices, use_device, window, app_muted, app_volume, audio_apps, beep, scroll, toggle_mic, watch_audio, watch_foreground};

#[cfg(all(test, windows))]
mod tests {
    use super::Stroke::*;

    #[test]
    fn keys_without_a_cable() {
        // Ctrl + Shift + M, then right arrow, F13 and Num Enter
        assert_eq!(super::strokes(&[1, 3, 0x10]).unwrap(), [Scan(0x1D), Scan(0x2A), Scan(0x32)]);
        assert_eq!(super::strokes(&[1, 0, 0x4F, 0x68, 0x58]).unwrap(), [Scan(0x14D), Scan(0x64), Scan(0x11C)]);
        assert_eq!(super::strokes(&[2, 0xCD, 0]).unwrap(), [Vk(0xB3)]);
        assert_eq!(super::strokes(&[3, b'H', b'i']).unwrap(), [Char(72), Char(105)]);
        assert!(super::strokes(&[2, 0x6F, 0]).is_err());
    }

    /// Prints whether something is playing. Changes nothing.
    #[test]
    #[ignore]
    fn reports_playing() {
        let (tx, rx) = std::sync::mpsc::channel();
        super::watch_media(move |p| {
            let _ = tx.send(p);
        });
        let m = rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap();
        println!("playing: {}, a title: {}, an artist: {}, cover: {:?}", m.playing, !m.title.is_empty(), !m.artist.is_empty(), m.cover.map(|c| c.dimensions()));
    }

    /// Sets the default output to what it already is, and plays a Windows sound silently.
    #[test]
    #[ignore]
    fn devices_and_sounds() {
        use std::sync::atomic::AtomicBool;
        for input in [false, true] {
            println!("{:?}", super::sound_devices(input).iter().map(|d| &d.1).collect::<Vec<_>>());
        }
        let (tx, rx) = std::sync::mpsc::channel();
        super::watch_audio(move |a| {
            let _ = tx.send(a);
        });
        let a = rx.recv_timeout(std::time::Duration::from_secs(3)).unwrap();
        assert!(super::sound_devices(false).iter().any(|d| d.0 == a.output));
        super::use_device(&a.output, false).unwrap();
        assert!(super::use_device("nope", false).is_err());
        // each on its own thread, as the app does it
        let play = |file: &'static str, stop: bool| {
            let t = std::time::Instant::now();
            let r = std::thread::spawn(move || super::play(file, &super::Play::default(), &AtomicBool::new(stop))).join().unwrap();
            println!("{file}: {r:?} after {} ms", t.elapsed().as_millis());
            r
        };
        play(r"C:\Windows\Media\tada.wav", false).unwrap();
        play(r"C:\Windows\Media\tada.wav", true).unwrap();
        // named device, loop, stopped after a second with a half second fade
        let stop = std::sync::Arc::new(AtomicBool::new(false));
        let (s, dev) = (stop.clone(), a.output.clone());
        let t = std::thread::spawn(move || super::play(r"C:\Windows\Media\ding.wav", &super::Play { repeat: true, fade_in: 0.2, fade_out: 0.5, device: dev, ..Default::default() }, &s));
        std::thread::sleep(std::time::Duration::from_secs(3));
        assert!(!t.is_finished());
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        let now = std::time::Instant::now();
        t.join().unwrap().unwrap();
        println!("faded out in {} ms", now.elapsed().as_millis());
        assert!(super::play(r"C:\Windows\Media\ding.wav", &super::Play { device: "{0.0.0.00000000}.{nope}".into(), ..Default::default() }, &AtomicBool::new(false)).is_err());
        assert!(play("none.mp3", false).is_err());
    }

    /// Moves the system volume by 1% for a moment, then puts it back.
    #[test]
    #[ignore]
    fn reports_audio() {
        let (tx, rx) = std::sync::mpsc::channel();
        super::watch_audio(move |a| {
            let _ = tx.send(a);
        });
        let wait = std::time::Duration::from_secs(3);
        let a = rx.recv_timeout(wait).unwrap();
        super::nudge_audio();
        println!("{a:?}, then {:?}, then {:?}", rx.recv_timeout(wait).unwrap(), rx.recv_timeout(wait).unwrap());
    }

    #[test]
    #[ignore] // only true while somebody is using this computer
    fn is_not_locked() {
        assert!(!super::locked());
    }

    #[test]
    fn commands_and_closing() {
        super::command("exit 0", false).unwrap();
        assert!(super::command("exit 3", false).is_err());
        let exe = std::env::temp_dir().join("macdeck-test-app.exe");
        std::fs::copy(r"C:\Windows\System32\PING.EXE", &exe).unwrap();
        let mut p = std::process::Command::new(&exe).args(["-n", "30", "127.0.0.1"]).stdout(std::process::Stdio::null()).spawn().unwrap();
        assert!(super::running("macdeck-test-app.exe"));
        assert!(super::close_app("macdeck-test-app.exe", false).is_err()); // it has no window
        super::close_app("macdeck-test-app.exe", true).unwrap();
        p.wait().unwrap();
        assert!(!super::running("macdeck-test-app.exe"));
        let _ = std::fs::remove_file(exe);
        let i = super::program_icon(r"C:\Windows\System32\notepad.exe").unwrap();
        assert!(i.width() >= 32 && i.pixels().any(|p| p[3] > 200));
    }

    /// Needs a program with sound open. Run with: cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn app_volume_moves_and_returns() {
        let apps = super::audio_apps();
        println!("sound open in: {apps:?}");
        let a = apps.first().expect("nothing has sound open");
        for change in [-2, 2] {
            super::app_volume(a, change).unwrap();
            println!("{a} {change:+}: {:?}", super::app_level(a));
        }
        assert!(super::app_volume("not-running.exe", 2).is_err());
    }
}
