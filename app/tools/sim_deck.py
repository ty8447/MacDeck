#!/usr/bin/env python3
"""A pretend Mac Deck for testing the app without hardware. Speaks PROTOCOL.md over TCP.

    python sim_deck.py 7788                         (then in another shell)
    MACDECK_SIM=127.0.0.1:7788 cargo run --features sim

It logs every message with a timestamp and takes commands on stdin or from a file given as the second
argument (read as it grows): "press 1", "release 1", "tap 1", "dial 1 +2", "unplug", "state".
Its storage lasts until it exits, so "unplug" tests reconnecting.

Firmware 0.6 and later also get a Wi-Fi side (ports 47820 and 47821, needs the "cryptography" package) and the
safe update. "nextbad" makes the next update fail its trial. Set MACDECK_SIM_CABLE to a file name for the app: the cable is
plugged in while that file exists.

SIM_GRID="5 5 2" makes it a deck with 5 columns, 5 rows and 2 dials, SIM_LAYOUT="120 48 560 384 84 84" places the keys.
"""
import hashlib
import hmac
import json
import os
import socket
import struct
import sys
import threading
import time
import zlib

NAMES = {1: "HELLO", 6: "BRIGHTNESS", 7: "SET_ACTION", 8: "SET_MODE", 9: "RUN_ACTION", 0x0B: "SETTINGS", 0x0D: "SAVE_ICON",
         0x0E: "SHOW_PAGE", 0x0F: "DELETE", 0x10: "ANIM_BEGIN", 0x11: "ANIM_FRAME", 0x12: "ANIM_PLAY", 0x13: "SET_META", 0x14: "GET_META", 5: "FILL", 2: "IMAGE", 0x18: "SET_STATES", 0x19: "FLASH", 0x15: "SET_LAYOUT", 0x17: "GET_CAPS", 0x1A: "FW_BEGIN", 0x1B: "FW_DATA", 0x1C: "FW_END", 0x1D: "NET_SETUP", 0x1E: "PAGE_ACTIONS"}
COLS, ROWS, DIALS = map(int, os.environ.get("SIM_GRID", "5 3 2").split())
KEYS = COLS * ROWS
T0 = time.time()


def log(*a):
    print(f"{time.time() - T0:8.3f}", *a, flush=True)


def crc16(data, crc=0xFFFF):
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc


class Secure:
    """The deck's end of the encrypted connection, with the same recv and sendall as a socket."""

    def __init__(self, conn, key):
        from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
        self.conn, self.raw, self.inn, self.out = conn, b"", 0, 0
        a = self.exact(20)
        assert a[:4] == b"MDW1"
        d = os.urandom(16)
        mac = lambda label: hmac.new(key, label + a[4:] + d, hashlib.sha256).digest()
        conn.sendall(d + mac(b"deck")[:16])
        if self.exact(16) != mac(b"app")[:16]:
            raise OSError("wrong key")
        self.rx, self.tx = ChaCha20Poly1305(mac(b"app to deck")), ChaCha20Poly1305(mac(b"deck to app"))

    def exact(self, n):
        while len(self.raw) < n:
            d = self.conn.recv(65536)
            if not d:
                raise OSError("closed")
            self.raw += d
        r, self.raw = self.raw[:n], self.raw[n:]
        return r

    def recv(self, _):
        h = self.exact(2)
        n = struct.unpack("<H", h)[0]
        assert 0 < n <= 1024
        self.inn += 1
        return self.rx.decrypt(struct.pack("<QI", self.inn - 1, 0), self.exact(n + 16), h)

    def sendall(self, data):
        for i in range(0, len(data), 1024):
            part = data[i:i + 1024]
            h = struct.pack("<H", len(part))
            self.conn.sendall(h + self.tx.encrypt(struct.pack("<QI", self.out, 0), part, h))
            self.out += 1

    def shutdown(self, how):
        self.conn.shutdown(how)


