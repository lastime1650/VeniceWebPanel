"""Refine only the height and approval year of independently identified existing apartments.
Uses the audit inventory without modifying any source file. Run reconcile-city.py first.
"""
import sys,math,hashlib
from decimal import Decimal
sys.dont_write_bytecode=True
sys.path[:0]=['scripts/seoul/street-review']
from bld_tiles import generated
import json
from pathlib import Path
from collections import Counter,defaultdict
d=json.loads(Path("refs/residence/reconcile-city.json").read_bytes())
R=d['records'];G=d['districts']
def gu(r):return G[r['bj'][:5]]['name']

def reliable(r):
 if r['status']not in ('attributeMismatch','yearOnly') or not r.get('strongAgreement')or not r.get('number') or not r.get('ngiiCode')=='BDK003' or not r.get('location'):return False
 n=r['sourceNGII'][0];m=r['live'][0]
 return bool(n['sameName'] and n['block']==r['number'] and r['number'].isdecimal() and int(r['number'])>=1 and n['levels']==r['floors'] and r['height']>0 and 2.35<r['height']/r['floors']<4 and not r['floorError'] and len(r['live'])==1 and min(m['ratio'])>.985 and m['distance']<.25 and r['areaDelta']!=None and abs(r['areaDelta'])<.1 and m.get('kind')==1 and not m.get('corrected') and len(r['osm'])<2 and (r.get('osmDelta',0)<12) and (not r.get('gis')or all(g['floors']==r['floors'] and g['date']==r['approved']for g in r['gis'])))
C=[r for r in R if reliable(r)]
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
# A same-site label on a surrounding OSM residential land-use polygon is only corroboration.
# Variants below are explicit translations/qualifiers, not fuzzy name matches.
aliases={
 'w1508766080':['e편한세상 광진 그랜드파크','e편한세상광진그랜드파'],
 'w1035319447':['신내역 힐데스하임 아파트','신내역힐데스하임참좋은'],
 'w1065588820':['망우역 신원아침도시','망우역신원아침도시(2023년 예정)'],
 'w380633026':['포레나노원','포레나노원1단지아파트'],
 'w241415719':['강서금호어울림퍼스티어','금호어울림퍼스티어'],
 'w1144546662':['e편한세상 문래 에듀플라츠','문래e편한세상아파트'],
 'w939568563':['서초센트럴IPARK','서초센트럴아이파크'],
 'w799549207':['이편한세상강동에코포레','e편한세상강동포레'],
}
def agrees(r,q):
 way,tag,_=q
 if norm(r['site'])==norm(tag):return 'exact'
 if aliases.get(way)==[r['site'],tag]:return 'supplementary'
 if way=='w703550799'and tag=='목동센트럴아이파크위브아파트' and re.fullmatch('목동센트럴 아이파크위브 [1-4]단지',r['site']):return 'all sections'
 if not tag:return 'unnamed'
 return 'other name'
def read(p):return json.loads(Path(p).read_bytes())
C.sort(key=lambda r:(r['live'][0]['tile'],r['live'][0]['index']))
assert len({(m['live'][0]['tile'],m['live'][0]['index'])for m in C})==len(C)==len({m['pk']for m in C})==len({m['sourceNGII'][0]['id']for m in C})
index=read('public/seoul-bld/index.json')['tiles']
numbers=read('public/seoul-bld-dong/index.json')['tiles']
tally=Counter((r['bj'],norm(r['site']),r['number'])for r in R)
siblings=Counter((r['bj'],norm(r['site']),r['parcel'],r['approved'])for r in R if r['number'])
hashes={}
def source(path):
 blob=Path(path).read_bytes()
 hashes[str(path)]=hashlib.sha256(blob).hexdigest()
 return blob
for path in ['public/seoul-bld/index.json','public/seoul-bld-dong/index.json','refs/residence/garden-cache/source.json']:source(path)
ng={}
for tile in sorted(set(r['sourceNGII'][0]['key'] for r in C)):
 for line in source('data/seoul/rapid/ngii/'+tile+'.ndjson').splitlines():
  if b'BDK003' not in line:continue
  r=json.loads(line)
  ng[r['id']]=r
reg={}
for bj in sorted(set(r['bj']for r in C)):
 for line in source('refs/rapid/register/'+bj+'.ndjson').splitlines():
  if '공동주택'.encode()not in line:continue
  raw=json.loads(line)
  if raw.get('mainAtchGbCd')=='0'and (raw.get('useAprDay')or'')>='20200101':
   reg[str(raw['mgmBldrgstPk'])]=raw
