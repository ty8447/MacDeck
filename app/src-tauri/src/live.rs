//! What keys can measure and look up: processor, network, ping, sound levels, weather, the next meeting, a
//! value from the web. Each thing that is wanted runs on a thread of its own, and nothing else runs: a page
//! without such keys costs nothing.
use crate::system;
use std::collections::{BTreeSet, HashMap, VecDeque};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// What to show and from where, as in `Key::live` and `Key::live_opt`.
pub type Want = (String, String);

/// What a key shows now.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Reading {
    pub text: String,
    /// A small line above it, if the key has no title.
    pub label: String,
    /// And one below it.
    pub below: String,
    /// A bar, 0 to 1.
    pub level: Option<f32>,
    /// The last values, 0 to 1.
    pub graph: Vec<f32>,
    /// 0 fine, 1 look at this, 2 act now.
    pub warn: u8,
    /// Drawn behind the text: the inside of an SVG of 100 x 100.
    pub art: String,
    /// A web page that belongs to it: the meeting's.
    pub link: String,
}

pub const FAST: [&str; 8] = ["cpu", "gpu", "ram", "down", "up", "ping", "level", "lufs"];
pub const SLOW: [&str; 4] = ["disk", "weather", "meeting", "value"];

/// Runs the sources that are wanted.
pub struct Hub {
    tell: Arc<dyn Fn(Want, Reading) + Send + Sync>,
    running: HashMap<Want, Sender<()>>, // dropping it ends the thread
}

impl Hub {
    pub fn new(tell: impl Fn(Want, Reading) + Send + Sync + 'static) -> Hub {
        Hub { tell: Arc::new(tell), running: HashMap::new() }
    }

    pub fn want(&mut self, now: &BTreeSet<Want>) {
        self.running.retain(|w, _| now.contains(w));
        for w in now {
            if !self.running.contains_key(w) {
                let (stop, stopped) = channel();
                let (tell, w2) = (self.tell.clone(), w.clone());
                let run = move || source(&w2, &|r| tell(w2.clone(), r), &|d| matches!(stopped.recv_timeout(d), Err(RecvTimeoutError::Timeout)));
                if std::thread::Builder::new().name(format!("live {}", w.0)).spawn(run).is_ok() {
                    self.running.insert(w.clone(), stop);
                }
            }
        }
    }
}

