"""Read-only snapshots of the published v4 ink and the original A2/B2/B3 records."""
import gzip,struct,hashlib,math,os,json,pickle,sys
from pathlib import Path
import numpy as np
import shapely as sh
from collections import defaultdict,Counter
from math import cos,sin,hypot,atan2,pi
ref=Path('refs/pavement')
work=ref/'work'
work.mkdir(parents=True,exist_ok=True)
root=Path('public/seoul-hdroads')
src=Path('data/seoul/hdroads-work/blocks-seoul')
def read(f):return json.loads(Path(f).read_bytes())
def save(f,data):
    p=Path(f);tmp=p.with_suffix(p.suffix+'.tmp')
    tmp.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n',encoding='utf-8')
    tmp.replace(p)
def dump(k,d):
    tmp=work/(k+'.tmp')
    with open(tmp,'wb')as h:pickle.dump(d,h,protocol=5)
    tmp.replace(work/(k+'.pkl'))
def cached(k):
    with open(work/(k+'.pkl'),'rb')as h:return pickle.load(h)
ix=read(root/'index.json')
assert ix['version']==4 and ix['tile']==1000 and ix['q']==.02
names=sorted(ix['tiles'])
def stream(layer):
    for p in sorted(src.glob('*/'+layer+'.pkl')):
        with open(p,'rb')as file:
            while True:
                try:data=pickle.load(file)
                except EOFError:break
                for e in data:
                    if e.get('set')!='서울특별시도_31호선(1)':yield e
def unpack(key):
    packed=(root/(key+'.bin')).read_bytes()
    raw=gzip.decompress(packed)if packed[:2]==b'\x1f\x8b' else packed
    ids=read(root/'ids'/(key+'.json'))
    magic,v,_,i,j,nr,nv,np_,ng,pv,g,s,ne,ev,_=struct.unpack_from('<IHHii10I',raw)
    assert key==f'{i}_{j}' and v==4 and ids['base']==ix['base'] and len(packed)==ix['tiles'][key]
    assert [nr,g,s]==[len(ids[k])for k in ('runs','glyphs','stripes')]
    ox=i*1000+ix['xoff'];oz=j*1000+ix['xoff'];q=ix['q'];scale=2*pi/65535
    o=64+nr*16
    dx=np.frombuffer(raw,'<i2',nv-nr,o);o+=2*(nv-nr)
    dz=np.frombuffer(raw,'<i2',nv-nr,o);o+=2*(nv-nr)
    yy=np.frombuffer(raw,'<i2',nv,o);o+=2*nv
    rr=[];gg=[];ss=[]
    m=0
    for k,labels in enumerate(ids['runs']):
        st,flags,n,s0,x,z,_=struct.unpack_from('<BBHfHHI',raw,64+k*16)
        assert n>0
        coords=np.empty((n,2),dtype='f8');coords[0]=x,z
        coords[1:,0]=dx[m-k:m-k+n-1];coords[1:,1]=dz[m-k:m-k+n-1]
        np.cumsum(coords,axis=0,out=coords)
        coords*=q;coords[:,0]+=ox;coords[:,1]+=oz
        rr.append((int(st),s0,coords,yy[m:m+n].copy(),labels));m+=n
    assert m==nv
    pad=lambda u:(u+3)&~3
    o=pad(pad(pad(o)+4*np_+ng*2)+pv*6)
    for code in ids['glyphs']:
        k,x,z,a,l,w,y,_=struct.unpack_from('<6HhH',raw,o);o+=16
        gg.append((code,ix['glyphs'][k],x*q+ox,z*q+oz,a*scale,l*.01,w*.01,y))
    for code in ids['stripes']:
        x,z,a,l,w,y,c=struct.unpack_from('<5HhH',raw,o);o+=14
        ss.append((code,x*q+ox,z*q+oz,a*scale,l*.01,w*.01,y,c))
    assert pad(pad(o)+ne*2)+ev*4==len(raw) and all(0<r[4]<=115 and 0<r[5]<30 for r in ss)
    return rr,gg,ss,hashlib.sha256(packed).hexdigest()
def data(key):return cached('cell/'+key)
def allrows(f):
    for k in names:
        for j,r in enumerate(data(k)[f]):yield k,j,r
def tile(x,z):return str(math.floor(x/1000))+'_'+str(math.floor(z/1000))
def wrap(a):return (a+pi)%(2*pi)-pi
def line(c):
    return sh.LineString(c)
if __name__=='__main__':
    (work/'cell').mkdir(exist_ok=True)
    counts=Counter();tiles={};kinds=defaultdict(list)
    for key in names:
        rr,gg,ss,digest=unpack(key)
        dump('cell/'+key,(rr,gg,ss))
        tiles[key]=[digest,len(rr),len(gg),len(ss)]
        counts['runs']+=len(rr);counts['glyphs']+=len(gg);counts['stripes']+=len(ss)
        counts['zebra']+=sum('/s'in r[0]for r in ss)
        for k,kind,x,z,a,l,w,y in gg:
            kinds[kind].append([l,w]);counts['glyphCell']+=tile(x,z)!=key
        counts['stripeCell']+=sum(tile(r[1],r[2])!=key for r in ss)
        if len(tiles)%100==0:print(len(tiles),flush=True)
    info=dict(base=ix['base'],counts=counts,tiles=tiles,dimensions={k:[len(v),np.percentile(v,[0,5,50,95,100],axis=0).round(3).tolist()]for k,v in kinds.items()})
    save(ref/'stock.json',info)
    print(counts)
    for k,v in info['dimensions'].items():print(k,*v)
