"""Vectorised reader for the SBLD assets actually served by Maplab. Metres in Seoul local X/Z."""
from pathlib import Path
import json,struct
import numpy as np

root=Path('public/seoul-bld')
out=Path('refs/city-review')
def load(p):return json.loads(Path(p).read_text('utf8'))
def save(p,d):Path(p).write_text(json.dumps(d,ensure_ascii=False,separators=(',',':')),'utf8')
def keys():return sorted(load(root/'index.json')['tiles'])
class Tile:
    def __init__(self,k):
        b=(root/(k+'.bin')).read_bytes()
        assert b[:4]==b'SBLD' and b[4]==1
        ox,oz,n,nr,nv,names=struct.unpack_from('<iiIIII',b,8)
        self.n=n;self.key=k
        p=32
        def arr(t,count):
            nonlocal p
            data=np.frombuffer(b,t,count,p)
            p+=(data.nbytes+3)&~3
            return data
        self.r=arr('<u4',n+1).astype('i')
        self.v=arr('<u4',nr+1).astype('i')
        assert self.r[-1]==nr and self.v[-1]==nv
        self.pts=arr('<i2',nv*2).reshape(nv,2)*.05+[ox,oz]
        self.h=arr('<u2',n)*.1;self.base=arr('<u2',n)*.1
        self.flags=arr('<u2',n);self.year=arr('<u2',n)
        self.kind,self.fc,self.fl,self.roof,self.roofCol,self.air,_,_=arr('u1',n*8).reshape(n,8).T
        self.name=arr('<i4',n)
        assert p+((names+3)&~3)==len(b) and not any(b[p+names:])
        self.names=json.loads(b[p:p+names])
        if n==0:return
        xy=np.add.reduceat(self.pts,self.v[:-1],axis=0)/np.diff(self.v)[:,None]
        self.center=xy[self.r[:-1]]
        self.cell=np.floor(np.clip(self.center,[ox-500,oz-500],[ox+499.95,oz+499.95])/200).astype('i')
        self.tall=self.h-self.base
        q=np.roll(self.pts,-1,axis=0);q[self.v[1:]-1]=self.pts[self.v[:-1]]
        area=np.abs(np.add.reduceat(self.pts[:,0]*q[:,1]-q[:,0]*self.pts[:,1],self.v[:-1]))*.5
        self.area=2*area[self.r[:-1]]-np.add.reduceat(area,self.r[:-1])
    def outer(self,i):return self.pts[self.v[self.r[i]]:self.v[self.r[i]+1]]
