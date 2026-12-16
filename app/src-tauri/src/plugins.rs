//! Plugins: separate programs that add actions. They use the message format Elgato documents for Stream
//! Deck plugins (https://docs.elgato.com/streamdeck/sdk/references/websocket/plugin), so a plugin written
//! for it can work here too. See PLUGINS.md for what is supported.
//!
//! A plugin runs only while a key or dial uses it. It connects to a WebSocket on this computer, and has to
//! show the random id it was started with. The same port serves a plugin's settings page to the editor,
//! under an address with a random part, as a page of its own that cannot reach the app's commands.
use crate::config::new_id;
use crate::engine::Cmd;
use crate::render;
use image::RgbaImage;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Page id and number, as in `Origin`: first the keys, `DIAL` and up a dial.
pub type At = (String, u8);
pub const DIAL: u8 = 3 * crate::config::MAX_KEYS as u8;

fn context(at: &At) -> String {
    format!("{}.{}", at.0, at.1)
}

fn at_of(context: &str) -> Option<At> {
    let (p, n) = context.rsplit_once('.')?;
    Some((p.to_string(), n.parse().ok()?))
}

// ---------------- what is installed ----------------

#[derive(Deserialize, Default, Clone)]
#[serde(default, rename_all = "PascalCase")]
struct Manifest {
    actions: Vec<ManifestAction>,
    author: String,
    category: String,
    code_path: String,
    code_path_mac: String,
    code_path_lin: String,
    code_path_win: String,
    description: String,
    name: String,
    #[serde(rename = "OS")]
    os: Vec<Os>,
    property_inspector_path: String,
    #[serde(rename = "UUID")]
    uuid: String,
    version: String,
    #[serde(rename = "URL")]
    url: String,
}

#[derive(Deserialize, Default, Clone)]
#[serde(default, rename_all = "PascalCase")]
struct Os {
    platform: String,
}

#[derive(Deserialize, Clone)]
#[serde(default, rename_all = "PascalCase")]
struct ManifestAction {
    controllers: Vec<String>,
    disable_automatic_states: bool,
    icon: String,
    name: String,
    property_inspector_path: String,
    states: Vec<ManifestState>,
    tooltip: String,
    #[serde(rename = "UUID")]
    uuid: String,
    visible_in_actions_list: bool,
}

impl Default for ManifestAction {
    fn default() -> Self {
        ManifestAction {
            controllers: vec!["Keypad".into()],
            disable_automatic_states: false,
            icon: String::new(),
            name: String::new(),
            property_inspector_path: String::new(),
            states: Vec::new(),
            tooltip: String::new(),
            uuid: String::new(),
            visible_in_actions_list: true,
        }
    }
}

#[derive(Deserialize, Default, Clone)]
#[serde(default, rename_all = "PascalCase")]
struct ManifestState {
    image: String,
    title: String,
    title_alignment: String,
    title_color: String,
    font_size: Value,
    show_title: Option<bool>,
}

#[derive(Clone)]
pub struct Plugin {
    id: String,
    root: PathBuf,
    manifest: Manifest,
    running: bool,
    error: String,
}

/// What the editor needs to know about a plugin.
#[derive(Serialize)]
pub struct Listed {
    id: String,
    name: String,
    author: String,
    version: String,
    description: String,
    url: String,
    group: String,
    running: bool,
    error: String,
    actions: Vec<ListedAction>,
}

#[derive(Serialize)]
pub struct ListedAction {
    id: String,
    name: String,
    tooltip: String,
    /// A picture as a data URL, for keys the deck is not showing.
    image: String,
    key: bool,
    dial: bool,
    settings: bool,
}

impl Plugin {
    fn load(root: &Path) -> Result<Plugin, String> {
        let text = std::fs::read(root.join("manifest.json")).map_err(|_| "there is no manifest.json in it")?;
        let text = text.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&text);
        let manifest: Manifest = serde_json::from_slice(text).map_err(|_| "its manifest.json cannot be read. Plugins from Elgato's store are often protected, and only work in Elgato's app")?;
        let folder = root.file_name().unwrap_or_default().to_string_lossy();
        let id = if manifest.uuid.is_empty() { folder.trim_end_matches(".sdPlugin").to_string() } else { manifest.uuid.clone() };
        let id = id.to_ascii_lowercase();
        if id.is_empty() || id.starts_with('.') || id.len() > 100 || !id.bytes().all(|c| c.is_ascii_alphanumeric() || b"-._".contains(&c)) {
            return Err("it has no valid id (UUID)".into());
        }
        Ok(Plugin { id, root: root.to_path_buf(), manifest, running: false, error: String::new() })
    }

    /// The program to start, if this plugin is for this computer.
    fn code(&self) -> Result<PathBuf, String> {
        let m = &self.manifest;
        let (here, own) = if cfg!(windows) { ("windows", &m.code_path_win) } else if cfg!(target_os = "macos") { ("mac", &m.code_path_mac) } else { ("linux", &m.code_path_lin) };
        // Elgato's app does not exist for Linux, so plugins do not name it. One in JavaScript often runs there anyway.
        let script = cfg!(target_os = "linux") && [own, &m.code_path].iter().any(|c| c.ends_with("js"));
        if !script && own.is_empty() && !m.os.is_empty() && !m.os.iter().any(|o| o.platform == here) {
            return Err("it is not made for this kind of computer".into());
        }
        let code = if own.is_empty() { &m.code_path } else { own };
        let path = inside(&self.root, code).filter(|p| p.is_file()).ok_or("its program is missing")?;
        match path.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).as_deref() {
            Some("html" | "htm") => Err("it is an old kind of plugin (a web page), which is not supported".into()),
            _ => Ok(path),
        }
    }

    fn action(&self, id: &str) -> Option<&ManifestAction> {
        self.manifest.actions.iter().find(|a| a.uuid.eq_ignore_ascii_case(id))
    }

    /// Pictures are named without their ending.
    fn picture(&self, name: &str) -> Option<(Vec<u8>, &'static str)> {
        if name.is_empty() {
            return None;
        }
        [("@2x.png", "image/png"), (".png", "image/png"), (".svg", "image/svg+xml"), (".gif", "image/gif"), (".jpg", "image/jpeg"), ("", "image/png")]
            .iter()
            .find_map(|(end, mime)| Some((std::fs::read(inside(&self.root, &format!("{name}{end}"))?).ok()?, *mime)))
    }

    fn settings_page(&self, action: &str) -> Option<PathBuf> {
        let own = self.action(action).map(|a| a.property_inspector_path.as_str()).filter(|p| !p.is_empty());
        let p = own.unwrap_or(&self.manifest.property_inspector_path);
        inside(&self.root, p).filter(|p| p.is_file())
    }

    fn listed(&self) -> Listed {
        use base64::Engine as _;
        let m = &self.manifest;
        Listed {
            id: self.id.clone(),
            name: if m.name.is_empty() { self.id.clone() } else { m.name.clone() },
            author: m.author.clone(),
            version: m.version.clone(),
            description: m.description.clone(),
            url: m.url.clone(),
            group: if m.category.is_empty() { m.name.clone() } else { m.category.clone() },
            running: self.running,
            error: self.error.clone(),
            actions: m
                .actions
                .iter()
                .filter(|a| a.visible_in_actions_list)
                .map(|a| ListedAction {
                    id: a.uuid.clone(),
                    name: a.name.clone(),
                    tooltip: a.tooltip.clone(),
                    image: a
                        .states
                        .first()
                        .and_then(|s| self.picture(&s.image))
                        .or_else(|| self.picture(&a.icon))
                        .map(|(b, mime)| format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(b)))
                        .unwrap_or_default(),
                    key: a.controllers.iter().any(|c| c == "Keypad"),
                    dial: a.controllers.iter().any(|c| c == "Encoder"),
                    settings: self.settings_page(&a.uuid).is_some(),
                })
                .collect(),
        }
    }
}

