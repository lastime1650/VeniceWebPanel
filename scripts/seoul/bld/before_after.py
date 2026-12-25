"""Same-camera Workbench views of an old and a new glb (proof that a shared builder fix changed only the closed gaps).
  blender -b --factory-startup -P scripts/seoul/bld/before_after.py -- <spec.json> <before.glb> <after.glb> <out_dir>
Cameras: 2 faces that carry a recessed shopfront or an opening, 6 m out at eye 1.6, looking 40° along the face (recess ends in view)."""
import bpy, sys, json, math, os
a = sys.argv[sys.argv.index('--') + 1:]; spec = json.load(open(a[0], encoding='utf8')); out = a[3]; os.makedirs(out, exist_ok=True)
key = spec['key']; FP = spec['footprint']; n = len(FP); cx = sum(p[0] for p in FP) / n; cz = sum(p[1] for p in FP) / n
picks = []
for v in spec['volumes']:
    ring = v.get('ring', FP)
    for r in v['runs']:
        if any(z['type'] == 'opening' or (z['type'] == 'shopfront' and z.get('depth', 0.3) > 0.05) for z in r['zones']):
            i = r['path'][0]; p, q = ring[i], ring[(i + 1) % len(ring)]
            if math.dist(p, q) > 4: picks.append((p, q, r['face']))
picks = picks[:2]
def setup():
    sc = bpy.context.scene
    try: sc.render.engine = 'BLENDER_WORKBENCH'
    except TypeError: pass
    sh = sc.display.shading; sh.light = 'STUDIO'; sh.color_type = 'MATERIAL'; sh.show_cavity = True; sh.show_object_outline = True
    sc.render.resolution_x, sc.render.resolution_y = 960, 540
    return sc
for tag, glb in (('before', a[1]), ('after', a[2])):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = setup()
    bpy.ops.import_scene.gltf(filepath=glb)
    for k, (p, q, fid) in enumerate(picks):
        L = math.dist(p, q); t = ((q[0] - p[0]) / L, (q[1] - p[1]) / L); nn = (t[1], -t[0]); m = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        if (m[0] - cx) * nn[0] + (m[1] - cz) * nn[1] < 0: nn = (-nn[0], -nn[1])
        e = (m[0] + nn[0] * 6, m[1] + nn[1] * 6)
        yaw = math.radians(40); d = (-nn[0] * math.cos(yaw) + t[0] * math.sin(yaw), -nn[1] * math.cos(yaw) + t[1] * math.sin(yaw))
        hd = math.atan2(d[0], -d[1])          # bearing (x east, z south): north = −z
        cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
        cam.data.sensor_fit = 'VERTICAL'; cam.data.angle = math.radians(70)
        cam.location = (e[0] - key[0], -(e[1] - key[1]), 1.6); cam.rotation_euler = (math.radians(95), 0, -hd)
        sc.render.filepath = os.path.join(out, f'{tag}{k}.png').replace('\\', '/'); bpy.ops.render.render(write_still=True)
        print('BA', tag, k, fid)
