"""Sample local HD deck rings on cross-sections. No changes to road or lane data."""
import json,sys,math
from pathlib import Path
from functools import lru_cache
import numpy as np
sys.path.insert(0,'scripts/seoul/hdroads')
from decode import read_tile
root=Path('public/seoul-hdroads')
idx=json.loads((root/'index.json').read_text('utf8'))
axes=dict(olympic=(-1207.6,-3748,.820),seongsu=(-7068,-3760,-.133),dongho=(-8146,-3464,.565),
 banpo=(-10553,-1588,.381),mapo=(-15813,-3402,-1.283),wonhyo=(-14774,-2832,-1.53),hangang=(-13928,-1398,-.573),yanghwa=(-18644,-4441,-.960))
@lru_cache(None)
def rings(i,j):
    key=f'{i}_{j}'
    if key not in idx['tiles']:return []
    ps=read_tile(root/(key+'.bin'),idx)['polys']
    return [(p['rings'][0],p['y'][0]) for p in ps if p['cls']==1]
def section(key,s):
    x,z,slope=axes[key];v=np.array([slope,1])/math.hypot(1,slope);u=np.array([v[1],-v[0]])
    p=np.array([x,z])+v*s
    r=[]
    for i in range(math.floor((p[0]-100)/1000),math.floor((p[0]+100)/1000)+1):
      for j in range(math.floor((p[1]-100)/1000),math.floor((p[1]+100)/1000)+1):
        for f,y in rings(i,j):
            a=(f-p)@v
            if a.min()>0 or a.max()<0:continue
            b=(f-p)@u; vals=[]
            for m in np.where((a>0)!=np.roll(a>0,1))[0]:
                t=a[m]/(a[m]-a[m-1]);d=b[m]+t*(b[m-1]-b[m]);h=y[m]+t*(y[m-1]-y[m])
                vals.append((round(float(d),2),round(float(h),2)))
            vals.sort()
            for l,h in zip(vals[::2],vals[1::2]):
                if h[0]>-80 and l[0]<80 and h[0]-l[0]>.8:r.append([*l,*h])
    return sorted(r)
if __name__=='__main__':
 for key in axes:
    print(key)
    for s in (-360,-210,0,180,330):
        print(s,section(key,s)[:5])
