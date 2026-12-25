"""SBLD v1 outer-ring inspection for local street-review scripts. Execute from the repository root."""
import json, struct, sys
from pathlib import Path
import numpy as np
from shapely import Polygon

def items(t):
 blob=Path('public/seoul-bld/'+t+'.bin').read_bytes()
 x,z,n,nr,nv,size=struct.unpack_from('<iiIIII',blob,8)
 r=np.frombuffer(blob,'<u4',n+1,32);v=np.frombuffer(blob,'<u4',nr+1,36+n*4)
 co=np.frombuffer(blob,'<i2',2*nv,40+(n+nr)*4).reshape(-1,2)*.05+[x,z]
 b=40+(n+nr+nv)*4
 q=(n*2+3)&~3
 h,base,flags,years=[np.frombuffer(blob,'<u2',n,b+j*q) for j in range(4)]
 small=np.frombuffer(blob,'u1',n*8,b+4*q).reshape(n,8)
 nm=np.frombuffer(blob,'<i4',n,b+4*q+n*8)
 names=json.loads(blob[b+4*q+n*12:b+4*q+n*12+size])
 for j in range(n):
  seq=co[v[r[j]]:v[r[j]+1]]
  p=Polygon(seq)
  if p.area<1:continue
  yield (t,j,names[nm[j]] if nm[j]>=0 else '',small[j,0],small[j,2],h[j]*.1,years[j],p,seq)

def generated(name, body):
 """Default to byte-for-byte verification so the audit leaves the runtime tree alone."""
 target=Path('src/character/world/seoul')/name
 if '--write' in sys.argv:
  target.write_text(body,'utf8')
 else:
  assert target.read_text('utf8')==body, f'{name} differs. Inspect the source update before rerunning with --write.'
