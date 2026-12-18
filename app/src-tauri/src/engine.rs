//! The engine: one thread that owns the deck connection, keeps the deck in sync with the config,
//! and runs actions. It sleeps on a channel, so with nothing happening it uses no CPU.
use crate::ble;
use crate::live::{self, Hub, Reading, Want};
use crate::config::{self, Action, Config, Key, Page, Paths, Step};
use crate::device::{self, msg, Caps, Event, Info, Link};
use crate::obs;
use crate::plugins::{self, Effect, Host, Plugins, Use};
use crate::render::{self, Rendered};
use crate::system::{self, Audio, Play};
use crate::{update, wifi};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// The key an action belongs to: page id and number, see `key_of`. The editor's Test button has none.
pub type Origin = Option<(String, u8)>;

pub enum Cmd {
    /// From the deck on this connection.
    Dev(u32, Event),
    Connected(u32, Arc<Link>),
    /// For one deck, by `Deck::no`.
    On(u32, Box<Cmd>),
    /// Lights up a deck, to see which one it is.
    Identify,
    ConfigChanged,
    ShowPage(usize),
    Brightness(u8),
    Run(Action, Origin),
    /// A different program came to the front (exe name).
    Foreground(String),
    /// The setup guide: keys and dials only report, and the guide colors the keys.
    Test(bool),
    TestFill(Vec<u8>, u16),
    DialSetup { invert: u8, buttons: bool },
    Layout([i16; 6]),
    /// An action that ran on its own thread failed.
    Failed(String, Origin),
    UpdateDeck,
    /// A V4's layout.json.
    SendBoard(String),
    /// Puts firmware on a controller that sits in its updater.
    Repair,
    Repairable(bool),
    /// Network and password for the deck, or None to switch its Wi-Fi off.
    Wifi(Option<(String, String)>),
    /// Home Assistant's MQTT broker: host, port, user, password. None: off.
    Home(Option<(String, u16, String, String)>),
    /// What the deck says of itself now, while it connects to Home Assistant.
    CapsNow(crate::device::Caps),
    /// What the connected deck says about its Wi-Fi.
    WifiNow(WifiStatus),
    Plugin(plugins::Said),
    StopPlugin(String, Sender<()>),
    PluginsChanged,
    /// Is the player that the media keys control playing?
    Media(system::Media),
    Live(Want, Reading),
    /// The update's next step, or None if it stopped.
    Updating(Option<String>),
    /// ... or worked.
    Done(Origin),
    Audio(Audio),
    /// What OBS is doing, or None while it is not connected.
    Obs(Option<obs::Live>),
    /// A sound file played to its end, was stopped or failed.
    SoundOver(String, Arc<AtomicBool>, Result<(), String>, Origin),
    MouseOver(Arc<AtomicBool>, Result<(), String>, Origin),
}

/// Marks what it sends with the connection it came from.
struct From_(Sender<Cmd>, u32);

impl device::Sink for From_ {
    fn event(&self, e: Event) {
        let _ = self.0.send(Cmd::Dev(self.1, e));
    }
}

/// Sends commands that are for one deck.
#[derive(Clone)]
struct To(Sender<Cmd>, u32);

impl To {
    fn send(&self, c: Cmd) -> Result<(), String> {
        self.0.send(Cmd::On(self.1, Box::new(c))).map_err(|e| e.to_string())
    }
}

#[derive(Serialize, Clone, Default)]
pub struct WifiStatus {
    /// "off", "joining", "joined", "failed", or "elsewhere": set up by another computer.
    pub state: String,
    pub network: String,
    pub address: String,
}

#[derive(Serialize, Clone, Default)]
pub struct Status {
    /// Which deck this is about, see `Deck::no`.
    pub no: u32,
    pub wireless: bool,
    pub wifi: WifiStatus,
    /// A controller without working firmware is plugged in.
    pub repairable: bool,
    /// The firmware this app can put on the deck, if that is newer than what it has.
    pub new_firmware: Option<String>,
    /// An update is running: what it is doing.
    pub updating: Option<String>,
    pub connected: bool,
    pub port: String,
    pub info: Option<Info>,
    pub caps: Option<Caps>,
    pub syncing: bool,
    pub sync_done: usize,
    pub sync_total: usize,
    pub error: Option<String>,
    pub page: usize,
}

pub struct Shared {
    pub config: Config,
    pub pairs: wifi::Pairs,
    /// How often a deck connected since the app started.
    pub connections: HashMap<String, u32>,
    /// Every deck seen since the app started, and the one the editor shows.
    pub decks: Vec<Status>,
    pub selected: u32,
    /// Plugin keys as last drawn, for the editor.
    pub pictures: HashMap<plugins::At, image::RgbaImage>,
}

impl Status {
    pub fn grid(&self) -> config::Grid {
        self.info.as_ref().map(|i| i.grid).unwrap_or_default()
    }
}

impl Shared {
    pub fn status(&self) -> Status {
        self.decks.iter().find(|s| s.no == self.selected).cloned().unwrap_or_default()
    }
}

pub struct Engine {
    pub plugins: Arc<Plugins>,
    pub tx: Mutex<Sender<Cmd>>,
    pub shared: Arc<Mutex<Shared>>,
    pub paths: Arc<Paths>,
}

/// What the deck holds, stored on the deck itself (SET_META) so it stays true across computers.
#[derive(Default, Clone)]
struct Manifest {
    /// page id -> deck page slot. The first page always uses slot 0, the deck's home page.
    slots: BTreeMap<String, u8>,
    /// (slot, key) -> look hash of what is stored there
    keys: BTreeMap<(u8, u8), String>,
    actions: String,
    settings: String,
}

const MANIFEST_VERSION: u32 = 2;
const NO_ICON: &str = "......";

/// The stored form: one string per page holding a six-character hash for each key.
#[derive(Serialize, Deserialize)]
struct ManifestFile {
    v: u32,
    p: BTreeMap<String, (u8, String)>,
    a: String,
    s: String,
}

impl Manifest {
    /// `keys` is how many the deck has.
    fn encode(&self, keys: u8) -> Vec<u8> {
        let p = self
            .slots
            .iter()
            .map(|(id, &slot)| {
                // six characters each, or the whole manifest is unreadable next time
                let h: String = (0..keys).map(|k| self.keys.get(&(slot, k)).and_then(|h| h.get(..6)).filter(|h| h.len() == 6).unwrap_or(NO_ICON)).collect();
                (id.clone(), (slot, h))
            })
            .collect();
        serde_json::to_vec(&ManifestFile { v: MANIFEST_VERSION, p, a: self.actions.clone(), s: self.settings.clone() }).unwrap_or_default()
    }

    fn decode(b: &[u8], keys: u8) -> Option<Manifest> {
        let f: ManifestFile = serde_json::from_slice(b).ok()?;
        if f.v != MANIFEST_VERSION {
            return None;
        }
        let mut m = Manifest { actions: f.a, settings: f.s, ..Default::default() };
        for (id, (slot, hashes)) in f.p {
            if hashes.len() != keys as usize * 6 {
                return None; // it had other firmware, for another number of keys
            }
            for k in 0..keys as usize {
                let h = hashes.get(k * 6..k * 6 + 6)?;
                if h != NO_ICON {
                    m.keys.insert((slot, k as u8), h.to_string());
                }
            }
            m.slots.insert(id, slot);
        }
        Some(m)
    }
}

pub fn start(app: AppHandle, paths: Paths) -> Engine {
    let paths = Arc::new(paths);
    let config = config::load(&paths);
    crate::lang::choose(&config.language);
    let page_id = config.pages[0].id.clone();
    let shared = Arc::new(Mutex::new(Shared { config, pairs: wifi::load(&paths.wifi), connections: HashMap::new(), decks: vec![Status::default()], selected: 0, pictures: HashMap::new() }));
    let (tx, rx) = channel::<Cmd>();

    let (ptx, psh, pfile) = (tx.clone(), shared.clone(), paths.wifi.clone());
    std::thread::Builder::new().name("deck-link".into()).spawn(move || find_decks(ptx, psh, pfile)).expect("thread");

    let ftx = tx.clone();
    crate::system::watch_foreground(move |exe| {
        let _ = ftx.send(Cmd::Foreground(exe));
    });

    let plugins = Plugins::new(paths.plugins.clone(), tx.clone());
    let mut d = Deck::new(0);
    d.page_id = page_id;
    let ltx = tx.clone();
    let state = State {
        d,
        decks: Vec::new(),
        host: Host::new(plugins.clone()),
        save_due: None,
        app,
        paths: paths.clone(),
        shared: shared.clone(),
        tx: tx.clone(),
        rx,
        later: VecDeque::new(),
        audio: Audio::default(),
        audio_on: false,
        playing: None,
        media: Default::default(),
        cover_no: 0,
        accent: String::new(),
        hub: Hub::new(move |w, r| drop(ltx.send(Cmd::Live(w, r)))),
        readings: HashMap::new(),
        runs: HashMap::new(),
        told_at: HashMap::new(),
        untold: HashMap::new(),
        told_look: HashMap::new(),
        media_on: false,
        obs: None,
        obs_want: None,
        obs_tx: None,
        app_mutes: HashMap::new(),
        app_due: Instant::now(),
        toggled: HashSet::new(),
        timers: HashMap::new(),
        bases: HashMap::new(),
        font: None,
        cycles: HashMap::new(),
        sounds: HashMap::new(),
        mouse: None,
        dial_at: HashMap::new(),
        ports: Default::default(),
        midi_now: HashMap::new(),
        osc_now: HashMap::new(),
        osc_tx: None,
        osc_held: HashMap::new(),
        midi_held: HashMap::new(),
        lock_seen: None,
        touched: Instant::now(),
    };
    std::thread::Builder::new().name("deck-engine".into()).spawn(move || state.run()).expect("thread");
    Engine { plugins, tx: Mutex::new(tx), shared, paths }
}

/// Looks for decks every 2 s. Each one found gets a thread that reads from it. The cable goes first; decks
/// that were set up for Wi-Fi are tried while they are not connected.
fn find_decks(tx: Sender<Cmd>, shared: Arc<Mutex<Shared>>, pairs_file: std::path::PathBuf) {
    let mut open: Vec<(String, Arc<Link>)> = Vec::new(); // by port
    let mut air: Vec<(String, Arc<Link>)> = Vec::new(); // by deck id
    let (mut n, mut round, mut repairable) = (0u32, 0u32, false);
    let start = |n: &mut u32, link: Arc<Link>| {
        *n += 1;
        let (tx, n) = (tx.clone(), *n);
        let _ = std::thread::Builder::new().name("deck-read".into()).spawn(move || {
            let _ = tx.send(Cmd::Connected(n, link.clone()));
            link.read_loop(&From_(tx, n));
        });
    };
    loop {
        open.retain(|l| l.1.alive());
        air.retain(|l| l.1.alive());
        let ports = device::find_ports();
        for (name, serial) in &ports {
            if open.iter().any(|o| o.0 == *name) {
                continue;
            }
            // the same deck by Wi-Fi: the cable takes over, next time round
            let same: Vec<_> = air.iter().filter(|a| serial.as_ref().map_or(true, |s| s.eq_ignore_ascii_case(&a.0))).collect();
            if !same.is_empty() {
                same.iter().for_each(|a| a.1.close());
            } else if let Ok(link) = Link::open(name) {
                open.push((name.clone(), link.clone()));
                start(&mut n, link);
            }
        }
        let (mut pairs, updating) = {
            let sh = shared.lock().unwrap();
            let mut p = sh.pairs.clone();
            p.retain(|id, _| !sh.decks.iter().any(|d| d.connected && d.caps.as_ref().is_some_and(|c| c.id == *id)));
            (p, sh.decks.iter().any(|d| d.updating.is_some()))
        };
        pairs.retain(|id, _| !air.iter().any(|a| a.0 == *id) && !ports.iter().any(|p| p.1.as_ref().is_some_and(|s| s.eq_ignore_ascii_case(id))));
        // less often while another deck is in use
        if !pairs.is_empty() && (open.is_empty() || round % 5 == 0) {
            if let Some((s, id, address)) = wifi::reach(&pairs, round % 8 == 1 || (!open.is_empty() && round % 40 == 0)) {
                let mut sh = shared.lock().unwrap();
                if let Some(p) = sh.pairs.get_mut(&id).filter(|p| p.address != address) {
                    p.address = address.clone();
                    let _ = wifi::save(&pairs_file, &sh.pairs);
                }
                drop(sh);
                let link = Link::wireless(s, &address);
                watch_wireless(link.clone());
                air.push((id, link.clone()));
                start(&mut n, link);
            }
        }
        // Bluetooth, for V4 decks that were once plugged in and are not reached another way. A scan takes a few seconds.
        if round % 4 == 3 && !updating {
            let mut known = ble::load(&pairs_file.with_file_name("bluetooth.json"));
            {
                let sh = shared.lock().unwrap();
                known.retain(|id, _| !sh.decks.iter().any(|d| d.connected && d.caps.as_ref().is_some_and(|c| c.id == *id)));
            }
            known.retain(|id, _| !air.iter().any(|a| a.0 == *id) && !ports.iter().any(|p| p.1.as_ref().is_some_and(|s| s.replace(':', "").eq_ignore_ascii_case(id))));
            let found = ble::reach(&known).and_then(|(b, id)| {
                let key = wifi::unhex(known.get(&id)?)?;
                Some((wifi::Secure::over(wifi::Pipe::Ble(b), &key).ok()?, id))
            });
            if let Some((s, id)) = found {
                let link = Link::bluetooth(s, &id);
                watch_wireless(link.clone());
                air.push((id, link.clone()));
                start(&mut n, link);
            }
        }
        let now = !updating && !update::updater_drives().is_empty();
        if now != repairable {
            repairable = now;
            if tx.send(Cmd::Repairable(now)).is_err() {
                return;
            }
        }
        round = round.wrapping_add(1);
        std::thread::sleep(Duration::from_millis(2000));
    }
}

/// A wireless deck can vanish without a word, so it is asked for a sign of life.
fn watch_wireless(link: Arc<Link>) {
    let _ = std::thread::Builder::new().name("deck-wifi".into()).spawn(move || {
        let mut n = 0;
        while link.alive() {
            std::thread::sleep(Duration::from_secs(2));
            n += 1;
            if n % 3 == 0 && link.hello().is_err() {
                link.close();
            }
        }
    });
}

pub fn device_of(s: &Status) -> plugins::Device {
    let c = s.caps.clone().unwrap_or_default();
    plugins::Device { id: c.id, name: c.model, connected: s.connected, grid: s.grid() }
}

/// The first page of a profile.
fn home_of(cfg: &Config, profile: Option<&str>) -> usize {
    profile.and_then(|f| cfg.pages.iter().position(|p| p.profile == f && p.parent.is_empty())).unwrap_or(0)
}

/// The plugin actions on a page.
fn plugin_uses(p: &Page) -> BTreeMap<plugins::At, Use> {
    let keys = p.keys.iter().enumerate().map(|(k, key)| (k as u8, &key.action));
    let dials = p.dials.iter().enumerate().map(|(i, d)| (DIAL + i as u8, &d.plugin));
    keys.chain(dials)
        .filter_map(|(n, a)| match a {
            Action::Plugin { plugin, action, settings, .. } => Some(((p.id.clone(), n), Use { plugin: plugin.clone(), action: action.clone(), settings: settings.clone() })),
            _ => None,
        })
        .collect()
}

pub fn picture_url(i: &image::RgbaImage) -> String {
    use base64::Engine as _;
    let mut b = std::io::Cursor::new(Vec::new());
    let _ = i.write_to(&mut b, image::ImageFormat::Png);
    format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(b.into_inner()))
}

/// A plugin may change its picture all the time, but a key is not drawn more often than this.
const DRAW_EVERY: Duration = Duration::from_millis(100);

/// One deck: its connection, and what is going on on it.
struct Deck {
    /// Stays the same while the app runs, also when the deck goes and comes back.
    no: u32,
    /// The connection its events come from.
    link_no: u32,
    status: Status,
    link: Option<Arc<Link>>,
    manifest: Option<Manifest>,
    slots: BTreeMap<String, u8>,
    /// The slot on the deck's screen.
    shown: Option<u8>,
    page: usize,
    page_id: String,
    /// Page ids, for "back".
    history: Vec<String>,
    /// The page to return to when the program that switched pages is no longer in front.
    before_app: Option<String>,
    held: HashMap<u8, Vec<u8>>,
    testing: bool,
    /// The setup changed during a test, so a sync is owed when it ends.
    stale: bool,
    /// This app sent the deck an update.
    sent_update: bool,
    /// Slot -> bit per key of the deck, as last told to it.
    masks: HashMap<u8, u64>,
    /// Key -> what its live text was drawn from.
    live_sent: HashMap<u8, String>,
    /// Keys have the color of an album now.
    tinted: bool,
    /// What the deck knows of the keys that show the time, so it draws them itself.
    clocks_sent: String,
    /// A flash is on the screen. When it ends the deck draws the key from storage, without live text.
    flash_until: Option<Instant>,
    gestures: HashMap<u8, Gesture>,
    /// Unlock keys held now, and keys that need one and were refused, so their release does nothing either.
    unlocks: std::collections::HashSet<u8>,
    refused: std::collections::HashSet<u8>,
    /// Keys that count down before they do something.
    waits: HashMap<(String, u8), Wait>,
    /// Held keys that repeat, and when they do next.
    repeats: HashMap<u8, (Action, Origin, Instant)>,
    /// Sounds that end when their key is let go.
    sounds_held: HashMap<u8, Arc<AtomicBool>>,
    /// Per dial, while it is pushed and has actions for turning it then: was it turned?
    pushed: [Option<bool>; config::MAX_DIALS],
    rest: Rest,
    /// The page to return to from the one shown while nobody is there.
    saver: Option<String>,
    /// Switched off by a key, until the deck is touched.
    slept: bool,
    /// When a plugin's key was last drawn, and when one that had to wait is due.
    drawn_at: HashMap<u8, Instant>,
    draw_due: Option<Instant>,
}

