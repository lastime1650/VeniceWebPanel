"""Write self-contained verdicts and a sheet overlay. All aerial images
are linked locally; no texture, resampling, photography or network access."""
from pathlib import Path
from collections import Counter
import json,math,sys
from pyproj import Transformer
root=Path('refs/residence')
city=root/'city'
def read(k):return json.loads((city/('locator-'+k+'.json')).read_bytes())
def idOf(r):return r['key']+'#'+str(r['index'])
def clean(x):return str(x or '').replace('|','／').replace('\n',' ').strip()
def write(k,b):(city/('locator-'+k)).write_text(b,'utf8')
rep=read('decisions');records=rep['records'];audit=read('audit')
summary=rep['summary'];rt=read('runtime');actual={v['pk']:v for v in rt['rows']}
gaepo=read('gaepo');banpo=read('banpo');adel=read('adel')
labels=dict(updated='기존 정정',added='새 행',present='선행 반영·일치',held='보류',retired='가림')
assert summary['actions']==dict(updated=207,added=14,present=24,held=359) and len(actual)==221
# Project through the same EPSG:5179 grid and 25 cm crop rule as rapid/review.py.
# This is a 2D reference. The roof of a tall tower is not nadir-corrected.
project=Transformer.from_crs(4326,5179,always_xy=True)
def xy(x,z):
 e,n=project.transform(127.115+x/(111320*math.cos(math.radians(37.5025))),37.5025-z/110574)
 return [round(e-940000,3),round(1945000-n,3)]
def extent(k,src):
 i,j=map(int,k.split('_'))
 a,b=zip(*(xy(x*1000,z*1000)for x in (i,i+1)for z in (j,j+1)))
 x,y=math.floor(min(a)*4)/4,math.floor(min(b)*4)/4
 w,h=math.floor(max(a)*4)/4-x,math.floor(max(b)*4)/4-y
 path=Path(src);assert path.exists()
 return [x,y,w,h,'../../'+path.relative_to('refs').as_posix()]
def geo(pts):
 points=[xy(a,b)for a,b in zip(pts[0::2],pts[1::2])]
 center=[round(sum(v)/len(v),2)for v in zip(*points)]
 return dict(points=' '.join(str(a)+','+str(b)for a,b in points),xy=center)
def heading(r):
 prefix=r['site'] or '건물명 미기재'
 num=str(r['number']or'')
 if num:num=' '+num+('동'if num.isdecimal()else'')
 return prefix+num
tiles={};listing=[];allRows=[]
priority={'e편한세상 영등포 아델포레':0,'개포 래미안 포레스트':1,'반포센트럴자이':2,'로얄팰리스아파트':3}
records.sort(key=lambda r:(priority.get(r['site'],9),r['gu'],r['site'],str(r['number']or''),r['pk']))
for r in records:
 pk=r['pk'];e=r['evidence'];state=r['action'];name=heading(r)
 location=idOf(r)if r['key']else '미확정'
 address=e['address']or'미기재'
 details=[['대장 고유번호',pk],['사용승인',r['date']],['도로명주소',address],['지번 코드',e['parcel']or'미확정']]
 d=dict(gu=r['gu'],name=name,id=pk,number=None,state=state,reason=r['reason'],key=r['key'],details=details,
   search=' '.join([pk,r['gu'],name,location,address,e['parcel']or'',e.get('ngii')or'']))
 before=after='—'
 if r['applied']:
  q=actual[pk];a=e.get('raw');pts=q['pts'];k=r['key']
  if state=='updated':before=f"{a['levels']}층 · {a['height']/10:g}m"
  else:before='개포 합본 분리'if r['mechanism']=='splitAdded'else'주동 누락'
  after=f"{q['levels']}층 · {q['h']:g}m"
  details+=[['원본',before],['반영',after],['타일과 행 번호',location],['소유 청크',q['owner']],
    ['지도 중심 X, Z (m)',', '.join(f'{u:.2f}'for u in r['location'])],['수치지도 식별자',e['ngii']]]
  if e.get('osm'):details.append(['OSM 도형',e['osm']])
  if e.get('households'):details.append(['세대수',e['households']])
  d.update(geo(pts));tiles[k]=extent(k,e['aerial'])
 else:
  details.append(['판독 기준',str(r['floors'])+'층 · '+str(r['height'])+'m'])
  details.append(['타일과 후보 행',location])
  details.append(['수치지도 후보',len(e['candidates'])])
 listing.append(d)
 allRows.append('| '+' | '.join(map(clean,[r['gu'],name,pk,labels[state],location,before,after,r['reason']]))+' |')
