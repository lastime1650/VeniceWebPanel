"""Fit play surfaces around real C0385324 locations and OSM outlines.
Keep geometry in projected map metres. A missing pad outline is never treated
as a measured boundary. It is limited to the free area around the supplied point.
"""
from collections import defaultdict,Counter
from functools import lru_cache
from importlib import import_module
import gzip,json,math,struct,hashlib,sys,time
from pathlib import Path
import numpy as np,shapely as sh
ps=import_module('play-source')
src=ps.src
b=import_module('garden-bake')
geo=b.geo
guard=import_module('boundary-bake')
from spatial import near_files,read
from atomic_write import atomic_write_bytes,atomic_write_text
root=src.root
housing=src.sites()
garden=Path('public/seoul-estate-garden')
manifest=read(garden/'index.json')
main='100037705073C03810100000000022106'
outlineKey=read(root/'boundary-counts.json')['key']
substitute={'cause':'NGII point with no surveyed surface. The mat size, entrance and equipment type are estimates.'}

@lru_cache(94)
def localMasks(key):
    parts=[];kinds=[];radii=[]
    def add(kind,arr,r):
        if len(arr):
            parts.extend(arr);kinds.extend([kind]*len(arr));radii.extend([r]*len(arr))
    if key in geo.tile_keys:
        t,housing,renew=geo.current(key)
        add('tower',t.geometries[np.asarray(housing,bool)],.66)
        add('building',t.geometries[~np.asarray(housing,bool)],.66)
        add('entry',b.approach(key).geometries,.15)
    add('fixture',geo.objects(key).geometries,.27)
    t,cls=geo.terrain(key)
    add('road',t.geometries[np.asarray(cls)!=2],.43)
    add('walk',t.geometries[np.asarray(cls)==2],.09)
    st,chm=b.treePts(key)
    if len(st):add('surveyedTree',sh.points(st),.65)
    if len(chm):add('trunk',sh.points(chm[:,:2]),.58)
    f=garden/manifest['key']/(key+'.bin')
    if f.exists():
        raw=gzip.decompress(f.read_bytes())
        _,i,j,n,k,m,_,_=struct.unpack_from('<4siiIIIII',raw)
        if m:
            coords=np.frombuffer(raw,'<u2',6*m,32+8*(n+k)).reshape(-1,3,2)/10+[1000*i,1000*j]
            add('walk',sh.polygons(coords),.09)
    return sh.STRtree(parts),kinds,radii

def staticControls(data):
    walls=src.read(guard.shapes)['rows']
    lines=[sh.LineString(np.array(v[5]).reshape(-1,2))for v in walls]
    radii=[guard.half[v[1]]+.22 for v in walls]
    for _,_,points in data['songjeong']:
        lines.append(sh.LineString(points));radii.append(.48)
    # The brick buildings and adjacent streets at the special review sites
    # already have separate features. The Maple play area has a dedicated model.
    base=list(b.fixed.geometries)+[sh.box(*v)for v in guard.reserved]
    base.extend([sh.box(-9076,-905,-8968,-796)])
    deck=read(root/'reconcile-deck.json')
    base.extend([sh.Polygon(np.asarray(v['pts']).reshape(-1,2))for v in deck['solids']+deck['buildings']])
    base.extend([sh.Polygon(v['corners']).convex_hull for r in read(root/'reconcile-geometry.json')['structures']for v in r['boxes']])
    gs=import_module('garden-crossings')
    base.extend(gs.approach(o)for o in read(root/'approach-rings.json').values())
    lines.extend(base);radii.extend([.36]*len(base))
    lines.extend(sh.points(np.asarray(data['forbid'])));radii.extend([4.5]*len(data['forbid']))
    return sh.STRtree(lines),radii

