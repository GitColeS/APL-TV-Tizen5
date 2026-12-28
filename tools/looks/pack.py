"""One theme's pictures, typefaces and sounds in one file the app reads: app/looks/<theme>.json (js/worlds.js, css/worlds.css).
    python -I tools/looks/pack.py cinema|station <folder of the renders> <folder of the typefaces>
The renders come from tools/looks/<theme>.py (and earth.py). The sounds are made here, from noise and sine waves: nothing recorded.
Every theme gives the same names for the same parts: top (what is over the banner), sign (behind the tabs), key and key-on
(the buttons; station: in three, -l -m -r), plate (the filters), shade (under the banner's words); small.hall and small.foyer, the still pictures."""
import base64, io, json, os, sys, wave
import numpy as np
from PIL import Image, ImageFilter
from fontTools import subset
from fontTools.ttLib import TTFont

name, SRC, FONTS = sys.argv[1:4]
HERE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
art, small, snd, fonts = {}, {}, {}, {}
b64 = lambda b: base64.b64encode(b).decode()
def webp(i, q=82, aq=90):
    b = io.BytesIO(); i.save(b, "WEBP", quality=q, method=6, alpha_quality=aq); return b64(b.getvalue())
def load(n): return Image.open(f"{SRC}/{n}.png").convert("RGBA")
def cut(i):
    """without its empty edges: a smaller layer for the graphics chip; [picture, x, y, w, h] in the page's pixels"""
    x0, y0, x1, y1 = i.getchannel("A").point(lambda v: 255 if v > 3 else 0).getbbox(); return i.crop((x0, y0, x1, y1)), [x0, y0, x1 - x0, y1 - y0]
box = {}

# ---------- light: the shade under the words of the banner ----------
y, x = np.mgrid[0:180, 0:320].astype(np.float64); u, v = x / 319, y / 179
def rgba(a, rgb=(0, 0, 0)):
    n = np.random.default_rng(3).uniform(-0.5, 0.5, a.shape); h = np.zeros(a.shape + (4,), np.uint8); h[..., :3] = rgb; h[..., 3] = np.clip(a * 255 + n, 0, 255); return Image.fromarray(h, "RGBA")
left = np.interp(u, [0, 0.10, 0.36, 0.66, 1], [0.86, 0.84, 0.66, 0.14, 0.05]); foot = np.interp(v, [0, 0.12, 0.42, 0.66, 0.80, 1], [0.35, 0.16, 0.0, 0.42, 0.72, 0.80])
art["shade"] = webp(rgba(1 - (1 - left) * (1 - foot), (8, 3, 3) if name == "cinema" else (3, 5, 8)).resize((640, 360), Image.BICUBIC), 90, 100)

