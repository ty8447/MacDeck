#!/usr/bin/env python3
"""Draws the demo animations and packs them into Demo.macdeck (import it in Deck settings).

    pip install pillow numpy
    python make_demo.py

Page "Demo" opens and controls OBS, Spotify and others, one different animation per key. Page "Stress test"
changes every pixel of every key on every frame: the worst case for the deck's screen and storage.
"""
import base64
import colorsys
import hashlib
import io
import json
import math
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFont

N = 100          # a key on the deck is 100x100 pixels
Z = 3            # drawn three times larger, then scaled down for smooth edges
TAU = 2 * math.pi
assets, total = {}, 0


def store(data, ext):
    name = f"{hashlib.sha256(data).hexdigest()[:20]}.{ext}"
    assets[name] = base64.b64encode(data).decode()
    return name


def gif(frames, ms):
    out = io.BytesIO()
    frames = [f.convert("RGB").quantize(128, dither=Image.Dither.NONE) for f in frames]
    frames[0].save(out, "GIF", save_all=True, append_images=frames[1:], duration=ms, loop=0, disposal=1)
    return store(out.getvalue(), "gif")


def anim(n, ms, bg, draw):
    """draw(g, t) paints one frame; t runs 0..1 over the loop. Coordinates are in key pixels."""
    frames = []
    for i in range(n):
        im = Image.new("RGB", (N * Z, N * Z), bg)
        draw(Pen(ImageDraw.Draw(im)), i / n)
        frames.append(im.resize((N, N), Image.LANCZOS))
    return gif(frames, ms)


class Pen:
    def __init__(self, g):
        self.g = g

    def dot(self, x, y, r, c):
        self.g.ellipse([(x - r) * Z, (y - r) * Z, (x + r) * Z, (y + r) * Z], fill=c)

    def ring(self, x, y, r, w, c, a0=0, a1=360):
        self.g.arc([(x - r) * Z, (y - r) * Z, (x + r) * Z, (y + r) * Z], a0, a1, fill=c, width=int(w * Z))

    def box(self, x0, y0, x1, y1, c, r=0):
        self.g.rounded_rectangle([x0 * Z, y0 * Z, x1 * Z, y1 * Z], r * Z, fill=c)

    def poly(self, pts, c):
        self.g.polygon([(x * Z, y * Z) for x, y in pts], fill=c)

    def line(self, pts, c, w):
        self.g.line([(x * Z, y * Z) for x, y in pts], fill=c, width=int(w * Z), joint="curve")


def mix(a, b, t):
    return tuple(round(p + (q - p) * t) for p, q in zip(a, b))


def wave(t):
    return (1 - math.cos(TAU * t)) / 2


# ---------------- one animation per key ----------------
def shutter(g, t):
    g.dot(50, 40, 27, (235, 235, 245))
    for i in range(6):
        a = TAU * (i / 6 + t / 6)
        g.line([(50 + 27 * math.cos(a), 40 + 27 * math.sin(a)), (50 + 11 * math.cos(a + 1.1), 40 + 11 * math.sin(a + 1.1))], (40, 42, 60), 3)
    g.dot(50, 40, 11, (40, 42, 60))


def record(g, t):
    g.ring(50, 40, 18 + 12 * t, 3, mix((255, 60, 60), (28, 12, 16), t))
    g.dot(50, 40, 14 + 3 * wave(t), (255, 50, 50))


def pause(g, t):
    g.ring(50, 40, 27, 4, (70, 55, 20))
    g.ring(50, 40, 27, 4, (255, 190, 60), -90, -90 + 360 * t + 1)
    g.box(40, 29, 46, 51, (255, 220, 140), 2)
    g.box(54, 29, 60, 51, (255, 220, 140), 2)


def microphone(g, t):
    g.box(43, 16, 57, 44, (150, 230, 255), 7)
    g.ring(50, 37, 15, 3, (150, 230, 255), 0, 180)
    g.line([(50, 52), (50, 60)], (150, 230, 255), 3)
    for side in (-1, 1):
        for i in range(3):
            h = 4 + 10 * abs(math.sin(TAU * (t + i * .21 + (side > 0) * .37)))
            x = 50 + side * (24 + i * 8)
            g.line([(x, 36 - h), (x, 36 + h)], (40, 160, 210), 4)


def camera(g, t):
    g.box(22, 24, 62, 56, (190, 160, 255), 6)
    g.poly([(64, 36), (80, 27), (80, 53), (64, 44)], (190, 160, 255))
    g.dot(42, 40, 9, (50, 30, 90))
    if t < .5:
        g.dot(30, 30, 3, (255, 70, 90))


def equalizer(g, t):
    for i in range(7):
        h = 10 + 34 * abs(math.sin(TAU * (t * (1 + i % 2) + i * .17)))
        g.box(16 + i * 10, 64 - h, 23 + i * 10, 64, mix((20, 120, 60), (60, 240, 120), h / 44), 2)