impl Deck {
    fn new(no: u32) -> Deck {
        Deck {
            no,
            link_no: 0,
            status: Status { no, ..Default::default() },
            link: None,
            manifest: None,
            slots: BTreeMap::new(),
            shown: None,
            page: 0,
            page_id: String::new(),
            history: Vec::new(),
            before_app: None,
            held: HashMap::new(),
            testing: false,
            stale: false,
            sent_update: false,
            masks: HashMap::new(),
            live_sent: HashMap::new(),
            tinted: false,
            clocks_sent: String::new(),
            flash_until: None,
            gestures: HashMap::new(),
            unlocks: Default::default(),
            refused: Default::default(),
            waits: HashMap::new(),
            repeats: HashMap::new(),
            sounds_held: HashMap::new(),
            pushed: [None; config::MAX_DIALS],
            rest: Rest::Awake,
            saver: None,
            slept: false,
            drawn_at: HashMap::new(),
            draw_due: None,
        }
    }

    fn id(&self) -> Option<&str> {
        self.status.caps.as_ref().map(|c| c.id.as_str())
    }
}

struct State {
    /// The deck that everything below is about right now, and the others. See `with_deck`.
    d: Deck,
    decks: Vec<Deck>,
    host: Host,
    /// Plugins changed settings that are not in the file yet.
    save_due: Option<Instant>,
    app: AppHandle,
    paths: Arc<Paths>,
    shared: Arc<Mutex<Shared>>,
    tx: Sender<Cmd>,
    rx: Receiver<Cmd>,
    /// Commands that arrived during a sync and have to wait for it.
    later: VecDeque<Cmd>,

    // what keys can show
    audio: Audio,
    audio_on: bool,
    /// None: not known, or not asked yet.
    playing: Option<bool>,
    media: system::Media,
    cover_no: u32,
    /// The color of the album cover.
    accent: String,
    hub: Hub,
    readings: HashMap<Want, Reading>,
    /// Focus timers and stopwatches.
    runs: HashMap<(String, u8), Run>,
    /// When a live key's picture last went to the editor.
    told_at: HashMap<plugins::At, Instant>,
    /// Pictures that came too soon after the last one, for the editor.
    untold: HashMap<plugins::At, image::RgbaImage>,
    /// What the editor last got for a key that the deck draws itself, in its second look or not.
    told_look: HashMap<plugins::At, String>,
    media_on: bool,
    obs: Option<obs::Live>,
    obs_want: Option<obs::Want>,
    obs_tx: Option<Sender<Option<obs::Want>>>,
    /// App name as written in the action -> muted. Windows does not report these, so they are looked up
    /// every 2 s, and only while a key on the screen shows one.
    app_mutes: HashMap<(String, bool), bool>,
    app_due: Instant,
    /// Keys whose state nobody can know: pressed an odd number of times.
    toggled: HashSet<(String, u8)>,
    timers: HashMap<(String, u8), Instant>,
    /// Pictures under live text, so a clock does not decode a file every minute.
    bases: HashMap<String, image::RgbaImage>,
    font: Option<ab_glyph::FontVec>,

    /// The action a Cycle runs next.
    cycles: HashMap<(String, u8), usize>,
    /// Files playing now, each with its stop flag.
    sounds: HashMap<String, Vec<Arc<AtomicBool>>>,
    /// The recording of the mouse that is playing, and how to end it.
    mouse: Option<(String, Arc<AtomicBool>)>,
    /// Which of its functions a dial has now.
    dial_at: HashMap<(String, u8), usize>,

    ports: crate::music::Ports,
    /// Notes and controls by port, as last heard from a program or set here.
    midi_now: HashMap<(String, (bool, u8, u8)), u8>,
    /// Where OSC values that a key or dial moves are now.
    osc_now: HashMap<(String, u16, String), f32>,
    osc_tx: Option<Sender<(String, u16, Vec<u8>, Origin)>>,
    osc_held: HashMap<u32, Action>,
    midi_held: HashMap<u32, Action>,

    /// Whether the computer was locked, and when that was asked.
    lock_seen: Option<(Instant, bool)>,
    /// When a key or dial was last used.
    touched: Instant,
}

/// The screen while nobody uses the computer.
#[derive(Clone, Copy, PartialEq)]
enum Rest {
    Awake,
    Dim,
    Off,
}

/// A focus timer or stopwatch.
#[derive(Clone, Default)]
struct Run {
    /// When it was started, while it runs.
    since: Option<Instant>,
    /// What had passed before that.
    before: Duration,
    /// Which part of a focus timer: work is even, breaks are odd.
    part: usize,
}

impl Run {
    fn passed(&self) -> Duration {
        self.before + self.since.map_or(Duration::ZERO, |t| t.elapsed())
    }

    fn start_stop(&mut self) {
        self.before = self.passed();
        self.since = if self.since.is_some() { None } else { Some(Instant::now()) };
    }
}

/// How long a part of a focus timer takes.
fn part_length(work: u32, rest: u32, long: u32, part: usize) -> Duration {
    let min = if part % 2 == 0 { work } else if part % 8 == 7 { long } else { rest };
    Duration::from_secs(min.clamp(1, 600) as u64 * 60)
}

/// Numbers in an `Origin`: first a key by its spot (see `config::Grid`), then its hold and double-press actions, then
/// the dials.
const HOLD: u8 = config::MAX_KEYS as u8;
const DOUBLE: u8 = 2 * HOLD;
const DIAL: u8 = plugins::DIAL;
/// After the page of a triple-press, whose number is that of the double-press: a byte has no room for more.
const TRIPLE: &str = "+3";

fn key_of(n: u8) -> Option<u8> {
    match n {
        0..HOLD => Some(n),
        HOLD..DOUBLE => Some(n - HOLD),
        DOUBLE..DIAL => Some(n - DOUBLE),
        _ => None,
    }
}

/// Between two pictures of a live key for the editor.
const TELL_EVERY: Duration = Duration::from_millis(900);
const HOLD_AFTER: Duration = Duration::from_millis(400);
const DOUBLE_WITHIN: Duration = Duration::from_millis(250);
const REPEAT_EVERY: Duration = Duration::from_millis(120);

/// A key that does different things when tapped, held or pressed several times, while that is undecided.
struct Gesture {
    key: Key,
    page: String,
    /// How often it was pressed: 1, or 2 if a third press counts.
    presses: u8,
    /// Released, and waiting for another press.
    up: bool,
    since: Instant,
}

/// A key with `Key::wait`, since it was pressed.
struct Wait {
    key: Key,
    since: Instant,
}

impl Wait {
    fn length(&self) -> Duration {
        Duration::from_secs(self.key.wait.min(86_400) as u64)
    }
    fn end(&self) -> Instant {
        self.since + self.length()
    }
    /// The seconds that are left, and a ring around them that closes.
    fn reading(&self) -> Reading {
        let left = self.end().saturating_duration_since(Instant::now());
        // in steps, so a long one does not draw the same picture again and again
        let part = (left.as_secs_f32() / self.length().as_secs_f32().max(0.1) * 120.0).ceil() / 120.0;
        let secs = left.as_millis().div_ceil(1000) as u64;
        Reading { text: if secs < 60 { secs.to_string() } else { countdown(secs) }, art: live::ring(part), ..Default::default() }
    }
}

impl Gesture {
    fn decided_at(&self) -> Instant {
        self.since + if self.up { DOUBLE_WITHIN } else { HOLD_AFTER }
    }
}

const GREEN: u16 = 0x2DAC;
const RED: u16 = 0xE1E7;
const AMBER: u16 = 0xFD20;
/// The media key's code.
const PLAY_PAUSE: u16 = 0xCD;
const APP_MUTE_EVERY: Duration = Duration::from_secs(2);

/// What has to be looked up: is this program muted, or running? (name, true for running)
fn looked_up(a: &Action) -> Option<(String, bool)> {
    match a {
        Action::AppVolume { app, change: 0 } => Some((app.trim().to_string(), false)),
        Action::Open { target, .. } if cfg!(windows) && target.trim().to_ascii_lowercase().ends_with(".exe") => Some((target.trim().to_string(), true)),
        Action::Multi { steps } => steps.iter().find_map(|s| looked_up(&s.action)),
        _ => None,
    }
}

