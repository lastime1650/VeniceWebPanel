"""Use signed B3 station axes. Keep proven merge diagonals and all protected kinds."""
from cross import *
from shapely.affinity import affine_transform
def arrows():
    forms={}
    for k,(span,ts)in read(ref/'shapes.json').items():
        tris=sh.polygons(np.array(ts).reshape(-1,3,2))
        shape=sh.union_all(tris)
        assert shape.is_valid and shape.geom_type=='Polygon' and abs(shape.area-sum(sh.area(tris)))<1e-7
        forms[k]=(shape,span)
    return forms
def outline(f,k,x,z,a,l,w):
    shape,span=f[k]
    u=min(10.8,max(2,l))/5;v=min(1.16,max(.86,w/span))
    return affine_transform(shape,[u*cos(a),v*sin(a),u*sin(a),-v*cos(a),x,z])
def run():
    fixes=defaultdict(dict);rows=cached('arrows');report=Counter();history=[];manual=[]
    dates={e['id']:int(e['date'] or '0')for e in stream('B3')if str(e['date']).isdigit()}
    for r in rows:
        key,j,code,kind,x,z,a,l,w,y,link,d,b,src,turn=r
        if b is None:continue
        if abs(turn)>90:
            r[6]=a=wrap(a+pi);report['reverse']+=1
        delta=abs(wrap(b-a))
        if not kind.startswith('543')and math.radians(6)<delta and d<=1.25 and (delta<.52 or (src=='direct' and d<.6)):
            r[6]=a=b;report['skew']+=1
        if kind in ('5431','5432'):
            # The long axis already encodes the diagonal. Only reflect a merge
            # when both the linked lane and the oblique angle are unambiguous.
            if src=='direct' and d<1 and .22<delta<.86 and (wrap(b-a)>0)!=(kind=='5431'):
                r[6]=a=wrap(2*b-a);report['merge']+=1
        if abs(wrap(a-(b-math.radians(turn))))>1e-4:
            fixes[key][j]=round(a,7);history.append([code,kind,link,src,d,turn,round(a,7)])
    rows.extend([key,j,*r,None,None,None,'other',None]for key,j,r in allrows(1) if r[1] in ('534','544'))
    boxes=polys([r[3:] for r in rows])
    i,j=sh.STRtree(boxes).query(boxes,predicate='intersects')
    ix1,ix2=i[i<j],j[i<j]
    ratios=sh.area(sh.intersection(boxes[ix1],boxes[ix2]))/np.minimum(sh.area(boxes[ix1]),sh.area(boxes[ix2]))
    dead=set()
    def score(t):
        _,_,code,kind,x,z,a,l,w,y,link,d,b,src,turn=rows[t]
        return (int(src!='uncertain'),dates.get(code,0),int(src=='direct'),-float(d or 0),code)
    for ratio,u,v in sorted(zip(ratios,ix1.tolist(),ix2.tolist()),reverse=True):
        if ratio<.24:break
        u,v=sorted((u,v),key=score,reverse=True)
        a,b=rows[u],rows[v]
        if not levels(a[9],b[9])or u in dead or v in dead:continue
        if a[3] in ('534','544') or b[3] in ('534','544'):
            if a[3]!=b[3] or ratio<.56:continue
        elif ratio<.48 and (a[10]!=b[10] or ratio<.32):continue
        if abs(cos(a[6]-b[6]))<.92:continue
        if a[3]!=b[3] and a[10]!=b[10] and dates.get(a[2],0)==dates.get(b[2],0):continue
        dead.add(v);report['duplicate-'+b[3]]+=1;fixes[b[0]][b[1]]=None
        manual.append([a[2],a[3],b[2],b[3],round(float(ratio),3),dates.get(a[2]),dates.get(b[2])])
    print('corrections',len(history),'duplicates',len(manual))
    forms=arrows();geos=[];meta=[]
    for i,r in enumerate(rows):
        if i in dead or r[3] not in forms:continue
        geos.append(outline(forms,*r[3:9]))
        meta.append(r)
    print('visible raw',len(geos))
    i,j=sh.STRtree(geos).query(geos,predicate='intersects')
    left=[]
    for u,v in zip(i[i<j],j[i<j]):
        a,b=meta[u],meta[v]
        if not levels(a[9],b[9]):continue
        overlap=geos[u].intersection(geos[v]).area
        if overlap>.001:left.append([a[2:10],b[2:10],round(overlap,4)])
    print('remaining arrow overlap',len(left))
    dump('afix',fixes);dump('arrowsVisible',(meta,geos))
    save(ref/'symbols.json',dict(counts=report,history=history,duplicates=manual,overlaps=left,
                               undecided=[r[:11] for r in meta if r[13]=='uncertain']))
if __name__=='__main__':run()
