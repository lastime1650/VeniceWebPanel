"""Georeference the local reference viewer in EPSG:5179, never resample or ship imagery."""
import sys,math,gzip
sys.path.insert(0,'scripts/seoul/infrastructure')
from functools import lru_cache
from spatial import K
from pyproj import Transformer
from stock import *
project=Transformer.from_crs(4326,5179,always_xy=True)
canopy=load('public/seoul-canopy/index.json')
numbers=load('public/seoul-bld-dong/index.json')['tiles']
files=Path('refs/satellite/rapid/13')
bake=lru_cache(18)(Tile)
bset=set(keys())
def grid(x,z):
    e,n=project.transform(127.115+x/K,37.5025-z/110574)
    return (e-90112)*2,(n-1192896)*2
def plan(x,z):
    E,N=grid(x,z)
    left,top=round(E)-384,round(N)+384
    tiles=[]
    for i in range(left//256,(left+767)//256+1):
        for j in range((top-768)//256,(top-1)//256+1):
            k=f'{i}_{j}'
            if (files/(k+'.png')).is_file():tiles.append([k,i*256-left,top-256*j-256])
    def projectPoints(xy):
        if not len(xy):return np.empty((0,2),dtype='i')
        e,n=grid(*xy.T)
        return np.round(np.c_[e-left,top-n],1)
    def selected(t):
        if not len(t):return []
        return np.where((np.abs(t[:,0]-384)<=385)&(np.abs(t[:,1]-384)<=385))[0]
    polys=[];trees=[];street=[];fac=[];chm=[]
    for a in range(math.floor((x-340)/1000),math.floor((x+340)/1000)+1):
        for b in range(math.floor((z-340)/1000),math.floor((z+340)/1000)+1):
            key=f'{a}_{b}'
            if key in bset:
                t=bake(key)
                idx=np.where((abs(t.center[:,0]-x)<330)&(abs(t.center[:,1]-z)<330))[0] if t.n else []
                for j in idx:
                    r1,r2=t.r[j:j+2]
                    poly=projectPoints(t.pts[t.v[r1]:t.v[r2]])
                    if np.any(poly.max(0)<0) or np.any(poly.min(0)>768):continue
                    rings=[p.flatten().tolist() for p in np.split(poly,t.v[r1+1:r2]-t.v[r1])]
                    num=numbers.get(key,[0,{}])[1].get(str(j))
                    polys.append([rings,int(t.kind[j]),int(t.fl[j]),int(t.year[j]),num,int(t.flags[j])])
            p=Path('public/seoul-trees')/(key+'.json')
            if p.exists():
                v=projectPoints(np.asarray(load(p)['t']).reshape(-1,3)[:,:2])
                street.extend(v[selected(v)].tolist())
            p=Path('public/seoul-open-fac/tiles')/(key+'.json')
            if p.exists():
                v=projectPoints(np.asarray([m[:2] for rows in load(p).values() for m in rows]))
                fac.extend(v[selected(v)].tolist())
            if key in canopy['tiles']:
                raw=gzip.decompress((Path('public/seoul-canopy')/canopy['key']/(key+'.bin')).read_bytes())
                arr=np.frombuffer(raw,'<u2',offset=16).reshape(-1,4)
                v=projectPoints(arr[:,:2]+[1000*a+.5,1000*b+.5])
                chm.extend(v[selected(v)].tolist())
    return dict(tiles=tiles,buildings=polys,street=street,fac=fac,chm=chm)
if __name__=='__main__':
    groups={};summary={}
    for entry in load(out/'baseline/qa.json')['shots']:
        p=entry['pose']
        if p[0]=='return':continue
        data=plan(p[4],p[6])
        groups[p[0]]=data
        summary[p[0]]={k:len(v) for k,v in data.items()}
    save(out/'plans.json',groups);save(out/'plan-counts.json',summary)
    print(len(groups),sum(len(v['tiles']) for v in groups.values()),'tile uses',sum(1 for v in groups.values() if not v['tiles']),'without cache')
