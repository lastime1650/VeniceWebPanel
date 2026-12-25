"""Clip measured boundary sections to verified housing footprints and corridors.
Use source linework as-is. Never connect across a source gap.
"""
from collections import Counter,defaultdict
from functools import lru_cache
from importlib import import_module
import gzip,json,math,struct,sys,time
from pathlib import Path
import numpy as np,shapely as sh
src=import_module('boundary-source')
b=import_module('garden-bake')
geo=b.geo
from atomic_write import atomic_write_bytes,atomic_write_text
read,root=src.read,src.root
shapes=root/'boundary-shapes.json.gz'
garden=Path('public/seoul-estate-garden')
ver=read(garden/'index.json')['key']
def polygon(a):return sh.Polygon(np.asarray(a).reshape(-1,2))
def lineparts(g):
    if g.is_empty:return
    if g.geom_type=='LineString':
        if g.length>.01:yield g
    elif hasattr(g,'geoms'):
        for s in g.geoms:yield from lineparts(s)

# 0 open painted fence / 1 white pickets, red brick / 2 masonry posts and dark rail
# 3 solid wall / 4 concrete retaining / 5 cut stone / 6 stone+rail / 7 Daechi, ashlar+rail
# 8 mapped hedge / 9 concrete with railing / 10 silver rail / 11 short red-brick parking fence
# 12 metal over raised plinth
# UID -> (road view, material style, exposed body m, inset to clear HD edge m)
observed={
 '100037709003F00410100000001436223':(45,7,3.,-.43),
 '100037608085B00210100000000144440':(48,1,1.17,.28),
 '100037705042B00210100000000721111':(47,10,1.21,0),
 '100037608095B00210100000000302362':(51,10,1.23,0),
 '100037608095B00210100000000122351':(51,2,1.33,0),
 '100037705033B00210100000000570032':(53,11,.94,0),
 '100037705032F00410100000001466585':(54,12,1.,0),
}
reserved=[(-9064,-979,-9007,-909), # Maple hand-matched drive and path
          (2570,-2527,2612,-2455), # Jin-hwangdo stone wall
          (-11215,1338,-11103,1414), # One Perla gate
          (4888,-6765,5062,-6604), # Onbit screen and utility structure
          (2192,-2279,2272,-2195), # Foreon gate, stairs and library support
          (1945,-2452,2010,-2294)] # Gangdong library / footbridge
half=[.15,.22,.21,.16,.18,.20,.20,.24,.43,.18,.15,.21,.17]

