//! The user's setup: pages of keys, dial actions and deck settings. Saved as JSON in the app's config
//! folder. Images live next to it in `assets/`, named by content hash.
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// A page has at least this many, also when it was only ever used with a smaller deck.
pub const KEYS: usize = 15;
pub const DIALS: usize = 2;
/// Places for keys: 8 x 8, and two more columns on the first six rows.
pub const MAX_KEYS: usize = 76;
pub const MAX_DIALS: usize = 4;

/// What a deck has. Each place on a deck of up to 8 x 8 or 10 x 6 keys has a fixed number, its spot, and a page lists its keys
/// by spot. So the same page works on decks of any size: the top left corner is the top left corner everywhere.
/// The first five columns are numbered row by row, so on a deck with five columns a spot is simply the key's number.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Grid {
    pub cols: u8,
    pub rows: u8,
    pub dials: u8,
}

impl Default for Grid {
    fn default() -> Self {
        Grid { cols: 5, rows: 3, dials: DIALS as u8 }
    }
}

impl Grid {
    pub fn keys(&self) -> u8 {
        self.cols * self.rows
    }
    /// Up to 8 x 8, or 10 x 6.
    pub fn possible(&self) -> bool {
        (1..=10).contains(&self.cols) && (1..=if self.cols > 8 { 6 } else { 8 }).contains(&self.rows) && self.dials as usize <= MAX_DIALS
    }
    /// The spot of the deck's n-th key.
    pub fn spot(&self, n: u8) -> u8 {
        let (c, r) = (n % self.cols, n / self.cols);
        match c {
            0..5 => r * 5 + c,
            5..8 => 40 + r * 3 + c - 5,
            _ => 64 + r * 2 + c - 8,
        }
    }
    /// Which key of the deck is at a spot, if it has one there.
    pub fn key(&self, spot: u8) -> Option<u8> {
        let (c, r) = cell(spot);
        (c < self.cols && r < self.rows).then(|| r * self.cols + c)
    }
}

/// Column and row of a spot.
pub fn cell(spot: u8) -> (u8, u8) {
    match spot {
        0..40 => (spot % 5, spot / 5),
        40..64 => (5 + (spot - 40) % 3, (spot - 40) / 3),
        _ => (8 + (spot - 64) % 2, (spot - 64) / 2),
    }
}
pub const MAX_PAGES: usize = 64;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Action {
    None,
    /// Held while the deck key is held. `mods` uses HID bits (Ctrl, Shift, Alt, Cmd/Win; left then right).
    Hotkey { mods: u8, keys: Vec<u8> },
    Text {
        text: String,
        /// Enter after it.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        enter: bool,
        /// Through the clipboard: at once, and with any character.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        paste: bool,
    },
    /// Calls an address without opening a browser.
    Web {
        url: String,
        /// Sent with POST. Empty: GET.
        #[serde(default)]
        body: String,
        #[serde(default)]
        post: bool,
    },
    /// A line for the command prompt. `show` keeps its window open.
    Command {
        command: String,
        #[serde(default)]
        show: bool,
    },
    /// Closes a program by its exe name, or the one in front if empty. `force` does not let it ask anything.
    CloseApp {
        app: String,
        #[serde(default)]
        force: bool,
    },
    /// The deck itself: "brighter", "dimmer", "set" (`level` in percent) or "sleep" until it is touched.
    Deck {
        op: String,
        #[serde(default)]
        level: u8,
    },
    /// The next function of a dial, see `Dial::more`.
    DialNext { dial: u8 },
    /// While held, keys with `needs_unlock` work. Only for keys.
    Unlock,
    /// HID consumer usage: 0xE9 volume up, 0xEA down, 0xE2 mute, 0xCD play/pause ...
    Media { usage: u16 },
    /// A program, file, folder or URL, opened the way the OS would open it.
    /// If it is a program that is already running, its window comes to the front, unless `again`.
    Open {
        target: String,
        #[serde(default)]
        again: bool,
    },
    /// See obs.rs for the operations. `name` is a scene or an audio source.
    Obs {
        op: String,
        #[serde(default)]
        name: String,
    },
    /// One program's volume, in percent points. `app` is an exe name, or empty for the program in
    /// front. A change of 0 toggles mute. Windows only: macOS has no per-app volume.
    AppVolume { app: String, change: i32 },
    /// Mouse wheel notches: positive is up, or right when `horizontal`. Windows only for now.
    Scroll {
        amount: i32,
        #[serde(default)]
        horizontal: bool,
    },
    /// "next", "prev", "back", "home", or a page id. Profiles: "profile-next", "profile-prev", or "=" and the name.
    Page {
        target: String,
        /// Empty: the deck it was pressed on. "all", or the id of another deck.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        deck: String,
    },
    Multi { steps: Vec<Step> },
    /// Mutes or unmutes the microphone for every program. Windows only for now.
    MicMute,
    /// Starts a countdown shown on the key; pressing again stops it. Only for keys.
    Timer { seconds: u32 },
    /// Work and breaks in turns, in minutes; every fourth break is the long one. A press starts or pauses.
    Focus { work: u32, rest: u32, long: u32 },
    /// Counts up. A press starts or stops.
    Stopwatch,
    /// Puts the key's own timer back to its start: for holding or pressing twice.
    Reset,
    /// Opens the link of the next meeting in the calendar.
    Join,
    /// Each press runs the next one, then starts over.
    Cycle { steps: Vec<Action> },
    /// Each press runs one of them by chance.
    Random { steps: Vec<Action> },
    /// "left", "right", "middle", "back" or "forward", where the pointer is. Windows only for now.
    Click {
        button: String,
        #[serde(default)]
        double: bool,
    },
    /// Plays a recording of the mouse, see mouse.rs. Another press stops it. Windows only for now.
    Mouse {
        /// The asset with the recording. Empty: there is none yet.
        id: String,
        /// How often. 0: until it is pressed again.
        times: u32,
        /// In percent.
        speed: u32,
        /// Only for showing.
        #[serde(default)]
        ms: u32,
        #[serde(default)]
        clicks: u32,
    },
    /// Something for the window in front. See `State::window` in engine.rs. Windows only for now.
    Window { op: String },
    /// Makes a device the default for sound, or for the microphone if `input`. An empty id means the
    /// next one. `name` is only for showing. Windows only.
    SoundDevice {
        id: String,
        #[serde(default)]
        name: String,
        #[serde(default)]
        input: bool,
    },
    /// An action of a plugin, see plugins.rs. Only as a key's normal action, or for a whole dial.
    Plugin {
        plugin: String,
        action: String,
        #[serde(default)]
        name: String,
        #[serde(default = "crate::plugins::empty_settings")]
        settings: serde_json::Value,
    },
    /// A MIDI message. `port` is empty for the deck's own one.
    Midi {
        #[serde(default)]
        port: String,
        /// "note", "control" or "program".
        kind: String,
        /// 1 to 16.
        channel: u8,
        number: u8,
        value: u8,
        /// "" (a note sounds while the key is held, a control is sent once), "hold" (a control goes back to 0),
        /// "toggle", "step" (a control moves by `step` and stays there) or "relative" (only says how far).
        #[serde(default, skip_serializing_if = "String::is_empty")]
        mode: String,
        #[serde(default)]
        step: i32,
    },
    /// An OSC message over the network (UDP), for lighting consoles and show control.
    Osc {
        /// Empty: this computer.
        #[serde(default)]
        host: String,
        port: u16,
        address: String,
        /// See `osc` in music.rs.
        #[serde(default)]
        args: String,
        /// Sent when the key goes up. Empty: nothing.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        release: String,
        /// Not 0: instead of `args`, a value from 0 to 1 that moves by this much.
        #[serde(default)]
        step: f32,
    },
    /// Plays a sound file; pressing again while it plays stops it. Volume in percent. Windows only for now.
    Sound {
        path: String,
        volume: u8,
        /// What another press does: "" stops it, "restart", "overlap", "loop" (repeats until pressed again),
        /// "hold" (plays while the key is held). "silence" stops all sounds.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        mode: String,
        /// Seconds.
        #[serde(default)]
        fade_in: f32,
        #[serde(default)]
        fade_out: f32,
        /// Output to play on; empty for the default one.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        device: String,
        #[serde(default, skip_serializing_if = "String::is_empty")]
        device_name: String,
    },
}

