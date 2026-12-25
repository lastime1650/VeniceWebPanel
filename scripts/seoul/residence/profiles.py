"""Match exterior evidence to the decoded homes and assemble compact, versioned hints.
The profile controls the envelope only. It may never change a footprint, height or label.
"""
from residence_sources import *
from functools import lru_cache
import argparse,zlib
def yearok(y,fl):
    return 1955<=y<=2026 and not(fl>10 and y<1970 or fl>20 and y<1984 or fl>30 and y<1993)
def registered(r,pr,d,year0,rows):
    pnu,vd,vfl,date,_=pr
    df=d or vd
    if d and vd and d!=vd:return
    if vfl and abs(vfl-r[3])>1:return
    if len(rows)>1 and not df:return
    found=[]
    for dn,fl,y,area,homes,h,pk in rows:
        if not yearok(y,fl) or fl!=r[3] or (df and dn!=df):continue
        if not (.62<=area/r[-1].area<=1.62) or (h>0 and abs(r[4]-h)>max(4,.23*h)):continue
        found.append((y,round(homes/fl),pk))
    if len(found)==1:return found[0]
def proof(p,r,shapes,lookup,registry,estates,groups):
    i,kind,y,fl,h,dong,name,mh,x,z,geom=r
    options=[]
    for j in lookup.query(p):
        parcel=shapes[j]
        v=parcel[-1]
        if min(p.area,v.area)<.68*max(p.area,v.area):continue
        cover=p.intersection(v).area/max(p.area,v.area)
        if cover>.72:options.append((cover,j))
    options.sort(reverse=True)
    source='tile'
    ref=''
    info=0
    pnu=''
    if len(options) and (len(options)==1 or options[0][0]-options[1][0]>.12):
        pr=shapes[options[0][1]]
        pnu=pr[0]
        reg=registered(r,pr,dong,y,registry.get(pnu,[]))
        if reg:
            y,info,ref=reg
            source='register'
            if info>16:info=0
    if not yearok(y,fl):
        source='unknown'
        y=0
    # A common palette across one compound. Never seed recurring wall finishes
    # from a tile, a chunk, a camera position or a random draw per wall.
    blocks=groups.query(p.centroid,predicate='within')
    site=''
    if len(blocks):
        for j in sorted(blocks,key=lambda j:estates[j][2].area):
            s,title,lot=estates[j]
            if lot.area>900 and p.intersection(lot).area>.72*p.area:
                site=s
                break
    if not site and pnu:site=pnu
    if not site:
        common=re.sub(r'\s*(?:제)?\d+동\s*$','',name).strip()
        site=common or f'{x}:{z}'
    return [site,y,source,ref,info]
def match_edges(p,points,coords,tree):
    # Projection follows the renderer's clockwise/CCW normalization exactly.
    if p.is_empty or p.area<24 or p.geom_type!='Polygon':return []
    line=np.asarray(p.exterior.coords)
    a,b=(line[:-1],line[1:]) if p.exterior.is_ccw else (line[1:],line[:-1])
    span=b-a
    lengths=np.hypot(*span.T)
    axes=span/np.maximum(.0001,lengths[:,None])
    normal=np.column_stack((axes[:,1],-axes[:,0]))
    out=[]
    for j in tree.query(p.exterior,predicate='dwithin',distance=3.15):
        x,z,code,ref,dx,dz=points[j]
        projection=np.sum((coords[j]-a)*axes,axis=1)
        perp=np.sum((coords[j]-a)*normal,axis=1)
        D=np.hypot(perp,projection-np.clip(projection,0,lengths))
        ii=int(np.argmin(D))
        distance=float(D[ii])
        u=float(projection[ii])
        if distance>(3.1 if code<=2 else 1.95) or perp[ii]<(-2.5 if code<=2 else -.92):continue
        if lengths[ii]<3.2 or u<.95 or lengths[ii]-u<.95:continue
        # A path grazing the facade is not a door. Its final segment must meet the wall.
        dot=dx*normal[ii,0]+dz*normal[ii,1]
        if code>=3 and dot<.7:continue
        exterior=a[ii]+u*axes[ii]+normal[ii]*1.15
        if p.contains(sh.Point(exterior)):continue
        out.append([int(j),ii,round(u*100),round(distance,3),round(float(dot),2)])
    return out
def match(meta):
    area=cache/meta['source']
    approaches=collect()
    ap=np.asarray([p[:2] for p in approaches])
    atree=sh.STRtree(sh.points(ap))
    registry=public_registry()
    shapes=list(parcels())
    lookup=sh.STRtree([v[-1] for v in shapes])
    estates,groups=load_estates()
    print('source',meta['source'],len(approaches),'approaches',len(shapes),'parcels',flush=True)
    for ix,k in enumerate(meta['keys']):
        path=work/(k+'.json')
        if path.is_file():continue
        memory()
        t=load(area/(k+'.json'))
        o=np.asarray(t['origin'])
        rows=[]
        corrected={r[0]:r[1] for r in t['corrected']}
        if not t['rows']:
            save(path,rows)
            continue
        for r in t['rows']:
            i,kind,year,fl,_,dong,_,mh,x,z,pts=r
            if len(pts)<6:continue
            xy=np.reshape(pts,(-1,2))*.05+o
            lo=xy.min(axis=0);hi=xy.max(axis=0)
            if kind!=1 and not len(atree.query(sh.box(*(lo-3.2),*(hi+3.2)))):continue
            p=sh.Polygon(xy)
            entries=[]
            valid=p.is_valid
            if not valid:p=p.buffer(0)
            if p.area<1:continue
            r[-1]=p
            if mh<.45 and valid and r[4]>2.55:
                entries=match_edges(p,approaches,ap,atree)
            if kind!=1 and not entries:continue
            result=proof(p,r,shapes,lookup,registry,estates,groups) if kind==1 else ['',year,'home','',0]
            if kind==1 and i in corrected and yearok(year,fl):
                # The reconciled title wins over parcel history, including prior buildings
                # which occupied the same plot. Use project year only as a style hint.
                result=[corrected[i],year,'reconciled','',result[4] if result[1]==year else 0]
            rows.append([i,kind,x,z,fl,year,dong,result,entries])
        save(path,rows)
        if ix%100==0:print(ix,k,flush=True)
