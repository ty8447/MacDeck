//! Bluetooth to a V4: the same framed messages as over USB, through the deck's own GATT service (PROTOCOL.md,
//! "Bluetooth"). Inside it runs the same encrypted session as Wi-Fi (wifi.rs), with a key the app gave the deck over
//! USB. Only decks that were once connected by cable are looked for. Bluetooth is slow, so pictures are not stored this way.
use btleplug::api::{Central, Characteristic, Manager as _, Peripheral as _, ScanFilter, WriteType};
use btleplug::platform::{Manager, Peripheral};
use futures_util::StreamExt;
use std::collections::{BTreeMap, VecDeque};
use std::io::{Error, ErrorKind};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use uuid::Uuid;

const SERVICE: Uuid = Uuid::from_u128(0x6d640001_6d61_6364_6563_6b0000000001);
const RX: Uuid = Uuid::from_u128(0x6d640002_6d61_6364_6563_6b0000000001);
const TX: Uuid = Uuid::from_u128(0x6d640003_6d61_6364_6563_6b0000000001);

/// V4 decks seen by cable: the key of their Bluetooth link, by serial number. In a file of its own, next to the Wi-Fi pairs,
/// so the key is never in an export.
pub type Known = BTreeMap<String, String>;

pub fn load(file: &Path) -> Known {
    std::fs::read(file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn save(file: &Path, k: &Known) -> Result<(), String> {
    std::fs::write(file, serde_json::to_vec_pretty(k).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// The name a deck shows over Bluetooth, from its serial number (the controller's first MAC address). Its Bluetooth
/// address is that one plus 2, and the name ends with the last two bytes of it.
pub fn name_of(id: &str) -> Option<String> {
    if id.len() != 12 {
        return None;
    }
    let mac = u64::from_str_radix(id, 16).ok()?;
    let bt = (mac & !0xFF) | ((mac + 2) & 0xFF); // the last byte goes up by two, without a carry
    Some(format!("Mac Deck {:04X}", bt & 0xFFFF))
}

fn runtime() -> &'static tokio::runtime::Runtime {
    static RT: std::sync::OnceLock<tokio::runtime::Runtime> = std::sync::OnceLock::new();
    RT.get_or_init(|| tokio::runtime::Builder::new_multi_thread().worker_threads(1).enable_all().build().expect("runtime"))
}

pub struct Ble {
    peripheral: Peripheral,
    rx: Characteristic,
    inbox: Mutex<Receiver<Vec<u8>>>,
    left: Mutex<VecDeque<u8>>,
    open: Arc<AtomicBool>,
}

impl Ble {
    /// Blocks until something arrives, for at most 30 s.
    pub fn read(&self, buf: &mut [u8]) -> std::io::Result<usize> {
        let mut left = self.left.lock().unwrap();
        if left.is_empty() {
            match self.inbox.lock().unwrap().recv_timeout(Duration::from_secs(30)) {
                Ok(v) => left.extend(v),
                Err(RecvTimeoutError::Timeout) if self.open.load(Ordering::Relaxed) => return Err(ErrorKind::TimedOut.into()),
                Err(_) => return Err(ErrorKind::BrokenPipe.into()),
            }
        }
        let n = buf.len().min(left.len());
        for (i, b) in left.drain(..n).enumerate() {
            buf[i] = b;
        }
        Ok(n)
    }

    pub fn write_all(&self, data: &[u8]) -> std::io::Result<()> {
        if !self.open.load(Ordering::Relaxed) {
            return Err(ErrorKind::BrokenPipe.into());
        }
        // with a reply for each part: slower, but works whatever packet size the computer agreed on
        for part in data.chunks(500) {
            runtime().block_on(self.peripheral.write(&self.rx, part, WriteType::WithResponse)).map_err(|e| Error::other(e.to_string()))?;
        }
        Ok(())
    }

    pub fn close(&self) {
        self.open.store(false, Ordering::Relaxed);
        let _ = runtime().block_on(self.peripheral.disconnect());
    }
}

/// Looks for a known deck that is not connected some other way, for a few seconds, and connects to the first one found.
pub fn reach(known: &Known) -> Option<(Ble, String)> {
    let names: Vec<(String, String)> = known.keys().filter_map(|id| Some((name_of(id)?, id.clone()))).collect();
    if names.is_empty() {
        return None;
    }
    runtime().block_on(async {
        let manager = Manager::new().await.ok()?;
        let adapter = manager.adapters().await.ok()?.into_iter().next()?;
        adapter.start_scan(ScanFilter { services: vec![SERVICE] }).await.ok()?;
        tokio::time::sleep(Duration::from_secs(3)).await;
        let _ = adapter.stop_scan().await;
        for p in adapter.peripherals().await.ok()? {
            let Some(props) = p.properties().await.ok().flatten() else { continue };
            let Some(id) = props.local_name.as_ref().and_then(|n| names.iter().find(|(want, _)| want == n)).map(|x| x.1.clone()) else { continue };
            if p.connect().await.is_err() || p.discover_services().await.is_err() {
                continue;
            }
            let chars = p.characteristics();
            let (Some(rx), Some(tx)) = (chars.iter().find(|c| c.uuid == RX).cloned(), chars.iter().find(|c| c.uuid == TX).cloned()) else {
                let _ = p.disconnect().await;
                continue;
            };
            // the first use of the encrypted service lets the computer pair, if it has not yet
            if p.subscribe(&tx).await.is_err() {
                let _ = p.disconnect().await;
                continue;
            }
            let Ok(mut stream) = p.notifications().await else { continue };
            let (send, inbox) = channel();
            let open = Arc::new(AtomicBool::new(true));
            let still = open.clone();
            tokio::spawn(async move {
                while let Some(n) = stream.next().await {
                    if n.uuid == TX && send.send(n.value).is_err() {
                        break;
                    }
                }
                still.store(false, Ordering::Relaxed);
            });
            return Some((Ble { peripheral: p, rx, inbox: Mutex::new(inbox), left: Mutex::new(VecDeque::new()), open }, id));
        }
        None
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bluetooth_names() {
        assert_eq!(name_of("3485180A1B2C").as_deref(), Some("Mac Deck 1B2E"));
        assert_eq!(name_of("3485180A1BFF").as_deref(), Some("Mac Deck 1B01"));
        assert_eq!(name_of("E661"), None);
    }
}
