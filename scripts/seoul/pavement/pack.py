"""Publish only sparse deltas in the local work folder. Distances are metres."""
from contacts import *
from cross import zebras,polys
from functools import lru_cache
@lru_cache(maxsize=32)
def runs(key):return data(key)[0]
def seams():
    out=defaultdict(dict);n=Counter()
    for x,z,st,l,r in cached('seams'):
        key,i,j,yl,s,_=l;k,m,_,yr,t,_=r
        if not levels(yl,yr):continue
        p=runs(key)[i];q=runs(k)[m]
        u=p[2][-1]-p[2][-2];v=q[2][1]-q[2][0]
        if min(np.linalg.norm(u),np.linalg.norm(v))<.001:continue
        a=atan2(u[1],u[0]);b=atan2(v[1],v[0])
        if abs(wrap(a-b))>.65:continue
        if abs(wrap(a-b))>.00005:
            heading=round(wrap(a+wrap(b-a)*.5),7)
            out[key].setdefault(i,[None,None,None])[1]=heading
            out[k].setdefault(m,[None,None,None])[0]=heading
            n['tangent']+=1
        style=ix['styles'][st]
        if (style['d1'] or style['d2']) and abs(s-t)>.0001 and t>p[1] and abs(s-t)<.25:
            out[key].setdefault(i,[None,None,None])[2]=round(t,6);n['phase']+=1
    return out,n
def preserve_edge(rows,zfix,key,i,st):
    # Keep the outline of an island or a stop bar along a zebra end.
    # Trim only touching ends, retaining at least 65% of every stripe.
    style=ix['styles'][st]
    band=line(runs(key)[i][2]).buffer(style['w']*.5+(.15 if style['dbl'] else 0)+.035,quad_segs=4)
    edits=[]
    for tile,records in rows:
        for ri,x,z,a,l,w,_,_ in records:
            patch=zfix[tile].get(ri)
            if patch==0:continue
            off,size=patch or (0,l)
            u,v=cos(a),sin(a)
            p=polys([(ri,x+u*off,z+v*off,a,size,w)])[0]
            if not p.intersects(band):continue
            proj=(sh.get_coordinates(p.intersection(band))-[x,z])@[u,v]
            if not len(proj):continue
            lo,hi=off-size/2,off+size/2
            if proj.min()-lo>hi-proj.max():hi=proj.min()-.01
            else:lo=proj.max()+.01
            if hi-lo<.65*l:return False
            edits.append((tile,ri,[round((lo+hi)/2,4),round(hi-lo,4)]))
    for tile,ri,p in edits:zfix[tile][ri]=p
    return True
def compile():
    patches=defaultdict(lambda:defaultdict(list));afix=cached('afinal')
    plan=read(ref/'placement.json')
    old=set(plan['oldCity'])
    zfix=cached('zfix')
    tangential={r[6]for r in cached('zcuts')if r[5]<.42}
    edgeRows=defaultdict(list)
    for key,n,rows in zebras():
        if n in tangential:edgeRows[n].append((key,rows))
        if n in old:
            for ri,*_ in rows:zfix[key][ri]=0
    stats=Counter();styles=Counter()
    for key,i,a,b,k,angle,n,st in cached('zcuts'):
        if n in old:continue
        # Dashed gaps are already empty and stay on the original station phase.
        sty=ix['styles'][st]
        if angle<.42 and k in ('501','505','515','530','531') and preserve_edge(edgeRows[n],zfix,key,i,st):
            stats['keptEdge']+=1;continue
        if not sty['dbl'] and sty['d1'] and visible(sty,runs(key)[i][1],max(0,a-.1),b+.1)<1e-6:
            stats['alreadyClear']+=1;continue
        patches[key][i].append((a,b));styles[k]+=1
    # Only mask obsolete narrow lane overlays when they cover the *actual* paint
    # of an independently linked arrow at road level. Retain all medians and stops.
    meta,geo=cached('visible');b2=cached('b2')
    review={e[0]for e in plan['review']};conflicts=[];source={}
    ids=set()
    for k,r,j,kind,*_ in cached('ink'):
        if kind in ('503','506','525'):
            ids.update(t[0].split('~')[0]for t in runs(k)[r][4])
    for e in stream('B2'):
        if e['id']in ids and len(e['parts'][0])>1:source[e['id']]=line(e['parts'][0][:,[0,2,1]])
    b3=cached('b3')
    # Record heights can differ even where the terrain bake classified both as ground.
    tree=sh.STRtree([geo[j]for j,r in enumerate(meta)if r[2]in review])
    sel=[r for r in meta if r[2]in review]
    for key in names:
        rr=runs(key)
        if not rr:continue
        lines=[line(r[2])for r in rr]
        pairs=tree.query(lines,predicate='dwithin',distance=.5)
        for i,j in zip(*pairs.tolist()):
            st,s0,c,y,labels=rr[i];sty=ix['styles'][st];r=sel[j];g=lines[i]
            if not labels:continue
            h=sty['w']*.5+(sty['gap']if sty['dbl']else 0)
            if g.distance(tree.geometries[j])>h:continue
            for a,b in stations(g,tree.geometries[j].buffer(h+.05,quad_segs=4)):
                if visible(sty,s0,a,b)<.001 and not sty['dbl']:continue
                t=(a+b)/2;kind=spanKind(labels,s0+t,b2)
                label=min(labels,key=lambda v:max(0,v[1]-s0-t,s0+t-v[2]))[0].split('~')[0]
                state='review'
                if label in source:
                    q=source[label];h2=q.interpolate(q.project(g.interpolate(t))).z
                    if abs(h2-b3[r[2]][1])>1.5:state='vertical'
                    elif kind in ('503','506','525') and r[13]=='direct' and r[11]<=.68 and sty['c']=='w' and not sty['dbl']:
                        state='ink';patches[key][i].append((a,b));stats['arrowClear']+=1
                conflicts.append([key,i,label,kind,r[2],round(a,3),round(b,3),state])
    save(ref/'contacts.json',conflicts)
    edges,n=seams()
    counts=read(ref/'stock.json')['tiles']
    tiles={}
    for k in names:
        cuts={}
        for i,spans in patches[k].items():
            merged=simplify(spans,.09)
            cuts[i]=[[math.floor(1000*a)/1000,math.ceil(1000*b)/1000]for a,b in merged]
            stats['intervals']+=len(merged)
        stats['runs']+=len(cuts)
        if not(afix[k]or zfix[k]or edges[k]or cuts):continue
        tiles[k]=dict(n=counts[k][1:],z=zfix[k],a=afix[k],c=cuts,e=edges[k])
    doc=dict(v=1,base=ix['base'],builtAt=ix['builtAt'],tiles=tiles)
    content=json.dumps(doc,separators=(',',':'),allow_nan=False,sort_keys=True).encode()
    binary=gzip.compress(content,compresslevel=9,mtime=0)
    (work/'paint-v1.bin').write_bytes(binary)
    summary=dict(stats=stats,contacts=Counter(c[-1]for c in conflicts),seams=n,styles=styles,bytes=len(binary),
                 base=ix['base'],tiles=len(tiles),sha256=hashlib.sha256(binary).hexdigest())
    save(ref/'delta.json',summary)
    print(summary)
if __name__=='__main__':compile()
