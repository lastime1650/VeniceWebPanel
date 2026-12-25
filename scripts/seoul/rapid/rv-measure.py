# 거리뷰 사진의 하늘선으로 신속 건물 높이 재기
#  python scripts/seoul/rapid/rv-measure.py <구역 폴더 (refs/roadview/ 아래, 예: yangjae, rapid/seocho)> [--ids id1,id2] [--sheet]
#  파노라마마다: 지도 건물(게시 타일)을 사진과 같은 자리·방위·화각으로 비춰 열마다 '예상 하늘선'과 그 주인 건물을 구하고,
#  사진에서 위에서부터 이어진 하늘 아래 첫 줄(실제 하늘선)을 찾아, 그 줄 → (방위, 앙각) → 주인 바닥까지 거리로 꼭대기 높이를 냄.
#  방위 어긋남(±3°)은 예상·실제 하늘선이 가장 잘 맞는 값으로 파노라마마다 고침. 카메라는 발밑 표면 + 2.65 m.
#  밑동 높이: meta.around (둘레 파노라마 고도) 중 건물에 가장 가까운 것 − 이 파노라마 고도 (없으면 0).
#  → <구역>/rv-heights.json: 건물(타일·중심·면적)마다 파노라마별 열 수·가운데값·사분위폭
import os, sys, json, math, glob
import numpy as np, cv2, shapely
from shapely.geometry import Point, LineString
sys.path.insert(0, os.path.dirname(__file__))
import rvlib
ROOT = rvlib.ROOT
W, H, CX, CY = 1400, 860, 700.0, 430.0
FOC = CY / math.tan(math.radians(40))      # 세로 화각 80°
RIG = 2.65
COLS = np.arange(4, W - 4, 3)
UI = [(980, 0, 1400, 62), (1210, 240, 1295, 545), (0, 520, 330, 860)]   # 네이버 화면 단추·작은 지도

_tiles = {}
def blds_near(x, z, r=220):
    keys = {f'{math.floor((x + dx) / 1000)}_{math.floor((z + dz) / 1000)}' for dx in (-r, 0, r) for dz in (-r, 0, r)}
    out = []
    for k in keys:
        if k not in _tiles:
            try: _tiles[k] = rvlib.read_bin(k)
            except FileNotFoundError: _tiles[k] = []
        out += [b for b in _tiles[k] if b['p'].distance(Point(x, z)) < r]
    return out

def rot(pan, tilt):
    """카메라 → 세계(동,북,위) 축: 오른쪽, 위, 앞"""
    a, t = math.radians(pan), math.radians(tilt)
    fwd = np.array([math.sin(a) * math.cos(t), math.cos(a) * math.cos(t), math.sin(t)])
    right = np.array([math.cos(a), -math.sin(a), 0.0])
    up = np.cross(right, fwd)
    return right, up, fwd

def project(P, pan, tilt):
    """P: (n,3) 카메라 기준 (동, 북, 위) → (u, v, 깊이)"""
    r, u, f = rot(pan, tilt)
    xc, yc, zc = P @ r, P @ u, P @ f
    with np.errstate(divide='ignore', invalid='ignore'):
        return CX + FOC * xc / zc, CY - FOC * yc / zc, zc

def pixel_ray(u, v, pan, tilt):
    r, up, f = rot(pan, tilt)
    d = ((u - CX) / FOC) * r + ((CY - v) / FOC) * up + f
    hz = math.hypot(d[0], d[1])
    return math.degrees(math.atan2(d[0], d[1])), d[2] / hz      # 방위, tan(앙각)

def predicted(B, cam, base, pan, tilt):
    """건물 덩어리를 멀리서부터 칠해 열마다 맨 윗줄과 그 주인 (번호)"""
    ids = np.full((H, W), -1, np.int32)
    order = sorted(range(len(B)), key=lambda i: -B[i]['p'].distance(cam))
    for i in order:
        b = B[i]
        co = np.asarray(b['p'].exterior.coords)[:-1]
        e, n = co[:, 0] - cam.x, -(co[:, 1] - cam.y)                    # 지도 z 는 남쪽(+)
        top = b['h'] + base[i] - RIG; bot = b['minH'] + base[i] - RIG - 0.0 - 3
        P = np.concatenate([np.stack([e, n, np.full(len(e), top)], 1), np.stack([e, n, np.full(len(e), bot)], 1)])
        uu, vv, zz = project(P, pan, tilt)
        if (zz < 1.0).any(): continue
        if uu.max() < 0 or uu.min() > W or vv.max() < 0 or vv.min() > H: continue
        hull = cv2.convexHull(np.stack([uu, vv], 1).astype(np.float32)).astype(np.int32)
        cv2.fillPoly(ids, [hull], int(i))
    return ids

