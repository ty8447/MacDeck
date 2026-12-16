#!/usr/bin/env python3
"""Mac Deck command-line tool: talks to the deck over USB serial using PROTOCOL.md.

    pip install -r requirements.txt
    python macdeck.py info
    python macdeck.py image 1 picture.png --save
    python macdeck.py fill 2 ff8800 --save
    python macdeck.py action key 3 ctrl+shift+m      (also: media, text, none; dial slots: dial1-left ...)
    python macdeck.py animate 8 spinner.gif --seconds 10
    python macdeck.py listen
"""
import argparse
import struct
import sys
import time

import serial
from serial.tools import list_ports

VID, PIDS = 0x2341, (0x005E, 0x005F)  # 005F once the USB keyboard is active
TILE = 160
STAGES = {1: "boot", 2: "keyboard", 3: "display", 4: "storage", 5: "loading", 6: "drawing icons",
          10: "main loop", 11: "receiving", 12: "input events", 13: "handling a message", 14: "saving", 15: "animation", 20: "input core"}
ACK_TEXT = {0: "ok", 1: "bad CRC", 2: "bad length", 3: "bad argument", 4: "storage error", 5: "unknown message"}


def crc16(data, crc=0xFFFF):
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc


class Deck:
    def __init__(self, port=None):
        port = port or self.find()
        self.ser = serial.Serial(port, 115200, timeout=2)
        self.ser.dtr = True
        self.seq = 0
        self.events = []   # key/dial events that arrived while waiting for an ACK
        time.sleep(0.1)
        self.ser.reset_input_buffer()

    @staticmethod
    def find():
        for p in list_ports.comports():
            if p.vid == VID and p.pid in PIDS:
                return p.device
        sys.exit("Mac Deck not found on USB")

    def send(self, mtype, payload=b""):
        self.seq = (self.seq + 1) & 0xFF
        body = struct.pack("<BBI", mtype, self.seq, len(payload)) + payload
        self.ser.write(b"MD" + body + struct.pack("<H", crc16(body)))
        return self.seq

    def read_frame(self, timeout=2.0):
        # The deadline only applies while waiting for a frame to start. Giving up after reading the
        # first "M" would lose that whole frame: the next call starts mid-frame and cannot resync.
        end = time.time() + timeout
        buf = b""
        while buf or time.time() < end:
            b = self.ser.read(1)
            if not b:
                if buf:
                    return None   # stalled mid-frame for a full serial timeout: give up on it
                continue
            buf = (buf + b)[-2:]
            if buf == b"M":
                continue
            if buf != b"MD":
                buf = b"M" if b == b"M" else b""
                continue
            hdr = self.ser.read(6)
            mtype, seq, n = struct.unpack("<BBI", hdr)
            payload = self.ser.read(n)
            (crc,) = struct.unpack("<H", self.ser.read(2))
            if crc != crc16(hdr + payload):
                continue
            return mtype, seq, payload
        return None

    def request(self, mtype, payload=b"", timeout=3.0):
        """Send and wait for the matching ACK. Returns (status, other frames for this seq)."""
        seq = self.send(mtype, payload)
        extra = []
        end = time.time() + timeout
        while time.time() < end:
            f = self.read_frame(end - time.time())
            if not f:
                break
            t, s, p = f
            if t in (0x90, 0x91):
                self.events.append((t, p))
            elif t == 0x80 and s == seq:
                if p[1]:
                    raise RuntimeError(f"deck refused message 0x{mtype:02X}: {ACK_TEXT.get(p[1], p[1])}")
                return extra
            elif s == seq:
                extra.append((t, p))
        raise TimeoutError(f"no reply to message 0x{mtype:02X}")

    # ---- commands ----
    def info(self):
        (_, p), = [f for f in self.request(0x01) if f[0] == 0x81]
        proto, cols, rows, dials, tw, th, total, used, mode, froze, stage, msg, safe, page = struct.unpack("<BBBBHHIIBBBBBB", p[:22])
        return dict(protocol=proto, cols=cols, rows=rows, dials=dials, tile=(tw, th),
                    storage_total=total, storage_used=used, host_mode=bool(mode), page=page, firmware=p[22:].decode(),
                    last_run_froze=bool(froze), froze_at=STAGES.get(stage, stage) if froze else "-",
                    froze_in_message=f"0x{msg:02X}" if froze and msg else "-", safe_mode=bool(safe))

    def image(self, key, rgb565_be, w, h, save=False):
        self.request(0x02, struct.pack("<BBHH", key, int(save), w, h) + rgb565_be)

    def region(self, key, x, y, w, h, rgb565_be):
        self.request(0x03, struct.pack("<BHHHH", key, x, y, w, h) + rgb565_be)

    def fill_rect(self, key, x, y, w, h, color):
        self.request(0x04, struct.pack("<BHHHHH", key, x, y, w, h, color))

    def fill(self, key, color, save=False):
        self.request(0x05, struct.pack("<BBH", key, int(save), color))

    def brightness(self, level, save=False):
        self.request(0x06, bytes([level, int(save)]))

    def set_action(self, slot, action):
        self.request(0x07, bytes([slot]) + action)

    def set_mode(self, host):
        self.request(0x08, bytes([int(host)]))

    def run_action(self, action, phase=2):
        self.request(0x09, bytes([phase]) + action)

    def clear(self, images=True, actions=False):
        self.request(0x0A, bytes([int(images) | int(actions) << 1]), timeout=10)

    def reboot(self, bootloader=False):
        self.request(0x0C, bytes([int(bootloader)]))

    def settings(self, dial_invert):
        self.request(0x0B, bytes([dial_invert]))


