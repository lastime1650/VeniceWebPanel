"""Repeat the position and bearing checks for saved residence panorama 66."""
from pathlib import Path
import json, math, subprocess, sys
sys.dont_write_bytecode = True
sys.path[:0] = ['data/seoul/tier4-work/lib','scripts/seoul/infrastructure']
from spatial import read, site, local, Point, LineString, Polygon, buildings, unary_union

directory = Path('refs/roadview/residence/CktL8N52vK7VJdzPH--9cg')
meta = read(directory/'meta.json')
camera = local(meta['lon'],meta['lat'])
road,junction,walk,objects = site(*camera,100)
run = json.loads(subprocess.check_output(['node',str(Path(__file__).with_name('geometry.mjs'))]))
source = read('public/seoul-trees/-17_-12.json')['t']
names = read('public/seoul-trees/index.json')['species']
registry = {(x,z):names[k] for x,z,k in zip(source[::3], source[1::3], source[2::3])}
sight = {r['pan']:r for r in meta['shots'] if r['tilt']==0}
# Paired root readings. Yaw in degrees, horizontal pixel in a 1400 x 860 frame.
pairs = [
    [-31.32,1247,59.8,200],
    [59.8,625,104.28,27],
    [59.8,979,104.28,550],
    [59.8,1219,104.28,711,148.98,209],
    [104.28,796,148.98,351],
    [104.28,847,148.98,426],
    [148.98,1007,-166.21,570],
    [148.98,870,-166.21,447],
    [148.98,808,-166.21,371],
    [148.98,770,-166.21,315],
    [-31.32,172,-76.36,696],
    [-31.32,409,-76.36,840],
]
def measure(p,yaw,u):
    fx=430/math.tan(math.radians(sight[yaw]['fov']/2))
    theta=math.atan2(p.x-camera[0],camera[1]-p.y)-math.radians(yaw)
    assert math.cos(theta)>0
    return round(700+fx*math.tan(theta)-u,2)

rows=[]
for (x,z,a,b,h,cw),views in zip(run['seoreung'],pairs,strict=True):
    p=Point(a,b)
    assert registry[(x,z)]==('양버즘나무' if h else '벚나무류')
    assert walk.contains(p.buffer(.86)) and road.distance(p)>.89
    assert objects.geometries[objects.nearest(p)].distance(p)>1.6
    errors = [measure(p,yaw,u) for yaw,u in zip(views[::2],views[1::2])]
    assert max(map(abs,errors))<5
    rows.append(dict(species=registry[(x,z)],registered=[x,z],root=[a,b],height=h or None,width=cw or None,
                     observations=views,errors=errors,moved=round(p.distance(Point(x,z)),3),
                     kerb=round(road.distance(p),3)))
hedges=[]
for x,z,a,b,h in run['hedges']:
    l=LineString([(x,z),(a,b)])
    assert walk.contains(l.buffer(.48)) and l.distance(road)>.54
    hedges.append(dict(length=round(l.length,3),kerb=round(l.distance(road),3),height=round(h+.19,3)))
for x,z,d in run['roadHedges']:
    assert walk.contains(Point(x,z).buffer(d/2)) and min(Point(x,z).distance(Point(t['root'])) for t in rows)>.769
footprint=buildings('-17_-12').geometries[325]
rim=Polygon(run['hospitalRim'])
seats=[Polygon(r) for r in run['seats']]
assert rim.is_valid and rim.distance(footprint)>.35 and rim.distance(road)>2
assert len(seats)==3 and all(s.is_valid and s.distance(rim)>1.65 for s in seats)
assert abs(sum(s.area for s in seats)-unary_union(seats).area)<.0001
assembly=unary_union([*seats,rim])
assert assembly.disjoint(walk) and assembly.disjoint(road)
assert all(assembly.distance(Point(t))>3 for t in [(-16878.37,-11338.28),(-16879.17,-11338.18),(-16880.17,-11337.5)])
for t in run['hospitalTrees']:
    p=Point(t['x'],t['z'])
    assert rim.contains(p.buffer(.45)) and footprint.distance(p)>t['cw']/2+.18
for x,z,d in run['bedPlants']:
    assert rim.contains(Point(x,z).buffer(d/2))
garden=dict(area=round(rim.area,3),bedTrees=len(run['hospitalTrees']),bedShrubs=len(run['bedPlants']),
            seatCount=len(seats),minGap=round(rim.distance(unary_union(seats)),3),
            minWall=round(assembly.distance(footprint),3),minWalk=round(assembly.distance(walk),3),
            minRoad=round(assembly.distance(road),3))
errors = [abs(e) for t in rows for e in t['errors']]
summary = dict(trees=len(rows), observations=len(errors), maxErrorPx=max(errors),
               meanAbsErrorPx=round(sum(errors)/len(errors),2),kerbMin=min(t['kerb'] for t in rows),
               maxCorrection=max(t['moved'] for t in rows),hedgeSegments=len(hedges),
               length=round(sum(t['length'] for t in hedges),2),shrubCandidates=len(run['roadHedges']))
result = dict(summary=summary,photo=meta['photodate'],camera=camera,frame=[1400,860],trees=rows,hedges=hedges,
              garden=garden,rim=run['hospitalRim'],seats=run['seats'],gardenTrees=run['hospitalTrees'])
out = Path('refs/district-detail/green/seoreung.json')
tmp=out.with_suffix('.json.tmp')
tmp.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
tmp.replace(out)
print(summary)
print(garden)
