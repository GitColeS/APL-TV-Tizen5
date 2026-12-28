"""The Earth at night under a station: a sphere traced pixel by pixel, its land, cities, clouds and air made from noise.
    python -I tools/looks/earth.py <out folder> [scale]
Two pictures: earth.png (2480 x 700, turns slowly around the planet's center) and sky.jpg (the stars, still)."""
import sys, numpy as np
from PIL import Image, ImageFilter
OUT, K = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 1.0
W, H = int(2480 * K), int(700 * K)
R, CX, TOP = 2060.0, 1240.0, 150.0           # the planet's radius, its middle and its highest point, in the page's pixels
rng = np.random.default_rng(12)

# ---------- noise on the sphere: gradient noise in three dimensions ----------
P = rng.permutation(256).astype(np.int32); P = np.concatenate([P, P, P])
G = rng.normal(size=(256, 3)).astype(np.float32); G /= np.linalg.norm(G, axis=1, keepdims=True)
def noise(p):
    i = np.floor(p).astype(np.int32); f = p - i; i &= 255; u = f * f * f * (f * (f * 6 - 15) + 10); r = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                g = G[P[P[P[i[..., 0] + a] + i[..., 1] + b] + i[..., 2] + c] & 255]
                d = g[..., 0] * (f[..., 0] - a) + g[..., 1] * (f[..., 1] - b) + g[..., 2] * (f[..., 2] - c)
                r = r + d * (u[..., 0] if a else 1 - u[..., 0]) * (u[..., 1] if b else 1 - u[..., 1]) * (u[..., 2] if c else 1 - u[..., 2])
    return r * 1.5
def fbm(p, n, gain=0.5, lac=2.03):
    s, a, r = 0, 1.0, 0
    for k in range(n): s = s + a * noise(p * lac ** k + 17.3 * k); r += a; a *= gain
    return s / r
def cells(p):
    """distance to the nearest and the second nearest of scattered points, and a number of the nearest"""
    i = np.floor(p).astype(np.int32); f = p - i; d1 = np.full(p.shape[:-1], 9.0, np.float32); d2 = d1.copy(); w = np.zeros_like(d1)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            for c in (-1, 0, 1):
                h = P[P[P[(i[..., 0] + a) & 255] + ((i[..., 1] + b) & 255)] + ((i[..., 2] + c) & 255)] & 255
                o = J[h]; d = np.sqrt((a + o[..., 0] - f[..., 0]) ** 2 + (b + o[..., 1] - f[..., 1]) ** 2 + (c + o[..., 2] - f[..., 2]) ** 2)
                n = d < d1; d2 = np.where(n, d1, np.minimum(d2, d)); w = np.where(n, J2[h], w); d1 = np.where(n, d, d1)
    return d1, d2, w
J = rng.random((256, 3)).astype(np.float32); J2 = rng.random(256).astype(np.float32)
S = lambda e0, e1, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - e0) / (e1 - e0), 0, 1))

# ---------- the sphere seen from low orbit: the ground is squeezed towards the horizon ----------
y, x = np.mgrid[0:H, 0:W].astype(np.float32); x = x / K - CX; y = y / K - TOP
rad = np.sqrt(x * x + (y - R) ** 2); ang = np.arctan2(x, R - y); deep = R - rad                  # pixels below the horizon
h = np.clip(deep, 0, None) / 640.0
fwd = 0.62 * (1 - np.sqrt(np.clip(1 - np.minimum(h, 1.0) ** 0.62, 0, 1)) ) + 0.0                   # how far below our feet: near the horizon, far away
far = np.clip(1 - h, 0, 1) ** 1.7                                                                    # 1 at the horizon
lon, lat = ang * 1.0, 0.98 - 0.62 * (1 - far) - 0.10 * h
p = np.stack([np.cos(lat) * np.sin(lon + 0.35), np.sin(lat), np.cos(lat) * np.cos(lon + 0.35)], -1).astype(np.float32)
on = deep > 0
q = p * 2.3 + 0.35 * np.stack([fbm(p * 2.1 + 5, 4), fbm(p * 2.1 + 9, 4), fbm(p * 2.1 + 13, 4)], -1)
hgt = fbm(q + 3.1, 9, 0.55); land = S(0.015, 0.03, hgt); coast = np.exp(-np.abs(hgt - 0.03) / 0.045) * land

# ---------- the cities: scattered lights, brighter near the coasts, joined by roads ----------
peopled = S(-0.05, 0.32, fbm(p * 4.6 + 31, 5)) * 0.8 + 0.55 * coast
glow = np.zeros_like(rad)
for f, sharp, power in ((26, 9, 1.6), (58, 8, 1.0), (128, 7, 0.75), (250, 6, 0.6)):
    d1, d2, w = cells(p * f + 0.25 * fbm(p * f * 0.7, 2)[..., None]); glow += power * (w ** 3.2) * np.exp(-(d1 * sharp) ** 1.15) * 3.2
    if f in (26, 58): road = np.exp(-((d2 - d1) * (26 if f == 26 else 20)) ** 1.0); glow += 0.13 * road * (0.35 + 0.65 * S(-0.1, 0.4, fbm(p * f * 3, 3)))
