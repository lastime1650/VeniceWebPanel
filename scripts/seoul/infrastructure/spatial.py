"""Source geometry in Seoul map metres. Decode only HD ground polygons, not 3D paint."""
from pathlib import Path
import math,struct,io,gzip,zipfile,json
import numpy as np
from shapely import Polygon,Point,LineString,STRtree,unary_union,box,make_valid
from shapely.ops import transform
from shapely.geometry import shape
from functools import lru_cache
import pyproj,shapefile
root=Path('data/seoul/src')
work=Path('data/seoul/tier4-work')
dest=Path('refs/tier4')
K=111320*math.cos(math.radians(37.5025))
def local(lon,lat):return ((lon-127.115)*K,(37.5025-lat)*110574)
def read(p):return json.loads(Path(p).read_text('utf8'))
def write(p,j):Path(p).write_text(json.dumps(j,ensure_ascii=False,separators=(',',':')),'utf8')
def source(code):
    path=next((root/'ngii/contin5000').glob('*_'+code+'.zip'))
    file=zipfile.ZipFile(path)
    pre=next(k for k in file.namelist() if k.lower().endswith('.dbf'))[:-3]
    args={k:io.BytesIO(file.read(pre+k)) for k in ['dbf','shp','shx']}
    trans=pyproj.Transformer.from_crs(5179,4326,always_xy=True)
    def project(x,y,*z):return local(*trans.transform(np.asarray(x),np.asarray(y)))
    for rec in shapefile.Reader(**args,encoding='cp949',encodingErrors='replace').iterShapeRecords():
        if not rec.shape.points:continue
        geom=transform(project,shape(rec.shape.__geo_interface__))
        yield rec.record.as_dict(),geom if geom.is_valid else make_valid(geom)
def seoul():
    return unary_union([g for _,g in source('G0010000')])
def near_files(x,z,pad):
    for i in range(math.floor((x-pad)/1000),math.floor((x+pad)/1000)+1):
        for j in range(math.floor((z-pad)/1000),math.floor((z+pad)/1000)+1):
            yield f'{i}_{j}'
def poly(r):
    p=Polygon(r[0],r[1:]);return p if p.is_valid else p.buffer(0)
hd=read('public/seoul-hdroads/index.json')
@lru_cache(32)
def terrain(k):
    p=Path(f'public/seoul-hdroads/{k}.bin')
    if not p.exists():return STRtree([]),[]
    s=gzip.decompress(p.read_bytes())
    _,ver,_,x,z,lines,verts,n,rings,nv=struct.unpack_from('<IHHiiIIIII',s)
    assert ver==4
    a=(64+lines*16+(verts-lines)*4+verts*2+3)&~3
    desc=np.frombuffer(s,'<u2',n*2,a).reshape(-1,2)
    lens=np.frombuffer(s,'<u2',rings,a+4*n).astype(np.int32)
    start=(a+4*n+2*rings+3)&~3
    first=np.frombuffer(s,'<u2',2*rings,start).reshape(-1,2)
    delta=np.frombuffer(s,'<i2',2*(nv-rings),start+4*rings).reshape(2,-1).T
    offsets=np.r_[0,lens.cumsum()]
    seq=np.ones(nv,dtype=bool);seq[offsets[:-1]]=False
    q=np.zeros((nv,2),dtype=np.int32);q[seq]=delta
    q=q.cumsum(axis=0)
    q-=np.repeat(q[offsets[:-1]]-first,lens,axis=0)
    pts=q*hd['q']+hd['xoff']+[1000*x,1000*z]
    shapes=[];classes=[];i=0
    for cls,m in desc:
        if cls in (0,1,2) and m and lens[i]>=3:
            r=[pts[offsets[l]:offsets[l+1]] for l in range(i,i+m) if lens[l]>=3]
            shapes.append(poly(r));classes.append(int(cls))
        i+=int(m)
    return STRtree(shapes),classes
@lru_cache(36)
def buildings(k):
    p=Path(f'public/seoul-bld/{k}.bin')
    if not p.exists():return STRtree([])
    s=p.read_bytes();x,z,n,nr,nv=struct.unpack_from('<iiIII',s,8)
    r=np.frombuffer(s,'<u4',n+1,32);v=np.frombuffer(s,'<u4',nr+1,36+4*n)
    pts=np.frombuffer(s,'<i2',2*nv,40+4*(n+nr)).reshape(-1,2)*.05+[x,z]
    return STRtree([Polygon(pts[v[i]:v[i+1]]) for i in r[:-1] if v[i+1]-v[i]>=3])
@lru_cache(40)
def objects(k):
    a=Path('public/seoul-open-fac/tiles/'+k+'.json')
    items=[]
    if a.exists():
        for kind,r in read(a).items():
            extent={'brtShelter':4.8,'busShelter':3.0,'shade':1.55,'taxiShelter':3,'bikeDock':2.45,'elevator':2.3,'lift':1.4,'toilet':2,'lamp':.36,'busPole':.61,'hydrant':.44,'smartPole':.4}.get(kind)
            if extent:
                for row in r:
                    x,z,deg=row[:3]
                    limits={'brtShelter':(-13,13,-2.2,2.2),'busShelter':(-4.4,4.4,-1.6,2.2),'taxiShelter':(-2.4,2.4,-1.4,1.8),'bikeDock':(-.9,min(row[3] if len(row)>3 else 8,10)*.82+.9,-1.3,1.3)}
                    if kind not in limits:
                        items.append(Point(x,z).buffer(2.35 if kind=='shade' else extent,quad_segs=6));continue
                    u,v,w,h=limits[kind]
                    a=math.radians(deg or 0)-(math.pi/2 if kind in ['brtShelter','bikeDock'] else 0)
                    items.append(Polygon([(x+b*math.cos(a)+c*math.sin(a),z-b*math.sin(a)+c*math.cos(a)) for b,c in [(u,w),(u,h),(v,h),(v,w)]]))
    b=Path('public/seoul-hdroads/fac/'+k+'.json')
    if b.exists():
        for t in read(b)['items']:
            if t['t'] in ('B1','C6','C1'):items.append(Point(t['x'],t['z']).buffer(.4,quad_segs=4))
    return STRtree(items)
def site(x,z,r=19):
    area=box(x-r,z-r,x+r,z+r)
    by=[[],[],[],[],[]]
    for k in near_files(x,z,r+3):
        tree,classes=terrain(k)
        for i in tree.query(area):
            a=tree.geometries[i]
            if a.intersects(area):by[classes[i]].append(a.intersection(area))
        tree=objects(k);by[3].extend(tree.geometries[tree.query(area)])
    for k in near_files(x,z,r+105):
        tree=buildings(k);by[4].extend(tree.geometries[tree.query(area)])
    return [unary_union(v).buffer(0) if v else Polygon() for v in by[:3]]+[STRtree(by[3]+by[4])]
def angle(line,pt):
    d=line.project(pt);a=line.interpolate(max(0,d-2));b=line.interpolate(min(line.length,d+2))
    return math.atan2(b.y-a.y,b.x-a.x)
def tangent(g,p):
    boundary=g.boundary
    if boundary.is_empty:return None
    return angle(min(getattr(boundary,'geoms',[boundary]),key=lambda t:t.distance(p)),p)
def unit(t):return np.array([math.cos(t),math.sin(t)])
