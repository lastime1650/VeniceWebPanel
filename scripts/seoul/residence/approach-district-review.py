"""Aerial / HD / OSM / survey control board for the 25-district sample.
Saved reference files are linked from HTML. No provider imagery enters the app.
Requires approach-district.py and both modes of approach-check.mjs first.
"""
from pathlib import Path
from html import escape
import runpy
m=runpy.run_path(str(Path(__file__).with_name('approach-district.py')))
globals().update({k:v for k,v in m.items() if not k.startswith('_')})
D={int(k):v for k,v in read(reg).items()}
layer=read(ref/'approach-district-patches.json')
old=read(ref/'approach-district-existing.json')
runtime=read(ref/'approach-runtime.json')
plans={i['n']:i for p in Path('refs/roadview/residence').glob('plan-gu*.json')for i in read(p)['points']}
rings=read(ref/'approach-rings.json')

notes={
35:'113·114에서 양측 노면과 연석 제어. 세부 공사면·주차장 입구는 별도 문주 도형으로 이어짐',
45:'삼성로51길과 남부순환로395길의 모퉁이. 000·284·329에서 독립 볼록거울 2개와 판석 옹벽, 060과 149·239에서 황색 횡단 세 방향과 적색 차도. 현장 판독한 보호구역 안내판 한 곳. 진입 각도 및 반사경 크기 추정',
46:'194·284의 각기 다른 골목 과속방지턱 2개와 20 표기. 코너 거리·축은 OSM과 HD로 대조. 부지 안쪽 반사경은 보도 폭 부족으로 제외',
47:'기존 흰색 횡단과 소규모 교차부 유지. 촬영 차량이 노면을 가려 경계 변경 보류',
48:'000·149·194 서쪽 난간의 녹색·황색 원형 세부, 양측 가장자리선과 방지턱. 동쪽 벽과 도로 사이 여유 폭 22~31cm로 확인해 화분 제외',
49:'미성3길은 비탈과 지하층 입구, 정차된 차들로 연석 폭이 불명확해 차도 변경 보류',
50:'104·149와 284·329에서 양단 속도턱, 30 도색. 주차선 양끝과 안내 난간을 분리해 배치',
51:'194의 정지선·황색 중심과 제한속도. 북쪽 굴곡까지 붉은 면을 확대할 근거는 부족',
52:'000·194의 황색 도색과 한 곳의 턱, 30 표기. 284 사유 출입구는 기존 접근로 유지',
53:'동일로217길 상가 앞 좁은 보행 띠와 길가 주차 점유. 차도와 기존 보행로 경계 유지',
54:'A004 13770 기존 흰색 8조각을 같은 자리 황색으로 대체. 284·329에서 확인된 다음 방지턱과 정지선',
55:'104·284의 우측 주차선. 고정 주차면만 표시하며 차량은 반영하지 않음',
56:'000·194의 짧은 방지턱, 황색 점선과 흰색 주차선. 수목 그림자로 가려진 폭 추정',
57:'교차로 측 기존 HD 등급과 횡단 표시를 우선해 유지. 단지 쪽 규제선은 원근 오차가 커 보류',
58:'모래내로 본선과 진입 분기 조사. 104·194 양쪽 방지턱은 교차부 재투영 검증 미완료',
59:'060의 방지턱과 194·239의 어린이 보호와 속도 제한 도색. 곡선은 기존 HD 굴곡 유지',
60:'000·194 골목과 놀이시설 경계. 현행 철제 경계와 놀이터는 별도 조경 작업 우선',
61:'000·329에서 확인한 북쪽 접근 적색면과 30, 보호구역. 남쪽 회색 노면은 황색 가장자리만 적용',
62:'104·194·284·329 양쪽 벽과 주차장. B002 #482478·482479 실제 선형과 HD를 대조한 낮은 벽돌 기단·기둥·녹색 철망. 남동쪽 주차장 개구 보존. 기둥 간격은 가림 구간 추정',
63:'강한 역광 구간. 수목과 주차 영역 때문에 보행선 경계의 현시점 변경 근거 불충분',
64:'선유로 다차로 진입부. 촬영된 공사구역과 임시 통제물은 현행 구조로 고정하지 않음',
65:'이촌로 분리봉과 차로 검토. 대로 중앙 도색의 끝점과 주기가 한 시점만으로 불명확',
66:'서오릉로 주도로 HD 차로·교차로 실선형 보존. 가로막은 신호기와 보행자 가림 분리',
67:'104 방지턱과 황색 노견 위주. 284의 반대방향 점포 앞 표식은 시야 부족으로 보류',
68:'000·194·239에서 이어지는 적색 차도. 눈은 계절성이 높아 제외하고 콘크리트 옹벽과 난간은 별도 경계 측량분 사용',
69:'060·104의 CCTV 녹화중 황색 도색, 194·239의 방지턱과 주차선. 카메라 장비는 신규 생성하지 않음',
70:'대로 교차부 차로, 황색 횡단과 기존 HD 차선 대조. 보행 신호와 대형 교차로까지 바뀔 수 있어 유지',
71:'A004 7734의 같은 10개 위치를 황색으로 바꾸고 000 적색 차로·중앙 빗금, 060·104의 사선 노면과 보행 난간 반영',
72:'104·284 단지 주차 경계선 부분. 원격 주차와 화단 안쪽은 보류',
73:'060·104·149·194에서 확인되는 학교 진입 적색 포장·어린이 보호구역·30, 측면 황색과 안쪽 흰색 횡단. 149의 기점·종점 황색 사각틀. 40m 이상 떨어진 원래 A004 두 곳 유지',
74:'000·060·104에서 보이는 곡선 합류 적색면. 가려진 동측 보도와 신호는 추정하지 않음',
75:'104·284에 보이는 방지턱, 일방통행과 화살표·주차선. 끝점은 확인 구간까지만 반영',
76:'공동 주차장 입구 및 단지 내부 석재 보행축. 차량 진입 여부와 바닥 단차는 가려져 보류',
77:'104·284 도색 띠가 순차적으로 보이는 차로와 주황색 중앙선, 한쪽 보행 난간. 임시 공사 울타리 제외',
78:'060·104와 284 사이의 이중 황색 곡선과 양쪽 녹색 보행면. 나무 중심선을 따라 전체 폭보다 좁게 제한',
79:'마들로 옹벽 옆 골목. 상·하부 혼재와 차폐로 차도 경계 재설정 보류',
80:'약령시로21길 양방향의 주차선 표본만 반영. 접근 화단과 고목 사이의 좁은 보도 유지',
81:'000·060 방지턱과 양쪽 황색 보호 난간, 반대차로 마름모·중앙선. 원 A004 확인 가능한 구간은 유지',
82:'백범로31길 입구. 본선 HD 30개 표지선과 A004 도색 75조각이 유지되는 구간. 신호 체계와 차로 폭 변경을 보류',
83:'060과 역방향 239의 통일로48길 갓길 황색 점선. 경사진 도로의 OSM과 HD가 5m 이상 차이나므로 수치지도와 HD 경계를 채택',
84:'000·149·194·329 교차부의 적색 노면과 서로 다른 두 방향의 황백색 방지턱. 북쪽을 향한 녹색 보행 띠와 금속 난간. 추가 단속 시설은 원거리 형태까지 불확실해 보류',
85:'060에서 횡단 두 갈래 중 A004 1457에는 북측 갈림길 도색만 있음. 독서당로59길 본선 횡단과 194·239의 방향 화살표·정지선만 추가. 1473 유지',
86:'HD 차도에서 40.79m, NGII 외곽에서 41.65m 떨어진 공백. 060·104·194·239, B002 #408688, #408684와 OSM w416461519·w380308682로 보도·차도·일방 진입금지·난간을 연결. 정류장 뒤 도로 폭은 추정',
87:'149·194에 보이는 일방통행 도색과 화살표 및 주차면, 000의 황색 점선. 건물 하부 주차장에 걸친 동측 녹색은 구역이 불분명해 보류',
88:'2022년 사진. 건물 사이 사유 통로에서 관측한 석재·담장은 차도임을 단정하지 않음',
89:'문래로4길 상가 안쪽 주차장. 양측 주차 차량이 보도를 가리고 실제 도로까지 약 10m 떨어져 있어 주차 구획과 내부 바닥 재지정 보류',
90:'104·284의 내리막. 노란 테두리가 있는 도색 두 곳과 흰색 방향 표지. 차량에 가린 문구와 단지 안쪽 주차 공간은 보류',
91:'서울둘레17길. OSM 산책로와 진흥로19길이 가깝고 사진에 노면 도색은 없어 유지',
92:'060·104의 분홍색과 청색 유도선, 황색 사선과 방향 표시. 194·284로 확인한 서편 단지 입구 횡단. 동측 대로의 HD 도색과 겹치지 않게 끊음',
93:'신당삼성 목표점에서 50.9m 이동한 실제 촬영점은 매봉18길(w381737978). 060·104·194·239의 적색 미끄럼방지 띠, 중앙 황색 실선과 가장자리 점선, 보호구역 문구와 30 표지판, 은색 난간. 표지·가로등 위치와 폭은 경사와 원근을 고려한 추정. 주동은 수목에 가려 제외',
94:'000·060·194·284에서 두 줄의 황색 횡단. 봉화산로 A004 11082 기존 흰색 2×10개 조각만 같은 자리 황색으로 대체하고 북측 샛길의 황색 횡단과 본선 적색 도로를 연결',
113:'왕산로28길 북쪽. 000 방지턱과 30, 194·239 문주 진입 연석 분리',
114:'149·194 도로 끝 일방 진입금지와 황색·흰색 턱. 북쪽 113과 동일한 좌표계',
118:'000·149·194의 돌쌓기 화단과 차도 사이 보행면. OSM w1456053201 반영 후 공원 식재와 이격',
119:'000·194의 공원 서쪽 접근로 및 112 맞은편. w1582801232 보행축과 접속·보행 검증',
}
palette={
 'aerial':('항공','#e8e8f2'), 'hd':('원 차도·보도','#8cb4cd'), 'source':('수치지도','#cdb1ef'), 
 'osm':('OSM 선형','#86f3d0'), 'zebra':('원 횡단','#ee83bc'), 
 'new':('접속면','#65dddd'),'tones':('색상 포장','#ff705c'),
 'marks':('도색·문구','#ffdd77')}
