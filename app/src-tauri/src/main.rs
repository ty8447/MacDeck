// Mac Deck companion app. A tray program: the engine (engine.rs) runs all the time and costs nothing
// while idle; the editor window is created when opened and destroyed when closed, so nothing renders
// in the background while you play.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod ble;
mod device;
mod engine;
mod lang;
mod live;
mod mouse;
mod music;
mod obs;
mod plugins;
mod render;
mod system;
mod update;
mod wifi;

use base64::Engine as _;
use config::{Action, Config};
use engine::{Cmd, Engine, Status};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, RunEvent, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::DialogExt;

fn open_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let _ = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Mac Deck")
        .inner_size(1240.0, 800.0)
        .min_inner_size(1210.0, 640.0)
        .build();
}

#[derive(serde::Serialize)]
struct AppState {
    config: Config,
    status: Status,
    decks: Vec<Status>,
}

#[derive(serde::Serialize)]
struct Asset {
    id: String,
    url: String,
}

fn data_url(bytes: &[u8], id: &str) -> String {
    let ext = id.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "gif" => "image/gif",
        "apng" => "image/apng",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        _ => "image/jpeg",
    };
    format!("data:{};base64,{}", mime, base64::engine::general_purpose::STANDARD.encode(bytes))
}

fn store_asset(eng: &Engine, bytes: &[u8], ext: &str) -> Result<String, String> {
    use sha2::{Digest, Sha256};
    let hash = format!("{:x}", Sha256::digest(bytes));
    let id = format!("{}.{}", &hash[..20], ext);
    let path = eng.paths.asset(&id);
    if !path.exists() {
        std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    }
    Ok(id)
}

fn send(eng: &Engine, c: Cmd) {
    let _ = eng.tx.lock().unwrap().send(c);
}

/// For the deck that the editor shows.
fn send_here(eng: &Engine, c: Cmd) {
    let no = eng.shared.lock().unwrap().selected;
    send(eng, Cmd::On(no, Box::new(c)));
}

#[tauri::command]
fn select_deck(eng: State<Engine>, no: u32) {
    eng.shared.lock().unwrap().selected = no;
}

#[tauri::command]
fn identify_deck(eng: State<Engine>) {
    send_here(&eng, Cmd::Identify);
}

#[tauri::command]
fn get_state(eng: State<Engine>) -> AppState {
    let sh = eng.shared.lock().unwrap();
    AppState { config: sh.config.clone(), status: sh.status(), decks: sh.decks.clone() }
}

#[tauri::command]
fn save_config(eng: State<Engine>, mut config: Config) -> Result<(), String> {
    config.normalize();
    config::save(&eng.paths, &config).map_err(|e| e.to_string())?;
    eng.shared.lock().unwrap().config = config;
    send(&eng, Cmd::ConfigChanged);
    Ok(())
}