def playgrounds(data):
    p=data['ngii']
    pts=sh.points(np.asarray([[r[2],r[3]]for r in p]))
    tree=sh.STRtree(pts)
    used=set();linked={};extra=[]
    for fid,title,encoded,ids,surface in data['osm']:
        g=sh.from_wkb(encoded)
        if not g.is_valid:g=g.buffer(0)
        if g.is_empty:continue
        q=tree.query(g,predicate='dwithin',distance=4.8)
        matches=[j for j in q if j not in used]
        if not ids and not len(matches):continue
        poly=g if g.geom_type in ('Polygon','MultiPolygon') and g.area>=12 else None
        if matches:
            ix=min(matches,key=lambda j:pts[j].distance(g.centroid))
            linked[ix]=(fid,poly,surface,ids)
            used.add(ix)
        elif ids:
            x,z=g.representative_point().coords[0]
            extra.append((fid,title,sh.Point(x,z),ids,poly,fid,surface))
    output=[]
    for i,(key,name,x,z,ids) in enumerate(p):
        fid,poly,surface,other=linked.get(i,('',None,'',[]))
        output.append((key,name,pts[i],ids or other,poly,fid,surface))
    return sorted(output+extra,key=lambda t:(math.floor(t[2].x/1000),math.floor(t[2].y/1000),
                     (0 if t[0]==main else 1 if t[4] is not None else 2),t[0]))

def nearby(anchor,radius,static,fid):
    shore=[];paths=[];structures=[];home=[]
    def insert(g,k,r):
        if k=='tower':home.append(g)
        if k=='walk':paths.append(g)
        if k in ('tower','building'):structures.append(g)
        shore.append((g,r))
    # Building ownership follows the centroid. Query neighbouring source
    # files even when the whole mat lies to one side of the 1 km seam.
    for key in near_files(anchor.x,anchor.y,radius+170):
        tree,kinds,pads=localMasks(key)
        for i in tree.query(anchor,predicate='dwithin',distance=radius):
            insert(tree.geometries[i],kinds[i],pads[i])
    t,r=static
    for i in t.query(anchor,predicate='dwithin',distance=radius):insert(t.geometries[i],'barrier',r[i])
    for kind,pad,g,osm in geo.features(anchor.buffer(radius).bounds):
        if osm==fid:continue
        if kind=='play' and g.distance(anchor)<3:continue
        if kind in ('fence','hedge','parking','entry','fixture','play','water','drive','artery','other','tree','plaza'):
            insert(g,kind,max(.39,pad)+.13)
        elif kind in ('walk','walkPaver','net'):
            if anchor.distance(g)<.85 and kind=='net':continue
            insert(g.buffer(pad,quad_segs=4),'walk',.11)
    return shore,paths,structures,home

def snapped(g):
    return sh.set_precision(sh.simplify(g,.046,preserve_topology=True),.02)

def single(g,pt):
    if g.is_empty:return
    if g.geom_type=='Polygon':return g
    parts=[z for z in sh.get_parts(g) if z.geom_type=='Polygon'and z.area>9]
    if not parts:return
    return min(parts,key=lambda v:v.distance(pt)-.012*min(v.area,160))

def poly(g):
    return [sh.get_coordinates(r).round(2).ravel().tolist()[:-2]for r in [g.exterior,*g.interiors]]

def fit(anchor,near,angle):
    # A low, rounded mat aligned with existing structures. Height and mat shape
    # inferred from the unobstructed area only.
    ax,az=math.cos(angle),math.sin(angle)
    def point(s,d):return anchor.x+s*ax-d*az,anchor.y+s*az+d*ax
    s=6.35;d=4.65
    return sh.Polygon([point(-s,-d),point(s,-d),point(s,d),point(-s,d)]).buffer(.98,quad_segs=3)

def orientation(anchor,g):
    if not g:return 0.
    near=min(g,key=lambda p:p.distance(anchor))
    edges=sh.get_coordinates(near.minimum_rotated_rectangle)
    v=edges[1:]-edges[:-1];x,z=v[np.argmax(np.linalg.norm(v,axis=1))]
    return round(math.atan2(z,x),4)

