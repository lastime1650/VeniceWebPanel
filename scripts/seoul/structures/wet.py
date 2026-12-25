# 젖은 물길 면 = 1:5,000 실폭하천(E001) ∩ 환경부 세분류 토지피복 711 하천·712 호소 (메인 2026-12-12, 지형 세션과 같은 범위)
#  → data/seoul/structures-work/wet_water.pkl : [(polygon, e001_index)]   (둔치·제방 비탈은 빠짐)
import sys, os, pickle
sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/terrain'); sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.chdir('C:/VeniceWeb')
import dtm
from c5kread import read
from shapely.geometry import Polygon
from shapely.strtree import STRtree
from shapely.ops import unary_union
W = dtm.wet_me()
# 토지피복은 다리 상판 밑을 하천이 아니라 교통시설로 칠함 → 다리 밑마다 물에 구멍. 1:5,000 교량 면 안에서만 메움 (닫기 28 m)
BR = unary_union([Polygon(g[0], g[1:]).buffer(0) for k, g, a in read('N3A_A0070000') if k == 'poly'])
fill = W.buffer(28, join_style=2).buffer(-28, join_style=2).intersection(BR)   # 다리 폭 ≤ 56 m 의 틈만 (둔치는 더 넓어 안 메워짐)
print('bridge-gap fill km2', round(fill.difference(W).area / 1e6, 3))
W = W.union(fill)
E = [Polygon(g[0], g[1:]).buffer(0) for k, g, a in read('N3A_E0010001') if k == 'poly']
out = []
for i, p in enumerate(E):
    if p.is_empty: continue
    q = p.intersection(W)
    for g in getattr(q, 'geoms', [q]):
        if g.geom_type == 'Polygon' and g.area > 20: out.append((g, i))
pickle.dump(out, open('C:/VeniceWeb/data/seoul/structures-work/wet_water.pkl', 'wb'))
print(len(E), 'E001 ->', len(out), 'wet pieces', round(sum(g.area for g, _ in out) / 1e6, 2), 'km2 (E001', round(sum(p.area for p in E) / 1e6, 2), ')')
