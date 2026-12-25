"""Validate source checksums and write a self-contained (local images) comparison."""
import json,math,hashlib,sys,html
from collections import defaultdict,Counter
from pathlib import Path
import numpy as np,pyproj
base=Path('refs/residence/city')
def get(k):return json.loads((base/('refine-'+k+'.json')).read_bytes())
def write(k,body):return (base/('refine-'+k)).write_text(body,encoding='utf8')
def dump(value):return json.dumps(value,ensure_ascii=False,separators=(',',':'))
dec=get('decisions')
stats=dec['stats']
rows=dec['records']
runtime=get('runtime')['summary']
assert len(rows)==401==len({r['pk'] for r in rows})
assert runtime['checkedPriorRows'] and not runtime['collisions'] and runtime['complete']
tiles=get('live')['tiles'];extras=get('footprints')
live={(k,r['index']):r for k,v in tiles.items() for r in v['rows']}
new={r['pk']:r for r in extras['additions']}
updates=[r for r in rows if r['action']=='updated']
actual=[r for r in rows if r['action']in ('updated','added')]
labels=dict(updated='기존 행 보정',added='신규·분리',present='기반영',held='보류')
initial=dict(attributeMismatch='높이·층 차이',noHeightOrArea='높이·면적 공란',yearOnly='연도 차이',multipleGeometries='복수 도형',sourcePositionConflict='위치 충돌',osmOnly='OSM 단독',noMatchingTower='대응 주동 없음')
lookup={}
checks={}
for k in ('titles','dbf','ngii','osm','vw'):
    q=get(k)
    for filename,sha in q['sha256'].items():
        checks[filename]=sha
    if k in ('ngii','osm','vw'):
        for f in q['features']:
            if f['id']:lookup.setdefault(f['id'],[]).append(f['r'])
assert len(checks)==642
flats=get('flats')
assert len(flats['sha256'])==156
checks.update(flats['sha256'])
assert len(checks)==798
if '--validate' in sys.argv:
    for f,h in checks.items():
        with Path(f).open('rb')as source:assert hashlib.file_digest(source,'sha256').hexdigest()==h,f
    for k,v in tiles.items():
        path=Path('public/seoul-bld/'+k+'.bin')
        assert hashlib.sha1(path.read_bytes()).hexdigest()[:8]==v['digest'],k
    print('verified',len(checks),len(tiles))
K=111320*math.cos(math.radians(37.5025))
trf=pyproj.Transformer.from_crs(4326,5179,always_xy=True)
def grid(x,z):
    e,n=trf.transform(127.115+x/K,37.5025-z/110574)
    return (e-90112)*2,(n-1192896)*2
def ring(source):
    return [(np.array(q).reshape(-1,2)*.05+tiles[source['key']]['origin']).reshape(-1).tolist()for q in source['rings']]