impl Action {
    /// May run while the computer is locked: it neither opens, types nor sends anything.
    pub fn harmless(&self) -> bool {
        match self {
            Action::None | Action::Media { .. } | Action::MicMute | Action::AppVolume { .. } | Action::SoundDevice { .. } | Action::Deck { .. } | Action::DialNext { .. } | Action::Unlock => true,
            Action::Page { .. } | Action::Timer { .. } | Action::Focus { .. } | Action::Stopwatch | Action::Reset | Action::Midi { .. } => true,
            Action::Multi { steps } => steps.iter().all(|s| s.action.harmless()),
            Action::Cycle { steps } | Action::Random { steps } => steps.iter().all(Action::harmless),
            _ => false,
        }
    }

    pub fn is_none(&self) -> bool {
        matches!(self, Action::None)
    }
}

impl Default for Action {
    fn default() -> Self {
        Action::None
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Step {
    pub action: Action,
    #[serde(default)]
    pub delay_ms: u32,
}

/// How a key looks. A key's own fields are its normal look; `Key::on` is its second one.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Look {
    pub bg: String,
    pub image: Option<String>,
    pub fit: String,
    pub padding: u32,
    pub title: String,
    pub title_color: String,
    pub title_size: u32,
    pub title_pos: String,
    /// Only the editor needs these two. The style is words: "light", "bold", "italic", "underline".
    #[serde(skip_serializing_if = "String::is_empty")]
    pub title_font: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub title_style: String,
    pub overlay: Option<String>,
    /// This key's part of the page's picture, see `Page::dress`.
    #[serde(skip)]
    pub back: Option<String>,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub icon: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub icon_color: String,
    /// Layers, effects and key frames from the icon editor. `image` is made from it, so only the editor needs it.
    #[serde(skip_serializing_if = "serde_json::Value::is_null")]
    pub design: serde_json::Value,
}

impl Default for Look {
    fn default() -> Self {
        Key::default().look()
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Key {
    pub bg: String,
    /// Asset id of the picture (PNG, JPEG, WebP, BMP or animated GIF).
    pub image: Option<String>,
    /// "contain" fits the whole picture, "cover" fills the key and crops.
    pub fit: String,
    /// Shrinks the picture to leave a border, in pixels.
    pub padding: u32,
    pub title: String,
    pub title_color: String,
    pub title_size: u32,
    /// "top", "middle" or "bottom".
    pub title_pos: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub title_font: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub title_style: String,
    #[serde(skip)]
    pub back: Option<String>,
    /// Asset id of the title, drawn by the editor window as a transparent PNG.
    pub overlay: Option<String>,
    /// The library icon `image` was drawn from, so the editor can draw it again in another color.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub icon: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub icon_color: String,
    /// Layers, effects and key frames from the icon editor. `image` is made from it, so only the editor needs it.
    #[serde(skip_serializing_if = "serde_json::Value::is_null")]
    pub design: serde_json::Value,
    /// The ready-made button it was made from, see presets.js.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub made_from: String,
    pub action: Action,
    /// The look while what the key controls is on: muted, recording, the current scene ...
    /// An action whose state nobody can know switches looks with every press.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub on: Option<Look>,
    /// Text the app keeps up to date: "time24", "time12", "date", "volume" or nothing.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub live: String,
    /// More about that: a place, an address, a program. See live.rs.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub live_opt: String,
    /// Runs instead of `action` when the key is held for a moment, or pressed twice quickly. Only the app
    /// knows these: without it the deck runs `action`.
    #[serde(skip_serializing_if = "Action::is_none")]
    pub hold: Action,
    #[serde(skip_serializing_if = "Action::is_none")]
    pub double: Action,
    #[serde(skip_serializing_if = "Action::is_none")]
    pub triple: Action,
    /// Seconds of a countdown on the key before `action` runs. 0: none. Instead of the gestures above.
    #[serde(skip_serializing_if = "is_zero")]
    pub wait: u32,
    /// The countdown goes on when the key is let go, and another press cancels it. Else it has to be held.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub wait_free: bool,
    /// Runs `action` again and again while the key is held.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub repeat: bool,
    /// The editor keeps this key the same on every page of the profile. Its state is shared too.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub pinned: bool,
    /// Works while the computer is locked, whatever `Config::locked` says.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub locked: bool,
    /// Does nothing, and looks dimmed, unless an unlock key (`Action::Unlock`) is held.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub needs_unlock: bool,
}

impl Default for Key {
    fn default() -> Self {
        Key {
            bg: "#000000".into(),
            image: None,
            fit: "contain".into(),
            padding: 0,
            title: String::new(),
            title_color: "#ffffff".into(),
            title_size: 30,
            title_pos: "bottom".into(),
            overlay: None,
            icon: String::new(),
            icon_color: String::new(),
            design: serde_json::Value::Null,
            made_from: String::new(),
            action: Action::None,
            on: None,
            live: String::new(),
            live_opt: String::new(),
            hold: Action::None,
            double: Action::None,
            triple: Action::None,
            wait: 0,
            wait_free: false,
            repeat: false,
            pinned: false,
            locked: false,
            needs_unlock: false,
            title_font: String::new(),
            title_style: String::new(),
            back: None,
        }
    }
}

impl Key {
    pub fn is_blank(&self) -> bool {
        self.image.is_none() && self.overlay.is_none() && self.bg.eq_ignore_ascii_case("#000000") && self.on.is_none() && self.back.is_none()
    }

    pub fn look(&self) -> Look {
        Look {
            bg: self.bg.clone(),
            image: self.image.clone(),
            fit: self.fit.clone(),
            padding: self.padding,
            title: self.title.clone(),
            title_color: self.title_color.clone(),
            title_size: self.title_size,
            title_pos: self.title_pos.clone(),
            title_font: self.title_font.clone(),
            title_style: self.title_style.clone(),
            back: self.back.clone(),
            overlay: self.overlay.clone(),
            icon: self.icon.clone(),
            icon_color: self.icon_color.clone(),
            design: self.design.clone(),
        }
    }

    /// The app draws changing text on this key, so its picture stands still.
    pub fn is_live(&self) -> bool {
        !self.live.is_empty() || matches!(self.action, Action::Timer { .. } | Action::Focus { .. } | Action::Stopwatch | Action::Plugin { .. })
    }

    fn assets(&self) -> impl Iterator<Item = &String> {
        [&self.image, &self.overlay].into_iter().chain(self.on.iter().flat_map(|o| [&o.image, &o.overlay])).flatten()
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
pub struct Dial {
    pub left: Action,
    pub right: Action,
    /// Pushing the dial, on decks whose dials have a switch.
    pub press: Action,
    /// If set, a plugin gets every turn and push, and the rest does nothing while the app runs.
    #[serde(skip_serializing_if = "Action::is_none")]
    pub plugin: Action,
    /// Turning it while it is pushed. If one is set, `press` runs on release, and only without a turn.
    #[serde(skip_serializing_if = "Action::is_none")]
    pub push_left: Action,
    #[serde(skip_serializing_if = "Action::is_none")]
    pub push_right: Action,
    /// Other functions of the same dial, which `Action::DialNext` switches to. They have no `more` themselves.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub more: Vec<Dial>,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub name: String,
}

/// What the user told us about one deck, by its serial number.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(default)]
pub struct Deck {
    /// Day the setup guide was finished with this deck; empty means never.
    pub tested: String,
    pub dial_buttons: bool,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub name: String,
    /// Bit per dial: flip its direction. None: as in `Config::dial_invert`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub invert: Option<u8>,
    /// The profile this deck starts with and stays in. None: all pages, as with a single deck.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub profile: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Page {
    pub id: String,
    pub name: String,
    pub keys: Vec<Key>,
    pub dials: Vec<Dial>,
    /// Exe names: the deck switches to this page while one of them is in front.
    pub apps: Vec<String>,
    /// Pages with the same name here belong together: next and previous stay among them.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub profile: String,
    /// For a folder, the id of the page it was made on.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub parent: String,
    /// One picture behind all keys: the original, and the part for each key.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub picture: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub parts: Vec<String>,
    /// What the editor made that picture from: colors, a picture, a watermark.
    #[serde(skip_serializing_if = "serde_json::Value::is_null")]
    pub design: serde_json::Value,
}

/// A button the user keeps to use again.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Button {
    pub name: String,
    pub key: Key,
}

fn is_zero(n: &u32) -> bool {
    *n == 0
}

/// The pictures a design uses.
fn design_images(d: &serde_json::Value) -> impl Iterator<Item = String> + '_ {
    let layers = d["layers"].as_array().into_iter().flatten().map(|l| &l["image"]);
    layers.chain([&d["image"], &d["mark"]["image"]]).filter_map(|v| v.as_str()).filter(|s| !s.is_empty()).map(str::to_string)
}

impl Page {
    /// Gives each key its part of the page's picture.
    pub fn dress(&mut self) {
        for (k, part) in self.keys.iter_mut().zip(&self.parts).filter(|(_, p)| !p.is_empty()) {
            k.back = Some(part.clone());
            if let Some(on) = &mut k.on {
                on.back = Some(part.clone());
            }
        }
    }

    /// Every action on the page, also those inside others.
    pub fn each_action(&mut self, f: &mut impl FnMut(&mut Action)) {
        fn deep(a: &mut Action, f: &mut impl FnMut(&mut Action)) {
            f(a);
            match a {
                Action::Multi { steps } => steps.iter_mut().for_each(|s| deep(&mut s.action, f)),
                Action::Cycle { steps } | Action::Random { steps } => steps.iter_mut().for_each(|s| deep(s, f)),
                _ => {}
            }
        }
        fn dial(d: &mut Dial, f: &mut impl FnMut(&mut Action)) {
            for a in [&mut d.left, &mut d.right, &mut d.press, &mut d.push_left, &mut d.push_right] {
                deep(a, f);
            }
            d.more.iter_mut().for_each(|d| dial(d, f));
        }
        for k in &mut self.keys {
            for a in [&mut k.action, &mut k.hold, &mut k.double, &mut k.triple] {
                deep(a, f);
            }
        }
        self.dials.iter_mut().for_each(|d| dial(d, f));
    }
}

impl Default for Page {
    fn default() -> Self {
        Page {
            id: new_id(),
            name: "Page".into(),
            keys: vec![Key::default(); KEYS],
            dials: vec![volume_dial(), Dial::default()],
            apps: Vec::new(),
            profile: String::new(),
            parent: String::new(),
            picture: String::new(),
            parts: Vec::new(),
            design: serde_json::Value::Null,
        }
    }
}

pub fn volume_dial() -> Dial {
    Dial { left: Action::Media { usage: 0xEA }, right: Action::Media { usage: 0xE9 }, press: Action::Media { usage: 0xE2 }, ..Default::default() }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Config {
    pub version: u32,
    pub pages: Vec<Page>,
    pub brightness: u8,
    /// Bit per dial: flip its direction.
    pub dial_invert: u8,
    /// The deck draws a frame around a key while it is held.
    pub highlight: bool,
    /// V4 with the key buzz: 0 off, 1 light, 2 strong.
    pub buzz: u8,
    /// V4 with the light sensor: brightness follows the room.
    pub auto_light: bool,
    /// Closing the window quits the app, instead of leaving it in the tray.
    pub close_quits: bool,
    /// Minutes without using the computer or the deck, 0 = never.
    pub dim_after: u32,
    pub off_after: u32,
    /// Minutes until the deck shows `rest_page`, like a screen saver.
    pub rest_after: u32,
    pub rest_page: String,
    /// Black keys take the color of the album that is playing.
    pub album_colors: bool,
    /// Pages to make new ones from.
    pub templates: Vec<Page>,
    /// Keys to make new ones from.
    pub buttons: Vec<Button>,
    /// The secret ICS address of a calendar. Never exported.
    pub calendar: String,
    pub obs: Obs,
    /// What keys and dials do while the computer is locked: "" only what `harmless` allows, "all" or "none".
    pub locked: String,
    /// Language of the app. Empty: that of the computer.
    pub language: String,
    pub decks: std::collections::BTreeMap<String, Deck>,
}

/// OBS Studio's WebSocket server on this computer.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Obs {
    pub port: u16,
    pub password: String,
}

impl Default for Obs {
    fn default() -> Self {
        Obs { port: 4455, password: String::new() }
    }
}

impl Default for Config {
    fn default() -> Self {
        let mut home = Page::default();
        home.name = "Home".into();
        Config { version: 1, pages: vec![home], brightness: 255, dial_invert: 0, highlight: true, buzz: 1, auto_light: true, close_quits: false, dim_after: 0, off_after: 0, rest_after: 0, rest_page: String::new(), album_colors: false, templates: Vec::new(), buttons: Vec::new(), calendar: String::new(), obs: Obs::default(), locked: String::new(), language: String::new(), decks: Default::default() }
    }
}

impl Config {
    /// Repairs anything a hand-edited or older file could get wrong.
    pub fn normalize(&mut self) {
        if self.pages.is_empty() {
            *self = Config::default();
        }
        self.pages.truncate(MAX_PAGES);
        for p in self.pages.iter_mut().chain(&mut self.templates) {
            p.keys.resize(p.keys.len().clamp(KEYS, MAX_KEYS), Key::default()); // none is lost if a smaller deck is used for a while
            p.dials.resize(p.dials.len().clamp(DIALS, MAX_DIALS), Dial::default());
            if p.id.is_empty() {
                p.id = new_id();
            }
        }
    }

    /// This page and every folder in it.
    pub fn with_folders(&self, i: usize) -> Vec<Page> {
        let mut out = vec![self.pages[i].clone()];
        let mut at = 0;
        while at < out.len() {
            let more: Vec<Page> = self.pages.iter().filter(|p| p.parent == out[at].id && !out.iter().any(|o| o.id == p.id)).cloned().collect();
            out.extend(more);
            at += 1;
        }
        out
    }

    /// Where "next", "prev" and "home" lead: they stay in the profile, and inside a folder.
    pub fn neighbor(&self, from: usize, target: &str) -> usize {
        let me = &self.pages[from];
        let parent = if target == "home" { "" } else { me.parent.as_str() };
        let group: Vec<usize> = (0..self.pages.len()).filter(|i| self.pages[*i].profile == me.profile && self.pages[*i].parent == parent).collect();
        let at = group.iter().position(|i| *i == from).unwrap_or(0);
        let n = group.len();
        match target {
            _ if n == 0 => 0,
            "next" => group[(at + 1) % n],
            "prev" => group[(at + n - 1) % n],
            _ => group[0],
        }
    }

    /// The first page of a profile: "profile-next", "profile-prev", or "=" and its name.
    pub fn profile_page(&self, from: usize, target: &str) -> Option<usize> {
        let mut names: Vec<&str> = Vec::new();
        for p in &self.pages {
            if !names.contains(&p.profile.as_str()) {
                names.push(&p.profile);
            }
        }
        let at = names.iter().position(|n| *n == self.pages[from].profile)?;
        let name = match target {
            "profile-next" => names[(at + 1) % names.len()],
            "profile-prev" => names[(at + names.len() - 1) % names.len()],
            t => t.strip_prefix('=')?,
        };
        self.pages.iter().position(|p| p.profile == name && p.parent.is_empty()).or_else(|| self.pages.iter().position(|p| p.profile == name))
    }

    pub fn page_index(&self, id: &str) -> Option<usize> {
        self.pages.iter().position(|p| p.id == id)
    }
}

/// A file with pages and the pictures they use, to keep as a backup or share. It holds no passwords.
#[derive(Serialize, Deserialize)]
pub struct Bundle {
    pub format: String,
    pub version: u32,
    pub pages: Vec<Page>,
    /// The names of buttons, which are the keys of the only page then.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub names: Vec<String>,
    /// asset id -> base64
    pub assets: std::collections::BTreeMap<String, String>,
}

/// Sounds that can be played.
pub const SOUNDS: [&str; 4] = ["mp3", "wav", "wma", "m4a"];
/// Before the asset id of a sound inside a file.
const IN_FILE: &str = "in-file:";

pub const BUNDLE_FORMAT: &str = "macdeck-pages";
pub const BUTTONS_FORMAT: &str = "macdeck-buttons";
const PICTURES: [&str; 7] = ["png", "apng", "jpg", "jpeg", "gif", "webp", "bmp"];
const MAX_FILE: u64 = 300_000_000;
pub const MAX_BUTTONS: usize = 1000;

/// What somebody should know about a file before it is imported.
#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Contents {
    pub buttons: bool,
    pub count: usize,
    pub names: Vec<String>,
    /// What its keys can do to this computer, as (kind, detail). Each one once.
    pub can: Vec<(String, String)>,
}

impl Bundle {
    pub fn read(file: &Path) -> Result<Bundle, String> {
        if std::fs::metadata(file).map_err(|e| e.to_string())?.len() > MAX_FILE {
            return Err("that file is too large".into());
        }
        let b: Bundle = serde_json::from_slice(&std::fs::read(file).map_err(|e| e.to_string())?).map_err(|_| "this is not a Mac Deck file")?;
        let fine = match b.format.as_str() {
            BUNDLE_FORMAT => !b.pages.is_empty(),
            BUTTONS_FORMAT => b.pages.len() == 1 && !b.names.is_empty() && b.names.len() == b.pages[0].keys.len() && b.names.len() <= MAX_BUTTONS,
            _ => false,
        };
        if fine && b.version == 1 { Ok(b) } else { Err("this is not a Mac Deck file".into()) }
    }

