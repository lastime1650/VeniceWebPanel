# 스마트서울맵 2D 기본도(서울시 수치지도 그림, 'dawul_normal' 래스터 타일 — 벡터 서비스 없음)에서 건물 다각형 읽기
#  건물 = 회색 외곽선으로 닫힌 면 중 건물 채움색(아래 BLD, 우리 바닥과 겹치는 비율로 고름: 0.6–1.0, 필지색은 0–0.1)
#  타일 캐시: refs/rapid/base2d/<단계>/<x>_<y>.png (이 PC만, 항공과 같은 사이트·같은 페이지 키)
#  python scripts/seoul/rapid/base2d.py <타일 key…> [--level 13] [--sheet]   → 우리에게 없는 건물 수 + 그림
import os, math, sys, time, json, urllib.request
import numpy as np, cv2, shapely
from shapely.geometry import Polygon
sys.path.insert(0, os.path.dirname(__file__))
import air, rvlib
CACHE = 'C:/VeniceWeb/refs/rapid/base2d'
BLD = {(249, 248, 246), (242, 239, 234), (244, 242, 239), (244, 243, 238), (251, 249, 244),
       (239, 236, 231),          # 리조트·특수 부지(황갈색 면) 안 건물 (파라스파라 -10_-18)
       (229, 236, 236), (231, 239, 239), (231, 236, 239), (220, 233, 233)}   # 푸른 회색 (공공·학교 부지 건물): 우리 바닥과 50–86% 겹침 (시험 6 타일)
#  넓힘 (메인 2026-12-11, 기본도 60 타일 측정): 닫힌 면이 모양 거름을 넘은 것 중 우리 확실한 건물(A16·층수)과 반 넘게 겹치는 몫이
#  지금 목록(0.40–0.71)과 비슷한 색만 — (220,229,233) 0.41 · (243,240,237) 0.42 · (244,242,234) 0.34 · (226,233,236) 0.50 · (233,227,220) 0.50.
#  바탕색 (249,247,244) 의 작은 닫힌 면은 0.02 (필지·교통섬), (243,240,235) 0.01 → 넣지 않음
BLD |= {(220, 229, 233), (243, 240, 237), (244, 242, 234), (226, 233, 236), (233, 227, 220)}
#  분홍 체육시설 부지의 (247,245,245)·(243,239,239)·(245,243,243) 은 돔·관람석 지붕이기도 하지만 같은 부지의 길·마당에도 쓰임 (고척 -22_0 시험)
#  → 모양 거름(직교성 ≥ 0.8, 짧은 변 ≥ 3 m)을 넘은 면만
SITE = {(247, 245, 245), (243, 239, 239), (245, 243, 243)}

def ortho(c, tol=10):
    """직교성: 둘레 중 주축이나 그 수직에서 tol° 안인 변 길이의 몫 (c: N×2 꼭짓점)"""
    c = np.asarray(c, float)
    e = np.diff(np.vstack([c, c[:1]]), axis=0); L = np.hypot(e[:, 0], e[:, 1]); a = np.degrees(np.arctan2(e[:, 1], e[:, 0])) % 90
    h = np.zeros(90); np.add.at(h, a.astype(int) % 90, L)
    dom = int(np.argmax(np.convolve(np.r_[h, h, h], np.ones(7), 'same')[90:180]))
    d = np.minimum(abs(a - dom), 90 - abs(a - dom)); return float(L[d < tol].sum() / max(L.sum(), 1e-6))

def ortho_poly(p):
    """기본도 다각형의 직교성: 0.5 m 화소 계단을 1 m 로 펴고 15° 안 (그대로 재면 곧은 벽도 계단 때문에 0.5–0.7)"""
    s = p.simplify(1.0)
    if s.geom_type != 'Polygon' or s.is_empty: return 0.0
    return ortho(np.asarray(s.exterior.coords)[:-1], 15)

def shape_ok(p):
    """건물 모양: 짧은 변 ≥ 3 m, 직교성 ≥ 0.7 (선형 지물·부지 면 거름)"""
    r = p.minimum_rotated_rectangle; xs, zs = r.exterior.coords.xy
    e1 = math.hypot(xs[1] - xs[0], zs[1] - zs[0]); e2 = math.hypot(xs[2] - xs[1], zs[2] - zs[1])
    return min(e1, e2) >= 3 and ortho_poly(p) >= 0.7
_last = [0.0]

