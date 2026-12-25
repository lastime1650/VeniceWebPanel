"""Rebuild apartment landscape by 1 km tiles with a 64 m halo. Local work only.
Usage: garden-bake.py [--pilot]. Data confirmation and publication are separate.
"""
from importlib import import_module
from collections import defaultdict,Counter
from functools import lru_cache
from pathlib import Path
import gzip,struct,json,math,hashlib,time,sys
import cv2, numpy as np, shapely as sh
from scipy import ndimage as nd
from scipy.spatial import cKDTree
geo=import_module('garden-geometry')
from spatial import local,read,near_files
from atomic_write import atomic_write_bytes,atomic_write_text
cv2.setNumThreads(1)
H=64
N=1000+H*2
pilot=[(-1,0),(-3,-2),(-10,-1),(-5,-11),(2,-3),(-12,1),(-11,-1),(-9,-2),(1,-3)]
entrances=geo.root/'entrance-nodes.json'
profiles=read(geo.root/'profiles-evidence.json')['entries']
entryList=defaultdict(list)
for tile,n,edge,u,code,*_ in profiles:
    if n not in geo.hidden.get(tile,()):entryList[tile].append((n,edge,u,code))
smallTrees=Path('public/seoul-cover/low.json')
low=defaultdict(list)
for row in read(smallTrees).values():
    for x,z,h in np.array(row).reshape(-1,3):
        low[f'{math.floor(x/1000)}_{math.floor(z/1000)}'].append((x,z))
revision=Path(__file__).read_bytes()+geo.stamp.encode()+entrances.read_bytes()+repr(profiles).encode()+smallTrees.read_bytes()
ver=hashlib.sha256(revision).hexdigest()[:12]
folder=geo.work/ver
folder.mkdir(exist_ok=True,parents=True)
canopy=Path('public/seoul-canopy')/read('public/seoul-canopy/index.json')['key']
surveyFolder=Path('data/seoul/city-work/cover1/tiles')
gt=Path('public/seoul-trees')
infra=read('public/seoul-infrastructure/index.json')
def infrastructure():
    fixed=[sh.Point(x,z).buffer(3 if use=='main' else 2.55,quad_segs=5)
           for x,z,use,_ in read(entrances)['nodes']]
    for k in ('exits','portals','under','fixtures'):
        for q in infra[k]:
            r=3
            if k=='exits':r=max(4,q['length']+2)
            if k=='portals':r=max(8,q['width']+1)
            if k=='under':r=max(9,q['w'])
            if k=='fixtures':r=max(1.5,q['length'])
            fixed.append(sh.Point(q['x'],q['z']).buffer(r,quad_segs=6))
    for q in infra['walls']:
        if len(q['p'])>1:fixed.append(sh.LineString(q['p']).buffer(.66))
    # Runtime replica and the hand-matched school-zone perimeter take precedence.
    fixed += [sh.Point(*local(127.0345,37.4842)).buffer(125),sh.box(-9056,-898,-8991,-824)]
    # 8 Jin-hwangdo and 20 Maple. Stone terrace and the parking canopy have their
    # own shrub beds, separate from the generic garden inference.
    wall=np.array([[2607.5,-2518],[2583.05,-2462]])
    fixed.append(sh.Polygon(np.vstack([wall,wall[::-1]-np.array([.91645,.40013])*7])).buffer(.91))
    fixed.append(sh.LineString([(-9046,-944.8),(-9025.5,-928.6)]).buffer(5.3))
    return sh.STRtree(fixed)
fixed=infrastructure()

@lru_cache(48)
def approach(k):
    out=[]
    if entryList.get(k):
        t=geo.Tile(k)
        for i,edge,offset,code in entryList[k]:
            if i>=t.n:continue
            p=sh.Polygon(t.outer(i))
            v=np.asarray(p.exterior.coords)
            if edge>=len(v)-1:continue
            a,b=v[edge:edge+2]
            if not p.exterior.is_ccw:a,b=b,a
            axis=(b-a)/max(1e-4,np.linalg.norm(b-a))
            pt=a+axis*(offset*.01);normal=np.array([axis[1],-axis[0]])
            out.append(sh.LineString([pt,pt+normal*(4.3 if code<=2 else 3.5)]).buffer(1.86,quad_segs=4))
    return sh.STRtree(out)