    pub fn of_buttons(list: &[Button], paths: &Paths) -> std::io::Result<Bundle> {
        let keys = list.iter().map(|b| b.key.clone()).collect();
        let mut b = Bundle::of(&[Page { name: "Buttons".into(), keys, dials: vec![], ..Default::default() }], paths)?;
        b.format = BUTTONS_FORMAT.into();
        b.names = list.iter().map(|b| b.name.clone()).collect();
        Ok(b)
    }

    /// The buttons, with names that are not in use yet.
    pub fn unpack_buttons(mut self, paths: &Paths, have: &[Button]) -> Result<Vec<Button>, String> {
        let names = std::mem::take(&mut self.names);
        let keys = self.unpack(paths)?.remove(0).keys;
        let mut used: Vec<String> = have.iter().map(|b| b.name.clone()).collect();
        Ok(names
            .iter()
            .zip(keys)
            .map(|(n, mut key)| {
                // allowing that is up to the owner of this computer
                key.locked = false;
                key.pinned = false;
                let n = short(n, 40);
                let n = if n.is_empty() { "Button".to_string() } else { n };
                let name = (1..).map(|i| if i == 1 { n.clone() } else { format!("{n} ({i})") }).find(|x| !used.contains(x)).unwrap();
                used.push(name.clone());
                Button { name, key }
            })
            .collect())
    }

