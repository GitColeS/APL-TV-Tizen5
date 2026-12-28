#!/usr/bin/env python3
"""Draws the backdrop shades (.bg__scrim) as small PNG pictures and prints them as data: URLs for app/css.

Why: on a Samsung M8 a full-screen CSS gradient over the backdrop is drawn again on every frame the page moves,
and moving between the banner and the rows cost 120 to 170 ms a frame. The same shade as a small picture stretched to
the screen (background-size 100% 100%) costs 17 to 50 ms. The shapes below are the old CSS gradients, stop for stop.

Run: python tools/make-scrim.py, then paste each line into the rule named before it.
"""
import base64
import struct
import zlib


def png(w, h, alpha, rgb):
    """RGBA PNG, one colour, alpha(x, y) in 0..1 with x and y at the centre of each pixel (0..1)."""
    raw = bytearray()
    for j in range(h):
        raw.append(0)
        for i in range(w):
            a = alpha((i + 0.5) / w, (j + 0.5) / h)
            raw += bytes(rgb) + bytes([max(0, min(255, round(a * 255)))])

    def chunk(kind, data):
        c = kind + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))


def ramp(stops):
    """Linear CSS gradient: stops = [(position 0..1, alpha), ...]."""
    def f(t):
        if t <= stops[0][0]:
            return stops[0][1]
        for (p0, a0), (p1, a1) in zip(stops, stops[1:]):
            if t <= p1:
                return a0 + (a1 - a0) * (t - p0) / (p1 - p0) if p1 > p0 else a1
        return stops[-1][1]
    return f


def url(data):
    return "url(data:image/png;base64," + base64.b64encode(data).decode() + ")"


INK = (6, 7, 11)
# Banner: a left-to-right shade over a top-to-bottom one (both the same colour, so their alphas combine).
across = ramp([(0, 0.92), (0.35, 0.70), (0.7, 0.15), (1, 0.05)])
down = ramp([(0, 0.35), (0.22, 0), (0.5, 0), (0.78, 0.85), (1, 1)])
hero = png(128, 72, lambda x, y: 1 - (1 - across(x)) * (1 - down(y)), INK)
# Rows: top to bottom only.
rows_f = ramp([(0, 0.5), (0.45, 0.78), (1, 0.92)])
rows = png(4, 72, lambda x, y: rows_f(y), INK)
# Search, settings, Movies and Series pages (tv2.css, its own colour).
dark_f = ramp([(0, 0.55), (0.5, 0.72), (1, 0.86)])
dark = png(4, 72, lambda x, y: dark_f(y), (10, 13, 20))

print("/* tv.css .bg__scrim */\n" + url(hero) + "\n")
print("/* tv.css .in-rows .bg__scrim */\n" + url(rows) + "\n")
print("/* tv2.css .bg.is-dark .bg__scrim */\n" + url(dark))
