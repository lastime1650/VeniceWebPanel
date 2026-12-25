"""Admit ancillary-use changes only when independent spatial evidence confirms the facility."""
from pathlib import Path
from collections import Counter,defaultdict
import re,runpy,json,hashlib,sys,struct
m=runpy.run_path(str(Path(__file__).with_name('approach-annex-scan.py')))
norm=m['norm'];nameMatch=m['nameMatch'];out=m['out']
def read(f):return json.loads(Path(f).read_text('utf8'))
def source(f):return read(out/(f+'.json'))
def write(f,v):Path(f).write_text(json.dumps(v,ensure_ascii=False,separators=(',',':')),'utf8')
D=source('approach-annex-source')
rows=D['rows']
skip=set()
for q in [source(f)for f in ['expansion-corrections','reconcile-buildings','reconcile-imun','approach-clear']]+[read('refs/street-review/'+f+'.json')for f in ('bld-retired','bld-estates')]:
 for what in ['removed','updated','attributes']:
  for r in q.get(what,[]):
   if isinstance(r,dict)and 'key'in r and 'index'in r:skip.add((r['key'],r['index']))
 for key,d in q.get('tiles',{}).items():
  if isinstance(d,dict):skip.update((key,i)for i in d.get('hide',[]))
skip.update((r['key'],r['index'])for r in source('approach-retail-runtime')['records'])
skip.update((how['key'],r['index'])for how in [source('approach-bailey')]for r in how['changes'])
regions={r['legalDong']:[r['site'],r['way'],len(r['changes'])]for r in source('approach-lowrise').values()}
# Type IDs and facade classes match rapidBuildings.ts and scripts/seoul/rapid/tile.py
roles={'경비실':(36,0),'관리소':(36,0),'공동시설':(14,6),'복지시설':(13,6),'보육시설':(21,6),'상가':(4,3)}
def classify(an,nm):
 a=an.replace(' ','').strip('·,')
 for val in [nm.replace(' ',''),nm.replace(' ','').replace('아파트','')]:
  if len(val)>2 and a.startswith(val):a=a[len(val):];break
 if not a or re.search('주거|주택|배관|주차장|기계실|출입구|정류장|컨테이너|초등학교|현관|단독|주동|주상복합',a):return
 classes=[]
 for w in re.split('[,·/및]',a):
  if re.fullmatch(r'(?:제?[0-9가나다]{1,2})?(?:경비실|경비초소)(?:제?[0-9가나다]{1,2})?',w):classes.append('경비실')
  elif re.fullmatch(r'관리(?:사무실|사무소|실)',w):classes.append('관리소')
  elif re.fullmatch(r'주민공동(?:이용)?시설|커뮤니티센터|작은도서관|도서관',w):classes.append('공동시설')
  elif re.fullmatch(r'경로당|복지센터|노인정|노인회|노인회관|복지관|사회복지관',w):classes.append('복지시설')
  elif re.fullmatch(r'[가-힣A-Za-z0-9]{0,15}(?:어린이집|유치원|보육시설)',w):classes.append('보육시설')
  elif re.fullmatch(r'(?:제?[가나다0-9]{1,3})?(?:상가|근린생활시설)(?:동|제?[가나다0-9]{1,3}동)?',w):classes.append('상가')
  else:return
 if len(set(classes))==1:return classes[0]
 if all(c in ('공동시설','복지시설','관리소','보육시설')for c in classes):return '복지시설'if'복지시설'in classes else'공동시설'
def titleRows(r,role):
 n=r['ng']
 q=[]
 for t in D['titles'].get(n['bj'],[]):
  if not nameMatch(t['bldNm'],n['nm'])or t['grndFlrCnt']!=n['fl']or t['hhldCnt']:continue
  if not t['archArea']or abs(t['archArea']/r['area']-1)>.12:continue
  if not re.fullmatch('[12][0-9]{7}',t['useAprDay']or''):continue
  if not 1950<=int(t['useAprDay'][:4])<=2026:continue
  term=(t['dongNm']or'').strip()
  if not term or re.search('개소|[0-9]동[~,-]|아파트|다목적|지하',term):continue
  matched=classify(term,n['nm'])==role
  numbered=bool(re.fullmatch(r'[0-9]{1,4}동',term)and classify(t['etcPurps']or'',n['nm'])==role and
   any(v['pnu']==t['pnu']and v['dong']==term and min(v['cover'],v['back'])>.9 for v in r['vw']))
  if not matched and not numbered:continue
  if t['mainPurpsCdNm']not in ['공동주택','노유자시설','교육연구시설','제1종근린생활시설','제2종근린생활시설','근린생활시설','부대시설','판매시설','업무시설']:continue
  if role=='상가'and '근린'not in str(t['mainPurpsCdNm'])and '판매시설'!=t['mainPurpsCdNm']:continue
  if not t['mainAtchGbCd']=='1'and '공동주택'==t['mainPurpsCdNm']and '아파트'in str(t['etcPurps']):continue
  q.append(t)
 return q
