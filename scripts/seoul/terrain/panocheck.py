# 거리뷰 파노 고도로 땅 검사 (새 촬영 없음): 노면 y = 고도 − 25.704 (양재 지상 파노 92 곳 − HD 노면, 카메라 높이 포함) − datum.
# 땅 + 0.10 (찻길) 과 비교. 지하 파노(고도가 둘레 HD 보다 3 m 넘게 낮음)는 뺌. 절대값보다 구역 안 퍼짐(IQR)·큰 어긋남 목록이 핵심.
# python -I -X utf8 panocheck.py <타일 폴더> [out.json]
import sys, os, json, math, glob, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from tileread import read_tile
ORIGIN = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(ORIGIN[0])); KZ = 110574; OFF = 25.704; DATUM = 29.24
d = sys.argv[1]; cache = {}
def g(x, z):
    k = (math.floor(x / 1000), math.floor(z / 1000))
    if k not in cache:
        p = f'{d}/{k[0]}_{k[1]}.bin'; cache[k] = read_tile(p) if os.path.exists(p) else None
    if cache[k] is None: return float('nan')
    ox, oz, n, st, h = cache[k]; fx = (x - ox) / st; fz = (z - oz) / st; i = min(n - 2, int(fx)); j = min(n - 2, int(fz)); u = fx - i; v = fz - j
    return (h[j, i] * (1 - u) + h[j, i + 1] * u) * (1 - v) + (h[j + 1, i] * (1 - u) + h[j + 1, i + 1] * u) * v
H = np.load('data/seoul/ground/work/hdmap_pts.npz'); from scipy.spatial import cKDTree
hk = H['sk'] != 1; ht = cKDTree(np.c_[H['x'][hk], H['z'][hk]]); hh = H['h'][hk]
out = {}
for f in sorted(glob.glob('refs/roadview/*/captures.json')):
    area = f.replace('\\', '/').split('/')[-2]; C = json.load(open(f, encoding='utf8')); C = list(C.values()) if isinstance(C, dict) else C
    try: pf = json.load(open(f'refs/roadview/{area}/posefix.json', encoding='utf8'))
    except Exception: pf = {}
    rows = []
    for e in C:
        if not isinstance(e, dict) or not e.get('altitude'): continue
        x = (e['lon'] - ORIGIN[1]) * KX; z = -(e['lat'] - ORIGIN[0]) * KZ
        k = next((q for q in pf if e['id'].startswith(q)), None)
        if k: x += pf[k].get('dx', 0); z += pf[k].get('dz', 0)
        road = e['altitude'] - OFF - DATUM
        dd, ii = ht.query([x, z], k=5, distance_upper_bound=8); ok = np.isfinite(dd)
        hdy = float(np.median(hh[ii[ok]])) - DATUM if ok.any() else None
        if hdy is not None and road < hdy - 3: continue                      # 지하
        gy = g(x, z) + 0.10
        rows.append({'id': e['id'][:8], 'x': round(x, 1), 'z': round(z, 1), 'road': round(road, 2), 'ground+0.1': round(gy, 2), 'res': round(gy - road, 2), 'hd': None if hdy is None else round(hdy, 2)})
    r = np.array([q['res'] for q in rows if np.isfinite(q['res'])])
    med = float(np.median(r)); dev = r - med
    out[area] = {'n': len(r), 'median': round(med, 2), 'iqr': round(float(np.percentile(r, 75) - np.percentile(r, 25)), 2), 'absDevP90': round(float(np.percentile(np.abs(dev), 90)), 2), 'over1m': int((np.abs(dev) > 1).sum()),
                 'worst': sorted(rows, key=lambda q: -abs(q['res'] - med))[:8]}
    print(area, json.dumps({k: v for k, v in out[area].items() if k != 'worst'}))
sys.path.insert(0, 'scripts/seoul/terrain'); import stamp; out['ground'] = stamp.of(d)
if len(sys.argv) > 2: json.dump(out, open(sys.argv[2], 'w', encoding='utf8'), ensure_ascii=False, indent=1)
