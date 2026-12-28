"""The Video Store, made again from nothing (app/3d/store.bin, store-s.bin, app/img/store-shelf.jpg):
    python tools/store3d/make.py <blender.exe> <downloads> <build> [samples, 1200] [steps]

Steps, in order (all, or some with commas): get (models and materials, CC0), fonts, textures, street, bake (12 minutes on a Radeon
RX 7800 XT with 1200 samples, 2 with 200), pack, shelf. Then: python tools/make-build.py (the files' sums in js/store3d.js).
Blender 4.5 from https://www.blender.org, NumPy, Pillow, OpenCV, fontTools. To look at the scene without baking it: shots.py."""
import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, "..", "..", "app")


def finish(src, out):
    """the shelf's picture: the row under it out of focus and going dark (the words are there), darker sides, 200 KB at most"""
    import numpy as np
    from PIL import Image, ImageFilter
    im = Image.open(src).convert("RGB")
    soft, a = np.asarray(im.filter(ImageFilter.GaussianBlur(5)), float), np.asarray(im, float)
    y, x = np.arange(1080)[:, None, None], np.arange(1920)[None, :, None]
    k = np.clip((y - 762) / 60, 0, 1)
    a = a * (1 - k) + soft * k
    a *= 1 - 0.72 * np.clip((y - 730) / 330, 0, 1)
    a *= 1 - 0.34 * (np.abs(x - 960) / 960) ** 2.4
    im = Image.fromarray(np.clip(a + np.random.default_rng(1).normal(0, 0.8, a.shape), 0, 255).astype("uint8"))
    for q in range(88, 40, -4):
        im.save(out, quality=q, optimize=True, progressive=True)
        if os.path.getsize(out) < 195000:
            return q


if __name__ == "__main__":
    blender, dl, build = sys.argv[1:4]
    samples = sys.argv[4] if len(sys.argv) > 4 else "1200"
    steps = (sys.argv[5] if len(sys.argv) > 5 else "get,fonts,textures,street,bake,pack,shelf").split(",")
    os.makedirs(build, exist_ok=True)
    env = dict(os.environ, STORE_DL=dl, STORE_BUILD=build, PYTHONDONTWRITEBYTECODE="1")

    def py(name, *a):
        subprocess.run([sys.executable, os.path.join(HERE, name), *a], check=True, env=env)

    def bl(name, *a):
        subprocess.run([blender, "-b", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1", "-P", os.path.join(HERE, name), "--", *a], check=True, env=env)

    for s in steps:
        print("==", s, flush=True)
        if s == "get":
            py("get.py", dl)
        elif s == "fonts":
            from fontTools.ttLib import TTFont
            os.makedirs(build + "/fonts", exist_ok=True)
            f = TTFont(os.path.join(APP, "fonts", "InterDisplay-Bold.woff2"))
            f.flavor = None
            f.save(build + "/fonts/InterDisplay-Bold.ttf")
        elif s == "textures":
            py("textures.py", dl, build)
        elif s == "street":
            bl("street.py", "512")
        elif s == "bake":
            bl("bake.py", samples, "1", "all")
        elif s == "pack":
            py("pack.py", dl, build, os.path.join(APP, "3d"))
        elif s == "shelf":
            bl("shelf.py", build + "/shelf.png", "512")
            print("quality", finish(build + "/shelf.png", os.path.join(APP, "img", "store-shelf.jpg")))
