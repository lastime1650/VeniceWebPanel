"""Reference-only local viewer. No map pixels sampled into game assets."""
import math,json,sys,os,hashlib
from pathlib import Path
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/street-review']
from spatial import *
from bld_tiles import items
import shapely as sh, numpy as np
rows=read('refs/street-review/candidates.json')['rows']
from collections import Counter,defaultdict
scan=read('refs/residence/expansion-scan.json')['records']
ind=read('refs/residence/expansion-independent.json')['records']
matched=[a for a in ind if not a['likelyPresent'] and a['matches'] and not a['hasConstructionOutline']]
D=read('refs/residence/expansion-corrections.json')
B=D['buildings']+D['updated'];C={n:d for j in Path('refs/roadview/residence').glob('*/meta.json')for d in [read(j)]for n in d['points']}
def angles(cam,r):
 pts=np.asarray(r['pts']).reshape(-1,2)-local(cam['lon'],cam['lat'])
 c=Polygon(pts).centroid
 bear=math.degrees(math.atan2(c.x,-c.y))%360
 theta=(np.degrees(np.arctan2(pts[:,0],-pts[:,1]))-bear+180)%360-180+bear
 return tuple(round(v,2)for v in [theta.min(),theta.max(),Polygon(pts).distance(Point(0,0)),bear])

base=Path('refs/residence')
plans={q['n']:q for f in ['plan','plan-b','plan-c','plan-d','plan-e','plan-f','plan-court'] for q in read('refs/roadview/residence/'+f+'.json')['points']}
places={
 '고덕 온빛채':[10,11,12,42,43,44],'래미안 원베일리':[13,14],'래미안 원페를라':[15,16,17,18,19,100,101,102,103,104],
 '리버센 SK VIEW 롯데캐슬':[26],'서울대벤처타운역 푸르지오':[27],'센트레빌 아스테리움 시그니처':[28],
 'e편한세상 답십리 아르테포레':[29],'영등포자이 디그니티':[30],'서울숲아이파크리버포레':[31],'인시그니아 반포':[32],
 '힐스테이트 서울숲리버':[33],'서울은평뉴타운 디에트르 더 퍼스트':[34],'힐스테이트 청량리 메트로블':[35],
 '힐스테이트 남산':[36],'잠실래미안아이파크':[37],'잠실르엘':[38],'휘경자이디센시아':[39],
 '청담르엘':[40],'힐스테이트관악센트씨엘':[41],'마곡엠밸리17단지':[95,96],'힐스테이트 장승배기역':[97],
 '은평자이더스타':[98],'반포르엘2차':[99]}
matches={n:site for site,points in places.items()for n in points}
for s in D['sites']:places.setdefault(s,[])
def group(name):
 return [r for r in B if r['site']==name or name=='래미안 원베일리'and r['site']=='원베일리 스퀘어' or name=='고덕 온빛채'and r['site']=='고덕 온빛채 경로당,피트니스']
transformer=pyproj.Transformer.from_crs(4326,5179,always_xy=True)
def grid(x,z):
 e,n=transformer.transform(127.115+x/K,37.5025-z/110574)
 return (e-90112)*2,(n-1192896)*2
