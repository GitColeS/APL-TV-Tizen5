"""The picture behind the simple store (Samsung, LG, small screens): one shelf of the same store, seen from in front, its boxes
missing (the app puts the real ones there). 1920 x 1080: a box is 195 points wide, its foot at 700 (js/store3d.js flat()).
    blender -b --factory-startup --disable-autoexec -P tools/store3d/shelf.py -- <out.png> [samples]"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scene import *

args = sys.argv[sys.argv.index("--") + 1:]
s = clean()
C = s.collection
parts = [(front(), 0.0), (middle(), 4.8), (middle(), 7.2), (middle(), 9.6), (back(), 12.0)]
for i, (p, y) in enumerate(parts):
    finish(p, C, y)
    if i == 2:
        for f in p.faces:
            if f["name"] == "La":
                f["z"] = f["z"][:-1]                     # the top row is the app's
    boxes(p, C, y, BUILD + "/covers.jpg", i + 3)
light_street(C)
# a lamp of the shelf itself, from in front: the row must read well on a television across the room
l = bpy.data.lights.new("k", "AREA"); l.color, l.energy, l.shape, l.size, l.size_y = hexa("#fff0dc")[:3], 9, "RECTANGLE", 2.4, 0.5
o = bpy.data.objects.new("k", l); o.location, o.rotation_euler = (-3.0, 7.2 - 0.75, 2.6), (radians(38), 0, 0); C.objects.link(o)
PX = 195 / BOX[0]                          # points a metre, at the boxes
w, h = 1920 / PX, 1080 / PX
foot, yb = GON["z"] + 4 * GON["rh"], 7.2 + 1.2 - GON["half"]
mid = foot + 700 / PX - h / 2
ex, ey, ez = -3.0, yb - 1.9, 1.62
cam = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cam); C.objects.link(co); s.camera = co
co.location, co.rotation_euler = (ex, ey, ez), (pi / 2, 0, 0)
cam.sensor_fit, cam.sensor_width, cam.lens = "HORIZONTAL", 36, 36 * (yb - ey) / w
cam.shift_y = (mid - ez) / w
cam.dof.use_dof, cam.dof.focus_distance, cam.dof.aperture_fstop = True, yb - ey, 0.55
s.render.resolution_x, s.render.resolution_y = 1920, 1080
s.cycles.samples, s.cycles.use_denoising, s.cycles.denoiser = int(args[1]) if len(args) > 1 else 256, True, "OPENIMAGEDENOISE"
s.view_settings.exposure = 1.0
s.render.image_settings.file_format = "PNG"
s.render.filepath = args[0]
bpy.ops.render.render(write_still=True)
print("SHELF", w, h, PX)
