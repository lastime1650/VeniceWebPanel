# 시험판 검사 보기 만들기 (HD Z·땅 H 로 카메라 자리) → views.json
import sys, json, pickle, math, numpy as np
sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/structures')
from groundh import H, DATUM
from c5kread import read
from shapely.geometry import LineString, box, Point, Polygon
def links(nm, b, minlen):
    els = pickle.load(open(f'C:/VeniceWeb/data/seoul/structures-work/sub_{nm}.pkl', 'rb'))
    out = []
    for e in els:
        if e['lay'] != 'A2': continue
        for P in e['parts']:
            m = (P[:, 0] > b[0]) & (P[:, 0] < b[2]) & (P[:, 2] > b[1]) & (P[:, 2] < b[3])
            if m.sum() >= 2:
                Q = P[m]; L = np.linalg.norm(np.diff(Q[:, [0, 2]], axis=0), axis=1).sum()
                if L >= minlen: out.append(Q)
    return sorted(out, key=lambda q: -len(q))
def at(Q, s):
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(Q[:, [0, 2]], axis=0), axis=1))]
    return np.array([np.interp(s, d, Q[:, k]) for k in range(3)]), d[-1]
V = []
y = lambda p: float(p[1] - DATUM)
# 한남대교: 다리 위 차로
Q = links('hannam', (-9100, -2900, -8800, -2500), 250)[0]
p0, L = at(Q, 40); p1, _ = at(Q, 80); mid, _ = at(Q, L / 2)
V.append(dict(name='hn-drive', pos=[p0[0], y(p0) + 1.2, p0[2]], target=[p1[0], y(p1) + 1.2, p1[2]]))
V.append(dict(name='hn-top', pos=[mid[0] + 1, y(mid) + 380, mid[2] + 1], target=[mid[0], y(mid), mid[2]], fov=60))
t = (p1 - p0); t /= np.linalg.norm(t); n = np.array([t[2], 0, -t[0]])
cam = mid + n * 140 - t * 60
V.append(dict(name='hn-river', pos=[cam[0], -26.0 + 4, cam[2]], target=[mid[0], y(mid) - 6, mid[2]], fov=60))
cam2 = mid + n * 35 + t * 10
V.append(dict(name='hn-under', pos=[cam2[0], -26.0 + 2.5, cam2[2]], target=[mid[0] - n[0] * 30 - t[0] * 20, y(mid) - 5, mid[2] - n[2] * 30 - t[2] * 20], fov=70))
# 남단 둔치 (보행 1.6 m): 다리 밑
s_end, _ = at(Q, L - 15)
V.append(dict(name='hn-bank', pos=[s_end[0] + n[0] * 30, 1.6, s_end[2] + n[2] * 30], g=True, target=[s_end[0] - t[0] * 80, y(s_end) - 4, s_end[2] - t[2] * 80], fov=70))
# 영동1교
Q = links('yangjae', (-6770, 3000, -6700, 3170), 80)[0]
p0, L = at(Q, 5); p1, _ = at(Q, 45); mid, _ = at(Q, L / 2)
V.append(dict(name='yd-drive', pos=[p0[0], y(p0) + 1.2, p0[2]], target=[p1[0], y(p1) + 1.2, p1[2]]))
t = (p1 - p0); t /= np.linalg.norm(t); n = np.array([t[2], 0, -t[0]])
c = mid + n * 70
V.append(dict(name='yd-oblique', pos=[c[0], 6, c[2]], g=True, target=[mid[0], y(mid) - 3, mid[2]], fov=60))
c = mid + n * 25
V.append(dict(name='yd-under', pos=[c[0], 1.6, c[2]], g=True, target=[mid[0] - n[0] * 20, y(mid) - 5, mid[2] - n[2] * 20], fov=70))
V.append(dict(name='yd-top', pos=[mid[0] + 1, y(mid) + 260, mid[2] + 1], target=[mid[0], y(mid), mid[2]], fov=60))
# 보행 육교 (남부순환로)
fb = [(Polygon(g[0]).buffer(0), a) for k, g, a in read('N3A_A0063321') if k == 'poly']
fb = [f for f in fb if f[0].intersects(box(-7880, 1500, -6380, 3300))]
for i, (fp, a) in enumerate(fb[:3]):
    c = np.array(fp.centroid.coords[0])
    Q = links('yangjae', (c[0] - 70, c[1] - 70, c[0] + 70, c[1] + 70), 60)
    if not Q: continue
    q = Q[0]; d = np.linalg.norm(q[:, [0, 2]] - c, axis=1); k = np.argmin(d)
    tt = q[min(k + 1, len(q) - 1), [0, 2]] - q[max(k - 1, 0), [0, 2]]; tt /= np.linalg.norm(tt)
    cam = c - tt * 55
    V.append(dict(name=f'fb{i}-road', pos=[cam[0], 1.2, cam[1]], g=True, target=[c[0], 4.5, c[1]], gt=True, fov=60))
    V.append(dict(name=f'fb{i}-oblique', pos=[c[0] + 40, 25, c[1] + 40], g=True, target=[c[0], 3, c[1]], gt=True, fov=60))
# 옹벽: 가장 긴 것
rw = [(LineString(P), a) for k, g, a in read('N3L_F0030000') for P in g if len(P) >= 2]
rw = [r for r in rw if r[0].within(box(-7880, 1500, -6380, 3300))]
r = max(rw, key=lambda r: r[0].length)[0]
c = np.array(r.interpolate(0.5, normalized=True).coords[0]); q = np.array(r.interpolate(0.52, normalized=True).coords[0]) - c
q /= np.linalg.norm(q); nn = np.array([q[1], -q[0]])
lo = nn if H(*(c + nn * 5)) < H(*(c - nn * 5)) else -nn
cam = c + lo * 18
V.append(dict(name='rw-eye', pos=[cam[0], 1.6, cam[1]], g=True, target=[c[0], 2, c[1]], gt=True, fov=60))
json.dump(V, open(sys.argv[1], 'w'), indent=1)
print(len(V), 'views')
