"""The Video Store's scene in one small file, for js/store3d.room.js:
    python tools/store3d/pack.py <downloads> <build> <app/3d>

store.bin (computers) and store-s.bin (phones: its pictures half as wide and half as high). "APLS", the length of the header, the
header (JSON: what is where), then the pieces: corners of 24 bytes, triangles, pictures in WebP."""
import json, os, struct, sys
os.environ["OPENCV_IO_ENABLE_OPENEXR"] = "1"
import io
import cv2
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import textures

dl, build, out = sys.argv[1:4]
BAKE, PH = build + "/bake", dl + "/polyhaven"
LAY = textures.LAYERS
MATS = json.load(open(BAKE + "/mats.json"))
SPECIAL = ("glass", "street", "screen")                      # drawn apart
NEON = ("neonPink", "neonCyan", "neonGold")
os.makedirs(out, exist_ok=True)


def lin(h):
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def exr(name):
    return np.maximum(cv2.imread(name, cv2.IMREAD_UNCHANGED)[..., 2::-1].astype(np.float32), 0)


def webp(im, q, **k):
    b = io.BytesIO()
    im.save(b, "WEBP", quality=q, method=6, **k)
    return b.getvalue()


def light(a, most, q, size):
    """light in 8 bits: a curve that keeps the shadows; `most` is the brightest it can say"""
    if a.shape[1] != size:
        a = cv2.resize(a, (size, size * a.shape[0] // a.shape[1]), interpolation=cv2.INTER_AREA)
    v = np.clip(a / most, 0, 1) ** (1 / 2.2) * 255
    rng = np.random.default_rng(1)
    return webp(Image.fromarray(np.clip(v + rng.random(v.shape[:2])[..., None] - 0.5 + 0.5, 0, 255).astype("uint8")), q)


# ---------------------------------------------------------------- the props' pictures, side by side in two sheets
SIDE = {"television_02": 512, "potted_plant_02_pot": 256, "potted_plant_02_leaves": 512, "rubber_duck_toy": 128, "fire_alarm": 128, "office_notepads": 128, "vintage_stapler": 128}


def sheets(names):
    todo = sorted(set(names), key=lambda n: -SIDE.get(n, 256))
    where, free = {}, [(l, x, y, 512) for l in (0, 1) for y in (0, 512) for x in (0, 512)]
    for n in todo:
        s = SIDE.get(n, 256)
        free.sort(key=lambda f: (f[3], f[0]))
        l, x, y, w = next(f for f in free if f[3] >= s)
        free.remove((l, x, y, w))
        while w > s:                                         # cut in four, three are kept for later
            w //= 2
            free += [(l, x + w, y, w), (l, x, y + w, w), (l, x + w, y + w, w)]
        where[n] = (l, x, y, s)
    base = [np.zeros((1024, 1024, 3), np.uint8) + 40 for _ in range(2)]
    nr = [np.zeros((1024, 1024, 3), np.uint8) + np.array([128, 128, 200], np.uint8) for _ in range(2)]
    for n, (l, x, y, s) in where.items():
        d = None
        for folder in os.listdir(PH):
            t = "%s/%s/textures/%s_diff_1k.jpg" % (PH, folder, n)
            if os.path.exists(t):
                d = "%s/%s/textures/%s" % (PH, folder, n)
        if not d:
            print("no picture for", n)
            continue

        def get(k):
            for e in ("_1k.jpg", "_1k.png"):
                if os.path.exists(d + k + e):
                    return np.asarray(Image.open(d + k + e).convert("RGB").resize((s, s), Image.LANCZOS))
        a, no, r = get("_diff"), get("_nor_gl"), get("_arm")
        rough = r[..., 1] if r is not None else (get("_rough")[..., 1] if get("_rough") is not None else np.full((s, s), 160, np.uint8))
        if n.endswith("leaves"):                             # the black between the leaves must not show on their edges
            m = (a.sum(-1) < 40).astype(np.uint8)
            a = cv2.inpaint(np.ascontiguousarray(a), m, 5, cv2.INPAINT_TELEA)
        base[l][y:y + s, x:x + s] = a
        nr[l][y:y + s, x:x + s] = np.dstack([no[..., 0], no[..., 1], rough]) if no is not None else 128
    return where, base, nr


# ---------------------------------------------------------------- the pieces
meshes = {k: np.load(BAKE + "/mesh_%s.npz" % k) for k in "FMB"}
props = []
for d in meshes.values():
    for i in range(int(d["count"])):
        props += [n for n in d["%d_names" % i] if n not in MATS]
where, pbase, pnr = sheets([p.split(".")[0] for p in props])
table, index, tints = [], {}, {}
for folder in os.listdir(PH):
    g = "%s/%s/%s.gltf" % (PH, folder, folder)
    if os.path.exists(g):
        for m in json.load(open(g))["materials"]:
            tints[m["name"]] = m.get("pbrMetallicRoughness", {}).get("baseColorFactor", [1, 1, 1, 1])[:3]


def mat(name):
    """a line of the table of materials: tint, roughness | light given, metal | layer, kind (0; 1 the neon; 2 a mirror: the tiles), relief"""
    if name in index:
        return index[name]
    if name in MATS:
        layer, tint, rough, metal, em = MATS[name]
        e = lin(em[0]) * em[1] if em else np.zeros(3)
        kind = 1 if name in NEON else 2 if name in ("tiles",) else 0
        line = [*(lin(tint) * {"ceil": 1.35, "rail": 1.65}.get(name, 1.0)), rough, *e, metal, LAY[layer][0], kind, {"tiles": 0.6, "carpet": 1.0, "ceil": 1.0, "wall": 0.45, "wallLow": 0.45, "teal": 0.5}.get(name, 1.0), 0]
    else:
        l, x, y, s = where[name.split(".")[0]]
        line = [*tints.get(name.split(".")[0], (1, 1, 1)), 1, 0, 0, 0, 0, LAY["propsA"][0] + l, 0, 1, 1]
    index[name] = len(table)
    table.append(line)
    return index[name]


blobs, head = [], {"v": 2, "mesh": {}, "img": {}}


def blob(b):
    off = sum(len(x) for x in blobs)
    pad = -len(b) % 4
    blobs.append(bytes(b) + b"\0" * pad)
    return [off, len(b)]


for k, d in meshes.items():
    P, N, U, L, MI, G = [], [], [], [], [], []
    for i in range(int(d["count"])):
        g = lambda a: d["%d_%s" % (i, a)]
        names, t, m = list(g("names")), g("t"), g("m")
        c = t.reshape(-1)
        mi = np.repeat(np.array([mat(n) for n in names], np.uint8)[m], 3)
        u = g("u")[c].copy()
        atlas = np.zeros(len(c), bool)
        for j, n in enumerate(names):
            if n not in MATS:
                l, x, y, s = where[n.split(".")[0]]
                q = np.repeat(m == j, 3)
                v = np.clip(u[q], 0, 1)
                u[q] = np.stack([(x + 0.5 + v[:, 0] * (s - 1)) / 1024, 1 - (y + 0.5 + (1 - v[:, 1]) * (s - 1)) / 1024], 1)
                atlas |= q
        kind = names[0] if names[0] in SPECIAL else ""
        if kind != "street" and not atlas.any() and names[0] not in ("print", "screen"):
            pass
        P.append(g("p")[c]); N.append(g("n")[c]); U.append(np.dstack([u[:, 0], 1 - u[:, 1]])[0]); L.append(np.dstack([g("l")[c][:, 0], 1 - g("l")[c][:, 1]])[0]); MI.append(mi)
        G.append(np.full(len(c), SPECIAL.index(kind) + 1 if kind else 0, np.uint8))
    P, N, U, L, MI, G = [np.concatenate(x) for x in (P, N, U, L, MI, G)]
    # in the app's axes: x to the right, y up, z toward the door
    P = np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1)
    N = np.stack([N[:, 0], N[:, 2], -N[:, 1]], 1)
    lo, hi = P.min(0), P.max(0)
    q = np.zeros((len(P), 12), "<u2")
    q[:, 0:3] = np.round((P - lo) / (hi - lo) * 65535)
    q[:, 3] = MI
    n8 = np.clip(np.round(N * 127), -127, 127).astype(np.int8)
    q[:, 4] = (n8[:, 0].astype(np.uint8).astype(np.uint16)) | (n8[:, 1].astype(np.uint8).astype(np.uint16) << 8)
    q[:, 5] = n8[:, 2].astype(np.uint8)
    flat = np.array([t[8] >= 7 or n in SPECIAL for n, t in zip(index, table)])[MI]      # a place in a sheet: 0 to 1; else metres of a tile, to 64
    big = np.where(flat[:, None], np.clip((U + 1) / 3, 0, 1) * 65535, np.clip(U + 32, 0, 63.999) * 1024)
    q[:, 6:8] = np.round(big).astype(np.uint16)
    q[:, 8:10] = np.round(np.clip(L, 0, 1) * 65535)
    q[:, 10] = flat
    uniq, first, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
    order = np.argsort(first)
    rank = np.empty_like(order); rank[order] = np.arange(len(order))
    verts, idx = uniq[order][:, :10], rank[inv.reshape(-1)]
    fl = uniq[order][:, 10]
    verts[:, 5] |= (fl << 8).astype(np.uint16)
    tri, tg = idx.reshape(-1, 3), G.reshape(-1, 3)[:, 0]
    ok = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])
    tri, tg = tri[ok], tg[ok]
    parts, runs = [], {}
    n = 0
    for gi, name in enumerate(("solid",) + SPECIAL):
        a = tri[tg == gi]
        runs[name] = [n * 3, len(a) * 3]
        n += len(a)
        parts.append(a)
    tri = np.concatenate(parts)
    head["mesh"][k] = {"lo": [round(float(v), 5) for v in lo], "size": [round(float(v), 5) for v in hi - lo], "n": len(verts), "v": blob(verts.astype("<u2").tobytes()), "i": blob(tri.astype("<u4" if len(verts) > 65535 else "<u2").tobytes()), "wide": len(verts) > 65535, "runs": runs}
    print("piece", k, len(verts), "corners", len(tri), "triangles", runs)
    pl = json.load(open(BAKE + "/plan_%s.json" % k))
    head["mesh"][k]["faces"], head["mesh"][k]["anchors"] = pl["faces"], [{**a, "o": [round(v, 4) for v in a["o"]], "u": [round(v, 4) for v in a["u"]], "v": [round(v, 4) for v in a["v"]]} for a in pl["anchors"]]
