# Mac Deck app

Tray program plus editor for the deck. Tauri 2: Rust in `src-tauri/src`, plain HTML/CSS/JS in `src` (no build step).

| File | What it does |
|---|---|
| `device.rs` | The link: framing, ACKs, finding the port |
| `wifi.rs` | The encrypted Wi-Fi link and finding decks on the network |
| `update.rs` | Putting new firmware on the deck safely |
| `engine.rs` | The one thread that syncs the deck and runs actions |
| `render.rs` | Turns pictures and GIFs into the deck's format |
| `system.rs` | What differs per computer: programs, windows, sound, media, with one version each for Windows and macOS |
| `live.rs` | What keys can show: load, network, ping, sound level, loudness, weather, meetings |
| `music.rs` | MIDI messages and ports, and OSC |
| `lang.rs` | The texts outside the window, in the chosen language |
| `config.rs` | The saved setup (`%APPDATA%\com.macdeck.app\config.json`, pictures in `assets`) |

Build the installer: `npm install`, then `npx tauri build`. It lands in `src-tauri/target/release/bundle/nsis`.

Test without hardware: run `python tools/sim_deck.py 7788`, set `MACDECK_SIM=127.0.0.1:7788`, then
`cargo run --features sim` in `src-tauri`.

Limits: the deck's 8 MB holds about 400 full key pictures (20 KB each; each GIF frame adds the area that
changed). Plain black keys use nothing. The macOS app is built and tested by GitHub Actions only.

## Keys and their looks

- A key can have a second look (`Key.on`), stored on the deck next to the first one. `engine.rs` decides which one shows
  (`known_state`): Windows reports volume and mute changes, OBS reports its own, and per-app mute is looked up every 2 s while
  such a key is on the screen. Anything else switches with each press.
- Live text (clock, date, volume, countdown) is drawn by the app (`render::draw_text`) and sent only when it changes.
  `demo/make_live.py` makes an example page.
- `live::Hub` measures only what is on a screen right now and stops when the key goes away. Loudness follows ITU-R BS.1770. Programs
  are listened to with all channels of the output, because Windows lowers surround sound when it makes stereo of it.
- What is behind a page (colors, picture, watermark) is drawn by `src/background.js` and cut into a part for each key by `render::split`,
  using the deck's own layout so it runs on behind the frame. `Page::dress` hands each key its part. A key with its own background color hides it.
- A pinned key is a copy on every page of the profile. The editor keeps the copies equal (`syncPinned`); the engine shares
  their state (`State::at`).

## Actions

- `Key.hold`, `Key.double`, `Key.triple` and `Key.repeat` are decided in `engine.rs` (`Gesture`, `due`). Keys without them still act
  the moment they go down. `Cycle` and `Random` hold other actions.
- `Key.wait` is the countdown before a key runs (`Wait` in engine.rs). The deck cannot do it alone, so such a key is not stored
  among the actions it runs without the app.
- `Key.needs_unlock` keys do nothing unless a key with `Action::Unlock` is held. The deck knows both (actions 8 and 9), so it
  dims those keys and blocks them without the app too.
- `Web` runs through the system's curl, slow actions through `aside`. `Text` can be pasted: the clipboard is borrowed and given back.
- Sounds play through Windows' MediaPlayer, which gives looping, fades and a chosen output.
- `mouse.rs` records and replays the mouse (Windows). A recording is an asset with the ending `.mouse`. A `sim` build neither
  listens to the mouse nor moves it; `cargo test mouse_really_moves -- --ignored` does, so run it only where nobody is working.
- A `Page` target of `profile-next`, `profile-prev` or `=` and a name opens the first page of that profile.
- `Config.locked` and `Key.locked` decide what runs while the computer is locked (`Engine::may`, `Action::harmless`). Set
  `MACDECK_SIM_LOCKED` to the path of a file to pretend, in a `sim` build: it counts as locked while that file exists.
- MIDI without a port is action 4 of the deck, so it also works while the app is closed. Notes and controls that a program
  sends back arrive as MIDI_IN and light the key up. OSC is UDP (`music.rs`).
- The frame around a held key is drawn by the firmware.

## The deck alone

Every page's actions are stored on the deck (`PAGE_ACTIONS`), so pages, profiles, timers, stopwatches and dial functions work
with no app, on a cable or a power supply. Keys that need the computer, like weather, show that they have no data.

## Updates

