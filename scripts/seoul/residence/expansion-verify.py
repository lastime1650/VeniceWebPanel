"""Topology, 5 cm geometry, HD road and replacement checks for the residence expansion."""
import sys,math,json,hashlib
from pathlib import Path
from collections import Counter,defaultdict
import numpy as np,shapely as sh
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/street-review']
from spatial import local,K,terrain,near_files,read
from bld_tiles import items
from shapely import Polygon,STRtree
base=Path('refs/residence')
draft='--draft' in sys.argv
data=read(base/('expansion-draft.json' if draft else 'expansion-corrections.json'))
idx=read('public/seoul-bld/index.json')['tiles']
new=data['buildings']+data['updated']
avoid={(b['key'],b['index'])for b in data['removed']+data['updated']}
assert len(avoid)==len(data['removed'])+len(data['updated'])
previous=defaultdict(list)
for fn in ('corrections','estates','retired','taebong','reconciled'):
 a=read('refs/residence/reconcile-buildings.json'if fn=='reconciled'else 'refs/street-review/bld-'+fn+'.json')
 for b in a.get('removed',[]):
  assert (b['key'],b['index'])not in avoid
  avoid.add((b['key'],b['index']))
 for b in a.get('buildings',[]):
  previous[b['key']].append((b['key'],b['index'],b.get('site','메이플자이'),1,b['floors'],b['height'],2025,Polygon(np.array(b['pts']).reshape(-1,2)),None))
docs={}
def buildings(k):
 if k in docs:return docs[k]
 if k not in idx:return STRtree([]),[]
 result=[o for o in items(k)if (k,o[1])not in avoid]+previous[k]
 docs[k]=(STRtree([o[7] for o in result]),result)
 return docs[k]
def name(b):return b['site']+' '+str(b['dong'])
def shape(b):return Polygon(np.array(b['pts']).reshape(-1,2))
defid=set()
processed=Counter()
for b in new:
 assert (b['key'],b['index']) not in defid,(b['key'],b['index'])
 defid.add((b['key'],b['index']))
 assert b['key'] in idx and shape(b).is_valid and shape(b).area>25
 assert b['height']>=b['floors']*2.35
 processed[b['site']]+=1
surfaces=list(map(shape,new))
roadHits=[];retained=[];contacts=[];nearby=[];siteStats=[]
for i,b in enumerate(new):
 p=surfaces[i];a,z=p.centroid.coords[0]
 x,y=np.array(b['pts']).reshape(-1,2).mean(axis=0)
 if i<len(data['buildings']):
  assert b['key']==str(math.floor(x/1000))+'_'+str(math.floor(y/1000)),b
 original=0;uncovered=0
 gap=1e4;adj=None
 for j,w in enumerate(surfaces):
  if j==i:continue
  dist=p.distance(w)
  if dist<gap:gap=dist;adj=name(new[j])
  if j<i and dist==0:
   contacts.append(dict(a=name(b),b=name(new[j]),area=round(w.intersection(p).area,5),shared=round(p.boundary.intersection(w.boundary).length,3)))
 road=[[],[],[]]
 for key in near_files(a,z,210):
  tr,rr=buildings(key)
  for k in tr.query(p):
   row=rr[k];q=row[7];s=p.intersection(q).area
   if s>.001:
    retained.append(dict(added=name(b),key=key,index=row[1],original=row[2],kind=int(row[3]),floors=int(row[4]),year=int(row[6]),overlap=round(s,4),area=round(q.area,3)))
  tr,cl=terrain(key)
  for k in tr.query(p):
   q=tr.geometries[k];inter=p.intersection(q)
   if inter.area>.001:road[cl[k]].append(inter)
 surfacesHit=[round(sh.union_all(t).area,3) if t else 0 for t in road]
 if sum(surfacesHit)>.02:roadHits.append(dict(added=name(b),areas=surfacesHit,percent=round(sum(surfacesHit)*100/p.area,3),newShape=i<len(data['buildings'])))
 siteStats.append(dict(site=b['site'],dong=b['dong'],key=b['key'],index=b['index'],center=[round(a,3),round(z,3)],
   headingOrigin=[round(37.5025-z/110574,7),round(127.115+a/K,7)],spacing=round(gap,3),nearest=adj,hdOverlap=surfacesHit))
results=dict(counts=processed,total=len(new),hidden=len(data['removed']),added=len(data['buildings']),inPlace=len(data['updated']),
 contacts=contacts,keptOverlap=retained,street=roadHits,stats=siteStats)
print(len(new),len(contacts),len(retained),len(roadHits))
for line in (contacts,retained,roadHits):print(line[:9])
(base/('expansion-qa-draft.json'if draft else 'expansion-qa.json')).write_text(json.dumps(results,ensure_ascii=False,indent=1),'utf8')
if not draft:
 assert not any(v['area']>.001 for v in contacts)
 assert not retained
 (base/'expansion-pavements.json').write_text(json.dumps([dict(t,newShape=i<len(data['buildings']))for i,t in enumerate(siteStats)if sum(t['hdOverlap'])>.02],ensure_ascii=False,indent=1),'utf8')