def sky_line(img):
    """열마다 위에서 아래로 훑어 하늘이 끝나는 줄. 하늘은 위아래로 천천히 변함 → 바로 위 하늘 10 줄 평균과 Lab 거리 > 5 이면 멈춤
    (전선처럼 6 줄 안에 다시 하늘색으로 돌아오면 건너뜀). 흐린 날 밝고 매끈한 흰 외벽이 하늘에 붙어 버리던 것 (양재 검증, 2026-12-11)
    맨 위(오른쪽 위 단추 아래)가 하늘이 아니면 -1, 하늘선 바로 아래가 잎이면 -2"""
    g = cv2.GaussianBlur(img, (5, 5), 0)
    lab = cv2.blur(cv2.cvtColor(g, cv2.COLOR_BGR2LAB).astype(np.float32), (3, 1))
    hsv = cv2.cvtColor(g, cv2.COLOR_BGR2HSV)
    veg = (hsv[..., 0] >= 28) & (hsv[..., 0] <= 95) & (hsv[..., 1] > 45) & (hsv[..., 2] > 30)
    b_, r_ = g[..., 0].astype(np.float32), g[..., 2].astype(np.float32)
    skyish = (lab[..., 0] > 140) | ((b_ > r_ + 8) & (lab[..., 0] > 110))
    out = np.full(W, -1)
    ux0, uy0, ux1, uy1 = UI[0]
    for u in COLS:
        y0 = uy1 + 2 if ux0 <= u < ux1 else 2
        col = lab[:, u]
        if not skyish[y0:y0 + 4, u].all(): continue
        ref = col[y0:y0 + 4].mean(0); n = 4; v = -1; y = y0 + 4
        while y < H - 4:
            dE = float(np.linalg.norm(col[y] - ref))
            if dE > 7 or not skyish[y, u]:
                back = [k for k in range(1, 9) if y + k < H and np.linalg.norm(col[y + k] - ref) < 5 and skyish[y + k, u]]
                if back: y = y + back[0]; continue
                v = y; break
            k = min(n, 4); ref = (ref * k + col[y]) / (k + 1); n += 1; y += 1
        if v >= 0 and veg[v:v + 18, max(0, u - 3):u + 4].mean() > 0.35: v = -2
        out[u] = v
    for x0, y0, x1, y1 in UI[1:]: out[x0:x1] = np.where(out[x0:x1] >= y0, -1, out[x0:x1])
    return out, None

def ray_dist(cam, bearing, p):
    a = math.radians(bearing)
    seg = LineString([(cam.x, cam.y), (cam.x + math.sin(a) * 400, cam.y - math.cos(a) * 400)])
    x = seg.intersection(p.boundary)
    if x.is_empty: return None
    pts = [x] if x.geom_type == 'Point' else [g for g in getattr(x, 'geoms', []) if g.geom_type == 'Point']
    return min(cam.distance(q) for q in pts) if pts else None

