"""Generate the Seoul annex comparison from the decision ledger and the observed TS rows."""
from pathlib import Path
from collections import defaultdict, Counter
import json
here = Path('refs/residence')
load = lambda name: json.loads((here / ('approach-' + name + '.json')).read_text(encoding='utf-8'))
src = load('annex-source')
choice = load('annex-decisions')
res = load('annex-runtime')
runtime = res['totals']
stats = choice['stats']
pair = lambda d: (d['key'], d['index'])
active = [d for d in choice['ledger'] if d['decision'] == '반영']
obs = {pair(d): d for d in res['results']}
assert len(src['rows']) == len(choice['ledger']) == stats['survey']
assert len(obs) == runtime['reclassified'] == len(active) == len(set(map(pair, active)))
assert set(obs) == set(map(pair, active))
assert not set(obs).intersection(map(pair, load('retail-runtime')['records']))
extras = here / 'reconcile-extras.json'
if extras.exists():
    data = json.loads(extras.read_text(encoding='utf-8'))
    assert not set(obs).intersection(map(pair, data['updated'] + [data['welfare']]))
for d in active:
    q = obs[pair(d)]
    assert q['floors'] == d['floors'] and q['year'] == d['year'] and q['name'] == d['name']
    assert abs(q['mt'] - (d['height'] or d['oldDm']/10)) < .0001
    assert d['coverage'] >= .98
    assert d['estate'] or (d['adjacentBlocks'] >= 2 and (d['parcel'] or len(d['registerCandidates']) == 1))
assert all(runtime[k] for k in ['unchangedOnBadDigest','unchangedOnBadVertex','unchangedOnBadName','sameAfterSecondCall'])
indexed = defaultdict(list)
areas = defaultdict(list)
for d in active:
    indexed[d['bj'],d['site']].append(d)
    areas[d['bj'][:5]].append(d)
assert len(indexed) == stats['sites'] and len(areas) == stats['districts'] == 25
districts = dict(zip(sorted(areas), '종로 중 용산 성동 광진 동대문 중랑 성북 강북 도봉 노원 은평 서대문 마포 양천 강서 구로 금천 영등포 동작 관악 서초 강남 송파 강동'.split()))
roles = '경비실 관리소 복지시설 보육시설 공동시설 상가'.split()
heights = lambda rows: sum(abs(obs[pair(d)]['mt'] - d['oldDm']/10) > .0001 for d in rows)
years = lambda rows: sum(d['oldYear'] != d['year'] for d in rows)
unknown = sum('removedFormerYear' in d for d in active)
table = lambda cells: '| ' + ' | '.join(str(c).replace('|','／') for c in cells) + ' |'
group = lambda rows: [sum(d['role'] == k for d in rows) for k in roles] + [len(rows),heights(rows),years(rows)]
doc = [
'# 아파트 저층 부속동의 용도와 높이 대조', '',
f"서울 25개 구의 {len(indexed)}개 법정동·단지명 조합에서 기존 건물 {len(active):,}건의 용도와 명칭을 정정했다. 건물 외곽, 동수, 지상층수와 위치는 유지했다. 현장 사진으로 개별 부속동 566건을 모두 확인하지는 않았다.",
'',
'## 판정 근거', '',
f"1. 국토지리정보원 수치지도 건물 {src['ngiiCount']:,}행과 기존 건물 타일 {src['sbldCount']:,}행을 대조했다. 시설 명칭과 지상 1~5층이 확인되는 4~2,900㎡ BDK004 건물 중 {stats['survey']:,}건을 검토했다. 양쪽 도형의 교집합이 각각 98% 이상인 한 행에서 단지명과 층수를 확인하고 부속 명칭으로 용도를 판정했다.",
f"2. 그중 {stats['estates']}건은 OSM의 명칭 대응 단지 안에 건물의 96% 이상이 놓인다. 나머지 {len(active)-stats['estates']}건은 230m 이내에 같은 이름의 주동이 두 동 이상 있고, 개별 대장 후보가 하나이거나 현행 지번의 건물 GIS가 외곽과 양방향 95%·90% 이상 일치한다. 현행 주상 혼합, 상업·교육 등 별도 건물 용도와 충돌하면 보류했다.",
f"3. 법정동·용도·층·건축면적 오차 12% 이내로 한 건씩 고유하게 대응한 대장 {stats['verifiedDates']}건에서 사용승인일을 읽었다. 이 중 기재 높이가 층당 2.5~5.5m이고 기존 높이와 차이가 33% 미만인 {stats['verifiedHeights']}건의 높이를 썼다. 실제 값이 달라진 것은 높이 {heights(active)}건, 연도 {years(active)}건이다. 연도 변경에는 소멸한 옛 필지의 연도 철회 {unknown}건도 포함한다. 나머지 높이와 연도는 기존값이며 개별 실측으로 확정하지 않았다.",
'4. 경비실·관리소는 서비스 건물로, 보육·복지·공동시설은 각각의 명칭과 저층 공공시설 입면으로 분류했다. 기존 아파트 분류 10건은 모두 소규모 경비실이었다. 상가로 정정한 5건은 [주동으로 정정한 144건](approach-retail-review.md)과 중복되지 않는다.',
'',
'41번 관악센트씨엘의 타일 `-15_1` #2082는 수치지도 B0010000000SIXDTP와 대응해 기존 3.2m는 유지하고 종전 3층 주택에 귀속된 1989년을 철회했다. #2086은 B0010000000SIXF75와 대응한다. 답십리 `-5_-8` #164의 1968년도 별도 옛 건물에서 온 기록이어서 철회했다.',
'',
'## 자치구별 적용 수', '',
table(['자치구','단지명 조합'] + roles + ['합계','높이 변경','연도 변경']),
table(['---'] + ['---:'] * 10)]
for code,rows in sorted(areas.items()):
    doc.append(table([districts[code]+'구',len(set((d['bj'],d['site']) for d in rows))] + group(rows)))
