"""Generate the district register audit and verification summary from saved measurements."""
from pathlib import Path
import json,hashlib
from collections import Counter
base=Path('refs/residence')
def read(name):return json.loads((base/('reconcile-'+name+'.json')).read_bytes())
def old(name):return json.loads((base/(name+'.json')).read_bytes())
city=read('city');inventory=city['records'];T={r['pk']:r for r in inventory}
byGu=city['districts'];assert len(byGu)==25
height=read('heights');extra=read('extras');gaepo=read('gaepo')
checks=read('refit-check');heightcheck=read('height-check')
for d in [height,extra,gaepo]:
 for p,h in d['sha256'].items():assert hashlib.sha256(Path(p).read_bytes()).hexdigest()==h,p
confirmed=height['updated']+extra['updated']+gaepo['updated']
assert len(confirmed)==len(set(r['registerId']for r in confirmed))==len(set((r['key'],r['index'])for r in confirmed))==312
oldApplied=old('approach-retail-runtime')['records']+old('approach-annex-runtime')['results']
assert not set((r['key'],r['index'])for r in oldApplied)&set((r['key'],r['index'])for r in confirmed)
assert checks['seen']==len(extra['updated'])+len(gaepo['updated'])+1 and heightcheck['maxError']==0
assert len(oldApplied)==len({(r['key'],r['index'])for r in oldApplied})==710
def uid(r):return r['key'],r['index']
verify={uid(r):r for r in heightcheck['observed']+checks['rows']if r.get('source')!='welfare'}
assert set(verify)=={uid(r)for r in confirmed}
registeredTiles={r['key'] for r in verify.values()}
owners={r.get('owner',r.get('chunk')) for r in verify.values()}
assert len(registeredTiles)==64 and len(owners)==133 and None not in owners
sourceFiles={p for d in (height,extra,gaepo) for p in d['sha256']}
for r in confirmed:
 v=verify[uid(r)]
 assert v['dong']==int(r.get('dong')or r['block']) and abs((v.get('h')or v['height'])-r['height'])<1e-6
assert checks['hidden']==len(gaepo['removed'])==9 and checks['held']==len(gaepo['held'])==8
address=lambda r:T[r['registerId']]['bj']
def countGu(rows):return Counter(address(r)[:5]for r in rows)
byHeight=countGu(height['updated']);byUse=countGu(extra['updated']);byGaepo=countGu(gaepo['updated']);byTotal=countGu(confirmed)
siteCount=len(set((address(r),T[r['registerId']]['site'])for r in confirmed))
assert len(byTotal)==19 and siteCount==66
inactive=[k for k,v in byGu.items()if not v['earlier']['update']+v['earlier']['add']]
assert len(inactive)==8 and all(not byGu[k]['earlier']['osmDongAndTitleCandidate']for k in inactive)
D=city['counts']
# Each title belongs to one and only one review category. A previous match
# is a pointer, not an assertion that its surface or render has been reviewed.
assert len(T)==len(inventory)==2164
applied={}
for group,rows in [('height',height['updated']),('use',extra['updated']),('gaepo',gaepo['updated'])]:
 for r in rows:applied[r['registerId']]=(r['key'],r['index'],group)
previous={(r['key'],r['index']):r for r in old('approach-retail-runtime')['records']}
ledger={(r['key'],r['index']):r for r in old('approach-retail-decisions')['ledger']}
categories=Counter()
perDistrict={v['name']:Counter() for v in byGu.values()}
output=[]
for r in inventory:
 district=byGu[r['bj'][:5]]['name']
 pk=r['pk']
 status=r['status']
 row=dict(pk=pk,gu=district,site=r['site'],number=r['number'],initial=status)
 earlier=[(t['tile'],t['index'])for t in r.get('live',[]) if (t['tile'],t['index']) in previous]
 if pk in applied:
  assert not earlier
  key,index,status=applied[pk]
  row.update(key=key,index=index)
 elif earlier:
  assert len(earlier)==1 and status=='attributeMismatch'
  uid=earlier[0];p=previous[uid];l=ledger[uid]
  assert str(l['pk'])==pk and str(p['number'])==r['number'] and p['floors']==r['floors'] and str(p['year'])==r['approved'][:4]
  status='usageWithHeight' if p['heightSource']=='title' else 'usageHeightHeld'
  if status=='usageWithHeight':assert abs(p['metres']-r['height'])<.051
  row.update(key=p['key'],index=p['index'],observedBasis=l['heightBasis'],heightUsed=p['metres'],registerHeight=r['height'])
 elif status=='attributeMismatch':
  lead=r['live'][0]
  row.update(key=lead['tile'],index=lead['index'],deltaHeight=r['heightError'],deltaFloors=r['floorError'],
    missingNumber=not bool(r['number']),multiple=len(r['live'])>1,areaDelta=r['areaDelta'],
    agreement=r['strongAgreement'],pairedFootprints=min(lead['ratio']),ngii=r['ngiiCode'])
 row['category']=status
 categories[status]+=1;perDistrict[district][status]+=1;output.append(row)
