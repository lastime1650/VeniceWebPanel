"""Measure overlapping *white stripes* instead of crossing centroid distance."""
from stock import *
def polys(rows):
    x,z,a,l,w=np.array([r[1:6] for r in rows]).T
    u=l[:,None]*np.array([-.5,.5,.5,-.5])
    v=w[:,None]*np.array([-.5,-.5,.5,.5])
    c,s=np.cos(a[:,None]),np.sin(a[:,None])
    return sh.polygons(np.stack((x[:,None]+c*u-s*v,z[:,None]+s*u+c*v),axis=-1))
def envelope(rows):
    p=polys(rows)
    return sh.convex_hull(sh.multipoints(sh.get_coordinates(p)))
def zebras():
    groups=[]
    for key in names:
        for i,r in enumerate(data(key)[2]):
            if '/s' not in r[0]:continue
            code,no=r[0].rsplit('/s',1)
            if no=='0':
                rows=[];groups.append((key,code,rows))
            assert groups[-1][1]==code and int(no)==len(rows)
            rows.append((i,*r[1:]))
    return groups
def levels(y1,y2):
    if y1==-32768 or y2==-32768:return y1==y2
    return abs(y1-y2)<175
def conflicts(gs,hull,keep=None):
    tree=sh.STRtree(hull)
    a,b=tree.query(hull,predicate='intersects')
    pairs=[]
    for i,j in zip(a[a<b].tolist(),b[a<b].tolist()):
        k,n,r=gs[i];t,m,s=gs[j]
        if keep is not None and not(keep[i] and keep[j]):continue
        if not levels(r[0][6],s[0][6]):continue
        p,q=hull[i],hull[j]
        common=sh.intersection(p,q).area
        if common<.001:continue
        x,y=polys(r),polys(s)
        sa,sb=sh.STRtree(x).query(y,predicate='intersects')
        area=sh.area(sh.intersection(x[sb],y[sa]))
        hits=[(int(f),int(g),round(float(h),5)) for f,g,h in zip(sb,sa,area) if h>.0001]
        if not hits:continue
        ang=math.degrees(math.acos(min(1,abs(cos(r[0][3]-s[0][3])))))
        pairs.append((i,j,common/min(p.area,q.area),ang,hits))
    return pairs
if __name__=='__main__':
    gs=zebras();print('groups',len(gs))
    hull=[envelope(r) for k,n,r in gs]
    pairs=conflicts(gs,hull)
    print('contacts',len(pairs),sum(len(v[-1]) for v in pairs))
    print(Counter((gs[i][1][0]+gs[j][1][0],int(o*4),int(a>=30)) for i,j,o,a,h in pairs))
    dump('pairs',(hull,pairs))
    def fmt(i):
        k,n,r=gs[i]
        return [k,n,len(r),*hull[i].centroid.coords[0],r[0][3]]
    save(ref/'clashes.json',[[fmt(i),fmt(j),round(o,4),round(a,3),round(sum(z for x,y,z in h),3)] for i,j,o,a,h in pairs])
