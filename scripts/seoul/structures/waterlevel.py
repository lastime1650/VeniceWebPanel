# 서울 하천 수면 높이 고정본 (v2, 메인 2026-12-12):
#  - 범위: 젖은 물길 = 1:5,000 실폭하천(E001) ∩ 환경부 토지피복 711·712 (wet.py → wet_water.pkl). 둔치·제방은 NaN.
#  - 한강: 한강홍수통제소 실시간 해발수위를 관측소 다리 x 로 이음, 잠실수중보 위·아래 (build.han_level).
#  - 다른 하천: 이름 있는 실폭 중심선(E002 RCT001)을 따라 5 m 마다 가로선 → 젖은 면 양쪽 물가의 땅 높이 중 낮은 값 (둑의 낮은 땅)
#      → 21 점 이동 중앙값 → 하류로만 내려가게 (두 방향 중 덜 고치는 쪽) → − 0.5 m → 그 자리 물가 땅보다 0.3–1.0 m 아래로 자름.
#      마디는 가까운 같은 하천 중심선 점 (60 m 안) 의 값, 없으면 그 조각 물가 땅 p20 − 0.5.
#  - 이름 없는 조각: 물가 땅 p20 − 0.5.
#  → data/seoul/structures-work/water_level.npz : '<tx>_<tz>' 201×201 float32 (지형 타일 마디, y = 고도 − 29.24, 물 밖 NaN)
#  python -I waterlevel.py
import sys, os, math, pickle, json, numpy as np
# 수면은 하천 바닥을 낮추기 전 지형에서만 뽑음 (지형 세션과 약속: public/seoul-ground 는 낮춘 뒤라 쓰지 않음)
os.environ.setdefault('GROUND_DIR', 'C:/VeniceWeb/data/seoul/ground/work/base-hdfit')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build import c5k, H, DATUM, han_level, WORK, _HAN as _H
import shapely
from shapely.geometry import Polygon, LineString, Point
from shapely.ops import unary_union, linemerge
from shapely.strtree import STRtree
from scipy.spatial import cKDTree
from scipy.ndimage import median_filter
from collections import defaultdict

wet = pickle.load(open(WORK + '/wet_water.pkl', 'rb'))          # [(polygon, e001 index)]
rc = [(LineString(P), a.get('NAME', '').strip()) for k, g, a in c5k('N3L_E0020000') for P in g if len(P) >= 2 and a['SCLS'] == 'E0022115']
rtree = STRtree([l for l, _ in rc])
byname = defaultdict(list); lone = []
for p, ei in wet:
    L = defaultdict(float)
    for i in rtree.query(p.buffer(5)):
        l, nm = rc[i]
        if nm: L[nm] += l.intersection(p.buffer(5)).length
    if L and max(L.values()) > 5: byname[max(L, key=L.get)].append(p)
    else: lone.append(p)
print(len(wet), 'wet pieces,', len(byname), 'named rivers,', len(lone), 'unnamed', flush=True)


def edge_ground(g, step=5.0):
    R = np.vstack([np.asarray(shapely.segmentize(r, step).coords) for r in [g.exterior] + list(g.interiors)])
    return R, H(R[:, 0], R[:, 1])


levels = []   # (polygon, yfun)
stats = defaultdict(list)
han_level()
print('한강 관측소', _H['dn'], _H['up'], 'weir x', round(_H['xw'], 1), flush=True)
for nm, ps in byname.items():
    U = unary_union(ps)
    if nm == '한강':
        levels.append((U, lambda x, z: han_level(np.atleast_1d(np.asarray(x, float))), 1)); continue
    ER, EH = [], []
    for g in getattr(U, 'geoms', [U]):
        R, h = edge_ground(g); ER.append(R); EH.append(h)
    ER = np.vstack(ER); EH = np.concatenate(EH); ekd = cKDTree(ER)
    lines = unary_union([l for l, n in rc if n == nm])
    if lines.geom_type == 'MultiLineString': lines = linemerge(lines)
    lines = [l for l in getattr(lines, 'geoms', [lines]) if l.geom_type == 'LineString' and l.length >= 20]
    SP, PR, BK = [], [], []
    for spine in lines:
        ss = np.arange(0, spine.length + 0.1, 5.0)
        sp = np.array([spine.interpolate(s).coords[0] for s in ss])
        bank = np.full(len(sp), np.nan)
        for k, p in enumerate(sp):
            # 물가 땅: 이 점에서 25 m 안 물가 점들을 진행 방향 왼쪽·오른쪽으로 나눠 각각 가장 가까운 점의 땅 → 둘 중 낮은 값
            ix = ekd.query_ball_point(p, 25)
            if not ix: continue
            t = sp[min(k + 1, len(sp) - 1)] - sp[max(k - 1, 0)]; t /= np.linalg.norm(t) + 1e-9
            d = ER[ix] - p; side = d[:, 0] * t[1] - d[:, 1] * t[0]; dist = np.linalg.norm(d, axis=1)
            v = []
            for sgn in (1, -1):
                m = (side * sgn) > 0
                if m.any(): v.append(EH[np.array(ix)[m][np.argmin(dist[m])]])
            bank[k] = min(v) if v else np.nan
        ok = ~np.isnan(bank)
        if ok.sum() < 2: continue
        bank = np.interp(ss, ss[ok], bank[ok])
        sm = median_filter(bank, 21, mode='nearest')
        a = np.minimum.accumulate(sm); b = np.minimum.accumulate(sm[::-1])[::-1]   # a: 시작이 상류, b: 끝이 상류
        mono = a if np.abs(a - sm).sum() <= np.abs(b - sm).sum() else b
        lvl = mono - 0.5
        lvl = np.clip(lvl, bank - 1.0, bank - 0.3)                                  # 그 자리 물가 땅보다 0.3–1.0 m 아래
        SP.append(sp); PR.append(lvl); BK.append(bank)
    if not SP:
        lone.extend(getattr(U, 'geoms', [U])); continue
    sp = np.vstack(SP); pr = np.concatenate(PR); skd = cKDTree(sp)
    def yf(x, z, skd=skd, pr=pr, U=U):
        x = np.atleast_1d(x); z = np.atleast_1d(z)
        d, i = skd.query(np.c_[x, z]); v = pr[i].astype(float)
        v[d > 60] = np.nan
        return v
    levels.append((U, yf, 0))
    stats['bank_minus_level'].append(np.concatenate(BK) - pr)
