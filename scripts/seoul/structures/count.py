# 설계용 서울 개수: NGII 1:5,000 + HD A3 겹침
import sys, json, collections, pickle, numpy as np
sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/structures')
from c5kread import read
from shapely.geometry import Polygon, LineString
from shapely.strtree import STRtree
C = collections.Counter
def plen(g): return sum(np.linalg.norm(np.diff(P, axis=0), axis=1).sum() for P in g)
def poly(g):
    try: return Polygon(g[0], g[1:]).buffer(0)
    except Exception: return None
R = {}
br = read('N3A_A0070000')
R['bridge_c5k'] = dict(n=len(br), kind=C(r['KIND'] for _, _, r in br), scls=C(r['SCLS'] for _, _, r in br),
                       named=sum(1 for _, _, r in br if r['NAME'].strip()), han=sum(1 for _, _, r in br if r['RVNM'].strip() == '한강'))
oc = read('N3A_A0090000'); R['overcross_c5k'] = dict(n=len(oc), divi=C(r['DIVI'] for _, _, r in oc))
tn = read('N3A_A0110020'); R['tunnel_c5k'] = dict(n=len(tn), scls=C(r['SCLS'] for _, _, r in tn))
te = read('N3L_A0123373'); R['tunnel_mouth_c5k'] = len(te)
fb = read('N3A_A0063321'); R['footbridge_c5k'] = dict(n=len(fb), type=C(r['TYPE'] for _, _, r in fb))
rw = read('N3L_F0030000'); R['retaining_wall_c5k'] = dict(n=len(rw), km=round(sum(plen(g) for _, g, _ in rw) / 1000, 1), divi=C(r['DIVI'] for _, _, r in rw), scls=C(r['SCLS'] for _, _, r in rw))
rc = read('N3L_E0020000'); d = collections.defaultdict(float)
for _, g, r in rc: d[r['SCLS']] += plen(g)
R['river_centre_c5k_km'] = {k: round(v / 1000, 1) for k, v in d.items()}
for code in ('N3A_E0010001', 'N3A_E0032111', 'N3A_E0052114'):
    a = read(code); ar = sum((poly(g).area if poly(g) else 0) for _, g, _ in a)
    R[code] = dict(n=len(a), km2=round(ar / 1e6, 2))
# HD A3 구조물 다각형과 NGII 교량·입체교차 겹침
import pickle
els = pickle.load(open('C:/VeniceWeb/data/seoul/hdroads-work/elements.pkl', 'rb'))
hd = [(e['attr'].get('RoadType'), poly([P[:, [0, 2]] for P in e['parts']])) for e in els if e['lay'] == 'A3' and e['attr'].get('RoadType') in ('2', '3', '4', '5')]
hd = [(t, p) for t, p in hd if p is not None and not p.is_empty]
tree = STRtree([p for _, p in hd])
def cov(items):
    hit = C(); miss = 0
    for _, g, r in items:
        p = poly(g)
        if p is None or p.is_empty: continue
        ii = tree.query(p, predicate='intersects')
        if len(ii): hit.update(set(hd[i][0] for i in ii))
        else: miss += 1
    return dict(hit_by_hd_type=hit, no_hd=miss)
R['bridge_vs_hd'] = cov(br); R['overcross_vs_hd'] = cov(oc); R['tunnel_vs_hd'] = cov(tn)
# HD C3 길이 (구조물 다각형 안)
from shapely.geometry import MultiPolygon
from shapely.ops import unary_union
U = {t: unary_union([p for tt, p in hd if tt == t]) for t in ('2', '3', '4', '5')}
c3 = collections.defaultdict(float)
for e in els:
    if e['lay'] != 'C3': continue
    for P in e['parts']:
        if len(P) < 2: continue
        L = LineString(P[:, [0, 2]])
        for t, u in U.items():
            if L.intersects(u): c3[(t, e['attr'].get('Type'))] += L.intersection(u).length
R['hd_c3_in_struct_km'] = {f'{t}/{ty}': round(v / 1000, 1) for (t, ty), v in sorted(c3.items())}
R['hd_struct_area_km2'] = {t: round(u.area / 1e6, 3) for t, u in U.items()}
json.dump(R, open('C:/VeniceWeb/data/seoul/structures-work/counts.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1, default=str)
print(json.dumps(R, ensure_ascii=False, indent=1, default=str))
