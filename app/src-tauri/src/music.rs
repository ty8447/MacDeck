//! MIDI and OSC: what music programs, lighting consoles and show control understand.
//! The deck itself is a MIDI device on the USB port (firmware 0.9). This file is for other MIDI ports and for OSC.
use crate::config::Action;
use std::collections::HashMap;
use std::net::{ToSocketAddrs, UdpSocket};

/// A MIDI message while the key goes down, and one for when it goes up again. Empty if there is nothing to send.
pub fn midi(kind: &str, mode: &str, channel: u8, number: u8, value: u8, step: i32) -> (Vec<u8>, Vec<u8>) {
    let (ch, n, v) = (channel.clamp(1, 16) - 1, number & 0x7F, value & 0x7F);
    match kind {
        "program" => (vec![0xC0 | ch, n], vec![]),
        "control" => match mode {
            "hold" => (vec![0xB0 | ch, n, v], vec![0xB0 | ch, n, 0]),
            // as Mackie controllers do: how far, and 64 more to the left
            "relative" => (vec![0xB0 | ch, n, step.unsigned_abs().clamp(1, 63) as u8 + if step < 0 { 64 } else { 0 }], vec![]),
            _ => (vec![0xB0 | ch, n, v], vec![]),
        },
        _ => (vec![0x90 | ch, n, v], vec![0x80 | ch, n, 0]),
    }
}

/// The same for the deck: three bytes each, see PROTOCOL.md.
pub fn midi_blob(down: &[u8], up: &[u8]) -> Vec<u8> {
    let mut b = vec![4];
    for m in [down, up] {
        b.extend((0..3).map(|i| m.get(i).copied().unwrap_or(0)));
    }
    b
}

/// Which note or control a message is about, and its value now.
pub fn midi_value(m: &[u8]) -> Option<((bool, u8, u8), u8)> {
    let [s, n, v] = m else { return None };
    match s & 0xF0 {
        0x90 => Some(((false, s & 15, *n), *v)),
        0x80 => Some(((false, s & 15, *n), 0)),
        0xB0 => Some(((true, s & 15, *n), *v)),
        _ => None,
    }
}

/// The same for an action that has such a value.
pub fn midi_of(a: &Action) -> Option<(bool, u8, u8)> {
    match a {
        Action::Midi { kind, channel, number, .. } if kind != "program" => Some((kind == "control", channel.clamp(&1, &16) - 1, number & 0x7F)),
        _ => None,
    }
}

/// Other MIDI ports, opened when first used.
#[derive(Default)]
pub struct Ports {
    open: HashMap<String, midir::MidiOutputConnection>,
}

impl Ports {
    pub fn names() -> Vec<String> {
        let Ok(m) = midir::MidiOutput::new("Mac Deck") else { return vec![] };
        m.ports().iter().filter_map(|p| m.port_name(p).ok()).collect()
    }

    pub fn send(&mut self, port: &str, msg: &[u8]) -> Result<(), String> {
        if msg.is_empty() {
            return Ok(());
        }
        if let Some(c) = self.open.get_mut(port) {
            if c.send(msg).is_ok() {
                return Ok(());
            }
            // unplugged and back: open it again
            self.open.remove(port);
        }
        let m = midir::MidiOutput::new("Mac Deck").map_err(|e| e.to_string())?;
        let p = m.ports().into_iter().find(|p| m.port_name(p).is_ok_and(|n| n == port)).ok_or(format!("The MIDI port \"{port}\" is not there"))?;
        let mut c = m.connect(&p, "Mac Deck").map_err(|_| format!("The MIDI port \"{port}\" is used by another program"))?;
        let r = c.send(msg).map_err(|e| e.to_string());
        self.open.insert(port.into(), c);
        r
    }
}