#[tauri::command]
async fn pick_file(app: AppHandle, images: bool, pages: Option<bool>, sounds: Option<bool>) -> Option<String> {
    let mut d = app.dialog().file();
    if images {
        d = d.add_filter("Images", &["png", "jpg", "jpeg", "gif", "webp", "bmp"]);
    }
    if sounds == Some(true) {
        d = d.add_filter("Sounds", &config::SOUNDS);
    }
    if pages == Some(true) {
        d = d.add_filter("Mac Deck pages", &["macdeck", "macbuttons"]);
    }
    d.blocking_pick_file().and_then(|p| p.into_path().ok()).map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
fn import_image(eng: State<Engine>, path: String) -> Result<Asset, String> {
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    if bytes.len() > 20 * 1024 * 1024 {
        return Err("that file is over 20 MB".into());
    }
    let fmt = image::guess_format(&bytes).map_err(|_| "not a picture this app can read".to_string())?;
    let ext = match fmt {
        image::ImageFormat::Png => "png",
        image::ImageFormat::Gif => "gif",
        image::ImageFormat::WebP => "webp",
        image::ImageFormat::Bmp => "bmp",
        image::ImageFormat::Jpeg => "jpg",
        _ => return Err("use PNG, JPEG, GIF, WebP or BMP".into()),
    };
    let id = store_asset(&eng, &bytes, ext)?;
    Ok(Asset { url: data_url(&bytes, &id), id })
}

#[tauri::command]
fn asset_url(eng: State<Engine>, id: String) -> Result<String, String> {
    let bytes = std::fs::read(eng.paths.asset(&id)).map_err(|e| e.to_string())?;
    Ok(data_url(&bytes, &id))
}

/// The editor draws key titles with the system's fonts and hands them over as a transparent PNG.
#[tauri::command]
fn save_overlay(eng: State<Engine>, png_base64: String) -> Result<String, String> {
    let bytes = base64::engine::general_purpose::STANDARD.decode(png_base64.trim_start_matches("data:image/png;base64,")).map_err(|e| e.to_string())?;
    store_asset(&eng, &bytes, "png")
}

#[tauri::command]
fn show_page(eng: State<Engine>, index: usize) {
    send_here(&eng, Cmd::ShowPage(index));
}

#[tauri::command]
fn preview_brightness(eng: State<Engine>, level: u8) {
    send_here(&eng, Cmd::Brightness(level));
}

#[tauri::command]
fn test_action(eng: State<Engine>, action: Action, at: Option<(String, u8)>) {
    send_here(&eng, Cmd::Run(action, at));
}

fn from_data_url(s: &str) -> Result<Vec<u8>, String> {
    base64::engine::general_purpose::STANDARD.decode(s.split_once(',').map_or(s, |x| x.1)).map_err(|e| e.to_string())
}

/// Stores what the icon editor drew, frame by frame, as one animated picture.
#[tauri::command]
async fn save_animation(eng: State<'_, Engine>, frames: Vec<String>, delay_ms: u16) -> Result<Asset, String> {
    let frames = frames
        .iter()
        .take(render::MAX_FRAMES)
        .map(|f| image::load_from_memory(&from_data_url(f)?).map(|i| i.to_rgba8()).map_err(|e| e.to_string()))
        .collect::<Result<Vec<_>, String>>()?;
    let bytes = render::animation(&frames, delay_ms.clamp(20, 10_000))?;
    let id = store_asset(&eng, &bytes, "apng")?;
    Ok(Asset { url: data_url(&bytes, &id), id })
}

/// Cuts a page's picture, drawn by the editor, into a part for each key of the deck. Returns the stored picture and the parts.
#[tauri::command]
async fn split_picture(eng: State<'_, Engine>, png_base64: String) -> Result<(Asset, Vec<Asset>), String> {
    let bytes = from_data_url(&png_base64)?;
    let img = image::load_from_memory(&bytes).map_err(|e| e.to_string())?.to_rgba8();
    let id = store_asset(&eng, &bytes, "png")?;
    let first = Asset { url: data_url(&bytes, &id), id };
    let s = eng.shared.lock().unwrap().status();
    let parts = render::split(&img, s.caps.as_ref().map(|c| c.layout).unwrap_or_default(), s.grid()).iter().map(|p| store_picture(&eng, p)).collect::<Result<_, String>>()?;
    Ok((first, parts))
}

fn store_picture(eng: &Engine, p: &image::RgbaImage) -> Result<Asset, String> {
    let mut b = std::io::Cursor::new(Vec::new());
    p.write_to(&mut b, image::ImageFormat::Png).map_err(|e| e.to_string())?;
    let id = store_asset(eng, b.get_ref(), "png")?;
    Ok(Asset { url: data_url(b.get_ref(), &id), id })
}

/// The icon of a program, as a picture for a key.
#[tauri::command]
async fn program_icon(eng: State<'_, Engine>, path: String) -> Result<Option<Asset>, String> {
    system::program_icon(&path).map(|p| store_picture(&eng, &p)).transpose()
}

/// Programs that have sound open right now, for the per-app volume picker.
#[tauri::command]
async fn audio_apps() -> Vec<String> {
    system::audio_apps()
}

/// Connected outputs or microphones, as (id, name).
#[tauri::command]
async fn sound_devices(input: bool) -> Vec<(String, String)> {
    system::sound_devices(input)
}

#[tauri::command]
fn update_deck(eng: State<Engine>) {
    send_here(&eng, Cmd::UpdateDeck);
}

/// The board maker's layout.json, for a new V4.
#[tauri::command]
fn send_board(eng: State<Engine>, json: String) {
    send_here(&eng, Cmd::SendBoard(json));
}

/// Lets the deck that is connected by cable use this Wi-Fi network too.
#[tauri::command]
fn wifi_setup(eng: State<Engine>, network: String, password: String) {
    send_here(&eng, Cmd::Wifi(Some((network, password))));
}

#[tauri::command]
fn wifi_off(eng: State<Engine>) {
    send_here(&eng, Cmd::Wifi(None));
}

/// A V4 on Wi-Fi talks to Home Assistant's MQTT broker by itself.
#[tauri::command]
fn home_setup(eng: State<Engine>, host: String, port: u16, user: String, password: String) {
    send_here(&eng, Cmd::Home(Some((host, port, user, password))));
}

#[tauri::command]
fn home_off(eng: State<Engine>) {
    send_here(&eng, Cmd::Home(None));
}

#[tauri::command]
fn repair_deck(eng: State<Engine>) {
    send(&eng, Cmd::Repair);
}

#[tauri::command]
async fn list_plugins(eng: State<'_, Engine>) -> Result<Vec<plugins::Listed>, ()> {
    Ok(eng.plugins.listed())
}

/// Asks for a plugin file. Returns it with what is in it, so the editor can ask before installing.
#[tauri::command]
async fn pick_plugin(app: AppHandle, eng: State<'_, Engine>) -> Result<Option<(String, plugins::Listed)>, String> {
    let Some(p) = app.dialog().file().add_filter("Plugins", &["streamDeckPlugin", "zip", "json"]).blocking_pick_file() else { return Ok(None) };
    let p = p.into_path().map_err(|e| e.to_string())?;
    let l = eng.plugins.look_at(&p).map_err(|e| format!("That plugin cannot be used: {e}"))?;
    Ok(Some((p.to_string_lossy().into_owned(), l)))
}

/// What a plugin file is, when it was dropped on the window.
#[tauri::command]
async fn look_at_plugin(eng: State<'_, Engine>, path: String) -> Result<(String, plugins::Listed), String> {
    let l = eng.plugins.look_at(std::path::Path::new(&path)).map_err(|e| format!("That plugin cannot be used: {e}"))?;
    Ok((path, l))
}

/// The list of open plugins that the OpenAction project keeps.
#[tauri::command]
async fn plugin_catalogue() -> Result<serde_json::Value, String> {
    let t = system::fetch("https://openactionapi.github.io/plugins/catalogue.json").map_err(|_| "The list of plugins cannot be reached. Is this computer online?")?;
    serde_json::from_slice(&t).map_err(|_| "The list of plugins cannot be read".into())
}

/// Fetches a plugin, without installing it.
#[tauri::command]
async fn get_plugin(eng: State<'_, Engine>, from: String) -> Result<(String, plugins::Listed), String> {
    let (p, l) = eng.plugins.get_from_web(&from).map_err(|e| format!("That plugin cannot be used: {e}"))?;
    Ok((p.to_string_lossy().into_owned(), l))
}

#[tauri::command]
async fn get_node(eng: State<'_, Engine>) -> Result<(), String> {
    eng.plugins.get_node()
}

#[tauri::command]
async fn open_page(url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("bad address".into());
    }
    system::open(&url, false)
}

