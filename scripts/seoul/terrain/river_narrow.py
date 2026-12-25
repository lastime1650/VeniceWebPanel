# 격자(5 m)보다 가는 물길 목록 (terrain-river, 2026-12-14 오케스트레이터): NGII 물 면 중 폭 < 10 m 조각
#  1 km 타일마다 1 m 래스터 → 반지름 5 m 원판 열림에 사라지는 물 = 폭 < 10 m. 조각마다 폭 = 2 × 거리 변환 (뼈대 근사: 국소 최댓값), 길이 ≈ 넓이 / 폭 중앙값.
#  하천 이름 = 30 m 안 NGII 이름 있는 중심선(E002). → data/seoul/ground/river/narrow.json + refs/terrain/river/narrow-map.png
#  RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/river_narrow.py
import sys, os, json, math, pickle, collections
import numpy as np
from scipy import ndimage
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
import shapely
from shapely.geometry import LineString
W = pickle.load(open(os.path.join(RWORK, 'water_polys.pkl'), 'rb'))['W']; shapely.prepare(W)
lines = [];
for k, gg, a in c5k('N3L_E0020000'):
    nm = (a.get('NAME', '') or '').strip()
    for P in gg:
        if len(P) >= 2: lines.append((LineString(P), nm))
LT = shapely.STRtree([l for l, n in lines])
disk = np.hypot(*np.mgrid[-5:6, -5:6]) <= 5
pieces = []
b = W.bounds
for tz in range(math.floor(b[1] / 1000), math.floor(b[3] / 1000) + 1):
    for tx in range(math.floor(b[0] / 1000), math.floor(b[2] / 1000) + 1):
        box = shapely.box(tx * 1000, tz * 1000, tx * 1000 + 1000, tz * 1000 + 1000)
        if not W.intersects(box): continue
        G = Grid(tx * 1000, tz * 1000, tx * 1000 + 1000, tz * 1000 + 1000, S=1.0)
        M = G.rasterize(W.intersection(box.buffer(20)))
        if not M.any(): continue
        nar = M & ~ndimage.binary_opening(M, disk)
        nar = ndimage.binary_opening(nar, np.ones((2, 2), bool))
        lab, n = ndimage.label(nar, np.ones((3, 3), bool))
        if not n: continue
        D = ndimage.distance_transform_edt(M)
        for c, sl in enumerate(ndimage.find_objects(lab), 1):
            m = lab[sl] == c; area = int(m.sum())
            if area < 30: continue
            d = D[sl][m]; mx = ndimage.maximum_filter(np.where(m, D[sl], 0), 3)[m]
            ridge = d[d >= mx - 1e-6]; w = 2 * ridge
            j, i = np.nonzero(m); x = G.x0 + (i + sl[1].start) * 1.0; z = G.z0 + (j + sl[0].start) * 1.0
            cx, cz = float(x.mean()), float(z.mean())
            if not (tx * 1000 <= cx < tx * 1000 + 1000 and tz * 1000 <= cz < tz * 1000 + 1000): continue   # 타일 경계 덧댐 중복 빼기
            hit = LT.query(shapely.box(x.min() - 30, z.min() - 30, x.max() + 30, z.max() + 30))
            nm = ''
            if len(hit):
                ds = [(shapely.distance(lines[h][0], shapely.Point(cx, cz)), lines[h][1]) for h in hit]
                ds = [q for q in ds if q[1]]; nm = min(ds)[1] if ds else ''
            wm = float(np.median(w)) if len(w) else 0.0
            la, lo = ll(cx, cz)
            pieces.append(dict(tile=f'{tx}_{tz}', river=nm, lat=round(float(la), 5), lon=round(float(lo), 5), area_m2=area, width_med=round(wm, 1), width_p90=round(float(np.percentile(w, 90)), 1) if len(w) else 0,
                               length_m=round(area / max(wm, 1.0), 0), x=round(cx, 1), z=round(cz, 1)))
tot = sum(p['length_m'] for p in pieces)
by = collections.defaultdict(lambda: [0, 0.0]); hist = collections.Counter()
for p in pieces:
    by[p['river'] or '(이름 없음)'][0] += 1; by[p['river'] or '(이름 없음)'][1] += p['length_m']
    hist[f"{int(p['width_med'] // 2) * 2}–{int(p['width_med'] // 2) * 2 + 2} m"] += 1
out = dict(rule='NGII 물 면 (E0032111 ∪ E0052114 ∪ E001∩토지피복) 중 반지름 5 m 원판 열림에 사라지는 부분 = 폭 < 10 m, 1 m 래스터. 30 m² 넘는 조각만. 지금 5 m 격자로는 물 면·도랑을 못 그림 (넓혀 그리지 않음 — 오케스트레이터 2026-12-14). 나중에 실제 폭 물길 그물로 짓는다.',
           pieces=len(pieces), totalLength_km=round(tot / 1000, 1), widthHist=dict(sorted(hist.items(), key=lambda kv: float(kv[0].split('–')[0]))),
           byRiver=sorted([dict(river=k, pieces=v[0], length_m=round(v[1])) for k, v in by.items()], key=lambda d: -d['length_m']), list=pieces)
json.dump(out, open(os.path.join(RWORK, 'narrow.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print(json.dumps({k: v for k, v in out.items() if k not in ('list', 'byRiver')}, ensure_ascii=False)); print(out['byRiver'][:15])
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
plt.rcParams['font.family'] = 'Malgun Gothic'
fig, ax = plt.subplots(figsize=(16, 13))
for g in shapely.get_parts(W):
    if g.area > 2e4:
        xs, zs = g.exterior.xy; ax.fill(xs, zs, color='lightblue', lw=0)
xs = np.array([p['x'] for p in pieces]); zs = np.array([p['z'] for p in pieces]); ws = np.array([p['width_med'] for p in pieces]); ls_ = np.array([p['length_m'] for p in pieces])
sc = ax.scatter(xs, zs, c=ws, s=np.clip(ls_ / 20, 2, 60), cmap='viridis_r', vmin=0, vmax=10)
plt.colorbar(sc, ax=ax, fraction=.03, label='폭 중앙값 [m]')
ax.set_aspect('equal'); ax.invert_yaxis(); ax.set_title(f'폭 < 10 m NGII 물길 {len(pieces)} 조각, 총 {tot / 1000:.1f} km (점 크기 = 길이) — 5 m 격자로 못 그리는 물')
plt.tight_layout(); plt.savefig(os.path.join(ROOT, 'refs/terrain/river/narrow-map.png'), dpi=60)
