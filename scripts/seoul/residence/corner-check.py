"""Compare the runtime entrance plans to the saved footprints and HD road.
No external imagery or web request is used here. Run from the project root.
"""
import subprocess
from residence_sources import *
from spatial import near_files, terrain
def aspolygon(pts):
    rings=[np.array(r).reshape(-1,2) for r in pts if len(r)>=3]
    g=sh.Polygon(rings[0],rings[1:])
    return g if g.is_valid else g.buffer(0)
js = """
import './scripts/seoul/residence/runtime.mjs';
const {s28,s95,park28,magok,apron95}=await import('./src/character/world/seoul/estateCornersPlan.ts');
const sample=(f,rows)=>({origin:f.point(0,0),rows:rows.map(({name,pts})=>({name,pts}))});
const apron=[...apron95,[apron95.at(-1)[0],-17.32],[apron95[0][0],-17.32]].map(p=>magok.point(...p));
const stripes=Array.from({length:15},(_,j)=>{
  const x=-1.14+j*1.044,z=-6.17+Math.min(12,x)*.019;
  return [magok.point(x,z),magok.point(x+.468,z),magok.point(x+.468,z+3.72),magok.point(x,z+3.72)];
});
console.log(JSON.stringify({28:sample(park28,s28),95:sample(magok,s95),apron,stripes}));
"""
# The runtime hook must be registered before resolving the TypeScript module.
plans=json.loads(subprocess.check_output(['node','--input-type=module','-e',js],encoding='utf-8'))
footprints=[aspolygon(r[-1]) for r in load(root/'court-surfaces.json')['blocks']]
targets=load(root/'approach-lowrise.json')['95']
footprints.extend(polygon(np.array(r['pts']).reshape(-1,2)) for r in targets['changes'])
index=sh.STRtree(footprints)

def measure(n):
    plan=plans[n]
    x,z=plan['origin']
    station=load(root/'approach-district-layers.json')['28'] if n=='28' else targets['cameras'][0]
    assert math.hypot(station['x']-x,station['z']-z)<.01
    box=sh.box(x-33,z-34,x+33,z+33)
    buildings=sh.union_all([footprints[i] for i in index.query(box,predicate='intersects')])
    assert not buildings.is_empty
    roads=[]
    for k in near_files(x,z,95):
        tree,types=terrain(k)
        roads.extend(tree.geometries[i] for i in tree.query(box) if types[i]==0)
    road=sh.union_all(roads)
    assert not road.is_empty
    if n=='95':
        apron=sh.Polygon(plans['apron'])
        stripes=sh.union_all([sh.Polygon(s) for s in plans['stripes']])
        assert apron.is_valid and len(stripes.geoms)==15
        test=dict(apronM2=apron.area,buildingGap=apron.distance(buildings),
                  roadOverlap=apron.intersection(road).area,paintOutside=stripes.difference(road).area)
        print(test)
        assert test['buildingGap']>0 and test['roadOverlap']<.001 and test['paintOutside']<.001, test
        save(root/'apron95.json',test)
    summary=[]
    for row in plan['rows']:
        feature=sh.Polygon(np.array(row['pts']).reshape(-1,2))
        record={'name':row['name'],'area':round(feature.area,5)}
        for title,surface in [('building',buildings),('road',road)]:
            record[title+'Overlap']=round(feature.intersection(surface).area,5)
            record[title+'Gap']=round(feature.distance(surface),5)
        summary.append(record)
    return summary

result={n:measure(n) for n in ('28','95')}
for n,items in result.items():
    for r in items:print(n,*r.values())
assert len(result['28'])==10 and len(result['95'])==3
for item in (*result['28'],*result['95']):
    assert item['buildingGap'] > 0 and item['roadGap'] > 0, item
save(root/'corner-check.json',result)