def assemble(meta):
    approaches=collect()
    gu=[(r['NAME'],g) for r,g in source('G0100000') if r['BJCD'].startswith('11')]
    assert len(gu)==25
    gu=sorted(gu)
    gt=sh.STRtree([g for _,g in gu])
    stats=Counter()
    districts={name:Counter() for name,_ in gu}
    placed=[]
    winners=defaultdict(list)
    sites=defaultdict(list)
    profiles={}
    for k in meta['keys']:
        for i,kind,x,z,fl,orig,d,info,doors in load(work/(k+'.json')):
            site,y,method,pk,units=info
            if kind==1 and y and fl>3:sites[site].append(y)
            for j,edge,u,dist,dot in doors:
                winners[j].append((dist,k,i,edge,u))
    accepted=defaultdict(list)
    for j,res in winners.items():
        res.sort()
        if len(res)>1 and res[1][0]-res[0][0]<.73:
            stats['ambiguousApproach']+=1
            continue
        d,k,i,edge,u=res[0]
        accepted[k,i].append((approaches[j][2],d,edge,u,j))
    proof_log=[]
    global_stats=Counter()
    for k in meta['keys']:
        src=load(cache/meta['source']/(k+'.json'))
        group={}
        for i,kind,x,z,fl,original,dong,info,_ in load(work/(k+'.json')):
            site,y,method,pk,units=info
            used=[]
            entries=[]
            for code,distance,edge,u,j in sorted(accepted[k,i]):
                X,Z=approaches[j][:2]
                # Two map nodes can be on opposite sides of a facade but project
                # to the same opening. Keep the more reliable observation only.
                if any(math.hypot(X-a,Z-b)<4.2 or (old==edge and abs(u-cm)<(420 if kind==1 else 205)) for a,b,old,cm in used):continue
                used.append((X,Z,edge,u))
                entries.extend((edge,u,code))
                placed.append([k,i,edge,u,code,distance,approaches[j][3]])
            if kind!=1 and not entries:continue
            if kind==1:
                ys=sites[site]
                if not y and len(ys)>=2 and max(ys)-min(ys)<=4:
                    y=sorted(ys)[len(ys)//2]
                    method='estateHint'
                # The stored value is a visual family, never a replacement year of construction.
                cls=0 if not y else 1 if y<1994 else 2 if y<2005 else 3 if y<2016 else 4
                palette=zlib.crc32(site.encode())%8
                proof_log.append([k,i,site,original,method,y,pk,units])
            else:
                cls=palette=0
            group[str(i)]=[x,z,cls,palette,units,*entries]
            cover=gt.query(sh.Point(x,z),predicate='within')
            tally=[global_stats]
            if len(cover):
                name=gu[cover[0]][0]
                tally.extend([stats,districts[name]])
            for c in tally:
                if kind==1:
                    c['apt']+=1
                    c[method]+=1
                    c['profile'+str(cls)]+=1
                    if units:c['householdsPerStorey']+=1
                    if method=='register' and y!=original:c['yearHintUpdated']+=1
                if used:
                    c['withDoor' if kind==1 else 'otherHomeWithDoor']+=1
                    for code in entries[2::3]:c[('apt' if kind==1 else 'home')+('Entry' if code<3 else 'WalkApproach')]+=1
        if group:profiles[k]=[src['digest'],group]
    save(root/'profiles-evidence.json',dict(version=rev,inputs=meta['source'],entries=placed,profiles=proof_log))
    hint=dict(version=1,tiles=profiles)
    save(root/'profiles.json',hint)
    result=dict(source=meta['source'],revision=rev,total=meta['total'],tiles=len(profiles),bytes=(root/'profiles.json').stat().st_size,allTiles=global_stats,city=stats,districts=districts)
    save(root/'profiles-review.json',result)
    print('profiles',len(profiles),result['bytes'],dict(stats))
def publish(meta):
    path=root/'profiles.json'
    result=load(root/'profiles-review.json')
    data=load(path)
    assert result['source']==meta['source'] and result['revision']==rev
    manifest=load(Path('public/seoul-bld/index.json'))['tiles']
    assert result['city']['apt']>30000 and len(data['tiles'])>400
    for k,(digest,items) in data['tiles'].items():
        assert digest==manifest[k][2] and items
        assert hashlib.sha1(Path(f'public/seoul-bld/{k}.bin').read_bytes()).hexdigest()[:8]==digest
        for i,vals in items.items():
            assert len(vals)>=5 and len(vals)%3==2 and all(isinstance(n,int) for n in vals)
    dest=Path('public/seoul-residence')
    dest.mkdir(exist_ok=True)
    save(dest/'index.json',data)
    print('wrote',dest,len(data['tiles']))
if __name__=='__main__':
    meta=load(cache/'current.json')
    rev=stamp(Path(__file__),Path(__file__).with_name('residence_sources.py'),root/'entrance-nodes.json',root/'garden-cache'/'source.json',meta['source'])
    work=cache/('fit-'+rev)
    work.mkdir(exist_ok=True)
    if '--publish' in sys.argv:publish(meta)
    else:
        match(meta)
        assemble(meta)
