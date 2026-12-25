"""Check corner assets against HD terrain, sidewalk, public posts and each other."""
import sys, json, re, math
from pathlib import Path
sys.path.extend(['scripts/seoul/infrastructure','scripts/seoul/city-review'])
from spatial import Point,site
from shapely import Polygon
src=Path('src/character/world/seoul/districtCorner.ts').read_text(encoding='utf8')
feet=[(float(x),float(z),float(r)) for x,z,r in re.findall(r'{x:(-?\d+\.\d+),z:(-?\d+\.\d+),r:([.\d]+),name:',src)]
dx,dz,tx,tz=[float(t) for t in re.search(r'const dx=([-.\d]+),dz=([-.\d]+),tx=([-.\d]+),tz=([-.\d]+)',src).groups()]
assert len(feet)==3
road,raised,walk,objs=site(-16874.980165,-11346.318805,41)
a=Polygon([(tx+dx*u-dz*v,tz+dz*u+dx*v) for u,v in [(-.9,-.3),(-.9,.3),(.9,.3),(.9,-.3)]])
assert walk.contains(a) and not road.intersects(a)
result=dict(tilesArea=a.area,tilesToRoad=a.distance(road),posts=[])
pole=Point(-16877.36,-11337.72)
for x,z,r in feet:
 p=Point(x,z)
 data=dict(x=x,z=z,r=r,walk=p.distance(walk.boundary)-r,road=p.distance(road)-r,
           tactile=p.distance(a)-r,utility=p.distance(pole)-.21-r,
           nearest=p.distance(objs.geometries[objs.nearest(p)])-r)
 assert walk.contains(p) and min(data[k] for k in ['walk','road','tactile','utility','nearest'])>0
 result['posts'].append(data)
result['bollardGap']=math.dist(feet[1][:2],feet[2][:2])-feet[1][2]-feet[2][2]
print(result['tilesToRoad'],result['bollardGap'])
Path('refs/district-detail/corner.json').write_text(json.dumps(result,indent=2),encoding='utf8')