    pub fn contents(&self) -> Contents {
        let buttons = self.format == BUTTONS_FORMAT;
        let mut c = Contents { buttons, count: if buttons { self.names.len() } else { self.pages.len() }, ..Default::default() };
        c.names = if buttons { self.names.iter().map(|n| short(n, 40)).collect() } else { self.pages.iter().map(|p| short(&p.name, 40)).collect() };
        let mut add = |kind: &str, what: &str| {
            let x = (kind.to_string(), short(what, 300));
            if !c.can.contains(&x) {
                c.can.push(x);
            }
        };
        for p in &self.pages {
            p.clone().each_action(&mut |a| match a {
                Action::Command { command, .. } => add("command", command),
                Action::Open { target, .. } => add("open", target),
                Action::Web { url, .. } => add("web", url),
                Action::Osc { host, address, .. } => add("osc", &format!("{host} {address}")),
                Action::Text { text, .. } => add("text", text),
                Action::CloseApp { app, .. } => add("close", app),
                Action::Mouse { id, .. } if !id.is_empty() => add("mouse", ""),
                Action::Sound { path, .. } if !path.trim().is_empty() && !path.starts_with(IN_FILE) => add("sound", path),
                Action::Plugin { name, plugin, .. } => add("plugin", if name.is_empty() { plugin } else { name }),
                Action::Window { op } if matches!(op.as_str(), "shutdown" | "restart" | "sleep") => add("power", op),
                Action::Hotkey { mods, keys } if !keys.is_empty() && *mods & 0x88 != 0 => add("keys", ""),
                _ => {}
            });
            for k in p.keys.iter().filter(|k| k.live == "value" && !k.live_opt.trim().is_empty()) {
                add("reads", k.live_opt.rsplit('\n').next().unwrap_or(""));
            }
        }
        // the most powerful first
        let order = ["command", "open", "plugin", "close", "power", "mouse", "text", "keys", "web", "osc", "sound", "reads"];
        c.can.sort_by_key(|x| order.iter().position(|o| *o == x.0));
        c
    }

