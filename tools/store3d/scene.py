"""The Video Store, built in Blender (4.5): our own models (shelves, counter, till, sweets machine, neon, window, ceiling), with
Poly Haven's CC0 props around them. A module, not to be run by itself: see shots.py (pictures), bake.py (light).

The store is made of three pieces put one after the other, so that it is as long as the playlist asks:
  F  the front, 4.8 m: window, door, counter;   M  the middle, 2.4 m, once per row of shelves;   B  the back, 2.4 m: the neon wall.
x: to the right as you come in, y: into the store, z: up; metres. Each piece starts at its own y = 0."""
import bpy, bmesh, json, math, os, random, sys
from math import cos, sin, pi, radians
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
DL = os.environ.get("STORE_DL", "E:/blender-apl/dl")
BUILD = os.environ.get("STORE_BUILD", "E:/blender-apl/build")
PH = DL + "/polyhaven"

W, H = 12.6, 3.0
HW = W / 2
LEN = {"F": 4.8, "M": 2.4, "B": 2.4}
BAY, COLS = 1.2, 8                     # a bay of shelves, its boxes side by side
CW = (BAY - 0.034) / COLS
BOX = (0.132, 0.2, 0.030)
TILT = radians(9)                      # the boxes lean back
WALL = {"rows": 7, "z": 0.135, "rh": 0.25, "deep": 0.30}
GON = {"rows": 5, "z": 0.125, "rh": 0.24, "half": 0.32, "x0": 1.2, "x1": 4.8, "top": 1.315}
NEW = {"rows": 4, "z": 0.125, "rh": 0.24}   # the middle of the back wall, under the neon
HEAD = 0.13                            # the sign strip on the low shelves
STREET = (-14.0, 14.0, -2.6, 5.4, -4.6)  # the picture of the street (street.py): x, z, and how far out it stands
FASCIA = (1.93, 2.21)                  # the lit band over the wall shelves


def hexa(h, a=1.0):
    """a colour as painted (sRGB) to the light it gives back"""
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple([x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [a])


# name: layer of the textures, tint, how rough (times the layer's own), metal, light given (colour, strength)
MATS = {
    "wall": ("plaster", "#80567f", 1.25, 0, None), "wallLow": ("plaster", "#4d3a5c", 1.2, 0, None), "teal": ("plaster", "#143039", 1.0, 0, None),
    "ceil": ("ceiling", "#ffffff", 1.0, 0, None), "rail": ("plain", "#dedbd3", 0.9, 0, None),
    "carpet": ("carpet", "#ffffff", 1.0, 0, None), "tiles": ("tiles", "#ffffff", 1.0, 0, None), "tilesDark": ("tiles", "#8f97a0", 1.0, 0, None),
    "shelf": ("plain", "#e6e0d4", 1.0, 0, None), "shelfBack": ("plain", "#cfc8bb", 1.2, 0, None), "shelfDark": ("plain", "#26222b", 1.0, 0, None),
    "price": ("plain", "#4b2f66", 0.75, 0, None), "head": ("plain", "#1d1530", 0.8, 0, None), "fascia": ("plain", "#2b1b47", 0.7, 0, ("#5a36a0", 0.55)),
    "alu": ("metal", "#d6d6d8", 1.0, 1, None), "aluDark": ("metal", "#4a4a50", 1.0, 1, None), "chrome": ("plain", "#e8e8ea", 0.22, 1, None), "steel": ("metal", "#a9abb0", 0.9, 1, None),
    "counterTop": ("speckle", "#ffffff", 1.0, 0, None), "counterA": ("plain", "#14545a", 0.8, 0, None), "counterB": ("plain", "#c8406f", 0.8, 0, None), "counterIn": ("plain", "#efe7d6", 0.9, 0, None),
    "black": ("plain", "#141216", 0.9, 0, None), "rubber": ("plain", "#17171a", 1.9, 0, None), "beige": ("plain", "#cfc4ac", 1.0, 0, None), "beigeDark": ("plain", "#7d7566", 1.0, 0, None),
    "key": ("plain", "#eae4d6", 0.9, 0, None), "keyRed": ("plain", "#b5352f", 0.9, 0, None), "keyGreen": ("plain", "#3f8a55", 0.9, 0, None), "keyDark": ("plain", "#3a3a42", 0.9, 0, None),
    "red": ("plain", "#a81f24", 0.45, 0, None), "paper": ("plain", "#f2efe6", 1.6, 0, None), "white": ("plain", "#f3f1ec", 0.8, 0, None),
    "vfd": ("plain", "#0c1512", 0.4, 0, ("#5fffd2", 3.0)), "exit": ("plain", "#0f5a34", 0.7, 0, ("#12a052", 1.1)), "frameBack": ("plain", "#17151c", 0.9, 0, None),
    "lamp": ("plain", "#fff6e6", 0.8, 0, ("#fff0dc", 11.0)), "globe": ("plain", "#fff4e0", 0.6, 0, ("#ffd9a0", 9.0)), "shelfLamp": ("plain", "#fff4e0", 0.6, 0, ("#ffe2b8", 6.0)),
    "louver": ("plain", "#77736d", 0.9, 0, None),
    "neonPink": ("plain", "#ffb4d2", 0.4, 0, ("#ff2f86", 26.0)), "neonCyan": ("plain", "#bdf6ff", 0.4, 0, ("#19c8ff", 24.0)), "neonGold": ("plain", "#ffe6b0", 0.4, 0, ("#ffa62b", 15.0)),
    "lineA": ("plain", "#ffb4d2", 0.4, 0, ("#ff3d92", 8.5)), "lineB": ("plain", "#bdf6ff", 0.4, 0, ("#2bc6ff", 8.0)),
    "boxes": ("plain", "#4b4348", 0.9, 0, None),
    "print": ("print", "#ffffff", 1.0, 0, None), "screen": ("plain", "#0d1013", 0.3, 0, None), "street": ("plain", "#000000", 1.0, 0, None),
    "glass": ("plain", "#ffffff", 0.1, 0, None),
}
CANDY = ["#d8343c", "#f2b632", "#2f9f5f", "#2f6fd0", "#e8623a", "#8a4bb0", "#f4efe2", "#e05a94"]
for _i, _c in enumerate(CANDY):
    MATS["candy%d" % _i] = ("plain", _c, 0.6, 0, None)
NEON = ("neonPink", "neonCyan", "neonGold")           # the sign's own light, baked apart: it blinks

# Poly Haven's props: the side of their picture in the atlas (points), how many of their faces stay
PROPS = {"television_02": (512, 1), "potted_plant_02": (512, 1), "cardboard_box_01": (256, 0.09), "security_camera_01": (256, 0.16), "plastic_crate_02": (256, 0.55), "wall_clock": (256, 0.55),
         "WetFloorSign_01": (256, 1), "metal_stool_03": (256, 0.4), "clipboard": (256, 0.3), "vintage_stapler": (256, 0.3), "stationery_supplies": (256, 0.6), "office_notepads": (256, 1),
         "rubber_duck_toy": (128, 0.35), "fire_alarm": (256, 0.4), "potted_plant_04": (256, 0.6)}


# ---------------------------------------------------------------- materials (for Blender: the same as the app's)
def layers():
    return json.load(open(BUILD + "/tex/layers.json"))


_img = {}


def image(path, colour=True):
    k = (path, colour)
    if k not in _img:
        _img[k] = bpy.data.images.load(path)
        if not colour:
            _img[k].colorspace_settings.name = "Non-Color"
    return _img[k]


def material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    layer, tint, rough, metal, light = MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n["Principled BSDF"]
    k = layers()[layer][0]
    if name == "glass":
        n.clear()
        o, t, g, f, mix = n.new("ShaderNodeOutputMaterial"), n.new("ShaderNodeBsdfTransparent"), n.new("ShaderNodeBsdfGlossy"), n.new("ShaderNodeFresnel"), n.new("ShaderNodeMixShader")
        g.inputs["Roughness"].default_value = 0.02
        l.new(f.outputs[0], mix.inputs[0]); l.new(t.outputs[0], mix.inputs[1]); l.new(g.outputs[0], mix.inputs[2]); l.new(mix.outputs[0], o.inputs[0])
        return m
    if name == "street":                                     # the street's own light, as it was rendered
        n.clear()
        o, e, t = n.new("ShaderNodeOutputMaterial"), n.new("ShaderNodeEmission"), n.new("ShaderNodeTexImage")
        t.image, t.extension = bpy.data.images.load(BUILD + "/street.exr"), "MIRROR"
        e.inputs[1].default_value = 1.6
        l.new(t.outputs[0], e.inputs[0]); l.new(e.outputs[0], o.inputs[0])
        return m
    uv = n.new("ShaderNodeUVMap"); uv.uv_map = "UV0"
    a = n.new("ShaderNodeTexImage"); a.image = image(BUILD + "/tex/%d_base.png" % k)
    r = n.new("ShaderNodeTexImage"); r.image = image(BUILD + "/tex/%d_nr.png" % k, False)
    l.new(uv.outputs[0], a.inputs[0]); l.new(uv.outputs[0], r.inputs[0])
    mix = n.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs[0].default_value = 1
    mix.inputs[7].default_value = hexa(tint)
    l.new(a.outputs[0], mix.inputs[6]); l.new(mix.outputs[2], b.inputs["Base Color"])
    sep = n.new("ShaderNodeSeparateColor"); l.new(r.outputs[0], sep.inputs[0])
    mul = n.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = rough; mul.use_clamp = True
    l.new(sep.outputs[2], mul.inputs[0]); l.new(mul.outputs[0], b.inputs["Roughness"])
    com = n.new("ShaderNodeCombineColor"); com.inputs[2].default_value = 1
    l.new(sep.outputs[0], com.inputs[0]); l.new(sep.outputs[1], com.inputs[1])
    nm = n.new("ShaderNodeNormalMap"); nm.uv_map = "UV0"; l.new(com.outputs[0], nm.inputs[1]); l.new(nm.outputs[0], b.inputs["Normal"])
    b.inputs["Metallic"].default_value = metal
    if light:
        b.inputs["Emission Color"].default_value = hexa(light[0])
        b.inputs["Emission Strength"].default_value = light[1]
    return m


# ---------------------------------------------------------------- building
class Part:
    """one piece of the store: its meshes by material, the places the app fills (boxes, signs, posters), its props"""

    def __init__(self, name):
        self.name, self.bms, self.faces, self.anchors, self.props, self.prints = name, {}, [], [], [], []

    def bm(self, mat):
        if mat not in self.bms:
            self.bms[mat] = bmesh.new()
        return self.bms[mat]

    def add(self, mat, bm2, M=None):
        """a small mesh put in the one of its material"""
        if M is not None:
            bmesh.ops.transform(bm2, matrix=M, verts=bm2.verts)
        me = bpy.data.meshes.new("t")
        bm2.to_mesh(me)
        self.bm(mat).from_mesh(me)
        bpy.data.meshes.remove(me)
        bm2.free()

    def box(self, mat, a, b, bevel=0.0, seg=1, M=None, open_=""):
        """a block from corner a to corner b, its edges softened. open_: the sides never seen (x- x+ y- y+ z- z+)"""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        s, c = [abs(b[i] - a[i]) for i in range(3)], [(a[i] + b[i]) / 2 for i in range(3)]
        for v in bm.verts:
            v.co = Vector([v.co[i] * s[i] + c[i] for i in range(3)])
        if mat in ("alu", "aluDark", "steel"):      # brushed along its length (finish: "alu#z")
            d = Vector([float(k == s.index(max(s))) for k in range(3)])
            d = (M.to_3x3() @ d) if M else d
            mat += "#" + "xyz"[max(range(3), key=lambda k: abs(d[k]))]
        if open_:
            dead = []
            for f in bm.faces:
                n = f.normal
                f.normal_update(); n = f.normal
                k = max(range(3), key=lambda i: abs(n[i]))
                if ("xyz"[k] + ("+" if n[k] > 0 else "-")) in open_.split():
                    dead.append(f)
            bmesh.ops.delete(bm, geom=dead, context="FACES")
        if bevel:
            bmesh.ops.bevel(bm, geom=[e for e in bm.edges if len(e.link_faces) == 2], offset=min(bevel, min(s) * 0.45), segments=seg, affect="EDGES", profile=0.5)
        self.add(mat, bm, M)

    def prism(self, mat, pts, h0, h1, axis="z", bevel=0.0, seg=2, M=None, caps=True):
        """a flat outline (2 numbers a point, anticlockwise) drawn along an axis"""
        bm = bmesh.new()

        def P(p, h):
            return {"z": (p[0], p[1], h), "x": (h, p[0], p[1]), "y": (p[0], h, p[1])}[axis]
        lo, hi = [bm.verts.new(P(p, h0)) for p in pts], [bm.verts.new(P(p, h1)) for p in pts]
        n = len(pts)
        for i in range(n):
            bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i]))
        if caps:
            top = bm.faces.new(hi)
            bm.faces.new(lo[::-1])
            if bevel:
                bmesh.ops.bevel(bm, geom=list(top.edges), offset=bevel, segments=seg, affect="EDGES", profile=0.5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self.add(mat, bm, M)

    def quad(self, mat, o, u, v, nu=1, nv=1):
        bm = self.bm(mat)
        o, u, v = Vector(o), Vector(u), Vector(v)
        g = [[bm.verts.new(o + u * (i / nu) + v * (j / nv)) for i in range(nu + 1)] for j in range(nv + 1)]
        for j in range(nv):
            for i in range(nu):
                bm.faces.new((g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]))

    def lathe(self, mat, prof, at, n=24, M=None, close=False):
        """an outline (radius, height) turned around a vertical line"""
        bm = bmesh.new()
        rings = []
        for r, z in prof:
            rings.append([bm.verts.new((r * cos(k / n * 2 * pi), r * sin(k / n * 2 * pi), z)) for k in range(n)] if r > 1e-5 else [bm.verts.new((0, 0, z))])
        for a, b in zip(rings, rings[1:]):
            for k in range(n):
                q = [a[k % len(a)], a[(k + 1) % len(a)], b[(k + 1) % len(b)], b[k % len(b)]]
                q = [x for i, x in enumerate(q) if x not in q[:i]]
                if len(q) > 2:
                    bm.faces.new(q)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self.add(mat, bm, (Matrix.Translation(at) @ M) if M else Matrix.Translation(at))

    def tube(self, mat, pts, r, n=8, M=None, close=False):
        """a round tube along points"""
        bm = bmesh.new()
        pts = [Vector(p) for p in pts]
        rings, up = [], None
        N = len(pts)
        for i, p in enumerate(pts):
            a = pts[(i - 1) % N] if close or i else pts[0]
            b = pts[(i + 1) % N] if close or i < N - 1 else pts[-1]
            t = (b - a).normalized()
            if up is None:
                up = t.orthogonal().normalized()
            up = (up - t * up.dot(t)).normalized()
            s = t.cross(up)
            rings.append([bm.verts.new(p + (up * cos(k / n * 2 * pi) + s * sin(k / n * 2 * pi)) * r) for k in range(n)])
        for a, b in list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if close else []):
            for k in range(n):
                bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
        if not close:
            bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self.add(mat, bm, M)

    def ball(self, mat, at, r, sub=2, squash=1.0):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
        self.add(mat, bm, Matrix.Translation(at) @ Matrix.Diagonal((1, 1, squash, 1)))

    def pic(self, o, u, v, r):
        """a printed quad: its place in the "print" picture (left, bottom, right, top: 0 to 1)"""
        self.prints.append((Vector(o), Vector(u), Vector(v), r))

    def anchor(self, kind, o, u, v, **more):
        """a flat place the app fills: a corner and its two edges"""
        self.anchors.append(dict(kind=kind, o=list(o), u=list(u), v=list(v), **more))

    def prop(self, name, at, turn=0.0, scale=1.0, only=None, tip=None):
        self.props.append((name, at, turn, scale, only, tip))


