#!/usr/bin/env python3
"""Draws "Live keys.macdeck": one page of keys that show what is happening. Run: python make_live.py"""
import json

import make_demo as d

RED = (120, 20, 24)


def slash(g):
    g.line([(27, 64), (73, 14)], RED, 12)
    g.line([(27, 64), (73, 14)], (255, 255, 255), 5)


def off(draw):
    def f(g, t):
        draw(g, t)
        slash(g)
    return f


def mic(g, t, c=(255, 255, 255)):
    g.box(43, 16, 57, 44, c, 7)
    g.ring(50, 37, 15, 3, c, 0, 180)
    g.line([(50, 52), (50, 60)], c, 3)


def still(bg, draw):
    im = d.Image.new("RGB", (d.N * d.Z, d.N * d.Z), bg)
    draw(d.Pen(d.ImageDraw.Draw(im)), 0.1)
    out = d.io.BytesIO()
    im.resize((d.N, d.N), d.Image.LANCZOS).save(out, "PNG")
    return d.store(out.getvalue(), "png")


def two(normal, on, live=None):
    """A key with a second look: `on` is another key() whose look is used."""
    k = dict(normal, on={f: v for f, v in on.items() if f != "action"}) if on else dict(normal)
    return dict(k, live=live) if live else k


NONE = dict(type="none")
mute = dict(type="media", usage=0xE2)
timer = dict(type="timer", seconds=300)
idle = lambda g, t: g.dot(50, 40, 15, (150, 60, 60))
keys = [
    two(d.key("Mic on", still((16, 70, 44), mic), dict(type="mic_mute")), d.key("Muted", still(RED, off(mic)), NONE)),
    two(d.key("Sound", still((24, 40, 70), d.speaker), mute), d.key("Muted", still(RED, off(d.speaker)), NONE)),
    two(d.key("Volume", None, NONE, "#182846"), None, "volume"),
    two(d.key("", None, NONE, "#101418"), None, "time12"),
    two(d.key("", None, NONE, "#101418"), None, "date"),
    two(d.key("Record", still((28, 16, 18), idle), d.obs("record")), d.key("REC", d.anim(14, 70, (90, 10, 14), d.record), NONE)),
    two(d.key("Pause rec", still((28, 24, 12), lambda g, t: d.pause(g, 0)), d.obs("pause")), d.key("Paused", d.anim(20, 80, (90, 64, 8), d.pause), NONE)),
    two(d.key("Stream", still((22, 18, 40), d.camera), d.obs("stream")), d.key("LIVE", d.anim(2, 600, (120, 20, 60), d.camera), NONE)),
    two(d.key("Timer", None, timer, "#14301f"), d.key("Running", None, NONE, "#7a4b00")),
    two(d.key("Spotify", still((24, 40, 70), d.equalizer), dict(type="app_volume", app="Spotify.exe", change=0)), d.key("Muted", still(RED, off(d.equalizer)), NONE)),
]

if __name__ == "__main__":
    used = {look.get(f) for k in keys for look in (k, k.get("on", {})) for f in ("image", "overlay")}
    page = dict(id="live", name="Live keys", keys=keys + [dict(bg="#000000", action=NONE)] * 5, dials=[d.VOLUME, d.SPOTIFY_VOLUME], apps=[])
    with open("Live keys.macdeck", "w") as f:
        json.dump(dict(format="macdeck-pages", version=1, pages=[page], assets={k: v for k, v in d.assets.items() if k in used}), f)
