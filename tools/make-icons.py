"""APL TV's logo at every size each platform shows it, drawn at that size (never a big picture made small).

    python tools/make-icons.py [--font-dir folder with InterDisplay-Bold.ttf and InterDisplay-Regular.ttf]

The logo: a play arrow of five metal bars on black, the middle one lit in red, longer than the others. Its shape is
the one of the site's (1024 x 1024); at small sizes its bars and the gaps between them are whole pixels, and the arrow
takes more of the tile, or five bars in 16 pixels are a grey smudge.

Writes (kept in the repository, so that the packages need no font and no more than Pillow):
  app/icon.png              512, rounded corners: Linux, the window on a computer, the Homebrew Channel's list
  app/icon-square.png       512, square: Samsung (it rounds or crops by itself)
  brand/web/                favicon-16/32/48.png, favicon.ico, apple-touch-icon.png (180)
  brand/lg/                 icon.png (80), largeIcon.png (130), one flat black (iconColor), splash.png (1920 x 1080)
  brand/android/            mipmap-*/ic_launcher.png, the adaptive icon (ic_launcher_bg, _fg, _mono and its xml), ic_logo.png
                            (square, for the channel on the TV's Home), drawable-xhdpi/xxhdpi/xxxhdpi/banner.png (the
                            TV banner: 320, 480 and 640 px wide, as each density wants)
  brand/apple/              icon-1024.png (iPhone, iPad: square, no transparency), mac-16...1024.png (Apple's grid:
                            824 of 1024, a soft shadow)
  desktop/icon.ico          16, 20, 24, 32, 40, 48, 64, 128, 256
"""
import io, math, os, struct, sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
FONTS = sys.argv[sys.argv.index("--font-dir") + 1] if "--font-dir" in sys.argv else os.path.join(ROOT, "app", "fonts")
FLAT = (17, 17, 20)            # LG's tile (iconColor) and the adaptive icon's edges

# the logo on its 1024 grid
LEFT, TIP, TOP, BOTTOM = 282.0, 790.0, 226.0, 798.0
BARS = [(226, 317), (346, 438), (466, 558), (586, 678), (707, 798)]
METAL = [(226, (255, 255, 255)), (437, (221, 221, 225)), (586, (187, 187, 193)), (798, (138, 138, 146))]
RED = [(466, (255, 107, 82)), (520, (238, 33, 25)), (558, (176, 18, 24))]

def ramp(stops, y):
    if y <= stops[0][0]: return stops[0][1]
    for (a, ca), (b, cb) in zip(stops, stops[1:]):
        if y <= b:
            t = (y - a) / float(b - a)
            return tuple(int(round(ca[i] + (cb[i] - ca[i]) * t)) for i in range(3))
    return stops[-1][1]