class Frame:
    """one side of a shelf unit. o: the floor under its left end as you look at it (where the boxes' feet are), n: toward you"""

    def __init__(self, x, y, yaw):
        self.o, self.yaw = Vector((x, y, 0)), yaw
        self.n = Vector((sin(yaw), -cos(yaw), 0))           # yaw 0: seen from the door (it looks to -y)
        self.r = Vector((cos(yaw), sin(yaw), 0))

    def p(self, a, d, z):
        return self.o + self.r * a + self.n * d + Vector((0, 0, z))

    def matrix(self):
        """x: along, y: toward the back of the shelf, z: up"""
        return Matrix.Translation(self.o) @ Matrix(((self.r.x, -self.n.x, 0), (self.r.y, -self.n.y, 0), (0, 0, 1))).to_4x4()


def shelf_boards(P, F, bays, rows, z0, rh, back):
    """the leaning boards with their lip and price rail, the back, the uprights"""
    M, s, c = F.matrix(), sin(TILT), cos(TILT)

    def at(t, h):                                         # t: toward the back along the board, h: above it (y goes back in M)
        return (t * c + h * s, -t * s + h * c)
    for i in range(rows):
        z = z0 + i * rh
        prof = [(-0.012, 0.018), (-0.012, -0.024), (-0.003, -0.024), (-0.003, -0.014), at(0.150, -0.017), at(0.150, 0.0), (0.000, 0.0), (-0.004, 0.018)]
        prof = [(y, z + h) for y, h in prof]
        for b in range(bays):
            P.prism("shelf", prof, b * BAY + 0.010, (b + 1) * BAY - 0.010, "x", M=M)
        # the price rail: a coloured strip under clear plastic
        P.box("price", (0.012, -0.0145, z - 0.021), (bays * BAY - 0.012, -0.0118, z + 0.013), 0.0008, 1, M, "y+")
    P.quad("shelfBack", F.p(0, -back + 0.004, 0.09), F.r * (bays * BAY), Vector((0, 0, z0 + rows * rh - 0.09)))


def slots(P, F, bays, rows, z0, rh, name):
    """the boxes' places on that side"""
    xs = [b * BAY + 0.017 + (k + 0.5) * CW for b in range(bays) for k in range(COLS)]
    P.faces.append(dict(name=name, o=[F.o.x, F.o.y], r=[F.r.x, F.r.y], n=[F.n.x, F.n.y], len=bays * BAY, x=[round(v, 4) for v in xs], z=[round(z0 + i * rh + 0.0015, 4) for i in range(rows)]))


def slot_matrix(face, a, z):
    """the box's own axes: x along the shelf, y up its front, z out of it; its foot (front, bottom, middle) at the origin"""
    r, n = Vector((*face["r"], 0)), Vector((*face["n"], 0))
    up, out = Vector((0, 0, 1)) * cos(TILT) - n * sin(TILT), n * cos(TILT) + Vector((0, 0, 1)) * sin(TILT)
    m = Matrix((r, up, out)).transposed().to_4x4()
    m.translation = Vector((*face["o"], 0)) + r * a + Vector((0, 0, z)) - n * 0.004
    return m


def wall_unit(P, F, bays, name, ends=(True, True), fascia=True):
    M, w = F.matrix(), WALL
    L, d, top = bays * BAY, w["deep"], w["z"] + w["rows"] * w["rh"] + 0.005
    for b in range(bays + 1):
        P.box("shelf", (b * BAY - 0.009, -0.004, 0.0), (b * BAY + 0.009, d - 0.002, top), 0.0025, 1, M, "z- z+ y+")
    P.box("shelfDark", (0.0, 0.035, 0.0), (L, 0.05, 0.10), 0, 1, M, "y+ z- z+ x- x+")
    shelf_boards(P, F, bays, w["rows"], w["z"], w["rh"], 0.17)
    P.box("shelf", (-0.009, -0.006, top), (L + 0.009, d, top + 0.022), 0.003, 1, M, "y+")
    if fascia:
        band(P, M, 0, L)
    slots(P, F, bays, w["rows"], w["z"], w["rh"], name)


def band(P, M, a, b, y=-0.055):
    """the lit band over the wall shelves, where the names of the shelves go, a thin line of light on it"""
    z0, z1 = FASCIA
    P.box("aluDark", (a, y - 0.004, z0 - 0.012), (b, 0.28, z0 + 0.012), 0.002, 1, M, "y+ x- x+ z+")
    P.box("aluDark", (a, y - 0.004, z1 - 0.012), (b, 0.28, z1 + 0.012), 0.002, 1, M, "y+ x- x+ z-")
    P.quad("fascia", M @ Vector((a, y + 0.004, z0 + 0.012)), M.to_3x3() @ Vector((b - a, 0, 0)), (0, 0, z1 - z0 - 0.024), max(1, int((b - a) / 0.6)))
    P.tube("lineA", [M @ Vector((a, y + 0.018, z1 + 0.026)), M @ Vector((b, y + 0.018, z1 + 0.026))], 0.0075, 8)
    P.quad("shelfDark", M @ Vector((a, y + 0.05, z1 + 0.014)), M.to_3x3() @ Vector((b - a, 0, 0)), M.to_3x3() @ Vector((0, 0.24, 0)))