@lru_cache(33)
def labels(i,j):
    f=surveyFolder/f'{i}_{j}.png'
    if not f.exists():return None
    a=cv2.imread(str(f),cv2.IMREAD_GRAYSCALE)
    assert a.shape==(1008,1008)
    return a[4:-4,4:-4]//16

@lru_cache(36)
def treePts(k):
    f=gt/(k+'.json')
    st=np.array(read(f)['t'],dtype=float).reshape(-1,3)[:,:2] if f.exists() else np.empty((0,2))
    if k in low:st=np.vstack([st,np.array(low[k])])
    f=canopy/(k+'.bin')
    peaks=np.empty((0,3))
    if f.exists():
        raw=gzip.decompress(f.read_bytes())
        i,j=map(int,k.split('_'))
        a=np.frombuffer(raw,'u1',offset=16).reshape(-1,8)
        p=a[:,:4].copy().view('<u2').astype(int)+[i*1000,j*1000]+np.array([.5,.5])
        peaks=np.c_[p,a[:,5]*.1]
    return st,peaks

def inside(grid): return grid[H:-H,H:-H]
def dist(g):
    return cv2.distanceTransform((g==0).astype('u1'),cv2.DIST_L2,5)
def zero():return np.zeros((N,N),'u1')
def mask(g):return (g!=0)
def pixel(a,offset):
    return np.rint((np.asarray(a)[:,:2]-offset)*16).astype('i4')
def raster(g,out,offset,val=1,radius=0):
    if g.geom_type=='Polygon':
        rings=[pixel(r.coords,offset) for r in [g.exterior,*g.interiors]]
        cv2.fillPoly(out,rings,val,shift=4)
    elif g.geom_type=='Point':
        x,y=pixel(g.coords,offset)[0]
        cv2.circle(out,(int(x),int(y)),int(max(radius,.36)*16),val,-1,shift=4)
    elif g.geom_type in ('LineString','LinearRing'):
        a=pixel(g.coords,offset)
        cv2.polylines(out,[a],False,val,max(1,round(radius*2)),shift=4)
    else:
        for part in g.geoms:raster(part,out,offset,val,radius)

def plots(i,j):
    x=i*1000-H;z=j*1000-H;off=np.array([x+.5,z+.5])
    bb=sh.box(x,z,x+N,z+N)
    fields=defaultdict(zero)
    count=Counter()
    candidates=parcels.query(bb,predicate='intersects')
    polys=[]
    for k in sorted(candidates,key=lambda k:sites[k][0]):
        g=parcels.geometries[k];typ=sites[k][0]
        raster(g,fields['est'],off,typ)
        if typ==1 and sites[k][-1]:raster(g,fields['recent'],off)
        if typ>=2:polys.append(g)
    regions=sh.STRtree(polys)
    blockers=[]
    routes=[];pavers=[]
    hard=fields['hard'];present=fields['present'];trunks=fields['trunks']
    block=fields['built'];heightMap=fields['cover']
    # Input cells are selected with a separate 270 m guard for long buildings
    # and features whose storage tile is determined by a centroid.
    for ni in range(i-1,i+2):
        for nj in range(j-1,j+2):
            k=f'{ni}_{nj}'
            label=labels(ni,nj)
            if label is not None:
                a,b=max(x,ni*1000),max(z,nj*1000);c,d=min(x+N,ni*1000+1000),min(z+N,nj*1000+1000)
                heightMap[b-z:d-z,a-x:c-x]=label[b-nj*1000:d-nj*1000,a-ni*1000:c-ni*1000]
            s,peaks=treePts(k)
            select=lambda v:v[(v[:,0]>x-8)&(v[:,0]<x+N+8)&(v[:,1]>z-8)&(v[:,1]<z+N+8)]
            for v in (select(s),select(peaks)):
                for row in v:
                    a,b=np.rint((row[:2]-off)*16).astype(int)
                    cv2.circle(present,(int(a),int(b)),int((max(2.25,row[2]) if len(row)==3 else 3.65)*16),1,-1,shift=4)
                    cv2.circle(trunks,(int(a),int(b)),18,1,-1,shift=4)
            geo.src.memory()
            blds,isTower,isNew=geo.current(k)
            for idx in blds.query(bb):
                g=blds.geometries[idx]
                raster(g,block,off,2 if isTower[idx] else 1)
                blockers.append((g,.72))
            terrain,types=geo.terrain(k)
            for idx in terrain.query(bb):
                g=terrain.geometries[idx]
                raster(g,fields['hd'],off)
                blockers.append((g,.05))
            obj=geo.objects(k)
            for idx in obj.query(bb):
                g=obj.geometries[idx];raster(g,hard,off);blockers.append((g,.75))
            doors=approach(k)
            for idx in doors.query(bb):
                g=doors.geometries[idx];raster(g,hard,off);blockers.append((g,.55))
    for idx in fixed.query(bb):
        g=fixed.geometries[idx]
        raster(g,hard,off)
        blockers.append((g,.55))
    for kind,r,g,fid in geo.features(bb.bounds):
        if g.is_empty:continue
        if kind=='net':
            if len(regions.query(g)):routes.append(g)
            continue
        if kind=='walkPaver':
            if len(regions.query(g)):pavers.append((g,min(2.25,r)))
            else:blockers.append((g,max(1.8,r+.55)))
            raster(g,fields['walk'],off,1,r)
            continue
        if kind=='tree':
            raster(g,present,off,1,3.65);raster(g,trunks,off,1,1.1);blockers.append((g,.7))
        elif kind in ('entry','fixture','fence','play','water','other','plaza','parking'):
            raster(g,hard,off,1,r)
            blockers.append((g,max(.25,r)))
        else:
            raster(g,fields[kind],off,1,r)
            if kind in ('walk','drive','artery'):blockers.append((g,max(r+.55,1.8)))
    tiles=walks(routes,pavers,regions,blockers,fields['net'],off,i,j,bb,count)
    for g,r in pavers:blockers.append((g,max(1.8,r+.55)))
    return fields,tiles,count,blockers

