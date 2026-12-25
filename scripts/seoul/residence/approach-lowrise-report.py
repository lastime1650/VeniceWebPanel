"""Match public low-rise and ground-level evidence to the confirmed runtime edits."""
from pathlib import Path
from collections import Counter
import json
here = Path('refs/residence')
get = lambda name: json.loads((here / ('approach-' + name + '.json')).read_text(encoding='utf-8'))
sites = {int(k):v for k,v in get('lowrise').items()}
clear = get('clear')
test = get('clear-runtime')
bailey = get('bailey')
removed = Counter(d['camera'] for d in clear['removed'])
held = Counter(d['camera'] for d in clear['held'])
nviews = sum(len(data['cameras']) for data in sites.values())
photos = sum(len(n['shots']) for data in sites.values() for n in data['cameras'])
idset = lambda rows: {(d['key'],d['index']) for d in rows}
assert len(idset(clear['removed'])) == test['changes'] == 16
assert test['unchangedOnBadDigest'] and test['unchangedOnBadVertex']
assert idset(clear['removed']) == {(t['key'],r['i']) for t in test['tiles'] for r in t['tests']}
assert not idset(clear['removed']) & idset(clear['held'])
assert {q['i'] for q in test['corrected'] if q['unchangedOnBadName']} == {83,166}
assert not set(idset(clear['removed'])) & idset(get('annex-runtime')['results'])
table = lambda cells: '| ' + ' | '.join(str(c).replace('|','／') for c in cells) + ' |'
tablehead = lambda fields: [table(fields),table(['---'] * len(fields))]
fmt = lambda n: n if n else '—'
doc = [
'# 신축 단지의 구형 지물과 저층부 대조', '',
'**화면에 반영한 범위**  아래 표는 저층부를 모델링하기 전의 원자료 판정이다. 95번 남쪽 문주와 주차장 입구, 횡단보도는 도로 경계와 사진을 대조해 배치했다. 97번 상가는 확인되는 도로 쪽 입면과 통로를 복원했다. [진입부 간격](corner-check.json)과 [상가 기준점](jangseung-fit.json), [화면 대조](index.html#rv-p097-000/match)에서 확인할 수 있다. 통로와 주동에 겹치는 부분을 잘라 만든 약 1,208.08㎡는 렌더링에 쓰는 외곽 면적이다. 대장상 건축면적과 일치한다고 보지 않는다.', '',
f"신축 {len(sites)}개 단지의 기존 거리뷰 {nviews}곳 {photos}장과 국토지리정보원 수치지도, SBLD 건물, 지번 GIS, 공공 건축물대장과 OSM을 비교했다. [입력 근거](approach-lowrise.json)에는 각 시점의 날짜·좌표·사진 목록, 비교 도형과 대장 행이 있다. [구형 행 판정](approach-clear.json)에 처리 대상과 보류 근거를 기록했다. 반포동 두 건의 별도 대조는 아래에 덧붙였다.", '',
'## 확인 범위', '',
*tablehead(['기준점과 촬영일','단지명','법정동 코드','OSM 경계','부지 추정 ㎡','이전 주동 정정','기존 퇴역','추가 퇴역','보류'])]
for n,data in sites.items():
    shot = ' · '.join(f"{v['n']}번 {v['date'][:10]}" for v in data['cameras'])
    doc.append(table([shot,data['site'],data['legalDong'],'w'+str(data['way']),f"{data['area']:,}",len(data['changes']),data['priorRetired'],removed[n],held[n]]))