def gondola(P, x0, y, left):
    """a low shelf of three bays seen from both sides, its end toward the hall with a poster"""
    g, bays, L = GON, 3, 3 * BAY
    for side, F in (("a", Frame(x0, y - g["half"], 0)), ("b", Frame(x0 + L, y + g["half"], pi))):
        M = F.matrix()
        shelf_boards(P, F, bays, g["rows"], g["z"], g["rh"], 0.165)
        P.box("shelfDark", (0.0, 0.035, 0.0), (L, 0.05, 0.09), 0, 1, M, "y+ z- z+ x- x+")
        slots(P, F, bays, g["rows"], g["z"], g["rh"], ("L" if left else "R") + side)
        # the strip for the names: a flat box on the top, one face to each side
        P.box("head", (0.0, 0.115, g["top"] + 0.018), (L, 0.32, g["top"] + 0.018 + HEAD), 0.003, 1, M, "y+ z-")
        P.box("alu", (0.0, 0.112, g["top"] + 0.018 + HEAD), (L, 0.32, g["top"] + 0.024 + HEAD), 0.0015, 1, M, "y+ z-")
        P.box("alu", (0.0, 0.112, g["top"] + 0.016), (L, 0.13, g["top"] + 0.022), 0.0015, 1, M, "z-")
    for b in range(bays + 1):
        if 0 < b < bays:
            P.box("shelf", (x0 + b * BAY - 0.009, y - g["half"] + 0.003, 0), (x0 + b * BAY + 0.009, y + g["half"] - 0.003, g["top"]), 0.0025, 1, None, "z- z+")
    P.box("shelf", (x0 - 0.002, y - g["half"] + 0.004, g["top"]), (x0 + L + 0.002, y + g["half"] - 0.004, g["top"] + 0.02), 0.004, 2, None)
    # the two ends: thick panels, the one of the hall with its frame
    for a, hall in ((x0 - 0.036, not left), (x0 + L, left)):
        P.box("shelf", (a, y - g["half"] - 0.012, 0.0), (a + 0.036, y + g["half"] + 0.012, g["top"] + 0.024 + HEAD + 0.02), 0.007, 2, None, "z-")
        P.box("shelfDark", (a - 0.001, y - g["half"] - 0.013, 0.0), (a + 0.037, y + g["half"] + 0.013, 0.055), 0.002, 1, None, "z-")
        if hall:
            s = 1 if left else -1
            poster(P, (a + (0.036 if left else 0), y, 0.80), 0.44, 0.66, Vector((s, 0, 0)), "end")


def poster(P, c, w, h, n, kind, lit=False):
    """a clip frame on a wall: thin, of aluminium, the picture under glass. c: its middle, n: out of the wall"""
    n = Vector(n)
    r = Vector((0, 0, 1)).cross(n).normalized()            # to its right as you look at it
    M = Matrix((r, -n, Vector((0, 0, 1)))).transposed().to_4x4()
    M.translation = Vector(c)
    t = 0.017
    for a, b in (((-w / 2 - t, -0.020, -h / 2 - t), (w / 2 + t, 0, -h / 2)), ((-w / 2 - t, -0.020, h / 2), (w / 2 + t, 0, h / 2 + t)),
                 ((-w / 2 - t, -0.020, -h / 2), (-w / 2, 0, h / 2)), ((w / 2, -0.020, -h / 2), (w / 2 + t, 0, h / 2))):
        P.box("aluDark" if lit else "alu", a, b, 0.0025, 1, M, "y+")
    P.quad("frameBack", M @ Vector((-w / 2, -0.006, -h / 2)), r * w, (0, 0, h))
    P.anchor(kind, M @ Vector((-w / 2, -0.0085, -h / 2)), r * w, Vector((0, 0, h)), n=list(n))


# ---------------------------------------------------------------- the ceiling, the floor, the walls
def ceiling(P, lights, vents=(), y1=None):
    L = y1 or LEN[P.name]
    T, z = 0.6, H
    cells = {(round(x, 2), round(y, 2)) for x, y in vents}
    lit = []
    for x, y in lights:                                      # a troffer: 1.2 along x, 0.6 along y, its middle given
        lit.append((x - 0.6, x + 0.6, y - 0.3, y + 0.3))
    xs = [-HW] + [i * T for i in range(-10, 11)] + [HW]
    ys = [i * T for i in range(int(round(L / T)) + 1)]
    for a, b in zip(xs, xs[1:]):
        for c, d in zip(ys, ys[1:]):
            mx, my = (a + b) / 2, (c + d) / 2
            if any(l[0] < mx < l[1] and l[2] < my < l[3] for l in lit) or (round(mx, 2), round(my, 2)) in cells:
                continue
            P.quad("ceil", (a, c, z), (0, d - c, 0), (b - a, 0, 0))
    for x in xs[1:-1]:                                       # the rails: 24 mm of white steel
        for c, d in zip(ys, ys[1:]):
            if any(l[0] < x < l[1] and l[2] < (c + d) / 2 < l[3] for l in lit):
                continue
            P.box("rail", (x - 0.012, c, z - 0.005), (x + 0.012, d, z + 0.004), 0, 1, None, "z+ y- y+")
    for y in ys[:-1]:
        for a, b in zip(xs, xs[1:]):
            if any(l[0] < (a + b) / 2 < l[1] and l[2] < y < l[3] for l in lit):
                continue
            P.box("rail", (a, y - 0.012, z - 0.0055), (b, y + 0.012, z + 0.004), 0, 1, None, "z+ x- x+")
    for x, y in lights:
        troffer(P, x, y)
    for x, y in vents:
        vent(P, x, y)
    # the corner between wall and ceiling: an angle iron
    for s in (-1, 1):
        P.box("rail", (s * HW, 0, z - 0.022), (s * (HW - 0.022), L, z), 0, 1, None, "z+ y- y+")


def troffer(P, x, y):
    """a recessed fluorescent light with its aluminium louvre: 1.2 x 0.6"""
    z, a, b = H, 0.6, 0.3
    e, up = 0.032, 0.085
    P.box("rail", (x - a, y - b, z - 0.006), (x + a, y - b + e, z + 0.004), 0.0015, 1, None, "z+")
    P.box("rail", (x - a, y + b - e, z - 0.006), (x + a, y + b, z + 0.004), 0.0015, 1, None, "z+")
    P.box("rail", (x - a, y - b + e, z - 0.006), (x - a + e, y + b - e, z + 0.004), 0.0015, 1, None, "z+")
    P.box("rail", (x + a - e, y - b + e, z - 0.006), (x + a, y + b - e, z + 0.004), 0.0015, 1, None, "z+")
    ax, by = a - e, b - e
    for (o, u) in (((x - ax, y - by), (2 * ax, 0)), ((x + ax, y - by), (0, 2 * by)), ((x + ax, y + by), (-2 * ax, 0)), ((x - ax, y + by), (0, -2 * by))):
        P.quad("white", (o[0], o[1], z), (0, 0, up), (u[0], u[1], 0))
    P.quad("lamp", (x - ax, y - by, z + up), (0, 2 * by, 0), (2 * ax, 0, 0))
    h0, h1, t = z + 0.004, z + 0.052, 0.0022
    for k in range(1, 6):                                    # the louvre: thin blades, wider at the top
        X = x - ax + 2 * ax * k / 6
        P.prism("louver", [(X - t, h0), (X + t, h0), (X + t * 3.2, h1), (X - t * 3.2, h1)], y - by, y + by, "y", caps=False)
    for k in range(1, 3):
        Y = y - by + 2 * by * k / 3
        P.prism("louver", [(Y - t, h0), (Y + t, h0), (Y + t * 3.2, h1), (Y - t * 3.2, h1)], x - ax, x + ax, "x", caps=False)


def vent(P, x, y):
    z = H
    P.quad("shelfDark", (x - 0.3, y - 0.3, z + 0.06), (0, 0.6, 0), (0.6, 0, 0))
    for r, h in ((0.30, 0.0), (0.225, -0.004), (0.15, -0.008), (0.075, -0.012)):
        w = 0.052
        for k in range(4):
            M = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(k * pi / 2, 4, "Z")
            q = [(-r, -r, z + h), (r, -r, z + h), (r - w, -r + w, z + h + 0.045), (-r + w, -r + w, z + h + 0.045)]
            bm = P.bm("rail")
            bm.faces.new([bm.verts.new(M @ Vector(p)) for p in (q[3], q[2], q[1], q[0])])


def walls(P, y0, y1, sides=(-1, 1), z0=0.0):
    """z0: a wall behind shelves starts where they end"""
    for s in sides:
        P.quad("wall", (s * HW, y0 if s < 0 else y1, z0), (0, (y1 - y0) if s < 0 else (y0 - y1), 0), (0, 0, H - z0), max(1, int((y1 - y0) / 0.6)), 5 if z0 == 0 else 2)


def floor(P, areas):
    """areas: (material, x0, y0, x1, y1)"""
    for m, a, b, c, d in areas:
        P.quad(m, (a, b, 0), (c - a, 0, 0), (0, d - b, 0), max(1, int((c - a) / 1.2)), max(1, int((d - b) / 1.2)))


def strip(P, a, b):
    """the metal bar between tiles and carpet"""
    (x0, y0), (x1, y1) = a, b
    h, w = 0.0035, 0.018
    if abs(x1 - x0) < 1e-6:
        P.prism("alu", [(x0 - w, 0.0), (x0 + w, 0.0), (x0 + w * 0.6, h), (x0 - w * 0.6, h)], min(y0, y1), max(y0, y1), "y", caps=False)
    else:
        P.prism("alu", [(y0 - w, 0.0), (y0 + w, 0.0), (y0 + w * 0.6, h), (y0 - w * 0.6, h)], min(x0, x1), max(x0, x1), "x", caps=False)


def stills(P, y, sides=(-1, 1)):
    """over the shelves: a wide framed picture (the app puts one of your movies in it)"""
    for s in sides:
        poster(P, (s * HW, y, 2.615), 1.06, 0.596, Vector((-s, 0, 0)), "still", lit=True)