def georef(name,numbers):
 buildings=group(name)
 old=[r for r in D['removed']if r['site']==name]
 nodes={}
 for i in numbers:
  cam=C.get(i)or plans[i]
  nodes[str(i)]=list(local(cam['lon'],cam['lat']))
 extra=[]
 if name=='잠실르엘':
  for b in map(json.loads,Path('data/seoul/rapid/osm/-1_-2.ndjson').read_text('utf8').splitlines()):
   if b['id']in {f'w{i}' for i in range(1563971599,1563971612)}:extra.append(dict(site=name,dong=int(b['t']['name'][:3]),pts=b['r'][0]))
  assert len(extra)==13
 subjects=buildings+old+extra
 a=np.array([xy for r in subjects for xy in np.asarray(r['pts']).reshape(-1,2).tolist()]+list(nodes.values()))
 en=np.column_stack(grid(*a.T))
 extent=max(768,int(np.max(np.ptp(en,axis=0))+128))
 E,N=(en.min(0)+en.max(0))*.5;left,top=round(E-extent/2),round(N+extent/2)
 def project(xz):
  e,n=grid(*np.asarray(xz).reshape(-1,2).T)
  return np.column_stack((e-left,top-n)).round(1).reshape(-1).tolist()
 tiles=[];missing=0
 for i in range(left//256,(left+extent-1)//256+1):
  for j in range((top-extent)//256,(top-1)//256+1):
   key=f'{i}_{j}'
   if Path('refs/satellite/rapid/13/'+key+'.png').exists():tiles.append([key,i*256-left,top-256*j-256])
   else:missing+=1
 rows=[]
 for b in subjects:
  pts=project(b['pts'])
  label=Polygon(np.asarray(pts).reshape(-1,2)).representative_point()
  category='old'if 'reason'in b else'hold'if 'height'not in b else'estimate'if 'height'in b.get('inferred',[])else 'update'if'oldHeight'in b else'new'
  rows.append(dict(dong=b.get('dong'),type=category,fl=b.get('floors'),height=b.get('height'),pts=pts,label=[round(label.x,1),round(label.y,1)]))
 x,z=a.mean(axis=0);e,n=grid(x,z);u,v=grid(x,z-50)
 return dict(width=extent,tiles=tiles,missing=missing,buildings=rows,points={n:project(xz)for n,xz in nodes.items()},
   gridAngle=round(math.degrees(math.atan2(u-e,v-n)),4))
maps={site:georef(site,ns)for site,ns in places.items()}
observations={
 10:'촬영 방위를 판독하지 못해 제외',
 11:'최근접 파노라마가 계획 좌표에서 78.9m 떨어져 제외',
 12:'아리수로 쪽 방음벽과 수목이 저층을 가린다. 42번 단지 안쪽에서 교차 확인했다.',
 13:'반포대로 서남쪽 114동 모서리와 뒤편 115동의 번호, 방음·조경 전면부 확인. 역광으로 벽색 판단 제외.',
 14:'신반포로의 유리 상가층이 114동 하단을 가린다. 원베일리 스퀘어는 별도 대장과 외곽을 썼다.',
 15:'촬영 방위를 판독하지 못해 제외',
 16:'방배로31길에서 201동 번호와 두 단지의 출입구를 확인했다. 출입구 위치는 도형 경계와 구분한다.',
 17:'2025년 8월 입주 전이다. 미완성 흙면과 콘크리트 턱, 적재 차량은 현행 식재나 진입부의 근거에서 제외했다.',
 18:'입주 전 공사 중인 도로에서 북측 203동 외곽을 확인했다. 가림막과 임시 보행판은 제외했다.',
 19:'입주 전 서측 진입부다. 공사 차량, 장비와 차폐막을 제외하고 고층 벽선만 참조했다.',
 26:'촬영 방위를 판독하지 못해 제외',
 27:'약수암길의 짙은 청록색 측벽 307동과 남서쪽 안뜰의 306동 외곽. 경사와 옹벽이 저층 윤곽에 영향을 준다.',
 28:'촬영 방위를 판독하지 못해 제외',
 29:'한천로11길 저층 주거지 틈으로 상부 일부만 보인다. 101동 층수와 외곽 불일치는 해소하지 못했다.',
 30:'양산로 출입로 좌우 103·104동 번호와 녹색 간판의 저층 근린생활시설을 확인했다. 상가 개별 외곽을 확인할 수 없어 새 상가는 보류했다.',
 31:'왕십리로11길에서 출입구와 상가를 확인했다. 한 동으로 붙은 기단에서 주거 탑 도형을 나눴다. 별도 기단과 상가 위치는 확정하지 않았다.',
 32:'동광로19길의 두 고층동과 저층 중정을 구분했다. 해당 지번의 표제부가 업무시설인 인시그니아 반포로 확인됐다.',
 33:'금호로에서 115·114동 번호를 확인했다. 저층 상가 표제부는 지상층과 높이가 모두 0이어서 기단 모델은 보류했다.',
 34:'연서로의 1403·1402동 측벽 번호와 뒤쪽 고층 열을 확인했다. 나뭇가지와 가로수가 지면을 가리고 있다.',
 35:'왕산로28길 두 타워 사이 틈과 층띠를 확인했다. 주차 차량과 인근 골목의 임시 요소는 제외했다.',
 36:'퇴계로46길에서 남산 공동주택 외벽 개구부와 꺾인 가로를 확인했다. 맞은편 반사면과 전경 가림을 구분했다.',
 37:'올림픽로 북측 방음벽 너머 잠실래미안아이파크를 확인했다. 남쪽 다른 단지와 구분하고 지상층은 방음벽 너머 추정하지 않았다.',
 38:'오금로 동측의 신축 고층동을 확인했다. 13동 각각의 층수와 높이를 뒷받침할 근거가 부족해 보류했다.',
 39:'촬영 방위를 판독하지 못해 제외. 휘경동 172번지 대조와 기관추천 배치도를 사용했다.',
 40:'촬영 방위를 판독하지 못해 제외. 개별 NGII 동·층 및 롯데건설 사업개요를 사용했다.',
 41:'촬영 방위를 판독하지 못해 제외. 개별 NGII 동·층 및 현대건설 입주완료 현황을 사용했다.',
 42:'단지 안쪽에서 온빛채 글자와 표식이 있는 206동, 동쪽 205동, 남쪽 202동을 확인했다. 저층 일부는 주차 진입 덮개에 가려진다.',
 43:'아리수로87길의 204·205동 사이 투명 방음벽이 겹쳐 보인다. 방음벽 프레임을 동 외곽으로 사용하지 않았다.',
 44:'아리수로 방음벽과 양방향 도로가 전경이다. 남측 시야는 덮인 저층 위치를 독립적으로 확정하지 못한다.',
 95:'촬영 방위를 판독하지 못해 제외. 마곡 공공주택의 대장 사용승인일은 2026년 7월 31일이다.',
 96:'촬영 방위를 판독하지 못해 제외. 마곡의 기존 GIS 시설물 1건은 신축 1703동과의 중첩으로 철거를 추정했다.',
 97:'촬영 방위를 판독하지 못해 제외. 장승배기역 101·102동의 공사 중 기단은 합쳐져 있어 개별 OSM 외곽을 썼다.',
 98:'촬영 방위를 판독하지 못해 제외. 은평 101동은 공동주택과 업무시설의 층수 및 높이가 일치한다.',
 99:'신반포로23길에서 201·203동 고층동과 그 사이 틈을 확인했다. 발행본의 1층 분류를 대장 및 OSM으로 바로잡았다.',
 100:'서쪽에서 올려다본 104·105동과 연속된 문주. 어두운 전면 프레임과 실제 탑 외곽을 구분했다.',
 101:'횡단보도 중심 시야. 329°에서 북측 문주 너머 두 주거동 사이를 확인했다.',
 102:'동쪽에서 본 북측 탑 측면과 덮개. 앞쪽 택배 차량은 임시물이므로 배치 근거에서 제외했다.',
 103:'남쪽 진입부 돌담, 조경과 북쪽 출입부 사이 도로가 이어진다. 가로 가장자리 수목이 일부 벽면을 가린다.',
 104:'동쪽 교차로에서 105동 측면과 반대편 204동을 구분했다. 횡단보도 너머 공사 가림막을 단지 경계 판단에 쓰지 않았다.',
}
# Point, heading, building number, observed source width in the contact view, left and right x.
# Both 1400x860 source images and reduced images have the same aspect.
edges=[(13,239,114,620,225,391),(16,239,201,620,None,269),(27,239,306,500,53,281),
 (30,194,103,540,None,158),(30,194,104,540,293,None),(33,104,115,540,82,205),
 (34,104,1403,540,34,91),(34,104,1402,540,314,364),(42,0,206,600,319,455),(42,104,205,600,152,316),
 (99,284,201,555,177,310),(99,284,203,555,330,427)]
def projected(cam,shot,r):
 left,right,near,bearing=angles(cam,r)
 center=(bearing-shot['pan']+180)%360-180
 start=left-bearing+center;end=right-bearing+center
 scale=430/math.tan(math.radians(shot['fov']*.5))
 reach=math.degrees(math.atan2(700,scale))
 if start>reach or end< -reach:return None
 return dict(site=r['site'],dong=r['dong'],bearing=round(float(bearing),2),range=[round(float(left),2),round(float(right),2)],nearest=near,
     x=[round(700+scale*math.tan(math.radians(t)),1) if abs(t)<89 else None for t in (start,end)])
captures={}
for i,name in sorted(matches.items()):
 row=dict(name=name,plan=plans[i],notes=observations.get(i,''));captures[i]=row
 if i not in C:continue
 cam=C[i]
 frames=[]
 for s in cam['shots']:
  assert (Path('refs/roadview/residence')/cam['id']/s['file']).is_file()
  projectedRows=[]
  if s['tilt']==0:projectedRows=[v for r in group(name) if (v:=projected(cam,s,r))]
  frames.append(dict(s,projected=sorted(projectedRows,key=lambda b:b['nearest'])))
 row.update(id=cam['id'],lon=cam['lon'],lat=cam['lat'],date=cam['photodate'],plannedOffset=cam['plannedOffsetM'],road=cam['title'],shots=frames)
errors=[]
for i,h,b,width,lo,hi in edges:
 s=next(v for v in captures[i]['shots']if v['file']=='pan-%03d.jpg'%h)
 data=next(x for x in s['projected']if x['dong']==b)
 for j,x in enumerate([lo,hi]):
  if x is None:continue
  xp=data['x'][j];actual=1400*x/width
  k=430/math.tan(math.radians(s['fov']/2))
  e=math.degrees(math.atan((actual-700)/k)-math.atan((xp-700)/k))
  errors.append(dict(point=i,dong=b,file=s['file'],side=['left','right'][j],pan=s['pan'],observed=round(actual,1),projected=xp,
    errorPx=round(actual-xp,1),bearingError=round(e,2),nearest=data['nearest']))
metrics=dict(available=sum('id'in r for r in captures.values()),frames=sum(len(r.get('shots',[]))for r in captures.values()),
  planned=len(captures),edgeCount=len(errors),pixelAbsolute=np.percentile([abs(t['errorPx'])for t in errors],[50,90,100]).round(1).tolist(),
  bearingAbsolute=np.percentile([abs(t['bearingError'])for t in errors],[50,90,100]).round(2).tolist(),
  panels=len(maps),tiles=sum(len(p['tiles'])for p in maps.values()),missing=sum(p['missing']for p in maps.values()))
print(metrics)
print([(x['point'],x['dong'],x['side'],x['errorPx'],x['bearingError'])for x in errors])
write(base/'expansion-observations.json',dict(captures=captures,metrics=metrics,edgeChecks=errors))
write(base/'expansion-plans.json',maps)
template=Path(__file__).with_name('expansion-visual.html').read_text('utf8')
payload=json.dumps(dict(maps=maps,captures=captures,metrics=metrics),ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
(base/'expansion-view.html').write_text(template.replace('__DATA__',payload),'utf8')
