"""Geometry QA inside the build's Blender process (pipeline v2 step [3]); no maplab, no lock.
Called from build.py --qa after LOD0 is exported (objects still in the scene). Writes <out>/<id>.qa.json; exit code 3 on failure.
Checks
  - see-through: rays from 2/5/15 m outside every footprint face (u × 30, yaw × 10, at 1.6 m and mid-1F) towards the face.
    A ray that enters the footprint prism below the roof and leaves it again without hitting an opaque surface (anything
    but glass / shopglass / sign art) is a leak → face, u, v reported.  (interior quads count as opaque: they are the room.)
  - mesh: zero-area faces, coplanar overlapping faces from different slots (z-fighting, plane within 2 mm), outer wall faces
    on the footprint line whose normal points inward.
  - dimensions: top vs the spec's reference height (heightRef, else highest volume top + parapet) ±0.3 m; footprint area vs areaRef ±2 %.
  - budget: tris, draws (objects), materials, textures for LOD0 (LOD1 from stats).
Preview (--preview): Workbench renders from 2 capture cameras → <out>/<id>.prev<k>.png + .json (photo path); compose with preview_compose.py."""
import bpy, bmesh, math, json, os, glob
from mathutils import Vector
from mathutils.bvhtree import BVHTree

SEE_THROUGH = ('glass', 'shopglass', 'sign:', 'light')

def _slot(o): return o.name.split('|', 1)[1] if '|' in o.name else o.name