# ---------------------------------------------------------------- the three pieces
def middle():
    P = Part("M")
    g = GON
    floor(P, [("tiles", -1.2, 0, 1.2, 2.4), ("carpet", -HW, 0, -1.2, 2.4), ("carpet", 1.2, 0, HW, 2.4)])
    strip(P, (-1.2, 0), (-1.2, 2.4)); strip(P, (1.2, 0), (1.2, 2.4))
    walls(P, 0, 2.4, z0=1.88)
    ceiling(P, [(-3.0, 0.3), (3.0, 0.3), (-3.0, 1.5), (3.0, 1.5)], [(0.3, 1.5)])
    P.lathe("chrome", [(0.0, -0.052), (0.021, -0.050), (0.022, -0.047), (0.006, -0.044), (0.006, -0.018), (0.011, -0.016), (0.011, -0.006), (0.034, -0.004), (0.036, 0.0)], (-0.3, 0.3, H), 12)
    gondola(P, -4.8, 1.2, True)
    gondola(P, 1.2, 1.2, False)
    wall_unit(P, Frame(-HW + WALL["deep"], 0, pi / 2), 2, "WL")
    wall_unit(P, Frame(HW - WALL["deep"], 2.4, -pi / 2), 2, "WR")
    stills(P, 1.2)
    return P


def back():
    P = Part("B")
    d, D = WALL["deep"], 2.4
    floor(P, [("tiles", -1.2, 0, 1.2, 2.4), ("carpet", -HW, 0, -1.2, 2.4), ("carpet", 1.2, 0, HW, 2.4)])
    strip(P, (-1.2, 0), (-1.2, 2.4)); strip(P, (1.2, 0), (1.2, 2.4))
    walls(P, 0, D, z0=1.88)
    for x in (-HW, 1.78):
        P.quad("wall", (x, D, 1.88), (HW - 1.78, 0, 0), (0, 0, H - 1.88), 8, 2)
    ceiling(P, [(-3.0, 0.3), (3.0, 0.3)], [])
    # the side walls: one bay each, then the corner is closed
    wall_unit(P, Frame(-HW + d, 0.6, pi / 2), 1, "WL")
    wall_unit(P, Frame(HW - d, 1.8, -pi / 2), 1, "WR")
    for s in (-1, 1):
        P.box("shelf", (s * HW, 0.0, 0), (s * (HW - d - 0.004), 0.592, 1.912), 0.004, 1, None, "z-")        # a cupboard before them
        P.box("shelfDark", (s * HW, 0.0, 0), (s * (HW - d - 0.005), 0.592, 0.09), 0.002, 1, None, "z-")
        P.box("aluDark", (s * (HW - d - 0.006), 0.30, 0.95), (s * (HW - d - 0.026), 0.312, 1.09), 0.004, 2)
        M = Frame(s * (HW - d), 0.0 if s < 0 else 0.6, -s * pi / 2).matrix()
        band(P, M, 0, 0.6)
        P.box("shelf", (s * HW, 1.8, 0), (s * 5.4, D, 1.912), 0.004, 1, None, "z- y+")                       # the corner
        P.box("shelfDark", (s * HW, 1.8, 0), (s * 5.4, D, 0.09), 0.002, 1, None, "z- y+")
        M = Frame(s * (HW - d), 1.8 if s < 0 else 2.4, -s * pi / 2).matrix()
        band(P, M, 0 if s < 0 else 0.3, 0.3 if s < 0 else 0.6)
        M = Frame(-HW + d if s < 0 else 5.4, D - d, 0).matrix()
        band(P, M, 0.0, 0.6)
    # the back wall: three bays on each side, three lower ones in the middle under the neon
    wall_unit(P, Frame(-5.4, D - d, 0), 3, "KL")
    wall_unit(P, Frame(1.8, D - d, 0), 3, "KR")
    F, M = Frame(-1.8, D - d, 0), Frame(-1.8, D - d, 0).matrix()
    w = NEW
    top = w["z"] + w["rows"] * w["rh"] + 0.005
    for b in range(1, 3):
        P.box("shelf", (b * BAY - 0.009, -0.004, 0.0), (b * BAY + 0.009, d - 0.002, top), 0.0025, 1, M, "z- z+ y+")
    P.box("shelfDark", (0.0, 0.035, 0.0), (3.6, 0.05, 0.10), 0, 1, M, "y+ z- z+ x- x+")
    shelf_boards(P, F, 3, w["rows"], w["z"], w["rh"], 0.17)
    slots(P, F, 3, w["rows"], w["z"], w["rh"], "NEW")
    P.box("shelf", (0.0, -0.006, top), (3.6, d, top + 0.022), 0.003, 1, M, "y+ x- x+")
    P.box("head", (0.0, 0.05, top + 0.022), (3.6, 0.3, top + 0.022 + HEAD), 0.003, 1, M, "y+ z- x- x+")
    P.box("alu", (0.0, 0.047, top + 0.022 + HEAD), (3.6, 0.3, top + 0.029 + HEAD), 0.002, 1, M, "y+ z- x- x+")
    neon_wall(P, D, top + 0.029 + HEAD)
    stills(P, 1.2)
    return P


def neon_wall(P, D, z0):
    """a dark panel with an aluminium edge; the sign in glass tubes on its supports"""
    x, y, z1 = 1.80, D - 0.05, H - 0.06
    P.box("teal", (-x, y, z0), (x, D, z1), 0.006, 1, None, "y+ z-")
    for s in (-1, 1):                                        # it closes the sides of the taller shelves
        P.box("aluDark", (s * x - 0.012, y - 0.02, z0), (s * x + 0.012, D, z1), 0.002, 1, None, "y+ z-")
    P.box("aluDark", (-x, y - 0.02, z1 - 0.012), (x, D, z1 + 0.012), 0.002, 1, None, "y+")
    sign(P, y, (z0 + z1) / 2 + 0.03)


def outline(text, size, font, gap=0.0):
    """a word's outlines as lists of points (Inter Display, SIL OFL), its width; the origin at its left on the line"""
    c = bpy.data.curves.new("t", "FONT")
    c.body, c.size, c.font = text, size, font
    c.space_character = 1.0 + gap
    c.resolution_u = 4
    o = bpy.data.objects.new("t", c)
    bpy.context.scene.collection.objects.link(o)
    dg = bpy.context.evaluated_depsgraph_get()
    cu = o.evaluated_get(dg).to_curve(dg)
    loops = []
    for s in cu.splines:
        pts = []
        if s.type == "BEZIER":
            bp = list(s.bezier_points)
            n = len(bp)
            for i in range(n if s.use_cyclic_u else n - 1):
                a, b = bp[i], bp[(i + 1) % n]
                straight = (a.handle_right - a.co).cross(b.co - a.co).length < 1e-5 and (b.handle_left - b.co).cross(b.co - a.co).length < 1e-5
                m = 1 if straight else 6
                for k in range(m):
                    t = k / m
                    pts.append(((1 - t) ** 3 * a.co + 3 * (1 - t) ** 2 * t * a.handle_right + 3 * (1 - t) * t * t * b.handle_left + t ** 3 * b.co)[:2])
        else:
            pts = [tuple(p.co[:2]) for p in s.points]
        loops.append(pts)
    xs = [p[0] for l in loops for p in l]
    bpy.data.objects.remove(o)
    bpy.data.curves.remove(c)
    return loops, min(xs), max(xs)


def rounded(pts, r, n=5):
    """corners made round, as glass tubes are bent"""
    out, N = [], len(pts)
    P2 = [Vector((*p, 0)) for p in pts]
    for i in range(N):
        a, b, c = P2[i - 1], P2[i], P2[(i + 1) % N]
        u, v = a - b, c - b
        if u.length < 1e-6 or v.length < 1e-6:
            continue
        ang = u.angle(v)
        if ang > radians(158):
            out.append(b)
            continue
        q = min(r, u.length * 0.45, v.length * 0.45)
        s, e = b + u.normalized() * q, b + v.normalized() * q
        for k in range(n + 1):
            t = k / n
            out.append((1 - t) ** 2 * s + 2 * (1 - t) * t * b + t * t * e)
    return [(p.x, p.y) for p in out]


