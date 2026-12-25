"""Audit actual Three.js instance transforms, deck clearances, side-cut intersections and joins.
Run after reconcile-check.mjs. The checked camera files are local, with no external requests.
"""
import math,json,sys
from pathlib import Path
import numpy as np
import shapely as sh
from shapely import Polygon
sys.dont_write_bytecode=True
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/street-review']
from spatial import terrain,near_files,read
from bld_tiles import items
base=Path('refs/residence')
data=read(base/'reconcile-deck.json')
shapes=read(base/'reconcile-deck-geometry.json')
grids=read(base/'reconcile-deck-dem.json')['grids']
def box(p): return Polygon(np.array(p).reshape(-1,2))
def axis(n):
 g=grids[str(n)];return np.array([[g['v'][0],g['v'][1]],[g['d'][0],g['d'][1]]])
def org(n):
 w=grids[str(n)]['w'];return np.array([w['x'],w['z']])
def sd(n,p):return (np.asarray(p)-org(n))@axis(n).T
def face(n,g):return org(n)+np.array(g)@axis(n)
def actual(r):return sh.MultiPoint(np.array(r['corners'])[:,[0,2]]).convex_hull

import hashlib
for path,digest in data['sha256'].items():
 assert hashlib.sha256(Path(path).read_bytes()).hexdigest()==digest
registered=data['buildings']+data['updated']
def uid(b):return b['key']+'#'+str(b['index'])
ids={uid(r):r for r in registered}
allboxes={r['uid']:r['boxes']for r in shapes['structures']}
assert set(allboxes)==set(ids)
survey=read(base/'reconcile-geometry.json')
fits={b['uid']:b for b in survey['buildings']}
blockers=[]
for b in shapes['blockers']:
 x,z,ax,az,fx,fz=(b[k] for k in ['x','z','ax','az','fx','fz'])
 if b['kind']=='shade':p=sh.Point(x,z).buffer(2.3)
 else:p=Polygon([(x+ax*u+fx*v,z+az*u+fz*v)for u,v in [(b['uMin'],b['vMin']),(b['uMin'],b['vMax']),(b['uMax'],b['vMax']),(b['uMax'],b['vMin'])]])
 blockers.append(p)
fixtures=sh.union_all(blockers)
sweeps=[]
for b in shapes['structures']:
 assert b['close']==b['mid']==len(b['boxes'])
 assert not any(r['blocker']for r in b['boxes'])
 p=sh.convex_hull(sh.MultiPoint([q[::2]for r in b['boxes']for q in r['corners']]))
 if p.intersects(fixtures):
  d=min(actual(r).distance(fixtures) for r in b['boxes'])
 else:d=p.distance(fixtures)
 assert d>.035
 sweeps.append(dict(site=b['site'],uid=b['uid'],near=b['close'],mid=b['mid'],openFacClearanceAtLeast=round(d,3)))
res=dict(blockers=len(blockers),instances=sum(b['near']for b in sweeps),sweeps=sweeps,bridges=[],joints=[],observed=[])
def ordinate(n,p):
 g=grids[str(n)];s,d=sd(n,p)
 i,j=int(math.floor(s))+122,int(math.floor(d))+44
 a,b=s+122-i,d+44-j
 heights=g['rows']
 return sum(heights[i+di][j+dj]*abs(1-di-a)*abs(1-dj-b) for di in [0,1]for dj in [0,1])
def round3(x):return round(float(x),3)
roads={}
def drive(n):
 a,z=org(n)
 polys=[]
 for k in near_files(a,z,200):
  tr,cl=terrain(k)
  for j in tr.query(sh.Point(a,z).buffer(115)):
   if cl[j]<2:polys.append(tr.geometries[j])
 return sh.union_all(polys)
def clearance(n,geom,under):
 samples=[g for g in sh.get_parts(sh.segmentize(geom,.25)) if g.area>0]
 assert samples
 return under-.1-max(ordinate(n,p) for g in samples for p in g.exterior.coords)