/// `wait` is false when nobody wants this any more.
fn source(w: &Want, tell: &dyn Fn(Reading), wait: &dyn Fn(Duration) -> bool) {
    let opt = w.1.trim();
    let secs = Duration::from_secs;
    let mut past = Past::default();
    match w.0.as_str() {
        "cpu" => {
            let Ok(mut s) = sysinfo::System::new() else { return };
            s.refresh_cpu_usage();
            let mut pause = Duration::from_millis(400);
            while wait(pause) {
                s.refresh_cpu_usage();
                tell(past.percent("CPU", s.global_cpu_usage() / 100.0));
                pause = secs(2);
            }
        }
        "ram" => {
            let Ok(mut s) = sysinfo::System::new() else { return };
            loop {
                s.refresh_memory();
                tell(past.percent("Memory", s.used_memory() as f32 / s.total_memory().max(1) as f32));
                if !wait(secs(3)) {
                    return;
                }
            }
        }
        "gpu" => {
            let Some(mut load) = system::gpu_load() else { return tell(Reading { label: "GPU".into(), text: "–".into(), ..Default::default() }) };
            load();
            let mut pause = Duration::from_millis(600);
            while wait(pause) {
                tell(past.percent("GPU", load()));
                pause = secs(2);
            }
        }
        "down" | "up" => {
            let Ok(mut n) = sysinfo::Networks::new_with_refreshed_list() else { return };
            let mut t = Instant::now();
            let mut top = 1e6f32; // the graph's full height, bytes per second
            while wait(secs(if past.0.is_empty() { 1 } else { 2 })) {
                n.refresh(true);
                let s = std::mem::replace(&mut t, Instant::now()).elapsed().as_secs_f32();
                // the same traffic can show on several adapters (a VPN and the card under it): count the busiest
                let most = n.iter().map(|(_, d)| if w.0 == "down" { d.received() } else { d.transmitted() }).max().unwrap_or(0) as f32 / s;
                top = top.max(most);
                let (text, unit) = speed(most);
                tell(Reading { label: if w.0 == "down" { "Download" } else { "Upload" }.into(), text, below: unit.into(), graph: past.add(most / top), ..Default::default() });
            }
        }
        "disk" => loop {
            let Ok(all) = sysinfo::Disks::new_with_refreshed_list() else { return };
            let at = if !opt.is_empty() { opt.to_string() } else if cfg!(windows) { std::env::var("SystemDrive").unwrap_or("C:".into()) } else { "/".into() };
            let d = all.iter().find(|d| d.mount_point().to_string_lossy().trim_end_matches('\\').eq_ignore_ascii_case(at.trim_end_matches('\\')) || d.mount_point() == std::path::Path::new(&at));
            tell(match d {
                Some(d) => {
                    let used = 1.0 - d.available_space() as f32 / d.total_space().max(1) as f32;
                    Reading { label: format!("Disk {at}"), text: format!("{:.0}%", used * 100.0), below: format!("{:.0} GB free", d.available_space() as f32 / 1e9), level: Some(used), warn: (used > 0.9) as u8 + (used > 0.97) as u8, ..Default::default() }
                }
                None => Reading { label: format!("Disk {at}"), text: "–".into(), ..Default::default() },
            });
            if !wait(secs(60)) {
                return;
            }
        },
        "ping" => {
            let host = if opt.is_empty() { "1.1.1.1" } else { opt };
            loop {
                tell(match system::ping(host) {
                    Some(ms) => Reading { label: "Ping".into(), text: if ms < 1.0 { "<1 ms".into() } else { format!("{ms:.0} ms") }, graph: past.add(ms / 200.0), warn: (ms > 80.0) as u8 + (ms > 200.0) as u8, ..Default::default() },
                    None => Reading { label: "Ping".into(), text: "No reply".into(), graph: past.add(1.0), warn: 2, ..Default::default() },
                });
                if !wait(secs(3)) {
                    return;
                }
            }
        }
        "level" => {
            let mut hold = 0f32;
            let Some(mut peak) = system::peak_meter(opt) else { return tell(Reading { text: "–".into(), ..Default::default() }) };
            while wait(Duration::from_millis(100)) {
                hold = peak().max(hold * 0.8); // falls slowly enough to read
                let db = 20.0 * hold.max(1e-5).log10();
                tell(Reading { label: source_name(opt), text: if db <= -60.0 { "–".into() } else { format!("{db:.0} dB") }, level: Some(((db + 60.0) / 60.0).clamp(0.0, 1.0)), warn: (db > -6.0) as u8 + (db > -1.0) as u8, ..Default::default() });
            }
        }
        "lufs" => {
            let mut l = Loudness::default();
            let mut told = Instant::now();
            let r = system::listen(opt, &mut |samples| {
                samples.chunks_exact(2).for_each(|s| l.add([s[0], s[1]]));
                if told.elapsed() >= Duration::from_millis(400) {
                    told = Instant::now();
                    let show = |v: f32| if v <= -70.0 { "–".to_string() } else { format!("{v:.1}") };
                    let now = l.over(30);
                    tell(Reading { label: "LUFS".into(), text: show(now), below: format!("avg {}", show(l.average())), level: Some(((now + 50.0) / 50.0).clamp(0.0, 1.0)), warn: (now > -9.0) as u8 + (now > -5.0) as u8, ..Default::default() });
                }
                wait(Duration::ZERO)
            });
            if let Err(e) = r {
                tell(Reading { label: "LUFS".into(), text: "–".into(), below: e, ..Default::default() });
            }
        }
        "weather" => loop {
            let r = weather(opt);
            let ok = r.is_ok();
            tell(r.unwrap_or_else(|e| Reading { label: "Weather".into(), text: "–".into(), below: e, ..Default::default() }));
            if !wait(secs(if ok { 1800 } else { 60 })) {
                return;
            }
        },
        "value" => {
            let (path, url) = opt.split_once('\n').unwrap_or(("", opt));
            loop {
                let r = system::fetch(url).map(|b| pick(&String::from_utf8_lossy(&b), path.trim()));
                let ok = matches!(&r, Ok(Some(_)));
                tell(Reading { text: r.ok().flatten().map_or("–".into(), |v| crate::render::wrap(&v, 9, 3)), ..Default::default() });
                if !wait(secs(if ok { 300 } else { 60 })) {
                    return;
                }
            }
        }
        "meeting" => {
            let mut file: Option<String> = None;
            let mut due = Instant::now();
            loop {
                if Instant::now() >= due {
                    let new = system::fetch(opt).ok().map(|b| String::from_utf8_lossy(&b).into_owned());
                    due = Instant::now() + secs(if new.is_some() { 600 } else { 60 });
                    file = new.or(file);
                }
                tell(match &file {
                    Some(f) => meeting_reading(next_meeting(f, chrono::Local::now()), chrono::Local::now()),
                    None => Reading { label: "Meeting".into(), text: "–".into(), below: "no calendar".into(), ..Default::default() },
                });
                if !wait(secs(15)) {
                    return;
                }
            }
        }
        _ => {}
    }
}

#[derive(Default)]
struct Past(VecDeque<f32>);

impl Past {
    fn add(&mut self, v: f32) -> Vec<f32> {
        self.0.push_back(v.clamp(0.0, 1.0));
        if self.0.len() > 30 {
            self.0.pop_front();
        }
        self.0.iter().copied().collect()
    }