def chevrons(sign):
    def f(g, t):
        for i in range(3):
            p = (i + t) / 3
            x = 50 + sign * (p * 56 - 28)
            c = mix((16, 28, 52), (110, 180, 255), math.sin(math.pi * p))
            g.line([(x - sign * 7, 24), (x + sign * 7, 40), (x - sign * 7, 56)], c, 6)
    return f


def vinyl(g, t):
    g.dot(50, 40, 30, (20, 20, 24))
    for r in (26, 21, 16):
        g.ring(50, 40, r, 1, (60, 60, 68))
    for k in (0, 180):
        g.ring(50, 40, 27, 12, (90, 90, 104), 360 * t + k, 360 * t + k + 28)
    g.dot(50, 40, 10, (240, 120, 60))
    g.poly([(47, 34), (47, 46), (56, 40)], (255, 255, 255))


def speaker(g, t):
    g.poly([(24, 33), (33, 33), (46, 21), (46, 59), (33, 47), (24, 47)], (240, 240, 250))
    for i in range(3):
        g.ring(46, 40, 13 + i * 9, 4, mix((34, 18, 40), (255, 120, 220), max(0, math.sin(TAU * (t - i * .18)))), -45, 45)


def globe(g, t):
    g.dot(50, 40, 28, (30, 90, 170))
    for i in range(4):
        w = math.cos(math.pi * (i / 4 + t / 4))
        x = abs(28 * w)
        g.g.ellipse([(50 - x) * Z, 12 * Z, (50 + x) * Z, 68 * Z], outline=(150, 210, 255), width=2 * Z)
    for y in (26, 40, 54):
        x = math.sqrt(28 ** 2 - (y - 40) ** 2)
        g.line([(50 - x, y), (50 + x, y)], (150, 210, 255), 2)


def chat(g, t):
    g.box(20, 18, 80, 56, (110, 120, 250), 12)
    g.poly([(34, 54), (34, 68), (50, 54)], (110, 120, 250))
    for i in range(3):
        g.dot(36 + i * 14, 37 - 6 * max(0, math.sin(TAU * (t - i * .15))), 4, (255, 255, 255))


def gamepad(g, t):
    g.box(16, 26, 84, 58, (70, 80, 100), 16)
    g.box(27, 39, 45, 44, (220, 225, 235), 1)
    g.box(33.5, 32.5, 38.5, 50.5, (220, 225, 235), 1)
    for i, (x, y) in enumerate([(66, 34), (74, 42), (66, 50), (58, 42)]):
        c = colorsys.hsv_to_rgb(i / 4, .8, 1 if int(t * 4) == i else .35)
        g.dot(x, y, 4, tuple(int(255 * v) for v in c))


def rocket(g, t):
    rnd = random.Random(4)
    for _ in range(16):
        x, y, v = rnd.uniform(4, 96), rnd.random(), rnd.choice((1, 2))
        g.dot(x, ((y + t * v) % 1) * 104 - 2, v * .8, (150, 160, 200))
    f = 8 + 8 * abs(math.sin(TAU * t * 3))
    g.poly([(43, 52), (57, 52), (50, 54 + f)], (255, 170, 50))
    g.poly([(36, 54), (43, 38), (43, 52)], (230, 70, 80))
    g.poly([(64, 54), (57, 38), (57, 52)], (230, 70, 80))
    g.poly([(42, 52), (42, 28), (50, 12), (58, 28), (58, 52)], (240, 240, 250))
    g.dot(50, 31, 4, (60, 140, 220))


def plasma(n, ms, seed, hue):
    y, x = np.mgrid[0:N, 0:N] / N * TAU
    r = random.Random(seed)
    a, b, c = (r.choice((1, 2)) for _ in range(3))
    frames = []
    for i in range(n):
        p = TAU * i / n
        v = (np.sin(a * x + p) + np.sin(b * y - p) + np.sin(c * (x + y) / 2 + p) + np.sin(np.hypot(x - 3, y - 3) * 2 - p)) / 8 + .5
        h = (hue + v * .35) % 1
        rgb = np.clip(np.abs((h[..., None] * 6 + np.array([0, 4, 2])) % 6 - 3) - 1, 0, 1)
        frames.append(Image.fromarray((rgb * (90 + 165 * v[..., None])).astype("uint8")))
    return gif(frames, ms)


# ---------------- keys and pages ----------------
def title_png(text, size=26):
    """The same look as the editor's titles: white with a dark outline, at the bottom of a 160 canvas."""
    im = Image.new("RGBA", (160, 160))
    try:
        font = ImageFont.truetype("seguisb.ttf", size)
    except OSError:
        font = ImageFont.load_default(size)
    ImageDraw.Draw(im).text((80, 150), text, font=font, fill="white", anchor="md", stroke_width=3, stroke_fill=(0, 0, 0, 217))
    out = io.BytesIO()
    im.save(out, "PNG")
    return store(out.getvalue(), "png")