doc += [table(['서울',len(indexed)] + group(active)),'','## 검토 결과','','판정 순서에서 처음 해당한 사유만 집계했다. 기존 용도 일치와 대상 밖의 행도 포함한다.','',table(['판정','건수']),table(['---','---:'])]
doc.extend(table([k,v]) for k,v in stats['decisions'].items())
doc += ['','## 실행 검사 및 근거','','[원도형 대응표](approach-annex-source.json)와 [판정별 자료](approach-annex-decisions.json)는 같은 순서다. 각 행의 수치지도 식별자, 타일명과 번호, OSM·지번, 층·외곽 일치율, 대장 식별자와 보류 사유를 확인할 수 있다.',
f"[실행 검사](approach-annex-runtime.json)로 {runtime['tiles']}타일 {runtime['scanned']:,}행을 읽었다. 원시 타일 해시, 첫 꼭짓점, 기존 이름이 달라진 가상 입력은 변경하지 않았고, 재호출 결과도 동일했다. 200m 청크 번호로 모델을 조회했다.",
'',
'```powershell',
"$env:PYTHONUTF8 = '1'",
"$env:RENDER_LANE = 'batch'",
'python scripts/seoul/residence/approach-annex.py --check',
'node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/approach-annex-check.mjs',
'python scripts/seoul/residence/approach-annex-report.py',
'```',
'','## 법정동·단지별 반영','','같은 법정동·단지명으로 묶은 수다. 건물은 타일과 행 번호의 조합으로 구분한다.','','| 법정동 | 단지 | 건물 용도와 행 | 높이 변경 | 연도 변경 |','|---|---|---|---:|---:|']
for (code,name),rows in sorted(indexed.items()):
    items = ' · '.join(f"{d['role']} `{d['key']}` #{d['index']}" for d in rows)
    doc.append(table([code,name,items,heights(rows),years(rows)]))
(here / 'approach-annex-review.md').write_text('\n'.join(doc)+'\n',encoding='utf-8')
print(len(indexed), group(active), unknown)
