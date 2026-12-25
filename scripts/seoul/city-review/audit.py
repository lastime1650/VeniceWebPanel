"""City inventory. District totals use individual point inclusion. Grid ~= 200 m."""
import sys,gzip
sys.path.insert(0,'scripts/seoul/infrastructure')
from spatial import source,hd
from stock import *
import shapely as sh
from collections import Counter
def run():
    districts=[(r['NAME'],g) for r,g in source('G0100000') if r['BJCD'].startswith('11')]
    assert len(districts)==25
    names,geom=zip(*districts)
    tree=sh.STRtree(geom)
    sh.prepare(geom)
    minx,minz,maxx,maxz=np.floor(sh.total_bounds(geom)/200).astype(int)
    x,z=np.meshgrid(np.arange(minx,maxx+1),np.arange(minz,maxz+1))
    x,z=x.ravel(),z.ravel()
    sq=sh.box(x*200,z*200,x*200+200,z*200+200)
    city=sh.union_all(geom)
    sh.prepare(city)
    ids=np.where(sh.intersects(city,sq))[0]
    # Representative point for boundary cells. Object counts still use each point.
    cap=sh.intersection(sq[ids],city)
    cent=sh.point_on_surface(cap)
    d=tree.query(cent,predicate='intersects')
    own=dict(zip(*d))
    area=sh.area(cap)
    cells={(int(x[id]),int(z[id])):[int(x[id]),int(z[id]),int(own.get(i,-1)),round(float(area[i]))] for i,id in enumerate(ids)}
    fields=['buildings','apartments','noFloors','guessedHeight','airMiss','aptFloors','dong','courtyards','streetTrees','openFacilities','exits','fixtures','portals','highRise','crests','supports']
    mat=np.zeros((len(cells),len(fields)),np.int64)
    values=np.zeros((25,len(fields)),np.int64)
    lookup=np.full((maxz-minz+1,maxx-minx+1),-1)
    lookup[z[ids]-minz,x[ids]-minx]=np.arange(len(ids))
    def count(xy,**columns):
        if not len(xy):return
        points=sh.points(xy)
        p,d=tree.query(points,predicate='within')
        assert len(np.unique(p))==len(p)
        a,b=np.floor(xy[p]/200).astype('i').T
        ci=lookup[b-minz,a-minx]
        assert (ci>=0).all()
        for name,v in columns.items():
            k=fields.index(name)
            w=v if np.isscalar(v) else v[p]
            np.add.at(values[:,k],d,w);np.add.at(mat[:,k],ci,w)
    idx=load('public/seoul-bld-dong/index.json')['tiles']
    for k in keys():
        t=Tile(k)
        if not t.n:continue
        apt=t.kind==1
        dong=np.zeros(t.n,bool)
        dong[[int(i) for i,dongId in idx.get(k,['',{}])[1].items() if dongId]]=True
        count(t.center,buildings=1,apartments=apt,noFloors=t.fl==0,
            guessedHeight=(t.flags&64)>0,airMiss=(t.flags&256)>0,aptFloors=apt&(t.fl>0),
            dong=apt&dong,courtyards=np.diff(t.r)>1,highRise=t.h>=40)
    for f in Path('public/seoul-trees').glob('*_*.json'):
        xy=np.asarray(load(f)['t']).reshape(-1,3)[:,:2];count(xy,streetTrees=1)
    for f in Path('public/seoul-open-fac/tiles').glob('*_*.json'):
        count(np.asarray([row[:2] for rows in load(f).values() for row in rows]),openFacilities=1)
    infra=load('public/seoul-infrastructure/index.json')
    for layer in ['exits','fixtures','portals']:
        count(np.asarray([[p['x'],p['z']] for p in infra[layer]]),**{layer:1})
    ca=load('public/seoul-canopy/index.json')
    for k in ca['tiles']:
        a,b=map(int,k.split('_'))
        d=gzip.decompress(Path('public/seoul-canopy',ca['key'],k+'.bin').read_bytes())
        crowns=np.frombuffer(d,'u1',offset=16).reshape(-1,8)
        xy=crowns[:,:4].copy().view('<u2')+[a*1000+.5,b*1000+.5]
        count(xy,crests=crowns[:,6]<128,supports=crowns[:,6]>=128)
    assert (mat.sum(axis=0)==values.sum(axis=0)).all()
    district=[dict(name=n,area=round(g.area),**dict(zip(fields,row))) for n,g,row in zip(names,geom,values.tolist())]
    poses={}
    for r in load(out/'baseline/qa.json')['shots']:
        p=r['pose']
        j=tree.query(sh.Point(p[4],p[6]),predicate='within')
        if len(j):poses[p[0]]=names[j[0]]
    assert len(set(poses.values()))==25
    rows=[]
    bset=set(keys())
    from cover import read as raster,done
    from functools import lru_cache
    @lru_cache(12)
    def lm(key):return raster(done/(key+'.png'))//16
    summary=Counter()
    for ((i,j),c),row in zip(cells.items(),mat.tolist()):
        key=f'{i//5}_{j//5}'
        x1,z1=(i%5)*200+4,(j%5)*200+4
        window=lm(key)[z1:z1+200,x1:x1+200]
        # 5 m sample grid. Border municipalities outside Seoul must not
        # determine whether a mostly riverside cell looks built up.
        pts=window[2::5,2::5]
        if c[3]<39999:
            grid=np.arange(2.5,200,5)
            pts=pts[sh.contains_xy(city,i*200+grid,j*200+grid[:,None])]
        mix=np.bincount(pts.flatten(),minlength=12)
        urban=round(int(mix[2]+mix[3])*100/max(1,pts.size))
        greens=round(int(mix[5:8].sum()+mix[11])*100/max(1,pts.size))
        water=round(int(mix[10])*100/max(1,pts.size))
        gap=not (row[0]+sum(row[8:12]))
        if gap:
            label='boundary' if c[3]<10000 else 'water' if water>=50 else 'green' if greens>=50 else 'urban' if urban>=25 else 'open'
            summary[label]+=1
        else:label=''
        rows.append(c+row+[int(key in bset),int(key in hd['tiles']),urban,greens,water,label])
    result=dict(gu=district,totals=dict(zip(fields,values.sum(axis=0).tolist())),poses=poses,
        cells=len(cells),empty=int(sum((mat[:,0]+mat[:,8]+mat[:,9]+mat[:,10]+mat[:,11])==0)),
        gaps=dict(summary),area=round(city.area))
    save(out/'audit.json',result)
    save(out/'cells.json',dict(header=['i','j','gu','area']+fields+['bldTile','hdTile','urban','green','water','gap'],rows=rows))
    print(result['totals'],result['area'],result['cells'],result['empty'],result['gaps'])
if __name__=='__main__':run()
