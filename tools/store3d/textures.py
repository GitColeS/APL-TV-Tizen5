"""The Video Store's materials: ours (drawn here) on the fibres, plaster and stains of ambientCG's (CC0).

    python tools/store3d/textures.py <downloads> <build>

Each layer: <n>_base.png (colour), <n>_nr.png (red, green: the normal; blue: roughness), 1024 x 1024, tileable. The layers' numbers
and sizes are in LAYERS, read by scene.py and pack.py too."""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

N = 1024
# name: (layer, metres of one picture)
LAYERS = {"plain": (0, 1.2), "carpet": (1, 1.2), "tiles": (2, 1.2), "ceiling": (3, 1.2), "plaster": (4, 1.5), "speckle": (5, 0.6), "metal": (6, 0.6), "propsA": (7, 0), "propsB": (8, 0), "print": (9, 0)}

rng = np.random.default_rng(7)


def noise(size, seed):
    """soft tileable noise, 0 to 1: `size` cells across"""
    r = np.random.default_rng(seed)
    f = np.fft.fft2(r.standard_normal((N, N)))
    k = np.hypot(np.fft.fftfreq(N)[:, None], np.fft.fftfreq(N)[None, :]) * N
    x = np.fft.ifft2(f * np.exp(-(k / size) ** 2)).real
    x = (x - x.mean()) / (x.std() * 5) + 0.5
    return np.clip(x, 0, 1)


def normal(height, strength):
    """a normal map from heights (tileable)"""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    l = np.sqrt(dx * dx + dy * dy + 1)
    return -dx / l, dy / l                          # green up


def blur(a, r):
    k = np.hypot(np.fft.fftfreq(N)[:, None], np.fft.fftfreq(N)[None, :]) * 2 * np.pi
    g = np.exp(-(k * r) ** 2 / 2)
    if a.ndim == 3:
        return np.stack([np.fft.ifft2(np.fft.fft2(a[..., i]) * g).real for i in range(a.shape[2])], -1)
    return np.fft.ifft2(np.fft.fft2(a) * g).real


def load(p, size=N, mode="RGB"):
    return np.asarray(Image.open(p).convert(mode).resize((size, size), Image.LANCZOS), dtype=np.float64) / 255


def save(out, layer, base, nx, ny, rough):
    base = np.clip(base, 0, 1)
    if base.ndim == 2:
        base = np.repeat(base[..., None], 3, 2)
    Image.fromarray((base * 255 + 0.5).astype("uint8")).save(os.path.join(out, "%d_base.png" % layer))
    nr = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, np.clip(np.broadcast_to(rough, (N, N)), 0.03, 1)], -1)
    Image.fromarray((np.clip(nr, 0, 1) * 255 + 0.5).astype("uint8")).save(os.path.join(out, "%d_nr.png" % layer))


