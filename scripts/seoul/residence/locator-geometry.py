from pathlib import Path
from collections import Counter,defaultdict
import runpy
rw=runpy.run_path("scripts/seoul/residence/locator-scan.py")
globals().update({k:v for k,v in rw.items() if not k.startswith('_')})
def geom(x):return sh.Polygon(np.array(x).reshape(-1,2)).buffer(0)
def raw(key):
 blob=Path('public/seoul-bld/'+key+'.bin').read_bytes()
 x,z,n,nr,nv,size=struct.unpack_from('<iiIIII',blob,8)
 rings=np.frombuffer(blob,'<u4',n+1,32)
 vi=np.frombuffer(blob,'<u4',nr+1,36+n*4)
 xy=np.frombuffer(blob,'<i2',nv*2,40+(n+nr)*4).reshape(-1,2)
 coords=xy*.05+[x,z]
 b=40+(n+nr+nv)*4;pad=(n*2+3)&~3
 h,hmin,flags,year=[np.frombuffer(blob,'<u2',n,b+i*pad)for i in range(4)]
 small=np.frombuffer(blob,'u1',n*8,b+4*pad).reshape(n,8)
 nm=np.frombuffer(blob,'<i4',n,b+4*pad+n*8)
 names=json.loads(blob[b+4*pad+n*12:b+4*pad+n*12+size])
 for i in range(n):
  l=vi[rings[i]];r1=vi[rings[i]+1]
  sig=2166136261
  for j in xy[l:r1].ravel():sig=((sig^(int(j)&65535))*16777619)&4294967295
  p=geom(coords[l:r1])
  yield p,dict(key=key,index=i,name=names[nm[i]]if nm[i]>=0 else'',kind=int(small[i,0]),style=int(small[i,1]),levels=int(small[i,2]),flags=int(flags[i]),height=int(h[i]),year=int(year[i]),minH=int(hmin[i]),rings=int(rings[i+1]-rings[i]),ringHash=sig,area=round(p.area,2),center=[round(x1,2)for x1 in p.centroid.coords[0]],pts=np.round(coords[l:r1],2).ravel().tolist())
def shapeOSM(row):
 q=sh.Polygon([((p['lon']-127.115)*111320*math.cos(math.radians(37.5025)),(37.5025-p['lat'])*110574)for p in row['geometry']])
 return q if q.is_valid else q.buffer(0)
def fromosm(f,numbers):
 a={}
 for line in Path('data/seoul/region/osm-tiles/'+f+'.ndjson').open('rb'):
  if not b'"way"'in line:continue
  v=json.loads(line)
  if v['type']=='way'and v['id']in numbers:a[v['id']]=(shapeOSM(v),v['tags'])
 return a

sys.dont_write_bytecode=True
sys.path.insert(0,'scripts/seoul/infrastructure')
from spatial import near_files,terrain
def hd(p):
 masks=defaultdict(list)
 for k in near_files(*p.centroid.coords[0],110):
  tr,cl=terrain(k)
  for i in tr.query(p):
   if cl[i]not in (0,1,2):continue
   q=p.intersection(tr.geometries[i])
   if q.area>.005:masks[int(cl[i])].append(q)
 return {str(k):round(sh.union_all(rows).area,4)for k,rows in masks.items()}
def metric(p,q):return [round(p.intersection(q).area/x.area,5)for x in (p,q)]
