"""Seoul-wide pure apartment use audit. Read-only, run in the batch lane."""
import re,sys,math,json,hashlib
from pathlib import Path
from collections import Counter,defaultdict
import shapely as sh,numpy as np
sys.path[:0]=['scripts/seoul/city-review','scripts/seoul/rapid']
from stock import load,save,keys,Tile
dir=Path('data/seoul/rapid')
out=Path('refs/residence')
def nd(path):
 if path.exists():
  with path.open(encoding='utf-8')as fp:
   for line in fp:yield json.loads(line)
def geometry(row):
 a=[np.asarray(r).reshape(-1,2)for r in row['r']]
 p=sh.Polygon(a[0],a[1:])
 return p if p.is_valid else p.buffer(0)
def pick(d,*fields):return {k:d.get(k) for k in fields}
def code(r):
 return str(r.get('pnu')or'')
ng=[];num=0
for file in sorted((dir/'ngii').glob('*.ndjson')):
 with file.open(encoding='utf8')as f:
  for s in f:
   if 'BDK003' not in s:continue
   r=json.loads(s);num+=1
   if r['k']!='BDK003' or r.get('fl',0)<3:continue
   g=geometry(r);ng.append((g,pick(r,'id','k','nm','an','fl','bj','a')))
tree=sh.STRtree([g for g,_ in ng])
print('NGII',num,len(ng),flush=True)
allRows=0;rows=[];polys=[];orig=load('public/seoul-bld/index.json')['tiles']
def hits(g):
 for i in tree.query(g):
  p,r=ng[i];overlap=p.intersection(g).area
  if overlap>.24*min(g.area,p.area):yield {**r,'cover':round(overlap/g.area,5),'back':round(overlap/p.area,5)}
seenKinds=Counter();nonapt=Counter()
for k in sorted(orig):
 t=Tile(k);allRows+=t.n
 if t.n==0:continue
 for j in np.flatnonzero((t.kind!=1)&(t.fl>=3)&(t.h>=8)&(t.base<=.5)):
  name=t.names[t.name[j]]if t.name[j]>=0 else ''
  p=sh.Polygon(t.outer(j))
  if not p.is_valid:p=p.buffer(0)
  if p.area<45:continue
  candidates=sorted(hits(p),key=lambda d:-d['cover'])
  named=bool(re.search('아파트|APT|Apt',name))
  if not candidates and not(t.kind[j]in (4,6) and named and t.fl[j]>=5):continue
  if candidates:seenKinds[int(t.kind[j])]+=1
  nonapt[int(t.kind[j])]+=1
  rows.append(dict(key=k,index=int(j),digest=orig[k][2],kind=int(t.kind[j]),fc=int(t.fc[j]),floors=int(t.fl[j]),height=round(t.h[j],1),year=int(t.year[j]),
   name=name,area=round(p.area,2),pts=np.round(t.outer(j),3).ravel().tolist(),ngii=candidates,osm=[],vw=[]))
  polys.append(p)
print('SBLD',allRows,'candidates',len(rows),seenKinds,flush=True)
tree=sh.STRtree(polys)
for typ in ('osm','vw'):
 for file in sorted((dir/typ).glob('*.ndjson')):
  try:i,j=map(int,file.stem.split('_'))
  except ValueError:continue
  if not len(tree.query(sh.box(i*1000-300,j*1000-300,(i+1)*1000+300,(j+1)*1000+300))):continue
  for d in nd(file):
   if not d.get('r')or len(d['r'][0])<6:continue
   pts=d['r'][0];a=pts[::2];b=pts[1::2];query=tree.query(sh.box(min(a),min(b),max(a),max(b)))
   if not len(query):continue
   p=geometry(d)
   if not p.area:continue
   for idx in query:
    g=polys[idx];overlap=g.intersection(p).area
    if overlap<g.area*.07:continue
    r=pick(d,'id','pnu','fl','h','use','uc','ba','nm','dong','ymd')if typ=='vw'else {'id':d['id'],'tags':pick(d['t'],'building','building:levels','name','ref','shop','office')}
    rows[idx][typ].append({**r,'cover':round(overlap/g.area,5),'back':round(overlap/p.area,5),'area':round(p.area,2)})
 print(typ,sum(bool(d[typ])for d in rows),flush=True)
lookup=defaultdict(set)
for row in rows:
 for typ in ('vw','osm'):row[typ].sort(key=lambda d:-d['cover'])
 for item in row['vw']:
  if len(code(item))==19:lookup[code(item)[:10]].add(code(item))
titles=defaultdict(list)
for bj,pnus in lookup.items():
 for r in nd(Path('refs/rapid/register')/(bj+'.ndjson')):
  pnu=bj+('2'if r.get('platGbCd')=='1'else'1')+(r.get('bun')or'0000')+(r.get('ji')or'0000')
  if pnu in pnus:titles[pnu].append(pick(r,'mgmBldrgstPk','platPlc','newPlatPlc','bldNm','dongNm','mainAtchGbCd','mainPurpsCdNm','etcPurps','archArea','totArea','heit','grndFlrCnt','hhldCnt','useAprDay'))
save(out/'approach-retail-source.json',dict(sources=dict(tiles=len(orig),buildings=allRows,ngiiBDK003=num,ngii3plus=len(ng),matchesByKind=seenKinds,candidatesByKind=nonapt),
 rows=rows,titles=titles))
print('PNUs',len(titles),'title rows',sum(map(len,titles.values())),flush=True)
