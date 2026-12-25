"""Bailey: bearings use full frame, heights in same scaled raster.
Unrectified panoramas carry residuals. Use GIS for the facade line and grade.
The first fit is the left and right ends of the clear winter booth, not
the separate city bus roof. X,Y in photos are only local review notes."""
from residence_sources import *
from spatial import local
import runpy
camera=runpy.run_path('scripts/seoul/residence/court-fit.py')['camera']
frames=load(root/'edge-layout.json')
def axis(n):
    x,z,u,v=frames[str(n)]['frame']
    return np.array([x,z]),np.array([[u,-v],[v,u]])
def ray(t):
    n,k,w,p=t[:4]
    a,d,u,f,h=camera(n,k,w)
    return a,d+u*((p-w*.5)/f)
def estimate(frame,observations):
    A=[];b=[]
    for t in observations:
        eye,d=ray(t)
        normal=np.array([d[1],-d[0]])/np.linalg.norm(d)
        A.append(normal);b.append(normal@eye)
    O,J=axis(frame)
    x=np.linalg.lstsq(A,b,rcond=None)[0]
    err=[];ht=[]
    for n,k,w,p,y in observations:
        eye,d,u,f,h=camera(n,k,w)
        q=(x-eye)@d
        err.append(round(float(w*.5+(x-eye)@u*f/q-p),2))
        ht.append(round(float(2.65+(.5*h-y)*q/f),2))
    return dict(local=((x-O)@J).round(3).tolist(),residualPx=err,eave=ht,frames=observations)
def cross(frame,d,t):
    O,J=axis(frame)
    a,r=ray(t)
    u,v=(a-O)@J
    du,dv=r@J
    assert (d-v)/dv>0
    return round(float(u+(d-v)*du/dv),3)
def main():
    booth=[estimate(14,t)for t in [
        [[14,'000',552,410,174],[125,'284',552,283,173],[125,'329',665,105,210]],
        [[14,'000',552,463,174],[125,'284',552,326,171],[125,'329',665,184,210]]]]
    portal=[[cross(14,-15.6,[14,k,w,x]) for x in [a,b]] for k,w,a,b in [('000',552,156,264),('329',665,335,455)]]
    left=np.mean([e[0] for e in portal])
    right=np.mean([e[1] for e in portal])
    eastTrees=[[cross(13,-8.27,[n,k,w,p])for p in xy] for n,k,w,xy in [(124,'239',552,[93,244,489]),(13,'239',665,[317,605]),(123,'284',552,[126,296,388])]]
    b=np.array([m['local'] for m in booth])
    info=dict(booth=booth,boothCentre=b.mean(0).round(2).tolist(),guideWidth=round(float(np.linalg.norm(b[0]-b[1])),3),
        square=portal,opening=round(float(right-left),3),eastTrees=eastTrees,dates={n:next(m['photodate'][:10] for m in load('refs/roadview/residence/captures.json').values() if n in m['points']) for n in [13,14,123,124,125,126]})
    save(root/'bailey-fit.json',info)
    print(info['boothCentre'],info['guideWidth'],info['opening'],eastTrees)
    assert abs(info['opening']-7.51)<.5
    assert np.linalg.norm(b.mean(0)-[13.79,-7.35])<1
if __name__=='__main__':main()
