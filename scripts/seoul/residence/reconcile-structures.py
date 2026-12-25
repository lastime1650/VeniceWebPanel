"""Verify the footprint and occlusion limits of the Godeok canopy and Metrob links.
Run after reconcile-check.mjs, which records actual box transforms and DEM corner samples."""
import json,sys,math,hashlib
from pathlib import Path
import numpy as np
import shapely as sh
sys.dont_write_bytecode=True
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/street-review']
from spatial import terrain,near_files,read
from bld_tiles import items
base=Path("refs/residence")
survey=read(base/'reconcile-geometry.json')
captures=read('refs/roadview/residence/captures.json')
exp=read(base/'expansion-corrections.json')
register=[r for r in map(json.loads,Path('refs/rapid/register/1174010200.ndjson').read_text('utf8').splitlines())
          if r['bldNm']=='고덕 온빛채']
canopyDoc=next(r for r in register if r['dongNm']=='지하주차장')
annexDoc=next(r for r in register if r['dongNm']=='경로당,피트니스')
assert canopyDoc['archArea']==132.4 and annexDoc['archArea']==471.69
earth=111320*math.cos(math.radians(37.5025))
origin=survey['cameras']['42']
cam=np.array([origin['x'],origin['z']])
cap=captures[origin['id']]
# Shot rays use the same vertical fov and easting/southing axes as reconcile-views.
def ray(heading,x,y):
 s=next(r for r in cap['shots']if r['file']=='pan-'+heading+'.jpg')
 t=math.radians(s['tilt'])
 phi=math.radians(s['pan'])
 f=430/math.tan(math.radians(s['fov'])*.5)
 v=(x-700)/f
 up=(430-y)/f
 forward=math.cos(t)-up*math.sin(t)
 return np.array([math.sin(phi)*forward+v*math.cos(phi),-math.cos(phi)*forward+v*math.sin(phi)]),math.sin(t)+up*math.cos(t)
def rnd(v):return np.round(v,4).tolist()
a,b=next(r[8][:2]for r in items('4_-7') if r[1]==848)
u=(b-a)/np.linalg.norm(b-a)
n=np.array([u[1],-u[0]])
def local(p):return np.array([u@(p-a),n@(p-a)])
v1,_=ray('060',646,312)
v2,_=ray('329',262,285)
nearCorner=np.linalg.solve(np.column_stack([v1,-v2]),a-b)[0]
fit=a-nearCorner*v1
# Looking 000, roof y=208; eye height estimated from the 4.55m registered cornice.
r,t=ray('000',700,208)
dist=np.dot(a-fit,n)/np.dot(r,n)
eye=round(annexDoc['heit']-t*dist,2)
assert 2.<eye<2.4
projection=[]
for c,x,y in [('104',582,548),('104',774,762),('194',1088,786),('194',1274,589),('239',730,501)]:
 r,t=ray(c,x,y)
 xy=cam-r*2.16/t
 projection.append(dict(image='pan-'+c+'.jpg',pixel=[x,y],position=rnd(xy),alongOut=rnd(local(xy))))
# The long driveway is a centreline, not an outline of the cover.
osm=[r for r in map(json.loads,Path('data/seoul/region/osm-tiles/1_-2.ndjson').read_text('utf8').splitlines())
   if r.get('id') in (1470255115,1474930057)]
def points(i):
 w=next(r for r in osm if r['id']==i)
 return np.array([[(q['lon']-127.115)*earth,(37.5025-q['lat'])*110574]for q in w['geometry']])
