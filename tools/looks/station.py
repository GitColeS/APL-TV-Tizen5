"""Theme "Space Station": its scenery, modelled and lit in Blender (Cycles), one picture per layer (tools/looks/kit.py).
    blender -b --factory-startup -P tools/looks/station.py -- <layer> <samples> <scale %> <out folder>
Layers: stage (the big window and its cabin, the desk under it; the film is in the window),
door-l, door-r (the two halves of the airlock), lock (its wheel), cup (the frame of the window on the Earth, the other pages),
frame, dock (a card's frame and its brackets), console (the ceiling and its long glass: the tabs, the clock), key, key-lit, lens
(the buttons, the filters, and the glass over a button's sign).
The Earth behind is tools/looks/earth.py. Everything is modelled here: no model, no picture from elsewhere."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
FONT = os.environ.get("LOOKS_FONTS", "E:/blender-apl/looks/fonts")

# ---------- materials ----------
def worn(name, color, rough=0.45, wear=(0.30, 0.30, 0.31), chips=0.5, dirt=0.35, bump=0.10):
    """painted metal: the paint gone at the edges, dirt in the hollows, a little uneven"""
    m = mat(name, color, rough); t, L, b = m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]
    co = t.new("ShaderNodeTexCoord"); n = t.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = 7; n.inputs["Detail"].default_value = 9; n.inputs["Roughness"].default_value = 0.68; L.new(co.outputs["Object"], n.inputs["Vector"])
    bv = t.new("ShaderNodeBevel"); bv.inputs["Radius"].default_value = 0.022; bv.samples = 6; ge = t.new("ShaderNodeNewGeometry")
    dot = t.new("ShaderNodeVectorMath"); dot.operation = "DOT_PRODUCT"; L.new(bv.outputs["Normal"], dot.inputs[0]); L.new(ge.outputs["Normal"], dot.inputs[1])
    ed = t.new("ShaderNodeMapRange"); ed.inputs["From Min"].default_value = 0.995; ed.inputs["From Max"].default_value = 0.86; L.new(dot.outputs["Value"], ed.inputs["Value"])
    ch = t.new("ShaderNodeMapRange"); ch.inputs["From Min"].default_value = 0.50; ch.inputs["From Max"].default_value = 0.62; L.new(n.outputs["Fac"], ch.inputs["Value"])
    mu = t.new("ShaderNodeMath"); mu.operation = "MULTIPLY"; mu.use_clamp = True; L.new(ed.outputs["Result"], mu.inputs[0]); L.new(ch.outputs["Result"], mu.inputs[1])
    m2 = t.new("ShaderNodeMath"); m2.operation = "MULTIPLY"; m2.inputs[1].default_value = chips; L.new(mu.outputs[0], m2.inputs[0])
    ao = t.new("ShaderNodeAmbientOcclusion"); ao.inputs["Distance"].default_value = 0.16; ao.samples = 6
    d = t.new("ShaderNodeMapRange"); d.inputs["To Min"].default_value = 1 - dirt; d.inputs["To Max"].default_value = 1.0; d.inputs["From Min"].default_value = 0.30; d.inputs["From Max"].default_value = 0.95; L.new(ao.outputs["AO"], d.inputs["Value"])
    g = t.new("ShaderNodeMapRange"); g.inputs["To Min"].default_value = 0.90; g.inputs["To Max"].default_value = 1.05; L.new(n.outputs["Fac"], g.inputs["Value"])
    k = t.new("ShaderNodeMath"); k.operation = "MULTIPLY"; L.new(d.outputs["Result"], k.inputs[0]); L.new(g.outputs["Result"], k.inputs[1])
    hs = t.new("ShaderNodeHueSaturation"); hs.inputs["Color"].default_value = (*color, 1); L.new(k.outputs[0], hs.inputs["Value"])
    mx = t.new("ShaderNodeMix"); mx.data_type = "RGBA"; L.new(m2.outputs[0], mx.inputs["Factor"]); L.new(hs.outputs["Color"], mx.inputs["A"]); mx.inputs["B"].default_value = (*wear, 1); L.new(mx.outputs["Result"], b.inputs["Base Color"]); L.new(m2.outputs[0], b.inputs["Metallic"])
    bp = t.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump; bp.inputs["Distance"].default_value = 0.01; L.new(n.outputs["Fac"], bp.inputs["Height"]); L.new(bp.outputs["Normal"], b.inputs["Normal"]); return m
def stripes(name, a, b_, step=0.36):
    """caution stripes at 45 degrees"""
    m = worn(name, a, 0.5); t, L = m.node_tree.nodes, m.node_tree.links; hs = [n for n in t if n.type == "HUE_SAT"][0]
    co = t.new("ShaderNodeTexCoord"); s = t.new("ShaderNodeSeparateXYZ"); L.new(co.outputs["Object"], s.inputs[0]); ad = t.new("ShaderNodeMath"); L.new(s.outputs["X"], ad.inputs[0]); L.new(s.outputs["Z"], ad.inputs[1])
    dv = t.new("ShaderNodeMath"); dv.operation = "DIVIDE"; dv.inputs[1].default_value = step; L.new(ad.outputs[0], dv.inputs[0]); fr = t.new("ShaderNodeMath"); fr.operation = "FRACT"; L.new(dv.outputs[0], fr.inputs[0])
    gt = t.new("ShaderNodeMath"); gt.operation = "GREATER_THAN"; gt.inputs[1].default_value = 0.5; L.new(fr.outputs[0], gt.inputs[0]); mx = t.new("ShaderNodeMix"); mx.data_type = "RGBA"; L.new(gt.outputs[0], mx.inputs["Factor"]); mx.inputs["A"].default_value = (*a, 1); mx.inputs["B"].default_value = (*b_, 1)
    L.new(mx.outputs["Result"], hs.inputs["Color"]); return m
WHITE = worn("white", (0.66, 0.645, 0.61)); GREY = worn("grey", (0.150, 0.158, 0.170), 0.5, (0.34, 0.34, 0.35)); SLATE = worn("slate", (0.050, 0.055, 0.064), 0.5, (0.22, 0.22, 0.23), 0.5, 0.5)
ORANGE = worn("orange", (0.80, 0.155, 0.018), 0.45); BLUE = worn("blue", (0.028, 0.115, 0.36), 0.4, chips=0.8)
STEEL = mat("steel", (0.46, 0.46, 0.47), 0.30, 1.0); DARK = mat("dark", (0.012, 0.013, 0.016), 0.42, 0.2); RUBBER = mat("rubber", (0.010, 0.010, 0.011), 0.72)
CLOTH = mat("cloth", (0.52, 0.505, 0.47), 0.9, 0, Sheen_Weight=0.3)
t_, L__, b__ = CLOTH.node_tree.nodes, CLOTH.node_tree.links, CLOTH.node_tree.nodes["Principled BSDF"]; n_ = t_.new("ShaderNodeTexNoise"); n_.inputs["Scale"].default_value = 260; bp_ = t_.new("ShaderNodeBump"); bp_.inputs["Strength"].default_value = 0.35; bp_.inputs["Distance"].default_value = 0.004; L__.new(n_.outputs["Fac"], bp_.inputs["Height"]); L__.new(bp_.outputs["Normal"], b__.inputs["Normal"])
LINE, AMB, GRN, ICE = glow("line", (1.0, 0.80, 0.58), 3.2), glow("amb", (1.0, 0.30, 0.03), 9), glow("grn", (0.16, 1.0, 0.42), 5), glow("ice", (0.46, 0.76, 1.0), 6)
SUN, SKYB, LAMP = (1.0, 0.93, 0.84), (0.40, 0.62, 1.0), (1.0, 0.60, 0.30)

# ---------- shapes ----------
def fillet(pts, r, n=8):
    """a closed outline with its corners rounded; r one number or one per corner"""
    out, m = [], len(pts)
    for i in range(m):
        a, b, c = Vector(pts[i - 1]), Vector(pts[i]), Vector(pts[(i + 1) % m]); q = r[i] if isinstance(r, (list, tuple)) else r
        u, v = (a - b), (c - b); lu, lv = u.length, v.length; u.normalize(); v.normalize(); ang = math.acos(max(-1, min(1, u.dot(v))))
        if q < 1e-5 or ang > math.pi - 1e-3: out.append(tuple(b)); continue
        d = min(q / math.tan(ang / 2), lu * 0.499, lv * 0.499); q = d * math.tan(ang / 2); p0, p1 = b + u * d, b + v * d; o = b + (u + v).normalized() * (q / math.sin(ang / 2))
        a0, a1 = math.atan2(p0.y - o.y, p0.x - o.x), math.atan2(p1.y - o.y, p1.x - o.x); da = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        out += [(o.x + q * math.cos(a0 + da * k / n), o.y + q * math.sin(a0 + da * k / n)) for k in range(n + 1)]
    return out
def rect(x0, x1, z0, z1): return [(x0, z0), (x0, z1), (x1, z1), (x1, z0)]
def cutr(x0, x1, z0, z1, c, which=(1, 1, 1, 1)):
    """a rectangle with its corners cut (bottom left, top left, top right, bottom right), going up on the left"""
    a, b, d, e = [c * w for w in which]; q = [(x0 + a, z0), (x0, z0 + a), (x0, z1 - b), (x0 + b, z1), (x1 - d, z1), (x1, z1 - d), (x1, z0 + e), (x1 - e, z0)]
    return [p for i, p in enumerate(q) if (Vector(p) - Vector(q[i - 1])).length > 1e-4]
def slab(name, pts, y, thick, m, bevel=0.02, r=0.0, holes=()):
    """an outline (x, z) made solid: its face at y, its back at y + thick"""
    c = bpy.data.curves.new(name, "CURVE"); c.dimensions = "2D"; c.fill_mode = "BOTH"; c.extrude = max(0.0, thick / 2 - bevel); c.bevel_depth = bevel; c.bevel_resolution = 3; c.offset = -bevel
    for ring in (fillet(pts, r) if r else pts, *holes):
        s = c.splines.new("POLY"); s.points.add(len(ring) - 1); s.use_cyclic_u = True
        for i, (x, z) in enumerate(ring): s.points[i].co = (x, z, 0, 1)
    o = bpy.data.objects.new(name, c); c.materials.append(m); o.rotation_euler = (math.pi / 2, 0, 0); o.location = (0, y + thick / 2, 0); S.collection.objects.link(o); return o
def tube(name, pts, r, m, smooth=True, res=6):
    c = bpy.data.curves.new(name, "CURVE"); c.dimensions = "3D"; c.bevel_depth = r; c.bevel_resolution = res; c.use_fill_caps = True
    s = c.splines.new("NURBS" if smooth else "POLY"); s.points.add(len(pts) - 1)
    if smooth: s.use_endpoint_u = True; s.order_u = 4; c.resolution_u = 24
    for i, p in enumerate(pts): s.points[i].co = (*p, 1)
    o = bpy.data.objects.new(name, c); c.materials.append(m); S.collection.objects.link(o); return o
def disc(r, h, seg=40, bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=seg, radius=r, depth=h, rotation=(math.pi / 2, 0, 0)); o = bpy.context.object; bpy.ops.object.transform_apply(rotation=True); o.data.polygons.foreach_set("use_smooth", [len(q.vertices) < 5 for q in o.data.polygons])
    if bevel: b = o.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = 3
    return o
def bolts(places, y, r=0.034, m=STEEL):
    """flat hex screws in their countersink"""
    a = disc(r * 1.5, 0.012); many("bs", a, [((x, y - 0.002, z), (0, 0, 0), (1, 1, 1)) for x, z in places], DARK)
    b = disc(r, 0.030, 6, 0.004); many("bh", b, [((x, y - 0.014, z), (0, random.uniform(0, 1), 0), (1, 1, 1)) for x, z in places], m)
def text(s, x, z, y, size, m, font="Michroma-Regular.ttf", align="LEFT", rot=0.0, thick=0.0008, gap=1.06):
    c = bpy.data.curves.new("t", "FONT"); c.body = s; c.font = bpy.data.fonts.load(f"{FONT}/{font}"); c.size = size; c.extrude = thick; c.align_x = align; c.align_y = "CENTER"; c.space_character = gap
    o = bpy.data.objects.new("t", c); c.materials.append(m); o.rotation_euler = (math.pi / 2, rot, 0); o.location = (x, y - thick - 0.001, z); S.collection.objects.link(o); return o
def tilt(objs, pivot, angle):
    """objects built facing the camera, laid back around a horizontal axis: a desk"""
    from mathutils import Matrix
    M = Matrix.Translation(pivot) @ Matrix.Rotation(angle, 4, "X") @ Matrix.Translation([-v for v in pivot]); bpy.context.view_layer.update()
    for o in objs: o.matrix_world = M @ o.matrix_world
def since(before): return [o for o in S.collection.objects if o.name not in before]
def names(): return {o.name for o in S.collection.objects}

# ---------- the window, in pixels: 132..1788 across, 100..838 down, its corners cut ----------
L_, R_, T_, B_ = X(132), X(1788), Z(100), Z(838)
def window(d, c=1.05, r=0.42):
    """its outline, d further out"""
    k = d * (2 - math.sqrt(2)) if d else 0; return fillet(cutr(L_ - d, R_ + d, B_ - d, T_ + d, c + k), r + d * 0.8, 10)
def ring(name, d0, prof, m): return sweep(name, window(d0), prof, m, True)

if LAYER == "stage":
    # --- the window: a black seal, a line of light, a white ring with its screws ---
    ring("seal", 0.0, [(-0.010, -0.30), (-0.010, 0.02), (0.010, 0.05), (0.045, 0.05), (0.062, 0.02), (0.066, -0.05)], RUBBER)
    ring("line", 0.066, [(0.0, -0.02), (0.026, -0.02)], LINE)
    ring("lip", 0.092, [(0.0, -0.06), (0.0, 0.05), (0.012, 0.065), (0.030, 0.065), (0.040, 0.05), (0.044, 0.0)], STEEL)
    ring("ring", 0.136, [(0.0, -0.1), (0.0, 0.10), (0.02, 0.16), (0.06, 0.19), (0.30, 0.19), (0.335, 0.16), (0.36, 0.08), (0.365, -0.1)], WHITE)
    w = window(0.136 + 0.18); bolts([(x, z) for x, z, a in along(w + w[:1], 0.46, 0.2)], -0.19, 0.030)
    ring("gap", 0.50, [(0.0, 0.0), (0.05, -0.02), (0.10, 0.0)], DARK)
    # --- the cabin around it: quilted cloth between ribs, handrails, hoses ---
    slab("back", [(-14, -7), (-14, 7), (14, 7), (14, -7)], 0.12, 0.2, GREY, 0.0, 0.0, [window(0.04)[::-1]])
    for s in (-1, 1):
        x0, x1 = s * 8.86, s * 10.2
        for i in range(7):                                                  # pillows of cloth, sewn at their edges
            z1 = 5.0 - i * 1.22; z0 = z1 - 1.14
            def pil(u, v, z0=z0, z1=z1): e = (1 - abs(2 * u - 1) ** 5) * (1 - abs(2 * v - 1) ** 5); q = 0.035 * math.sin(u * math.pi * 4) ** 2 * math.sin(v * math.pi * 4) ** 2; return (x0 + (x1 - x0) * u, -0.02 - 0.15 * e ** 0.6 - q * e, z0 + (z1 - z0) * v)
            sheet("pil", pil, 60, 60, CLOTH, 0.01)
            bolts([(s * 8.95, z1 - 0.02), (s * 9.5, z1 + 0.04)], -0.05, 0.028)
        tube("rail", [(s * 9.28, -0.10, 3.2), (s * 9.28, -0.62, 3.05), (s * 9.28, -0.66, 2.7), (s * 9.28, -0.66, 0.2), (s * 9.28, -0.66, -2.0), (s * 9.28, -0.62, -2.35), (s * 9.28, -0.10, -2.5)], 0.062, BLUE)
        for z in (3.2, 0.35, -2.5): slab("foot", rect(s * 9.28 - 0.13, s * 9.28 + 0.13, z - 0.12, z + 0.12), -0.24, 0.12, STEEL, 0.02, 0.05)
        tube("ro", [(s * 9.28, -0.15, 0.35), (s * 9.28, -0.66, 0.35)], 0.045, STEEL, False)
        for k, (m, r) in enumerate(((ORANGE, 0.030), (RUBBER, 0.042), (WHITE, 0.024))):
            tube("hose", [(s * (9.02 + 0.075 * k) + 0.02 * math.sin(j * 1.9 + k), -0.26 - 0.05 * math.sin(j + k), 5.6 - j * 0.9) for j in range(13)], r, m)
        for z in (2.1, -0.9): slab("clamp", rect(s * 9.11 - 0.17, s * 9.11 + 0.17, z - 0.06, z + 0.06), -0.33, 0.10, STEEL, 0.015, 0.03)
    # --- the desk under it: a sill, then a sloped console with its keys ---
    old = names(); zt = B_ - 0.66
    slab("sill", rect(-12, 12, zt - 0.03, zt + 0.13), -0.34, 0.5, SLATE, 0.03)
    slab("desk", rect(-12, 12, zt - 3.4, zt - 0.04), -0.30, 0.3, SLATE, 0.02)
    old2 = names(); z = zt - 0.28
    def key(x, z, m, w=0.105, h=0.085): slab("k0", rect(x - w - 0.022, x + w + 0.022, z - h - 0.022, z + h + 0.022), -0.315, 0.02, DARK, 0.004, 0.03); slab("k", rect(x - w, x + w, z - h, z + h), -0.350, 0.05, m, 0.014, 0.022)
    PALE, OFFK = mat("pale", (0.42, 0.42, 0.41), 0.5), mat("offk", (0.085, 0.09, 0.10), 0.5); KA, KG, KW = glow("ka", (1.0, 0.36, 0.06), 2.2), glow("kg", (0.24, 1.0, 0.48), 1.3), glow("kw", (1.0, 0.88, 0.70), 1.7)
    x = -1.35; pat = [KW, OFFK, OFFK, KA, OFFK, KW, OFFK, OFFK, KG, OFFK, KW, KW, OFFK, KA, OFFK, OFFK, KW, OFFK, KG, OFFK, OFFK, KW, OFFK, KA]; i = 0
    for g in range(5):                                                       # groups of keys, a small screen, a row of switches
        slab("bay", rect(x - 0.20, x + 1.52, z - 0.21, z + 0.21), -0.305, 0.02, GREY, 0.006, 0.04)
        if g in (1, 3):
            slab("scr", rect(x - 0.12, x + 1.44, z - 0.15, z + 0.15), -0.312, 0.02, DARK, 0.004, 0.03)
            pts = [(x - 0.04 + j * 0.05, -0.316, z + (0.075 * math.sin(j * 0.55) * math.exp(-((j - 14) / 9.0) ** 2) if g == 1 else 0.07 * math.sin(j * 0.33))) for j in range(29)]
            tube("tr", pts, 0.0065, KG if g == 1 else KA, False, 2)
            for j in range(8): slab("tick", rect(x - 0.05 + j * 0.2, x - 0.045 + j * 0.2, z - 0.13, z + 0.13), -0.3125, 0.001, OFFK, 0.0)
        elif g in (0, 4):
            for j in range(6): key(x + j * 0.264, z, pat[i % len(pat)]); i += 1
        else:
            for j in range(6):
                q = x + j * 0.264; a = disc(0.075, 0.03, 24, 0.008); a.location = (q, -0.325, z); a.data.materials.append(STEEL)
                up = 1 if j % 3 else -1; tube("tg", [(q, -0.33, z), (q, -0.44, z + 0.055 * up), (q, -0.50, z + 0.085 * up)], 0.022, PALE, False)
        x += 1.98
    tilt(since(old2), (0, -0.30, zt - 0.04), math.radians(-34)); tilt([o for o in S.collection.objects if o.name.startswith("desk")], (0, -0.30, zt - 0.04), math.radians(-34))
    # --- light: the film's side of it is added in the page; here, lamps overhead and the Earth's blue from below ---
    area((0, -7, 8.5), (0, 0, 0), 11, 250, SUN, 2.0)
    for s in (-1, 1): area((s * 4.5, -8, 1.5), (s * 9.3, 0, 0.5), 3.0, 90, SUN, 5); spot((s * 6.5, -5, 5.5), (s * 9.2, 0, 2.2), 620, LAMP, 38, 1, 0.4)
    area((0, -3.2, -7.5), (0, 0, -3), 16, 60, SKYB, 2.0)

SEAM = [(-7.0, 0.0), (-3.75, 0.0), (-3.15, -0.60), (-2.05, -0.60), (-1.45, 0.0), (1.45, 0.0), (2.05, 0.60), (3.15, 0.60), (3.75, 0.0), (7.0, 0.0)]   # (z, x)
if LAYER in ("door-l", "door-r"):
    s = -1 if LAYER == "door-l" else 1; far = s * 10.6; gap = 0.006
    def edge(d): return [(x + s * d, z) for z, x in SEAM]                    # the seam, d further into this half
    def half(d0, x1, zlo=-7.0, zhi=7.0): e = [(x, max(zlo, min(zhi, z))) for x, z in edge(d0)]; q = [e[0]] + [e[i] for i in range(1, len(e)) if e[i] != e[i - 1]]; return q + [(x1, zhi), (x1, zlo)] if s < 0 else q + [(x1, zhi), (x1, zlo)]
    slab("body", half(gap + 0.05, far), 0.0, 0.8, WHITE, 0.03)
    slab("seal", half(gap, s * 0.9 if s > 0 else -0.9), 0.05, 0.7, RUBBER, 0.01)
    haz = stripes("haz", (0.82, 0.165, 0.018), (0.014, 0.014, 0.016), 0.62)
    e0, e1 = edge(0.10), edge(0.44); slab("haz", e0 + e1[::-1], -0.035, 0.06, haz, 0.010)
    # big plates bolted on, a groove between them
    def pl(pts, m=WHITE, y=-0.10, r=0.10, th=0.14, screws=0.0):
        slab("pl", pts, y, th, m, 0.030, r)
        if screws:
            c = Vector((sum(q[0] for q in pts) / len(pts), sum(q[1] for q in pts) / len(pts))); ins = []
            for q in pts: v = Vector(q) - c; ins.append(tuple(c + v - Vector((math.copysign(screws, v.x), math.copysign(screws, v.y)))))
            bolts(ins, y, 0.042)
    q = lambda a, b: tuple(sorted((s * a, s * b)))
    cut_in = (0, 0, 1, 1) if s < 0 else (1, 1, 0, 0)
    pl(cutr(*q(1.30, 9.35), 3.95, 5.6, 0.5, (0, 0, 0, 1) if s < 0 else (1, 0, 0, 0)), screws=0.17); pl(cutr(*q(1.30, 9.35), -5.6, -3.95, 0.5, (0, 0, 1, 0) if s < 0 else (0, 1, 0, 0)), screws=0.17)
    pl(cutr(*q(1.95, 6.6), 1.05, 3.62, 0.62, cut_in), screws=0.20); pl(cutr(*q(1.95, 6.6), -3.62, -1.05, 0.62, cut_in), screws=0.20)
    pl(rect(*q(6.95, 9.35), 1.05, 3.62), GREY, -0.04, 0.08, 0.10, 0.16); pl(rect(*q(6.95, 9.35), -3.62, -1.05), GREY, -0.04, 0.08, 0.10, 0.16)
    # an orange band across both halves
    slab("band", rect(*q(1.62, 10.6), -0.74, 0.74), -0.055, 0.08, ORANGE, 0.012, 0.0); slab("bl", rect(*q(1.62, 10.6), 0.80, 0.86), -0.05, 0.06, SLATE, 0.006); slab("bl", rect(*q(1.62, 10.6), -0.86, -0.80), -0.05, 0.06, SLATE, 0.006)
    ink, pale = mat("ink", (0.018, 0.018, 0.020), 0.6), mat("palei", (0.80, 0.78, 0.73), 0.55)
    if s < 0: text("AIRLOCK 02", -8.95, 0.0, -0.058, 0.92, pale)
    else: text("HOLD CLEAR", 8.95, 0.17, -0.058, 0.50, pale, align="RIGHT"); text("PRESSURE EQUALIZED BEFORE OPENING", 8.95, -0.36, -0.058, 0.19, pale, align="RIGHT", gap=1.2)
    # ribs in the grey bays, a recess with its yellow handle, hoses along the far side
    for z in [v * (1.50 + 0.418 * j) for j in range(5) for v in (1, -1)]: slab("rib", rect(*q(7.25, 9.05), z - 0.09, z + 0.09), -0.10, 0.10, SLATE, 0.02, 0.06)
    for z in (2.33, -2.33):
        slab("rec", rect(*q(2.95, 5.15), z - 0.62, z + 0.62), -0.112, 0.03, SLATE, 0.010, 0.14); slab("rec2", rect(*q(3.05, 5.05), z - 0.52, z + 0.52), -0.118, 0.02, DARK, 0.004, 0.10)
        tube("h", [(s * 3.35, -0.12, z), (s * 3.35, -0.42, z), (s * 3.55, -0.46, z), (s * 4.55, -0.46, z), (s * 4.75, -0.42, z), (s * 4.75, -0.12, z)], 0.085, ORANGE)
    text("PULL IN AN EMERGENCY", s * 4.05, 1.38, -0.102, 0.155, ink, align="CENTER", gap=1.22); text("PULL IN AN EMERGENCY", s * 4.05, -1.36, -0.102, 0.155, ink, align="CENTER", gap=1.22)
    for k, (m, r) in enumerate(((RUBBER, 0.075), (ORANGE, 0.05), (STEEL, 0.045))): tube("hz", [(s * (9.56 + 0.16 * k), -0.10, 7 - j * 1.4) for j in range(11)], r, m)
    # the socket of the wheel, half in each
    for r, y, m in ((1.36, -0.10, SLATE), (1.22, -0.12, DARK)):
        arcp = [(r * math.sin(math.pi * j / 60) * s, r * math.cos(math.pi * j / 60)) for j in range(61)]; slab("so", arcp, y, 0.12, m, 0.012)
    bolts([(s * 1.29 * math.sin(math.radians(a)), 1.29 * math.cos(math.radians(a))) for a in range(15, 180, 30)], -0.10, 0.030)
    spot((-2.6, -10, 9.5), (-3.2, 0, 0.6), 2500, (1.0, 0.90, 0.76), 46, 1, 0.9); spot((6.5, -9, 8.5), (5.2, 0, 0.4), 1250, (1.0, 0.86, 0.70), 44, 1, 0.9)
    spot((0, -11, 2), (0, 0, 0), 760, SUN, 24, 1, 0.8); area((0, -7, -8), (0, 0, -2), 14, 130, SKYB, 3); spot((-13, -5, -3), (-6, 0, -2.4), 900, SKYB, 60, 1, 1.0); area((0, -14, 4), (0, 0, 0), 16, 130, SKYB, 6)

if LAYER == "lock":                                                          # the wheel in the middle: three arms, turned by a motor
    def annulus(r0, r1, y, th, m, b=0.02, n=120): c = lambda r: [(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n)) for i in range(n)]; return slab("an", c(r1), y, th, m, b, 0.0, (c(r0)[::-1],))
    annulus(0.90, 1.14, -0.30, 0.18, WHITE, 0.035); annulus(0.935, 1.105, -0.315, 0.04, GREY, 0.008)
    bolts([(1.02 * math.cos(math.radians(a)), 1.02 * math.sin(math.radians(a))) for a in range(0, 360, 20)], -0.315, 0.024)
    for a in (90, 210, 330):
        c, d = math.cos(math.radians(a)), math.sin(math.radians(a)); n = Vector((-d, c))
        P = lambda r, w: (c * r + n.x * w, d * r + n.y * w); slab("arm", [P(0.22, 0.20), P(0.96, 0.115), P(0.96, -0.115), P(0.22, -0.20)][::1], -0.36, 0.16, ORANGE, 0.028, 0.03); slab("sl", [P(0.40, 0.055), P(0.82, 0.045), P(0.82, -0.045), P(0.40, -0.055)], -0.365, 0.03, DARK, 0.004, 0.03)
    a = disc(0.36, 0.26, 72, 0.03); a.location = (0, -0.34, 0); a.data.materials.append(STEEL); a = disc(0.27, 0.06, 72, 0.012); a.location = (0, -0.48, 0); a.data.materials.append(SLATE)
    bolts([(0.315 * math.cos(math.radians(a)), 0.315 * math.sin(math.radians(a))) for a in range(0, 360, 60)], -0.47, 0.022)
    spot((-2.6, -10, 9.5), (0, 0, 0), 2300, (1.0, 0.90, 0.76), 46, 1, 0.9); spot((0, -11, 2), (0, 0, 0), 760, SUN, 24, 1, 0.8); area((0, -7, -8), (0, 0, -2), 14, 130, SKYB, 3); area((0, -14, 4), (0, 0, 0), 16, 130, SKYB, 6)

if LAYER == "cup":                                                           # the other pages: the frame of the window on the Earth, dark, lit from below by it
    def bar(name, a, b, w0, w1, y, th, m, bevel=0.05):
        u = (Vector(b) - Vector(a)).normalized(); n = Vector((-u.y, u.x)); return slab(name, [tuple(Vector(a) + n * w0), tuple(Vector(b) + n * w1), tuple(Vector(b) - n * w1), tuple(Vector(a) - n * w0)], y, th, m, bevel)
    hole = lambda x0, x1, x2, x3, d: fillet([(x0 + d, Z(1016) + d), (x1 + d, Z(50) - d), (x2 - d, Z(50) - d), (x3 - d, Z(1016) + d)], 0.42, 10)
    wins = [(-9.05, -8.72, -3.02, -3.42), (-2.62, -2.22, 2.22, 2.62), (3.42, 3.02, 8.72, 9.05)]
    slab("frame", rect(-11, 11, -6.5, 6.5), -0.30, 0.55, SLATE, 0.05, 0.0, [hole(*w, 0.0)[::-1] for w in wins])
    for w in wins:
        h = hole(*w, 0.0); sweep("seal", h, [(0.10, 0.28), (0.10, 0.36), (0.06, 0.40), (0.0, 0.40), (-0.035, 0.34), (-0.045, 0.1), (-0.045, -0.3)], GREY, True); sweep("se2", h, [(-0.045, 0.12), (-0.075, 0.10), (-0.085, -0.2)], RUBBER, True)
    for s in (-1, 1): bolts([(s * (3.22 - 0.0207 * 0 + (Z(50) - z) * 0.0207 * 1.0 - 0.20 + 0.0), z) for z in [Z(120 + 82 * i) for i in range(11)]], -0.31, 0.030)
    bolts([(-9.2 + i * 0.7, Z(24)) for i in range(27)], -0.31, 0.026)
    tube("rail", [(-7.4, -0.30, Z(1050)), (-7.4, -0.75, Z(1048)), (-7.0, -0.80, Z(1048)), (0, -0.80, Z(1048)), (7.0, -0.80, Z(1048)), (7.4, -0.75, Z(1048)), (7.4, -0.30, Z(1050))], 0.055, BLUE)
    for x in (-7.4, 0, 7.4): slab("ft", rect(x - 0.15, x + 0.15, Z(1050) - 0.12, Z(1050) + 0.12), -0.42, 0.14, STEEL, 0.02, 0.05)
    area((0, 5.5, -7.0), (0, -0.3, 0.6), 20, 2600, SKYB, 3); area((7.5, 5, -1.2), (2, -0.3, 0), 3, 420, (1.0, 0.72, 0.48)); area((0, -9, -6.5), (0, 0, -1), 14, 70, SKYB, 3); area((-9.5, -6, 5.2), (-6, 0, 3), 3, 70, LAMP); area((9.5, -6, 5.2), (6, 0, 3), 3, 70, LAMP)

# ---------- the pieces of the interface ----------
HOT = (1.0, 0.150, 0.004)
def soft_light():
    area((0, -5, 6.5), (0, 0, 0), 5, 900, SUN, 2.5); area((-5, -4, 1), (0, 0, 0), 3, 110, SUN); area((0, -9, 0.5), (0, 0, 0), 4, 240, SUN).visible_glossy = False; area((5, -4, -3), (0, 0, 0), 3, 40, SKYB)
if LAYER == "frame":                                                         # a card's frame, cut in nine by the page: 48 + 52 + 48; a line of light inside
    flat(148, 148); W = 0.74 - 0.30; path = fillet(rect(-W, W, -W, W), 0.07, 8)
    sweep("li", path, [(-0.006, 0.012), (0.026, 0.012)], glow("li", HOT, 0.95), True)
    sweep("fr", path, [(0.026, -0.05), (0.026, 0.045), (0.040, 0.062), (0.120, 0.062), (0.150, 0.045), (0.164, 0.01), (0.166, -0.05)], WHITE, True)
    bolts([(a * 0.498, b * 0.498) for a in (-1, 1) for b in (-1, 1)], -0.060, 0.017)
    soft_light()
if LAYER == "dock":                                                          # four brackets that close on it
    flat(148, 148); br = glow("br", HOT, 1.0)
    for a in (-1, 1):
        for b in (-1, 1): slab("b", [(a * 0.70, b * 0.70), (a * 0.70, b * 0.40), (a * 0.655, b * 0.40), (a * 0.655, b * 0.655), (a * 0.40, b * 0.655), (a * 0.40, b * 0.70)], -0.05, 0.04, br, 0.006)
# --- the buttons: a machined rim, a cap a little hollow under the finger. 44 + 12 + 44 wide, 88 high; the page cuts it in three.
# Lit: the cap from inside. Its sign is behind a small dark lens of its own ---
def cap(w, h, r, y, dish, m, th=0.10):
    """a rounded cap: its edge rolls, its middle goes in by dish"""
    out = fillet(rect(-w, w, -h, h), r, 10); vs, fs, n = [], [], len(out); rings = [(0.0, th), (0.0, 0.03), (0.008, 0.012), (0.022, 0.002), (0.040, 0.0)] + [(0.040 + (h - 0.045) * t, dish * math.sin(math.pi / 2 * min(1, t * 1.35)) ** 1.5) for t in (0.12, 0.26, 0.42, 0.60, 0.80, 1.0)]
    for d, dy in rings:
        for x, z in out:
            kx, kz = (w - d) / w, (h - d) / h; vs.append((x * kx, y + dy, z * kz))
    for a in range(len(rings) - 1):
        for i in range(n): fs.append((a * n + i, a * n + (i + 1) % n, (a + 1) * n + (i + 1) % n, (a + 1) * n + i))
    fs.append(tuple((len(rings) - 1) * n + i for i in range(n))); return mesh("cap", vs, fs, m)
def lit(m, color, power): b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Emission Color"].default_value = (*color, 1); b.inputs["Emission Strength"].default_value = power; return m
if LAYER in ("key", "key-lit"):
    flat(100, 88); w, h = 0.44, 0.38; on = LAYER != "key"
    rim = fillet(rect(-w, w, -h, h), 0.150, 12)
    sweep("rim", rim, [(0.030, -0.02), (0.028, 0.020), (0.018, 0.034), (0.004, 0.034), (-0.006, 0.020), (-0.008, -0.05)], mat("rim", (0.085, 0.088, 0.095), 0.42, 1.0), True)
    slab("well", rect(-w, w, -h, h), 0.02, 0.05, mat("well", (0.004, 0.004, 0.005), 0.7), 0.0, 0.15)
    if LAYER == "key": m = mat("cap", (0.024, 0.028, 0.037), 0.46, 0, Coat_Weight=0.18, Coat_Roughness=0.25)
    else: m = lit(mat("cap", (0.88, 0.855, 0.80), 0.42, 0, Coat_Weight=0.2), (1.0, 0.93, 0.80), 0.55)
    if on: sweep("gl", fillet(rect(-w + 0.020, w - 0.020, -h + 0.020, h - 0.020), 0.132, 12), [(-0.020, 0.012), (0.014, 0.012)], glow("gk", HOT, 1.05), True)
    cap(w - 0.030, h - 0.030, 0.122, -0.055, 0.012, m); soft_light()
if LAYER == "lens":                                                          # 52 by 52: dark glass in a thin rim
    flat(60, 60); w = 0.26; path = fillet(rect(-w, w, -w, w), 0.085, 10)
    sweep("rim", path, [(0.020, -0.03), (0.018, 0.012), (0.008, 0.018), (-0.004, 0.010), (-0.010, -0.03)], mat("rim", (0.10, 0.105, 0.11), 0.34, 1.0), True)
    g = mat("g", (0.007, 0.008, 0.010), 0.14, 0, Coat_Weight=0.8)
    slab("glass", rect(-w, w, -w, w), 0.006, 0.03, g, 0.003, 0.085); soft_light()
# --- the ceiling of the cabin, a long window of dark glass in it: the tabs and the clock are written behind it. 1920 by 128 ---
if LAYER == "console":
    flat(1920, 128); X = lambda px: (px - 960) / 100.0; ZZ = lambda py: (64 - py) / 100.0
    ceil = mat("ceil", (0.040, 0.044, 0.052), 0.5); body = worn("body", (0.105, 0.112, 0.125), 0.42, (0.36, 0.37, 0.39), 0.30, 0.30, 0.05)
    slab("roof", rect(X(-20), X(1940), ZZ(104), ZZ(-20)), 0.10, 0.1, ceil, 0.0)
    gl = rect(X(66), X(1854), ZZ(82), ZZ(20)); hole = fillet(gl, 0.16, 12)
    slab("face", rect(X(34), X(1886), ZZ(94), ZZ(7)), -0.06, 0.18, body, 0.030, 0.10, (hole[::-1],))
    sweep("lip", hole, [(0.020, 0.052), (0.018, 0.074), (0.006, 0.082), (-0.006, 0.074), (-0.016, 0.040), (-0.018, 0.0)], mat("lip", (0.30, 0.305, 0.32), 0.26, 1.0), True)
    slab("glass", rect(X(60), X(1860), ZZ(88), ZZ(14)), 0.012, 0.03, mat("glass", (0.0045, 0.0055, 0.0075), 0.12, 0, Coat_Weight=0.7), 0.0, 0.14)
    for s in (-1, 1):                                                        # its two ends: white caps, their screws, a stripe
        slab("end", cutr(*sorted((s * 9.30, s * 10.4)), ZZ(94), ZZ(7), 0.10, (0, 0, 0, 0)), -0.10, 0.2, WHITE, 0.022, 0.05); slab("st", rect(*sorted((s * 9.265, s * 9.295)), ZZ(92), ZZ(9)), -0.075, 0.1, ORANGE, 0.004)
        bolts([(s * 9.45, ZZ(20)), (s * 9.45, ZZ(81))], -0.10, 0.030)
    # the lamp along it: it lights what is under
    slab("bed", rect(X(-20), X(1940), ZZ(116), ZZ(97)), 0.0, 0.2, mat("bed", (0.012, 0.013, 0.016), 0.5), 0.014); slab("lamp", rect(X(20), X(1900), ZZ(108.5), ZZ(103.5)), -0.02, 0.05, glow("tl", (1.0, 0.80, 0.58), 3.0), 0.004, 0.02)
    slab("under", rect(X(-20), X(1940), ZZ(124), ZZ(115)), 0.06, 0.1, mat("un", (0.02, 0.021, 0.024), 0.6), 0.01)
    # light: a long soft one over it, brighter in the middle; its reflection stays at the top of the glass
    area((0, -5.5, 5.5), (0, 0, 0), 16, 900, SUN, 1.6); area((0, -9, 2.0), (0, 0, 0), 20, 420, SUN, 3).visible_glossy = False
    for s in (-1, 1): spot((s * 7.5, -4, 4.5), (s * 8.2, 0, 0), 320, SUN, 60, 1, 0.5)
    area((0, -3.0, -4.5), (0, 0, -0.5), 18, 60, SKYB, 1.0)
os.makedirs(OUT, exist_ok=True)
S.render.filepath = f"{OUT}/{LAYER}.png"; bpy.ops.render.render(write_still=True); print("DONE", LAYER)