    pub fn of(pages: &[Page], paths: &Paths) -> std::io::Result<Bundle> {
        use base64::Engine as _;
        let mut b = Bundle { format: BUNDLE_FORMAT.into(), version: 1, pages: pages.to_vec(), names: vec![], assets: Default::default() };
        // sounds travel along, up to 20 MB each
        for p in &mut b.pages {
            p.each_action(&mut |a| {
                if let Action::Mouse { id, .. } = a {
                    if let Ok(bytes) = std::fs::read(paths.asset(id)) {
                        b.assets.insert(id.clone(), base64::engine::general_purpose::STANDARD.encode(bytes));
                    }
                }
                let Action::Sound { path, .. } = a else { return };
                // reading from another computer would sign in there
                if path.trim().starts_with(['\\', '/']) && path.trim()[1..].starts_with(['\\', '/']) {
                    return;
                }
                let file = Path::new(path.trim());
                let ext = file.extension().unwrap_or_default().to_string_lossy().to_ascii_lowercase();
                if SOUNDS.contains(&ext.as_str()) && std::fs::metadata(file).is_ok_and(|m| m.len() <= 20_000_000) {
                    if let Ok(bytes) = std::fs::read(file) {
                        use sha2::{Digest, Sha256};
                        let id = format!("{}.{ext}", &format!("{:x}", Sha256::digest(&bytes))[..20]);
                        *path = format!("{IN_FILE}{id}");
                        b.assets.entry(id).or_insert_with(|| base64::engine::general_purpose::STANDARD.encode(bytes));
                    }
                }
            });
        }
        let more = pages.iter().flat_map(|p| p.parts.iter().filter(|a| !a.is_empty()).chain((!p.picture.is_empty()).then_some(&p.picture)));
        for id in pages.iter().flat_map(|p| &p.keys).flat_map(Key::assets).chain(more) {
            if !b.assets.contains_key(id) {
                b.assets.insert(id.clone(), base64::engine::general_purpose::STANDARD.encode(std::fs::read(paths.asset(id))?));
            }
        }
        // only for changing a design again: one that is gone does not stop the export
        let designs = pages.iter().flat_map(|p| p.keys.iter().flat_map(|k| [Some(&k.design), k.on.as_ref().map(|o| &o.design)]).flatten().chain([&p.design]));
        for id in designs.flat_map(design_images) {
            if let (false, Ok(bytes)) = (b.assets.contains_key(&id), std::fs::read(paths.asset(&id))) {
                b.assets.insert(id, base64::engine::general_purpose::STANDARD.encode(bytes));
            }
        }
        Ok(b)
    }