# ---------- the scenery ----------
if name == "cinema":
    L = {n: load(n) for n in ("stage", "curtain", "tied", "valance", "seats", "foyer")}
    for n, q in (("stage", 84), ("curtain", 80), ("tied", 84), ("valance", 84), ("seats", 82)):
        i, box[n] = cut(L[n]); art[n] = webp(i, q)
    art["foyer"] = webp(L["foyer"].convert("RGB"), 86)
    # Light Mode: the open hall in one picture, the film's place left empty, at 1280 (one layer instead of six)
    # (the tied curtains 876 px high, as css/worlds.css shows them: the words of the first row stand under their fringe)
    flat = Image.new("RGBA", (1920, 1080)); i, (_, _, w, _) = cut(L["tied"]); t = Image.new("RGBA", (1920, 1080)); t.paste(i.resize((w, 876), Image.LANCZOS), (0, 0))
    for i in (L["stage"], t, t.transpose(Image.FLIP_LEFT_RIGHT), L["valance"], L["seats"]): flat.alpha_composite(i)
    small["hall"] = webp(flat.resize((1280, 720), Image.LANCZOS), 80); small["foyer"] = webp(L["foyer"].convert("RGB").resize((1280, 720), Image.LANCZOS), 82)
    for n, k in (("frame-a", "frame-a"), ("frame-b", "frame-b"), ("marquee-lit", "sign"), ("ticket", "key"), ("ticket-gold", "key-on"), ("plate", "plate")): art[k] = webp(load(n), 88, 95)
    art["top"] = art.pop("valance")
    # the projector's beam, its dust
    y, x = np.mgrid[0:270, 0:480].astype(np.float64); u, v = x / 479 - 0.5, y / 269
    wide = 0.05 + 0.43 * v; k = np.abs(u) / wide; ray = 0.5 + 0.5 * np.sin(u / wide * 13 + 2) * np.sin(u / wide * 5.3) + 0.25 * np.sin(u / wide * 31)
    beam = np.clip(1 - k ** 3, 0, 1) * (0.30 * (1 - v) ** 1.4 + 0.045) * (0.72 + 0.28 * ray)
    art["beam"] = webp(rgba(np.clip(beam, 0, 1), (255, 232, 200)).resize((960, 540), Image.BICUBIC), 80, 96)
    g = np.random.default_rng(11)
    for n, count, r0, r1 in (("dust1", 46, 0.7, 1.7), ("dust2", 20, 1.6, 3.4)):
        s = 640; a = np.zeros((s, s)); yy, xx = np.mgrid[0:s, 0:s]
        for _ in range(count):
            cx, cy, r, p = g.uniform(8, s - 8), g.uniform(8, s - 8), g.uniform(r0, r1), g.uniform(0.25, 0.95); a = np.maximum(a, p * np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / (r * r)))
        art[n] = webp(rgba(a, (255, 240, 214)), 70, 90)
if name == "station":
    stage, cup, top = load("stage"), load("cup"), load("console").resize((3840, 256), Image.LANCZOS); sky = Image.open(f"{SRC}/sky.png").convert("RGBA").resize((1920, 1080), Image.LANCZOS); earth = Image.open(f"{SRC}/earth.png").convert("RGBA").resize((2480, 700), Image.LANCZOS)
    art["stage"] = webp(stage, 86); 
    # the ceiling, twice its size (letters are read on it): a soft reflection on the upper half of its glass
    g = np.zeros((256, 3840)); yy, xx = np.mgrid[0:256, 0:3840].astype(np.float64); inn = np.clip((xx - 136) / 6, 0, 1) * np.clip((3704 - xx) / 6, 0, 1) * np.clip((yy - 43) / 4, 0, 1) * np.clip((163 - yy) / 4, 0, 1)
    g = inn * (0.105 * np.clip(1 - (yy - 43) / 62, 0, 1) ** 1.3 + 0.020) * (0.72 + 0.28 * np.cos((xx - 1920) / 1920 * 2.4)); top.alpha_composite(rgba(g, (196, 214, 240)))
    art["top"] = webp(top, 84); box["top"] = [0, 0, 1920, 128]
    for n in ("door-l", "door-r", "lock"): i, box[n] = cut(load(n)); art[n] = webp(i, 84)
    # the window on the Earth, in three layers: the sky and the frame above (no transparency), the Earth that turns, the frame's foot.
    # Its shade, so that the words and the covers are read over it, is in the first and the last: nothing more to draw for the graphics chip
    y, x = np.mgrid[0:1080, 0:1920].astype(np.float64); u, v = (x - 960) / 960, (y - 560) / 540
    d = np.clip(1.16 - np.sqrt((u / 1.12) ** 2 + (v / 1.10) ** 2), 0, 1) ** 0.8; dim = np.clip(0.08 + 0.62 * d, 0, 0.64); dim = np.maximum(dim, 0.62 * np.clip(1 - y / 190, 0, 1))
    veil = rgba(dim, (3, 5, 9)); CUT = 500
    space = sky.copy(); space.alpha_composite(earth, (0, CUT), (280, 0, 2200, 580)); foyer = space.copy(); foyer.alpha_composite(cup); foyer.alpha_composite(veil)
    room = sky.copy(); room.alpha_composite(cup); room.alpha_composite(veil); art["room"] = webp(room.convert("RGB"), 88)
    foot = cup.copy(); foot.alpha_composite(veil); foot = foot.crop((0, CUT, 1920, 1080))
    # (its first lines come softly: over the picture above, which has them already)
    a = np.asarray(foot).copy(); a[..., 3] = (a[..., 3] * np.clip(np.arange(580) / 24.0, 0, 1)[:, None]).astype(np.uint8); art["sill"] = webp(Image.fromarray(a, "RGBA"), 84, 70)
    art["earth"] = webp(earth, 82, 80); art["foyer"] = webp(foyer.convert("RGB").resize((1280, 720), Image.LANCZOS), 84); box["earth"] = [-280, CUT, 2480, 700]
    flat = stage.copy(); flat.alpha_composite(top.resize((1920, 128), Image.LANCZOS)); small["hall"] = webp(flat.resize((1280, 720), Image.LANCZOS), 82)
    for n, k in (("frame", "frame"), ("dock", "dock"), ("lens", "lens")): art[k] = webp(load(n), 88, 95)
    # the keys in three: their ends as they are, a line of their middle drawn out between them (cut in nine, the joints showed)
    for n, k in (("key", "key"), ("key-lit", "key-on")):
        i = load(n); art[k + "-l"] = webp(i.crop((0, 0, 132, 264)), 90, 98); art[k + "-r"] = webp(i.crop((168, 0, 300, 264)), 90, 98); art[k + "-m"] = webp(i.crop((149, 0, 151, 264)).resize((6, 264), Image.BILINEAR), 95, 100)

