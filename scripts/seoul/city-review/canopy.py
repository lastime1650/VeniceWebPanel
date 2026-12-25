"""Derive local canopy crests. Keep source rasters, profiles and stats outside public/.
Run in the batch lane. Publish completed tiles with canopy-publish.py on the public lane.
No fill or random positions. Pixel centres are evaluated on a continuous 1 m map grid
with a 36 m halo, so dividing the result into 1 km files does not split crowns.
"""
from pathlib import Path
import json, sys, math, struct, hashlib, time, ctypes
from functools import lru_cache
import numpy as np
import shapely as sh
import tifffile
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from pyproj import Transformer
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/vegetation','scripts/render']
from spatial import K, read, seoul, buildings
from vsrc import kfs_stands, kfs_group
from atomic_write import atomic_write_bytes,atomic_write_text

out=Path('refs/city-review/canopy')
out.mkdir(exist_ok=True,parents=True)
H=36  # Gaussian (3) + peak (4) + two coverage passes (2 * (6 + 6)) = 31 m
WIDTH=1000
tr=Transformer.from_crs(4326,3857,always_xy=True)
pl=Path('data/seoul/src/meta-chm')
paths=sorted(pl.glob('*.tif'))
class Strips:
    """The local Web Mercator GeoTIFFs use full-width strips. Read each band once."""
    def __init__(self,path):
        self.f=tifffile.TiffFile(path)
        p=self.p=self.f.pages[0]
        assert not p.is_tiled and self.f.geotiff_metadata['ProjectedCSTypeGeoKey']==3857
        self.x,self.y=p.tags['ModelTiepointTag'].value[3:5]
        self.sx,self.sy=p.tags['ModelPixelScaleTag'].value[:2]
    def band(self,X,Y):
        u=np.floor((X-self.x)/self.sx).astype('i4')
        v=np.floor((self.y-Y)/self.sy).astype('i4')
        mask=(v>=0)&(v<self.p.imagelength)
        if not mask.any():return None
        assert u.min()>=0 and u.max()<self.p.imagewidth
        buf=np.zeros((len(Y),len(X)),np.uint8)
        rs=self.p.rowsperstrip
        for k in np.unique(v[mask]//rs):
            ix=np.nonzero(mask&(v//rs==k))[0]
            size=self.p.databytecounts[k]
            if not size:continue
            fh=self.f.filehandle;fh.seek(self.p.dataoffsets[k])
            a=self.p.decode(fh.read(size),int(k))[0].reshape(-1,self.p.imagewidth)
            buf[ix]=a[(v[ix]%rs)[:,None],u[None,:]]
        return buf

def free_ram():
    class Status(ctypes.Structure):
        _fields_=[('length',ctypes.c_ulong),('load',ctypes.c_ulong),('total',ctypes.c_ulonglong),('avail',ctypes.c_ulonglong),('other',ctypes.c_ulonglong*5)]
    s=Status();s.length=ctypes.sizeof(s)
    if sys.platform!='win32' or not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(s)):return math.inf
    return s.avail/2**30

def street_index():
    folder=Path('public/seoul-trees')
    data=[np.asarray(read(folder/(k+'.json'))['t']).reshape(-1,3)[:,:2] for k in read(folder/'index.json')['tiles']]
    return cKDTree(np.concatenate(data))

def forest_index():
    layers=kfs_stands(city.bounds)
    polys=[];forms=[];heights=[]
    for attr,p in layers:
        if attr['nofill']:continue
        polys.append(sh.Polygon(p[0],p[1:]))
        # Mixed and unknown formations keep a generic canopy, never assign a random species.
        group=kfs_group(attr)
        forms.append(3 if group==0 else max(0,group))
        heights.append(attr['h'] or 0)
    return sh.STRtree(polys),np.array(forms,dtype=np.uint8),np.array(heights,dtype=np.uint8)

def tag(px,pz):
    # Stable tie-break for a plateau shared by two tiles.
    u=(px.astype(np.int64)*1597334677)^(pz.astype(np.int64)*3812015801)
    # 20 bits below a float32 interval. The low byte is collision-free in any 16x16 window.
    tag=(((u^(u>>16))&4095)<<8)|((px&15)<<4)|(pz&15)
    return tag/1048576.

@lru_cache(maxsize=135)
def blds(i,j):return buildings(f'{i}_{j}')

def crests(tile,i,j):
    ox=i*WIDTH;oz=j*WIDTH
    v=tile.astype(np.float32)
    sm=ndi.gaussian_filter(v,sigma=1.1,truncate=3.)
    # Locate peaks on the complete map (including the halo), then crop.
    px=ox+np.arange(-H,WIDTH+H)[None,:]
    pz=oz+np.arange(-H,WIDTH+H)[:,None]
    rank=tag(px,pz)
    score=sm.astype(np.float64)+rank*1e-7
    peak=(sm>=2.9)&(v>=3)&(score==ndi.maximum_filter(score,size=9))
    connected=(sm>=2.9)&(v>=3)&(ndi.minimum_filter(tile,size=3)>=2)
    # After smoothing some continuous stands contain just 15 summits/ha. On unclaimed
    # canopy, take a local maximum in the original metre heights. Never grow across soil.
    sampled=peak.copy()
    for _ in range(2):
        eligible=connected&~ndi.maximum_filter(sampled,size=13)
        if not eligible.any():break
        local=np.where(eligible,v+rank*1e-7,-1)
        sampled|=eligible&(local==ndi.maximum_filter(local,size=13))
    ri,ci=np.nonzero(sampled[H:H+WIDTH,H:H+WIDTH]);ri+=H;ci+=H
    x=ci-H+ox+.5;z=ri-H+oz+.5
    keep=sh.contains_xy(city,x,z)
    ri,ci,x,z=[a[keep] for a in [ri,ci,x,z]]
    st={'raw':int(len(x))}
    near=street.query(np.c_[x,z],k=1,distance_upper_bound=4.5)[0]<4.5
    st['street']=int(near.sum())
    ri,ci,x,z=[a[~near] for a in [ri,ci,x,z]]
    pts=sh.points(x,z)
    # Building tiles are assigned by footprint centre, including for features crossing seams.
    coll=np.zeros(len(x),bool)
    for a in range(i-1,i+2):
        for b in range(j-1,j+2):
            ids=np.flatnonzero((np.abs(x-a*WIDTH-500)<660)&(np.abs(z-b*WIDTH-500)<660))
            if not len(ids):continue
            index=blds(a,b)
            if not len(index.geometries):continue
            p,_=index.query(pts[ids],predicate='dwithin',distance=1.45)
            coll[ids[p]]=True
    st['building']=int(coll.sum())
    ri,ci,x,z,pts=[a[~coll] for a in [ri,ci,x,z,pts]]
    # Continuous radial runs, not all high pixels in the window. Stops at 2 m vegetation.
    height=v[ri,ci]
    rays=np.arange(16)*math.pi/8
    radii=np.arange(1,6)
    dx=np.rint(np.cos(rays[:,None])*radii).astype(int)
    dz=np.rint(np.sin(rays[:,None])*radii).astype(int)
    sky=v[ri[:,None,None]+dz,ci[:,None,None]+dx]
    edges=sky>=np.maximum(2,.38*height[:,None,None])
    span=np.logical_and.accumulate(edges,axis=2).sum(axis=2)
    radius=np.maximum(1,np.mean(span,axis=1)+.5)
    form=np.zeros(len(pts),np.uint8);stand=np.zeros_like(form)
    ix,jx=woods[0].query(pts,predicate='within')
    form[ix]=woods[1][jx];stand[ix]=woods[2][jx]
    # Only use a plausible forest stand correction when CHM does not disagree by >6 m.
    hmax=np.where((stand>=height)&(stand<=height+6),stand,height)
    radius=np.minimum(radius,.5*hmax)
    # Keep the measured height and stand estimate separately.
    st['peaks']=int(len(pts));st['forest']=int(len(np.unique(ix)))
    st['forms']=np.bincount(form,minlength=4).tolist()
    shoulder=~peak[ri,ci]
    st['shoulder']=int(shoulder.sum())
    st['crest']=int(len(pts)-shoulder.sum())
    st['high']=int(np.count_nonzero(height>=8))
    # Each record is x,z integer metres inside 1 km tile (centre offset +.5),
    # pixel height in metres, radius in decimetres, crown group, stand height in metres.
    rows=np.zeros((len(pts),8),np.uint8)
    rows[:,:4].view('<u2')[:]=np.c_[ci-H,ri-H]
    rows[:,4]=np.clip(height,0,40)
    rows[:,5]=np.rint(radius*10)
    rows[:,6]=form|(shoulder.astype(np.uint8)<<7)
    rows[:,7]=stand
    return rows.tobytes(),st

if __name__=='__main__':
    source=hashlib.sha256(Path(__file__).read_bytes())
    for p in paths+[Path('public/seoul-bld/index.json'),Path('public/seoul-trees/index.json'),Path('data/seoul/src/kfs/x/11.shp'),Path('data/seoul/src/kfs/x/11.dbf')]:
        source.update(str((p.name,p.stat().st_mtime_ns,p.stat().st_size)).encode())
    key=source.hexdigest()[:12]
    work=out/key;work.mkdir(exist_ok=True)
    city=seoul();sh.prepare(city)
    xmin,zmin,xmax,zmax=[math.floor(q/WIDTH) for q in city.bounds]
    files=[Strips(p) for p in paths]
    street=street_index();woods=forest_index()
    started=time.monotonic();stats={}
    print('source',key,'extent',city.bounds,'street records',street.n,flush=True)
    for j in range(zmin,zmax+1):
        tasks=[]
        for i in range(xmin,xmax+1):
            if not city.intersects(sh.box(i*WIDTH,j*WIDTH,(i+1)*WIDTH,(j+1)*WIDTH)):continue
            name=f'{i}_{j}';p=work/(name+'.json');b=work/(name+'.bin')
            if p.exists() and b.exists() and b.stat().st_size==read(p)['peaks']*8:
                stats[name]=read(p);continue
            tasks.append(i)
        if not tasks:continue
        left,right=min(tasks),max(tasks)
        xx=np.arange(WIDTH*left-H,WIDTH*(right+1)+H)+.5
        zz=np.arange(WIDTH*j-H,WIDTH*(j+1)+H)+.5
        # pyproj requires two arrays of equal length; longitude and latitude are separable here.
        X=tr.transform(127.115+xx/K,np.full(len(xx),37.5025))[0]
        Y=tr.transform(np.full(len(zz),127.115),37.5025-zz/110574)[1]
        band=np.zeros((len(zz),len(xx)),np.uint8)
        for f in files:
            value=f.band(X,Y)
            if value is not None:np.maximum(band,value,out=band)
        for i in tasks:
            if free_ram()<2.0:raise SystemExit('Stopped at tile boundary, resume with same command.')
            name=f'{i}_{j}';a=(i-left)*WIDTH
            data,st=crests(band[:,a:a+WIDTH+2*H],i,j)
            atomic_write_bytes(work/(name+'.bin'),data)
            atomic_write_text(work/(name+'.json'),json.dumps(st))
            stats[name]=st
        print(j,'tiles',len(stats),'peaks',sum(v['peaks'] for v in stats.values()),'seconds',round(time.monotonic()-started,1),flush=True)
    totals={s:sum(r[s] for r in stats.values()) for s in ('raw','peaks','crest','shoulder','street','building','forest','high')}
    assert totals['raw']==totals['peaks']+totals['street']+totals['building']
    summary=dict(key=key,tiles=stats,totals=totals,forms=np.sum([r['forms'] for r in stats.values()],axis=0).tolist(),sources=[p.name for p in paths])
    atomic_write_text(out/'summary.json',json.dumps(summary,ensure_ascii=False,indent=2))
    print(totals)