    /// Stores the pictures and returns the pages under new ids, so importing never replaces anything.
    pub fn unpack(mut self, paths: &Paths) -> Result<Vec<Page>, String> {
        use base64::Engine as _;
        if self.format != BUNDLE_FORMAT && self.format != BUTTONS_FORMAT || self.version != 1 || self.pages.is_empty() {
            return Err("this is not a Mac Deck pages file".into());
        }
        for (id, data) in &self.assets {
            let plain = id.len() < 64 && id.split_once('.').is_some_and(|(a, b)| [a, b].iter().all(|s| !s.is_empty() && s.bytes().all(|c| c.is_ascii_alphanumeric())));
            if !plain {
                return Err("the file has a picture with a bad name".into());
            }
            let ext = id.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
            let recording = ext == "mouse";
            if !recording && !PICTURES.contains(&ext.as_str()) && !SOUNDS.contains(&ext.as_str()) {
                return Err("the file holds something that is not a picture or sound".into());
            }
            // what is here already stays as it is
            if paths.asset(id).exists() {
                continue;
            }
            let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
            if recording {
                crate::mouse::Recording::read(&bytes)?;
            }
            std::fs::write(paths.asset(id), bytes).map_err(|e| e.to_string())?;
        }
        let ids: Vec<(String, String)> = self.pages.iter().map(|p| (p.id.clone(), new_id())).collect();
        for (p, (_, id)) in self.pages.iter_mut().zip(&ids) {
            p.parent = ids.iter().find(|(o, _)| *o == p.parent).map(|(_, n)| n.clone()).unwrap_or_default();
            p.id = id.clone();
            p.each_action(&mut |a| match a {
                Action::Page { target, .. } => {
                    if let Some((_, n)) = ids.iter().find(|(o, _)| o == target) {
                        *target = n.clone();
                    }
                }
                Action::Sound { path, .. } => {
                    if let Some(id) = path.strip_prefix(IN_FILE) {
                        *path = paths.asset(id).to_string_lossy().into_owned();
                    }
                }
                _ => {}
            });
        }
        Ok(self.pages)
    }
}

/// Text from a file of somebody else: on one line, without characters that hide or turn around what it says.
fn short(s: &str, max: usize) -> String {
    let hidden = |c: char| matches!(c as u32, 0x200B..=0x200F | 0x202A..=0x202E | 0x2060..=0x2069 | 0xFEFF);
    let one: String = s.chars().filter(|c| !hidden(*c)).map(|c| if c.is_control() { ' ' } else { c }).collect();
    let one = one.trim();
    if one.chars().count() > max { one.chars().take(max - 1).chain(['…']).collect() } else { one.to_string() }
}

pub fn new_id() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    use std::sync::atomic::{AtomicU32, Ordering};
    static N: AtomicU32 = AtomicU32::new(0);
    let t = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_micros()).unwrap_or(0);
    format!("{:x}{:x}", t, N.fetch_add(1, Ordering::Relaxed))
}

pub struct Paths {
    /// Decks that may connect without a cable, see wifi.rs.
    pub wifi: PathBuf,
    pub plugins: PathBuf,
    pub config: PathBuf,
    pub assets: PathBuf,
    pub backups: PathBuf,
}

impl Paths {
    pub fn new(dir: &Path) -> Paths {
        let assets = dir.join("assets");
        let _ = std::fs::create_dir_all(&assets);
        let backups = dir.join("backups");
        let _ = std::fs::create_dir_all(&backups);
        // it holds keys and passwords: not for others who use this computer. On Windows the folder already is private
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700));
        }
        Paths { config: dir.join("config.json"), wifi: dir.join("wifi.json"), plugins: dir.join("plugins"), assets, backups }
    }

    pub fn asset(&self, id: &str) -> PathBuf {
        // ids are "<hash>.<ext>": never let one walk out of the folder
        self.assets.join(Path::new(id).file_name().unwrap_or_default())
    }
}

