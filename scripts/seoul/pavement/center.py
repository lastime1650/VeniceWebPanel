"""Resolve A2/B2 plan conflicts using raw heights, other surveyed links, and dashes."""
from lanes import *
def classify():
    raw=cached('candidates')
    keys={v[6] for v in raw}
    original={e['id']:line(e['parts'][0][:,[0,2,1]]) for e in stream('B2') if e['id'] in keys and len(e['parts'][0])>1}
    links=cached('a2');rows=[];stats=Counter()
    lane=list(links);tree=sh.STRtree([links[k][0] for k in lane])
    loaded=''
    for key,ri,st,a,b,kind,code,link,d,e,z,delta,linked,left,right in raw:
        if loaded!=key:loaded=key;runs=data(key)[0]
        g=line(runs[ri][2])
        m=g.interpolate((a+b)/2)
        source=original.get(code)
        if source is None:stats['no-source']+=1;continue
        survey=source.interpolate(source.project(m))
        reason='review'
        height=abs(survey.z-z)
        support=[]
        if survey.distance(m)>.35:reason='unmatched'
        elif height>1.35:reason='level'
        elif kind not in ('503','506','504','502'):reason='other'
        else:
            q=links[link][0]
            p0=g.interpolate(a);p1=g.interpolate(b)
            angle=atan2(p1.y-p0.y,p1.x-p0.x)
            for k in tree.query(m,predicate='dwithin',distance=4.6):
                other=lane[k]
                if other==link or links[other][1]!='6':continue
                g2=links[other][0]
                t=g2.project(m)
                if min(t,g2.length-t)<1:continue
                pt=g2.interpolate(t)
                v,w=g2.interpolate(t-1),g2.interpolate(t+1)
                if abs(pt.z-z)>1.2 or abs(cos(angle-atan2(w.y-v.y,w.x-v.x)))<.966:continue
                support.append([other,round((pt.x-m.x)*sin(angle)-(pt.y-m.y)*cos(angle),3)])
            # Separate a lane change/taper from superposed surveys.
            if any(abs(dx)<2.1 for _,dx in support):reason='taper'
            elif not any(2.45<abs(dx)<4.6 for _,dx in support):reason='single'
            elif min(d,e,q.length-d,q.length-e)<.35 and b-a<6:reason='junction'
            elif min(p0.distance(q),p1.distance(q))>.31 and b-a<6:reason='oblique'
            elif delta<=.24 and height<=.65:reason='candidate'
        stats[reason]+=1
        rows.append([key,ri,a,b,kind,code,link,m.x,m.y,round(height,3),linked,support,left,right,reason])
    print(stats)
    save(ref/'center.json',dict(stats=stats,rows=rows))
if __name__=='__main__':classify()
