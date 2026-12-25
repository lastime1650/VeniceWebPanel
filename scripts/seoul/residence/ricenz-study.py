"""Photo check for the 2010 surface walk at Jamsil Ricenz. Local +Z is south.
Do not use the underground station for the above-ground geometry. Photo
silhouettes are approximate. Recheck the small structures on a current visit."""
from residence_sources import *
from scipy.optimize import least_squares
from spatial import terrain,near_files
import runpy
camera=runpy.run_path('scripts/seoul/residence/court-fit.py')['camera']
obs=[[[23,"149",652,375,152,312],[23,"194",490,127,111,243],[127,"104",652,73,161,257],[127,"060",490,238,127,177],[128,"239",652,448,175,249],[128,"284",652,249,172,244]],[[23,"149",652,310,170,266],[23,"194",490,42,119,214],[128,"239",652,372,170,253],[128,"284",652,165,167,261]],[[23,"149",652,517,174,285],[23,"194",490,226,127,204],[127,"104",652,182,158,275],[127,"060",490,287,123,185]],[[127,"104",652,275,169,249],[127,"060",490,353,123,175],[128,"239",652,333,177,242],[128,"284",652,106,172,248]]]
roof=[[[23,"060",475,108,86,176],[23,"000",475,312,93,176],[127,"000",475,339,120,158],[128,"000",475,148,111,173],[128,"329",475,249,117,172]],[[23,"060",475,158,94,169],[23,"000",475,364,91,173],[127,"000",475,373,119,153],[128,"000",475,179,111,173],[128,"329",475,279,112,175]]]
def ray(t):
    n,k,w,p=t[:4]
    a,d,u,f,h=camera(n,k,w)
    q=d+u*((p-w*.5)/f)
    return a,q/np.linalg.norm(q)
def err(obs,q):
    return [float((q-a)@np.array([d[1],-d[0]])) for a,d in map(ray,obs)]
def corner(u,v,p):
    x,z,a,l,w=p;c=math.cos(a);s=math.sin(a)
    return np.array([x+c*l*u-s*w*v,z+s*l*u+c*w*v])
def errors(p):
    return np.array([x for i,g in enumerate(obs) for x in err(g,corner(i%2,i//2,p))])
fit=least_squares(errors,[-2197.3,-1187.43,.59,4.5,4.2],loss='soft_l1',f_scale=.31)
def ring(p):return [corner(i%2,i//2,p) for i in [0,1,3,2]]
def frame(pt,p):
    a=p[2];c=math.cos(a);s=math.sin(a)
    return sh.transform(pt,lambda xy:(xy-p[:2])@np.array([[c,-s],[s,c]]))
def asPolygon(r):return sh.Polygon(*[np.array(r[0]).reshape(-1,2),[np.array(g).reshape(-1,2)for g in r[1:]]]).buffer(0)
survey=load(root/'ricenz-plan.json')
towers=sh.union_all([sh.Polygon(p).buffer(0) for _,_,_,_,_,p in survey['sites']])
def getwalk():
    w0=load(root/'approach-rings.json')['23']['walk']
    starts=[asPolygon(r) for r in w0]
    for k in near_files(-2199,-1193,100):
        tree,classes=terrain(k)
        for j in tree.query(sh.box(-2252,-1245,-2145,-1130)):
            if classes[j]==2: starts.append(tree.geometries[j])
    return sh.union_all(starts)
walk=getwalk()
def sections(p,low,high,left=-24,right=24):
    w,t=frame(walk,p),frame(towers,p)
    for j in range(low,high,3):
        line=sh.LineString([(j,left),(j,right)])
        print(j,' '.join(tag+str([round(r.bounds[1],2),round(r.bounds[3],2)]) for g,tag in [(w,'W'),(t,'B')] for r in sh.get_parts(line.intersection(g)) if not r.is_empty))
def run():
    p=fit.x
    print('fit',p,'max error',round(float(max(abs(errors(p)))),2))
    print('corners',np.round(ring(p),3).tolist(),'walk',sh.Polygon(ring(p)).distance(walk))
    q=[least_squares(lambda x:err(g,x),[-2194,-1202]).x.tolist() for g in roof]
    print(q)
    sections(p,-13,21)
    sections([-2195.30,-1202.58,-1.38],-8,29,-9,16)
    # End cap of the granite wall, independently visible from the three stations.
    views=[[23,'329',510,325],[128,'284',510,452],[127,'000',510,284]]
    w=least_squares(lambda x:err(views,x),[-2203,-1216]).x
    assert max(map(abs,err(views,w)))<.5
    save(root/'ricenz-fit.json',dict(booth=p.tolist(),corners=obs,error=errors(p).round(4).tolist(),canopy=q,views=roof,dates=[2010],excluded=[129],wallEnd=w.tolist(),wallViews=views,wallResidualM=err(views,w)))
if __name__=='__main__':run()