def measure_pano(area, m, sheet=False):
    cam = Point(*rvlib.to_local(m['lat'], m['lon']))
    # 자리 고침 (있으면)
    try:
        t = json.load(open(os.path.join(ROOT, 'refs/roadview', area, 'posefix.json'), encoding='utf8'))
        k = next((q for q in t if m['id'].startswith(q)), None)
        if k:
            cam = Point(cam.x + (t[k].get('dx') or 0), cam.y + (t[k].get('dz') or 0)); dh0 = t[k].get('dh') or 0
            if t[k].get('rigH') and t[k]['rigH'] < 2.5: return None          # 지하차도 안
        else: dh0 = 0
    except FileNotFoundError: dh0 = 0
    if (m.get('rigH') or 0) and m['rigH'] < 2.5: return None
    B = [b for b in blds_near(cam.x, cam.y)]
    if not B: return None
    around = [a for a in m.get('around') or [] if a.get('alt') is not None]
    base = np.zeros(len(B))
    if around and m.get('altitude') is not None:
        A = np.array([rvlib.to_local(a['lat'], a['lon']) for a in around]); al = np.array([a['alt'] for a in around])
        for i, b in enumerate(B):
            q = shapely.ops.nearest_points(b['p'], cam)[0]
            d = np.hypot(A[:, 0] - q.x, A[:, 1] - q.y); j = int(d.argmin())
            if d[j] < 40: base[i] = al[j] - m['altitude']
    shots = []
    for s in m['shots']:
        f = os.path.join(ROOT, 'refs/roadview', area, m['id'], s['file'])
        img = cv2.imread(f)
        if img is None or img.shape[:2] != (H, W): continue
        line, sky = sky_line(img)
        shots.append((s, img, line))
    if not shots: return None
    # 방위 고치기: 예상 하늘선과 실제가 가장 잘 맞는 어긋남
    def score(dh):
        good = tot = 0
        for s, img, line in shots:
            ids = predicted(B, cam, base, s['pan'] + dh0 + dh, s.get('tilt') or 0)
            has = (ids[:, COLS] >= 0)
            top = np.where(has.any(0), has.argmax(0), H)
            ml = line[COLS]
            ok = ml >= 0
            tot += ok.sum(); good += (ok & (np.abs(top - ml) < 8)).sum()
        return good / max(1, tot)
    # 방위는 네이버 값 그대로 (+ posefix): 하늘선 맞추기로 고치면 ±3° 로 흩어져 귀속이 틀어졌음 — 양재 세션들이 잰 방위 오차는 0 (2026-12-11)
    fine = 0.0
    dh = dh0
    res = {}
    tree = shapely.STRtree([b['p'] for b in B])
    def front(brg):
        a = math.radians(brg)
        seg = LineString([(cam.x, cam.y), (cam.x + math.sin(a) * 150, cam.y - math.cos(a) * 150)])
        best = (None, 1e9)
        for j in tree.query(seg, predicate='intersects'):
            dd = ray_dist(cam, brg, B[int(j)]['p'])
            if dd is not None and dd < best[1]: best = (int(j), dd)
        return best
    for s, img, line in shots:
        pan, tilt = s['pan'] + dh, s.get('tilt') or 0
        ids = predicted(B, cam, base, pan, tilt)
        for u in COLS:
            v = line[u]
            if v < 3: continue                       # 맨 윗줄에 닿으면 꼭대기가 화면 밖
            colid = ids[:, u]; nz = np.nonzero(colid >= 0)[0]
            if not len(nz): continue
            i = int(colid[nz[0]])
            vp = nz[0]
            if vp < 12: continue                     # 지도 건물 꼭대기가 화면 위에 닿음 → 사진에서도 꼭대기를 못 봄
            brg, tn = pixel_ray(u, v, pan, tilt)
            # 하늘선 주인 = 땅에서 처음 맞는 바닥일 때만 (앞을 가린 것·뒤에 솟은 것이 섞이지 않게)
            fi, d = front(brg)
            if fi != i or d < 8 or d > 110: continue
            hm = RIG + d * tn - base[i]
            hp = B[i]['h']
            if not (0.4 * hp <= hm <= 2.5 * hp) or hm < 2: continue
            res.setdefault(i, []).append((hm, s['file'], int(u), int(v), int(vp), round(d, 1)))
    out = []
    for i, L in res.items():
        hs = np.array([q[0] for q in L])
        b = B[i]; c = b['p'].centroid
        out.append({'key': b['key'], 'cx': round(c.x, 1), 'cz': round(c.y, 1), 'area': round(b['p'].area), 'hModel': b['h'], 'flags': b['flags'], 'kind': b['kind'], 'fl': b['fl'],
                    'n': len(L), 'shots': len({q[1] for q in L}), 'med': round(float(np.median(hs)), 2), 'q1': round(float(np.percentile(hs, 25)), 2), 'q3': round(float(np.percentile(hs, 75)), 2),
                    'dist': float(np.median([q[5] for q in L]))})
    return {'id': m['id'], 'dh': round(dh, 2), 'fit': round(score(fine), 3), 'buildings': out}

if __name__ == '__main__':
    import shapely.ops
    area = sys.argv[1]
    D = os.path.join(ROOT, 'refs/roadview', area)
    caps = json.load(open(os.path.join(D, 'captures.json'), encoding='utf8'))
    ids = sys.argv[sys.argv.index('--ids') + 1].split(',') if '--ids' in sys.argv else list(caps)
    R = {}
    for n, pid in enumerate(ids):
        m = caps[pid]
        if not os.path.exists(os.path.join(D, pid, 'meta.json')): continue
        m = json.load(open(os.path.join(D, pid, 'meta.json'), encoding='utf8'))
        r = measure_pano(area, m)
        if r: R[pid] = r; print(n + 1, pid[:8], 'dh', r['dh'], 'fit', r['fit'], 'blds', len(r['buildings']), flush=True)
    json.dump(R, open(os.path.join(D, 'rv-heights.json'), 'w', encoding='utf8'), ensure_ascii=False)
