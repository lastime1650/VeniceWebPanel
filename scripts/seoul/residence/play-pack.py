"""Seal the playground snapshot after checking neighbouring surfaces and new access roads."""
from collections import Counter
from importlib import import_module
from pathlib import Path
from functools import lru_cache
import math,json,gzip,struct,hashlib,sys
import numpy as np,shapely as sh
src=import_module('play-source')
from atomic_write import atomic_write_bytes,atomic_write_text
root=src.root
dest=Path('public/seoul-estate-play')
def polygon(g):
    return sh.Polygon(np.asarray(g[0]).reshape(-1,2),[np.asarray(v).reshape(-1,2)for v in g[1:]])
@lru_cache(48)
def heights(i,j):
    file=Path('public/seoul-ground')/f'{i}_{j}.bin'
    if not file.exists():return None
    raw=gzip.decompress(file.read_bytes())
    n,step,x,z,base,q=struct.unpack_from('<Hfii ff',raw,6)
    y=np.frombuffer(raw,'<i2',n*n,32).reshape(n,n).astype(np.int32)
    y[:,0]=np.cumsum(y[:,0])
    return x,z,n,step,base+np.cumsum(y,axis=1)*q

def level(x,z):
    data=heights(math.floor(x/1000),math.floor(z/1000))
    if data is None:return 999.
    ox,oz,n,s,Y=data
    a,b=(x-ox)/s,(z-oz)/s
    i,j=int(a),int(b)
    u,v=a-i,b-j
    top,bottom=Y[j:j+2,i:i+2]
    left,right=top;lower,upper=bottom
    return left+(right-left)*u+(lower-left)*v if u+v<=1 else upper+(lower-upper)*(1-u)+(right-upper)*(1-v)

def grade(item):
    kind,x,z,a,scale,r=item
    h=level(x,z)
    return max(abs(level(x+r*math.cos(j*math.pi/6),z+r*math.sin(j*math.pi/6))-h) for j in range(12))

def pack():
    data=src.src.read(root/'play-shapes.json.gz')
    rows=data['items']
    # Late recheck of the pre-halo snapshot. The western apartment belongs
    # to an adjacent kilometre by centroid. Preserve the original equipment.
    sys.path.insert(0,'scripts/seoul/city-review')
    from stock import Tile
    face=sh.Polygon(Tile('-28_-9').outer(37))
    for r in rows:
        if r['id']!='100037608063C03810100000000015120':continue
        original=polygon(r['floor'])
        if original.distance(face)<.68:
            cut=sh.set_precision(original.difference(face.buffer(.75,quad_segs=4)),.01)
            assert cut.geom_type=='Polygon'and cut.distance(face)>.70
            assert all(cut.contains(sh.Point(x,z).buffer(rad))for _,x,z,_,_,rad in r['equipment'])
            r['floor']=[np.asarray(t.coords)[:-1].round(2).ravel().tolist()for t in [cut.exterior,*cut.interiors]]
            r['area']=round(cut.area,3)
        break
    fixtures=import_module('garden-crossings')
    apron=sh.union_all([fixtures.approach(r) for r in src.src.read(root/'approach-rings.json').values()])
    sh.prepare(apron)
    surfaces=sh.STRtree([polygon(r['floor'])for r in rows])
    clash=surfaces.query(surfaces.geometries,predicate='intersects')
    assert not np.any(clash[0]!=clash[1])
    rejected=Counter()
    walkways=[];kept=[]
    corners=[]
    special=[]
    for i,r in enumerate(rows):
        g=surfaces.geometries[i]
        if not g.is_valid or sh.intersects(apron,g):
            rejected['apron']+=1;continue
        gear=[]
        for item in r['equipment']:
            typ,x,z,a,s,radius=item
            circle=sh.Point(x,z).buffer(radius)
            if not g.contains(circle):rejected['fit']+=1;continue
            slope=grade(item)
            if slope>.64:
                rejected['slope']+=1;continue
            if typ==1 and r['id'].endswith('0017841'):
                # Green Imgwang - the bicolour tube points towards the street.
                item=[10,x,z,2.82,s,radius]
            gear.append(item)
        if not gear:rejected['noEquipment']+=1;continue
        if r['id'].endswith('0023399'):
            # 55 only shows the lower red play surface and climbing apparatus.
            # Do not add a tall slide where none is visible.
            gear=[q for q in gear if q[0] in (4,5,6)]
        if not gear:continue
        r['equipment']=gear
        for j,u in enumerate(gear):
            for v in gear[j+1:]:
                assert math.hypot(u[1]-v[1],u[2]-v[2])>=u[5]+v[5]
        if r['access']:
            walkway=polygon(r['access'])
            if sh.intersects(apron,walkway)or len(surfaces.query(walkway,predicate='intersects'))>1 or not walkway.is_valid:
                r['access']=[]
            else:walkways.append((i,walkway))
        if r['id'].endswith(('0021268','0017841','0023399','0023404','0022106','0026552')):special.append([r['id'],r['name'],r['site'],gear])
        kept.append(r)
    tree=sh.STRtree([g for i,g in walkways])
    if walkways:
        i,j=tree.query(tree.geometries,predicate='intersects')
        for s in j[i<j]:rows[walkways[s][0]]['access']=[]
    active=[]
    for r in kept:
        pad=1 if r['surface'] in ('dirt','sand','ground','clay')else 2 if r['id'].endswith('0023399')else 0
        entry=[r['floor'],r['access'],r['equipment'],r['source'],pad]
        active.append(entry)
    raw=json.dumps(active,separators=(',',':')).encode()
    blob=gzip.compress(raw,compresslevel=7,mtime=0)
    ident=hashlib.sha256(raw).hexdigest()[:12]
    summary=dict(key=ident,source=src.load()['summary'],filtered=data['skips'],validation=rejected,locationCandidates=data['source'],
                installed=len(kept),walks=sum(bool(r['access'])for r in kept),bytes=len(blob),
                floorM2=round(sum(r['area']for r in kept),2),confirmedOutline=sum(r['source']==1 for r in kept),
                equipment=Counter(q[0]for r in kept for q in r['equipment']),districts=Counter(r['district']for r in kept),
                special=special,boundary=data['boundary'],garden=data['garden'])
    assert len(summary['districts'])==25 and summary['equipment'][9]==1 and summary['equipment'][10]==1
    atomic_write_bytes(root/'play-active.json.gz',gzip.compress(json.dumps(kept,ensure_ascii=False,separators=(',',':')).encode(),compresslevel=3,mtime=0))
    atomic_write_text(root/'play-counts.json',json.dumps(summary,indent=2,ensure_ascii=False))
    atomic_write_bytes(root/'play-packed.bin',blob)
    print(ident,len(kept),summary['walks'],summary['confirmedOutline'],len(blob),summary['equipment'],rejected)
def publish():
    meta=src.src.read(root/'play-counts.json')
    blob=(root/'play-packed.bin').read_bytes()
    assert hashlib.sha256(gzip.decompress(blob)).hexdigest()[:12]==meta['key']
    dest.mkdir(exist_ok=True)
    info=dict(key=meta['key'],version=1,count=meta['installed'],
              source='NGII C0385324 어린이놀이터 및 © OpenStreetMap contributors (ODbL)')
    atomic_write_bytes(dest/(meta['key']+'.bin'),blob)
    atomic_write_text(dest/'index.json',json.dumps(info,ensure_ascii=False))
    print('published',info)
if __name__=='__main__':
    if '--publish' in sys.argv:publish()
    else:pack()
