"""Local source extraction, raw identifiers stay in refs/tier4/."""
from pathlib import Path
import json,math,osmium as osm
from collections import Counter
ROOT=Path('data/seoul/src')
out=Path('refs/tier4')
out.mkdir(parents=True,exist_ok=True)
kx=111320*math.cos(math.radians(37.5025))
def local(lon,lat):
    return [round((lon-127.115)*kx,2),round((37.5025-lat)*110574,2)]
def near(lon,lat):
    return 126.72<lon<127.23 and 37.394<lat<37.724
data={k:[] for k in ['exit','station','route','stair','barrier','tunnel','stuff','street','substation']}
src=str(ROOT/'south-korea-latest.osm.pbf')
for obj in osm.FileProcessor(src).with_locations().with_filter(osm.filter.KeyFilter('railway','barrier','power','amenity','man_made','substation','tunnel','route','highway','entrance','waterway','utility','noise_barrier','public_transport')):
    t=obj.tags
    if obj.is_node():
        if not near(obj.lon,obj.lat):continue
        if t.get('railway')=='subway_entrance' or t.get('entrance')=='subway': k='exit'
        elif t.get('railway') in ('station','halt','stop') or t.get('public_transport')=='station' or (t.get('public_transport')=='stop_position' and ('subway' in t or 'train' in t)): k='station'
        elif t.get('man_made') in ('manhole','street_cabinet','storm_drain') or t.get('highway')=='drain' or t.get('power') in ('transformer','cabinet','switchgear') or t.get('amenity') in ('post_box','bench','waste_basket','waste_disposal'): k='stuff'
        else: continue
        data[k].append([obj.id, *local(obj.lon,obj.lat),dict(t)])
    elif obj.is_way():
        road=t.get('highway')
        if t.get('barrier') in ('noise_barrier','noise_wall','sound_barrier') or t.get('noise_barrier')=='yes' or t.get('wall')=='noise_barrier': k='barrier'
        elif road in ('steps','footway','elevator','pedestrian','path') and (road=='steps' or 'conveying' in t or 'tunnel' in t or t.get('level') or t.get('indoor')): k='stair'
        elif road in ('motorway','motorway_link','trunk','trunk_link','primary','primary_link','secondary','secondary_link','tertiary','tertiary_link','residential','unclassified','road','service') and t.get('tunnel') in ('yes','building_passage','avalanche_protector'): k='tunnel'
        elif t.get('railway') in ('station','halt','subway_entrance') or t.get('public_transport')=='station':k='substation'
        elif t.get('power')=='substation' and t.get('substation')=='minor_distribution':k='street'
        else:continue
        if not obj.nodes or not obj.nodes[0].location.valid() or not near(obj.nodes[0].lon,obj.nodes[0].lat):continue
        pts=[local(p.lon,p.lat)+[p.ref] for p in obj.nodes if p.location.valid()]
        if len(pts)>=2:data[k].append([obj.id,pts,dict(t)])
    elif t.get('route') in ('subway','light_rail','train') and ('호선' in t.get('name','') or t.get('route')=='subway'):
        data['route'].append([obj.id,dict(t),[m.ref for m in obj.members if m.type=='n']])
print({k:len(v) for k,v in data.items()})
print(Counter(k for i,x,z,t in data['exit'] for k in t).most_common(22))
(out/'inventory.json').write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),'utf8')
