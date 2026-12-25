"""Inspect the projected triangles against actual HD, building and facility tiles."""
import csv
import json
import math
import sys
import numpy as np
import shapely as sh
from spatial import Point, LineString, box, site, local, read, root, near_files, buildings
from stock import Tile

src = json.load(sys.stdin)
gx, gy, gz = src["baseline"]["position"]
net = src["site"]
road, raised, sidewalk, objects = site(gx, gz, 47)
report = {}
feet = []
for x, y, z in src["feet"]:
    pt = Point(x, z)
    road_gap = pt.distance(road)
    walk_gap = pt.distance(sidewalk.boundary)
    fixed_gap = pt.distance(objects.geometries[objects.nearest(pt)])
    assert sidewalk.contains(pt) and min(road_gap, walk_gap, fixed_gap) > .235
    feet.append(dict(x=x, z=z, road=round(road_gap, 3), sidewalkEdge=round(walk_gap, 3),
                     existingFootprint=round(fixed_gap, 3)))
report["footCentreClearanceM"] = feet
triangles = []
for mesh in src["meshes"]:
    xyz = np.asarray(mesh["position"]).reshape(-1, 3) + src["org"]
    triangles.append(xyz[np.asarray(mesh["indices"]).reshape(-1, 3)])
tri = np.concatenate(triangles)
# In plan every triangle is covered by its three projected edges or interior.
# convex_hull handles vertical faces whose projection collapses to a segment.
flat = sh.convex_hull(sh.multipoints(tri[:, :, [0, 2]]))
y0 = tri[:, :, 1].min(1) - gy
y1 = tri[:, :, 1].max(1) - gy

def gap(obstacle, lo, hi, radius):
    use = flat[(y0 <= hi) & (y1 >= lo)]
    return round(float(sh.distance(use, obstacle).min()) - radius, 3) if len(use) else None

gaps = {}
if "forward" in src["baseline"]:
    f = src["baseline"]["forward"]
    arm = LineString([(gx, gz), (gx + f[1] * 7, gz - f[0] * 7)])
    gaps["guideBaseAndPost"] = gap(Point(gx, gz), -.1, 7.6, .37)
    gaps["guidePanelArmEnvelope"] = gap(arm, 5.3, 7.95, .31)
else:
    measurements = [[(0,883), (59.8,265)], [(59.8,875), (104.28,457)],
                    [(59.8,1113), (104.28,651), (148.98,84)], [(148.98,1239),(193.79,715)]]
    focal = 430 / math.tan(math.radians(40))
    report["postBearings"] = []
    for foot, views in zip(src["feet"], measurements):
        bearing = math.degrees(math.atan2(foot[0] - gx, gz - foot[2])) % 360
        hits = [pan + math.degrees(math.atan2(u - 700, focal)) for pan, u in views]
        assert max(abs(bearing - alpha) for alpha in hits) < .32
        report["postBearings"].append(dict(model=round(bearing, 2), views=[round(a,2) for a in hits]))
for k in near_files(gx, gz, 40):
    data = read("public/seoul-hdroads/fac/" + k + ".json")["items"]
    for obj in data:
        if obj["t"] != "C6":
            continue
        u, w = obj["x"], obj["z"]
        if math.hypot(u-gx, w-gz) > 26:
            continue
        h = 6.62 if obj["type"] == "1" else 3.7
        gaps[obj["id"]] = gap(Point(u, w), -.1, h, .22)
        for head in data:
            if head.get("post") == obj["id"] and head["t"] == "C1" and head["type"] != "11":
                axis = LineString([(u, w), (head["x"], head["z"])])
                gaps[head["id"]] = gap(axis, 5, 6.4, .39)
for i, (_, _, u, w, height, spread) in enumerate(src["street"]):
    if math.hypot(u-gx, w-gz) < 27:
        gaps["treeStem" + str(i+1)] = gap(Point(u,w), -.1, height or 10, .22)
report["projectedClearanceM"] = gaps
assert min(gaps.values()) > 0, gaps
if src["obstacles"]:
    checks = [gap(Point(t["x"], t["z"]), -.1, 10, t["r"]) for t in src["obstacles"]]
    assert min(checks) > 0, checks
    report["runtimeTreeChecks"] = len(checks)
    report["runtimeTreeCollisionClearanceM"] = min(checks)
for x, y, z in src["feet"]:
    # Concrete shaft extends below the local surface even on an adverse slope.
    assert gap(Point(x,z), y-gy-.18, y-gy-.13, 0) < .205
area = box(gx-29,gz-12,gx+26,gz+27)
outlines = []
for k in near_files(gx, gz, 100):
    tree = buildings(k)
    outlines.extend(tree.geometries[tree.query(area)])
stock = sh.union_all(outlines)
report["contactErrorM"] = {}
report["hosts"] = {}
for side in ("westContact", "eastContact") if "eastContact" in net else ():
    pt = Point(net[side])
    error = pt.distance(stock.boundary)
    assert error < .001
    report["contactErrorM"][side] = round(error, 5)
    for k in near_files(gx, gz, 100):
        data = Tile(k)
        for i in np.flatnonzero(np.linalg.norm(data.center-net[side], axis=1) < 70):
            if sh.Polygon(data.outer(i)).boundary.distance(pt) < .001:
                assert data.base[i] < 5.44 and data.h[i] > 8.13
                report["hosts"][side] = dict(tile=k, index=int(i), height=round(float(data.h[i]), 2))
assert len(report["hosts"]) == (2 if "westContact" in net else 0)
inside = sh.intersects(flat, stock.buffer(-.05))
assert not inside.any(), int(inside.sum())
report["buildingIntrusionsBeyond5cm"] = int(inside.sum())
with next((root/"seoul-open").glob("*가로등*.csv")).open(encoding="cp949") as file:
    r = csv.reader(file)
    next(r)
    report["municipalLampsWithin40m"] = sum(
        math.hypot(x-gx, z-gz) < 40 for _, lat, lon in r if lat and lon
        for x, z in [local(float(lon), float(lat))])
if "--osm" in sys.argv:
    import osmium
    query = osmium.FileProcessor(str(root/"south-korea-latest.osm.pbf"), osmium.osm.NODE)
    n = 0
    for node in query.with_filter(osmium.filter.KeyFilter("power","man_made")):
        if node.tags.get("power") in ("pole","tower") or node.tags.get("man_made") == "utility_pole":
            u, w = local(node.location.lon, node.location.lat)
            n += math.hypot(u-gx, w-gz) <= 1200
    report["osmPoleTowerNodesWithin1200m"] = n
print(json.dumps(report))
