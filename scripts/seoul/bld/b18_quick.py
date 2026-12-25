# Quick massing + procedural facade model of B18 from public/replica/yangjae.buildings.json,
# rendered as a clean input image for Tripo (our own render: no photo pixels).
# blender -b --factory-startup -P b18_quick.py -- <out.png> [az=235] [el=12] [dist=150]
import bpy, bmesh, json, math, sys
from mathutils import Vector

a = sys.argv[sys.argv.index('--') + 1:]
out = a[0]; AZ = float(a[1]) if len(a) > 1 else 235; EL = float(a[2]) if len(a) > 2 else 12; DIST = float(a[3]) if len(a) > 3 else 150
D = json.load(open('C:/VeniceWeb/public/replica/yangjae.buildings.json', encoding='utf8'))
B = next(b for b in D['buildings'] if b['id'] == 'B18')
kx, kz = B['key']
P = lambda p: (p[0] - kx, -(p[1] - kz))          # map (x east, z south) -> Blender (X east, Y north)

for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)

def node_mat(name, kind):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; L = nt.links
    bs = next(n for n in N if n.type == 'BSDF_PRINCIPLED')
    uv = N.new('ShaderNodeUVMap'); sep = N.new('ShaderNodeSeparateXYZ'); L.new(uv.outputs[0], sep.inputs[0])
    def frac(sock, period):
        d = N.new('ShaderNodeMath'); d.operation = 'DIVIDE'; L.new(sock, d.inputs[0]); d.inputs[1].default_value = period
        f = N.new('ShaderNodeMath'); f.operation = 'FRACT'; L.new(d.outputs[0], f.inputs[0]); return f.outputs[0]
    def band(sock, lo, hi):   # 1 inside [lo,hi]
        g = N.new('ShaderNodeMath'); g.operation = 'GREATER_THAN'; L.new(sock, g.inputs[0]); g.inputs[1].default_value = lo
        l = N.new('ShaderNodeMath'); l.operation = 'LESS_THAN'; L.new(sock, l.inputs[0]); l.inputs[1].default_value = hi
        m_ = N.new('ShaderNodeMath'); m_.operation = 'MULTIPLY'; L.new(g.outputs[0], m_.inputs[0]); L.new(l.outputs[0], m_.inputs[1]); return m_.outputs[0]
    def mul(x, y):
        m_ = N.new('ShaderNodeMath'); m_.operation = 'MULTIPLY'; L.new(x, m_.inputs[0]); L.new(y, m_.inputs[1]); return m_.outputs[0]
    def mix(fac, c0, c1):
        mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; L.new(fac, mx.inputs['Factor'])
        if isinstance(c0, tuple): mx.inputs[6].default_value = c0
        else: L.new(c0, mx.inputs[6])
        mx.inputs[7].default_value = c1; return mx.outputs[2]
    def mixf(fac, v0, v1):
        mx = N.new('ShaderNodeMix'); mx.data_type = 'FLOAT'; L.new(fac, mx.inputs['Factor'])
        if isinstance(v0, float): mx.inputs[2].default_value = v0
        else: L.new(v0, mx.inputs[2])
        mx.inputs[3].default_value = v1; return mx.outputs[0]
    if kind == 'tower':     # bay 3.55: wide pale teal 1.6 + narrow dark 0.5, pilaster 0.25; floor 3.3, sill 0.65, win h 1.9
        u = frac(sep.outputs[0], 3.55); v = frac(sep.outputs[1], 3.3)
        vy = band(v, 0.65 / 3.3, 2.55 / 3.3)
        wide = mul(band(u, 0.45 / 3.55, 2.05 / 3.55), vy); nar = mul(band(u, 2.35 / 3.55, 2.85 / 3.55), vy)
        pil = band(u, 3.30 / 3.55, 1.01)
        c = mix(pil, (0.80, 0.81, 0.81, 1), (0.50, 0.53, 0.55, 1))
        c = mix(wide, c, (0.38, 0.56, 0.58, 1)); c = mix(nar, c, (0.10, 0.12, 0.14, 1))
        L.new(c, bs.inputs['Base Color'])
        gl = N.new('ShaderNodeMath'); gl.operation = 'ADD'; L.new(wide, gl.inputs[0]); L.new(nar, gl.inputs[1])
        L.new(mixf(gl.outputs[0], 0.65, 0.08), bs.inputs['Roughness']); L.new(mixf(gl.outputs[0], 0.0, 0.6), bs.inputs['Metallic'])
    elif kind == 'podium':  # dark steel-blue curtain wall, bay 2.0, floor 3.5, spandrel 0.8, shop band
        u = frac(sep.outputs[0], 2.0); v = frac(sep.outputs[1], 3.5)
        mul_ = band(u, 0.96, 1.01); sp = band(v, 0.0, 0.8 / 3.5)
        c = mix(sp, (0.15, 0.25, 0.36, 1), (0.13, 0.18, 0.23, 1)); c = mix(mul_, c, (0.30, 0.33, 0.36, 1))
        L.new(c, bs.inputs['Base Color']); bs.inputs['Roughness'].default_value = 0.12; bs.inputs['Metallic'].default_value = 0.5
    else:
        bs.inputs['Base Color'].default_value = kind; bs.inputs['Roughness'].default_value = 0.7
    return m