class Sim:
    def __init__(self):
        self.version = sys.argv[3] if len(sys.argv) > 3 else "0.4.0"
        self.net, self.fw, self.trial_end, self.rolled_back, self.next_bad, self.usb = None, None, 0, False, False, False
        self.net_at = 0
        self.icons, self.anims, self.meta, self.page, self.mode = {}, {}, b"", 0, 0
        self.layout = list(map(int, os.environ.get("SIM_LAYOUT", "93 91 609 296 100 100").split()))
        self.live = {}
        self.actions, self.conn, self.lock = {}, None, threading.Lock()
        self.pages, self.back = {}, []   # firmware 0.10: the actions of every page, pages shown before

    def send(self, t, seq, p=b""):
        body = struct.pack("<BBI", t, seq, len(p)) + p
        with self.lock:
            if self.conn:
                try:
                    self.conn.sendall(b"MD" + body + struct.pack("<H", crc16(body)))
                except OSError:
                    pass

    def handle(self, t, seq, p):
        st, note = 0, ""
        if t == 1:
            used = sum(map(len, self.icons.values())) + sum(sum(map(len, a)) for a in self.anims.values())
            self.send(0x81, seq, bytes([1, COLS, ROWS, DIALS, self.layout[4], 0, self.layout[5], 0]) + struct.pack("<II", 8388608, used) + bytes([self.mode, 0, 0, 0, 0, self.page]) + self.version.encode())
        elif t == 8:
            self.mode = p[0]
        elif t == 7:
            assert p[0] < max(16, KEYS) + 3 * DIALS
            self.actions[p[0]] = p[1:]
        elif t == 0x0D:
            w, h = struct.unpack("<HH", p[2:6])
            st = 0 if len(p) == 6 + w * h * 2 and w <= self.layout[4] and h <= self.layout[5] else 2
            assert p[1] & 0x7F < KEYS
            self.icons[p[0], p[1]] = p[6:]
            self.anims.pop((p[0], p[1]), None)
            note = f"page {p[0]} key {(p[1] & 0x7F) + 1}" + (" second look" if p[1] & 0x80 else "")
            time.sleep(0.15)  # about what the real deck takes
        elif t == 0x1E and self.modern((0, 10)):
            slots, i = [], 1
            while i < len(p):
                slots.append(bytes(p[i + 1:i + 1 + p[i]]))
                i += 1 + p[i]
            self.pages[p[0]] = slots
            note = f"page {p[0]}: " + ", ".join(f"{n + 1}={a.hex()}" for n, a in enumerate(slots) if a)
        elif t == 0x0E:
            self.page = p[0]
            note = f"page {p[0]}"
        elif t == 0x0F:
            for d in (self.icons, self.anims):
                for k in [k for k in d if p[0] in (0xFF, k[0]) and p[1] in (0xFF, k[1]) or p[0] == k[0] and p[1] + 0x80 == k[1]]:
                    del d[k]
            note = f"page {p[0]} key {p[1]}"
        elif t == 0x10:
            self.icons.pop((p[0], p[1]), None)
            self.anims[p[0], p[1]] = []
        elif t == 0x11:
            x, y, w, h = struct.unpack("<HHHH", p[4:12])
            st = 0 if len(p) == 12 + w * h * 2 and x + w <= self.layout[4] and y + h <= self.layout[5] else 2
            self.anims[p[0], p[1]].append(p[2:])
        elif t == 0x13:
            st = 0 if len(p) <= (32768 if KEYS > 32 else 16384 if KEYS > 15 else 8192) else 2
            if st == 0:
                self.meta = bytes(p)
            note = f"{len(p)} bytes"
        elif t == 0x14:
            self.send(0x82, seq, self.meta)
        elif t == 2:
            w, h = struct.unpack("<HH", p[2:6])
            st = 0 if len(p) == 6 + w * h * 2 and p[0] < KEYS else 2
            self.live[p[0]] = p[6:]
            note = f"key {p[0] + 1}"
        elif t == 0x18:
            assert len(p) == (9 if KEYS > 32 else 5 if KEYS > 16 else 3)
            note = f"page {p[0]} on: {[k + 1 for k in range(KEYS) if int.from_bytes(p[1:], 'little') >> k & 1]}"
        elif t in (0x0B, 6):
            note = p.hex(" ")
        elif t == 0x19:
            note = f"key {p[0] + 1} color {p[1] | p[2] << 8:04x} {p[3] | p[4] << 8} ms"
        elif t == 5:
            note = f"key {p[0] + 1} color {p[2] | p[3] << 8:04x}"
        elif t == 0x15:
            self.layout = list(struct.unpack("<6h", p))
            note = str(self.layout)
        elif t == 0x17:
            self.send(0x84, seq, json.dumps(dict(
                model=os.environ.get("SIM_MODEL", "Simulated deck"), id=os.environ.get("SIM_ID", "SIM"), cols=COLS, rows=ROWS, dials=DIALS, dial_buttons="optional", states=True, midi=self.modern((0, 9)), page_actions=self.modern((0, 10)), dial_modes=4 if self.modern((0, 11)) else 0, layout=self.layout, **(dict(
                    links=["usb", "wifi"], wifi="off" if not self.net else "joining" if time.time() < self.net_at or self.net[0] == "wrong" else "joined",
                    address="127.0.0.1" if self.net and time.time() > self.net_at else "", safe_update=True, rolled_back=self.rolled_back,
                    trial=time.time() < self.trial_end) if self.modern() else dict(links=["usb"])))).encode())
        elif t == 9:
            note = p.hex(" ") if p[1] != 3 else repr(bytes(p[2:]))
        elif t == 0x1D:
            if len(p) == 1:
                self.net = None
            else:
                n = p[33]
                self.net, self.net_at = (p[34:34 + n].decode(), bytes(p[1:33])), time.time() + 3
                assert len(p) == 35 + n + p[34 + n]
                note = f"network {self.net[0]}, password of {p[34 + n]} characters"
        elif t == 0x1A:
            self.fw = [struct.unpack("<II", p), b""]
            note = str(self.fw[0])
        elif t == 0x1B:
            st = 0 if struct.unpack("<I", p[:4])[0] == len(self.fw[1]) else 4
            self.fw[1] += p[4:]
            time.sleep(0.05)
        elif t == 0x1C:
            (size, crc), d = self.fw
            st = 0 if len(d) == size and zlib.crc32(d) == crc and d[:4] != b"MDW1" else 3
            note = f"{len(d)} bytes"
            if st == 0:
                threading.Thread(target=self.restart, daemon=True).start()
        elif t not in NAMES:
            st = 5
        if t not in (7, 0x11, 0x1B):
            log(NAMES.get(t, hex(t)), note, f"status={st}" if st else "")
        self.send(0x80, seq, bytes([t, st]))

    def modern(self, than=(0, 6)):
        return tuple(map(int, self.version.split("."))) >= than

    def restart(self):
        time.sleep(0.3)
        bad, self.next_bad = self.next_bad, False
        if not bad:
            self.version, self.trial_end = "9.9.9", time.time() + 8
        self.rolled_back = bad
        log("the new version", "fails: back to " + self.version if bad else "runs")
        if self.conn:
            self.conn.shutdown(socket.SHUT_RDWR)

    def serve(self, port, wifi=False):
        srv = socket.create_server(("127.0.0.1", port))
        while True:
            conn, _ = srv.accept()
            if wifi:
                if not self.net or self.usb:
                    conn.close()
                    continue
                try:
                    conn = Secure(conn, self.net[1])
                except OSError as e:
                    log("Wi-Fi refused:", e)
                    continue
            else:
                self.usb = True
                if self.conn:
                    self.conn.shutdown(socket.SHUT_RDWR)
                    time.sleep(0.3)
            self.conn = conn
            log("app connected", "by Wi-Fi" if wifi else "by cable")
            buf = b""
            try:
                while True:
                    d = self.conn.recv(65536)
                    if not d:
                        break
                    buf += d
                    while len(buf) >= 8:
                        assert buf[:2] == b"MD", buf[:8]
                        t, seq, n = struct.unpack("<BBI", buf[2:8])
                        if len(buf) < 10 + n:
                            break
                        assert crc16(buf[2:8 + n]) == struct.unpack("<H", buf[8 + n:10 + n])[0]
                        p, buf = buf[8:8 + n], buf[10 + n:]
                        self.handle(t, seq, p)
            except OSError:
                pass
            if not wifi:
                self.usb = False
            self.conn, self.mode = None, 0
            if self.page not in self.pages:
                self.page = 0
            log("app gone")

    def command(self, line):
        w = line.split()
        if not w:
            return
        log(">", line.strip())
        if w[0] in ("press", "tap"):
            self.send(0x90, 0, bytes([int(w[1]) - 1, 1]))
            a = (self.pages.get(self.page) or [b""] * KEYS)[int(w[1]) - 1] if not (self.conn and self.mode) else b""
            if a[:1] == b"\x05":   # alone, a page key changes the page as the firmware does
                if a[1] == 1:
                    to = self.back.pop() if self.back else a[2] if a[2] < 64 else self.page
                else:
                    self.back, to = (self.back + [self.page])[-8:], a[2]
                self.page = to
                log("alone: page", to)
        if w[0] == "tap":
            time.sleep(0.05)
        if w[0] in ("release", "tap"):
            self.send(0x90, 0, bytes([int(w[1]) - 1, 0]))
        if w[0] == "dial":
            self.send(0x91, 0, struct.pack("<Bb", int(w[1]) - 1, int(w[2])))
        if w[0] == "push":
            for d in (1, 0):
                self.send(0x92, 0, bytes([int(w[1]) - 1, d]))
        if w[0] in ("pushdown", "pushup"):
            self.send(0x92, 0, bytes([int(w[1]) - 1, w[0] == "pushdown"]))
        if w[0] == "midi":  # a program sends to the deck: "midi 90 5e 7f"
            self.send(0x93, 0, bytes.fromhex("".join(w[1:])))
        if w[0] == "nextbad":
            self.next_bad = True
        if w[0] == "unplug" and self.conn:
            self.conn.shutdown(socket.SHUT_RDWR)
        if w[0] == "dump":  # write what live text was drawn, as raw RGB565
            for k, d in self.live.items():
                open(f"{line.split(None, 1)[1].strip()}{k + 1}.565", "wb").write(d)
        if w[0] == "state":
            log("page", self.page, "mode", self.mode, "icons", sorted((a, b + 1) for a, b in self.icons),
                "anims", {(a, b + 1): len(f) for (a, b), f in self.anims.items()}, "actions", {k: v.hex() for k, v in self.actions.items() if v[0]})


if __name__ == "__main__":
    sim = Sim()
    threading.Thread(target=sim.serve, args=(int(sys.argv[1]),), daemon=True).start()
    if sim.modern():
        threading.Thread(target=sim.serve, args=(47820, True), daemon=True).start()
    src = open(sys.argv[2]) if len(sys.argv) > 2 else sys.stdin
    while True:
        line = src.readline()
        if line:
            sim.command(line)
        else:
            time.sleep(0.05)
