# 두 판의 보도(cls 2) 차이 = 새 규칙(폭 1.2 m 미만 보도 조각 빼기)이 뺀 조각. 개수·면적과 항공 증거용 표본 목록
#  python -I sliver-diff.py <old out> <new out> <out.json> [--circle=x,z,r]
import sys, os, json, glob, argparse
import numpy as np, shapely
from shapely.geometry import Polygon, Point
sys.path.insert(0, os.path.dirname(__file__))
from decode import read_tile

def walk(d):
    ix = json.load(open(os.path.join(d, 'index.json'), encoding='utf8')); out = {}
    for f in glob.glob(os.path.join(d, '*.bin')):
        t = read_tile(f, ix); ps = []
        for p in t['polys']:
            if p['cls'] != 2: continue
            rs = [r[:, [0, -1]] if r.shape[1] > 2 else r for r in p['rings'] if len(r) >= 3]
            if rs:
                pg = Polygon(rs[0], rs[1:]).buffer(0)
                if not pg.is_empty: ps.append(pg)
        out[os.path.basename(f)] = shapely.union_all(ps) if ps else Polygon()
    return out

ap = argparse.ArgumentParser(); ap.add_argument('old'); ap.add_argument('new'); ap.add_argument('out'); ap.add_argument('--circle', default='')
a = ap.parse_args()
A, B = walk(a.old), walk(a.new)
C = None
if a.circle:
    cx, cz, cr = map(float, a.circle.split(',')); C = Point(cx, cz).buffer(cr)
items = []
for k, pa in A.items():
    pb = B.get(k, Polygon())
    d = pa.difference(pb.buffer(0.02))
    if C is not None: d = d.intersection(C)
    for q in shapely.get_parts(d):
        if q.area < 1.0: continue                      # 모서리 깎임(열기 연산) 부스러기는 셈 안 함
        L = q.length / 2; w = q.area / max(L, 1e-6)
        c = q.representative_point()
        items.append(dict(x=round(c.x, 2), z=round(c.y, 2), area=round(q.area, 1), len=round(L, 1), width=round(w, 2), tile=k))
items.sort(key=lambda t: -t['area'])
tot = sum(t['area'] for t in items)
json.dump(dict(n=len(items), area_m2=round(tot, 1), items=items), open(a.out, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print('removed pieces', len(items), 'area m2', round(tot, 1), 'median width', np.median([t['width'] for t in items]) if items else None)