pending=['noCoordinate','attributeMismatch','noHeightOrArea','multipleGeometries','osmOnly','yearOnly','sourcePositionConflict','noMatchingTower']
review=sum(categories[k] for k in pending)
assert [categories[k] for k in pending]==[604,268,42,28,20,17,17,9]
assert review==1005 and sum(categories[k]for k in ['height','use','gaepo'])==312
assert categories['priorCorrection']==673 and categories['present']==139
assert categories['usageWithHeight']==34 and categories['usageHeightHeld']==1
assert categories['priorCorrection']+categories['present']+review+35+312==len(T)
(base/'reconcile-disposition.json').write_text(json.dumps(dict(
 note='Unique building-register keys in reconcile-city.json. Review categories are not additional buildings. Initial status predates the latest correction pass. Old pointers and threshold matches are not checks of visual fidelity.',
 initial=Counter(r['status']for r in inventory),categories=categories,pending=pending,review=review,gu=perDistrict,rows=output),
 ensure_ascii=False,indent=1)+'\n','utf8')
def amount(x):return f"{x:,}"
lines=['# 서울 25개 구 사용승인과 실제 주동 대조',
 '',
 '2026년 12월 14일 작업 기록이다. 건축물대장, 국토지리정보원(NGII) 외곽, GIS건물통합정보와 OSM, 원본 SBLD 행을 대조했다. 검토 결과와 반영 결과를 나눠 기록한다.',
 '',
 '## 선별 기준과 반영량',
 '',
 f"- [원장 대조](reconcile-city.json)에서 보유 자료의 사용승인일 2020-01-01~2026-12-14, 주건축물, 지상 3층 이상, 주용도가 공동주택인 {amount(D['allRecentResidences'])}건 중 세부 용도 또는 건물명에 아파트가 포함된 {amount(D['apartments'])}건을 검토했다. 사용승인이 없는 공사 중 건물, 조회에 누락된 대장과 이전 연도 건물은 이 분모에 들어가지 않는다.",
 f"- NGII 개별 외곽으로 단일 후보를 얻은 {amount(D['ngiiUnique'])}건 중 BDK007 외 분류는 {amount(D['outsideBDK007'])}건이다. 제목과 현행 위치를 같이 특정하지 못한 {D['noCoordinate']}건에는 약칭, 도로명 부지, 동번호가 없는 원장도 포함된다. 모두 미구현 동으로 간주하지 않는다.",
 f"- **{len(byTotal)}개 구·{siteCount}개 단지·{len(confirmed)}개 기존 주동**을 바꿨다. 각 등록 키와 타일·행 조합은 하나씩이다. 종전 144개 주동 용도와 566개 부속시설 용도 정정에도 중복되지 않는다. 휘경 복지관 1개는 주동과 별도다. 이문아이파크자이 등 신축 외곽 추가분과도 구분한다.",
 f"- 원자료 {len(sourceFiles)}개 파일의 SHA-256 해시를 다시 검증했다. 정정한 주동은 1km 타일 {len(registeredTiles)}개와 담당 200m 청크 {len(owners)}개에 있다. [높이 검사](reconcile-height-check.json)와 [배치 검사](reconcile-refit-check.json)의 런타임 값에서 이번 주동 312개 각각의 타일·행·동번호와 대장상 높이가 대응했다. 아래 검사별 방문 청크 수에는 중복 구역과 주변 검사 범위가 포함된다.",
 '- [기존 주동 266개](reconcile-heights.json)은 BDK003의 법정동, 단지명, 동번호, 층수, 원본의 동번호, 양방향 외곽 일치율 98.5% 초과, 외곽 중심차 0.25m 미만, 대장 면적 상대차 10% 미만을 확인했다. 기존 높이는 모두 층수 추정이었다. 승인 연도와 대장상 높이를 갱신하고 기존 색·외곽·층수는 유지했다. [117개 청크 검사](reconcile-height-check.json)에서 높이 오차는 0m다. 274개 후보 중 단지명·원본 명칭이 충돌하거나 별도 확인이 어려운 8개는 그대로 뒀다.',
 '- [추가 용도 34동](reconcile-extras.json)은 익명 건물이나 혼합용도를 제외했다. 현행 명칭·위치·동번호·층수·승인 대지, 세대수, 순수 아파트 용도, 동시 승인된 같은 부지의 다른 동, 기존 외곽의 양방향 일치율 98.5% 초과, 대장 면적 차 10% 미만으로 확인했다. 구 GIS 건물 하나가 차지하는 면적은 최대 35% 이하이며 층수나 현재 주소가 충돌하면 제외했다. 예전 주택·빌라 용도, 연도와 추정 높이가 남은 행을 바로잡았다. OSM 동별 외곽 유무는 원본 보류 사유와 함께 기록했다. 이지마루종로 102, 가양역 두산위브 103, 흑석자이 325, 대치푸르지오써밋 105는 혼합용도, GIS 중첩, 층당 높이 이상 또는 OSM 층수 충돌로 보류했다.',
 '- [개포 12개 주동](reconcile-gaepo.json)은 아래의 별도 다중 대조 절차를 거쳤다. [배치 검사](reconcile-refit-check.json)는 이 12동 및 위의 34동과 복지관을 합친 47동에 대해 원본 타일 15개와 200m 청크 69개를 확인했다. 지붕 면적 상대오차는 최대 0.00465%였다. 지표 아래로 기초가 닿았고 사용한 행은 각 1회 나타났다.',
 '',
 '## 원장 2,164건의 중복 없는 분류',
 '',
 '동일한 대장 고유번호를 한 번만 센 [최종 분류표](reconcile-disposition.json)에서 초기 조사와 반영 후 상태를 연결했다. 여기서 별도 조사와 겹친 35건은 이 조사에 포함된 2,164건 중 [기존 144건 용도 정정](approach-retail-runtime.json)과 타일·행·대장 고유번호가 일치한 부분이다. 이번 312건과 겹치지 않는다.',
 '',
 '|구분|원장 건수|판정의 범위|',
 '|---|---:|---|',
 '|이번 정정|312|높이·연도 266, 용도 등 34, 개포 12|',
 '|종전 보정 색인 대응|673|동 식별자 또는 면적 대응 비율이 가장 높은 외곽에 종전 보정 기록이 있다. 보이는 입면 전체를 확인한 수치는 아니다.|',
 '|기본 일치|139|대장 층수가 같고 높이 차가 1.5m 이하다. 모델의 연도 정보는 없거나 승인 연도와 같다.|',
 '|별도 용도 정정에서 확인|35|행·대장 식별자·층수·번호·승인 연도 일치. 34개는 대장 높이 일치, 신내역 힐데스하임 501동은 25층 62.09m로 층당 높이가 이례적이어서 기존 추정 78.8m를 유지한 기록이 있다.|',
 '|추가 대조 필요|1,005|원장에 위치가 확정되지 않거나 서로 다른 시점·기준의 자료가 충돌한다. 새로 지어야 할 동 수로 해석하지 않는다.|',
 '',
 '추가 대조 필요 1,005건은 개별 위치 미확정 604, 층수 불일치 또는 높이 차 1.5m 초과 268, 높이·건축면적 누락 42, 다중 외곽 28, OSM 단독 20, 승인 연도 차이만 있는 기록 17, 자료 간 위치 충돌 17, 충분한 면적이 겹치는 주동 없음 9건이다. 기존 외곽을 복제하지 않았다.',
 '',
 '## 구별 대조',
 '',
 '자치구명 뒤의 세 열은 종전 [공사분류 중심 조사](expansion-decisions.json)의 색인, OSM 동번호와 대장 후보, 추가·갱신 건수다. 뒤쪽 대장 조사는 모집단이 달라 서로 합산하지 않는다. 위치 미확정은 원장의 noCoordinate, 개별 외곽은 NGII 단일 후보 중 BDK007 이외의 건수다.',
 '',
 '|자치구|종전 색인|종전 OSM·대장|종전 반영|아파트 대장|개별 외곽|위치 미확정|높이·연도|추가 용도|개포|이번 주동|',
 '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
rows=[]
for k,v in byGu.items():
 e=v['earlier'];a=v['register']
 row=[e['indexed'],e['osmDongAndTitleCandidate'],e['add']+e['update'],a['apartments'],a.get('outsideBDK007',0),a.get('noCoordinate',0),byHeight[k],byUse[k],byGaepo[k],byTotal[k]]
 rows.append(row)
 lines.append('|'+v['name']+'|'+'|'.join(map(str,row))+'|')
lines+=['|합계|'+'|'.join(amount(sum(v)) for v in zip(*rows))+'|','','### 종전 반영이 없던 8개 구','',
 f"동번호가 부여된 OSM 도형과 대장을 동시에 연결한 공사분류 후보가 8개 구 모두 0건이었다. 이번 대조로 이 중 {sum(byTotal[k]>0 for k in inactive)}개 구 {sum(byTotal[k]for k in inactive)}개 주동을 정정했다.",
 '',
 '|구|종전 무명 단층|대조 결과|','|---|---:|---|']
notes={
 '종로구':'이지마루종로 102동은 근린시설과 오피스텔 포함 복합용도다. 기존 외곽을 통으로 주거용으로 바꾸지 않았다.',
 '용산구':'용산 베르디움 프렌즈 101·102동의 건축면적이 대장상 0㎡다. 나머지 10건은 개별 위치 미확정이다.',
 '광진구':'e편한세상 광진 그랜드파크 7동과 롯데캐슬 리버파크 시그니처 5동을 정정했다.',
 '강북구':'북서울자이 폴라리스 12동과 꿈의숲 한신더휴 6동을 정정했다. 칸타빌 수유팰리스는 여러 면이 겹쳐 1동으로 합치지 않았다.',
 '도봉구':'빌드아르떼APT의 지형도 한 곳은 이름이 같지만 대장상 동번호가 없다. 기존 주택 용도 변경은 보류했다.',
 '마포구':'마포더클래시 16개 동의 높이·연도를 정정했다. 110·108·202동에는 1970년대 사용연도가 남아 있었다.',
 '구로구':'고척아이파크 5동과 호반써밋 개봉 3동을 정정했다. 궁동 에스하임 101동은 두 자료의 배치 차이가 허용 범위를 넘었다.',
 '금천구':'더유엘아파트는 개별 동번호가 없으며 독산 오르페움타워는 통합 GIS와 모델 면적 대응이 불충분했다.'}
for k in inactive:
 v=byGu[k];lines.append(f"|{v['name']}|{v['earlier']['unknownOneFloor']}|{notes[v['name']]}|")
lines+=['','## 좌표와 승인 시점이 서로 다른 사례','',
 'GIS·NGII 중심 간격 12m 초과, 양방향 면적 최소 일치율 45% 미만, 또는 OSM 중심 간격 18m 초과인 17건을 위치 재검토 대상으로 기록했다. 시점·축척, 기단과 상부 윤곽, 동번호 부여 방식의 차이도 함께 살펴야 한다. 이 차이만으로 건물을 이동하지 않았다. 특히 강동리버스트7단지 701·702동의 OSM 중심 차이는 약 98m다. 꿈의숲 아이파크 716~718동에서도 57~81m 차이가 남았다.',
 '',
 '‘현행 타워 대응 없음’으로 분류된 17건 중 8건과 승인일 충돌 4건은 아래 개포 사례로 해소했다. 나머지에는 한 대장에 대응하는 저층부 분할, 검색 조건에서 제외된 소형 건물, 실제 용도가 충돌하는 항목이 들어 있다. 예를 들어 양천구 스위트드림아파트의 NGII 외곽은 원본 -25_-4의 974행과 거의 같지만 원본에는 능력교회 하늘어린이집으로 등록되어 있어 유지했다. 이 수치를 신규 건물 추가량으로 사용하지 않았다.',
 '',
 '### 영동대로4길 20 서울개포상록스타힐스',
 '',
 '현행 [OSM 단지](https://www.openstreetmap.org/way/379533783)의 12동과 개별 OSM 건물 1171068243~1171068254, 현행 NGII의 단지명·동번호, 2022년 10월 31일 대장, [항공 대조](../rapid/review/강남구/-4_1.jpg)를 사용했다. 단일 지번 1168011400106880000에는 1983년 11월 10일 개포공무원아파트 도형도 남아 있었다. 구 자료의 동일 동번호 중심과 현재 주동 중심 간격은 22.1~197.2m다. 초기 위치 조사에서 공통 지번·번호 때문에 뒤섞인 결과를 다시 확인했다.',
 '',
 '현행 NGII 12개 외곽은 SBLD와 양방향 99.5% 이상 일치했다. OSM 동별 중심은 NGII에서 1.4~11.1m 떨어졌고 대장의 번호·층수는 OSM과 12개 모두 일치했다. 기존 SBLD 8동과 NGII 6동의 층수가 대장과 달랐다. 908·909·911동의 NGII 면적은 대장 면적보다 각각 62.3%, 44.8%, 92.5% 크다. 기단 포함 여부나 단차가 원인인지는 확인되지 않았다. 현행 외곽을 유지하고 대장과 OSM으로 층수를 확인했다.',
 '',
 '|동|행|기존 층|NGII 층|대장·OSM 층|기존 높이 m|대장 m|구형 중심 차이 m|',
 '|---|---:|---:|---:|---:|---:|---:|---:|']
for r in gaepo['updated']:lines.append('|'+ '|'.join(str(r[v])for v in ('dong','index','oldLevels','ngiiFloors','floors','oldHeight','height','shifted'))+'|')
lines+=['',
 '구형 주동 9개가 원래 1983년 GIS와 각각 99.5% 이상 겹친다. 이 중 7개는 현행 주동과 374.82㎡가 겹쳤다. 347·351행은 옛 주동 도형과 일치하고 현행 주동과 대응하지 않으며 단지 안쪽에 있다. 두 행을 포함해 9건을 숨겼다. 관리소와 보육시설 356·358행을 포함한 주변 외곽 8개는 부속 용도와 미상 도형이 섞여 있고 구형 주동으로 특정되지 않아 보존했다. 가장 가까운 보유 거리뷰도 단지 중심에서 약 1.65km 떨어져 있다. 개포의 도로측 외장과 현장 시점은 이번 검증 범위 밖이다.',
 '',
 '### 휘경동 외대역동로 51',
 '',
 '원본 -5_-10의 1534행은 1967년 주택과 면적의 4.52%만 교차했다. 용도 확인 전 NGII의 무명 윤곽 안에 들어 있는 [실명 복지관 도형](https://www.openstreetmap.org/way/1477342134)은 이름, 도로명, 건물번호, 법정동과 용도가 2025년 11월 28일 승인 대장과 맞는다. OSM 면적은 약 800㎡, 대장 면적은 842.48㎡다. 기존 6점 외곽을 같은 행의 13점 외곽으로 교체하고 4층, 20.65m, 사회복지시설로 보정했다. 청크가 바뀌지 않았고 같은 타일의 다른 원본 1,942개 외곽은 일치한다.',
 '',
 '새 외곽과 인접 주동 사이 최소 거리는 13.774m다. 차도 및 고가 상판과의 중첩은 0㎡다. 건물 아래 남아 있는 HD 보도 면적은 271.48㎡에서 58.28㎡로 감소했다. 건물 아래 보도는 그대로 두었다. [항공판](../rapid/review/동대문구/-5_-10.jpg)에는 공사 과정이 보이지만 39번 거리뷰에서는 가려진다. 완료 후 실제 창 배열·현관 위치는 특정할 수 없다.',
 '',
 '### 배치 보류',
 '',
 '중화 리버센 SK VIEW 롯데캐슬의 104·105동 근린생활시설은 현행 대장상 층수만 1층이며 높이와 면적이 모두 0이다. 26번 사진에서는 해당 전면을 식별할 수 없다. 별도 상가를 만들어 넣지 않았다. 강동의 원래 주동 및 반포의 명칭 충돌도 [원형 보류 행](reconcile-heights.json)과 [도로 접근부 판정](approach-clear.json)에 구분했다. 원베일리 102동의 OSM 중심 차이는 26.53m여서 기존 실측 외곽을 유지했다.']
(base/'reconcile-city-review.md').write_text('\n'.join(lines)+'\n','utf8')
print('Cohorts',len(byTotal),siteCount,len(confirmed),'earlier missing',sum(byTotal[k]for k in inactive))