pub fn load(paths: &Paths) -> Config {
    let mut c = match std::fs::read_to_string(&paths.config) {
        Ok(s) => serde_json::from_str::<Config>(&s).unwrap_or_else(|_| {
            // unreadable: keep a copy, because the next save overwrites it
            let _ = std::fs::copy(&paths.config, paths.config.with_extension("json.bad"));
            Config::default()
        }),
        Err(_) => {
            let c = Config::default();
            let _ = save(paths, &c); // page ids must stay the same from the first start on
            c
        }
    };
    c.normalize();
    c
}

const KEEP_BACKUPS: usize = 20;

/// Copies the saved setup as it is now to `backups/<name>.json`. Pictures are never deleted, so this is enough.
pub fn backup(paths: &Paths, name: &str) {
    let _ = std::fs::copy(&paths.config, paths.backups.join(format!("{name}.json")));
    for old in backups(paths).iter().skip(KEEP_BACKUPS) {
        let _ = std::fs::remove_file(paths.backups.join(format!("{old}.json")));
    }
}

/// Names, newest first: they start with the date.
pub fn backups(paths: &Paths) -> Vec<String> {
    let mut v: Vec<String> = std::fs::read_dir(&paths.backups)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.file_name().to_str()?.strip_suffix(".json").map(str::to_string))
        .collect();
    v.sort_by(|a, b| b.cmp(a));
    v
}

pub fn backup_pages(paths: &Paths, name: &str) -> Result<Vec<Page>, String> {
    if !backups(paths).iter().any(|b| b == name) {
        return Err("that backup is gone".into());
    }
    let text = std::fs::read_to_string(paths.backups.join(format!("{name}.json"))).map_err(|e| e.to_string())?;
    let mut c: Config = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    c.normalize();
    Ok(c.pages)
}