def match(r,d):
 n=r['ng'];role=classify(n['an'],n['nm']);d['role']=role
 if not role:return '기능 혼합·일반명만 있거나 대상 외'
 if len(r['s'])!=1:return '고유 원본 행 없음'
 s=r['s'][0];key=s['key'];j=s['index'];d.update(key=key,index=j)
 if (key,j)in skip:return '기존 보정 우선'
 if min(s['cover'],s['back'])<.98:return '지형도 상호 일치 98% 미만'
 if s['floors']!=n['fl']:return '원본 층수와 상이'
 if s['dm']<23*n['fl']or s['dm']>59*n['fl']or s['dm']>238:return '층당 높이 또는 지상 범위 불명'
 if s['kind']not in (0,1,2,3,4,5,6,7,13,14,21,36):return '다른 용도 존중'
 if role=='경비실'and(n['fl']!=1 or r['area']>90):return '경비실 단독 규모 불확실'
 if role!='경비실'and r['area']<17:return '소형 시설 성격 미확인'
 if not nameMatch(s['name'],n['nm']):return '원본 명칭 직접 대응 없음'
 target=roles[role][0]
 if target==s['kind']:return '용도 일치'
 # Changing an unnamed low service shed from GENERIC to SERVICE would
 # render the same material and windows. Keep these rows intact.
 if target==36 and s['kind']==0 and not titleRows(r,role):return '관리·경비 외곽은 이미 일반형'
 if s['kind']==1 and n['fl']>=4:return '고층 주동·혼합동 보호'
 hits=[g for g in r['district']if g['cover']>=.96 and nameMatch(n['nm'],g['name'])]
 site=regions.get(n['bj'])
 sameSite=site and site[2]>=2 and nameMatch(n['nm'],site[0])and any(t['id']=='w'+str(site[1])for t in hits)
 towers=len([u for u in r['nearest']if u[1]<=230])
 t=titleRows(r,role)
 # A GIS parcel whose current register and footprint directly identify an
 # apartment accessory can corroborate a missing OSM estate polygon.
 parcel=next((v for v in r['vw'] if v['current'] and v['cover']>=.95 and v['back']>=.90 and
   v['fl']==n['fl'] and v['use']in ('공동주택','교육연구시설','노유자시설') and nameMatch(n['nm'],v['nm']) and
   v['pnu'].startswith(n['bj']) and not re.search('상가|판매|주차|근린|유통|상업|유치원|어린이집',v.get('dong')or'')),None)
 if not hits and not((len(t)==1 or parcel) and towers>=2):return 'OSM 동일 명칭 부지·현행 GIS·개별 대장 교차 부족'
 if not sameSite and not towers and not(len(t)==1 and hits):return '인접 동일명 아파트 주동·대장 없음'
 if hits and any(a['cover']>.84 and not nameMatch(n['nm'],a['name'])for a in r['district']):return '다른 단지 경계와 중첩'
 if any(q['cover']>.55 and q['tag']['building']in('apartments','residential','house','church','office','school','commercial','retail')and not(role=='상가'and q['tag']['building']in('commercial','retail'))for q in r['osm']):return 'OSM 별도 건물용도 불일치'
 for v in r['vw']:
  if not v['current']or v['cover']<.67:continue
  if v['use']=='단독주택'or v['use']=='공동주택'and v['fl']and v['fl']!=n['fl']:return '현존 필지 지상층·용도 혼재'
  if v['use']in('판매시설','제1종근린생활시설','제2종근린생활시설')and role!='상가'and classify(v.get('dong')or'',n['nm'])!=role:return '상업·관리·복지 기능 혼합 가능'
  tag=v.get('dong')or''
  if re.search('판매|상가|근린|상업',tag)and role!='상가':return '현행 GIS 상가 유지'
  if re.search('경비실|관리실|관리동',tag)and role in ('보육시설','상가'):return '현행 GIS 경비·관리 유지'
 if role=='상가'and s['kind']in(7,13):return '상가·교육복지 성격이 혼재'
 d.update(estate=hits[0]['id']if hits else None,parcel=parcel['pnu']if parcel else None,identifiedSite=bool(sameSite),adjacentBlocks=towers,
  registerCandidates=[q['pk']for q in t],kind=target,facade=roles[role][1],fromKind=s['kind'],fromName=s['name'],
  name=n['an']if n['nm']in n['an']and not n['an'].startswith(n['nm'])else n['nm']+' '+n['an'].removeprefix(n['nm']).strip(),
  oldYear=s['year'],year=s['year'],oldDm=s['dm'],height=None,floors=n['fl'],coverage=min(s['cover'],s['back']))
 if (key,j)==('-15_1',2082):
  assert n['id']=='B0010000000SIXDTP'and s['year']==1989 and r['vw'][0]['current']==0 and r['vw'][0]['fl']==3
  d['year']=0;d['removedFormerYear']=1989
 if (key,j)==('-5_-8',164):
  assert n['id']=='B0010000000RKKYAF'and s['year']==1968 and r['vw'][0]['current']==0 and r['vw'][0]['cover']<.22 and r['vw'][0]['use']=='단독주택'
  d['year']=0;d['removedFormerYear']=1968
 if len(t)==1:d['_reg']=t[0]
 return '반영'
