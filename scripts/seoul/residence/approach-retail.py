"""Resolve only verified, residential apartment blocks in the immutable SBLD stock.

Run after approach-retail-scan.py and approach-retail-titles.py. No polygon,
source name or floor count is overwritten. On approval use each block's own
register year, and height only if its above-ground extent is unambiguous.
"""
import json,re,hashlib
from collections import Counter,defaultdict
from pathlib import Path
out=Path('refs/residence')
def read(name):return json.loads((out/name).read_text('utf8'))
def emit(name,data): (out/name).write_text(json.dumps(data,ensure_ascii=False,indent=1),'utf8')
src=read('approach-retail-source.json')
titles=read('approach-retail-titles.json')
corr=read('expansion-corrections.json');base=read('reconcile-buildings.json')
patched={(r['key'],r['index'])for r in corr['updated']+corr['removed']+base['removed']}
for k,v in base['tiles'].items():
 for j in v.get('hide',[]):patched.add((k,j))
def number(s):
 m=re.fullmatch(r'\s*(?:제\s*)?0*([1-9]\d{0,3})\s*동?\s*',s or '')
 return int(m.group(1))if m else None
def norm(s):
 s=re.sub('[^0-9a-z가-힣]','',(s or '').lower()).replace('아파트','').replace('공동주택','').replace('apt','')
 for a,b in [('이편한','e편한'),('아이파크','ipark'),('에스케이','sk'),('skview','sk뷰'),('더샾','더샵'),('레미안','래미안'),('foret','포레')]:s=s.replace(a,b)
 # Only interchangeable order / district prefixes observed in the same legal dong.
 return {'고덕래미안힐스테이트':'래미안힐스테이트고덕','lh서울양원1단지':'lh양원1단지',
   '돈암동해피트리':'돈암해피트리','우장산역동문디이스트':'우장산동문디이스트',
   '백련산힐스테이트4차':'힐스테이트백련산4차'}.get(s,s)
def nameMatches(a,b):
 x,y=map(norm,[a,b])
 return x and y and (x==y or min(len(x),len(y))>=4 and (x.endswith(y)or y.endswith(x)or re.sub(r'[1-9]단지$','',x)==y))
def pure(t):
 # A single title covering both residences and a shop is never transferable.
 return t.get('mainAtchGbCd')=='0'and t['mainPurpsCdNm']=='공동주택'and (t.get('hhldCnt')or 0)>0 and bool(
  re.fullmatch(r'(?:공동주택|공동주택\(아파트\)|아파트(?:\([0-9]+세대\))?)',re.sub(r'\s','','' if not t['etcPurps'] else t['etcPurps'])))
def zone(r):return (r['ngii']or [{}])[0].get('bj')or((r['vw']or [{}])[0].get('pnu')or '')[:10]
def verify(r,p):
 key=r['key'];j=r['index']
 if (key,j)in patched:return '다른 패치에서 처리'
 if r['floors']<6:return '5층 이하 분류 유지'
 if not r['ngii']:return '현행 지형도 아파트 외곽 없음'
 n=r['ngii'][0];p['ngii']=n['id'];p['site']=n.get('nm')or r['name']
 if min(n['cover'],n['back'])<.9:return '지형도 상호 면적 교차 미달'
 if len([s for s in r['ngii'] if s['cover']>.2])>1:return '지형도 외곽 중복'
 if n['fl']!=r['floors']:return '지형도 층수 상이'
 dong=number(n['an']);p['dong']=dong
 if not dong:return '지형도 숫자 동번호 없음'
 if not n['bj']or not n['nm']:return '법정동 코드 또는 단지명 없음'
 if not r['osm']:return 'OSM 건물 외곽 없음'
 o=r['osm'][0];p['osm']=o['id'];tag=o['tags']
 if tag['building']!='apartments' or tag['shop']or tag['office']:return 'OSM 다른 용도 또는 혼합'
 if o['cover']<.65 or o['back']<.3:return 'OSM 면적 교차 미달'
 if any(a['cover']>.20 and a['tags']['building']not in ('yes','apartments') for a in r['osm'][1:]):return 'OSM 비주거 외곽 중복'
 if any(number(tag[k])not in (None,dong) for k in ('name','ref')):return 'OSM 동번호 상이'
 if tag['building:levels'] and str(tag['building:levels'])!=str(r['floors']):return 'OSM 층수 상이'
 docs=titles.get(f"{n['bj']}:{dong}:{r['floors']}",[])
 if not docs:return '해당 법정동의 동·층수 일치 대장 없음'
 v=(r['vw']or [{}])[0];pnu=v.get('pnu')
 def matches(t):
  return nameMatches(n['nm'],t['bldNm']) or (pnu==t['pnu'] and norm(t['bldNm'])and norm(t['bldNm'])==norm(r['name'])and min(v['cover'],v['back'])>.81)
 candidates=[t for t in docs if matches(t)]
 if not candidates:return '대장 단지명 불일치'
 if len(candidates)>1:return '대장 동명 후보 복수'
 t=candidates[0]
 p.update(pk=t['mgmBldrgstPk'],use=t['etcPurps'],permit=t['useAprDay'],pnu=t['pnu'],address=t['platPlc'],
   surveyArea=r['area'],registerArea=t['archArea'],registerHeight=t['heit'],areaRatio=round(r['area']/t['archArea'],3) if t['archArea'] else None)
 if not pure(t):return '혼합·비주거 또는 세대수 미상'
 if not t.get('useAprDay'):return '준공일 미상'
 if t['archArea']:
  if not .84<=p['areaRatio']<=1.16:return '건축면적 차이 16% 초과'
 elif pnu!=t['pnu'] or min(v['cover'],v['back'])<.81 or not tag['building:levels']or str(r['year'])!=str(t['useAprDay'])[:4]:
  return '건축면적 없음, 동일 필지·준공연도·층수 불충분'
 # Some titles have one outline per wing in NGII. Do not equate a small
 # partial shape to an entire building based on a chance overlap.
 if o['back']<.54 and (pnu!=t['pnu']or min(v['cover'],v['back'])<.81 or not tag['building:levels']):return 'OSM 부분 날개 근거 부족'
 if not tag['building:levels']and min(o['cover'],o['back'])<.8:return 'OSM 층수 없음, 교차 부족'
 if v and v.get('use')not in (None,'공동주택') and v['fl']==r['floors'] and v['cover']>.5:return '동일 층의 비주거 용도 중첩'
 if v and pnu and pnu!=t['pnu'] and src['titles'].get(pnu) and v['cover']>.6 and not (v.get('ymd') and str(v['ymd'])[:4]<str(t['useAprDay'])[:4]):return '현행 이웃 필지 경합'
 p['evidence']='same-PNU' if pnu==t['pnu'] else 'survey-name+legal-area+number+levels+area'
 return '주동 교정'
