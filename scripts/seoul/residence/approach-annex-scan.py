"""Read-only comparison of identified apartment facilities with SBLD, OSM and the register.
Use the batch lane to regenerate the citywide candidate inventory.
"""
from pathlib import Path
from collections import defaultdict,Counter
import sys,math,re,json,hashlib
import numpy as np,shapely as sh
sys.path[:0]=['scripts/seoul/city-review']
from stock import Tile,load,save
root=Path('data/seoul/rapid')
out=Path('refs/residence')
def select(row,fields):return {k:row.get(k)for k in fields.split()}
def polygon(r):
 q=[np.array(a).reshape(-1,2)for a in r]
 p=sh.Polygon(q[0],q[1:])
 return p if p.is_valid else p.buffer(0)
def norm(s):return re.sub(r'[^a-z가-힣0-9]','',(s or '').strip().lower()).replace('아파트','').replace('apt','')
def nameMatch(x,y):
 a,b=norm(x),norm(y)
 return bool(a and b and (a==b or len(a)>=4 and b in (a+'단지','서울'+a) or len(b)>=4 and a in (b+'단지','서울'+b)))
rx=re.compile('경비실|경비초소|주민공동시설|주민공동이용시설|주민센터|커뮤니티센터|관리사무|관리실|상가|근린생활시설|유치원|어린이집|어린이방|피트니스|복지관|복지센터|도서관|경로당|노인정|보육시설|노인회|사회복지|보육원|체육관')
def collect():
 total=0;candidates=[];polys=[];housing=defaultdict(list)
 for file in sorted((root/'ngii').glob('*.ndjson')):
  with file.open(encoding='utf8')as fp:
   for s in fp:
    total+=1
    if 'BDK003' in s:
     r=json.loads(s)
     if r['fl']>=6 and r['nm']:housing[(r['bj'],norm(r['nm']))].append((r['id'],np.asarray(r['r'][0]).reshape(-1,2).mean(axis=0)))
    if 'BDK004'not in s or not rx.search(s):continue
    r=json.loads(s)
    if not r['id']or not r['bj']or not r['nm']or not r.get('an')or not rx.search(r['an'])or not 1<=r['fl']<=5:continue
    g=polygon(r['r'])
    if not 4<=g.area<=2900:continue
    polys.append(g)
    candidates.append(dict(ng=select(r,'id bj nm an fl k fm'),area=round(g.area,2),center=np.round(g.centroid.coords[0],3).tolist(),
     s=[],district=[],osm=[],vw=[],nearest=[]))
 tree=sh.STRtree(polys)
 print('candidates',total,len(polys),flush=True)
 for k,r in enumerate(candidates):
  n=r['ng']
  q=housing[(n['bj'],norm(n['nm']))]
  r['nearest']=sorted([[code,round(float(np.linalg.norm(pt-r['center'])),2)]for code,pt in q if np.linalg.norm(pt-r['center'])<=320],key=lambda a:a[1])[:3]
 # OSM housing outlines are a second, independent source of the site name.
 ext={}
 for file in sorted(Path('data/seoul/region/osm-tiles').glob('*.ndjson')):
  with file.open(encoding='utf8')as fp:
   for s in fp:
    if '"landuse"'not in s or '"residential"'not in s:continue
    r=json.loads(s);t=r.get('tags',{})
    if r.get('type')!='way'or not t.get('name')or t.get('landuse')!='residential':continue
    uid='w'+str(r['id'])
    if uid in ext:continue
    coords=[[(v['lon']-127.115)*88313.13684990307,(37.5025-v['lat'])*110574]for v in r.get('geometry',[])]
    if len(coords)<4 or coords[0]!=coords[-1]:continue
    g=sh.Polygon(coords)
    if not g.is_valid:g=g.buffer(0)
    if not 240<=g.area<=2e6:continue
    ext[uid]=len(coords)
    for k in tree.query(g):
     p=polys[k];a=p.intersection(g).area
     if a<p.area*.25:continue
     candidates[k]['district'].append(dict(id=uid,name=t['name'],cover=round(a/p.area,4),area=round(g.area,1),type=t.get('residential')))
 print('OSM residential',len(ext),sum(bool(r['district'])for r in candidates),flush=True)
 files=load('public/seoul-bld/index.json')['tiles'];stock=0
 for key in sorted(files):
  t=Tile(key);stock+=t.n
  if not t.n:continue
  candidates0=np.flatnonzero((t.fl>0)&(t.fl<=6)&(t.base<=1)&(t.area>=3)&(t.area<4200))
  if not len(candidates0):continue
  a,b=t.center[candidates0].T
  # The same external ring in both sources has vertex quantisation <= 5 cm.
  # Use a 9 m window so an off-centre concave footprint is not missed.
  ia,ib=tree.query(sh.box(a-9,b-9,a+9,b+9))
  for j0,k in zip(ia,ib):
   j=int(candidates0[j0]);p=polys[k]
   if t.area[j]<.66*p.area or t.area[j]>1.45*p.area:continue
   g=sh.Polygon(t.outer(j))
   if not g.is_valid:g=g.buffer(0)
   cover=g.intersection(p).area
   if not g.area or cover<.70*g.area:continue
   r=candidates[k]
   r['s'].append(dict(key=key,index=j,digest=files[key][2],kind=int(t.kind[j]),fc=int(t.fc[j]),name=t.names[t.name[j]]if t.name[j]>=0 else '',
    year=int(t.year[j]),floors=int(t.fl[j]),dm=round(10*t.h[j]),flags=int(t.flags[j]),vertices=len(t.outer(j)),
    first=np.round(t.outer(j)[0],3).tolist(),cover=round(cover/g.area,5),back=round(cover/p.area,5)))
 print('SBLD',stock,sum(bool(r['s'])for r in candidates),flush=True)
 targets=[i for i,r in enumerate(candidates)if r['s']and(r['nearest']or r['district'])]
 loc=sh.STRtree([polys[i]for i in targets]);addr=defaultdict(set)
 for kind in ['osm','vw']:
  for file in sorted((root/kind).glob('*.ndjson')):
   i,j=map(int,file.stem.split('_'))
   if not len(loc.query(sh.box(i*1000-220,j*1000-220,i*1000+1220,j*1000+1220))):continue
   with file.open(encoding='utf8')as fp:
    for s in fp:
     row=json.loads(s)
     if not row.get('r')or len(row['r'][0])<6:continue
     a,b=row['r'][0][::2],row['r'][0][1::2]
     hits=loc.query(sh.box(min(a),min(b),max(a),max(b)))
     if not len(hits):continue
     g=polygon(row['r'])
     if g.is_empty or g.area<.1:continue
     for j in hits:
      k=targets[j];p=polys[k];r=candidates[k]
      val=p.intersection(g).area
      if val<.15*p.area:continue
      if kind=='vw':
       q=select(row,'id pnu nm dong h fl uc use ymd')
       if len(q['pnu']or'')==19:addr[q['pnu'][:10]].add(q['pnu'])
      else:q=dict(id=row['id'],tag=select(row['t'],'name building amenity office shop'))
      r[kind].append(dict(q,cover=round(val/p.area,5),back=round(val/g.area,5)))
  print(kind,sum(bool(r[kind])for r in candidates),flush=True)
 valid=defaultdict(set)
 for k in targets:
  n=candidates[k]['ng'];valid[n['bj']].add(norm(n['nm']))
 current=defaultdict(int);titles=defaultdict(list)
 for bj in sorted(set(valid)|set(addr)):
  f=Path('refs/rapid/register/'+bj+'.ndjson')
  if not f.exists():continue
  with f.open(encoding='utf8')as fp:
   for s in fp:
    t=json.loads(s)
    code=bj+('2'if t.get('platGbCd')=='1'else'1')+(t.get('bun')or'0000')+(t.get('ji')or'0000')
    if code in addr[bj]:current[code]+=1
    if t.get('grndFlrCnt',0)not in [1,2,3,4,5]:continue
    if norm(t.get('bldNm'))not in valid[bj]and code not in addr[bj]:continue
    hints=(t.get('dongNm')or'')+' '+(t.get('etcPurps')or'')+' '+(t.get('mainPurpsCdNm')or'')
    if not rx.search(hints):continue
    rec=select(t,'dongNm bldNm platPlc grndFlrCnt useAprDay heit archArea mainPurpsCdNm mainAtchGbCd hhldCnt etcPurps')
    titles[bj].append(dict(rec,pk=str(t['mgmBldrgstPk']),pnu=code))
 for k in targets:
  r=candidates[k]
  for q in ('osm','vw','district'):r[q].sort(key=lambda v:-v['cover'])
  for v in r['vw']:v['current']=current[v['pnu']]
 print('register',sum(len(v)for v in titles.values()),flush=True)
 save(out/'approach-annex-source.json',dict(ngiiCount=total,sbldCount=stock,complexes=len(ext),titles=titles,rows=candidates))
if __name__=='__main__':collect()
