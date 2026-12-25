"""Back-project picked roadview features onto the plan. FOV is vertical at the 1400 x 860 reference size."""
import json, math
from pathlib import Path
import numpy as np
from bld_tiles import items
base=Path('refs/street-review')
photo=Path('refs/roadview/rapid/seocho/yIxf-oWXsN6rhRu1FDFjUw')
meta=json.loads((photo/'meta.json').read_text('utf8'))
fix=json.loads((base/'bld-corrections.json').read_text('utf8'))
x0,z0=fix['camera']
poses={s['file']:s for s in meta['shots']}
church=next(seq for _,j,*_,seq in items('-10_-1') if j==315)
pairs={'church':(church[4],church[3])}
for d,i in [(114,10),(201,14)]:
 p=next(np.array(a['pts']).reshape(-1,2)for a in fix['buildings']if a['dong']==d)
 pairs[str(d)]=(p[i],p[i+1])
samples=[
 ('church','pan-273-t30.jpg',[(768,304),(1063,150),(1230,126),(838,315),(933,269),(887,663),(1040,648)]),
 ('church','pan-284.jpg',[(694,478),(1303,475),(1113,394),(777,381),(909,381)]),
 ('114','pan-000.jpg',[(776,119),(725,369)]),
 ('201','pan-194.jpg',[(718,71),(670,106),(750,158)])]
result=dict(photo=meta['id'],date=meta['photodate'],origin=[x0,z0],width=1400,height=860,eye=2.65,
 interpretation='수직 80도, 거리뷰 높이 2.65m 가정. 정면 선분 위 좌우 거리와 카메라 위치 지면 기준 높이 역투영. 원형과 벽의 깊이 차이·카메라 자세 오차를 별도 보정하지 않음.',picks=[])
def cast(px,py,pose,a,b):
 f=430/math.tan(math.radians(.5*pose['fov']))
 pan,tilt=math.radians(pose['pan']),math.radians(pose['tilt'])
 ca,sa=math.cos(pan),math.sin(pan)
 ct,st=math.cos(tilt),math.sin(tilt)
 lateral=(px-700)/f; up=(430-py)/f
 front=ct-up*st
 ray=np.array([front*sa+lateral*ca,-front*ca+lateral*sa])
 dy=st+up*ct
 scale,frac=np.linalg.solve(np.column_stack((ray,a-b)),a-np.array([x0,z0]))
 coord=a*(1-frac)+b*frac
 assert scale>0
 return dict(px=px,py=py,fraction=round(float(frac),4),height=round(float(2.65+scale*dy),2),xz=coord.round(3).tolist())
for name,file,pts in samples:
 a,b=pairs[name]
 rows=[cast(x,y,poses[file],a,b)for x,y in pts]
 result['picks'].append(dict(face=name,file=file,start=a.round(2).tolist(),end=b.round(2).tolist(),samples=rows))
 print(name,file,[(r['fraction'],r['height'])for r in rows])
s1,s2=[p['samples']for p in result['picks'][:2]]
assert abs(s1[0]['fraction']-s2[0]['fraction'])<.005
assert abs(s1[1]['fraction']-s2[2]['fraction'])<.02
(base/'bld-projection.json').write_text(json.dumps(result,ensure_ascii=False,indent=1),'utf8')