fn countdown(s: u64) -> String {
    if s >= 3600 {
        format!("{}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60)
    } else {
        format!("{}:{:02}", s / 60, s % 60)
    }
}

/// Encodes an action the deck can run as its own keyboard, if it is one.
pub fn deck_blob(a: &Action) -> Option<Vec<u8>> {
    match a {
        Action::Hotkey { mods, keys } => {
            let mut v = vec![1, *mods];
            v.extend(keys.iter().take(6).copied());
            Some(v)
        }
        Action::Media { usage } => Some(vec![2, *usage as u8, (*usage >> 8) as u8]),
        Action::Text { text, enter, .. } => {
            let mut v = vec![3];
            v.extend(text.bytes().chain(enter.then_some(b'\n')).filter(|b| b.is_ascii() && *b != 0).take(62));
            Some(v)
        }
        Action::Midi { port, kind, channel, number, value, mode, step } if port.is_empty() && !matches!(mode.as_str(), "toggle" | "step") => {
            let (down, up) = crate::music::midi(kind, mode, *channel, *number, *value, *step);
            Some(crate::music::midi_blob(&down, &up))
        }
        _ => None,
    }
}

/// A key that changes pages, for the deck alone: 5, 0 and the deck's number of the page, or 5, 1 for the page before and
/// the page to go to if there is none (0xFF: stay).
/// None for a page that is not on the deck, or one on another deck.
fn page_blob(cfg: &Config, from: usize, a: &Action, slots: &BTreeMap<String, u8>) -> Option<Vec<u8>> {
    let Action::Page { target, deck } = a else { return None };
    if !deck.is_empty() {
        return None;
    }
    let to = match target.as_str() {
        // a folder opened some other way still leads out
        "back" => return Some(vec![5, 1, cfg.page_index(&cfg.pages.get(from)?.parent).and_then(|i| slots.get(&cfg.pages[i].id)).copied().unwrap_or(0xFF)]),
        "next" | "prev" | "home" => cfg.neighbor(from, target),
        t if t.starts_with("profile-") || t.starts_with('=') => cfg.profile_page(from, t)?,
        id => cfg.page_index(id)?,
    };
    slots.get(&cfg.pages.get(to)?.id).map(|s| vec![5, 0, *s])
}

/// What a key with a live value shows on the deck without the app: its value as far as it is known, and a dash for what only
/// the computer can tell. None for keys that show nothing live, or that a plugin draws.
fn offline(key: &Key, dials: &[config::Dial]) -> Option<(Option<Reading>, Option<String>)> {
    let dash = |label: &str| Some((Some(Reading { text: "–".into(), label: label.into(), below: "No data".into(), ..Default::default() }), None));
    match &key.action {
        Action::Timer { seconds } => return Some((None, Some(countdown(*seconds as u64)))),
        Action::Focus { work, rest, long } => return Some((Some(Reading { text: countdown(part_length(*work, *rest, *long, 0).as_secs()), label: "Focus 1".into(), ..Default::default() }), None)),
        Action::Stopwatch => return Some((Some(Reading { text: "0:00".into(), label: "Stopwatch".into(), ..Default::default() }), None)),
        Action::Plugin { .. } => return None,
        _ => {}
    }
    match key.live.as_str() {
        "" => None,
        "time24" | "time12" | "clock" => Some((None, Some("--:--".into()))),
        "date" => Some((None, Some("–".into()))),
        "volume" => Some((None, Some("–%".into()))),
        l if l.starts_with("dial") => {
            let d = l.as_bytes().get(4).map_or(0, |b| b.wrapping_sub(b'1')) as usize;
            Some((None, Some(dials.get(d).map(|f| f.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| format!("Dial {}", d + 1)).replace(' ', "\n"))))
        }
        "weather" => Some((Some(Reading { text: "–°".into(), label: "Weather".into(), below: "No data".into(), ..Default::default() }), None)),
        "song" => Some((Some(Reading { text: "–".into(), label: "No music".into(), ..Default::default() }), None)),
        "cover" => Some((Some(Reading { label: "No cover".into(), ..Default::default() }), None)),
        "meeting" => dash("Meeting"),
        "level" => dash("Level"),
        "lufs" => dash("LUFS"),
        "down" => dash("Download"),
        "up" => dash("Upload"),
        "ping" => dash("Ping"),
        "disk" => dash("Disk"),
        "value" => dash(""),
        l => dash(&l.to_uppercase()),
    }
}

/// How a V4 draws a key that shows the time: 0 not at all, 1 24 hours, 2 12 hours, 3 the date, 4 a clock face.
fn clock_style(live: &str) -> u8 {
    match live {
        "time24" => 1,
        "time12" => 2,
        "date" => 3,
        "clock" => 4,
        _ => 0,
    }
}

/// SET_TIME: seconds since 1970 (UTC), the offset of local time in minutes, when it changes next (summer time) and to what.
fn time_now() -> Vec<u8> {
    use chrono::{Local, Offset, TimeZone};
    let now = chrono::Utc::now().timestamp();
    let off = |t: i64| Local.timestamp_opt(t, 0).single().map_or(0, |d| d.offset().fix().local_minus_utc() / 60) as i16;
    let here = off(now);
    // the next change within a year: by the hour, then to the minute
    let mut change = (0i64, here);
    if let Some(h) = (1..=24 * 400).map(|i| now + i * 3600).find(|&t| off(t) != here) {
        let (mut lo, mut hi) = (h - 3600, h);
        while hi - lo > 60 {
            let mid = (lo + hi) / 2;
            if off(mid) == here { lo = mid } else { hi = mid }
        }
        change = (hi, off(hi));
    }
    let mut p = (now as u32).to_le_bytes().to_vec();
    p.extend(here.to_le_bytes());
    p.extend((change.0 as u32).to_le_bytes());
    p.extend(change.1.to_le_bytes());
    p
}

/// Timers and dial functions for firmware 0.11, which runs them itself.
fn alone_blob(a: &Action, dials: &[config::Dial], modes: u8) -> Option<Vec<u8>> {
    if modes == 0 {
        return None;
    }
    let timer = |kind: u8, s: u32| { let mut v = vec![6, kind]; v.extend(s.to_le_bytes()); Some(v) };
    match a {
        Action::Timer { seconds } => timer(0, *seconds),
        Action::Focus { work, .. } => timer(0, work.clamp(&1, &600) * 60),
        Action::Stopwatch => timer(1, 0),
        Action::DialNext { dial } => {
            let d = dials.get(*dial as usize)?;
            let n = (d.more.len() + 1).min(modes as usize) as u8;
            let mut v = vec![7, *dial, n];
            for f in std::iter::once(d).chain(d.more.iter()).take(n as usize) {
                let name: Vec<u8> = f.name.bytes().filter(|b| b.is_ascii_graphic() || *b == b' ').take(14).collect();
                if v.len() + name.len() + 1 > 64 {
                    break;
                }
                v.extend(name);
                v.push(0);
            }
            Some(v)
        }
        _ => None,
    }
}

fn hash_of(data: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    format!("{:x}", Sha256::digest(data))[..16].to_string()
}

impl State {
    fn run(mut self) {
        self.use_plugins();
        loop {
            let cmd = match self.later.pop_front() {
                Some(c) => c,
                None => {
                    let next = match self.next_tick() {
                        // nothing on the screen changes by itself: sleep until something happens
                        None => self.rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
                        Some(t) => self.rx.recv_timeout(t),
                    };
                    match next {
                        Ok(c) => c,
                        Err(RecvTimeoutError::Timeout) => {
                            self.tick();
                            continue;
                        }
                        Err(RecvTimeoutError::Disconnected) => return,
                    }
                }
            };
            self.handle(cmd, false);
            self.tick();
        }
    }

    /// Runs `f` with another deck in `self.d`.
    fn with_deck(&mut self, no: u32, f: impl FnOnce(&mut State)) {
        if self.d.no == no {
            return f(self);
        }
        if let Some(i) = self.decks.iter().position(|d| d.no == no) {
            std::mem::swap(&mut self.d, &mut self.decks[i]);
            f(self);
            std::mem::swap(&mut self.d, &mut self.decks[i]);
        }
    }

    fn each_deck(&mut self, mut f: impl FnMut(&mut State)) {
        let mut all: Vec<u32> = std::iter::once(self.d.no).chain(self.decks.iter().map(|d| d.no)).collect();
        all.sort();
        for no in all {
            self.with_deck(no, &mut f);
        }
    }

    fn all_decks(&self) -> impl Iterator<Item = &Deck> {
        std::iter::once(&self.d).chain(&self.decks)
    }

    /// For threads that report back about this deck.
    fn to_me(&self) -> To {
        To(self.tx.clone(), self.d.no)
    }

    /// Finds whose connection or business this is. `busy`: a sync is running, so only what may interrupt it.
    fn handle(&mut self, cmd: Cmd, busy: bool) {
        match cmd {
            Cmd::On(no, c) => self.with_deck(no, |s| s.handle_here(*c, busy)),
            Cmd::Dev(link, e) => {
                let no = self.all_decks().find(|d| d.link_no == link).map(|d| d.no);
                if let Some(no) = no {
                    self.with_deck(no, |s| s.handle_here(Cmd::Dev(link, e), busy));
                }
            }
            Cmd::Connected(..) | Cmd::ConfigChanged if busy => self.later.push_back(cmd),
            Cmd::Connected(n, link) => self.connect(n, link),
            Cmd::ConfigChanged => {
                crate::lang::choose(&self.config().language);
                self.bases.clear();
                self.each_deck(|s| s.handle_here(Cmd::ConfigChanged, false));
                self.follow();
                self.use_plugins();
            }
            Cmd::Test(false) => self.each_deck(|s| s.handle_here(Cmd::Test(false), busy)),
            Cmd::Foreground(exe) => self.each_deck(|s| s.on_foreground(&exe)),
            Cmd::Repairable(r) => self.each_deck(|s| s.set_status(|s| s.repairable = r)),
            other => self.handle_here(other, busy),
        }
    }

    /// A deck that was here before gets its old place back.
    fn connect(&mut self, n: u32, link: Arc<Link>) {
        // a deck that is still starting can miss the first message
        for _ in 0..3 {
            if link.hello().is_ok() || !link.alive() {
                break;
            }
        }
        let id = link.caps().map_or("unknown".to_string(), |c| c.id);
        let known = self.config().decks;
        let old = self.all_decks().find(|d| d.id() == Some(&id) && d.link.is_none()).or(self.all_decks().find(|d| d.id().is_none() && d.link.is_none()));
        let no = match old.map(|d| d.no) {
            Some(no) => no,
            None => {
                let no = self.all_decks().map(|d| d.no).max().unwrap_or(0) + 1;
                self.decks.push(Deck::new(no));
                no
            }
        };
        self.with_deck(no, |s| {
            let cfg = s.config();
            // a deck with pages of its own starts there
            let mine = known.get(&id).and_then(|d| d.profile.clone());
            let outside = cfg.page_index(&s.d.page_id).map_or(true, |i| mine.as_ref().is_some_and(|m| cfg.pages[i].profile != *m));
            if outside {
                s.d.page = home_of(&cfg, mine.as_deref());
                s.d.page_id = cfg.pages[s.d.page].id.clone();
            }
            s.d.link_no = n;
            s.on_connect(link);
        });
        // the editor shows a deck that is there
        let mut sh = self.shared.lock().unwrap();
        if !sh.status().connected && sh.decks.iter().any(|d| d.no == no && d.connected) {
            sh.selected = no;
            drop(sh);
            let _ = self.app.emit("deck-selected", no);
        }
    }

    /// What is due now, then the screens.
    fn tick(&mut self) {
        self.each_deck(|s| s.due());
        let now = Instant::now();
        let rung: Vec<(String, u8)> = self.timers.iter().filter(|(_, e)| **e <= now).map(|(k, _)| k.clone()).collect();
        for t in &rung {
            self.timers.remove(t);
            system::beep();
        }
        if self.save_due.is_some_and(|t| t <= now) {
            self.save_due = None;
            let cfg = self.config();
            let _ = config::save(&self.paths, &cfg);
        }
        self.each_deck(|s| s.update_rest());
        self.run_timers();
        self.measure();
        self.show_plugins();
        self.each_deck(|s| s.refresh());
        for t in rung {
            self.flash(&Some(t), AMBER, 3000);
        }
    }

    fn handle_here(&mut self, cmd: Cmd, busy: bool) {
        if busy {
            return self.on_input(cmd);
        }
            match cmd {
                Cmd::Dev(_, Event::Lost) => {
                    self.release_all();
                    self.d.link = None;
                    self.d.manifest = None;
                    self.d.shown = None;
                    self.d.held.clear();
                    self.forget_presses();
                    self.set_status(|s| {
                        s.connected = false;
                        s.wireless = false;
                        s.wifi = Default::default();
                        s.new_firmware = None;
                        s.syncing = false;
                        s.info = None;
                        s.caps = None;
                    });
                    self.follow();
                }
                Cmd::Identify => {
                    let g = self.grid();
                    for k in (0..g.keys()).map(|n| g.spot(n)) {
                        self.flash_here(&Some((self.d.page_id.clone(), k)), GREEN, 1200);
                    }
                }
                Cmd::ConfigChanged => {
                    // pages may have moved or gone: follow the one being shown by its id
                    let cfg = self.config();
                    self.d.page = cfg.page_index(&self.d.page_id).unwrap_or(0);
                    self.d.page_id = cfg.pages[self.d.page].id.clone();
                    self.d.history.retain(|p| cfg.page_index(p).is_some());
                    if self.d.testing {
                        self.d.stale = true;
                    } else {
                        self.sync();
                        self.show_current();
                    }
                }
                Cmd::Test(on) if on != self.d.testing => {
                    self.d.testing = on;
                    self.release_all();
                    self.forget_presses();
                    if !on {
                        if std::mem::take(&mut self.d.stale) {
                            self.sync();
                        }
                        self.d.shown = None; // the guide painted over it
                        self.show_current();
                    }
                }
                Cmd::Test(_) => {}
                Cmd::TestFill(keys, color) => {
                    if let (true, Some(l)) = (self.d.testing, &self.d.link) {
                        for k in keys {
                            let _ = l.request(msg::FILL, &[k, 0, color as u8, (color >> 8) as u8]);
                        }
                    }
                }
                Cmd::DialSetup { invert, buttons } => {
                    if let Some(l) = &self.d.link {
                        let _ = l.request(msg::SETTINGS, &[invert, buttons as u8]);
                    }
                }
                Cmd::UpdateDeck => self.update_deck(),
                Cmd::SendBoard(j) => self.send_board(j),
                Cmd::Repair => self.repair(),
                Cmd::Wifi(to) => {
                    if let Err(e) = self.setup_wifi(to) {
                        self.set_status(|s| s.error = Some(e));
                    }
                }
                Cmd::Home(to) => {
                    if let Err(e) = self.setup_home(to) {
                        self.set_status(|s| s.error = Some(e));
                    }
                }
                Cmd::Layout(v) => self.set_layout(v),
                Cmd::Brightness(b) => {
                    if let Some(l) = &self.d.link {
                        let _ = l.request(msg::BRIGHTNESS, &[b, 0]);
                    }
                }
                other => self.on_input(other),
            }
    }

    /// Commands that may also run in the middle of a sync, so the deck never feels stuck.
    fn on_input(&mut self, cmd: Cmd) {
        match cmd {
            Cmd::Dev(_, Event::Key { key, down }) => self.on_key(key, down),
            Cmd::Dev(_, Event::Dial { dial, clicks }) => self.on_dial(dial, clicks),
            Cmd::Dev(_, Event::DialPress { dial, down }) => self.on_dial_press(dial, down),
            Cmd::Dev(_, Event::Midi(m)) => {
                if let Some((what, v)) = crate::music::midi_value(&m) {
                    self.midi_now.insert((String::new(), what), v);
                }
            }
            Cmd::ShowPage(p) => self.go(p, true),
            Cmd::Run(a, o) => self.tap(&a, &o),
            Cmd::Failed(e, o) => self.fail(e, &o),
            Cmd::Done(o) => {
                // a key with a second look already shows what happened
                let shows = o.as_ref().and_then(|(_, k)| self.page_now().keys.get(key_of(*k)? as usize).map(|k| k.on.is_some()));
                if shows == Some(false) {
                    self.flash(&o, GREEN, 350);
                }
            }
            Cmd::SoundOver(path, flag, r, o) => {
                if let Some(v) = self.sounds.get_mut(&path) {
                    v.retain(|s| !Arc::ptr_eq(s, &flag));
                    if v.is_empty() {
                        self.sounds.remove(&path);
                    }
                }
                if let Err(e) = r {
                    self.fail(format!("Could not play {path}: {e}"), &o);
                }
            }
            Cmd::MouseOver(flag, r, o) => {
                if self.mouse.as_ref().is_some_and(|m| Arc::ptr_eq(&m.1, &flag)) {
                    self.mouse = None;
                }
                if let Err(e) = r {
                    self.fail(e, &o);
                }
            }
            Cmd::Updating(s) => self.set_status(|st| st.updating = s),
            Cmd::Audio(a) => self.audio = a,
            Cmd::Media(mut m) => {
                // sim builds: a song and cover out of a file, "title|artist|picture", or empty for none
                #[cfg(feature = "sim")]
                if let Some(t) = std::env::var("MACDECK_SIM_SONG").ok().and_then(|f| std::fs::read_to_string(f).ok()) {
                    let p: Vec<&str> = t.trim().split('|').collect();
                    m = system::Media { playing: p.len() > 2, title: p[0].into(), artist: p.get(1).unwrap_or(&"").to_string(), cover: p.get(2).and_then(|f| image::open(f).ok()).map(|i| Arc::new(i.to_rgba8())) };
                }
                #[cfg(not(feature = "sim"))]
                let _ = &mut m;
                self.playing = Some(m.playing);
                let same = match (&self.media.cover, &m.cover) {
                    (Some(a), Some(b)) => Arc::ptr_eq(a, b),
                    (a, b) => a.is_none() && b.is_none(),
                };
                if !same {
                    self.cover_no += 1;
                    self.accent = m.cover.as_ref().map(|c| render::accent(c)).unwrap_or_default();
                }
                self.media = m;
            }
            Cmd::Live(w, r) => drop(self.readings.insert(w, r)),
            Cmd::Plugin(s) => {
                let e = self.host.hear(s);
                self.effects(e);
            }
            Cmd::StopPlugin(id, done) => {
                self.host.stop(&id);
                let _ = done.send(());
            }
            Cmd::PluginsChanged => {
                self.d.live_sent.clear();
                let e = self.host.changed();
                self.effects(e);
            }
            Cmd::CapsNow(c) => self.set_status(|s| s.caps = Some(c)),
            Cmd::WifiNow(w) => {
                self.remember_address(&w.address);
                self.set_status(|s| s.wifi = WifiStatus { network: s.wifi.network.clone(), ..w });
            }
            Cmd::Obs(l) => self.obs = l,
            other => self.later.push_back(Cmd::On(self.d.no, Box::new(other))),
        }
    }

    /// Runs the plugins that the setup uses, and no others.
    fn use_plugins(&mut self) {
        let cfg = self.config();
        let mut all = BTreeMap::new();
        for p in &cfg.pages {
            all.extend(plugin_uses(p));
        }
        let e = self.host.use_(all);
        self.effects(e);
    }

    /// Tells plugins which of their keys and dials can be seen.
    fn show_plugins(&mut self) {
        let (mut now, mut places, mut devices) = (BTreeMap::new(), BTreeMap::new(), Vec::new());
        self.each_deck(|s| {
            if !s.d.status.connected {
                return;
            }
            let d = device_of(&s.d.status);
            if !s.d.testing {
                let seen = |n: u8| if n >= DIAL { n - DIAL < d.grid.dials } else { d.grid.key(n).is_some() };
                for (at, u) in plugin_uses(&s.page_now()).into_iter().filter(|(at, _)| seen(at.1)) {
                    places.entry(at.clone()).or_insert(d.id.clone());
                    now.insert(at, u);
                }
            }
            devices.push(d);
        });
        self.host.set_devices(devices);
        self.host.show(now, places);
    }

    fn effects(&mut self, all: Vec<Effect>) {
        for e in all {
            match e {
                Effect::List => drop(self.app.emit("plugins", ())),
                Effect::Problem(e) => self.set_status(|s| s.error = Some(e)),
                Effect::Flash(at, true) => self.flash(&Some(at), GREEN, 700),
                Effect::Flash(at, false) => self.flash(&Some(at), AMBER, 1000),
                Effect::Settings(at, new) => {
                    {
                        let mut sh = self.shared.lock().unwrap();
                        let Some(p) = sh.config.pages.iter_mut().find(|p| p.id == at.0) else { continue };
                        let a = if at.1 >= DIAL { p.dials.get_mut((at.1 - DIAL) as usize).map(|d| &mut d.plugin) } else { p.keys.get_mut(at.1 as usize).map(|k| &mut k.action) };
                        let Some(Action::Plugin { settings, .. }) = a else { continue };
                        *settings = new.clone();
                        // the same pinned key on the other pages
                        let (n, profile) = (at.1 as usize, p.profile.clone());
                        if let Some(key) = p.keys.get(n).filter(|k| k.pinned).cloned() {
                            sh.config.pages.iter_mut().filter(|p| p.profile == profile && p.keys.get(n).is_some_and(|k| k.pinned)).for_each(|p| p.keys[n] = key.clone());
                        }
                    }
                    self.save_due.get_or_insert(Instant::now() + Duration::from_millis(500));
                    let _ = self.app.emit("plugin-settings", (at.0, at.1, new));
                }
            }
        }
    }

    /// Switches to the page set up for this program, and back again when it is left.
    fn on_foreground(&mut self, exe: &str) {
        if self.d.testing {
            return;
        }
        self.d.saver = None; // somebody is there
        let cfg = self.config();
        // with several decks, a page opens on the deck it belongs to
        let mine = self.profile();
        let taken: Vec<String> = self.decks.iter().filter(|d| d.link.is_some()).filter_map(|d| cfg.decks.get(d.id()?)?.profile.clone()).collect();
        let fits = |p: &Page| mine.as_ref().map_or(!taken.contains(&p.profile), |m| p.profile == *m);
        match cfg.pages.iter().position(|p| fits(p) && p.apps.iter().any(|a| a.eq_ignore_ascii_case(exe))) {
            Some(i) => {
                if i != self.d.page {
                    if self.d.before_app.is_none() {
                        self.d.before_app = Some(self.d.page_id.clone());
                    }
                    self.go(i, false);
                }
            }
            None => {
                if let Some(i) = self.d.before_app.take().and_then(|id| cfg.page_index(&id)) {
                    self.go(i, false);
                }
            }
        }
    }

    fn config(&self) -> Config {
        self.shared.lock().unwrap().config.clone()
    }

    /// The profile this deck stays in, if it has one of its own.
    fn profile(&self) -> Option<String> {
        self.shared.lock().unwrap().config.decks.get(self.d.id()?)?.profile.clone()
    }

    fn page_now(&self) -> Page {
        {
            let mut p = self.shared.lock().unwrap().config.pages.get(self.d.page).cloned().unwrap_or_default();
            p.dress();
            p
        }
    }

    /// Can this deck hold a second look and flash?
    fn has_states(&self) -> bool {
        self.d.status.caps.as_ref().is_some_and(|c| c.states)
    }

    fn fail(&mut self, e: String, origin: &Origin) {
        self.set_status(|s| s.error = Some(e));
        self.flash(origin, RED, 700);
    }

    /// A colored frame around a key, if it is on the screen.
    fn flash(&mut self, origin: &Origin, color: u16, ms: u16) {
        self.each_deck(|s| s.flash_here(origin, color, ms));
    }

    fn flash_here(&mut self, origin: &Origin, color: u16, ms: u16) {
        let Some((page, n)) = origin else { return };
        let page = page.strip_suffix(TRIPLE).unwrap_or(page);
        let Some(k) = key_of(*n) else { return };
        if (page != self.d.page_id && page != self.at(k).0) || self.d.testing || !self.has_states() {
            return;
        }
        if let Some(l) = &self.d.link {
            let Some(n) = self.grid().key(k) else { return };
            let mut p = vec![n];
            p.extend(color.to_le_bytes());
            p.extend(ms.to_le_bytes());
            let _ = l.request(msg::FLASH, &p);
            let end = Instant::now() + Duration::from_millis(ms as u64 + 50);
            self.d.flash_until = Some(self.d.flash_until.map_or(end, |t| t.max(end)));
        }
    }

    // ---------------- what keys show ----------------
    /// Starts or stops listening to Windows and OBS, depending on what the setup shows.
    fn follow(&mut self) {
        let cfg = self.config();
        let (mut audio, mut media, mut obs, mut inputs) = (false, cfg.album_colors, false, Vec::new());
        for key in cfg.pages.iter().flat_map(|p| &p.keys) {
            audio |= key.live == "volume";
            media |= matches!(key.live.as_str(), "song" | "cover");
            if key.on.is_none() {
                continue;
            }
            let one = std::slice::from_ref(&key.action);
            let steps: Vec<&Action> = match &key.action {
                Action::Multi { steps } => steps.iter().map(|s| &s.action).collect(),
                _ => one.iter().collect(),
            };
            for a in steps {
                match a {
                    Action::Media { usage: PLAY_PAUSE } => media = true,
                    Action::MicMute | Action::Media { usage: 0xE2 } | Action::SoundDevice { .. } => audio = true,
                    Action::Obs { op, name } => {
                        obs = true;
                        let name = name.trim().to_string();
                        if op == "mute" && !name.is_empty() && !inputs.contains(&name) {
                            inputs.push(name);
                        }
                    }
                    _ => {}
                }
            }
        }
        if audio && !self.audio_on {
            self.audio_on = true;
            let tx = self.tx.clone();
            system::watch_audio(move |a| drop(tx.send(Cmd::Audio(a))));
        }
        if media && !self.media_on {
            self.media_on = true;
            let tx = self.tx.clone();
            system::watch_media(move |p| drop(tx.send(Cmd::Media(p))));
        }
        let want = (obs && self.all_decks().any(|d| d.link.is_some())).then(|| obs::Want { obs: cfg.obs.clone(), inputs });
        if want != self.obs_want {
            if self.obs_tx.is_none() {
                let (wtx, wrx) = channel();
                let tx = self.tx.clone();
                let _ = std::thread::Builder::new().name("obs".into()).spawn(move || obs::watch(wrx, move |l| drop(tx.send(Cmd::Obs(l)))));
                self.obs_tx = Some(wtx);
            }
            let _ = self.obs_tx.as_ref().unwrap().send(want.clone());
            self.obs_want = want;
        }
    }

    /// Is this the page, or a page of the profile, that an action leads to?
    fn shows(&self, page: &str, target: &str) -> bool {
        match target.strip_prefix('=') {
            Some(name) => self.config().pages.iter().any(|p| p.id == page && p.profile == name),
            None => page == target,
        }
    }

    /// Is the thing this action controls on? None if there is no way to know.
    fn known_state(&self, a: &Action, k: u8) -> Option<bool> {
        match a {
            Action::Media { usage: 0xE2 } => Some(self.audio.muted),
            Action::Media { usage: PLAY_PAUSE } => self.playing,
            Action::MicMute => Some(self.audio.mic_muted),
            Action::Obs { op, name } => {
                let on = self.obs.clone().unwrap_or_default().is_on(op, name.trim());
                on.map(|on| on && self.obs.is_some())
            }
            Action::AppVolume { change: 0, .. } => Some(looked_up(a).is_some_and(|l| self.app_mutes.get(&l).copied().unwrap_or(false))),
            Action::Open { .. } => looked_up(a).map(|l| self.app_mutes.get(&l).copied().unwrap_or(false)),
            Action::DialNext { dial } => Some(self.dial_at.get(&(self.d.page_id.clone(), *dial)).is_some_and(|i| *i > 0)),
            Action::Timer { .. } => Some(self.timers.contains_key(&self.at(k))),
            Action::Focus { .. } | Action::Stopwatch => Some(self.runs.get(&self.at(k)).is_some_and(|r| r.since.is_some())),
            Action::Join => Some(self.readings.get(&self.meeting()).is_some_and(|r| r.warn > 0)),
            Action::Page { target, deck } => Some(match deck.as_str() {
                "" => self.shows(&self.d.page_id, target),
                "all" => self.all_decks().all(|d| d.link.is_none() || self.shows(&d.page_id, target)),
                id => self.all_decks().any(|d| d.id() == Some(id) && self.shows(&d.page_id, target)),
            }),
            Action::Midi { port, mode, .. } => {
                let v = self.midi_now.get(&(port.clone(), crate::music::midi_of(a)?)).map(|v| *v > 0);
                v.or((mode == "toggle").then_some(false))
            }
            Action::Plugin { .. } => Some(self.host.state(&(self.d.page_id.clone(), k)) > 0),
            Action::Multi { steps } => steps.iter().find_map(|s| self.known_state(&s.action, k)),
            Action::Cycle { .. } => Some(self.cycles.get(&self.at(k)).is_some_and(|i| *i > 0)),
            Action::Mouse { id, .. } => Some(self.mouse.as_ref().is_some_and(|m| m.0 == *id)),
            Action::Sound { path, .. } => Some(self.sounds.contains_key(path.trim())),
            Action::SoundDevice { id, input, .. } if !id.is_empty() => Some(*id == if *input { &self.audio.input } else { &self.audio.output }.as_str()),
            _ => None,
        }
    }

    fn grid(&self) -> config::Grid {
        self.d.status.grid()
    }

    /// Where the state of a key belongs: to its page, or for a pinned key to all pages of the profile.
    fn at(&self, k: u8) -> (String, u8) {
        let sh = self.shared.lock().unwrap();
        let p = sh.config.pages.get(self.d.page);
        match p.filter(|p| p.keys.get(k as usize).is_some_and(|k| k.pinned)) {
            Some(p) => (format!("*{}", p.profile), k),
            None => (self.d.page_id.clone(), k),
        }
    }

    fn is_on(&self, k: u8, key: &Key) -> bool {
        key.on.is_some() && self.known_state(&key.action, k).unwrap_or_else(|| self.toggled.contains(&self.at(k)))
    }

    /// Tells the deck which keys of the current page show their second look.
    fn send_states(&mut self, page: &Page) {
        let (Some(link), Some(&slot)) = (self.d.link.clone(), self.d.slots.get(&self.d.page_id)) else { return };
        if !self.has_states() {
            return;
        }
        let g = self.grid();
        let mask = (0..g.keys()).filter(|n| page.keys.get(g.spot(*n) as usize).is_some_and(|key| self.is_on(g.spot(*n), key))).fold(0u64, |m, n| m | 1 << n);
        let was = self.d.masks.get(&slot).copied().unwrap_or(0);
        let mut p = vec![slot];
        p.extend(&mask.to_le_bytes()[..match g.keys() { 0..=16 => 2, 17..=32 => 4, _ => 8 }]);
        if mask != was && link.request(msg::SET_STATES, &p).is_ok() {
            self.d.masks.insert(slot, mask);
            self.d.live_sent.retain(|k, _| g.key(*k).map_or(true, |n| (was ^ mask) >> n & 1 == 0)); // the deck drew these again
        }
    }

    fn meeting(&self) -> Want {
        ("meeting".into(), self.shared.lock().unwrap().config.calendar.clone())
    }

    /// What a key with a value, a song or a running timer shows now.
    fn reading(&self, k: u8, key: &Key) -> Option<Reading> {
        match key.action {
            Action::Focus { work, rest, long } => {
                let r = self.runs.get(&self.at(k)).cloned().unwrap_or_default();
                let len = part_length(work, rest, long, r.part);
                let left = len.saturating_sub(r.passed());
                let paused = r.since.is_none() && !r.passed().is_zero();
                return Some(Reading {
                    text: countdown(left.as_millis().div_ceil(1000) as u64),
                    label: if r.part % 2 == 1 { "Break".into() } else { format!("Focus {}", r.part / 2 % 4 + 1) },
                    below: if paused { "paused".into() } else { String::new() },
                    level: Some(((1.0 - left.as_secs_f32() / len.as_secs_f32()) * 100.0).round() / 100.0).filter(|_| !paused),
                    ..Default::default()
                });
            }
            Action::Stopwatch => {
                let r = self.runs.get(&self.at(k)).cloned().unwrap_or_default();
                return Some(Reading { text: countdown(r.passed().as_secs()), label: "Stopwatch".into(), ..Default::default() });
            }
            _ => {}
        }
        match key.live.as_str() {
            "clock" => {
                use chrono::Timelike;
                let now = chrono::Local::now();
                Some(live::clock(now.hour(), now.minute()))
            }
            "song" if self.media.title.is_empty() => Some(Reading { text: "–".into(), label: "No music".into(), ..Default::default() }),
            "song" => Some(Reading { text: render::wrap(&self.media.title, 10, 3), label: self.media.artist.clone(), ..Default::default() }),
            "cover" => Some(Reading { label: if self.media.cover.is_none() { "No cover".into() } else { String::new() }, link: self.cover_no.to_string(), ..Default::default() }),
            _ => {
                let w = self.want_of(key)?;
                Some(self.readings.get(&w).cloned().unwrap_or(Reading { text: "…".into(), ..Default::default() }))
            }
        }
    }

    fn want_of(&self, key: &Key) -> Option<Want> {
        if key.live == "meeting" {
            return Some(self.meeting());
        }
        (live::FAST.contains(&key.live.as_str()) || live::SLOW.contains(&key.live.as_str())).then(|| (key.live.clone(), key.live_opt.clone()))
    }

    /// Runs the sources for the values that show on a deck, and for those that only change now and then also
    /// while their page is away, so they are there at once.
    fn measure(&mut self) {
        let cfg = self.config();
        let mut now = BTreeSet::new();
        if self.all_decks().any(|d| d.link.is_some()) {
            for key in cfg.pages.iter().flat_map(|p| &p.keys) {
                now.extend(self.want_of(key).filter(|w| live::SLOW.contains(&w.0.as_str())));
                if key.action == Action::Join {
                    now.insert(self.meeting());
                }
            }
        }
        for d in self.all_decks().filter(|d| d.link.is_some() && d.shown.is_some() && !d.testing && d.rest != Rest::Off) {
            if let Some(p) = cfg.pages.get(d.page) {
                now.extend(p.keys.iter().filter_map(|k| self.want_of(k)));
            }
        }
        self.readings.retain(|w, _| now.contains(w));
        self.hub.want(&now);
    }

    /// Focus timers go on to the next part by themselves.
    fn run_timers(&mut self) {
        if !self.runs.values().any(|r| r.since.is_some()) {
            return;
        }
        let cfg = self.config();
        let mut over = Vec::new();
        for (at, r) in self.runs.iter_mut().filter(|(_, r)| r.since.is_some()) {
            let page = cfg.pages.iter().find(|p| p.id == at.0 || (at.0.strip_prefix('*') == Some(&p.profile) && p.keys.get(at.1 as usize).is_some_and(|k| k.pinned)));
            let Some(Action::Focus { work, rest, long }) = page.and_then(|p| p.keys.get(at.1 as usize)).map(|k| &k.action) else { continue };
            if r.passed() >= part_length(*work, *rest, *long, r.part) {
                *r = Run { since: Some(Instant::now()), before: Duration::ZERO, part: r.part + 1 };
                over.push((at.clone(), r.part % 2 == 1));
            }
        }
        for (at, rest) in over {
            system::beep();
            self.flash(&Some(at), if rest { GREEN } else { AMBER }, 3000);
        }
    }

    fn live_text(&self, k: u8, key: &Key) -> Option<String> {
        if let Action::Timer { seconds } = key.action {
            let end = self.timers.get(&self.at(k));
            return Some(countdown(end.map_or(seconds as u64, |e| e.saturating_duration_since(Instant::now()).as_millis().div_ceil(1000) as u64)));
        }
        let now = chrono::Local::now();
        Some(match key.live.as_str() {
            "time24" => now.format("%H:%M").to_string(),
            "time12" => now.format("%-I:%M\n%p").to_string(),
            "date" => now.format_localized("%a\n%-d %b", crate::lang::locale()).to_string(),
            "volume" if self.audio.muted => crate::lang::tr("Muted"),
            "volume" => format!("{}%", self.audio.volume),
            "dial1" | "dial2" | "dial3" | "dial4" => {
                let d = key.live.as_bytes()[4] - b'1';
                self.dial_now(d).map(|f| f.name).filter(|n| !n.is_empty()).unwrap_or_else(|| format!("Dial {}", d + 1)).replace(' ', "\n")
            }
            _ => return None,
        })
    }

    /// How long until something on the screen changes by itself. None: not before the next event.
    fn next_tick(&mut self) -> Option<Duration> {
        let mut first = None;
        self.each_deck(|s| first = first.into_iter().chain(s.next_here()).min());
        first
    }

    fn next_here(&self) -> Option<Duration> {
        let now = Instant::now();
        let keys = self.d.gestures.values().map(|g| g.decided_at()).chain(self.d.repeats.values().map(|r| r.2)).min();
        let waits = self.d.waits.values().map(Wait::end).min();
        let keys = keys.into_iter().chain(waits).min().map(|t| t.saturating_duration_since(now));
        let soon = self.d.draw_due.into_iter().chain(self.save_due).map(|t| t.saturating_duration_since(now));
        self.next_change().into_iter().chain(keys).chain(soon).chain(self.next_rest()).min()
    }

    /// Minutes until dim and until off, for those that are switched on.
    fn rest_times(&self) -> (Option<Duration>, Option<Duration>) {
        let sh = self.shared.lock().unwrap();
        let t = |m: u32| (m > 0).then(|| Duration::from_secs(m as u64 * 60));
        (t(sh.config.dim_after), t(sh.config.off_after))
    }

    /// The page for when nobody is there, and after how long.
    fn saver_page(&self) -> Option<(usize, Duration)> {
        let sh = self.shared.lock().unwrap();
        let c = &sh.config;
        (c.rest_after > 0).then(|| c.page_index(&c.rest_page)).flatten().map(|i| (i, Duration::from_secs(c.rest_after as u64 * 60)))
    }

    fn idle(&self) -> Duration {
        let deck = self.touched.elapsed();
        system::idle().map_or(deck, |pc| pc.min(deck))
    }

    fn next_rest(&self) -> Option<Duration> {
        let (dim, off) = self.rest_times();
        let saver = self.saver_page().map(|s| s.1);
        if self.d.link.is_none() || (dim.is_none() && off.is_none() && saver.is_none() && !self.d.slept) {
            return None;
        }
        if self.d.rest != Rest::Awake || self.d.saver.is_some() {
            return Some(Duration::from_secs(1)); // Windows does not tell when somebody is back
        }
        let idle = self.idle();
        dim.into_iter().chain(off).chain(saver).map(|t| t.saturating_sub(idle).max(Duration::from_secs(1))).min()
    }

    fn update_rest(&mut self) {
        let (dim, off) = self.rest_times();
        let idle = if self.d.testing { Duration::ZERO } else { self.idle() };
        match (self.saver_page().filter(|s| idle >= s.1 && self.d.link.is_some()), &self.d.saver) {
            (Some((i, _)), None) if i != self.d.page => {
                self.d.saver = Some(self.d.page_id.clone());
                self.go(i, false);
            }
            (None, Some(_)) => {
                let back = self.d.saver.take().and_then(|id| self.config().page_index(&id));
                if let Some(i) = back {
                    self.go(i, false);
                }
            }
            _ => {}
        }
        let want = match () {
            _ if self.d.slept && !self.d.testing => Rest::Off,
            _ if off.is_some_and(|t| idle >= t) => Rest::Off,
            _ if dim.is_some_and(|t| idle >= t) => Rest::Dim,
            _ => Rest::Awake,
        };
        if want != self.d.rest {
            if let Some(l) = &self.d.link {
                let full = self.shared.lock().unwrap().config.brightness;
                let level = match want {
                    Rest::Awake => full,
                    Rest::Dim => (full / 8).max(3),
                    Rest::Off => 0,
                };
                let _ = l.request(msg::BRIGHTNESS, &[level, 0]);
            }
            self.d.rest = want;
        }
    }

    /// Somebody touched the deck. True if its screen was off: then that touch only wakes it.
    fn wake(&mut self) -> bool {
        self.touched = Instant::now();
        let was_off = self.d.rest == Rest::Off || self.d.saver.is_some();
        self.d.slept = false;
        self.update_rest();
        was_off
    }

    fn next_change(&self) -> Option<Duration> {
        if self.d.testing || self.d.link.is_none() || self.d.shown.is_none() {
            // a timer still has to ring
            return self.timers.values().min().map(|e| e.saturating_duration_since(Instant::now()));
        }
        let now = Instant::now();
        let mut at: Vec<Duration> = self.d.flash_until.iter().map(|t| t.saturating_duration_since(now)).collect();
        for ((page, _), end) in &self.timers {
            let left = end.saturating_duration_since(now);
            at.push(if *page == self.d.page_id || page.starts_with('*') { Duration::from_millis(left.as_millis() as u64 % 1000 + 1) } else { left });
        }
        for ((page, k), w) in &self.d.waits {
            if *page == self.d.page_id || *page == self.at(*k).0 {
                at.push((w.length() / 120).clamp(Duration::from_millis(90), Duration::from_secs(1)));
            }
        }
        for r in self.runs.values().filter(|r| r.since.is_some()) {
            at.push(Duration::from_millis(1001 - r.passed().as_millis() as u64 % 1000));
        }
        let sh = self.shared.lock().unwrap();
        for key in sh.config.pages.get(self.d.page).iter().flat_map(|p| &p.keys) {
            if matches!(key.live.as_str(), "time24" | "time12" | "date" | "clock") {
                use chrono::Timelike;
                // not longer than 20 s: the computer may sleep, or its clock may be set
                at.push(Duration::from_millis(60_050 - chrono::Local::now().second().min(59) as u64 * 1000).min(Duration::from_secs(20)));
            }
            if key.on.is_some() && looked_up(&key.action).is_some() {
                at.push(self.app_due.saturating_duration_since(now));
            }
        }
        at.into_iter().min()
    }

    /// Brings the screen up to date. Sends only what changed, so it may run after every event.
    fn refresh(&mut self) {
        let now = Instant::now();
        self.d.draw_due = None;
        let Some(link) = self.d.link.clone() else { return };
        if self.d.testing || self.d.shown.is_none() {
            return;
        }
        let page = self.page_now();
        let apps: Vec<(String, bool)> = page.keys.iter().filter(|k| k.on.is_some()).filter_map(|k| looked_up(&k.action)).collect();
        if !apps.is_empty() && now >= self.app_due {
            self.app_mutes = apps.into_iter().map(|a| { let on = if a.1 { system::running(&a.0) } else { system::app_muted(&a.0) }; (a, on) }).collect();
            self.app_due = now + APP_MUTE_EVERY;
        }
        self.send_states(&page);
        match self.d.flash_until {
            Some(t) if now < t => return,
            Some(_) => {
                self.d.flash_until = None;
                self.d.live_sent.clear();
            }
            None => {}
        }
        let Some(tile) = self.d.status.info.as_ref().map(|i| i.tile) else { return };
        // black keys in the color of the album, as long as something plays
        let colors = { self.shared.lock().unwrap().config.album_colors };
        let tint = Some(self.accent.clone()).filter(|c| colors && !c.is_empty() && self.media.playing);
        if tint.is_none() && std::mem::take(&mut self.d.tinted) {
            // the deck still has the normal pictures
            if link.request(msg::SHOW_PAGE, &[self.d.shown.unwrap()]).is_ok() {
                self.d.live_sent.clear();
            }
        }
        let g = self.grid();
        for n in 0..g.keys() {
            let k = g.spot(n);
            let Some(key) = page.keys.get(k as usize) else { continue };
            let wait = if self.d.waits.is_empty() { None } else { self.d.waits.get(&self.at(k)).map(Wait::reading) };
            if let (Action::Plugin { .. }, None) = (&key.action, &wait) {
                self.draw_plugin(&link, n, k, key, tile);
                continue;
            }
            let alt = self.is_on(k, key) && self.has_states();
            let mut look = if alt { key.on.clone().unwrap() } else { key.look() };
            let moves = look.image.as_ref().is_some_and(|i| render::moves(i)) && !key.is_live();
            let tint = tint.as_ref().filter(|_| look.back.is_none() && !moves && look.bg.eq_ignore_ascii_case("#000000"));
            let waits = wait.is_some();
            let (reading, text) = if waits { (wait, None) } else if key.is_live() { (self.reading(k, key), self.live_text(k, key)) } else { (None, None) };
            if tint.is_none() && reading.is_none() && text.is_none() {
                // the deck draws it from what it has stored: the editor still learns which look it shows
                if key.on.is_some() && self.has_states() {
                    let at = (self.d.page_id.clone(), k);
                    let said = format!("{alt} {}", render::look_hash(key, tile));
                    if self.told_look.get(&at) != Some(&said) {
                        if let Ok(img) = render::still(&look, &self.paths, tile) {
                            self.told_look.insert(at.clone(), said);
                            self.untold.insert(at, img);
                        }
                    }
                }
                continue;
            }
            // a timer or stopwatch that runs has a red frame
            let running = matches!(key.action, Action::Timer { .. } | Action::Focus { .. } | Action::Stopwatch) && self.known_state(&key.action, k) == Some(true) && !waits;
            if let Some(c) = tint {
                look.bg = c.clone();
                self.d.tinted = true;
            }
            let base = format!("{}{alt}{}", render::look_hash(key, tile), look.bg);
            let tag = format!("{base}|{text:?}|{reading:?}|{}|{}|{running}", look.title_color, look.title_pos);
            if self.d.live_sent.get(&k) == Some(&tag) {
                continue;
            }
            if !self.bases.contains_key(&base) {
                let Ok(img) = render::still(&look, &self.paths, tile) else { continue };
                if self.bases.len() > 200 {
                    self.bases.clear();
                }
                self.bases.insert(base.clone(), img);
            }
            if self.font.is_none() {
                self.font = render::system_font();
            }
            let Some(font) = &self.font else { return };
            let mut img = match &self.media.cover {
                Some(c) if key.live == "cover" && !waits => render::with_picture(&look, c, &self.paths, tile),
                _ => self.bases[&base].clone(),
            };
            let title = (look.overlay.is_some() && !waits).then_some(look.title_pos.as_str());
            let color = if waits { render::parse_color("#ffffff") } else { render::parse_color(&look.title_color) };
            match (&reading, &text) {
                (Some(r), _) => render::reading(&mut img, font, r, color, title),
                (None, Some(t)) => render::draw_text(&mut img, font, t, color, title),
                _ => {}
            }
            if running {
                render::outline(&mut img, image::Rgba([0xE5, 0x39, 0x35, 0xFF]));
            }
            let mut p = vec![n, 0];
            p.extend_from_slice(&(tile.0 as u16).to_le_bytes());
            p.extend_from_slice(&(tile.1 as u16).to_le_bytes());
            p.extend(render::to_rgb565(&img, 0, 0, tile.0, tile.1));
            if link.slow || link.request(msg::IMAGE, &p).is_ok() { // over Bluetooth the deck shows its stored picture
                self.d.live_sent.insert(k, tag);
            }
            // the editor shows what the deck shows
            self.told_look.remove(&(self.d.page_id.clone(), k));
            self.untold.insert((self.d.page_id.clone(), k), img);
        }
        // the editor gets them too, but not ten times a second
        let due: Vec<plugins::At> = self.untold.keys().filter(|at| self.told_at.get(at).map_or(true, |t| t.elapsed() >= TELL_EVERY)).cloned().collect();
        for at in due {
            let img = self.untold.remove(&at).unwrap();
            self.told_at.insert(at.clone(), Instant::now());
            if self.app.get_webview_window("main").is_some() {
                let _ = self.app.emit("plugin-picture", (&at.0, at.1, picture_url(&img)));
            }
            self.shared.lock().unwrap().pictures.insert(at, img);
        }
        if !self.untold.is_empty() {
            let t = now + TELL_EVERY;
            self.d.draw_due = Some(self.d.draw_due.map_or(t, |d| d.min(t)));
        }
    }

    fn draw_plugin(&mut self, link: &Link, n: u8, k: u8, key: &Key, tile: render::Tile) {
        let at = (self.d.page_id.clone(), k);
        let look = if self.is_on(k, key) { key.on.clone().unwrap() } else { key.look() };
        let tag = format!("plugin {} {} {}", at.0, render::look_hash(key, tile), self.host.version(&at));
        if self.d.live_sent.get(&k) == Some(&tag) {
            return;
        }
        if let Some(t) = self.d.drawn_at.get(&k).map(|t| *t + DRAW_EVERY).filter(|t| *t > Instant::now()) {
            self.d.draw_due = Some(self.d.draw_due.map_or(t, |d| d.min(t)));
            return;
        }
        if self.font.is_none() {
            self.font = render::system_font();
        }
        let Ok(img) = render::plugin_key(&look, &self.host.look(&at), self.font.as_ref(), &self.paths, tile) else { return };
        let mut p = vec![n, 0];
        p.extend_from_slice(&(tile.0 as u16).to_le_bytes());
        p.extend_from_slice(&(tile.1 as u16).to_le_bytes());
        p.extend(render::to_rgb565(&img, 0, 0, tile.0, tile.1));
        if link.slow || link.request(msg::IMAGE, &p).is_ok() { // over Bluetooth the deck shows its stored picture
            self.d.live_sent.insert(k, tag);
        }
        self.d.drawn_at.insert(k, Instant::now());
        if self.app.get_webview_window("main").is_some() {
            let _ = self.app.emit("plugin-picture", (&at.0, k, picture_url(&img)));
        }
        self.shared.lock().unwrap().pictures.insert(at, img);
    }

    fn set_status(&mut self, f: impl FnOnce(&mut Status)) {
        f(&mut self.d.status);
        let s = self.d.status.clone();
        {
            let mut sh = self.shared.lock().unwrap();
            match sh.decks.iter_mut().find(|d| d.no == s.no) {
                Some(d) => *d = s.clone(),
                None => sh.decks.push(s.clone()),
            }
        }
        let _ = self.app.emit("status", s);
    }

    fn on_connect(&mut self, link: Arc<Link>) {
        let port = link.port_name.clone();
        // a new V4 knows nothing of its board until it gets the board maker's layout.json
        if let Some(caps) = link.caps().filter(|c| c.needs_board) {
            self.set_status(|s| {
                s.connected = true;
                s.wireless = link.wireless;
                s.port = port;
                s.info = None;
                s.caps = Some(caps);
                s.error = None;
            });
            self.d.link = Some(link);
            self.d.manifest = None;
            return;
        }
        // a deck that is still starting can miss the first message
        let mut hello = link.hello();
        for _ in 0..2 {
            if hello.is_ok() || !link.alive() {
                break;
            }
            hello = link.hello();
        }
        match hello {
            Ok(info) => {
                let caps = link.caps();
                let trial = caps.as_ref().is_some_and(|c| c.trial);
                let went_back = caps.as_ref().is_some_and(|c| c.rolled_back) && std::mem::take(&mut self.d.sent_update);
                let version = info.firmware.clone();
                let wifi_now = self.wifi_status(caps.as_ref());
                let id = caps.as_ref().map_or("unknown".to_string(), |c| c.id.clone());
                *self.shared.lock().unwrap().connections.entry(id).or_insert(0) += 1;
                self.set_status(|s| {
                    s.connected = true;
                    s.updating = trial.then(|| "Trying the new version".into());
                    s.wireless = link.wireless;
                    s.wifi = wifi_now.clone();
                    s.repairable = false;
                    // not for a deck of one's own, even if its name was left as it is
                    let ours = caps.as_ref().map_or(true, |c| c.model == "Mac Deck V3") && info.grid == config::Grid::default();
                    let v4 = caps.as_ref().is_some_and(|c| c.chip == "esp32s3");
                    let (ours, bundled) = if v4 { (true, update::V4_VERSION) } else { (ours, update::VERSION) };
                    s.new_firmware = (ours && update::newer(bundled, &info.firmware)).then(|| bundled.trim().to_string());
                    s.port = port;
                    s.info = Some(info);
                    s.caps = Some(caps.unwrap_or_default());
                    s.error = went_back.then(|| format!("The new firmware did not work, so the deck went back to {version} by itself. Nothing was lost"));
                });
                if trial {
                    self.watch_trial(link.clone());
                }
                // a V4 plugged in once can come back over Bluetooth, with a key it gets now
                if let Some(c) = link.caps().filter(|c| c.chip == "esp32s3" && !link.wireless) {
                    let file = self.paths.wifi.with_file_name("bluetooth.json");
                    let mut known = ble::load(&file);
                    if !known.contains_key(&c.id) {
                        if let Ok(key) = wifi::random::<32>() {
                            if link.request(msg::BT_SETUP, &key).is_ok() {
                                known.insert(c.id, wifi::hex(&key));
                                let _ = ble::save(&file, &known);
                            }
                        }
                    }
                }
                if !link.wireless && wifi_now.state == "joining" {
                    self.watch_join(link.clone(), Duration::from_secs(60));
                } else if !link.wireless && wifi_now.state == "joined" {
                    self.remember_address(&wifi_now.address);
                }
                if link.caps().is_some_and(|c| !c.clock.is_empty()) {
                    let _ = link.request(msg::SET_TIME, &time_now());
                }
                let _ = link.request(msg::SET_MODE, &[1]); // the app decides what keys do now
                self.d.link = Some(link);
                self.d.manifest = None;
                self.d.shown = None;
                self.d.masks.clear();
                self.d.clocks_sent.clear();
                self.d.rest = Rest::Awake;
                self.d.slept = false;
                self.touched = Instant::now();
                self.follow();
                self.sync();
                self.show_current();
            }
            Err(e) => self.set_status(|s| s.error = Some(e)),
        }
    }

    /// Presses (1), lets go of (0) or taps (2) keys. With a cable the deck itself is the keyboard; without
    /// one it is not connected to this computer as a keyboard, so the app does it.
    fn run_blob(&self, phase: u8, blob: &[u8]) -> Result<(), String> {
        let Some(l) = &self.d.link else { return Ok(()) };
        if l.wireless {
            return system::type_keys(phase, blob);
        }
        let mut p = vec![phase];
        p.extend(blob);
        l.request(msg::RUN_ACTION, &p).map(|_| ())
    }

    // ---------------- updating and Wi-Fi ----------------
    /// The board maker's layout.json, for a V4. The deck checks it, keeps it and starts again with it.
    fn send_board(&mut self, json: String) {
        let Some(l) = self.d.link.clone() else { return };
        if l.wireless {
            return self.set_status(|s| s.error = Some("Plug the deck in with its cable for this".into()));
        }
        match l.request_for(msg::SET_BOARD, json.as_bytes(), Duration::from_secs(10)) {
            Ok(_) => self.set_status(|s| s.error = None),
            Err(e) if e.contains("bad argument") => self.set_status(|s| s.error = Some("The deck did not accept that file. Choose the layout.json that the board maker made for this deck".into())),
            Err(e) => self.set_status(|s| s.error = Some(e)),
        }
    }

    fn update_deck(&mut self) {
        let (busy, caps) = (self.all_decks().any(|d| d.status.updating.is_some()), self.d.status.caps.clone().unwrap_or_default());
        let before = self.shared.lock().unwrap().connections.get(&caps.id).copied();
        let Some(l) = self.d.link.clone().filter(|_| !busy) else { return };
        const CABLE: &str = "Plug the deck in with its cable for this update";
        if !caps.safe_update && l.wireless {
            return self.set_status(|s| s.error = Some(CABLE.into()));
        }
        self.release_all();
        self.d.sent_update = caps.safe_update;
        self.set_status(|s| s.updating = Some("Preparing the update".into()));
        let (tx, shared, id) = (self.to_me(), self.shared.clone(), caps.id.clone());
        std::thread::spawn(move || {
            let step = |s: &str| drop(tx.send(Cmd::Updating(Some(s.into()))));
            let back = || shared.lock().unwrap().connections.get(&id).copied() != before;
            let r = match caps.safe_update.then(|| if caps.chip == "esp32s3" { update::v4_by_deck(&l, step) } else { update::by_deck(&l, update::UF2, step) }) {
                Some(Ok(true)) => {
                    drop(l); // while the old port is open, Windows may refuse to open it again
                    // it restarts, copies and restarts again: normally about ten seconds
                    let end = Instant::now() + Duration::from_secs(60);
                    while !back() && Instant::now() < end {
                        std::thread::sleep(Duration::from_millis(500));
                    }
                    if back() { Ok(()) } else { Err("The deck did not come back yet. It returns to its old version by itself after three minutes; if not, unplug it and plug it in again".into()) }
                }
                Some(Err(e)) => Err(e),
                Some(Ok(false)) if l.wireless => Err(CABLE.into()),
                // a V4 has no drive to copy to: its own updater is reached with the BOOT button
                _ if caps.chip == "esp32s3" => Err("The deck refused the new firmware. Nothing was changed".into()),
                _ => update::by_drive(l, step, back),
            };
            if let Err(e) = r {
                let _ = tx.send(Cmd::Updating(None));
                let _ = tx.send(Cmd::Failed(e, None));
            } // otherwise on_connect took over
        });
    }

    fn repair(&mut self) {
        let drives = update::updater_drives();
        let e = match drives.as_slice() {
            [] => "No controller to repair was found".to_string(),
            [one] => match update::to_drive(one) {
                Ok(()) => return self.set_status(|s| (s.repairable, s.error) = (false, None)),
                Err(e) => e,
            },
            _ => "More than one controller is in its updater. Unplug the others first".into(),
        };
        self.set_status(|s| s.error = Some(e));
    }

    /// New firmware is on trial: the deck decides after about 15 seconds.
    fn watch_trial(&self, link: Arc<Link>) {
        let tx = self.to_me();
        std::thread::spawn(move || {
            while link.alive() {
                std::thread::sleep(Duration::from_secs(2));
                if link.caps().is_some_and(|c| !c.trial) {
                    return drop(tx.send(Cmd::Updating(None)));
                }
            }
        });
    }

    fn deck_id(&self) -> Option<String> {
        self.d.status.caps.as_ref().map(|c| c.id.clone())
    }

    fn wifi_status(&self, caps: Option<&Caps>) -> WifiStatus {
        let Some(c) = caps else { return WifiStatus { state: "off".into(), ..Default::default() } };
        let pair = self.shared.lock().unwrap().pairs.get(&c.id).cloned();
        let state = if pair.is_none() && c.wifi != "off" { "elsewhere".into() } else { c.wifi.clone() };
        WifiStatus { state, network: pair.map(|p| p.network).unwrap_or_default(), address: c.address.clone() }
    }

    fn remember_address(&self, address: &str) {
        let Some(id) = self.deck_id() else { return };
        let mut sh = self.shared.lock().unwrap();
        if let Some(p) = sh.pairs.get_mut(&id).filter(|p| !address.is_empty() && p.address != address) {
            p.address = address.to_string();
            let _ = wifi::save(&self.paths.wifi, &sh.pairs);
        }
    }

    fn watch_join(&self, link: Arc<Link>, wait: Duration) {
        let tx = self.to_me();
        std::thread::spawn(move || {
            let end = Instant::now() + wait;
            while link.alive() {
                std::thread::sleep(Duration::from_secs(1));
                let Some(c) = link.caps() else { continue };
                if c.wifi != "joining" || Instant::now() > end {
                    let state = if c.wifi == "joining" { "failed".into() } else { c.wifi };
                    return drop(tx.send(Cmd::WifiNow(WifiStatus { state, network: String::new(), address: c.address })));
                }
            }
        });
    }

    fn setup_home(&mut self, to: Option<(String, u16, String, String)>) -> Result<(), String> {
        let link = self.d.link.clone().filter(|l| !l.wireless).ok_or("Plug the deck in with its cable first")?;
        let p = match to {
            None => vec![0],
            Some((host, port, user, password)) => {
                let host = host.trim().trim_start_matches("mqtt://").trim_end_matches('/').to_string();
                if host.is_empty() || host.len() > 63 || host.contains(['/', ' ']) {
                    return Err("Enter the address of Home Assistant, such as 192.168.1.20 or homeassistant.local".into());
                }
                if user.len() > 32 || password.len() > 64 {
                    return Err("The user name has at most 32 characters, the password at most 64".into());
                }
                let mut p = vec![1];
                p.extend(port.max(1).to_le_bytes());
                for s in [&host, &user, &password] {
                    p.extend(s.as_bytes());
                    p.push(0);
                }
                p
            }
        };
        link.request(msg::HOME_SETUP, &p)?;
        let tx = self.to_me();
        std::thread::spawn(move || {
            let end = Instant::now() + Duration::from_secs(40);
            while link.alive() && Instant::now() < end {
                std::thread::sleep(Duration::from_secs(1));
                let Some(c) = link.caps() else { continue };
                let done = c.home != "connecting";
                let _ = tx.send(Cmd::CapsNow(c));
                if done {
                    return;
                }
            }
        });
        Ok(())
    }

    fn setup_wifi(&mut self, to: Option<(String, String)>) -> Result<(), String> {
        let link = self.d.link.clone().filter(|l| !l.wireless).ok_or("Plug the deck in with its cable first")?;
        let id = self.deck_id().ok_or("The deck did not say which one it is")?;
        let Some((network, password)) = to else {
            link.request(msg::NET_SETUP, &[0])?;
            {
                let mut sh = self.shared.lock().unwrap();
                sh.pairs.remove(&id);
                wifi::save(&self.paths.wifi, &sh.pairs)?;
            }
            self.set_status(|s| s.wifi = WifiStatus { state: "off".into(), ..Default::default() });
            return Ok(());
        };
        if network.is_empty() || network.len() > 32 {
            return Err("A Wi-Fi name has 1 to 32 characters".into());
        }
        if !password.is_empty() && !(8..=64).contains(&password.len()) {
            return Err("A Wi-Fi password has at least 8 characters".into());
        }
        let key: [u8; 32] = wifi::random()?;
        let mut p = vec![1];
        p.extend(key);
        for s in [&network, &password] {
            p.push(s.len() as u8);
            p.extend(s.as_bytes());
        }
        link.request(msg::NET_SETUP, &p)?;
        {
            let mut sh = self.shared.lock().unwrap();
            sh.pairs.insert(id, wifi::Pair { network: network.clone(), key: wifi::hex(&key), address: String::new() });
            wifi::save(&self.paths.wifi, &sh.pairs)?;
        }
        self.set_status(|s| s.wifi = WifiStatus { state: "joining".into(), network, address: String::new() });
        self.watch_join(link, Duration::from_secs(40));
        Ok(())
    }

    fn release_all(&mut self) {
        for (_, b) in std::mem::take(&mut self.d.held) {
            let _ = self.run_blob(0, &b);
        }
    }

    /// Moves the keys on the screen. The deck saves it; a new key size means new pictures.
    fn set_layout(&mut self, v: [i16; 6]) {
        let Some(link) = self.d.link.clone() else { return };
        let p: Vec<u8> = v.iter().flat_map(|n| n.to_le_bytes()).collect();
        if let Err(e) = link.request(msg::SET_LAYOUT, &p) {
            return self.set_status(|s| s.error = Some(format!("That does not fit on the screen ({e})")));
        }
        let (info, caps) = (link.hello().ok(), link.caps());
        self.set_status(|s| {
            s.error = None;
            if info.is_some() {
                s.info = info;
            }
            if caps.is_some() {
                s.caps = caps;
            }
        });
        if self.d.testing {
            self.d.stale = true;
        } else {
            self.sync();
        }
    }

    // ---------------- sync: make the deck hold exactly what the config describes ----------------
    fn sync(&mut self) {
        let Some(link) = self.d.link.clone() else { return };
        let mut cfg = self.config();
        cfg.pages.iter_mut().for_each(Page::dress);
        let Some(tile) = self.d.status.info.as_ref().map(|i| i.tile) else { return };
        let g = self.grid();
        let mut man = match &self.d.manifest {
            Some(m) => m.clone(),
            None => match link.get_meta() {
                Ok(b) => Manifest::decode(&b, g.keys()).unwrap_or_else(|| {
                    let _ = link.request(msg::DELETE, &[0xFF, 0xFF]); // unknown contents: start clean
                    Manifest::default()
                }),
                Err(e) => return self.set_status(|s| s.error = Some(e)),
            },
        };

        // Slots: home page always slot 0, others keep theirs, new pages get a free one.
        let home = home_of(&cfg, self.profile().as_deref());
        let mut ids: Vec<&str> = cfg.pages.iter().map(|p| p.id.as_str()).collect();
        ids.swap(0, home);
        let mut slots: BTreeMap<String, u8> = BTreeMap::new();
        slots.insert(ids[0].to_string(), 0);
        for id in &ids[1..] {
            if let Some(&s) = man.slots.get(*id) {
                if s != 0 {
                    slots.insert(id.to_string(), s);
                }
            }
        }
        for id in &ids[1..] {
            if !slots.contains_key(*id) {
                let used: Vec<u8> = slots.values().copied().collect();
                if let Some(free) = (1..config::MAX_PAGES as u8).find(|s| !used.contains(s)) {
                    slots.insert(id.to_string(), free);
                }
            }
        }
        // A slot that now belongs to a different page (or to none) has stale icons: forget them.
        let mut stale: Vec<u8> = Vec::new();
        for (id, s) in &man.slots {
            if slots.get(id) != Some(s) {
                stale.push(*s);
            }
        }
        for s in &stale {
            man.keys.retain(|k, _| k.0 != *s);
            let _ = link.request(msg::DELETE, &[*s, 0xFF]);
        }
        man.slots = slots.clone();
        self.d.slots = slots.clone();
        if !stale.is_empty() {
            self.d.shown = None;
        }

        // Work list
        let states = self.has_states();
        let mut todo: Vec<(u8, u8, Option<String>, usize)> = Vec::new();
        for (pi, page) in cfg.pages.iter().enumerate() {
            let Some(&slot) = slots.get(&page.id) else { continue };
            for k in 0..g.keys() {
                let mut key = page.keys.get(g.spot(k) as usize).cloned().unwrap_or_default();
                if !states {
                    key.on = None; // older firmware has no room for it
                }
                // keys with live values get a picture too, for the deck alone: what they show without the app
                let want = (!key.is_blank() || key.is_live()).then(|| match offline(&key, &page.dials) {
                    // the manifest keeps six characters for each key
                    Some((r, t)) => hash_of(format!("{}{r:?}{t:?}", render::look_hash(&key, tile)).as_bytes())[..6].to_string(),
                    None => render::look_hash(&key, tile),
                });
                let have = man.keys.get(&(slot, k)).cloned();
                if want != have {
                    todo.push((slot, k, want, pi));
                }
            }
        }
        if link.slow {
            todo.clear(); // over Bluetooth the deck keeps the pictures it has, until the cable or Wi-Fi comes back
        }
        self.set_status(|s| {
            s.syncing = !todo.is_empty();
            s.sync_done = 0;
            s.sync_total = todo.len();
        });

        // Until it is finished, a key being replaced counts as unknown. If the deck is unplugged
        // halfway, the next sync then sends it again.
        for (slot, k, want, _) in &todo {
            if want.is_some() {
                man.keys.remove(&(*slot, *k));
            }
        }
        if !todo.is_empty() {
            let _ = link.request(msg::SET_META, &man.encode(g.keys()));
        }
        // The page being shown goes first.
        let here = slots.get(&self.d.page_id).copied();
        todo.sort_by_key(|t| Some(t.0) != here);

        let mut errors: Vec<String> = Vec::new();
        for (i, (slot, k, want, pi)) in todo.iter().enumerate() {
            while let Ok(c) = self.rx.try_recv() {
                self.handle(c, true);
                self.tick();
            }
            // a countdown goes on while pictures are sent
            if self.all_decks().any(|d| !d.waits.is_empty()) {
                self.tick();
            }
            let tag = (*slot, *k);
            let result = match want {
                None => link.request(msg::DELETE, &[*slot, *k]).map(|_| ()),
                Some(_) => self.upload_key(&link, *slot, *k, &cfg.pages[*pi].keys[g.spot(*k) as usize], &cfg.pages[*pi].dials, tile, states),
            };
            match result {
                Ok(()) => match want {
                    Some(h) => {
                        man.keys.insert(tag, h.clone());
                    }
                    None => {
                        man.keys.remove(&tag);
                    }
                },
                Err(e) => {
                    errors.push(format!("{} key {}: {}", cfg.pages[*pi].name, k + 1, e));
                    if !link.alive() {
                        return;
                    }
                }
            }
            if i % 8 == 7 {
                let _ = link.request(msg::SET_META, &man.encode(g.keys()));
            }
            self.set_status(|s| s.sync_done = i + 1);
        }

        // Standalone actions, for when the app is not running: with firmware 0.10 those of every page, so keys that change
        // pages or profiles work on the deck alone. Older firmware only keeps the home page.
        let caps = self.d.status.caps.clone().unwrap_or_default();
        let knows_push = caps.dial_buttons != "no"; // older firmware has no slots for it
        let buttons = caps.dial_buttons == "yes" || cfg.decks.get(&caps.id).is_some_and(|d| d.dial_buttons);
        // the firmware's Config.h numbers them in the same way
        let (dials, dial0) = (g.dials as usize, (g.keys() as usize).max(16));
        let push0 = dial0 + dials * 2;
        let pages_too = caps.page_actions;
        let modes = if knows_push { caps.dial_modes } else { 0 }; // the slots of firmware 0.11 follow those of the pushes
        let blobs_of = |pi: usize| -> Vec<Vec<u8>> {
            let page = &cfg.pages[pi];
            let blob = |a: &Action| deck_blob(a).or_else(|| if pages_too { page_blob(&cfg, pi, a, &slots) } else { None }).or_else(|| alone_blob(a, &page.dials, modes));
            let mut out: Vec<Vec<u8>> = vec![vec![0]; if knows_push { push0 + dials } else { push0 } + if modes > 0 { dials * (modes as usize - 1) * 3 } else { 0 }];
            // the deck alone cannot count down, so such a key does nothing without the app
            for k in 0..g.keys() {
                let Some(key) = page.keys.get(g.spot(k) as usize) else { continue };
                let b = match &key.action {
                    Action::Unlock if caps.unlock => Some(vec![8]),
                    a if key.wait == 0 => blob(a),
                    _ => None,
                };
                // the deck dims it and runs it only while an unlock key is held
                let b = if caps.unlock && key.needs_unlock { Some([vec![9], b.unwrap_or(vec![0])].concat().into_iter().take(64).collect()) } else { b };
                if let Some(b) = b {
                    out[k as usize] = b;
                }
            }
            for (d, dial) in page.dials.iter().take(dials).enumerate() {
                for (j, a) in [&dial.left, &dial.right].into_iter().enumerate() {
                    if let Some(b) = blob(a) {
                        out[dial0 + d * 2 + j] = b;
                    }
                }
                if let (true, Some(b)) = (knows_push, blob(&dial.press)) {
                    out[push0 + d] = b;
                }
                // its other functions, which a key switches on the deck alone
                for (m, f) in dial.more.iter().take((modes as usize).saturating_sub(1)).enumerate() {
                    let at = push0 + dials + (d * (modes as usize - 1) + m) * 3;
                    for (j, a) in [&f.left, &f.right, &f.press].into_iter().enumerate() {
                        if let Some(b) = blob(a) {
                            out[at + j] = b;
                        }
                    }
                }
            }
            out
        };
        if pages_too {
            let mut all: Vec<Vec<u8>> = cfg
                .pages
                .iter()
                .enumerate()
                .filter_map(|(pi, p)| slots.get(&p.id).map(|&s| (s, pi)))
                .map(|(s, pi)| {
                    let mut m = vec![s];
                    for b in blobs_of(pi) {
                        let b = if b == [0] { vec![] } else { b };
                        m.push(b.len() as u8);
                        m.extend(b);
                    }
                    m
                })
                .collect();
            all.sort();
            let ah = format!("p{}", hash_of(&all.concat()));
            if man.actions != ah && all.iter().all(|m| link.request(msg::PAGE_ACTIONS, m).is_ok()) {
                man.actions = ah;
            }
        } else {
            let blobs = blobs_of(home);
            let ah = hash_of(&blobs.concat());
            if man.actions != ah {
                let mut ok = true;
                for (slot, b) in blobs.iter().enumerate() {
                    let mut p = vec![slot as u8];
                    p.extend_from_slice(b);
                    ok &= link.request(msg::SET_ACTION, &p).is_ok();
                }
                if ok {
                    man.actions = ah;
                }
            }
        }
        // keys that show the time, which a V4 draws itself when the app is not there
        if !caps.clock.is_empty() {
            let all: Vec<Vec<u8>> = cfg
                .pages
                .iter()
                .filter_map(|p| slots.get(&p.id).map(|&s| (s, p)))
                .map(|(s, p)| {
                    let mut m = vec![s];
                    m.extend((0..g.keys()).map(|k| p.keys.get(g.spot(k) as usize).map_or(0, |key| clock_style(&key.live))));
                    m
                })
                .collect();
            let ch = format!("{}", hash_of(&all.concat()));
            if self.d.clocks_sent != ch && all.iter().all(|m| link.request(msg::SET_CLOCKS, m).is_ok()) {
                self.d.clocks_sent = ch;
            }
        }
        let invert = self.d.id().and_then(|id| cfg.decks.get(id)?.invert).unwrap_or(cfg.dial_invert);
        let dim = cfg.dim_after.min(60) as u8;
        let sh = hash_of(&[cfg.brightness, invert, buttons as u8, cfg.highlight as u8, cfg.buzz, cfg.auto_light as u8, dim]);
        // a V4 also takes its Bluetooth keyboard (stays on), the buzz, the light sensor and when to dim on its own
        let all = [invert, buttons as u8, cfg.highlight as u8, 1, cfg.buzz, cfg.auto_light as u8, dim];
        let known = if !caps.storage.is_empty() { 7 } else if states { 3 } else if knows_push { 2 } else { 1 };
        if man.settings != sh
            && link.request(msg::BRIGHTNESS, &[cfg.brightness, 1]).is_ok()
            && link.request(msg::SETTINGS, &all[..known]).is_ok()
        {
            man.settings = sh;
        }
        let _ = link.request(msg::SET_META, &man.encode(g.keys()));
        self.d.manifest = Some(man);
        let info = link.hello().ok();
        self.set_status(|s| {
            s.syncing = false;
            s.error = match errors.len() {
                0 => None,
                1 => errors.pop(),
                n => Some(format!("{} keys could not be sent. First: {}", n, errors[0])),
            };
            if info.is_some() {
                s.info = info;
            }
        });
        if !todo.is_empty() {
            let _ = link.request(msg::ANIM_PLAY, &[]);
        }
        self.d.live_sent.clear();
    }

    fn upload_key(&self, link: &Link, slot: u8, k: u8, key: &Key, dials: &[config::Dial], tile: render::Tile, states: bool) -> Result<(), String> {
        let moving = !key.is_live();
        match (offline(key, dials), render::system_font()) {
            (Some((reading, text)), Some(font)) => {
                let look = key.look();
                let mut img = render::still(&look, &self.paths, tile)?;
                let title = look.overlay.is_some().then_some(look.title_pos.as_str());
                let color = render::parse_color(&look.title_color);
                match (&reading, &text) {
                    (Some(r), _) => render::reading(&mut img, &font, r, color, title),
                    (None, Some(t)) => render::draw_text(&mut img, &font, t, color, title),
                    _ => {}
                }
                let mut p = vec![slot, k];
                p.extend_from_slice(&(tile.0 as u16).to_le_bytes());
                p.extend_from_slice(&(tile.1 as u16).to_le_bytes());
                p.extend(render::to_rgb565(&img, 0, 0, tile.0, tile.1));
                link.request(msg::SAVE_ICON, &p)?;
            }
            _ => self.upload(link, slot, k, &key.look(), moving, tile)?,
        }
        match &key.on {
            _ if !states => Ok(()),
            Some(on) => self.upload(link, slot, k | 0x80, on, moving, tile),
            None => link.request(msg::DELETE, &[slot, k | 0x80]).map(|_| ()), // it may have had one
        }
    }

    /// `k` + 0x80 is the key's second look.
    fn upload(&self, link: &Link, slot: u8, k: u8, look: &config::Look, moving: bool, tile: render::Tile) -> Result<(), String> {
        match render::render(look, moving, &self.paths, tile)? {
            Rendered::Still(px) => {
                let mut p = vec![slot, k];
                p.extend_from_slice(&(tile.0 as u16).to_le_bytes());
                p.extend_from_slice(&(tile.1 as u16).to_le_bytes());
                p.extend_from_slice(&px);
                link.request(msg::SAVE_ICON, &p).map(|_| ())
            }
            Rendered::Anim(frames) => {
                link.request(msg::ANIM_BEGIN, &[slot, k])?;
                for f in frames {
                    let mut p = vec![slot, k];
                    for v in [f.delay_ms, f.x, f.y, f.w, f.h] {
                        p.extend_from_slice(&v.to_le_bytes());
                    }
                    p.extend_from_slice(&f.pixels);
                    link.request(msg::ANIM_FRAME, &p)?;
                }
                Ok(())
            }
        }
    }

    // ---------------- pages ----------------
    fn go(&mut self, page: usize, remember: bool) {
        let cfg = self.config();
        let page = page.min(cfg.pages.len() - 1);
        if page != self.d.page {
            if remember {
                self.d.history.push(self.d.page_id.clone());
                if self.d.history.len() > 32 {
                    self.d.history.remove(0);
                }
            }
            self.d.page = page;
            self.d.page_id = cfg.pages[page].id.clone();
        }
        self.show_current();
    }

    fn show_current(&mut self) {
        if self.d.testing {
            return;
        }
        if let (Some(link), Some(&slot)) = (self.d.link.clone(), self.d.slots.get(&self.d.page_id)) {
            if self.d.shown != Some(slot) {
                // first the states, so every key appears with the right look at once
                let page = self.page_now();
                self.send_states(&page);
                if link.request(msg::SHOW_PAGE, &[slot]).is_ok() {
                    self.d.shown = Some(slot);
                    self.d.live_sent.clear();
                    self.d.flash_until = None;
                }
            }
        }
        let page = self.d.page;
        if self.d.status.page != page {
            self.set_status(|s| s.page = page);
        }
    }

    fn navigate(&mut self, target: &str) {
        let cfg = self.config();
        match target {
            "next" | "prev" | "home" => self.go(cfg.neighbor(self.d.page, target), true),
            "back" => {
                // a folder opened some other way still leads out
                let parent = cfg.page_index(&cfg.pages[self.d.page].parent);
                if let Some(i) = self.d.history.pop().and_then(|id| cfg.page_index(&id)).or(parent) {
                    self.go(i, false);
                }
            }
            id => {
                if let Some(i) = cfg.profile_page(self.d.page, id).or_else(|| cfg.page_index(id)) {
                    self.go(i, true)
                }
            }
        }
    }

    // ---------------- actions ----------------
    fn on_key(&mut self, key: u8, down: bool) {
        let _ = self.app.emit("deck-key", (self.d.no, key, down));
        if key >= self.grid().keys() {
            return;
        }
        let key = self.grid().spot(key);
        if down && self.wake() {
            return;
        }
        let Some(mut k) = self.page_now().keys.get(key as usize).cloned() else { return };
        let at = self.at(key);
        // by key, so a page change while it is held does not leave it unlocked
        if !down && self.d.unlocks.remove(&key) {
            return;
        }
        if matches!(k.action, Action::Unlock) {
            if down {
                self.d.unlocks.insert(key);
            }
            return;
        }
        if k.needs_unlock && !self.d.testing {
            if down && self.d.unlocks.is_empty() {
                self.d.refused.insert(key);
                self.flash(&Some(at.clone()), RED, 300);
                return;
            }
            if !down && self.d.refused.remove(&key) {
                return;
            }
        }
        if down && !self.d.testing {
            let before = k.action.is_none();
            for a in [&mut k.action, &mut k.hold, &mut k.double, &mut k.triple] {
                if !self.may(a, k.locked) {
                    *a = Action::None;
                }
            }
            if k.action.is_none() && !before {
                self.flash(&Some(at.clone()), RED, 300);
                return;
            }
        }
        if !down {
            self.d.live_sent.remove(&key); // the deck's highlight was drawn over it
            self.d.repeats.remove(&key);
        }
        if self.d.testing {
            return;
        }
        if down && k.wait > 0 && !k.action.is_none() {
            // another press while it goes on by itself
            if self.d.waits.remove(&at).is_some() {
                return self.restore(&at);
            }
            self.d.live_sent.remove(&key);
            self.d.waits.insert(at, Wait { key: k, since: Instant::now() });
            return;
        }
        if !down {
            let gone: Vec<(String, u8)> = self.d.waits.iter().filter(|(at, w)| at.1 == key && !w.key.wait_free).map(|(at, _)| at.clone()).collect();
            for at in &gone {
                self.d.waits.remove(at);
                self.restore(at);
            }
            if !gone.is_empty() {
                return;
            }
            match self.d.gestures.remove(&key) {
                // let go before it counted as held
                Some(g) if !g.up && g.presses == 1 && g.key.double.is_none() && g.key.triple.is_none() => self.tap_key(&g, key),
                Some(g) if !g.up => {
                    self.d.gestures.insert(key, Gesture { up: true, since: Instant::now(), ..g });
                }
                _ => self.press(key, false, None, None),
            }
            return;
        }
        if let Some(g) = self.d.gestures.remove(&key) {
            if g.page != at.0 {
                self.settle(g, key);
            } else if g.presses == 2 {
                return self.press(key, true, Some(g.key.triple), Some((g.page + TRIPLE, key + DOUBLE)));
            } else if g.key.triple.is_none() {
                return self.press(key, true, Some(g.key.double), Some((g.page, key + DOUBLE)));
            } else {
                self.d.gestures.insert(key, Gesture { presses: 2, up: false, since: Instant::now(), ..g });
                return;
            }
        }
        if k.hold.is_none() && k.double.is_none() && k.triple.is_none() {
            self.press_key(&k, at);
        } else {
            self.d.gestures.insert(key, Gesture { key: k, page: at.0, presses: 1, up: false, since: Instant::now() });
        }
    }

    /// The key looks as before again. The deck does that after a flash, and this one is too short to see.
    fn restore(&mut self, at: &(String, u8)) {
        if self.has_states() {
            self.flash_here(&Some(at.clone()), 0, 1);
        } else if let (Some(l), Some(slot)) = (self.d.link.clone(), self.d.shown) {
            let _ = l.request(msg::SHOW_PAGE, &[slot]);
            self.d.live_sent.clear();
        }
    }

    /// Runs the keys whose countdown is over, and forgets those that were changed meanwhile.
    fn run_waits(&mut self) {
        if self.d.waits.is_empty() {
            return;
        }
        let cfg = self.config();
        let now = Instant::now();
        let same = |at: &(String, u8), w: &Wait| cfg.page_index(&at.0).map_or(at.0.starts_with('*'), |i| cfg.pages[i].keys.get(at.1 as usize).is_some_and(|k| k.wait == w.key.wait && k.action == w.key.action));
        let over: Vec<(String, u8)> = self.d.waits.iter().filter(|(at, w)| w.end() <= now || !same(at, w)).map(|(at, _)| at.clone()).collect();
        for at in over {
            let w = self.d.waits.remove(&at).unwrap();
            self.restore(&at);
            if !same(&at, &w) {
                continue;
            }
            // it may have been locked since the press
            if self.may(&w.key.action, w.key.locked) {
                self.flip_look(&w.key, &at);
                self.tap(&w.key.action, &Some(at));
            } else {
                self.flash(&Some(at), RED, 300);
            }
        }
    }

    /// Nobody should get into a locked computer through the deck.
    fn may(&mut self, a: &Action, always: bool) -> bool {
        let rule = self.shared.lock().unwrap().config.locked.clone();
        if a.is_none() || always || rule == "all" || (rule != "none" && a.harmless()) {
            return true;
        }
        // a turned dial asks many times
        match self.lock_seen {
            Some((t, locked)) if t.elapsed() < Duration::from_millis(300) => !locked,
            _ => {
                #[cfg(feature = "sim")]
                let locked = std::env::var("MACDECK_SIM_LOCKED").map_or_else(|_| system::locked(), |f| std::path::Path::new(&f).exists());
                #[cfg(not(feature = "sim"))]
                let locked = system::locked();
                self.lock_seen = Some((Instant::now(), locked));
                !locked
            }
        }
    }

    /// The key's normal action, held down until the key is released.
    fn press_key(&mut self, k: &Key, at: (String, u8)) {
        self.flip_look(k, &at);
        if k.repeat {
            self.tap(&k.action, &Some(at.clone()));
            self.d.repeats.insert(at.1, (k.action.clone(), Some(at), Instant::now() + HOLD_AFTER));
        } else {
            self.press(at.1, true, Some(k.action.clone()), Some(at));
        }
    }

    /// The key's normal action, after the key was already released.
    fn tap_key(&mut self, g: &Gesture, key: u8) {
        let at = (g.page.clone(), key);
        self.flip_look(&g.key, &at);
        self.tap(&g.key.action, &Some(at));
    }

    /// No further press came.
    fn settle(&mut self, g: Gesture, key: u8) {
        if g.presses == 1 {
            self.tap_key(&g, key);
        } else if g.key.double.is_none() {
            // nothing is set for two presses, so they are two single ones
            self.tap_key(&g, key);
            self.tap_key(&g, key);
        } else {
            self.tap(&g.key.double, &Some((g.page, key + DOUBLE)));
        }
    }

    /// If nobody can know whether the action is on, its look changes with every press.
    fn flip_look(&mut self, k: &Key, at: &(String, u8)) {
        if k.on.is_some() && self.known_state(&k.action, at.1).is_none() && !self.toggled.remove(at) {
            self.toggled.insert(at.clone());
        }
    }

    fn forget_presses(&mut self) {
        self.d.gestures.clear();
        self.d.waits.clear();
        self.d.repeats.clear();
        self.d.pushed = Default::default();
    }

    /// Runs what was waiting for time to pass: hold, double-press that did not come, repeats.
    fn due(&mut self) {
        self.run_waits();
        let now = Instant::now();
        let ready: Vec<u8> = self.d.gestures.iter().filter(|(_, g)| g.decided_at() <= now).map(|(k, _)| *k).collect();
        for k in ready {
            let g = self.d.gestures.remove(&k).unwrap();
            if g.up || (g.presses == 2 && g.key.double.is_none()) {
                self.settle(g, k);
            } else if g.presses == 2 {
                self.press(k, true, Some(g.key.double), Some((g.page, k + DOUBLE)));
            } else if g.key.hold.is_none() {
                self.press_key(&g.key, (g.page, k));
            } else {
                self.press(k, true, Some(g.key.hold), Some((g.page, k + HOLD)));
            }
        }
        let ready: Vec<u8> = self.d.repeats.iter().filter(|(_, r)| r.2 <= now).map(|(k, _)| *k).collect();
        for k in ready {
            let r = self.d.repeats.get_mut(&k).unwrap();
            r.2 = now + REPEAT_EVERY;
            let (a, o) = (r.0.clone(), r.1.clone());
            self.tap(&a, &o);
        }
    }

    /// The function a dial has now.
    fn dial_now(&self, dial: u8) -> Option<config::Dial> {
        let mut d = self.page_now().dials.get(dial as usize).cloned()?;
        let i = self.dial_at.get(&(self.d.page_id.clone(), dial)).copied().unwrap_or(0) % (d.more.len() + 1);
        Some(if i == 0 { d } else { d.more.swap_remove(i - 1) })
    }

    fn on_dial_press(&mut self, dial: u8, down: bool) {
        let _ = self.app.emit("deck-dial-press", (self.d.no, dial, down));
        if dial as usize >= config::MAX_DIALS {
            return;
        }
        if down && self.wake() {
            return;
        }
        let Some(mut d) = self.dial_now(dial) else { return };
        let at = Some((self.d.page_id.clone(), DIAL + dial));
        if self.d.testing {
            return;
        }
        if down {
            if !self.may(&d.plugin, false) {
                return;
            }
            if !self.may(&d.press, false) {
                d.press = Action::None;
            }
        } else if matches!(self.d.pushed[dial as usize], Some(false)) && !self.may(&d.press, false) {
            d.press = Action::None;
        }
        if !down || !d.plugin.is_none() {
            self.host.press(self.hand(DIAL + dial), down, at.as_ref());
        }
        if !d.plugin.is_none() {
            self.d.pushed[dial as usize] = down.then_some(false);
            return;
        }
        if !down {
            match self.d.pushed[dial as usize].take() {
                Some(false) => self.tap(&d.press, &at),
                Some(true) => {}
                None => self.press(DIAL + dial, false, None, None),
            }
        } else if d.push_left.is_none() && d.push_right.is_none() {
            self.press(DIAL + dial, true, Some(d.press), at);
        } else {
            self.d.pushed[dial as usize] = Some(false);
        }
    }

    /// `key` only has to be unique: it remembers what to release, even if the page changed meanwhile.
    fn press(&mut self, key: u8, down: bool, action: Option<Action>, origin: Origin) {
        if self.d.testing {
            return;
        }
        if !down {
            if let Some(b) = self.d.held.remove(&key) {
                let _ = self.run_blob(0, &b);
            }
            if let Some(a) = self.midi_held.remove(&self.hand(key)) {
                self.midi_tap(&a, 0, &origin);
            }
            if let Some(Action::Osc { host, port, address, release, .. }) = self.osc_held.remove(&self.hand(key)) {
                self.osc(&host, port, &address, &release, &origin);
            }
            if let Some(s) = self.d.sounds_held.remove(&key) {
                s.store(true, Ordering::Relaxed);
            }
            self.host.press(self.hand(key), false, None);
            return;
        }
        let Some(action) = action else { return };
        match &action {
            Action::Plugin { .. } => {
                self.plugin_check(&action, &origin);
                self.host.press(self.hand(key), true, self.on_page(&origin).as_ref());
            }
            Action::Sound { path, mode, .. } if mode == "hold" => {
                let path = path.trim().to_string();
                if let Some(flag) = self.start_sound(&path, &action, &origin) {
                    self.d.sounds_held.insert(key, flag);
                }
            }
            Action::Midi { port, mode, .. } if !matches!(mode.as_str(), "toggle" | "step") => match self.midi_ready(port) {
                Ok(()) if port.is_empty() => {
                    if let Some(b) = deck_blob(&action) {
                        match self.run_blob(1, &b) {
                            Ok(()) => drop(self.d.held.insert(key, b)),
                            Err(e) => self.fail(e, &origin),
                        }
                    }
                }
                Ok(()) => {
                    self.midi_tap(&action, 1, &origin);
                    self.midi_held.insert(self.hand(key), action);
                }
                Err(e) => self.fail(e, &origin),
            },
            Action::Osc { release, .. } => {
                self.tap(&action, &origin);
                if !release.trim().is_empty() {
                    self.osc_held.insert(self.hand(key), action);
                }
            }
            // Held for as long as the deck key is held, like a real keyboard key.
            Action::Hotkey { .. } | Action::Media { .. } => {
                if let Some(b) = deck_blob(&action) {
                    match self.run_blob(1, &b) {
                        Ok(()) => drop(self.d.held.insert(key, b)),
                        Err(e) => self.fail(e, &origin),
                    }
                }
            }
            _ => self.tap(&action, &origin),
        }
    }

    fn on_dial(&mut self, dial: u8, clicks: i8) {
        let _ = self.app.emit("deck-dial", (self.d.no, dial, clicks));
        if dial as usize >= config::MAX_DIALS {
            return;
        }
        if self.wake() {
            return;
        }
        if self.d.testing {
            return;
        }
        let Some(d) = self.dial_now(dial) else { return };
        let pushed = match &mut self.d.pushed[dial as usize] {
            Some(turned) => {
                *turned = true;
                true
            }
            None => false,
        };
        if !d.plugin.is_none() {
            if !self.may(&d.plugin, false) {
                return;
            }
            return self.host.turn(&(self.d.page_id.clone(), DIAL + dial), clicks as i32, pushed);
        }
        let a = match (pushed, clicks > 0) {
            (false, false) => d.left.clone(),
            (false, true) => d.right.clone(),
            (true, false) => d.push_left.clone(),
            (true, true) => d.push_right.clone(),
        };
        let at = Some((self.d.page_id.clone(), DIAL + 10 + dial * 4 + pushed as u8 * 2 + (clicks > 0) as u8));
        if !self.may(&a, false) {
            return;
        }
        let n = clicks.unsigned_abs() as i32;
        match a {
            // one larger step instead of several small ones
            Action::AppVolume { app, change } if change != 0 => self.tap(&Action::AppVolume { app, change: change * n }, &at),
            Action::Scroll { amount, horizontal } => self.tap(&Action::Scroll { amount: amount * n, horizontal }, &at),
            Action::Midi { port, kind, channel, number, value, mode, step } if matches!(mode.as_str(), "step" | "relative") => self.tap(&Action::Midi { port, kind, channel, number, value, mode, step: step * n }, &at),
            Action::Osc { host, port, address, args, release, step } if step != 0.0 => self.tap(&Action::Osc { host, port, address, args, release, step: step * n as f32 }, &at),
            a => {
                for _ in 0..n {
                    self.tap(&a, &at);
                }
            }
        }
    }

    /// A number for a key that no other deck has.
    fn hand(&self, key: u8) -> u32 {
        self.d.no * 256 + key as u32
    }

    /// Plugins know a pinned key by the page it is on now.
    fn on_page(&self, o: &Origin) -> Origin {
        o.as_ref().map(|(p, n)| (if p.starts_with('*') { self.d.page_id.clone() } else { p.clone() }, *n))
    }

    /// Says so if the plugin of a pressed key cannot answer.
    fn plugin_check(&mut self, a: &Action, origin: &Origin) {
        let Action::Plugin { plugin, name, .. } = a else { return };
        let e = if !self.host.installed(plugin) {
            format!("The plugin for \"{name}\" is not installed")
        } else if !self.on_page(origin).as_ref().is_some_and(|at| self.host.is_shown(at)) {
            "Show this page on the deck first".into()
        } else if let Some(e) = self.host.problem(plugin) {
            format!("The plugin for \"{name}\" is not running: {e}")
        } else {
            return;
        };
        self.fail(e, origin);
    }

    fn tap(&mut self, a: &Action, origin: &Origin) {
        // a new press: an old error message no longer applies, and the same one may show again
        if !matches!(a, Action::None) && self.d.status.error.is_some() {
            self.set_status(|s| s.error = None);
        }
        match a {
            // on_key handles it: from a multi-action or a test it does nothing
            Action::None | Action::Unlock => {}
            Action::Plugin { .. } => {
                self.plugin_check(a, origin);
                self.host.press(self.hand(255), true, self.on_page(origin).as_ref());
                self.host.press(self.hand(255), false, None);
            }
            Action::Text { text, enter, paste: true } => {
                let (tx, text, enter, o) = (self.to_me(), text.clone(), *enter, origin.clone());
                std::thread::spawn(move || {
                    let key = |mods, k| drop(tx.send(Cmd::Run(Action::Hotkey { mods, keys: vec![k] }, o.clone())));
                    match system::lend_clipboard(&text) {
                        Ok(old) => {
                            key(if cfg!(target_os = "macos") { 8 } else { 1 }, 0x19);
                            std::thread::sleep(Duration::from_millis(250));
                            if enter {
                                key(0, 0x28);
                            }
                            // some programs take their time to read it
                            std::thread::sleep(Duration::from_millis(500));
                            system::return_clipboard(old);
                        }
                        Err(e) => drop(tx.send(Cmd::Failed(format!("Could not paste: {e}"), o))),
                    }
                });
            }
            Action::Midi { port, .. } => match self.midi_ready(port) {
                Ok(()) => self.midi_tap(a, 2, origin),
                Err(e) => self.fail(e, origin),
            },
            Action::Osc { host, port, address, args, step, .. } => {
                let args = if *step == 0.0 { args.clone() } else {
                    let v = self.osc_now.entry((host.clone(), *port, address.clone())).or_insert(0.0);
                    *v = (*v + step).clamp(0.0, 1.0);
                    format!("{:?}", (*v * 1000.0).round() / 1000.0)
                };
                self.osc(host, *port, address, &args, origin);
            }
            Action::Web { url, body, post } => {
                let (url, body, post) = (url.clone(), body.clone(), *post);
                self.aside(origin, move || system::web(&url, post, &body).map_err(|e| format!("The web request failed: {e}")));
            }
            Action::Command { command, show } => {
                let (line, show) = (command.clone(), *show);
                if !line.trim().is_empty() {
                    self.aside(origin, move || system::command(&line, show));
                }
            }
            Action::CloseApp { app, force } => {
                if let Err(e) = system::close_app(app.trim(), *force) {
                    self.fail(e, origin);
                }
                self.app_due = Instant::now() + Duration::from_millis(400);
            }
            Action::Deck { op, level } => self.deck_op(op, *level),
            Action::DialNext { dial } => {
                let n = self.page_now().dials.get(*dial as usize).map_or(0, |d| d.more.len()) + 1;
                let at = self.dial_at.entry((self.d.page_id.clone(), *dial)).or_insert(0);
                *at = (*at + 1) % n;
            }
            Action::Hotkey { .. } | Action::Media { .. } | Action::Text { .. } => {
                let blobs: Vec<Vec<u8>> = match a {
                    // the deck types up to 62 characters per message
                    Action::Text { text, enter, .. } => {
                        let ascii: Vec<u8> = text.bytes().chain(enter.then_some(b'\n')).filter(|b| b.is_ascii() && *b != 0).collect();
                        ascii.chunks(62).map(|c| [&[3], c].concat()).collect()
                    }
                    _ => deck_blob(a).into_iter().collect(),
                };
                for b in blobs {
                    if let Err(e) = self.run_blob(2, &b) {
                        return self.fail(e, origin);
                    }
                }
            }
            Action::Obs { op, name } => {
                // off this thread: OBS may take seconds to answer while it is starting
                let (tx, obs, op, name, o) = (self.to_me(), self.config().obs, op.clone(), name.clone(), origin.clone());
                std::thread::spawn(move || {
                    let _ = tx.send(match crate::obs::run(&obs, &op, name.trim()) {
                        Ok(()) => Cmd::Done(o),
                        Err(e) => Cmd::Failed(e, o),
                    });
                });
            }
            Action::Open { target, again } => {
                let t = target.trim();
                if !t.is_empty() {
                    if let Err(e) = crate::system::open(t, *again) {
                        self.fail(format!("Could not open {t}: {e}"), origin);
                    }
                }
            }
            Action::AppVolume { app, change } => {
                if let Err(e) = crate::system::app_volume(app.trim(), *change) {
                    self.fail(e, origin);
                }
                self.app_due = Instant::now(); // show it at once
            }
            Action::MicMute => {
                if let Err(e) = system::toggle_mic() {
                    self.fail(e, origin);
                }
            }
            Action::Timer { seconds } => {
                if let Some(at) = origin.as_ref().filter(|o| o.1 < HOLD) {
                    if self.timers.remove(at).is_none() && *seconds > 0 {
                        self.timers.insert(at.clone(), Instant::now() + Duration::from_secs(*seconds as u64));
                    }
                }
            }
            Action::Focus { .. } | Action::Stopwatch => {
                if let Some(at) = origin.as_ref().filter(|o| o.1 < HOLD) {
                    self.runs.entry(at.clone()).or_default().start_stop();
                }
            }
            Action::Reset => {
                if let Some((page, k)) = origin.as_ref().and_then(|o| Some((o.0.clone(), key_of(o.1)?))) {
                    self.runs.remove(&(page.clone(), k));
                    self.timers.remove(&(page, k));
                }
            }
            Action::Join => match self.readings.get(&self.meeting()).map(|r| r.link.clone()) {
                Some(l) if l.starts_with("https://") => {
                    if let Err(e) = system::open(&l, true) {
                        self.fail(format!("Could not open the meeting: {e}"), origin);
                    }
                }
                _ if self.meeting().1.is_empty() => self.fail("Add your calendar in Deck settings first".into(), origin),
                _ => self.fail("The next meeting has no link to join".into(), origin),
            },
            Action::Cycle { steps } => {
                if let (false, Some(at)) = (steps.is_empty(), origin) {
                    let i = self.cycles.get(at).copied().unwrap_or(0) % steps.len();
                    self.cycles.insert(at.clone(), (i + 1) % steps.len());
                    self.tap(&steps[i], origin);
                }
            }
            Action::Random { steps } => {
                use std::hash::{BuildHasher, RandomState};
                if !steps.is_empty() {
                    let i = RandomState::new().hash_one(0) as usize % steps.len();
                    self.tap(&steps[i], origin);
                }
            }
            Action::Mouse { id, times, speed, .. } => {
                let was = self.mouse.take();
                if let Some((_, stop)) = &was {
                    stop.store(true, Ordering::Relaxed);
                }
                if was.is_some_and(|w| w.0 == *id) || id.is_empty() {
                    return;
                }
                let r = std::fs::read(self.paths.asset(id)).map_err(|_| "The mouse recording is gone".to_string()).and_then(|b| crate::mouse::Recording::read(&b));
                let r = match r {
                    Ok(r) => r,
                    Err(e) => return self.fail(e, origin),
                };
                let flag = Arc::new(AtomicBool::new(false));
                self.mouse = Some((id.clone(), flag.clone()));
                let (tx, times, speed, o) = (self.to_me(), *times, *speed, origin.clone());
                std::thread::spawn(move || {
                    let end = crate::mouse::play(&r, times, speed, &flag);
                    let _ = tx.send(Cmd::MouseOver(flag, end, o));
                });
            }
            Action::Click { button, double } => {
                if let Err(e) = system::click(button, *double) {
                    self.fail(e, origin);
                }
            }
            Action::Window { op } => {
                if ["sleep", "shutdown", "restart"].contains(&op.as_str()) {
                    if let Err(e) = system::power(op) {
                        self.fail(e, origin);
                    }
                    return;
                }
                // there are shortcuts for most of them: (modifiers, key)
                let shortcut = if cfg!(target_os = "macos") {
                    match op.as_str() {
                        "minimize" => Some((8, 0x10)),
                        "maximize" => Some((9, 0x09)),
                        "close" => Some((8, 0x1A)),
                        "switch" => Some((8, 0x2B)),
                        "overview" => Some((1, 0x52)),
                        "desktop" => Some((0, 0x44)),
                        "lock" => Some((9, 0x14)),
                        "screenshot" => Some((10, 0x21)),
                        _ => None,
                    }
                } else if cfg!(target_os = "linux") {
                    // as GNOME has them, and most of them also KDE
                    match op.as_str() {
                        "minimize" => Some((8, 0x0B)),
                        "maximize" => Some((8, 0x52)),
                        "close" => Some((4, 0x3D)),
                        "left" => Some((8, 0x50)),
                        "right" => Some((8, 0x4F)),
                        "monitor" => Some((10, 0x4F)),
                        "desktop" => Some((8, 0x07)),
                        "switch" => Some((4, 0x2B)),
                        "overview" => Some((8, 0x16)),
                        "lock" => Some((8, 0x0F)),
                        "screenshot" => Some((0, 0x46)),
                        _ => None,
                    }
                } else {
                    match op.as_str() {
                        "left" => Some((8, 0x50)),
                        "right" => Some((8, 0x4F)),
                        "monitor" => Some((10, 0x4F)),
                        "desktop" => Some((8, 0x07)),
                        "switch" => Some((4, 0x2B)),
                        "overview" => Some((8, 0x2B)),
                        "lock" => Some((8, 0x0F)),
                        "screenshot" => Some((10, 0x16)),
                        _ => None,
                    }
                };
                if let Some((mods, key)) = shortcut {
                    self.tap(&Action::Hotkey { mods, keys: vec![key] }, origin);
                } else if let Err(e) = system::window(op) {
                    self.fail(e, origin);
                }
            }
            Action::SoundDevice { id, input, .. } => {
                if let Err(e) = system::use_device(id, *input) {
                    self.fail(e, origin);
                }
            }
            Action::Sound { path, mode, .. } => {
                let path = path.trim().to_string();
                let stop = |v: &Vec<Arc<AtomicBool>>| v.iter().for_each(|s| s.store(true, Ordering::Relaxed));
                if mode == "silence" {
                    return self.sounds.values().for_each(stop);
                }
                let playing = self.sounds.get(&path).filter(|v| v.iter().any(|s| !s.load(Ordering::Relaxed)));
                if let (Some(v), true) = (playing, mode != "overlap") {
                    stop(v);
                    if mode != "restart" {
                        return;
                    }
                }
                self.start_sound(&path, a, origin);
            }
            Action::Scroll { amount, horizontal } => crate::system::scroll(*amount, *horizontal),
            Action::Page { target, deck } => match deck.as_str() {
                "" => self.navigate(target),
                "all" => self.each_deck(|s| s.navigate(target)),
                id => {
                    let no = self.all_decks().find(|d| d.id() == Some(id) && d.link.is_some()).map(|d| d.no);
                    match no {
                        Some(no) => self.with_deck(no, |s| s.navigate(target)),
                        None => self.fail("That deck is not connected".into(), origin),
                    }
                }
            },
            Action::Multi { steps } => self.run_steps(steps.clone(), origin.clone()),
        }
    }

    /// Something that takes a while, away from this thread.
    /// The deck's own MIDI port needs the cable and firmware 0.9.
    fn midi_ready(&self, port: &str) -> Result<(), String> {
        if !port.is_empty() {
            Ok(())
        } else if self.d.link.as_ref().is_some_and(|l| l.wireless) {
            Err("The deck is a MIDI device only with its cable. Choose another MIDI port for this key".into())
        } else if !self.d.status.caps.as_ref().is_some_and(|c| c.midi) {
            Err("Update the deck first: MIDI needs newer firmware".into())
        } else {
            Ok(())
        }
    }

    /// `phase`: 0 the key goes up, 1 it goes down, 2 both.
    fn midi_tap(&mut self, a: &Action, phase: u8, origin: &Origin) {
        let Action::Midi { port, kind, channel, number, value, mode, step } = a else { return };
        let (mut down, mut up) = crate::music::midi(kind, mode, *channel, *number, *value, *step);
        if let (true, Some(what)) = (matches!(mode.as_str(), "toggle" | "step"), crate::music::midi_of(a)) {
            let now = self.midi_now.entry((port.clone(), what)).or_insert(0);
            *now = if mode == "step" { (*now as i32 + step).clamp(0, 127) as u8 } else if *now > 0 { 0 } else { (*value).max(1) };
            down[2] = *now;
            up.clear();
        }
        let r = if port.is_empty() {
            self.run_blob(phase, &crate::music::midi_blob(&down, &up))
        } else {
            let first = if phase > 0 { self.ports.send(port, &down) } else { Ok(()) };
            if phase == 2 && !up.is_empty() {
                std::thread::sleep(Duration::from_millis(10));
            }
            first.and_then(|_| if phase != 1 { self.ports.send(port, &up) } else { Ok(()) })
        };
        if let Err(e) = r {
            self.fail(e, origin);
        }
    }

    /// On one thread of its own, because finding a computer by its name can take a while and the order matters.
    fn osc(&mut self, host: &str, port: u16, address: &str, args: &str, origin: &Origin) {
        let packet = match crate::music::osc(address, args) {
            Ok(p) => p,
            Err(e) => return self.fail(e, origin),
        };
        if self.osc_tx.is_none() {
            let (tx, rx) = channel::<(String, u16, Vec<u8>, Origin)>();
            let me = self.to_me();
            std::thread::spawn(move || {
                for (host, port, packet, o) in rx {
                    if let Err(e) = crate::music::osc_send(&host, port, &packet) {
                        let _ = me.send(Cmd::Failed(e, o));
                    }
                }
            });
            self.osc_tx = Some(tx);
        }
        let _ = self.osc_tx.as_ref().unwrap().send((host.into(), port, packet, origin.clone()));
    }

    fn aside(&self, origin: &Origin, f: impl FnOnce() -> Result<(), String> + Send + 'static) {
        let (tx, o) = (self.to_me(), origin.clone());
        std::thread::spawn(move || {
            let _ = tx.send(match f() {
                Ok(()) => Cmd::Done(o),
                Err(e) => Cmd::Failed(e, o),
            });
        });
    }

    fn deck_op(&mut self, op: &str, level: u8) {
        let step = level.min(100) as i32 * 255 / 100;
        let new = {
            let mut sh = self.shared.lock().unwrap();
            let b = sh.config.brightness as i32;
            let new = match op {
                "brighter" => b + step,
                "dimmer" => b - step,
                "set" => step,
                _ => {
                    self.d.slept = true; // update_rest does it
                    return;
                }
            };
            sh.config.brightness = new.clamp(5, 255) as u8;
            sh.config.brightness
        };
        for l in self.all_decks().filter_map(|d| d.link.as_ref()) {
            let _ = l.request(msg::BRIGHTNESS, &[new, 0]);
        }
        self.save_due.get_or_insert(Instant::now() + Duration::from_millis(500));
        let _ = self.app.emit("brightness", new);
    }

    /// The flag stops it.
    fn start_sound(&mut self, path: &str, a: &Action, origin: &Origin) -> Option<Arc<AtomicBool>> {
        let Action::Sound { volume, mode, fade_in, fade_out, device, .. } = a else { return None };
        if path.is_empty() {
            return None;
        }
        let how = Play { volume: *volume, repeat: mode == "loop", fade_in: fade_in.clamp(0.0, 60.0), fade_out: fade_out.clamp(0.0, 60.0), device: device.clone() };
        let flag = Arc::new(AtomicBool::new(false));
        self.sounds.entry(path.to_string()).or_default().push(flag.clone());
        let (tx, f, p, o) = (self.to_me(), flag.clone(), path.to_string(), origin.clone());
        std::thread::spawn(move || {
            let r = system::play(&p, &how, &f);
            let _ = tx.send(Cmd::SoundOver(p, f, r, o));
        });
        Some(flag)
    }

    /// Multi-actions run on their own thread so a long macro never delays key presses.
    fn run_steps(&self, steps: Vec<Step>, origin: Origin) {
        let tx = self.to_me();
        std::thread::spawn(move || {
            for s in steps {
                if matches!(s.action, Action::Multi { .. }) {
                    continue; // no nesting
                }
                let _ = tx.send(Cmd::Run(s.action, origin.clone()));
                if s.delay_ms > 0 {
                    std::thread::sleep(Duration::from_millis(s.delay_ms.min(60_000) as u64));
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_keys_work_on_the_deck_alone() {
        let page = |id: &str, profile: &str, parent: &str| Page { id: id.into(), profile: profile.into(), parent: parent.into(), ..Default::default() };
        let c = Config { pages: vec![page("a", "", ""), page("f", "", "a"), page("x", "Game", ""), page("b", "", "")], ..Default::default() };
        let slots: BTreeMap<String, u8> = [("a", 0), ("f", 3), ("x", 1), ("b", 2)].into_iter().map(|(k, v)| (k.to_string(), v)).collect();
        let go = |from: usize, t: &str, deck: &str| page_blob(&c, from, &Action::Page { target: t.into(), deck: deck.into() }, &slots);
        assert_eq!(go(0, "next", ""), Some(vec![5, 0, 2]));
        assert_eq!(go(0, "profile-next", ""), Some(vec![5, 0, 1]));
        assert_eq!(go(2, "=", ""), Some(vec![5, 0, 0]));
        assert_eq!(go(0, "f", ""), Some(vec![5, 0, 3]));
        assert_eq!(go(1, "back", ""), Some(vec![5, 1, 0])); // out of the folder when there is nothing before
        assert_eq!(go(0, "back", ""), Some(vec![5, 1, 0xFF]));
        assert_eq!(go(0, "next", "all"), None); // the other decks need the app
        assert_eq!(go(0, "gone", ""), None);
        assert_eq!(page_blob(&c, 0, &Action::Stopwatch, &slots), None);
    }

    #[test]
    fn keys_show_something_on_the_deck_alone() {
        let key = |live: &str, action: Action| Key { live: live.into(), action, ..Default::default() };
        let text = |k: &Key| offline(k, &[]).map(|(r, t)| t.unwrap_or_else(|| r.unwrap().text));
        assert_eq!(text(&key("", Action::Timer { seconds: 300 })).as_deref(), Some("5:00"));
        assert_eq!(text(&key("weather", Action::None)).as_deref(), Some("–°"));
        assert_eq!(text(&key("time24", Action::None)).as_deref(), Some("--:--"));
        assert_eq!(text(&key("cpu", Action::None)).as_deref(), Some("–"));
        assert_eq!(text(&key("", Action::None)), None);
        // what sync stores for a live key fits the manifest, which keeps six characters for each key
        let mut m = Manifest::default();
        m.slots.insert("a".into(), 0);
        m.keys.insert((0, 0), "abcdefghijkl".into());
        m.keys.insert((0, 1), "abcdef".into());
        let d = Manifest::decode(&m.encode(15), 15).expect("readable");
        assert_eq!((d.keys.get(&(0, 0)).map(|s| s.as_str()), d.keys.get(&(0, 1)).map(|s| s.as_str())), (Some("abcdef"), Some("abcdef")));
        let dial = |name: &str| config::Dial { name: name.into(), ..Default::default() };
        let mut d = dial("Volume");
        d.more = vec![dial("Zoom"), dial("Scroll")];
        assert_eq!(alone_blob(&Action::DialNext { dial: 0 }, &[d.clone()], 4), Some(b"\x07\x00\x03Volume\0Zoom\0Scroll\0".to_vec()));
        assert_eq!(alone_blob(&Action::DialNext { dial: 0 }, &[d], 0), None); // older firmware
        assert_eq!(alone_blob(&Action::Stopwatch, &[], 4), Some(vec![6, 1, 0, 0, 0, 0]));
        assert_eq!(alone_blob(&Action::Timer { seconds: 90 }, &[], 4), Some(vec![6, 0, 90, 0, 0, 0]));
        // the time for a V4: now, the offset, and its next change
        let p = time_now();
        assert_eq!(p.len(), 12);
        assert!(u32::from_le_bytes([p[0], p[1], p[2], p[3]]) > 1_700_000_000);
        assert!(i16::from_le_bytes([p[4], p[5]]).abs() <= 900);
        assert_eq!((clock_style("time12"), clock_style("date"), clock_style("cpu")), (2, 3, 0));
    }

    #[test]
    fn countdown_text() {
        assert_eq!([countdown(0), countdown(65), countdown(3661)], ["0:00", "1:05", "1:01:01"]);
    }

    #[test]
    fn manifest_round_trips_and_fits_when_full() {
        for (keys, room) in [(config::KEYS as u8, 8192), (32, 16384), (64, 32768)] { // META_MAX in the firmware's Config.h
        let mut m = Manifest { actions: "0123456789abcdef".into(), settings: "0123456789abcdef".into(), ..Default::default() };
        for s in 0..config::MAX_PAGES as u8 {
            m.slots.insert(format!("{}{}", config::new_id(), s), s);
            for k in 0..keys {
                m.keys.insert((s, k), format!("ab+/{:02}", k));
            }
        }
        m.keys.remove(&(3, 4));
        let b = m.encode(keys);
        assert!(b.len() <= room, "{} bytes", b.len());
        assert!(Manifest::decode(&b, keys - 1).is_none());
        let d = Manifest::decode(&b, keys).unwrap();
        assert_eq!(d.slots, m.slots);
        assert_eq!(d.keys, m.keys);
        }
    }

    #[test]
    fn old_manifest_is_rejected() {
        assert!(Manifest::decode(br#"{"v":1,"slots":{},"keys":{},"actions":"","settings":""}"#, 15).is_none());
        assert!(Manifest::decode(b"", 15).is_none());
    }
}
