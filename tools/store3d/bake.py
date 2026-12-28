"""The store's light, worked out by Cycles and kept in pictures:
    blender -b --factory-startup --disable-autoexec -P tools/store3d/bake.py -- [samples] [size, 1 = full] [what: all, or some of F M B env slots]

Out (STORE_BUILD/bake): <name>.exr, the light on everything that does not move (one for the front, the first middle, a middle, the
back; the sign's own light apart, it blinks), slots.npz (the light on every box, at its top and its foot), env_*.exr (what is around,
for the reflections), mesh_*.npz (the pieces, with the place of every corner in those pictures)."""
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scene import *

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
SAMPLES, SCALE, WHAT = int(args[0]) if args else 1024, float(args[1]) if len(args) > 1 else 1.0, (args[2] if len(args) > 2 else "all").split(",")
OUT = BUILD + "/bake"
os.makedirs(OUT, exist_ok=True)
SIZES = {"F": 2048, "M": 1536, "B": 1536}
GLOW = {"lamp", "globe", "shelfLamp", "lineA", "lineB", "street", "glass", "screen", *NEON}         # they give light: no light on them
# small things get more points of the picture, what is hardly seen fewer
WEIGHT = {"ceil": 0.75, "rail": 1.0, "louver": 1.0, "shelfBack": 0.6, "shelfDark": 0.7, "black": 0.8, "key": 2.2, "keyRed": 2.2, "keyGreen": 2.2, "keyDark": 2.2, "print": 1.4, "beige": 1.8, "beigeDark": 1.6, "chrome": 1.4,
          "counterTop": 1.6, "counterIn": 1.6, "counterA": 1.3, "red": 1.8, "steel": 1.3, "tiles": 1.15, "rubber": 0.7, **{"candy%d" % i: 1.5 for i in range(8)}, **{"tape%d" % i: 1.4 for i in range(4)}}
t0 = time.time()


def say(*a):
    print("BAKE", round(time.time() - t0), "s", *a, flush=True)


s = clean()
C = s.collection
try:
    bpy.context.preferences.addons["cycles"].preferences.use_hiprt = True
except Exception as e:
    say("no hiprt", e)
F, M, B = front(), middle(), back()
K = 4
Y = {"F": 0.0, "M1": 4.8, "M2": 7.2, "M3": 9.6, "M4": 12.0, "B": 14.4}


def flatten(m):
    """for the light, a surface is its colour: no small relief (the app adds it), no metal"""
    if not m or not m.use_nodes or "Principled BSDF" not in m.node_tree.nodes:
        return
    b = m.node_tree.nodes["Principled BSDF"]
    for l in list(m.node_tree.links):
        if l.to_node == b and l.to_socket.name in ("Normal", "Metallic"):
            m.node_tree.links.remove(l)
    b.inputs["Metallic"].default_value = 0


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        for u in list(o.data.uv_layers)[1:]:
            o.data.uv_layers.remove(u)
        o.data.uv_layers[0].name = "UV0"
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    objs[0].name = name
    return objs[0]


