"""Make a version-pinned, sparse paint overlay. Never write the surveyed tiles."""
from contacts import *
from cross import zebras,envelope
from shapely.affinity import translate
from time import perf_counter
import gc
clock=perf_counter()
def oldlegs():
    # A shifted city copy can place a crossing over both a stop bar and a lane arrow
    # even though their centroids were >2m apart during the original import.
    zz=cached('zmeta');zs=cached('zebras')
    known=[i for i,(n,y,a) in enumerate(zz) if n.startswith('B')]
    index=sh.STRtree([zs[i] for i in known])
    stop=Counter(n for key,i,a,b,k,par,n,st in cached('zcuts')if k=='530' and b-a>.8)
    hit=Counter(zz[j][0] for i,j in cached('az'))
    drop=set()
    for j,(n,y,a) in enumerate(zz):
        if not n.startswith('X') or not(stop[n]or hit[n]):continue
        g=zs[j]
        if stop[n] and hit[n]:
            drop.add(n)
            continue
        for v in index.query(g,predicate='dwithin',distance=5):
            k=known[v]
            if zz[k][1]!=y or abs(cos(zz[k][2]-a))<.94:continue
            p=g.centroid;q=zs[k].centroid
            u=abs((q.x-p.x)*cos(a)+(q.y-p.y)*sin(a))
            t=abs((q.x-p.x)*sin(a)-(q.y-p.y)*cos(a))
            if u<9 and t<max(3,.28*math.sqrt(max(g.area,zs[k].area))) and (hit[n] or stop[n]>0):
                drop.add(n);break
    return drop
