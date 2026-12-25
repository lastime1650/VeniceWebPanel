"""Read class 0/2 carriageway / sidewalk boundaries from the exact maplab v4 tile."""
from pathlib import Path
import struct,json,gzip
import numpy as np
import shapely as sh
rd=Path('public/seoul-hdroads')
op=Path('public/seoul-open-fac/tiles')
ref=Path('refs/traffic')
work=ref/'work'
work.mkdir(exist_ok=True,parents=True)
def read(path):return json.loads(path.read_bytes())
def save(path,x):
    dest=path.with_suffix('.pending')
    dest.write_text(json.dumps(x,ensure_ascii=False,allow_nan=False,separators=(',',':'))+'\n',encoding='utf8')
    dest.replace(path)
ix=read(rd/'index.json')
assert ix['version']==4 and ix['tile']==1000
def ground(key):
    data=(rd/(key+'.bin')).read_bytes()
    raw=gzip.decompress(data) if data[:2]==b'\x1f\x8b' else data
    _,v,_,i,j,nr,nv,np_,ng,pv,*_=struct.unpack_from('<IHHii10I',raw)
    assert key==f'{i}_{j}' and v==4
    start=(64+16*nr+4*(nv-nr)+2*nv+3)&~3
    length=np.frombuffer(raw,'<u2',ng,start+4*np_)
    f=(start+4*np_+ng*2+3)&~3
    first=np.frombuffer(raw,'<u2',ng*2,f).reshape(-1,2)
    d=np.frombuffer(raw,'<i2',2*(pv-ng),f+ng*4).reshape(2,-1)
    a=b=0
    by={0:[],2:[],1:[]}
    for k in range(np_):
        cls,n=struct.unpack_from('<BxH',raw,start+4*k)
        rs=[]
        for _ in range(n):
            l=int(length[a])-1
            if cls in by:
                xy=np.empty((l+1,2));xy[0]=first[a];xy[1:]=d[:,b:b+l].T
                rs.append(xy.cumsum(0)*ix['q']+[i*1000+ix['xoff'],j*1000+ix['xoff']])
            a+=1;b+=l
        if rs and len(rs[0])>2:by[cls].append(sh.Polygon(rs[0],[r for r in rs[1:] if len(r)>2]))
    assert a==ng and b+a==pv
    return {k:sh.STRtree(arr) for k,arr in by.items()}
def inside(g,k,x,z):return bool(len(g[k].query(sh.Point(x,z),predicate='intersects')))