def key(title, image, action, bg="#000000"):
    return dict(bg=bg, image=image, fit="cover", padding=0, title=title, title_color="#ffffff", title_size=26, title_pos="bottom",
                overlay=title_png(title) if title else None, action=action)


def opens(target):
    return dict(type="open", target=target, again=False)


def media(usage):
    return dict(type="media", usage=usage)


def obs(op, name=""):
    return dict(type="obs", op=op, name=name)


def page_to(target):
    return dict(type="page", target=target)


OBS = r"C:\Program Files\obs-studio\bin\64bit\obs64.exe"
VOLUME = dict(left=media(0xEA), right=media(0xE9), press=media(0xE2))
SPOTIFY_VOLUME = dict(left=dict(type="app_volume", app="Spotify.exe", change=-4), right=dict(type="app_volume", app="Spotify.exe", change=4))
session = dict(type="multi", steps=[dict(action=opens(OBS), delay_ms=1500), dict(action=opens("spotify:"), delay_ms=1500), dict(action=opens("https://www.twitch.tv"), delay_ms=0)])

demo = [
    key("OBS", anim(12, 70, (24, 26, 40), shutter), opens(OBS)),
    key("Record", anim(14, 70, (28, 12, 16), record), obs("record")),
    key("Pause rec", anim(20, 80, (24, 18, 8), pause), obs("pause")),
    key("Mic", anim(14, 70, (8, 22, 30), microphone), obs("mute", "Mic/Aux")),
    key("Camera", anim(2, 600, (22, 14, 40), camera), obs("virtual_cam")),
    key("Spotify", anim(16, 70, (8, 24, 14), equalizer), opens("spotify:")),
    key("Previous", anim(8, 70, (8, 14, 28), chevrons(-1)), media(0xB6)),
    key("Play", anim(12, 70, (36, 20, 12), vinyl), media(0xCD)),
    key("Next", anim(8, 70, (8, 14, 28), chevrons(1)), media(0xB5)),
    key("Spotify mute", anim(12, 80, (34, 18, 40), speaker), dict(type="app_volume", app="Spotify.exe", change=0)),
    key("Browser", anim(10, 90, (6, 14, 30), globe), opens("https://www.google.com")),
    key("Discord", anim(14, 70, (20, 20, 44), chat), opens("discord:")),
    key("Steam", anim(4, 250, (16, 20, 28), gamepad), opens("steam://open/main")),
    key("Launch all", anim(16, 60, (8, 8, 24), rocket), session),
    key("Stress test", plasma(16, 60, 9, .55), page_to("stress")),
]
stress = [key("Back" if i == 14 else "", plasma(12, 33, i, i / 15), page_to("demo")) for i in range(15)]

starter = [
    key("Play", demo[7]["image"], media(0xCD)), key("Previous", demo[6]["image"], media(0xB6)), key("Next", demo[8]["image"], media(0xB5)),
    key("Mute", demo[9]["image"], media(0xE2)), key("Browser", demo[10]["image"], opens("https://www.google.com")),
]

if __name__ == "__main__":
    used = {k[f] for k in starter for f in ("image", "overlay")}
    blank = dict(bg="#000000", action=dict(type="none"))
    with open("Starter.macdeck", "w") as f:
        page = dict(id="starter", name="Starter", keys=starter + [blank] * 10, dials=[VOLUME, dict(left=dict(type="none"), right=dict(type="none"))], apps=[])
        json.dump(dict(format="macdeck-pages", version=1, pages=[page], assets={k: v for k, v in assets.items() if k in used}), f)
    pages = [dict(id="demo", name="Demo", keys=demo, dials=[VOLUME, SPOTIFY_VOLUME], apps=[]),
             dict(id="stress", name="Stress test", keys=stress, dials=[VOLUME, SPOTIFY_VOLUME], apps=[])]
    with open("Demo.macdeck", "w") as f:
        json.dump(dict(format="macdeck-pages", version=1, pages=pages, assets=assets), f)
    sheet = Image.new("RGB", (5 * 110, 6 * 110 + 20), (11, 12, 15))
    for n, k in enumerate(demo + stress):
        im = Image.open(io.BytesIO(base64.b64decode(assets[k["image"]])))
        im.seek(im.n_frames // 3)
        tile = im.convert("RGBA")
        if k["overlay"]:
            o = Image.open(io.BytesIO(base64.b64decode(assets[k["overlay"]]))).resize((N, N), Image.LANCZOS)
            tile.alpha_composite(o)
        sheet.paste(tile.convert("RGB"), (n % 5 * 110 + 5, n // 5 * 110 + 5 + (20 if n >= 15 else 0)))
    sheet.save("preview.png")
    print(len(assets), "assets")
