"""Pictures of the store straight from Blender, to judge the models and the light before they are baked:
    blender -b --factory-startup --disable-autoexec -P tools/store3d/shots.py -- <folder> [names] [samples] [width]"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scene import *

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = args[0] if args else BUILD + "/shots"
NAMES = args[1].split(",") if len(args) > 1 and args[1] != "all" else None
SAMPLES = int(args[2]) if len(args) > 2 else 64
WIDTH = int(args[3]) if len(args) > 3 else 1280
K = 3
s = clean()
C = s.collection
parts = [(front(), 0.0)] + [(middle(), 4.8 + 2.4 * i) for i in range(K)] + [(back(), 4.8 + 2.4 * K)]
D = 4.8 + 2.4 * K + 2.4
atlas = os.environ.get("COVERS", BUILD + "/posters.jpg")
for i, (p, y) in enumerate(parts):
    finish(p, C, y)
    boxes(p, C, y, atlas if os.path.exists(atlas) else None, i)
place_props(parts[0][0], C, 0.0)
light_street(C)
# what the app puts there: posters, words
words = ["Action", "Comédie", "Science-Fiction", "Horreur", "Aventure", "Thriller", "Animation", "Drame"]
font = bpy.data.fonts.load(BUILD + "/fonts/InterDisplay-Bold.ttf")
pm = bpy.data.materials.get("posters")
r = random.Random(2)
for p, y in parts:
    for a in p.anchors:
        if a["kind"] in ("end", "poster", "still") and pm:
            me = bpy.data.meshes.new("a")
            o, u, v = Vector(a["o"]), Vector(a["u"]), Vector(a["v"])
            me.from_pydata([o, o + u, o + u + v, o + v], [], [(0, 1, 2, 3)])
            k = r.randrange(100)
            x, z = k % 10 / 10, 1 - (k // 10 + 1) / 10
            uv = me.uv_layers.new(name="UV0").data
            top = 0.1 if a["kind"] != "still" else 0.05
            for i, q in enumerate(((x, z), (x + 0.1, z), (x + 0.1, z + top), (x, z + top))):
                uv[i].uv = q
            me.materials.append(pm)
            if a["kind"] != "still": pass
            q = bpy.data.objects.new("a", me); C.objects.link(q); q.location.y = y
    for i, f in enumerate(p.faces):
        c = bpy.data.curves.new("w", "FONT"); c.body, c.font, c.align_x, c.size = r.choice(words), font, "CENTER", 0.13 if f["name"][0] in "WK" else 0.075
        o = bpy.data.objects.new("w", c); C.objects.link(o)
        yaw = math.atan2(f["n"][0], -f["n"][1])
        low = f["name"][0] in "LRN"
        zz = FASCIA[0] + 0.095 if not low else (GON["top"] + 0.045 if f["name"] != "NEW" else 1.155)
        dep = 0.06 if not low else -0.112 if f["name"] != "NEW" else -0.047
        at = Vector((*f["o"], 0)) + Vector((*f["r"], 0)) * f["len"] / 2 + Vector((*f["n"], 0)) * dep + Vector((0, y, zz))
        o.matrix_world = Matrix.Translation(at) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Rotation(pi / 2, 4, "X")
        c.materials.append(material("lamp" if False else "paper"))
CAMS = {"entrance": ((0.0, 0.35, 1.66), (0.0, 12.0, 1.42), 60), "hall": ((0.0, 5.0, 1.66), (0.0, D, 1.55), 56), "aisle": ((-2.0, 7.2 + 0.0, 1.55), (-6.3, 7.35, 1.1), 62), "corner": ((1.6, 4.4, 1.62), (4.6, 7.4, 0.95), 62),
        "shelf": ((-3.0, 4.8 + 0.88 - 1.06, 1.3), (-3.0, 5.7, 1.0), 56), "wall": ((-5.2, 6.9, 1.35), (-6.3, 7.1, 1.2), 62), "counter": ((1.55, 1.25, 1.62), (4.7, 3.0, 0.9), 58), "till": ((3.0, 2.0, 1.55), (4.3, 2.75, 0.95), 50),
        "sweets": ((2.75, 3.15, 1.0), (3.9, 3.15, 0.68), 48), "neon": ((0.0, D - 3.6, 1.6), (0.0, D, 1.75), 60), "window": ((0.6, 7.0, 1.6), (-0.9, 0.0, 1.35), 62), "machine": ((-1.0, 2.0, 1.35), (-2.3, 0.4, 0.75), 50), "back": ((3.6, D - 1.6, 1.6), (0.0, D, 1.5), 62)}
cam = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cam); C.objects.link(co); s.camera = co
s.render.resolution_x, s.render.resolution_y = WIDTH, WIDTH * 9 // 16
s.cycles.samples, s.cycles.use_denoising = SAMPLES, True
s.cycles.denoiser = "OPENIMAGEDENOISE"
s.cycles.max_bounces = 6
s.view_settings.exposure = float(os.environ.get("EXPO", "0"))
os.makedirs(OUT, exist_ok=True)
tris = {p.name: sum(sum(len(f.verts) - 2 for f in b.faces) for b in p.bms.values()) for p, y in parts}
print("TRIS", tris)
for n in NAMES or CAMS:
    a, b, fov = CAMS[n]
    co.location = a
    co.rotation_euler = (Vector(b) - Vector(a)).to_track_quat("-Z", "Y").to_euler()
    cam.sensor_fit, cam.angle = "HORIZONTAL", 2 * math.atan(math.tan(radians(fov) / 2) * 16 / 9)
    cam.clip_start = 0.03
    s.render.filepath = "%s/%s.jpg" % (OUT, n)
    s.render.image_settings.file_format = "JPEG"; s.render.image_settings.quality = 92
    bpy.ops.render.render(write_still=True)
    print("SHOT", n)
