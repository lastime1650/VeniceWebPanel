"""Broad-phase map test. Project the full sign board against every base building tile."""
from pathlib import Path
import json,struct
import numpy as np
from shapely import Polygon, STRtree, box, make_valid
root=Path('refs/district-detail')
def load(tag):
    data=json.loads((root/('signs-'+tag+'.json')).read_text('utf8'))['records']
    return {v['id']:v for v in data}
before,after=load('before'),load('final')
assert before.keys()==after.keys()
def shape(t,old):
    x,z,u,v=[t[k] for k in ('px','pz','fx','fz')]
    d=.16 if old else (.33 if t['span']['toe']<.26 else (.20 if t['id'].endswith('[은평로]-상-26') else .16))
    a,b=t['cx']-t['w']/2,t['cx']+t['w']/2
    def local(w,p):return x-w*v-p*u,z+w*u-p*v
    # Includes 55 mm panel and both faces, without cutting off rounded corners.
    return Polygon([local(q,d+h) for q,h in [(a,-.06),(a,.06),(b,.06),(b,-.06)]])
keys=list(after)
pairs=[(shape(before[k],True),shape(after[k],False)) for k in keys]
bounds=[box(*p.union(q).bounds).buffer(6,quad_segs=1).envelope for p,q in pairs]
tree=STRtree(bounds)
dist=[[None,None] for k in keys]
count=0
files=sorted(Path('public/seoul-bld').glob('*.bin'))
for file in files:
    data=file.read_bytes()
    x,z,n,nr,nv=struct.unpack_from('<iiIII',data,8)
    if not n:continue
    r=np.frombuffer(data,'<u4',n+1,32)
    v=np.frombuffer(data,'<u4',nr+1,36+4*n)
    pts=np.frombuffer(data,'<i2',2*nv,40+4*(n+nr)).reshape(-1,2)*.05+[x,z]
    lo=np.minimum.reduceat(pts,v[r[:-1]])
    hi=np.maximum.reduceat(pts,v[r[:-1]])
    count+=n
    for i in tree.query(box(*lo.min(axis=0),*hi.max(axis=0))):
        a,b,c,d=bounds[i].bounds
        for j in np.flatnonzero((lo[:,0]<=c)&(lo[:,1]<=d)&(hi[:,0]>=a)&(hi[:,1]>=b)):
            rings=[pts[v[k]:v[k+1]] for k in range(r[j],r[j+1]) if v[k+1]-v[k]>=3]
            if not rings:continue
            p=Polygon(rings[0],rings[1:])
            if not p.is_valid:p=make_valid(p)
            if p.is_empty:continue
            for h,g in enumerate(pairs[i]):
                gap=float(g.distance(p))
                if gap<6 and (dist[i][h] is None or dist[i][h][0]>gap):
                    dist[i][h]=(gap,file.stem,int(j))
items=[dict(id=k,toe=after[k]['span']['toe'],before=a,after=b) for k,(a,b) in zip(keys,dist)]
def stats(rows):
    def hit(r,t):return r[t]!=None and r[t][0]<1e-7
    return dict(total=len(rows),before=sum(hit(r,'before') for r in rows),after=sum(hit(r,'after') for r in rows),
                new=[r['id'] for r in rows if hit(r,'after') and not hit(r,'before')])
out=dict(tiles=len(files),buildings=count,all=stats(items),reverse=stats([r for r in items if r['toe']<0]))
print(json.dumps(out,ensure_ascii=False))
(root/'clearance.json').write_text(json.dumps({**out,'records':items},ensure_ascii=False,indent=2),encoding='utf8')