ledger=[];sets={};used=Counter()
for r in rows:
 n=r['ng'];d=dict(id=n['id'],site=n['nm'],bj=n['bj'],an=n['an'])
 d['decision']=match(r,d)
 ledger.append(d)
 if d.get('role'):used.update(t['pk']for t in titleRows(r,d['role']))
sha={}
for r,d in zip(rows,ledger):
 if d['decision']!='반영':continue
 t=d.pop('_reg',None)
 if t and used[t['pk']]==1:
  d['year']=int(t['useAprDay'][:4]);d['verifiedDate']=t['useAprDay'];d['register']=t['pk']
  if t['heit']and 2.5<=t['heit']/d['floors']<=5.5 and abs(t['heit']*10/d['oldDm']-1)<.33:d['height']=t['heit']
 s=r['s'][0];key=s['key']
 if key not in sha:
  raw=Path('public/seoul-bld/'+key+'.bin').read_bytes()
  sha[key]=hashlib.sha1(raw).hexdigest()[:8],*struct.unpack_from('<iiI',raw,8)
 digest,x,z,total=sha[key];assert digest==s['digest']and 0<=s['index']<total
 table=sets.setdefault(key,dict(digest=digest,rows=[]))
 old=[s['index'],s['kind'],s['floors'],s['dm'],s['year'],s['vertices'],round((s['first'][0]-x)*20),round((s['first'][1]-z)*20),s['fc'],s['name']]
 table['rows'].append(old+[d['name'],d['kind'],d['facade'],d['year'],d['height']or 0])
for key,table in sets.items():
 table['rows'].sort()
 ids=[a[0]for a in table['rows']]
 assert len(ids)==len(set(ids)),key
active=[d for d in ledger if d['decision']=='반영']
stats=dict(survey=len(ledger),decisions=Counter(d['decision']for d in ledger),districts=len(set(d['bj'][:5]for d in active)),
 sites=len(set((d['bj'],d['site'])for d in active)),tiles=len(sets),attachedRoles=Counter(d['role']for d in active),priorKinds=Counter(d['fromKind']for d in active),
 verifiedDates=sum('verifiedDate'in d for d in active),verifiedHeights=sum(bool(d['height'])for d in active),estates=sum(bool(d['estate'])for d in active))
print(stats)
write(out/'approach-annex-decisions.json',dict(stats=stats,ledger=ledger))
lines=["// Generated by scripts/seoul/residence/approach-annex.py. No polygon replacement.",
 "type Facility=[number,number,number,number,number,number,number,number,number,string,string,number,number,number,number];",
 "export const estateFacilities:Record<string,{digest:string;rows:Facility[]}>={"]
for key,t in sorted(sets.items()):
 lines.append('  '+json.dumps(key)+':'+json.dumps(t,ensure_ascii=False,separators=(',',':'))+',')
text='\n'.join(lines+['};',''])
target=Path('src/character/world/seoul/estateExpansionAnnexData.ts')
if '--write'in sys.argv:target.write_text(text,'utf8')
if '--check'in sys.argv:assert target.read_text('utf8')==text
print('changes',len(active),'TS bytes',len(text.encode('utf8')))
