"""Independent Seoul audit, read only. No source geometry or title is modified.
Run with RENDER_LANE=batch, from the project root. See reconcile-review.md.
"""
from pathlib import Path
from collections import Counter,defaultdict
import hashlib,sys,math,re,struct,json
import numpy as np, shapely as sh
sys.dont_write_bytecode=True
base=Path('refs/residence')
source=Path('data/seoul/rapid')
def read(p):return json.loads(Path(p).read_text('utf8'))
def dump(p,data):Path(p).write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),'utf8')
def shape(coords):
 p=sh.Polygon(np.asarray(coords).reshape(-1,2))
 return p if p.is_valid else p.buffer(0)
def norm(s):
 return re.sub(r'아파트|[\s().·,\[\]-]|주상복합|공동주택|공사중','',str(s or '').lower()).replace('view','뷰').replace('에스케이','sk').replace('이편한세상','e편한세상')
def num(s):
 m=re.fullmatch(r'(?:제)?0*(\d{1,4})(?:동)?',re.sub(r'\s','',s or ''))
 return int(m[1]) if m else None
def strNum(s):
 s=re.sub(r'[\s]','',s or '')
 return (str(num(s)) if num(s) else s.rstrip('동')) or None
def nd(root):
 for file in sorted(Path(root).glob('*.ndjson')):
  with file.open('rb') as src:
   for line in src:yield file.stem,line
def xy(q):return [round(x,3)for x in q.centroid.coords[0]]
def overlap(p,q):
 a=p.intersection(q).area
 return [round(a/p.area,4),round(a/q.area,4)] if a>.005 else [0.,0.]
def shapeInfo(p,q):return dict(xy=xy(p),reverse=xy(q),distance=round(p.centroid.distance(q.centroid),2),overlap=overlap(p,q))
def unique(seq):return list(dict.fromkeys(seq))
direct=read(base/'expansion-decisions.json')
codes=direct['districts']
titleMap={};parcelIndex=defaultdict(list);numberIndex=defaultdict(list);nameIndex=defaultdict(list)
stats={k:Counter()for k in codes}
def add(t,key):stats[t['bj'][:5]][key]+=1
for bj,line in nd('refs/rapid/register'):
 if bj[:5]not in codes or '공동주택'.encode()not in line:continue
 r=json.loads(line)
 if r['mainPurpsCdNm']!='공동주택'or r['mainAtchGbCd']!='0':continue
 date=r['useAprDay']
 if not '20200101'<=(date or '')<='20261214' or r['grndFlrCnt']<3:continue
 stats[bj[:5]]['allRecentResidences']+=1
 if '아파트' not in (r['etcPurps']or'') and '아파트' not in (r['bldNm']or''):continue
 pk=str(r['mgmBldrgstPk'])
 site=(r['bldNm']or'').strip()
 block=strNum(r.get('dongNm'))
 parcel=bj+('2'if r['platGbCd']=='1'else '1')+r['bun']+r['ji'] if r['bun']!='0000' else None
 t=titleMap[pk]=dict(bj=bj,pk=pk,site=site,building=(r['dongNm']or'').strip(),number=block,approved=date,
   area=(r['archArea']or 0),height=(r['heit']or 0),floors=r['grndFlrCnt'],parcel=parcel)
 add(t,'apartments')
 if parcel:parcelIndex[parcel].append(pk)
 if block:numberIndex[bj,block].append(pk)
 if norm(site):nameIndex[bj,norm(site)].append(pk)
print('register',len(titleMap),flush=True)
# The independent named OSM scan links a separate residential outline to a unique legal record where possible.
ind=read(base/'expansion-independent.json')['records']
osmById={a['osm']:a for a in ind}
osm=defaultdict(list)
for a in ind:
 if len(a['matches'])!=1:continue
 m=a['matches'][0]
 if m['title'] not in titleMap:continue
 osm[m['title']].append(dict(osm=a['osm'],site=a['site'],levels=a['levels'],center=a['center'],construction=a['hasConstructionOutline']))
# GIS building integration by exact PNU and local measured outline. Use unambiguous name/number/date
# only. Do not turn a similarity of areas alone into a location.
gis=defaultdict(list);gisById={}
query=re.compile(rb'"pnu"\s*:\s*"(\d{19})"')
for key,line in nd(source/'vw'):
 m=query.search(line)
 if not m:continue
 parcel=m[1].decode()
 cand=parcelIndex.get(parcel,[])
 if not cand:continue
 r=json.loads(line)
 if not r.get('r') or (r.get('fl')or 0)<2:continue
 day=str(r.get('ymd')or'').replace('-','')[:8]
 n=strNum(r.get('dong'))
 matches=[]
 for pk in cand:
  t=titleMap[pk]
  if n and t['number'] and n!=t['number']:continue
  if day!=t['approved']and not(n and n==t['number']):continue
  if (not n or n!=t['number'])and (r.get('fl')!=t['floors'] or abs((r.get('ba')or 0)-t['area'])>.8):continue
  matches.append(pk)
 if len(matches)!=1:continue
 p=shape(r['r'][0])
 if p.area<50:continue
 gi=r['id']
 gisById[gi]=p
 gis[matches[0]].append(dict(id=gi,key=key,pnu=parcel,xy=xy(p),date=day,site=r.get('nm'),block=n,
  height=r.get('h'),floors=r.get('fl'),area=r.get('ba'),survey=r.get('u')))