drive=points(1470255115)
e=drive[-2]-drive[-1]
angle=math.degrees(math.acos(abs(e@u/np.linalg.norm(e))))
annex=next(r for r in exp['updated'] if r['site']=='고덕 온빛채 경로당,피트니스')
assert annex['key']=='4_-7' and annex['index']==848 and annex['height']==4.55
aGeom=sh.Polygon(np.array(annex['pts']).reshape(-1,2))
cover=sh.Polygon([a+u*i+n*j for i,j in [(-1.34,11.025),(-1.34,17.585),(18.84,17.585),(18.84,11.025)]])
assert abs(cover.area-canopyDoc['archArea'])<.05
evidence=dict(pano=cap['id'],photodate=cap['photodate'],register=canopyDoc['mgmBldrgstPk'],titleArea=canopyDoc['archArea'],
  auxiliary=annexDoc['mgmBldrgstPk'],annexArea=annexDoc['archArea'],actualArea=round(aGeom.area,4),
  outline=annex['ngiiId'],shape='4_-7 #848',annexOsm='w1474930057',osmShared=round(aGeom.intersection(sh.Polygon(points(1474930057))).area/aGeom.area,4),
  drive='w1470255115',headingDifferenceDegrees=round(angle,4),driveInCover=round(cover.intersection(sh.LineString(drive)).length,3),
  footprintArea=round(cover.area,4),outlineInferred=rnd(np.array(cover.exterior.coords)),camera=rnd(cam),
  annexTwoCornerCamera=rnd(fit),annexTwoCornerOffset=rnd(fit-cam),estimatedEyeAboveAnnexGrade=eye,
  coverGroundPlane=2.16,wallHits=projection,
  limitations='Cover inferred from direct field rays relative to the registered camera. The isolated wall fit is diagnostic only. No subterranean mesh or inferred opening in the road.')
assert angle<3. and evidence['driveInCover']==0
evidence['windows']=[]
for c,x,y in [('060',471,441),('060',604,438),('000',656,438),('000',955,438),('329',315,431),('329',474,434)]:
 v,h=ray(c,x,y)
 t,r=np.linalg.solve(np.column_stack([v,a-b]),a-fit)
 evidence['windows'].append(dict(pan=c,pixel=[x,y],along=round(float(r*np.linalg.norm(b-a)),3),level=round(float(h*t+eye),3)))
result=dict(onbit=evidence,checks=[])
changed=exp['updated']+exp['buildings']
skip={(r['key'],r['index']) for r in exp['removed']+changed}
for s in survey['structures']:
 boxes=s['boxes']
 assert s['mid']>=len(boxes)
 shape=sh.union_all([sh.Polygon(g['corners'])for g in boxes])
 c=shape.centroid
 active=[]
 road=[]
 for k in near_files(c.x,c.y,110):
  if Path('public/seoul-bld/'+k+'.bin').exists():
   active.extend((k,t[1],t[7])for t in items(k) if (k,t[1])not in skip)
  tr,cl=terrain(k)
  for jj in tr.query(shape):
   surf=tr.geometries[jj]
   hit=surf.intersection(shape).area
   if hit>.001:road.append([k,int(jj),int(cl[jj]),round(hit,3)])
 for row in changed:
  if row['key']==s['source'].split('#')[0]:
   active.append((row['key'],row['index'],sh.Polygon(np.array(row['pts']).reshape(-1,2))))
 walls=[]
 nearby=[]
 for k,i,p in active:
  if shape.distance(p)>20:continue
  uid=k+'#'+str(i)
  ov=shape.intersection(p).area
  if ov>.001:walls.append([uid,round(ov,4)])
  nearby.append([round(p.distance(shape),3),uid])
 foot=[g for g in boxes if min(g['w'],g['D'])>.145 and g['floor']<g['grade']+.04 and g['roof']>g['grade']+.8]
 assert len(foot)==(13 if s['paint']==-48 else 2)
 gap=max(g['floor']-g['grade'] for g in foot)
 assert gap<=0
 assert not road
 if s['paint']==-48:
  assert not walls and shape.distance(sh.Point(cam))>1.55
  assert min(g['floor']-g['grade']for g in boxes if g['D']>4)>2.6
 else:
  # A short penetration at each end is required to keep the deck and both façades connected.
  assert len(walls)==2 and all(x in ('-7_-9#3879','-7_-9#3880') and v<.35 for x,v in walls)
  assert len([g for g in boxes if g['w']>2.5 and g['D']>9])==2
 audit=dict(site=s['site'],uid=s['source'],digest=hashlib.sha1(Path('public/seoul-bld/'+s['source'].split('#')[0]+'.bin').read_bytes()).hexdigest()[:8],
   elements=len(boxes),corners=4*len(boxes),at225m=s['mid'],footings=len(foot),worstGroundGap=round(gap,5),overlap=walls,road=road,
   near=sorted(nearby)[:8],bounds=rnd(shape.bounds),coverOnly=s['paint']==-48)
 result['checks'].append(audit)
 print(audit)
assert len(result['checks'])==2
(base/'reconcile-structures.json').write_text(json.dumps(result,ensure_ascii=False,indent=1),'utf8')