/// A path from a plugin, kept inside the plugin's folder.
fn inside(root: &Path, path: &str) -> Option<PathBuf> {
    let p = Path::new(path.trim_start_matches("./"));
    (!path.is_empty() && p.components().all(|c| matches!(c, Component::Normal(_)))).then(|| root.join(p))
}

/// Shared between the engine, the server and the editor's commands.
pub struct Plugins {
    dir: PathBuf,
    list: Mutex<BTreeMap<String, Plugin>>,
    port: Mutex<u16>,
    /// Random ids that were handed out, and to whom.
    guests: Mutex<HashMap<String, Guest>>,
    tx: Sender<Cmd>,
}

#[derive(Clone)]
pub enum Guest {
    Plugin(String),
    /// The settings page of one key.
    Page { plugin: String, root: PathBuf, html: PathBuf, script: String, context: String, action: String },
}

/// What the server tells the engine. The string is the random id.
pub enum Said {
    Hello(String, Guest, Sender<String>),
    Message(String, Guest, Value),
    Bye(String, Guest),
    Exited(String, String, String),
}

const MAX_SIZE: u64 = 600 * 1024 * 1024;

impl Plugins {
    pub fn new(dir: PathBuf, tx: Sender<Cmd>) -> Arc<Plugins> {
        let _ = std::fs::create_dir_all(&dir);
        let p = Plugins { dir, list: Default::default(), port: Mutex::new(0), guests: Default::default(), tx };
        p.reload();
        Arc::new(p)
    }

    pub fn reload(&self) {
        let mut list = self.list.lock().unwrap();
        let before = std::mem::take(&mut *list);
        for e in std::fs::read_dir(&self.dir).into_iter().flatten().flatten() {
            if e.file_name().to_string_lossy().starts_with('.') || !e.path().is_dir() {
                continue;
            }
            if let Ok(mut p) = Plugin::load(&e.path()) {
                if let Some(b) = before.get(&p.id) {
                    (p.running, p.error) = (b.running, b.error.clone());
                }
                list.insert(p.id.clone(), p);
            }
        }
    }

    pub fn listed(&self) -> Vec<Listed> {
        self.list.lock().unwrap().values().map(Plugin::listed).collect()
    }

    fn get(&self, id: &str) -> Option<Plugin> {
        self.list.lock().unwrap().get(id).cloned()
    }

    fn set_state(&self, id: &str, running: bool, error: &str) {
        if let Some(p) = self.list.lock().unwrap().get_mut(id) {
            p.running = running;
            p.error = error.to_string();
        }
    }