removed=[]
for x in rep['retired']:
 v=x['source'];k=v['key'];idx=idOf(v);pnu=x.get('oldPNU')or x['parcel'];title=v['name']or'종전 GIS 외곽'
 district={'-10_-1':'서초구','-6_2':'강남구','-19_0':'영등포구','-19_1':'영등포구'}[k]
 assert k in tiles
 listing.append(dict(gu=district,name=title,id=idx,key=k,state='retired',reason=x['reason'],search=' '.join([district,idx,title,pnu]),
   details=[['종전 타일과 행',idx],['종전 지번',pnu],['종전 GIS',x['oldGis']],['원본 면적',str(v['area'])+'㎡']],**geo(v['pts'])))
 removed.append('| '+' | '.join(map(clean,[district,idx,title,pnu,x['reason']]))+' |')
previous=[dict(name='개포 101·102동',state='merged',**geo(rep['split']['original']['pts']))]
payload=dict(rows=listing,tiles=tiles,previous=previous)
assert len(tiles)==49 and len(listing)==631
body=json.dumps(payload,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')
template=Path(__file__).with_name('locator-review-page.html').read_text('utf8')
write('review.html',template.replace('__DATA__',body))
byGu={}
for r in records:byGu.setdefault(r['gu'],Counter())[r['action']]+=1
byGu['중구']=Counter()
stat=[]
for gu,c in sorted(byGu.items()):
 stat.append(f"| {gu} | {sum(c.values())} | {c['updated']} | {c['added']} | {c['present']} | {c['held']} |")
assert len(stat)==25
summaryText=f"""# 서울 공동주택 원장 604건의 위치 재대조

[항공 대조판과 적용 도형](locator-review.html) · [원장별 근거](locator-decisions.json) · [실제 지도 코드 검증](locator-runtime.json) · [해시 및 중복 검사](locator-audit.json) · [이전 조사](../reconcile-disposition.json)

이 기록은 이전 검토 대상 1,005건 중 단일 위치가 확정되지 않은 604건을 직접 재조사한 결과다. 반영한 대장은 **21개 구 221건**이다. 기존 행 207건을 바로잡고 14행을 추가했다. 24건은 이미 반영됐거나 원본과 일치해 유지했다. 나머지 359건은 이 단계에서 보류했다. 별도 후속 정정은 이 수치에 합산하지 않는다.

기존 건물의 대장 높이와 추정 높이가 5.1cm 넘게 다른 204건, 층수까지 달랐던 30건, 공동주택으로 용도를 바로잡은 16건이 포함되며 이 수치는 서로 겹친다. 등록 동번호가 없는 12건에는 숫자를 넣지 않았다. 신축 뒤에도 남아 있던 구형 건물 27행은 원본을 보존하고 표시에서 제외했다. 따라서 직접 표시되는 행 수는 원본 대비 13개 줄었다.

## 크게 달라진 곳

- [영등포 아델포레](locator-adel.json)에서 신길로 29라는 같은 주소의 공사 중 1층 윤곽 13개를 대장과 대조했다. OSM 준공연도·세대수·층수·높이와 개별 수치지도 외곽이 대응한다. 18층 66세대로 조건이 같은 103·104동은 건축면적 481.93·589.36㎡와 지형도 497.45·611.2㎡로 구분했다. 101~112동은 `-19_0 #2877~2888`, 113동은 `-19_1 #2821`로 추가했다. 주동 사이 최소 간격은 {adel['minSeparation']}m이다. 남기는 주변 건물과의 최소 간격은 {adel['minRetained']}m다. 도로·보도 면과 직접 중복은 없다. 105동은 근린시설 합산 면적 전체로 확장하지 않고 확인된 주동만 적용했다. 교회·성당 및 현행 원장에 있는 대림동 919-2의 기존 모델은 보존했다.
- [개포 래미안 포레스트](locator-gaepo.json)에서는 `-6_2 #795`의 기존 101·102동 합본 외곽을 두 동으로 분리했다. #795는 101동 14층 43.95m로 바꾸고 #974에 102동 16층 49.75m를 추가했다. OSM 원형 두 개를 함께 X −2.6m, Z −0.8m 보정한 위치는 **추정**이다. 기존 실측 외곽 안에 98.81%·98.70%가 들어오고 정밀 지도의 보도와 겹치지 않는다. 동 사이 간격은 {gaepo['gap']}m다. 118동에 붙은 옛 어린이집 이름을 정정했고 약 147m 떨어진 실제 구립어린이집 #742는 유지했다. 122동은 저층부 경계가 불분명해 윤곽을 보존했다. 131동은 번호와 세대수의 불일치로 보류했다.
- [반포센트럴자이](locator-banpo.json)의 101~107동은 공사 단계 1층으로 남아 있었다. 대장과 OSM에서 확인한 24~35층으로 수정했다. 종전 신반포 216동에 해당하는 `-10_-1 #366`은 현행 두 동과 중복되어 가렸다. 현행 주동 사이 최소 간격은 {banpo['nearestGap']}m다.
- 관악구 남부순환로 1987 `-13_2 #1411` 로얄팰리스는 지도에서 로얄아파트로 축약돼 있었다. OSM의 14세대·9층·27m와 2020년 준공, 지형도 외곽, 같은 도로 주소의 단일 대장을 대조해 높이를 29m에서 26.6m로 바꿨다. 복합 용도와 외곽을 보존했다.

## 자료와 판정 기준

1. [대장과 주소 대조](locator-scan.json)에서 사용승인일·필지·동별 면적·세대수와 지형도 원본 DBF의 법정동·도로코드·건물 본번 및 부번을 비교했다. 대상 필지를 제외하고 동일 도로의 별도 주소 두 곳 이상에서 단일 코드가 일치한 483건에만 도로코드를 연결했다. 별도 주소는 GIS와 대장 승인일·층수·면적을 비교하고, 시점별 식별자가 다르면 수치지도와 GIS에 같은 법정동과 번호, 중심 거리 1.25m 이내, 큰 쪽 기준 면적 90% 이상 일치를 요구했다.
2. [개별 건물 후보](locator-match.json)에서 대장과 약칭·지형도·지번 GIS·OSM 주거 경계 및 인접 동의 대응을 확인했다. 통상 원본 3D와 지형도 외곽은 양방향 98.5% 이상, 중심 거리 0.25m 이내로 포개져야 한다. 대장 건축면적 차이가 15%를 넘거나 같은 층과 면적에 여러 주동이 있으면 보류했다. 이 기준을 넘는 예외는 위의 개별 대조표에 증거를 남겼다.
3. 기존 행은 파일 해시, 외곽의 모든 정점, 용도·층수·이름·기초·사용연도·이전 높이, 앞선 정정 상태를 검사했다. 값이 바뀌면 타일 전체의 해당 보정을 기각한다. 도형을 추가한 두 단지는 추가 전 행 수도 확인한다. 원본 `public` 파일은 덮어쓰지 않았다.
4. 항공 대조판 49개에 사용한 위치는 원점 (37.5025, 127.115)에서 EPSG:5179로 재투영했다. 기존 판독선이 있는 항공 영상은 수정하지 않고 실제 지도 코드가 반환한 정점을 별도의 색 선으로 표시했다. 별도 촬영 없이 보관 자료만 썼다. 모든 판에서 개별 동 외장, 단지 전체 저층부, 가려진 후면까지 육안으로 확인한 결과는 아니다.

## 검증 범위

- [원장과 해시](locator-audit.json)에서 분담한 604개 고유번호와 별도 401건의 교집합은 0건이다. 반영 및 가림 행 중 원본 행 번호 충돌도 0건이다. 이 단계에서 기록한 입력·근거 파일 {audit['sourceHashCount']:,}개의 SHA256 값을 다시 계산하고 일치 여부를 확인했다.
- [실행 검증](locator-runtime.json)에서 지도 모듈의 실제 디코더와 200m 청크 및 지붕 생성 함수를 실행했다. {rt['tiles']}타일 {rt['chunks']}청크에서 적용 건물 {rt['seen']}개를 각각 한 번씩 찾았다. 재적용과 원본 불일치 기각, 보존 도형 {rt['untouchedShapes']:,}개 불변을 확인했다. 변조 입력 검사 {rt['guards']}회를 통과했다. 지붕 삼각형 면적과 외곽 면적 차이는 최대 {100*rt['roofError']:.5f}%였다. 경계를 0.5m 이하 간격으로 확인한 결과 바닥이 뜬 건물은 없었다. 이 검사에는 브라우저 렌더·보행 검수가 포함되지 않는다.
- 비교 화면의 7개 분류, 건물 검색, 배경 표시 전환과 248개 표기 중심의 판 안 포함을 자동 검사했다. 보류에는 원본 행 단서 부족, 신구 별칭·동번호 불일치, 복합 기단이나 복수동 합본, 높이나 면적의 공란 등이 있다. 주소나 지번만으로 새 도형을 만들지 않았다. 보류 건수는 이 단계의 결론이며 후속 독립 판정은 따로 집계한다.

## 구별 현황

| 자치구 | 대상 | 기존 정정 | 새 행 | 선행 반영·일치 | 보류 |
| --- | ---: | ---: | ---: | ---: | ---: |
"""+'\n'.join(stat)+"""

## 원본 유지 후 숨긴 도형

기존 합본 #795는 기존 인덱스에 101동을 보존하므로 이 가림 목록에 넣지 않았다. 두 동의 원래 합본과 각 외곽은 [원장별 판정의 split](locator-decisions.json)에, 개별 교체·추가 행은 [실행 검증](locator-runtime.json)에 남겼다.

| 자치구 | 타일과 행 | 기존 표기 | 종전 지번 코드 | 판정 |
| --- | --- | --- | --- | --- |
"""+'\n'.join(removed)+"""

## 재현 순서

저장소 루트의 Windows PowerShell 5.1에서 아래 순서대로 실행한다. 전체 스캔과 해시 검사는 배치 대기열을 사용한다. `locator-decide.py`의 기본 동작은 코드가 저장본과 일치하는지 확인한다. 명시적으로 `--write`를 지정한 경우에만 생성 데이터 모듈을 교체한다.

```powershell
$env:PYTHONUTF8='1'
$env:PYTHONPATH='data/seoul/tier4-work/lib'
$env:RENDER_LANE='batch'
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/locator-scan.py
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/locator-match.py
python scripts/seoul/residence/locator-banpo.py
python scripts/seoul/residence/locator-gaepo.py
python scripts/seoul/residence/locator-adel.py
node scripts/seoul/residence/locator-check.mjs --observe
python scripts/seoul/residence/locator-decide.py
node scripts/seoul/residence/locator-check.mjs
node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/locator-audit.py
python scripts/seoul/residence/locator-report.py
node scripts/seoul/residence/locator-report-test.mjs
```

## 고유번호별 604건

보류 항목의 주소나 행 번호는 후보일 수 있다. 이 표는 기존 보정과 중복해서 건물을 추가하지 않도록 직접 바꾼 항목에만 전후 수치를 표시한다.

| 자치구 | 건물 | 고유번호 | 판정 | 타일과 행 | 이전 | 반영 | 근거 |
| --- | --- | --- | --- | --- | --- | --- | --- |
"""+'\n'.join(allRows)+'\n'
write('review.md',summaryText)
print(len(records),len(removed),len(tiles),len(summaryText))