grain = 0.45 + 1.1 * S(-0.35, 0.5, fbm(p * 420, 3, 0.7))
glow *= peopled * land * grain
# ---------- the clouds: long bands turned by the wind ----------
c = p * 3.4; c = c + 0.55 * np.stack([fbm(c + 40, 4), fbm(c + 44, 4) * 0.5, fbm(c + 48, 4)], -1)
cloud = S(0.02, 0.42, fbm(c * np.array([1, 2.2, 1], np.float32) + 60, 8, 0.56)); cloud *= 0.35 + 0.65 * S(-0.25, 0.25, fbm(p * 2.0 + 70, 3))
# ---------- light: the moon on the ground, the dawn from the right, the air ----------
dawn = np.exp(-((ang - 0.40) / 0.26) ** 2)                                                           # where the sun is about to come up
moon = np.stack([0.020 + 0.012 * hgt, 0.034 + 0.014 * hgt, 0.062 + 0.012 * hgt], -1) * land[..., None] + np.stack([0.008 * np.ones_like(rad), 0.020 * np.ones_like(rad), 0.050 * np.ones_like(rad)], -1) * (1 - land)[..., None]
lit = moon * 1.1 + cloud[..., None] * np.array([0.105, 0.130, 0.185]) * (0.75 + 0.9 * dawn[..., None] * far[..., None])
city = glow * (1 - 0.72 * cloud); soft = np.asarray(Image.fromarray(np.clip(city * 60, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(5 * K)), np.float32) / 60
lit += (city[..., None] * np.array([1.0, 0.66, 0.30]) * 1.25 + soft[..., None] * np.array([1.0, 0.50, 0.16]) * 0.55)
hazy = np.exp(-np.clip(deep, 0, None) / 46.0)
lit = lit * (1 - 0.80 * hazy[..., None]) + hazy[..., None] * (np.array([0.05, 0.16, 0.42]) * (0.55 + 1.1 * dawn[..., None]) + np.array([0.50, 0.26, 0.10]) * (dawn[..., None] ** 2) * 0.55)
up = np.clip(-deep, 0, None)                                                                         # above the horizon: the blue line, then the green airglow
line = np.exp(-up / 6.0)
air = line[..., None] * np.array([0.42, 0.74, 1.0]) * (0.75 + 1.4 * dawn[..., None]) + np.exp(-up / 21.0)[..., None] * (np.array([0.05, 0.20, 0.62]) * (0.50 + 1.5 * dawn[..., None]) + np.array([0.70, 0.30, 0.08]) * dawn[..., None] ** 3 * 0.8)
air += (np.exp(-((up - 50) / 11.0) ** 2) * (0.35 + 0.65 * S(-0.3, 0.3, fbm(p * 3.0 + 90, 3))))[..., None] * np.array([0.05, 0.12, 0.07]) * 0.16
edge = S(-0.9, 1.4, deep)[..., None]; air *= S(0, 90, y + TOP)[..., None]                                 # (the picture ends softly at its top)
tone = lambda v: np.clip(1 - np.exp(-np.clip(v - 0.0015, 0, None) * 1.55), 0, 1) ** (1 / 2.05)
air = tone(air); sky = air.max(-1, keepdims=True); a = edge + (1 - edge) * sky                          # the air is light over the stars, the ground hides them
col = (tone(lit) * edge + (1 - edge) * air) / np.maximum(a, 1e-4); a = a[..., 0]
im = Image.fromarray((np.clip(np.dstack([col, a]), 0, 1) * 255 + rng.uniform(-0.5, 0.5, (H, W, 1))).clip(0, 255).astype(np.uint8), "RGBA"); im.save(f"{OUT}/earth.png")

# ---------- the stars ----------
n = np.zeros((1080, 1920, 3), np.float32); g = np.random.default_rng(5)
yy, xx = np.mgrid[-3:4, -3:4]
for _ in range(1500):
    cx, cy = g.integers(4, 1915), g.integers(4, 1075); m = g.random() ** 5; t = g.random(); col_ = np.array([1.0, 0.86 + 0.14 * t, 0.72 + 0.28 * t]) if g.random() < 0.4 else np.array([0.80, 0.89, 1.0])
    n[cy - 3:cy + 4, cx - 3:cx + 4] += (0.10 + 0.9 * m) * np.exp(-(xx ** 2 + yy ** 2) / (0.35 + 1.0 * m))[..., None] * col_
Y, X = np.mgrid[0:1080, 0:1920].astype(np.float32); s = np.stack([X / 700, Y / 700, np.zeros_like(X) + 2.5], -1); milk = S(-0.1, 0.5, fbm(s, 6)) * np.exp(-((Y - 220 - 0.16 * (X - 960)) / 190) ** 2)
n += milk[..., None] * np.array([0.010, 0.013, 0.022]) + np.array([0.0005, 0.0008, 0.0018])
Image.fromarray(((1 - np.exp(-n * 1.4)).clip(0, 1) ** (1 / 2.2) * 255 + g.uniform(-0.5, 0.5, (1080, 1920, 1))).clip(0, 255).astype(np.uint8)).save(f"{OUT}/sky.png")
if "--see" in sys.argv:
    b = Image.open(f"{OUT}/sky.png").convert("RGBA"); e = im.resize((2480, 700)); b.alpha_composite(e.crop((280, 0, 2200, 580)), (0, 500)); b.convert("RGB").save(f"{OUT}/see.jpg", quality=92)