def display(row):
    e=row['evidence'];x,z=e['center'];cx,cz=grid(x,z)
    key,i=row['key'],row['index']
    g=live.get((key,i))
    if row['action']=='added' and row['number']:g=live['2_0',1473]
    before=ring(g) if g else []
    after=[new[row['pk']]['pts']] if row['action']=='added'else before
    ngii=[q for a in e['anchors'] if a['kind']=='ngii' and (e['selected']==a['id']or row['action']=='added') for b in lookup.get(a['id'],[]) for q in b]
    gis=[q for a in e['anchors'] if a['kind']=='vw' for b in lookup.get(a['id'],[])for q in b]
    osms={q['id'] for q in e['osm']if max(q['paired'])>.25}
    if row['action']=='added'and row['number']:osms={q for q in ('r19654845','r19653157','r19653158','r19653159')}
    osm=[q for aid in sorted(osms)for b in lookup.get(aid,[])for q in b]
    if row['action']=='added'and row['number']:post=[q['pts'] for q in extras['additions'] if q['key']in('2_0','3_0')]
    else:post=after
    ref=after or ngii or osm or gis
    pts=np.vstack([np.array(q).reshape(-1,2)for q in ref])
    side=math.ceil(min(720,max(192,np.max(np.abs(pts-[x,z]))*4.4+54)))
    left,top=cx-side/2,cz+side/2
    def trace(q):
        a=np.array(q).reshape(-1,2);X,Y=grid(*a.T)
        return 'M'+'L'.join('%0.1f,%0.1f'%pair for pair in zip(X-left,top-Y))+'Z'
    layers={k:' '.join(trace(t)for t in v)for k,v in [('gis',gis),('osm',osm),('survey',ngii),('old',before),('full',post),('target',after)]}
    images=[]
    for tx in range(math.floor(left/256),math.floor((left+side)/256)+1):
        for tz in range(math.floor((top-side)/256),math.floor(top/256)+1):
            key=f'{tx}_{tz}'
            if (Path('refs/satellite/rapid/13')/(key+'.png')).exists():images.append([key,round(tx*256-left,2),round(top-(tz+1)*256,2)])
    assert images and e['air']['present']
    return dict(pk=row['pk'],site=row['site'],n=row['number'],gu=row['gu'],initial=initial[row['category']],key=row['key'],i=row['index'],
                title=[e['legalFloors'],e['legalHeight'],e['legalArea'],e['date']],address=e['address'],target=e['selected'],
                before=row.get('before'),after=row.get('after'),limits=row['limits'],status=labels[row['action']],reason=row['reason'],
                view=e['nearestView'],layers=layers,images=images,side=side)
vis=[display(r) for r in rows]
report=Path(__file__).with_name('refine-review.html').read_text(encoding='utf8')
write('review.html',report.replace('/*LOCAL_DATA*/[]',dump(vis).replace('</','<\\/')))
groups=defaultdict(list)
for r in rows:groups[r['gu']].append(r)
table=lambda seq:'| '+' | '.join(str(s).replace('|','／')for s in seq)+' |'
heading=lambda fields:[table(fields),table(['---']*len(fields))]
sumrow=lambda rows:[len(rows)]+[sum(q['action']==action for q in rows)for action in labels]
loc=lambda r:len(set((v['site'],v['evidence']['bj'])for v in r))
def delta(r,key):
    if r['action']=='added':return '추가 → '+str(r['after'][key])
    if r.get('after')and r['after'][key]!=r['before'][key]:return f"{r['before'][key]} → {r['after'][key]}"
    return r['before'][key] if r.get('before') else '—'