    fn percent(&mut self, label: &str, v: f32) -> Reading {
        Reading { label: label.into(), text: format!("{:.0}%", v * 100.0), graph: self.add(v), warn: (v > 0.85) as u8 + (v > 0.95) as u8, ..Default::default() }
    }
}

fn speed(bytes: f32) -> (String, &'static str) {
    match bytes {
        b if b >= 1e8 => (format!("{:.0}", b / 1e6), "MB/s"),
        b if b >= 1e6 => (format!("{:.1}", b / 1e6), "MB/s"),
        b => (format!("{:.0}", b / 1e3), "KB/s"),
    }
}

fn source_name(opt: &str) -> String {
    match opt.split_once(':') {
        Some(("app", a)) => a.trim_end_matches(".exe").to_string(),
        _ if opt == "mic" => "Mic".into(),
        _ => "Sound".into(),
    }
}

// ---------------- loudness, as ITU-R BS.1770 measures it ----------------
/// Takes stereo at 48 kHz.
pub struct Loudness {
    mem: [[[f64; 2]; 2]; 2], // per channel, per filter
    sum: f64,
    n: u32,
    /// Power of the last 3 s in steps of 0.1 s.
    steps: VecDeque<f64>,
    /// How often each loudness occurred, in steps of 0.1 from -70, and the power in it: for the average.
    seen: Vec<(u32, f64)>,
}

impl Default for Loudness {
    fn default() -> Self {
        Loudness { mem: Default::default(), sum: 0.0, n: 0, steps: VecDeque::new(), seen: vec![(0, 0.0); 1000] }
    }
}

fn lufs(power: f64) -> f64 {
    -0.691 + 10.0 * power.max(1e-12).log10()
}

impl Loudness {
    pub fn add(&mut self, s: [f32; 2]) {
        // the two filters of the standard, for 48 kHz: b0 b1 b2 a1 a2
        const F: [[f64; 5]; 2] = [[1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585], [1.0, -2.0, 1.0, -1.99004745483398, 0.99007225036621]];
        for (c, v) in s.into_iter().enumerate() {
            let mut x = v as f64;
            for (f, m) in F.iter().zip(&mut self.mem[c]) {
                let y = f[0] * x + m[0];
                m[0] = f[1] * x - f[3] * y + m[1];
                m[1] = f[2] * x - f[4] * y;
                x = y;
            }
            self.sum += x * x;
        }
        self.n += 1;
        if self.n == 4800 {
            self.steps.push_back(self.sum / 4800.0);
            (self.sum, self.n) = (0.0, 0);
            if self.steps.len() > 30 {
                self.steps.pop_front();
            }
            if self.steps.len() >= 4 {
                let p = self.power(4);
                let at = (lufs(p) + 70.0) * 10.0;
                if at >= 0.0 {
                    let s = &mut self.seen[(at as usize).min(999)];
                    *s = (s.0 + 1, s.1 + p);
                }
            }
        }
    }

    fn power(&self, steps: usize) -> f64 {
        self.steps.iter().rev().take(steps).sum::<f64>() / self.steps.len().min(steps).max(1) as f64
    }

    /// 4 steps is "momentary", 30 is "short-term".
    pub fn over(&self, steps: usize) -> f32 {
        lufs(self.power(steps)) as f32
    }

    /// "Integrated": without silence, and without what is much quieter than the rest.
    pub fn average(&self) -> f32 {
        let mean = |from: usize| {
            let (n, p) = self.seen[from..].iter().fold((0u32, 0.0), |a, s| (a.0 + s.0, a.1 + s.1));
            if n == 0 { 0.0 } else { p / n as f64 }
        };
        let gate = ((lufs(mean(0)) - 10.0 + 70.0) * 10.0).clamp(0.0, 999.0) as usize;
        lufs(mean(gate)) as f32
    }
}

// ---------------- weather, from open-meteo.com ----------------
fn open_meteo(url: &str) -> Result<serde_json::Value, String> {
    serde_json::from_slice(&system::fetch(&format!("https://{url}"))?).map_err(|e| e.to_string())
}

fn places(name: &str, count: u32, language: &str) -> Result<Vec<serde_json::Value>, String> {
    let name: String = name.trim().bytes().map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    let language: String = language.chars().filter(char::is_ascii_alphabetic).collect();
    let found = open_meteo(&format!("geocoding-api.open-meteo.com/v1/search?count={count}&language={language}&name={name}"))?;
    Ok(found["results"].as_array().cloned().unwrap_or_default())
}

/// A place the weather can be shown for. `at` is "latitude,longitude", `zone` the name of its time zone.
#[derive(serde::Serialize)]
pub struct Place {
    name: String,
    area: String,
    at: String,
    zone: String,
}

