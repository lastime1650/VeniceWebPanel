"""Check named residential bodies against the most recent title and the pre-redevelopment GIS.
One already indexed Hwigyeong welfare facility uses its address-specific footprint instead.
"""
import sys,hashlib
sys.dont_write_bytecode=True
sys.path[:0]=['scripts/seoul/street-review','scripts/seoul/infrastructure']
from spatial import near_files,terrain,local
from bld_tiles import generated,items
import json
from pathlib import Path
from collections import Counter,defaultdict
d=json.loads(Path("refs/residence/reconcile-city.json").read_bytes())
R=d['records'];G=d['districts']
def gu(r):return G[r['bj'][:5]]['name']
import sqlite3,re,shapely as sh
def norm(s):
 return re.sub(r'아파트|[\s().·,\[\]-]|주상복합|공동주택|공사중','',str(s or '').lower()).replace('view','뷰').replace('에스케이','sk').replace('이편한세상','e편한세상')
f=Path('refs/residence/garden-cache')
db=sqlite3.connect((f/(json.loads((f/'source.json').read_bytes())['stamp']+'.sqlite')).resolve().as_uri()+'?mode=ro',uri=True)
src=db.execute('select source,title,wkb from f where kind="estate" order by source').fetchall()
db.close()
est=sh.STRtree([sh.from_wkb(r[2])for r in src])
def con(r):
 t=sh.Point(*r['location'])
 return [[src[i][0],src[i][1],round(t.distance(est.geometries[i].boundary),2)]for i in est.query(t,predicate='within')]
def read(s):return json.loads(Path('refs/residence/'+s+'.json').read_bytes())
patch={(r['key'],r['index'])for r in read('approach-annex-runtime')['results']+read('approach-retail-runtime')['records']+read('reconcile-heights')['updated']}
M=[r for r in R if r.get('strongAgreement') and r['status']=='attributeMismatch' and r['live'] and (r['live'][0]['tile'],r['live'][0]['index'])not in patch]

import numpy as np,struct
cache={}
def inspect(r):
 m=r['live'][0]
 key=m['tile'];j=m['index']
 if key not in cache:
  blob=Path('public/seoul-bld/'+key+'.bin').read_bytes()
  x,z,n,nr,nv,size=struct.unpack_from('<iiIIII',blob,8)
  rings=np.frombuffer(blob,'<u4',n+1,32)
  b=40+(n+nr+nv)*4;pad=(n*2+3)&~3
  h,hmin,flags,years=[np.frombuffer(blob,'<u2',n,b+i*pad)for i in range(4)]
  small=np.frombuffer(blob,'u1',n*8,b+4*pad).reshape(n,8)
  cache[key]=[rings,h,hmin,flags,years,small]
 rings,h,hmin,flags,years,small=cache[key]
 f=int(flags[j])
 return dict(nrings=int(rings[j+1]-rings[j]),minHeight=int(hmin[j]),flags=f,added=int(small[j][6]),floor=int(small[j][2]),h=int(h[j]),year=int(years[j]))
ledger={(r['key'],r['index']):r for r in read('approach-retail-decisions')['ledger']}
def good(r):
 n=r['sourceNGII'][0];m=r['live'][0]
 return r.get('number')and r['number'].isdigit() and n['sameName'] and r['ngiiCode']=='BDK003' and m['kind']in(2,3,4) and min(m['ratio'])>.985 and abs(r['areaDelta'])<.1 and r['floors']>=7 and norm(n['site'])==norm(m['site'])and n['levels']==m['floors']==r['floors'] and n['block']==r['number']and r['parcel']and len(r['live'])==1