M_T = node_mat('tower', 'tower'); M_P = node_mat('podium', 'podium')
M_R = node_mat('roof', (0.55, 0.56, 0.56, 1)); M_C = node_mat('crown', (0.78, 0.79, 0.79, 1))

def prism(ring, z0, z1, mat, roofmat):
    ring = [P(p) for p in ring]
    # make CCW
    if sum(ring[i][0] * ring[i - 1][1] - ring[i - 1][0] * ring[i][1] for i in range(len(ring))) < 0: ring = ring[::-1]
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap')
    s = 0.0
    for i in range(len(ring)):
        p0, p1 = Vector((*ring[i], 0)), Vector((*ring[(i + 1) % len(ring)], 0)); ln = (p1 - p0).length
        vs = [bm.verts.new((p0.x, p0.y, z0)), bm.verts.new((p1.x, p1.y, z0)), bm.verts.new((p1.x, p1.y, z1)), bm.verts.new((p0.x, p0.y, z1))]
        f = bm.faces.new(vs); f.material_index = 0
        for lp, (uu, vv) in zip(f.loops, [(s, z0), (s + ln, z0), (s + ln, z1), (s, z1)]): lp[uvl].uv = (uu, vv)
        s += ln
    top = bm.faces.new([bm.verts.new((x, y, z1)) for x, y in ring]); top.material_index = 1
    me = bpy.data.meshes.new('m'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('mass', me); bpy.context.scene.collection.objects.link(ob)
    me.materials.append(mat); me.materials.append(roofmat)

prism(B['footprint'], 0, 14, M_P, M_R)
for m in B['masses'][1:]:
    prism(m['ring'], m['from'], m['to'], M_T if m['to'] <= 73.5 else M_C, M_R)

sc = bpy.context.scene
for e in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
    try: sc.render.engine = e; break
    except TypeError: pass
sc.render.resolution_x, sc.render.resolution_y = 1024, 1024
sc.render.film_transparent = True
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (0.75, 0.82, 0.92, 1); bg.inputs[1].default_value = 1.0
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
sun.data.energy = 3.0; sun.rotation_euler = (math.radians(45), 0, math.radians(200))
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.lens = 50
az, el = math.radians(AZ), math.radians(EL); tgt = Vector((0, 0, 38))
cam.location = tgt + Vector((DIST * math.cos(el) * math.sin(az), DIST * math.cos(el) * math.cos(az), DIST * math.sin(el)))
cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
print('done', out)