def hexa(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255


def wrap_draw(fn, layers=1):
    """fn(draw, dx, dy) drawn nine times, so that what goes over an edge comes back on the other side"""
    im = Image.new("L", (N * 2, N * 2), 0)
    d = ImageDraw.Draw(im)
    for i in (-2, 0, 2):
        for j in (-2, 0, 2):
            fn(d, i * N, j * N)
    return np.asarray(im.resize((N, N), Image.LANCZOS), dtype=np.float64) / 255


def carpet(dl, out):
    a = load(os.path.join(dl, "ambientcg/Carpet012_1K-JPG/Carpet012_1K-JPG_Color.jpg"), N // 2)
    n = load(os.path.join(dl, "ambientcg/Carpet012_1K-JPG/Carpet012_1K-JPG_NormalGL.jpg"), N // 2)
    a, n = np.tile(a, (2, 2, 1)), np.tile(n, (2, 2, 1))
    lum = a.mean(-1)
    lum = lum / blur(lum, 40)                                        # only the loops, not the stains
    ground = hexa("#1b2547")
    base = ground * lum[..., None] ** 1.25
    # the shapes of the time, woven in: small, few, in dyed wool rather than in paint
    r = np.random.default_rng(23)
    inks = ["#2f9e97", "#b84a78", "#c79a3c", "#6a62b8"]
    px = 2 * N / 1.2                                                 # points of the double picture for one metre
    spots, tries = [], 0
    while len(spots) < 30 and tries < 6000:
        tries += 1
        x, y = r.random(2) * 1.2
        if all(min(abs(x - a), 1.2 - abs(x - a)) ** 2 + min(abs(y - b), 1.2 - abs(y - b)) ** 2 > 0.165 ** 2 for a, b in spots):
            spots.append((x, y))
    for c in range(4):
        mine = [(i, s) for i, s in enumerate(spots) if i % 4 == c]

        def shapes(d, dx, dy, mine=mine):
            q = np.random.default_rng(100 + c)
            for i, (x, y) in mine:
                a, s, k = q.random() * 6.28, 0.03 + q.random() * 0.018, (i // 4) % 4
                X, Y, W = x * px + dx, y * px + dy, int(0.0085 * px)

                def P(u, v):
                    return (X + (u * np.cos(a) - v * np.sin(a)) * s * px, Y + (u * np.sin(a) + v * np.cos(a)) * s * px)
                if k == 0:                                           # a zigzag
                    pts = [P(u * 0.62 - 1.24, 0.42 if u % 2 else -0.42) for u in range(5)]
                elif k == 1:                                         # a triangle
                    pts = [P(0, -0.95), P(0.85, 0.6), P(-0.85, 0.6), P(0, -0.95), P(0.85, 0.6)]
                elif k == 2:                                         # a wave
                    pts = [P(u / 12 * 2.6 - 1.3, np.sin(u / 12 * 6.28) * 0.45) for u in range(13)]
                else:                                                # a ring
                    pts = [P(np.cos(u / 20 * 6.28) * 0.62, np.sin(u / 20 * 6.28) * 0.62) for u in range(22)]
                d.line(pts, fill=255, width=W, joint="curve")
                for p in (pts[0], pts[-1]):
                    d.ellipse([p[0] - W / 2, p[1] - W / 2, p[0] + W / 2, p[1] + W / 2], fill=255)
        m = blur(wrap_draw(shapes), 1.1)
        m = np.clip(m * (0.55 + 0.75 * noise(170, 40 + c)) * 1.15 - 0.06, 0, 1)      # the loops of the ground show through
        base = base * (1 - m[..., None] * 0.9) + hexa(inks[c]) * (lum[..., None] ** 1.1) * 0.62 * m[..., None] * 0.9
    base *= (0.93 + 0.14 * noise(3, 5))[..., None]
    save(out, 1, base, (n[..., 0] - 0.5) * 1.7, (n[..., 1] - 0.5) * 1.7, 0.96)


def tiles(dl, out):
    """vinyl tiles of 30 cm, cream and slate, their flecks turned a quarter from one to the next; waxed, a little worn"""
    wear = load(os.path.join(dl, "ambientcg/Tiles043_1K-JPG/Tiles043_1K-JPG_Roughness.jpg"), N, "L")
    wear = wear / blur(wear, 60)
    base, h = np.zeros((N, N, 3)), np.zeros((N, N))
    s = N // 4
    r = np.random.default_rng(3)
    for i in range(4):
        for j in range(4):
            dark = (i + j) % 2
            c = hexa("#5d6f7d") if dark else hexa("#d8cfbd")
            c = c * (0.975 + r.random() * 0.05)
            im = Image.new("RGB", (s * 2, s * 2), tuple(int(v * 255) for v in c))
            d = ImageDraw.Draw(im)
            for _ in range(420):
                x, y, l, w = r.random() * s * 2, r.random() * s * 2, 6 + r.random() * 30, 1 + r.random() * 3.4
                a = r.normal(0, 0.24)
                t = c * (0.80 + r.random() * 0.36) + (r.random(3) - 0.5) * 0.05
                d.line([x - np.cos(a) * l / 2, y - np.sin(a) * l / 2, x + np.cos(a) * l / 2, y + np.sin(a) * l / 2], fill=tuple(int(np.clip(v, 0, 1) * 255) for v in t), width=int(w))
            im = im.filter(ImageFilter.GaussianBlur(0.8)).resize((s, s), Image.LANCZOS)
            t = np.asarray(im, dtype=float) / 255
            if (i + j) % 2:
                t = np.rot90(t)
            base[i * s:(i + 1) * s, j * s:(j + 1) * s] = t
            h[i * s:(i + 1) * s, j * s:(j + 1) * s] = r.random() * 0.25
    g = np.minimum.reduce([np.arange(N) % s, s - 1 - np.arange(N) % s]).astype(float)
    joint = np.clip(1 - np.minimum(g[:, None], g[None, :]) / 1.2, 0, 1)
    base *= (1 - 0.55 * joint)[..., None]
    base *= (0.95 + 0.09 * noise(5, 9))[..., None]
    h = h - joint * 0.9 + 0.5 * noise(26, 12) + 0.16 * noise(90, 13)
    nx, ny = normal(blur(h, 0.8), 0.20)
    rough = 0.17 + 0.16 * (noise(4, 21) - 0.35) + 0.10 * (wear - 1) + joint * 0.5
    save(out, 2, base, nx, ny, np.clip(rough, 0.09, 0.8))


def ceiling(out):
    """mineral fibre tiles of 60 cm: pin holes and short cracks (the rails are real, in the scene)"""
    r = np.random.default_rng(11)

    def holes(d, dx, dy):
        q = np.random.default_rng(12)
        for _ in range(5200):
            x, y, s = q.random() * 2 * N + dx, q.random() * 2 * N + dy, 1.2 + q.random() ** 3 * 4.6
            d.ellipse([x - s, y - s, x + s, y + s], fill=int(90 + q.random() * 165))
        for _ in range(760):
            x, y, a, l = q.random() * 2 * N + dx, q.random() * 2 * N + dy, q.random() * 6.28, 6 + q.random() * 24
            pts = [(x, y)]
            for _ in range(3):
                a += q.normal(0, 0.5)
                pts.append((pts[-1][0] + np.cos(a) * l / 2, pts[-1][1] + np.sin(a) * l / 2))
            d.line(pts, fill=230, width=int(2 + q.random() * 3))
    m = blur(wrap_draw(holes), 0.5)
    base = hexa("#f0ece3") * (1 - 0.36 * m)[..., None] * (0.975 + 0.05 * noise(6, 31))[..., None]
    nx, ny = normal(-m + 0.10 * noise(200, 33), 0.7)
    save(out, 3, base, nx, ny, 0.93)


def plaster(dl, out):
    n = load(os.path.join(dl, "ambientcg/PaintedPlaster017_1K-JPG/PaintedPlaster017_1K-JPG_NormalGL.jpg"))
    c = load(os.path.join(dl, "ambientcg/PaintedPlaster017_1K-JPG/PaintedPlaster017_1K-JPG_Color.jpg"), N, "L")
    c = c / blur(c, 30)
    x, y = n[..., 0] - 0.5, n[..., 1] - 0.5
    x, y = x - blur(x, 24), y - blur(y, 24)
    save(out, 4, 0.9 * np.clip(c, 0.93, 1.04)[..., None] * np.ones(3), x * 1.5, y * 1.5, 0.62 + 0.1 * (noise(9, 51) - 0.5))


def plain(out):
    """paint, laminate and plastic: white, coloured by the scene; hardly a mark"""
    h = 0.30 * noise(150, 61) + 0.4 * noise(40, 62)
    nx, ny = normal(h * 0, 0)                                        # (flat: a shine tells the smallest step of a compressed relief)
    save(out, 0, (0.965 + 0.016 * (noise(5, 63) - 0.5))[..., None] * np.ones(3), nx, ny, 0.40 + 0.07 * (noise(7, 64) - 0.5) + 0.04 * (noise(60, 65) - 0.5))


def speckle(out):
    """the counter's top: cream laminate with fine grains"""
    def grains(seed, n, big):
        def f(d, dx, dy):
            q = np.random.default_rng(seed)
            for _ in range(n):
                x, y, s, a = q.random() * 2 * N + dx, q.random() * 2 * N + dy, 1.5 + q.random() ** 2 * big, q.random() * 6.28
                d.polygon([(x + np.cos(a + k * 1.57 + q.random() * 0.6) * s * (0.6 + q.random() * 0.7), y + np.sin(a + k * 1.57) * s * (0.6 + q.random() * 0.7)) for k in range(4)], fill=255)
        return wrap_draw(f)
    base = hexa("#e9e0cd") * np.ones((N, N, 3))
    for seed, n, big, ink in ((71, 5200, 5, "#b9ab92"), (72, 2600, 5, "#7d7468"), (73, 1500, 6, "#2f9a97"), (74, 1200, 6, "#cf5d86"), (75, 1000, 4, "#38343a")):
        m = grains(seed, n, big)[..., None] * 0.9
        base = base * (1 - m) + hexa(ink) * m
    nx, ny = normal(noise(60, 76), 0.03)
    save(out, 5, base, nx, ny, 0.24 + 0.10 * (noise(6, 77) - 0.5))


def metal(out):
    """brushed aluminium: the scratches run along x"""
    r = np.random.default_rng(81)
    l = r.standard_normal((N, 1)) * 0.6 + r.standard_normal((N, N)) * 0.5
    k = np.exp(-(np.fft.fftfreq(N) * 260) ** 2)
    l = np.fft.ifft(np.fft.fft(l, axis=1) * k, axis=1).real
    l = (l - l.mean()) / l.std()
    nx, ny = normal(l * 0.25, 0.5)
    save(out, 6, (0.80 + 0.03 * l)[..., None] * np.ones(3), nx * 0.2, ny * 0.5, np.clip(0.34 + 0.04 * l + 0.1 * (noise(5, 82) - 0.5), 0.15, 0.7))


def printed(build, out):
    """what is printed: the backs of the tapes behind the counter (three rows), then eight sweets' wrappers (no brand: shapes)"""
    from PIL import ImageFont
    S = 2
    im = Image.new("RGB", (N * S, N * S), "#0d0c0f")
    d = ImageDraw.Draw(im)
    r = np.random.default_rng(91)
    font = ImageFont.truetype(os.path.join(build, "fonts/InterDisplay-Bold.ttf"), 15 * S)
    rows = 170
    for k in range(3):
        x, y0, y1 = 0, k * rows * S, ((k + 1) * rows - 3) * S
        n = int(100 + k * 237)
        while x < N * S - 8:
            w = min(int((23.5 + r.random() * 3) * S), N * S - x)
            t = y0 + int(r.random() * 7 * S) + (2 * S)
            c = ["#17161a", "#1c1b20", "#141317", "#23222a", "#1a1920", "#2b2a33"][r.integers(6)]
            if r.random() < 0.16:
                c = ["#3d1f2a", "#1f2f45", "#254036", "#4a3a20", "#3a2550"][r.integers(5)]
            d.rectangle([x + S, t, x + w - S, y1], fill=c)
            d.rectangle([x + S, t, x + S * 2, y1], fill="#3b3a42")
            d.rectangle([x + w - S * 3, t, x + w - S, y1], fill="#0b0a0d")
            if r.random() < 0.9:                                       # its label: a title in two lines, a number
                a, b = t + 16 * S, t + int((78 + r.random() * 30) * S)
                paper = ["#e9e4d6", "#f1efe9", "#dfe6ea", "#efe3c4"][r.integers(4)]
                d.rectangle([x + 4 * S, a, x + w - 5 * S, b], fill=paper)
                d.rectangle([x + 4 * S, a, x + w - 5 * S, a + 5 * S], fill=["#c8406f", "#14737a", "#c79a3c", "#5b4a9e", "#b5352f"][r.integers(5)])
                for q in range(2):
                    yy, X = a + 10 * S, x + (8 + q * 6) * S
                    while yy < b - 8 * S - q * 22 * S:
                        l = int((4 + r.random() * 9) * S)
                        d.rectangle([X, yy, X + (3 - q) * S * 0.8, min(yy + l, b - 4 * S)], fill="#2b2933")
                        yy += l + 2 * S
                t2 = Image.new("RGB", (44 * S, 18 * S), "#f3f0e6")
                ImageDraw.Draw(t2).text((22 * S, 9 * S), str(n), font=font, fill="#20202a", anchor="mm")
                t2 = t2.rotate(90, expand=True).resize((max(4, w - 9 * S), 40 * S), Image.LANCZOS)
                im.paste(t2, (x + 4 * S, y1 - 47 * S))
                n += 1 + int(r.random() * 2)
            x += w
    inks = [("#d8343c", "#f7e9c8", "#f2b632"), ("#1f6fc4", "#ffffff", "#ffd34d"), ("#e8622d", "#fff1d6", "#7a2412"), ("#2f9f5f", "#f6f3e4", "#f2c832"),
            ("#7a3fa6", "#ffe6f4", "#ff9ccb"), ("#f2b632", "#7a2412", "#d8343c"), ("#e05a94", "#fff0f6", "#7a1f4c"), ("#5a3420", "#f3dfb8", "#d9973a")]
    for i, (a, b, c) in enumerate(inks):
        q = 256 * S
        t = Image.new("RGB", (q, q), a)
        g = ImageDraw.Draw(t)
        if i % 4 == 0:                                                 # rays
            for k in range(16):
                g.pieslice([-q // 2, -q // 2, q * 1.5, q * 1.5], k * 22.5, k * 22.5 + 11, fill=tuple(int(v * 0.86) for v in Image.new("RGB", (1, 1), a).getpixel((0, 0))))
        elif i % 4 == 1:                                               # slanting stripes
            for k in range(-8, 16):
                g.polygon([(k * 64 * S // 2, 0), (k * 64 * S // 2 + 16 * S, 0), (k * 64 * S // 2 + 16 * S - q // 2, q), (k * 64 * S // 2 - q // 2, q)], fill=c)
        elif i % 4 == 2:                                               # dots
            for u in range(9):
                for v in range(9):
                    x, y = (u + (v % 2) / 2) * 32 * S, v * 32 * S
                    g.ellipse([x - 7 * S, y - 7 * S, x + 7 * S, y + 7 * S], fill=c)
        else:                                                          # a zigzag at the foot
            pts = [(k * 16 * S, q * (0.80 if k % 2 else 0.70)) for k in range(18)]
            g.polygon(pts + [(q * 1.2, q), (0, q)], fill=c)
        g.rounded_rectangle([26 * S, 70 * S, 230 * S, 178 * S], 54 * S, fill=b)
        g.rounded_rectangle([33 * S, 77 * S, 223 * S, 171 * S], 47 * S, outline=a, width=3 * S)
        cx, cy = q / 2, 124 * S
        if i % 3 == 0:
            for k in (-1, 0, 1):
                R, X = (30 if k == 0 else 19) * S, cx + k * 52 * S
                g.polygon([(X + np.sin(j * np.pi / 5) * R * (1 if j % 2 == 0 else 0.45), cy - np.cos(j * np.pi / 5) * R * (1 if j % 2 == 0 else 0.45)) for j in range(10)], fill=a)
        elif i % 3 == 1:
            for k in (-1.5, -0.5, 0.5, 1.5):
                g.ellipse([cx + k * 42 * S - 16 * S, cy - 16 * S, cx + k * 42 * S + 16 * S, cy + 16 * S], fill=a if k in (-1.5, 0.5) else c)
        else:
            pts = [(cx + (k - 4) * 19 * S, cy + (16 if k % 2 else -16) * S) for k in range(9)]
            g.line(pts, fill=a, width=12 * S, joint="curve")
        g.rectangle([0, 0, q, 9 * S], fill="#d9d9dc"); g.rectangle([0, q - 9 * S, q, q], fill="#d9d9dc")
        for k in range(43):
            g.line([(k * 6 * S, 0), (k * 6 * S, 9 * S)], fill="#9a9aa2", width=S); g.line([(k * 6 * S, q - 9 * S), (k * 6 * S, q)], fill="#9a9aa2", width=S)
        im.paste(t, ((i % 4) * q, (2 + i // 4) * q))
    base = np.asarray(im.resize((N, N), Image.LANCZOS), dtype=float) / 255
    rough = np.full((N, N), 0.42)
    rough[512:] = 0.24
    h = 0.5 * noise(24, 95) + 0.12 * noise(90, 96)
    nx, ny = normal(h, 0.6)
    k = np.zeros((N, N)); k[512:] = 1
    save(out, 9, base, nx * k, ny * k, rough)


def covers(build):
    """a hundred covers of movies that do not exist, for the light the real ones would give back and for the picture of the simple store"""
    r = np.random.default_rng(5)
    S = Image.new("RGB", (3000, 4500))
    hues = [("#101a33", "#3f7fb8", "#f0c060"), ("#2a0f14", "#b8322f", "#f2d6a0"), ("#0f2a26", "#2f8f7a", "#f0e2b8"), ("#241433", "#7a4bb0", "#ff9ac0"), ("#e8dcc0", "#c8542f", "#22303c"),
            ("#0c0d12", "#5a6470", "#d8dde2"), ("#33200f", "#c98b35", "#fbe6b0"), ("#12283d", "#e07a3a", "#ffe7c2"), ("#f0ece2", "#2f6a8f", "#b8322f"), ("#1c2a16", "#6f9a3c", "#f2efc8")]
    for i in range(100):
        a, b, c = hues[int(r.integers(len(hues)))]
        im = Image.new("RGB", (300, 450), a)
        d = ImageDraw.Draw(im)
        for y in range(450):
            k = (y / 450) ** (0.7 + r.random() * 0.02)
            u, v = hexa(a), hexa(b)
            d.line([(0, y), (300, y)], fill=tuple(int(255 * q) for q in (u * k + v * (1 - k) if i % 2 else u * (1 - k) + v * k)))
        kind = i % 5
        if kind == 0:
            x, y, s = 150 + r.normal(0, 40), 170, 60 + r.random() * 50
            d.ellipse([x - s, y - s, x + s, y + s], fill=c)
            d.polygon([(0, 450), (0, 300 + r.random() * 60), (90, 250 + r.random() * 70), (190, 320), (300, 240 + r.random() * 90), (300, 450)], fill=a)
        elif kind == 1:                                                # a figure
            x = 150 + r.normal(0, 25)
            d.ellipse([x - 30, 130, x + 30, 200], fill=a); d.polygon([(x - 26, 196), (x + 26, 196), (x + 74, 330), (x + 58, 450), (x - 58, 450), (x - 74, 330)], fill=a)
        elif kind == 2:
            for q in range(6):
                x = r.random() * 260
                d.rectangle([x, 160 + r.random() * 120, x + 26 + r.random() * 40, 450], fill=a if q % 2 else tuple(int(255 * v) for v in hexa(b) * 0.5))
        elif kind == 3:                                                # two faces, one behind the other
            d.ellipse([20, 70, 170, 270], fill=c); d.ellipse([120, 120, 290, 340], fill=a)
        else:
            for q in range(9):
                d.line([(150, 230), (150 + 330 * np.cos(q * 0.7), 230 + 330 * np.sin(q * 0.7))], fill=c, width=9)
            d.ellipse([90, 170, 210, 290], fill=a)
        y = 366 if i % 3 else 30
        for q in range(1 + i % 2):                                     # a title: bars, not words
            w = 120 + r.random() * 130
            d.rounded_rectangle([150 - w / 2, y + q * 30, 150 + w / 2, y + 20 + q * 30], 4, fill=c if i % 5 != 0 else "#ffffff")
        S.paste(im.filter(ImageFilter.GaussianBlur(0.8)), ((i % 10) * 300, (i // 10) * 450))
    S.save(os.path.join(build, "covers.jpg"), quality=90)


if __name__ == "__main__":
    dl, build = sys.argv[1], sys.argv[2]
    out = os.path.join(build, "tex")
    os.makedirs(out, exist_ok=True)
    plain(out); carpet(dl, out); tiles(dl, out); ceiling(out); plaster(dl, out); speckle(out); metal(out); printed(build, out); covers(build)
    json.dump(LAYERS, open(os.path.join(out, "layers.json"), "w"))
    print("materials ready in", out)
