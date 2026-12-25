"""Standalone audit of the district planting in world metres. Run from the repository root."""
from pathlib import Path
import gzip
import json
import math
import subprocess
import sys

sys.dont_write_bytecode = True
sys.path[:0] = ['data/seoul/tier4-work/lib', 'scripts/seoul/pavement',
                'scripts/seoul/infrastructure']
import numpy as np
import shapely as sh
from pyproj import Transformer
from PIL import Image
from spatial import K, read, site, near_files, buildings
from stock import unpack
from cross import envelope
from plan import write_plan

out = Path('refs/district-detail/green')
out.mkdir(parents=True, exist_ok=True)
run = json.loads(subprocess.check_output(['node', str(Path(__file__).with_name('geometry.mjs'))]))
origin = np.array([run['X'], run['Z']])
x, z = -17010, -10838
keys = list(near_files(x, z, 100))
car, junction, walk, obstacles = site(x, z, 129)
road = sh.union(car, junction)
fac = [r for key in keys for r in read('public/seoul-hdroads/fac/'+key+'.json')['items']
       if r['t'] in ('C1','C6','B1') and abs(r['x']-x)<160 and abs(r['z']-z)<160]
Point, Polygon = sh.Point, sh.Polygon
b1 = sh.MultiPoint([(r['x'],r['z']) for r in fac if r['t']=='B1'])
equipment = Point(-17005.62,-10822.56)
assert any(equipment.equals(Point(r[:2])) for r in
           read('public/seoul-open-fac/tiles/-18_-11.json')['cctv'])


def rows():
    # Both ends of every HD crossing. Keep the full tactile approach length
    # even when the local renderer shortens it or suppresses a duplicate.
    for key in keys:
        groups = {}
        for r in unpack(key)[2]:
            if '/s' in r[0]:
                groups.setdefault(r[0].rsplit('/s',1)[0], []).append(r)
        for code, bars in groups.items():
            if abs(bars[0][1]-x)<105 and abs(bars[0][2]-z)<105:
                yield code, bars, envelope(bars)


def landings(crossings):
    def paved(q):
        p = Point(q)
        return walk.contains(p) and not road.contains(p)

    for code, stripes, _ in crossings:
        row = stripes[0]
        if row[4]<2.2 or row[5]<.34:
            continue
        u = np.array([math.cos(row[3]),math.sin(row[3])])
        q = np.array([r[1:3] for r in stripes])
        c = q.mean(axis=0)
        for dr in [-1,1]:
            n = np.array([-u[1]*dr,u[0]*dr])
            edge = ((q-c)@n+np.array([r[5] for r in stripes])*.5).max()
            r = c+n*edge
            d = next((t for t in np.arange(.2,4.51,.25) if paved(r+n*t)), None)
            if d is None:
                continue
            a = r+n*(d+.82)
            hw = min(3.4,.48*np.mean([r[4] for r in stripes]))
            while hw>=1.1 and not all(paved(a+i*n*.42+j*u*hw) for i in [-1,1] for j in [-1,1]):
                hw -= .35
            if hw<1.1:
                continue
            pad = Polygon([a+i*n*.45+j*u*hw for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]])
            path = sh.LineString([a,a+n*3.43]).buffer(.16)
            yield pad.union(path)


def sight(p, margin=0):
    # hdFacilities.treeSightConflict, prior to runtime placement filters.
    for r in fac:
        dx, dz = p.x-r['x'], p.y-r['z']
        if abs(dx)>20 or abs(dz)>20:
            continue
        plate = r['t']=='B1'
        a = math.radians(-(r.get('hdg') or 0))
        along = dx*math.sin(a)+dz*math.cos(a)
        if math.hypot(dx,dz) < (1.5 if plate else 1.05)+margin:
            return True
        if plate and r.get('hdg') is not None and 0<along<18:
            if abs(dx*math.cos(a)-dz*math.sin(a)) < .73+along*.035+margin:
                return True
    return False


