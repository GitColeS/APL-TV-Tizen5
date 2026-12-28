"""Showtime's hall in one file the app reads: app/looks/showtime.json (js/showhall.js, css/showhall.css).
    python -I tools/looks/showtime_pack.py <folder of the renders of tools/looks/showtime.py>
The lights go down one after the other: a picture of the hall for each of these moments (lit4: all of them; lit3: the back of the
hall is out; lit2: its middle too; lit1: only the red the curtain throws on it; base: nothing), each one fading over the next, so
that the graphics chip has one or two of them to draw and not one per light. screen: what the light of the picture adds, as a
color and how much of it covers (alpha). Nothing recorded, nothing from elsewhere: all of it is modelled or computed."""
import base64, io, json, os, sys
import numpy as np
from PIL import Image

SRC = sys.argv[1]; HERE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OX, OY, OW, OH = 340, 196, 1240, 540                                     # the opening of the stage, in the 1920 x 1080 picture
art = {}
def webp(i, q=82, aq=90):
    b = io.BytesIO(); i.save(b, "WEBP", quality=q, method=6, alpha_quality=aq); return base64.b64encode(b.getvalue()).decode()
def load(n): return Image.open(f"{SRC}/{n}.png").convert("RGBA")
def arr(i): return np.asarray(i).astype(np.float64) / 255
def pic(a): return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
def light(n, w, h, lip=1):
    a = arr(load(n)); c = a[..., :3] * a[..., 3:]
    # the edge of the stage takes the light flat, from end to end: held back, more towards its ends
    if lip < 1: y, x = np.mgrid[0:1080, 0:1920]; c *= (1 - (1 - lip * (1 - 0.5 * np.abs((x - 960) / 640).clip(0, 1) ** 2)) * np.clip((y - 734) / 3, 0, 1) * np.clip((768 - y) / 3, 0, 1) * np.clip((660 - np.abs(x - 960)) / 20, 0, 1))[..., None]
    c = np.clip(arr(pic(c).resize((w, h), Image.LANCZOS)), 0, 1); k = c.max(axis=2, keepdims=True)
    k = np.where(k < 2.5 / 255, 0, k); return pic(np.concatenate([np.where(k > 0, c / np.maximum(k, 1 / 255), 0), k], axis=2))

# ---------- the hall, and what each light adds to it ----------
base = arr(load("base")); yy, xx = np.mgrid[0:1080, 0:1920]
art["base"] = webp(pic(base), 84, 90)
def lit(names, w, h, q):
    a = base.copy(); c = a[..., :3]
    for n in names: k = arr(light(n, 1920, 1080, 0.55 if n == "warm" else 1)); c = c * (1 - k[..., 3:]) + k[..., :3] * k[..., 3:]
    return webp(pic(np.concatenate([c, a[..., 3:]], axis=2)).resize((w, h), Image.LANCZOS), q, 90)
LIGHTS = ["ring1", "ring2", "ring3", "warm"]
art["lit4"] = lit(LIGHTS, 1920, 1080, 84)
for k in (1, 2, 3): art["lit%d" % (4 - k)] = lit(LIGHTS[k:], 1280, 720, 84)
art["screen"] = webp(light("screen", 960, 540, 0.42), 78, 66)
seats = load("seats"); x0, y0, x1, y1 = seats.getchannel("A").point(lambda v: 255 if v > 2 else 0).getbbox(); y0 -= 2
art["seats"] = webp(seats.crop((0, y0, 1920, 1080)), 80, 85)

# ---------- the curtain: its left half (the right one is its mirror), crimson, up to its hem ----------
c = load("curtain"); w, h = c.size; m = round(w * 5 / 650); c = c.crop((m, 0, w - m, h))
foot = int(np.where(np.asarray(c)[..., 3].max(axis=1) > 40)[0].max()) - round(12 * w / 1300); c = c.crop((0, 0, c.width, foot))
top = c.height - round(c.width * OH / (OW / 2)); c = c.crop((0, max(0, top), c.width, c.height)).resize((930, 810), Image.LANCZOS)
a = arr(c); a = np.clip(a[..., :3] * a[..., 3:] * 1.45, 0, 1); k = a.max(axis=2, keepdims=True); a = np.clip(a * 0.93 + k * np.array([0.0, 0.045, 0.075]), 0, 1)
art["curtain"] = webp(pic(a), 90)
# how the title takes the folds it is projected on: less of it in a hollow
k = k[..., 0]; k = np.concatenate([k, k[:, ::-1]], axis=1); k = np.clip(k / np.percentile(k, 88), 0, 1) ** 0.8
f = np.zeros(k.shape + (4,)); f[..., 3] = 0.66 + 0.34 * k; art["folds"] = webp(pic(f).resize((930, 405), Image.LANCZOS), 50, 60)

# ---------- the lamps over the curtain: the dark between their scallops ----------
y, x = np.mgrid[0:270, 0:620].astype(np.float64); X = (x - 309.5) / 33.3; Z = (y + 20) / 33.3; e = np.zeros_like(X)
for i in range(-5, 6):
    dx = X - i * 1.70; cone = np.exp(-(np.arctan2(np.abs(dx), Z) / 0.42) ** 4); e += cone * Z / (dx * dx + Z * Z + 0.3025) ** 1.15
e /= np.percentile(e, 99.5); g = np.clip(0.95 * np.clip(e, 0, 1) ** 0.75 + 0.30 * np.exp(-Z / 5.0) + 0.26 * np.exp(-((270 - y) / 34) ** 1.4), 0, 1)
s = np.zeros(g.shape + (4,)); s[..., 3] = 1 - g; art["lamps"] = webp(pic(s), 50, 100)

# ---------- the countdown: each number twice, its lamp on one side, then further ----------
for n in "54321":
    for b in ("", "b"): art["n" + n + b] = webp(load("n" + n + b).convert("RGB").resize((OW, OH), Image.LANCZOS), 92)

out = {"look": "showtime", "v": 1, "cuts": [0, 0.1085, 0.2144, 0.3643, 0.48, 0.5828, 0.7345, 0.8565, 1.0], "seats": y0, "art": art}
p = os.path.join(HERE, "app", "looks", "showtime.json")
with open(p, "w", encoding="utf-8", newline="") as f: json.dump(out, f, separators=(",", ":"))
for k in art: print(k, len(art[k]) * 3 // 4096, "KB")
print("all", os.path.getsize(p) // 1024, "KB")
