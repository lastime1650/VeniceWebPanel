"""Independently replay the public overlay. Test ink, not just the number of edits."""
from cross import *
from contacts import visible
from lanes import simplify
from symbols import arrows,outline
sys.path.insert(0,'scripts/seoul/infrastructure')
from spatial import source
def main():
    gu=[(r['NAME'],g)for r,g in source('G0100000') if r['BJCD'].startswith('11')]
    assert len(gu)==25
    namesGu,geom=zip(*gu);district=sh.STRtree(geom)
    counts={n:Counter()for n in namesGu};counts['outside']=Counter()
    def add(key,x,z):
        hit=district.query(sh.Point(x,z),predicate='intersects')
        row=namesGu[int(hit[0])] if len(hit) else 'outside'
        counts[row][key]+=1
    raw=Path('public/seoul-pavement/paint-v1.bin').read_bytes()
    assert hashlib.sha256(raw).hexdigest()==read(ref/'delta.json')['sha256']
    manifest=json.loads(gzip.decompress(raw))
    assert manifest['base']==ix['base'] and manifest['builtAt']==ix['builtAt']
    doc=manifest['tiles'];gs=zebras();after=[];hull=[];final={};within=0
    for key,n,rs in gs:
        changes=doc.get(key,{}).get('z',{})
        out=[];edit=False
        for ri,x,z,a,l,w,y,c in rs:
            patch=changes.get(str(ri))
            if patch!=None:edit=True
            if patch==0:continue
            if patch:
                q,size=patch;assert 0<size<=l and abs(q)+size/2<=l/2+.0002
                l=size;x+=q*cos(a);z+=q*sin(a)
            out.append((ri,x,z,a,l,w,y,c))
        center=rs[len(rs)//2]
        add('groups',*center[1:3])
        if edit:add('zebraEdits',*center[1:3])
        if out:
            after.append((key,n,out));hull.append(envelope(out));final[n]=out
            if edit:
                p=polys(out);a,b=sh.STRtree(p).query(p,predicate='intersects')
                within+=int((sh.area(sh.intersection(p[a[a<b]],p[b[a<b]]))>.0001).sum())
    hits=conflicts(after,hull)
    print('crossing groups',len(after),'overlap',len(hits),'within',within)
    assert not hits and not within
    stats=Counter();angles=[];meta=[];forms=arrows();rendered=[];holds=[];vertical=cached('b3')
    for row in cached('arrows'):
        key,i,code,kind,x,z,a,l,w,y,k,d,b,src,delta=row
        add('arrow',x,z)
        adj=doc.get(key,{}).get('a',{}).get(str(i),a)
        if adj is None:
            holds.append(code);add('held',x,z);continue
        if type(adj) is list:
            adj,u,v=adj;x+=u;z+=v
        if cos(a-adj)<0:
            stats['reversed']+=1;add('flipped',x,z)
        if abs(wrap(a-adj))>.001:add('direction',x,z)
        if b is not None:
            stats['link']+=1
            if cos(adj-b)<0:angles.append([code,k,src,math.degrees(wrap(adj-b))])
        else:stats['unknown']+=1
        rendered.append(outline(forms,kind,x,z,adj,l,w))
        meta.append((code,y))
    aa,bb=sh.STRtree(rendered).query(rendered,predicate='intersects')
    for i,j in zip(aa[aa<bb],bb[aa<bb]):
        if not levels(meta[i][1],meta[j][1]) or abs(vertical[meta[i][0]][1]-vertical[meta[j][0]][1])>2.2:continue
        if rendered[i].intersection(rendered[j]).area>.0001:stats['arrowPair']+=1
    # Test each bar, not the convex hull after nonuniform end shortening.
    for i,j in zip(*sh.STRtree(hull).query(rendered,predicate='intersects')):
        rs=after[j][2]
        if levels(meta[i][1],rs[0][6]) and np.any(sh.area(sh.intersection(polys(rs),rendered[i]))>.0001):
            stats['arrowStripe']+=1
    print('arrows',stats,'reverse remaining',len(angles))
    unresolved=[];covered=Counter()
    from pack import runs
    for key,i,a,b,kind,para,n,st in cached('zcuts'):
        if n not in final:continue
        tile=doc.get(key,{})
        splits=tile.get('c',{}).get(str(i),[])
        s=start=a
        spans=[]
        for lo,hi in splits:
            if lo>s:spans.append((s,min(b,lo)))
            s=max(s,hi)
        if s<b:spans.append((s,b))
        sty=ix['styles'][st]
        _,s0,c,ys,ids=runs(key)[i]
        g=line(c)
        if not any(e>u+1e-5 and (sty['dbl'] or visible(sty,s0,u,e)>.0001)for u,e in spans):
            covered['cutOrGap']+=1;continue
        # A bar running along a leg can stay intact as long as the shortened ends clear it.
        from shapely.ops import substring
        radius=sty['w']/2+(sty['gap'] if sty['dbl']else 0)
        for u,e in spans:
            if e-u<.0001 or (not sty['dbl']and visible(sty,s0,u,e)<.0001):continue
            if sh.distance(polys(final[n]),substring(g,u,e)).min()<radius-.001:
                unresolved.append([key,i,kind,n,u,e])
            else:covered['edge']+=1
    print('cross-lines',covered,'remaining',len(unresolved))
    for k,t in doc.items():
        rr,gg,ss=data(k)
        for s,clips in t['c'].items():
            coords=rr[int(s)][2];g=line(coords)
            for a,b in clips:
                p=g.interpolate((a+b)*.5)
                add('cut',p.x,p.y)
        for j,edge in t['e'].items():
            c=rr[int(j)][2]
            if edge[2] is not None:add('phase',*c[-1])
    for name,cnt in counts.items():
        if name!='outside':assert cnt['arrow'] and cnt['cut'] and cnt['zebraEdits'],(name,cnt)
    save(ref/'check.json',dict(base=ix['base'],arrows=stats,wrongWay=angles,held=len(holds),
        groups=len(gs),kept=len(after),overlap=len(hits),within=within,checks=covered,remaining=unresolved,
        districts=counts))
    print('districts',len(gu))
    assert not any((angles,stats['arrowPair'],stats['arrowStripe'],unresolved))
if __name__=='__main__':main()
