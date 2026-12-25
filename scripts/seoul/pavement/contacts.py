"""Intersect actual tessellated symbols with active portions of survey strokes."""
from lanes import *
def visible(st,s0,a,b):
    if b<=a:return 0
    if not st['d1']:return b-a
    on,off=st['d1'];period=on+off
    def F(s):return on*math.floor(s/period)+min(on,s%period)
    return F(s0+b)-F(s0+a)
def measure():
    meta,arrow=cached('arrowsVisible')
    tree=sh.STRtree(arrow)
    zebra=cached('zebras');zm=cached('zmeta')
    ztree=sh.STRtree(zebra)
    pairs=ztree.query(arrow,predicate='intersects')
    az=[[i,j]for i,j in zip(*pairs.tolist()) if levels(meta[i][9],zm[j][1])]
    print('arrow-zebra',len(az));dump('az',az)
    b2=cached('b2');ln=[];hist=Counter();bike=[];afix=cached('afix')
    for key in names:
        rows,gg,ss=data(key)
        for i,(code,kind,x,z,a,l,w,y) in enumerate(gg):
            if kind!='534' or afix[key].get(i,1) is None:continue
            hits=ztree.query(sh.Point(x,z),predicate='dwithin',distance=l*.5+w*.5)
            # Transform measured zebra hulls to bicycle frame; look up the usable width
            # spanning the full length. The direction of crossing is the long axis.
            from shapely.affinity import affine_transform
            lo,hi=-w/2,w/2
            for h in hits:
                if not levels(y,zm[h][1]):continue
                poly=affine_transform(zebra[h],[cos(a),sin(a),sin(a),-cos(a),-x*cos(a)-z*sin(a),-x*sin(a)+z*cos(a)])
                clipped=poly.intersection(sh.box(-l/2,-w/2,l/2,w/2))
                if clipped.area<.001:continue
                x1,y1,x2,y2=clipped.bounds
                if x2-x1<l*.2:continue
                if y1-lo>hi-y2:hi=min(hi,y1-.03)
                else:lo=max(lo,y2+.03)
            if hi-lo<w-.001:bike.append([key,i,w,lo,hi,code,x,z])
        if not rows:continue
        geos=[line(c) for st,s0,c,y,ls in rows]
        idx,au=tree.query(geos,predicate='dwithin',distance=.5)
        for i,j in zip(idx.tolist(),au.tolist()):
            st,s0,c,y,labels=rows[i];g=geos[i];r=meta[j];style=ix['styles'][st]
            if not labels:continue
            h=style['w']*.5+(style['gap'] if style['dbl']else 0)
            if g.distance(arrow[j])>h:continue
            s=np.r_[0,np.cumsum(np.linalg.norm(np.diff(c,axis=0),axis=1))]
            for a,b in stations(g,arrow[j].buffer(h+.015,quad_segs=4)):
                t=(a+b)*.5
                if not agrees(y,s,t,r[9]):continue
                kind=spanKind(labels,t+s0,b2)
                paint=visible(style,s0,a,b)
                if paint<=.002:continue
                hist[kind]+=1
                ln.append([key,i,j,kind,a,b,round(paint,3),st])
    print('arrow-line',len(ln),hist)
    print('bicycle-zebra',len(bike),sum(hi-lo>=1.25 for k,i,w,lo,hi,*_ in bike))
    dump('ink',ln);dump('bike',bike)
if __name__=='__main__':measure()