def worldShape(p):
 return Polygon(np.array(p[0]).reshape(-1,2),[np.array(g).reshape(-1,2)for g in p[1:]])
def data(n):
 ids={45:[45,451,452],46:[46,461],84:[84,841],35:[113],114:[113]}.get(n,[n])
 plan=plans.get(n,{})
 rec=dict(n=n,gu=plan.get('gu',''),planned=plan.get('site',''),evidence=notes[n],status='미확보')
 if n not in D:return rec,''
 d=D[n];x,z=d['x'],d['z']
 ids=[i for i in ids if str(i)in layer]
 area=defaultdict(float)
 x0,z0=grid(x,z);left=round(x0-168);top=round(z0+168);q=Point(x,z)
 def trace(points):
  a=np.asarray(points)
  if not len(a):return ''
  e,t=grid(*a.T)
  return 'M'+' '.join(map(str,np.column_stack((e-left,top-t)).round(2).ravel()))
 def draw(p):
  if p.is_empty:return ''
  if p.geom_type=='Polygon':
   return trace(p.exterior.coords)+'Z'+''.join(trace(t.coords)+'Z'for t in p.interiors)
  if p.geom_type in ['LineString','LinearRing']:return trace(p.coords)
  return ''.join(draw(t)for t in getattr(p,'geoms',[]))
 def path(layer,p,color,alpha,stroke):
  geo=draw(p)
  if not geo:return
  svg.append(f'<path class="{layer}" fill-rule="evenodd" d="{geo}" fill="{color}" fill-opacity="{alpha}" stroke="{color}" stroke-width="{stroke}"/>')
 svg=[f'<svg viewBox="0 0 336 336" role="img" aria-label="{n}번 기준 항공과 GIS"><g class="aerial">']
 for key,u,v in d['satellite']:svg.append(f'<image x="{u}" y="{v}" width="256" height="256" href="../satellite/rapid/13/{key}.png"/>')
 svg.append('</g>')
 layers=['hd','ngiiRoad','ngiiWalk','osm','seoulA004'];near={};distance={}
 for key in layers:
  rows=[]
  for num,p,t in d[key]:
   g=translate(shape(p),x,z)
   if g.is_empty:continue
   gap=g.distance(q)
   if key=='hd':distance[num]=round(gap,3)
   if key=='osm' and (not t or not t.get('highway')):continue
   if gap<16:rows.append(str(num))
   color,alpha,stroke,ly={'hd':('#6ca7cd' if num=='road' else '#a29be9',.45,.22,'hd'),
     'seoulA004':('#ff85bc',.21,.7,'zebra'),'osm':('#6bf0c7',0,.48,'osm'),
     'ngiiWalk':('#fae5fa',0,.63,'source'),'ngiiRoad':('#cb9df3',0,.37,'source')}[key]
   path(ly,g.simplify(.16),color,alpha,stroke)
  near[key]=sorted(set(rows))
 if n in [86,118,119]:
  for kind,pgs in rings['86' if n==86 else '1'].items():
   for p in pgs:path('new',worldShape(p).intersection(box(x-68,z-68,x+68,z+68)),'#57dddd'if kind=='carr'else'#9dabe6',.38,.43)
 for key,cl in [('cycle','#30dcc1'),('red','#c7534d'),('hump','#dc9029'),('yellow','#ffd341'),('white','#f7f3e4'),('decal','#fcf5df')]:
  pieces=[]
  for id in ids:
   quads=layer[str(id)].get(key,[])
   if len(quads):pieces.extend(sh.polygons(np.asarray(quads)))
  if not pieces:continue
  faces=sh.union_all(pieces)
  area[key]=round(faces.area,3)
  ly='tones'if key in ['cycle','red','hump']else'marks'
  path(ly,faces.simplify(.013),cl,.9 if key!='decal'else.19,.38 if key=='decal'else.075)
 svg.append(f'<circle cx="{x0-left:.1f}" cy="{top-z0:.1f}" r="2.66" fill="#f78755" stroke="#17212f" stroke-width=".7"/>')
 svg.append('<path d="M13 317h40M13 315v4M53 315v4" stroke="#fff" fill="none"/><text x="14" y="312" font-size="9" font-weight="bold" stroke="#182230" fill="#fff" stroke-width="1.7" paint-order="stroke">20 m</text></svg>')
 counts=[runtime['counts'][str(i)]for i in ids]
 info={key:sum(c[key]for c in counts)for key in ['road','walk','wrongSide','edge','triangles']}
 rec.update(title=d.get('title')or'',id=d['id'],x=x,z=z,source=d['source'],date=d['date'],status='반영'if ids else'유지',
  views=d['views'],distances=distance,nearby=near,hdInventory={k:len(v)for k,v in old.get(str(n),{}).items()},
  aerialTiles=len(d['satellite']),drawIds=ids,mesh=info,footprint=dict(area),
  hiddenWhiteStripes=runtime['legacy'].get(str(n),{}).get('removed',0))
 if n in (54,71,94):
  a,b={54:(-.744089,-.66808),71:(.057021,-.998373),94:(.962087,-.272741)}[n]
  rows=old[str(n)]['marks']
  target={54:[8.03],71:[-18.54],94:[-4.59,-1.36]}[n]
  centres=np.array([t[2]for t in rows if min(abs(a*t[2][0]+b*t[2][1]-s)for s in target)<.4])
  shapes=sh.union_all(sh.polygons(np.asarray(layer[str(n)]['yellow'])-[x,z]))
  actual=np.array([g.centroid.coords[0]for g in sh.get_parts(shapes)if g.area>.7])
  delta=np.linalg.norm(centres[:,None]-actual,axis=-1)
  assert len(centres)==rec['hiddenWhiteStripes']==len(set(np.argmin(delta,axis=1)))
  errors=delta.min(axis=1)
  rec['retainedGroundMarks']=dict(count=len(errors),maxError=round(float(max(errors)),4),meanError=round(float(np.mean(errors)),4))
  assert max(errors)<.055
 if n in [35,114]:rec['alsoUsedBy']=113
 return rec,''.join(svg)
