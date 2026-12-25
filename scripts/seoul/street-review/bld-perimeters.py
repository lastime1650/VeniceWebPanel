"""Independent check of the surveyed footprints. No automatic removal by date or by housing estate perimeter."""
from collections import Counter
from shapely import unary_union,STRtree
from pathlib import Path
import json,math,numpy as np
from shapely import Polygon,Point
from bld_tiles import items
base=Path('refs/street-review')
datasets=[json.loads((base/f'bld-{k}.json').read_text('utf8'))for k in ('corrections','estates')]
retired=json.loads((base/'bld-retired.json').read_text('utf8'))['removed']
hidden={(j['key'],j['index']) for data in datasets for j in data['removed']}
hidden.update((j['key'],j['index'])for j in retired)
added=[r for data in datasets for r in data['buildings']]
config={
 '메이플자이':('-3_-1',[998065952,998065953]),
 '래미안 라그란데':('-2_-3',[969454424]),
 '올림픽파크포레온':('0_-1',[628196160,1428384208,1428384209,1428384214,1428384215]),
 '서초대로23길 원페를라':('-3_0',[1580163511])}
report={}
for name,(k,ids) in config.items():
 boundaries=[]
 for line in Path('data/seoul/region/osm-tiles/'+k+'.ndjson').read_text('utf8').splitlines():
  if '"landuse":"residential"' not in line: continue
  row=json.loads(line)
  if row['id']in ids:
   w=Polygon([((a['lon']-127.115)*111320*math.cos(math.radians(37.5025)),(37.5025-a['lat'])*110574)for a in row['geometry']])
   boundaries.append(w)
 assert len(boundaries)==len(ids)
 shell=unary_union(boundaries)
 x0,z0,x1,z1=shell.buffer(65).bounds
 keys=[f'{tx}_{tz}'for tx in range(math.floor(x0/1000),math.floor(x1/1000)+1)for tz in range(math.floor(z0/1000),math.floor(z1/1000)+1)]
 members=[];kept=[];records=[];ngii=[];polys=[];intersections=[]
 for b in added:
  if b.get('site','메이플자이')!=name:continue
  p=Polygon(np.array(b['pts']).reshape(-1,2))
  assert p.is_valid
  polys.append((b['dong'],p))
  members.append(dict(dong=b['dong'],enclosed=shell.contains(p.centroid),share=round(p.intersection(shell).area/p.area,4)))
 union=unary_union([p for d,p in polys])
 clearance=min(((p.distance(q),d,e) for d,p in polys for e,q in polys if d>e),default=None)
 if clearance:
  assert clearance[0]>0 and all(r['share']==1 for r in members)
 for key in keys:
  for folder,target in [('ngii',ngii),('osm',records)]:
   for a in map(json.loads,Path(f'data/seoul/rapid/{folder}/{key}.ndjson').read_text('utf8').splitlines()):
    p=Polygon(np.asarray(a['r'][0]).reshape(-1,2))
    if p.distance(shell)<10:target.append(p)
 trees=[STRtree(arr)for arr in (ngii,records)]
 for key in keys:
  for _,j,n,kind,fl,h,y,p,seq in items(key):
   if (key,j) in hidden:continue
   if not union.is_empty and p.intersects(union):
    intersections.append(dict(key=key,index=j,area=p.intersection(union).area))
   if not shell.contains(p.centroid): continue
   coverage=[]
   for tree in trees:
    coverage.append(round(max([0.]+[tree.geometries[l].intersection(p).area/p.area for l in tree.query(p)]),4))
   kept.append(dict(key=key,index=j,year=int(y),levels=int(fl),name=n,ngii=coverage[0],osm=coverage[1]))
 old=[q for q in kept if q['year']<2010 and q['ngii']<.1 and q['osm']<.1]
 assert not intersections, (name,intersections)
 report[name]=dict(osmWays=ids,source=f'data/seoul/region/osm-tiles/{k}.ndjson',rawRetained=len(kept),uncorroborated=len(old),
   minimumSeparation=clearance,intersectionWithVisibleRaw=intersections,
   retired=sum(q['site']==name for q in retired),
   memberCount=len(members),centersWithin=sum(1 for a in members if a['enclosed']),members=members,retained=kept)
 print(name,len(kept),len(old),len(members),sum(1 for a in members if a['enclosed']),[r for r in members if r['share']<.95][:4])
(base/'bld-perimeters.json').write_text(json.dumps(report,ensure_ascii=False,separators=(',',':')),'utf8')
