"""Extract real Seoul estate boundary lines from NGII and local OSM sources."""
import collections,gzip,io,json,math,re,sqlite3,struct,sys,zipfile
from pathlib import Path
from importlib import import_module
import numpy as np,shapely as sh,pyproj,shapefile
src=import_module('garden-source')
from spatial import local
from atomic_write import atomic_write_bytes,atomic_write_text
root=src.root
cache=src.work
source=root/'boundary-source.json.gz'
def read(p):
    return json.loads(gzip.decompress(p.read_bytes()) if p.suffix=='.gz' else p.read_bytes())

def sites():
    key=read(root/'garden-validation.json')['snapshot']['key']
    ld=read(cache/f'boundaries-{key}.json.gz')[1]
    return [(q[1],q[2],sh.from_wkb(q[3]),q[0])for q in ld if q[0]>=2]

def records(code):
    '''Stream source batches. SHX offsets avoid Python GIS objects on 800k rows.'''
    name=next(Path('data/seoul/src/ngii/contin5000').glob('*_N3L_'+code+'0000.zip'))
    with zipfile.ZipFile(name)as archive:
        def load(s):return archive.read(next(k for k in archive.namelist()if k.lower().endswith(s)))
        data=load('.shp');db=load('.dbf')
        raw=np.frombuffer(load('.shx'),'>i4',offset=100).reshape(-1,2)
    count,header,width=struct.unpack_from('<IHH',db,4)
    assert count==len(raw)
    fields=shapefile.Reader(dbf=io.BytesIO(db),encoding='cp949').fields[1:]
    layout={};off=1
    for f in fields:
        layout[f[0]]=np.ndarray(count,'S'+str(f[2]),db,header+off,(width,))
        off+=f[2]
    proj=pyproj.Transformer.from_crs(5179,4326,always_xy=True)
    for start in range(0,count,24000):
        src.memory()
        idx=[];chunks=[];nums=[]
        for row,(offset,size) in enumerate((raw[start:start+24000]*2).tolist(),start):
            typ=struct.unpack_from('<i',data,offset+8)[0]
            if typ==0:continue
            assert typ in (3,13,23)
            num,pts=struct.unpack_from('<ii',data,offset+44)
            head=offset+52
            a=np.frombuffer(data,'<f8',2*pts,head+4*num).reshape(-1,2)
            if num==1:
                idx.append(row);chunks.append(a);nums.append(pts)
            else:
                parts=list(struct.unpack_from('<'+'i'*num,data,head))+[pts]
                for i,j in zip(parts,parts[1:]):
                    if j-i>=2:idx.append(row);chunks.append(a[i:j]);nums.append(j-i)
        flat=np.concatenate(chunks)
        x,z=local(*proj.transform(*flat.T))
        lines=sh.linestrings(np.column_stack([x,z]),indices=np.repeat(np.arange(len(idx)),nums))
        yield lines,np.asarray(idx),layout

def collect():
    actual=sites()
    objects=np.array([p for _,_,p,_ in actual])
    regions=sh.STRtree(objects)
    records_out=[];stats=collections.Counter()
    def append(key,typ,material,height,w,geom,sid):
        if geom.is_empty:return
        records_out.append([key,typ,material,height,w,sh.to_wkb(geom,hex=True),list(map(int,sid))])
        stats[typ]+=1
    for code in ['B002','F004','F003']:
        for lines,idx,fields in records(code):
            rows,site=regions.query(lines,predicate='dwithin',distance=4.2)
            near=collections.defaultdict(list)
            for i,j in zip(rows,site):near[i].append(j)
            for i,keys in near.items():
                j=idx[i]
                def field(name):return fields[name][j].decode().strip()
                typ=field('SCLS')
                ident=field('UFID')
                h=float(field('HEIG') or '0') if code=='F004' else 0
                mat=field('QUAL') if code!='F003' else ''
                append(ident,typ,mat,h,0,lines[i],keys)
        print(code,stats,flush=True)
    seen=set()
    for f in sorted(src.osm.glob('*.ndjson')):
        for raw in f.open('rb'):
            if b'barrier' not in raw:continue
            e=json.loads(raw);t=e.get('tags',{})
            kind=t.get('barrier')
            if kind not in ('fence','wall','hedge','gate','lift_gate','retaining_wall','swing_gate','kissing_gate','entrance','chain','bollard'):continue
            if t.get('layer','').startswith('-')or t.get('location')=='underground' or t.get('indoor')=='yes':continue
            key=e['type'][0]+str(e['id'])
            if key in seen:continue
            seen.add(key)
            g=src.shape(e,'hedge' if kind=='hedge' else 'fence')
            if g is None or g.is_empty:continue
            if g.geom_type=='Polygon':g=g.exterior
            if g.geom_type not in ('LineString','LinearRing','Point'):continue
            hits=regions.query(g,predicate='dwithin',distance=4.2)
            if not len(hits):continue
            height=t.get('height','')
            h=float(height) if re.fullmatch('[0-9]+(?:\\.[0-9]+)?',height)else 0
            mat=t.get('material') or t.get('fence_type')or t.get('wall','')
            append(key,'osm/'+kind,mat,h,src.side(t,.4 if kind=='hedge' else .12)*2,g,hits)
    print('total',len(records_out),stats,flush=True)
    atomic_write_bytes(source,gzip.compress(json.dumps(dict(stats=stats,items=records_out),separators=(',',':')).encode(),compresslevel=3,mtime=0))
if __name__=='__main__':collect()