records,illustrations={},{}
for n in sorted(notes):records[n],illustrations[n]=data(n)
sample=[records[n]for n in range(45,95)]
observed=[r for r in sample if 'views'in r];applied=[r for r in observed if r['status']=='반영']
summary=dict(districts=len(set(r['gu']for r in observed)),observed=len(observed),nominal=len(sample),views=sum(len(r['views'])for r in observed),
 applied=len(applied),unchanged=len(observed)-len(applied),noCamera=len(sample)-len(observed),
 hiddenWhiteStripes=sum(r['hiddenWhiteStripes']for r in applied),
 roadPatchSamples=sum(r['mesh']['road']for r in applied),walkPatchSamples=sum(r['mesh']['walk']for r in applied),
 wrongSide=sum(r['mesh']['wrongSide']for r in applied),extra=[35,113,114,118,119])
print(summary)
write(ref/'approach-district-review.json',dict(summary=summary,records=records))

style="""<!doctype html><html lang=ko><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><title>서울 주거지 접근로 표본 감사</title>
<style>
:root{color-scheme:dark;background:#101721;color:#e9edf3;font:15px/1.66 'Malgun Gothic',system-ui,sans-serif}
body{margin:0 auto;max-width:1550px;padding:2.4vw}a{color:#92dfcc;text-underline-offset:4px}h1,h2,p{margin:0 0 8px}h1{font-size:clamp(23px,2.8vw,37px);letter-spacing:-1.6px;font-weight:800}h2{font-size:21px}header{max-width:1160px;margin-bottom:14px}p,small{color:#c1cddc}small{display:block;line-height:1.75;font-size:13px}
nav,.check,.buttons,.choices{display:flex;align-items:center;gap:9px;flex-wrap:wrap}.check{padding:10px 0;gap:16px}.check label{font-size:14px}
select,button{font:inherit;font-size:14px;padding:7px 10px;border:1px solid #39516d;background:#172338;color:#e8eff9;border-radius:4px;cursor:pointer}select{max-width:100%;min-width:min(365px,83vw)}input{accent-color:#8be4c1;vertical-align:baseline}button[aria-pressed=true]{color:#102431;background:#88dec9}
main{display:grid;grid-template-columns:1fr 1.18fr;gap:23px;align-items:start}svg,.photo img{width:100%;display:block;background:#172335;border:1px solid #2e3d50;border-radius:3px}.buttons{margin-bottom:10px;gap:5px}.buttons button{padding:4px 8px}.caption{margin-bottom:10px}.summary{margin-top:14px;white-space:pre-line}.choices{margin-top:18px;gap:5px}.choices button{padding:3px 7px}.choices button[data-status=유지]{color:#a7b8cf}.choices button[data-status=미확보]{color:#cca49c}.choices button[aria-pressed=true]{color:#0c2940}footer{padding-top:18px;max-width:1160px}
@media(max-width:870px){main{grid-template-columns:1fr}svg{max-width:570px}}
</style>
<header><h1>서울 주거지 접근로 표본 감사</h1>"""
out=[style,f'<p>{summary["districts"]}개 구 · 45~94번 {len(sample)}개 표본 중 촬영 {len(observed)}곳 · 도로 반영 {len(applied)}곳 · 현행 유지 {summary["unchanged"]}곳 · 사진 미확보 {summary["noCamera"]}곳</p>',
'<small>상단에서 지점과 레이어를 골라 현장과 대조한다. 주황색 점은 실제 촬영 위치다. 번호 35·113·114와 118·119는 보조 측량으로 위 집계에서 제외했다.</small></header>',
'<nav><select id="site" aria-label="조사 지점">']
for n,r in records.items():
 title=r['planned'] or r.get('title','')
 out.append(f'<option value="{n}">{n:03d} · {escape(r["gu"])} {escape(title)} · {r["status"]}</option>')
