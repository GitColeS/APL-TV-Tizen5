"""Showtime's hall (js/showhall.js): a large wall to wall cinema of today, seen from a seat, modelled and lit in Blender
(Cycles), one picture per light, so that the lights go down one ring after the other and the screen lights the seats.
    blender -b --factory-startup -P tools/looks/showtime.py -- <layer> <samples> <scale %> <out folder>
Layers: base (what is seen with every light out; the opening of the stage is a hole), ring1, ring2, ring3 (the rings of
light on the walls and the ceiling, from the back to the front), warm (the light of the curtain on the hall), screen (the
light of the picture on the hall), seats (the row in front of you), curtain (its left half, closed, straight from the
front), n5 to n1 (the numbers of the countdown).
One unit is one meter, the camera is your eyes; for the curtain and the numbers, kit.py's own (one unit = 100 pixels).
Everything is modelled here, no picture from elsewhere."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from mathutils import Matrix

HALL = LAYER in ("base", "ring1", "ring2", "ring3", "warm", "screen", "seats", "all")
S.view_settings.look = "AgX - Medium High Contrast"
S.world.node_tree.nodes["Background"].inputs[1].default_value = 0.0

if HALL:
    F, D = 1600.0, 24.0                                                     # pixels for one meter at one meter; the wall of the screen
    cam.location = (0, 0, 0); cam.data.sensor_width = 36; cam.data.lens = 36 * F / 1920.0; cam.data.clip_start = 0.05
    S.render.film_transparent = True
    px = lambda x, y: (x - 960) * y / F                                     # where a pixel is, at the distance y
    pz = lambda z, y: (540 - z) * y / F
    x0, x1, z1, z0 = px(340, D), px(1580, D), pz(196, D), pz(736, D)
    W, TOP, FL = 9.75, 5.95, -4.25                                         # the side walls, the ceiling, the floor in front
    lit = lambda *n: LAYER in n or LAYER == "all"

    wood = mat("wood", (0.09, 0.04, 0.02), 0.46, 0, Coat_Weight=0.2, Coat_Roughness=0.4)
    t, L, b = wood.node_tree.nodes, wood.node_tree.links, wood.node_tree.nodes["Principled BSDF"]
    co, mp, n = t.new("ShaderNodeTexCoord"), t.new("ShaderNodeMapping"), t.new("ShaderNodeTexNoise")
    mp.inputs["Scale"].default_value = (9, 9, 0.7); n.inputs["Scale"].default_value = 2.2; n.inputs["Detail"].default_value = 7
    L.new(co.outputs["Object"], mp.inputs["Vector"]); L.new(mp.outputs["Vector"], n.inputs["Vector"])
    r = t.new("ShaderNodeValToRGB"); r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = 0.3, 0.72
    r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = (0.030, 0.011, 0.005, 1), (0.098, 0.043, 0.020, 1)
    L.new(n.outputs["Fac"], r.inputs["Fac"]); L.new(r.outputs["Color"], b.inputs["Base Color"])
    dark = mat("dark", (0.012, 0.011, 0.012), 0.8)
    trim = mat("trim", (0.20, 0.13, 0.07), 0.28, 1.0)
    carpet = mat("carpet", (0.022, 0.012, 0.013), 0.95, 0, Sheen_Weight=0.3)
    stagem = mat("stage", (0.012, 0.005, 0.004), 0.42, 0, Coat_Weight=0.10, Coat_Roughness=0.30)
    hide = mat("hide", (0.085, 0.014, 0.017), 0.50, 0, Coat_Weight=0.15, Coat_Roughness=0.42, Sheen_Weight=0.3)
    piping = mat("piping", (0.020, 0.005, 0.006), 0.5)

    # ---------- the wall of the screen: black, its opening edged with a thin bronze bevel ----------
    for a in ((-14, x0 - 0.12, FL - 1, 9), (x1 + 0.12, 14, FL - 1, 9), (x0 - 0.12, x1 + 0.12, z1 + 0.12, 9), (x0 - 0.12, x1 + 0.12, FL - 1, z0 - 0.02)): box("mask", a[0], a[1], D, D + 0.4, a[2], a[3], dark)
    hole = [(x0, z0 - 0.3), (x0, z1), (x1, z1), (x1, z0 - 0.3)]
    sweep("bevel", hole, [(0.0, -0.30), (0.0, 0.0), (0.05, 0.10), (0.12, 0.14), (0.17, 0.10), (0.18, -0.02)], trim)

    # ---------- six rings: panels of ribbed walnut leaning in, each one hiding the lamp that washes the next ----------
    RING, N = 1.62, 6; Y0 = D - 0.25 - N * RING; IN = 0.40
    def ribs(u): return 0.022 * (1 - abs(math.sin(math.pi * u * 9)) ** 0.7)
    for i in range(-5, N):
        y = Y0 + i * RING
        for s in (-1, 1):
            def wall(u, v, s=s, y=y): return (s * (W - IN * u - ribs(u)), y + RING * u, FL - 1.5 + (TOP + IN - FL + 1.5) * v)
            sheet("wall", wall, 144, 2, wood)
            box("back", *sorted((s * (W - IN), s * (W + 0.5))), y + RING, y + RING + 0.02, FL - 2, TOP + 1, dark)
            box("lipw", *sorted((s * (W - IN - 0.045), s * (W - IN + 0.01))), y + RING - 0.03, y + RING + 0.03, FL - 2, TOP - IN + 0.05, trim)
        def ceil(u, v, y=y): return (-W + 2 * W * v, y + RING * u, TOP - IN * u - ribs(u))
        sheet("ceil", ceil, 144, 2, wood)
        box("backc", -W, W, y + RING, y + RING + 0.02, TOP - IN, TOP + 0.6, dark)
        box("lipc", -W + IN, W - IN, y + RING - 0.03, y + RING + 0.03, TOP - IN - 0.045, TOP - IN + 0.01, trim)
        # the lamps of this ring: along the hollow, at the panel's near edge, seen by nobody
        k = 3 if i >= 4 else 2 if i >= 2 else 1
        if lit("ring%d" % k):
            c = (1.0, 0.60, 0.31); h = TOP - z0 - 0.6
            for s in (-1, 1):
                l = bpy.data.lights.new("ring", "AREA"); l.shape = "RECTANGLE"; l.energy, l.color, l.size, l.size_y = 210, c, 0.06, h; l.spread = math.radians(160)
                o = bpy.data.objects.new("ring", l); o.location = (s * (W - 0.13), y + 0.05, z0 + 0.35 + h / 2); S.collection.objects.link(o)
                # its face (-Z) toward the screen and into the wood, its long side (Y) upright
                n = Vector((s * 0.10, 1.0, 0)).normalized(); o.matrix_world = Matrix.Translation(o.location) @ Matrix((Vector((0, 0, 1)).cross(-n), Vector((0, 0, 1)), -n)).transposed().to_4x4()
            l = bpy.data.lights.new("ring", "AREA"); l.shape = "RECTANGLE"; l.energy, l.color, l.size, l.size_y = 250, c, 2 * W - 0.9, 0.06; l.spread = math.radians(160)
            o = bpy.data.objects.new("ring", l); o.location = (0, y + 0.05, TOP - 0.13); S.collection.objects.link(o)
            n = Vector((0, 1.0, 0.10)).normalized(); X_ = Vector((1, 0, 0)); o.matrix_world = Matrix.Translation(o.location) @ Matrix((X_, (-n).cross(X_), -n)).transposed().to_4x4()

    # ---------- the floor going down in steps, the stage ----------
    ROWS = [2.75 + 1.22 * i for i in range(14)]
    top_of = lambda y: -0.1225 * y - 0.36 - 0.012 * y
    for i, y in enumerate(ROWS): box("step", -14, 14, y - 0.5, y + 0.8, -9, top_of(y) - 0.98, carpet)
    box("floor", -14, 14, 18.4, D + 1, FL - 0.4, FL, carpet)
    box("stage", -14, 14, 21.7, D - 0.01, FL, z0 - 0.005, stagem, 0.03)
    box("edge", -14, 14, 21.66, 21.72, z0 - 0.06, z0 - 0.02, trim)

    # ---------- the seats, from behind: a soft back with its piping, a head rest, wide arms ----------
    def seat(x, y, z, near=False):
        q = 6.0; w2, h2 = 0.335, 0.44
        def back(u, v):
            a = u * 2 * math.pi; c, s = math.cos(a), math.sin(a)
            cx, cz = math.copysign(abs(c) ** (2 / q), c), math.copysign(abs(s) ** (2 / q), s)
            r = min(1.0, v * 1.02); d = 0.105 * (1 - r ** 5) ** 0.5
            taper = 1 - 0.05 * max(0, cz * r)
            quilt = 0.006 * abs(math.sin((cz * r) * math.pi * 1.5))
            return (x + cx * w2 * r * taper, y - d + quilt - 0.10 * (cz * r * 0.5), z - h2 + cz * h2 * r + (0.028 * math.cos(cx * r * math.pi / 2) if cz > 0 else 0) * r)
        sheet("seat", back, 72 if not near else 160, 22 if not near else 60, hide, 0.04)
        for s in (-1, 1):
            o = box("arm", x + s * 0.375 - 0.058, x + s * 0.375 + 0.058, y - 0.04, y + 0.62, z - 1.2, z - 0.43, piping, 0.025, 5)
    if LAYER != "seats":
        for i, y in enumerate(ROWS[1:12]):
            half = min(W - 0.9, 1.15 * y * 960 / F + 1); m = int(half / 0.75) + 1
            for j in range(-m, m + 1): seat((j + (0.5 if i % 2 else 0)) * 0.75, y, top_of(y))
    else:
        for j in range(-3, 3): seat((j + 0.5) * 0.80, 2.55, -0.655, True)
        for o in S.collection.objects:                                      # the hall lights them, they alone are in the picture
            if o.type == "MESH" and not o.name.startswith(("seat", "arm")): o.visible_camera = False
        cam.data.dof.use_dof = True; cam.data.dof.focus_distance = 6.0; cam.data.dof.aperture_fstop = 0.9 * 30 / 36

    # ---------- light: one kind at a time ----------
    if lit("base", "seats"):
        S.world.node_tree.nodes["Background"].inputs[0].default_value = (0.40, 0.46, 0.62, 1); S.world.node_tree.nodes["Background"].inputs[1].default_value = 0.085
    if lit("warm"): area((0, D - 0.15, (z0 + z1) / 2), (0, 0, (z0 + z1) / 2 - 1), x1 - x0, 560, (1.0, 0.13, 0.09), z1 - z0)
    if lit("screen", "seats"): area((0, D - 0.10, (z0 + z1) / 2), (0, 0, (z0 + z1) / 2 - 1.2), x1 - x0, 1500 if LAYER != "seats" else 2300, (1.0, 0.74, 0.46), z1 - z0)

if LAYER == "curtain":                                                      # straight from the front, one unit = 100 pixels: 640 x 560, drawn twice as big
    cam.data.type = "ORTHO"; cam.data.ortho_scale = 6.5; S.render.resolution_x, S.render.resolution_y = 650, 560
    red = velvet("red", (0.24, 0.006, 0.015), (0.90, 0.16, 0.15)); red.node_tree.nodes["Principled BSDF"].inputs["Sheen Weight"].default_value = 0.8
    K, PER = 24, 3                                                          # folds; the page's pieces are of three folds, cut in the hollows between them (js/showhall.js)
    ws = [random.uniform(0.72, 1.28) for _ in range(K)]; tot = sum(ws); cuts = [0]
    for q in ws: cuts.append(cuts[-1] + q / tot)
    print("CUTS", [round(c, 4) for c in cuts[::PER]])
    dep = [random.uniform(0.70, 1.15) for _ in range(K)]; lean = [random.uniform(-1, 1) for _ in range(K)]; ph = [random.uniform(0, 6) for _ in range(K)]
    def f(u, v):
        u2 = min(max(u, 0), 0.99999); i = 0
        while i < K - 1 and cuts[i + 1] <= u2: i += 1
        t = (u2 - cuts[i]) / (cuts[i + 1] - cuts[i])
        # a round fold between two hollows, some with a softer one riding on their side, wandering a little down to the hem
        w = math.sin(math.pi * t); sway = 0.07 * math.sin(2.4 * v + ph[i]) + 0.03 * math.sin(6.1 * v + 2 * ph[i])
        t2 = t + (0.13 * lean[i] + sway) * w
        big = max(0.0, math.sin(math.pi * t2)) ** 0.92
        side = 0.5 + 0.24 * lean[i]
        groove = math.exp(-((t2 - side) / 0.10) ** 2) * max(0.0, 0.26 * math.sin(1.9 * v + 3 * ph[i]))
        d = 0.36 * dep[i] * big * (1 - groove) * (1.06 - 0.14 * v)
        hem = 0.022 * math.sin(ph[i] * 3 + math.pi * t) * (1 - v) ** 3
        return (-3.2 + 6.4 * u + 0.035 * math.sin(2.1 * v + ph[i]) * w, -d, -2.72 + 5.8 * v + hem)
    sheet("c", f, 3000, 220, red, 0.015)
    def sun(to, power, color, soft):
        l = bpy.data.lights.new("s", "SUN"); l.energy, l.color, l.angle = power, color, math.radians(soft)
        o = bpy.data.objects.new("s", l); o.rotation_euler = Vector(to).to_track_quat("-Z", "Y").to_euler(); S.collection.objects.link(o)
    sun((-0.34, 1.0, -0.80), 4.6, (1.0, 0.82, 0.68), 24)                       # from the middle of the ceiling, down and out
    sun((0.95, 0.75, -0.25), 1.5, (1.0, 0.66, 0.50), 30)                       # a little from the other side
    area((0, -4.2, -4.6), (0, 0, -1.8), 9, 70, (1.0, 0.45, 0.24), 0.5)

if LAYER[0] == "n" and LAYER[1:2].isdigit():                                 # a number cut out of a wall of steel, the lamp of the projector behind it, in a little smoke; n5b: the same a second later, the lamp has gone by
    d = LAYER[1]; k = 5 - int(d)
    S.render.resolution_x, S.render.resolution_y = 1240, 540; cam.data.type = "PERSP"; cam.data.sensor_width = 36; cam.location = (0, -20, 0); cam.data.lens = 36 * 20 / 12.4
    S.cycles.volume_bounces = 1; S.cycles.volume_step_rate = 0.5; S.cycles.max_bounces = 5; S.cycles.sample_clamp_indirect = 3
    c = bpy.data.curves.new("num", "FONT"); c.body = d; c.font = bpy.data.fonts.load(os.environ["SHOW_FONT"]); c.size = 6.9; c.extrude = 1.2; c.resolution_u = 24
    o = bpy.data.objects.new("num", c); S.collection.objects.link(o); bpy.context.view_layer.update()
    xs = [v[0] for v in o.bound_box]; ys = [v[1] for v in o.bound_box]
    o.location = (-(min(xs) + max(xs)) / 2, 0, -(min(ys) + max(ys)) / 2); o.rotation_euler = (math.pi / 2, 0, 0)
    def solid(o):
        bpy.ops.object.select_all(action="DESELECT"); bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.convert(target="MESH"); o = bpy.context.object
        bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.remove_doubles(threshold=0.0005); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode="OBJECT"); return o
    tools = [o]
    if d == "4":                                                           # drawn in two strokes, one over the other: cut one after the other
        bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.convert(target="CURVE"); o = bpy.context.object
        o2 = o.copy(); o2.data = o.data.copy(); S.collection.objects.link(o2); o.data.splines.remove(o.data.splines[1]); o2.data.splines.remove(o2.data.splines[0]); tools = [o, o2]
    tools = [solid(x) for x in tools]
    steel = mat("steel", (0.10, 0.085, 0.075), 0.34, 1.0)
    n = steel.node_tree.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = 3; n.inputs["Detail"].default_value = 8
    q = steel.node_tree.nodes.new("ShaderNodeMapRange"); q.inputs["To Min"].default_value = 0.22; q.inputs["To Max"].default_value = 0.5
    steel.node_tree.links.new(n.outputs["Fac"], q.inputs["Value"]); steel.node_tree.links.new(q.outputs["Result"], steel.node_tree.nodes["Principled BSDF"].inputs["Roughness"])
    p_ = box("plate", -14, 14, -0.35, 0.35, -8, 8, steel); 
    for o in tools: m = p_.modifiers.new("cut", "BOOLEAN"); m.object = o; m.operation = "DIFFERENCE"; m.solver = "MANIFOLD"; o.hide_render = True
    # the lamp crosses behind, from one number to the next
    lx, lz = (((-3.0, 1.8), (-1.7, 1.3)), ((2.4, 1.2), (1.1, 1.8)), ((-1.5, -1.8), (0.0, -2.0)), ((1.3, 2.0), (2.5, 1.0)), ((-0.9, 0.3), (0.5, 0.7)))[k][LAYER.endswith("b")]
    l = bpy.data.lights.new("lamp", "SPOT"); l.energy, l.color, l.spot_size, l.spot_blend, l.shadow_soft_size = 52000, (1.0, 0.50, 0.17), math.radians(120), 0.3, 0.035
    o2 = bpy.data.objects.new("lamp", l); o2.location = (lx, 5.6, lz); o2.rotation_euler = Vector((-lx * 0.25, -1, -lz * 0.25)).to_track_quat("-Z", "Y").to_euler(); S.collection.objects.link(o2)
    v = bpy.data.materials.new("smoke"); v.use_nodes = True; t = v.node_tree; t.nodes.remove(t.nodes["Principled BSDF"])
    vs = t.nodes.new("ShaderNodeVolumeScatter"); vs.inputs["Color"].default_value = (1, 0.96, 0.9, 1); vs.inputs["Anisotropy"].default_value = 0.35
    co, nz, mr = t.nodes.new("ShaderNodeTexCoord"), t.nodes.new("ShaderNodeTexNoise"), t.nodes.new("ShaderNodeMapRange")
    nz.inputs["Scale"].default_value = 0.42; nz.inputs["Detail"].default_value = 5; nz.noise_dimensions = "4D"; nz.inputs["W"].default_value = k * 0.7
    mr.inputs["From Min"].default_value, mr.inputs["From Max"].default_value, mr.inputs["To Min"].default_value, mr.inputs["To Max"].default_value = 0.38, 0.66, 0.0015, 0.036
    t.links.new(co.outputs["Object"], nz.inputs["Vector"]); t.links.new(nz.outputs["Fac"], mr.inputs["Value"]); t.links.new(mr.outputs["Result"], vs.inputs["Density"]); t.links.new(vs.outputs[0], t.nodes["Material Output"].inputs["Volume"])
    S.render.film_transparent = False
    # what is seen through it: a sheet of light, brighter near the lamp
    e = glow("sheet", (1.0, 0.70, 0.38), 2.6); t = e.node_tree; co, gr, mp, mr2 = t.nodes.new("ShaderNodeTexCoord"), t.nodes.new("ShaderNodeTexGradient"), t.nodes.new("ShaderNodeMapping"), t.nodes.new("ShaderNodeMapRange")
    gr.gradient_type = "SPHERICAL"; mp.inputs["Location"].default_value = (-lx / 9.0, 0, -lz / 9.0); mp.inputs["Scale"].default_value = (1 / 9.0, 0, 1 / 9.0)
    mr2.inputs["To Min"].default_value, mr2.inputs["To Max"].default_value = 0.55, 3.6
    t.links.new(co.outputs["Object"], mp.inputs["Vector"]); t.links.new(mp.outputs["Vector"], gr.inputs["Vector"]); t.links.new(gr.outputs["Fac"], mr2.inputs["Value"]); t.links.new(mr2.outputs["Result"], t.nodes["Emission"].inputs["Strength"])
    sh = box("sheet", -14, 14, 6.4, 6.5, -8, 8, e); sh.visible_volume_scatter = False; sh.visible_diffuse = False; sh.visible_glossy = False
    box("air", -13, 13, -13, 5, -7.5, 7.5, v)
    area((0, -14, 9), (0, 0, 0), 8, 60, (1.0, 0.45, 0.30), 2)                 # a breath of red on the steel

os.makedirs(OUT, exist_ok=True)
S.render.filepath = f"{OUT}/{LAYER}.png"; bpy.ops.render.render(write_still=True); print("DONE", LAYER)