    /// Unpacks a plugin next to the others without installing it. The caller renames or deletes it.
    fn unpack(&self, file: &Path) -> Result<(PathBuf, Plugin), String> {
        let tmp = self.dir.join(format!(".new-{}", new_id()));
        std::fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
        let r = if file.file_name().is_some_and(|n| n.eq_ignore_ascii_case("manifest.json")) {
            let from = file.parent().unwrap_or(file);
            let to = tmp.join(from.file_name().unwrap_or_default());
            copy_folder(from, &to, &mut 0)
        } else {
            unzip(file, &tmp)
        };
        let found = r.and_then(|_| {
            // some are a plugin file in a zip
            let inner = std::fs::read_dir(&tmp).into_iter().flatten().flatten().map(|e| e.path()).find(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("streamDeckPlugin")));
            if let Some(f) = inner.filter(|f| f.is_file()) {
                unzip(&f, &tmp)?;
            }
            let mut roots = vec![tmp.clone()];
            roots.extend(std::fs::read_dir(&tmp).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir()));
            let root = roots.into_iter().find(|r| r.join("manifest.json").is_file()).ok_or("this is not a plugin: there is no manifest.json in it")?;
            let p = Plugin::load(&root)?;
            p.code()?;
            Ok(p)
        });
        match found {
            Ok(p) => Ok((tmp, p)),
            Err(e) => {
                let _ = std::fs::remove_dir_all(&tmp);
                Err(e)
            }
        }
    }

    /// What a file would install, to ask the user first.
    pub fn look_at(&self, file: &Path) -> Result<Listed, String> {
        let (tmp, p) = self.unpack(file)?;
        let l = p.listed();
        let _ = std::fs::remove_dir_all(tmp);
        Ok(l)
    }

    /// Installs or replaces a plugin. It must not be running.
    pub fn install(&self, file: &Path) -> Result<(), String> {
        let (tmp, p) = self.unpack(file)?;
        let to = self.dir.join(format!("{}.sdPlugin", p.id));
        let old = self.dir.join(format!(".old-{}", new_id()));
        let had = to.exists();
        let mut r = if had { retry(|| std::fs::rename(&to, &old)) } else { Ok(()) };
        if r.is_ok() {
            r = retry(|| std::fs::rename(&p.root, &to));
            if r.is_err() && had {
                let _ = std::fs::rename(&old, &to);
            }
        }
        let _ = std::fs::remove_dir_all(&old);
        let _ = std::fs::remove_dir_all(&tmp);
        self.reload();
        r.map_err(|e| format!("could not store the plugin: {e}"))
    }

    /// Fetches a plugin from where its maker publishes it. `from` is the address of a file or of a GitHub project.
    pub fn get_from_web(&self, from: &str) -> Result<(PathBuf, Listed), String> {
        let url = if from.to_ascii_lowercase().ends_with(".streamdeckplugin") {
            from.to_string()
        } else {
            let project = github_project(from).ok_or("that is not the address of a plugin file or a GitHub project")?;
            let answer = crate::system::fetch(&format!("https://api.github.com/repos/{project}/releases/latest")).map_err(|_| "GitHub has no finished file of it, or cannot be reached")?;
            let answer: Value = serde_json::from_slice(&answer).map_err(|_| "GitHub gave an unexpected answer")?;
            release_file(&answer).ok_or("its maker has not published a finished file for this computer")?
        };
        // the last download makes way for the next
        let to = self.dir.join(".download.streamDeckPlugin");
        crate::system::download(&url, &to, MAX_SIZE).map_err(|_| "the download failed")?;
        let l = self.look_at(&to)?;
        Ok((to, l))
    }

    /// The Node.js to run plugins with: our own if it was fetched, else the one on this computer.
    fn node(&self) -> PathBuf {
        let own = self.dir.join(if cfg!(windows) { ".node/node.exe" } else { ".node/bin/node" });
        if own.is_file() { own } else { "node".into() }
    }

    /// Fetches Node.js from its makers, for plugins only. Nothing is installed on the computer.
    pub fn get_node(&self) -> Result<(), String> {
        use sha2::{Digest, Sha256};
        const FROM: &str = "https://nodejs.org/dist/latest-v24.x/";
        let sums = crate::system::fetch(&format!("{FROM}SHASUMS256.txt")).map_err(|_| "nodejs.org cannot be reached")?;
        let (sum, name) = node_file(&String::from_utf8_lossy(&sums)).ok_or("nodejs.org has no file for this computer")?;
        let tmp = self.dir.join(format!(".new-{}", new_id()));
        std::fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
        let file = tmp.join(if cfg!(windows) { "node.exe" } else { "node.tar.gz" });
        let r = (|| {
            crate::system::download(&format!("{FROM}{name}"), &file, 200 * 1024 * 1024).map_err(|_| "the download of Node.js failed")?;
            let got = std::fs::read(&file).map_err(|e| e.to_string())?;
            if format!("{:x}", Sha256::digest(&got)) != sum {
                return Err("the download of Node.js was damaged".to_string());
            }
            if cfg!(not(windows)) {
                let ok = std::process::Command::new("tar").arg("-xzf").arg(&file).args(["--strip-components", "1", "-C"]).arg(&tmp).status();
                if !ok.is_ok_and(|s| s.success()) {
                    return Err("Node.js could not be unpacked".into());
                }
                let _ = std::fs::remove_file(&file);
            }
            let to = self.dir.join(".node");
            let _ = std::fs::remove_dir_all(&to);
            retry(|| std::fs::rename(&tmp, &to)).map_err(|e| e.to_string())
        })();
        let _ = std::fs::remove_dir_all(&tmp);
        r
    }

    pub fn remove(&self, id: &str) -> Result<(), String> {
        let p = self.get(id).ok_or("it is not installed")?;
        retry(|| std::fs::remove_dir_all(&p.root)).map_err(|e| format!("could not delete it: {e}"))?;
        let _ = std::fs::remove_file(self.globals(id));
        let _ = std::fs::remove_file(self.dir.join(format!("{id}.log")));
        self.reload();
        Ok(())
    }

    pub fn id_in(&self, file: &Path) -> Result<String, String> {
        self.look_at(file).map(|l| l.id)
    }

    fn globals(&self, id: &str) -> PathBuf {
        self.dir.join(format!("{id}.settings.json"))
    }

    fn global_settings(&self, id: &str) -> Value {
        std::fs::read(self.globals(id)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_else(|| json!({}))
    }

    fn log(&self, id: &str, text: &str) {
        let file = self.dir.join(format!("{id}.log"));
        if std::fs::metadata(&file).is_ok_and(|m| m.len() > 1_000_000) {
            let _ = std::fs::remove_file(&file);
        }
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(file) {
            let _ = writeln!(f, "{} {text}", chrono::Local::now().format("%Y-%m-%d %H:%M:%S"));
        }
    }

    /// The address of the settings page for one key, good until the next call.
    pub fn settings_page(self: &Arc<Self>, at: &At, plugin: &str, action: &str, settings: &Value, device: &Device) -> Result<String, String> {
        let p = self.get(plugin).ok_or("this plugin is not installed")?;
        let html = p.settings_page(action).ok_or("this action has no settings")?;
        let port = self.serve()?;
        let token = random_id()?;
        let dial = at.1 >= DIAL;
        let about = json!({
            "action": action, "context": context(at), "device": device.id,
            "payload": { "settings": settings, "coordinates": spot(at), "controller": if dial { "Encoder" } else { "Keypad" }, "state": 0, "isInMultiAction": false, "resources": {} },
        });
        let args = json!([port.to_string(), token, "registerPropertyInspector", p.info(std::slice::from_ref(device)).to_string(), about.to_string()]);
        // "<" would let a value end the script
        let script = PAGE_SCRIPT.replace("ARGS", &args.to_string().replace('<', "\\u003c"));
        let file = html.strip_prefix(&p.root).unwrap_or(&html).to_string_lossy().replace('\\', "/");
        let mut g = self.guests.lock().unwrap();
        g.retain(|_, g| matches!(g, Guest::Plugin(_))); // only one key is edited at a time
        g.insert(token.clone(), Guest::Page { plugin: plugin.into(), root: p.root.clone(), html, script, context: context(at), action: action.into() });
        Ok(format!("http://127.0.0.1:{port}/ui/{token}/{}", encode_path(&file)))
    }

    /// Starts the server if it is not running yet.
    fn serve(self: &Arc<Self>) -> Result<u16, String> {
        let mut port = self.port.lock().unwrap();
        if *port == 0 {
            let l = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
            *port = l.local_addr().map_err(|e| e.to_string())?.port();
            let me = self.clone();
            std::thread::Builder::new()
                .name("plugins".into())
                .spawn(move || {
                    for s in l.incoming().flatten() {
                        let me = me.clone();
                        let _ = std::thread::Builder::new().name("plugin-link".into()).spawn(move || me.guest(s));
                    }
                })
                .map_err(|e| e.to_string())?;
        }
        Ok(*port)
    }

    /// One connection: a page of the settings window, or the WebSocket of a plugin or a settings page.
    fn guest(&self, mut s: TcpStream) -> Option<()> {
        s.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
        s.set_write_timeout(Some(Duration::from_secs(5))).ok()?;
        s.set_nodelay(true).ok()?;
        let mut start = [0; 8];
        let mut n = 0;
        while n < start.len() {
            n = s.peek(&mut start).ok().filter(|n| *n > 0)?;
            if n < start.len() {
                std::thread::sleep(Duration::from_millis(5));
            }
        }
        if &start == b"GET /ui/" {
            return self.page(&mut s);
        }
        let out = Arc::new(Mutex::new(s.try_clone().ok()?));
        let mut ws = tungstenite::accept(Pipe { r: s.try_clone().ok()?, w: out.clone() }).ok()?;
        let hello: Value = serde_json::from_str(ws.read().ok()?.to_text().ok()?).ok()?;
        let id = hello["uuid"].as_str()?.to_string();
        let guest = self.guests.lock().unwrap().get(&id).cloned()?; // anybody else is turned away here
        s.set_read_timeout(None).ok()?;
        // its own thread, so a plugin that does not listen cannot hold up the deck
        let (tx, rx) = channel::<String>();
        let writer = std::thread::spawn(move || {
            for text in rx {
                if out.lock().unwrap().write_all(&frame(&text)).is_err() {
                    break;
                }
            }
            let _ = out.lock().unwrap().shutdown(std::net::Shutdown::Both);
        });
        self.tx.send(Cmd::Plugin(Said::Hello(id.clone(), guest.clone(), tx))).ok()?;
        while let Ok(m) = ws.read() {
            if let Some(v) = m.to_text().ok().filter(|t| !t.is_empty()).and_then(|t| serde_json::from_str(t).ok()) {
                if self.tx.send(Cmd::Plugin(Said::Message(id.clone(), guest.clone(), v))).is_err() {
                    break;
                }
            }
        }
        let _ = self.tx.send(Cmd::Plugin(Said::Bye(id, guest)));
        let _ = writer.join();
        Some(())
    }

    fn page(&self, s: &mut TcpStream) -> Option<()> {
        let mut head = Vec::new();
        let mut b = [0; 1024];
        while !head.windows(4).any(|w| w == b"\r\n\r\n") {
            let n = s.read(&mut b).ok().filter(|n| *n > 0 && head.len() < 32_768)?;
            head.extend_from_slice(&b[..n]);
        }
        let line = String::from_utf8_lossy(&head).lines().next()?.to_string();
        let path = line.split(' ').nth(1)?.split(['?', '#']).next()?.trim_start_matches("/ui/").to_string();
        let answer = path.split_once('/').and_then(|(token, file)| {
            let Guest::Page { root, html, script, .. } = self.guests.lock().unwrap().get(token).cloned()? else { return None };
            let file = inside(&root, &decode_path(file)?)?;
            let mut body = std::fs::read(&file).ok()?;
            if file == html {
                body.extend_from_slice(script.as_bytes());
            }
            Some((mime(&file), body))
        });
        let (code, kind, body) = match answer {
            Some((m, b)) => ("200 OK", m, b),
            None => ("404 Not Found", "text/plain", b"not found".to_vec()),
        };
        s.write_all(format!("HTTP/1.1 {code}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n", body.len()).as_bytes()).ok()?;
        s.write_all(&body).ok()
    }
}

