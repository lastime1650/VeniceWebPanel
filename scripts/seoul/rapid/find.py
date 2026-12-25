# 건물 찾기 (손 고침용): 지도 미터 x z 둘레의 신속 건물 → src·높이·종류·판정
#  python scripts/seoul/rapid/find.py <x> <z> [반경 m=15] [--level 13]
#  검토 그림 위 자리는 review.py --grid 로 50 m 격자(지도 미터)를 그려서 읽음
import os, sys, json, math
sys.path.insert(0, os.path.dirname(__file__))
from merge import merge_tile, F_AIR_OK, F_AIR_MISS, F_H_GUESS, F_H_A16, F_H_FL, F_H_OSM, F_FP_VW, F_FP_OSM
from shapely.geometry import Point
x, z = float(sys.argv[1]), float(sys.argv[2])
r = float(sys.argv[3]) if len(sys.argv) > 3 and not sys.argv[3].startswith('--') else 15.0
key = f'{math.floor(x / 1000)}_{math.floor(z / 1000)}'
recs, _ = merge_tile(key)
P = Point(x, z)
for b in sorted([b for b in recs if b['p'].distance(P) <= r], key=lambda b: b['p'].distance(P)):
    f = b['flags']
    src = 'vw' if f & F_FP_VW else 'osm'
    hs = 'A16' if f & F_H_A16 else 'floors' if f & F_H_FL else 'osm' if f & F_H_OSM else 'guess'
    print(json.dumps({'tile': key, 'src': b['src'], 'fp': src, 'h': round(b['h'], 1), 'hFrom': hs, 'kind': b['kind'], 'fl': b['fl'], 'year': b['year'], 'name': b['name'],
                      'in': b.get('in'), 'dist': round(b['p'].distance(P), 1), 'c': [round(b['cx'], 1), round(b['cz'], 1)], 'area': round(b['p'].area)}, ensure_ascii=False))
