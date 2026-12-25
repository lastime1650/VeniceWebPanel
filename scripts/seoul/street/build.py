# Street furniture (vertical street objects) for all of Seoul from data → per-1 km tiles.
#  python -I scripts/seoul/street/build.py [--box x0,z0,x1,z1] [--out DIR]
#  Default out: data/seoul/street-work/out (then publish.py copies atomically into public/seoul-street/).
# Rules (CLAUDE.md, Seoul replica): only what a source records, at its recorded place. Orientation from the
# nearest HD lane link (facing traffic / the road); heights from HD where HD has them, else the standard.
# Every derived (not recorded) attribute is flagged inferred (flag bit 1) and listed in the report.
import sys, os, json, math, pickle, time, argparse, collections, glob, re
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sources import load_all

W = 'C:/VeniceWeb/data/seoul/street-work'
ap = argparse.ArgumentParser(); ap.add_argument('--box'); ap.add_argument('--out', default=W + '/out')
A = ap.parse_args()
BOX = [float(v) for v in A.box.split(',')] if A.box else None
inbox = (lambda x, z: BOX[0] <= x < BOX[2] and BOX[1] <= z < BOX[3]) if BOX else (lambda x, z: -32000 <= x < 12000 and -30000 <= z < 20000)
t0 = time.time()
INF = 1  # flag: an attribute (type, facing, size) is inferred, not recorded

# ── replica core: the 양재 replica (replicaStreet.ts) wins inside its drop radius
REP = []
for f in glob.glob('C:/VeniceWeb/public/replica/*.json'):
    try: d = json.load(open(f, encoding='utf-8'))
    except Exception: continue
    if 'center' in d and 'radius' in d and 'drop' in d:
        KX = 111320 * math.cos(37.5025 * math.pi / 180); KZ = 110574
        REP.append(((d['center']['lon'] - 127.115) * KX, -(d['center']['lat'] - 37.5025) * KZ, d['radius'], d['area']))
# The replica's own street objects (replicaStreet.ts, measured from photos) stop at its radius (2026-12-12 check: 13 of 421 lie
# beyond it). So data furniture is left out inside the radius only, plus within 4 m of any replica object outside it.
REPOBJ = []
for f in glob.glob('C:/VeniceWeb/public/replica/*.json'):
    try: d = json.load(open(f, encoding='utf-8'))
    except Exception: continue
    REPOBJ += [(o['x'], o['z'], o.get('kind')) for o in d.get('objects', []) if 'x' in o and 'z' in o]
# same thing in both: data kind → replica kinds (replicaStreet.ts). Only these are de-duplicated (main 2026-12-12)
SAME = {'sigPole': {'signalMast', 'pole'}, 'arm': {'signalMast'}, 'head': {'signalMast', 'pedSignal'}, 'ped': {'pedSignal', 'signalMast'},
        'acoustic': {'pedSignal', 'signalMast'}, 'signPost': {'regSign', 'pole', 'nameSign'}, 'sign': {'regSign', 'nameSign', 'signalMast'},
        'lamp': {'lamp'}, 'secLamp': {'lamp'}, 'smartPole': {'lamp', 'pole'}, 'hydrant': {'hydrant'}, 'hydrantLid': {'cover'},
        'busShelter': {'busShelter'}, 'busPole': {'busShelter', 'pole'}, 'shade': {'shadeUmbrella', 'shadeShelter'},
        'bikeDock': {'bikeDocks'}, 'elevator': {'liftTower', 'subwayExit'}, 'lift': {'liftTower', 'subwayExit'}, 'fence': {'railing'},
        'cctv': {'pole'}, 'safePlate': {'pole'}}
def in_replica(x, z, kind=None):
    if any(math.hypot(x - a, z - b) < r for a, b, r, _ in REP): return True
    same = SAME.get(kind, set())
    return any(k in same and abs(x - a) < 4 and abs(z - b) < 4 for a, b, k in REPOBJ)