pub fn save(paths: &Paths, c: &Config) -> std::io::Result<()> {
    // once a day, before the first change
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    if !paths.backups.join(format!("{today}.json")).exists() {
        backup(paths, &today);
    }
    let tmp = paths.config.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(c)?)?;
    std::fs::rename(tmp, &paths.config) // atomic: a crash never leaves a half-written config
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spots_fit_every_deck() {
        for g in (1..=12).flat_map(|cols| (1..=12).map(move |rows| Grid { cols, rows, dials: 0 })).filter(Grid::possible) {
            let (cols, rows) = (g.cols, g.rows);
            assert!(rows <= 8 && g.keys() <= 64);
            let mut all: Vec<u8> = (0..g.keys()).map(|n| g.spot(n)).collect();
            assert!((0..g.keys()).all(|n| g.key(g.spot(n)) == Some(n) && cell(g.spot(n)) == (n % cols, n / cols)));
            all.sort();
            all.dedup();
            assert_eq!(all.len(), g.keys() as usize);
            assert!(all.iter().all(|s| *s < MAX_KEYS as u8));
        }
        assert!(Grid { cols: 10, rows: 6, dials: 2 }.possible() && Grid { cols: 8, rows: 8, dials: 4 }.possible());
        assert!(!Grid { cols: 10, rows: 7, dials: 0 }.possible() && !Grid { cols: 5, rows: 3, dials: 5 }.possible());
        let (small, big) = (Grid::default(), Grid { cols: 5, rows: 5, dials: 2 });
        assert!((0..15).all(|n| small.spot(n) == n) && (0..25).all(|n| big.spot(n) == n));
        assert_eq!((small.key(15), small.key(40)), (None, None));
    }

    #[test]
    fn pages_stay_in_profile_and_folder() {
        let page = |id: &str, profile: &str, parent: &str| Page { id: id.into(), profile: profile.into(), parent: parent.into(), ..Default::default() };
        let c = Config { pages: vec![page("a", "", ""), page("f", "", "a"), page("x", "Game", ""), page("b", "", ""), page("g", "", "f"), page("y", "Game", "")], ..Default::default() };
        assert_eq!([c.neighbor(0, "next"), c.neighbor(3, "next"), c.neighbor(0, "prev")], [3, 0, 3]);
        assert_eq!([c.neighbor(1, "next"), c.neighbor(4, "home"), c.neighbor(5, "home")], [1, 0, 2]);
        assert_eq!([c.profile_page(1, "profile-next"), c.profile_page(5, "profile-next"), c.profile_page(0, "profile-prev"), c.profile_page(0, "=Game"), c.profile_page(5, "="), c.profile_page(0, "=No")], [Some(2), Some(0), Some(2), Some(2), Some(0), None]);
        assert_eq!(c.with_folders(0).iter().map(|p| p.id.as_str()).collect::<String>(), "afg");
    }

    #[test]
    fn buttons_travel_and_say_what_they_do() {
        let dir = std::env::temp_dir().join(format!("macdeck-buttons-{}", std::process::id()));
        let (from, to) = (Paths::new(&dir.join("a")), Paths::new(&dir.join("b")));
        std::fs::write(from.asset("ab12.png"), b"picture").unwrap();
        std::fs::write(to.asset("ab12.png"), b"other").unwrap();
        let run = Action::Command { command: "del \u{202E}x\ny".into(), show: false };
        let key = Key { image: Some("ab12.png".into()), locked: true, action: Action::Multi { steps: vec![Step { action: run, delay_ms: 0 }] }, live: "value".into(), live_opt: "data.0\na.example".into(), ..Default::default() };
        let list = vec![Button { name: "One".into(), key }, Button { name: "Two".into(), key: Key::default() }];
        let file = dir.join("x.macbuttons");
        std::fs::write(&file, serde_json::to_vec(&Bundle::of_buttons(&list, &from).unwrap()).unwrap()).unwrap();
        let b = Bundle::read(&file).unwrap();
        let c = b.contents();
        assert_eq!((c.buttons, c.count, c.can), (true, 2, vec![("command".into(), "del x y".into()), ("reads".into(), "a.example".into())]));
        let got = b.unpack_buttons(&to, &list[..1]).unwrap();
        assert_eq!(got.iter().map(|b| b.name.as_str()).collect::<Vec<_>>(), ["One (2)", "Two"]);
        assert!(!got[0].key.locked && got[0].key.action == list[0].key.action);
        assert_eq!(std::fs::read(to.asset("ab12.png")).unwrap(), b"other");
        // nothing else than pictures and sounds
        let mut bad = Bundle::read(&file).unwrap();
        bad.assets.insert("ab.exe".into(), String::new());
        assert!(bad.unpack(&to).is_err());
        std::fs::write(&file, b"{}").unwrap();
        assert!(Bundle::read(&file).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn locked_computers_are_left_alone() {
        let step = |action| Step { action, delay_ms: 0 };
        let run = Action::Command { command: "x".into(), show: false };
        assert!(Action::MicMute.harmless() && Action::Multi { steps: vec![step(Action::MicMute)] }.harmless());
        assert!(!Action::Multi { steps: vec![step(Action::MicMute), step(run.clone())] }.harmless() && !Action::Cycle { steps: vec![run] }.harmless());
        assert!(!Action::Hotkey { mods: 0, keys: vec![4] }.harmless());
    }

    #[test]
    fn backs_up_once_a_day_and_keeps_twenty() {
        let dir = std::env::temp_dir().join(format!("macdeck-backup-{}", std::process::id()));
        let paths = Paths::new(&dir);
        let mut c = load(&paths);
        assert!(backups(&paths).is_empty());
        c.pages[0].name = "First".into();
        save(&paths, &c).unwrap();
        c.pages[0].name = "Second".into();
        save(&paths, &c).unwrap();
        let b = backups(&paths);
        assert_eq!((b.len(), backup_pages(&paths, &b[0]).unwrap()[0].name.as_str()), (1, "Home"));
        for i in 0..30 {
            backup(&paths, &format!("2020-01-{i:02}"));
        }
        assert_eq!((backups(&paths).len(), backups(&paths)[0].clone()), (KEEP_BACKUPS, b[0].clone()));
        assert!(backup_pages(&paths, "../config").is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn pages_survive_export_and_import() {
        let dir = std::env::temp_dir().join(format!("macdeck-bundle-{}", std::process::id()));
        let (from, to) = (Paths::new(&dir.join("a")), Paths::new(&dir.join("b")));
        std::fs::write(from.asset("ab12.gif"), b"picture").unwrap();
        let mut p = vec![Page::default(), Page::default()];
        p[0].keys[0].image = Some("ab12.gif".into());
        p[0].keys[2].on = Some(Look { image: Some("cd34.gif".into()), ..Default::default() });
        std::fs::write(from.asset("cd34.gif"), b"second").unwrap();
        std::fs::write(from.asset("ef56.png"), b"layer").unwrap();
        p[0].keys[0].design = serde_json::json!({ "layers": [{ "kind": "icon", "icon": "star" }, { "kind": "image", "image": "ef56.png" }, { "kind": "image", "image": "gone.png" }] });
        p[0].design = serde_json::json!({ "color": "#000000", "image": "", "mark": { "kind": "", "image": "ef56.png" } });
        p[0].keys[1].action = Action::Multi { steps: vec![Step { action: Action::Page { target: p[1].id.clone(), deck: String::new() }, delay_ms: 0 }] };
        let file = serde_json::to_vec(&Bundle::of(&p, &from).unwrap()).unwrap();
        let got = serde_json::from_slice::<Bundle>(&file).unwrap().unpack(&to).unwrap();
        assert_ne!(got[1].id, p[1].id);
        assert_eq!(got[0].keys[1].action, Action::Multi { steps: vec![Step { action: Action::Page { target: got[1].id.clone(), deck: String::new() }, delay_ms: 0 }] });
        assert_eq!(std::fs::read(to.asset("ab12.gif")).unwrap(), b"picture");
        assert_eq!(std::fs::read(to.asset("cd34.gif")).unwrap(), b"second");
        assert_eq!(std::fs::read(to.asset("ef56.png")).unwrap(), b"layer");
        let mut bad = Bundle::of(&p, &from).unwrap();
        bad.assets.insert("../x.png".into(), String::new());
        assert!(bad.unpack(&to).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

#[cfg(test)]
mod sound_tests {
    use super::*;

    #[test]
    fn sounds_and_dial_functions_travel() {
        let dir = std::env::temp_dir().join(format!("macdeck-sound-{}", std::process::id()));
        let (from, to) = (Paths::new(&dir.join("a")), Paths::new(&dir.join("b")));
        let file = dir.join("boo.MP3");
        std::fs::write(&file, b"sound").unwrap();
        std::fs::write(from.asset("aa.png"), b"whole").unwrap();
        let mut p = vec![Page { picture: "aa.png".into(), ..Default::default() }];
        let sound = Action::Sound { path: file.to_string_lossy().into(), volume: 50, mode: "loop".into(), fade_in: 0.0, fade_out: 0.0, device: String::new(), device_name: String::new() };
        p[0].keys[0].action = Action::Multi { steps: vec![Step { action: sound, delay_ms: 0 }] };
        let target = p[0].id.clone();
        p[0].dials[0].more = vec![Dial { press: Action::Page { target, deck: String::new() }, ..Default::default() }];
        let data = serde_json::to_vec(&Bundle::of(&p, &from).unwrap()).unwrap();
        let got = serde_json::from_slice::<Bundle>(&data).unwrap().unpack(&to).unwrap();
        let Action::Multi { steps } = &got[0].keys[0].action else { panic!() };
        let Action::Sound { path, .. } = &steps[0].action else { panic!() };
        assert_eq!(std::fs::read(path).unwrap(), b"sound");
        assert_eq!(got[0].dials[0].more[0].press, Action::Page { target: got[0].id.clone(), deck: String::new() });
        assert!(to.asset("aa.png").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