# ---- images ----
def to_rgb565(img):
    """PIL RGB image -> big-endian RGB565 bytes, as the display wants them."""
    raw = img.convert("RGB").tobytes()
    out = bytearray(len(raw) // 3 * 2)
    for i in range(0, len(raw), 3):
        v = (raw[i] >> 3) << 11 | (raw[i + 1] >> 2) << 5 | raw[i + 2] >> 3
        j = i // 3 * 2
        out[j] = v >> 8
        out[j + 1] = v & 0xFF
    return bytes(out)


def load_tile(path, size=TILE):
    from PIL import Image
    img = Image.open(path).convert("RGBA")
    img.thumbnail((size, size), Image.LANCZOS)
    bg = Image.new("RGBA", img.size, (0, 0, 0, 255))
    bg.alpha_composite(img)
    return bg.convert("RGB")


def changed_box(prev, cur):
    """Bounding box of pixels that differ between two frames, or None."""
    from PIL import ImageChops
    return ImageChops.difference(prev, cur).getbbox() if prev is not None else (0, 0) + cur.size


def hex_color(s):
    s = s.lstrip("#")
    r, g, b = int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16)
    return (r >> 3) << 11 | (g >> 2) << 5 | b >> 3


# ---- actions ----
MODS = {"ctrl": 0, "control": 0, "shift": 1, "alt": 2, "option": 2, "opt": 2, "cmd": 3, "win": 3, "gui": 3,
        "super": 3, "meta": 3, "rctrl": 4, "rshift": 5, "ralt": 6, "rcmd": 7, "rwin": 7}
NAMED = {"enter": 0x28, "return": 0x28, "esc": 0x29, "escape": 0x29, "backspace": 0x2A, "tab": 0x2B,
         "space": 0x2C, "minus": 0x2D, "equal": 0x2E, "[": 0x2F, "]": 0x30, "\\": 0x31, ";": 0x33,
         "'": 0x34, "`": 0x35, ",": 0x36, ".": 0x37, "/": 0x38, "capslock": 0x39, "printscreen": 0x46,
         "scrolllock": 0x47, "pause": 0x48, "insert": 0x49, "home": 0x4A, "pageup": 0x4B, "delete": 0x4C,
         "end": 0x4D, "pagedown": 0x4E, "right": 0x4F, "left": 0x50, "down": 0x51, "up": 0x52}