/// Stops a plugin and waits until it has, so its files can be replaced.
fn stop_plugin(eng: &Engine, id: &str) {
    let (tx, rx) = std::sync::mpsc::channel();
    send(eng, Cmd::StopPlugin(id.to_string(), tx));
    let _ = rx.recv_timeout(std::time::Duration::from_secs(10));
}

#[tauri::command]
async fn install_plugin(eng: State<'_, Engine>, path: String) -> Result<(), String> {
    let path = std::path::Path::new(&path);
    stop_plugin(&eng, &eng.plugins.id_in(path)?);
    let r = eng.plugins.install(path);
    send(&eng, Cmd::PluginsChanged);
    r
}

#[tauri::command]
async fn remove_plugin(eng: State<'_, Engine>, id: String) -> Result<(), String> {
    stop_plugin(&eng, &id);
    let r = eng.plugins.remove(&id);
    send(&eng, Cmd::PluginsChanged);
    r
}

#[tauri::command]
async fn restart_plugin(eng: State<'_, Engine>, id: String) -> Result<(), ()> {
    stop_plugin(&eng, &id);
    send(&eng, Cmd::PluginsChanged);
    Ok(())
}

/// The address of a plugin's settings page for a key (0-14) or dial (100, 101).
#[tauri::command]
async fn plugin_page(eng: State<'_, Engine>, page: String, n: u8) -> Result<String, String> {
    let (action, device) = {
        let sh = eng.shared.lock().unwrap();
        let p = sh.config.pages.iter().find(|p| p.id == page).ok_or("no such page")?;
        let a = if n >= plugins::DIAL { p.dials.get((n - plugins::DIAL) as usize).map(|d| &d.plugin) } else { p.keys.get(n as usize).map(|k| &k.action) };
        (a.cloned().unwrap_or_default(), engine::device_of(&sh.status()))
    };
    let Action::Plugin { plugin, action, settings, .. } = action else { return Err("this is not a plugin action".into()) };
    eng.plugins.settings_page(&(page, n), &plugin, &action, &settings, &device)
}

