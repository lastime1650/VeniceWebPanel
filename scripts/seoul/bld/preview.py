"""Workbench preview of an exported glb with BACKFACE CULLING on (three.js draws single-sided: a wrong winding shows as a hole).
  blender -b --factory-startup -P scripts/seoul/bld/preview.py -- <glb> <out.png> [az=225] [el=20] [dist=90] [tx ty tz]
Camera orbits the model origin (building key) at azimuth az (map bearing, deg from north), elevation el; looks at (tx,ty,tz) Blender coords."""
import bpy, sys, math
argv = sys.argv[sys.argv.index('--') + 1:]
glb, out = argv[0], argv[1]
CAM = argv[2] == 'cam' if len(argv) > 2 else False   # cam X Y Z heading pitch vfov  (Blender frame: X east, Y north, Z up; heading from north)
az = float(argv[2]) if len(argv) > 2 and not CAM else 225; el = float(argv[3]) if len(argv) > 3 and not CAM else 20; dist = float(argv[4]) if len(argv) > 4 and not CAM else 90
tgt = tuple(float(v) for v in argv[5:8]) if len(argv) >= 8 and not CAM else (0, 0, 10)
for ob in list(bpy.data.objects): bpy.data.objects.remove(ob, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=glb)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'
sh = sc.display.shading
sh.light = 'STUDIO'; sh.color_type = 'VERTEX'; sh.show_backface_culling = True; sh.show_cavity = True; sh.show_shadows = True
sc.render.resolution_x, sc.render.resolution_y = 1400, 860
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.lens = 24
a, e = math.radians(az), math.radians(el)
# map bearing az: north = +Y (Blender), east = +X
cam.location = (tgt[0] + dist * math.cos(e) * math.sin(a), tgt[1] + dist * math.cos(e) * math.cos(a), tgt[2] + dist * math.sin(e))
d = (tgt[0] - cam.location[0], tgt[1] - cam.location[1], tgt[2] - cam.location[2])
import mathutils
cam.rotation_euler = mathutils.Vector(d).to_track_quat('-Z', 'Y').to_euler()
if CAM:
    X, Y, Z, hd, pt, vf = (float(v) for v in argv[3:9])
    cam.location = (X, Y, Z)
    cam.data.sensor_fit = 'VERTICAL'; cam.data.angle_y = math.radians(vf)
    cam.rotation_euler = (math.radians(90 + pt), 0, math.radians(-hd))
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
print('PREVIEW', out)
