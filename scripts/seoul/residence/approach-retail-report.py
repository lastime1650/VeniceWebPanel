"""Korean register and GIS cross-reference ledger, grouped by legal dong and complex."""
from pathlib import Path
from collections import Counter,defaultdict
import json
directory=Path('refs/residence')
def get(id):return json.loads((directory/('approach-retail-'+id+'.json')).read_text('utf8'))
decisions=get('decisions')
runs=get('runtime');counts=decisions['totals']
groups=defaultdict(list)
for row in decisions['ledger']:groups[(row['code'],row['site'])].append(row)
assert counts['accepted']==runs['totals']['changes']==144
text=['# 서울 아파트 주동과 부속 상가 용도 검수',
 '', '[행별 판단](approach-retail-decisions.json) · [지형도, OSM, VWorld 자료](approach-retail-source.json) · [법정동별 대조 대장](approach-retail-titles.json) · [실제 로더 검사](approach-retail-runtime.json)',
 '', '2026-12-13. 서울 원본 SBLD 627개 타일 799,125행과 국토지리정보원 BDK003 24,558건을 대조했다. 수치지도상 3층 이상인 24,432건을 비교에 사용했다. 이 중 SBLD의 지표 부근, 3층 이상, 높이 8m 이상, 외곽 45㎡ 이상인 아파트 외 분류에서 수치지도 아파트의 작은 쪽 면적 24% 초과로 겹치는 행을 선별했다. 아파트 이름을 가진 5층 이상 상업시설은 겹침이 없어도 별도 조사했다. 2,482행 중 16개 구 57개 단지 144동을 정정했다. 2,338행은 이번 교정에서 제외했고 여기에 기존 정정분도 포함된다. 전체 아파트가 이 오류를 갖는다는 뜻은 아니다.',
 '', '## 순서와 근거',
 '', '1. 원본 SBLD 행 인덱스와 타일 SHA-1 앞 8자를 기록하고 기존 단지 정정 및 철거 목록과 먼저 대조했다. 5층 이하의 기존 분류는 아파트와 다세대를 구분하기 어려워 유지했다.',
 '2. SBLD와 수치지도 도형이 양쪽 면적 각각 90% 이상 겹치고 지형도의 숫자 동번호와 지상층수가 확인된 경우를 골랐다. OSM 아파트 외곽은 원본의 65% 이상, OSM의 30% 이상 겹쳐야 한다. OSM 면적의 54% 미만인 날개는 동일 PNU와 VWorld 양방향 면적 81% 이상, OSM 층수가 추가로 필요하다. 사무실, 상점 태그와 동·층 충돌을 제외했다.',
 '3. 법정동·단지명·동번호·층수로 대장을 연결했다. 이편한세상과 e편한세상 등 표기차는 생성 스크립트에 명시했다. 구형 VWorld가 이미 철거된 대지일 수 있어 현재 PNU가 다를 때도 같은 법정동의 새 대장과 단지명 및 면적을 대조했다. 대장 한 건으로 식별되지 않으면 보류했다.',
 '4. 단일 공동주택 주동이고 세대수와 사용승인일이 확인되며 대장 건축면적 대비 차이가 16% 이내인 것만 적용했다. 대장 면적이 비어 있으면 같은 PNU, 양쪽 외곽 81% 이상 교차, 승인연도, OSM 층수가 일치해야 한다. 업무·근린생활·오피스텔·상가 등 복수 용도 대장은 제외했다. 이 기준은 이 작업의 오탐 방지를 위한 보수적 분류 기준이다.',
 '5. 기존 2 빌라 43동, 3 단독주택 74동, 4 소매 19동, 5 업무 3동, 8 종교 2동, 10 창고·11 숙박·13 복지시설 각 1동을 주거와 해당 동번호로 조정했다. 144동 전부 지상층수는 이미 일치했다. 승인연도는 136동이 바뀌었다. 대장 높이가 양수이고 지상층당 2.65~3.36m에 속하는 134동에 해당 주동의 높이를 적용했다. 131동에서 값이 달라졌다. 구간 밖 4동은 옥탑, 대지 고저차 등 산입 범위가 확실치 않아 원 추정값을 보존했다. 대장상 높이 0인 6동도 기존 층고 기반 높이를 유지했다.',
 '6. 원본 파일과 지붕색, 윤곽, 공중사진 표식 및 실제 지상층수는 유지한다. 기존 내부 이름은 원형이며 새 단지명과 동번호는 titles로 전달한다. 대장 높이는 H_A16, 보류 높이는 H_FL을 보존한다. 승인연도와 대장 높이 가용 여부는 건물별로 구분한다. 런타임 검사에서 ' + f"{runs['totals']['tiles']}개 타일 {runs['totals']['rows']:,}행" + '을 비교해 변경 대상 이외 속성, 200m 소유 청크, 이전 버전 해시의 무동작, 두 번 호출 결과가 같은지 확인했다.',
 '', '## 풍납극동 3동과 상가의 혼선',
 '', '62번 서울 송파구 풍납동 391의 [2026년 1월 27일 194°](../roadview/residence/UAUPQY3kmhQO7yhqNcQuWg/pan-194.jpg)와 [239°](../roadview/residence/UAUPQY3kmhQO7yhqNcQuWg/pan-239.jpg)에서 3번 표기와 건물 방향을 본다. 원점 기준 첫 꼭짓점 (200.65, −2666.80)은 0_-3 타일 183행이다. B0010000000SK5T6S 3동과 99.85%, OSM w802072902 아파트 15층과 83.26% 겹친다. OSM은 두 날개를 합친 외곽이다. VWorld 0000210275814471652500000000은 PNU 1171010300103910000이고 대장 10251991은 1987-12-15 사용승인, 3동 15층 116세대의 아파트다. 상가 대장 10251990은 같은 필지의 제1종근린생활시설 2층, 별도 166행이다.',
 '', '원본 VWorld의 183행 대응 도형은 필드상 용도와 층수를 모두 갖지 않았다. 기존 register.enrich를 이 필지에 메모리로 다시 적용하자 상가의 지상 2층 용도가 183행 도형에 연결됐다. 3동은 대장 건축면적 0으로 연면적을 지상층수로 나눈 대리 면적 801.48㎡가 쓰였고, 한 날개 433.27㎡ 대신 전체 주동을 나타내 오차가 커진다. 상가의 대리 면적은 320.63㎡다. 기존 simple.py의 분류 단계는 이 용도를 택하는 한편 지형도에서 층수를 취해 15층 상가로 출력했다. 이번 교정은 대장 원본을 고치지 않고 해당 주동만 교정한다. 183행은 높이 필드 0이므로 45.6m 추정값이다. 별도 166행과 3동 다른 날개 184행을 확인했다.',
 '', '## 재현', '', '루트의 PowerShell 5.1에서 PYTHONPATH에 data/seoul/tier4-work/lib를 설정한다. scripts/seoul/residence 아래의 파일을 다음 순서로 실행한다. 원본 스캔은 scripts/render/render-lock.mjs의 batch 레인에서 실행한다.',
 '', '1. approach-retail-scan.py', '2. approach-retail-titles.py', '3. approach-retail.py', '4. node scripts/seoul/residence/approach-retail-check.mjs','5. approach-retail-report.py',
 '', '## 보류와 높이 추정', '', '| 판단 | 행 수 |','|---|---:|']
