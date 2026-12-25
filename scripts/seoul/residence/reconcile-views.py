"""Validate known wall normals, label anchors and retail aperture orientation from the archived field shots.
    This estimates the projection in the original frame. No image or texture is generated."""
import math,json
from pathlib import Path
import numpy as np
from shapely import Polygon

base=Path('refs/residence')
qa=json.loads((base/'reconcile-geometry.json').read_text('utf8'))
captures=json.loads(Path('refs/roadview/residence/captures.json').read_text('utf8'))
source=Path('refs/roadview/residence')
names={'I':'이문아이파크자이','L':'래미안 라그란데','F':'올림픽파크포레온','B':'래미안 원베일리','G':'원베일리 스퀘어','P':'래미안 원페를라','O':'고덕 온빛채'}
cameraHeight=2.50
names.update({27:'서울대벤처타운역 푸르지오',29:'e편한세상 답십리 아르테포레',30:'영등포자이 디그니티',31:'서울숲아이파크리버포레',32:'인시그니아 반포',33:'힐스테이트 서울숲리버',34:'서울은평뉴타운 디에트르 더 퍼스트',35:'힐스테이트 청량리 메트로블',36:'힐스테이트 남산',37:'잠실래미안아이파크',38:'잠실르엘',39:'휘경자이디센시아',40:'청담르엘',41:'힐스테이트관악센트씨엘',95:'마곡엠밸리17단지',97:'힐스테이트 장승배기역',98:'은평자이더스타',99:'반포르엘2차'})
records={}
for path in ['refs/street-review/bld-estates.json',base/'reconcile-buildings.json',base/'expansion-corrections.json',base/'reconcile-imun.json']:
 doc=json.loads(Path(path).read_text('utf8'))
 for row in doc['buildings']+doc.get('updated',[]):
  site=row['site']
  if row.get('unit'):site+=' '+row['unit']
  records[site,row['dong']]=row['pts']
real={(b['site'],b['id']):b for b in qa['buildings']}

