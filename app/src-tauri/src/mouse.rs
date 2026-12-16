//! Records what the mouse does and does it again. A recording is a small JSON file next to the pictures.

use serde::{Deserialize, Serialize};
use std::sync::atomic::AtomicBool;

/// [milliseconds since the start, what, x, y, wheel]. x and y go from 0 to 65535 over all screens together.
/// What: 0 only moves; then down and up of left 1 2, right 3 4, middle 5 6, back 7 8, forward 9 10; 11 wheel, 12 sideways.
pub type Event = [i32; 5];

#[derive(Serialize, Deserialize, Default, Debug, PartialEq)]
pub struct Recording {
    /// How long it is, which may be more than the time of the last event.
    pub ms: u32,
    pub events: Vec<Event>,
}

pub const LONGEST_MS: u32 = 10 * 60_000;
const MOST: usize = 60_000;

impl Recording {
    /// It may come from somebody else's file.
    pub fn read(data: &[u8]) -> Result<Recording, String> {
        let r: Recording = serde_json::from_slice(data).map_err(|_| "The mouse recording cannot be read")?;
        let mut last = 0;
        let fine = r.ms <= LONGEST_MS
            && r.events.len() <= MOST
            && r.events.iter().all(|[t, what, x, y, wheel]| {
                let ok = *t >= last && *t <= r.ms as i32 && (0..=12).contains(what) && (0..=65535).contains(x) && (0..=65535).contains(y) && wheel.abs() <= 12_000;
                last = *t;
                ok
            });
        if fine { Ok(r) } else { Err("The mouse recording cannot be read".into()) }
    }

    pub fn clicks(&self) -> usize {
        self.events.iter().filter(|e| matches!(e[1], 1 | 3 | 5 | 7 | 9)).count()
    }
}

#[cfg(windows)]
pub use win::{play, record};