def sourceLines():
    sites=src.sites()
    rows=read(src.source)['items']
    features=sh.from_wkb([bytes.fromhex(v[5])for v in rows])
    crops=[p.buffer(2.35,quad_segs=3).difference(p.buffer(-4.50,quad_segs=3)) for _,_,p,_ in sites]
    gate=[]; selected=[]; old=[]
    wall=sh.STRtree([g for row,g in zip(rows,features)if row[1]=='B0024120'])
    for i,(row,g) in enumerate(zip(rows,features)):
        key,t,mat,h,width,_,ids=row
        if t=='B0024127' or t.startswith('osm/') and t not in ['osm/fence','osm/wall','osm/retaining_wall','osm/hedge']:
            gate.append(g);continue
        if t.startswith('F003'):old.append(g);continue
        if t in ('F0047225','F0047227')or g.length<1.35:continue
        # Retired project sites can still have preconstruction walls in NGII.
        # Only present OSM barriers or observed sections can override this.
        if key not in observed and not t.startswith('osm/'):
            ids=[j for j in ids if sites[j][3]!=4 and not any(k in sites[j][1]for k in
             ('메이플자이','원페를라','라그란데','포레온','온빛채','디센시아','센트씨엘','아이파크포레','아르테포레'))]
        if not ids:continue
        if t=='B0024120':
            form=0;h=1.21;order=4
        elif t.startswith('F004'):
            if not .45<=h<=8:continue
            stone=t=='F0047226' or mat in ('RMQ002','RMQ004')
            # An upper line and a coincident surveyed fence get one profile.
            r=[g.interpolate(fr,normalized=True)for fr in (.20,.5,.80)]
            paired=len(set(wall.query(r,predicate='dwithin',distance=.48)[0]))>=2
            form=(6 if stone else 9) if paired else (5 if stone else 4)
            order=2
        elif t.startswith('osm/'):
            form=8 if t=='osm/hedge' else 0 if t=='osm/fence' else 5 if mat in ('stone','dry_stone','gabion') else 3
            if not .35<=h<=5:h=1.16 if form in (0,8) else 1.55
            order=1
        else:continue
        if key in observed:
            view,form,h,offset=observed[key]
            if offset:g=g.offset_curve(offset,join_style='mitre')
            order=0
            # Same source alignment through the observed corner. Endpoints are
            # never extrapolated. The original OSM envelope is coarser at 45/48.
        else:
            mask=crops[ids[0]] if len(ids)==1 else sh.union_all([crops[j] for j in ids])
            if not g.intersects(mask):continue
            g=g.intersection(mask)
        for part in lineparts(g):
            if part.length<1.35:continue
            selected.append((order,i,form,h,part,ids[0],key))
    print('source',len(selected),len(gate),len(old),flush=True)
    fences=[]
    occupied=[]
    for order in [0,1,2,4]:
        used=sh.STRtree(occupied)
        layer=[]
        for priority,i,form,h,g,sid,key in selected:
            if order!=priority:continue
            if len(used):
                space=.74 if order==4 else .6
                close=used.query(g,predicate='dwithin',distance=space)
                if len(close):g=g.difference(sh.union_all(sh.buffer(used.geometries[close],space,quad_segs=3)))
            for line in lineparts(g):
                if line.length<1.35:continue
                layer.append(line)
                fences.append((i,form,h,line,sid,key))
        occupied.extend(layer)
    print('dedup',len(fences),round(sum(e[3].length for e in fences)),flush=True)
    return fences,gate,old,sites

def fixedMask(gates,old):
    geometries=[g.buffer(1.55,quad_segs=4) for g in gates]+[g.buffer(1.05,quad_segs=3)for g in old]
    geometries+=[sh.box(*v)for v in reserved]
    geometries+=list(b.fixed.geometries)
    deck=read(root/'reconcile-deck.json')
    geometries+=[polygon(r['pts']).buffer(.28)for r in deck['solids']+deck['buildings']]
    apron=import_module('garden-crossings')
    geometries+=[apron.approach(row)for row in read(root/'approach-rings.json').values()]
    geometries+=[sh.Polygon(q['corners']).convex_hull for r in read(root/'reconcile-geometry.json')['structures']for q in r['boxes']]
    return sh.STRtree(geometries)

@lru_cache(maxsize=96)
def baseMasks(key):
    geoms=[]; radii=[]
    def put(arr,pad):
        if not len(arr):return
        geoms.extend(arr)
        if np.isscalar(pad):radii.extend([pad]*len(arr))
        else:radii.extend(pad)
    if key in geo.tile_keys:
        put(geo.current(key)[0].geometries,.26)
        put(b.approach(key).geometries,.24)
    if (Path('public/seoul-hdroads')/(key+'.bin')).exists() or key in geo.tile_keys:
        put(geo.terrain(key)[0].geometries,0.)
    put(geo.objects(key).geometries,.19)
    st,chm=b.treePts(key)
    if len(st):put(sh.points(st[:,:2]),.42)
    if len(chm):put(sh.points(chm[:,:2]),.31)
    f=garden/ver/(key+'.bin')
    if f.exists():
        raw=gzip.decompress(f.read_bytes())
        _,i,j,n,k,m,p,e=struct.unpack_from('<4siiIIIII',raw)
        plants=np.frombuffer(raw,'u1',8*k,32+8*n).reshape(-1,8)
        points=plants[:,:4].copy().view('<u2')/10+[1000*i,1000*j]
        put(sh.points(points),np.where(plants[:,6]<5,.42,plants[:,5]/20))
        coords=np.frombuffer(raw,'<u2',6*m,32+8*(n+k)).reshape(-1,3,2)/10+[1000*i,1000*j]
        if m:put(sh.polygons(coords),.036)
    return sh.STRtree(geoms),np.asarray(radii)

