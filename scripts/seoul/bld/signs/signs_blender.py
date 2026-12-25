"""Build parody signs from signs/<B>/blender-spec.json in headless Blender (DRAFT, 2026-12-11).
Run (one Blender at a time; batch runs wait for the orchestrator's go after Render V1):
  "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup -P scripts/seoul/bld/signs/signs_blender.py -- \
      refs/roadview/yangjae/signs/B27/blender-spec.json  out.glb  [--only B27-01,B27-03] [--bldspec refs/roadview/yangjae/bld/B27/spec.json] [--embed]

Frame = bldlib.py: Blender X = x − key.x, Y = −(z − key.z), Z = height above the building's ground line → glTF (x−key.x, y, z−key.z).
  key comes from --bldspec (the building model's own key) or from the sign spec. v (sign bottom above the local ground in front of
  the face) is used as Z directly.
Snap (--bldspec): each sign's anchor is moved onto the nearest wall of the building model's footprint whose outward normal is within
  25° of the sign face's, if that wall is within 4 m. The sign spec measures on the OSM/mass faces; the model's own footprint
  wins, so signs sit on the model's wall.
Output objects (one per sign, named by sign id, origin = sign's front-left-bottom on the wall, +X along the face, +Z up, −Y… see code):
  slots  signart:<id>   face with UV 0..1 over the art (embedded image only with --embed, for previews)
         frame:<hex>    returns / edges (bldlib family: COLOR_0 tint)
         dark:<hex>     back plate / bracket
  channel: letters extruded from the art alpha (1 cm cells, merged and dissolved), standoff 3 cm.
  projecting: double-sided board perpendicular to the wall + bracket bar.
"""
import bpy, bmesh, math, json, os, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
pos = [a for a in argv if not a.startswith('--')]
opt = {a.split('=')[0][2:]: (a.split('=', 1)[1] if '=' in a else True) for a in argv if a.startswith('--')}
for i, a in enumerate(argv):   # '--only X' / '--bldspec X' forms
    if a in ('--only', '--bldspec') and i + 1 < len(argv): opt[a[2:]] = argv[i + 1]
SPEC, OUT = pos[0], pos[1]
spec = json.load(open(SPEC, encoding='utf8'))
ROOT = os.path.dirname(os.path.abspath(SPEC))
ONLY = set(str(opt['only']).split(',')) if opt.get('only') else None
bld = json.load(open(opt['bldspec'], encoding='utf8')) if opt.get('bldspec') else None
KEY = (bld or spec)['key']


def hexrgb(h):
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def model_walls():
    """outward-facing edges of the model footprint (map frame) for snapping"""
    if not bld or not bld.get('footprint'): return []
    P = bld['footprint']; n = len(P)
    area = sum(P[i][0] * P[(i + 1) % n][1] - P[(i + 1) % n][0] * P[i][1] for i in range(n)) / 2
    out = []
    for i in range(n):
        a, b = P[i], P[(i + 1) % n]; L = math.dist(a, b)
        if L < 0.3: continue
        dx, dz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
        nx, nz = (dz, -dx) if area > 0 else (-dz, dx)   # outward for the ring's winding (x east, z south)
        out.append({'a': a, 'L': L, 'dx': dx, 'dz': dz, 'nx': nx, 'nz': nz})
    return out


WALLS = model_walls()


def frame_for(rec):
    """→ origin (map x, z), along (dx, dz), outward (nx, nz) for the sign's left-bottom anchor on the wall"""
    f = spec['faces'][rec['face']]
    a, b = f['a'], f['b']; L = f['L']; dx, dz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
    br = math.radians(f['bearing']); nx, nz = math.sin(br), -math.cos(br)
    x, z = a[0] + dx * rec['u'], a[1] + dz * rec['u']
    snapped = None
    for w in WALLS:
        if nx * w['nx'] + nz * w['nz'] < math.cos(math.radians(25)): continue
        t = (x - w['a'][0]) * w['dx'] + (z - w['a'][1]) * w['dz']
        if t < -0.5 or t > w['L'] + 0.5: continue
        d = (x - w['a'][0]) * w['nx'] + (z - w['a'][1]) * w['nz']
        if abs(d) < 4 and (snapped is None or abs(d) < abs(snapped[0])): snapped = (d, w)
    if snapped:
        d, w = snapped; x, z = x - w['nx'] * d, z - w['nz'] * d; dx, dz, nx, nz = w['dx'], w['dz'], w['nx'], w['nz']
    return (x, z), (dx, dz), (nx, nz), (round(snapped[0], 2) if snapped else None)


def to_b(x, z, h):   # map → Blender
    return Vector((x - KEY[0], -(z - KEY[1]), h))


MATS = {}


def mat(slot, img=None):
    if slot in MATS: return MATS[slot]
    m = bpy.data.materials.new(slot); m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    if img:
        tex = m.node_tree.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images.load(img)
        m.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        m.node_tree.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    elif ':' in slot and slot.split(':')[1].startswith('#'):
        bsdf.inputs['Base Color'].default_value = (*hexrgb(slot.split(':')[1]), 1)
    MATS[slot] = m; return m


