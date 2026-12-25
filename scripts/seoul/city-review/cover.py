"""1 m land-cover classes plus building contact shading. Run from repository root.
Stages 1 and 2 write only into data/. The publish step holds the public lock.
"""
import sys,math,ctypes,gzip
sys.path[:0]=['scripts/render','scripts/seoul/infrastructure']
from spatial import source,local
from stock import *
import cv2,pyproj,shapefile
from atomic_write import atomic_write_bytes,atomic_write_text
cache=Path('data/seoul/city-work/cover1')
sheets=cache/'sheets'
done=cache/'tiles'
dest=Path('public/seoul-cover')
PAD=4
side=1000+2*PAD
cv2.setNumThreads(1)
def memory():
    if sys.platform=='win32':
        status=(ctypes.c_uint32*16)()
        status[0]=64
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(status) and status[4]+status[5]*2**32<2000000000:
            raise SystemExit('Low free memory. Rerun to resume at last completed sheet/tile.')
def encode(img):
    ok,buf=cv2.imencode('.png',img,[cv2.IMWRITE_PNG_COMPRESSION,3]);assert ok
    return buf.tobytes()
def read(p):return cv2.imdecode(np.frombuffer(p.read_bytes(),'u1'),cv2.IMREAD_UNCHANGED)
def district_tiles():
    from shapely import box,intersects,prepare,union_all
    city=union_all([g for r,g in source('G0100000') if r['BJCD'].startswith('11')])
    prepare(city)
    a,b,c,d=city.bounds
    return set(keys())|{f'{i}_{j}' for i in range(math.floor(a/1000),math.ceil(c/1000))
         for j in range(math.floor(b/1000),math.ceil(d/1000))
         if intersects(city,box(i*1000,j*1000,i*1000+1000,j*1000+1000))}
def render(path):
    # Every shape in one official ME sheet uses the same PCS. Transform the
    # actual vertices in one call, keeping holes with the even-odd fill rule.
    with shapefile.Reader(str(path),encoding='cp949') as f:
        assert f.shapeType==5
        proj=pyproj.Transformer.from_crs(path.with_suffix('.prj').read_text(),4326,always_xy=True)
        a,b,c,d=f.bbox
        x,z=local(*proj.transform(np.array([a,a,c,c]),np.array([b,d,b,d])))
        x0,z0=math.floor(x.min())-2,math.floor(z.min())-2
        raster=np.zeros((math.ceil(z.max())-z0+3,math.ceil(x.max())-x0+3),'u1')
        categories=np.array([int(r[0]) for r in f.iterRecords(fields=['L3_CODE'])])
        assert len(categories)==len(f)
    raw=path.read_bytes()
    groups=[];coords=[];off=100
    for code in categories:
        size=struct.unpack_from('>i',raw,off+4)[0]*2
        n,m=struct.unpack_from('<ii',raw,off+44)
        ring=np.frombuffer(raw,'<i',n,off+52)
        coords.append(np.frombuffer(raw,'<d',m*2,off+52+n*4).reshape(-1,2))
        off+=8+size
        # 1 unknown urban finish, 2 housing, 3 work, 4 transport, 5 grass,
        # 6 woodland, 7 fields, 8 clearing, 9 rock, 10 water, 11 wetland.
        if code in (111,112):v=2
        elif code in (121,131,132,161,162,163):v=3
        elif code in (153,154):v=4
        elif code//100==4:v=5
        elif code//100==3:v=6
        elif code//100==2:v=7
        elif code==613:v=9
        elif code//100==6:v=8
        elif code//100==7:v=10
        elif code//100==5:v=11
        else:v=1
        groups.append((ring,m,v))
    assert off==len(raw)
    points=np.vstack(coords)
    x,z=local(*proj.transform(points[:,0],points[:,1]))
    pixels=np.rint(np.stack((x-x0-.5,z-z0-.5),axis=1)*16).astype('i')
    first=0
    for ring,m,v in groups:
        block=pixels[first:first+m]
        rings=[block] if len(ring)==1 else np.split(block,ring[1:])
        cv2.fillPoly(raster,rings,v,shift=4)
        first+=m
    return [x0,z0,raster.shape[1],raster.shape[0]],raster
def stage1():
    sheets.mkdir(parents=True,exist_ok=True)
    files=sorted(Path('data/seoul/src/me/x').rglob('*.shp'))
    assert len(files)==137
    for n,p in enumerate(files):
        meta=sheets/f'{n}.json'
        if meta.exists():continue
        memory()
        extent,img=render(p)
        atomic_write_bytes(str(meta.with_suffix('.png')),encode(img))
        atomic_write_text(str(meta),json.dumps([str(p),extent]))
        if n%16==0:print('land cover',n,p.stem,flush=True)
