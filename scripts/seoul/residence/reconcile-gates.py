"""Measure gateway transform, visual bearings and fixed obstructions, including the retained 205 podium."""
import json, math
import numpy as np, shapely as sh
from pathlib import Path
from shapely import Polygon
base=Path('refs/residence')
def read(f):return json.loads(Path(f).read_text('utf8'))
W=read(base/'reconcile-gate-geometry.json')
B=W['structures'][0]['boxes']
survey=read(base/'reconcile-geometry.json')
caps=read('refs/roadview/residence/captures.json')
cams={n:v for v in caps.values()for n in v['points']}
def camera(n):
 c=survey['cameras'][str(n)]
 return np.array([c['x'],c['z']])
def sight(n,pan,x):
 img=next(i for i in cams[n]['shots'] if i['file']=='pan-'+pan+'.jpg')
 a=math.radians(img['pan'])+math.atan2(x-700,430/math.tan(math.radians(img['fov'])/2))
 return np.array([math.sin(a),-math.cos(a)])
axis=np.array([[.872,.489],[-.489,.872]])
axis/=np.linalg.norm(axis[0])
def loc(p):return (np.array(p)-camera(1))@axis.T
def poly(p):return Polygon(np.array(p).reshape(-1,2))
def rect(b):return sh.MultiPoint(np.array(b['corners'])[:,[0,2]]).convex_hull
def box(i):
 b=B[i]
 assert b['i']==i
 return rect(b)
def d(v):return round(float(v),3)
records=[r for fn in ['refs/street-review/bld-estates.json','refs/residence/reconcile-buildings.json','refs/residence/reconcile-imun.json']for r in read(fn)['buildings']]
near=[poly(r['pts']) for r in records if r['key']=='-5_-11']
footprints=sh.union_all(near)
result=dict(uid=W['structures'][0]['uid'],close=len(B),mid=W['structures'][0]['mid'],roofs=[],observed=[],piers=[],
  note='Source camera axes differ slightly. Gate 4 west pier was kept clear of the 205 podium. The raw Tier-4 shade polygon is a 2D test only. Its intersections are overhead. The street process relocates the shade.')
osm=[1473489454,1473489453,1455917385,1455917383,1524795945]
for i,r in enumerate(W['roofs']):
 p=poly(r)
 assert p.is_valid and p.distance(footprints)>.12,(i,p.distance(footprints))
 result['roofs'].append(dict(sourceWay=osm[i],ring=r,area=d(p.area),buildingGap=d(p.distance(footprints))))
# The two lintels in the actual building batch are exactly the projected, rotated footprints.
for i,j in [(34,0),(596,2)]:
 assert box(i).symmetric_difference(poly(W['roofs'][j])).area<.079
assert result['mid']>1100
# Check the actual ground contact of every large bearing column and the smaller ramp supports.
for i in [63,93,630,658,923,971,*range(317,342,4),*range(354,379,4)]:
 r=B[i];p=box(i)
 assert r['floor']<min(r['ground'])-.065 and p.area>.105,(i,r['floor'],r['ground'],p.area)
 assert not r['blocker'] and p.distance(footprints)>.1
 result['piers'].append(dict(i=i,center=np.round(loc(p.centroid.coords[0]),3).tolist(),embedded=d(min(r['ground'])-r['floor']),buildingGap=d(p.distance(footprints))))
# Fixed facilities extend above the street. A horizontal projection of the high beam is not a pier collision.
clip=[r for r in B if r['blocker']]
result['rawBlockers']=len(W['blockers'])
result['overheadOnly']=len(clip)
if clip:
 result['minHeightAboveRawBlocker']=min(d(r['floor']-max(r['ground']))for r in clip)
 assert result['minHeightAboveRawBlocker']>6.
assert len(W['structures'])==2 and W['structures'][1]['uid']=='-5_-11#4562'
gate3=W['structures'][1]
assert gate3['mid']>=170
g3=poly(W['roofs'][4])
middle=[r for r in gate3['boxes'] if g3.contains(sh.Point(r['center'][0],r['center'][2]))]
assert len(middle)>90 and min(rect(r).symmetric_difference(g3).area for r in middle)<.068
assert not any(r['blocker'] for r in middle)
bearings=[r for r in middle if r['floor']<r['grade'] and rect(r).area>1.]
assert len(bearings)==3
result['gate3']=dict(uid=gate3['uid'],mid=gate3['mid'],close=gate3['close'],interior=len(middle),views=[],
    note='The hospital-green inset in the right dark panel is schematic. Rear plane shortened to clear 128. No new barrier visible.')
for r in bearings:
 p=rect(r)
 assert r['floor']<min(r['ground'])-.06 and p.distance(footprints)>.2
 result['piers'].append(dict(gate=3,i=r['i'],center=np.round(loc(p.centroid.coords[0]),3).tolist(),embedded=d(min(r['ground'])-r['floor']),buildingGap=d(p.distance(footprints))))
for j,pan,pixel in [(0,'000',851),(0,'060',218),(1,'000',1060),(1,'060',464)]:
 cam=camera(109)
 v=np.array(W['roofs'][4]).reshape(-1,2)[j]-cam
 img=next(i for i in cams[109]['shots'] if i['file']=='pan-'+pan+'.jpg')
 az=math.atan2(v[0],-v[1])-math.radians(img['pan'])
 px=700+430*math.tan(az)/math.tan(math.radians(img['fov'])/2)
 assert abs(px-pixel)<5
 result['gate3']['views'].append(dict(point=109,pan=pan,applied=d(px),observed=pixel))
def triang(a,b,applied,desc):
 p=camera(a[0]);q=camera(b[0]);u=sight(*a);v=sight(*b)
 t=np.linalg.solve(np.array([u,-v]).T,q-p)
 assert min(t)>0
 measured=loc(p+t[0]*u)
 result['observed'].append(dict(views=[a,b],subject=desc,intersection=np.round(measured,3).tolist(),applied=applied,delta=d(np.linalg.norm(measured-applied))))
triang((117,'194',589),(2,'104',1148),[-26.96,21.11],'4 east outer column')
triang((117,'194',589),(1,'239',894),[-26.96,21.11],'4 east outer column')
triang((117,'194',1256),(1,'239',1075),[-52.58,23.59],'4 west outer column')
triang((117,'194',674),(2,'104',1089),[-33.5,17.70],'4 east arm pedestal')
triang((117,'194',883),(2,'104',1179),[-40.81,18.37],'4 center pedestal')
triang((117,'194',986),(2,'104',1205),[-43.92,18.68],'4 west pedestal')
triang((117,'000',549),(2,'060',757),[-55.30,-15.78],'2 west outer column')
triang((117,'000',549),(1,'284',1009),[-55.30,-15.78],'2 west outer column')
triang((117,'060',788),(2,'060',1052),[-24.30,-18.91],'2 east outer column')
result['maxPlanResidual']=max(r['delta']for r in result['observed'])
print('gate support',len(result['piers']),'views',len(result['observed']),'maximum offset',result['maxPlanResidual'],'min gap',min(a['buildingGap']for a in result['roofs']),'overhead',result['overheadOnly'])
(base/'reconcile-gates.json').write_text(json.dumps(result,ensure_ascii=False,indent=1),'utf8')