The app carries the deck's firmware (`src-tauri/firmware`, filled by the firmware's build script). The deck updates itself
(`by_deck` in `update.rs`, `Update.cpp` in the firmware): it checks the whole file, keeps a copy of what it runs now, and
starts the new version on trial. The old version is already scheduled to come back at the next restart; the trial cancels
that after 15 seconds of working with the app. A crash, a freeze, a power cut, or three minutes without the app brings the
old version back. If nothing starts at all, pressing the controller's button twice quickly opens its built-in updater, and
the app offers "Repair the deck" (`by_drive`).

## Wi-Fi and several decks

- Wi-Fi is set up over the cable in Deck settings. The app keeps a random key per deck in `wifi.json` and never stores
  the Wi-Fi password. Without the cable the deck is not a USB keyboard for this computer, so the app types hotkeys, text
  and media keys itself (`type_keys`, Windows only). Programs running as administrator, and some games, ignore keys
  typed by an app; with the cable they work. The V3 firmware needs the Arduino library WiFiNINA.
- `State` holds one `Deck` per deck. `State::d` is the one being worked on and `with_deck` swaps another in, so actions need not know
  about several. Each deck has its own thread that reads its port. Test: `MACDECK_SIM=127.0.0.1:7788,127.0.0.1:7789` and two
  simulators, the second with `SIM_ID=B` and version 0.5.0 (only one can have the Wi-Fi ports).
- To test Wi-Fi and updates without hardware, give `sim_deck.py` a third argument of 0.6.0. With 0.9.0 it also has MIDI.

## Languages

The app is written in English. `src/lang.js` puts translations in where text appears on the page; they are in
`src/lang/<code>.json`, one line per text, where `{1}` stands for a part that changes. `node tools/strings.js` lists texts
that a language does not have yet, and a test fails while some are missing. What the person wrote is marked with `own()`
and stays as it is. For a new language, copy a file, translate it, and add it in `lang.js` and `lang.rs`.

## Start-up picture

At power-on the deck shows the logo (`Boot.cpp`). `firmware/MacDeck_Firmware/tools/boot_preview.cpp` draws it on a computer:

![The start-up picture](../docs/img/boot.gif)

## Plugins

`src-tauri/src/plugins.rs` and `src/plugins.js`; the format and its limits are in [PLUGINS.md](PLUGINS.md).

- `Plugins` holds what is installed and the server (127.0.0.1 only, started when first needed). `Host` belongs to the
  engine thread and knows which plugins run, which of their keys are on screen and what they drew.
- A plugin runs only while the setup uses it. On Windows it is in a job object, so it and its children always end with the app.
- Plugin keys are drawn by the app (`draw_plugin`), at most every 100 ms per key; the deck stores only the plain look.
- A settings page is served from the same port in a sandboxed frame. Its origin is not the app's, so Tauri refuses its
  commands. Keep it that way: never add a remote origin to `capabilities/`.
- The announced version (7.1) is the version of the message format that is supported, because plugins check it.
- `src/categories.js` sorts the plugins of "Get plugins" into categories by the words in their name and description, because the list itself has none.

## The editor

- `src/draft.js`: the key or dial in the inspector is changed in place, and `held.before` keeps it as it was saved. Saving, undo and the
  deck get `settled()`, which puts that back in. So code that changes a key only has to call `changed()`; what should take effect at
  once calls `letGo()` first. `wants()` lists what an action still needs, `needs()` gives its field the red outline.
- `src/library.js` holds undo, the icon library (Lucide, ISC license, `icons.json`), key dragging, search, profiles and
  folders. The app copies the setup to `backups/` once a day before the first change and keeps 20 copies.
- `src/presets.js` holds the premade buttons in the short form of `templates.js`. `made_from` names the button a key came from, and
  `isPreset` tells whether it is still the same. `src/templates.js` holds the ready-made pages, `src/find.js` the search.
- `src/design.js`: a design is a list of layers with effects or key frames, kept in `design` of the key (a few hundred bytes). The
  editor draws its frames, and `render::animation` makes one animated PNG of them that holds only what changes from frame to frame.
  The deck gets the same kind of animation as from a GIF.
- `Dial::more` holds further functions of a dial, `rest_page` the screen saver.
- Exported files carry sounds up to 20 MB each. Own buttons go into `.macbuttons` files, which are the same with one page.
- The calendar address is a secret: it stays in `config.json` and is never exported.

## Tests

- `cargo test --release` in `src-tauri`, and `node --test tools/*.test.js` for the editor.
- To type-check the macOS code on another system: `cargo check --target aarch64-apple-darwin`. It needs any program as `CC_aarch64_apple_darwin`
  that writes an empty file to the path after `-o`.