def sign(P, y, zc):
    font = bpy.data.fonts.load(BUILD + "/fonts/InterDisplay-Bold.ttf")
    size, gap = 0.62, 0.10
    a, a0, a1 = outline("APL", size, font, gap)
    b, b0, b1 = outline("VIDEO", size, font, gap)
    cap = max(p[1] for l in a for p in l)
    space = 0.20
    w = (a1 - a0) + space + (b1 - b0)
    x0, z0 = -w / 2, zc - cap / 2
    r, off = 0.0085, 0.055
    for loops, mat, dx in ((a, "neonPink", x0 - a0), (b, "neonCyan", x0 + (a1 - a0) + space - b0)):
        for l in loops:
            pts = [(p[0] + dx, y - off, p[1] + z0) for p in rounded(l, 0.022)]
            P.tube(mat, pts, r, 8, None, True)
            # the glass holders, on the panel
            step = max(1, len(pts) // 3)
            for q in pts[::step][:3]:
                P.lathe("white", [(0.0, 0.0), (0.0052, 0.0), (0.0052, 0.04), (0.009, 0.044), (0.009, off), (0.0, off)], (q[0], y, q[2]), 8, Matrix.Rotation(pi / 2, 4, "X"))
    # the frame: one long tube with round corners, open at the bottom where the wires go in
    X, Z, R = w / 2 + 0.20, cap / 2 + 0.155, 0.16
    fr = []
    for cx, cz, t0 in ((X - R, Z - R, 0), (-X + R, Z - R, 90), (-X + R, -Z + R, 180), (X - R, -Z + R, 270)):
        for k in range(9):
            t = radians(t0 + k * 90 / 8)
            fr.append((cx + cos(t) * R, y - off, zc + cz + sin(t) * R))
    fr = [(0.06, y - off, zc - Z)] + fr[27:] + fr[:27] + [(-0.06, y - off, zc - Z)]
    fr = [fr[0]] + fr[1:]
    P.tube("neonGold", fr, 0.0075, 8)
    for q in (fr[5], fr[14], fr[23], fr[32]):
        P.lathe("white", [(0.0, 0.0), (0.0052, 0.0), (0.0052, 0.04), (0.009, 0.044), (0.009, off), (0.0, off)], (q[0], y, q[2]), 8, Matrix.Rotation(pi / 2, 4, "X"))
    for s in (-1, 1):                                        # the black ends and their wires, into the box under the frame
        P.tube("rubber", [(s * 0.06, y - off, zc - Z), (s * 0.052, y - off, zc - Z), (s * 0.045, y - 0.03, zc - Z - 0.012), (s * 0.04, y - 0.012, zc - Z - 0.03)], 0.006, 6)
    P.box("black", (-0.075, y - 0.03, zc - Z - 0.075), (0.075, y, zc - Z - 0.02), 0.004, 2, None, "y+")
    P.anchor("neon", (-X - 0.6, y - off, zc - Z - 0.42), (2 * X + 1.2, 0, 0), (0, 0, 2 * Z + 0.84))


def front():
    P = Part("F")
    D = 4.8
    floor(P, [("tiles", -HW, 0, HW, 2.4), ("tiles", -1.2, 2.4, HW, 4.2), ("carpet", -HW, 2.4, -1.2, 4.8), ("tiles", -1.2, 4.2, 1.2, 4.8), ("carpet", 1.2, 4.2, HW, 4.8)])
    strip(P, (-HW, 2.4), (-1.2, 2.4)); strip(P, (-1.2, 2.4), (-1.2, 4.8)); strip(P, (1.2, 4.2), (HW, 4.2)); strip(P, (1.2, 4.2), (1.2, 4.8))
    walls(P, 0, 1.2, (-1,)); walls(P, 1.2, D, (-1,), 1.88)
    walls(P, 0, 2.42, (1,)); walls(P, 2.42, D, (1,), 1.95)
    ceiling(P, [(-3.0, 1.5), (-3.0, 2.7), (-3.0, 3.9), (3.0, 1.5), (3.0, 2.7), (3.0, 3.9), (5.4, 3.3)], [(0.3, 2.7)])
    window(P)
    # the left wall: two large posters, then shelves
    poster(P, (-HW, 0.72, 1.36), 0.69, 1.02, Vector((1, 0, 0)), "poster")
    M = Frame(-HW + WALL["deep"], 1.2, pi / 2)
    wall_unit(P, M, 3, "WL")
    P.box("shelf", (-HW, 1.172, 0), (-HW + WALL["deep"] + 0.006, 1.191, 2.21), 0.004, 1, None, "z- x-")
    stills(P, 3.0, (-1,))
    for y in (0.62, 1.47):                                   # beside the window: two posters, and a wide picture over them
        poster(P, (HW, y, 1.62), 0.62, 0.93, Vector((-1, 0, 0)), "poster")
    skirting(P, -HW, 0.0, 1.17, 1); skirting(P, HW, 0.0, 4.8, -1)
    counter(P)
    staff_wall(P)
    machine(P, -1.95, 0.62)
    P.prop("potted_plant_02", (-5.62, 0.62, 0.0), 0.6, 1.25)
    P.prop("security_camera_01", (-HW + 0.10, 0.45, 2.66), radians(-52), 1.0)
    P.prop("fire_alarm", (HW - 0.001, 2.10, 1.42), -pi / 2, 1.0)
    P.prop("WetFloorSign_01", (2.35, 0.78, 0.0), radians(24), 1.0)
    mat_door(P)
    return P


def skirting(P, x, y0, y1, s):
    P.box("shelfDark", (x, y0, 0), (x + s * 0.014, y1, 0.09), 0.003, 1, None, "z-" + (" x-" if s > 0 else " x+"))


def window(P):
    """the shop front: aluminium frames, large panes, a glass door with its bar; the street is a picture outside (bake.py)"""
    t, top, low = 0.05, 2.46, 0.36
    P.quad("wall", (HW, 0, top), (-W, 0, 0), (0, 0, H - top), 12)
    for a, b in ((-HW, -0.62), (0.62, HW)):
        P.box("wallLow", (a, -0.10, 0), (b, 0.0, low), 0.004, 1, None, "z- y-")
        P.box("aluDark", (a, -0.06, low), (b, 0.055, low + 0.035), 0.005, 2, None)          # the sill
        P.box("aluDark", (a, -0.045, top - 0.055), (b, 0.012, top), 0.004, 1, None, "")
    for x in (-HW + 0.03, -4.42, -2.52, 2.52, 4.42, HW - 0.03):
        P.box("aluDark", (x - 0.03, -0.045, low + 0.03), (x + 0.03, 0.02, top - 0.05), 0.004, 1, None, "z- z+")
    for x in (-0.62, 0.62):
        P.box("aluDark", (x - 0.045, -0.07, 0), (x + 0.045, 0.045, top), 0.005, 2, None, "z-")
    P.box("aluDark", (-0.58, -0.05, 2.12), (0.58, 0.02, 2.19), 0.004, 1, None, "x- x+")
    P.box("aluDark", (-0.58, -0.05, top - 0.055), (0.58, 0.02, top), 0.004, 1, None, "x- x+")
    # the door
    for x in (-0.54, 0.54):
        P.box("aluDark", (x - 0.035, -0.03, 0.02), (x + 0.035, 0.012, 2.11), 0.004, 1)
    P.box("aluDark", (-0.51, -0.03, 0.02), (0.51, 0.012, 0.20), 0.004, 1, None, "x- x+")
    P.box("aluDark", (-0.51, -0.03, 2.03), (0.51, 0.012, 2.11), 0.004, 1, None, "x- x+")
    P.tube("steel", [(-0.46, 0.012, 1.02), (-0.46, 0.06, 1.02), (0.46, 0.06, 1.02), (0.46, 0.012, 1.02)], 0.013, 10)
    P.box("steel", (0.30, 0.012, 1.93), (0.52, 0.055, 1.985), 0.006, 2)                      # the closer
    P.tube("steel", [(0.41, 0.045, 1.985), (0.30, 0.07, 2.02), (0.12, 0.03, 2.05)], 0.006, 6)
    # the little bell over the door
    P.tube("steel", [(-0.30, 0.02, 2.20), (-0.30, 0.07, 2.215), (-0.30, 0.13, 2.20), (-0.30, 0.15, 2.165)], 0.004, 6)
    P.lathe("chrome", [(0.0, 0.0), (0.008, -0.002), (0.014, -0.012), (0.018, -0.028), (0.029, -0.042), (0.030, -0.046), (0.022, -0.043)], (-0.30, 0.15, 2.165), 16)
    # the way out
    P.box("white", (-0.20, 0.0, 2.55), (0.20, 0.05, 2.73), 0.006, 2, None, "y-")
    P.quad("exit", (0.188, 0.0506, 2.562), (-0.376, 0, 0), (0, 0, 0.156))
    P.anchor("exit", (0.185, 0.0520, 2.565), (-0.37, 0, 0), (0, 0, 0.15))
    # what the panes are, for the app (it draws them last)
    for a, b, c, d in ((-HW + 0.06, -4.45, low + 0.035, top - 0.055), (-4.39, -2.55, low + 0.035, top - 0.055), (-2.49, -0.665, low + 0.035, top - 0.055),
                       (0.665, 2.49, low + 0.035, top - 0.055), (2.55, 4.39, low + 0.035, top - 0.055), (4.45, HW - 0.06, low + 0.035, top - 0.055), (-0.505, 0.505, 0.20, 2.03), (-0.575, 0.575, 2.19, top - 0.055)):
        P.quad("glass", (b, -0.012, c), (a - b, 0, 0), (0, 0, d - c))
    P.quad("street", (STREET[1] * 3, STREET[4], -6.4), ((STREET[0] - STREET[1]) * 3, 0, 0), (0, 0, STREET[3] + 6.4))       # (under the picture: its last line, the pavement)
    # a small neon in the window, on its black plate: a cassette
    P.box("black", (-3.47 - 0.40, 0.022, 1.62 - 0.265), (-3.47 + 0.40, 0.030, 1.62 + 0.265), 0.002, 1)
    y = 0.022
    fr = []
    x, z, X, Z, R = -3.47, 1.62, 0.30, 0.175, 0.045
    for cx, cz, t0 in ((X - R, Z - R, 0), (-X + R, Z - R, 90), (-X + R, -Z + R, 180), (X - R, -Z + R, 270)):
        for k in range(6):
            t = radians(t0 + k * 18)
            fr.append((x + cx + cos(t) * R, y + 0.03, z + cz + sin(t) * R))
    P.tube("lineB", fr, 0.0065, 8, None, True)
    for s in (-1, 1):
        P.tube("lineA", [(x + s * 0.115 + cos(k / 16 * 2 * pi) * 0.038, y + 0.03, z + 0.035 + sin(k / 16 * 2 * pi) * 0.038) for k in range(16)], 0.0055, 8, None, True)
    # the window between its two reels, the foot where the tape passes
    P.tube("lineB", [(x + a, y + 0.03, z + b) for a, b in ((-0.19, -0.03), (0.19, -0.03), (0.205, -0.015), (0.205, 0.085), (0.19, 0.10), (-0.19, 0.10), (-0.205, 0.085), (-0.205, -0.015))], 0.0045, 8, None, True)
    P.tube("lineA", [(x - 0.165, y + 0.03, z - 0.158), (x - 0.135, y + 0.03, z - 0.085), (x + 0.135, y + 0.03, z - 0.085), (x + 0.165, y + 0.03, z - 0.158)], 0.005, 8)
    for s in (-1, 1):
        P.tube("steel", [(x + s * 0.3, y + 0.004, z + 0.262), (x + s * 0.3, y + 0.004, 2.405)], 0.0014, 5)


def mat_door(P):
    P.box("rubber", (-0.85, 0.28, 0.0), (0.85, 1.32, 0.011), 0.004, 1, None, "z-")
    for i in range(33):
        x = -0.80 + i * 0.05
        P.box("rubber", (x - 0.012, 0.32, 0.010), (x + 0.012, 1.28, 0.0155), 0.0022, 1, None, "z-")


def round_corner(cx, cy, r, a0, a1, n=8):
    return [(cx + cos(radians(a0 + (a1 - a0) * k / n)) * r, cy + sin(radians(a0 + (a1 - a0) * k / n)) * r) for k in range(n + 1)]


def counter(P):
    """an L: the long side toward the hall, the short one toward the door; a round corner; sweets behind glass"""
    x0, x1, y0, y1, r = 3.72, 4.36, 1.62, 4.10, 0.34

    def ell(i):                                              # the outline, drawn in by i
        return round_corner(x0 + r, y0 + r, r - i, 180, 270) + [(HW, y0 + i), (HW, y0 + 0.64 - i), (x1 - i, y0 + 0.64 - i), (x1 - i, y1 - i), (x0 + i, y1 - i)]
    P.prism("counterTop", ell(-0.03), 0.925, 0.965, bevel=0.008, seg=3)
    P.prism("chrome", ell(-0.032), 0.917, 0.926, caps=True)
    P.prism("black", ell(0.055), 0.0, 0.10, caps=False)
    # the front in bands: teal, a line of chrome, pink, chrome, teal; open where the glass is
    gy0, gy1, gz0, gz1 = 2.52, 3.78, 0.36, 0.80
    for z0, z1, m, i in ((0.095, 0.20, "counterA", 0.0), (0.20, 0.206, "chrome", -0.003), (0.206, 0.262, "counterB", 0.0), (0.262, 0.268, "chrome", -0.003), (0.268, gz0, "counterA", 0.0), (gz1, 0.918, "counterA", 0.0)):
        P.prism(m, ell(i), z0, z1, caps=i < 0)
    pts = ell(0.0)
    P.prism("counterA", round_corner(x0 + r, y0 + r, r, 180, 270) + [(HW, y0), (HW, y0 + 0.64), (x1, y0 + 0.64), (x1, gy0), (x0, gy0)], gz0, gz1, caps=False)
    P.prism("counterA", [(x0, gy1), (x1, gy1), (x1, y1), (x0, y1)], gz0, gz1, caps=False)
    # inside the glass: cream, two glass shelves, a strip of light at the top
    P.quad("counterIn", (x1 - 0.12, gy1, gz0), (0, gy0 - gy1, 0), (0, 0, gz1 - gz0))
    P.quad("counterIn", (x0, gy0, gz0 + 0.0015), (x1 - 0.12 - x0, 0, 0), (0, gy1 - gy0, 0))
    P.quad("counterIn", (x0, gy1, gz1 - 0.0015), (x1 - 0.12 - x0, 0, 0), (0, gy0 - gy1, 0))
    P.quad("counterIn", (x1 - 0.12, gy0 + 0.0015, gz0), (-(x1 - 0.12 - x0), 0, 0), (0, 0, gz1 - gz0))
    P.quad("counterIn", (x0, gy1 - 0.0015, gz0), (x1 - 0.12 - x0, 0, 0), (0, 0, gz1 - gz0))
    P.box("shelfLamp", (x0 + 0.05, gy0 + 0.05, gz1 - 0.018), (x0 + 0.075, gy1 - 0.05, gz1 - 0.002), 0.003, 1, None, "z+")
    P.box("counterIn", (x0 + 0.10, gy0 + 0.002, 0.575), (x1 - 0.125, gy1 - 0.002, 0.583), 0.001, 1)
    t = 0.022
    for a, b in (((x0 - 0.006, gy0 - t, gz0 - t), (x0 + 0.012, gy1 + t, gz0)), ((x0 - 0.006, gy0 - t, gz1), (x0 + 0.012, gy1 + t, gz1 + t)), ((x0 - 0.006, gy0 - t, gz0), (x0 + 0.012, gy0, gz1)),
                 ((x0 - 0.006, gy1, gz0), (x0 + 0.012, gy1 + t, gz1)), ((x0 - 0.004, (gy0 + gy1) / 2 - 0.008, gz0), (x0 + 0.01, (gy0 + gy1) / 2 + 0.008, gz1))):
        P.box("alu", a, b, 0.002, 1, None, "x+")
    P.quad("glass", (x0 + 0.002, gy1, gz0), (0, gy0 - gy1, 0), (0, 0, gz1 - gz0))
    sweets(P, x0, x1, gy0, gy1, gz0)
    # tapes come back through a steel mouth, on the side of the door
    a, b, z = 4.72, 5.18, 0.60
    P.box("steel", (a, y0 - 0.006, z - 0.10), (b, y0 + 0.002, z + 0.10), 0.003, 2, None, "y+")
    P.box("black", (a + 0.09, y0 - 0.008, z - 0.028), (b - 0.09, y0 - 0.001, z + 0.022), 0.002, 1, None, "y+")
    P.prism("steel", [(y0 - 0.006, z + 0.030), (y0 - 0.030, z + 0.022), (y0 - 0.030, z + 0.026), (y0 - 0.006, z + 0.036)], a + 0.085, b - 0.085, "x")
    P.anchor("return", (a + 0.06, y0 - 0.0068, z - 0.088), (b - a - 0.12, 0, 0), (0, 0, 0.045))
    P.anchor("give", (3.86, 3.17, 0.966), (0, -0.132, 0), (0.2, 0, 0))       # where the box you take is put
    # on it
    till(P, 4.03, 2.36)
    P.prop("television_02", (5.55, 1.96, 0.965), radians(-28), 0.92)
    P.prop("stationery_supplies", (3.94, 3.66, 1.05), 0.4, 1.0, only="pencilcup pen_red pen_blue pencil_new_a pencil_used", tip="cup")
    P.prop("office_notepads", (4.24, 3.72, 0.966), radians(96), 0.80, only="yellow_pad", tip="mid")
    P.prop("clipboard", (4.17, 3.42, 0.970), radians(78), 0.95)
    P.prop("vintage_stapler", (4.22, 3.96, 0.979), radians(165), 1.0)
    P.prop("rubber_duck_toy", (3.92, 3.90, 0.965), radians(-70), 0.42)
    P.prop("potted_plant_04", (6.02, 1.88, 0.965), 0.4, 1.0)
    P.prop("plastic_crate_02", (4.78, 1.95, 0.965), radians(4), 0.86)
    bell(P, 3.93, 2.86)
    tapes(P)


def sweets(P, x0, x1, y0, y1, z):
    """bars, boxes and jars in rows, no brand on them"""
    r = random.Random(5)
    for shelf, (h, zz, d) in enumerate(((0.115, z + 0.001, 0.12), (0.10, 0.584, 0.16))):
        y = y0 + 0.05
        k = shelf * 3
        while y < y1 - 0.16:
            w = r.choice((0.104, 0.116, 0.128, 0.140))
            if abs(y + w / 2 - (y0 + y1) / 2) < 0.0:
                pass
            m = "candy%d" % (k % 8)
            kind = r.random()
            if kind < 0.62:                                  # packets one behind the other, a pale band across
                for j in range(3):
                    X = x0 + d + j * 0.045
                    q = (r.random() - 0.5) * 0.006
                    P.box(m, (X, y + q, zz), (X + 0.022, y + w - 0.012 + q, zz + h), 0.003, 1, None, "z-")
                    if j == 0:
                        i = k % 8
                        u0, v0, c = (i % 4) * 0.25, (1 - i // 4) * 0.25, 0.121
                        P.pic((X - 0.0008, y + w - 0.0135 + q, zz + 0.0015), (0, -(w - 0.015), 0), (0, 0, h - 0.003), (u0 + 0.125 - c, v0 + 0.004, u0 + 0.125 + c, v0 + 0.246))
            elif kind < 0.82:                                # flat bars in an open box
                P.box("candy6", (x0 + d - 0.01, y, zz), (x0 + d + 0.16, y + w, zz + 0.035), 0.002, 1, None, "z-")
                for j in range(4):
                    P.box(m, (x0 + d + j * 0.036, y + 0.006, zz + 0.012 + j * 0.003), (x0 + d + 0.026 + j * 0.036, y + w - 0.006, zz + 0.058 + j * 0.004), 0.004, 1, Matrix.Identity(4))
            else:                                            # a jar
                X, Y = x0 + d + 0.055, y + w / 2
                P.lathe(m, [(0.0, 0.0), (0.040, 0.0), (0.043, 0.006), (0.043, h * 0.62), (0.036, h * 0.72), (0.0, h * 0.72)], (X, Y, zz), 14)
                P.lathe("candy6", [(0.037, h * 0.72), (0.039, h * 0.72), (0.039, h * 0.92), (0.034, h * 0.95), (0.0, h * 0.95)], (X, Y, zz), 14)
            y += w + 0.006
            k += 1


def till(P, x, y):
    """an electronic till of the time: drawer, sloping keys, green figures, its paper. It looks at the one who sells (+x)"""
    z = 0.965
    M = Matrix.Translation((x, y, z)) @ Matrix.Rotation(-pi / 2, 4, "Z")         # x: across, y: from the seller (-) to the hall (+)... z: up
    P.box("beigeDark", (-0.205, -0.21, 0.004), (0.205, 0.21, 0.098), 0.006, 2, M, "z-")
    P.box("beige", (-0.190, 0.2085, 0.018), (0.190, 0.2155, 0.086), 0.004, 2, M)
    P.lathe("chrome", [(0.0, 0.0), (0.011, 0.0), (0.011, 0.004), (0.0, 0.004)], M @ Vector((0.0, 0.2155, 0.052)), 14, Matrix.Rotation(pi / 2, 4, "X") @ Matrix.Rotation(pi, 4, "X"))
    # the body: low at the keys, high at the figures
    side = [(-0.185, 0.100), (0.200, 0.100), (0.200, 0.142), (0.030, 0.196), (0.012, 0.300), (-0.105, 0.300), (-0.135, 0.275), (-0.185, 0.262)]
    P.prism("beige", side, -0.195, 0.195, "x", M=M @ Matrix.Scale(1, 4))
    k0, k1 = Vector((0, 0.186, 0.1475)), Vector((0, 0.044, 0.1925))
    d = (k1 - k0)
    up = Vector((0, -d.z, d.y)).normalized() * -1
    if up.z < 0:
        up = -up
    for r in range(5):
        for c in range(9):
            if c == 4:
                continue
            m = "keyDark" if c < 4 and r > 2 else "keyRed" if c == 8 and r == 4 else "keyGreen" if c == 8 and r < 2 else "key" if c > 4 else "keyDark" if (c + r) % 3 == 0 else "key"
            o = k0 + d * ((r + 0.5) / 5) + Vector((-0.172 + c * 0.043, 0, 0))
            R = Matrix((Vector((1, 0, 0)), d.normalized(), up)).transposed().to_4x4()
            R.translation = o
            P.box(m, (-0.0165, -0.0115, -0.004), (0.0165, 0.0115, 0.0075), 0.0028, 1, M @ R, "z-")
    # the figures, toward the seller, and on a small mast toward you
    a, b = Vector((0, 0.028, 0.205)), Vector((0, 0.0135, 0.292))
    P.quad("black", M @ (a + Vector((0.165, 0.0022, 0.004))), M.to_3x3() @ Vector((-0.33, 0, 0)), M.to_3x3() @ (b - a) * 0.86)
    P.anchor("vfdBack", M @ (a + Vector((0.15, 0.0034, 0.016))), M.to_3x3() @ Vector((-0.30, 0, 0)), M.to_3x3() @ (b - a) * 0.58)
    P.lathe("beigeDark", [(0.012, 0.0), (0.012, 0.09)], M @ Vector((-0.12, -0.145, 0.262)), 12)
    P.box("beige", (-0.205, -0.170, 0.335), (-0.035, -0.120, 0.392), 0.006, 2, M)
    P.quad("black", M @ Vector((-0.195, -0.1706, 0.344)), M.to_3x3() @ Vector((0.15, 0, 0)), (0, 0, 0.04))
    P.anchor("vfd", M @ Vector((-0.19, -0.1715, 0.349)), M.to_3x3() @ Vector((0.14, 0, 0)), (0, 0, 0.03))
    for i in range(9):                                       # what you see of it: its vents, a plate, its cord
        P.box("beigeDark", (-0.135 + i * 0.018, -0.1862, 0.128), (-0.126 + i * 0.018, -0.1835, 0.196), 0.0008, 1, M, "y+")
    P.box("beigeDark", (0.052, -0.1868, 0.150), (0.150, -0.1835, 0.180), 0.0015, 1, M, "y+")
    P.box("alu", (0.056, -0.1878, 0.154), (0.146, -0.1860, 0.176), 0.001, 1, M, "y+")
    P.box("beigeDark", (-0.1955, -0.1865, 0.108), (0.1955, -0.182, 0.114), 0.001, 1, M, "y+")
    # the paper that comes out of the top, curled
    pts = [(0.03 + 0.0, 0.300), (0.028, 0.325), (0.018, 0.348), (0.000, 0.362), (-0.02, 0.366)]
    bm = P.bm("paper")
    prev = None
    for q in pts:
        row = [bm.verts.new(M @ Vector((X, q[0] - 0.06, q[1]))) for X in (0.055, 0.125)]
        if prev:
            bm.faces.new((prev[0], prev[1], row[1], row[0]))
        prev = row
    P.box("beigeDark", (0.045, -0.055, 0.299), (0.135, 0.0, 0.304), 0.002, 1, M, "z-")


def bell(P, x, y):
    z = 0.965
    P.lathe("black", [(0.0, 0.0), (0.045, 0.0), (0.047, 0.003), (0.046, 0.010), (0.038, 0.013), (0.0, 0.013)], (x, y, z), 28)
    P.lathe("chrome", [(0.0425, 0.014), (0.0425, 0.018), (0.040, 0.030), (0.032, 0.041), (0.019, 0.0485), (0.006, 0.051), (0.0045, 0.052), (0.0045, 0.060), (0.0075, 0.061), (0.0075, 0.065), (0.0, 0.0665)], (x, y, z), 28)


def tapes(P):
    """tapes that came back: in the crate, and a small pile"""
    r = random.Random(9)
    inks = ["#2a2433", "#3a2c2e", "#22303a", "#38313d"]
    for i, c in enumerate(inks):
        MATS.setdefault("tape%d" % i, ("plain", c, 0.9, 0, None))
    M = Matrix.Translation((4.78, 1.95, 0.985)) @ Matrix.Rotation(radians(4), 4, "Z")
    for i in range(11):
        x = -0.185 + i * 0.0325
        L = Matrix.Rotation(radians(r.uniform(-3, 4)), 4, "Y")
        y, h = -0.02 + r.random() * 0.03, 0.196 + r.random() * 0.012
        P.box("tape%d" % (i % 4), (-0.0145, y - 0.075, 0.0), (0.0145, y + 0.06, h), 0.003, 1, M @ Matrix.Translation((x, 0, 0)) @ L, "z-")
        P.box(("white", "candy6", "white", "candy1")[i % 4], (-0.0095, y - 0.0757, h - 0.115), (0.0095, y - 0.07, h - 0.02), 0.0006, 1, M @ Matrix.Translation((x, 0, 0)) @ L, "y+")
    z = 0.965
    for i in range(4):
        M = Matrix.Translation((3.98 + r.uniform(-0.006, 0.006), 3.05 - 0.42 + 0.0, z)) @ Matrix.Rotation(radians(r.uniform(-9, 9) + 90), 4, "Z")
        P.box("tape%d" % i, (-0.10, -0.066, 0), (0.10, 0.066, 0.0295), 0.004, 2, M)
        z += 0.030


def staff_wall(P):
    """behind the counter: the tapes themselves in their black boxes, spines out, a clock, a stool, cartons"""
    x, y0, y1 = HW, 2.42, 4.78
    d = 0.23
    for y in (y0, (y0 + y1) / 2, y1):
        P.box("shelf", (x - d, y - 0.009, 0), (x, y + 0.009, 2.02), 0.002, 1, None, "z- x+")
    P.quad("shelfBack", (x - 0.012, y1, 0.0), (0, y0 - y1, 0), (0, 0, 2.02))
    for i in range(8):
        z = 0.10 + i * 0.268
        P.box("shelf", (x - d, y0, z), (x, y1, z + 0.018), 0.002, 1, None, "x+ y- y+")
        if i < 7:
            for a, b in ((y0 + 0.012, (y0 + y1) / 2 - 0.012), ((y0 + y1) / 2 + 0.012, y1 - 0.012)):
                cut = b - (0.0 if (i * 7 + int(a * 10)) % 3 else 0.23)
                P.box("black", (x - d + 0.030, a, z + 0.018), (x - 0.02, cut, z + 0.018 + 0.196), 0.002, 1, None, "z- x+")
                k, long = (i * 5 + int(a * 10)) % 3, (cut - a) / 1.15
                P.pic((x - d + 0.0285, cut, z + 0.019), (0, a - cut, 0), (0, 0, 0.194), (0.0, 1 - (k + 1) * 170 / 1024 + 0.004, min(1, long), 1 - k * 170 / 1024 - 0.0005))
    P.box("shelfDark", (x - d + 0.03, y0, 0), (x, y1, 0.10), 0, 1, None, "z- z+ x+")
    P.prop("wall_clock", (x - 0.001, 3.6, 2.48), -pi / 2, 1.15)
    P.prop("metal_stool_03", (5.12, 3.0, 0.0), radians(200), 0.78)
    P.prop("cardboard_box_01", (5.86, 4.42, 0.007), radians(8), 1.0)
    # two lamps over the counter
    for y in (2.05, 3.35):
        P.lathe("aluDark", [(0.0, 0.0), (0.055, 0.0), (0.055, -0.018), (0.0, -0.022)], (4.02, y, H), 20)
        P.tube("black", [(4.02, y, H - 0.02), (4.02, y, 2.30)], 0.0035, 6)
        P.lathe("aluDark", [(0.018, 0.0), (0.024, -0.012), (0.026, -0.050), (0.040, -0.058)], (4.02, y, 2.315), 20)
        P.lathe("counterA", [(0.036, -0.045), (0.075, -0.060), (0.135, -0.105), (0.172, -0.165), (0.178, -0.180), (0.172, -0.180), (0.130, -0.110), (0.070, -0.066), (0.034, -0.052)], (4.02, y, 2.315), 32)
        P.lathe("globe", [(0.0, -0.172), (0.030, -0.166), (0.049, -0.147), (0.056, -0.120), (0.049, -0.093), (0.030, -0.074), (0.0, -0.068)], (4.02, y, 2.315), 20)
    # the television of the store, hung from the ceiling, turned to the hall
    tv(P, 5.62, 0.62)


def tv(P, x, y):
    P.lathe("aluDark", [(0.0, 0.0), (0.07, 0.0), (0.07, -0.012), (0.0, -0.014)], (x, y, H), 20)
    P.tube("aluDark", [(x, y, H - 0.01), (x, y, 2.09)], 0.019, 12)
    M = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(radians(-48), 4, "Z")
    P.box("aluDark", (-0.26, -0.20, 2.062), (0.26, 0.26, 2.086), 0.004, 1, M)
    for s in (-1, 1):
        P.box("aluDark", (s * 0.26 - 0.006, -0.20, 2.062), (s * 0.26 + 0.006, 0.26, 2.13), 0.002, 1, M)
    P.prop("television_02", (x, y, 2.087), radians(-48), 1.12)
    P.anchors[-1:] = P.anchors[-1:]


def machine(P, x, y):
    """the sweets machine by the door: cast iron, a glass globe full of gum balls"""
    P.lathe("red", [(0.0, 0.0), (0.165, 0.0), (0.172, 0.008), (0.168, 0.022), (0.120, 0.040), (0.066, 0.058), (0.040, 0.085), (0.032, 0.14), (0.030, 0.42), (0.034, 0.52), (0.052, 0.56), (0.050, 0.575), (0.0, 0.575)], (x, y, 0), 28)
    P.box("red", (x - 0.095, y - 0.095, 0.575), (x + 0.095, y + 0.095, 0.79), 0.016, 3)
    P.box("chrome", (x - 0.045, y + 0.093, 0.665), (x + 0.045, y + 0.101, 0.765), 0.006, 2)
    P.lathe("chrome", [(0.0, 0.0), (0.024, 0.0), (0.024, 0.010), (0.010, 0.014), (0.010, 0.022), (0.0, 0.022)], (x, y + 0.101, 0.718), 18, Matrix.Rotation(-pi / 2, 4, "X"))
    P.box("chrome", (x - 0.030, y + 0.118, 0.712), (x + 0.030, y + 0.128, 0.724), 0.003, 1)
    P.box("chrome", (x - 0.032, y + 0.088, 0.590), (x + 0.032, y + 0.122, 0.640), 0.008, 2)
    P.lathe("red", [(0.090, 0.0), (0.100, 0.006), (0.100, 0.018), (0.080, 0.026), (0.0, 0.026)], (x, y, 0.788), 28)
    r, c = 0.142, 0.948
    P.lathe("red", [(0.074, 0.0), (0.078, 0.006), (0.070, 0.026), (0.040, 0.040), (0.018, 0.046), (0.018, 0.058), (0.0, 0.062)], (x, y, c + 0.122), 24)
    rnd = random.Random(3)
    got = []
    for ring in range(9):                                    # the balls one sees, against the glass
        t = radians(-66 + ring * 12.5)
        n = max(1, int(2 * pi * cos(t) * (r - 0.017) / 0.0325))
        for k in range(n):
            a = (k + 0.5 * (ring % 2)) / n * 2 * pi + rnd.uniform(-0.02, 0.02)
            R = r - 0.0175
            got.append((cos(a) * cos(t) * R, sin(a) * cos(t) * R, sin(t) * R))
    for q in got:
        P.ball("candy%d" % rnd.choice((0, 1, 2, 3, 4, 6, 7)), (x + q[0], y + q[1], c + q[2]), 0.0158, 1)
    P.lathe("candy4", [(0.0, -0.10), (0.07, -0.085), (0.105, -0.03), (0.105, 0.03), (0.09, 0.055), (0.0, 0.058)], (x, y, c), 16)
    P.lathe("glass", [(0.076, -0.120), (0.108, -0.092), (0.132, -0.052), (0.142, 0.0), (0.132, 0.052), (0.108, 0.092), (0.074, 0.121)], (x, y, c), 28)


# ---------------------------------------------------------------- from the pieces to Blender's scene
def finish(P, coll, at=0.0, glass=True):
    """the piece as objects, y moved by `at`. Two pictures' places: UV0 (its material), LM (its light: bake.py)"""
    lay, out = layers(), []
    if P.prints:
        me = bpy.data.meshes.new(P.name + "_print")
        v, f, t = [], [], []
        for o, a, b, r in P.prints:
            f.append(tuple(range(len(v), len(v) + 4)))
            v += [o, o + a, o + a + b, o + b]
            t += [(r[0], r[1]), (r[2], r[1]), (r[2], r[3]), (r[0], r[3])]
        me.from_pydata(v, [], f)
        uv = me.uv_layers.new(name="UV0").data
        for i, q in enumerate(t):
            uv[i].uv = q
        me.materials.append(material("print"))
        o = bpy.data.objects.new(me.name, me)
        coll.objects.link(o)
        o.location.y = at
        o["mat"] = "print"
        out.append(o)
    for mat, bm in P.bms.items():
        if mat == "glass" and not glass:
            continue
        me = bpy.data.meshes.new(P.name + "_" + mat)
        bm.to_mesh(me)
        mat, _, brush = mat.partition("#")
        size = lay[MATS[mat][0]][1] or 1.0
        uv = me.uv_layers.new(name="UV0").data
        for f in me.polygons:
            n = f.normal
            k = max(range(3), key=lambda i: abs(n[i]))
            for li in f.loop_indices:
                c = me.vertices[me.loops[li].vertex_index].co
                if k == 2:
                    u, v = c.x, c.y
                elif k == 0:
                    u, v = c.y, c.z
                else:
                    u, v = c.x, c.z
                if brush:
                    i = "xyz".index(brush)
                    u, v = c[i], c[(i + 1) % 3] + c[(i + 2) % 3]
                uv[li].uv = (u / size, v / size) if mat != "street" else ((STREET[1] - c.x) / (STREET[1] - STREET[0]), (c.z - STREET[2]) / (STREET[3] - STREET[2]))
        me.materials.append(material(mat))
        o = bpy.data.objects.new(me.name, me)
        coll.objects.link(o)
        o.location.y = at
        for f in me.polygons:
            f.use_smooth = True
        me.set_sharp_from_angle(angle=radians(38))
        o["mat"] = mat
        out.append(o)
    return out


def place_props(P, coll, at=0.0):
    out = []
    for name, loc, turn, scale, only, tip in P.props:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath="%s/%s/%s.gltf" % (PH, name, name))
        new = [o for o in bpy.data.objects if o not in before]
        got = [o for o in new if o.type == "MESH"]
        bpy.context.view_layer.update()
        keep = []
        for o in got:
            if only and not any(o.name.split(".")[0].endswith(k) for k in only.split()):
                continue
            bad = [i for i, m in enumerate(o.data.materials) if m and "glass" in m.name]      # (their own glass: the app has its own)
            if bad:
                bm = bmesh.new(); bm.from_mesh(o.data)
                bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in bad], context="FACES")
                bm.to_mesh(o.data); bm.free()
            if name == "potted_plant_02" and o.name.startswith("potted_plant_02_dirt"):
                ratio = 0.02
            else:
                ratio = PROPS[name][1]
            me = o.data.copy()
            me.transform(o.matrix_world)
            q = bpy.data.objects.new(o.name, me)
            coll.objects.link(q)
            if ratio < 1:
                d = q.modifiers.new("d", "DECIMATE"); d.ratio = ratio
                dg = bpy.context.evaluated_depsgraph_get()
                me2 = bpy.data.meshes.new_from_object(q.evaluated_get(dg))
                q.modifiers.clear(); q.data = me2
            keep.append(q)
        if name == "television_02":                          # its glass: a picture of its own (the app puts one of your movies in it)
            q = keep[0]
            me, bm = q.data, bmesh.new()
            bm.from_mesh(me)
            uv = bm.loops.layers.uv.active
            mine = [f for f in bm.faces if all(l[uv].uv.x > 0.685 and l[uv].uv.y > 0.755 for l in f.loops)]
            xs, zs = [l.vert.co.x for f in mine for l in f.loops], [l.vert.co.z for f in mine for l in f.loops]
            for f in mine:
                for l in f.loops:
                    l[uv].uv = ((l.vert.co.x - min(xs)) / (max(xs) - min(xs)), (l.vert.co.z - min(zs)) / (max(zs) - min(zs)))
            bm.faces.index_update()
            ids = {f.index for f in mine}
            other = bm.copy()
            bmesh.ops.delete(bm, geom=mine, context="FACES")
            other.faces.ensure_lookup_table()
            bmesh.ops.delete(other, geom=[f for f in other.faces if f.index not in ids], context="FACES")
            bm.to_mesh(me)
            ms = bpy.data.meshes.new("screen")
            other.to_mesh(ms)
            ms.materials.append(material("screen"))
            s = bpy.data.objects.new("screen", ms)
            coll.objects.link(s)
            s["mat"] = "screen"
            keep.append(s)
        if name == "stationery_supplies":                    # the pens in their cup
            r, i = random.Random(4), 0
            for q in keep:
                if "pencilcup" in q.name:
                    q.data.transform(Matrix.Translation((-0.097, 0, 0.074)))
                else:
                    q.data.transform(Matrix.Translation(-sum((Vector(c) for c in q.bound_box), Vector()) / 8))
                    q.data.transform(Matrix.Translation((0.012 * cos(i * 1.6), 0.012 * sin(i * 1.6), 0.088)) @ Matrix.Rotation(i * 1.6, 4, "Z") @ Matrix.Rotation(radians(78), 4, "Y"))
                    i += 1
        if tip == "mid":
            for q in keep:
                c = sum((Vector(c) for c in q.bound_box), Vector()) / 8
                q.data.transform(Matrix.Translation((-c.x, -c.y, 0)))
        z = loc[2] - (0.085 if tip == "cup" else 0)
        M = Matrix.Translation((loc[0], loc[1] + at, z)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(scale, 4)
        for q in keep:
            q.data.transform(M)
            if "mat" not in q:
                q["prop"] = name
            for u in q.data.uv_layers:
                u.name = "UV0"; break
            out.append(q)
        for o in new:
            bpy.data.objects.remove(o)
    return out


def boxes(P, coll, at=0.0, posters=None, seed=1, gap=0.0):
    """the boxes on their shelves: grey ones for the light's sake, or with covers for a picture"""
    r = random.Random(seed)
    w, h, d = BOX
    me = bpy.data.meshes.new(P.name + "_boxes")
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UV0")
    for f in P.faces:
        for a in f["x"]:
            for z in f["z"]:
                if r.random() < gap:
                    continue
                M = slot_matrix(f, a + r.uniform(-0.003, 0.003), z) @ Matrix.Rotation(r.uniform(-0.02, 0.02), 4, "Y")
                bm2 = bmesh.new()
                bmesh.ops.create_cube(bm2, size=1)
                bmesh.ops.transform(bm2, matrix=M @ Matrix.Translation((0, h / 2, -d / 2)) @ Matrix.Diagonal((w, h, d, 1)), verts=bm2.verts)
                k = r.randrange(100)
                vs = [bm.verts.new(v.co) for v in bm2.verts]
                bm2.verts.index_update()
                for q in bm2.faces:
                    nf = bm.faces.new([vs[v.index] for v in q.verts])
                    nf.normal_update()
                    out = M.to_3x3() @ Vector((0, 0, 1))
                    front = nf.normal.dot(out) > 0.9
                    nf.material_index = 1 if front else 0
                    if front:
                        inv = M.inverted()
                        for l in nf.loops:
                            c = inv @ l.vert.co
                            l[uvl].uv = ((k % 10 + (c.x / w + 0.5) * 0.98 + 0.01) / 10, 1 - ((k // 10) + 1 - ((c.y / h) * 0.98 + 0.01)) / 10)
                bm2.free()
    bm.to_mesh(me)
    o = bpy.data.objects.new(me.name, me)
    coll.objects.link(o)
    o.location.y = at
    me.materials.append(material("boxes"))
    if posters:
        m = bpy.data.materials.get("posters") or bpy.data.materials.new("posters")
        m.use_nodes = True
        n, l = m.node_tree.nodes, m.node_tree.links
        t = n.new("ShaderNodeTexImage"); t.image = image(posters)
        l.new(t.outputs[0], n["Principled BSDF"].inputs["Base Color"])
        n["Principled BSDF"].inputs["Roughness"].default_value = 0.18
        me.materials.append(m)
    else:
        me.materials.append(material("boxes"))
    return o


def clean():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "HIP"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "HIP" and "7800" in d.name or (d.type == "HIP" and not any("7800" in x.name for x in p.devices))
    s.cycles.device = "GPU"
    s.view_settings.view_transform = "AgX"
    s.view_settings.look = "AgX - Medium High Contrast"
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
    return s


def light_street(coll):
    """what comes in through the panes: a cool sky glow, the warm lamp post"""
    out = []
    for name, c, e, loc, size, rot in (("sky", "#6f8fd8", 95, (0, -3.2, 2.9), (13, 2.4), (radians(62), 0, 0)), ("post", "#ffb56b", 60, (-4.6, -2.6, 3.1), (0.5, 0.5), (radians(48), 0, radians(-28)))):
        l = bpy.data.lights.new(name, "AREA")
        l.color, l.energy, l.shape = hexa(c)[:3], e, "RECTANGLE"
        l.size, l.size_y = size
        o = bpy.data.objects.new(name, l)
        o.location, o.rotation_euler = loc, rot
        coll.objects.link(o)
        out.append(o)
    return out
