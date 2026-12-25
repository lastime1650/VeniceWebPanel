"""Pack measured boundary linework into one small, indexed, immutable snapshot."""
from collections import defaultdict,Counter
from importlib import import_module
from pathlib import Path
import hashlib,gzip,json,math,struct,sys
import shapely as sh
import numpy as np
b=import_module('boundary-bake')
from atomic_write import atomic_write_bytes,atomic_write_text
src,root=b.src,b.root
path=Path('public/seoul-estate-boundary')

def sections(a,c):
    # The same rounded endpoint goes to both neighbouring 200 m cells.
    stops=[0.,1.]
    for i in (0,1):
        d=c[i]-a[i]
        if not d:continue
        lo,hi=sorted((a[i],c[i]))
        for edge in range((lo//20000+1)*20000,hi,20000):
            stops.append((edge-a[i])/d)
    p=a
    for u in sorted(stops)[1:]:
        q=tuple(int(round(x+u*(y-x)))for x,y in zip(a,c))
        if q!=p:
            i,j=((x+y)//40000 for x,y in zip(p,q))
            yield i,j,p,q
        p=q

def build():
    source=src.read(b.shapes)
    cells=defaultdict(list)
    districts=defaultdict(Counter)
    seen=set(); ids=set(); sites=set()
    byType=Counter();bySource=Counter();special=defaultdict(Counter)
    meta=src.sites()
    parcels=src.read(src.cache/('boundaries-'+src.read(root/'garden-validation.json')['snapshot']['key']+'.json.gz'))[1]
    labels=[p[6]for p in parcels if p[0]>=2]
    edges=defaultdict(set)
    for idx,style,h,sid,key,flat in source['rows']:
        n=b.observed.get(key,(0,))[0]
        xy=[(round(x*100),round(z*100))for x,z in zip(flat[::2],flat[1::2])]
        for a,c in zip(xy,xy[1:]):
            for i,j,p,q in sections(a,c):
                sig=tuple(sorted((p,q)))
                if sig in seen:continue
                seen.add(sig)
                ids.add(key);sites.add(sid)
                for v in [p,q]:edges[v].add((i,j))
                points=[x-i*20000 if dim==0 else x-j*20000 for pt in [p,q]for dim,x in enumerate(pt)]
                assert min(points)>=0 and max(points)<=20000
                row=points+[style,int(round(h*20)),n,idx%251]
                cells[i,j].append(row)
                size=math.dist(p,q)*.01
                districts[labels[sid]]['m']+=size
                districts[labels[sid]]['segments']+=1
                byType[style]+=size
                bySource['osm' if key[0]=='w' else 'NGII/F004'if 'F004' in key else 'NGII/B002']+=size
                if n:special[n]['m']+=size;special[n]['n']+=1
    raw=bytearray(struct.pack('<4sII',b'SBD1',len(cells),len(seen)))
    for c in sorted(cells):
        raw.extend(struct.pack('<hhH',*c,len(cells[c])))
        for row in cells[c]:raw.extend(struct.pack('<4H4B',*row))
    out=gzip.compress(bytes(raw),compresslevel=8,mtime=0)
    key=hashlib.sha256(raw).hexdigest()[:12]
    def one(x):return {k:round(v,3)for k,v in sorted(x.items())}
    def two(x):return {k:one(v)for k,v in sorted(x.items())}
    summary=dict(key=key,sourceGarden=source['key'],compressed=len(out),bytes=len(raw),
            shapes=len(source['rows']),segments=len(seen),ids=len(ids),sites=len(sites),cells=len(cells),
            metres=round(sum(bySource.values()),3),bySourceM=one(bySource),styleM=one(byType),
            minGapM=round(source['minGap'],4),districts=two(districts),samples=two(special),
            joins=sum(len(s)>1 for s in edges.values()))
    print(key,len(out),summary['segments'],summary['metres'],summary['cells'],len(districts),summary['bySourceM'],two(special))
    atomic_write_bytes(root/'boundary-packed.bin',out)
    atomic_write_text(root/'boundary-counts.json',json.dumps(summary,ensure_ascii=False,indent=2))

def publish():
    srcfile=root/'boundary-packed.bin'
    packed=srcfile.read_bytes();meta=src.read(root/'boundary-counts.json')
    key=meta['key'];unpacked=gzip.decompress(packed)
    assert hashlib.sha256(unpacked).hexdigest()[:12]==key
    assert len(packed)==meta['compressed']
    info=dict(key=key,cells=meta['cells'],segments=meta['segments'],version=1,
        source='NGII 연속수치지형도 1:5000 B002·F004, © OpenStreetMap contributors (ODbL)')
    path.mkdir(exist_ok=True)
    atomic_write_bytes(path/(key+'.bin'),packed)
    atomic_write_text(path/'index.json',json.dumps(info,ensure_ascii=False))
    print('published',key,len(packed))
if __name__=='__main__':
    if '--publish' in sys.argv:publish()
    else:build()
