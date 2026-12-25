"""Adjudicate each of the 604 register keys. The optional --write updates
only registryLocatorData.ts and never changes the underlying public tiles."""
from pathlib import Path
from collections import defaultdict,Counter
import math,sys,json,hashlib,re
def read(path):return json.loads(path.read_bytes())
root=Path('refs/residence')
city=root/'city'
def get(x):return read(city/('locator-'+x+'.json'))
def digest(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def uid(q):return q['key'],q['index']
def code(q):return q['key']+'#'+str(q['index'])
def ratio(t,a):return abs(a/t['area']-1) if t['area'] else None
def sameAddress(t,b):
 return bool(t.get('code')and b['address']==[t['code'],*t['street'][1:]])
def number(v):return int(v) if str(v or'').isdigit()else 0
def angle(a,b):return math.hypot(a[0]-b[0],a[1]-b[1])
def dump(name,v):(city/('locator-'+name+'.json')).write_text(json.dumps(v,ensure_ascii=False,indent=1)+'\n','utf8')
scan=get('scan');m=get('match');live=get('live');ban=get('banpo');gp=get('gaepo');ad=get('adel')
T={r['pk']:r for r in scan['records']}
Q={r['pk']:r for r in read(root/'reconcile-disposition.json')['rows']if r['category']=='noCoordinate'}
assert len(T)==len(Q)==604 and set(T)==set(Q)
U=m['osm'];G=m['ngii'];W=m['metrics'];C=m['candidates']
assert set(C)==set(T)
R=live['seen']
others=(city/'refine-decisions.json')
blocked=set()
if others.exists():
 for a in read(others)['records']:
  if (a.get('applied') or a.get('action')in ('updated','added'))and a['key'] is not None:blocked.add(uid(a))
heldByPrevious=defaultdict(list)
for item in read(root/'approach-retail-decisions.json')['ledger']:
 if str(item.get('pk'))in T:heldByPrevious[str(item['pk'])].append(item)
adByPK={q['pk']:q for q in ad['added']}
gpByPK={q['pk']:q for q in gp['updated']}
banByPK={q['pk']:q for q in ban['updated']}
# Gate stale inputs and merged or already claimed shapes before emitting data.
sources=set();sigs={}
for name in ['locator-live','locator-scan','locator-match','locator-banpo','locator-gaepo','locator-adel']:
 sources.add(city/(name+'.json'))
for name in ['approach-retail-decisions','reconcile-disposition','reconcile-city']:
 sources.add(root/(name+'.json'))
for name in ('public/seoul-bld/index.json','public/seoul-bld-dong/index.json'):sources.add(Path(name))
for d in [scan,m,ban,gp,ad]:
 for p,h in d['sha256'].items():
  if p in sigs:assert sigs[p]==h
  sigs[p]=h
index=read(Path('public/seoul-bld/index.json'))['tiles']
def unchanged(row):
 v=R.get(code(row))
 return v and v['visible'] and not v['title'] and all(row[x]==v[x]for x in ('ringHash','name','kind','style','levels','height','flags','year','rings','minH'))
def auditable(b):
 return b['rings']==1 and b['minH']==0 and b['flags']&(8|16|32|64|1024|2048)==16
rData={};pending=[];result=[];tally=Counter();active=set()
numbers=defaultdict(list)
for t in T.values():
 c=C[t['pk']]
 numbers[(t['parcel'],t['approved'],c['block'])].append(t['pk'])
def aerial(t,key):
 root=Path('refs/rapid/review')
 local=root/t['gu']/(key+'.jpg')
 if not local.exists():
  # A tile straddling district lines may only have a neighbour's sheet.
  fallback=sorted(p for p in root.glob('*/'+key+'.jpg')if p.parent.name.endswith('구'))
  assert len(fallback)==1,(key,fallback)
  local=fallback[0]
 sources.add(local)
 return local.as_posix()
def claim(t,rec,row,mode,home,site,dong):
 assert unchanged(row)and auditable(row)and uid(row) not in blocked
 assert row['index']<index[row['key']][0]
 rec.update(key=row['key'],index=row['index'],afterKind=1 if home else row['kind'],siteDisplay=site,dong=dong,mechanism=mode)
 rec['evidence']['raw']=row
 rec['evidence']['dbf']=dict(code=t.get('code'),votes=t.get('crosswalk',[]))
 rec['evidence']['permit']=t['permit']
 rec['evidence']['start']=t['start']
 rec['evidence']['use']=t['use']
 rec['evidence']['households']=t['hh']
 rec['evidence']['aerial']=aerial(t,row['key'])
 rec['location']=row.get('center')or R[code(row)]['center']
 pending.append((rec,row,t,home))
def remember(rec,b,why,accepted=False):
 rec.update(action='present'if accepted else'held',reason=why)
 if b:rec.update(key=b['key'],index=b['index'])
def group(t,n):
 # Co-register adjacent primary buildings on one site only. This cannot assign
 # a missing building number or choose between two competing tower geometries.
 y=[]
 for u in T.values():
  if u['pk']==t['pk'] or u['site']!=t['site']or not t['site']or u['parcel']!=t['parcel']or u['approved']!=t['approved'] or u['street']!=t['street']:continue
  a=C[u['pk']]['targets']
  if not a or not (a[0]['alias']and a[0]['number']and a[0]['floor'])or a[0]['areaError']>.12:continue
  alt=G[a[0]['id']]
  if len(alt['numbers'])!=1 or n['name']!=alt['name']or angle(n['center'],alt['center'])>295:continue
  if not (a[0]['address']or a[0]['houseNumber']or a[0]['zone']):continue
  if n['address']and alt['address'] and n['address']!=alt['address']:continue
  y.append(u['pk'])
 return y
def hm(t):
 v=t['use'].replace(' ','')
 return ('아파트'in v and not re.search('근린|업무|오피스|상가|시설|기타|어린이집|복합|공장|판매|교육|상업|숙박|기숙사|병원|의료|운동|원룸|단독',v))
def select(t,rec):
 pk=t['pk'];c=C[pk];E=rec['evidence'];dong=number(c['block'])
 prior=[l for l in heldByPrevious.get(pk,[])if l['decision']=='주동 교정']
 if len(prior)==1:
  p=prior[0];existing=R.get(code(p))
  if existing and existing['visible'] and existing.get('title')and existing['title']['dong']==dong and t['floors']==existing['levels']:
   E['prior']=existing
   rec['location']=existing['center']
   return remember(rec,p,'기존 용도 정정에서 같은 대장 고유번호와 행이 확인됐다. 현재 지도에도 동번호와 층수가 일치한다.',True)
 if pk in adByPK:
  b=adByPK[pk];k=b['key'];i=b['index']
  assert b['number']==dong and b['levels']==t['floors'] and b['height']==t['height']
  assert live['tiles'][k]['current']==ad['before'][k] and (k,i)not in blocked
  E.update(ngii=b['survey'],ngiiArea=b['surveyArea'],ngiiStreet=b['address'],ngiiLabel=b['surveyName'],ngiiFloor=b['surveyFloors'],
    osm=b['osm'],osmTags=b['osmTags'],coverage=b['osmCoverage'],addressCodeMatched=True,zone=ad['zone'],otherCandidates=b['otherCandidates'],
    dbf=dict(code=t['code'],votes=t['crosswalk']),permit=t['permit'],start=t['start'],use=t['use'],households=t['hh'],aerial=aerial(t,k),
    measuredFootprint=b['pts'],areaAfter=b['quantizedArea'],minGap=ad['minSeparation'],minRetained=ad['minRetained'])
  rec.update(key=k,index=i,afterKind=1,siteDisplay=t['site'],dong=dong,mechanism='missingTower',action='added',applied=True,location=b['center'])
  rec['reason']='1층 공사로 분류돼 원본 모델에 빠진 개별 수치지도 윤곽이다. 신길로 29 단지와 OSM의 2020년 준공·세대수·층수·높이가 대장과 일치한다. '
  if dong==105:rec['reason']+='근린생활시설과 합산한 대장 면적은 주동보다 크다. OSM이 95% 이상 포개지는 개별 주동만 반영했다.'
  elif b['otherCandidates']:rec['reason']+='66세대 18층 두 동은 지형도와 대장 면적 차이 5% 이내의 유일한 외곽으로 구별했다.'
  else:rec['reason']+='개별 외곽과 대장 면적 차이 5% 이내다.'
  tally['missingTower']+=1
  return
 if pk==ad['royal']['pk']:
  b=ad['royal'];q=b['source']
  assert b['levels']==t['floors'] and b['height']==t['height'] and dong==0
  E.update(ngii=b['survey'],ngiiArea=b['surveyArea'],ngiiStreet=b['address'],osm=b['osm'],osmTags=b['osmTags'],coverage=b['osmCoverage'],
    addressCodeMatched=True,osmArea=b['osmArea'],centroidDelta=b['centroidGap'])
  rec['reason']='로얄아파트로 축약된 남부순환로 1987의 유일한 9층 윤곽이다. OSM의 14세대·9층·2020년·27m와 대장 26.6m가 대응한다. 복합 용도와 기존 외곽은 보존했다.'
  return claim(t,rec,q,'royalHeight',False,t['site'],0)
 if pk in gpByPK:
  b=gpByPK[pk];q=b['source'];n=b['number']
  assert n==dong and b['levels']==t['floors']and b['height']==t['height']
  E.update(ngii=b['survey'],osm=b['osm'],zone=gp['zone'],coverage=b['osmToSurvey'],addressCodeMatched=True,
    ngiiArea=b['surveyArea'],osmArea=b['osmArea'],osmHeight=b['osmHeight'],osmFlats=b['osmFlats'],sourceIndex=q['index'])
  rec['reason']='도로명주소·단지 경계와 OSM 동별 외곽·세대수·층수·높이를 대장과 대조했다. '
  mode='estateSurvey'
  if n in (101,102):
   piece=gp['pair'][n-101]
   E.update(translation=gp['alignment'],fit=piece['fit'],sourceCombined=True)
   rec['reason']+='지형도 1개 외곽에 들어간 101·102동을 OSM 개별 외곽으로 분리했다. 두 동을 함께 평행이동한 위치 보정은 추정이다.'
   mode='splitFirst'
   if n==102:
    i=gp['before']
    assert live['tiles'][gp['key']]['current']==i and (gp['key'],i)not in blocked
    rec.update(key=gp['key'],index=i,afterKind=1,siteDisplay=t['site'],dong=n,mechanism='splitAdded',action='added',applied=True,location=piece['center'])
    E.update(raw=q,dbf=dict(code=t.get('code'),votes=t.get('crosswalk',[])),permit=t['permit'],start=t['start'],use=t['use'],
     households=t['hh'],aerial=aerial(t,q['key']))
    tally['splitAdded']+=1
    return
  elif n==118:
   E.update(preservedFacility=gp['care'])
   rec['reason']+='옛 어린이집 이름이 붙은 외곽은 현 지형도 118동이다. 147m 떨어진 구립어린이집 2층은 보존했다.'
   mode='mislabelled'
  elif n==122:
   rec['reason']+='지형도 외곽에는 기단이 포함되었을 수 있으나 OSM 개별 윤곽과 대장 면적이 1% 이내로 일치한다. 기존 외곽을 보존했다.'
  else:rec['reason']+='1984년 이전 단지와 중첩된 현행 주동의 외곽을 보존했다.'
  claim(t,rec,q,mode,True,t['site'],n)
  if n==101:rec['location']=piece['center']
  return
 if pk in banByPK:
  b=banByPK[pk];q=b['source']
  E.update(ngii=b['surveyId'],osm=b['osm'],zone=ban['zone'],coverage=b['coverage'],addressCodeMatched=True,area=b['ngiiArea'],centroidDelta=b['distance'])
  assert b['levels']==t['floors'] and b['height']==t['height']
  rec['reason']='공사 중 1층 표기를 바로잡았다. 지형도 실측 외곽, 대장·OSM 동번호와 층수, 도로코드와 주소, 단지 경계가 일치한다.'
  return claim(t,rec,q,'construction',True,t['site'],dong)
 if not c['targets']:
  return remember(rec,None,'주소에 해당하는 OSM 후보는 있지만 지형도에서 개별 동을 지정할 외곽을 확정할 수 없다.' if c['osmTowers']else'도로명·필지와 개별 동에 함께 대응하는 단일 외곽을 찾지 못했다.')
 a=c['targets'][0];n=G[a['id']];m0=W[a['id']]
 E.update(ngii=a['id'],addressCodeMatched=a['address'],houseNoMatched=a['houseNumber'],namedAlias=a['alias'],
   ngiiName=n['name'],ngiiLabel=n['an'],ngiiStreet=n['address'],ngiiArea=n['area'],ngiiFloor=n['floor'],areaError=a['areaError'],
   estateIds=n['zones'],estateNames=[scan['osm'][k]['name']for k in n['zones']])
 if not m0['raw']:return remember(rec,None,'수치지도 후보에 대응하는 원본 외곽이 없어 신규 배치 근거가 부족하다.')
 row=m0['raw'][0]
 if len(c['targets'])>1 and c['targets'][1]['quality']==a['quality']:
  return remember(rec,None,'같은 주소·표기의 후보가 여러 개라 개별 주동 식별이 어렵다.')
 if len(n['numbers'])>1:
  return remember(rec,None,'수치지도 하나에 동번호 여러 개가 합쳐졌다. 개별 대장 면적과 외곽을 분리해 확정할 수 없다.')
 if dong and not a['number']:
  return remember(rec,None,'주소 부근에서 동별 도형과 대장 동번호의 직접 대응을 확인할 수 없다.')
 if not dong and n['numbers']:
  return remember(rec,None,'대장의 서로 다른 동 표기와 수치지도 번호를 한 동으로 확인할 수 없다.')
 if not a['alias']:
  return remember(rec,None,'명칭이나 별칭의 동등성을 확인하지 못했다. 번호나 면적만으로 특정하지 않았다.')
 if not t['area'] or not t['height'] or not t['parcel']:
  return remember(rec,None,'대장 면적·높이·지번 중 일부가 없어 도형 대조 또는 계측값 적용을 보류했다.')
 if a['areaError']>.15 or abs(row['area']/t['area']-1)>.15:
  return remember(rec,None,'대장 면적과 외곽의 차이가 15%를 넘어 기단·복수동 포함 여부를 판정하기 어렵다.')
 if n['kind']not in ('BDK003','BDK004','BDK002'):
  return remember(rec,None,'주거 또는 복합건물로 구분된 현행 개별 윤곽이 없다.')
 if not (2.35<t['height']/t['floors']<4.0):
  return remember(rec,None,'대장 높이와 지상층 비율이 이례적이어서 적용을 보류했다.')
 if len(numbers[t['parcel'],t['approved'],c['block']])!=1:
  return remember(rec,None,'같은 필지와 승인일에 동명 중복 또는 번호 미기재 대장이 여럿이다.')
 if not dong and not a['address']:
  return remember(rec,None,'동번호가 없는 단일 건물은 도로코드·본번·부번의 독립 일치가 필요하다.')
 support=group(t,n)
 E['adjacentTitles']=support
 if t.get('code')and n['address'] and not a['address']:
  return remember(rec,None,'지형도 도로코드·건물번호가 대장의 도로명주소와 충돌한다.')
 if not (a['address']or a['zone'] and (a['houseNumber']or len(support)>=2)or len(support)>=3):
  return remember(rec,None,'주소코드가 없거나 확인이 약하고, 단지 경계·같은 필지의 다른 동들로도 확인할 수 없다.')
 if min(row['ratio'])<.985 or row['distance']>.25 or row['rings']!=1 or row['minH']!=0:
  return remember(rec,None,'수치지도와 원본 모델 외곽이 98.5% 이상 서로 포개지지 않거나, 중심·기초·고리가 단일 외곽과 다르다.')
 if any(min(z['ratio'])>.12 and R[code(z)]['visible'] for z in m0['raw'][1:]):
  return remember(rec,None,'같은 지형도에 유효한 기존 모델이 둘 이상 겹친다.')
 if n['zones']and not a['zone']:
  names=E['estateNames']
  if not(len(names)==1 and names[0] in ('송파레이크파크 호반써밋1차','송파레이크파크 호반써밋2차','신내금강펜테리움센트럴파크')and a['houseNumber']):
   return remember(rec,None,'주변 OSM 주거 경계가 대상 단지 표기와 다르다.')
 E['osmMatches']=[dict(**U[x['uid']],**x)for x in m0['osm']if min(x['ratio'])>=.45]
 E['gisMatches']=[x for x in m0['gis']if min(x['ratio'])>=.20]
 unitNumber=str(dong)
 if any(x['num']and x['num']!=unitNumber for x in E['osmMatches']):
  return remember(rec,None,'현행 외곽을 덮는 OSM 동번호와 대장 동번호가 다르다.')
 if any(x['date']>=t['approved']and x['pnu']!=t['parcel']for x in E['gisMatches']):
  return remember(rec,None,'비슷한 시기의 별도 지번 GIS 건물과 상당 면적이 겹친다.')
 agreed=[x for x in E['osmMatches']if x['num']==unitNumber and number(x['levels'])==t['floors'] and x['distance']<=11 and min(x['ratio'])>=.50]
 if any(number(x['levels']) and number(x['levels'])!=t['floors'] for x in E['osmMatches']):
  return remember(rec,None,'대장과 일치하지 않는 OSM 층수 정보가 있어 보류했다.')
 if (row['levels']!=t['floors']or not a['floor']) and (not dong or len(agreed)!=1):
  return remember(rec,None,'층수 차이를 확인할 별도 동번호·층수·실외곽 근거가 없다.')
 if row['numbers'] and row['numbers']!=dong:
  return remember(rec,None,'원본 동번호와 대장 대응이 충돌한다.')
 if not dong and (a['areaError']>.10 or not a['floor']or n['floor']!=row['levels']):return remember(rec,None,'미기재 동번호를 보완할 단일 건물 근거가 약하다.')
 if row['year']>=2000 and row['year']!=int(t['approved'][:4]):
  return remember(rec,None,'기존 모델에 다른 현대 사용연도가 있어 조사 대상으로 남겼다.')
 if row['kind']not in (0,1,2,3,4,5):
  return remember(rec,None,'별도의 비주거 시설 용도가 남아 있어 보존했다.')
 if uid(row)in blocked:return remember(rec,None,'별도 분류 검증에서 선점한 원본 행을 유지했다.')
 E['raw']=row
 rec['location']=R[code(row)]['center']
 if not unchanged(row):return remember(rec,row,'앞선 정정에서 행이 변경되거나 숨겨져 있거나 제목이 이미 있어 현재 상태를 유지했다.')
 if not auditable(row):
  same=abs(row['height']/10-t['height'])<=.051 and row['year']==int(t['approved'][:4]) and row['levels']==t['floors']
  return remember(rec,row,'현재 모델의 승인 연도·층수·높이가 5cm 이내에서 일치한다.' if same else'현재 높이의 근거가 단순 층고 추정이 아니어서 덮어쓰지 않았다.',same)

 # Multiple-use sites retain their classification and material. A monofunctional
 # apartment may change usage only with matching classification and household data.
 use=hm(t)and n['kind']=='BDK003'and (t.get('hh')or 0)>0
 mode='existingHeight'
 if row['kind']!=1 and use:
  if not(a['address']or len(agreed)==1)or (not dong and n['name']!=row['name']):
   return remember(rec,row,'낮은 건물·혼합 용도에서 주거 용도로의 변경을 입증할 주소 또는 개별 동 근거가 부족하다.')
  mode='residentialUse'
 elif row['levels']!=t['floors']:mode='levelsAndHeight'
 if n['kind']!='BDK003' or (not use and row['kind']!=1):
  if dong or not a['address']or not a['floor']or a['areaError']>.08 or n['numbers']or not (n['name']or n['an']):
   return remember(rec,row,'한 동과 복합용도 기단이 분리되지 않아 주동으로 일괄 변경하지 않았다.')
  mode='mixedHeight'
 if row['name'] and row['name']not in (n['name'],n['an'],t['site']):
  # In Gaebong, a single old GIS area assigned the neighbour's estate name
  # to several towers. It represents 1.7% or less of that encompassing shape.
  broad=[x for x in m0['gis']if x['name']==row['name'] and x['ratio'][1]<.02 and x['pnu']=='1153010700104980000']
  if not(t['site']=='센트레빌 레우스 1단지' and broad and a['address'] and a['number'] and a['floor'] and use and len(agreed)==1):
   return remember(rec,row,'원본 건물 명칭이 지형도·대장 명칭과 다르다.')
  E['oldCombinedGIS']=broad
 if n['kind']=='BDK003'and not use and row['kind']!=1:mode='mixedHeight'
 if not use and row['kind']!=1 and row['name']and row['name']not in (n['name'],n['an'],t['site']):
  return remember(rec,row,'주거 외 부분의 현행 건물 명칭과도 일치하지 않는다.')
 if not use and not row['name']and n['kind']=='BDK003':
  return remember(rec,row,'공동주택과 다른 시설이 결합되어 원래 이름과 용도를 보존했다.')
 if not dong and not (t['site'] and n['kind'] in ('BDK003','BDK002','BDK004')):
  return remember(rec,row,'대장 명칭과 주동 표기가 비어 있다.')
 if row['levels']==t['floors']and row['year']==int(t['approved'][:4])and abs(row['height']/10-t['height'])<=.05 and (not use or row['kind']==1):
  return remember(rec,row,'층수와 승인 연도·높이가 원본 0.1m 양자화 범위에서 일치한다.',True)
 basis='도로코드와 건물 본번·부번' if a['address']else '같은 단지·인근 동의 주소·동번호'
 rec['reason']=basis+'에 건물명·대장·지형도 외곽과 현재 행을 대조했다. '
 rec['reason']+=('OSM의 개별 동번호·층수가 대장과 일치해 지형도 층수 차이를 해소했다.' if row['levels']!=t['floors'] else '층수와 대장 면적을 확인하고 추정 높이를 승인 높이로 갱신했다.')
 if mode=='residentialUse':rec['reason']+=' 단일 공동주택의 용도도 바로잡았다.'
 if mode=='mixedHeight':rec['reason']+=' 기존 복합 용도와 외장은 보존했다.'
 return claim(t,rec,row,mode,use,t['site'],dong)

for pk,t in T.items():
 c=C[pk]
 rec=dict(pk=pk,gu=t['gu'],site=t['site'],number=t['number'],category='noCoordinate',action='held',applied=False,reason='',
  key=None,index=None,floors=t['floors'],height=t['height'],date=t['approved'],location=None,
  evidence=dict(address=t['address'],parcel=t['parcel'],titleArea=t['area'],registeredName=t['building'],ngiiCode=t.get('code'),
   gisParcel=c['GIS'],sameDayGIS=c['currentGIS'],osmAddress=c['osmAddress'],osmEstate=c['osmEstate'],osmTowers=c['osmTowers'],
   sameStreet=len(c['streetSurvey']),sameNumber=len(c['numberSurvey']),nameSurvey=len(c['nameSurvey']),candidates=[a['id']for a in c['targets']]))
 select(t,rec)
 result.append(rec)
counts=Counter(uid(v)for _,v,_,_ in pending)
def put(v,args):
 key=v['key'];i=v['index']
 assert (key,i) not in active
 active.add((key,i))
 assert unchanged(v) and uid(v) not in blocked
 stamp=index[key][2]
 sources.add(Path('public/seoul-bld/'+key+'.bin'))
 data=rData.setdefault(key,[stamp,[]])
 data[1].append([i,v['ringHash'],v['kind'],v['style'],v['levels'],v['height'],v['year'],v['flags'],v['name'],*args])
for rec,v,t,home in pending:
 if counts[uid(v)]!=1:
  remember(rec,v,'두 대장 후보가 같은 원본 모델을 지목해 양쪽 모두 보류했다.')
  continue
 rec.update(action='updated',applied=True)
 put(v,[rec['siteDisplay'],rec['dong'],rec['height'],int(rec['date'][:4]),rec['floors'],int(home)])
 tally[rec['mechanism']]+=1
assert tally['construction']==7
assert tally['splitAdded']==tally['splitFirst']==1
g1=gpByPK[next(v['pk']for v in gp['updated']if v['number']==101)]
g2=next(v for v in gp['updated']if v['number']==102)
assert g1['source']==g2['source'] and g1['index']==795 and g2['index']==gp['before']
pair=dict(key=gp['key'],before=gp['before'],index=g1['index'],first=gp['pair'][0]['pts'],second=gp['pair'][1]['pts'],
 levels=g2['levels'],height=g2['height'],dong=g2['number'])
retired=ban['removed']+gp['removed']+ad['removed']
for q in retired:
 put(q['source'],['',0,0,0,0,0])
def base(v):return [v[x]for x in ('index','ringHash','kind','style','levels','height','year','flags','name')]
adelDispatch={}
for k,n in ad['before'].items():
 supplied=[v for v in ad['preserved']if v['key']==k]
 assert all(unchanged(v)for v in supplied)
 app=[v for v in ad['added']if v['key']==k]
 assert [v['index']for v in app]==list(range(n,ad['after'][k]))
 assert all(not (k,v['index'])in blocked for v in supplied+app)
 assert k in rData
 adelDispatch[k]=dict(before=n,digest=index[k][2],guard=[base(v)for v in supplied],hide=[],
  add=[[v['number'],v['levels'],v['height'],v['pts']]for v in app])
assert tally['missingTower']==13 and tally['royalHeight']==1
for key,value in rData.items():value[1].sort()
for rec in result:assert rec['reason']and rec['applied']==(rec['action'] in ('updated','added'))
assert len(result)==604 and sum(c['applied']for c in result)==len(active)-len(retired)+1+len(ad['added'])
# Verification uses the immutable source hashes collected during the two
# batch stages. The small stage below checks every consumed register and
# published tile directly and leaves the 679 MB DBF to the batch check.
for p in sources:
 path=str(p).replace('\\','/')
 h=digest(p)
 if path in sigs:assert sigs[path]==h,path
 sigs[path]=h
for key,(_,entries)in rData.items():
 f=Path('public/seoul-bld/'+key+'.bin')
 assert hashlib.sha1(f.read_bytes()).hexdigest()[:8]==index[key][2]
for r in result:
 if r['applied']:
  p='refs/rapid/register/'+T[r['pk']]['bj']+'.ndjson'
  assert sigs[p]==digest(Path(p))
summary=dict(total=len(result),actions=Counter(r['action']for r in result),applied=sum(tally.values()),hidden=len(retired),mechanisms=tally,
 byDistrict=Counter(r['gu']for r in result if r['applied']),bySite=Counter(r['site']for r in result if r['applied']),tiles=len(rData))
dump('decisions',dict(summary=summary,records=result,retired=retired,additional=ad['added'],split=dict(original=g1['source'],after=gp['pair'],indices=[g1['index'],g2['index']],alignment=gp['alignment']),sourceHashes=sigs))
print(summary['actions'],tally,'tiles',len(rData),'districts',len(summary['byDistrict']),flush=True)
code="""// Generated by scripts/seoul/residence/locator-decide.py from local registers and survey joins.
// Last two fields are the registered levels (0 for a retired row), and apartment-use correction.
import type { Correction } from './naruteoBuildingFix';
export type LocatorBefore=[row:number,ring:number,kind:number,style:number,levels:number,rawHeight:number,
  oldYear:number,flags:number,oldName:string];
export type LocatorEntry=[...LocatorBefore,site:string,dong:number,height:number,approved:number,newLevels:number,home:number];
export const registryLocatorData:Record<string,[string,LocatorEntry[]]>="""
code+=' {\n'
for key in sorted(rData):
 d,v=rData[key]
 code+='  '+json.dumps(key)+':['+json.dumps(d)+',[\n'
 for row in v:code+='    '+json.dumps(row,ensure_ascii=False,separators=(',',':'))+',\n'
 code+='  ]],\n'
code+='};\n'
code+='export const registryPair='+json.dumps(pair,separators=(',',':'))+';\n'
code+='export const registryAdelSite='+json.dumps(ad['site'],ensure_ascii=False)+';\n'
code+='export const registryAdel:Record<string,Correction & {before:number;guard:LocatorBefore[]}>='+json.dumps(adelDispatch,ensure_ascii=False,separators=(',',':'))+';\n'
target=Path('src/character/world/seoul/registryLocatorData.ts')
if '--write'in sys.argv:
 if target.exists():
  old=target.read_text('utf8')
  if old!=code and len(old)>550:(city/'locator-previous.txt').write_text(old,'utf8')
 target.write_text(code,'utf8')
elif '--preview'not in sys.argv:assert target.read_text('utf8')==code