print('gis',len(gis),flush=True)
geom=defaultdict(list);ngById={}
for tile,line in nd(source/'ngii'):
 if not (b'BDK003'in line or b'BDK007'in line or '아파트'.encode()in line or '동"'.encode()in line):continue
 r=json.loads(line)
 bj=r.get('bj')
 block=strNum(r.get('an'))
 name=norm(r.get('nm'))
 matches=numberIndex.get((bj,block),[]) if block else nameIndex.get((bj,name),[])
 if not matches:continue
 strong=[];weak=[]
 for pk in matches:
  t=titleMap[pk]
  if block and t['number']!=block:continue
  full=bool(name and name==norm(t['site']))
  official=any(g['survey']==r['id']for g in gis.get(pk,[]))
  if official or full:strong.append((pk,official,full))
  elif block and (gis.get(pk) or osm.get(pk)):weak.append((pk,False,False))
 if not strong and not weak:continue
 p=shape(r['r'][0])
 if p.area<50:continue
 scores=[]
 for pk,official,full in strong+weak:
  t=titleMap[pk]
  gd=min((gisById[g['id']].centroid.distance(p.centroid)for g in gis[pk]),default=None)
  od=min((sh.Point(g['center']).distance(p.centroid)for g in osm[pk]),default=None)
  tied=gd!=None and gd<=12 or od!=None and od<=12
  if not(tied or official or full):continue
  if not block and not tied and not official and len(matches)!=1:continue
  score=int(tied)*4+int(official)*2+int(full)
  scores.append((score,pk,official,full,gd,od))
 if not scores:continue
 high=max(a[0] for a in scores)
 best=[a for a in scores if a[0]==high]
 if len(best)!=1:continue
 _,pk,official,full,gd,od=best[0]
 ngById[r['id']]=p
 geom[pk].append(dict(id=r['id'],key=tile,code=r.get('k'),xy=xy(p),area=round(p.area,2),site=r.get('nm'),block=block,
  levels=r.get('fl'),sameName=full,sameSurvey=official,gisDistance=round(gd,2)if gd!=None else None,osmDistance=round(od,2)if od!=None else None))
print('ngii',len(geom),flush=True)

# Compare to effective rows. Corrections use stable identities in the raw 1 km tile.
hidden=set();adjusted={};knownTitles=defaultdict(list);patched={}
for path in ['refs/street-review/bld-corrections.json','refs/street-review/bld-estates.json','refs/street-review/bld-retired.json',
    base/'reconcile-buildings.json',base/'expansion-corrections.json',base/'reconcile-imun.json']:
 data=read(path)
 hidden.update((r['key'],r['index'])for r in data.get('removed',[]))
 for r in data.get('buildings',[])+data.get('updated',[]):
  if not r.get('pts'):continue
  key,idx=r['key'],r['index']
  patched[key,idx]=(shape(r['pts']),dict(tile=key,index=idx,site=r.get('site','메이플자이'),year=str(r.get('date')or r.get('approval')or r.get('year')or'')[:4],
    floors=r.get('floors'),height=r.get('height'),corrected=True))
  if r.get('registerId'):knownTitles[str(r['registerId'])].append((key,idx))
raw=list(patched.values())
for tile in read('public/seoul-bld/index.json')['tiles']:
 blob=Path('public/seoul-bld/'+tile+'.bin').read_bytes()
 x,z,n,nr,nv,size=struct.unpack_from('<iiIIII',blob,8)
 r=np.frombuffer(blob,'<u4',n+1,32)
 v=np.frombuffer(blob,'<u4',nr+1,36+n*4)
 co=np.frombuffer(blob,'<i2',2*nv,40+(n+nr)*4).reshape(-1,2)*.05+[x,z]
 b=40+(n+nr+nv)*4
 pad=(n*2+3)&~3
 h,flags,years=[np.frombuffer(blob,'<u2',n,b+j*pad)for j in(0,2,3)]
 small=np.frombuffer(blob,'u1',n*8,b+4*pad).reshape(n,8)
 nm=np.frombuffer(blob,'<i4',n,b+4*pad+n*8)
 names=json.loads(blob[b+4*pad+n*12:b+4*pad+n*12+size])
 for i in np.flatnonzero((small[:,0]==1)|(small[:,2]>=7)|(h>=200)|(years>=2020)):
  j=int(i)
  if (tile,j)in hidden or (tile,j)in patched:continue
  p=shape(co[v[r[j]]:v[r[j]+1]])
  if p.area<48:continue
  raw.append((p,dict(tile=tile,index=j,kind=int(small[j,0]),site=names[nm[j]]if nm[j]>=0 else '',year=str(int(years[j])),
       floors=int(small[j,2]),height=round(h[j]*.1,1),corrected=False)))
