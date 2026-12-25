# OSM 식생 면 뽑기 (식생 세션): data/seoul/region/osm-tiles/*.ndjson (south-korea-latest.osm.pbf 를 나눈 것, © OpenStreetMap contributors, ODbL)
#  → data/seoul/veg-work/osm-veg.json  [{id, cls, name, tags, rings:[[[x,z]…] 바깥, [안 고리]…] …}]   (지도 좌표 = region.mjs proj)
#  python -I scripts/seoul/vegetation/osm-veg.py
import sys, os, json, glob, math
from shapely.geometry import Polygon, MultiPolygon, LineString
from shapely.ops import polygonize, unary_union, linemerge

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
SRC = os.path.join(ROOT, 'data', 'seoul', 'region', 'osm-tiles')
OUT = os.path.join(ROOT, 'data', 'seoul', 'veg-work'); os.makedirs(OUT, exist_ok=True)
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
def proj(lat, lon): return ((lon - 127.115) * KX, -(lat - 37.5025) * KZ)

# 분류 (자료가 말하는 것만):
#  forest  숲 (landuse=forest, natural=wood) — leaf_type 있으면 그대로 (broadleaved / needleleaved / mixed)
#  scrub   덤불 (natural=scrub|heath)
#  grass   잔디·풀밭 (landuse=grass|meadow|village_green, natural=grassland, leisure=golf_course 안 fairway 는 golf=*)
#  golf    골프장 (leisure=golf_course) — 안쪽 golf=fairway/green/rough 가 있으면 그것이 이김
#  park    공원 경계 (leisure=park|garden) — 식생이라는 뜻은 아님: 안쪽 식생 면·항공 판독으로만 채움
#  farm    논밭 (landuse=farmland|orchard|allotments|vineyard|plant_nursery) — NGII 경지계가 이김
#  wetland 습지 (natural=wetland)
#  flowerbed 화단 (landuse=flowerbed)
def classify(t):
    lu, na, le, go = t.get('landuse'), t.get('natural'), t.get('leisure'), t.get('golf')
    if lu == 'forest' or na == 'wood': return 'forest'
    if na in ('scrub', 'heath'): return 'scrub'
    if go in ('fairway', 'green', 'tee', 'rough', 'driving_range'): return 'grass'
    if lu in ('grass', 'meadow', 'village_green') or na == 'grassland': return 'grass'
    if lu == 'flowerbed': return 'flowerbed'
    if na == 'wetland': return 'wetland'
    if lu in ('farmland', 'orchard', 'allotments', 'vineyard', 'plant_nursery'): return 'farm'
    if le == 'golf_course': return 'golf'
    if le in ('park', 'garden', 'nature_reserve'): return 'park'
    return None
KEEP = ('landuse', 'natural', 'leisure', 'golf', 'leaf_type', 'leaf_cycle', 'wood', 'species', 'genus', 'surface', 'wetland', 'name', 'crop', 'trees')

def rings_of(geom):
    out = []
    polys = [geom] if isinstance(geom, Polygon) else list(getattr(geom, 'geoms', []))
    for p in polys:
        if p.is_empty or p.area < 4: continue
        r = [[[round(x, 2), round(z, 2)] for x, z in p.exterior.coords[:-1]]]
        for h in p.interiors: r.append([[round(x, 2), round(z, 2)] for x, z in h.coords[:-1]])
        out.append(r)
    return out

seen = set(); feats = []; skipped = 0
for fn in sorted(glob.glob(os.path.join(SRC, '*.ndjson'))):
    for line in open(fn, encoding='utf8'):
        if '"landuse"' not in line and '"natural"' not in line and '"leisure"' not in line and '"golf"' not in line: continue
        e = json.loads(line)
        if e['type'] == 'node': continue
        key = (e['type'], e['id'])
        if key in seen: continue
        t = e.get('tags') or {}
        cls = classify(t)
        if not cls: continue
        seen.add(key)
        try:
            if e['type'] == 'way':
                g = e.get('geometry') or []
                pts = [proj(p['lat'], p['lon']) for p in g if p]
                if len(pts) < 4 or pts[0] != pts[-1]: skipped += 1; continue
                geom = Polygon(pts).buffer(0)
            else:
                if t.get('type') not in ('multipolygon', None): pass
                outer, inner = [], []
                for m in e.get('members', []):
                    if m.get('type') != 'way' or not m.get('geometry'): continue
                    ls = [proj(p['lat'], p['lon']) for p in m['geometry'] if p]
                    if len(ls) < 2: continue
                    (inner if m.get('role') == 'inner' else outer).append(LineString(ls))
                if not outer: skipped += 1; continue
                O = unary_union(list(polygonize(linemerge(outer) if len(outer) > 1 else outer)))
                if inner:
                    I = unary_union(list(polygonize(linemerge(inner) if len(inner) > 1 else inner)))
                    O = O.difference(I)
                geom = O.buffer(0)
        except Exception:
            skipped += 1; continue
        rr = rings_of(geom)
        if not rr: skipped += 1; continue
        feats.append({'id': ('w' if e['type'] == 'way' else 'r') + str(e['id']), 'cls': cls, 'name': t.get('name'),
                      'tags': {k: t[k] for k in KEEP if k in t}, 'polys': rr, 'area': round(geom.area)})
json.dump({'source': 'OpenStreetMap (south-korea-latest.osm.pbf, data/seoul/region/osm-split.json osmTime), ODbL', 'features': feats},
          open(os.path.join(OUT, 'osm-veg.json'), 'w', encoding='utf8'), ensure_ascii=False)
from collections import Counter
A = Counter(); N = Counter()
for f in feats: A[f['cls']] += f['area']; N[f['cls']] += 1
for k in A: print(k, N[k], round(A[k] / 1e6, 2), 'km2')
print('skipped', skipped)