out+=['</select><button id="prev">이전</button><button id="next">다음</button>','<a href="approach.html">단지 출입구</a>','<a href="approach-district-review.json">검사 결과</a>','<a href="approach-district-layers.json">근거 지도</a>','</nav><div class="check">']
for key,(name,color) in palette.items():
 show=''if key in ('source','osm')else'checked'
 out.append(f'<label style="color:{color}"><input type=checkbox data-layer="{key}" {show}>{name}</label>')
out.append('</div><main><section><div id="gis"></div><small id="calc" class="summary"></small></section><section><h2 id="name"></h2><p id="headline"></p><div class="buttons" id="bearings"></div><a class="photo" target="_blank" rel="noreferrer"><img alt="선택한 방위의 거리 사진"></a><small id="photodate"></small><p id="evidence" class="summary"></p></section></main><div class="choices">')
for n,r in records.items():out.append(f'<button data-n="{n}" data-status="{r["status"]}">{n:03d}</button>')
out+=['''</div><footer><small>보라색은 수치지도 외곽, 연녹색은 OpenStreetMap 선형이다. 선명한 도색면은 실제 구현한 지면 삼각면의 평면 투영이다. 문구는 사각 영역만 표시했다. 기둥과 입체 난간은 이 지도에서 생략했다. 제곱미터는 투영 면적이며 적색 도로 위에 글자·차선이 들어가면 서로 겹친다.</small>
<small>HD 도로·국토지리정보원 수치지도·서울시 A004 횡단·OpenStreetMap 기여자 자료와 저장한 네이버 거리뷰 및 항공 참조를 비교했다. 화면 노출과 촬영 시차, 비탈의 원근과 가림에 따라 벽과 노면 색조·실제 거리에 오차가 있다. 임시물, 관측되지 않은 표지와 불확실한 고유명은 추가하지 않았다. 항공 촬영일이 제공되지 않아 당시의 공사장과 주차 상태를 현행으로 단정할 수 없다. 사진은 검증에만 사용한다.</small></footer>''',
'<script>const R='+json.dumps(records,ensure_ascii=False).replace('</','<\\/')+',G='+json.dumps(illustrations).replace('</','<\\/')+';',r"""
const el=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],sel=el('#site');
function update(){for(const c of all('.check input'))for(const p of all('.'+c.dataset.layer))p.style.display=c.checked?'':'none'}
function show(){
 const n=sel.value,r=R[n];
 el('#gis').innerHTML=G[n];update();
 el('#headline').textContent=r.status+' · '+(r.title||r.planned);
 el('#name').textContent=(r.gu||'보조 측량')+' '+(r.planned||r.title||'');
 el('#evidence').textContent=r.evidence;
 el('#bearings').replaceChildren();
 el('.photo').style.display=r.views?'block':'none';
 for(const b of all('.choices button'))b.setAttribute('aria-pressed',b.dataset.n===n);
 el('#photodate').textContent='';el('#calc').textContent='';
 if(!r.views)return;
 el('#calc').textContent='서울 원점 기준 ('+r.x.toFixed(2)+', '+r.z.toFixed(2)+') m · HD 차도까지 '+(r.distances.road??'자료 없음')+' m\n촬영점 16m 이내 도로 '+(r.nearby.osm.join(' · ')||'등록 없음')+'\n서울시 횡단 '+(r.nearby.seoulA004.join(' · ')||'등록 없음')+' · 대체한 흰 도색 '+r.hiddenWhiteStripes+'조각\n'+'도로·보도 도색 표본 '+(r.mesh.road+r.mesh.walk).toLocaleString()+'개 · 도색면 이탈 '+r.mesh.wrongSide+'개';
 const selected={45:'329',46:'284',48:'194',50:'149',54:'284',62:'239',68:'194',71:'194',73:'149',84:'194',85:'060',86:'239',87:'194',90:'284',92:'060',93:'060',94:'194'};
 let first;
 for(const file of r.views){
   const b=document.createElement('button');b.textContent=file.slice(4,7)+'°'+(file.includes('t30')?' ↗':'');
   b.onclick=()=>{const src=r.source.replace('meta.json',file);el('.photo').href=src;el('.photo img').src=src;
    for(const t of all('.buttons button'))t.setAttribute('aria-pressed',t===b);
    el('#photodate').textContent=r.date+' · '+b.textContent+' · 이미지를 누르면 원본이 열린다.'};
   el('#bearings').append(b);if(!first||file.slice(4,7)===selected[n])first=b;
 }
 if(first)first.click()
}
function set(id){sel.value=id;history.replaceState(null,'','#p'+sel.value);show()}
sel.onchange=()=>set(sel.value);all('.check input').forEach(c=>c.onchange=update);
for(const b of all('.choices button'))b.onclick=()=>set(b.dataset.n);
for(const [q,d]of [['prev',-1],['next',1]])el('#'+q).onclick=()=>set(sel.options[(sel.selectedIndex+d+sel.length)%sel.length].value);
const hash=location.hash.slice(2);sel.value=Object.hasOwn(R,hash)?hash:45;show();
</script></html>"""]
(ref/'approach-district.html').write_text(''.join(out),'utf8')