data={};applied=[];defer=[];allseen=set()
for r in C:
 b=r['live'][0];t=b['tile'];j=b['index']
 a=reg[r['pk']]
 assert a['heit']==r['height'] and a['archArea']==r['area'] and a['grndFlrCnt']==r['floors']
 assert norm(a['bldNm'])==norm(r['site'])and a['useAprDay']==r['approved'] and a['mainPurpsCdNm']=='공동주택'
 assert int(re.fullmatch(r'제?(\d+)동?',re.sub(r'\s','',a['dongNm']))[1])==int(r['number'])
 assert not r['parcel'] or r['parcel']==r['bj']+('2'if a['platGbCd']=='1'else'1')+a['bun']+a['ji']
 s=inspect(r);n=r['sourceNGII'][0];q=ng[n['id']]
 assert n['key']==t and q['bj']==r['bj'] and norm(q['nm'])==norm(r['site']) and q['fl']==r['floors'] and q['k']=='BDK003'
 assert int(re.fullmatch(r'제?(\d+)동?',re.sub(r'\s','',q['an']))[1])==int(r['number'])
 if t not in allseen:
  assert numbers[t][0]==index[t][2]==hashlib.sha1(source('public/seoul-bld/'+t+'.bin')).hexdigest()[:8]
  allseen.add(t)
 zones=con(r);evidence=[agrees(r,m)for m in zones]
 reasons=[]
 if int(numbers[t][1].get(str(j),0))!=int(r['number']):reasons.append('conflicting title')
 if norm(b['site'])!=norm(r['site']):reasons.append('conflicting SBLD name')
 if tally[r['bj'],norm(r['site']),r['number']]!=1:reasons.append('multiple titles')
 if len(zones)>1 or 'other name' in evidence:reasons.append('conflicting OSM estate')
 if not zones and siblings[r['bj'],norm(r['site']),r['parcel'],r['approved']]<2:reasons.append('no related blocks or estate')
 if not r['parcel']and evidence!=['exact']:reasons.append('no parcel and no matching estate')
 if s['nrings']!=1 or s['minHeight']!=0 or s['floor']!=r['floors']or s['flags']&(8|16|32|64|1024|2048)!=16:reasons.append('multipart, split floor or existing surveyed height')
 if s['year']>=2000 and s['year']!=int(r['approved'][:4]):reasons.append('competing modern year')
 if s['h']!=round(b['height']*10)or s['year']!=int(b['year']):reasons.append('changed input')
 row=dict(gu=gu(r),key=t,index=j,site=r['site'],name=b['site'],block=int(r['number']),digest=index[t][2],location=r['location'],ngiiId=n['id'],parcel=r['parcel'],
  registerId=r['pk'],date=r['approved'],height=r['height'],floors=r['floors'],registerArea=r['area'],ngiiArea=n['area'],overlap=b['ratio'],centroidDistance=b['distance'],
  nearbyEstate=zones,comparison=evidence,original=s)
 if reasons:
  defer.append(dict(**row,reasons=reasons))
  continue
 h=float(Decimal(str(r['height']))*10)
 assert abs(h*.1-r['height'])<.000001 and h>0
 row.update(effectiveHeight=r['height'])
 applied.append(row)
 data.setdefault(t,[index[t][2],[]])[1].append([j,s['floor'],s['flags'],s['year'],s['h'],h,int(r['approved'][:4])])
assert len(defer)+len(applied)==len(C)
ret=dict(sha256=hashes,candidates=len(C),included=len(applied),districts=Counter(m['gu']for m in applied),sites=Counter(m['site']for m in applied),updated=applied,held=defer)
Path('refs/residence/reconcile-heights.json').write_text(json.dumps(ret,ensure_ascii=False,indent=1),'utf8')
code="""// Generated by reconcile-heights.py. Raw row, storeys, old flags, old year,
// old height (dm), approved height (dm), approval year. No new coordinates.
type Change = [number,number,number,number,number,number,number];
export const approvedHeightData:Record<string,[string,Change[]]>= """
code+=json.dumps(data,separators=(',',':')).replace(']],"',']],\n"')+';\n'
generated('resolvedEstatesHeightData.ts',code)
print('Approved',len(applied),'of',len(C),'in',len(ret['sites']),'estates and',len(ret['districts']),'districts,',len(data),'tiles. Held',Counter(m['site']for m in defer))
