"""Replace only the visible, re-parcelled area at the west end of Imun-ro 35-gil.
The northern park has a mapped ring. The southern photo bed is inferred within
the retained lots and the OSM footway. Outside these rings HD remains unchanged.
"""
from importlib import import_module
import numpy as np,shapely as sh
import math,json,random,sys
from pathlib import Path
geo=import_module("garden-geometry")
from atomic_write import atomic_write_text
from spatial import read
root=geo.root
bounds=(-5079,-10906,-4996,-10744)
survey={f:(k,r,g)for k,r,g,f in geo.features(bounds)}
def polygon(rings):
    return sh.Polygon(np.array(rings[0]).reshape(-1,2),[np.array(q).reshape(-1,2)for q in rings[1:]])
def pieces(g):
    return [q for q in sh.get_parts(g) if q.geom_type=="Polygon" and q.area>.008]
def fold(g):
    return np.asarray(g.exterior.coords)[:-1].round(3).ravel().tolist()
def sectors():
    north=sh.set_precision(survey['w1456053206'][2],.001)
    # 119, 060/104/149. North and west edges track w1582801232. No
    # clearance of the older houses beyond the last independently verified lot.
    base=sh.Polygon([(-5067.91,-10778.4),(-5066.62,-10781.18),(-5063.3,-10783.31),
        (-5019.1,-10779.28),(-5019.03,-10754.47),(-5066.1,-10754.47)])
    t=geo.current('-6_-11')[0]
    houses=t.geometries[t.query(base.buffer(1))]
    south=sh.set_precision(base.difference(sh.union_all(sh.buffer(houses,.36,join_style='mitre'))),.001)
    south=max(pieces(south),key=lambda p:p.area)
    assert not south.interiors and not north.interiors
    return north,south
