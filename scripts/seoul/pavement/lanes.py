"""Linear reference on decoded coordinates. Never trim stop bars to repair lane-centre records."""
from stock import *
from cross import levels
from shapely.ops import substring
def simplify(cuts,seam=.01):
    out=[]
    for a,b in sorted(cuts):
        if b<=a:continue
        if out and a<=out[-1][1]+seam:out[-1][1]=max(out[-1][1],b)
        else:out.append([a,b])
    return out
def parts(g):
    return [v for v in sh.get_parts(g) if v.geom_type=='LineString' and v.length>1e-5]
def stations(road,shape):
    for piece in parts(road.intersection(shape)):
        a,b=sorted(road.project(sh.Point(q)) for q in (piece.coords[0],piece.coords[-1]))
        if b>a:yield a,b
def agrees(y,s,t,h):
    i=np.searchsorted(s,t)
    v=int(y[min(i,len(y)-1)])
    return levels(v,h)
def spanKind(labels,t,b2):
    row=min(labels,key=lambda r:max(0,r[1]-t,t-r[2]))
    return b2.get(row[0].split('~')[0],['?'])[0]
def intersections():
    zmeta=cached('zmeta');hulls=cached('zebras');tree=sh.STRtree(hulls)
    b2=cached('b2')
    counts=Counter();cuts=[];ends=defaultdict(list);odd=[];split=0
    for key in names:
        rows=data(key)[0]
        geos=[line(c) for st,s0,c,y,ls in rows]
        if not rows:continue
        li,zi=tree.query(geos,predicate='dwithin',distance=.7)
        for i,h in zip(li.tolist(),zi.tolist()):
            st,s0,c,y,labels=rows[i];style=ix['styles'][st];g=geos[i]
            w=style['w']/2+(style['gap'] if style['dbl'] else 0)
            if not labels or g.distance(hulls[h])>w+.009:continue
            name,yz,az=zmeta[h]
            s=np.r_[0.,np.cumsum(np.linalg.norm(np.diff(c,axis=0),axis=1))]
            # Buffer by physical paint half-width before cutting. No phase reset.
            for a,b in stations(g,hulls[h].buffer(w+.045,quad_segs=4)):
                t=(a+b)/2
                if not agrees(y,s,t,yz):continue
                kind=spanKind(labels,t+s0,b2)
                q=g.interpolate(min(g.length,t+.6));p=g.interpolate(max(0,t-.6))
                parallel=abs(cos(atan2(q.y-p.y,q.x-p.x)-az))
                counts[kind]+=1
                cuts.append([key,i,a,b,kind,round(parallel,3),name,st])
        for i,(st,s0,c,y,labels) in enumerate(rows):
            if not labels:continue
            g=geos[i]
            for j,code in ((0,labels[0][0]),(-1,labels[-1][0])):
                x,z=c[j]
                if x%1000==0 or z%1000==0:
                    ends[round(x,3),round(z,3),st].append([key,i,j,int(y[j]),float(s0+(g.length if j==-1 else 0)),code])
    matched=[]
    for (x,z,st),ee in ends.items():
        if len(ee)!=2:continue
        left,right=sorted(ee,key=lambda r:r[2])
        if left[2]!=-1 or right[2]!=0 or left[0]==right[0] or left[-1]!=right[-1]:continue
        matched.append([float(x),float(z),st,left,right])
    print('crossings',len(cuts),counts)
    print('boundary',len(matched),'drift',np.percentile([abs(l[4]-r[4]) for x,z,st,l,r in matched],[50,95,100]))
    dump('seams',matched);dump('zcuts',cuts)
def centers():
    # A2 survey centrelines, excluding intersections (link type 1) and overlapping elevated lines.
    links=cached('a2')
    lines=[(k,g) for k,(g,t) in links.items() if t=='6' and g.length>5]
    links=None
    tree=sh.STRtree([g for k,g in lines])
    b2=cached('b2')
    candidates=[];counts=Counter()
    for key in names:
        rows=data(key)[0]
        if not rows:continue
        geos=[line(c) for st,s0,c,y,ls in rows]
        i,j=tree.query(geos,predicate='dwithin',distance=.34)
        for ri,li in zip(i.tolist(),j.tolist()):
            st,s0,c,y,labels=rows[ri];g=geos[ri]
            if not labels or (y!=-32768).any() or g.length<3.5:continue
            k,link=lines[li]
            if link.length<3.5:continue
            for a,b in stations(g,link.buffer(.34,cap_style='flat',quad_segs=2)):
                if b-a<3.5:continue
                t=(a+b)/2
                kind=spanKind(labels,s0+t,b2)
                p,q=g.interpolate(a),g.interpolate(b)
                d,e=link.project(p),link.project(q)
                if abs(e-d)<.965*(b-a):continue
                z=link.interpolate((d+e)/2).z
                id_=min(labels,key=lambda r:max(0,r[1]-t-s0,s0+t-r[2]))[0].split('~')[0]
                attr=b2.get(id_,['?']*5)
                counts[kind]+=1
                candidates.append([key,ri,st,a,b,kind,id_,k,d,e,z,round(link.distance(g.interpolate(t)),3),int(k in attr[2:4]),attr[2],attr[3]])
    print('centres',len(candidates),counts)
    dump('candidates',candidates)
if __name__=='__main__':
    if '--centres' not in sys.argv:intersections()
    if '--crossings' not in sys.argv:centers()