# Manual label centres in 1400 by 860 source frames. Second views are independent pan checks, same camera.
# Site, building, wall index, point, frame, pixel centre, position along outward wall u, draw height.
observations=[
 ('I',106,17,149,'149',435,209,.392,34.55),
 ('I',107,7,149,'149',1204,203,.449,43.77),
 ('I',107,7,149,'194',699,266,.449,43.77),
 ('I',107,7,149,'239',184,199,.449,43.77),
 ('I',107,11,149,'194',568,290,.596,35.57),
 ('I',202,0,146,'149',1122,299,.528,31.62),
 ('I',202,0,146,'194',653,329,.528,31.62),
 ('I',202,0,147,'194',1036,170,.528,31.62),
 ('I',202,0,147,'239',595,207,.528,31.62),
 ('I',202,17,146,'194',514,340,.561,31.15),
 ('I',202,17,147,'149',1169,141,.561,31.15),
 ('I',202,17,147,'194',679,218,.561,31.15),
 ('I',202,17,147,'239',142,113,.561,31.15),
 ('I',203,0,147,'239',1088,251,.537,32.04),
 ('I',203,0,147,'284',628,287,.537,32.04),
 ('I',203,7,146,'194',949,261,.399,33.14),
 ('I',203,7,146,'273-t30',81,464,.399,33.14),
 ('I',204,11,145,'194',716,264,.50,30.98),
 ('I',204,11,145,'213-t30',546,530,.50,30.98),
 ('I',205,11,145,'194',854,230,.303,28.1),
 ('I',205,11,145,'213-t30',679,512,.303,28.1),
 ('I',205,11,145,'239',423,210,.303,28.1),
 ('I',206,1,145,'239',797,329,.50,30.34),
 ('I',206,1,145,'213-t30',1086,579,.50,30.34),
 ('I',208,19,147,'239',1169,271,.586,32.15),
 ('I',208,19,147,'284',677,312,.586,32.15),
 ('I',102,17,122,'194',457,331,.341,38.99),
 ('I',102,17,122,'153-t30',855,610,.341,38.99),
 ('I',103,11,122,'149',676,293,.412,37.52),
 ('I',103,11,122,'194',139,228,.412,37.52),
 ('I',103,11,122,'153-t30',641,564,.412,37.52),
 ('I',104,0,122,'213-t30',806,174,.433,34.4),
 ('I',104,0,122,'273-t30',447,103,.433,34.4),
 ('I',104,14,122,'213-t30',380,315,.46,33.2),
 ('I',104,14,122,'194',510,43,.46,33.2),
 ('I',105,15,122,'239',832,124,.38,31.15),
 ('I',105,15,122,'284',398,86,.38,31.15),
 ('I',105,15,122,'213-t30',1051,361,.38,31.15),
 ('I',105,15,122,'273-t30',542,414,.38,31.15),
 ('I',105,0,122,'284',693,231,.458,31.23),
 ('I',105,0,122,'329',173,144,.458,31.23),
 ('I',105,0,122,'239',1199,154,.458,31.23),
 ('I',105,0,122,'273-t30',785,505,.458,31.23),
 ('P',204,14,102,'093-t30',1110,349,.405,22.45),
 ('P',204,14,102,'149',601,134,.405,22.45),
 ('P',204,14,102,'153-t30',583,423,.405,22.45),
 ('P',204,14,104,'153-t30',858,403,.405,22.45),
 ('P',302,18,104,'153-t30',492,566,.617,25.99),
 ('P',302,18,104,'093-t30',1093,541,.617,25.99),
 ('P',201,14,103,'153-t30',907,333,.49,24.1),
 ('P',105,14,102,'329',1034,441,.27,2.723),
 (27,307,10,27,'273-t30',1053,294,.50,20.46),
 (30,102,21,30,'213-t30',367,584,.53,24.85),
 (30,103,23,30,'153-t30',709,515,.744,24.18),
 (30,103,23,30,'194',270,181,.744,24.18),
 (30,104,18,30,'213-t30',633,414,.862,24.85),
 (30,104,18,30,'194',794,114,.862,24.85),
 (33,115,13,33,'093-t30',565,395,.604,19.7),
 (33,114,2,33,'093-t30',1044,296,.47,25.8),
 (34,1402,3,34,'093-t30',955,473,.564,12.1),
 (34,1402,3,34,'153-t30',417,467,.564,12.1),
 (34,1403,3,34,'093-t30',346,495,.564,12.1),
 (34,1408,16,34,'153-t30',581,560,.30,17.4),
 (35,101,23,35,'273-t30',214,163,.21,17.456),
 (35,102,2,35,'273-t30',1355,120,.892,17.456),
 ('O',204,0,43,'273-t30',377,433,.9556,15.648),
 ('O',204,0,43,'239',684,196,.9556,15.648),
 ('O',205,2,42,'093-t30',764,331,.61,33.68),
 ('O',205,2,42,'153-t30',287,205,.61,33.68),
 ('O',206,4,42,'333-t30',962,258,.377,35.54),
 ('O',206,4,42,'014-t30',668,318,.377,35.54),
 (37,104,2,37,'333-t30',510,371,.659,28.874),
 (37,104,2,37,'273-t30',984,343,.659,28.874),
 (37,104,2,37,'329',509,64,.659,28.874),
 (37,102,2,37,'273-t30',580,609,.309,28.755),
 (37,102,2,37,'239',902,330,.309,28.755),
 ('L',101,20,109,'060',360,198,.582,18.74),
 ('L',101,20,109,'000',955,211,.582,18.74),
 ('L',203,33,1,'213-t30',690,374,.281,18.1),
 ('L',203,33,1,'194',863,40,.281,18.1),
 ('L',205,33,2,'194',711,50,.322,19.7),
 ('L',205,33,25,'194',159,96,.322,19.7),
 ('L',205,33,25,'104',1177,120,.322,19.7),
 ('L',206,0,25,'239',744,178,.231,21.84),
 ('L',206,0,25,'284',267,98,.231,21.84),
 ('L',206,0,25,'273-t30',449,433,.231,21.84),
 ('L',206,0,2,'239',954,263,.231,21.84),
 ('L',206,0,2,'284',527,273,.231,21.84),
 ('F',101,11,3,'194',758,88,.50,24.1),
 ('F',102,3,3,'194',1036,131,.77,37.2),
 ('F',102,3,3,'239',593,174,.77,37.2),
 ('F',111,19,3,'194',151,122,.50,24.6),
 ('F',121,15,4,'273-t30',812,165,.50,31.8),
 ('F',210,2,4,'239',460,184,.50,38.3),
 ('F',210,2,4,'273-t30',31,333,.50,38.3),
 ('F',320,0,5,'273-t30',879,34,.50,52.6),
 ('F',201,2,6,'284',488,95,.389,42.1),
 ('F',201,2,6,'239',912,96,.389,42.1),
 ('F',201,2,6,'273-t30',610,414,.389,42.1),
 ('F',208,14,116,'329',896,135,.36,33.81),
 ('F',208,14,116,'000',603,146,.36,33.81),
 ('F',205,8,6,'104',567,278,.50,35.9),
 ('F',202,9,6,'104',1095,179,.50,40.5),
 ('B',114,35,13,'213-t30',963,233,.39,34.0),
 ('B',114,35,13,'273-t30',543,271,.39,34.0),
 ('B',115,0,13,'273-t30',771,512,.37,34.0),
 ('P',105,14,16,'329',1294,431,.27,2.723),
 ('P',105,14,16,'014-t30',744,727,.27,2.723),
 ('P',201,14,16,'213-t30',641,470,.49,24.1),
 ('P',201,14,16,'153-t30',1245,356,.49,24.1),
 ('F',419,20,24,'093-t30',340,181,.5,39.5),
 ('G',0,7,14,'329',707,350,32.3/93,5.0),
 ('G',0,7,14,'329',968,350,24.8/93,5.0),
]

