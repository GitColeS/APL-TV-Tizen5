"""The street in front of the store, at night, after the rain: one picture, put behind the window (street.png).
    blender -b --factory-startup --disable-autoexec -P tools/store3d/street.py -- [samples]"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scene import *

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
# the plane the picture is on, in the store's metres: x0, x1, z0, z1, and how far out (scene.py uses the same)
X0, X1, Z0, Z1, Y = STREET
s = clean()
C = s.collection


def simple(name, colour, rough=0.6, metal=0, light=None, tex=None, size=1.0, tint=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n["Principled BSDF"]
    b.inputs["Base Color"].default_value, b.inputs["Roughness"].default_value, b.inputs["Metallic"].default_value = hexa(colour), rough, metal
    if light:
        b.inputs["Emission Color"].default_value, b.inputs["Emission Strength"].default_value = hexa(light[0]), light[1]
    if tex:
        co, mp = n.new("ShaderNodeTexCoord"), n.new("ShaderNodeMapping")
        l.new(co.outputs["Object"], mp.inputs[0])
        mp.inputs["Scale"].default_value = (1 / size,) * 3
        d = DL + "/ambientcg/" + tex + "/" + tex
        for k, colour2 in (("Color", True), ("Roughness", False), ("NormalGL", False)):
            t = n.new("ShaderNodeTexImage"); t.image = image(d + "_" + k + ".jpg", colour2)
            t.projection, t.projection_blend = "BOX", 0.1
            l.new(mp.outputs[0], t.inputs[0])
            if k == "Color":
                mx = n.new("ShaderNodeMix"); mx.data_type, mx.blend_type = "RGBA", "MULTIPLY"; mx.inputs[0].default_value = 1; mx.inputs[7].default_value = hexa(tint or "#ffffff")
                l.new(t.outputs[0], mx.inputs[6]); l.new(mx.outputs[2], b.inputs["Base Color"])
            elif k == "Roughness":
                mr = n.new("ShaderNodeMath"); mr.operation = "MULTIPLY"; mr.inputs[1].default_value = rough
                l.new(t.outputs[0], mr.inputs[0]); l.new(mr.outputs[0], b.inputs["Roughness"])
            else:
                nm = n.new("ShaderNodeNormalMap"); nm.inputs[0].default_value = 0.5
                l.new(t.outputs[0], nm.inputs[1]); l.new(nm.outputs[0], b.inputs["Normal"])
    return m


def obj(P, mats):
    for k, bm in P.bms.items():
        me = bpy.data.meshes.new(k)
        bm.to_mesh(me)
        me.materials.append(mats[k])
        C.objects.link(bpy.data.objects.new(k, me))


r = random.Random(12)
M = {"road": simple("road", "#101114", 0.42, tex="Asphalt025C_1K-JPG", size=2.2, tint="#5a5f6a"), "walk": simple("walk", "#55524e", 0.75, tex="PavingStones130_1K-JPG", size=2.0, tint="#8a8580"),
     "curb": simple("curb", "#6a6862", 0.8), "line": simple("line", "#c9c4b0", 0.7), "dark": simple("dark", "#0c0d12", 0.5), "frame": simple("frame", "#20202a", 0.4), "stone": simple("stone", "#6d6458", 0.85),
     "awnA": simple("awnA", "#7a2230", 0.8), "awnB": simple("awnB", "#1f5a4a", 0.8), "awnC": simple("awnC", "#29406e", 0.8), "cream": simple("cream", "#d9cdb4", 0.8),
     "red": simple("red", "#ff3040", 0.4, 0, ("#ff2a3a", 14)), "blue": simple("blue", "#3090ff", 0.4, 0, ("#2a8cff", 12)), "green": simple("green", "#30ff90", 0.4, 0, ("#2aff90", 7)), "amber": simple("amber", "#ffb040", 0.4, 0, ("#ffa030", 12)),
     "sign": simple("sign", "#fff2d8", 0.5, 0, ("#ffd090", 1.1)), "glassD": simple("glassD", "#0a0d14", 0.06)}
for i, c in enumerate(("#6b3b30", "#5a4238", "#7a5a48", "#4b4450")):
    M["brick%d" % i] = simple("brick%d" % i, c, 0.9)
for i, (c, e) in enumerate((("#ffcf90", 0.85), ("#ffb060", 0.55), ("#ffe0b8", 1.15), ("#8fb4ff", 0.4))):
    M["win%d" % i] = simple("win%d" % i, c, 0.6, 0, (c, e))
P = Part("S")
P.quad("walk", (-22, -2.9, -0.02), (44, 0, 0), (0, 2.9, 0))
P.box("curb", (-40, -3.06, -0.16), (40, -2.9, -0.02), 0.01, 1)
P.quad("road", (-45, -11.0, -0.15), (90, 0, 0), (0, 8.0, 0))
P.box("curb", (-45, -11.1, -0.16), (45, -10.95, -0.02), 0.01, 1)
P.quad("walk", (-45, -14, -0.02), (90, 0, 0), (0, 2.95, 0))
for i in range(-12, 13):
    P.quad("line", (i * 3.4 - 0.9, -7.07, -0.147), (1.8, 0, 0), (0, 0.13, 0))
# the houses across: brick, four floors, shops below
x, k = -37.0, 0
while x < 37:
    w = r.choice((5.2, 6.4, 7.2))
    h, m, y = r.uniform(9.5, 13.5), "brick%d" % (k % 4), -14.0 - r.uniform(0, 0.25)
    P.box(m, (x, y - 5, 0), (x + w, y, h))
    P.box("stone", (x - 0.02, y - 0.1, h - 0.4), (x + w + 0.02, y + 0.28, h), 0.03, 1)
    P.box("stone", (x, y - 0.1, 3.35), (x + w, y + 0.16, 3.6), 0.02, 1)
    n = int(w / 1.5)
    for f in range(3):
        for q in range(n):
            a, z = x + (q + 0.5) * w / n - 0.45, 4.35 + f * 2.75
            P.box("stone", (a - 0.08, y - 0.02, z - 0.12), (a + 0.98, y + 0.10, z), 0.01, 1)
            P.box("frame", (a, y - 0.1, z), (a + 0.9, y + 0.03, z + 1.55), 0, 1)
            lit = r.random()
            if lit < 0.42:
                P.quad("win%d" % r.choice((0, 0, 1, 1, 2, 3)), (a + 0.86, y + 0.034, z + 0.04), (-0.82, 0, 0), (0, 0, 1.47))
                if r.random() < 0.6:                          # a blind half down
                    P.quad("cream", (a + 0.86, y + 0.037, z + 0.9), (-0.82, 0, 0), (0, 0, 0.61))
            else:
                P.quad("glassD", (a + 0.86, y + 0.034, z + 0.04), (-0.82, 0, 0), (0, 0, 1.47))
            P.box("frame", (a + 0.43, y + 0.03, z), (a + 0.47, y + 0.05, z + 1.55))
            P.box("frame", (a, y + 0.03, z + 0.76), (a + 0.9, y + 0.05, z + 0.81))
    # the shop
    P.box("frame", (x + 0.25, y - 0.1, 0.0), (x + w - 0.25, y + 0.06, 3.1), 0.01, 1)
    lit = k % 3 != 1
    P.quad("win%d" % (2 if lit else 3) if lit else "glassD", (x + w - 0.45, y + 0.065, 0.55), (-(w - 1.9), 0, 0), (0, 0, 1.75))
    P.quad("glassD" if not lit else "win1", (x + 1.25, y + 0.065, 0.1), (-0.85, 0, 0), (0, 0, 2.2))
    for q in range(int(w / 1.2)):
        if lit:
            a = x + 1.6 + q * 1.1
            if a < x + w - 0.8:
                P.box("dark", (a, y + 0.068, 0.55), (a + r.uniform(0.2, 0.6), y + 0.07, 0.55 + r.uniform(0.3, 1.0)))
    aw = "awn" + "ABC"[k % 3]
    P.prism(aw, [(y + 0.06, 3.0), (y + 0.06, 2.45), (y + 1.0, 2.42), (y + 1.0, 2.5)], x + 0.3, x + w - 0.3, "x")
    P.box("sign" if k % 2 else "dark", (x + 0.8, y + 0.06, 2.98), (x + w - 0.8, y + 0.14, 3.32), 0.01, 1)
    if k % 2 == 0:                                             # a neon squiggle over the shop, out of focus anyway
        c = ("red", "blue", "green", "amber")[(k // 2) % 4]
        a = x + w / 2
        P.tube(c, [(a - 0.9 + t * 0.12, y + 0.18, 3.15 + sin(t * 1.3) * 0.09) for t in range(16)], 0.018, 6)
        P.tube(("amber", "red", "blue", "green")[(k // 2) % 4], [(a - 1.15 + cos(t / 10 * 2 * pi) * 0.1, y + 0.18, 3.15 + sin(t / 10 * 2 * pi) * 0.1) for t in range(10)], 0.016, 6, None, True)
    x += w + 0.02
    k += 1
obj(P, M)


def put(name, at, turn, scale=1.0, drop=()):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath="%s/%s/%s.gltf" % (PH, name, name))
    root = bpy.data.objects.new(name, None)
    C.objects.link(root)
    for o in [o for o in bpy.data.objects if o not in before and o is not root]:
        if o.parent is None:
            o.parent = root
        for sl in o.material_slots:                           # the lamps are lit
            if sl.material and name == "street_lamp_01" and ("glass" in sl.material.name or "bulb" in sl.material.name):
                sl.material = LAMP
    root.matrix_world = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(scale, 4)


LAMP = simple("lamp", "#ffd9a0", 0.5, 0, ("#ffb45c", 26))
for at in ((-7.2, -3.4 + 0.75, -0.02), (6.4, -3.4 + 0.75, -0.02), (-1.2, -11.5, -0.02), (12.5, -11.5, -0.02), (-14.5, -11.5, -0.02), (25, -11.5, -0.02), (-27, -11.5, -0.02)):
    put("street_lamp_01", at, 0.0, 1.12)
    l = bpy.data.lights.new("l", "POINT"); l.color, l.energy, l.shadow_soft_size = hexa("#ffb366")[:3], 330, 0.09
    o = bpy.data.objects.new("l", l); o.location = (at[0], at[1] + (0.6 if at[1] > -5 else -0.6), at[2] + 3.9); C.objects.link(o)
put("covered_car", (3.6, -9.6, -0.15), pi / 2)
# the light of the store on the pavement
l = bpy.data.lights.new("w", "AREA"); l.color, l.energy, l.shape, l.size, l.size_y = hexa("#ffd9b0")[:3], 260, "RECTANGLE", 11, 1.8
o = bpy.data.objects.new("w", l); o.location, o.rotation_euler = (0, 0.1, 1.6), (radians(-80), 0, 0); C.objects.link(o)
s.world.node_tree.nodes["Background"].inputs[0].default_value = (*hexa("#1a2650")[:3], 1)
s.world.node_tree.nodes["Background"].inputs[1].default_value = 0.8
# seen from the middle of the front of the store: exactly what is on that plane
ex, ey, ez = 0.0, 2.2, 1.6
cam = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cam); C.objects.link(co); s.camera = co
co.location, co.rotation_euler = (ex, ey, ez), (pi / 2, 0, pi)
dist, w, h = ey - Y, X1 - X0, Z1 - Z0
cam.sensor_fit, cam.sensor_width, cam.lens = "HORIZONTAL", 36, 36 * dist / w
cam.shift_x, cam.shift_y = 0.0, ((Z0 + Z1) / 2 - ez) / w
cam.clip_start = ey + 0.35                                   # (not the store's own light)
cam.dof.use_dof, cam.dof.focus_distance, cam.dof.aperture_fstop = True, 2.4, 0.16
s.render.resolution_x, s.render.resolution_y = 2048, int(2048 * h / w)
s.cycles.samples = int(args[0]) if args else 256
s.cycles.use_denoising, s.cycles.denoiser = True, "OPENIMAGEDENOISE"
s.view_settings.view_transform = "Raw"
s.render.image_settings.file_format, s.render.image_settings.color_depth = "OPEN_EXR", "16"
s.render.filepath = BUILD + "/street.exr"
bpy.ops.render.render(write_still=True)
s.view_settings.view_transform = "AgX"
s.render.image_settings.file_format = "PNG"
s.render.image_settings.color_depth = "8"
bpy.data.images["Render Result"].save_render(BUILD + "/street_look.png")
print("STREET", s.render.resolution_x, s.render.resolution_y)