for n,key in [(6,'1_-3#1289'),(24,'2_-3#537')]:
 sp=allboxes[key]
 frameID='서측 교각'
 pier=next(b for b in data['solids']if b['frame']==n and b['name']==frameID)
 deck=next(b for b in data['solids']if b['frame']==n and b['name']=='보행교')
 x0=box(deck['pts']);slab=next(b for b in sp if actual(b).area>155.0)
 span=actual(slab)
 driveRoad=drive(n)
 # include the tiny expansion cap over the outer jamb, but not the wall posts of the host building.
 near=[(actual(r),r) for r in sp if actual(r).distance(x0)<4.0]
 bearing=[]
 crossings=[]
 for p,r in near:
  if p.area<1.e-5:continue
  over=driveRoad.intersection(p)
  if over.area>.001:
   assert r['floor']>=r['grade']+4.0,(n,r['i'])
   clear=clearance(n,over,r['floor'])
   crossings.append((clear,r['i']))
  if r['floor']<r['grade'] and r['roof']>r['grade']+1.8 and p.area>.15:
   bearing.append((p,r))
 assert crossings and min(crossings)[0]>=5.0
 expectedPosts=2 if n==6 else 3
 principal=[]
 for p,r in sorted(bearing,key=lambda pair:-pair[0].area):
  if not (.40<p.area<.62 and r['roof']>slab['roof']-.401):continue
  if any(p.centroid.distance(z.centroid)<.1 for z,_ in principal):continue
  principal.append((p,r))
 assert len(principal)==expectedPosts,(n,len(principal))
 posts=[]
 for p,r in principal:
  assert span.covers(p.centroid)
  assert p.distance(driveRoad)>1.6
  assert r['floor']<min(r['ground'])+.062
  posts.append(dict(center=[round3(x) for x in sd(n,p.centroid.coords[0])],base=round3(r['floor']),
    grade=r['grade'],roadClearance=round3(p.distance(driveRoad)),seating=round3(r['grade']-r['floor'])))
 gate=Polygon(face(n,[[-29.47,-26.0],[-6.54,-26.0],[-6.54,-30],[-29.47,-30]])) if n==24 else None
 gateClear=None
 if gate is not None:
  gateClear=min(actual(r).distance(gate)for r in sp)
  assert gateClear>.25
 contacts=span.intersection(box(ids[key]['pts'])).area
 assert contacts>0 and slab['roof']>=fits[key]['mean']+fits[key]['h']
 assert span.intersection(x0).area/x0.area>.961
 res['bridges'].append(dict(point=n,uid=key,sourceViewFootprint=round3(x0.area),deckArea=round3(span.area),
   solidFit=round3(span.intersection(x0).area/x0.area),abutmentOverlap=round3(contacts),roadHeightMargin=round3(min(crossings)[0]),
   crossingElements=len(crossings),gate8PlanSeparation=round3(gateClear) if gateClear is not None else None,
   support=posts,stairs=[]))
 if n==24:
  for end in [(-36.42,8.715),(-9.22,8.715),(-46.12,-15.2)]:
   toe=sh.Point(face(n,list(end)))
   toes=[(actual(r),r)for r in sp if .55<actual(r).area<.82 and actual(r).distance(toe)<.16 and r['floor']<=r['grade']]
   assert toes,end
   p,r=toes[0]
   assert p.distance(driveRoad)>1.
   assert 0.<r['roof']-r['grade']-.26<.16
   res['bridges'][-1]['stairs'].append(dict(toe=end,contact=round3(r['grade']-r['floor']),
      curbRise=round3(r['roof']-r['grade']-.26),roadClearance=round3(p.distance(driveRoad))))
 print('bridge',res['bridges'][-1])
# Surveyed outlines at junctions with the low matching lip. Avoid displacing the higher buildings.
dwell=next(r for r in read(base/'reconcile-buildings.json')['buildings'] if r.get('unit')=='작은도서관-5')
ids[uid(dwell)]=dwell
for a,b in [('1_-3#1288','1_-3#1289'),('1_-3#1289','2_-3#294'),('2_-3#537','2_-3#535'),('2_-3#538','2_-3#535'),('2_-3#538','2_-3#536')]:
 p,q=[box(ids[k]['pts'])for k in (a,b)]
 d=p.distance(q)
 assert p.intersection(q).area<.001 and d<.51,(a,b,d)
 rp=sh.union_all([p]+[actual(b)for b in allboxes.get(a,[])])
 rq=sh.union_all([q]+[actual(b)for b in allboxes.get(b,[])])
 assert rp.distance(rq)<.002
 res['joints'].append(dict(a=a,b=b,groundPlanGap=round3(d),trimPlanGap=round3(rp.distance(rq))))
 print('contact',res['joints'][-1])
# Triangulate cross-street bearings from disjoint Naver frames.
caps=read('refs/roadview/residence/captures.json')
def ray(n,pan,x):
 obj=caps[survey['cameras'][str(n)]['id']]
 a=next(z for z in obj['shots'] if z['file']=='pan-'+pan+'.jpg')
 f=430/math.tan(math.radians(a['fov'])/2)
 angle=math.radians(a['pan'])+math.atan2(x-700,f)
 return [math.sin(angle),-math.cos(angle)]
def solve(frame,a,pix,b,other,center,bbox):
 n=6 if frame==105 else 24
 u=ray(n,a,pix);v=ray(frame,b,other)
 cam=survey['cameras'][str(frame)]
 p=org(n);q=np.array([cam['x'],cam['z']])
 t=np.linalg.solve(np.array([u,[-v[0],-v[1]]]).T,q-p)
 assert min(t)>0
 measured=sd(n,p+np.array(u)*t[0])
 err=np.linalg.norm(measured-np.array(center))
 assert err<1.27,(a,b,pix,other,measured,center)
 res['observed'].append(dict(subject=bbox,views=[[n,a,pix],[frame,b,other]],intersection=np.round(measured,3).tolist(),applied=center,error=round3(err)))
for a,x,b,y,center,nm in [
 ('000',731,'000',522,[44.26,-11.47],'서쪽 주교각'),('329',1056,'329',812,[44.26,-11.47],'서쪽 주교각'),
 ('060',504,'104',321,[44.26,16.94],'동쪽 주교각')]:
 solve(105,a,x,b,y,center,nm)
for a,x,b,y,center,nm in [
 ('239',575,'284',494,[-30.7,-16.03],'서쪽 주교각'),('194',1014,'239',924,[-30.7,-16.03],'서쪽 주교각'),
 ('239',510,'239',710,[-40.09,-15.20],'서쪽 계단 기둥'),('239',605,'284',381,[-40.54,-24.],'승강기'),
 ('194',1051,'239',819,[-40.54,-24.],'승강기'),('194',479,'104',248,[-14.94,8.715],'동쪽 계단 기둥'),
 ('149',905,'104',248,[-14.94,8.715],'동쪽 계단 기둥'),('194',285,'060',580,[-9.22,8.715],'동쪽 계단 끝'),
 ('194',905,'239',632,[-46.12,-15.2],'서쪽 계단 끝')]:
 solve(108,a,x,b,y,center,nm)
res['maxSurveyResidual']=max(r['error']for r in res['observed'])
(base/'reconcile-deck-check.json').write_text(json.dumps(res,ensure_ascii=False,indent=1),'utf8')