def rounded(*vec):return [round(float(i),3) for i in vec]
def review(row):
 letter,dong,index,point,frame,x,y,ratio,level=row
 key=(names[letter],dong)
 b=real[key]
 ref=qa['cameras'][str(point)]
 cap=captures[ref['id']]
 shot=next(k for k in cap['shots'] if k['file']=='pan-'+frame+'.jpg')
 assert (source/ref['id']/shot['file']).exists()
 cam=np.array([ref['x'],ref['z']])
 lh=b['low']-ref['terrain']-cameraHeight
 pts=np.array(records[key]).reshape(-1,2)
 a=pts[index];z=pts[(index+1)%len(pts)]
 if not Polygon(pts).exterior.is_ccw:a,z=z,a
 v=z-a;length=np.linalg.norm(v);n=np.array([v[1],-v[0]])/length
 assert (cam-a)@n>0 and level<b['h']
 paint=dict(b['paints'])[index]
 assert -80<=paint<=-22 or paint==-135
 theta,phi=math.radians(shot['tilt']),math.radians(shot['pan'])
 f=430/math.tan(math.radians(shot['fov'])/2)
 right=np.array([math.cos(phi),math.sin(phi)])
 front=np.array([math.sin(phi),-math.cos(phi)])
 def pixel(t,h):
  d=a+t*v-cam
  depth=d@front*math.cos(theta)+(h+lh)*math.sin(theta)
  up=(h+lh)*math.cos(theta)-d@front*math.sin(theta)
  return np.array([700+f*(d@right)/depth,430-f*up/depth])
 proj=pixel(ratio,level)
 vy=(430-y)/f
 ray=front*(math.cos(theta)-vy*math.sin(theta))+right*((x-700)/f)
 k=((a-cam)@n)/(ray@n)
 where=(cam+ray*k-a)@(v/length)
 height=k*(math.sin(theta)+vy*math.cos(theta))-lh
 err=np.linalg.norm(proj-[x,y])
 maxDist=max(-where,where-length,0)
 assert 0<height<b['h']+5,(row,maxDist,height)
 return dict(site=key[0],dong=dong,wall=index,paint=paint,length=round(float(length),3),
  point=point,pano=cap['id'],date=cap['photodate'],shot=shot,
  observed=[x,y],predicted=rounded(*proj),errorPx=round(float(err),2),
  planeHitMetres=rounded(where,height),drawMetres=rounded(ratio*length,level),
  planeU=round(float(where/length),3),beyondWall=round(float(maxDist),3),
  oblique=abs(float(ray@n))<.45,normal=rounded(*n),camera=rounded(ref['x'],ref['terrain']+cameraHeight,ref['z']),
  wallCenter=rounded(*(a+v/2.)),limits=[rounded(*pixel(t,level)) for t in (0.,1.)])
hits=[review(q) for q in observations]
assert len(set((q['site'],q['dong']) for q in hits if q['dong']))==49
errors=[q['errorPx'] for q in hits if q['dong']]
data=dict(image=[1400,860],reference='vertical fov 80 degrees; terrain + 2.50 m; direct pan, positive tilt up; pixels sampled manually',
  description='Uncalibrated field-frame offsets. Repeated views share one location. Estimates may land outside the source contour, which is never shifted to force a match.',
  labels=len({(q['site'],q['dong'])for q in hits if q['dong']}),observations=len(hits),labelMedianPx=round(float(np.median(errors)),2),labelMaxPx=max(errors),
  labelOutsidePlane=sum(q['beyondWall']>0 for q in hits if q['dong']),samples=hits)
(base/'reconcile-views.json').write_text(json.dumps(data,indent=1,ensure_ascii=False),'utf8')
print('median',data['labelMedianPx'],'max',data['labelMaxPx'])
for h in hits:print(h['point'],h['dong'],h['wall'],h['observed'],h['errorPx'],h['planeU'],h['planeHitMetres'],h['drawMetres'])