def assemble(test=False):
    start=time.time()
    data=ps.load()
    static=staticControls(data)
    sites=playgrounds(data)
    accepted=[];skipped=Counter();cells=defaultdict(list)
    parcel=defaultdict(int)
    print('start',len(sites),flush=True)
    for no,(key,name,pt,ids,shape,fid,surface) in enumerate(sites):
        if no%300==0:
            src.src.memory()
            print(no,len(accepted),round(time.time()-start,1),flush=True)
        if test and key!=main and no>145:continue
        if not geo.city.contains(pt):skipped['outside']+=1;continue
        s=next((j for j in ids if housing[j][3]!=4),None)
        if ids and s is None and shape is None:skipped['rebuilt']+=1;continue
        if reNew(name) and shape is None:skipped['renewal']+=1;continue
        box=pt.buffer(21)
        if any(g.distance(pt)<5.9 for c in grid(pt) for g in cells[c]):skipped['duplicates']+=1;continue
        if shape is not None and shape.area>1600:skipped['parkScale']+=1;continue
        radius=max(44.,40+max(sh.bounds(shape)[2]-pt.x,sh.bounds(shape)[3]-pt.y)if shape is not None else 44.)
        radius=min(84,radius)
        shore,paths,structures,home=nearby(pt,radius,static,fid)
        if key!=main and s is None and not home:
            skipped['towerAbsent']+=1;continue
        if key!=main and not home and not ids:skipped['unmapped']+=1;continue
        phi=orientation(pt,structures)
        if key==main:
            x,z=pt.x,pt.y
            g=sh.box(x-7.45,z-3.71,x+14.4,z+8.25).buffer(.66,quad_segs=3)
            phi=0.
        elif shape is None:g=fit(pt,structures,phi)
        else:g=shape.intersection(box)
        if s is not None:g=g.intersection(housing[s][2].buffer(-.32))
        previous=[q for c in grid(pt)for q in cells[c] if q.distance(g)<.52]
        shore.extend((q,.48)for q in previous)
        if not shore:skipped['missingContext']+=1;continue
        vectors=np.array([q for q,r in shore]);radii=np.array([r for q,r in shore])
        dist=sh.distance(vectors,g)
        near=dist<=radii+7.5
        obstacles=sh.buffer(vectors[near],radii[near]+.071,quad_segs=5)
        fixed=sh.union_all(obstacles)
        g=single(snapped(g.difference(fixed)),pt)
        if g is None or g.is_empty or g.area<18 or g.distance(pt)>2.25:
            skipped['space']+=1;continue
        if g.boundary.length>212 or len(sh.get_coordinates(g))>170:
            skipped['complex']+=1;continue
        if not g.is_valid or g.distance(fixed)<.004:
            # Snap after subtracting the mask. Grid rounding and simplification
            # can slightly indent the 7 cm reserve. Check the actual envelope.
            if not g.is_valid or np.any(sh.distance(vectors,g)<radii+.004):skipped['clearance']+=1;continue
        mode=1 if shape is not None else 2
        if key==main:mode=3
        layout=equipment(g,key,pt,phi)
        if not layout:skipped['equipment']+=1;continue
        access=connection(g,paths,fixed,shore)
        if access is not None:
            if np.any(sh.distance(vectors,access)<radii-.12):access=None
        shape_data=poly(g)
        item=dict(id=key,name=name,site=housing[s][1] if s is not None else '',
             owner=s,osm=fid,source=mode,surface=surface,x=round(pt.x,3),z=round(pt.y,3),
             district=geo.gu(pt),floor=shape_data,equipment=layout,
             access=poly(access) if access is not None else [],area=round(g.area,3))
        accepted.append(item)
        if s is not None:parcel[s]+=1
        cells[(int(pt.x//48),int(pt.y//48))].append(g)
    print('counts',len(accepted),skipped,round(time.time()-start,1),flush=True)
    assert any(q['id']==main for q in accepted)
    out=dict(garden=manifest['key'],boundary=outlineKey,skips=skipped,source=len(sites),items=accepted)
    name='play-pilot.json.gz' if test else 'play-shapes.json.gz'
    atomic_write_bytes(root/name,gzip.compress(json.dumps(out,ensure_ascii=False,separators=(',',':')).encode(),compresslevel=3,mtime=0))

def reNew(name):
    return any(t in name for t in ('메이플자이','원페를라','라그란데','디센시아','원베일리','올림픽파크포레온','둔촌주공','이문1','방배6'))

def grid(p):
    i=math.floor(p.x/48);j=math.floor(p.y/48)
    for a in (i-1,i,i+1):
        for k in (j-1,j,j+1):yield a,k

def connection(g,paths,fixed,shore):
    if not paths:return
    nearest=min(paths,key=lambda q:g.distance(q))
    d=g.distance(nearest)
    if d<.32 or d>5.5:return
    route=sh.shortest_line(g,nearest)
    start,end=sh.get_coordinates(route)
    delta=(end-start)/d
    path=sh.LineString([start-.15*delta,end-.12*delta]).buffer(.68,cap_style='flat')
    path=single(snapped(path.difference(g).difference(fixed)),route.centroid)
    if path is None or path.area<.72 or path.distance(nearest)>.35 or path.distance(g)>.04 or path.intersection(g).area>.02:return
    if len(path.interiors) or len(sh.get_coordinates(path))>15:return
    return path

def equipment(g,key,center,orientation):
    # Anchor one measured or inferred module in the inscribed clearance circle.
    # Secondary modules only use remaining free surface.
    seed=int.from_bytes(hashlib.blake2s(key.encode()).digest()[:4])
    if key==main:
        items=[[9,-3906.25,-5956.88,0,1,4.05],[4,-3899.28,-5957.2,.08,.93,2.],
               [5,-3893.88,-5958.66,0,1,2.15],[6,-3892.5,-5953.74,1.57,.87,1.32]]
        return [q for q in items if g.contains(sh.Point(q[1:3]).buffer(q[5]))]
    r=sh.get_coordinates(sh.maximum_inscribed_circle(g,tolerance=.11))
    if len(r)<2:return []
    x,z=r[0].round(2)
    size=float(np.linalg.norm(r[1]-r[0]))-.13
    if size<1.38:return []
    out=[]
    if size>=2.65:
        kind=seed%4; footprint=3.24 if kind in (0,1) else 3.12
    elif size>=1.83:kind=4+(seed%2);footprint=2.06
    else:kind=6;footprint=1.42
    scale=min(1.14,math.floor(size/footprint*100)/100)
    radius=round(footprint*scale+.04,3)
    angle=round(orientation+math.pi*((seed//4)%2),4)
    zone=sh.Point(x,z).buffer(radius,quad_segs=12)
    if not g.contains(zone):return []
    out.append([kind,x,z,angle,scale,radius])
    if kind>=4:return out
    rest=g.difference(zone.buffer(.52))
    for j in range(2):
        if rest.is_empty or rest.area<14:break
        if rest.geom_type not in ('Polygon','MultiPolygon'):
            rest=sh.union_all([a for a in sh.get_parts(rest) if a.geom_type=='Polygon' and a.area>=7])
            if rest.is_empty or rest.area<14:break
        r=sh.get_coordinates(sh.maximum_inscribed_circle(rest,tolerance=.12))
        if len(r)<2:break
        x,z=r[0].round(2)
        size=float(np.linalg.norm(r[1]-r[0]))-.17
        if size<1.46:break
        kind=(4+((seed//8+j)%2)) if size>=1.94 else 6
        footprint=2.06 if kind<6 else 1.45
        scale=min(1,math.floor(size/footprint*100)/100)
        radius=round(footprint*scale+.04,3)
        zone=sh.Point(x,z).buffer(radius,quad_segs=12)
        if not rest.contains(zone):break
        out.append([kind,x,z,orientation,scale,radius])
        rest=rest.difference(zone.buffer(.5))
    return out

if __name__=='__main__':assemble('--test'in sys.argv)
