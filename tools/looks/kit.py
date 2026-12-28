"""What the themes' scenes share (cinema.py, station.py): the camera and the render, the materials, the shapes.
One unit = 100 pixels of a 1920 x 1080 page; the camera looks along +y, from y = -30."""
import bpy, math, os, random, sys
from mathutils import Vector

A = sys.argv[sys.argv.index("--") + 1:]
LAYER, SAMPLES, SCALE, OUT = A[0], int(A[1]), int(A[2]), A[3]
DL = os.environ.get("LOOKS_DL", "E:/blender-apl/looks/dl")
S = bpy.context.scene
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
random.seed(4)

# ---------- render ----------
p = bpy.context.preferences.addons["cycles"].preferences
p.compute_device_type = "HIP"; p.get_devices()
for d in p.devices: d.use = d.type == "HIP" and "7800" in d.name
S.render.engine = "CYCLES"; S.cycles.device = "GPU"; S.cycles.samples = SAMPLES
S.cycles.use_denoising = True; S.cycles.denoiser = "OPENIMAGEDENOISE"
S.cycles.max_bounces = 8; S.cycles.sample_clamp_indirect = 6
S.render.resolution_x, S.render.resolution_y, S.render.resolution_percentage = 1920, 1080, SCALE
S.render.film_transparent = LAYER != "foyer"
S.render.image_settings.file_format = "PNG"; S.render.image_settings.color_mode = "RGBA"; S.render.image_settings.color_depth = "16"
S.view_settings.view_transform = "AgX"; S.view_settings.look = "AgX - Medium High Contrast"
S.world = bpy.data.worlds.new("w"); S.world.use_nodes = True
S.world.node_tree.nodes["Background"].inputs[0].default_value = (0.05, 0.03, 0.03, 1); S.world.node_tree.nodes["Background"].inputs[1].default_value = 0.25
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); S.collection.objects.link(cam); S.camera = cam
cam.location = (0, -30, 0); cam.rotation_euler = (math.pi / 2, 0, 0); cam.data.sensor_width = 36; cam.data.lens = 36 * 30 / 19.2; cam.data.clip_end = 200
X = lambda px: (px - 960) / 100.0
Z = lambda py: (540 - py) / 100.0

# ---------- materials ----------
def mat(name, color, rough=0.5, metal=0.0, **k):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    for n, v in k.items(): b.inputs[n.replace("_", " ")].default_value = v
    return m
def tex(m, folder, scale, color=None, strength=0.6, mix=None, rough=True):
    """a Poly Haven material on m, by the object's own coordinates"""
    t, L, b = m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]
    co, mp = t.new("ShaderNodeTexCoord"), t.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (scale, scale, scale)
    L.new(co.outputs["UV"], mp.inputs["Vector"])
    def img(k, data):
        n = t.new("ShaderNodeTexImage"); n.image = bpy.data.images.load(f"{DL}/tex/{folder}/{k}.jpg"); L.new(mp.outputs["Vector"], n.inputs["Vector"])
        if data: n.image.colorspace_settings.name = "Non-Color"
        return n
    if color == "own": L.new(img("Diffuse", False).outputs["Color"], b.inputs["Base Color"])
    elif mix:
        r = t.new("ShaderNodeValToRGB"); L.new(img("Diffuse", False).outputs["Color"], r.inputs["Fac"]); L.new(r.outputs["Color"], b.inputs["Base Color"])
        r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = mix[2], mix[3]
        r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = (*mix[0], 1), (*mix[1], 1)
    if rough: L.new(img("Rough", True).outputs["Color"], b.inputs["Roughness"])
    nm = t.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = strength; L.new(img("nor_gl", True).outputs["Color"], nm.inputs["Color"]); L.new(nm.outputs["Normal"], b.inputs["Normal"])
    return m
def aged(m, dark=(0.10, 0.045, 0.012), dist=0.12):
    """gold leaf: darker in the hollows, a little uneven"""
    t, L, b = m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]
    ao = t.new("ShaderNodeAmbientOcclusion"); ao.inputs["Distance"].default_value = dist; ao.samples = 8
    r = t.new("ShaderNodeValToRGB"); r.color_ramp.elements[0].position = 0.35; r.color_ramp.elements[1].position = 0.9
    r.color_ramp.elements[0].color = (*dark, 1); r.color_ramp.elements[1].color = b.inputs["Base Color"].default_value
    L.new(ao.outputs["AO"], r.inputs["Fac"]); L.new(r.outputs["Color"], b.inputs["Base Color"])
    n = t.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = 9; n.inputs["Detail"].default_value = 6
    q = t.new("ShaderNodeMapRange"); q.inputs["To Min"].default_value = 0.22; q.inputs["To Max"].default_value = 0.46
    L.new(n.outputs["Fac"], q.inputs["Value"]); L.new(q.outputs["Result"], b.inputs["Roughness"])
    bp = t.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.12; bp.inputs["Distance"].default_value = 0.01; L.new(n.outputs["Fac"], bp.inputs["Height"]); L.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m
def glow(name, color, power):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; t.nodes.remove(t.nodes["Principled BSDF"])
    e = t.nodes.new("ShaderNodeEmission"); e.inputs[0].default_value = (*color, 1); e.inputs[1].default_value = power
    t.links.new(e.outputs[0], t.nodes["Material Output"].inputs[0]); return m
