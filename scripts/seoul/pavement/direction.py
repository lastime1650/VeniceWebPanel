"""Link each published B3 arrow to a surveyed local A2 tangent in the same vertical layer."""
from stock import *
def sources():
    links={}
    for e in stream('A2'):
        p=e['parts'][0]
        if len(p)<2:continue
        # Keep Z for layered junctions (source XYZ has height in column 1).
        shape=sh.simplify(line(p[:,[0,2,1]]),.04)
        if shape.length>.2:links[e['id']]=(shape,e['attr']['LinkType'])
    dump('a2',links)
    print('links',len(links))
    marks={}
    for e in stream('B3'):
        p=e['parts'][0]
        marks[e['id']]=(e['attr'].get('LinkID',''),float(p[:,1].mean()),e['set'])
    print('marks',len(marks))
    dump('b3',marks)
def tangent(g,p):
    s=g.project(p)
    q=g.interpolate(s)
    a=g.interpolate(max(0,s-2));b=g.interpolate(s+2)
    return q.distance(p),atan2(b.y-a.y,b.x-a.x),q.z,s,g.length-s
if __name__=='__main__':
    if '--cached' not in sys.argv:sources()
    links=cached('a2');marks=cached('b3')
    ls=list(links);tree=sh.STRtree([r[0] for r in links.values()])
    counts=Counter();rows=[]
    for key,j,(code,kind,x,z,a,l,w,y)in allrows(1):
        if not kind.startswith(('537','538','543')):continue
        p=sh.Point(x,z)
        link,h,dataset=marks[code]
        chosen=None
        if link in links:
            d,b,r,s,e=tangent(links[link][0],p)
            if d<2.35 and abs(h-r)<2.1 and abs(cos(b-a))>.45:
                chosen=(link,d,b,'direct')
        if chosen is None:
            q=[]
            for i in tree.query(p,predicate='dwithin',distance=2.1):
                d,b,r,s,e=tangent(tree.geometries[i],p)
                if abs(r-h)<1.65 and abs(cos(b-a))>.63 and min(s,e)>.05:q.append((d,ls[i],b))
            q.sort()
            if q and q[0][0]<=1.65 and all(cos(q[0][2]-t[2])>.8 or t[0]>q[0][0]+.55 for t in q):
                d,k,b=q[0];chosen=(k,d,b,'local')
        if chosen is None:
            counts['uncertain']+=1;rows.append([key,j,code,kind,x,z,a,l,w,y,link,None,None,'uncertain',None]);continue
        k,d,b,source=chosen
        delta=round(math.degrees(wrap(b-a)),3)
        counts[source]+=1
        if abs(delta)>90:counts[source+'-flip']+=1
        if 12<abs(delta)<90:counts[source+'-skew']+=1
        rows.append([key,j,code,kind,x,z,a,l,w,y,k,round(d,3),b,source,delta])
    print(counts)
    dump('arrows',rows)
    save(ref/'directions.json',dict(counts=counts,exceptions=[r for r in rows if r[-1] is None or abs(r[-1])>12]))