/// An OSC message. Arguments are separated by spaces: 1 is a whole number, 1.0 one with decimals, "in quotes" a text.
pub fn osc(address: &str, args: &str) -> Result<Vec<u8>, String> {
    let address = address.trim();
    if !address.starts_with('/') || address.contains([' ', '#', ',']) {
        return Err("An OSC address starts with / and has no spaces".into());
    }
    fn text(out: &mut Vec<u8>, s: &str) {
        out.extend(s.bytes().filter(|b| *b != 0));
        out.push(0);
        while out.len() % 4 != 0 {
            out.push(0);
        }
    }
    let (mut tags, mut data) = (String::from(","), Vec::new());
    let mut rest = args.trim();
    while !rest.is_empty() {
        let (word, quoted, after) = match rest.strip_prefix('"') {
            Some(r) => {
                let end = r.find('"').ok_or("A quote is missing in the OSC values")?;
                (&r[..end], true, &r[end + 1..])
            }
            None => {
                let end = rest.find(char::is_whitespace).unwrap_or(rest.len());
                (&rest[..end], false, &rest[end..])
            }
        };
        if let (false, Ok(i)) = (quoted, word.parse::<i32>()) {
            tags.push('i');
            data.extend(i.to_be_bytes());
        } else if let (false, true, Ok(f)) = (quoted, word.starts_with(|c: char| c.is_ascii_digit() || "+-.".contains(c)), word.parse::<f32>()) {
            tags.push('f');
            data.extend(f.to_be_bytes());
        } else if !quoted && (word == "true" || word == "false") {
            tags.push(if word == "true" { 'T' } else { 'F' });
        } else {
            tags.push('s');
            text(&mut data, word);
        }
        rest = after.trim_start();
    }
    let mut out = Vec::new();
    text(&mut out, address);
    text(&mut out, &tags);
    out.extend(data);
    Ok(out)
}

pub fn osc_send(host: &str, port: u16, packet: &[u8]) -> Result<(), String> {
    let host = if host.trim().is_empty() { "127.0.0.1" } else { host.trim() };
    let to = (host, port).to_socket_addrs().ok().and_then(|mut a| a.find(|a| a.is_ipv4())).ok_or(format!("\"{host}\" was not found on the network"))?;
    let s = UdpSocket::bind("0.0.0.0:0").map_err(|e| e.to_string())?;
    // some programs listen to the whole network
    let _ = s.set_broadcast(true);
    s.send_to(packet, to).map(|_| ()).map_err(|e| format!("The OSC message could not be sent: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn osc_messages() {
        assert_eq!(osc("/go", "").unwrap(), b"/go\0,\0\0\0");
        assert_eq!(osc("/a/b", "1 0.5").unwrap(), b"/a/b\0\0\0\0,if\0\x00\x00\x00\x01\x3f\x00\x00\x00");
        assert_eq!(osc("/cmd", "\"Go+ Sequence 1\"").unwrap(), b"/cmd\0\0\0\0,s\0\0Go+ Sequence 1\0\0");
        assert_eq!(osc("/x", "true nan").unwrap(), b"/x\0\0,Ts\0nan\0");
        assert!(osc("go", "").is_err());
        assert!(osc("/go", "\"open").is_err());
        assert_eq!(osc("/fader/12", "0.25").unwrap().len() % 4, 0);
    }

    #[test]
    fn osc_arrives() {
        let s = UdpSocket::bind("127.0.0.1:0").unwrap();
        osc_send("", s.local_addr().unwrap().port(), &osc("/go", "1.0").unwrap()).unwrap();
        s.set_read_timeout(Some(std::time::Duration::from_secs(2))).unwrap();
        let mut b = [0; 64];
        let n = s.recv(&mut b).unwrap();
        assert_eq!(&b[..n], b"/go\0,f\0\0\x3f\x80\x00\x00");
    }

    #[test]
    fn midi_messages() {
        assert_eq!(midi("note", "", 1, 94, 127, 0), (vec![0x90, 94, 127], vec![0x80, 94, 0]));
        assert_eq!(midi("control", "", 16, 7, 100, 0), (vec![0xBF, 7, 100], vec![]));
        assert_eq!(midi("control", "relative", 1, 16, 0, -2).0, [0xB0, 16, 66]);
        assert_eq!(midi("control", "relative", 1, 16, 0, 1).0, [0xB0, 16, 1]);
        assert_eq!(midi("program", "", 2, 5, 0, 0).0, [0xC1, 5]);
        assert_eq!(midi_blob(&[0xC1, 5], &[]), [4, 0xC1, 5, 0, 0, 0, 0]);
        assert_eq!(midi_value(&[0x90, 94, 0]), Some(((false, 0, 94), 0)));
        assert_eq!(midi_value(&[0xF8]), None);
    }
}