def rowtitle(r):return r['site']+' '+(r['number']or'')
old=get('live')['totals']
c=stats['counts'];changed=stats['changes']
doc=['# 서울 아파트 원장 401건 재대조','',
'[항공·기존 건물과 변경 도형](refine-review.html) · [원장별 판정](refine-decisions.json) · [추가·분리 도형](refine-footprints.json) · [실행 결과](refine-runtime.json) · [계획](refine-plan.md)','',
f"서울 전체 [이전 보류 1,005건](../reconcile-disposition.json) 중 좌표 후보가 있는 401건을 확인했다. 25개 구와 {loc(rows)}개 법정동·단지명 조합에 걸쳐 있다. 좌표 미확보 604건은 별도 조사에 속한다. 조사 대상은 2020년 이후 사용승인된 공동주택 중 현재 보유한 대장의 필터를 통과한 건물이다.",
'',
f"**기존 행 {c['updated']}건과 원장 {c['added']}건의 신규·분리**를 지도에 반영했다. 기존 도형이 비어 있던 불광동과 상봉동에 한 채씩 추가했다. 송파의 세 동은 앞선 합산 건물 한 개를 제외하고 주동 세 개와 상가 저층 세 구획으로 나눴다. 전체 보이는 건물 행은 7개 늘었다.",
'',
f"이미 일치하거나 선행 보정이 확정된 {c['present']}건은 다시 바꾸지 않았다. {c['held']}건은 보류했다. [상세 대조](refine-links.json)에 수치지도·GIS·OSM·기존 모델의 교차 면적과 후보별 신뢰 근거가 있다. 용도와 높이 등의 변경 수는 서로 중복된다.",
'','## 판정별 건수','',*heading(['초기 상태','고유번호',*labels.values()])]
for k in initial:doc.append(table([initial[k],*sumrow([q for q in rows if q['category']==k])]))
doc += [table(['전체',*sumrow(rows)]),'',
 f"기존 행의 실제 변경은 대장 높이 {changed['height']}건, 지상층 {changed['floors']}건, 사용승인 연도 {changed['year']}건, 용도 {changed['kind']}건, 동번호 {changed['label']}건, 옛 이름 {changed['name']}건이다. 이전에 높이·층 오류로 분류했던 268건 가운데 {stats['byCategory']['attributeMismatch']['updated']}건에서 적어도 한 속성을 바로잡았다. 일부는 연도만 확인됐다.",
 '',
 '## 위치, 용도와 높이 판정','',
 f"1. [원 조사](../reconcile-city.json)의 법정동과 고유번호로 다시 연결한 [대장 401건](refine-titles.json), [수치지도](refine-ngii.json), [DBF 주소 필드](refine-dbf.json), [지번 GIS](refine-vw.json), [OSM 개별 도형](refine-osm.json)을 사용했다. 642개 입력 파일의 SHA-256과 소스 타일 {old['count']}개의 원본 해시를 검증했다. [현재 디코더](refine-live.json)에서 기존 보정 후 {old['rows']:,}행을 읽고 대상 좌표 부근 {old['subset']:,}행을 조사했다. 저층 및 원래 주택 외 용도로 분류된 건물도 포함했다.",
 '2. 법정동·도로명 건물번호·단지명·동번호·대장 용도·세대수·시기·건축면적을 교차했다. 별칭을 허용한 단지는 코드에 명시했다. 수치지도는 현재 모델과 교집합이 양쪽 면적의 각 97.8% 이상이고 중심 차가 0.53m 이내인 행에 한했다. 같은 이름의 본동이 여럿이면 한 대장으로 둘 이상을 상향하지 않았다. OSM의 복수 외곽 관계는 연결된 모든 조각을 합쳐 면적을 계산했다.',
 '3. 대장의 지상층과 높이는 각 주동에서 확인한 값만 사용했다. 층수 차이가 있을 때 개별 OSM 층 또는 동일 단지의 고유한 동번호·주소와 독립 외곽을 추가 확인했다. 대장 높이가 0이거나 층당 2.35~4.35m 범위를 벗어나면 기존 높이를 유지했다. 단지의 다른 동, 상가·주차장 면적, 옥탑에서 추정 높이를 가져오지 않았다. 복합용도 건물은 하부 시설의 상세 범위를 이 단계에서 확정하지 않았다.',
 '4. 이수푸르지오더프레티움 108·109·201·202동에는 대장과 DBF의 법정동 코드가 다르게 남아 있다. 같은 사용승인·지번을 공유하는 다른 다섯 동의 DBF 도로코드 4157154와 39번지, OSM w888809615 경계와 개별 동의 번호·층수, 수치지도 동번호가 일치해서 이 단지에만 예외를 적용했다.',
 '5. 신월동 스위트드림아파트는 구 지번 103-23에 남은 1992년 교회와 2011년 어린이집 GIS가 현재 대장에는 없다. 새 지번 1074, 곰달래로11길 56과 B0010000000R8JDJQ의 외곽·층수·이름에 대응해 원래 지붕은 유지하고 48세대 7층·23.6m로 수정했다. 혼합용도 대장의 1층 점포 구획과 외장 색상은 별도 미확인이다.',
 '',
 '## 원본 OSM 세대수 교차 검증','',
 '일반 OSM 추출물에는 세대수 항목이 없어 [1차 판정](refine-first.json) 401건을 원본 156개 파일의 `building:flats`와 다시 대조했다. 이 파일들의 SHA-256도 별도 검증했다. [세대수 대조 원장](refine-flats.json)은 1차 상태와 현지 조사 후보 수치지도·GIS·OSM 중첩, 반경 60m 안의 인접 건물 정보를 보존한다. OSM의 세대수와 높이는 대장을 다시 입력한 결과일 수 있으므로 독립 측량값으로 간주하지 않았다.',
 '첫 보류 94건 가운데 59건에는 중첩 도형의 세대수가 있고 52건은 그중 하나 이상이 대장과 같다. 중첩되지 않은 60m 이내의 동을 포함하면 53건이다. 원본에 세대수가 있는 42,954개 객체 중 54개는 위치를 복원할 수 없어 식별자 대조만 했다. 법정동·층수·이름·연도·도로명이나 대응 필지·수치도형을 결합한 재검토에서 5건은 기존 행 정정, 1건은 누락동 추가, 1건은 이미 일치로 바뀌었다. 강동리버스트 701·702동은 동명과 세대수가 서로 엇갈려 보류했다. 마곡과 공덕처럼 저층부나 공용 기단까지 들어간 수치도형은 상부 지붕의 세대수가 맞아도 전체 높이를 올리지 않았다.',
 '- 서초동 더 프레임 서초 A·B동의 1999년 사옥 기록은 현행 1467-10에 없다. 원본 41·45세대, 2023년, 각 15층 51m, 수치지도 별칭과 도로명에 대응한 대장 50.8m를 적용했다. 옆 주차장과 저층 시설로 주거동 값을 넘기지 않았다.',
 '- 신림동 스카이아파트는 옛 406-6 시설의 대장 소멸, 신림로 185의 1744번지 공동주택과 OSM 43세대·12층이 일치한다. 수치지도의 부번 1은 도로명 대장과 다르다. 신림로 185-1의 현행 건물이 없고 수치지도와 OSM 도형이 양방향 82% 이상 포개진다.',
 '- DMC센트럴자이 401동은 대장 건축면적 160.6㎡가 수치도형 1,839㎡와 다르지만 132세대·23층·2023년·76m와 동명이 대응하여 외곽을 유지하고 대장 높이 75.6m를 적용했다. 디에이치자이 개포 806동은 OSM 주소 영동대로 22와 306세대·26층·85m, 수치지도 동명과 위치, 대장 85.1m가 대응한다. 32층 추정값을 교체하고 805·807동은 그 자리에 보존했다. 모아아파트 102동은 20세대와 지번 GIS, 14층·45m로 이미 일치한다.',
 '',
 '## 새 행과 지상 이음새','',
 '- **상봉동 128-34** 스마트트라움은 원래 후보에서 30.06m 떨어진 OSM w1477874108의 127세대가 검색됐다. 수치지도 B0010000000RNZLAK의 주명칭은 비어 있고 별칭이 스마트트라움이다. 망우로 236·16층·2022년과 대장 880.76㎡를 확인했다. 망우로36길 23의 동명 15세대 13층 건물은 유지했다. 항공 6817·6818_5954와 대조했으며 OSM 외곽 391.94㎡보다 수치지도 833.39㎡가 대장과 가까워 이를 채택했다. 지상 높이는 OSM 61m와 차이가 있는 대장 50.8m를 반영했다. 복합시설 안쪽의 레벨 차는 미확정이다.',
 '- 원형 모서리에서 기존 #2661·2663과 만난 2.098·0.491㎡를 피하고 5cm 격자에 맞춘 면적은 830.72㎡이다. 기존 #1348과 최단 0.0198m, 차도 5.1586m, 보도 4.804m로 중복 면적은 없다. 89개 꼭짓점의 외곽을 3D 로더에서도 확인했다.',
 '- **불광동 281-89** 디앤제이하우징은 건축물대장 10131100319715의 2022-05-23 사용승인 12층 35.8m, 건축면적 137.62㎡, 22세대다. 지번 GIS 2022193783564565187900000000의 명칭·지번·승인일·층·높이와 속성 면적 137.6㎡를 확인했다. OSM w1466120834는 12층·36m·2022년이며 이 외곽 142.39㎡ 중 133.91㎡가 GIS와 겹친다. 별도 현행 건물이 없고, 항공 6715_5969의 방향과 대응해 개별 OSM 도형을 5cm 격자로 사용했다. 인접 건물 최소 이격 0.0504m, 기존 차도 2.1987m다. 실내와 주상복합의 상가·업무 구획은 미확정이다.',
 '- **송파시그니처롯데캐슬 115~117동**의 B0010000000RS2816은 세 동의 이름을 함께 가진 단일 도형이었다. 기존 2_0 #1473의 3,291.484㎡·18층·54.8m를 공통으로 적용한 모습을 대장과 항공 6865·6866_5868·5869에서 재검토했다. r19653157~59는 개별 아파트 두 부분씩, r19654845는 도로변 상업부를 나타낸다. OSM과 수치지도의 층수는 대장보다 한 층 높다. 대장 지상 17층과 동별 높이를 쓰고 상가동은 별도 대장 1000000000000001011650의 1층 5.6m를 사용했다.',
 '- 세 주동의 대장 건축면적은 882.88·906.44·890.28㎡, 상가동은 607.97㎡로 합계 3,287.57㎡다. 주동의 측면 꺾임과 도로 정면을 맞춰 기존의 긴 외곽을 5개 공유선으로 분리했다. 각 상가 구획의 위치와 접합선은 가린 저층부의 추정이다. 분할 전후 외곽의 대칭차는 1.039㎡이며 이전부터 있던 3_0 #2307과의 0.129㎡ 접촉은 상가 측 모서리에서 해소했다. 다섯 접합선은 12.25~15.43m를 공유하고 합집합에 구멍이 없다. 송파의 인접 도로·보도·고가 상판 및 현재 건물과 중복 면적은 0㎡다. OSM과의 중심 이동은 1.07~5.16m다.',
 '',*heading(['주소·동','행','면적 ㎡','층','높이 m','청크','도형 중심 x,z'])]