def clip(north,south):
    rings=[fold(p)for p in [north,south]]
    atomic_write_text(root/'park-clip.json',json.dumps(rings))
    print('118,119',[(round(g.area,2),len(q)//2)for g,q in zip((north,south),rings)])

def triangles(g):
    # Respect the same DEM diagonals as the carriageway in each five-metre
    # square. Shared vertices are rounded once, in local millimetres.
    collection=[]
    x,z,u,v=g.bounds
    blocks=[]
    for i in range(math.floor(x/5),math.ceil(u/5)):
        for j in range(math.floor(z/5),math.ceil(v/5)):
            a=i*5;b=j*5
            blocks.extend([sh.Polygon([(a,b),(a,b+5),(a+5,b)]),
                sh.Polygon([(a+5,b+5),(a,b+5),(a+5,b)])])
    area=0
    for o in sh.get_parts(sh.intersection(g,blocks)):
        if o.geom_type!='Polygon' or o.area<.0002:continue
        for f in sh.get_parts(sh.constrained_delaunay_triangles(o)):
            if f.area<.00005:continue
            a=np.rint((sh.get_coordinates(f)[:-1]+[5000,10800])*1000).astype(int)
            if not sh.Polygon(a).is_valid:continue
            area+=sh.Polygon(a).area/1e6
            collection.extend(a.ravel().tolist())
    assert abs(area-g.area)<.12,(area,g.area)
    return collection

def beam(line,width,limit,avoid,rows):
    # Two irregular courses south of the crossing. The upper edge runs
    # inside the garden so both faces stay inside the observed parcel.
    out=[]
    for seg in sh.get_parts(line.intersection(limit).difference(avoid)):
        if seg.geom_type!='LineString' or seg.length<.8:continue
        n=math.ceil(seg.length/width)
        pts=np.array([seg.interpolate(k/n,normalized=True).coords[0]for k in range(n+1)])
        for a,c in zip(pts,pts[1:]):
            out.append([*(np.rint((a+[5000,10800])*1000)).astype(int).tolist(),
                *(np.rint((c+[5000,10800])*1000)).astype(int).tolist(),rows])
    return out

def park():
    # The road layer uses the same frozen rings. A later building correction
    # may clear more land but cannot silently widen the HD sidewalk cut.
    if '--refresh-clip' in sys.argv or not (root/'park-clip.json').exists():
        clip(*sectors())
    north,south=[sh.Polygon(np.asarray(q).reshape(-1,2))for q in read(root/'park-clip.json')]
    full=sh.union_all([north,south])
    corners=read(root/'approach-rings.json')
    road=sh.union_all([polygon(q)for t in corners.values()for q in t['walk']+t['carr']])
    road=road.intersection(full.buffer(12))
    b=import_module('garden-bake')
    guards=[]
    for key in ['-6_-11','-5_-11']:
        t=geo.terrain(key)
        guards+=[t[0].geometries[i]for i in t[0].query(full) if t[1][i]!=2]
        for s,pad in [(geo.current(key)[0],.28),(geo.objects(key),.39),(b.approach(key),.04)]:
            guards+=[s.geometries[i].buffer(pad)for i in s.query(full,predicate='dwithin',distance=3)]
        for pts in b.treePts(key):
            if len(pts):
                s=sh.STRtree(sh.points(pts[:,:2]))
                guards+=[s.geometries[i].buffer(.35)for i in s.query(full,predicate='dwithin',distance=1)]
    occupied=sh.union_all(guards).intersection(full.buffer(5))
    area=sh.set_precision(full.difference(occupied.union(road.buffer(.004,join_style='mitre'))),.001)
    ways=[survey['w145605320'+str(i)] for i in range(2,6)]
    paths=sh.union_all([g.buffer(r,quad_segs=5,join_style='round')for k,r,g in ways])
    # 119: replace the old parcel cul-de-sacs by a short, accessible loop.
    # The outer footway and houses fix the extents. The back bend is inferred.
    loop=sh.LineString([(-5052.2,-10785.2),(-5052.2,-10777.6),(-5049.75,-10774.7),
        (-5040.7,-10773.6),(-5039.35,-10771.4),(-5039.42,-10766.4),(-5042.65,-10763.87),
        (-5058.45,-10764.2),(-5060.55,-10766.32),(-5060.31,-10772.68),
        (-5057.21,-10775.16),(-5051.32,-10774.77)])
    paths=paths.union(loop.buffer(.97,quad_segs=5))
    # Extend the north end of the inferred southern footway up to the new
    # estate approach edge, keeping the existing frontage intact.
    entry=[sh.LineString([(-5052.2,-10785.2),(-5052.2,-10777.6)]).buffer(.97)]
    for _,r,g in ways[:2]:
        entry.append(g.buffer(r,quad_segs=5).intersection(sh.Point(g.coords[0]).buffer(4)))
    joins=sh.union_all(entry)
    apron=joins.difference(road.buffer(.003)).difference(occupied)
    lane=sh.set_precision(paths.intersection(area).union(apron),.001)
    turf=sh.set_precision(area.difference(lane),.001)
    walkguard=lane.buffer(.6).union(road.buffer(.59))
    front=sh.LineString([(-5063.32,-10873.5),(-5065.96,-10839.7),(-5068.08,-10810.4)])
    flower=sh.LineString([(-5066.31,-10762.76),(-5067.4,-10778.34),(-5066.18,-10780.78),
        (-5063.24,-10782.79),(-5023.47,-10779.2)])
    stones=beam(front,1.16,turf.buffer(-.29),walkguard,1)+beam(flower,1.39,turf.buffer(-.29),walkguard,2)
    stone=sh.union_all([sh.LineString(np.array(a[:4]).reshape(-1,2)/1000-[5000,10800])for a in stones])
    assert stone.distance(road)>.57 and stone.distance(lane)>.57
    treeArea=sh.union_all([g for key,(k,r,g)in survey.items()if k=='wood'and key.startswith('w1456053')])
    grass=sh.union_all([g for key,(k,r,g)in survey.items()if k=='grass'and key.startswith('w1456053')])
    broad=turf.buffer(-1.13).intersection(treeArea.union(south.buffer(-1.23))).difference(stone.buffer(.94))
    under=turf.buffer(-.41).difference(stone.buffer(.44))
    blooms=south.boundary.buffer(3.03).intersection(under).intersection(flower.buffer(2.48))
    rng=random.Random(1456053206)
    trees=[];hedges=[]
    def scatter(g,n,gap,visual):
        if g.is_empty:return
        sh.prepare(g)
        x,z,u,v=g.bounds
        for _ in range(n):
            X=round(rng.uniform(x,u),2);Z=round(rng.uniform(z,v),2)
            if not sh.contains_xy(g,X,Z):continue
            if any(math.hypot(X-a,Z-c)<(gap if visual==0 else .81) for a,c,*_ in trees):continue
            if any((X-a)**2+(Z-c)**2<gap*gap for a,c,*_ in hedges):continue
            if visual==0:
                kind=rng.choice([0,0,0,1,1,2,3])
                h=round(rng.uniform(3.31,6.32),2)
                d=round(min(4.3,h*rng.uniform(.38,.76),2*turf.boundary.distance(sh.Point(X,Z))-.15),2)
                if d>=1.56:trees.append([X,Z,h,d,kind])
            else:
                h=round(rng.uniform(.22,.54)if visual==7 else rng.uniform(.3,.79),2)
                d=round(rng.uniform(.48,.77),2)
                hedges.append([X,Z,h,d,visual])
    scatter(broad,5600,4.25,0)
    scatter(blooms,1300,.62,7)
    scatter(under.intersection(treeArea.boundary.buffer(1.12)),510,.99,5)
    scatter(under.intersection(grass.boundary.buffer(.6)),105,.91,6)
    assert all(turf.contains(sh.Point(x,z).buffer(d/2))for x,z,h,d,k in hedges+trees)
    assert not turf.intersection(occupied).area>.005
    links=[round(q.intersection(lane).distance(road),4) for q in entry]
    assert max(links)<.01 and lane.intersection(road).area<.003
    outcome=dict(source='w1456053206,192..205; w1582801232',cameras=[110,111,112,118,119],
        connectorGapsM=links,connectorRoadIntersectionM2=lane.intersection(road).area,
        grounds=[north.area,south.area],earth=turf.area,walk=lane.area,trees=len(trees),
        shrubs=len(hedges),blooms=sum(int(p[4]==7) for p in hedges),rockSections=len(stones),
        coveredByStreet=full.intersection(road).area,roadOverlap=area.intersection(road).area,
        occupiedOverlap=area.intersection(occupied).area,stoneMetres=stone.length,
        nearestRockAxisToWalk=min(stone.distance(road),stone.distance(lane)),
        inference='Southern parcel-guarded boundary and path bends, species, heights and individual placements')
    assert outcome['roadOverlap']<.005
    text='// Generated by garden-imun.py. Soil, walks and ledges are local millimetres to (-5000,-10800).\n'
    bands=stone.buffer(1.32,quad_segs=4)
    earth=triangles(turf.intersection(bands))+triangles(turf.difference(bands))
    for name,items,sig in [('imunEarth',earth,'number[]'),('imunWalk',triangles(lane),'number[]'),
      ('imunStones',stones,'number[][]'),('imunPlants',trees+hedges,'number[][]')]:
        text+='export const '+name+':'+sig+'='+json.dumps(items,separators=(',',':'))+';\n'
    atomic_write_text(Path('src/character/world/seoul/estateGardenImunData.ts'),text)
    atomic_write_text(root/'garden-imun.json',json.dumps(outcome,indent=2))
    print(outcome)
if __name__=='__main__':park()