def unwrap(o, size, weights):
    """each corner's place in the light picture (UV map "LM")"""
    me = o.data
    lm = me.uv_layers.new(name="LM")
    me.uv_layers.active = lm
    lm.active_render = False
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=radians(50), island_margin=0.0, area_weight=0.0, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    n = len(me.loops)
    a = np.empty(n * 2, dtype=np.float32)
    me.uv_layers["LM"].data.foreach_get("uv", a)
    a = a.reshape(-1, 2)
    ls = np.empty(len(me.polygons), dtype=np.int32); me.polygons.foreach_get("loop_start", ls)
    mi = np.empty(len(me.polygons), dtype=np.int32); me.polygons.foreach_get("material_index", mi)
    tot = np.empty(len(me.polygons), dtype=np.int32); me.polygons.foreach_get("loop_total", tot)
    w = np.array([weights.get(m.name, 1.6 if m.name not in MATS else 1.0) for m in me.materials], dtype=np.float32)
    # in metres, times what each material deserves; then nothing thinner than three points of the picture (a rail of the ceiling, a
    # blade of a lamp would fall between two points and stay black)
    ar = np.empty(len(me.polygons), dtype=np.float32); me.polygons.foreach_get("area", ar)
    flat = sum(abs(np.sum(a[s:s + t, 0] * np.roll(a[s:s + t, 1], -1) - np.roll(a[s:s + t, 0], -1) * a[s:s + t, 1])) / 2 for s, t in zip(ls, tot))
    a *= (ar.sum() / flat) ** 0.5
    a *= np.repeat(w[mi], tot)[:, None]
    dens = size * (0.42 / float((ar * w[mi] ** 2).sum())) ** 0.5
    thin, wide = 3.6 / dens, 0
    from bpy_extras.mesh_utils import mesh_linked_uv_islands
    for isl in mesh_linked_uv_islands(me):
        li = np.concatenate([np.arange(ls[f], ls[f] + tot[f]) for f in isl])
        q = a[li]
        e = np.concatenate([np.roll(a[ls[f]:ls[f] + tot[f]], -1, 0) - a[ls[f]:ls[f] + tot[f]] for f in isl])
        d = e[np.argmax((e * e).sum(1))]
        c, s1 = d / max(1e-9, np.hypot(*d))
        q = np.stack([q[:, 0] * c + q[:, 1] * s1, -q[:, 0] * s1 + q[:, 1] * c], 1)       # its longest side level
        lo = q.min(0)
        ext = q.max(0) - lo
        for k in (0, 1):
            if 1e-7 < ext[k] < thin:
                q[:, k] = lo[k] + (q[:, k] - lo[k]) * thin / ext[k]
                wide += 1
        a[li] = q
    a = a.astype(np.float32)
    say("islands made wider:", wide)
    me.uv_layers["LM"].data.foreach_set("uv", a.reshape(-1))
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, rotate_method="AXIS_ALIGNED", scale=True, margin_method="FRACTION", margin=2.6 / size, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")
    area = sum(p.area for p in me.polygons)
    me.uv_layers["LM"].data.foreach_get("uv", b := np.empty(n * 2, dtype=np.float32))
    b = b.reshape(-1, 2)
    used = 0.0
    for st, tt in zip(ls, tot):
        q = b[st:st + tt]
        used += abs(np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1])) / 2
    say("unwrapped", o.name, len(me.polygons), "faces,", round(area, 1), "m2, picture used", round(used * 100), "%,", round((used * size * size / area) ** 0.5), "points a metre")


# ---------------- the pieces
obj = {}
glow = {}
for P in (F, M, B):
    objs = finish(P, C, 0.0) + (place_props(P, C) if P.props else [])
    lit = [o for o in objs if o.get("mat") not in GLOW]
    glow[P.name] = [o for o in objs if o.get("mat") in GLOW]
    for o in lit:
        o.location = (0, 0, 0)
    obj[P.name] = join(lit, "LM_" + P.name)
    unwrap(obj[P.name], SIZES[P.name], WEIGHT)
for m in bpy.data.materials:
    flatten(m)
inst = {}
for name, y in Y.items():
    k = name[0]
    o = obj[k] if name in ("F", "M1", "B") else bpy.data.objects.new("LM_" + name, obj[k].data)
    if o.name not in C.objects:
        C.objects.link(o)
    o.location.y = y
    inst[name] = o
    for g in glow[k]:
        q = g if name in ("F", "M1", "B") else bpy.data.objects.new(g.name, g.data)
        if q.name not in C.objects:
            C.objects.link(q)
        q.location.y = y
        if g.get("mat") == "glass":
            q.hide_render = True                              # what is behind glass is lit all the same, with less noise
    boxes({"F": F, "M": M, "B": B}[k], C, y, BUILD + "/covers.jpg", int(y))
lights = light_street(C)
flatten(bpy.data.materials.get("posters"))


def night(neon):
    """neon: only the sign; else everything but the sign"""
    for m in bpy.data.materials:
        if m.name in MATS and MATS[m.name][4]:
            b = m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"]
            b.default_value = MATS[m.name][4][1] if (m.name in NEON) == neon else 0.0
    bpy.data.materials["street"].node_tree.nodes["Emission"].inputs[1].default_value = 0.0 if neon else 1.6
    for l in lights:
        l.hide_render = neon


s.cycles.max_bounces, s.cycles.diffuse_bounces, s.cycles.glossy_bounces = 8, 6, 2
s.cycles.sample_clamp_indirect = 8
s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
s.render.bake.use_pass_direct = s.render.bake.use_pass_indirect = True
s.render.bake.use_pass_color = False