doc += ['',f"기존 주동과 퇴역 수는 도형을 비교할 당시의 별도 [신축 단지 처리](expansion-review.md)다. 그 이후 추가 퇴역 {sum(removed.values())}건은 기존 행 번호를 보존한 채 표시에서 제외했다. 이 판정에서 보류한 {sum(held.values())}건은 현장에 원래 속성 그대로 존재한다는 뜻이 아니다. 별도 근거를 얻은 복지관과 상가 등은 아래에 구분했다.", '',
'## 근거와 판단', '',
'- **중화동 리버센**의 26번 194·239·284°에서 남쪽에 보행로와 수림대가 보인다. w1456459309가 옛 #2183·2220·2221 도형을 각 12.10m, 7.51m, 10.40m 지나며 같은 지번의 기존 주택·점포 대장이 없다. 수치지도의 일부 1층 BDK005를 옛 3층 주택으로 취급하지 않았다. 상가104동과 상가105동의 연면적만으로 지상 외곽·높이를 추정하지 않았다.',
'- **휘경동 휘경자이디센시아** 동쪽 #3125와 #3134는 불투명 가림막 너머에 있다. 수치지도 1층 BDK005와 19.28%, 56.39% 겹치고 기존 지번의 대장 수가 각각 8건과 0건이다. 사진이 가린 위치에서 일부 겹침이나 대장 부재만으로 잔존 여부를 판단할 수 없어 유지했다. #1534는 [별도 정정](reconcile-extras.json)에서 외대역동로 51의 휘경이문누리종합사회복지관으로 확인했다. OSM w1477342134·대장 1000000000000006778063과 2025-11-28 사용승인일을 대조했다.',
'- **봉천동 관악센트씨엘**은 산101 옛 공동주택의 행 9개가 현 부지에 들어와 있고 현행 수치지도·대장에서 대응하지 않아 퇴역시켰다. 현형 도형과 99.86%, 99.80% 일치하는 #2082와 #2086은 보존했다. [부속동 분류](approach-annex-review.md)에서 어린이집과 상가로 확인했다. 휘경과 관악 두 단지에서 단지명과 일치하는 대장 검색 결과가 없다는 사실만으로 신축 건물 부재를 단정하지 않았다.',
'- **마곡엠밸리17단지** 서측 공항동의 옛 주택 4건은 대장·현재 수치지도의 일치 건물이 없고 95번 000·060·104·284·329° 및 96번 도로와 겹친다. 원래 HD 차도 278.80㎡, 보도 98.02㎡의 중첩을 해소했다. 판매시설 4개 대장의 건축면적과 높이는 각각 아래와 같다. 여러 동을 하나의 평면으로 합산하지 않았다.',
'- **장승배기역** 노량진동 336의 OSM w1432706395 상업용 외곽은 1,262.15㎡이며 주동과 0.71㎡가 겹친다. 수치지도 공사 중 외곽 B0010000000SHS8PA 3,512.54㎡에서 주동을 뺀 면적은 2,492.32㎡다. 대장 근린생활시설 2,557.1176㎡와 차이가 있으며 두 후보의 상부 층수가 같아도 한쪽 외곽으로 단정하지 않았다.',
'- **은평자이더스타** 신사동 19-100의 OSM w1456460211 상업용 외곽 1,488.59㎡가 주동과 422.96㎡ 겹친다. 대장에서 지상 1층은 부대시설·주차장이고 지하 1·2층에 상업시설이 있다. 촬영일이 사용승인 전이므로 공사 중 경계와 경사면 노출을 구분했다. OSM 면 전체에 동일 높이 지상 상가를 놓지 않았다.',
'', '## 대장 저층부', '',
'지상 1~4층과 98번 지하층을 표기했다. 건축면적과 높이의 0·공란은 —로 표시했다. 지하 전용층은 지상층 수가 0일 수 있다. 서로 다른 층과 시설이 같은 건축 외곽을 공유할 수 있다. 대장 소재와 확인된 도형은 구분하며 아래 각 행이 독립된 신규 모델을 뜻하지는 않는다.', '',
*tablehead(['지점','동·시설','지상','지하','건축면적 ㎡','연면적 ㎡','높이 m','사용승인일','관리번호'])]
for n,data in sites.items():
    for r in sorted(data['titles'],key=lambda d: str(d.get('dongNm'))):
        if not (0 < (r['grndFlrCnt'] or 0) <= 4 or n == 98 and (r['grndFlrCnt'] or 0) == 0):
            continue
        doc.append(table([n,r['dongNm'],r['grndFlrCnt'],r['ugrndFlrCnt'],fmt(r['archArea']),fmt(r['totArea']),fmt(r['heit']),r['useAprDay'],r['mgmBldrgstPk']]))
doc += ['', '## 원베일리 동쪽 두 행', '',
'[반포동 비교](approach-bailey.json)의 `-11_-1` #83은 11.96㎡ 1층이다. 수치지도 B0010000000RDOKRF가 99.77% 대응해 래미안원베일리아파트로 이름을 고쳤다. 구형 반포경남아파트의 1978년은 철회했고 정확한 용도·사용승인일·높이가 없어 기존 추정 3.4m를 유지했다.',
'',
'#166은 수치지도 B0010000000RDQF3O가 99.86%, OSM w413280013이 94.45% 대응한다. 반포동 1-5 대장 1000000000000002476630의 서울반포우체국 5층, 높이 23.1m, 사용승인일 2023-10-11을 반영했다. 외곽 249.8㎡는 대장 건축면적 272.02㎡와 차이가 있어 원형을 보존했다. 그 외 26건은 이 대조에서 유지했다.',
'', '## 행별 판정', '',
*tablehead(['지점','타일과 행','처리','기존 지번','대장 수','GIS 겹침','수치지도 겹침','근거'])]
for k,label in [('removed','퇴역'),('held','보류')]:
    for d in clear[k]:
        doc.append(table([d['camera'],f"`{d['key']}` #{d['index']}",label,d.get('pnu') or '—',d.get('titleCount'),f"{d.get('gisCoverage',0) or 0:.2%}",f"{d.get('ngiiOverlap',0) or 0:.2%}",d['reason']]))
doc += ['', '## 실행 대조', '',
f"[타일 검사](approach-clear-runtime.json)에서 퇴역 대상 {len(test['tiles'])}개 타일의 {test['rows']:,}행과 원베일리 {test['corrected'][0]['n']}행을 대조했다. 해시와 첫 꼭짓점이 달라지면 퇴역시키지 않으며 반포동 두 행은 원래 명칭을 추가로 확인한다. [접근로의 구간별 대조](approach-review.md)에서 보행면과 차도 접속을 따로 다룬다.",
'','```powershell','node scripts/seoul/residence/approach-clear-check.mjs','python scripts/seoul/residence/approach-lowrise-report.py','```']
(here / 'approach-lowrise-review.md').write_text('\n'.join(doc)+'\n', encoding='utf-8')
print(len(sites),nviews,photos,removed,held)