def stage2():
    from functools import lru_cache
    done.mkdir(parents=True,exist_ok=True)
    src={p.with_suffix('.png'):load(p)[1] for p in sorted(sheets.glob('*.json'))}
    assert len(src)==137
    get=lru_cache(5)(read)
    @lru_cache(14)
    def buildings(k):
        if not (root/(k+'.bin')).is_file():return []
        t=Tile(k)
        return [(t.pts[t.v[t.r[i]]:t.v[t.r[i+1]]],t.v[t.r[i]+1:t.r[i+1]]-t.v[t.r[i]]) for i in range(t.n) if t.base[i]<1]
    for ix,k in enumerate(sorted(district_tiles())):
        f=done/(k+'.png')
        if f.exists():continue
        memory()
        i,j=map(int,k.split('_'))
        x0,z0=i*1000-PAD,j*1000-PAD
        labels=np.zeros((side,side),'u1')
        for p,(x,z,w,h) in src.items():
            l,r=max(x,x0),min(x+w,x0+side)
            u,d=max(z,z0),min(z+h,z0+side)
            if r<=l or d<=u:continue
            section=get(p)[u-z:d-z,l-x:r-x]
            np.copyto(labels[u-z0:d-z0,l-x0:r-x0],section,where=section>0)
        # Include neighbours for consistent sky occlusion along tile joins.
        margin=26;obs=np.zeros((side+2*margin,side+2*margin),'u1')
        for a in range(i-1,i+2):
            for b in range(j-1,j+2):
                for poly,split in buildings(f'{a}_{b}'):
                    x,z=poly[0]
                    if x<x0-300 or z<z0-300 or x>x0+side+300 or z>z0+side+300:continue
                    pts=np.rint((poly-[x0+.5-margin,z0+.5-margin])*8).astype('i')
                    cv2.fillPoly(obs,np.split(pts,split) if len(split) else [pts],255,shift=3)
        def blur(sig):
            return cv2.GaussianBlur(obs,(0,0),sig)[margin:-margin,margin:-margin]
        ao=cv2.addWeighted(blur(6),.62,blur(1.35),.38,0)
        # Two 4-bit values in one greyscale byte. The client expands the
        # category to continuous per-material weights before linear filtering.
        packed=labels*16+(ao//16)
        atomic_write_bytes(str(f),encode(packed))
        if ix%100==0:print('tiles',ix,flush=True)
def surface(k):
    # The source raster stays in the local build cache. Ship only a derived
    # terrain vertex stream. Coordinates follow the 5 m DEM grid split in two.
    # Blend several 1 m samples into continuous material weights and ambient
    # occlusion. No cadastral, L3 or imagery fields leave the source machine.
    m=read(done/(k+'.png'))
    assert m.shape==(side,side)
    v=(m//16)
    lm=np.zeros((side,side,4),'u1')
    lm[:,:,0]=np.take(np.array([0,0,0,0,0,245,255,171,0,0,0,206],'u1'),v)
    lm[:,:,1]=np.take(np.array([0,0,0,0,0,0,255,0,0,0,0,152],'u1'),v)
    lm[:,:,2]=np.take(np.array([0,75,78,115,244,0,0,0,0,0,0,0],'u1'),v)
    lm[:,:,3]=np.minimum((m%16)*14,220)
    p=np.arange(401,dtype='f')*2.5+PAD-.5
    xy=np.meshgrid(p,p)
    weights=cv2.remap(cv2.GaussianBlur(lm,(5,5),.77),*xy,cv2.INTER_LINEAR)
    # Restrict precision on attribute streams for small geometry downloads.
    weights=(weights//8)*8
    i,j=map(int,k.split('_'))
    return weights
def publish():
    import hashlib
    dest.mkdir(exist_ok=True)
    manifest={}
    # Adjacent clipped outlines can rasterise slightly differently. Weld the
    # shared vertices including the corners across ALL four adjacent tiles
    # before publishing. Only the darker of the contact shadows is retained.
    km=sorted(district_tiles())
    edges={}
    def sides(w):return (w[:,0,3],w[:,-1,3],w[0,:,3],w[-1,:,3])
    for k in km:
        a,b=map(int,k.split('_'))
        edges[a,b]=[e.copy() for e in sides(surface(k))]
    for (a,b),e in edges.items():
        for key,p,q in [((a+1,b),1,0),((a,b+1),3,2)]:
            if key not in edges:continue
            e[p][:]=np.maximum(e[p],edges[key][q])
            edges[key][q][:]=e[p]
    corners={}
    for (a,b),e in edges.items():
        for i in (0,1):
            for j in (0,1):
                corners.setdefault((a+i,b+j),[]).extend([(e[i],-j),(e[2+j],-i)])
    for adjacent in corners.values():
        dark=max(row[id] for row,id in adjacent)
        for row,id in adjacent:row[id]=dark
    for k in km:
        i,j=map(int,k.split('_'))
        weights=surface(k)
        for dst,src in zip(sides(weights),edges[i,j]):dst[:]=src
        raw=gzip.compress(struct.pack('<4siiHH',b'SVG1',i*1000,j*1000,401,4)+weights.tobytes(),compresslevel=4,mtime=0)
        file=dest/(k+'.bin')
        if not file.exists() or file.read_bytes()!=raw:atomic_write_bytes(str(file),raw)
        manifest[k]=hashlib.sha256(raw).hexdigest()[:12]
    atomic_write_text(str(dest/'index.json'),json.dumps(dict(version=1,pitch=2.5,source='환경부 세분류 토지피복지도 · 국토교통부 GIS건물통합정보 · 국토지리정보원',tiles=manifest),ensure_ascii=False))
    print('published',len(manifest))
if __name__=='__main__':
    if '--publish' in sys.argv:publish()
    else:stage1();stage2()