for p in lone:
    R, h = edge_ground(p)
    lvl = float(np.nanpercentile(h, 20)) - 0.5
    levels.append((p, lambda x, z, lvl=lvl: np.full(np.shape(np.atleast_1d(x)), lvl), 0))
import hashlib, time
_src = dict(han='한강홍수통제소 실시간 해발수위 (공개, han-levels.json): ' + json.dumps(json.load(open(WORK + '/han-levels.json', encoding='utf8'))['stations'], ensure_ascii=False),
            weir='잠실수중보 x = OSM waterway=weir (잠실대교 옆, 이름 없음)',
            ground='낮추기 전 지형 ' + os.environ['GROUND_DIR'] + ' (index md5 ' + hashlib.md5(open(os.environ['GROUND_DIR'] + '/index.json', 'rb').read()).hexdigest()[:8] + ') — public/seoul-ground 는 안 씀',
            wet='E001 ∩ 환경부 토지피복 711·712 (+ 1:5,000 교량 면 안 ≤ 56 m 틈 메움), wet_water.pkl',
            builtAt=time.strftime('%Y-%m-%dT%H:%M:%S'), script='scripts/seoul/structures/waterlevel.py')
out = {'datum': np.float32(DATUM), 'step': np.float32(5.0), 'n': np.int32(201), 'meta': np.array(json.dumps(_src, ensure_ascii=False))}
tiles = defaultdict(lambda: np.full((201, 201), np.nan, np.float32))
prio = defaultdict(lambda: np.zeros((201, 201), np.int8))
for U, yf, pr_ in levels:
    for g in getattr(U, 'geoms', [U]):
        x0, z0, x1, z1 = g.bounds
        for tx in range(math.floor(x0 / 1000), math.floor(x1 / 1000) + 1):
            for tz in range(math.floor(z0 / 1000), math.floor(z1 / 1000) + 1):
                xs = tx * 1000 + np.arange(201) * 5.0; zs = tz * 1000 + np.arange(201) * 5.0
                X, Z = np.meshgrid(xs, zs)
                m = shapely.contains_xy(g, X, Z)
                if not m.any(): continue
                T = tiles[(tx, tz)]; P = prio[(tx, tz)]
                v = np.asarray(yf(X[m], Z[m]), np.float32)
                if pr_ == 0: v = np.where(np.isnan(v), v, np.fmax(v, np.asarray(han_level(X[m]), np.float32)))   # 지류는 한강 수면보다 낮을 수 없음 (모두 한강으로 흘러듦)
                cur = T[m]; cp = P[m]
                # 한강 (관측소 값) 이 늘 이김; 나머지끼리는 낮은 값
                new_ = np.where(np.isnan(cur), v, np.where(cp > pr_, cur, np.where(pr_ > cp, v, np.fmin(cur, v))))
                T[m] = new_; P[m] = np.where(np.isnan(v), cp, np.maximum(cp, pr_))
# 보고: 마디 땅 − 수면 분포 (한강 제외 / 한강)
G = defaultdict(list)
for (tx, tz), T in tiles.items():
    out[f'{tx}_{tz}'] = T
    j, i = np.nonzero(~np.isnan(T))
    if not len(i): continue
    X = tx * 1000 + i * 5.0; Z = tz * 1000 + j * 5.0
    G['all'].append(H(X, Z) - T[j, i])
np.savez_compressed(WORK + '/water_level.npz', **out)
d = np.concatenate(G['all']); bm = np.concatenate(stats['bank_minus_level']) if stats['bank_minus_level'] else np.array([0.0])
rep = dict(tiles=len(tiles), nodes=int(d.size),
           ground_minus_water=dict(zip(['p1', 'p5', 'p25', 'p50', 'p75', 'p95', 'p99', 'max'], [round(float(v), 2) for v in np.r_[np.nanpercentile(d, [1, 5, 25, 50, 75, 95, 99]), np.nanmax(d)]])),
           over_10m=int(np.sum(d > 10)), over_3m=int(np.sum(d > 3)),
           stream_bank_minus_level=dict(zip(['p1', 'p50', 'p99'], [round(float(v), 2) for v in np.nanpercentile(bm, [1, 50, 99])])))
json.dump(rep, open(WORK + '/water_level_report.json', 'w'), indent=1)
print(json.dumps(rep, ensure_ascii=False))