class Mesh:
    """one object per sign, faces tagged by slot"""
    def __init__(self, name):
        self.name, self.v, self.f, self.uv, self.slot = name, [], [], [], []
    def quad(self, pts, slot, uvs=((0, 0), (1, 0), (1, 1), (0, 1))):
        n = len(self.v); self.v += list(pts); self.f.append(list(range(n, n + len(pts)))); self.uv.append(list(uvs)[:len(pts)]); self.slot.append(slot)
    def box(self, P, w, h, d, front, side, back, uvs=None):
        """P(u, v, o) → Blender point; box u∈[0,w], v∈[0,h], o∈[0,d] (o outward)"""
        c = lambda u, v, o: P(u, v, o)
        self.quad([c(0, 0, d), c(w, 0, d), c(w, h, d), c(0, h, d)], front, uvs or ((0, 0), (1, 0), (1, 1), (0, 1)))
        if d > 0.001:
            self.quad([c(w, 0, 0), c(0, 0, 0), c(0, h, 0), c(w, h, 0)], back)
            self.quad([c(0, 0, 0), c(w, 0, 0), c(w, 0, d), c(0, 0, d)], side)
            self.quad([c(0, h, d), c(w, h, d), c(w, h, 0), c(0, h, 0)], side)
            self.quad([c(0, 0, 0), c(0, 0, d), c(0, h, d), c(0, h, 0)], side)
            self.quad([c(w, 0, d), c(w, 0, 0), c(w, h, 0), c(w, h, d)], side)
    def build(self):
        me = bpy.data.meshes.new(self.name); me.from_pydata([tuple(v) for v in self.v], [], self.f)
        uvl = me.uv_layers.new(name='UVMap'); k = 0
        for pi, poly in enumerate(me.polygons):
            for li in poly.loop_indices: uvl.data[li].uv = self.uv[pi][li - poly.loop_start]
        slots = sorted(set(self.slot)); emb = opt.get('embed')
        for s in slots: me.materials.append(mat(s, os.path.join(ROOT, 'art', s.split(':', 1)[1] + '.png') if (emb and s.startswith('signart:')) else None))
        for pi, poly in enumerate(me.polygons): poly.material_index = slots.index(self.slot[pi])
        ob = bpy.data.objects.new(self.name, me); bpy.context.collection.objects.link(ob); return ob


def loops_from_mask(on, nu, nv):
    """closed outline loops (cell-corner coords) around opaque cells, each with the cell on its left (CCW outer, CW holes)"""
    nxt = {}
    for j in range(nv):
        for i in range(nu):
            if not on[j][i]: continue
            if j == 0 or not on[j - 1][i]: nxt.setdefault((i, j), []).append((i + 1, j))              # bottom, going +u
            if i == nu - 1 or not on[j][i + 1]: nxt.setdefault((i + 1, j), []).append((i + 1, j + 1))  # right, going +v
            if j == nv - 1 or not on[j + 1][i]: nxt.setdefault((i + 1, j + 1), []).append((i, j + 1))  # top, going −u
            if i == 0 or not on[j][i - 1]: nxt.setdefault((i, j + 1), []).append((i, j))               # left, going −v
    loops = []
    while nxt:
        start = next(iter(nxt)); loop = [start]; cur = start
        while True:
            outs = nxt.get(cur)
            if not outs: break
            n = outs.pop()
            if not outs: del nxt[cur]
            if n == start: break
            loop.append(n); cur = n
        if len(loop) >= 4: loops.append(loop)
    return loops


def rdp(pts, eps):
    if len(pts) < 3: return pts
    a, b = pts[0], pts[-1]; ab = (b[0] - a[0], b[1] - a[1]); L = math.hypot(*ab) or 1e-9
    dmax, k = 0, 0
    for i in range(1, len(pts) - 1):
        d = abs((pts[i][0] - a[0]) * ab[1] - (pts[i][1] - a[1]) * ab[0]) / L
        if d > dmax: dmax, k = d, i
    if dmax <= eps: return [a, b]
    return rdp(pts[:k + 1], eps)[:-1] + rdp(pts[k:], eps)


def simplify_loop(loop, eps):
    """split the closed loop at its two farthest-apart points, RDP each half"""
    i2 = max(range(len(loop)), key=lambda i: (loop[i][0] - loop[0][0]) ** 2 + (loop[i][1] - loop[0][1]) ** 2)
    out = rdp(loop[:i2 + 1], eps)[:-1] + rdp(loop[i2:] + [loop[0]], eps)[:-1]
    return out if len(out) >= 3 else loop