def near(q):
 x,z=q.centroid.coords[0]
 return set('%d_%d'%(int(a//1000),int(b//1000))for a in (x-70,x,x+70)for b in(z-70,z,z+70))
from functools import lru_cache
@lru_cache(16)
def datafile(typ,key):
 p=Path('data/seoul/rapid')/typ/(key+'.ndjson')
 return [json.loads(line)for line in p.open('rb')]if p.is_file()else[]
def geom(a):return sh.Polygon(np.array(a['r'][0]).reshape(-1,2)).buffer(0)
@lru_cache(8)
def regs(bj):return {str(a['mgmBldrgstPk']):a for a in (json.loads(l)for l in Path('refs/rapid/register/'+bj+'.ndjson').open('rb'))}
def join(r):
 m=r["live"][0]
 n=r['sourceNGII'][0]
 g=next(a for a in datafile('ngii',n['key'])if a['id']==n['id']);p=geom(g);x,z=p.centroid.coords[0]
 nearby=[a for k in near(p)for a in datafile('vw',k) if (a['r'][0][0]-x)**2+(a['r'][0][1]-z)**2<125**2]
 u=sorted([(round(geom(a).intersection(p).area/p.area,4),a)for a in nearby if p.intersects(geom(a))],key=lambda a:-a[0])
 a=regs(r['bj'])[r['pk']]
 return p,u,a

base=Path('refs/residence')
index=json.loads(Path('public/seoul-bld/index.json').read_bytes())['tiles']
report=dict(updated=[],held=[],sha256={})
def record(path):
 if path not in report['sha256']:report['sha256'][path]=hashlib.sha256(Path(path).read_bytes()).hexdigest()
def tile(k):
 path='public/seoul-bld/'+k+'.bin'
 record(path)
 assert hashlib.sha1(Path(path).read_bytes()).hexdigest()[:8]==index[k][2]
 return index[k][2]
guards={}
for r in M:
 if not good(r):continue
 p,u,a=join(r)
 s=inspect(r);m=r['live'][0];n=r['sourceNGII'][0];k=m['tile'];j=m['index']
 source=ledger[k,j]
 assert source['site'] and source['ngii']==n['id']
 zones=con(r)
 record('refs/rapid/register/'+r['bj']+'.ndjson')
 record('data/seoul/rapid/ngii/'+n['key']+'.ndjson')
 for key in near(p):
  path='data/seoul/rapid/vw/'+key+'.ndjson'
  if Path(path).is_file():record(path)
 assert r['height']==a['heit'] and r['area']==a['archArea']and r['approved']==a['useAprDay'] and a['grndFlrCnt']==r['floors']
 assert norm(a['bldNm'])==norm(r['site'])and a['mainAtchGbCd']=='0' and a['mainPurpsCdNm']=='공동주택'
 assert int(re.fullmatch(r'제?(\d+)동?',re.sub(r'\s','',a['dongNm']))[1])==int(r['number'])
 assert r['parcel']==r['bj']+('2'if a['platGbCd']=='1'else'1')+a['bun']+a['ji']
 assert len([1 for t in R if r['bj']==t['bj'] and t['number']==r['number'] and norm(t['site'])==norm(r['site'])])==1
 siblings=[t for t in R if t['parcel']==r['parcel']and t['approved']==r['approved']and norm(t['site'])==norm(r['site']) and t['number']]
 assert s['nrings']==1 and not s['minHeight'] and s['floor']==r['floors'] and s['flags']&(8|16|32|64|1024|2048)==16
 reasons=[]
 if m['kind']not in(2,3)or not a.get('hhldCnt') or a['etcPurps']!='공동주택(아파트)':reasons.append('mixed use or no residential title')
 if not 2.35<r['height']/r['floors']<4:reasons.append('atypical height per floor')
 if not u or u[0][0]>.35:reasons.append('overlapping cadastral use')
 if any((t.get('ymd')or'')>=r['approved']for ratio,t in u if ratio>.05):reasons.append('competing approval')
 if len(siblings)<2:reasons.append('single title')
 if '층수 상이'in source['decision']:reasons.append('OSM floors disagree')
 if zones and not any(not t or norm(r['site'])==re.sub(r'\d단지$','',norm(t))or norm(r['site'])==norm(t)for _,t,_ in zones):reasons.append('different estate')
 row=dict(key=k,index=j,site=r['site'],name=m['site'],gu=gu(r),dong=int(r['number']),location=r['location'],date=r['approved'],height=r['height'],floors=r['floors'],
  oldKind=m['kind'],original=s,ngiiId=n['id'],ngiiArea=n['area'],overlap=m['ratio'],registerId=r['pk'],registerArea=r['area'],households=a['hhldCnt'],
  parcel=r['parcel'],sameSiteTitles=len(siblings),oldDecision=source['decision'],currentOSM=zones,
  olderGis=[(g['id'],g.get('pnu'),g.get('ymd'),g.get('use'),q)for q,g in u[:6]])
 if reasons:
  report['held'].append(dict(**row,reasons=reasons));continue
 first=next(x for x in items(k)if x[1]==j)
 assert first[2]==m['site'] and first[3]==m['kind'] and first[4]==r['floors'] and first[7].intersection(p).area/p.area>.985
 guards.setdefault(k,[tile(k),[]])[1].append([j,m['kind'],r['floors'],s['h'],s['year'],s['flags'],int(r['number']),r['height'],int(r['approved'][:4])])
 report['updated'].append(row)

# Hwigyeong welfare centre. Same raw row, tile owner, legal dong, exact street address
# and use. The 1967 matched house occupies only 4.5% of the former construction shell.
site='휘경이문누리종합사회복지관'
oldkey='-5_-10';i=1534
stock=next(x for x in read('approach-lowrise')['39']['stock']if x['j']==i)
q=sh.Polygon(np.array(stock['pts']).reshape(-1,2))
assert stock['k']==oldkey and stock['ngRow']['id']=='B0010000000SKE2HL' and stock['ngRow']['fl']==3 and not stock['ngRow']['nm']
assert stock['gis']<.05 and stock['year']==1967 and stock['kind']==3
oldng=next(a for a in datafile('ngii',oldkey)if a['id']==stock['ngRow']['id'])
assert q.intersection(geom(oldng)).area/q.area>.999
oldgis=next(a for a in datafile('vw','-5_-11')if a['id']==stock['gisRow']['id'])
assert q.intersection(geom(oldgis)).area/q.area<.05 and oldgis['use']=='단독주택'
fp='data/seoul/region/osm-tiles/-2_-3.ndjson'
for path in [fp,'refs/rapid/register/1123010900.ndjson','data/seoul/rapid/ngii/-5_-10.ndjson','data/seoul/rapid/vw/-5_-11.ndjson']:record(path)
way=next(json.loads(l)for l in Path(fp).open('rb')if b'1477342134'in l and json.loads(l)['id']==1477342134)
t=way['tags']
reg,=[r for r in regs('1123010900').values()if r['bldNm'].strip()==site and r['mainAtchGbCd']=='0']
address='서울특별시 동대문구 '+t['addr:street']+' '+t['addr:housenumber']+' ('+t['addr:subdistrict']+')'
assert reg['newPlatPlc'].strip()==address and t['name']==site and t['amenity']=='social_facility'and reg['mainPurpsCdNm']=='노유자시설'
assert (reg['heit'],reg['grndFlrCnt'],reg['useAprDay'],reg['archArea'])==(20.65,4,'20251128',842.48)
seq=np.array([local(**p)for p in way['geometry']]);assert np.array_equal(seq[0],seq[-1])
seq=np.round(seq[:-1]*20)/20
p=sh.Polygon(seq)
assert p.is_valid and p.within(q)and p.area/reg['archArea']>.94 and p.area/reg['archArea']<1.06
assert np.all(seq.mean(0)//200==[-23,-50])
hd=[]
for key in near_files(*p.centroid.coords[0],110):
 tr,cl=terrain(key)
 for j in tr.query(p):
  if p.intersection(tr.geometries[j]).area>.001:hd.append((cl[j],p.intersection(tr.geometries[j]).area))
assert all(c==2 for c,a in hd),hd
walk=round(sum(float(a)for c,a in hd if c==2),3)
oldwalk=next(q['walk']for q in read('approach-clear')['held']if q['key']==oldkey and q['index']==i)
assert walk<oldwalk
last=read('expansion-corrections')
prior={(m['key'],m['index'])for m in last['removed']}
distances=[]
for key in ['-5_-10','-5_-11']:
 for _,j,_,_,_,_,_,g,_ in items(key):
  if (key,j)in prior or (key,j)==(oldkey,i):continue
  if g.distance(p)<45:distances.append([round(g.distance(p),3),key,j])
for m in last['buildings']+last['updated']:
 if m['key']in ['-5_-10','-5_-11']:
  g=sh.Polygon(np.array(m['pts']).reshape(-1,2))
  distances.append([round(g.distance(p),3),m['key'],m['index']])
assert distances and min(distances)[0]>.05
assert not any(m['key']==oldkey and m['index']==i for name in ['removed','updated','buildings']for m in last[name])
info=dict(site=site,key=oldkey,index=i,before=index[oldkey][0]+sum(r['key']==oldkey for r in last['buildings']),digest=tile(oldkey),pts=seq.reshape(-1).tolist(),
 oldPts=stock['pts'],oldArea=round(q.area,2),footprintArea=round(p.area,2),registerArea=reg['archArea'],registerId=str(reg['mgmBldrgstPk']),date=reg['useAprDay'],
 ngiiId=oldng['id'],oldGisId=oldgis['id'],oldGisCoverage=stock['gis'],oldGisApproved=oldgis['ymd'],oldKind=3,oldYear=1967,oldHeight=10,oldLevels=3,
 address=address,osmId=1477342134,height=reg['heit'],floors=4,kind=13,closest=min(distances),hdRoadArea=0,hdDeckArea=0,oldWalkArea=oldwalk,newWalkArea=walk)
report['welfare']=info
report['districts']=Counter(r['gu']for r in report['updated'])
report['sites']=Counter(r['site']for r in report['updated'])
(base/'reconcile-extras.json').write_text(json.dumps(report,ensure_ascii=False,indent=1),'utf8')
code="""// Generated by reconcile-extras.py. No new tile rows.
type Refit=[number,number,number,number,number,number,number,number,number];
export const refitData:Record<string,[string,Refit[]]>= """
code+=json.dumps(guards,separators=(',',':')).replace('],[','],\n[')+';\n'
code+='export const welfareData='+json.dumps({k:info[k]for k in ['site','key','index','before','digest','pts','oldPts']},separators=(',',':'),ensure_ascii=False)+';\n'
generated('resolvedEstatesRefitData.ts',code)
print(len(report['updated']),report['sites'],len(report['held']),info['closest'])