# ── spatial grid over segments
class SegGrid:
    def __init__(self, cell=25.0):
        self.c = cell; self.g = collections.defaultdict(list); self.segs = []
    def add(self, P, tag=None):
        for i in range(len(P) - 1):
            ax, az = float(P[i][0]), float(P[i][1]); bx, bz = float(P[i + 1][0]), float(P[i + 1][1])
            if ax == bx and az == bz: continue
            k = len(self.segs); self.segs.append((ax, az, bx, bz, tag))
            for gx in range(int(math.floor(min(ax, bx) / self.c)), int(math.floor(max(ax, bx) / self.c)) + 1):
                for gz in range(int(math.floor(min(az, bz) / self.c)), int(math.floor(max(az, bz) / self.c)) + 1):
                    self.g[(gx, gz)].append(k)
    def near(self, x, z, R, pred=None):
        """nearest segment within R: (d, cx, cz, dx, dz, tag) or None"""
        best = None; c = self.c
        for gx in range(int(math.floor((x - R) / c)), int(math.floor((x + R) / c)) + 1):
            for gz in range(int(math.floor((z - R) / c)), int(math.floor((z + R) / c)) + 1):
                for k in self.g.get((gx, gz), ()):
                    ax, az, bx, bz, tag = self.segs[k]
                    if pred and not pred(tag): continue
                    vx, vz = bx - ax, bz - az; L2 = vx * vx + vz * vz
                    t = max(0.0, min(1.0, ((x - ax) * vx + (z - az) * vz) / L2)); cx, cz = ax + vx * t, az + vz * t
                    d = math.hypot(x - cx, z - cz)
                    if d < R and (best is None or d < best[0]):
                        L = math.sqrt(L2); best = (d, cx, cz, vx / L, vz / L, tag)
        return best