def channel_cells(mesh, P, rec, art):
    """letters: art alpha → cell mask (1 cm) → traced outlines (RDP 4 mm) → 2D filled curve extruded to the letter depth"""
    img = bpy.data.images.load(art); W, H = img.size; px = img.pixels[:]
    cell = 0.01; nu, nv = max(1, round(rec['w'] / cell)), max(1, round(rec['h'] / cell))
    on = [[px[(min(H - 1, int((j + 0.5) / nv * H)) * W + min(W - 1, int((i + 0.5) / nu * W))) * 4 + 3] > 0.5 for i in range(nu)] for j in range(nv)]   # row 0 = bottom
    loops = [simplify_loop(l, 1.0) for l in loops_from_mask(on, nu, nv)]   # 1 cm: removes the cell staircase on diagonals
    cu = bpy.data.curves.new(rec['id'] + '_cu', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    dep, s0 = rec['letters']['extrude'], rec['letters']['standoff']; cu.extrude = dep / 2
    for l in loops:
        sp = cu.splines.new('POLY'); sp.points.add(len(l) - 1)
        for k, (i, j) in enumerate(l): sp.points[k].co = (i * cell, j * cell, 0, 1)
        sp.use_cyclic_u = True
    tmp = bpy.data.objects.new(rec['id'] + '_tmp', cu); bpy.context.collection.objects.link(tmp)
    # local frame: X along the face, Y up, Z out; origin at the letters' mid-depth
    o = P(0, 0, s0 + dep / 2); ex = (P(1, 0, s0 + dep / 2) - o).normalized(); ey = (P(0, 1, s0 + dep / 2) - o).normalized(); ez = ex.cross(ey)
    from mathutils import Matrix
    tmp.matrix_world = Matrix(((ex.x, ey.x, ez.x, o.x), (ex.y, ey.y, ez.y, o.y), (ex.z, ey.z, ez.z, o.z), (0, 0, 0, 1)))
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg)); me.name = rec['id']
    ob = bpy.data.objects.new(rec['id'], me); bpy.context.collection.objects.link(ob); ob.matrix_world = tmp.matrix_world.copy()
    bpy.data.objects.remove(tmp); bpy.data.curves.remove(cu)
    face_m = mat('signart:' + rec['id'], art if opt.get('embed') else None); ret_m = mat('frame:' + rec['letters']['returns'])
    me.materials.clear(); me.materials.append(face_m); me.materials.append(ret_m)
    uvl = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        poly.material_index = 0 if poly.normal.z > 0.9 else 1          # local +Z = out: front faces carry the art
        for li in poly.loop_indices:
            q = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = (q.x / rec['w'], q.y / rec['h'])
    return ob


def build(rec):
    (x, z), (dx, dz), (nx, nz), snap = frame_for(rec)
    def P(u, v, o, along=(dx, dz), out=(nx, nz)):
        return to_b(x + along[0] * u + out[0] * (o + rec.get('out', 0)), z + along[1] * u + out[1] * (o + rec.get('out', 0)), rec['v'] + v)
    art = os.path.join(ROOT, rec['art']['front']); typ = rec['type']; w, h, d = rec['w'], rec['h'], rec['depth']
    ret = 'frame:' + rec['materials']['return'] if rec['materials']['return'].startswith('#') else 'frame:#888888'
    back = 'dark:' + (rec['materials']['back'] if rec['materials']['back'].startswith('#') else '#3a3a3a')
    if typ == 'channel':
        ob = channel_cells(Mesh(rec['id']), P, rec, art)
    else:
        m = Mesh(rec['id'])
        if typ == 'projecting':   # board perpendicular to the wall: its 'u' axis = outward, faces look along ±face direction
            off = rec['bracket']['offset']; T = d
            Pp = lambda u, v, o: P(-o + T / 2, v, off + u)   # u: out from the wall, o: across the board
            m.box(Pp, w, h, T, 'signart:' + rec['id'], ret, 'signart:' + rec['id'])
            m.box(lambda u, v, o: P(-0.02 + o, v, u), off, 0.04, 0.04, back, back, back)   # bracket bar
            m.box(lambda u, v, o: P(-0.02 + o, h - 0.04 + v, u), off, 0.04, 0.04, back, back, back)
        elif typ == 'canopy' and rec.get('tilt'):
            t = math.radians(rec['tilt']); hh, bk = h * math.cos(t), h * math.sin(t)
            m.quad([P(0, 0, d), P(w, 0, d), P(w, hh, d - bk), P(0, hh, d - bk)], 'signart:' + rec['id'])
        elif typ == 'film':
            m.quad([P(0, 0, -0.02), P(w, 0, -0.02), P(w, h, -0.02), P(0, h, -0.02)], 'signart:' + rec['id'])
        else:
            m.box(P, w, h, max(d, 0.005), 'signart:' + rec['id'], ret, back)
        ob = m.build()
    ob['sign'] = json.dumps({'id': rec['id'], 'type': typ, 'lit': rec['emissive']['lit'], 'snap': snap, 'posConf': rec.get('posConf')})
    return ob, snap


bpy.ops.wm.read_factory_settings(use_empty=True)
made = []
for rec in spec['signs']:
    if ONLY and rec['id'] not in ONLY: continue
    ob, snap = build(rec); made.append((rec['id'], rec['type'], len(ob.data.polygons), snap))
for m in made: print('SIGN', *m)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=False, export_apply=True)
print('WROTE', OUT, len(made), 'signs')