/// Places whose names begin like this, the largest first.
pub fn find_places(name: &str, language: &str) -> Result<Vec<Place>, String> {
    let text = |v: &serde_json::Value| v.as_str().unwrap_or("").replace('|', " ");
    let one = |p: &serde_json::Value| {
        let (name, mut area) = (text(&p["name"]), vec![text(&p["admin1"]), text(&p["country"])]);
        area.retain(|a| !a.is_empty() && *a != name);
        Some(Place { at: format!("{:.2},{:.2}", p["latitude"].as_f64()?, p["longitude"].as_f64()?), zone: text(&p["timezone"]), area: area.join(", "), name })
    };
    Ok(places(name, 8, language)?.iter().filter_map(one).collect())
}

/// `opt` is "unit|place|latitude,longitude|time zone". Only the place has to be there: without the numbers it is looked up.
fn weather(opt: &str) -> Result<Reading, String> {
    let mut parts = opt.split('|');
    let (unit, place) = if opt.contains('|') { (parts.next().unwrap_or("C"), parts.next().unwrap_or("")) } else { ("C", opt) };
    let at = parts.next().and_then(|a| a.split_once(',')).and_then(|(a, b)| Some((a.parse::<f64>().ok()?, b.parse::<f64>().ok()?)));
    if place.trim().is_empty() {
        return Err("no place set".into());
    }
    let (name, lat, lon) = match at.filter(|_| opt.contains('|')) {
        Some((lat, lon)) => (place.split(',').next().unwrap_or(place).trim().to_string(), lat, lon),
        None => {
            let found = places(place, 1, "en")?;
            let p = found.first().ok_or("place not found")?;
            (p["name"].as_str().unwrap_or(place).into(), p["latitude"].as_f64().ok_or("place not found")?, p["longitude"].as_f64().ok_or("place not found")?)
        }
    };
    let now = open_meteo(&format!("api.open-meteo.com/v1/forecast?latitude={lat:.2}&longitude={lon:.2}&current=temperature_2m,weather_code,is_day&temperature_unit={}", if unit == "F" { "fahrenheit" } else { "celsius" }))?;
    let c = &now["current"];
    let t = c["temperature_2m"].as_f64().ok_or("no answer")?;
    let (word, art) = sky(c["weather_code"].as_i64().unwrap_or(-1), c["is_day"].as_i64() == Some(0));
    Ok(Reading { label: name, text: format!("{t:.0}°"), below: word.into(), art, ..Default::default() })
}