def velvet(name, c, edge):
    m = mat(name, c, 0.85, 0, Sheen_Weight=1.0, Sheen_Roughness=0.32, Specular_IOR_Level=0.15); m.node_tree.nodes["Principled BSDF"].inputs["Sheen Tint"].default_value = (*edge, 1)
    t, L, b = m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]
    n = t.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = 180; n.inputs["Detail"].default_value = 3
    bp = t.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.25; bp.inputs["Distance"].default_value = 0.004; L.new(n.outputs["Fac"], bp.inputs["Height"]); L.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m
# ---------- shapes ----------
def mesh(name, verts, faces, m, smooth=True, uv=None):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    if uv:
        l = me.uv_layers.new(name="uv").data
        for poly in me.polygons:
            for li, vi in zip(poly.loop_indices, poly.vertices): l[li].uv = uv[vi]
    if smooth: me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    o = bpy.data.objects.new(name, me); S.collection.objects.link(o); me.materials.append(m); return o
def sheet(name, f, nu, nv, m, thick=0.0, uvs=(1, 1)):
    vs = [f(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
    fs = [(j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i) for j in range(nv) for i in range(nu)]
    o = mesh(name, vs, fs, m, True, [(i / nu * uvs[0], j / nv * uvs[1]) for j in range(nv + 1) for i in range(nu + 1)])
    if thick: s = o.modifiers.new("s", "SOLIDIFY"); s.thickness = thick
    return o
def box(name, x0, x1, y0, y1, z0, z1, m, bevel=0.0, seg=4):
    v = [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
    o = mesh(name, v, [(0, 1, 5, 4), (1, 3, 7, 5), (3, 2, 6, 7), (2, 0, 4, 6), (4, 5, 7, 6), (2, 3, 1, 0)], m, False)
    l = o.data.uv_layers.new(name="uv").data
    for poly in o.data.polygons:
        for li, vi in zip(poly.loop_indices, poly.vertices): c = o.data.vertices[vi].co; n = poly.normal; l[li].uv = (c.x, c.y) if abs(n.z) > 0.5 else (c.x + c.y, c.z)
    if bevel: b = o.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = seg; o.data.polygons.foreach_set("use_smooth", [True] * 6)
    return o
def sweep(name, path, profile, m, closed=False):
    """profile [(out, forward)] carried along path [(x, z)], out = away from the inside of the path"""
    n, k = len(path), len(profile); vs = []
    for i, (x, z) in enumerate(path):
        a = path[i - 1] if (i or closed) else path[0]; b = path[(i + 1) % n] if (i < n - 1 or closed) else path[-1]
        d = Vector((b[0] - a[0], b[1] - a[1])).normalized(); nx, nz = -d.y, d.x
        for o, f in profile: vs.append((x + nx * o, -f, z + nz * o))
    fs = [(i * k + j, i * k + j + 1, ((i + 1) % n) * k + j + 1, ((i + 1) % n) * k + j) for i in range(n if closed else n - 1) for j in range(k - 1)]
    return mesh(name, vs, fs, m)
def arc(cx, cz, r, a0, a1, n): return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
def along(path, step, first=0.0):
    out, need = [], first
    for a, b in zip(path, path[1:]):
        L = math.hypot(b[0] - a[0], b[1] - a[1]); t = need
        while t < L: out.append((a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L, math.atan2(b[1] - a[1], b[0] - a[0]))); t += step
        need = t - L
    return out
def many(name, base, places, m):
    base.data.materials.clear(); base.data.materials.append(m)
    for i, (loc, rot, sc) in enumerate(places):
        o = bpy.data.objects.new(f"{name}{i}", base.data); o.location, o.rotation_euler, o.scale = loc, rot, sc; S.collection.objects.link(o)
    bpy.data.objects.remove(base)
def ball(r=1.0, seg=24):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=r); o = bpy.context.object; bpy.ops.object.shade_smooth(); return o
def area(loc, to, size, power, color, sy=None):
    l = bpy.data.lights.new("a", "AREA"); l.energy, l.color, l.size = power, color, size
    if sy: l.shape, l.size_y = "RECTANGLE", sy
    o = bpy.data.objects.new("a", l); o.location = loc; o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); S.collection.objects.link(o); return o
def spot(loc, to, power, color, angle=50, blend=0.8, r=0.2):
    l = bpy.data.lights.new("s", "SPOT"); l.energy, l.color, l.spot_size, l.spot_blend, l.shadow_soft_size = power, color, math.radians(angle), blend, r
    o = bpy.data.objects.new("s", l); o.location = loc; o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); S.collection.objects.link(o); return o
WARM, AMBER, COOL = (1.0, 0.72, 0.42), (1.0, 0.5, 0.18), (0.62, 0.75, 1.0)

# ---------- the pieces of the interface: seen straight from the front, one unit = 100 pixels, 3 pictures' pixels for one of the page ----------
def flat(w, h):
    cam.data.type = "ORTHO"; cam.data.ortho_scale = max(w, h) / 100.0; S.render.resolution_x, S.render.resolution_y = w * 3, h * 3; S.render.resolution_percentage = 100
def rounded(w, h, r, n=10):
    return [(-w, -h + r)] + arc(-w + r, h - r, r, 180, 90, n) + arc(w - r, h - r, r, 90, 0, n) + arc(w - r, -h + r, r, 0, -90, n) + arc(-w + r, -h + r, r, -90, -180, n)[:-1]
def piece_light():
    area((0, -5, 6.5), (0, 0, 0), 5, 420, (1.0, 0.86, 0.68), 2.5); area((-5, -4, 1), (0, 0, 0), 3, 70, (1.0, 0.74, 0.5)); area((5, -4, -3), (0, 0, 0), 3, 40, (1.0, 0.6, 0.4))
