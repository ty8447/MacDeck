//! Controls OBS Studio through its own WebSocket server (Tools > WebSocket Server Settings, OBS 28+).
//! It connects for one request and hangs up again, so it costs nothing while no key is pressed.
use crate::config::Obs;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::collections::{HashMap, VecDeque};
use std::sync::mpsc::{Receiver, RecvTimeoutError, TryRecvError};
use std::time::Duration;
use tungstenite::{Message, WebSocket};

pub struct Client {
    ws: WebSocket<TcpStream>,
    /// Events that arrived while waiting for an answer.
    events: VecDeque<Value>,
}

fn answer(password: &str, salt: &str, challenge: &str) -> String {
    let secret = STANDARD.encode(Sha256::digest(format!("{password}{salt}")));
    STANDARD.encode(Sha256::digest(format!("{secret}{challenge}")))
}

impl Client {
    pub fn connect(cfg: &Obs) -> Result<Client, String> {
        Self::subscribe(cfg, 0)
    }

    fn subscribe(cfg: &Obs, events: u32) -> Result<Client, String> {
        let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, cfg.port));
        let off = "OBS is not answering. Start OBS and turn on Tools > WebSocket Server Settings";
        let tcp = TcpStream::connect_timeout(&addr, Duration::from_millis(1000)).map_err(|_| off)?;
        let wait = Some(Duration::from_secs(3));
        tcp.set_read_timeout(wait).and_then(|_| tcp.set_write_timeout(wait)).map_err(|e| e.to_string())?;
        let (ws, _) = tungstenite::client(format!("ws://127.0.0.1:{}", cfg.port), tcp).map_err(|e| format!("OBS refused the connection: {e}"))?;
        let mut c = Client { ws, events: VecDeque::new() };
        let hello = c.read(0)?;
        let mut d = json!({ "rpcVersion": 1, "eventSubscriptions": events });
        if let (Some(salt), Some(challenge)) = (hello["authentication"]["salt"].as_str(), hello["authentication"]["challenge"].as_str()) {
            d["authentication"] = answer(&cfg.password, salt, challenge).into();
        }
        c.send(1, d)?;
        c.read(2).map_err(|_| "OBS did not accept the password. Check it in Deck settings")?;
        Ok(c)
    }

    fn send(&mut self, op: u8, d: Value) -> Result<(), String> {
        self.ws.send(Message::text(json!({ "op": op, "d": d }).to_string())).map_err(|e| e.to_string())
    }

    /// The next message of this kind; others are skipped.
    fn read(&mut self, op: u8) -> Result<Value, String> {
        loop {
            match self.ws.read().map_err(|e| e.to_string())? {
                Message::Text(t) => {
                    let mut v: Value = serde_json::from_str(&t).map_err(|e| e.to_string())?;
                    if v["op"] == op {
                        return Ok(v["d"].take());
                    }
                    if v["op"] == 5 {
                        self.events.push_back(v["d"].take());
                    }
                }
                Message::Close(_) => return Err("OBS closed the connection".into()),
                _ => {}
            }
        }
    }

    pub fn request(&mut self, kind: &str, data: Value) -> Result<Value, String> {
        self.send(6, json!({ "requestType": kind, "requestId": "1", "requestData": data }))?;
        let mut r = self.read(7)?;
        if r["requestStatus"]["result"] == true {
            return Ok(r["responseData"].take());
        }
        Err(format!("OBS: {}", r["requestStatus"]["comment"].as_str().unwrap_or("it could not do that right now")))
    }

    /// The next event, or None if nothing happened for a while.
    fn next_event(&mut self) -> Result<Option<Value>, String> {
        if let Some(e) = self.events.pop_front() {
            return Ok(Some(e));
        }
        match self.ws.read() {
            Ok(Message::Text(t)) => {
                let mut v: Value = serde_json::from_str(&t).map_err(|e| e.to_string())?;
                Ok((v["op"] == 5).then(|| v["d"].take()))
            }
            Ok(Message::Close(_)) => Err("closed".into()),
            Ok(_) => Ok(None),
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    fn names(&mut self, kind: &str, list: &str, field: &str) -> Vec<String> {
        let r = self.request(kind, json!({})).unwrap_or_default();
        r[list].as_array().into_iter().flatten().filter_map(|x| x[field].as_str().map(str::to_string)).collect()
    }
}

/// `op` is one of the names the editor offers; `name` is a scene or an audio source.
pub fn run(cfg: &Obs, op: &str, name: &str) -> Result<(), String> {
    let (kind, data) = match op {
        "record" => ("ToggleRecord", json!({})),
        "pause" => ("ToggleRecordPause", json!({})),
        "stream" => ("ToggleStream", json!({})),
        "virtual_cam" => ("ToggleVirtualCam", json!({})),
        "save_replay" => ("SaveReplayBuffer", json!({})),
        "scene" => ("SetCurrentProgramScene", json!({ "sceneName": name })),
        "mute" => ("ToggleInputMute", json!({ "inputName": name })),
        _ => return Err(format!("unknown OBS action {op}")),
    };
    Client::connect(cfg)?.request(kind, data).map(|_| ())
}

/// What OBS is doing, for keys that show it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Live {
    pub recording: bool,
    pub paused: bool,
    pub streaming: bool,
    pub virtual_cam: bool,
    pub scene: String,
    pub muted: HashMap<String, bool>,
}