def target(o, img):
    for m in o.data.materials:
        n = m.node_tree.nodes
        t = n.get("LMT") or n.new("ShaderNodeTexImage")
        t.name = "LMT"
        t.image = img
        if "LMU" not in n:
            u = n.new("ShaderNodeUVMap"); u.name = "LMU"; u.uv_map = "LM"
            m.node_tree.links.new(u.outputs[0], t.inputs[0])
        n.active = t


def bake(o, name, size, samples, margin=6):
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    target(o, img)
    bpy.ops.object.select_all(action="DESELECT")
    o.hide_select = False
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    o.data.uv_layers.active = o.data.uv_layers["LM"]
    s.cycles.samples = samples
    s.cycles.use_adaptive_sampling = False
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=margin, margin_type="EXTEND", use_clear=True)
    a = np.empty(size * size * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return img, a.reshape(size, size, 4)


def denoise(img, name):
    """Open Image Denoise, by Blender's compositor"""
    s.use_nodes = True
    nt = s.node_tree
    nt.nodes.clear()
    i, d, o = nt.nodes.new("CompositorNodeImage"), nt.nodes.new("CompositorNodeDenoise"), nt.nodes.new("CompositorNodeComposite")
    i.image = img
    d.use_hdr, d.prefilter = True, "NONE"
    nt.links.new(i.outputs[0], d.inputs[0]); nt.links.new(d.outputs[0], o.inputs[0])
    r = s.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = img.size[0], img.size[1], 100
    s.view_settings.view_transform = "Raw"
    r.image_settings.file_format, r.image_settings.color_depth, r.image_settings.color_mode, r.image_settings.exr_codec = "OPEN_EXR", "16", "RGB", "ZIP"
    r.filepath = "%s/%s.exr" % (OUT, name)
    cam = s.camera
    if not cam:
        c = bpy.data.cameras.new("c"); cam = bpy.data.objects.new("c", c); C.objects.link(cam); s.camera = cam
    e = s.render.engine
    s.render.engine = "BLENDER_WORKBENCH"                     # (nothing of the scene is asked by the compositor)
    bpy.ops.render.render(write_still=True)
    s.render.engine = e
    s.use_nodes = False
    bpy.data.images.remove(img)


def want(k):
    return "all" in WHAT or k in WHAT


jobs = [("F", "F", False), ("M", "M1", False), ("M", "M2", False), ("B", "B", False), ("M", "M4", True), ("M", "M3", True), ("B", "B", True)]
for k, name, neon in jobs:
    if not want(k):
        continue
    night(neon)
    size = int(SIZES[k] * SCALE) // (2 if neon else 1)
    img, a = bake(inst[name], name + ("n" if neon else ""), size, SAMPLES * (2 if neon else 1))
    say("lit", img.name, size, "max", float(a[..., :3].max()), "mean", float(a[..., :3].mean()))
    denoise(img, name + ("_neon" if neon else ""))

# ---------------- the light on every box: a sheet just before each one, 2 x 4 points
if want("slots"):
    out, meta = {}, {}
    for k, P in (("F", F), ("M", M), ("B", B)):
        cells = [(f, a, z) for f in P.faces for a in f["x"] for z in f["z"]]
        flat4 = [a for a in P.anchors if a["kind"] in ("end", "poster", "still", "give")]      # then the frames' (and the counter's)
        cols = 32
        rows = -(-(len(cells) + len(flat4)) // cols)
        size = max(cols * 2, rows * 4)
        size = 1 << (size - 1).bit_length()
        me = bpy.data.meshes.new("slots" + k)
        v, uv = [], []
        for i, (f, a, z) in enumerate(cells):
            m = slot_matrix(f, a, z)
            w, h = BOX[0] / 2, BOX[1]
            v += [m @ Vector(q) for q in ((-w, 0, 0.0016), (w, 0, 0.0016), (w, h, 0.0016), (-w, h, 0.0016))]
            x, y = (i % cols) * 2 / size, (i // cols) * 4 / size
            uv += [(x, y), (x + 2 / size, y), (x + 2 / size, y + 4 / size), (x, y + 4 / size)]
        for i, a in enumerate(flat4, len(cells)):
            q, u, w = Vector(a["o"]), Vector(a["u"]), Vector(a["v"])
            q += u.cross(w).normalized() * 0.003
            v += [q, q + u, q + u + w, q + w]
            x, y = (i % cols) * 2 / size, (i // cols) * 4 / size
            uv += [(x, y), (x + 2 / size, y), (x + 2 / size, y + 4 / size), (x, y + 4 / size)]
        cells += flat4
        me.from_pydata(v, [], [tuple(range(i, i + 4)) for i in range(0, len(v), 4)])
        for n in ("UV0", "LM"):
            d = me.uv_layers.new(name=n).data
            for i, q in enumerate(uv):
                d[i].uv = q
        m = bpy.data.materials.new("slots" + k); m.use_nodes = True
        me.materials.append(m)
        o = bpy.data.objects.new("slots" + k, me)
        C.objects.link(o)
        for q in ("visible_diffuse", "visible_glossy", "visible_shadow", "visible_transmission", "visible_camera"):
            setattr(o, q, False)
        for name, neon in {"F": [("F", False)], "M": [("M1", False), ("M2", False), ("M4", True), ("M3", True)], "B": [("B", False), ("B", True)]}[k]:
            night(neon)
            o.location.y = Y[name]
            img, a = bake(o, "slots", size, 4096, 0)
            a = a[:rows * 4, :cols * 2, :3].reshape(rows, 4, cols, 2, 3).mean(axis=3).transpose(0, 2, 1, 3).reshape(-1, 4, 3)[:len(cells)]
            out[name + ("_neon" if neon else "")] = np.stack([a[:, :2].mean(1), a[:, 2:].mean(1)], 1)       # foot, top
            bpy.data.images.remove(img)
            say("boxes lit", name, neon, len(cells))
        bpy.data.objects.remove(o)
    # the box put on the counter
    np.savez(OUT + "/slots.npz", **out)

# ---------------- what is around, for the reflections
if want("env"):
    night(False)
    for m in ("lamp",):
        pass
    cam = bpy.data.cameras.new("pano"); co = bpy.data.objects.new("pano", cam); C.objects.link(co)
    s.camera = co
    cam.type = "PANO"
    cam.panorama_type = "EQUIRECTANGULAR"
    s.render.engine = "CYCLES"
    s.cycles.samples, s.cycles.use_denoising, s.cycles.denoiser = 256, True, "OPENIMAGEDENOISE"
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = 1024, 512, 100
    s.view_settings.view_transform = "Raw"
    s.render.image_settings.file_format, s.render.image_settings.color_depth = "OPEN_EXR", "16"
    for name, at in (("F", (1.2, 2.3, 1.35)), ("M", (0.0, 8.4, 1.35))):
        co.location, co.rotation_euler = at, (pi / 2, 0, 0)
        s.render.filepath = "%s/env_%s.exr" % (OUT, name)
        bpy.ops.render.render(write_still=True)
        say("around", name)


# ---------------- the pieces, as numbers
def mesh_out(o, lm=True):
    me = o.data
    me.calc_loop_triangles()
    n = len(me.loops)
    co = np.empty(len(me.vertices) * 3, dtype=np.float32); me.vertices.foreach_get("co", co)
    vi = np.empty(n, dtype=np.int32); me.loops.foreach_get("vertex_index", vi)
    no = np.empty(n * 3, dtype=np.float32); me.corner_normals.foreach_get("vector", no)
    u0 = np.empty(n * 2, dtype=np.float32); me.uv_layers[0].data.foreach_get("uv", u0)
    u1 = np.zeros(n * 2, dtype=np.float32)
    if lm:
        me.uv_layers["LM"].data.foreach_get("uv", u1)
    tl = np.empty(len(me.loop_triangles) * 3, dtype=np.int32); me.loop_triangles.foreach_get("loops", tl)
    tm = np.empty(len(me.loop_triangles), dtype=np.int32); me.loop_triangles.foreach_get("material_index", tm)
    return dict(p=co.reshape(-1, 3)[vi], n=no.reshape(-1, 3), u=u0.reshape(-1, 2), l=u1.reshape(-1, 2), t=tl.reshape(-1, 3), m=tm, names=np.array([m.name for m in me.materials]))


for k, P in (("F", F), ("M", M), ("B", B)):
    d = {}
    for i, o in enumerate([obj[k]] + glow[k]):
        for a, b in mesh_out(o, i == 0).items():
            d["%d_%s" % (i, a)] = b
    d["count"] = np.array(1 + len(glow[k]))
    np.savez(OUT + "/mesh_%s.npz" % k, **d)
    json.dump({"faces": P.faces, "anchors": P.anchors}, open(OUT + "/plan_%s.json" % k, "w"))
json.dump({k: v for k, v in MATS.items()}, open(OUT + "/mats.json", "w"))
say("done")