def background(w, h):
    """The tile: near black, a little light from above."""
    sw, sh = max(2, w // 4), max(2, h // 4)
    im = Image.new("RGB", (sw, sh)); px = im.load()
    for y in range(sh):
        for x in range(sw):
            dx, dy = (x + 0.5) / sw - 0.5, (y + 0.5) / sh
            d = min(1.0, math.sqrt(dx * dx * 1.5 + dy * dy) / 1.02)
            t = d * d * (3 - 2 * d)
            px[x, y] = (int(round(35 - 27 * t)), int(round(35 - 27 * t)), int(round(41 - 32 * t)))
    return im.resize((w, h), Image.BICUBIC)

def layout(height, snap):
    """Where the bars go for an arrow this tall (px): whole pixels when it is small."""
    k = height / (BOTTOM - TOP)
    if not snap:
        return [((a - TOP) * k, (b - TOP) * k) for a, b in BARS], k
    gap = max(1, int(round(29 * k)))
    bar = max(2, int(round((height - 4 * gap) / 5.0)))
    out, y = [], 0
    for i in range(5):
        out.append((float(y), float(y + bar))); y += bar + gap
    return out, (y - gap) / (BOTTOM - TOP)

def mark(height, snap=False, mono=None, glow=True):
    """The arrow alone on nothing, `height` px tall (about), as (picture, its box without the glow)."""
    bars, k = layout(height, snap)
    tall = bars[-1][1]
    wide = (TIP - LEFT) * k
    S = 8 if height < 300 else 4
    pad = int(math.ceil(26 * k)) + 2
    W, H = int(math.ceil(wide)) + 2 * pad, int(math.ceil(tall)) + 2 * pad
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    mid = tall / 2.0
    def edge(y):                                  # the arrow's right side at this height
        return wide * (1 - abs(y - mid) / mid)
    for i, (a, b) in enumerate(bars):
        mask = Image.new("L", (W * S, H * S), 0)
        d = ImageDraw.Draw(mask)
        if i == 2:                                # the lit one: its sides straight, then the tip
            pts = [(0, a), (edge(a), a), (wide, mid), (edge(b), b), (0, b)]
        else:
            pts = [(0, a), (edge(a), a), (edge(b), b), (0, b)]
        d.polygon([((x + pad) * S, (y + pad) * S) for x, y in pts], fill=255)
        mask = mask.resize((W, H), Image.LANCZOS)
        fill = Image.new("RGB", (W, H)); f = ImageDraw.Draw(fill)
        for y in range(H):
            y0 = TOP + (y + 0.5 - pad) / tall * (BOTTOM - TOP)
            f.line([(0, y), (W, y)], fill=mono or ramp(RED if i == 2 else METAL, y0))
        if i == 2 and glow and not mono:
            halo = mask.filter(ImageFilter.GaussianBlur(max(0.6, 9 * k)))
            out.alpha_composite(Image.merge("RGBA", [Image.new("L", (W, H), c) for c in (255, 45, 35)] + [halo.point(lambda v: int(v * 0.42))]))
        bar = fill.convert("RGBA"); bar.putalpha(mask)
        out.alpha_composite(bar)
    return out, (pad, pad, pad + wide, pad + tall)

def share(size):
    """How tall the arrow is in its tile: the site's 56 %, more on small ones."""
    return 0.72 if size <= 20 else 0.68 if size <= 32 else 0.63 if size <= 64 else 0.59 if size <= 130 else (BOTTOM - TOP) / 1024.0

def centered(base, size, height, snap, **kw):
    m, box = mark(height, snap, **kw)
    w, h = box[2] - box[0], box[3] - box[1]
    # its centre of mass is left of its middle: moved right a little, as on the site (536 of 1024)
    x = size[0] / 2.0 - w / 2.0 + (536 - 512) / 508.0 * w - box[0]
    y = size[1] / 2.0 - h / 2.0 - box[1]
    base.alpha_composite(m, (int(round(x)), int(round(y))))
    return base

def tile(size, flat=None, part=None):
    base = (Image.new("RGB", (size, size), flat) if flat else background(size, size)).convert("RGBA")
    return centered(base, (size, size), size * (part or share(size)), size <= 160)

def rounded(im, r=0.2237):
    n, S = im.width, 8 if im.width <= 256 else 4
    m = Image.new("L", (n * S, n * S), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, n * S - 1, n * S - 1), radius=r * n * S, fill=255)
    out = im.copy(); out.putalpha(ImageChops.multiply(im.getchannel("A"), m.resize((n, n), Image.LANCZOS)))
    return out

def font(name, size):
    p = os.path.join(FONTS, name)
    if not os.path.exists(p):
        sys.exit("font not found: " + p + " (--font-dir)")
    return ImageFont.truetype(p, size)

def wordmark(w, h, height, bg=None, up=0):
    """The arrow, then APL TV: the Android TV banner, LG's splash (up: as high as the app's own start screen)."""
    base = (Image.new("RGB", (w, h), bg) if bg is not None else background(w, h)).convert("RGBA")
    m, box = mark(height, height < 160)
    mw, mh = box[2] - box[0], box[3] - box[1]
    S = 4
    b, r = font("InterDisplay-Bold.ttf", int(round(height * 0.415 * S))), font("InterDisplay-Regular.ttf", int(round(height * 0.415 * S)))
    wa, sp, wt = b.getlength("APL"), height * 0.10 * S, r.getlength("TV")
    gap = height * 0.23
    total = mw + gap + (wa + sp + wt) / S
    x = (w - total) / 2.0
    base.alpha_composite(m, (int(round(x - box[0])), int(round(h / 2.0 - up - mh / 2.0 - box[1]))))
    cap = b.getbbox("APL", anchor="ls")            # (left, top, right, bottom) from the baseline
    t = Image.new("L", (w * S, h * S), 0); d = ImageDraw.Draw(t)
    base_y = (h / 2.0 - up) * S - cap[1] / 2.0
    tx = (x + mw + gap) * S
    d.text((tx, base_y), "APL", font=b, fill=255, anchor="ls"); d.text((tx + wa + sp, base_y), "TV", font=r, fill=214, anchor="ls")
    t = t.resize((w, h), Image.LANCZOS)
    white = Image.new("RGBA", (w, h), (255, 255, 255, 0)); white.putalpha(t); base.alpha_composite(white)
    return base