print('active index',len(raw),flush=True)
tree=sh.STRtree([p for p,r in raw])
details=[]
for pk,t in titleMap.items():
 ng=geom.get(pk,[]);g=gis.get(pk,[]);o=osm.get(pk,[])
 r=dict(**t,sourceNGII=ng,gis=g,osm=o,existingTitle=knownTitles.get(pk,[]))
 details.append(r)
 if len(ng)==1:p=ngById[ng[0]['id']]
 elif len(g)==1:p=gisById[g[0]['id']]
 elif len(r['existingTitle'])==1:p=patched[r['existingTitle'][0]][0]
 else:p=None
 c='noCoordinate'
 if len(ng)>1 or len(g)>1:c='multipleGeometries'
 elif p is None and len(o):c='osmOnly'
 elif p is not None:
  r.update(location=xy(p),areaDelta=round(p.area/t['area']-1,4)if t['area']else None)
  ngCode=ng[0]['code']if len(ng)==1 else None
  r['ngiiCode']=ngCode
  if len(g)==1 and len(ng)==1:r['position']=shapeInfo(p,gisById[g[0]['id']])
  if len(o)==1:r['osmDelta']=round(sh.Point(o[0]['center']).distance(p.centroid),2)
  current=[]
  for i in tree.query(p):
   q,d=raw[i]
   ov=overlap(p,q)
   if min(ov)<.12:continue
   current.append(dict(**d,ratio=ov,distance=round(p.centroid.distance(q.centroid),2)))
  current.sort(key=lambda m:-min(m['ratio']))
  r['live']=current[:4]
  lead=current[0]if current else None
  if lead:
   r.update(heightError=round(lead['height']-t['height'],2)if t['height']else None,
      floorError=lead['floors']-t['floors'],yearError=int(lead['year'])-int(t['approved'][:4])if lead['year']and lead['year']!='0'else None)
  conflict=bool('position' in r and (r['position']['distance']>12 or min(r['position']['overlap'])<.45) or r.get('osmDelta',0)>18)
  if conflict:c='sourcePositionConflict'
  elif r['existingTitle']or lead and lead['corrected']:c='priorCorrection'
  elif ngCode=='BDK007':c='constructionOutline'
  elif not lead or min(lead['ratio'])<.46:c='noMatchingTower'
  elif t['height']<=0 or t['area']<=0:c='noHeightOrArea'
  elif any(gm['date']!=t['approved']and gm['date']for gm in g):c='approvalConflict'
  elif abs(r['heightError'])>1.5 or r['floorError']:c='attributeMismatch'
  elif r['yearError'] not in (None,0):c='yearOnly'
  else:c='present'
  r['strongAgreement']=bool(len(ng)==1 and r.get('areaDelta') is not None and abs(r['areaDelta'])<.25 and not conflict and
      (ng[0]['sameName']and ng[0]['block']==t['number']or len(g)==1 and min(r['position']['overlap'])>.65 or r.get('osmDelta',99)<=12) and
      (ng[0]['levels']==t['floors']or len(g)==1 and g[0]['date']==t['approved']and g[0]['floors']==t['floors']))
 r['status']=c
 add(t,c)
 if len(g)==1:add(t,'gisUnique')
 if len(ng)==1:
  add(t,'ngiiUnique')
  if ng[0]['code']!='BDK007':add(t,'outsideBDK007')
 if c in ('noMatchingTower','attributeMismatch','yearOnly')and r.get('strongAgreement'):add(t,'review')
 if len(o):add(t,'osmLinked')
districts={}
for code,v in codes.items():
 sub=[r for r in details if r['bj'][:5]==code]
 assert len(sub)==stats[code]['apartments']
 districts[code]=dict(name=v['gu'],earlier=v,register=stats[code],frequentSites=Counter(r['site']for r in sub if r['site']).most_common(8),
   reviewSites=Counter(r['site']for r in sub if r['status']in('noMatchingTower','attributeMismatch','yearOnly')and r.get('strongAgreement')).most_common(30))
counts=sum(stats.values(),Counter())
assert len(codes)==25
print('register stats',len(details),counts,flush=True)
report=dict(criteria='2020-01-01 through 2026-12-14 in the available registry. Main blocks with condominium use, apartment designation and >=3 floors. Missing source matches do not prove an absent building.',districts=districts,counts=counts,records=details)
dump(base/'reconcile-city.json',report)
