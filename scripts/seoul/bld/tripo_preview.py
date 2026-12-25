# Headless Blender preview of a Tripo GLB: scale to a target height, render 4 views.
# blender -b -P tripo_preview.py -- <in.glb> <out_dir> <height_m>
import bpy, sys, math, os
from mathutils import Vector

a = sys.argv[sys.argv.index('--') + 1:]
src, out, H = a[0], a[1], float(a[2])
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
s = H / (hi.z - lo.z)
root = bpy.data.objects.new('root', None); bpy.context.scene.collection.objects.link(root)
for o in bpy.context.scene.objects:
    if o.parent is None and o is not root: o.parent = root
root.scale = (s, s, s)
root.location = (-(lo.x + hi.x) / 2 * s, -(lo.y + hi.y) / 2 * s, -lo.z * s)
dims = (hi - lo) * s
print('scaled dims m:', [round(v, 1) for v in dims], 'scale', round(s, 2))

sc = bpy.context.scene
try: sc.render.engine = 'BLENDER_EEVEE_NEXT'
except TypeError:
    try: sc.render.engine = 'BLENDER_EEVEE'
    except TypeError: pass
sc.render.resolution_x, sc.render.resolution_y = 1280, 960
sc.view_settings.view_transform = 'AgX' if 'AgX' in [i.identifier for i in sc.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs[0].default_value = (0.62, 0.72, 0.85, 1); bg.inputs[1].default_value = 0.8
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
sun.data.energy = 3.5; sun.rotation_euler = (math.radians(50), 0, math.radians(35))
bpy.ops.mesh.primitive_plane_add(size=600)
g = bpy.context.object; m = bpy.data.materials.new('g'); m.use_nodes = True
next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs[0].default_value = (0.3, 0.3, 0.3, 1)
g.data.materials.append(m)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.lens = 24
R = max(dims) * 1.6
views = {'street_sw': (225, 1.6, R * 0.55), 'far_sw': (225, 25, R), 'far_ne': (45, 25, R), 'top': (0, None, R)}
for name, (az, z, r) in views.items():
    if z is None:
        cam.location = (0, 0, H + r); cam.rotation_euler = (0, 0, 0)
    else:
        th = math.radians(az)
        cam.location = (r * math.sin(th), r * math.cos(th), z)
        d = Vector((0, 0, H * (0.55 if z < 5 else 0.45))) - cam.location
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(out, name + '.png')
    bpy.ops.render.render(write_still=True)
print('done', out)
