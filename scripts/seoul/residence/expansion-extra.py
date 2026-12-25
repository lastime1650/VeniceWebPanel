"""Cross-check potential omissions outside BDK007 using raw SBLD, NGII, titles, OSM and PNU.
No GIS or runtime data are modified. Run before expansion-build.py.
"""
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

from functools import lru_cache
import re
base=Path('refs/residence')
def ratio(p,q,minimum=.01):
 area=p.intersection(q).area
 return [round(area/p.area,5),round(area/q.area,5)] if area>minimum else []
def vertices(seq):
 return np.asarray(seq).reshape(-1,2)
def poly(m):
 p=Polygon(vertices(m['r'][0]))
 return p if p.is_valid else p.buffer(0)
@lru_cache(20)
def load(folder,tile):
 if folder=='bld':
  f=Path('public/seoul-bld/'+tile+'.bin')
  if not f.exists():return [],[],STRtree([])
  data=list(items(tile))
  ps=[o[7]if o[7].is_valid else o[7].buffer(0) for o in data]
 else:
  f=Path(f'data/seoul/rapid/{folder}/{tile}.ndjson')
  if not f.exists():return [],[],STRtree([])
  data=[json.loads(line) for line in f.read_text('utf8').splitlines()]
  ps=[poly(o)for o in data]
 return ps,data,STRtree(ps)
def overlaps(p,folder,minimum=.01):
 result=[]
 for tk in near_files(*p.centroid.coords[0],120):
  ps,data,index=load(folder,tk)
  for i in index.query(p):
   q=ps[i]
   z=ratio(p,q,minimum)
   if z:result.append((z,q,data[i]))
 return sorted(result,key=lambda a:a[0][0],reverse=True)
@lru_cache(2)
def docs(bj):
 data=[json.loads(line)for line in Path('refs/rapid/register/'+bj+'.ndjson').read_text('utf8').splitlines()]
 return {str(t['mgmBldrgstPk']):t for t in data},{bj+('2' if t['platGbCd']=='1' else '1')+t['bun']+t['ji'] for t in data}
result=[]
def candidate(m):
 t=m['matches'][0]
 if not t['area']:return
 bj=t['bj'];actual,parcels=docs(bj);title=actual[t['title']]
 pnu=bj+('2' if title['platGbCd']=='1'else '1')+title['bun']+title['ji']
 osm=next(v for v in load('osm',m['tile'])[1]if v['id']==m['osm'])
 p=poly(osm);r=dict(t,osm=m['osm'],year=m['osmYear'],levels=m['levels'],label=m['label'],place=m['site'],way=m['way'],center=m['center'],osmRatio=round(p.area/t['area'],4),bld=[],ng=[],pnu=pnu,parcel=title['platPlc'],gis=[],fromBDK=m['hasConstructionOutline'],present=m['likelyPresent'])
 for z,q,v in overlaps(p,'vw'):
  r['gis'].append(dict(ratio=z,id=v['id'],pnu=v['pnu'],year=v.get('ymd'),retired=v['pnu'] not in parcels and v['pnu'].startswith(bj)))
 ng=overlaps(p,'ngii')
 for z,q,v in ng:
  r['ng'].append(dict(ratio=z,id=v['id'],bj=v['bj'],fl=v['fl'],k=v['k'],num=v['an'],name=v['nm'],scale=round(q.area/t['area'],4)))
 for z,q,v in overlaps(p,'bld'):
  ii=max([(ratio(q,g),m['id'])for _,g,m in ng],default=([],''))
  r['bld'].append(dict(ratio=z,key=v[0],index=v[1],name=v[2],kind=int(v[3]),fl=int(v[4]),h=round(v[5],2),year=int(v[6]),scale=round(q.area/t['area'],4),ng=ii))
 result.append(r)
if __name__=='__main__':
 for m in sorted(ind,key=lambda a:a['tile']):
  if len(m['matches'])!=1:continue
  if m['hasConstructionOutline']and m['site']!='힐스테이트 장승배기역':continue
  candidate(m)
 (base/'expansion-extra.json').write_text(json.dumps(result,ensure_ascii=False,separators=(',',':')),'utf8')
 print('total',len(result))
 print(Counter(r['site']for r in result))