def tilemask(tile,gate):
    i,j=tile; x=i*1000;z=j*1000
    region=sh.box(x-8,z-8,x+1008,z+1008)
    geoms=list(gate.geometries[gate.query(region)])
    radii=[.13]*len(geoms)
    for a in range(i-1,i+2):
        for k in range(j-1,j+2):
            key=f'{a}_{k}'
            tree,r=baseMasks(key)
            hit=tree.query(region)
            geoms.extend(tree.geometries[hit]);radii.extend(r[hit])
    for kind,r,g,_ in geo.features(region.bounds):
        if kind in ('entry','fixture','walk','walkPaver','net','plaza','drive','artery','water','parking','play'):
            geoms.append(g);radii.append(max(r,.24))
    return sh.STRtree(geoms),np.asarray(radii)

def clip():
    started=time.perf_counter()
    lines,gates,old,sites=sourceLines()
    general=fixedMask(gates,old)
    groups=defaultdict(list)
    measured=defaultdict(float); admitted=defaultdict(float)
    for j,(idx,form,h,line,sid,key) in enumerate(lines):
        x,z,X,Z=line.bounds
        measured[key]+=line.length
        for i in range(math.floor(x/1000),math.floor(X/1000)+1):
            for k in range(math.floor(z/1000),math.floor(Z/1000)+1):
                p=line.intersection(sh.box(1000*i,1000*k,1000*i+1000,1000*k+1000))
                for q in lineparts(p):
                    if q.length>.015:groups[i,k].append((idx,form,h,q,sid,key))
    del lines
    print('groups',len(groups),round(time.perf_counter()-started,1),flush=True)
    test='--test' in sys.argv
    stages=root/'boundary-cache'
    stages.mkdir(exist_ok=True)
    hard={}
    tally=Counter()
    active=[]
    for seq,tile in enumerate(sorted(groups)):
        if test and tile not in [(-23,-5),(-5,0),(-7,-14),(-23,0),(-5,-17),(-7,-17)]:continue
        src.src.memory()
        part=stages/('%d_%d.json.gz'%tile)
        masks,radii=tilemask(tile,general)
        values=[]
        for idx,form,h,line,sid,key in groups[tile]:
            pad=half[form]+.032
            hit=masks.query(line,predicate='dwithin',distance=pad+10.)
            if len(hit):
                d=sh.distance(masks.geometries[hit],line)-radii[hit]
                close=hit[d<=pad]
                if len(close):
                    deny=sh.buffer(masks.geometries[close],pad+radii[close],quad_segs=7)
                    line=line.difference(sh.union_all(deny))
            for g in lineparts(line):
                if g.length<1.45 and not any(abs(v/1000-round(v/1000))<1e-7 for v in g.bounds):continue
                # Reject impossible razor slivers at the ends of overlapping
                # masks. Re-test final centimetre quantisation independently.
                q=sh.remove_repeated_points(sh.set_precision(g,.01))
                if q.geom_type!='LineString' or q.length<.04:continue
                contact=masks.query(q,predicate='dwithin',distance=pad+10.)
                if len(contact):
                    gap=(sh.distance(masks.geometries[contact],q)-radii[contact]-half[form]).min()
                    if gap<.006:
                        tally['unstable']+=1;continue
                    hard[tile]=min(float(gap),hard.get(tile,100.))
                admitted[key]+=q.length
                tally['m']+=q.length
                values.append([idx,form,round(h,2),sid,key,sh.get_coordinates(q).round(2).ravel().tolist()])
        packed=gzip.compress(json.dumps(values,separators=(',',':')).encode(),compresslevel=2,mtime=0)
        atomic_write_bytes(part,packed)
        active+=values
        if seq%25==0 or test:
            print(seq,tile,len(active),tally,round(time.perf_counter()-started,1),flush=True)
    for k,(n,*_) in observed.items():print('view',n,k,'eligible',round(measured[k],1),'retained',round(admitted[k],1))
    print('complete',len(active),'min gap',round(min(hard.values()),5),'secs',round(time.perf_counter()-started,1),flush=True)
    target=shapes if not test else root/'boundary-pilot.json.gz'
    result=dict(key=ver,tally=tally,minGap=min(hard.values()),rows=active)
    atomic_write_bytes(target,gzip.compress(json.dumps(result,separators=(',',':')).encode(),compresslevel=4,mtime=0))

if __name__=='__main__':clip()
