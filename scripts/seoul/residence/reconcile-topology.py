"""Independent ground-surface and edge reconciliation. No calls to the data compiler."""
import sys,json,hashlib,math
from pathlib import Path
from collections import Counter,defaultdict
import numpy as np,shapely as sh
sys.dont_write_bytecode=True
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/street-review']
from spatial import terrain,near_files,read
from bld_tiles import items
base=Path('refs/residence')
revised=read(base/'reconcile-buildings.json')
prior=read('refs/street-review/bld-estates.json')
held={(n,r['dong']) for n,s in prior['sites'].items() for r in s['held']}
restored={(r['site'],r['dong']) for r in revised['buildings'] if r['dong']}
assert len(held)==42 and held==restored
hidden={(r['key'],r['index']) for fn in [prior,read('refs/street-review/bld-retired.json'),revised] for r in fn['removed']}
b=prior['buildings']+revised['buildings']
attrs={(r['key'],r['index']):r for r in revised['attributes']}
for key,t in revised['tiles'].items():
 assert hashlib.sha1(Path('public/seoul-bld/'+key+'.bin').read_bytes()).hexdigest()[:8]==t['digest']
 for r in items(key):
  if (key,r[1]) in attrs:b.append({**attrs[key,r[1]],'dong':0,'pts':r[8].reshape(-1).tolist()})
assert len(b)==136
geom=[sh.Polygon(np.array(r['pts']).reshape(-1,2)) for r in b]
assert all(q.is_valid for q in geom)
def identity(i):
 r=b[i]
 return f"{r['site']} {r['dong'] or r['unit']} {r['key']} #{r['index']}"
def pathshape(q):
 return [round(float(x),3) for x in q.coords[0]]
contact=[];road=[];road_coverage=Counter();hits=[]
adjacency=[];original=[]
cache={}
for i,q in enumerate(geom):
 for j,p in enumerate(geom[:i]):
  gap=p.distance(q)
  if gap<.2:
   contact.append(dict(first=identity(i),second=identity(j),shared=round(q.boundary.intersection(p.boundary).length,3),
      overlap=round(q.intersection(p).area,5),gap=round(gap,4)))
 a,z=q.centroid.coords[0]
 roadnear=[[],[],[]]
 for k in near_files(a,z,200):
  tr,cl=terrain(k)
  for jj in tr.query(q.buffer(18)):
   pp=tr.geometries[jj];cc=int(cl[jj])
   if pp.distance(q)>18:continue
   roadnear[cc].append(pp)
   intersection=q.intersection(pp)
   if intersection.area>.001:
    hits.append(dict(key=k,localIndex=int(jj),hdClass=cc,dong=b[i]['dong'],sourceBuilding=b[i]['key']+'#'+str(b[i]['index']),
      area=round(intersection.area,4),bounds=list(np.round(pp.bounds,3)),center=pathshape(intersection.centroid),
      intersection=sh.geometry.mapping(intersection)))
  if k not in cache:
   if not Path('public/seoul-bld/'+k+'.bin').exists():continue
   rows=[r for r in items(k) if (k,r[1]) not in hidden and (k,r[1]) not in attrs]
   cache[k]=(sh.STRtree([r[7] for r in rows]),rows)
  tr,rows=cache[k]
  for j in tr.query(q):
   p=rows[j][7];ov=q.intersection(p).area
   if ov>.001:original.append(dict(new=identity(i),key=k,index=rows[j][1],area=round(ov,4)))
 overlap=[0.,0.,0.]
 distance=[None,None,None]
 for c,polys in enumerate(roadnear):
  if not polys:continue
  road_coverage[c]+=1
  distance[c]=round(min(p.distance(q) for p in polys),3)
  overlap[c]=round(sh.union_all([p.intersection(q) for p in polys if p.intersects(q)]).area,4)
 adjacency.append(dict(building=identity(i),center=pathshape(q.centroid),distance=distance,hdOverlap=overlap))
 if max(overlap)>.001:road.append(adjacency[-1])
result=dict(held=len(held),restored=len(restored),towers=sum(bool(r['dong'])for r in b),commercial=sum(not r['dong'] and r.get('kind')!=14 for r in b),library=sum(r.get('kind')==14 for r in b),
 hdNear=road_coverage,retainedOverlap=original,contacts=contact,hdIntersections=road,hdPolygonHits=hits,adjacency=adjacency)
(base/'reconcile-topology.json').write_text(json.dumps(result,indent=1,ensure_ascii=False),'utf8')
print(len(original),len(contact),len(road),road_coverage)
print('original',original[:5]);print('contacts',contact[:8]);print('road',road[:6])
assert not original
assert all(k['hdClass']==2 for k in hits)
assert all(k['overlap']<.001 for k in contact)
