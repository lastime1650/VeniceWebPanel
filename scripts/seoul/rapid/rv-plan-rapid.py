# 신속 건물 거리뷰 점검 지점 고르기 (구마다): 높이 근거가 약한 건물(추정·통계값·층수만)과 항공 못찾음 건물을
#  15–70 m 에서 가리지 않고 보는 차도 위 자리를 욕심껏 고름 (서로 200 m 넘게 떨어지게).
#  python scripts/seoul/rapid/rv-plan-rapid.py <구 이름|all> [지점 수=16]
#  → refs/roadview/rapid/<slug>/plan.json (rv-capture 형식: points[n, lat, lon, x, z, up, targets])
import os, sys, json, math, glob
import numpy as np, shapely
from shapely.geometry import Point, LineString
sys.path.insert(0, os.path.dirname(__file__))
import rvlib
from rvlib import F
ROOT = rvlib.ROOT
SLUG = {'종로구': 'jongno', '중구': 'junggu', '용산구': 'yongsan', '성동구': 'seongdong', '광진구': 'gwangjin', '동대문구': 'dongdaemun', '중랑구': 'jungnang', '성북구': 'seongbuk',
        '강북구': 'gangbuk', '도봉구': 'dobong', '노원구': 'nowon', '은평구': 'eunpyeong', '서대문구': 'seodaemun', '마포구': 'mapo', '양천구': 'yangcheon', '강서구': 'gangseo',
        '구로구': 'guro', '금천구': 'geumcheon', '영등포구': 'yeongdeungpo', '동작구': 'dongjak', '관악구': 'gwanak', '서초구': 'seocho', '강남구': 'gangnam', '송파구': 'songpa', '강동구': 'gangdong'}
ROADS = ('primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'primary_link', 'secondary_link', 'tertiary_link', 'trunk')

def weight(b):
    f = b['flags']; a = b['p'].area
    if f & F['PART'] or a < 30: return 0
    w = 0.0
    if f & F['H_EST']: w += 4
    elif f & F['H_GUESS']: w += 3 if a >= 60 else 1
    elif f & F['H_FL']: w += 0.5
    elif f & F['H_A16']: w += 0.2
    else: w += 0.3
    if f & F['AIR_MISS']: w += 1
    # 비닐하우스·창고·헛간은 덜 (첫 시험 지점이 내곡동 화훼단지 비닐하우스만 봤음), 키 큰 건물은 더 (거리에서 잘 보임)
    if b['kind'] in ('greenhouse', 'shed', 'hut', 'warehouse', 'industrial', 'garage', 'garages', 'kiosk', 'toilets'): w *= 0.15
    return w * min(2.0, max(0.5, b['h'] / 10))

def roads_for(tiles):
    keys = {(math.floor(int(k.split('_')[0]) * 1000 / 4000), math.floor(int(k.split('_')[1]) * 1000 / 4000)) for k in tiles}
    box = [(int(k.split('_')[0]) * 1000, int(k.split('_')[1]) * 1000) for k in tiles]
    tset = set(tiles)
    pts = []
    for i, j in keys:
        f = os.path.join(ROOT, 'data/seoul/region/osm-tiles', f'{i}_{j}.ndjson')
        if not os.path.exists(f): continue
        for line in open(f, encoding='utf8'):
            if '"type":"way"' not in line or '"highway"' not in line: continue
            o = json.loads(line); hw = o.get('tags', {}).get('highway')
            if hw not in ROADS or o['tags'].get('tunnel') == 'yes' or o['tags'].get('bridge') == 'yes' or o['tags'].get('layer', '0') not in ('0',): continue
            xy = [rvlib.to_local(g['lat'], g['lon']) for g in o.get('geometry') or []]
            if len(xy) < 2: continue
            ls = LineString(xy)
            for s in np.arange(0, ls.length, 25):
                q = ls.interpolate(s)
                if f'{math.floor(q.x / 1000)}_{math.floor(q.y / 1000)}' in tset: pts.append((q.x, q.y, hw))
    return pts

def plan(gu, N=16):
    A = json.load(open(os.path.join(ROOT, 'data/seoul/rapid/gu-tiles.json'), encoding='utf8'))
    tiles = A['gu'][gu]
    B = [b for k in tiles for b in rvlib.read_bin(k)]
    W = np.array([weight(b) for b in B])
    tree = shapely.STRtree([b['p'] for b in B])
    C = roads_for(tiles)
    print(gu, 'buildings', len(B), 'targets', int((W >= 1).sum()), 'road spots', len(C), flush=True)
    # 자리마다 보이는 건물 (15–70 m, 사이에 다른 바닥 없음)
    vis = []
    for x, z, hw in C:
        cam = Point(x, z)
        idx = tree.query(cam.buffer(70))
        seen = []
        for i in idx:
            i = int(i)
            if W[i] <= 0: continue
            p = B[i]['p']; d = p.distance(cam)
            if d < 12 or d > 70: continue
            # 바닥에서 가장 가까운 점까지 선이 다른 바닥을 뚫으면 안 보임
            q = shapely.ops.nearest_points(p, cam)[0]
            seg = LineString([(x, z), (q.x, q.y)])
            blk = [int(j) for j in tree.query(seg, predicate='intersects') if int(j) != i and B[int(j)]['p'].buffer(-0.5).intersects(seg)]
            if blk: continue
            el = math.degrees(math.atan2(B[i]['h'] - 2.65, d))
            if el > 70: continue
            seen.append((i, el))
        vis.append(seen)
    cov = np.zeros(len(B))
    chosen = []
    for n in range(N):
        best, bs = None, 0
        for c, seen in enumerate(vis):
            if any(math.hypot(C[c][0] - C[k][0], C[c][1] - C[k][1]) < 200 for k in chosen): continue
            s = sum(W[i] * (0.3 ** cov[i]) for i, _ in seen)
            if s > bs: best, bs = c, s
        if best is None: break
        chosen.append(best)
        for i, _ in vis[best]: cov[i] += 1
    pts = []
    for n, c in enumerate(chosen):
        x, z, hw = C[c]; lat, lon = rvlib.to_ll(x, z)
        seen = vis[c]
        up = any(el > 36 for _, el in seen)
        pts.append({'n': n + 1, 'lat': round(lat, 7), 'lon': round(lon, 7), 'x': round(x, 1), 'z': round(z, 1), 'road': hw, 'up': up,
                    'targets': len(seen), 'score': round(sum(W[i] for i, _ in seen), 1)})
    d = os.path.join(ROOT, 'refs/roadview/rapid', SLUG[gu]); os.makedirs(d, exist_ok=True)
    json.dump({'gu': gu, 'points': pts}, open(os.path.join(d, 'plan.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    print(gu, 'points', len(pts), 'up', sum(p['up'] for p in pts), 'targets', sum(p['targets'] for p in pts), flush=True)

if __name__ == '__main__':
    import shapely.ops
    gu = sys.argv[1]; N = int(sys.argv[2]) if len(sys.argv) > 2 else 16
    for g in (SLUG if gu == 'all' else [gu]): plan(g, N)