def walks(routes,pavers,sitesTree,blockers,grid,off,i,j,bb,count):
    # Keep OSM ribbons and HD decks. Add only the uncovered portions of dedicated
    # municipal pedestrian links in a verified residential parcel, clipped at entrances.
    if not routes and not pavers:return np.empty((0,6),'<u2')
    tree=sh.STRtree([b[0] for b in blockers]);pieces=[]
    for segment,r,municipal in [(g,r,False) for g,r in pavers]+[(g,.95,True) for g in routes]:
        ids=sitesTree.query(segment,predicate='intersects')
        if not len(ids):continue
        f=segment.buffer(r,quad_segs=3).intersection(sh.union_all(sitesTree.geometries[ids])).intersection(bb)
        if f.is_empty or f.area<2:continue
        cuts=[]
        for k in tree.query(f.buffer(14)):
            shape,r=blockers[k]
            if shape.distance(f)<r:
                cuts.append(shape.intersection(f.envelope.buffer(r+4)).buffer(r,quad_segs=3))
        if cuts:f=f.difference(sh.union_all(cuts))
        for g in sh.get_parts(f):
            if g.geom_type=='Polygon' and g.area>=3.5:
                pieces.append(g)
                if municipal:count['municipalM2']+=round(g.intersection(sh.box(i*1000,j*1000,i*1000+1000,j*1000+1000)).area,2)
    if not pieces:return np.empty((0,6),'<u2')
    ground=sh.union_all(pieces).simplify(.075)
    blockers.append((ground,.26))
    raster(ground,grid,off)
    if ground.is_empty:return np.empty((0,6),'<u2')
    ox=i*1000;oz=j*1000
    merged=[]
    # Split before quantising so no triangle belongs to two 200 m chunks.
    for ip in range(5):
        for jp in range(5):
            x0=ox+ip*200;z0=oz+jp*200
            region=sh.box(x0,z0,x0+200,z0+200)
            if not ground.intersects(region):continue
            part=ground.intersection(region)
            if part.is_empty:continue
            for p in sh.get_parts(part):
                if p.geom_type!='Polygon' or p.area<.030:continue
                count['paverM2']+=round(p.area,2)
                p=sh.segmentize(p,2.35)
                for tri in sh.get_parts(sh.constrained_delaunay_triangles(p)):
                    pts=np.rint((np.asarray(tri.exterior.coords)[:3]-[ox,oz])*10).astype('i4')
                    a,b,c=pts
                    area=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
                    if area: merged.append(pts[[0,2,1]] if area>0 else pts)
    return np.array(merged,'<u2').reshape(-1,6)

