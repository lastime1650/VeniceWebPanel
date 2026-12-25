"""Resolve duplicate and clipped zebra legs. Distinct parallel crossings retain their widths."""
from cross import *
def repair():
    gs=zebras()
    hull,pairs=cached('pairs')
    assert len(gs)==len(hull)
    tree=sh.STRtree(hull)
    priority=sorted(range(len(gs)),key=lambda i:(gs[i][1].startswith('X'),-hull[i].area,gs[i][1],i))
    done=set();changed=defaultdict(dict);edits=Counter();history=[]
    for i in priority:
        key,name,rows=gs[i]
        p=hull[i];a=rows[0][3]
        obstacles=[]
        for j in sorted(tree.query(p)):
            if j not in done:continue
            k,n,s=gs[j]
            if not levels(rows[0][6],s[0][6]):continue
            q=hull[j]
            if not p.intersects(q):continue
            overlap=p.intersection(q).area
            if overlap<.0001:continue
            # Same survey repeated, or a local strip straddling a surveyed leg.
            parallel=abs(cos(a-s[0][3]))>.95
            duplicate=parallel and overlap>.27*min(p.area,q.area)
            if duplicate or sh.intersects(polys(rows)[:,None],polys(s)).any():
                obstacles.append((q,duplicate,n))
        if not obstacles:
            done.add(i);continue
        result=[]
        for r,poly in zip(rows,polys(rows)):
            ri,x,z,a,l,w,y,c=r
            lo,hi=-l/2,l/2
            reason=''
            ux,uz=cos(a),sin(a)
            for q,dup,n in obstacles:
                hit=poly.intersection(q)
                if hit.area<=.000001:continue
                u=(sh.get_coordinates(hit)-[x,z])@[ux,uz]
                start,end=u.min(),u.max()
                if start>=hi or end<=lo:continue
                if dup and (hit.area>poly.area*.28 or min(end,hi)-max(start,lo)>.55*l):
                    reason='duplicate';hi=lo;break
                # A corner of a different arm meets this stripe. Keep the connected long end.
                if start-lo>=hi-end:hi=math.floor((start-.035)*1000)/1000
                else:lo=math.ceil((end+.035)*1000)/1000
                reason='edge'
            if not reason:
                result.append(r);continue
            if hi-lo<min(.68,.45*l):
                changed[key][ri]=0;edits[reason]+=1
            else:
                offset=(lo+hi)*.5
                changed[key][ri]=[round(offset,4),round(hi-lo,4)];edits['trim']+=1
                result.append((ri,x+ux*offset,z+uz*offset,a,hi-lo,w,y,c))
        if len(rows)!=len(result) or any(r!=s for r,s in zip(rows,result)):
            history.append([key,name,len(rows),len(result),[n for _,_,n in obstacles]])
        if result:
            done.add(i);gs[i]=key,name,result;hull[i]=envelope(result)
    kept=sorted(done)
    final=[gs[i]for i in kept];after=[hull[i] for i in kept]
    remaining=conflicts(final,after)
    # Check pairs within a crossing, including coincident runs with identical rounded XW ids.
    within=0
    for key,name,rows in final:
        if len(rows)<2:continue
        rect=polys(rows)
        u,v=sh.STRtree(rect).query(rect,predicate='intersects')
        f=u<v
        if f.any():within+=int((sh.area(sh.intersection(rect[u[f]],rect[v[f]]))>.0001).sum())
    report=dict(groups=len(gs),hits=len(pairs),stripePairs=sum(len(h[-1])for h in pairs),
                remaining=len(remaining),within=within,groupsKept=len(final),edits=edits)
    print(report)
    save(ref/'zebras.json',dict(report=report,history=history))
    assert not remaining and not within
    dump('zebras',after)
    dump('zmeta',[(name,r[0][6],r[0][3])for _,name,r in final])
    dump('zfix',changed)
if __name__=='__main__':repair()
