"""Validate surveyed Metrob'l portal centres from three 2026-06-29 stations.
Plan is held at the 101 / 102 building gap, with no vertex or camera nudges.
"""
from residence_sources import *
import runpy
camera=runpy.run_path(str(Path(__file__).with_name('court-fit.py')))['camera']
origin=np.array([-6723.04,-8249.20])
S=np.array([.04661593,-.99891289]);D=np.array([-S[1],S[0]])
def world(s,d):return origin+s*S+d*D
def local(p):return [round(float((p-origin)@t),3)for t in (S,D)]
# Two jambs, sampled close to the grade, plus two near-field height estimates.
controls=[(35,'284',773,[317,487],[290,284]),(113,'284',1000,[18,313],[387,373]),(114,'284',900,[639,800],[333,323])]
def fit():
    surveyed=[];errors=[]
    for i,(s,d0) in enumerate(((.75,-.34),(8.68,-.34))):
        plan=world(s,d0)
        left=[];right=[]
        for n,angle,width,x,y in controls:
            eye,d,u,f,h=camera(n,angle,width)
            axis=u*f-d*(x[i]-width*.5)
            left.append(axis/np.linalg.norm(axis));right.append(axis@eye/np.linalg.norm(axis))
            v=plan-eye
            dot=v@d
            px=width*.5+v@u*f/dot
            delta=math.atan2(x[i]-width*.5,f)-math.atan2(v@u,dot)
            err=math.sin(delta)*np.linalg.norm(v)
            errors.append(dict(camera=n,post=i,reference=x[i],projected=round(px,2),width=width,y=y[i],range=round(float(np.linalg.norm(v)),2),angle=round(math.degrees(delta),2),lateral=round(err,3)))
        hit=np.linalg.lstsq(left,right,rcond=None)[0]
        surveyed.append(dict(post=i,position=local(hit),plan=local(plan),difference=round(float(np.linalg.norm(plan-hit)),3)))
    return surveyed,errors
def marks():
    # Approximate ground intersection is a cross-check on scale only. A
    # vanishingly small change to pitch at this range will change these numbers.
    locations={}
    for n,angle,width,observed in [
        (113,'284',1000,[(320,451),(357,366),(765,355),(750,401),(545,384),(678,380),(311,374),(790,433)]),
        (114,'284',900,[(191,422),(250,351),(552,325),(676,360),(424,363),(570,355),(639,333),(545,449)]),
        (35,'284',773,[(317,290),(487,284),(285,366),(445,343)])]:
        eye,d,u,f,h=camera(n,angle,width)
        hits=[]
        for x,y in observed:
            hits.append(local(eye+(d*f+u*(x-width*.5))*2.49/(y-h*.5)))
        locations[n]=dict(station=local(eye),observed=observed,approximate=hits)
    return locations
if __name__=='__main__':
    posts,residual=fit();check=marks()
    data=dict(controls=controls,posts=posts,residual=residual,marks=check)
    save(root/'metro-fit.json',data)
    print(posts);print([v['lateral'] for v in residual])
    for n,k in check.items():print(n,k['station'],k['approximate'])
