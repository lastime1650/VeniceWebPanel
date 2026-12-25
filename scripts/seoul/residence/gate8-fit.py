"""Fit Foreon lettering and the garage gate front independently of the road axis."""
from residence_sources import *
import runpy
util=runpy.run_path(str(Path(__file__).with_name('court-fit.py')))
camera=util['camera']
# Centres of the same edges on the two panoramas (scaled widths and native FOV)
origin=camera(24,'284',1010)[0]
U=np.array([.30235743,-.95319462])
D=np.array([-U[1],U[0]])
def local(p):return [round(float((p-origin)@t),3)for t in (U,D)]
def fit(a,b):
    left=[];right=[]
    for n,x in ((108,a),(24,b)):
        eye,d,u,f,h=camera(n,'284',1010)
        axis=u*f-d*(x-505)
        left.append(axis);right.append(axis@eye)
    xy=np.linalg.solve(left,right)
    dist=[]
    for n in (108,24):
        eye,d,u,f,h=camera(n,'284',1010)
        dist.append(round(float((xy-eye)@d),3))
    return [xy.round(3).tolist(),local(xy),dist]
measures=[(439,141),(457,157),(724,398),(694,371),(657,342),(763,441),(475,211)]
data=[fit(a,b)for a,b in measures]
for n in (24,108,107):print(n,local(camera(n,'284',1010)[0]))
print(*data,sep='\n')
save(root/'gate8-fit.json',dict(reference=[24,108],origin=origin.tolist(),axis=U.tolist(),measurements=measures,triangulated=data))
