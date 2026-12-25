"""Independent topology, true camera roof projection and approach clearance at Imun 1 and 2."""
import sys,json,hashlib,math
from pathlib import Path
from collections import Counter,defaultdict
import numpy as np,shapely as sh
sys.dont_write_bytecode=True
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/street-review']
from spatial import terrain,near_files,read
from bld_tiles import items
base=Path('refs/residence')
imun=read(base/'reconcile-imun.json')
b=imun['buildings']
hidden={(r['key'],r['index']) for fn in [imun,read('refs/street-review/bld-estates.json'),read('refs/street-review/bld-retired.json'),read(base/'reconcile-buildings.json'),read(base/'expansion-corrections.json')] for r in fn['removed']}
attrs={}
geom=[sh.Polygon(np.array(r['pts']).reshape(-1,2)) for r in b]
assert all(q.is_valid for q in geom)
def identity(i):
 r=b[i]
 return f"{r['site']} {r['dong'] or 0} {r['key']} #{r['index']}"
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

assert not original, original
assert all(q['overlap']<.0001 for q in contact)
assert not hits,[(q['hdClass'],q['sourceBuilding'])for q in hits]
qa=read(base/'reconcile-geometry.json')
matches={b['uid']:b for b in qa['buildings']}
for r in b:
 key=f"{r['key']}#{r['index']}"
 assert key in matches and abs(matches[key]['h']-r['height'])<.051
caps=read('refs/roadview/residence/captures.json')
obs=[]
def measure(number,pan,dong,left,right,top):
 cam=qa['cameras'][str(number)]
 meta=caps[cam['id']]
 shot=next(a for a in meta['shots']if a['file']=='pan-'+pan+'.jpg')
 angle=math.radians(shot['pan'])
 assert shot['tilt']==0
 f=430/math.tan(math.radians(shot['fov'])*.5)
 row=next(r for r in b if r['dong']==dong)
 r=matches[f"{row['key']}#{row['index']}"]
 pts=np.array(row['pts']).reshape(-1,2)-[cam['x'],cam['z']]
 forward=pts@np.array([math.sin(angle),-math.cos(angle)])
 u=pts@np.array([math.cos(angle),math.sin(angle)])
 assert min(forward)>0
 x=700+f*u/forward
 y=430-f*(r['h']+r['mean']-cam['terrain']-2.5)/forward
 observed=np.array([left,right,top])
 predicted=np.array([x.min(),x.max(),y.min()])
 residual=predicted-observed
 obs.append(dict(point=number,id=cam['id'],pan=pan,dong=dong,visibleRange=[left,right],observedTop=top,
    measured=np.round(predicted,2).tolist(),residual=np.round(residual,2).tolist(),nearestDepth=round(float(forward.min()),3)))
# Manual silhouettes. Partial obstruction by a neighbouring tower or parapet is reported, not fitted away.
measure(1,'104',209,614,739,121)
measure(1,'104',210,739,765,235)
measure(1,'104',201,765,805,268)
measure(1,'104',105,890,1002,35)
measure(1,'104',104,865,896,169)
measure(1,'149',105,467,571,49)
measure(1,'149',104,440,468,152)
measure(1,'149',209,0,265,0)

def skyline(number,pan):
 cam=qa['cameras'][str(number)]
 meta=caps[cam['id']]
 shot=next(a for a in meta['shots']if a['file']=='pan-'+pan+'.jpg')
 angle=math.radians(shot['pan'])
 f=430/math.tan(math.radians(shot['fov'])*.5)
 xp=np.arange(1400)+.5
 yp=np.full(len(xp),860.)
 tower=np.zeros(len(xp),int)
 for row in b:
  if not row['dong']:continue
  r=matches[f"{row['key']}#{row['index']}"]
  pts=np.array(row['pts']).reshape(-1,2)-[cam['x'],cam['z']]
  v=pts@np.array([math.sin(angle),-math.cos(angle)])
  u=pts@np.array([math.cos(angle),math.sin(angle)])
  xs=700+f*u/v
  ys=430-f*(r['h']+r['mean']-cam['terrain']-2.5)/v
  for i in range(len(xs)):
   if min(v[i-1],v[i])<.1:continue
   a,c=sorted([xs[i-1],xs[i]])
   mask=(a<=xp)&(xp<=c)
   if not mask.any():continue
   y=ys[i-1]+(ys[i]-ys[i-1])*(xp-xs[i-1])/(xs[i]-xs[i-1])
   mask&=y<yp
   yp[mask]=y[mask]
   tower[mask]=row['dong']
 for r in obs:
  if r['point']==number and r['pan']==pan:
   idx=np.flatnonzero(tower==r['dong'])
   if not idx.size:continue
   edge=[int(min(idx)),int(max(idx)),round(max(0.,float(yp[idx].min())),2)]
   r['visibleTowerEnvelope']=edge
   r['visibleResidual']=np.round(np.array(edge)-[*r['visibleRange'],r['observedTop']],2).tolist()
skyline(1,'104')
skyline(1,'149')
assert all(max(abs(x)for x in r['visibleResidual'])<=19 for r in obs)
residuals=np.array([r['visibleResidual']for r in obs])
visibleDelta={'minX':float(residuals[:,:2].min()),'maxX':float(residuals[:,:2].max()),'medianX':float(np.median(residuals[:,:2])),
  'maxY':float(abs(residuals[:,2]).max()),'medianAbsY':round(float(np.median(abs(residuals[:,2]))),3)}
result=dict(towers=len([x for x in b if x['dong']]),podiums=len([x for x in b if not x['dong'] and x['site'].startswith(imun['site'])]),
    church=[x['cornerChecks'] for x in b if x.get('cornerChecks')],
    liveOriginalOverlap=original,contacts=contact,hdNear=road_coverage,hdPolygonHits=hits,adjacency=adjacency,
    rawEnvelope='Outer projection ignores occlusion by adjacent buildings and edge clipping. Source camera metadata and DEM only. No fit, photos not textures.',projected=obs,visibleDelta=visibleDelta,visibleEnvelope="Envelope sampled every pixel after adjacent tower occlusion and frame clipping. Common residual is not a reason to shift surveyed outlines.")
(base/'reconcile-imun-check.json').write_text(json.dumps(result,ensure_ascii=False,indent=1),'utf8')
print('Imun',len(original),'live collisions,',len(hits),'HD crossings,',len(contact),'joints, roof projection')
for r in obs:print(r['point'],r['pan'],r['dong'],r['visibleTowerEnvelope'],r['visibleResidual'])
