# 공원·광장 시설물 위 표고점이 혹을 만드는지 (오케스트레이터 2026-12-14): 감사 목록(혹·외톨이 표고점 극값) 중 OSM 시설 면 안 (leisure pitch·playground·track·sports_centre·marina·slipway, amenity parking, man_made pier)
#  + 그 면 안 표고점(풀이에 쓰는 것) 수. python -I -X utf8 facbumps.py <audit.lists.json> <out.json>
import sys, os, json, numpy as np, shapely
from shapely.geometry import Polygon
L = json.load(open(sys.argv[1], encoding='utf8')); O = json.load(open('data/seoul/ground/river/osm-river.json', encoding='utf8'))
FAC = lambda t: t.get('leisure') in ('pitch', 'playground', 'track', 'sports_centre', 'marina', 'slipway') or t.get('amenity') == 'parking' or t.get('man_made') == 'pier'
polys = [Polygon(a['rings'][0], a['rings'][1:]).buffer(0) for a in O['areas'] if FAC(a['tags']) and len(a['rings'][0]) >= 4]
U = shapely.union_all([p for p in polys if not p.is_empty]); shapely.prepare(U)
P = np.load('data/seoul/ground/work/ngii_pts.npz'); dk = ~np.load('data/seoul/ground/work/ngii_drop.npy'); sp = (P['kind'] == 1) & dk
sin = shapely.contains_xy(U, P['x'][sp], P['z'][sp])
b = [q for q in L['bumps'] if shapely.contains_xy(U, q[1], q[2])]; e = [q for q in L['spotExtrema'] if q[4] == 'land' and shapely.contains_xy(U, q[1], q[2])]
rep = {'facilityPolygons': len(polys), 'spotsInFacilities': int(sin.sum()), 'bumpsInFacilities': len(b), 'bumpsTotal': len(L['bumps']), 'spotExtremaInFacilities': len(e),
       'spotExtremaLandTotal': sum(1 for q in L['spotExtrema'] if q[4] == 'land'), 'bumps': b[:100], 'spotExtrema': e[:100]}
json.dump(rep, open(sys.argv[2], 'w', encoding='utf8'), ensure_ascii=False, indent=1); print({k: v for k, v in rep.items() if not isinstance(v, list)})