impl Live {
    /// Is this action's thing on? None if it has no on and off.
    pub fn is_on(&self, op: &str, name: &str) -> Option<bool> {
        Some(match op {
            "record" => self.recording,
            "pause" => self.paused,
            "stream" => self.streaming,
            "virtual_cam" => self.virtual_cam,
            "scene" => !name.is_empty() && self.scene == name,
            "mute" => self.muted.get(name).copied().unwrap_or(false),
            _ => return None,
        })
    }

    fn event(&mut self, kind: &str, d: &Value) {
        let on = d["outputActive"] == true;
        match kind {
            "RecordStateChanged" => {
                self.recording = on;
                self.paused = on && match d["outputState"].as_str() {
                    Some("OBS_WEBSOCKET_OUTPUT_PAUSED") => true,
                    Some("OBS_WEBSOCKET_OUTPUT_RESUMED") => false,
                    _ => self.paused,
                };
            }
            "StreamStateChanged" => self.streaming = on,
            "VirtualcamStateChanged" => self.virtual_cam = on,
            "CurrentProgramSceneChanged" => self.scene = d["sceneName"].as_str().unwrap_or_default().into(),
            "InputMuteStateChanged" => {
                self.muted.insert(d["inputName"].as_str().unwrap_or_default().into(), d["inputMuted"] == true);
            }
            _ => {}
        }
    }