#[cfg(not(windows))]
pub fn record() -> Result<Recording, String> {
    Err("this action only works on Windows so far".into())
}
#[cfg(not(windows))]
pub fn play(_: &Recording, _: u32, _: u32, _: &AtomicBool) -> Result<(), String> {
    Err("this action only works on Windows so far".into())
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::cell::RefCell;
    use std::sync::atomic::Ordering;
    use std::time::{Duration, Instant};
    use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Input::KeyboardAndMouse::*;
    use windows::Win32::UI::WindowsAndMessaging::*;

    /// Left, top, width and height of all screens together.
    fn screens() -> (i32, i32, i32, i32) {
        unsafe { (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN), GetSystemMetrics(SM_CXVIRTUALSCREEN).max(1), GetSystemMetrics(SM_CYVIRTUALSCREEN).max(1)) }
    }

    /// Rounded up, because Windows rounds down on the way back.
    fn share(at: i32, from: i32, size: i32) -> i32 {
        (((at - from).clamp(0, size - 1) as i64 * 65536 + size as i64 - 1) / size as i64).min(65535) as i32
    }

    struct Tape {
        start: Instant,
        screens: (i32, i32, i32, i32),
        events: Vec<Event>,
    }
    thread_local!(static TAPE: RefCell<Option<Tape>> = const { RefCell::new(None) });

    unsafe extern "system" fn hook(code: i32, what: WPARAM, p: LPARAM) -> LRESULT {
        if code >= 0 {
            let i = &*(p.0 as *const MSLLHOOKSTRUCT);
            let high = (i.mouseData >> 16) as u16;
            let kind = match what.0 as u32 {
                WM_MOUSEMOVE => Some(0),
                WM_LBUTTONDOWN => Some(1),
                WM_LBUTTONUP => Some(2),
                WM_RBUTTONDOWN => Some(3),
                WM_RBUTTONUP => Some(4),
                WM_MBUTTONDOWN => Some(5),
                WM_MBUTTONUP => Some(6),
                WM_XBUTTONDOWN => Some(if high == 1 { 7 } else { 9 }),
                WM_XBUTTONUP => Some(if high == 1 { 8 } else { 10 }),
                WM_MOUSEWHEEL => Some(11),
                WM_MOUSEHWHEEL => Some(12),
                _ => None,
            };
            TAPE.with_borrow_mut(|t| {
                let (Some(t), Some(kind)) = (t, kind) else { return };
                let ms = t.start.elapsed().as_millis() as i32;
                // about 60 places a second are enough
                let dense = kind == 0 && t.events.last().is_some_and(|l| l[1] == 0 && ms - l[0] < 16);
                if t.events.len() >= MOST {
                    return;
                }
                let (x, y, w, h) = t.screens;
                let e = [ms, kind, share(i.pt.x, x, w), share(i.pt.y, y, h), if kind >= 11 { high as i16 as i32 } else { 0 }];
                match t.events.last_mut().filter(|_| dense) {
                    // keeps its time, so a steady movement does not push itself ahead for ever
                    Some(l) => (l[2], l[3]) = (e[2], e[3]),
                    None => t.events.push(e),
                }
            });
        }
        CallNextHookEx(None, code, what, p)
    }

    fn esc() -> bool {
        unsafe { GetAsyncKeyState(VK_ESCAPE.0 as i32) as u16 & 0x8000 != 0 }
    }

    /// Until Esc is pressed, which no other program gets to see meanwhile. Blocks.
    pub fn record() -> Result<Recording, String> {
        if cfg!(feature = "sim") {
            // a simulated app must not watch the person at the computer
            std::thread::sleep(Duration::from_secs(1));
            return Ok(Recording { ms: 900, events: vec![[0, 0, 100, 100, 0], [300, 1, 200, 200, 0], [380, 2, 200, 200, 0]] });
        }
        until(&AtomicBool::new(false))
    }

    pub fn until(stop: &AtomicBool) -> Result<Recording, String> {
        const ID: i32 = 1;
        let start = Instant::now();
        TAPE.set(Some(Tape { start, screens: screens(), events: Vec::new() }));
        let ms = unsafe {
            let h = SetWindowsHookExW(WH_MOUSE_LL, Some(hook), None, 0).map_err(|e| e.message())?;
            let own = RegisterHotKey(None, ID, MOD_NOREPEAT, VK_ESCAPE.0 as u32).is_ok();
            let mut over = false;
            while !over && !stop.load(Ordering::Relaxed) && start.elapsed().as_millis() < LONGEST_MS as u128 {
                // wakes at once for the mouse, so the pointer never lags
                MsgWaitForMultipleObjectsEx(None, 30, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
                let mut m = MSG::default();
                while PeekMessageW(&mut m, None, 0, 0, PM_REMOVE).as_bool() {
                    over |= m.message == WM_HOTKEY;
                }
                over |= !own && esc();
            }
            let ms = start.elapsed().as_millis().min(LONGEST_MS as u128) as u32;
            let _ = UnhookWindowsHookEx(h);
            if own {
                let _ = UnregisterHotKey(None, ID);
            }
            ms
        };
        let mut events = TAPE.take().map(|t| t.events).unwrap_or_default();
        events.retain(|e| e[0] <= ms as i32);
        Ok(Recording { ms, events })
    }

    fn send(e: &Event) -> Result<(), String> {
        if cfg!(feature = "sim") {
            println!("mouse {e:?}");
            return Ok(());
        }
        let (flags, data) = match e[1] {
            1 => (MOUSEEVENTF_LEFTDOWN, 0),
            2 => (MOUSEEVENTF_LEFTUP, 0),
            3 => (MOUSEEVENTF_RIGHTDOWN, 0),
            4 => (MOUSEEVENTF_RIGHTUP, 0),
            5 => (MOUSEEVENTF_MIDDLEDOWN, 0),
            6 => (MOUSEEVENTF_MIDDLEUP, 0),
            7 | 9 => (MOUSEEVENTF_XDOWN, if e[1] == 7 { 1 } else { 2 }),
            8 | 10 => (MOUSEEVENTF_XUP, if e[1] == 8 { 1 } else { 2 }),
            11 => (MOUSEEVENTF_WHEEL, e[4]),
            12 => (MOUSEEVENTF_HWHEEL, e[4]),
            _ => (MOUSE_EVENT_FLAGS(0), 0),
        };
        let mi = MOUSEINPUT { dx: e[2], dy: e[3], mouseData: data as u32, dwFlags: flags | MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, ..Default::default() };
        let input = INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi } };
        if unsafe { SendInput(&[input], std::mem::size_of::<INPUT>() as i32) } == 1 { Ok(()) } else { Err("Windows does not let the mouse be moved right now".into()) }
    }

    /// Plays it `times` times, or until `stop` for 0. `speed` is in percent. Esc ends it too. Blocks.
    pub fn play(r: &Recording, times: u32, speed: u32, stop: &AtomicBool) -> Result<(), String> {
        let speed = speed.clamp(10, 1000) as u64;
        let mut down: Vec<i32> = Vec::new();
        let over = || stop.load(Ordering::Relaxed) || esc();
        // false if it was ended meanwhile
        let wait = |until: Instant| loop {
            if over() {
                return false;
            }
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return true;
            }
            std::thread::sleep(left.min(Duration::from_millis(10)));
        };
        let mut run = || -> Result<(), String> {
            let mut round = 0;
            while times == 0 || round < times {
                round += 1;
                let start = Instant::now();
                let at = |ms: u64| start + Duration::from_millis(ms * 100 / speed);
                for e in &r.events {
                    if !wait(at(e[0] as u64)) {
                        return Ok(());
                    }
                    send(e)?;
                    match e[1] {
                        1 | 3 | 5 | 7 | 9 => down.push(e[1]),
                        2 | 4 | 6 | 8 | 10 => down.retain(|d| *d != e[1] - 1),
                        _ => {}
                    }
                }
                // an empty or very short one must not keep the computer busy
                if !wait(at(r.ms as u64).max(start + Duration::from_millis(20))) {
                    return Ok(());
                }
            }
            Ok(())
        };
        let end = run();
        // no button stays down
        if !down.is_empty() {
            let mut p = Default::default();
            let _ = unsafe { GetCursorPos(&mut p) };
            let (x, y, w, h) = screens();
            for d in down {
                let _ = send(&[0, d + 1, share(p.x, x, w), share(p.y, y, h), 0]);
            }
        }
        end
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::sync::Arc;

        /// Moves the real pointer, so only for a computer nobody is using.
        #[test]
        #[ignore]
        fn mouse_really_moves() {
            let (x, y, w, h) = screens();
            let to = |px: i32, py: i32| (share(px + x, x, w), share(py + y, y, h));
            let (a, b) = (to(100, 120), to(333, 257));
            let r = Recording { ms: 500, events: vec![[0, 0, a.0, a.1, 0], [100, 0, b.0, b.1, 0], [250, 5, b.0, b.1, 0], [300, 6, b.0, b.1, 0], [400, 11, b.0, b.1, -120]] };
            let stop = Arc::new(AtomicBool::new(false));
            let s = stop.clone();
            let taping = std::thread::spawn(move || until(&s));
            std::thread::sleep(Duration::from_millis(500));
            play(&r, 2, 200, &AtomicBool::new(false)).unwrap();
            let mut p = Default::default();
            unsafe { GetCursorPos(&mut p) }.unwrap();
            assert_eq!((p.x - x, p.y - y), (333, 257));
            std::thread::sleep(Duration::from_millis(200));
            stop.store(true, Ordering::Relaxed);
            let got = taping.join().unwrap().unwrap();
            println!("{got:?}");
            assert_eq!(got.clicks(), 2);
            let click = got.events.iter().find(|e| e[1] == 5).unwrap();
            assert_eq!((click[2], click[3]), b);
            assert_eq!(got.events.iter().filter(|e| e[1] == 11 && e[4] == -120).count(), 2);
            assert_eq!(Recording::read(&serde_json::to_vec(&got).unwrap()).unwrap(), got);
            // a loop ends when it is told to
            let (s, r) = (Arc::new(AtomicBool::new(false)), Recording { ms: 50, events: vec![] });
            let s2 = s.clone();
            let t = std::thread::spawn(move || play(&r, 0, 100, &s2));
            std::thread::sleep(Duration::from_millis(300));
            assert!(!t.is_finished());
            s.store(true, Ordering::Relaxed);
            t.join().unwrap().unwrap();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_sound_recordings_are_read() {
        let read = |ms: u32, events: Vec<Event>| Recording::read(&serde_json::to_vec(&Recording { ms, events }).unwrap());
        assert_eq!(read(900, vec![[0, 0, 5, 5, 0], [300, 1, 5, 5, 0], [320, 2, 5, 5, 0]]).unwrap().clicks(), 1);
        assert!(read(900, vec![[500, 0, 5, 5, 0], [300, 1, 5, 5, 0]]).is_err(), "backwards");
        assert!(read(900, vec![[0, 13, 5, 5, 0]]).is_err());
        assert!(read(900, vec![[0, 0, 70_000, 5, 0]]).is_err());
        assert!(read(u32::MAX, vec![]).is_err());
        assert!(Recording::read(b"{}").is_err());
    }
}