def _bvh(objs):
    verts, polys = [], []
    for o in objs:
        if _slot(o).startswith(SEE_THROUGH) or o.type != 'MESH': continue
        m = o.matrix_world; b = len(verts)
        verts += [m @ v.co for v in o.data.vertices]; polys += [[b + i for i in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(verts, polys, epsilon=1e-5)

def _prism_hits(ring, ox, oy, dx, dy):
    """t values where the 2D ray (o + t d) crosses the ring's edges (Blender XY)."""
    ts = []
    n = len(ring)
    for i in range(n):
        ax, ay = ring[i]; bx, by = ring[(i + 1) % n]; ex, ey = bx - ax, by - ay
        den = dx * ey - dy * ex
        if abs(den) < 1e-9: continue
        t = ((ax - ox) * ey - (ay - oy) * ex) / den; s = ((ax - ox) * dy - (ay - oy) * dx) / den
        if t > 1e-6 and 0 <= s <= 1: ts.append(t)
    return sorted(ts)

def run(spec, objs, out_dir):
    key, base = spec['key'], spec.get('base', 0.0)
    B = lambda x, z: (x - key[0], -(z - key[1]))
    ring = [B(*p) for p in spec['footprint']]
    vols = spec['volumes']
    top_ref = spec.get('heightRef') or max(v['to'] + (v.get('parapet') or {}).get('h', 0) for v in vols)
    fl1 = spec.get('levels', {}).get('2F', 4.0)
    tree = _bvh(objs)
    rep = {'id': spec['id'], 'leaks': [], 'mesh': {}, 'dims': {}, 'budget': {}, 'ok': True}
    # ── see-through
    n = len(ring); sa = sum(ring[i][0] * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * ring[i][1] for i in range(n))
    leaks = []
    for i in range(n):
        a, b = Vector(ring[i]), Vector(ring[(i + 1) % n]); L = (b - a).length
        if L < 1.5: continue
        t = (b - a) / L; nrm = Vector((t.y, -t.x)) if sa > 0 else Vector((-t.y, t.x))      # outward
        for dist in (2, 5, 15):
            for k in range(30):
                u = (k + 0.5) / 30 * L; p = a + t * u + nrm * dist
                for h in (1.6, fl1 / 2):
                    for j in range(10):
                        yaw = math.radians(-50 + 100 * j / 9); d2 = (-nrm) * math.cos(yaw) + t * math.sin(yaw)
                        ts = _prism_hits(ring, p.x, p.y, d2.x, d2.y)
                        if len(ts) < 2: continue
                        t_in, t_out = ts[0], ts[-1]
                        o = Vector((p.x, p.y, h)); d3 = Vector((d2.x, d2.y, 0.0)).normalized()
                        hit = tree.ray_cast(o, d3, t_out + 0.5)
                        if hit[0] is None or hit[3] > t_out - 0.05:
                            e = Vector((p.x + d2.x * t_in, p.y + d2.y * t_in))
                            # face of entry and u along it
                            best = None
                            for q in range(n):
                                qa, qb = Vector(ring[q]), Vector(ring[(q + 1) % n]); ll = (qb - qa).length
                                if ll < 1e-6: continue
                                tt = max(0, min(1, (e - qa).dot(qb - qa) / ll ** 2)); dd = (qa + (qb - qa) * tt - e).length
                                if best is None or dd < best[0]: best = (dd, q, tt * ll)
                            leaks.append({'face': best[1], 'u': round(best[2], 2), 'v': round(h, 2), 'from': f'face{i} {dist}m', 'exit_t': round(t_out, 1)})
    # cluster leaks by face and 1 m of u
    cl = {}
    for lk in leaks: cl.setdefault((lk['face'], round(lk['u'])), []).append(lk)
    allk = [{'face': f, 'u': u, 'rays': len(v), 'v': sorted({x['v'] for x in v}), 'seen_from': sorted({x['from'] for x in v})[:4]} for (f, u), v in sorted(cl.items())]
    def near_corner(l):          # within 0.6 m of a footprint vertex: slivers along the corner line where two faces' zones meet
        f = l['face']; Lf = (Vector(ring[(f + 1) % n]) - Vector(ring[f])).length
        return l['u'] < 0.6 or l['u'] > Lf - 0.6 or abs(l['u'] - Lf) < 1.0
    rep['leaks'] = [l for l in allk if l['rays'] >= (20 if near_corner(l) else 6)]
    rep['leakWarnings'] = [l for l in allk if l not in rep['leaks']]   # few rays or corner slivers at grazing angles
    # open-air yard inside the reference footprint (evidence.qaOpenFaces = {"faces": [..], "why": "..."}): see-through there is real, not a hole
    qo = (spec.get('evidence') or {}).get('qaOpenFaces') or {}
    if qo.get('faces'):
        rep['openYard'] = [dict(l, why=qo.get('why', '')) for l in rep['leaks'] if l['face'] in qo['faces']]
        rep['leaks'] = [l for l in rep['leaks'] if l['face'] not in qo['faces']]
    if rep['leaks']: rep['ok'] = False
    # ── ground-floor entrances (orchestrator 2026-12-12, B233): a ray into the middle of every 1F opening / shopfront door must stop on
    #    something opaque within its depth + room (dark lobby, interior, deck); otherwise the doorway reads as a hole (sky / empty white)
    verts2, polys2, pslot = [], [], []
    for o in objs:
        if o.type != 'MESH' or _slot(o).startswith(SEE_THROUGH): continue
        m = o.matrix_world; b0 = len(verts2)
        verts2 += [m @ v.co for v in o.data.vertices]
        for p in o.data.polygons: polys2.append([b0 + i for i in p.vertices]); pslot.append(_slot(o))
    tree2 = BVHTree.FromPolygons(verts2, polys2, epsilon=1e-5) if polys2 else None
    holes_ = []; checked = 0
    for v in vols:
        R_ = [B(*p) for p in v['ring']]; nR = len(R_)
        sv = sum(R_[i][0] * R_[(i + 1) % nR][1] - R_[(i + 1) % nR][0] * R_[i][1] for i in range(nR))
        for run in v.get('runs', []):
            i0, i1 = run['path']; idx = [i0]
            while idx[-1] != i1: idx.append((idx[-1] + 1) % nR)
            segs_ = []; acc_u = 0.0
            for a_i, b_i in zip(idx, idx[1:]):
                A_, B_ = Vector(R_[a_i]), Vector(R_[b_i]); L_ = (B_ - A_).length
                if L_ > 1e-6: segs_.append((acc_u, A_, B_, L_)); acc_u += L_
            for z in run.get('zones', []):
                if z.get('type') not in ('opening', 'shopfront') or (z.get('y') or [0])[0] > 0.3 or tree2 is None: continue
                uc = sum(z.get('u', [0, acc_u])) / 2; seg = next((s for s in segs_ if s[0] <= uc <= s[0] + s[3]), None)
                if not seg: continue
                u0_, A_, B_, L_ = seg; tdir = (B_ - A_) / L_; nrm_ = Vector((tdir.y, -tdir.x)) if sv > 0 else Vector((-tdir.y, tdir.x))
                h_ = 1.2; P0 = A_ + tdir * (uc - u0_) + nrm_ * 2.0
                o3 = Vector((P0.x, P0.y, h_)); d3 = Vector((-nrm_.x, -nrm_.y, 0.0))
                lim = 2.0 + z.get('depth', 0.3) + z.get('roomDepth', 8.0) + 0.6
                hit = tree2.ray_cast(o3, d3, lim); checked += 1
                if hit[0] is None or pslot[hit[2]].startswith('light'):
                    holes_.append({'face': run['face'], 'zone': z.get('id', z['type']), 'u': round(uc, 2), 'hit': None if hit[0] is None else pslot[hit[2]]})
    rep['doorways'] = {'checked': checked, 'holes': holes_}
    if holes_: rep['ok'] = False
    # ── sign heights (2026-12-12 audit): a sign with a measured band [bottom, top] must have its bottom within 0.15 m of it
    sb = []
    for sg in spec.get('artSigns', []):
        if not sg.get('band'): continue
        bot = sg['y0'] if sg.get('y0') is not None else sg['y'] - sg['h'] / 2
        if abs(bot - sg['band'][0]) > 0.15: sb.append({'id': sg['id'], 'bottom': round(bot, 2), 'band': sg['band']})
    rep['signBands'] = {'checked': sum(1 for sg in spec.get('artSigns', []) if sg.get('band')), 'off': sb}
    if sb: rep['ok'] = False
    # ── mesh checks
    zero = 0; planes = {}; flipped = 0; walls = 0; flip_ex = []; cand = []; outw = []
    for o in objs:
        if o.type != 'MESH': continue
        sl = _slot(o); m = o.matrix_world
        for p in o.data.polygons:
            if p.area < 1e-6: zero += 1; continue
            nw = (m.to_3x3() @ p.normal).normalized(); c = m @ p.center
            if sl.startswith(SEE_THROUGH): continue
            if abs(nw.z) > 0.9 and c.z < 0.02: continue          # ground-level horizontals are under the pavement
            k = (round(nw.x, 2), round(nw.y, 2), round(nw.z, 2), round(nw.dot(c) / 0.002))
            vs = [m @ o.data.vertices[v].co for v in p.vertices]
            planes.setdefault(k, []).append((sl, [min(v[q] for v in vs) for q in range(3)], [max(v[q] for v in vs) for q in range(3)], p.area))
            if abs(nw.z) < 0.2:      # vertical: on the footprint line? outward?
                for q in range(n):
                    qa, qb = Vector(ring[q]), Vector(ring[(q + 1) % n]); ll = (qb - qa).length
                    if ll < 1: continue
                    c2 = Vector((c.x, c.y)); tt = (c2 - qa).dot(qb - qa) / ll ** 2
                    if 0.0 < tt < 1.0 and (qa + (qb - qa) * tt - c2).length < 0.02:
                        tq = (qb - qa) / ll; out = Vector((tq.y, -tq.x)) if sa > 0 else Vector((-tq.y, tq.x))
                        walls += 1
                        us = [(Vector(((m @ o.data.vertices[v].co).x, (m @ o.data.vertices[v].co).y)) - qa).dot(tq) for v in p.vertices]
                        zz = [(m @ o.data.vertices[v].co).z for v in p.vertices]
                        rec = (q, min(us), max(us), min(zz), max(zz), sl, round(c.z, 2), p.area)
                        if Vector((nw.x, nw.y)).dot(out) < -0.5 and p.area > 0.5 and 0.6 / ll < tt < 1 - 0.6 / ll: cand.append(rec)   # not at corners
                        elif Vector((nw.x, nw.y)).dot(out) > 0.5: outw.append(rec)
                        break
    for cq in cand:      # inward face on the footprint line: fine when an outward face covers it (recess end wall behind the outer wall)
        pts = [(cq[1] + (cq[2] - cq[1]) * (i + 0.5) / 4, cq[3] + (cq[4] - cq[3]) * (j + 0.5) / 4) for i in range(4) for j in range(4)]
        cov = all(any(w[0] == cq[0] and w[1] - 0.02 <= pu <= w[2] + 0.02 and w[3] - 0.02 <= pz <= w[4] + 0.02 for w in outw) for pu, pz in pts)
        if not cov:
            flipped += 1
            if len(flip_ex) < 6: flip_ex.append({'slot': cq[5], 'face': cq[0], 'u': round((cq[1] + cq[2]) / 2, 2), 'v': cq[6], 'area': round(cq[7], 2)})
    zf = 0; zf_ex = []
    for k, fs in planes.items():
        if len(fs) < 2: continue
        for i1 in range(len(fs)):
            for i2 in range(i1 + 1, min(len(fs), i1 + 60)):
                s1, a1, b1, _ = fs[i1]; s2, a2, b2, _ = fs[i2]
                if s1 == s2: continue
                ov = [min(b1[q], b2[q]) - max(a1[q], a2[q]) for q in range(3)]
                if sum(1 for x in ov if x > 0.02) >= 2 and all(x > -0.001 for x in ov):
                    zf += 1
                    if len(zf_ex) < 6: zf_ex.append({'slots': [s1, s2], 'at': [round(x, 2) for x in a1]})
    rep['mesh'] = {'zeroArea': zero, 'zfight': zf, 'zfightExamples': zf_ex, 'outerWalls': walls, 'flipped': flipped, 'flippedExamples': flip_ex}
    if flipped > 0: rep['ok'] = False
    # ── dimensions
    top = max((o.matrix_world @ v.co).z for o in objs if o.type == 'MESH' and not _slot(o).startswith('sign') for v in o.data.vertices)
    area = abs(sa) / 2
    rep['dims'] = {'top': round(top, 2), 'topRef': round(top_ref, 2), 'area': round(area, 1), 'areaRef': spec.get('areaRef')}
    if abs(top - top_ref) > 0.3 and not spec.get('topExtra'): rep['dims']['topNote'] = 'top differs from ref (rooftop items allowed: set topExtra)'
    if spec.get('areaRef') and abs(area / spec['areaRef'] - 1) > 0.02: rep['dims']['areaFail'] = True; rep['ok'] = False
    # ── budget
    rep['budget'] = {'tris': sum(len(o.data.polygons) for o in objs if o.type == 'MESH'), 'draws': len(objs),
                     'materials': len({m.name for o in objs for m in o.data.materials if m}), 'textures': len([i for i in bpy.data.images if i.source == 'FILE'])}
    json.dump(rep, open(os.path.join(out_dir, f"{spec['id']}.qa.json"), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    print('QA', json.dumps({'ok': rep['ok'], 'leaks': [(l['face'], l['u'], l['rays']) for l in rep['leaks']], 'leakWarn': len(rep['leakWarnings']), 'mesh': {k: v for k, v in rep['mesh'].items() if k not in ('zfightExamples',)}, 'dims': rep['dims'], 'budget': rep['budget']}, ensure_ascii=False))
    return rep

# ───────────────────────── preview from capture cameras
def _caps(spec, area='yangjae'):
    R = f'C:/VeniceWeb/refs/roadview/{area}'
    pf = json.load(open(f'{R}/posefix.json', encoding='utf8')) if os.path.exists(f'{R}/posefix.json') else {}
    out = []
    for f in sorted(glob.glob(f"{R}/signs/{spec['id']}/cap/*.json")):
        j = json.load(open(f, encoding='utf8'))
        if 'lat' not in j or abs(j.get('pitch', 0)) > 25: continue
        x = (j['lon'] - 127.115) * 111320 * math.cos(math.radians(37.5025)); z = -(j['lat'] - 37.5025) * 110574
        fx = pf.get(j['pano'][:6], {}); x += fx.get('dx', 0); z += fx.get('dz', 0)
        out.append({'file': f[:-5] + '.jpg', 'x': x, 'z': z, 'heading': j['heading'], 'pitch': j.get('pitch', 0), 'fov': j.get('fov', 80), 'W': j.get('W', 1400), 'H': j.get('H', 860), 'face': j.get('face')})
    # two shots from different faces, closest to the building first
    kx, kz = spec['key']; out.sort(key=lambda c: math.hypot(c['x'] - kx, c['z'] - kz))
    pick = []
    for c in out:
        if all(c['face'] != p['face'] for p in pick): pick.append(c)
        if len(pick) == 2: break
    return pick

def preview(spec, objs, out_dir, area='yangjae'):
    key = spec['key']; sc = bpy.context.scene
    try: sc.render.engine = 'BLENDER_WORKBENCH'
    except TypeError as e: print('engine', e)
    sh = sc.display.shading; sh.light = 'STUDIO'; sh.color_type = 'MATERIAL'; sh.show_object_outline = True; sh.object_outline_color = (1, 0.1, 0.6)
    sh.show_cavity = True
    for i, c in enumerate(_caps(spec, area)):
        cam = bpy.data.objects.new(f'cam{i}', bpy.data.cameras.new(f'cam{i}')); sc.collection.objects.link(cam); sc.camera = cam
        cam.data.sensor_fit = 'VERTICAL'; cam.data.angle = math.radians(c['fov'])
        cam.location = (c['x'] - key[0], -(c['z'] - key[1]), 2.65)
        cam.rotation_euler = (math.radians(90 + c['pitch']), 0, -math.radians(c['heading']))
        sc.render.resolution_x, sc.render.resolution_y = c['W'] // 2, c['H'] // 2; sc.render.film_transparent = True
        p = os.path.abspath(os.path.join(out_dir, f"{spec['id']}.prev{i}.png")).replace('\\', '/'); sc.render.filepath = p
        sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
        bpy.ops.render.render(write_still=True)
        if not os.path.exists(p):
            bpy.data.images['Render Result'].save_render(filepath=p)
        json.dump(c, open(p[:-4] + '.json', 'w', encoding='utf8'), ensure_ascii=False)
        print('PREVIEW', p, os.path.exists(p))