def noise(x,z,seed):
    # Geometry positions are stable across tile cuts. Use the same value for a given map cell.
    with np.errstate(over='ignore'):
        n=(np.asarray(x).astype('u4')*np.uint32(0x9e3779b9))^(np.asarray(z).astype('u4')*np.uint32(0x3f7a1c85))^np.uint32(seed)
        n=(n^(n>>16))*np.uint32(0x7feb352d)
        n=(n^(n>>15))*np.uint32(0x846ca68b)
        return ((n^(n>>16))&0x7fffff).astype('f')*(1./8388608.)

def local_maxima(score,r):
    peak=(score>0)&(score==nd.maximum_filter(score,size=r*2+1))
    return np.where(peak)

def emit_points(fields,site,green,source,score,x0,z0,blockers,stats):
    # 1 m raster candidates, followed by exact checks on original GIS footprints.
    X=x0+np.arange(N)[None,:]; Z=z0+np.arange(N)[:,None]
    cover=fields['cover']; planted=fields['present']
    walk=fields['walk']|fields['net']; route=walk|fields['drive']
    pathDistance=dist(route)
    building=dist(fields['built'])
    limits=fields['hard']|fields['built']|fields['hd']|route|fields['artery']
    limits[(site==0)|(cover==10)|(cover==11)]=1
    openDist=dist(limits)
    row=fields['treeRow']>0
    hedge=(fields['hedge']|fields['scrub']|fields['flower'])>0
    trunkDist=dist(fields['trunks'])
    clearance=np.minimum(np.minimum(openDist-.69,dist(planted)-.53),building-1.04)
    valid=(green>0)&(clearance>=1.54)&(building>3.6)&(trunkDist>=4.85)&(pathDistance>=2.8)&~hedge
    v=noise(X,Z,17291)
    # A planted run follows its mapped source. Elsewhere only infer planting inside eligible patches.
    grove=(.52*np.sin(.113*X+.074*Z)+.38*np.sin(-.087*X+.167*Z)+.22*np.cos(.248*Z+.082*X)).astype('f')
    weight=1+.14*grove+.23*np.minimum(8,clearance)/8+.58*row+.112*(score==2)
    rank=np.where(valid,weight*v,-1).astype('f')
    tz,tx=local_maxima(rank,4)
    th=zero();th[tz,tx]=1
    distanceTree=dist(th)
    # Select low planting near real paths, building edges and mapped flowerbeds.
    band=((pathDistance<=4.9)&(pathDistance>=1.1))|((building<5.8)&(building>=1.7)&(site>=2))
    edge=band|hedge|((source==4)&(openDist<7.4)&(grove>.04))
    bed=(green>0)&edge&(openDist>1.35)&(trunkDist>=1.9)&(distanceTree>=2)&(building>=1.95)
    shrubs=np.where(bed,noise(X,Z,194111)*(.82+.9*hedge+.22*(pathDistance<=3.5)),-1).astype('f')
    qz,qx=local_maxima(shrubs,2)
    # Keep only this tile's candidates. Neighbouring crowns are used above even when across a boundary.
    tz,tx=np.r_[tz,qz],np.r_[tx,qx]
    keep=(tz>=H)&(tz<1000+H)&(tx>=H)&(tx<1000+H)
    tz,tx=tz[keep],tx[keep]
    x=x0+tx;z=z0+tz
    n=len(x)
    stats['candidateCount']=n
    if not n:return np.empty((0,8),'u1')
    def at(m):return m[tz,tx]
    tree=at(th)>0
    sec=at(source)
    V=noise(x,z,36107);W=noise(x,z,730327)
    mix=np.clip(.5+.24*at(grove)+.48*(W-.5),0,1)
    # Model labels are crown shapes, not a survey of individual species.
    typ=np.select([mix<.19,mix<.47,mix<.65,mix<.85],[1,0,4,2],default=3)
    typ[(sec==4)&(at(grove)<-.38)]=1
    typ=np.where(at(row),2,typ)
    typ=np.where(tree,typ,np.where(at(fields['flower'])>0,7,np.where(at(hedge),6,5)))
    # Taller groups are backed off from facades. Use modest widths on road edges.
    w0=np.minimum(2*at(clearance)-.35,3.4+2.8*W)
    tall=4.55+3.25*V+1.07*at(grove)+.26*np.minimum(6,at(clearance))
    tall=np.where(sec==4,tall*.9,tall)
    tall=np.clip(tall,3.8,11.8)
    ratio=np.take(np.array([.8,.69,.52,.39,.68,.6,.6,.6]),typ)
    width=np.where(tree,np.minimum(w0,ratio*tall),np.minimum(1.5*at(openDist)-.65,1.1+1.05*W))
    heights=np.where(tree,tall,np.where(typ==7,.26+.22*V,.37+.5*V))
    # Candidate safety is checked against unrounded vectors. No shifts on collision.
    pts=sh.points(x+.5,z+.5)
    good=(width>=.7)&(heights>=.2)
    if blockers:
        obs=sh.STRtree([g for g,r in blockers]);padding=np.array([r for g,r in blockers])
        ids,js=obs.query(pts,predicate='dwithin',distance=float(padding.max())+3.6)
        if len(ids):
            mins=sh.distance(pts[ids],obs.geometries[js])
            collision=mins<np.maximum(.1,width[ids]*.5)+padding[js]+.08
            good[ids[collision]]=False
    stats['rejectedVector']=int((~good).sum())
    # Hard bound on arithmetic equality when two hash scores coincide.
    pair=cKDTree(np.c_[x,z]).query_pairs(2,p=np.inf)
    for a,b in pair:
        if good[a] and good[b]:
            good[b if tree[a] else a]=False
    width=np.clip(np.rint(width*10),7,95)
    heights=np.clip(np.rint(heights*10),2,156)
    rows=np.zeros((n,8),'u1')
    rows[:,:4].view('<u2')[:]=np.c_[(tx-H)*10+5,(tz-H)*10+5]
    rows[:,4]=heights;rows[:,5]=width;rows[:,6]=typ;rows[:,7]=sec
    return rows[good]