/// The pictures of plugin keys as they were last drawn, as (page, key, data URL).
#[tauri::command]
async fn plugin_pictures(eng: State<'_, Engine>) -> Result<Vec<(String, u8, String)>, ()> {
    let pics = eng.shared.lock().unwrap().pictures.clone();
    Ok(pics.into_iter().map(|((p, n), i)| (p, n, engine::picture_url(&i))).collect())
}

#[tauri::command]
fn list_backups(eng: State<Engine>) -> Vec<String> {
    config::backups(&eng.paths)
}

/// The pages in a backup. The setup as it is now is kept next to it first.
#[tauri::command]
fn read_backup(eng: State<Engine>, name: String) -> Result<Vec<config::Page>, String> {
    let pages = config::backup_pages(&eng.paths, &name)?;
    config::backup(&eng.paths, &format!("{} before restoring", chrono::Local::now().format("%Y-%m-%d %H.%M")));
    Ok(pages)
}

#[tauri::command]
fn deck_test(eng: State<Engine>, on: bool) {
    send_here(&eng, Cmd::Test(on));
}

#[tauri::command]
fn test_fill(eng: State<Engine>, keys: Vec<u8>, color: u16) {
    send_here(&eng, Cmd::TestFill(keys, color));
}

#[tauri::command]
fn dial_setup(eng: State<Engine>, invert: u8, buttons: bool) {
    send_here(&eng, Cmd::DialSetup { invert, buttons });
}

#[tauri::command]
fn set_layout(eng: State<Engine>, layout: [i16; 6]) {
    send_here(&eng, Cmd::Layout(layout));
}

/// A ready-made page for people who do not want to start from nothing.
#[tauri::command]
async fn add_starter(eng: State<'_, Engine>) -> Result<Config, String> {
    add_bundle(&eng, serde_json::from_slice(include_bytes!("../../demo/Starter.macdeck")).map_err(|e| e.to_string())?)
}

/// Scenes and audio sources, for the pickers. Also how the settings panel checks the connection.
#[tauri::command]
async fn obs_lists(eng: State<'_, Engine>) -> Result<obs::Lists, String> {
    let cfg = eng.shared.lock().unwrap().config.obs.clone();
    obs::lists(&cfg)
}