def tile(level, x, y, fetch=True):
    f = os.path.join(CACHE, str(level), f'{x}_{y}.png')
    if not os.path.exists(f):
        if not fetch: return None
        dt = time.time() - _last[0]
        if dt < 0.3: time.sleep(0.3 - dt)          # 공공 서버: 0.3 s 넘게 (메인·사용자 승인 조건 2026-12-11)
        u = air.URL.replace('dawul_onlyair', 'dawul_normal').format(z=level, j=x // 50, k=y // 50, x=x, y=y)
        for t in range(5):
            try:
                d = urllib.request.urlopen(urllib.request.Request(u, headers={'Referer': air.REFERER, 'User-Agent': 'Mozilla/5.0'}), timeout=20).read(); break
            except Exception:
                time.sleep(5 * 2 ** t)                  # 물러섰다가 다시 (5·10·20·40·80 s)
        else: return None
        _last[0] = time.time()
        os.makedirs(os.path.dirname(f), exist_ok=True)
        open(f + '.tmp', 'wb').write(d); os.replace(f + '.tmp', f)
    return cv2.cvtColor(cv2.imread(f, cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB)

def mosaic(x0, z0, x1, z1, level=13, fetch=True):
    s = air.tile_m(level); r = air.res(level)
    E0, N0 = air.local_to_en(x0, z1); E1, N1 = air.local_to_en(x1, z0)
    xs = range(int((E0 - air.E0) // s), int((E1 - air.E0) // s) + 1); ys = range(int((N0 - air.N0) // s), int((N1 - air.N0) // s) + 1)
    im = np.full((len(ys) * 256, len(xs) * 256, 3), 255, np.uint8)
    for a, x in enumerate(xs):
        for b, y in enumerate(ys):
            t = tile(level, x, y, fetch)
            if t is not None: im[(len(ys) - 1 - b) * 256:(len(ys) - b) * 256, a * 256:(a + 1) * 256] = t
    gE, gN = air.E0 + xs[0] * s, air.N0 + (ys[-1] + 1) * s
    return im, (gE, gN, r)

def buildings(im, geo, min_m2=12):
    """회색 외곽선으로 닫힌 건물색 면 → 지도 좌표 다각형 목록"""
    gE, gN, r = geo
    a = im.astype(np.int16); mx, mn = a.max(2), a.min(2)
    # 외곽선 = 양옆보다 어두운 가는 무채색 선 (닫힘 − 원본 = 검은 탑햇). 밝기만으로는 안 됨: 외곽선이 200–231, 리조트 건물 채움 239
    g = a.mean(2).astype(np.float32)
    th = cv2.morphologyEx(g, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)) - g
    #  빌라 외곽선 (220,218,212) 은 채도 8–9 · 리조트 채움 (239,236,231) 은 채도 8 이지만 밝고 평평 · 부지색은 채도 14 넘음
    stroke = (((mx - mn) <= 12) & (g < 224)) | (((mx - mn) <= 8) & (th >= 3))
    n, lbl, st, _ = cv2.connectedComponentsWithStats((~stroke).astype(np.uint8), connectivity=4)
    key = (a[..., 0].astype(np.int64) << 16) | (a[..., 1].astype(np.int64) << 8) | a[..., 2]
    bcodes = np.array([(c[0] << 16) | (c[1] << 8) | c[2] for c in BLD])
    scodes = np.array([(c[0] << 16) | (c[1] << 8) | c[2] for c in SITE])
    isb = np.isin(key, bcodes); iss = np.isin(key, scodes)
    frac = np.bincount(lbl.ravel(), weights=isb.ravel(), minlength=n) / np.maximum(1, st[:, cv2.CC_STAT_AREA])
    fsite = np.bincount(lbl.ravel(), weights=iss.ravel(), minlength=n) / np.maximum(1, st[:, cv2.CC_STAT_AREA])
    out = []
    px_m2 = r * r
    for k in range(1, n):
        area = st[k, cv2.CC_STAT_AREA] * px_m2
        site = fsite[k] >= 0.85
        if area < min_m2 or area > 60000 or (frac[k] < 0.85 and not site): continue
        x, y, w, h = st[k, :4]
        m = (lbl[y:y + h, x:x + w] == k).astype(np.uint8)
        m = cv2.dilate(m, np.ones((3, 3), np.uint8))          # 외곽선 반 칸 (선 가운데까지)
        cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not cs: continue
        c = max(cs, key=cv2.contourArea)
        c = cv2.approxPolyDP(c, 0.5 / r, True).reshape(-1, 2).astype(float)
        if len(c) < 3: continue
        u, v = c[:, 0] + x, c[:, 1] + y
        E, N = gE + u * r, gN - v * r
        X, Z = air.en_to_local(E, N)
        p = Polygon(np.stack([X, Z], 1))
        if not p.is_valid: p = p.buffer(0)
        if p.is_empty or p.area < min_m2: continue
        if p.geom_type != 'Polygon': p = max(p.geoms, key=lambda g: g.area)
        if site and not shape_ok(p): continue
        out.append(p)
    return out

def missing(key, level=13, ours=None):
    i, j = map(int, key.split('_'))
    im, geo = mosaic(i * 1000, j * 1000, i * 1000 + 1000, j * 1000 + 1000, level)
    P = [p for p in buildings(im, geo) if i * 1000 <= p.centroid.x < i * 1000 + 1000 and j * 1000 <= p.centroid.y < j * 1000 + 1000]
    ours = ours if ours is not None else [b['p'] for b in rvlib.read_bin(key)]
    tree = shapely.STRtree(ours) if ours else None
    miss = []
    for p in P:
        cov = 0.0
        if tree is not None:
            for q in tree.query(p, predicate='intersects'): cov += p.intersection(ours[int(q)]).area
        if cov < 0.2 * p.area: miss.append(p)
    return P, miss, im, geo

def cached_all(key, level=13):
    """그 타일(+80 m)의 기본도 그림을 다 받아 두었나 (받기를 멈춘 뒤 이미 받은 곳만 다시 뽑으려고)"""
    i, j = map(int, key.split('_')); s = air.tile_m(level)
    E0, N0 = air.local_to_en(i * 1000 - 80, j * 1000 + 1080); E1, N1 = air.local_to_en(i * 1000 + 1080, j * 1000 - 80)
    return all(os.path.exists(os.path.join(CACHE, str(level), f'{x}_{y}.png')) for x in range(int((E0 - air.E0) // s), int((E1 - air.E0) // s) + 1)
               for y in range(int((N0 - air.N0) // s), int((N1 - air.N0) // s) + 1))

def extract(key, level=13, fetch=True):
    """그 1 km 타일에 무게중심이 든 기본도 건물 → data/seoul/rapid/base2d/<key>.ndjson (merge.py 가 읽음)"""
    i, j = map(int, key.split('_'))
    im, geo = mosaic(i * 1000 - 80, j * 1000 - 80, i * 1000 + 1080, j * 1000 + 1080, level, fetch)
    P = [p for p in buildings(im, geo, 20) if i * 1000 <= p.centroid.x < i * 1000 + 1000 and j * 1000 <= p.centroid.y < j * 1000 + 1000]
    d = 'C:/VeniceWeb/data/seoul/rapid/base2d'; os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, f'{key}.ndjson.tmp'), 'w', encoding='utf8') as w:
        for p in P:
            co = np.round(np.asarray(p.exterior.coords)[:-1], 2).ravel().tolist()
            w.write(json.dumps({'r': [co], 'a': round(p.area, 1)}) + '\n')
    os.replace(os.path.join(d, f'{key}.ndjson.tmp'), os.path.join(d, f'{key}.ndjson'))
    return len(P)

if __name__ == '__main__':
    keys = [a for a in sys.argv[1:] if not a.startswith('--')]
    if '--extract' in sys.argv:
        if '--all' in sys.argv:   # 서울 전체 (gu-tiles.json), 양재에서 가까운 것부터, 이미 뽑은 타일은 건너뜀
            A = json.load(open('C:/VeniceWeb/data/seoul/rapid/gu-tiles.json', encoding='utf8'))
            keys = sorted(A['tiles'], key=lambda k: (int(k.split('_')[0]) + 7) ** 2 + (int(k.split('_')[1]) - 2) ** 2)
            keys = [k for k in keys if not os.path.exists(f'C:/VeniceWeb/data/seoul/rapid/base2d/{k}.ndjson')]
            if '--offline' in sys.argv: keys = [k for k in keys if cached_all(k)]   # 받기 멈춤 (메인 2026-12-11: NGII 가 덮음) → 다 받아 둔 타일만, 유령 점검용
        t0 = time.time()
        for n, key in enumerate(keys): print(n + 1, '/', len(keys), key, 'base2d', extract(key, fetch='--offline' not in sys.argv), f'{time.time() - t0:.0f}s', flush=True)
        sys.exit(0)
    level = int(sys.argv[sys.argv.index('--level') + 1]) if '--level' in sys.argv else 13
    for key in keys:
        P, miss, im, geo = missing(key, level)
        a = np.array([p.area for p in miss])
        print(key, 'base2d', len(P), 'missing', len(miss), 'm2>=25', int((a >= 25).sum()) if len(a) else 0, 'sum m2', int(a.sum()) if len(a) else 0, flush=True)
        if '--sheet' in sys.argv:
            gE, gN, r = geo; o = im.copy()
            def pts(p):
                co = np.asarray(p.exterior.coords); E, N = air.local_to_en(co[:, 0], co[:, 1]); return np.stack([(E - gE) / r, (gN - N) / r], 1).astype(np.int32)
            for b in rvlib.read_bin(key): cv2.polylines(o, [pts(b['p'])], True, (255, 0, 0), 1)
            for p in miss: cv2.polylines(o, [pts(p)], True, (0, 160, 255), 2)
            os.makedirs('C:/VeniceWeb/refs/rapid/review/base2d', exist_ok=True)
            cv2.imwrite(f'C:/VeniceWeb/refs/rapid/review/base2d/{key}.png', cv2.cvtColor(o, cv2.COLOR_RGB2BGR))
