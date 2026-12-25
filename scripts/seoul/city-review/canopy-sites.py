"""Cross-check the four canopy QA windows with the local 2025 land cover, NGII and OSM."""
import json, sys, io
from collections import Counter
from pathlib import Path
from zipfile import ZipFile
import numpy as np
import shapefile
from shapely.geometry import box, shape
sys.path[:0] = ['scripts/seoul/infrastructure', 'scripts/seoul/vegetation', 'scripts/render']
from spatial import root, read, source, poly
from vsrc import landcover, from_map
from atomic_write import atomic_write_text

dest = Path('refs/city-review/canopy')
sites = read(dest / 'runtime.json')['sites']
osm = read('data/seoul/veg-work/osm-veg.json')['features']
surveyed = [p for _,p in source('D0030000')]
with ZipFile(next((root/'ngii/contin5000').glob('*_D0010000.zip'))) as file:
    prefix = next(k for k in file.namelist() if k.lower().endswith('.dbf'))[:-3]
    fields = {k: io.BytesIO(file.read(prefix+k)) for k in ['dbf', 'shp', 'shx']}
ngii = shapefile.Reader(**fields, encoding='cp949', encodingErrors='replace')

out = {}
for name, s in sites.items():
    x, z, r = s['x'], s['z'], s['r']
    area = box(x-r, z-r, x+r, z+r)
    l3 = Counter()
    polygons = Counter()
    for code, rings in landcover(area.bounds):
        clipped = poly(rings).intersection(area).area
        if clipped > 0:
            l3[code] += clipped
            polygons[code] += 1
    a, b = from_map(5179, x-r-3, z+r+3)
    c, d = from_map(5179, x+r+3, z-r-3)
    fields = sum(shape(rec.shape.__geo_interface__).intersects(box(a,b,c,d))
                 for rec in ngii.iterShapeRecords(bbox=[a,b,c,d]))
    osm_area = Counter()
    for item in osm:
        for rings in item['polys']:
            if not rings or len(rings[0]) < 3:
                continue
            p = np.asarray(rings[0])
            if p[:,0].max()<x-r or p[:,0].min()>x+r or p[:,1].max()<z-r or p[:,1].min()>z+r:
                continue
            clipped = poly(rings).intersection(area).area
            if clipped > .5:
                osm_area[item['cls']] += clipped
    out[name] = dict(center=[x,z], halfWidth=r, area=area.area,
                     me2025Area={k:round(a) for k,a in l3.items()},
                     me2025Count=dict(polygons), lawnPct=round(100*l3[423]/area.area,2),
                     ngiiField=fields, ngiiTree=sum(p.intersects(area) for p in surveyed),
                     osmArea={k:round(a) for k,a in osm_area.items()})
    print(name, out[name]['lawnPct'], 'percent L3 423', flush=True)
atomic_write_text(dest/'sites.json', json.dumps(out, indent=2))