head["mats"] = blob(np.array(table, "<f4").tobytes())
head["matn"] = len(table)
sl = np.load(BAKE + "/slots.npz")
SM = 3.0
head["slots"] = {"max": SM, **{k: blob((np.clip(sl[k] / SM, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8).tobytes()) for k in sl.files}}
common, commonBlobs = json.loads(json.dumps(head)), list(blobs)


def write(name, small):
    global blobs
    blobs = list(commonBlobs)
    h = json.loads(json.dumps(common))
    k = 2 if small else 1
    layers = max(v[0] for v in LAY.values()) + 1
    sizes = {"base": 1024 // k, "nr": 512 // k}
    h["tex"] = {"layers": layers, **sizes}
    for l in range(layers):
        if l in (LAY["propsA"][0], LAY["propsB"][0]):
            i = l - LAY["propsA"][0]
            b, n = Image.fromarray(pbase[i]), Image.fromarray(pnr[i])
        else:
            b, n = Image.open("%s/tex/%d_base.png" % (build, l)).convert("RGB"), Image.open("%s/tex/%d_nr.png" % (build, l)).convert("RGB")
        h["img"]["b%d" % l] = blob(webp(b.resize((sizes["base"],) * 2, Image.LANCZOS) if small else b, 80 if l in (1, 2, 3) else 84))
        n = n.resize((sizes["nr"],) * 2, Image.LANCZOS)
        # what shines keeps its relief to the letter: the squares of a compressed picture would show in it
        h["img"]["n%d" % l] = blob(webp(n, 60, lossless=True) if l in (0, 5) else webp(n, 97 if l in (2, 6) else 88))
    h["lm"] = {}
    for f in ("F", "M1", "M2", "B", "M4_neon", "M3_neon", "B_neon"):
        a = exr(BAKE + "/%s.exr" % f)
        most = float(np.clip(np.percentile(a.max(-1), 99.93), 0.05, 6.0))
        s = a.shape[0] // k
        h["lm"][f] = {"max": round(most, 4), "size": s, "at": blob(light(a, most, 88 if not small else 84, s))}
        print("light", f, a.shape, "max", round(most, 2), h["lm"][f]["at"][1] // 1024, "KB")
    for f in ("F", "M"):
        a = exr(BAKE + "/env_%s.exr" % f)
        h["env" + f] = {"max": 12.0, "at": blob(light(a, 12.0, 90, 512 // k))}
    a = exr(build + "/street.exr")
    h["street"] = {"max": 8.0, "at": blob(light(a, 8.0, 95 if not small else 90, 2048 // (k * 1)))}
    j = json.dumps(h, separators=(",", ":")).encode()
    j += b" " * (-len(j) % 4)
    data = b"APLS" + struct.pack("<I", len(j)) + j + b"".join(blobs)
    open(os.path.join(out, name), "wb").write(data)
    img = sum(v[1] for v in h["img"].values())
    print(name, round(len(data) / 1e6, 2), "MB: pieces", round(sum(len(b) for b in commonBlobs) / 1e6, 2), "materials", round(img / 1e6, 2), "light", round(sum(v["at"][1] for v in h["lm"].values()) / 1e6, 2), "street", round(h["street"]["at"][1] / 1e3), "KB")


write("store.bin", False)
write("store-s.bin", True)
