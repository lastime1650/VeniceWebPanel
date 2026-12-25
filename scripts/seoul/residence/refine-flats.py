"""Check original OSM household counts separately from stripped rapid tiles.
A near miss is for review only and never changes geometry automatically.
"""
from pathlib import Path
from collections import Counter, defaultdict
import json, math, hashlib
import shapely as sh
base=Path('refs/residence/city')
data=lambda n:json.loads((base/('refine-'+n+'.json')).read_bytes())
review=data('first')['records']
links=data('links')
K=111320*math.cos(math.radians(37.5025))
def geom(f):
    def ring(points):
        return [((p['lon']-127.115)*K,(37.5025-p['lat'])*110574)for p in points]
    pts=f.get('geometry',[])
    if len(pts)>2:
        return sh.Polygon(ring(pts)).buffer(0)
    if f.get('type')=='node' and 'lat'in f:
        return sh.Point(ring([f])[0])
    outers=[ring(m['geometry'])for m in f.get('members',[])if m.get('role')=='outer'and m.get('geometry')]
    if not outers:return None
    # Do not invent a filled area for a clipped outer. Pre-existing linked
    # relation IDs can still be used with their complete decoded geometry.
    rings=[sh.Polygon(r).buffer(0)for r in outers if len(r)>=4 and r[0]==r[-1]]
    return sh.union_all(rings) if rings else None
obj={};tiles=defaultdict(list);alts=defaultdict(set)
paths=sorted(Path('data/seoul/region/osm-tiles').glob('*.ndjson'))
sha={}
for p in paths:
    with p.open('rb') as f:
        sha[p.as_posix()]=hashlib.file_digest(f,'sha256').hexdigest()
        f.seek(0)
        for s in f:
            if b'"building:flats"' not in s: continue
            d=json.loads(s);t=d.get('tags',{})
            if not t.get('building:flats'):continue
            i=d['type'][0]+str(d['id'])
            alts[i].add(t['building:flats']);tiles[i].append(p.stem)
            if i not in obj:obj[i]=(t,geom(d))
items=[(i,g)for i,(t,g)in obj.items()if g is not None and not g.is_empty]
tree=sh.STRtree([g for i,g in items])
out=[]
for q in review:
    pk=q['pk'];a=links[pk]['anchors']
    h=q['evidence']['households']
    direct=defaultdict(list);tested=defaultdict(list)
    for anchor in a:
        for o in anchor['osm']:
            if o['id']in obj:direct[o['id']].append([anchor['id'],o['coverage'],o['reverse']])
        if anchor['id']in obj and anchor['kind']=='osm' and [anchor['id'],1.,1.] not in direct[anchor['id']]:direct[anchor['id']].append([anchor['id'],1.,1.])
        center=sh.Point(anchor['center'])
        for j in tree.query(center,predicate='dwithin',distance=60):
            i,g=items[j];tested[i].append(round(g.distance(center),3))
    results=[]
    for i in sorted(set(direct)|set(tested)):
        t,g=obj[i];v=t['building:flats']
        results.append(dict(id=i,files=tiles[i],tags={k:t[k]for k in ('building','building:part','name','ref','building:flats','building:levels','height','start_date','addr:housenumber','addr:street')if k in t},
                values=sorted(alts[i]),paired=direct[i],distance=min(tested[i],default=None),
                equal=bool(h and len(alts[i])==1 and v.strip().isdigit() and int(v)==h)))
    out.append(dict(pk=pk,site=q['site'],dong=q['number'],households=h,action=q['action'],reason=q['reason'],matches=results))
assert len(out)==401
stats=dict(sourceTiles=len(paths),withFlats=len(obj),usable=len(items),conflict=sum(len(x)>1 for x in alts.values()))
for action in ('held','updated','added','present'):
    r=[q for q in out if q['action']==action]
    stats[action]=dict(records=len(r),near=sum(bool(q['matches'])for q in r),
        paired=sum(any(x['paired'] for x in q['matches'])for q in r),
        equalNear=sum(any(x['equal'] for x in q['matches'])for q in r),
        equalPaired=sum(any(x['equal']and x['paired'] for x in q['matches'])for q in r))
(base/'refine-flats.json').write_text(json.dumps(dict(stats=stats,sha256=sha,records=out),ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf8')
print(stats)
