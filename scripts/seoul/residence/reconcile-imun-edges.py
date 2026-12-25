"""Recheck all remaining Imun district-edge buildings and their visible street intervals.
No elevation fit, image manipulation, automatic removal or download is performed.
"""
from pathlib import Path
import sys,math,json,hashlib
import numpy as np
import shapely as sh
from shapely import Point,Polygon,LineString
sys.dont_write_bytecode=True
sys.path[:0]=['scripts/seoul/street-review','scripts/seoul/infrastructure']
from bld_tiles import items
from spatial import terrain,near_files
base=Path('refs/residence')
def read(p):return json.loads(Path(p).read_text('utf8'))
def point(lat,lon):return np.array([(lon-127.115)*111320*math.cos(math.radians(37.5025)),(37.5025-lat)*110574])
def rows(p):return (json.loads(line) for line in Path(p).open(encoding='utf8'))
def sightline(q,height,n,pan):
 cam=cameraMap[n]
 img=next(r for r in cam['shots'] if r['file']=='pan-'+pan+'.jpg')
 az=math.radians(img['pan'])
 assert img['tilt']==0
 x=point(cam['lat'],cam['lon'])
 f=430/math.tan(math.radians(img['fov'])*.5)
 # Clip to the front camera frustum. Very close corners can extend beyond the image.
 axis=[math.sin(az),-math.cos(az)]
 right=[math.cos(az),math.sin(az)]
 rel=np.column_stack([np.array(q.exterior.coords)[:-1]@right-x@right,np.array(q.exterior.coords)[:-1]@axis-x@axis])
 wedge=Polygon([(-.7/f,.001),(.7/f,.001),(700000/f,1000.),(-700000/f,1000.)])
 clip=Polygon(rel).intersection(wedge)
 if clip.is_empty:return
 uv=sh.get_coordinates(clip)
 image=700+f*uv[:,0]/uv[:,1]
 return dict(point=n,id=cam['id'],pan=pan,date=cam['photodate'],rangeX=np.round([min(image),max(image)],1).tolist(),
  depth=np.round([uv[:,1].min(),uv[:,1].max()],2).tolist(),insideOldShape=bool(q.contains(Point(x))),
  approxRoofY=round(430-f*max(.01,height-2.5)/max(.8,uv[:,1].mean()),1))

cameraMap={i:q for q in read('refs/roadview/residence/captures.json').values() for i in q['points']
           if i in (1,2,109,110,111,117) or 120<=i<=122 or 140<=i<=149}
if __name__=='__main__':
 doc=read(base/'reconcile-imun.json')
 for f,h in doc['sha256'].items():
  assert hashlib.sha256(Path(f).read_bytes()).hexdigest()==h
 table={r[1]:r for r in items(doc['key'])}
 candidates={r['index']:r for r in doc['retained']}
 selected={r['index']:r for r in doc['removed']if r.get('edgeViews')}
 assert not set(selected)&set(candidates)
 candidates.update(selected)
 categories=('highway','building','amenity','leisure','landuse','natural','barrier')
 ways=[]
 for row in rows('data/seoul/region/osm-tiles/-2_-3.ndjson'):
  src=row.get('geometry')
  tags=row.get('tags',{})
  if row['type']!='way' or not src or not any(tag in tags for tag in categories):continue
  start=point(**src[0])
  if not(-5100<start[0]<-4100 and -11100<start[1]<-10100):continue
  xy=[point(**v)for v in src]
  p=Polygon(xy) if np.array_equal(xy[0],xy[-1])else LineString(xy)
  if not p.is_valid or p.area>22000:continue
  ways.append((row['id'],p,{t:tags[t] for t in categories if t in tags}))
 registry={r['bun']+r['ji'] for r in rows('refs/rapid/register/1123011000.ndjson')}
 parcels=[(Polygon(np.array(q['r'][0]).reshape(-1,2)),q)for q in rows('data/seoul/rapid/vw/-5_-11.ndjson')
          if (q.get('pnu')or'').startswith('1123011000')]
 tree=sh.STRtree([x[0]for x in parcels])
 match=[]
 for i,r in sorted(candidates.items()):
  key,ident,name,kind,fl,height,year,p,pts=table[i]
  assert np.allclose(np.array(r['pts']).reshape(-1,2),np.array(pts).reshape(-1,2),rtol=0,atol=.003)
  overlap,old=max(((parcels[j][0].intersection(p).area/p.area,parcels[j][1])for j in tree.query(p)),key=lambda a:a[0],default=(0.,{}))
  osm=[]
  for way,q,tags in ways:
   if not q.intersects(p):continue
   v=q.intersection(p)
   osm.append(dict(way=way,tags=tags,area=round(v.area,3),length=round(v.length,3)))
  byClass=[[],[],[]]
  for tile in near_files(*p.centroid.coords[0],100):
   tr,cl=terrain(tile)
   for j in tr.query(p):
    cross=p.intersection(tr.geometries[j])
    if cross.area>.0001:byClass[cl[j]].append(cross)
  hd=[round(sh.union_all(seq).area,3)for seq in byClass]
  projections=[]
  for n,cam in cameraMap.items():
   pt=Point(point(cam['lat'],cam['lon']));distance=p.distance(pt)
   if distance>145:continue
   obs=[sightline(p,height,n,row['file'][4:-4])for row in cam['shots']if row['tilt']==0]
   score=lambda v:min(v['rangeX'][1],1400-v['rangeX'][0])+.1*(v['rangeX'][1]-v['rangeX'][0])
   seen=sorted((v for v in obs if v),key=score,reverse=True)
   if seen:projections.append(dict(distance=round(distance,2),**seen[0]))
  projections.sort(key=lambda a:a['distance'])
  match.append(dict(key=key,index=i,area=round(p.area,3),center=np.round(p.centroid.coords[0],3).tolist(),
    year=int(year),levels=int(fl),kind=int(kind),sourceGIS=old.get('pnu'),parcelOverlap=round(overlap,5),hasTitle=(old.get('pnu')or'')[-8:] in registry,
    ways=osm,hdArea=hd,closestFrames=projections[:5],accepted=bool(i in selected)))
 report=dict(retained=len(doc['retained']),reviewed=len(selected),cameras=sorted(cameraMap),
   note='Approximate projected intervals from original camera metadata. No occlusion correction. Street and building contact areas are separate tests, never automatic criteria for removal.',rows=match)
 print('Candidate edges',len(match),'HD hits',sum(max(r['hdArea'])>0 for r in match),'field coverage',len(cameraMap),'frames')
 (base/'reconcile-imun-edges.json').write_text(json.dumps(report,ensure_ascii=False,indent=1),'utf8')