def bake(i,j):
    x0=i*1000-H;z0=j*1000-H
    F,mesh,stats,blockers=plots(i,j)
    l3=F['cover'];site=F['est']
    garden=(F['grass']|F['wood']|F['scrub']|F['flower']|F['hedge']|F['treeRow'])>0
    hard=(F['hard']|F['hd']|F['built']|F['artery'])>0
    paths=F['net']|F['walk']
    allRoads=paths|F['drive']
    plot=(site>0)&~hard&(l3>0)&(l3<9)
    renewal=(site==4)|((site==1)&(F['recent']>0))
    fresh=plot&renewal&(l3==8)
    original=(l3==5)|(l3==6)
    canChange=plot&((site>=2)|garden|original|fresh)
    # Re-open the yards of occupied developments whose 2024 image still shows a worksite.
    # Keep the boundary and all access corridors paved. Approximate green islands between
    # houses by distances, without copying a construction-stage ground texture.
    envelope=dist(F['built']); path=dist(allRoads)
    limit=dist((~renewal).astype('u1'))
    xx=x0+np.arange(N,dtype='f')[None,:];zz=z0+np.arange(N,dtype='f')[:,None]
    edgeWidth=12.8+2.1*np.sin(xx*.131+zz*.098)+1.25*np.cos(zz*.225-xx*.168)
    inferred=fresh&(envelope>2.74)&(path>1.62)&(limit>1.6)&((envelope<edgeWidth)|(path<9.25))
    green=(canChange&(allRoads==0)&(original|garden|inferred))
    reason=np.select([F['treeRow']>0,garden,original,inferred],[1,2,3,4],default=0).astype('u1')
    source=np.where(green,reason,0)
    stats['freshAvailableM2']=int(inside(fresh).sum())
    stats['newGreenM2']=int(inside(green&(source==4)).sum())
    stats['measuredGreenM2']=int(inside(green&(source<=3)).sum())
    stats['walkM2']=int(inside(canChange&(paths>0)).sum())
    stats['driveM2']=int(inside(canChange&(F['drive']>0)).sum())
    stats['estatesM2']=int(inside(site>1).sum())
    hasGreen=bool(inside(green).any())
    rows=emit_points(F,site,green,source,reason,x0,z0,blockers,stats) if hasGreen else np.empty((0,8),'u1')
    # 2.5m shared vertices. The existing cover owns the source tile; these are material deltas only.
    # Constructed apron = grey paver (.33), path = pale block (.42), service route = asphalt (.9).
    turf=green.astype('f')
    changed=(canChange&(garden|fresh|(allRoads>0)))|green
    influence=np.zeros_like(l3)
    if len(rows):
        positions=rows[:,:4].copy().view('<u2').astype('i4')//10+H
        for (u,v),r,k in zip(positions,rows[:,5],rows[:,6]):
            cv2.circle(influence,(u,v),max(1,int(r)//20),124 if k<5 else 57,-1)
    shade=cv2.GaussianBlur(influence,(7,7),1.25)
    # Same local material weights are emitted once per vertex even where four chunks touch.
    p=np.arange(401,dtype='f')*2.5+H-.5
    grid=np.meshgrid(p,p)
    def sample(m):
        return cv2.remap(cv2.GaussianBlur(m.astype('f'),(7,7),.87),*grid,cv2.INTER_LINEAR)
    alpha=sample(changed)
    greenMix=sample(turf)
    driveMix=sample((F['drive']>0)&canChange)
    walkMix=sample((paths>0)&canChange)
    shadow=sample(shade)
    # No per-tile tree shade on the rim: adjacent tiles have their own point sets.
    shadow[:4]=0;shadow[-4:]=0;shadow[:,:4]=0;shadow[:,-4:]=0
    opacity=np.minimum(1,alpha*1.18)
    ratio=greenMix/np.maximum(.002,alpha)
    red=np.clip(np.rint(240*ratio),0,240).astype('u1')
    blue=np.clip(np.rint((1-ratio)*(82+148*driveMix+20*walkMix)),0,240).astype('u1')
    occupied=(alpha>.12)&((sample(canChange)>.34))
    zz,xx=np.where(occupied)
    edits=np.empty((len(zz),8),'u1')
    edits[:,:4].view('<u4')[:,0]=zz*401+xx
    edits[:,4]=red[zz,xx]; edits[:,5]=blue[zz,xx]
    edits[:,6]=np.rint(opacity[zz,xx]*250)
    edits[:,7]=np.rint(shadow[zz,xx])
    stats['vertices']=len(edits);stats['triangles']=len(mesh)
    stats['trees']=int(np.count_nonzero(rows[:,6]<5))
    stats['shrubs']=len(rows)-stats['trees']
    stats['sources']=np.bincount(rows[:,7],minlength=5).tolist()
    stats['models']=np.bincount(rows[:,6],minlength=8).tolist()
    header=struct.pack('<4siiIIIII',b'SCG1',i,j,len(edits),len(rows),len(mesh),250,0)
    raw=header+edits.tobytes()+rows.tobytes()+mesh.tobytes()
    data=gzip.compress(raw,compresslevel=4,mtime=0)
    stats['bytes']=len(data)
    return data,dict(stats)

def setup(expected):
    global sites,parcels
    if expected!=ver:raise RuntimeError('garden inputs changed during worker startup')
    _,sites,parcels,_=geo.load_sites()

def job(ij):
    i,j=ij
    geo.src.memory()
    k=f'{i}_{j}';p=folder/(k+'.bin');t=folder/(k+'.json')
    if not p.exists() or not t.exists() or p.stat().st_size!=read(t)['bytes']:
        raw,stats=bake(i,j)
        atomic_write_bytes(p,raw)
        atomic_write_text(t,json.dumps(stats))
    return k,read(t)

def main():
    global sites,parcels
    meta,sites,parcels,active=geo.load_sites()
    requested=pilot if '--pilot' in sys.argv else sorted(active,key=lambda p:(p[1],p[0]))
    if '--tiles' in sys.argv:
        requested=[tuple(map(int,k.split('_'))) for k in sys.argv[sys.argv.index('--tiles')+1:]]
    print('base',geo.stamp,'version',ver,'jobs',len(requested),flush=True)
    out={};start=time.time()
    pool=None
    if len(requested)>20 and '--serial' not in sys.argv:
        from concurrent.futures import ProcessPoolExecutor
        pool=ProcessPoolExecutor(2,initializer=setup,initargs=(ver,))
    results=pool.map(job,requested,chunksize=6) if pool else map(job,requested)
    for ix,(k,stats) in enumerate(results):
        out[k]=stats
        if len(requested)<15:print(k,out[k],round(time.time()-start,1),flush=True)
        elif ix%25==0:print(ix,k,'trees',sum(q['trees'] for q in out.values()),'time',round(time.time()-start,1),flush=True)
    if pool:pool.shutdown()
    snapshot=dict(key=ver,inventory=meta,tiles=out)
    mode='snapshot' if len(requested)==len(active) else 'pilot'
    atomic_write_text(geo.work/(mode+'.json'),json.dumps(snapshot,ensure_ascii=False,indent=2))
    print('completed',len(out),'in',round(time.time()-start,1),flush=True)

if __name__=='__main__':main()