/// Connects the settings page, as the format asks, and tells the editor how high it is.
const PAGE_SCRIPT: &str = "\n<script>(() => { const a = ARGS; \
const go = () => { const f = window.connectElgatoStreamDeckSocket || window.connectSocket; if (f) f(...a); \
const tell = () => parent.postMessage({ macdeckHeight: document.body.scrollHeight }, '*'); new ResizeObserver(tell).observe(document.body); tell(); }; \
document.readyState === 'complete' ? setTimeout(go) : addEventListener('load', () => setTimeout(go)); })();</script>";

fn retry(mut f: impl FnMut() -> std::io::Result<()>) -> std::io::Result<()> {
    // a program that was just stopped, or a virus scanner, may hold a file for a moment
    for _ in 0..20 {
        if f().is_ok() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    f()
}

fn copy_folder(from: &Path, to: &Path, size: &mut u64) -> Result<(), String> {
    std::fs::create_dir_all(to).map_err(|e| e.to_string())?;
    for e in std::fs::read_dir(from).map_err(|e| e.to_string())?.flatten() {
        let kind = e.file_type().map_err(|e| e.to_string())?;
        if kind.is_dir() {
            copy_folder(&e.path(), &to.join(e.file_name()), size)?;
        } else if kind.is_file() {
            *size += e.metadata().map_or(0, |m| m.len());
            if *size > MAX_SIZE {
                return Err("it is too large".into());
            }
            std::fs::copy(e.path(), to.join(e.file_name())).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn unzip(file: &Path, to: &Path) -> Result<(), String> {
    let f = std::fs::File::open(file).map_err(|e| e.to_string())?;
    let mut z = zip::ZipArchive::new(std::io::BufReader::new(f)).map_err(|_| "this is not a plugin file")?;
    let mut left = MAX_SIZE;
    for i in 0..z.len() {
        let e = z.by_index(i).map_err(|_| "the file is damaged")?;
        let path = e.enclosed_name().ok_or("the file has a bad path in it")?;
        let path = to.join(path);
        if e.is_dir() {
            std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
            continue;
        }
        if let Some(d) = path.parent() {
            std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
        }
        let mut out = std::fs::File::create(&path).map_err(|e| e.to_string())?;
        let n = std::io::copy(&mut e.take(left + 1), &mut out).map_err(|_| "the file is damaged")?;
        left = left.checked_sub(n).ok_or("it is too large")?;
    }
    Ok(())
}

/// "owner/name" out of the address of a GitHub project.
fn github_project(url: &str) -> Option<String> {
    let rest = url.trim().strip_prefix("https://github.com/").or(url.trim().strip_prefix("github.com/"))?;
    let mut parts = rest.split(['/', '?', '#']);
    let (owner, name) = (parts.next()?, parts.next()?.trim_end_matches(".git"));
    let fine = |s: &str| !s.is_empty() && !s.starts_with('.') && s.bytes().all(|c| c.is_ascii_alphanumeric() || b"-._".contains(&c));
    (fine(owner) && fine(name)).then(|| format!("{owner}/{name}"))
}

/// The plugin file in what GitHub says about a release.
fn release_file(release: &Value) -> Option<String> {
    let (here, others) = if cfg!(windows) { ("win", ["mac", "darwin", "osx", "linux"]) } else if cfg!(target_os = "macos") { ("mac", ["win", "windows", "linux", "ubuntu"]) } else { ("linux", ["win", "windows", "mac", "darwin"]) };
    let files = release["assets"].as_array()?.iter().filter_map(|a| Some((a["name"].as_str()?.to_ascii_lowercase(), a["browser_download_url"].as_str()?)));
    let files = files.filter(|(n, u)| u.starts_with("https://") && (n.ends_with(".streamdeckplugin") || n.ends_with(".zip") && (n.contains("plugin") || n.contains("streamdeck"))));
    // whole words only: "darwin" has "win" in it
    let says = |n: &str, w: &str| n.split(|c: char| !c.is_ascii_alphabetic()).any(|p| p == w || p == format!("{w}os") || p == format!("{w}dows"));
    files
        .map(|(n, u)| (n.ends_with(".streamdeckplugin") as u8 * 2 + says(&n, here) as u8, others.iter().any(|o| says(&n, o)), u))
        .filter(|(_, other, _)| !other)
        .max_by_key(|(points, ..)| *points)
        .map(|(_, _, u)| u.to_string())
}

/// The line for this computer in the list of checksums of a Node.js version: (checksum, file).
fn node_file(sums: &str) -> Option<(String, String)> {
    let arch = if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" };
    let want = if cfg!(windows) { format!("win-{arch}/node.exe") } else { format!("-{}-{arch}.tar.gz", if cfg!(target_os = "macos") { "darwin" } else { "linux" }) };
    let line = sums.lines().find(|l| l.ends_with(&want))?;
    let (sum, name) = line.split_once(char::is_whitespace)?;
    Some((sum.to_string(), name.trim().to_string()))
}

fn random_id() -> Result<String, String> {
    crate::wifi::random::<16>().map(|b| crate::wifi::hex(&b))
}

fn encode_path(p: &str) -> String {
    p.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-._/~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

fn decode_path(p: &str) -> Option<String> {
    String::from_utf8(decode_percent(p)).ok()
}

fn decode_percent(p: &str) -> Vec<u8> {
    let b = p.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let code = (b[i] == b'%').then(|| b.get(i + 1..i + 3)).flatten().and_then(|h| u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok());
        out.push(code.unwrap_or(b[i]));
        i += if code.is_some() { 3 } else { 1 };
    }
    out
}

fn mime(p: &Path) -> &'static str {
    match p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).as_deref() {
        Some("html" | "htm") => "text/html; charset=utf-8",
        Some("js" | "mjs") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("gif") => "image/gif",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        _ => "application/octet-stream",
    }
}

/// One text message from the server side of a WebSocket.
fn frame(text: &str) -> Vec<u8> {
    let n = text.len();
    let mut f = vec![0x81];
    match n {
        0..=125 => f.push(n as u8),
        126..=65535 => {
            f.push(126);
            f.extend((n as u16).to_be_bytes());
        }
        _ => {
            f.push(127);
            f.extend((n as u64).to_be_bytes());
        }
    }
    f.extend_from_slice(text.as_bytes());
    f
}

/// Reading and writing happen on different threads.
struct Pipe {
    r: TcpStream,
    w: Arc<Mutex<TcpStream>>,
}

impl Read for Pipe {
    fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> {
        self.r.read(b)
    }
}

impl Write for Pipe {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        self.w.lock().unwrap().write_all(b).map(|_| b.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

// ---------------- what is running ----------------

#[derive(Clone, Default, PartialEq)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub connected: bool,
    pub grid: crate::config::Grid,
}

impl Device {
    fn info(&self) -> Value {
        json!({ "name": self.name, "size": { "columns": self.grid.cols, "rows": self.grid.rows }, "type": 0 })
    }
}

impl Plugin {
    fn info(&self, all: &[Device]) -> Value {
        let devices: Vec<Value> = all.iter().filter(|d| d.connected).map(|d| { let mut i = d.info(); i["id"] = json!(d.id); i }).collect();
        json!({
            "application": {
                "font": if cfg!(windows) { "Segoe UI" } else { "Arial" }, "language": "en",
                "platform": if cfg!(windows) { "windows" } else if cfg!(target_os = "macos") { "mac" } else { "linux" }, "platformVersion": "10",
                // plugins compare this with the version of the message format they need, so it is that version
                "version": "7.1.0.0",
            },
            "colors": {
                "buttonMouseOverBackgroundColor": "#464646FF", "buttonPressedBackgroundColor": "#303030FF", "buttonPressedBorderColor": "#646464FF",
                "buttonPressedTextColor": "#969696FF", "highlightColor": "#2F6FEBFF",
            },
            "devicePixelRatio": 2,
            "devices": devices,
            "plugin": { "uuid": self.id, "version": self.manifest.version },
        })
    }
}

fn spot(at: &At) -> Value {
    if at.1 >= DIAL {
        json!({ "column": at.1 - DIAL, "row": 0 })
    } else {
        let (c, r) = crate::config::cell(at.1);
        json!({ "column": c, "row": r })
    }
}

/// An action of a plugin on a key or dial.
#[derive(Clone, PartialEq)]
pub struct Use {
    pub plugin: String,
    pub action: String,
    pub settings: Value,
}

struct Running {
    uuid: String,
    /// Ends the program, and everything it started, when dropped.
    _group: crate::system::Group,
    out: Option<Sender<String>>,
    since: Instant,
    crashes: u32,
}

/// What a plugin made of a key. `None` in a map key means every state.
#[derive(Default)]
pub struct Drawn {
    state: u8,
    images: HashMap<Option<u8>, RgbaImage>,
    titles: HashMap<Option<u8>, String>,
    /// Goes up with every change.
    pub version: u64,
}

/// Something only the engine can do.
pub enum Effect {
    Settings(At, Value),
    Flash(At, bool),
    Problem(String),
    /// The list of plugins or their states changed.
    List,
}

pub struct Host {
    all: Arc<Plugins>,
    running: HashMap<String, Running>,
    /// Gave up on these until something changes.
    failed: HashSet<String>,
    wanted: BTreeSet<String>,
    /// Every plugin action in the setup.
    known: BTreeMap<At, Use>,
    shown: BTreeMap<At, Use>,
    drawn: HashMap<At, (Use, Drawn)>,
    devices: Vec<Device>,
    /// On which deck each action is.
    places: BTreeMap<At, String>,
    page: Option<(String, Sender<String>)>,
    count: u64,
    /// A key that was pressed, to send its release to the same action.
    down: HashMap<u32, (At, Use)>,
}

impl Host {
    pub fn new(all: Arc<Plugins>) -> Host {
        Host { all, running: HashMap::new(), failed: HashSet::new(), wanted: BTreeSet::new(), known: BTreeMap::new(), shown: BTreeMap::new(), drawn: HashMap::new(), devices: Vec::new(), places: BTreeMap::new(), page: None, count: 0, down: HashMap::new() }
    }

    fn send(&self, plugin: &str, v: Value) {
        if let Some(out) = self.running.get(plugin).and_then(|r| r.out.as_ref()) {
            let _ = out.send(v.to_string());
        }
    }

    fn event(&self, name: &str, at: &At, u: &Use, more: Value) -> Value {
        let mut payload = json!({
            "settings": u.settings, "coordinates": spot(at), "controller": if at.1 >= DIAL { "Encoder" } else { "Keypad" },
            "state": self.state(at), "isInMultiAction": false, "resources": {},
        });
        if let (Some(p), Some(m)) = (payload.as_object_mut(), more.as_object()) {
            p.extend(m.clone());
        }
        json!({ "event": name, "action": u.action, "context": context(at), "device": self.device_at(&context(at)), "payload": payload })
    }

    /// Runs the plugins behind these actions, and no others.
    pub fn use_(&mut self, all: BTreeMap<At, Use>) -> Vec<Effect> {
        let ids = all.values().map(|u| u.plugin.clone()).collect();
        self.known = all;
        self.want(ids)
    }

    fn want(&mut self, ids: BTreeSet<String>) -> Vec<Effect> {
        let mut out = Vec::new();
        let stop: Vec<String> = self.running.keys().filter(|id| !ids.contains(*id)).cloned().collect();
        for id in &stop {
            self.stop(id);
        }
        self.wanted = ids;
        for id in self.wanted.clone() {
            if !self.running.contains_key(&id) && !self.failed.contains(&id) {
                out.extend(self.start(&id, 0));
            }
        }
        if !stop.is_empty() {
            out.push(Effect::List);
        }
        out
    }

    /// Installed, removed or asked to try again.
    pub fn changed(&mut self) -> Vec<Effect> {
        self.failed.clear();
        let w = self.wanted.clone();
        let mut out = self.want(w);
        out.push(Effect::List);
        out
    }

    pub fn stop(&mut self, id: &str) {
        if let Some(r) = self.running.remove(id) {
            self.all.guests.lock().unwrap().remove(&r.uuid);
        }
        self.all.set_state(id, false, "");
        self.drawn.retain(|_, (u, _)| u.plugin != id);
    }

    fn start(&mut self, id: &str, crashes: u32) -> Vec<Effect> {
        let Some(p) = self.all.get(id) else { return Vec::new() };
        match self.launch(&p, crashes) {
            Ok(()) => {
                self.all.set_state(id, true, "");
                vec![Effect::List]
            }
            Err(e) => {
                self.failed.insert(id.to_string());
                self.all.set_state(id, false, &e);
                vec![Effect::List, Effect::Problem(format!("The plugin {} could not start: {e}", p.manifest.name))]
            }
        }
    }

    fn launch(&mut self, p: &Plugin, crashes: u32) -> Result<(), String> {
        let code = p.code()?;
        let port = self.all.serve()?;
        let uuid = random_id()?;
        let js = code.extension().is_some_and(|e| ["js", "mjs", "cjs"].iter().any(|x| e.eq_ignore_ascii_case(x)));
        let mut c = if js {
            let mut c = std::process::Command::new(self.all.node());
            c.args(["--enable-source-maps", "--no-global-search-paths"]).arg(&code);
            c
        } else {
            std::process::Command::new(&code)
        };
        c.args(["-port", &port.to_string(), "-pluginUUID", &uuid, "-registerEvent", "registerPlugin", "-info", &p.info(&self.devices).to_string()]);
        use std::process::Stdio;
        c.current_dir(&p.root).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        self.all.guests.lock().unwrap().insert(uuid.clone(), Guest::Plugin(p.id.clone()));
        let started = crate::system::Group::start(&mut c);
        let (group, mut child) = started.map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound if js => "it needs Node.js. Press \"Get Node.js\" under Plugins in the deck settings".to_string(),
            _ => e.to_string(),
        })?;
        let (tx, id, u) = (self.all.tx.clone(), p.id.clone(), uuid.clone());
        std::thread::spawn(move || {
            let how = child.wait().map(|s| s.to_string()).unwrap_or_default();
            let _ = tx.send(Cmd::Plugin(Said::Exited(u, id, how)));
        });
        self.running.insert(p.id.clone(), Running { uuid, _group: group, out: None, since: Instant::now(), crashes });
        Ok(())
    }

    fn device_at(&self, context: &str) -> String {
        let at = at_of(context);
        at.and_then(|a| self.places.get(&a)).or(self.devices.first().map(|d| &d.id)).cloned().unwrap_or_default()
    }

    /// The decks that are connected now.
    pub fn set_devices(&mut self, now: Vec<Device>) {
        if now == self.devices {
            return;
        }
        let before = std::mem::replace(&mut self.devices, now);
        let gone = before.iter().filter(|d| !self.devices.iter().any(|n| n.id == d.id)).map(|d| Device { connected: false, ..d.clone() });
        let new = self.devices.iter().filter(|d| !before.iter().any(|b| b.id == d.id)).cloned();
        for d in gone.chain(new) {
            for id in self.running.keys() {
                self.send(id, Self::device_event(&d));
            }
        }
    }

    fn device_event(d: &Device) -> Value {
        if d.connected {
            json!({ "event": "deviceDidConnect", "device": d.id, "deviceInfo": d.info() })
        } else {
            json!({ "event": "deviceDidDisconnect", "device": d.id })
        }
    }

    /// The plugin actions on the deck's screen now.
    pub fn show(&mut self, now: BTreeMap<At, Use>, places: BTreeMap<At, String>) {
        self.places = places;
        if now == self.shown {
            return;
        }
        let before = std::mem::replace(&mut self.shown, now);
        let same = |a: &Use, b: &Use| a.plugin == b.plugin && a.action == b.action;
        for (at, u) in &before {
            if !self.shown.get(at).is_some_and(|n| same(n, u)) {
                self.send(&u.plugin, self.event("willDisappear", at, u, json!({})));
            }
        }
        for (at, u) in self.shown.clone() {
            // what was drawn for other settings no longer counts
            self.drawn.retain(|a, (d, _)| *a != at || *d == u);
            match before.get(&at) {
                Some(b) if same(b, &u) => {
                    if b.settings != u.settings {
                        self.send(&u.plugin, self.event("didReceiveSettings", &at, &u, json!({})));
                    }
                }
                _ => self.send(&u.plugin, self.event("willAppear", &at, &u, json!({}))),
            }
        }
    }

    pub fn installed(&self, id: &str) -> bool {
        self.all.list.lock().unwrap().contains_key(id)
    }

    pub fn problem(&self, id: &str) -> Option<String> {
        self.all.list.lock().unwrap().get(id).map(|p| p.error.clone()).filter(|e| !e.is_empty())
    }

    pub fn is_shown(&self, at: &At) -> bool {
        self.shown.contains_key(at)
    }

    /// A key or a dial's switch. `id` is the deck's number for it.
    pub fn press(&mut self, id: u32, down: bool, at: Option<&At>) {
        let (at, u) = match at.filter(|_| down) {
            Some(at) => {
                let Some(u) = self.shown.get(at).cloned() else { return };
                self.down.insert(id, (at.clone(), u.clone()));
                (at.clone(), u)
            }
            None => {
                let Some(x) = self.down.remove(&id) else { return };
                x
            }
        };
        let name = match (at.1 >= DIAL, down) {
            (true, true) => "dialDown",
            (true, false) => "dialUp",
            (false, true) => "keyDown",
            (false, false) => "keyUp",
        };
        self.send(&u.plugin, self.event(name, &at, &u, json!({})));
        // an action with two states switches by itself, unless its plugin wants to do that
        if !down && at.1 < DIAL {
            let p = self.all.get(&u.plugin);
            if p.as_ref().and_then(|p| p.action(&u.action)).is_some_and(|a| a.states.len() == 2 && !a.disable_automatic_states) {
                let s = self.state(&at) ^ 1;
                self.draw(&at, |d| d.state = s);
            }
        }
    }

    pub fn turn(&mut self, at: &At, ticks: i32, pressed: bool) {
        if let Some(u) = self.shown.get(at) {
            self.send(&u.plugin, self.event("dialRotate", at, u, json!({ "ticks": ticks, "pressed": pressed })));
        }
    }

    pub fn state(&self, at: &At) -> u8 {
        self.drawn.get(at).map_or(0, |d| d.1.state)
    }

    fn draw(&mut self, at: &At, f: impl FnOnce(&mut Drawn)) {
        let Some(u) = self.shown.get(at).cloned() else { return };
        self.count += 1;
        let d = &mut self.drawn.entry(at.clone()).or_insert_with(|| (u, Drawn::default())).1;
        f(d);
        d.version = self.count;
    }

    pub fn version(&self, at: &At) -> u64 {
        self.drawn.get(at).map_or(0, |d| d.1.version)
    }

    /// What a key shows now: its picture and text. The user's own picture and title go before these.
    pub fn look(&self, at: &At) -> Face {
        let Some(u) = self.shown.get(at) else { return Face::default() };
        let p = self.all.get(&u.plugin);
        let state = self.state(at);
        let m = p.as_ref().and_then(|p| p.action(&u.action)).and_then(|a| a.states.get(state as usize).or(a.states.first())).cloned().unwrap_or_default();
        let d = self.drawn.get(at).map(|d| &d.1);
        let image = d.and_then(|d| d.images.get(&Some(state)).or_else(|| d.images.get(&None)).cloned());
        let title = d.and_then(|d| d.titles.get(&Some(state)).or_else(|| d.titles.get(&None)).cloned());
        let size = m.font_size.as_f64().or_else(|| m.font_size.as_str().and_then(|s| s.parse().ok())).unwrap_or(12.0);
        Face {
            image: image.or_else(|| p.as_ref().and_then(|p| p.picture(&m.image)).and_then(|(b, _)| render::any_picture(&b))),
            title: if m.show_title == Some(false) { String::new() } else { title.unwrap_or(m.title) },
            pos: if m.title_alignment.is_empty() { "middle".into() } else { m.title_alignment },
            color: if m.title_color.is_empty() { "#ffffff".into() } else { m.title_color },
            size: (size as f32 / 72.0).clamp(0.08, 0.5),
        }
    }

    pub fn hear(&mut self, s: Said) -> Vec<Effect> {
        match s {
            Said::Hello(uuid, Guest::Plugin(id), out) => {
                if let Some(r) = self.running.get_mut(&id).filter(|r| r.uuid == uuid) {
                    r.out = Some(out);
                    for d in &self.devices {
                        self.send(&id, Self::device_event(d));
                    }
                    for (at, u) in self.shown.iter().filter(|(_, u)| u.plugin == id) {
                        self.send(&id, self.event("willAppear", at, u, json!({})));
                    }
                }
                Vec::new()
            }
            Said::Hello(uuid, Guest::Page { plugin, context, action, .. }, out) => {
                self.page = Some((uuid, out));
                self.send(&plugin, json!({ "event": "propertyInspectorDidAppear", "action": action, "context": context, "device": self.device_at(&context) }));
                Vec::new()
            }
            Said::Bye(uuid, Guest::Page { plugin, context, action, .. }) => {
                if self.page.as_ref().is_some_and(|p| p.0 == uuid) {
                    self.page = None;
                }
                self.send(&plugin, json!({ "event": "propertyInspectorDidDisappear", "action": action, "context": context, "device": self.device_at(&context) }));
                Vec::new()
            }
            Said::Bye(uuid, Guest::Plugin(id)) => {
                if let Some(r) = self.running.get_mut(&id).filter(|r| r.uuid == uuid) {
                    r.out = None;
                }
                Vec::new()
            }
            Said::Exited(uuid, id, how) => {
                let Some(r) = self.running.get(&id).filter(|r| r.uuid == uuid) else { return Vec::new() };
                let crashes = if r.since.elapsed() > Duration::from_secs(60) { 1 } else { r.crashes + 1 };
                self.all.log(&id, &format!("the plugin ended ({how})"));
                self.stop(&id);
                if crashes < 4 {
                    return self.start(&id, crashes);
                }
                self.failed.insert(id.clone());
                self.all.set_state(&id, false, "it keeps stopping");
                let name = self.all.get(&id).map(|p| p.manifest.name).unwrap_or_default();
                vec![Effect::List, Effect::Problem(format!("The plugin {name} keeps stopping, so it was switched off"))]
            }
            Said::Message(uuid, Guest::Plugin(id), v) => {
                if self.running.get(&id).is_some_and(|r| r.uuid == uuid) {
                    self.command(&id, None, &v)
                } else {
                    Vec::new()
                }
            }
            Said::Message(_, Guest::Page { plugin, context, .. }, v) => self.command(&plugin, Some(&context), &v),
        }
    }

    /// `page`: it came from the settings page of this context, not from the plugin itself.
    fn command(&mut self, plugin: &str, page: Option<&str>, v: &Value) -> Vec<Effect> {
        let p = &v["payload"];
        let name = v["event"].as_str().unwrap_or("");
        let target = page.or_else(|| v["context"].as_str()).unwrap_or("").to_string();
        let to_page = |me: &Host, v: Value| {
            if let Some((_, out)) = &me.page {
                let _ = out.send(v.to_string());
            }
        };
        match name {
            "getGlobalSettings" | "setGlobalSettings" => {
                let set = name == "setGlobalSettings";
                if set && p.is_object() {
                    let _ = std::fs::write(self.all.globals(plugin), p.to_string());
                }
                let mut e = json!({ "event": "didReceiveGlobalSettings", "payload": { "settings": self.all.global_settings(plugin) } });
                if let (Some(i), false) = (v.get("id"), set) {
                    e["id"] = i.clone();
                }
                // whoever asked gets the answer; a change goes to the other side
                if set != page.is_some() { to_page(self, e) } else { self.send(plugin, e) }
                return Vec::new();
            }
            "logMessage" => {
                self.all.log(plugin, p["message"].as_str().unwrap_or(""));
                return Vec::new();
            }
            "openUrl" => {
                let url = p["url"].as_str().unwrap_or("");
                if url.starts_with("https://") || url.starts_with("http://") {
                    let _ = open::that_detached(url);
                }
                return Vec::new();
            }
            _ => {}
        }
        // the rest is about one key, which must belong to this plugin
        let Some(at) = at_of(&target) else { return Vec::new() };
        let Some(this) = self.shown.get(&at).or_else(|| self.known.get(&at)).filter(|u| u.plugin == plugin).cloned() else { return Vec::new() };
        let state = p["state"].as_u64().map(|s| s.min(9) as u8);
        match name {
            "setSettings" if p.is_object() => {
                if let Some(u) = self.known.get_mut(&at) {
                    u.settings = p.clone();
                }
                if let Some(u) = self.shown.get_mut(&at) {
                    u.settings = p.clone();
                    if let Some(d) = self.drawn.get_mut(&at) {
                        d.0.settings = p.clone();
                    }
                }
                let now = Use { settings: p.clone(), ..this };
                let e = self.event("didReceiveSettings", &at, &now, json!({}));
                if page.is_some() { self.send(plugin, e) } else { to_page(self, e) }
                return vec![Effect::Settings(at, p.clone())];
            }
            "getSettings" | "getResources" => {
                let mut e = self.event(if name == "getSettings" { "didReceiveSettings" } else { "didReceiveResources" }, &at, &this, json!({}));
                if let Some(i) = v.get("id") {
                    e["id"] = i.clone();
                }
                if page.is_some() { to_page(self, e) } else { self.send(plugin, e) }
            }
            "sendToPlugin" => {
                self.send(plugin, json!({ "event": "sendToPlugin", "action": this.action, "context": target, "payload": p }));
            }
            "sendToPropertyInspector" => {
                to_page(self, json!({ "event": "sendToPropertyInspector", "action": this.action, "context": target, "payload": p }));
            }
            // target 2 is only the program's window
            "setTitle" if p["target"].as_u64() != Some(2) => {
                let t = p["title"].as_str().map(String::from);
                self.draw(&at, |d| set(&mut d.titles, state, t));
            }
            "setImage" if p["target"].as_u64() != Some(2) => {
                let i = p["image"].as_str().filter(|i| !i.is_empty()).and_then(|i| self.image(plugin, i));
                self.draw(&at, |d| set(&mut d.images, state, i));
            }
            "setState" => {
                if let Some(s) = state.filter(|s| *s != self.state(&at)) {
                    self.draw(&at, |d| d.state = s);
                }
            }
            "showOk" => return vec![Effect::Flash(at, true)],
            "showAlert" => return vec![Effect::Flash(at, false)],
            _ => {}
        }
        Vec::new()
    }

    /// An image as plugins send it: a data URL, SVG text, or a file of the plugin.
    fn image(&self, plugin: &str, i: &str) -> Option<RgbaImage> {
        if i.len() > 8_000_000 {
            return None;
        }
        if let Some(rest) = i.strip_prefix("data:") {
            use base64::Engine as _;
            let (kind, data) = rest.split_once(',')?;
            let data = decode_percent(data);
            let bytes = if kind.contains("base64") {
                let clean: Vec<u8> = data.into_iter().filter(|b| !b.is_ascii_whitespace()).collect();
                base64::engine::general_purpose::STANDARD.decode(clean).ok()?
            } else {
                data
            };
            return render::any_picture(&bytes);
        }
        if i.trim_start().starts_with('<') {
            return render::any_picture(i.as_bytes());
        }
        render::any_picture(&self.all.get(plugin)?.picture(i)?.0)
    }
}

fn set<T>(map: &mut HashMap<Option<u8>, T>, state: Option<u8>, v: Option<T>) {
    if state.is_none() {
        map.clear();
    }
    match v {
        Some(v) => drop(map.insert(state, v)),
        None => drop(map.remove(&state)),
    }
}

#[derive(Default)]
pub struct Face {
    pub image: Option<RgbaImage>,
    pub title: String,
    pub pos: String,
    pub color: String,
    /// Height of the letters, as a part of the key.
    pub size: f32,
}

pub fn empty_settings() -> Value {
    Value::Object(Map::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_stay_inside() {
        let r = Path::new("root");
        assert!(inside(r, "a/b.png").is_some() && inside(r, "./a").is_some());
        for bad in ["", "../x", "a/../../x", "/etc/x", "C:\\x", "..\\x"] {
            assert!(inside(r, bad).is_none() || !cfg!(windows), "{bad}");
        }
        assert_eq!(decode_path("a%20b/c.html").unwrap(), "a b/c.html");
        assert_eq!(at_of(&context(&("ab12".into(), 101))), Some(("ab12".into(), 101)));
    }

    #[test]
    fn finds_files_on_the_web() {
        assert_eq!(github_project("https://github.com/a-b/c.d/releases"), Some("a-b/c.d".into()));
        assert_eq!(github_project("https://github.com/a/b.git"), Some("a/b".into()));
        for bad in ["https://github.com/a", "https://example.com/a/b", "https://github.com/../x", "http://github.com/a/b"] {
            assert_eq!(github_project(bad), None, "{bad}");
        }
        let get = |names: &[&str]| release_file(&json!({ "assets": names.iter().map(|n| json!({ "name": n, "browser_download_url": format!("https://x/{n}") })).collect::<Vec<_>>() }));
        let other = if cfg!(windows) { "a.b.mac.streamDeckPlugin" } else { "a.b.windows.streamDeckPlugin" };
        assert_eq!(get(&[other, "a.b.streamDeckPlugin", "x.vsix", "plugin.zip"]), Some("https://x/a.b.streamDeckPlugin".into()));
        assert_eq!(get(&["a.streamDeckPlugin.zip"]), Some("https://x/a.streamDeckPlugin.zip".into()));
        assert_eq!(get(&[other, "source.zip"]), None);
    }

    /// Fetches Elgato's open processor example and Node.js, and only looks at them. Runs on GitHub's computers.
    #[test]
    #[ignore]
    fn gets_from_the_web() {
        let dir = std::env::temp_dir().join(format!("macdeck-test-{}", new_id()));
        let p = Plugins::new(dir.clone(), channel().0);
        let got = p.get_from_web("https://github.com/elgatosf/streamdeck-cpu/releases/download/1.2/com.elgato.cpu.streamDeckPlugin");
        if cfg!(target_os = "linux") {
            // there is no Linux version of it, and the app has to say so
            assert_eq!(got.map(|_| ()).unwrap_err(), "it is not made for this kind of computer");
        } else {
            let (file, l) = got.unwrap();
            p.install(&file).unwrap();
            println!("{} {}, {} actions", l.name, l.version, l.actions.len());
            assert_eq!(p.listed().len(), 1);
        }
        p.get_node().unwrap();
        let v = std::process::Command::new(p.node()).arg("--version").output().unwrap();
        println!("node {}", String::from_utf8_lossy(&v.stdout));
        assert!(p.node().is_absolute() && v.status.success());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn refuses_strangers() {
        let dir = std::env::temp_dir().join(format!("macdeck-test-{}", new_id()));
        let (tx, rx) = channel();
        let p = Plugins::new(dir.clone(), tx);
        let port = p.serve().unwrap();
        p.guests.lock().unwrap().insert("right".into(), Guest::Plugin("x".into()));
        for (uuid, welcome) in [("wrong", false), ("right", true)] {
            let (mut ws, _) = tungstenite::connect(format!("ws://127.0.0.1:{port}")).unwrap();
            ws.send(tungstenite::Message::text(json!({ "event": "registerPlugin", "uuid": uuid }).to_string())).unwrap();
            assert_eq!(rx.recv_timeout(Duration::from_millis(500)).is_ok(), welcome);
        }
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.write_all(b"GET /ui/right/manifest.json HTTP/1.1\r\n\r\n").unwrap();
        let mut t = String::new();
        s.read_to_string(&mut t).unwrap();
        assert!(t.starts_with("HTTP/1.1 404"));
        let _ = std::fs::remove_dir_all(dir);
    }
}