MEDIA = {"volup": 0xE9, "voldown": 0xEA, "mute": 0xE2, "playpause": 0xCD, "next": 0xB5, "prev": 0xB6,
         "stop": 0xB7, "brightup": 0x6F, "brightdown": 0x70}


def key_usage(name):
    n = name.lower()
    if len(n) == 1 and n.isalpha():
        return 0x04 + ord(n) - ord("a")
    if len(n) == 1 and n.isdigit():
        return 0x27 if n == "0" else 0x1E + int(n) - 1
    if n.startswith("f") and n[1:].isdigit() and 1 <= int(n[1:]) <= 24:
        f = int(n[1:])
        return 0x3A + f - 1 if f <= 12 else 0x68 + f - 13
    if n in NAMED:
        return NAMED[n]
    raise ValueError(f"unknown key name: {name}")


def parse_action(kind, value):
    if kind == "none":
        return bytes([0])
    if kind == "key":
        mods, keys = 0, []
        for part in value.split("+"):
            if part.lower() in MODS:
                mods |= 1 << MODS[part.lower()]
            else:
                keys.append(key_usage(part))
        if len(keys) > 6:
            raise ValueError("at most 6 keys plus modifiers")
        return bytes([1, mods] + keys)
    if kind == "media":
        usage = MEDIA[value.lower()] if value.lower() in MEDIA else int(value, 0)
        return struct.pack("<BH", 2, usage)
    if kind == "text":
        data = value.encode("ascii")
        if len(data) > 62:
            raise ValueError("text actions are limited to 62 characters")
        return bytes([3]) + data
    raise ValueError(kind)


def parse_slot(s):
    named = {"dial1-left": 16, "dial1-right": 17, "dial2-left": 18, "dial2-right": 19}
    if s in named:
        return named[s]
    k = int(s)
    if not 1 <= k <= 15:
        raise ValueError("keys are numbered 1-15")
    return k - 1


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("info")
    a = sub.add_parser("image"); a.add_argument("key", type=int); a.add_argument("file"); a.add_argument("--save", action="store_true")
    a = sub.add_parser("fill"); a.add_argument("key", type=int); a.add_argument("color"); a.add_argument("--save", action="store_true")
    a = sub.add_parser("brightness"); a.add_argument("level", type=int); a.add_argument("--save", action="store_true")
    a = sub.add_parser("action"); a.add_argument("kind", choices=["key", "media", "text", "none"]); a.add_argument("slot"); a.add_argument("value", nargs="?", default="")
    a = sub.add_parser("press"); a.add_argument("kind", choices=["key", "media", "text"]); a.add_argument("value")
    a = sub.add_parser("animate"); a.add_argument("key", type=int); a.add_argument("file"); a.add_argument("--seconds", type=float, default=10)
    a = sub.add_parser("clear"); a.add_argument("--actions", action="store_true")
    a = sub.add_parser("invert"); a.add_argument("bits", type=int, help="1 = dial 1, 2 = dial 2, 3 = both, 0 = none")
    a = sub.add_parser("reboot"); a.add_argument("--bootloader", action="store_true")
    a = sub.add_parser("listen"); a.add_argument("--host", action="store_true", help="host mode: deck only reports, runs nothing")
    a = sub.add_parser("bench", help="measure full-tile and small-region update speed")
    a.add_argument("key", type=int, nargs="?", default=8)
    args = ap.parse_args()

    deck = Deck(args.port)
    if args.cmd == "info":
        for k, v in deck.info().items():
            print(f"{k:>15}: {v}")
    elif args.cmd == "image":
        img = load_tile(args.file)
        deck.image(args.key - 1, to_rgb565(img), *img.size, save=args.save)
    elif args.cmd == "fill":
        deck.fill(args.key - 1, hex_color(args.color), save=args.save)
    elif args.cmd == "brightness":
        deck.brightness(args.level, save=args.save)
    elif args.cmd == "action":
        deck.set_action(parse_slot(args.slot), parse_action(args.kind, args.value))
    elif args.cmd == "press":
        deck.run_action(parse_action(args.kind, args.value))
    elif args.cmd == "clear":
        deck.clear(images=True, actions=args.actions)
    elif args.cmd == "reboot":
        deck.reboot(args.bootloader)
    elif args.cmd == "invert":
        deck.settings(args.bits)
    elif args.cmd == "animate":
        animate(deck, args.key - 1, args.file, args.seconds)
    elif args.cmd == "listen":
        if args.host:
            deck.set_mode(True)
        print("listening, Ctrl+C to stop")
        try:
            while True:
                f = deck.read_frame(1)
                if f and f[0] == 0x90:
                    print(f"key {f[2][0] + 1} {'down' if f[2][1] else 'up'}", flush=True)
                elif f and f[0] == 0x91:
                    print(f"dial {f[2][0] + 1} {struct.unpack('b', f[2][1:2])[0]:+d}", flush=True)
        except KeyboardInterrupt:
            pass
    elif args.cmd == "bench":
        bench(deck, args.key - 1)