hd = pickle.load(open(W + '/hd.pkl', 'rb'))
pad = 60
def near_box(x, z): return BOX is None or (BOX[0] - pad <= x < BOX[2] + pad and BOX[1] - pad <= z < BOX[3] + pad)
LINKS = SegGrid(); LINKP = {}
for P, lt, lid in hd['A2']:
    if not any(near_box(p[0], p[1]) for p in P[:: max(1, len(P) // 4)]) and not near_box(P[-1][0], P[-1][1]): continue
    LINKS.add(P, lid); LINKP[lid] = P
KERB = SegGrid(10.0)
for parts in hd['KERB']:
    for P in parts:
        if near_box(P[0][0], P[0][1]) or near_box(P[-1][0], P[-1][1]): KERB.add(P)
print('links', len(LINKS.segs), 'kerb segs', len(KERB.segs), round(time.time() - t0, 1), 's')

def link_dir(lid, x, z):
    """direction of travel of lane link lid at the point nearest (x,z)"""
    P = LINKP.get(lid)
    if P is None or len(P) < 2: return None
    best = None
    for i in range(len(P) - 1):
        ax, az, bx, bz = P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]; vx, vz = bx - ax, bz - az; L2 = vx * vx + vz * vz
        if L2 < 1e-9: continue
        t = max(0.0, min(1.0, ((x - ax) * vx + (z - az) * vz) / L2)); d = math.hypot(x - ax - vx * t, z - az - vz * t)
        if best is None or d < best[0]: L = math.sqrt(L2); best = (d, ax + vx * t, az + vz * t, vx / L, vz / L)
    return best
# yaw convention (three.js, rotation about +y): model front = +z; yaw θ turns +z to (sin θ, cos θ)
def yaw_of(fx, fz): return round(math.degrees(math.atan2(fx, fz)), 1)

def face_road(x, z, R=40):
    """(yaw facing the nearest carriageway, road dir) — front toward the road, flag"""
    n = LINKS.near(x, z, R)
    if not n: return 0.0, None
    d, cx, cz, dx, dz, _ = n
    if d < 0.05: return yaw_of(-dz, dx), (dx, dz)
    return yaw_of(cx - x, cz - z), (dx, dz)

# ── building footprints (NGII 1:5,000 via rapid/ngii tiles) for toilet/sidewalk tests
BLD = {}
def bld_tile(i, j):
    k = (i, j)
    if k not in BLD:
        out = []
        p = f'C:/VeniceWeb/data/seoul/rapid/ngii/{i}_{j}.ndjson'
        if os.path.exists(p):
            for ln in open(p, encoding='utf-8'):
                r = json.loads(ln)
                for ring in r['r']:
                    a = np.array(ring, dtype='float64').reshape(-1, 2); out.append((a[:, 0].min(), a[:, 1].min(), a[:, 0].max(), a[:, 1].max(), a))
        BLD[k] = out
    return BLD[k]
def in_building(x, z, margin=0.0):
    for (x0, z0, x1, z1, a) in bld_tile(int(math.floor(x / 1000)), int(math.floor(z / 1000))):
        if x < x0 - margin or x > x1 + margin or z < z0 - margin or z > z1 + margin: continue
        # point in polygon
        inside = False; n = len(a); j = n - 1
        for i in range(n):
            xi, zi = a[i]; xj, zj = a[j]
            if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi: inside = not inside
            j = i
        if inside: return True
        if margin > 0:
            for i in range(n):
                ax, az = a[i - 1]; bx, bz = a[i]; vx, vz = bx - ax, bz - az; L2 = vx * vx + vz * vz or 1e-9
                t = max(0, min(1, ((x - ax) * vx + (z - az) * vz) / L2))
                if math.hypot(x - ax - vx * t, z - az - vz * t) < margin: return True
    return False
def dist_building(x, z, R=25.0):
    best = R
    for i in range(int(math.floor((x - R) / 1000)), int(math.floor((x + R) / 1000)) + 1):
        for j in range(int(math.floor((z - R) / 1000)), int(math.floor((z + R) / 1000)) + 1):
            for (x0, z0, x1, z1, a) in bld_tile(i, j):
                if x < x0 - R or x > x1 + R or z < z0 - R or z > z1 + R: continue
                for k in range(len(a)):
                    ax, az = a[k - 1]; bx, bz = a[k]; vx, vz = bx - ax, bz - az; L2 = vx * vx + vz * vz or 1e-9
                    t = max(0, min(1, ((x - ax) * vx + (z - az) * vz) / L2))
                    best = min(best, math.hypot(x - ax - vx * t, z - az - vz * t))
    return best

# ── output
KINDS = {}   # kind -> list of rows [x, z, yaw, ...params, flags]
STAT = collections.Counter(); DROP = collections.Counter()
def put(kind, x, z, yaw, *params, flags=0, src=''):
    if not inbox(x, z): return
    if in_replica(x, z, kind): DROP[kind] += 1; return
    KINDS.setdefault(kind, []).append([round(x, 2), round(z, 2), yaw, *params, flags]); STAT[kind] += 1

src = load_all()
print('sources', {k: len(v) for k, v in src.items()}, round(time.time() - t0, 1), 's')

# ═════ 1. traffic signals: HD (C6 type 1 + C1 heads) first, police 부착대 where HD has no post
C6 = {a['ID']: (p, a) for p, a, s in hd['C6']}
heads_of = collections.defaultdict(list)
for p, a, s in hd['C1']:
    pid = a.get('postID') or a.get('PostID') or ''
    heads_of[pid].append((p, a))
signs_of = collections.defaultdict(list); loose_signs = []
for p, a, s in hd['B1']:
    pid = a.get('PostID') or ''
    (signs_of[pid] if pid in C6 else loose_signs).append((p, a))
# HD C1 Type → head model (정밀도로지도 작업규정 신호등 유형; 11 보행등). Unknown → 3h, inferred.
HEAD = {'1': ('h3', 0), '2': ('h4', 0), '3': ('h4', 0), '4': ('h4', 0), '5': ('h2', 0), '6': ('v3', 0), '7': ('v4', 0), '8': ('v2', 0),
        '9': ('h3', INF), '10': ('var', INF), '12': ('h2', INF), '13': ('h2', INF), '14': ('h3', INF), '15': ('h3', INF), '99': ('h3', INF)}
HEADS = ['h3', 'h4', 'h2', 'v3', 'v4', 'v2', 'var', 'aux2', 'aux3', 'ped']
hd_sig_posts = []
PL = []   # HD sign plates; emitted after the police sign numbers are joined (section 1b)
FACE_INF = 2   # flag: face (sign number) not recorded
for pid, (pp, pa) in C6.items():
    x, z, y0 = float(pp[0]), float(pp[2]), float(pp[1])
    hs = heads_of.get(pid, []); ss = signs_of.get(pid, [])
    if pa.get('Type') == '1' or hs:
        hd_sig_posts.append((x, z))
        top = 3.0
        arms = []   # (yaw, len, h)
        for hp, ha in hs:
            hx, hz, hy = float(hp[0]), float(hp[2]), float(hp[1]) - y0
            t = ha.get('Type') or ''
            if t == '11':
                n = LINKS.near(hx, hz, 40); fy = yaw_of(n[1] - hx, n[2] - hz) if n else 0.0
                hy = min(max(hy, 2.2), 3.6)
                put('ped', hx, hz, fy, round(hy, 2), flags=0 if n else INF); top = max(top, hy + 0.6); continue
            ld = link_dir(ha.get('LinkID', ''), hx, hz) or (lambda n: n and (n[0], n[1], n[2], n[3], n[4]))(LINKS.near(hx, hz, 40))
            fy = yaw_of(-ld[3], -ld[4]) if ld else 0.0
            m, fl = HEAD.get(t, ('h3', INF))
            hy = min(max(hy, 4.5), 7.5)
            put('head', hx, hz, fy, round(hy, 2), HEADS.index(m), flags=fl | (0 if ld else INF))
            L = math.hypot(hx - x, hz - z)
            if L > 0.8: arms.append((yaw_of(hx - x, hz - z), L, hy))
            top = max(top, hy + 0.5 if L <= 0.8 else hy)
        # one arm per direction: longest
        merged = []
        for ay, L, h in sorted(arms, key=lambda a: -a[1]):
            if any(abs((ay - m[0] + 180) % 360 - 180) < 12 for m in merged): continue
            merged.append((ay, L, h))
        for ay, L, h in merged:
            put('arm', x, z, ay, round(L + 0.4, 2), round(h + 0.25, 2)); top = max(top, h + 0.35)
        for sp, sa in ss: top = max(top, float(sp[1]) - y0 + 0.4)
        put('sigPole', x, z, 0.0, round(min(top, 9.0), 2))
    else:
        top = 2.4
        for sp, sa in ss: top = max(top, float(sp[1]) - y0 + 0.45)
        if not ss: STAT['signPostEmpty'] += 1
        put('signPost', x, z, 0.0, round(min(top, 8.0), 2))
    for sp, sa in ss:
        put_sign = True
        sx, sz, sy = float(sp[0]), float(sp[2]), float(sp[1]) - y0
        STAT['_signs'] += 1
        ld = link_dir(sa.get('LinkID', ''), sx, sz)
        fy = yaw_of(-ld[3], -ld[4]) if ld else face_road(sx, sz)[0]
        st = sa.get('SubType') or sa.get('SignType') or ''
        face = st if st and st not in ('0',) else 'T' + (sa.get('Type') or '0')
        val = sa.get('Remark', '') if st == '224' else ''
        PL.append(dict(post=pid, px=x, pz=z, x=sx, z=sz, yaw=fy, h=round(min(max(sy, 1.2), 8.0), 2), face=face + (':' + val if val else ''), fl=0 if ld else INF))
for sp, sa in loose_signs:   # sign with no post record: own standard post (2.4 m)
    sx, sz = float(sp[0]), float(sp[2])
    ld = link_dir(sa.get('LinkID', ''), sx, sz); fy = yaw_of(-ld[3], -ld[4]) if ld else face_road(sx, sz)[0]
    st = sa.get('SubType') or sa.get('SignType') or ''
    face = st if st and st != '0' else 'T' + (sa.get('Type') or '0')
    put('signPost', sx, sz, 0.0, 2.6, flags=INF)
    PL.append(dict(post=None, px=sx, pz=sz, x=sx, z=sz, yaw=fy, h=2.0, face=face, fl=INF))

# police 부착대: poles HD lacks
HDPOST = SegGrid(10.0)
for x, z in hd_sig_posts: HDPOST.add([(x, z), (x + 0.01, z)])
PH = {'001': 'h2', '002': 'h3', '003': 'h4', '004': 'v2', '005': 'v3', '006': 'v4', '007': 'ped', '008': 'var', '009': 'aux2', '010': 'aux3',
      '021': 'h2', '022': 'h3'}
arms_by_pole = collections.defaultdict(list)
for r in src['signalArm']: arms_by_pole[r['pole'] or f"{r['x']},{r['z']}"].append(r)
for pid, arms in arms_by_pole.items():
    x, z = arms[0]['x'], arms[0]['z']
    if HDPOST.near(x, z, 4.0): STAT['armPoleHD'] += 1; continue
    top = 3.0
    for r in arms:
        L = r['len'] or 0.0; m = PH.get(r['head'], 'h3'); nh = int(r['nh'] or 1)
        ex, ez = r['x1'], r['z1']
        if m == 'ped':
            n = LINKS.near(ex, ez, 40); fy = yaw_of(n[1] - ex, n[2] - ez) if n else face_road(ex, ez)[0]
            put('ped', ex, ez, fy, 2.6, flags=INF); top = max(top, 3.2); continue
        n = LINKS.near(ex, ez, 40)
        fy = yaw_of(-n[3], -n[4]) if n else 0.0
        if L > 0.5:
            ay = yaw_of(ex - x, ez - z); put('arm', x, z, ay, round(L, 2), 5.8, flags=INF)
            for k in range(min(nh, 3)):   # heads spaced back along the arm from its end
                t = max(0.0, 1.0 - k * 2.2 / L)
                put('head', x + (ex - x) * t, z + (ez - z) * t, fy, 5.55, HEADS.index(m), flags=INF)
            top = max(top, 6.1)
        else:
            put('head', x, z, fy, 3.2 if m.startswith('v') else 5.0, HEADS.index(m), flags=INF); top = max(top, 4.0)
    put('sigPole', x, z, 0.0, round(top, 2), flags=INF)

SIGG0 = SegGrid(10.0)
for r in KINDS.get('sigPole', []): SIGG0.add([(r[0], r[1]), (r[0] + 0.01, r[1])])
# ═════ 1b. 경찰청 안전표지 (OA-15540 A064): sign numbers for HD plates, and the signs HD does not have
#  · grouped by 지주 (A062_MGRNU); a group within 4 m of an HD post with plates → its numbers fill that post's number-less plates
#    (same category: first digit; 7xx text signs count as 보조), numbers already on HD plates are not repeated,
#    the rest hang below the lowest plate (0.7 m apart, height inferred)
#  · groups with no HD post: own 76 mm post (정주식), or on the signal pole with the same 지주 id / within 3 m (부착식);
#    plates from 2.9 m down (내민식 5.0 m), facing the nearest lane's oncoming traffic. Skipped when the same number already
#    stands within 10 m on HD (same sign surveyed twice). 5xx (노면표시) are not signs.
def cat(num): return num[0] if num[:1] in '1234' else ('4' if num[:1] == '7' else '')
def face_of(num, rmk):
    if num.split('-')[0] in ('224', '221', '220', '222', '223', '225') and rmk: v = re.sub(r'[^0-9.]', '', rmk)[:5]; return num + (':' + v if v else '')
    if (num[:1] in '47' or num in ('199', '299', '399')) and rmk: return num + ':' + rmk[:24]   # 보조·문자·'기타' 표지: 판 글자 = 자료 문구
    return num
PG = collections.defaultdict(list)
for r in src['policeSign']:
    if r['num'][:1] == '5' or not r['num']: STAT['policeSkip5xx'] += 1; continue
    if not near_box(r['x'], r['z']): continue
    PG[r['pole'] or f"{r['x']},{r['z']}"].append(r)
POSTG = SegGrid(10.0); byPost = collections.defaultdict(list); NUMG = SegGrid(10.0)
for i, q in enumerate(PL):
    byPost[q['post'] or f"L{i}"].append(q)
for k, qs in byPost.items():
    POSTG.add([(qs[0]['px'], qs[0]['pz']), (qs[0]['px'] + 0.01, qs[0]['pz'])], k)
    for q in qs:
        if not q['face'].startswith('T'): NUMG.add([(q['x'], q['z']), (q['x'] + 0.01, q['z'])], q['face'].split(':')[0])
SIGPOLE = {pid: (arms[0]['x'], arms[0]['z']) for pid, arms in arms_by_pole.items()}
for pid, grp in PG.items():
    gx = sum(r['x'] for r in grp) / len(grp); gz = sum(r['z'] for r in grp) / len(grp)
    n = POSTG.near(gx, gz, 4.0)
    if not n:   # police positions are off by up to ~8 m (hydrant check: 4 m): accept a farther HD post only if it still has a number-less plate of the same category
        cats = {cat(r['num']) for r in grp}
        n = POSTG.near(gx, gz, 8.0, pred=lambda k: any(q['face'].startswith('T') and q['face'][1] in cats for q in byPost[k]))
    if n:
        qs = byPost[n[5]]; nums = [q['face'].split(':')[0] for q in qs]
        rest = []
        for r in grp:
            if r['num'] in nums: nums.remove(r['num']); STAT['policeSameAsHD'] += 1; continue
            t = next((q for q in qs if q['face'].startswith('T') and q['face'][1] == cat(r['num'])), None)
            if t: t['face'] = face_of(r['num'], r['rmk']); t['police'] = True; STAT['policeFilledHD'] += 1
            else: rest.append(r)
        low = min(q['h'] for q in qs)
        for k, r in enumerate(rest):
            q0 = qs[0]; qs.append(dict(post=q0['post'], px=q0['px'], pz=q0['pz'], x=q0['x'], z=q0['z'], yaw=q0['yaw'], h=round(max(1.2, low - 0.7 * (k + 1)), 2),
                                      face=face_of(r['num'], r['rmk']), fl=INF, police=True)); PL.append(qs[-1]); STAT['policeAddedOnHD'] += 1
        continue
    if any((lambda m: m and m[5] == r['num'])(NUMG.near(gx, gz, 10.0)) for r in grp): STAT['policeDupHD'] += 1; continue
    on_sig = SIGPOLE.get(pid) or (lambda m: m and (m[1], m[2]))(SIGG0.near(gx, gz, 3.0))
    px, pz = on_sig if on_sig else (gx, gz)
    ln = LINKS.near(px, pz, 40); fy = yaw_of(-ln[3], -ln[4]) if ln else face_road(px, pz)[0]
    main = sorted([r for r in grp if cat(r['num']) != '4'], key=lambda r: r['num']) + [r for r in grp if cat(r['num']) == '4']
    top = 5.0 if any(r['met'] == '002' for r in grp) else (3.2 if on_sig else 2.9)
    for k, r in enumerate(main):
        PL.append(dict(post=pid, px=px, pz=pz, x=px, z=pz, yaw=fy, h=round(max(1.2, top - 0.7 * k), 2), face=face_of(r['num'], r['rmk']), fl=INF, police=True))
    if not on_sig: put('signPost', px, pz, 0.0, round(top + 0.4, 2), flags=INF)
    STAT['policeOwnPost' if not on_sig else 'policeOnSignal'] += 1
FACE_FLAG = lambda q: (FACE_INF if q['face'].startswith('T') or q['face'][:3] in ('199', '299', '399') else 0)   # 기타 코드: 정해진 도안 없음
for q in PL: put('sign', q['x'], q['z'], q['yaw'], q['h'], q['face'], flags=q['fl'] | FACE_FLAG(q))
for p, a, s in hd['C5']:   # 높이제한 (C5): 표지 221 at its point, value from Remark
    x, z = float(p[0]), float(p[2]); n = LINKS.near(x, z, 30)
    put('sign', x, z, yaw_of(-n[3], -n[4]) if n else 0.0, 4.8, '221:' + re.sub(r'[^0-9.]', '', a.get('Remark') or ''), flags=0 if n else INF)

# ═════ 1c. 음향신호기 (OA-15543 A073): box at 1.3 m on the pedestrian-signal pole (same 지주 id or within 2.5 m), else own short post
SIGG1 = SegGrid(10.0)
for r in KINDS.get('sigPole', []): SIGG1.add([(r[0], r[1]), (r[0] + 0.01, r[1])])
for r in KINDS.get('ped', []): SIGG1.add([(r[0], r[1]), (r[0] + 0.01, r[1])])
def acoustic(x, z, fl):
    m = SIGG1.near(x, z, 2.5)
    if m: x, z = m[1], m[2]
    y, rd = face_road(x, z, 40); a = math.radians(y)
    put('acoustic', x + math.sin(a) * 0.17, z + math.cos(a) * 0.17, y, 0 if m else 1, flags=fl)
for r in src['acoustic']: acoustic(r['x'], r['z'], 0)
for r in src['acousticNoXY']:
    pos = SIGPOLE.get(r['pole']) or (lambda g: g and (sum(q['x'] for q in g) / len(g), sum(q['z'] for q in g) / len(g)))(PG.get(r['pole']))
    if pos: acoustic(pos[0], pos[1], INF)
    else: STAT['acousticNoPos'] += 1

# ═════ 2. lamps: road-office data + OSM street_lamp (merge 3 m)
osm = json.load(open(W + '/osm-nodes.json', encoding='utf-8'))
LAMPG = SegGrid(10.0)
def lamp(x, z, fl):
    if LAMPG.near(x, z, 3.0): return
    LAMPG.add([(x, z), (x + 0.01, z)])
    y, _ = face_road(x, z, 30); put('lamp', x, z, y, flags=fl)
for r in src['lamp']: lamp(r['x'], r['z'], 0)
for n in osm:
    t = n['tags']
    if t.get('highway') == 'street_lamp' or t.get('man_made') == 'street_lamp': lamp(n['x'], n['z'], 0)

# ═════ 3. smart poles: merge into a lamp/signal within 3 m, else their own pole
SIGG = SegGrid(10.0)
for k in ('sigPole',):
    for r in KINDS.get(k, []): SIGG.add([(r[0], r[1]), (r[0] + 0.01, r[1])])
for r in src['smartPole']:
    if LAMPG.near(r['x'], r['z'], 3.0) or SIGG.near(r['x'], r['z'], 3.0): STAT['smartMerged'] += 1; continue
    t = r['t'] or ''
    y, _ = face_road(r['x'], r['z'], 30)
    put('smartPole', r['x'], r['z'], y, 1 if ('가로등' in t or '보안등' in t) else 0, 1 if 'CCTV' in t else 0)

# ═════ 4. bus
for r in src['busStopBRT']:
    n = LINKS.near(r['x'], r['z'], 30)
    put('brtShelter', r['x'], r['z'], yaw_of(n[3], n[4]) if n else 0.0, flags=INF if not n else 0)
for r in src['busStop']:
    t = r['t']
    if t == '중앙차로': continue   # from the BRT file
    x, z = r['x'], r['z']; y, rd = face_road(x, z, 30)
    if t == '마을버스':
        put('busPole', x, z, y, flags=INF); continue
    k = KERB.near(x, z, 12.0)
    width = (k[0] if k else 99) + dist_building(x, z, 20.0) if k else 0.0
    if k and width >= 3.0: put('busShelter', x, z, y, round(width, 1), flags=INF)
    else: put('busPole', x, z, y, flags=INF)
    STAT['busWidthKnown' if k else 'busNoKerb'] += 1

# ═════ 5. hydrants (EPSG:5181). 502011 / 502012 / … = 소화용수구분코드 (meaning checked on road view: see report)
for r in src['hydrant']:
    c = r['code'].rstrip('N')
    if c == '502011': put('hydrant', r['x'], r['z'], face_road(r['x'], r['z'], 20)[0], flags=0 if not r['code'].endswith('N') else INF)
    elif c == '502012': put('hydrantLid', r['x'], r['z'], 0.0)
    else: STAT['hydrantOther'] += 1

# ═════ 6. other point facilities
for r in src['cctvEnforce']: put('cctv', r['x'], r['z'], face_road(r['x'], r['z'], 30)[0], 1)
for r in src['shade']: put('shade', r['x'], r['z'], face_road(r['x'], r['z'], 30)[0], 1)   # 1 = open (summer 2026 road view; season switch later)
for r in src['bikeDock']:
    n = LINKS.near(r['x'], r['z'], 30)
    put('bikeDock', r['x'], r['z'], yaw_of(n[3], n[4]) if n else 0.0, max(1, min(r['n'] or 10, 40)), flags=0 if n else INF)
for r in src['taxiStand']: put('taxiShelter' if r['t'] == '쉘터형' else 'taxiPole', r['x'], r['z'], face_road(r['x'], r['z'], 30)[0])
SAFE = {'301': 'bell', '302': 'cctv', '303': 'plate', '305': 'secLamp', '306': 'plate', '307': 'plate'}
for r in src['safeWay']:
    k = SAFE.get(r['code'])
    if not k: continue
    y = face_road(r['x'], r['z'], 30)[0]
    if k == 'secLamp': put('secLamp', r['x'], r['z'], y)
    elif k == 'cctv': put('cctv', r['x'], r['z'], y, 0)
    else: put('safePlate', r['x'], r['z'], y, int(r['code']), flags=INF)
for r in src['toilet']:
    if in_building(r['x'], r['z'], 1.5): STAT['toiletInBuilding'] += 1; continue
    put('toilet', r['x'], r['z'], face_road(r['x'], r['z'], 40)[0], flags=INF)
for r in src['subwayElevator']:
    n = LINKS.near(r['x'], r['z'], 30); put('elevator', r['x'], r['z'], yaw_of(n[3], n[4]) if n else 0.0, flags=INF)
for r in src['subwayLift']:
    put('lift', r['x'], r['z'], face_road(r['x'], r['z'], 30)[0], flags=INF)

# ═════ 7. HD C3 line facilities (code reading by the road audit session, 2026-12-12):
#  5 = 중앙 방호물 (양재: 무단횡단 방지 울타리, 확인) → medianFence (elsewhere the form is inferred: may be concrete)
#  2 = 가드레일 W빔 (추정) → guardrail, 7 = 충격흡수시설 (확인) → cushion. 3 (벽)·8 (방호벽·방음벽 추정) = 구조물 세션, 99·6 = 자리마다 거리뷰 → 안 세움.
#  두 면 쌍은 한 물체: 같은 종류 표본이 0.4 m 안에 이미 있으면 버림 (한 줄만 남김)
C3G = {'5': SegGrid(5.0), '2': SegGrid(5.0), '7': SegGrid(5.0)}
PITCH = {'5': 2.3, '2': 2.0, '7': 1.0}
NAME = {'5': 'medianFence', '2': 'guardrail', '7': 'cushion'}
YJ = (-7110.4, 2024.0)
for parts, a in hd['C3']:
    t = (a.get('Type') or '').lstrip('0')
    if t not in NAME: STAT['c3skip_' + t] += 1; continue
    for P in parts:
        xz = np.asarray(P)[:, [0, 2]].astype('float64')
        if not near_box(xz[0, 0], xz[0, 1]) and not near_box(xz[-1, 0], xz[-1, 1]): continue
        seg = np.hypot(*np.diff(xz, axis=0).T); L = float(seg.sum())
        if L < 0.5: continue
        cum = np.r_[0, np.cumsum(seg)]; step = PITCH[t]; n = max(1, int(round(L / step))); step = L / n
        for k in range(n):
            d0 = step * (k + 0.5); i = min(int(np.searchsorted(cum, d0, side='right')) - 1, len(seg) - 1)
            u = (d0 - cum[i]) / (seg[i] or 1); x = xz[i, 0] + (xz[i + 1, 0] - xz[i, 0]) * u; z = xz[i, 1] + (xz[i + 1, 1] - xz[i, 1]) * u
            dx, dz = (xz[i + 1] - xz[i]) / (seg[i] or 1)
            if C3G[t].near(x, z, 0.45): continue
            C3G[t].add([(x, z), (x + 0.01, z)])
            fl = 0 if (t == '7' or (t == '5' and math.hypot(x - YJ[0], z - YJ[1]) < 750)) else INF
            put('fence', x, z, yaw_of(dx, dz), round(step, 2), int(t), flags=fl)

# ═════ write tiles
os.makedirs(A.out + '/tiles', exist_ok=True)
for f in glob.glob(A.out + '/tiles/*.json'): os.remove(f)
FACES = sorted({r[4] for r in KINDS.get('sign', [])})
tiles = collections.defaultdict(lambda: collections.defaultdict(list))
for k, rows in KINDS.items():
    for r in rows:
        if k == 'sign': r = r[:4] + [FACES.index(r[4])] + r[5:]
        tiles[f'{int(math.floor(r[0] / 1000))}_{int(math.floor(r[1] / 1000))}'][k].append(r)
for key, kd in tiles.items():
    json.dump({k: v for k, v in kd.items()}, open(f'{A.out}/tiles/{key}.json', 'w'), separators=(',', ':'))
FIELDS = {'sigPole': 'h', 'arm': 'len,h', 'head': 'h,model', 'ped': 'h', 'signPost': 'h', 'sign': 'h,face', 'lamp': '', 'smartPole': 'lamp,cctv',
          'brtShelter': '', 'busShelter': 'walkWidth', 'busPole': '', 'hydrant': '', 'hydrantLid': '', 'cctv': 'enforce', 'shade': 'open',
          'bikeDock': 'docks', 'taxiShelter': '', 'taxiPole': '', 'secLamp': '', 'safePlate': 'code', 'toilet': '', 'elevator': '', 'lift': '', 'fence': 'len,c3type', 'acoustic': 'ownPost'}
idx = dict(v=1, tile=1000, builtAt=time.strftime('%Y-%m-%dT%H:%M:%S'), box=BOX, tiles=sorted(tiles), heads=HEADS, faces=FACES,
           row='x,z,yaw(deg, front +z → (sin,cos)),<fields>,flags(1 = inferred place/facing/height/type, 2 = sign number not recorded)', fields=FIELDS, counts=dict(STAT), replicaDropped=dict(DROP),
           src='서울 열린데이터광장 (가로등 OA-22205, 버스정류소 OA-15067/21288, 소화용수 OA-12810, 단속CCTV OA-20471, 스마트폴 OA-23001, 그늘막 OA-22309, '
               '따릉이 OA-13252, 택시승차대 OA-22228, 안심귀갓길 OA-21696, 역 엘리베이터·리프트 OA-21211/21212, 공중화장실 OA-22586, 교통안전시설물 부착대 OA-15554), '
               '국토지리정보원 정밀도로지도 (C1·C6·B1·C5), © OpenStreetMap contributors (street_lamp)')
json.dump(idx, open(A.out + '/index.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps(dict(STAT), ensure_ascii=False)); print('replica dropped', dict(DROP)); print(len(tiles), 'tiles', round(time.time() - t0, 1), 's')
