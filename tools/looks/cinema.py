"""Theme "Grand Cinema": its scenery, modelled and lit in Blender (Cycles), one picture per layer, so the layers can move
over each other in the app (css/look-cinema.css).
    blender -b --factory-startup -P tools/looks/cinema.py -- <layer> <samples> <scale %> <out folder>
Layers: stage (the golden arch, its walls and its stage; the screen itself is a hole), curtain (the left half, closed),
tied (the left half, open and held by its cord), valance, seats, foyer. One unit = 100 pixels of a 1920 x 1080 page.
Everything is modelled here; materials and the chandelier from Poly Haven (CC0)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

GOLD = aged(mat("gold", (0.86, 0.52, 0.17), 0.3, 1.0))
RED = velvet("red", (0.19, 0.004, 0.008), (1.0, 0.16, 0.12))
FRINGE = mat("fringe", (0.70, 0.38, 0.09), 0.5, 0.45, Sheen_Weight=0.15)
BULB = glow("bulb", (1.0, 0.62, 0.26), 26)

# ---------- the opening of the stage, in pixels: 132..1788 across, 64..838 down, round top corners ----------
L_, R_, T_, B_ = X(132), X(1788), Z(64), Z(838)
RAD = 0.95
opening = [(L_, B_)] + arc(L_ + RAD, T_ - RAD, RAD, 180, 90, 18) + arc(R_ - RAD, T_ - RAD, RAD, 90, 0, 18) + [(R_, B_)]
# the path goes up on the left, so "out" (left of the way) is away from the screen

def fringe(points, long=0.34, m=FRINGE, y=-0.0, step=0.028):
    """a bullion fringe: twisted cords hanging from the points [(x, y, z)]"""
    c = bpy.data.curves.new("fr", "CURVE"); c.dimensions = "3D"; c.bevel_depth = 0.0145; c.bevel_resolution = 2
    for (x, yy, z) in points:
        s = c.splines.new("POLY"); s.points.add(4); j = random.uniform(-0.012, 0.012); l = long * random.uniform(0.96, 1.05)
        for q in range(5): s.points[q].co = (x + j * q / 4, yy + 0.012 * math.sin(q * 2.2 + x * 9), z - l * q / 4, 1)
    o = bpy.data.objects.new("fr", c); c.materials.append(m); S.collection.objects.link(o)

def folds(u, z, n, amp, seed=0.0):
    a = 2 * math.pi * n * u
    d = math.sin(a + 0.5 * math.sin(z * 0.55 + seed) + 0.6 * math.sin(u * 11 + seed)) + 0.28 * math.sin(2 * a + 1.3 + z * 0.35) + 0.10 * math.sin(3.7 * a + z * 0.8 + seed)
    d = math.copysign(abs(d / 1.25) ** 0.82, d)
    return amp * d

def curtain_light():
    area((0, -9, -7.5), (0, 0, 0), 14, 900, WARM, 1.5)                        # the footlights
    spot((-3, -13, 10), (-6, 0, -1), 5200, (1.0, 0.80, 0.62), 60, 1.0, 0.8)
    spot((9, -11, 6), (-3, 0, 1), 2600, (1.0, 0.70, 0.48), 60, 1.0, 0.8)

if LAYER == "curtain":                                                       # closed: from the left edge to the middle and a little more
    w, top, bot = 9.9, 5.7, Z(872)
    def f(u, v):
        z = bot + (top - bot) * v; loose = 1 - 0.35 * v
        return (-9.7 + w * u + 0.05 * math.sin(2 * math.pi * 15 * u * 2 + z), folds(u, z, 15, 0.27 * loose + 0.05, 1.0), z + 0.02 * math.sin(2 * math.pi * 15 * u) * (1 - v))
    sheet("c", f, 1500, 160, RED, 0.03)
    def b(u, v):
        x, y, z = f(u, 0.012 + 0.030 * v); return (x, y - 0.035, z)
    sheet("band", b, 1500, 6, FRINGE)
    fringe([(f(i / 420, 0.012)[0], f(i / 420, 0.012)[1] - 0.03, f(0, 0.012)[2]) for i in range(421)], 0.30)
    curtain_light()

if LAYER == "tied":                                                          # open: gathered at the side, held by its cord
    tie, top, bot = Z(640), 5.7, Z(905)
    def edge(z):
        if z >= tie: k = (z - tie) / (top - tie); return 1.02 + 1.55 * (k ** 1.55)
        k = (tie - z) / (tie - bot); return 1.02 + 0.62 * math.sin(k * math.pi * 0.5) ** 0.8
    def f(u, v):
        z = bot + (top - bot) * v; w = edge(z); pinch = 1.0 - 0.72 * math.exp(-((z - tie) / 0.42) ** 2)
        sag = 0.55 * math.exp(-((z - tie - 1.0) / 1.1) ** 2) * u * (1 - u) * 1.2
        zz = z - sag * 0.4
        return (-9.95 + w * u, folds(u, z * 0.8 + u * 1.7, 8, 0.34 * pinch + 0.03, 0.4) - 0.35 * math.sin(math.pi * u) * (0.5 + 0.5 * pinch), zz)
    sheet("c", f, 1100, 420, RED, 0.03)
    def b(u, v):
        x, y, z = f(u, 0.010 + 0.022 * v); return (x, y - 0.035, z)
    sheet("band", b, 1100, 6, FRINGE)
    fringe([(f(i / 90, 0.010)[0], f(i / 90, 0.010)[1] - 0.03, f(i / 90, 0.010)[2]) for i in range(91)], 0.30)
    # the cord: three twisted strands around the gather, and its tassel
    for s in range(3):
        c = bpy.data.curves.new("cord", "CURVE"); c.dimensions = "3D"; c.bevel_depth = 0.055; c.bevel_resolution = 6
        sp = c.splines.new("POLY"); n = 220; sp.points.add(n)
        for i in range(n + 1):
            t = i / n; a = math.pi * (1.0 + t); tw = t * 60 + s * 2 * math.pi / 3
            cx, cy = -9.44 + 0.66 * math.cos(a) * 1.05, -0.35 + 0.72 * math.sin(a); r = 0.055
            sp.points[i].co = (cx + r * math.cos(tw) * math.cos(a), cy + r * math.cos(tw) * math.sin(a), tie + 0.10 - 0.16 * t + r * math.sin(tw), 1)
        o = bpy.data.objects.new("cord", c); c.materials.append(FRINGE); S.collection.objects.link(o)
    tx, ty, tz = -9.02, -1.08, tie - 0.05
    k = ball(1); many("knot", k, [((tx, ty, tz - 0.15), (0, 0, 0), (0.13, 0.13, 0.15)), ((tx, ty, tz - 0.42), (0, 0, 0), (0.17, 0.17, 0.13)), ((tx, ty, tz - 0.30), (0, 0, 0), (0.10, 0.10, 0.12))], GOLD)
    fringe([(tx + 0.155 * math.cos(i * 0.61) * math.sqrt((i % 9 + 1) / 9), ty + 0.155 * math.sin(i * 0.61) * math.sqrt((i % 9 + 1) / 9), tz - 0.48) for i in range(160)], 0.62)
    curtain_light(); spot((6, -9, 2), (-9, 0, 0), 2600, (0.85, 0.88, 1.0), 40, 1.0, 1.2)

if LAYER == "valance":                                                       # the swags at the top, over everything
    n, x0, w = 7, -10.3, 20.6 / 7
    for i in range(n):
        cx0 = x0 + i * w; deep = 1.18 if i % 2 == 0 else 1.02; yy = -0.42 if i % 2 == 0 else -0.20
        def f(u, v, cx0=cx0, deep=deep, yy=yy):
            # v: from the top edge (1) to the lowest fold (0): catenaries deeper and deeper
            s = 1 - v; sag = 4 * u * (1 - u); d = 0.10 + s * deep
            wob = 0.055 * math.sin(s * 2 * math.pi * 5.5) * (0.35 + 0.65 * sag)
            return (cx0 + w * (u * 1.10 - 0.05), yy - 0.16 * sag * (0.4 + s) - wob * 1.5, Z(-14) - d * (0.18 + 0.82 * sag ** 0.72) + wob * 0.25)
        sheet("sw", f, 260, 240, RED, 0.02)
        edge = [f(j / 100, 0.0) for j in range(101)]
        c = bpy.data.curves.new("br", "CURVE"); c.dimensions = "3D"; c.bevel_depth = 0.035; c.bevel_resolution = 5
        sp = c.splines.new("POLY"); sp.points.add(100)
        for j, e in enumerate(edge): sp.points[j].co = (e[0], e[1] - 0.03, e[2], 1)
        o = bpy.data.objects.new("br", c); c.materials.append(FRINGE); S.collection.objects.link(o)
        fringe([(e[0], e[1] - 0.02, e[2]) for e in edge], 0.17)
    # between two swags: a jabot, a gold rosette and its tassel
    for i in range(1, n):
        x = x0 + i * w
        def g(u, v, x=x): s = 1 - v; return (x + (u - 0.5) * (0.56 + 0.14 * s), -0.62 - 0.09 * math.sin(u * 2 * math.pi * 3.0) * (0.4 + s), Z(-14) - 0.05 - s * (0.95 + 0.38 * math.cos((u - 0.5) * math.pi) ** 2))
        sheet("jab", g, 160, 120, RED, 0.02)
        ed = [g(j / 26, 0.0) for j in range(27)]; fringe([(e[0], e[1] - 0.02, e[2]) for e in ed], 0.15)
        k = ball(1); many("ros", k, [((x, -0.86, Z(-14) - 0.20), (0, 0, 0), (0.11, 0.07, 0.11))] + [((x + 0.15 * math.cos(a * math.pi / 4), -0.80, Z(-14) - 0.20 + 0.15 * math.sin(a * math.pi / 4)), (0, 0, 0), (0.075, 0.05, 0.075)) for a in range(8)], GOLD)
    curtain_light(); area((0, -8, 9), (0, 0, 4.6), 14, 420, WARM, 2)

if LAYER == "stage":
    # --- the arch: a deep moulding, stepped, with its rows of beads, eggs and lamps ---
    prof = [(0.00, -0.22), (0.00, 0.05), (0.03, 0.09), (0.07, 0.10), (0.10, 0.07), (0.115, 0.02), (0.13, 0.00), (0.31, 0.00), (0.33, 0.03), (0.345, 0.09)]
    prof += [(0.345 + 0.17 * (1 - math.cos(t * math.pi / 2 / 8)), 0.09 + 0.24 * math.sin(t * math.pi / 2 / 8)) for t in range(1, 9)]
    prof += [(0.55, 0.34), (0.60, 0.34), (0.615, 0.30), (0.64, 0.27), (0.70, 0.27), (0.72, 0.33), (0.76, 0.40), (0.82, 0.42), (0.88, 0.40), (0.91, 0.33), (0.92, 0.24), (0.95, 0.20), (1.02, 0.18), (1.05, 0.0), (1.05, -0.3)]
    sweep("arch", opening, prof, GOLD)
    def off(d): return [(x + (-1 if x < 0 else 1) * 0 , z) for x, z in opening] if not d else [(L_ - d, B_)] + arc(L_ + RAD, T_ - RAD, RAD + d, 180, 90, 40) + arc(R_ - RAD, T_ - RAD, RAD + d, 90, 0, 40) + [(R_ + d, B_)]
    b = ball(1); many("bead", b, [((x, -0.30, z), (0, 0, 0), (0.030, 0.030, 0.030)) for x, z, a in along(off(0.67), 0.078)], GOLD)
    b = ball(1); many("egg", b, [((x, -0.20, z), (0, -a, 0), (0.052, 0.060, 0.085)) for x, z, a in along(off(0.435), 0.150)], GOLD)
    b = ball(1); many("dart", b, [((x, -0.22, z), (0, -a, 0), (0.012, 0.050, 0.080)) for x, z, a in along(off(0.435), 0.150, 0.075)], GOLD)
    # the lamps in their channel
    b = ball(1, 32); lamps = along(off(0.22), 0.300, 0.10)
    many("lamp", b, [((x, -0.085, z), (0, 0, 0), (0.062, 0.062, 0.062)) for x, z, a in lamps], BULB)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=1, depth=1); c = bpy.context.object; bpy.ops.object.shade_smooth()
    many("cup", c, [((x, -0.02, z), (math.pi / 2, 0, 0), (0.078, 0.078, 0.05)) for x, z, a in lamps], GOLD)
    # --- the walls at both sides: damask, a gilt pilaster ---
    wall = tex(mat("wall", (0.2, 0.01, 0.02), 0.7, 0, Sheen_Weight=0.4), "quatrefoil_jacquard_fabric", 0.42, mix=((0.028, 0.003, 0.006), (0.17, 0.018, 0.022), 0.25, 0.75), strength=0.8)
    for s in (-1, 1): box("wall", *sorted((s * (R_ + 1.0), s * 14)), 0.05, 0.3, -7, 7, wall)
    box("wallt", -14, 14, 0.05, 0.3, T_ + 1.0, 8, wall)
    # --- the stage: its edge in gilt wood, its boards going to the back, the footlights ---
    boards = tex(mat("boards", (0.2, 0.1, 0.05), 0.35), "herringbone_parquet", 0.35, color="own", strength=0.5)
    box("floor", -14, 14, -0.9, 0.35, B_ - 0.30, B_ - 0.02, boards)
    lip = [(-14, B_ - 0.02), (14, B_ - 0.02)]
    pr = [(0.0, 0.4), (0.0, 0.95), (-0.03, 1.02), (-0.09, 1.04), (-0.14, 1.00), (-0.16, 0.93), (-0.30, 0.90), (-0.34, 0.95), (-0.40, 0.97), (-0.46, 0.92), (-0.48, 0.84), (-1.9, 0.80), (-1.95, 0.4)]
    sweep("lip", lip, pr, GOLD)
    front = velvet("front", (0.09, 0.002, 0.005), (0.8, 0.12, 0.10))
    box("front", -14, 14, -0.86, -0.7, -9, B_ - 0.52, front)
    b = ball(1); many("lb", b, [((-9.8 + i * 0.105, -1.02, B_ - 0.235), (0, 0, 0), (0.036, 0.036, 0.036)) for i in range(188)], GOLD)
    # shell footlights: a half dome each, its lamp behind
    for i in range(17):
        x = -8.0 + i * 1.0; vs = []
        def shell(u, v, x=x): a = math.pi * u; r = 0.21 * v * (1 + 0.05 * math.cos(u * math.pi * 14)); return (x - r * math.cos(a), -0.80 - 0.10 * math.sin(v * math.pi / 2), B_ - 0.02 + r * math.sin(a) * 1.05)
        sheet("shell", shell, 84, 14, GOLD, 0.02)
        l = bpy.data.lights.new("fl", "POINT"); l.energy, l.color, l.shadow_soft_size = 9, AMBER, 0.05
        o = bpy.data.objects.new("fl", l); o.location = (x, -0.60, B_ + 0.10); S.collection.objects.link(o)
    area((0, -10, 9), (0, 0, 2), 9, 520, WARM, 3); area((0, 1.2, 0.6), (0, -6, -1.5), 14, 60, COOL, 6)
    for s in (-1, 1): spot((s * 5, -9, 8), (s * 9.2, 0, 1), 1500, WARM, 40, 1, 0.5)

if LAYER == "seats":                                                         # two rows of armchairs seen from behind, against the light of the screen
    cloth = velvet("seat", (0.13, 0.003, 0.007), (1.0, 0.20, 0.16)); wood = mat("wood", (0.05, 0.018, 0.008), 0.32, 0, Coat_Weight=0.5)
    for row, (y, z, sc, dx) in enumerate(((-6.0, -4.35, 0.92, 0.0), (-9.0, -4.62, 1.06, 0.62))):
        k = (30 + y) / 30.0
        for i in range(-9, 10):
            x = (i * 1.28 + dx) * sc * k
            def back(u, v, x=x, y=y, z=z, sc=sc, k=k):
                a = u * 2 * math.pi; q = 5.0; cx = math.copysign(abs(math.cos(a)) ** (2 / q), math.cos(a)); cz = math.copysign(abs(math.sin(a)) ** (2 / q), math.sin(a))
                r = 1 - 0.10 * (1 - math.sqrt(max(0, 1 - (1 - v) ** 2))); d = 0.17 * math.sqrt(max(0, 1 - (1 - v) ** 2)) if v < 1 else 0.17
                crown = 0.09 * math.cos(cx * math.pi / 2) if cz > 0 else 0
                return (x + cx * 0.545 * sc * k * r * (0.2 + 0.8 * min(1, v * 1.4)) if False else x + cx * 0.545 * sc * k * (1 - 0.0 * v) * v, y - 0.17 * math.sqrt(max(0, 1 - v ** 8)) * sc, z + (cz * 0.70 * v + crown * v) * sc * k)
            sheet("seat", back, 96, 40, cloth, 0.05)
            b = ball(1, 20); many("num", b, [((x, y - 0.185 * sc, z + 0.42 * sc * k), (0, 0, 0), (0.075 * sc, 0.015, 0.055 * sc))], GOLD)
            for s in (-1, 1): box("arm", x + s * 0.60 * sc * k - 0.055, x + s * 0.60 * sc * k + 0.055, y + 0.0, y + 0.9, z - 1.2, z + 0.02, wood, 0.03)
    area((0, 2, 3.2), (0, -8, -4.6), 17, 3600, (0.86, 0.88, 1.0), 7); area((0, -18, 5), (0, -7, -4), 14, 900, WARM, 3)

if LAYER == "foyer":                                                         # the other pages: the lobby's wall, calm in the middle
    wall = tex(mat("wall", (0.2, 0.01, 0.02), 0.7, 0, Sheen_Weight=0.35), "quatrefoil_jacquard_fabric", 0.34, mix=((0.055, 0.004, 0.009), (0.30, 0.030, 0.036), 0.25, 0.75), strength=0.7)
    box("wall", -14, 14, 0.05, 0.3, -7, 7, wall)
    wood = tex(mat("wood", (0.08, 0.03, 0.015), 0.35, 0, Coat_Weight=0.4), "herringbone_parquet", 0.0, mix=((0.030, 0.009, 0.005), (0.060, 0.020, 0.010), 0.2, 0.8), strength=0.0, rough=False)
    box("dado", -14, 14, -0.02, 0.1, -7, Z(905), wood)
    sweep("rail", [(-14, Z(905)), (14, Z(905))], [(-0.16, 0.02), (-0.16, 0.10), (-0.12, 0.13), (-0.08, 0.12), (-0.05, 0.16), (0.0, 0.20), (0.05, 0.19), (0.07, 0.12), (0.10, 0.09), (0.12, 0.02)], GOLD)
    sweep("top", [(-14, Z(16)), (14, Z(16))], [(-0.30, 0.0), (-0.28, 0.06), (-0.20, 0.08), (-0.16, 0.16), (-0.05, 0.24), (0.05, 0.36), (0.12, 0.42), (0.3, 0.45)], GOLD)
    b = ball(1); many("tb", b, [((-10 + i * 0.12, -0.10, Z(16) - 0.225), (0, 0, 0), (0.036, 0.036, 0.036)) for i in range(168)], GOLD)
    for x in (-7.55, -3.78, 0, 3.78, 7.55):                                   # gilt panels on the damask
        w, z0, z1 = 1.70, Z(845), Z(120); r = 0.24
        pth = arc(x - w, z1, r, 0, -90, 8)[::-1] + arc(x + w, z1, r, 180, 270, 8)[::-1]
        pth = [(x - w, z0 + r)] + [(x - w, z1 - r)] + arc(x - w, z1, r, -90, 0, 8) + arc(x + w, z1, r, 180, 270, 8) + [(x + w, z0 + r)] + arc(x + w, z0, r, 90, 180, 8) + arc(x - w, z0, r, 0, 90, 8)
        sweep("panel", pth, [(-0.05, 0.0), (-0.045, 0.035), (-0.02, 0.05), (0.0, 0.03), (0.02, 0.05), (0.045, 0.035), (0.05, 0.0)], GOLD, True)
        box("pd", x - 1.7, x + 1.7, -0.05, 0.05, Z(1040), Z(950), wood, 0.03)
    for x in (-9.46, 9.46):                                      # sconces: a cup of frosted glass on a gilt bracket
        z = Z(330)
        def cup(u, v, x=x, z=z): a = 2 * math.pi * u; r = 0.10 + 0.20 * v ** 0.6; r *= 1 + 0.035 * math.cos(a * 12) * v; return (x + r * math.cos(a), -0.42 + r * math.sin(a) * 0.9, z + 0.42 * v)
        glass = glow("glass", (1.0, 0.56, 0.22), 2.6); sheet("cup", cup, 144, 30, glass)
        b = ball(1); many("br", b, [((x, -0.12, z - 0.18), (0, 0, 0), (0.14, 0.10, 0.34)), ((x, -0.30, z - 0.06), (0, 0, 0), (0.12, 0.20, 0.06)), ((x, -0.14, z - 0.58), (0, 0, 0), (0.05, 0.05, 0.10))], GOLD)
        l = bpy.data.lights.new("sc", "POINT"); l.energy, l.color, l.shadow_soft_size = 330, (1.0, 0.55, 0.25), 0.12
        o = bpy.data.objects.new("sc", l); o.location = (x, -0.45, z + 0.62); S.collection.objects.link(o)
    area((0, -13, 5), (0, 0, 0), 15, 900, (1.0, 0.70, 0.46), 6)

# ---------- the pieces of the interface: seen straight from the front, one unit = 100 pixels, 3 pictures' pixels for one of the page ----------
if LAYER in ("frame", "frame-a", "frame-b"):                                # a card's frame, cut in nine by the page: 48 + 52 + 48; a and b: one lamp out of two lit
    flat(148, 148); W = 0.74 - 0.30                                          # the hole: 88 x 88 pixels, the frame 24 wide, 6 left around for its glow
    path = rounded(W, W, 0.10)
    sweep("fr", path, [(-0.012, -0.05), (-0.012, 0.035), (0.0, 0.05), (0.016, 0.05), (0.026, 0.03), (0.034, 0.008), (0.040, 0.0), (0.142, 0.0), (0.150, 0.012), (0.158, 0.05), (0.176, 0.078), (0.200, 0.085), (0.222, 0.075), (0.236, 0.045), (0.24, -0.02)], GOLD, True)
    out = 0.090; k = W + out; off_, on = mat("glass", (0.42, 0.22, 0.08), 0.12, 0, Coat_Weight=1.0), glow("on", (1.0, 0.70, 0.34), 14)
    pts = []                                                                 # the lamps, 26 apart: two between the corners' cuts (at -26 and 26), one in each corner
    for i, t in enumerate((-0.39, -0.13, 0.13, 0.39)): pts += [(t, k, i), (k, -t, i), (-t, -k, i), (-k, t, i)]
    for x, z, i in pts:
        lit = LAYER != "frame" and (i % 2 == (0 if LAYER == "frame-a" else 1))
        b = ball(1, 32); many("l", b, [((x, -0.032, z), (0, 0, 0), (0.034, 0.030, 0.034))], on if lit else off_)
        bpy.ops.mesh.primitive_torus_add(major_radius=0.041, minor_radius=0.008, rotation=(math.pi / 2, 0, 0), location=(x, -0.006, z)); bpy.ops.object.shade_smooth(); bpy.context.object.data.materials.append(GOLD)
    piece_light()

if LAYER in ("marquee", "marquee-lit"):                                     # the sign over the door, the tabs on it: 70 + 60 + 70 wide, 104 high
    flat(200, 104); path = rounded(0.94, 0.46, 0.20)
    lit = LAYER == "marquee-lit"
    sweep("fr", rounded(0.80, 0.32, 0.12), [(-0.010, -0.02), (-0.010, 0.05), (0.004, 0.065), (0.018, 0.05), (0.028, 0.01), (0.10, 0.01), (0.108, 0.05), (0.125, 0.085), (0.142, 0.085), (0.152, 0.04), (0.155, -0.05)], GOLD, True)
    face = glow("face", (1.0, 0.74, 0.40), 1.25) if lit else mat("face", (0.62, 0.52, 0.38), 0.5)
    box("face", -0.80, 0.80, 0.02, 0.05, -0.32, 0.32, face)
    rail = mat("rail", (0.12, 0.09, 0.06), 0.35, 0.6)
    for z in (-0.215, 0.215): box("rail", -0.82, 0.82, -0.012, 0.02, z - 0.010, z + 0.010, rail, 0.003)
    on = glow("on", (1.0, 0.68, 0.32), 16) if lit else mat("glass", (0.42, 0.22, 0.08), 0.12, 0, Coat_Weight=1.0)
    for i in range(-3, 4):
        for z in (-0.384, 0.384): b = ball(1, 24); many("l", b, [((i * 0.20 + 0.10 if False else i * 0.20, -0.03, z), (0, 0, 0), (0.027, 0.025, 0.027))], on)
    for z in (-0.13, 0.13):
        for x in (-0.864, 0.864): b = ball(1, 24); many("l", b, [((x, -0.03, z), (0, 0, 0), (0.027, 0.025, 0.027))], on)
    piece_light()

if LAYER in ("ticket", "ticket-gold"):                                      # a button: a ticket in thick paper, its notches, its printed line; 60 + 40 + 60 wide, 84 high
    flat(160, 84); w, h, r = 0.76, 0.38, 0.13
    pth = arc(-w, h, r, -90, 0, 12)[::-1][::-1]
    def side(): return arc(-w, h, r, 270, 360, 12) + arc(w, h, r, 180, 270, 12) + arc(w, -h, r, 90, 180, 12) + arc(-w, -h, r, 0, 90, 12)
    pts = side()
    paper = mat("foil", (0.98, 0.66, 0.24), 0.42, 0.35, Coat_Weight=0.5, Coat_Roughness=0.25) if LAYER == "ticket-gold" else mat("paper", (0.16, 0.012, 0.016), 0.75, 0, Sheen_Weight=0.25)
    if True:
        t, L, b_ = paper.node_tree.nodes, paper.node_tree.links, paper.node_tree.nodes["Principled BSDF"]
        n = t.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = 90; n.inputs["Detail"].default_value = 5; bp = t.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.35; bp.inputs["Distance"].default_value = 0.004
        L.new(n.outputs["Fac"], bp.inputs["Height"]); L.new(bp.outputs["Normal"], b_.inputs["Normal"])
    me = bpy.data.meshes.new("tk"); me.from_pydata([(x, 0, z) for x, z in pts], [], [tuple(range(len(pts)))]); o = bpy.data.objects.new("tk", me); S.collection.objects.link(o); me.materials.append(paper)
    q = o.modifiers.new("s", "SOLIDIFY"); q.thickness = 0.03; q.offset = 0; e = o.modifiers.new("b", "BEVEL"); e.width = 0.008; e.segments = 3
    ink = mat("ink", (0.98, 0.70, 0.30), 0.3, 1.0) if LAYER == "ticket" else mat("ink", (0.30, 0.13, 0.03), 0.45, 0.6)
    inner = arc(-w, h, r + 0.055, 270, 360, 12) + arc(w, h, r + 0.055, 180, 270, 12) + arc(w, -h, r + 0.055, 90, 180, 12) + arc(-w, -h, r + 0.055, 0, 90, 12)
    d = 0.055; inner = [(max(-w + d, min(w - d, x)), max(-h + d, min(h - d, z))) for x, z in inner]
    c = bpy.data.curves.new("ln", "CURVE"); c.dimensions = "3D"; c.bevel_depth = 0.0075; sp = c.splines.new("POLY"); sp.points.add(len(inner) - 1); sp.use_cyclic_u = True
    for i, (x, z) in enumerate(inner): sp.points[i].co = (x, -0.017, z, 1)
    o = bpy.data.objects.new("ln", c); c.materials.append(ink); S.collection.objects.link(o)
    piece_light()

if LAYER == "plate":                                                         # a small enamelled plate for the filters: 40 + 20 + 40 wide, 60 high
    flat(100, 60); path = rounded(0.44, 0.24, 0.20)
    sweep("fr", path, [(-0.03, -0.02), (-0.03, 0.0), (-0.012, 0.03), (0.008, 0.04), (0.024, 0.03), (0.034, 0.0), (0.034, -0.03)], GOLD, True)
    en = mat("enamel", (0.045, 0.004, 0.007), 0.12, 0, Coat_Weight=1.0); me = bpy.data.meshes.new("e"); me.from_pydata([(x, 0.0, z) for x, z in path], [], [tuple(range(len(path)))[::-1]]); o = bpy.data.objects.new("e", me); S.collection.objects.link(o); me.materials.append(en)
    piece_light()

os.makedirs(OUT, exist_ok=True)
S.render.filepath = f"{OUT}/{LAYER}.png"; bpy.ops.render.render(write_still=True); print("DONE", LAYER)