data={};ledger=[];approved=[];seen={}
for r in src['rows']:
 row={k:r[k]for k in ('key','index','name','year','kind','fc','height','floors')}
 row.update(site=(r['ngii']or [{}])[0].get('nm')or r['name']or '단지명 미상',code=zone(r))
 row['decision']=verify(r,row)
 if row['decision']=='주동 교정':
  if row['pk']in seen:row['decision']=seen[row['pk']]['decision']='동일 주동 번호자산 복수 외곽'
  else:seen[row['pk']]=row
 ledger.append(row)
for row,r in zip(ledger,src['rows']):
 if row['decision']!='주동 교정':continue
 approved.append(row)
 tile=data.setdefault(r['key'],dict(digest=r['digest'],rows=[]))
 h=row['registerHeight']or 0
 if not h:reason='대장 높이 0, 기존 층고 추정 유지'
 elif not 2.65<=h/r['floors']<=3.36:reason='지상층당 높이 이례적, 기존 층고 추정 유지'
 else:reason='주동 대장'
 use=h if reason=='주동 대장'else 0
 row.update(chosenYear=int(row['permit'][:4]),chosenHeight=use or r['height'],heightBasis=reason)
 tile['rows'].append([r['index'],r['kind'],r['fc'],r['floors'],round(r['height']*10),row['site'],row['dong'],r['year'],row['chosenYear'],use])
for key,p in data.items():
 assert hashlib.sha1(Path(f'public/seoul-bld/{key}.bin').read_bytes()).hexdigest()[:8]==p['digest']
assert any(r['key']=='0_-3'and r['index']==183 and r['dong']==3 for r in approved)
assert all(r['height']>0 and r['code'] and r['floors']>=6 for r in approved)
stats=dict(source=src['sources'],tiles=len(data),accepted=len(approved),sites=len(set((r['code'],r['site'])for r in approved)),
 districts=len(set(r['code'][:5]for r in approved)),held=len(ledger)-len(approved),reasons=Counter(r['decision']for r in ledger),
 types=Counter(r['kind']for r in approved),previousYearMismatch=sum(str(r['year'])!=str(r['permit'])[:4]for r in approved),
 heightKnown=sum(bool(r['registerHeight'])for r in approved),heightDifferenceOver5m=sum(bool(r['registerHeight'])and abs(r['registerHeight']-r['height'])>5 for r in approved))
stats.update(heightBasis=Counter(r['heightBasis']for r in approved),heightChanged=sum(r['height']!=r['chosenHeight']for r in approved))
emit('approach-retail-decisions.json',dict(totals=stats,ledger=ledger))
template="""// Generated by scripts/seoul/residence/approach-retail.py
type Row=[index:number,kind:number,facade:number,floors:number,decimetres:number,site:string,dong:number,oldYear:number,year:number,registeredMetres:number];
export const apartmentUses:Record<string,{digest:string;rows:Row[]}>="""
runtime=Path('src/character/world/seoul/estateExpansionUseData.ts')
runtime.write_text(template+json.dumps(data,ensure_ascii=False,separators=(',',':'))+';\n','utf8')
print(json.dumps(stats,ensure_ascii=False))
print(Counter(r['site']for r in approved))
