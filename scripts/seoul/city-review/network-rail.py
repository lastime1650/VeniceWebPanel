"""Cut Seoul OSM track centre lines at 200 m, retaining grade, tangent and sleeper chainage.
Run from project root with data/seoul/tier4-work/lib on PYTHONPATH.
Only the railway data in the existing region extract is used. No network access.
"""
import json, math, sys
import numpy as np
from collections import defaultdict, Counter
from heapq import heappush, heappop
from pathlib import Path

sys.path.insert(0,'scripts/seoul/infrastructure')
from spatial import local, read, write, terrain, LineString, Point, STRtree, source, near_files, hd
sys.path.insert(0,'scripts/seoul/hdroads')
import decode
sys.path.insert(0,'scripts/seoul/terrain')
from tileread import read_tile
from functools import lru_cache
@lru_cache(16)
def tile(i,j):
    path = Path('public/seoul-ground') / f'{i}_{j}.bin'
    return read_tile(path)[-1] if path.is_file() else None
def height(x,z):
    i,j=math.floor(x/1000),math.floor(z/1000)
    a=tile(i,j)
    if a is None:return None
    u,v=(x-1000*i)/5,(z-1000*j)/5
    k,l=math.floor(u),math.floor(v)
    u-=k;v-=l
    return float((1-u-v)*a[l,k]+u*a[l,k+1]+v*a[l+1,k] if u+v<=1
                 else (u+v-1)*a[l+1,k+1]+(1-v)*a[l,k+1]+(1-u)*a[l+1,k])

CELL = 200
THICKNESS = .62
ROAD = .10
# No railway survey Z is present in the plan. Use actual tagged road clearances
# first. Where a mapped upper bridge crosses a ground HD road without a tag,
# use the project's existing 4.7 m fallback, reported separately.
UNMARKED = 4.7
NO_Z = -32768

@lru_cache(10)
def decks(key):
    p=Path('public/seoul-hdroads')/(key+'.bin')
    if not p.exists():
        return np.zeros((0,3))
    tile=decode.read_tile(p,hd)
    rings=[np.c_[ring,y] for poly in tile['polys'] if poly['cls']==1
           for ring,y in zip(poly['rings'],poly['y'])]
    return np.vstack(rings) if rings else np.zeros((0,3))