def marks(drop):
    zz=cached('zmeta');zs=cached('zebras')
    meta,gs=cached('arrowsVisible');afix=cached('afix')
    links=cached('a2')
    b3=cached('b3')
    def same(i,j):
        return levels(meta[i][9],meta[j][9]) and abs(b3[meta[i][2]][1]-b3[meta[j][2]][1])<2.2
    changed=[];review=[];omitted=[];reasons=Counter()
    for key,i,w,lo,hi,code,x,z in cached('bike'):
        if hi-lo>=1.25:
            afix[key][i]=[round((lo+hi)*.5,4),round(hi-lo,4)]
            reasons['bikeWidth']+=1
    # A merged box in the older survey lies on a later, single lane at the same elevation.
    for i,r in enumerate(meta):
        if r[2]=='B319BS840150' and any(m[2]=='B3251H170701' and gs[i].intersection(gs[j]).area>.12 for j,m in enumerate(meta)):
            omitted.append([r[2],'duplicate-2019']);afix[r[0]][r[1]]=None
    # Only touch stations that hit a second layer. Avoid interpreting a dashed gap as a line.
    hit=set(j for k,i,j,*_ in cached('ink'))
    hit.update(i for i,j in cached('az') if zz[j][0] not in drop)
    ag=sh.STRtree(gs);zt=sh.STRtree(zs)
    s,t=ag.query(gs,predicate='intersects')
    for i,j in zip(s[s<t].tolist(),t[s<t].tolist()):
        if same(i,j):hit.update([i,j])
    paint=[];classes=[]
    for k in names:
        rows=data(k)[0]
        for st,s0,c,y,labels in rows:
            if len(c)>1:
                paint.append(line(c));classes.append((st,s0,int(y[0])))
    tree=sh.STRtree(paint)
    print('hits',len(hit),'older zebra',len(drop))
    moved=[]
    for i in sorted(hit):
        r=meta[i]
        key,ri,code,kind,x,z,a,l,w,y,link,d,b,src,turn=r
        if afix[key].get(ri,True) is None:continue
        geo=gs[i]
        obstacles=[]
        nearby=zt.query(geo,predicate='dwithin',distance=1.45)
        for j in nearby:
            if zz[j][0]not in drop and levels(y,zz[j][1]):obstacles.append(zs[j])
        for j in ag.query(geo,predicate='dwithin',distance=2.6):
            m=meta[j]
            if i!=j and same(i,j) and afix[m[0]].get(m[1],True) is not None:obstacles.append(gs[j])
        window=geo.envelope.buffer(1.55)
        for j in tree.query(window,predicate='intersects'):
            st,s0,h=classes[j]
            if not levels(y,h):continue
            g=paint[j];style=ix['styles'][st]
            width=style['w']*.5
            for u,v in stations(g,window):
                for role in range(2 if style['dbl']else 1):
                    dash=style['d1' if role==0 else 'd2']
                    if dash:
                        on,off=dash;P=on+off
                        intervals=((max(u,idx*P-s0),min(v,idx*P-s0+on)) for idx in range(math.floor((s0+u)/P),math.floor((s0+v)/P)+1))
                    else:intervals=[(u,v)]
                    for e,f in intervals:
                        if f<=e:continue
                        piece=substring(g,e,f)
                        if style['dbl']:piece=piece.offset_curve((1 if role else -1)*style['gap'])
                        obstacles.append(piece.buffer(width,quad_segs=3,cap_style='flat'))
        if not obstacles:continue
        if not any(geo.intersection(o).area>.00001 for o in obstacles):continue
        hard=sh.union_all(obstacles).buffer(.025,quad_segs=3)
        # No speculative turn changes. Small offsets must fit the original A2 lane
        # and clear all stops, white ink and adjacent symbols in the same layer.
        best=None
        if src!='uncertain' and d<=1.95:
            g=links[link][0]
            for u,v in sorted(((u*.10,v*.10) for u in range(-12,13) for v in range(-12,13) if 0<u*u+v*v<=144),key=lambda p:p[0]**2+p[1]**2):
                dx=round(u*cos(b)+v*sin(b),4);dz=round(u*sin(b)-v*cos(b),4)
                q=sh.Point(x+dx,z+dz)
                if g.distance(q)>min(1.32,max(.79,d+.09)):continue
                proposed=translate(geo,dx,dz)
                if not hard.intersects(proposed):
                    best=(dx,dz,proposed);break
        if best:
            dx,dz,p=best
            afix[key][ri]=[round(a,7),dx,dz]
            changed.append([code,dx,dz,link]);gs[i]=p
        else:
            reached=[zz[j][0]for j in nearby if zz[j][0]not in drop and levels(y,zz[j][1]) and geo.intersection(zs[j]).area>.00001]
            if reached:
                # Conflicting records, no safe same-lane placement. Do not paint across pedestrians.
                afix[key][ri]=None;omitted.append([code,'crossing',*reached])
            else:review.append([code,kind,x,z,link,src])
    print('moved',len(changed),'hold',len(omitted),'review',len(review))
    active=[i for i,r in enumerate(meta)if afix[r[0]].get(r[1],True)is not None]
    after=[gs[i]for i in active];ia=sh.STRtree(after)
    q,t=ia.query(after,predicate='intersects')
    conflicts=[[meta[active[i]][2],meta[active[j]][2]]for i,j in zip(q[q<t],t[q<t])if same(active[i],active[j]) and after[i].intersection(after[j]).area>.0001]
    crosshits=[[meta[active[i]][2],zz[j][0]] for i,j in zip(*zt.query(after,predicate='intersects'))if zz[j][0] not in drop and levels(meta[active[i]][9],zz[j][1]) and after[i].intersection(zs[j]).area>.0001]
    print('symbol overlaps',len(conflicts),'zebra',len(crosshits))
    save(ref/'placement.json',dict(bike=reasons,conflicts=conflicts,crosshits=crosshits,moved=changed,held=omitted,review=review,oldCity=sorted(drop)))
    dump('afinal',afix)
    dump('visible',([meta[i]for i in active],after))
if __name__=='__main__':
    drop=oldlegs();marks(drop)
    print('seconds',round(perf_counter()-clock,2))
