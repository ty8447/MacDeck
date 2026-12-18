//! The wireless way to a deck: the same messages as over USB, inside an encrypted connection. Both sides
//! prove that they know a random key, which the app gave the deck over the cable. The format is described
//! in MacDeck_Firmware/PROTOCOL.md, "Wi-Fi".
use chacha20poly1305::{aead::AeadInPlace, ChaCha20Poly1305, KeyInit, Nonce, Tag};
use hmac::{Hmac, Mac};
use std::collections::BTreeMap;
use std::io::{Error, ErrorKind, Read, Write};
use std::net::{SocketAddr, TcpStream, UdpSocket};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const TCP_PORT: u16 = 47820;
const UDP_PORT: u16 = 47821;
const RECORD: usize = 1024;

/// A deck this computer may talk to without a cable. The Wi-Fi password is not kept, only the deck has it.
#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
#[serde(default)]
pub struct Pair {
    pub network: String,
    pub key: String,
    /// Where it was last seen.
    pub address: String,
}

/// By the deck's serial number. In a file of its own, so the key is never in an export or in the editor.
pub type Pairs = BTreeMap<String, Pair>;

pub fn load(file: &Path) -> Pairs {
    std::fs::read(file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn save(file: &Path, p: &Pairs) -> Result<(), String> {
    let tmp = file.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(p).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, file).map_err(|e| e.to_string())
}

pub fn random<const N: usize>() -> Result<[u8; N], String> {
    let mut b = [0; N];
    getrandom::fill(&mut b).map_err(|e| e.to_string())?;
    Ok(b)
}

pub fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn unhex(s: &str) -> Option<[u8; 32]> {
    let mut k = [0; 32];
    if s.len() != 64 || !s.is_ascii() {
        return None;
    }
    for (i, b) in k.iter_mut().enumerate() {
        *b = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(k)
}

fn mac(key: &[u8; 32], label: &str, a: &[u8], d: &[u8]) -> Hmac<sha2::Sha256> {
    let mut m = <Hmac<sha2::Sha256> as Mac>::new_from_slice(key).expect("any length fits");
    m.update(label.as_bytes());
    m.update(a);
    m.update(d);
    m
}

struct Seal {
    cipher: ChaCha20Poly1305,
    count: u64,
}

impl Seal {
    fn new(key: &[u8; 32], label: &str, a: &[u8], d: &[u8]) -> Seal {
        Seal { cipher: ChaCha20Poly1305::new(&mac(key, label, a, d).finalize().into_bytes()), count: 0 }
    }

    fn nonce(&mut self) -> Nonce {
        let mut n = [0; 12];
        n[..8].copy_from_slice(&self.count.to_le_bytes());
        self.count += 1;
        n.into()
    }
}

/// What the encrypted records travel over.
pub enum Pipe {
    Tcp(TcpStream),
    Ble(crate::ble::Ble),
}

impl Pipe {
    fn read(&self, buf: &mut [u8]) -> std::io::Result<usize> {
        match self {
            Pipe::Tcp(t) => (&*t).read(buf),
            Pipe::Ble(b) => b.read(buf),
        }
    }
    fn write_all(&self, buf: &[u8]) -> std::io::Result<()> {
        match self {
            Pipe::Tcp(t) => (&*t).write_all(buf),
            Pipe::Ble(b) => b.write_all(buf),
        }
    }
    fn read_exact(&self, buf: &mut [u8]) -> std::io::Result<()> {
        let mut at = 0;
        while at < buf.len() {
            match self.read(&mut buf[at..])? {
                0 => return Err(ErrorKind::BrokenPipe.into()),
                n => at += n,
            }
        }
        Ok(())
    }
    fn shutdown(&self) {
        match self {
            Pipe::Tcp(t) => drop(t.shutdown(std::net::Shutdown::Both)),
            Pipe::Ble(b) => b.close(),
        }
    }
}

pub struct Secure {
    tcp: Pipe,
    closed: AtomicBool,
    rx: Mutex<(Seal, Vec<u8>)>,
    tx: Mutex<Seal>,
}

fn bad(what: &str) -> Error {
    Error::new(ErrorKind::InvalidData, what)
}

impl Secure {
    pub fn connect(at: SocketAddr, pair: &Pair) -> std::io::Result<Secure> {
        let key = unhex(&pair.key).ok_or_else(|| bad("bad key"))?;
        let tcp = TcpStream::connect_timeout(&at, Duration::from_millis(1500))?;
        tcp.set_nodelay(true)?;
        tcp.set_read_timeout(Some(Duration::from_secs(4)))?;
        tcp.set_write_timeout(Some(Duration::from_secs(5)))?;
        let s = Self::over(Pipe::Tcp(tcp.try_clone()?), &key)?;
        // Windows does not end a read that is waiting when the connection is closed on this side
        tcp.set_read_timeout(Some(Duration::from_secs(1)))?;
        Ok(s)
    }

    /// The handshake, over Bluetooth or a connection that is open. The key is the one the deck got over USB.
    pub fn over(pipe: Pipe, key: &[u8; 32]) -> std::io::Result<Secure> {
        let (key, tcp) = (*key, pipe);
        let a: [u8; 16] = random().map_err(Error::other)?;
        tcp.write_all(&[b"MDW1".as_slice(), &a].concat())?;
        let mut r = [0; 32];
        tcp.read_exact(&mut r)?;
        let (d, proof) = r.split_at(16);
        mac(&key, "deck", &a, d).verify_truncated_left(proof).map_err(|_| bad("this is not the deck it claims to be"))?;
        tcp.write_all(&mac(&key, "app", &a, d).finalize().into_bytes()[..16])?;
        Ok(Secure {
            closed: AtomicBool::new(false),
            rx: Mutex::new((Seal::new(&key, "deck to app", &a, d), Vec::new())),
            tx: Mutex::new(Seal::new(&key, "app to deck", &a, d)),
            tcp,
        })
    }

    /// Returns one decrypted record. `buf` must hold at least 1024 bytes.
    pub fn read(&self, buf: &mut [u8]) -> std::io::Result<usize> {
        let mut rx = self.rx.lock().unwrap();
        let (seal, raw) = &mut *rx;
        loop {
            if raw.len() >= 2 {
                let n = u16::from_le_bytes([raw[0], raw[1]]) as usize;
                if n == 0 || n > RECORD {
                    return Err(bad("bad record"));
                }
                if raw.len() >= n + 18 {
                    let mut rec: Vec<u8> = raw.drain(..n + 18).collect();
                    let (head, rest) = rec.split_at_mut(2);
                    let (body, tag) = rest.split_at_mut(n);
                    let nonce = seal.nonce();
                    seal.cipher.decrypt_in_place_detached(&nonce, head, body, Tag::from_slice(tag)).map_err(|_| bad("bad record"))?;
                    buf[..n].copy_from_slice(body);
                    return Ok(n);
                }
            }
            if self.closed.load(Ordering::Relaxed) {
                return Err(ErrorKind::BrokenPipe.into());
            }
            let mut chunk = [0; 2048];
            match self.tcp.read(&mut chunk) {
                Ok(0) => return Err(ErrorKind::BrokenPipe.into()),
                Ok(n) => raw.extend_from_slice(&chunk[..n]),
                Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => return Err(ErrorKind::TimedOut.into()),
                Err(e) => return Err(e),
            }
        }
    }

    pub fn write_all(&self, data: &[u8]) -> std::io::Result<()> {
        let mut seal = self.tx.lock().unwrap();
        let mut out = Vec::with_capacity(data.len() + (data.len() / RECORD + 1) * 18);
        for part in data.chunks(RECORD) {
            let head = (part.len() as u16).to_le_bytes();
            let mut body = part.to_vec();
            let nonce = seal.nonce();
            let tag = seal.cipher.encrypt_in_place_detached(&nonce, &head, &mut body).map_err(|_| bad("encryption failed"))?;
            out.extend_from_slice(&head);
            out.extend_from_slice(&body);
            out.extend_from_slice(&tag);
        }
        // half a message would leave both sides out of step: after an error the connection is over
        self.tcp.write_all(&out).inspect_err(|_| self.close())
    }

    pub fn close(&self) {
        self.closed.store(true, Ordering::Relaxed);
        self.tcp.shutdown();
    }
}

/// Asks the network which decks are there. Returns the address of each, by serial number.
fn search() -> std::io::Result<BTreeMap<String, SocketAddr>> {
    let s = UdpSocket::bind("0.0.0.0:0")?;
    s.set_broadcast(true)?;
    s.set_read_timeout(Some(Duration::from_millis(300)))?;
    let mut found = BTreeMap::new();
    let end = Instant::now() + Duration::from_millis(1200);
    s.send_to(b"MDFIND1", ("255.255.255.255", UDP_PORT))?;
    while Instant::now() < end {
        let mut b = [0; 64];
        if let Ok((n, from)) = s.recv_from(&mut b) {
            if let Some(id) = b[..n].strip_prefix(b"MDDECK1").and_then(|i| std::str::from_utf8(i).ok()) {
                found.insert(id.to_string(), SocketAddr::new(from.ip(), TCP_PORT));
            }
        }
    }
    Ok(found)
}

/// Connects to the first paired deck that answers. Also returns its serial number and address. `look`:
/// search the network for those that are not where they were.
pub fn reach(pairs: &Pairs, look: bool) -> Option<(Secure, String, String)> {
    let open = |id: &str, p: &Pair, at: SocketAddr| Secure::connect(at, p).ok().map(|s| (s, id.to_string(), at.ip().to_string()));
    for (id, p) in pairs {
        if let Some(r) = p.address.parse().ok().and_then(|ip| open(id, p, SocketAddr::new(ip, TCP_PORT))) {
            return Some(r);
        }
    }
    if pairs.is_empty() || !look {
        return None;
    }
    let found = search().unwrap_or_default();
    pairs.iter().find_map(|(id, p)| open(id, p, *found.get(id)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys() {
        let k: [u8; 32] = random().unwrap();
        assert_eq!(unhex(&hex(&k)), Some(k));
        assert_eq!(unhex("12"), None);
    }
}