def save(im, *path):
    p = os.path.join(ROOT, *path); os.makedirs(os.path.dirname(p), exist_ok=True); im.save(p, optimize=True); return p

def ico(path, sizes, make):
    pngs = []
    for s in sizes:
        b = io.BytesIO(); make(s).save(b, "PNG"); pngs.append(b.getvalue())
    at = 6 + 16 * len(sizes)
    with open(os.path.join(ROOT, path), "wb") as f:
        f.write(struct.pack("<HHH", 0, 1, len(sizes)))
        for s, d in zip(sizes, pngs):
            f.write(struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(d), at)); at += len(d)
        for d in pngs: f.write(d)

def mac(size):
    """Apple's grid for a Mac: the tile is 824 of 1024, with a soft shadow under it."""
    n = int(round(size * 824 / 1024.0)); n -= (size - n) % 2
    t = rounded(centered(background(n, n).convert("RGBA"), (n, n), n * share(n), n <= 160), 0.225)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0)); o = (size - n) // 2
    if size >= 64:
        sh = Image.new("RGBA", (size, size), (0, 0, 0, 0)); a = Image.new("L", (size, size), 0); a.paste(t.getchannel("A"), (o, o + int(round(size * 0.010))))
        sh.putalpha(a.filter(ImageFilter.GaussianBlur(size * 0.012)).point(lambda v: int(v * 0.34))); out.alpha_composite(sh)
    out.alpha_composite(t, (o, o)); return out

if __name__ == "__main__":
    os.makedirs(os.path.join(ROOT, "brand", "web"), exist_ok=True)
    save(rounded(tile(512)), "app", "icon.png"); save(tile(512).convert("RGB"), "app", "icon-square.png")
    for s in (16, 32, 48): save(rounded(tile(s)), "brand", "web", "favicon-%d.png" % s)
    ico("brand/web/favicon.ico", (16, 32, 48), lambda s: rounded(tile(s)))
    save(tile(180).convert("RGB"), "brand", "web", "apple-touch-icon.png")
    ico("desktop/icon.ico", (16, 20, 24, 32, 40, 48, 64, 128, 256), lambda s: rounded(tile(s)))
    save(tile(80, FLAT, 0.62).convert("RGB"), "brand", "lg", "icon.png"); save(tile(130, FLAT, 0.62).convert("RGB"), "brand", "lg", "largeIcon.png")
    save(wordmark(1920, 1080, 220, (0, 0, 0), 36).convert("RGB"), "brand", "lg", "splash.png")
    for name, s in (("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)):
        save(rounded(tile(s)), "brand", "android", "mipmap-" + name, "ic_launcher.png")
        n = s * 108 // 48                          # the adaptive icon: 108 dp, of which 72 are seen, 66 always
        clear = Image.new("RGBA", (n, n), (0, 0, 0, 0))
        tall = n * 72 / 108.0 * 0.56
        save(centered(clear.copy(), (n, n), tall, n <= 162), "brand", "android", "mipmap-" + name, "ic_launcher_fg.png")
        save(centered(clear.copy(), (n, n), tall, n <= 162, mono=(255, 255, 255)), "brand", "android", "mipmap-" + name, "ic_launcher_mono.png")
        save(background(n, n), "brand", "android", "mipmap-" + name, "ic_launcher_bg.png")
        c = s * 80 // 48
        save(tile(c).convert("RGB"), "brand", "android", "mipmap-" + name, "ic_logo.png")
    for name, w in (("xhdpi", 320), ("xxhdpi", 480), ("xxxhdpi", 640)):
        save(wordmark(w, w * 9 // 16, w * 0.262).convert("RGB"), "brand", "android", "drawable-" + name, "banner.png")
    xml = ('<?xml version="1.0" encoding="utf-8"?>\n<!-- made by tools/make-icons.py: Android cuts it to its own shape -->\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
           '    <background android:drawable="@mipmap/ic_launcher_bg" />\n    <foreground android:drawable="@mipmap/ic_launcher_fg" />\n    <monochrome android:drawable="@mipmap/ic_launcher_mono" />\n</adaptive-icon>\n')
    os.makedirs(os.path.join(ROOT, "brand", "android", "mipmap-anydpi-v26"), exist_ok=True)
    open(os.path.join(ROOT, "brand", "android", "mipmap-anydpi-v26", "ic_launcher.xml"), "w", encoding="utf-8", newline="\n").write(xml)
    save(tile(1024).convert("RGB"), "brand", "apple", "icon-1024.png")
    for s in (16, 32, 64, 128, 256, 512, 1024): save(mac(s), "brand", "apple", "mac-%d.png" % s)
    print("icons ready")