def aerial():
    # Local comparison only. Keep a count and never export pixels.
    tile = '6710_5960'
    pixels = np.asarray(Image.open(f'refs/satellite/rapid/13/{tile}.png').convert('RGB'),dtype=int)
    project = Transformer.from_crs(4326,5179,always_xy=True)
    for bed in beds:
        grid = [(a,b) for a in np.arange(-17016,-16979,.5) for b in np.arange(-10832,-10806,.5)
                if bed.contains(Point(a,b))]
        green = 0
        for a,b in grid:
            e,n = project.transform(127.115+a/K,37.5025-b/110574)
            i,j = int((e-90112)*2), int((n-1192896)*2)
            assert (i//256,j//256)==(6710,5960)
            r,g,blue = pixels[255-j%256, i%256]
            green += int(g>max(r,blue))
        yield dict(tile=tile,samples=len(grid),greenDominant=green)


def crests():
    manifest = read('public/seoul-canopy/index.json')
    for key in keys:
        base = np.array([int(v)*1000+.5 for v in key.split('_')])
        raw = gzip.decompress((Path('public/seoul-canopy')/manifest['key']/(key+'.bin')).read_bytes())
        records = np.frombuffer(raw,'<u2',offset=16).reshape(-1,4)
        for a,b,shape,flags in records:
            p = Point(base+[a,b])
            if green.distance(p)<9:
                yield dict(x=p.x,z=p.y,h=int(shape)%256,r=int(shape)//256/10,
                           shoulder=bool(int(flags)&128),road=road.contains(p),
                           walkOffset=round(walk.distance(p),2))


cross = list(rows())
pads = sh.union_all(list(landings(cross)))
beds = [Polygon(np.array(ring)+origin, [np.array(run['equipment'])+origin] if i==0 else [])
        for i,ring in enumerate(run['outlines'])]
green = sh.union_all(beds)
assert all(b.is_valid and b.area>0 for b in beds)
assert walk.contains(green) and green.distance(road)>.23
assert green.distance(pads)>1.4 and green.distance(equipment)>.59
assert all(green.distance(obstacles.geometries[i])>.62 for i in obstacles.query(green.buffer(1)))
area = sum(m['area'] for t in run['tiles'] for m in t['vertices'])
assert abs(area-green.area)<.01
# Check the measured gap from entrance to entrance, separate from the tactile bars.
path = sh.LineString([[-17011,-10816],[-17003,-10818.65],[-16996,-10822.2],
                      [-16993,-10824],[-16991,-10824.4]])
assert green.distance(path)>1.32
for a,b,d,h in run['samples']:
    p = Point(a,b)
    assert green.contains(p.buffer(d/2+.13)) and not sight(p,.31)

species = read('public/seoul-trees/index.json')['species']
register = {}
for key in keys:
    t = read('public/seoul-trees/'+key+'.json')['t']
    register.update({(a,b):species[s] for a,b,s in zip(t[::3],t[1::3],t[2::3])})
trees = []
for a,b,c,d,h,w in run['street']:
    assert register[(a,b)]=='은행나무'
    assert (math.floor(a/200),math.floor(b/200)) == (math.floor(c/200),math.floor(d/200))
    p = Point(c,d)
    assert walk.contains(p.buffer(.7))
    wall = min(buildings(k).geometries[buildings(k).nearest(p)].distance(p) for k in keys)
    assert road.distance(p)>1.15 and p.distance(pads)>.93 and not sight(p)
    assert min(wall,p.distance(b1)) > w/2
    assert obstacles.geometries[obstacles.nearest(p)].distance(p)>.98
    trees.append(dict(original=[a,b],placed=[c,d],height=h,span=w,
                      moved=round(p.distance(Point(a,b)),3),
                      previousRoad=round(road.distance(Point(a,b)),3),
                      road=round(road.distance(p),3), tactile=round(pads.distance(p),3),
                      wallReserve=round(wall-w/2,3),b1Reserve=round(p.distance(b1)-w/2,3)))
for a,b,h,w in run['pines']:
    p = Point(origin+[a,b])
    assert green.contains(p.buffer(.76)) and not sight(p)
    assert p.distance(equipment)>1.25 and p.distance(pads)>1.8
    assert obstacles.geometries[obstacles.nearest(p)].distance(p)>1.6

metrics = dict(source=read('public/seoul-hdroads/index.json')['base'],
               islandBedArea=round(green.area,3), meshArea=round(area,3),
               roadOverlap=green.intersection(road).area,
               offWalk=green.difference(walk).area, tactileOverlap=green.intersection(pads).area,
               nearestRoad=round(road.distance(green),3),nearestTactile=round(green.distance(pads),3),
               nearestEquipment=round(equipment.distance(green),3),
               sampledCorridorBedReserve=round(path.distance(green),3),
               trees=len(trees),moved=sum(t['moved']>0 for t in trees),
               oldBelow35cm=sum(t['previousRoad']<.35 for t in trees),
               minRoad=min(t['road'] for t in trees), maxMove=max(t['moved'] for t in trees),
               pines=len(run['pines']), shrubs=len(run['samples']))
report = dict(metrics=metrics, street=trees, pineOffset=run['pines'], pineMesh=run['pineMetrics'], origin=origin.tolist(),
              tiles=run['tiles'], aerial=list(aerial()), canopy=list(crests()), pruning=run['pruning'])
report_file = out/'audit.json'
temp = report_file.with_suffix('.json.tmp')
temp.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
temp.replace(report_file)
write_plan(out,road,walk,cross,pads,beds,path,run,report)
print(json.dumps(metrics,ensure_ascii=False))
print(report['aerial'])