/// Saves one page, or all of them, with their pictures to a file the user picks.
#[tauri::command]
async fn export_pages(app: AppHandle, eng: State<'_, Engine>, page: Option<usize>) -> Result<bool, String> {
    let cfg = eng.shared.lock().unwrap().config.clone();
    let pages = match page {
        Some(i) if i < cfg.pages.len() => cfg.with_folders(i),
        Some(_) => return Err("no such page".into()),
        None => cfg.pages,
    };
    let name = if page.is_some() { &pages[0].name } else { "Mac Deck backup" };
    let safe = file_name(name);
    let Some(path) = app.dialog().file().add_filter("Mac Deck pages", &["macdeck"]).set_file_name(format!("{safe}.macdeck")).blocking_save_file() else {
        return Ok(false);
    };
    let bundle = config::Bundle::of(&pages, &eng.paths).map_err(|e| e.to_string())?;
    let path = path.into_path().map_err(|e| e.to_string())?;
    std::fs::write(path, serde_json::to_vec(&bundle).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Adds the pages of a file to the setup. Returns the new setup.
#[tauri::command]
async fn import_pages(eng: State<'_, Engine>, path: String) -> Result<Config, String> {
    add_bundle(&eng, config::Bundle::read(std::path::Path::new(&path))?)
}

#[derive(serde::Serialize)]
struct Recorded {
    id: String,
    ms: u32,
    clicks: usize,
}

/// Puts the window away and records the mouse until Esc is pressed.
#[tauri::command]
async fn record_mouse(app: AppHandle, eng: State<'_, Engine>) -> Result<Recorded, String> {
    static BUSY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if BUSY.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return Err("It is recording already".into());
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.minimize();
    }
    let r = tauri::async_runtime::spawn_blocking(|| {
        std::thread::sleep(std::time::Duration::from_millis(400));
        mouse::record()
    })
    .await;
    BUSY.store(false, std::sync::atomic::Ordering::SeqCst);
    open_window(&app);
    let r = r.map_err(|e| e.to_string())??;
    if r.events.is_empty() {
        return Err("The mouse did nothing".into());
    }
    let id = store_asset(&eng, &serde_json::to_vec(&r).map_err(|e| e.to_string())?, "mouse")?;
    Ok(Recorded { id, ms: r.ms, clicks: r.clicks() })
}

/// Suggestions for the place of the weather.
#[tauri::command]
async fn find_places(name: String, language: String) -> Result<Vec<live::Place>, String> {
    live::find_places(&name, &language)
}

/// What is in a file with pages or buttons, to show before it is imported.
#[tauri::command]
async fn look_at_file(path: String) -> Result<config::Contents, String> {
    config::Bundle::read(std::path::Path::new(&path)).map(|b| b.contents())
}

/// Saves own buttons with their pictures to a file the user picks.
#[tauri::command]
async fn export_buttons(app: AppHandle, eng: State<'_, Engine>, names: Vec<String>) -> Result<bool, String> {
    let list: Vec<config::Button> = eng.shared.lock().unwrap().config.buttons.iter().filter(|b| names.contains(&b.name)).cloned().collect();
    let Some(first) = list.first() else { return Err("no such button".into()) };
    let name = file_name(if list.len() == 1 { &first.name } else { "Mac Deck buttons" });
    let Some(path) = app.dialog().file().add_filter("Mac Deck buttons", &["macbuttons"]).set_file_name(format!("{name}.macbuttons")).blocking_save_file() else {
        return Ok(false);
    };
    let bundle = config::Bundle::of_buttons(&list, &eng.paths).map_err(|e| e.to_string())?;
    let path = path.into_path().map_err(|e| e.to_string())?;
    std::fs::write(path, serde_json::to_vec(&bundle).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Adds the buttons of a file to the own ones. Returns the new setup.
#[tauri::command]
async fn import_buttons(eng: State<'_, Engine>, path: String) -> Result<Config, String> {
    let bundle = config::Bundle::read(std::path::Path::new(&path))?;
    if bundle.format != config::BUTTONS_FORMAT {
        return Err("there are no buttons in that file".into());
    }
    let mut cfg = eng.shared.lock().unwrap().config.clone();
    if cfg.buttons.len() + bundle.names.len() > config::MAX_BUTTONS {
        return Err("that would be too many buttons".into());
    }
    let new = bundle.unpack_buttons(&eng.paths, &cfg.buttons)?;
    cfg.buttons.extend(new);
    keep(&eng, cfg)
}

fn file_name(name: &str) -> String {
    name.chars().map(|c| if c.is_alphanumeric() || " -_".contains(c) { c } else { '_' }).collect()
}

fn add_bundle(eng: &Engine, bundle: config::Bundle) -> Result<Config, String> {
    if bundle.format != config::BUNDLE_FORMAT {
        return Err("there are no pages in that file".into());
    }
    let mut cfg = eng.shared.lock().unwrap().config.clone();
    if cfg.pages.len() + bundle.pages.len() > config::MAX_PAGES {
        return Err(format!("the deck holds up to {} pages", config::MAX_PAGES));
    }
    let mut pages = bundle.unpack(&eng.paths)?;
    // allowing that is up to the owner of this computer
    pages.iter_mut().flat_map(|p| &mut p.keys).for_each(|k| k.locked = false);
    cfg.pages.extend(pages);
    keep(eng, cfg)
}

fn keep(eng: &Engine, mut cfg: Config) -> Result<Config, String> {
    cfg.normalize();
    config::save(&eng.paths, &cfg).map_err(|e| e.to_string())?;
    eng.shared.lock().unwrap().config = cfg.clone();
    send(eng, Cmd::ConfigChanged);
    Ok(cfg)
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
async fn pick_folder(app: AppHandle) -> Option<String> {
    app.dialog().file().blocking_pick_folder().and_then(|p| p.into_path().ok()).map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
async fn midi_ports() -> Vec<String> {
    music::Ports::names()
}

#[tauri::command]
fn set_autostart(app: AppHandle, on: bool) -> Result<(), String> {
    let a = app.autolaunch();
    if on { a.enable() } else { a.disable() }.map_err(|e| e.to_string())
}

fn main() {
    let builder = tauri::Builder::default();
    // a simulated deck may run next to the real app
    #[cfg(not(feature = "sim"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| open_window(app)));
    let app = builder
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            std::fs::create_dir_all(&dir)?;
            let eng = engine::start(app.handle().clone(), config::Paths::new(&dir));
            app.manage(eng);

            let open = MenuItem::with_id(app, "open", lang::tr("Open Mac Deck"), true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", lang::tr("Quit Mac Deck"), true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            TrayIconBuilder::with_id("tray")
                .icon(app.default_window_icon().cloned().expect("icon"))
                .tooltip("Mac Deck")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "open" => open_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        open_window(tray.app_handle());
                    }
                })
                .build(app)?;

            if !std::env::args().any(|a| a == "--hidden") {
                open_window(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_state,
            save_config,
            pick_file,
            import_image,
            asset_url,
            save_overlay,
            show_page,
            preview_brightness,
            test_action,
            audio_apps,
            sound_devices,
            update_deck,
            send_board,
            home_setup,
            home_off,
            repair_deck,
            split_picture,
            pick_folder,
            midi_ports,
            save_animation,
            select_deck,
            identify_deck,
            program_icon,
            list_plugins,
            pick_plugin,
            look_at_plugin,
            plugin_catalogue,
            get_plugin,
            get_node,
            open_page,
            install_plugin,
            remove_plugin,
            restart_plugin,
            plugin_page,
            plugin_pictures,
            wifi_setup,
            wifi_off,
            list_backups,
            read_backup,
            deck_test,
            test_fill,
            dial_setup,
            set_layout,
            add_starter,
            obs_lists,
            export_pages,
            import_pages,
            look_at_file,
            find_places,
            record_mouse,
            export_buttons,
            import_buttons,
            get_autostart,
            set_autostart
        ])
        .build(tauri::generate_context!())
        .expect("failed to start Mac Deck");

    app.run(|app, event| {
        // the setup guide went away with its window: keys must work again
        if let RunEvent::WindowEvent { event: tauri::WindowEvent::Destroyed, .. } = &event {
            send(&app.state::<Engine>(), Cmd::Test(false));
        }
        // Closing the editor window does not quit, unless the user asked for that: the deck keeps working from the tray.
        if let RunEvent::ExitRequested { code: None, api, .. } = event {
            if !app.state::<Engine>().shared.lock().unwrap().config.close_quits {
                api.prevent_exit();
            }
        }
    });
}