/// The WMO weather codes.
fn sky(code: i64, night: bool) -> (&'static str, String) {
    let sun = if night { r##"<path d="M58 28a24 24 0 1 0 14 40a20 20 0 0 1-14-40z" fill="#cdd7f0"/>"## } else { r##"<circle cx="50" cy="50" r="20" fill="#ffc43d"/><g stroke="#ffc43d" stroke-width="5" stroke-linecap="round"><path d="M50 20v-6M50 86v-6M20 50h-6M86 50h-6M29 29l-4-4M75 75l-4-4M29 71l-4 4M75 25l-4 4"/></g>"## };
    let cloud = |c: &str| format!(r##"<path d="M30 70a15 15 0 0 1 1-30a21 21 0 0 1 40-3a17 17 0 0 1 1 33z" fill="{c}"/>"##);
    let drops = |c: &str| format!(r##"<g stroke="{c}" stroke-width="5" stroke-linecap="round"><path d="M36 78l-4 10M52 78l-4 10M68 78l-4 10"/></g>"##);
    let (word, art) = match code {
        0 => (if night { "Clear" } else { "Sunny" }, sun.to_string()),
        1 | 2 => ("Some clouds", format!("{sun}{}", cloud("#aeb9c9"))),
        3 => ("Cloudy", cloud("#93a0b3")),
        45 | 48 => ("Fog", cloud("#7d8794")),
        51..=57 => ("Drizzle", cloud("#7f8da3") + &drops("#6db3ff")),
        61..=67 | 80..=82 => ("Rain", cloud("#66748a") + &drops("#3d95ff")),
        71..=77 | 85 | 86 => ("Snow", cloud("#93a0b3") + &drops("#ffffff")),
        95..=99 => ("Storm", cloud("#4d5869") + r##"<path d="M52 58l-12 20h10l-4 16l16-22h-10z" fill="#ffd23d"/>"##),
        _ => ("", String::new()),
    };
    (word, format!(r#"<g opacity=".55">{art}</g>"#))
}

/// The hands of a clock.
pub fn clock(h: u32, m: u32) -> Reading {
    let ticks: String = (0..12).map(|i| format!(r##"<path d="M50 8v{}" transform="rotate({} 50 50)" stroke="#fff" stroke-opacity="{}" stroke-width="3" stroke-linecap="round"/>"##, if i % 3 == 0 { 9 } else { 5 }, i * 30, if i % 3 == 0 { 0.9 } else { 0.45 })).collect();
    let hand = |len: u32, deg: f32, width: u32, color: &str| format!(r#"<path d="M50 50V{}" transform="rotate({deg} 50 50)" stroke="{color}" stroke-width="{width}" stroke-linecap="round"/>"#, 50 - len);
    let art = ticks + &hand(22, (h % 12) as f32 * 30.0 + m as f32 / 2.0, 7, "#ffffff") + &hand(35, m as f32 * 6.0, 4, "#5aa9ff") + r##"<circle cx="50" cy="50" r="5" fill="#fff"/>"##;
    Reading { art, ..Default::default() }
}

/// A dark key with a ring of which `part` is left, 0 to 1.
pub fn ring(part: f32) -> String {
    let round = 2.0 * std::f32::consts::PI * 37.0;
    format!(
        r##"<rect width="100" height="100" fill="#000" fill-opacity=".74"/><g fill="none" stroke-width="8"><circle cx="50" cy="50" r="37" stroke="#fff" stroke-opacity=".16"/><circle cx="50" cy="50" r="37" stroke="#ffb020" stroke-linecap="round" stroke-dasharray="{:.1} {round:.1}" transform="rotate(-90 50 50)"/></g>"##,
        round * part.clamp(0.0, 1.0)
    )
}

/// The text at a place in JSON such as "data.0.rank", or the first line of a plain text.
fn pick(body: &str, path: &str) -> Option<String> {
    let Ok(mut v) = serde_json::from_str::<serde_json::Value>(body) else {
        return body.lines().map(str::trim).find(|l| !l.is_empty()).filter(|l| path.is_empty() && !l.starts_with('<')).map(str::to_string);
    };
    for p in path.split('.').filter(|p| !p.is_empty()) {
        v = match &v {
            serde_json::Value::Array(a) => a.get(p.parse::<usize>().ok()?)?.clone(),
            v => v.get(p)?.clone(),
        };
    }
    match v {
        serde_json::Value::String(s) => Some(s),
        serde_json::Value::Number(_) | serde_json::Value::Bool(_) => Some(v.to_string()),
        _ => None,
    }
}

// ---------------- the next meeting, from a calendar's ICS address ----------------
type Time = chrono::DateTime<chrono::Local>;

#[derive(Debug, PartialEq, Clone)]
pub struct Meeting {
    pub start: Time,
    pub end: Time,
    pub title: String,
    pub link: String,
}

/// The meeting that runs since a moment ago, or the next one within a week.
pub fn next_meeting(ics: &str, now: Time) -> Option<Meeting> {
    use chrono::TimeDelta;
    // long lines go on in the next one, after a space
    let text = ics.replace("\r\n", "\n").replace("\n ", "").replace("\n\t", "");
    let (from, to) = (now - TimeDelta::hours(24), now + TimeDelta::days(7));
    let mut all: Vec<Meeting> = Vec::new();
    let mut moved: Vec<(String, i64)> = Vec::new(); // single dates of a series that were changed
    let mut series: Vec<(String, Meeting)> = Vec::new();
    for e in text.split("BEGIN:VEVENT").skip(1) {
        let e = e.split("END:VEVENT").next().unwrap_or("");
        let e = e.split("BEGIN:VALARM").next().unwrap_or(""); // what comes after the alarm is rarely needed
        let get = |name: &str| e.lines().find(|l| l.strip_prefix(name).is_some_and(|r| r.starts_with([':', ';'])));
        let Some(dt) = get("DTSTART") else { continue };
        if dt.contains("VALUE=DATE:") || get("STATUS").is_some_and(|s| s.ends_with("CANCELLED")) || get("TRANSP").is_some_and(|s| s.ends_with("TRANSPARENT")) {
            continue; // whole days, and what does not take up time
        }
        let Some(start) = time(dt) else { continue };
        let len = get("DTEND").and_then(time).map_or(TimeDelta::minutes(30), |x| x - start);
        let plain = |l: Option<&str>| l.and_then(|l| value(l)).unwrap_or("").replace("\\n", " ").replace("\\,", ",").replace("\\;", ";").replace("\\\\", "\\");
        let link = ["X-GOOGLE-CONFERENCE", "X-MICROSOFT-SKYPETEAMSMEETINGURL", "LOCATION", "URL", "DESCRIPTION"].iter().find_map(|f| join_link(&plain(get(f)))).unwrap_or_default();
        let uid = plain(get("UID"));
        let m = Meeting { start, end: start + len, title: plain(get("SUMMARY")), link };
        if let Some(r) = get("RECURRENCE-ID").and_then(time) {
            moved.push((uid.clone(), r.timestamp()));
        }
        let Some(rule) = get("RRULE") else {
            all.push(m);
            continue;
        };
        // the series keeps its own time zone, so summer time does not move it
        let zone = zone_of(dt);
        let stamp = |t: Time| t.with_timezone(&zone).format("%Y%m%dT%H%M%S").to_string();
        let set = format!("DTSTART;TZID={}:{}\n{}", zone.name(), stamp(start), until_in_utc(rule, zone));
        let Ok(set) = set.parse::<rrule::RRuleSet>() else { continue };
        let skip: Vec<i64> = e.lines().filter(|l| l.starts_with("EXDATE")).flat_map(|l| { let (h, v) = l.rsplit_once(':').unwrap_or((l, "")); v.split(',').filter_map(move |v| time(&format!("{h}:{v}"))).collect::<Vec<_>>() }).map(|t| t.timestamp()).collect();
        let utc = |t: Time| t.with_timezone(&rrule::Tz::UTC);
        for d in set.after(utc(from)).before(utc(to)).all(100).dates {
            let start = d.with_timezone(&chrono::Local);
            if !skip.contains(&start.timestamp()) {
                series.push((uid.clone(), Meeting { start, end: start + len, ..m.clone() }));
            }
        }
    }
    all.extend(series.into_iter().filter(|(u, m)| !moved.contains(&(u.clone(), m.start.timestamp()))).map(|(_, m)| m));
    all.into_iter().filter(|m| m.end > now && m.start > now - TimeDelta::minutes(10) && m.start < to).min_by_key(|m| m.start)
}

/// What comes after the first colon outside quotes.
fn value(line: &str) -> Option<&str> {
    let mut quoted = false;
    line.char_indices().find(|(_, c)| { quoted ^= *c == '"'; *c == ':' && !quoted }).map(|(i, _)| &line[i + 1..])
}

/// UNTIL without a time zone is not allowed next to a start that has one, but it is common.
fn until_in_utc(rule: &str, zone: chrono_tz::Tz) -> String {
    let Some((a, b)) = rule.split_once("UNTIL=") else { return rule.to_string() };
    let (v, rest) = b.find(';').map_or((b, ""), |i| b.split_at(i));
    if v.ends_with('Z') {
        return rule.to_string();
    }
    let v = if v.len() == 8 { format!("{v}T235959") } else { v.to_string() };
    let Some(t) = time(&format!("X;TZID={}:{v}", zone.name())) else { return rule.to_string() };
    format!("{a}UNTIL={}{rest}", t.with_timezone(&chrono::Utc).format("%Y%m%dT%H%M%SZ"))
}

fn zone_of(line: &str) -> chrono_tz::Tz {
    let head = line.rsplit_once(':').map_or(line, |x| x.0);
    let name = head.split("TZID=").nth(1).map(|z| z.split(';').next().unwrap_or(z).trim_matches('"'));
    if name.is_none() && line.ends_with('Z') {
        return chrono_tz::UTC;
    }
    // Outlook uses the names from Windows
    let name = match name.unwrap_or("") {
        "Pacific Standard Time" => "America/Los_Angeles",
        "Mountain Standard Time" => "America/Denver",
        "US Mountain Standard Time" => "America/Phoenix",
        "Central Standard Time" => "America/Chicago",
        "Eastern Standard Time" => "America/New_York",
        "Atlantic Standard Time" => "America/Halifax",
        "Alaskan Standard Time" => "America/Anchorage",
        "Hawaiian Standard Time" => "Pacific/Honolulu",
        "GMT Standard Time" => "Europe/London",
        "W. Europe Standard Time" | "Romance Standard Time" | "Central Europe Standard Time" | "Central European Standard Time" => "Europe/Berlin",
        "FLE Standard Time" | "GTB Standard Time" | "E. Europe Standard Time" => "Europe/Helsinki",
        "India Standard Time" => "Asia/Kolkata",
        "China Standard Time" => "Asia/Shanghai",
        "Tokyo Standard Time" => "Asia/Tokyo",
        "AUS Eastern Standard Time" => "Australia/Sydney",
        n => n,
    };
    name.parse().ok().or_else(|| iana_time_zone::get_timezone().ok()?.parse().ok()).unwrap_or(chrono_tz::UTC)
}

/// The time in a line such as DTSTART;TZID=Europe/Berlin:20261216T090000
fn time(line: &str) -> Option<Time> {
    use chrono::TimeZone;
    let v = line.rsplit_once(':')?.1.trim();
    let t = chrono::NaiveDateTime::parse_from_str(v.trim_end_matches('Z'), "%Y%m%dT%H%M%S").ok()?;
    let zone = if v.ends_with('Z') { chrono_tz::UTC } else { zone_of(line) };
    Some(zone.from_local_datetime(&t).earliest()?.with_timezone(&chrono::Local))
}

/// The first link in a text that opens a call.
fn join_link(text: &str) -> Option<String> {
    let calls = ["zoom.us/j", "zoom.us/my", "zoom.us/w", "zoom.us/s", "teams.microsoft.com/l/meetup-join", "teams.microsoft.com/meet", "teams.live.com/meet", "meet.google.com/", "webex.com/", "whereby.com/", "meet.jit.si/", "gotomeeting.com/join", "gotomeet.me/", "chime.aws/", "discord.gg/", "around.co/", "facetime.apple.com/join"];
    text.match_indices("https://").map(|(i, _)| text[i..].split(|c: char| c.is_whitespace() || "<>\"')]".contains(c)).next().unwrap_or("").trim_end_matches(['.', ',', ';'])).find(|u| {
        // the address itself has to be theirs, not something that only mentions it
        let host = u[8..].split(['/', '?', '#']).next().unwrap_or("").to_ascii_lowercase();
        calls.iter().any(|c| { let (h, p) = c.split_once('/').unwrap(); (host == h || host.ends_with(&format!(".{h}"))) && u[8 + host.len()..].trim_start_matches('/').starts_with(p) })
    }).map(str::to_string)
}

fn meeting_reading(m: Option<Meeting>, now: Time) -> Reading {
    let Some(m) = m else { return Reading { label: crate::lang::tr("Meetings"), text: crate::lang::tr("Free"), ..Default::default() } };
    let mins = -(now - m.start).num_seconds().div_euclid(60);
    let at = m.start.format("%H:%M");
    let (text, warn) = match mins {
        ..=0 => (crate::lang::tr("Now"), 2),
        1..=2 => (format!("{mins} min"), 2),
        3..=10 => (format!("{mins} min"), 1),
        11..=60 => (format!("{mins} min"), 0),
        _ if m.start.date_naive() == now.date_naive() => (at.to_string(), 0),
        _ => (m.start.format_localized("%a\n%H:%M", crate::lang::locale()).to_string(), 0),
    };
    Reading { label: if m.title.is_empty() { crate::lang::tr("Meeting") } else { m.title }, text, below: if mins <= 60 && !m.link.is_empty() { crate::lang::tr("press to join") } else { String::new() }, warn, link: m.link, ..Default::default() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    /// The standard's own example: a full-scale tone of 997 Hz on one side is -3.01.
    #[test]
    fn loudness_of_a_tone() {
        let tone = |l: &mut Loudness, secs: u32, a: f32, both: bool| {
            for i in 0..secs * 48000 {
                let s = a * (i as f32 * 997.0 * std::f32::consts::TAU / 48000.0).rem_euclid(std::f32::consts::TAU).sin();
                l.add([s, if both { s } else { 0.0 }]);
            }
        };
        let mut l = Loudness::default();
        tone(&mut l, 5, 1.0, false);
        assert!((l.over(4) + 3.01).abs() < 0.1, "{}", l.over(4));
        let mut l = Loudness::default();
        tone(&mut l, 10, 0.1, true);
        assert!((l.over(30) + 20.0).abs() < 0.1 && (l.average() + 20.0).abs() < 0.1, "{} {}", l.over(30), l.average());
        tone(&mut l, 10, 0.0, true); // silence does not count for the average
        assert!((l.average() + 20.0).abs() < 0.2, "{}", l.average());
        assert!(l.over(30) < -70.0);
    }

    #[test]
    fn finds_meetings() {
        let utc = |h, m| chrono::Utc.with_ymd_and_hms(2026, 12, 16, h, m, 0).unwrap().with_timezone(&chrono::Local);
        let ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART:20261216T150000Z\r\nDTEND:20261216T153000Z\r\nSUMMARY:Plan\\, week\r\nDESCRIPTION:See https://example.com/zoom.us/j/1 or https://us02web.zoom.us/\r\n j/123?pwd=x.\\nBye\r\nEND:VEVENT\r\n\
            BEGIN:VEVENT\r\nUID:b\r\nDTSTART;TZID=America/New_York:20260601T090000\r\nDTEND;TZID=America/New_York:20260601T091500\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20270101\r\nEXDATE;TZID=America/New_York:20261221T090000\r\nSUMMARY:Daily\r\nLOCATION:https://meet.google.com/abc\r\nEND:VEVENT\r\n\
            BEGIN:VEVENT\r\nUID:c\r\nDTSTART;VALUE=DATE:20261216\r\nSUMMARY:Holiday\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
        // 9:00 in New York is 14:00 UTC in winter, although the series began in summer
        let m = next_meeting(ics, utc(12, 0)).unwrap();
        assert_eq!((m.title.as_str(), m.start, m.link.as_str()), ("Daily", utc(14, 0), "https://meet.google.com/abc"));
        let m = next_meeting(ics, utc(14, 20)).unwrap();
        assert_eq!((m.title.as_str(), m.link.as_str()), ("Plan, week", "https://us02web.zoom.us/j/123?pwd=x"));
        assert_eq!(meeting_reading(Some(m.clone()), utc(14, 55)).text, "5 min");
        assert_eq!(meeting_reading(Some(m), utc(15, 1)).text, "Now");
        // Monday the 21st was taken out
        let m = next_meeting(ics, utc(16, 0)).unwrap();
        assert_eq!(m.start, chrono::Utc.with_ymd_and_hms(2026, 12, 23, 14, 0, 0).unwrap());
        assert_eq!(next_meeting("nonsense", utc(12, 0)), None);
    }

    #[test]
    fn picks_values() {
        assert_eq!(pick(r#"{"data":[{"rank":"Gold 2","lp":40}]}"#, "data.0.rank").as_deref(), Some("Gold 2"));
        assert_eq!(pick(r#"{"a":40}"#, "a").as_deref(), Some("40"));
        assert_eq!(pick("Diamond 4 - 20 RR\n", "").as_deref(), Some("Diamond 4 - 20 RR"));
        assert_eq!(pick("<html>", ""), None);
        assert_eq!(pick("{}", "x.y"), None);
    }

    /// Plays a tone and measures it both ways: 60 dB below full scale, which nobody hears, or if the computer is
    /// muted anyway 20 dB below. Other sound on the
    /// computer at the same time spoils it.
    #[test]
    #[ignore]
    #[cfg(windows)]
    fn measures_a_tone() {
        let (tx, rx) = channel();
        system::watch_audio(move |a| drop(tx.send(a)));
        let a = rx.recv_timeout(Duration::from_secs(3)).unwrap();
        let db = if a.muted { -20.0 } else { -60.0f64 };
        println!("muted {}, volume {}, tone {db}", a.muted, a.volume);
        let mut w = Vec::new();
        let n = 48000u32 * 6;
        for (a, b) in [(b"RIFF", n * 4 + 36), (b"WAVE", 0), (b"fmt ", 16)] {
            w.extend(a);
            if a != b"WAVE" {
                w.extend(b.to_le_bytes());
            }
        }
        for v in [1u16, 2] { w.extend(v.to_le_bytes()); }
        for v in [48000u32, 192000] { w.extend(v.to_le_bytes()); }
        for v in [4u16, 16] { w.extend(v.to_le_bytes()); }
        w.extend(b"data");
        w.extend((n * 4).to_le_bytes());
        for i in 0..n {
            let s = ((i as f64 * 997.0 * std::f64::consts::TAU / 48000.0).sin() * 32767.0 * 10f64.powf(db / 20.0)).round() as i16;
            w.extend(s.to_le_bytes());
            w.extend(s.to_le_bytes());
        }
        let file = std::env::temp_dir().join("macdeck tone.wav");
        std::fs::write(&file, w).unwrap();
        let f = file.to_string_lossy().into_owned();
        let player = std::thread::spawn(move || system::play(&f, &system::Play { volume: 100, ..Default::default() }, &std::sync::atomic::AtomicBool::new(false)));
        let exe = std::env::current_exe().unwrap().file_name().unwrap().to_string_lossy().into_owned();
        let measure = |from: String| std::thread::spawn(move || {
            let (mut l, end) = (Loudness::default(), Instant::now() + Duration::from_millis(5000));
            let mut best = -99f32;
            let r = system::listen(&from, &mut |s| {
                s.chunks_exact(2).for_each(|s| l.add([s[0], s[1]]));
                best = best.max(l.over(4));
                Instant::now() < end
            });
            println!("{from:?}: {r:?} loudest {best:.1} LUFS");
            best
        });
        let all = [measure(String::new()), measure(format!("app:{exe}"))];
        let got = all.map(|t| t.join().unwrap());
        player.join().unwrap().unwrap();
        let _ = std::fs::remove_file(file);
        assert!(got.iter().all(|v| (*v as f64 - db).abs() < 1.0), "{got:?}");
    }

    /// Reads this computer and the network for a few seconds. Changes nothing.
    #[test]
    #[ignore]
    fn readings() {
        let (tx, rx) = channel();
        let tx = std::sync::Mutex::new(tx);
        let mut h = Hub::new(move |w, r| drop(tx.lock().unwrap().send((w, r))));
        let w = |a: &str, b: &str| (a.to_string(), b.to_string());
        h.want(&[w("cpu", ""), w("ram", ""), w("gpu", ""), w("down", ""), w("disk", ""), w("ping", ""), w("ping", "localhost"), w("level", ""), w("lufs", ""), w("weather", "F|London"), w("weather", "C|Portland, Maine, United States|43.66,-70.26|America/New_York"), w("weather", "")].into());
        let end = Instant::now() + Duration::from_secs(9);
        let mut last = HashMap::new();
        while let Ok((w, r)) = rx.recv_timeout(end.saturating_duration_since(Instant::now())) {
            last.insert(w, r);
        }
        for (w, r) in &last {
            println!("{w:?}: {:?} {:?} {:?} {:?} {:?}", r.label, r.text, r.below, r.level, r.graph);
        }
        assert_eq!(last.len(), 11);
        h.want(&BTreeSet::new());
    }
}
