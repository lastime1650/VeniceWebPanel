"""Source-by-source decisions. Count raw survey rows separately from building rows."""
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

base=Path('refs/residence')
D=read(base/'expansion-corrections.json')
Q=read(base/'expansion-qa.json')
R=read(base/'expansion-runtime.json')
X=read(base/'expansion-eligible.json')
records=D['buildings']+D['updated']
previous=[]
for f in ['refs/residence/reconcile-buildings.json','refs/street-review/bld-estates.json','refs/street-review/bld-corrections.json']:
 for row in read(f)['buildings']:
  previous.append({**row,'site':row.get('site','메이플자이')})
def ids(rows,key):return {x[key]for x in rows if x.get(key)}
prior=ids(previous,'ngiiId')
fixed=ids(records,'ngiiId')
applied=ids(records,'osmId')
titles=ids(records,'registerId')
def project(b):return dict(site=b['site'],dong=b['dong'],key=b['key'],index=b['index'])
first=[]
for r in rows:
 a=[b for b in records if b.get('ngiiId')==r['ngii']]
 b=[b for b in previous if b.get('ngiiId')==r['ngii']]
 first.append(dict(id=r['ngii'],proposed=r['site'],proposedDong=r['dong'],outcome='구역 외 별도 정정'if not a else '표제 오류. 업무시설로 교체'if a[0]['site']!=r['site']else '반영',current=list(map(project,a+b))))
assert len(first)==42 and sum(1 for a in first if a['current'])==42
codes=dict(zip('11110 11140 11170 11200 11215 11230 11260 11290 11305 11320 11350 11380 11410 11440 11470 11500 11530 11545 11560 11590 11620 11650 11680 11710 11740'.split(),'종로 중 용산 성동 광진 동대문 중랑 성북 강북 도봉 노원 은평 서대문 마포 양천 강서 구로 금천 영등포 동작 관악 서초 강남 송파 강동'.split()))
gu={gu:dict(gu=g+'구',indexed=0,osmDongAndTitleCandidate=0,unknownOneFloor=0,add=0,update=0,retired=0,heightEstimate=0)for gu,g in codes.items()}
def inferDistrict(b):
 v=D['sites'].get(b['site'])
 if v:return v['legalDong'][:5]
 if b['site']=='원베일리 스퀘어':return '11650'
 if b.get('kind')=='social':return '11740'
 raise ValueError(b)
for group,key in (('buildings','add'),('updated','update'),('removed','retired')):
 for b in D[group]:
  v=gu[inferDistrict(b)]
  v[key]+=1
  if 'height'in b.get('inferred',[]):v['heightEstimate']+=1
survey=[]
for s in scan:
 v=gu[s['bj'][:5]]
 v['indexed']+=1
 v['osmDongAndTitleCandidate']+=int(bool(s['osmDong']and s['titles']))
 v['unknownOneFloor']+=int(bool(not s['ngDong']and s['fl']==1))
 reason='공사도형이나 동·대장 동시 특정 불가'
 if s['ngii']in fixed:reason='현행 도형 또는 대조자료로 사용'
 elif s['ngii']in prior:reason='기존 구역에서 대조 또는 반영'
 elif any(e['id']in applied for e in s['osm']):reason='다른 채택 OSM 외곽과 교차. 단독 동으로 단정 불가'
 elif s['osmDong']and s['titles']:reason='동·대장 후보 있으나 동일 필지나 동 개체 분리 불충분'
 elif s['ngDong']:reason='NGII 동 표기만으로 단지 확정 불가'
 survey.append(dict(id=s['ngii'],tile=s['tile'],reason=reason))
extra={q['osm']:q['result']for q in X['decisions']}
exclusions={'site':'단지 밖 또는 선행 정정과 중복','compound':'복수 OSM 개체가 하나의 대장에 대응','height':'대장 면적 또는 높이 불명','missing':'현행 지도 또는 발행본 개체 대응 없음','dong':'법정동·동명·용도 일치 미달','name':'현행 NGII 단지명 누락','shape':'발행 외곽과 현행 NGII 일치 미달','area':'대장면적·OSM 중첩 범위 미달','floors':'대장 층수와 NGII·OSM 불일치','eligible':'기존 도형 중첩 또는 개별 층수 차이로 보류','separate':'별도 개별 대조'}
decisions=[]
for x in ind:
 if x['likelyPresent']:continue
 hit=[b for b in records if x['osm']==b.get('osmId')or b.get('registerId') in ids(x['matches'],'title')]
 priorHit=[b for b in previous if x['osm']==b.get('sourceWay')or b.get('registerId') in ids(x['matches'],'title')]
 if hit:reason='대장 또는 OSM 일치 반영'
 elif priorHit:reason='다른 단지 정정에서 반영'
 elif x['site']=='잠실르엘':reason='동별 층수 자료 없음'
 elif x['osm']in extra:reason=exclusions[extra[x['osm']]]
 elif x['matches']:reason='면적 없는 대장, 공사 개체 충돌 또는 선행 정정 대조 필요'
 elif not x['site']:reason='단지 경계명 누락'
 elif not x['dong']:reason='개별 동번호 누락'
 else:reason='단지 경계명·동번호와 대장 동시 일치 없음'
 decisions.append(dict(osm=x['osm'],tile=x['tile'],site=x['site'],dong=x['dong'],center=x['center'],outsideBDK007=not x['hasConstructionOutline'],reason=reason,reference=list(map(project,hit+priorHit))))
stats=dict(guCount=sum(1 for d in gu.values()if d['add']or d['update']),sourceGu=len(gu),
 survey=Counter(a['reason']for a in survey),independent=Counter(a['reason']for a in decisions),outside=Counter(a['reason']for a in decisions if a['outsideBDK007']),
 first=Counter(a['outcome']for a in first),inferred=Counter(n for o in records+D['removed']for n in o.get('inferred',[])),
 kinds=Counter(o.get('kind','apartments')for o in records),fallback=Counter(o['site']for o in records if 'height'in o.get('inferred',[])))
assert R['visibleOnce']==Q['total']==len(records)
assert R['retired']==Q['hidden']==len(D['removed'])
assert all(v['indexed'] for v in gu.values())
assert len(decisions)==820
out=dict(counts=stats,districts=gu,initial=first,survey=survey,independent=decisions)
(base/'expansion-decisions.json').write_text(json.dumps(out,ensure_ascii=False,indent=1),'utf8')
print(json.dumps(stats,ensure_ascii=False))
print('excluded districts',[x['gu']for x in gu.values()if not x['add']and not x['update']])