def combined_bridge(w,points):
    # Parallel road/rail spans. Select the continuous HD deck near the track,
    # rejecting cross roads on the river bank. Cheongdam has railway layer 1
    # below highway layer 2. Its vertical offset is estimated from the project
    # 0.92 m road girder plus the railway clear space and rail head.
    name=w['tags'].get('bridge:name')
    if name not in ('청담대교','동호대교','동작철교','잠실철교'):
        return None
    path=LineString([p for _,p in points])
    offsets=np.linspace(0,path.length,1+math.ceil(path.length/30))
    samples=[]
    for d in offsets:
        x,z=path.interpolate(d).coords[0]
        points3=np.vstack([decks(key) for key in near_files(x,z,22)])
        mask=np.hypot(points3[:,0]-x,points3[:,1]-z)<22
        ys=points3[mask,2]
        samples.append(ys[np.isfinite(ys)])
    mid=[np.median(q) for q in samples[len(samples)//4:3*len(samples)//4] if len(q)]
    if not mid:
        return None
    center=float(np.median(mid))
    anchors=[]
    for d,q in zip(offsets,samples):
        nearby=q[np.abs(q-center)<2.4]
        if len(nearby)>=3:
            anchors.append((d,float(np.median(nearby))))
    if len(anchors)<len(offsets)*.55:
        return None
    delta=-6.65 if name=='청담대교' else .04
    s=np.r_[0,np.cumsum([math.dist(a[1],b[1]) for a,b in zip(points,points[1:])])]
    z=np.interp(s,*zip(*anchors))+delta
    return dict(zip((n for n,_ in points),z.tolist())), dict(name=name, samples=len(anchors),
        minY=round(float(z.min()),2),maxY=round(float(z.max()),2),offset=delta)

def load():
    rail, roads = {}, {}
    for path in sorted(Path('data/seoul/region/osm-tiles').glob('*.ndjson')):
        with path.open('rb') as file:
            for raw in file:
                if b'"railway":' not in raw and b'"tunnel":' not in raw:
                    continue
                w = json.loads(raw)
                if w['type'] != 'way' or len(w.get('geometry',[])) < 2:
                    continue
                t = w['tags']
                if t.get('railway') in ('rail','subway','light_rail','monorail') and t.get('tunnel') != 'yes':
                    rail[w['id']] = w
                if 'highway' in t and t.get('tunnel') == 'yes' and 'maxheight' in t:
                    try:
                        h = float(t['maxheight'].replace('m','').strip())
                    except ValueError:
                        continue
                    if 1 < h < 8:
                        roads[w['id']] = (line(w),h,t.get('name',''))
    return rail, roads

def line(w):
    return LineString([local(g['lon'],g['lat']) for g in w['geometry']])

def floor_at(x,z):
    tr, cls = terrain(f'{math.floor(x/1000)}_{math.floor(z/1000)}')
    return any(cls[k] == 0 for k in tr.query(Point(x,z),predicate='intersects'))

def deck(w):
    return w['tags'].get('bridge') in ('yes','viaduct')

def gauge(w):
    return 0 if w['tags']['railway'] == 'monorail' else int(w['tags'].get('gauge',1435))

def graph(ways, roads):
    road_keys = list(roads)
    crossings = STRtree([roads[k][0] for k in road_keys])
    nodes, edges = {}, defaultdict(list)
    elevations, report, targets, dirs = {}, {}, {}, defaultdict(list)
    locked = {}
    footprints = STRtree([g for r,g in source('A0070000') if r['KIND']=='BRK003'])
    for k, w in ways.items():
        bridge = deck(w)
        coords = list(line(w).coords)
        points = []
        for nd, pos in zip(w['nodes'],coords):
            if points and math.dist(points[-1][1],pos) < .02:
                continue
            points.append((nd,pos))
        if len(points) < 2:
            continue
        nodes[k] = points
        path = LineString([a for _,a in points])
        minimum, confirmed, hd_ground = -1e6, [], False
        if bridge:
            for q in crossings.query(path,predicate='intersects'):
                key = road_keys[q]
                _, clearance, name = roads[key]
                confirmed.append([key,clearance,name])
            clearance = max((c[1] for c in confirmed),default=UNMARKED)
            for j in range(math.ceil(path.length/4)+1):
                x,z = path.interpolate(j*4).coords[0]
                # Survey three points across the track rather than a single level at centre.
                near = path.interpolate(min(j*4,path.length)-.5 if j else .5)
                a = math.atan2(z-near.y,x-near.x)
                for step in (-1.7,0,1.7):
                    xx, zz = x-math.sin(a)*step,z+math.cos(a)*step
                    h = height(xx,zz)
                    if h is None:
                        continue
                    on_road = floor_at(xx,zz)
                    if on_road:
                        hd_ground = True
                    minimum = max(minimum,h+(ROAD+clearance+THICKNESS+.04 if on_road else .03))
            if confirmed and not hd_ground:
                for key,h,_ in confirmed:
                    p = roads[key][0].intersection(path).centroid
                    y = height(p.x,p.y)
                    if y is not None:
                        minimum = max(minimum,y+ROAD+h+THICKNESS+.04)
            if minimum > -1e5:
                targets[k] = minimum
            report[k] = dict(name=w['tags'].get('name',''),ngii=bool(len(footprints.query(path,predicate='intersects'))),
                             posted=confirmed,hdGround=hd_ground,base=round(minimum,2) if k in targets else None)
            combo=combined_bridge(w,points)
            if combo:
                overrides,record=combo
                locked.update(overrides)
                report[k]['roadDeck']=record
                report[k]['base']=record['minY']
                targets.pop(k,None)
        for (u,p),(v,q) in zip(points,points[1:]):
            length = math.dist(p,q)
            dx,dz = (q[0]-p[0])/length,(q[1]-p[1])/length
            dirs[u].append((dx,dz)); dirs[v].append((-dx,-dz))
            # A longitudinal bound across connected ways keeps the two sides of
            # a 200 m seam at the same height. This is interpolation, not survey.
            cost = (.009 if bridge else .028)*length
            edges[u].append((v,cost)); edges[v].append((u,cost))
    # Match the two sides of a mapped crossing even when the OSM ways run
    # in opposite directions and the DTM falls across the carriageway.
    shared = defaultdict(list)
    for k in targets:
        for key,_,_ in report[k]['posted']:
            shared[key].append(k)
    for ids in shared.values():
        h = max(targets[k] for k in ids)
        for k in ids:
            targets[k] = h
    queue = []
    for n,h in locked.items():
        elevations[n]=h
        heappush(queue,(-h,n))
    for k,y in targets.items():
        for n,_ in nodes[k]:
            if n not in locked and y > elevations.get(n,-1e6):
                elevations[n] = y
                heappush(queue,(-y,n))
    while queue:
        inv,nd = heappop(queue)
        if -inv < elevations[nd]:
            continue
        for v,slope in edges[nd]:
            h = -inv - slope
            if v not in locked and h > elevations.get(v,-1e6):
                elevations[v] = h
                heappush(queue,(-h,v))
    return nodes, elevations, dirs, report

def tangent(dirs,nd,x,z):
    # Average two adjoining tangents at a track joint before partitioning.
    vs = dirs[nd]
    if len(vs) == 2:
        a,b = vs
        if a[0]*b[0]+a[1]*b[1] < -.60:
            u,v = a[0]-b[0],a[1]-b[1]
            if u*x+v*z < 0:
                u,v = -u,-v
            return math.atan2(v,u)
    return math.atan2(z,x)

def split(ways,nodes,elev,dirs):
    cells = defaultdict(list)
    cuts, lengths = 0, []
    for id_ in sorted(nodes):
        w = ways[id_]
        bridge = deck(w)
        points = nodes[id_]
        length = sum(math.dist(a[1],b[1]) for a,b in zip(points,points[1:]))
        lengths.append(length)
        spacing = length / max(1,round(length/.60))
        start, prev = 0., None
        for (nd,p),(next_node,q) in zip(points,points[1:]):
            length = math.dist(p,q)
            dx,dz = (q[0]-p[0])/length,(q[1]-p[1])/length
            a,b = tangent(dirs,nd,dx,dz),tangent(dirs,next_node,dx,dz)
            heading = math.atan2(dz,dx)
            points_at = {0.,length}
            for s,t,f in zip(p,q,(dx,dz)):
                if abs(f) <= 1e-10:
                    continue
                for e in range(math.floor(min(s,t)/CELL)+1,math.ceil(max(s,t)/CELL)):
                    d = (CELL*e-s)/f
                    if .0001 < d < length-.0001:
                        points_at.add(d)
            # Preserve the approach's falling envelope at the point where it
            # reaches normal ground. Intermediate samples are omitted elsewhere.
            u,v = elev.get(nd,-1e6),elev.get(next_node,-1e6)
            grade = .009 if bridge else .028
            if not bridge and max(u,v)>-100:
                mid = .5*(length+(u-v)/grade)
                if .1 < mid < length-.1:
                    y = height(p[0]+dx*mid,p[1]+dz*mid)
                    if y is not None and max(u,v)>y-1:
                        points_at.add(mid)
            def point(s,i,j):
                x,z = p[0]+dx*s,p[1]+dz*s
                angle = a if s == 0 else b if s == length else heading
                y = (u+(v-u)*s/length if bridge else max(u-grade*s,v-grade*(length-s)))
                return [round((x-i*CELL)*100),round((z-j*CELL)*100),
                        round(y*100) if y>-100 else NO_Z,round(angle*10000)]
            marks = sorted(points_at)
            for s,t in zip(marks,marks[1:]):
                x,z = p[0]+dx*(s+t)/2,p[1]+dz*(s+t)/2
                i,j = math.floor(x/CELL),math.floor(z/CELL)
                c,d = point(s,i,j),point(t,i,j)
                if c[:2]==d[:2]:
                    continue
                key = f'{i},{j}'
                if prev != key:
                    if prev is not None:
                        cuts += 1
                    row = [gauge(w),int(bridge),round(spacing*100000),round((start+s)%spacing*100000),*c]
                    cells[key].append(row)
                    prev = key
                row.extend(d)
            start += length
    return cells,dict(ways=len(nodes),metres=round(sum(lengths),2),maxWay=round(max(lengths),2),
                      longWays=sum(t>200 for t in lengths),chunks=len(cells),seams=cuts,
                      gauge=Counter(gauge(w) for w in ways.values()),segments=sum(map(len,cells.values())))

def screens(cells):
    # Attach only already recorded barriers at the two approaches to a
    # rail/road crossing. The original vertical alignment is used elsewhere.
    out = {}
    for wall in read('public/seoul-infrastructure/index.json')['walls']:
        for x,z in wall['p']:
            y = height(x,z)
            if y is None:
                continue
            near, high = 8.4, None
            for i in range(math.floor((x-9)/CELL),math.floor((x+9)/CELL)+1):
                for j in range(math.floor((z-9)/CELL),math.floor((z+9)/CELL)+1):
                    for row in cells.get(f'{i},{j}',[]):
                        for k in range(4,len(row)-4,4):
                            a,b,h,_,c,d,t,_ = row[k:k+8]
                            a,b = a/100+i*CELL,b/100+j*CELL
                            c,d = c/100+i*CELL,d/100+j*CELL
                            u = max(0,min(1,((x-a)*(c-a)+(z-b)*(d-b))/((a-c)**2+(b-d)**2)))
                            delta = math.hypot(a+(c-a)*u-x,b+(d-b)*u-z)
                            if delta < near:
                                near, high = delta, (h+(t-h)*u)/100
            if high is not None and .04 < high-y < 6:
                out[f'{wall["id"]},{round(x*100)},{round(z*100)}'] = round(high,2)
    return out

def shoulders(cells):
    # Widen only the elevated formation actually flanked by another, parallel
    # track or by an existing acoustic screen. No fabricated track or barrier.
    paths,tracks=[],[]
    for key,rows in cells.items():
        i,j=map(int,key.split(','))
        for row in rows:
            pts=[(i*CELL+row[k]/100,j*CELL+row[k+1]/100,row[k+2]/100,row[k+3]/10000)
                 for k in range(4,len(row),4)]
            tracks.append((row,pts))
            paths.append(LineString([a[:3] for a in pts]))
    walls=read('public/seoul-infrastructure/index.json')['walls']
    barriers=[LineString(w['p']) for w in walls if len(w['p'])>1]
    rails=STRtree(paths)
    screens=STRtree(barriers)
    count=0
    for idx,(row,pts) in enumerate(tracks):
        new=row[:4]
        for k,(x,z,y,t) in enumerate(pts):
            new.extend(row[4+4*k:8+4*k])
            ground=height(x,z) if y>-100 else None
            widths=[0,0]
            if ground is not None and y>ground-.18 and row[0]:
                p=Point(x,z)
                dx,dz=math.cos(t),math.sin(t)
                def dist(path):
                    at=path.interpolate(path.project(p))
                    u,v=at.x-x,at.y-z
                    # Ignore crossing lines and endpoints beyond the section.
                    if abs(dx*u+dz*v)>.66:
                        return -1,0
                    lateral=dx*v-dz*u
                    return int(lateral>0),abs(lateral)
                for n in rails.query(p,predicate='dwithin',distance=6.8):
                    if n==idx:
                        continue
                    path=paths[n]
                    side,d=dist(path)
                    if side<0 or d<3.42:
                        continue
                    h=path.interpolate(path.project(p)).z
                    if abs(y-h)>.55:
                        continue
                    width=round(50*d)+3
                    if not widths[side] or widths[side]>width:
                        widths[side]=width
                if not row[1]:
                    for n in screens.query(p,predicate='dwithin',distance=8.4):
                        side,d=dist(barriers[n])
                        if side>=0 and d>1.8 and not widths[side]:
                            widths[side]=round(100*d)
            code=widths[0]*1000+widths[1]
            new.append(code)
            count+=int(code>0)
        row[:]=new
    return count

def main():
    rail,roads = load()
    nodes,elev,dirs,bridges = graph(rail,roads)
    cells,summary = split(rail,nodes,elev,dirs)
    wall = screens(cells)
    summary['sharedFormation']=shoulders(cells)
    summary.update(bridges=len(bridges), bridgeFootprints=sum(r['ngii'] for r in bridges.values()),
                   posted=sum(bool(r['posted']) for r in bridges.values()),
                   inferredClearance=sum(r['hdGround'] and not r['posted'] and 'roadDeck' not in r for r in bridges.values()),
                   combined=sum('roadDeck' in r for r in bridges.values()),
                   screenPoints=len(wall))
    root = Path('refs/city-review')
    root.mkdir(parents=True,exist_ok=True)
    write(root/'network-rail.json',dict(summary=summary,bridges=bridges))
    print(summary)
    # Grouped JSON strings keep Vite and TypeScript from parsing thousands of
    # nested arrays. Decode only active 200 m cells, never the entire network.
    ts = '// scripts/seoul/city-review/network-rail.py · © OpenStreetMap contributors (ODbL), NGII HD/DTM, 200 m\n'
    ts += 'export const railCells: Record<string,string> = {\n'
    ts += ''.join(f'  "{k}":"{json.dumps(v,separators=(",",":"))}",\n' for k,v in sorted(cells.items()))
    ts += '};\nexport const railScreen: Record<string,number> = '+json.dumps(wall,separators=(',',':'))+';\n'
    Path('src/character/world/seoul/railCells.ts').write_text(ts,'utf8')

if __name__ == '__main__':
    main()