for name,count in counts['reasons'].items():text.append(f'| {name} | {count} |')
text+=['','| 단지 | 동 | 지상층 | 원래 높이 m | 대장 m | 유지 근거 |','|---|---:|---:|---:|---:|---|']
for r in decisions['ledger']:
 if r['decision']=='주동 교정'and r['heightBasis']!='주동 대장':
  text.append(f"| {r['site']} | {r['dong']} | {r['floors']} | {r['height']} | {r['registerHeight']} | {r['heightBasis']} |")
text+=['','## 단지별 수치지도 표시명·보류 사유','','숫자 동번호는 적용된 행에서만 기재했다. 같은 단지의 미반영 행이 있으면 결정 순서에서 처음 충족하지 않은 조건을 집계했다. 상세 색인은 행별 판단 및 지형도 대조 자료의 key와 index다.','',
 '| 법정동 | 수치지도 또는 원래 표시명 | 적용 동 | 보류 근거와 행 수 |','|---|---|---|---|']
for (code,site),rows in sorted(groups.items(),key=lambda it:(-any(z['decision']=='주동 교정'for z in it[1]),it[0][0],it[0][1])):
 changed=', '.join(map(str,sorted(r['dong']for r in rows if r['decision']=='주동 교정')))
 reasons=', '.join(f'{k} {v}' for k,v in Counter(r['decision']for r in rows if r['decision']!='주동 교정').items())
 text.append('| '+' | '.join([str(code),site.replace('|','∣').replace('\n',' '),changed or '—',reasons or '—'])+' |')
(directory/'approach-retail-review.md').write_text('\n'.join(text)+'\n','utf8')
print(len(groups),'legal-dong + name rows')