for a in extras['additions']:
    doc.append(table([a['site']+' '+(str(a['dong'])+'동' if a['dong']else ''),a['key']+' #'+str(a['index']),a['area'],a['floors'],a['height'],a['chunk'],a['center']]))
doc += ['','## 시점과 정확도 한계','',
 f"401건의 수치·지도 대조에 국토지리정보원 수치지도와 기존 13단계 항공을 같은 좌표로 투영했다. 후보별 중심 항공 타일 {len(set(q['evidence']['air']['file']for q in rows))}개의 존재를 확인했다. [항공 비교표](refine-review.html)는 원건물·실행 도형·수치지도·OSM·GIS를 선택해 볼 수 있다. 이 중 주요 변동 구역의 영상은 육안으로 대조했다. 전 필지의 외장을 직접 판독하거나 항공사진으로 높이를 측량했다는 의미는 아니다.",
 '기존 지상 거리뷰 147개 중 각 후보에 가장 가까운 위치와 방위를 계산했다. 기준 좌표와 100m 이내인 경우는 5건이다. 82번 329·060°에서 공덕 SK 리더스뷰 101·201동의 저층 점포와 수목이 보이나 위층 외곽과 도로명·공동 기단이 구분되지 않아 보류했다. 96번 000·329°의 마곡 엠밸리 909·910동은 16층의 주거면을 확인했지만, 상업시설 외곽을 포함한 910동의 전체 높이는 변경하지 않았다. 99번 239·284°의 반포르엘2차 202동은 전면의 다른 주동과 수목이 일부 가려 대장과 OSM·수치지도 대응을 우선했다.',
 '기존 항공의 정확한 촬영일이 확인되지 않고 건물 시차, 임시 건설물, 가림이 있어 지붕 겹침과 보행면의 절대 일치를 보장하지 않는다. 사진과 지도 이미지는 비교표에만 링크했다. 얼굴·창호·지물 사진을 실행 자산에 복제하지 않았다.',
 '','## 실시간 모델 검증','',
 f"[독립 검사](refine-isolated.json)와 [후속 교정 포함 검사](refine-runtime.json)를 각각 실행했다. 후속 교정 포함 {runtime['tiles']}개 타일의 {runtime['tileRows']:,}행과 {runtime['chunks']}개 청크를 읽었다. 반영된 {runtime['verifiedRows']}개 물리 행은 각각 한 번만 나타났고 구형 합산 행은 표시되지 않았다. 기존 원자료·선행 정정 행 {runtime['checkedPriorRows']:,}개의 대조 결과는 동일했다. 현행 승인 높이와의 최대 차는 {runtime['maxHeightError']:.3g}m, 신규 지붕 삼각분할의 최대 면적 오차는 {runtime['largestRoofError']:.3g}㎡였다. 이는 자료 재현의 수치 오차이며 현장 측량 정확도가 아니다.",
 f"원본 해시, 기존 속성과 전체 고리의 모든 꼭짓점을 확인한다. 마지막 정점 한 개가 달라진 모의 입력 {runtime['changedSignatureTests']}건, 서로 다른 원본 해시, 두 번 호출, 송파 2_0과 3_0 중 한 타일 해시만 달라진 경우도 검사했다. 다른 원장 대조의 변경 행 {runtime['foreign']}개와 교집합이 없다. 실행 검사는 도형·디코더 검사이며 별도 브라우저 검수와 구분한다.",
 '','## 자치구별 기록','',*heading(['자치구','원장',*labels.values()])]