def animate(deck, key, path, seconds):
    """Play a GIF on one key, sending only the part of each frame that changed."""
    from PIL import Image, ImageSequence
    src = Image.open(path)
    frames, delays = [], []
    for fr in ImageSequence.Iterator(src):
        frames.append(load_tile_from(fr))
        delays.append(max(fr.info.get("duration", 50), 10) / 1000)
    full = 0
    sent = 0
    prev = None
    start = time.time()
    shown = 0
    while time.time() - start < seconds:
        for img, d in zip(frames, delays):
            t = time.time()
            box = changed_box(prev, img)
            if box:
                x0, y0, x1, y1 = box
                crop = img.crop(box)
                ox, oy = (TILE - img.width) // 2, (TILE - img.height) // 2
                deck.region(key, ox + x0, oy + y0, x1 - x0, y1 - y0, to_rgb565(crop))
                sent += (x1 - x0) * (y1 - y0)
            full += img.width * img.height
            prev = img
            shown += 1
            time.sleep(max(0, d - (time.time() - t)))
            if time.time() - start >= seconds:
                break
    el = time.time() - start
    print(f"{shown} frames in {el:.1f} s = {shown / el:.1f} fps; sent {100 * sent / max(full, 1):.0f}% of the pixels a full redraw would")


def load_tile_from(frame):
    from PIL import Image
    img = frame.convert("RGBA")
    img.thumbnail((TILE, TILE), Image.LANCZOS)
    bg = Image.new("RGBA", img.size, (0, 0, 0, 255))
    bg.alpha_composite(img)
    return bg.convert("RGB")


def bench(deck, key):
    import os
    full = os.urandom(TILE * TILE * 2)
    n = 20
    t = time.time()
    for _ in range(n):
        deck.image(key, full, TILE, TILE)
    tf = (time.time() - t) / n
    small = os.urandom(40 * 40 * 2)
    t = time.time()
    for i in range(n):
        deck.region(key, 60, 60, 40, 40, small)
    ts = (time.time() - t) / n
    t = time.time()
    for i in range(n):
        deck.fill_rect(key, 0, 0, TILE, TILE, (i * 2000) & 0xFFFF)
    tr = (time.time() - t) / n
    print(f"full 160x160 image:  {tf * 1000:6.1f} ms  ({1 / tf:5.1f} per second)")
    print(f"40x40 changed area:  {ts * 1000:6.1f} ms  ({1 / ts:5.1f} per second)")
    print(f"hardware fill:       {tr * 1000:6.1f} ms  ({1 / tr:5.1f} per second)")


if __name__ == "__main__":
    main()