# ---------- typefaces: Latin with its accents, the rest of the world keeps the app's own ----------
for key, f in {"cinema": (("display", "Limelight-Regular.ttf"), ("sign", "BebasNeue-Regular.ttf")),
               "station": (("display", "Michroma-Regular.ttf"), ("sign", "Archivo_SemiCondensed-SemiBold.ttf"))}[name]:
    o = subset.Options(); o.flavor = "woff2"; o.layout_features = ["kern", "liga", "mark", "mkmk", "ccmp", "locl"]; ft = TTFont(f"{FONTS}/{f}"); s = subset.Subsetter(o)
    s.populate(unicodes=list(range(0x20, 0x250)) + [0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x20ac, 0x2122, 0x1e9e]); s.subset(ft); ft.flavor = "woff2"; b = io.BytesIO(); ft.save(b); fonts[key] = b64(b.getvalue())

# ---------- sounds ----------
SR = 22050; rnd = np.random.default_rng(5)
def out(k, a, peak):
    a = a / np.max(np.abs(a)) * peak; b = io.BytesIO(); w = wave.open(b, "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((a * 32767).astype("<i2").tobytes()); w.close(); snd[k] = b64(b.getvalue())
def t_(s): return np.arange(int(SR * s)) / SR
def band(n, lo, hi):
    f = np.fft.rfft(rnd.standard_normal(n)); q = np.fft.rfftfreq(n, 1 / SR); f *= np.exp(-((np.log(np.maximum(q, 1)) - np.log((lo * hi) ** 0.5)) / (np.log(hi / lo) / 2)) ** 2); return np.fft.irfft(f, n)
if name == "cinema":
    t = t_(0.055); out("navigate", band(len(t), 1500, 5200) * np.exp(-t * 210) + 0.5 * np.sin(2 * np.pi * 1650 * t) * np.exp(-t * 150) + 0.35 * np.roll(band(len(t), 900, 2600) * np.exp(-t * 260), int(SR * 0.012)), 0.30)      # a letter slid on its rail
    t = t_(0.20); tear = band(len(t), 2200, 8000) * (0.35 + 0.65 * (np.sin(2 * np.pi * 74 * t) > 0.1)) * np.clip(t / 0.02, 0, 1) * np.exp(-np.maximum(0, t - 0.09) * 34)
    out("click", tear + 0.9 * np.sin(2 * np.pi * 210 * t) * np.exp(-t * 60), 0.42)                                       # a ticket torn
    t = t_(0.16); out("back", band(len(t), 300, 1500) * np.exp(-t * 34) + 0.9 * np.sin(2 * np.pi * 128 * t) * np.exp(-t * 42), 0.40)     # a seat folding back
    t = t_(1.15); env = np.clip(t / 0.16, 0, 1) * np.clip((1.15 - t) / 0.5, 0, 1); rings = sum(np.exp(-np.maximum(0, t - c) * 190) * (t >= c) * band(len(t), 2600, 7000) for c in (0.05, 0.12, 0.18, 0.27, 0.33, 0.42, 0.50, 0.61, 0.70))
    out("curtain", band(len(t), 240, 1700) * env * (0.75 + 0.25 * np.sin(2 * np.pi * 5 * t)) + 0.28 * rings, 0.34)        # the curtain on its rail
if name == "station":
    ring = lambda t, f, k: np.sin(2 * np.pi * f * t) * np.exp(-t * k)
    t = t_(0.045); out("navigate", band(len(t), 1800, 6500) * np.exp(-t * 420) + 0.55 * ring(t, 2350, 230) + 0.25 * ring(t, 3710, 300), 0.24)                      # a relay
    t = t_(0.17); up = np.clip(np.roll(t, int(SR * 0.075)) * (t >= 0.075), 0, 1); hit = (t >= 0.075)
    out("click", band(len(t), 700, 4200) * np.exp(-t * 150) + 0.9 * ring(t, 168, 62) + hit * (0.5 * band(len(t), 1500, 6000) * np.exp(-up * 260) + 0.3 * ring(up, 1240, 120)), 0.42)      # a big key, down then up
    t = t_(0.17); out("back", band(len(t), 260, 1200) * np.exp(-t * 46) + 0.95 * ring(t, 104, 34) + 0.2 * ring(t, 312, 60), 0.40)                             # a drawer that latches
    # the airlock: its motors, the air let out, the two doors that meet at 640 ms (js/worlds.js CLOSE), the wheel that locks
    t = t_(1.25); at = lambda c: np.clip(t - c, 0, 9) ; on = lambda c: (t >= c) * 1.0
    motor = (np.sin(2 * np.pi * (58 * t + 26 * t * t)) + 0.5 * np.sin(2 * np.pi * (116 * t + 52 * t * t) + 0.6) + 0.22 * np.sin(2 * np.pi * (232 * t + 104 * t * t))) * np.clip(t / 0.10, 0, 1) * np.clip((0.66 - t) / 0.06, 0, 1)
    air = band(len(t), 1500, 7000) * np.clip(t / 0.05, 0, 1) * np.exp(-t * 3.2) * np.clip((0.70 - t) / 0.08, 0, 1)
    thud = on(0.62) * (1.6 * np.sin(2 * np.pi * 52 * at(0.62)) * np.exp(-at(0.62) * 13) + 0.8 * band(len(t), 180, 900) * np.exp(-at(0.62) * 40) + 0.30 * np.sin(2 * np.pi * 417 * at(0.62)) * np.exp(-at(0.62) * 20))
    latch = sum(on(c) * (0.38 * band(len(t), 900, 4800) * np.exp(-at(c) * 170) + 0.26 * np.sin(2 * np.pi * 730 * at(c)) * np.exp(-at(c) * 90)) for c in (0.80, 0.92))
    out("curtain", 0.42 * motor + 0.50 * air + thud + latch, 0.40)

os.makedirs(HERE + "/app/looks", exist_ok=True)
p = f"{HERE}/app/looks/{name}.json"
json.dump({"look": name, "v": int(os.environ.get("LOOK_V", "1")), "box": box, "art": art, "small": small, "fonts": fonts, "snd": snd}, open(p, "w", encoding="utf-8", newline="\n"), separators=(",", ":"))
print(p, os.path.getsize(p) // 1024, "KB", {k: len(v) * 3 // 4096 for g_ in (art, small, fonts, snd) for k, v in g_.items()}, box)