for gu,seq in sorted(groups.items()):doc.append(table([gu,*sumrow(seq)]))
doc += ['','## 원장별 판정','',
 '수치는 변경 전후의 실제 디코더 값이다. 대장이 비었거나 보류된 행은 기존 값을 표시한다. 미확정 위치는 기준 자료의 비교 후보이며 확정된 주소가 아니다. [기계 판독 자료](refine-decisions.json)에서 전체 대장 근거와 대응한 행들을 확인할 수 있다.',
 '',*heading(['대장번호','단지·동','초기 항목','처리','타일·행','층','높이 m','사용승인년','사유·한계'])]
for r in rows:
    doc.append(table([f"[{r['pk']}](refine-review.html#{r['pk']})",rowtitle(r),initial[r['category']],labels[r['action']],str(r['key'])+' #'+str(r['index']) if r['key']else '—',delta(r,'floors'),delta(r,'height'),delta(r,'year'),' · '.join([r['reason'],*r['limits']])]))
doc += ['','## 재현','','저장소 루트의 Windows PowerShell 5.1에서 다음을 실행한다. 시 전체 입력을 읽는 단계는 배치 잠금을 사용한다. 원본 타일과 배포본은 수정하지 않는다. 정적 데이터는 검사용으로 다시 생성해 일치 여부만 확인한다.','',chr(96)*3+'powershell',
"$env:PYTHONUTF8 = '1'","$env:PYTHONPATH = Join-Path (Get-Location) 'data/seoul/tier4-work/lib'","$env:RENDER_LANE = 'batch'",
'node scripts/render/render-lock.mjs run -- node scripts/seoul/residence/refine-live.mjs',
'node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/refine-scan.py --all',
'node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/refine-link.py',
'python scripts/seoul/residence/refine-footprints.py','python scripts/seoul/residence/refine-decide.py --initial',
'node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/refine-flats.py',
'python scripts/seoul/residence/refine-decide.py','python scripts/seoul/residence/refine-emit.py --check',
'node --max-old-space-size=448 scripts/seoul/residence/refine-check.mjs --isolated',
'node --max-old-space-size=448 scripts/seoul/residence/refine-check.mjs',
'node scripts/render/render-lock.mjs run -- python scripts/seoul/residence/refine-report.py --validate',chr(96)*3]
write('review.md','\n'.join(doc)+'\n')
print(len(rows),'keys',len(vis),'views',len(doc),'lines')