    fn read(c: &mut Client, inputs: &[String]) -> Live {
        // an answer can be an error, for example when there is no virtual camera: that counts as off
        let mut ask = |kind: &str, data: Value| c.request(kind, data).unwrap_or_default();
        let rec = ask("GetRecordStatus", json!({}));
        Live {
            recording: rec["outputActive"] == true,
            paused: rec["outputPaused"] == true,
            streaming: ask("GetStreamStatus", json!({}))["outputActive"] == true,
            virtual_cam: ask("GetVirtualCamStatus", json!({}))["outputActive"] == true,
            scene: ask("GetCurrentProgramScene", json!({}))["currentProgramSceneName"].as_str().unwrap_or_default().into(),
            muted: inputs.iter().map(|i| (i.clone(), ask("GetInputMute", json!({ "inputName": i }))["inputMuted"] == true)).collect(),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Want {
    pub obs: Obs,
    /// Audio sources whose mute state some key shows.
    pub inputs: Vec<String>,
}

/// Follows OBS for as long as something is wanted; without that it sleeps. OBS sends changes by itself.
/// While OBS is closed it looks for it every 5 seconds.
pub fn watch(wants: Receiver<Option<Want>>, tell: impl Fn(Option<Live>)) {
    let mut want: Option<Want> = None;
    loop {
        // only the newest wish counts
        while let Ok(w) = wants.try_recv() {
            want = w;
        }
        let Some(w) = &want else {
            match wants.recv() {
                Ok(n) => want = n,
                Err(_) => return,
            }
            continue;
        };
        let mut wait = 5;
        match Client::subscribe(&w.obs, 4 | 8 | 64) {
            // scenes, inputs, outputs
            Ok(mut c) => {
                let mut live = Live::read(&mut c, &w.inputs);
                tell(Some(live.clone()));
                let _ = c.ws.get_ref().set_read_timeout(Some(Duration::from_secs(1)));
                let next = loop {
                    match wants.try_recv() {
                        Ok(n) => break Some(n),
                        Err(TryRecvError::Disconnected) => return,
                        Err(TryRecvError::Empty) => {}
                    }
                    match c.next_event() {
                        Ok(Some(e)) => {
                            live.event(e["eventType"].as_str().unwrap_or_default(), &e["eventData"]);
                            tell(Some(live.clone()));
                        }
                        Ok(None) => {}
                        Err(_) => break None,
                    }
                };
                tell(None);
                if let Some(n) = next {
                    want = n;
                    continue;
                }
            }
            Err(e) if e.contains("password") => wait = 60, // do not knock over and over with a wrong one
            Err(_) => {}
        }
        match wants.recv_timeout(Duration::from_secs(wait)) {
            Ok(n) => want = n,
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

#[derive(serde::Serialize)]
pub struct Lists {
    scenes: Vec<String>,
    inputs: Vec<String>,
}

pub fn lists(cfg: &Obs) -> Result<Lists, String> {
    let mut c = Client::connect(cfg)?;
    Ok(Lists { scenes: c.names("GetSceneList", "scenes", "sceneName"), inputs: c.names("GetInputList", "inputs", "inputName") })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A stand-in for OBS that checks the login and answers two requests.
    #[test]
    fn logs_in_and_sends_requests() {
        let srv = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = srv.local_addr().unwrap().port();
        let t = std::thread::spawn(move || {
            let mut seen = Vec::new();
            for _ in 0..3 {
                let mut ws = tungstenite::accept(srv.accept().unwrap().0).unwrap();
                ws.send(Message::text(r#"{"op":0,"d":{"rpcVersion":1,"authentication":{"challenge":"c","salt":"s"}}}"#)).unwrap();
                let id: Value = serde_json::from_str(ws.read().unwrap().to_text().unwrap()).unwrap();
                if id["d"]["authentication"] != answer("pw", "s", "c") {
                    let _ = ws.close(None);
                    let _ = ws.flush();
                    continue;
                }
                ws.send(Message::text(r#"{"op":2,"d":{"negotiatedRpcVersion":1}}"#)).unwrap();
                let r: Value = serde_json::from_str(ws.read().unwrap().to_text().unwrap()).unwrap();
                let ok = r["d"]["requestType"] == "ToggleRecord";
                ws.send(Message::text(json!({"op":7,"d":{"requestStatus":{"result":ok,"code":100,"comment":"no such source"}}}).to_string())).unwrap();
                seen.push(r["d"].clone());
            }
            seen
        });
        let good = Obs { port, password: "pw".into() };
        assert_eq!(run(&good, "record", ""), Ok(()));
        assert_eq!(run(&good, "mute", "Mic/Aux"), Err("OBS: no such source".into()));
        assert!(run(&Obs { port, password: "wrong".into() }, "record", "").unwrap_err().contains("password"));
        assert_eq!(t.join().unwrap()[1]["requestData"]["inputName"], "Mic/Aux");
    }

    /// A stand-in OBS that answers the first questions, then reports changes and hangs up.
    #[test]
    fn follows_changes() {
        let srv = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = srv.local_addr().unwrap().port();
        std::thread::spawn(move || {
            let mut ws = tungstenite::accept(srv.accept().unwrap().0).unwrap();
            let say = |ws: &mut WebSocket<TcpStream>, v: Value| ws.send(Message::text(v.to_string())).unwrap();
            say(&mut ws, json!({"op":0,"d":{"rpcVersion":1}}));
            ws.read().unwrap();
            say(&mut ws, json!({"op":2,"d":{}}));
            let event = |kind: &str, d: Value| json!({"op":5,"d":{"eventType":kind,"eventData":d}});
            for n in 0..5 {
                let r: Value = serde_json::from_str(ws.read().unwrap().to_text().unwrap()).unwrap();
                let (ok, data) = match r["d"]["requestType"].as_str().unwrap() {
                    "GetCurrentProgramScene" => (true, json!({"currentProgramSceneName":"Game"})),
                    "GetInputMute" => (true, json!({"inputMuted":true})),
                    "GetVirtualCamStatus" => (false, json!({})),
                    _ => (true, json!({"outputActive":false})),
                };
                if n == 1 {
                    // in the middle of the questions: must not get lost
                    say(&mut ws, event("RecordStateChanged", json!({"outputActive":true,"outputState":"OBS_WEBSOCKET_OUTPUT_STARTED"})));
                }
                say(&mut ws, json!({"op":7,"d":{"requestStatus":{"result":ok},"responseData":data}}));
            }
            std::thread::sleep(Duration::from_millis(1300)); // longer than one read waits
            say(&mut ws, event("RecordStateChanged", json!({"outputActive":true,"outputState":"OBS_WEBSOCKET_OUTPUT_PAUSED"})));
            say(&mut ws, event("CurrentProgramSceneChanged", json!({"sceneName":"Talk"})));
            say(&mut ws, event("InputMuteStateChanged", json!({"inputName":"Mic","inputMuted":false})));
        });
        let (wtx, wrx) = std::sync::mpsc::channel();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || watch(wrx, move |l| drop(tx.send(l))));
        wtx.send(Some(Want { obs: Obs { port, password: String::new() }, inputs: vec!["Mic".into()] })).unwrap();
        let got = || rx.recv_timeout(Duration::from_secs(5)).unwrap();
        let first = got().unwrap();
        assert_eq!((first.recording, first.scene.as_str(), first.is_on("mute", "Mic")), (false, "Game", Some(true)));
        assert!(got().unwrap().recording);
        assert_eq!(got().unwrap().is_on("pause", ""), Some(true));
        assert_eq!(got().unwrap().is_on("scene", "Talk"), Some(true));
        assert_eq!(got().unwrap().is_on("mute", "Mic"), Some(false));
        assert_eq!(got(), None); // hung up
    }
}
