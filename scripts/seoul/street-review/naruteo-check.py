import sys,json
from pathlib import Path
import shapely as sh
import numpy as np
sys.path.insert(0,'scripts/seoul/infrastructure')
from spatial import site
base=Path('refs/street-review')
road,deck,walk,ob=site(-9022.847216,-855.533153,80)
raw=json.loads((base/'naruteo-samples.json').read_text('utf8'))
geom=json.loads((base/'naruteo-check.json').read_text('utf8'))
result={}
for name,ref in [('road',road),('walk',walk),('trees',walk)]:
    pts=np.array(geom['treeLocations'] if name=='trees' else raw[name])
    d=sh.distance(sh.points(pts),ref)
    result[name]=dict(samples=len(pts),outside=int((d>.001).sum()),maxMetres=float(d.max()),greatest=pts[d.argmax()].tolist())
print(result)
(base/'naruteo-alignment.json').write_text(json.dumps(result,indent=2),'utf8')
assert all(v['outside']==0 for v in result.values())
