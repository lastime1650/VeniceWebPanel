"""Recompute unique approach surface and continuity metrics from observed geometry."""
from pathlib import Path
import json, runpy, subprocess
import numpy as np
from shapely.geometry import Polygon
from shapely.ops import unary_union
root=Path('refs/residence')
def read(k):
    return json.loads((root / ('approach-'+k+'.json')).read_text('utf-8'))
m=runpy.run_path(str(Path(__file__).with_name('approach-boundaries.py')))
rings=read('rings')
run=read('runtime')
validation=read('validation')
old=read('before-margin')
districtData=read('district-review')
district=districtData['summary']
samples={key:value for key,value in districtData['records'].items() if 45<=int(key)<=94}
shared=sorted(set(samples).intersection(validation['cameras']))
assert all(samples[k]['id']==validation['cameras'][k]['id'] for k in shared)
views={q['id']:q['panoramas'] for q in validation['cameras'].values()}
assert sum(len(q['views']) for q in samples.values()) == district['views']
views.update({q['id']:len(q['views']) for q in samples.values()})
scope=dict(duplicateSequence=shared,panoramas=len(views),photos=sum(views.values()))
def polygon(data):
    return Polygon(np.array(data[0]).reshape(-1,2),[np.array(x).reshape(-1,2) for x in data[1:]])
def hd(query):
    result=[[],[],[]]
    x0,z0,x1,z1=query.bounds
    x=(x0+x1)/2;z=(z0+z1)/2
    for k in m['near_files'](x,z,max(x1-x,z1-z)+65):
        tree,classes=m['terrain'](k)
        for i in tree.query(query):
            result[classes[i]].append(tree.geometries[i].intersection(query))
    return [unary_union(arr) for arr in result]
road=[];walk=[];originalRoad=[];originalWalk=[]
for k,data in rings.items():
    r,w=[unary_union([polygon(g) for g in data[key]]) for key in ('carr','walk')]
    h,d,b=hd(r.union(w).envelope.buffer(32).envelope)
    assert d.intersection(r.union(w)).area < .0005
    ref=validation['sites'][k]
    assert abs(r.area-ref['carr'])<.001 and abs(w.area-ref['walk'])<.001
    assert abs(r.difference(h).area-ref['newRoad']) < .001
    assert abs(w.difference(b.union(h)).area-ref['newWalk']) < .001
    road.append(r);walk.append(w);originalRoad.append(h);originalWalk.append(b)
r,w,hr,hw=map(unary_union,(road,walk,originalRoad,originalWalk))
before=hr.union(hw)
union=r.union(w)
def a(g):
    return round(g.area,6)
surface=dict(road=a(r),walk=a(w),roadUnionWalk=a(union),edgeRoundingOverlap=a(r.intersection(w)),
    interiorTieRoad=round(sum(g.area for g in road)-r.area,6),interiorTieWalk=round(sum(g.area for g in walk)-w.area,6),
    roadBeyondOldRoad=a(r.difference(hr)),roadBeyondBoth=a(r.difference(before)),walkBeyondBoth=a(w.difference(before)),
    previouslyUncovered=a(union.difference(before)),oldRoadInNewWalk=a(w.intersection(hr)),oldWalkInNewRoad=a(r.intersection(hw)))
def routes(name):
    rows=run[name]
    return dict(routes=len(rows),samples=sum(r['n'] for r in rows),metres=round(sum(r['metres'] for r in rows),4),
                gaps=sum(r['gaps'] for r in rows),uncovered=sum(r.get('uncovered',0) for r in rows))
current={(d['key'],d['edge']):d for d in run['seams']}
former={(d['key'],d['edge']):d for d in old['seams']}
assert set(former)<=set(current)
def compare(items):
    return dict(count=len(items),different=sum(d['maxDistanceDelta']>0 for d in items),
                maxDelta=max(d['maxDistanceDelta'] for d in items),wrongSign=sum(d['signMismatch'] for d in items))
grades=run['courtGrades']
def profile(prop):
    return {k:round(max(v[prop] for v in g['sections']),5) for k,g in grades.items()}
# Sample the live TS height function 0.01 m INSIDE the bounds. A function that
# simply returns the input outside the early-out is not by itself a seam test.
test="""
import { parkingCourtTerrain as evaluate } from './src/character/world/seoul/estateApproachCourt.ts';
const out={};
for(const [n,left,right,top,bottom] of [[150,-18022,-17893,1215,1340],[152,-15267,-15176,-512,-435]]){
  let count=0,worst=0;
  function sample(x,z){count++;worst=Math.max(worst,Math.abs(evaluate(x,z,54.325)-54.325))}
  for(let x=left;x<=right;x+=.05){sample(x,top+.01);sample(x,bottom-.01)}
  for(let z=top;z<=bottom;z+=.05){sample(left+.01,z);sample(right-.01,z)}
  out[n]={count,worst};
}
console.log(JSON.stringify(out))
"""
boundaries=json.loads(subprocess.run(['node','--input-type=module','-e',test],check=True,capture_output=True,text=True).stdout)
assert not any(x['worst'] for x in boundaries.values())
court=dict(maxSectionDeltaFormer=profile('former'),maxSectionDeltaCurrent=profile('current'),
           boundaryTests=boundaries,plantCandidates=sum(row['candidates'] for row in grades.values()),
           uncoveredPlants=sum(len(row['unmasked']) for row in grades.values()))
for key in ('building','road','walk'):
    stats=[row['gauges'][key] for row in grades.values()]
    court[key]=dict(n=sum(v['n'] for v in stats),maximum=max(v['maximum'] for v in stats))
assert all(court[k]['maximum']==0 for k in ('building','road','walk'))
totals=dict(sites=len(rings),referencePositions=len(validation['cameras']),
    photos=sum(d['panoramas'] for d in validation['cameras'].values()),
    districtSubset=district,combinedReferenceScope=scope,summaryM2=surface,
    surfaceConflictsM2={k:round(sum(d[k] for d in validation['sites'].values()),4) for k in
      ('driveInBuilding','walkInBuilding','deckConflict','driveInGardenWalk','walkInGardenWalk')},
    drive=routes('tracks'),walk=routes('walks'),gates=dict(ranges=len(run['gates']),
       samples=sum(d['checked'] for d in run['gates']),gaps=sum(d['uncovered'] for d in run['gates'])),
    seams=dict(former=compare(former.values()),currentOnSameEdges=compare([current[k] for k in former]),all=compare(current.values())),
    supports=run['supports'],wrongMaterialFace=sum(d['wrongSide'] for d in run['counts'].values()),
    hiddenStripes=sum(v.get('removed',0) for v in run['legacy'].values()),parkingCourt=court)
assert not any(totals[k]['gaps'] for k in ('drive','walk','gates'))
assert not totals['seams']['all']['maxDelta'] and not totals['seams']['all']['wrongSign']
assert not totals['supports']['air'] and not totals['supports']['duplicate'] and not totals['wrongMaterialFace']
assert not court['uncoveredPlants'] and surface['edgeRoundingOverlap']<.01
(root/'approach-totals.json').write_text(json.dumps(totals,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(surface,totals['seams'],totals['gates'],boundaries)
