"""Restore only multi-lane centre lines inside a measured ground road with no HD paint.
Run from project root with data/seoul/tier4-work/lib on PYTHONPATH."""
import math, json, io, sys, struct, zipfile, runpy
from functools import lru_cache
from pathlib import Path
import numpy as np
import shapefile, pyproj, shapely
from shapely import LineString, Point, STRtree
sys.path.insert(0,'scripts/seoul/infrastructure')
from spatial import local, root, terrain, near_files, write
runs=runpy.run_path('scripts/seoul/city-review/network-portals.py')['runs']

def centers():
    file=zipfile.ZipFile(next(root.glob('ngii/contin5000/*A002*')))
    pre=next(k for k in file.namelist() if k.lower().endswith('.dbf'))[:-3]
    reader=shapefile.Reader(**{k:io.BytesIO(file.read(pre+k)) for k in ['shp','shx']})
    raw=file.read(pre+'dbf')
    n,header,stride=struct.unpack_from('<IHH',raw,4)
    fields,offset={},1
    for index in range(32,header-1,32):
        name=raw[index:index+11].split(b'\x00')[0].decode('ascii')
        fields[name]=(offset,raw[index+16])
        offset+=raw[index+16]
    def col(k):
        o,length=fields[k]
        return np.ndarray((n,),dtype=f'S{length}',buffer=raw,offset=header+o,strides=(stride,))
    lanes=col('RDLN').astype(int); width=col('RVWD').astype(float)
    qual=(lanes>=4)&(lanes<=10)&(lanes%2==0)&(width>lanes*2.65)&(width<lanes*5)&(col('ONSD')==b'ITH002')
    tr=pyproj.Transformer.from_crs(5179,4326,always_xy=True)
    for i in np.flatnonzero(qual):
        shape=reader.shape(int(i))
        if len(shape.parts)!=1 or len(shape.points)<2:continue
        xy=np.c_[local(*tr.transform(*np.array(shape.points).T))]
        ln=LineString(xy)
        if ln.length>=35:
            yield ln,int(lanes[i]),float(width[i]),col('DVYN')[i].decode('ascii'),col('UFID')[i].decode('ascii')

@lru_cache(12)
def paint(k):
    data=runs(k)
    if data is None:return STRtree([])
    _,xy,idx,inside=data
    if len(idx)<2:return STRtree([])
    return STRtree(shapely.linestrings(xy,indices=np.repeat(np.arange(len(idx)-1),np.diff(idx))))

def clear(x,z,r):
    p=Point(x,z)
    return all(not len(paint(k).query(p,predicate='dwithin',distance=r)) for k in near_files(x,z,r+.3))

def ground(x,z):
    tree,classes=terrain(str(math.floor(x/1000))+'_'+str(math.floor(z/1000)))
    return any(classes[i]==0 for i in tree.query(Point(x,z),predicate='intersects'))

def available(ln,s,r):
    p=ln.interpolate(s)
    if not clear(p.x,p.y,r+5):return False
    q=ln.interpolate(s+.5)
    x,z=p.x,p.y
    m=math.atan2(q.y-z,q.x-x)
    return all(ground(x-math.sin(m)*d,z+math.cos(m)*d) for d in (-r,0,r))

def points(ln,f,t):
    offsets=np.linspace(f,t,1+math.ceil((t-f)/4))
    xs=[ln.interpolate(s).coords[0] for s in offsets]
    return [[round(x,2),round(z,2)] for x,z in LineString(xs).simplify(.04).coords]

def main():
    rows=[]
    check={}
    for ln,n,width,div,id_ in sorted(centers(),key=lambda q:q[0].bounds):
        if ln.distance(Point(-803.7,2856.25))<30:continue
        r=min(3.35*n/2,width*.5-1.4)
        if div=='CSU001' or r/n<1.34:continue
        if not any(clear(*ln.interpolate(s).coords[0],r+6) for s in np.arange(13,ln.length-7,20)):continue
        start=None
        for s in np.arange(9,ln.length,4):
            if s<ln.length-6 and available(ln,s,r+.55):
                if start is None:start=s
            else:
                if start is not None and s-start>=32:
                    rows.append([n,round(r,2),points(ln,start,s-4)])
                    check.setdefault(id_.strip(),[]).append([int(start),int(s-4)])
                start=None
    # N3L_A0020000 DRZO7A, DRZO58, DRZO69, DRZNKM. OSM 522332637
    # (8 lanes) and Jan 2026 survey show an undivided map polygon but an
    # actual steel centre barrier and opposing travel directions.
    bam=LineString([(-852.2153,2555.4305),(-796.3267,2847.2679),(-795.3927,2852.1477),
                    (-794.0974,2858.0332),(-782.2,2912.12)])
    a=bam.project(Point(-803.72,2856.25))
    ok=[s for s in np.arange(5,bam.length,1) if available(bam,s,13.66)]
    s0,s1=math.floor(a),math.ceil(a)
    assert s0 in ok and s1 in ok
    while s0-1 in ok:s0-=1
    while s1+1 in ok:s1+=1
    guide=points(bam,s0,s1)
    report=dict(extra=len(rows),sources=check,bam=guide,osm=522332637,
        photo='refs/roadview/rapid/gangnam/b5eZIEjK4GHwYBEMNF7R4w/meta.json',
        length=round(sum(LineString(r[2]).length for r in rows)+s1-s0,1))
    write('refs/city-review/network-markings.json',report)
    print(report['extra'],guide,report['length'])
    ts='// scripts/seoul/city-review/network-markings.py · NGII A002 centre lines lacking HD B2\n'
    ts+='export const bamGuide:number[][]='+json.dumps(guide)+';\n'
    ts+='export const fallbackLanes:[number,number,number[][]][]='+json.dumps(rows,separators=(',',':'))+';\n'
    Path('src/character/world/seoul/roadGaps.ts').write_text(ts,'utf8')
if __name__=='__main__':main()
