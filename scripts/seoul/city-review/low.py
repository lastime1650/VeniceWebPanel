"""Supplementary low vegetation. Height local maxima on recorded grass only.
Keep positions and source estimates. Reject overlaps with taller vegetation.
"""
from canopy import Strips,paths,tr,street_index,K
from cover import memory,done,read as image,cache
from stock import *
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from atomic_write import atomic_write_bytes,atomic_write_text
import sys
from functools import lru_cache
job=cache/'short'
manifest=load('public/seoul-canopy/index.json')
@lru_cache(30)
def heights(key):
    if key not in manifest['tiles']:return np.empty((0,2))
    a,b=map(int,key.split('_'))
    d=gzip.decompress(Path('public/seoul-canopy',manifest['key'],key+'.bin').read_bytes())
    return np.frombuffer(d,'<u2',offset=16).reshape(-1,4)[:,:2]+[1000*a+.5,1000*b+.5]
def run():
    from shapely import union_all,contains_xy,prepare
    from spatial import source
    city=union_all([g for r,g in source('G0100000') if r['BJCD'].startswith('11')])
    prepare(city)
    files=[Strips(p) for p in paths]
    existing=street_index()
    pending={}
    job.mkdir(exist_ok=True)
    for f in done.glob('*.png'):
        a,b=map(int,f.stem.split('_'))
        if not (job/(f.stem+'.bin')).exists():pending.setdefault(b,[]).append(a)
    for b,row in sorted(pending.items()):
        memory()
        left=min(row)
        xx=np.arange(left*1000-6,(max(row)+1)*1000+6)+.5
        zz=np.arange(b*1000-6,(b+1)*1000+6)+.5
        X=tr.transform(127.115+xx/K,np.full(len(xx),37.5025))[0]
        Y=tr.transform(np.full(len(zz),127.115),37.5025-zz/110574)[1]
        band=np.zeros((len(zz),len(xx)),np.uint8)
        for f in files:
            v=f.band(X,Y)
            if v is not None:np.maximum(band,v,out=band)
        for a in sorted(row):
            key=f'{a}_{b}'
            start=(a-left)*1000
            v=band[:,start:start+1012]
            cover=image(done/(key+'.png'))
            grass=(cover//16==5)&(cover%16<4)
            lawn=ndi.minimum_filter(grass,size=3)[4:-4,4:-4]
            # Ties in integer CHM are ranked by the actual weighted
            # neighbourhood. Reject isolated pixels and patches near high crowns.
            weight=ndi.gaussian_filter(v.astype('f'),.95,truncate=2.)
            score=weight+.25*v
            peak=(score==ndi.maximum_filter(score,size=9)) & (v>=2) & (weight>=1.38) & (weight<2.9)
            peak&=ndi.maximum_filter(v,size=7)<=3
            z,x=np.where(peak[6:-6,6:-6]&lawn)
            if x.size:
                world=np.c_[x+a*1000+.5,z+b*1000+.5]
                tree=cKDTree(np.concatenate([heights(f'{i}_{j}') for i in range(a-1,a+2) for j in range(b-1,b+2)]))
                ok=(tree.query(world)[0]>4.5)&(existing.query(world)[0]>4.5)&contains_xy(city,*world.T)
                # On perfectly flat plateaus no unique crest can be inferred.
                ok &= cKDTree(world).query(world,k=2)[0][:,1]>3.25
                x=x[ok];z=z[ok]
            data=np.c_[x,z,v[z+6,x+6]].astype('<u2').tobytes()
            atomic_write_bytes(str(job/(key+'.bin')),data)
        if b%5==0:print('row',b,flush=True)
    pts=[]; groups={}
    for p in sorted(job.glob('*.bin')):
        a,b=map(int,p.stem.split('_'))
        v=np.frombuffer(p.read_bytes(),'<u2').reshape(-1,3)
        points=v[:,:2]+[1000*a+.5,1000*b+.5]
        pts.extend(points.tolist())
        for (x,z),h in zip(points,v[:,2]):
            i,j=int(x//200),int(z//200)
            groups.setdefault(f'{i},{j}',[]).extend([x,z,int(h)])
    assert not cKDTree(pts).query_pairs(3.25)
    report={'tiles':len(list(job.glob('*.bin'))),'representativePoints':len(pts),'nearDuplicates':0}
    print(report)
    save(out/'low-cover.json',report)
    if '--publish' in sys.argv:
        atomic_write_text('public/seoul-cover/low.json',json.dumps(groups,separators=(',',':')))
if __name__=='__main__':run()
