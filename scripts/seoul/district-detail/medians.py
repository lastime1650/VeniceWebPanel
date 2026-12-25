"""Reduce the local NGII B2 Kind 501 marking survey for approved guide sites only."""
import json, hashlib, os,sys
from collections import defaultdict
from shapely import LineString, STRtree, points, box
from pathlib import Path
import pickle,math, numpy as np
d=Path('data/seoul/hdroads-work/blocks-seoul')
def rows(file):
 with file.open('rb') as f:
  while True:
   try: yield from pickle.load(f)
   except EOFError: break

ref=Path('refs/district-detail')
inp=Path('public/road-signs/seoul-guide.json')
checked=Path('public/seoul-traffic/guide-v1.json')
read=lambda path:json.loads(path.read_text(encoding='utf-8'))
approved=read(checked)
sites=[r for r in read(inp)['signs'] if r['id'] in approved and approved[r['id']].get('layout')]
X=111320*math.cos(math.radians(37.5025))
p=np.array([[(s['lon']-127.115)*X,(37.5025-s['lat'])*110574] for s in sites])
parts=defaultdict(list)
n=0
for i,j in sorted(set(map(tuple,np.floor(p/4000).astype(int)))):
 file=d/f'{i}_{j}/B2.pkl'
 if not file.exists():continue
 local=[k for k,(x,z) in enumerate(p) if x//4000==i and z//4000==j]
 dist=STRtree(points(p[local]))
 for row in rows(file):
  if row['attr']['Kind']!='501':continue
  for a in row['parts']:
   if len(a)<2:continue
   line=LineString(a[:,[0,2]])
   for k in dist.query(line,predicate='dwithin',distance=54):
    index=local[int(k)]
    x,z=p[index]
    cropped=line.intersection(box(x-54,z-54,x+54,z+54))
    for v in getattr(cropped,'geoms',[cropped]):
     if not isinstance(v,LineString) or v.length<.02:continue
     parts[index].append((row['date'],row['id'],np.round(np.asarray(v.simplify(.035).coords)*100).astype(int).ravel().tolist()))
data={}
verify={}
for k,group in sorted(parts.items()):
 key=sites[k]['id']
 group.sort(key=lambda v:(v[0],v[1]),reverse=True)
 data[key]=[a for date,code,a in group]
 verify[key]=[[date,code] for date,code,a in group]
 n+=len(group)
def save(path,obj):
 b=json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode('utf-8')+b'\n'
 if path.exists():
  if path.read_bytes()==b:return
  if path.name=='guideMedians.json' and '--update' not in sys.argv:raise RuntimeError('Survey changed, check source and back up before --update')
 tmp=path.with_suffix(path.suffix+'.tmp')
 tmp.write_bytes(b);os.replace(tmp,path)
dest=Path('src/character/world/seoul/guideMedians.json')
save(dest,data)
save(ref/'median-index.json',{'source':'NGII B2 Kind 501','unit':'cm','maxSimplificationMetres':.035,'anchors':len(sites),'locations':len(data),'polylines':n,'hash':hashlib.sha256(dest.read_bytes()).hexdigest(),'lines':verify})
print(len(sites),len(data),n,dest.stat().st_size)
