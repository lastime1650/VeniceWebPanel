"""Check all issued pads and connectors again with the latest DTM-era structures.
Only polygon interiors count as a collision. The approach may meet a sidewalk.
"""
from importlib import import_module
from collections import defaultdict,Counter
import json,gzip,struct,sys,hashlib
from pathlib import Path
import numpy as np,shapely as sh
b=import_module('garden-bake')
geo=b.geo
from spatial import read
from atomic_write import atomic_write_text
root=geo.root
def poly(rings):
    return sh.Polygon(np.array(rings[0]).reshape(-1,2),[np.array(r).reshape(-1,2)for r in rings[1:]])
def gardens(raw):
    _,i,j,n,k,m,_,_=struct.unpack_from('<4siiIIIII',raw)
    if not m:return []
    a=np.frombuffer(raw,'<u2',6*m,32+8*(n+k)).reshape(-1,3,2)*.1+[i*1000,j*1000]
    return sh.polygons(a)
def check():
    geo.inputs.append(root/'reconcile-imun.json')
    geo.hidden,geo.new,_=geo.load_changes()
    base=Path('public/seoul-estate-garden')
    key=read(base/'index.json')['key']
    play=Path('public/seoul-estate-play')
    stage='--stage' in sys.argv
    token=read(root/'play-counts.json' if stage else play/'index.json')['key']
    packed=root/'play-packed.bin' if stage else play/(token+'.bin')
    raw=gzip.decompress(packed.read_bytes())
    assert hashlib.sha256(raw).hexdigest()[:12]==token
    data=json.loads(raw)
    ids=[];polys=[];areas=[]
    for j,(f,c,*_)in enumerate(data):
        for path,r in enumerate([f,c]):
            if not r:continue
            p=poly(r);assert p.is_valid
            polys.append(p);ids.append(('access' if path else 'pad',j));areas.append(p.area)
    tree=sh.STRtree(polys)
    tests=Counter();contacts=defaultdict(list)
    def compare(name,v):
        if len(v)==0:return
        geoms=np.asarray(v,dtype=object)
        found=tree.query(geoms,predicate='intersects')
        tests[name]+=len(v)
        for j,k in zip(*found):
            g=geoms[j];kind,row=ids[k]
            a=g.intersection(polys[k])
            area=a.area
            if area<1e-5 and not (g.geom_type=='Point'and g.within(polys[k])):continue
            if name=='walk'and kind=='access':continue
            contacts[kind+'/'+name].append([row,round(float(area),5),*[round(b,2)for b in a.bounds]])
    for j,k in enumerate(sorted(geo.tile_keys)):
        x,z=[int(u)*1000 for u in k.split('_')]
        region=sh.box(x-170,z-170,x+1170,z+1170)
        if not len(tree.query(region)):continue
        compare('building',geo.current(k)[0].geometries)
        compare('facility',geo.objects(k).geometries)
        t,c=geo.terrain(k)
        if len(t):
            compare('drive',t.geometries[np.array(c)!=2])
            compare('walk',t.geometries[np.array(c)==2])
        for tag,v in zip(('streetTree','canopy'),b.treePts(k)):
            if len(v):compare(tag,sh.points(v[:,:2]))
        f=base/key/(k+'.bin')
        if f.exists():compare('walk',gardens(gzip.decompress(f.read_bytes())))
        if j%12==0:
            for q in [geo.current,geo.terrain,geo.objects]:
                if hasattr(q,'cache_clear'):q.cache_clear()
    ipark=read(root/'garden-ipark.json')['key']
    compare('walk',gardens(gzip.decompress((base/('ipark-'+ipark+'.bin')).read_bytes())))
    for site in read(root/'approach-rings.json').values():
        compare('approach',[poly(r)for r in site['walk']+site['carr']])
    compare('gate',[sh.Polygon(np.array(a['ring']).reshape(-1,2))for a in read(root/'reconcile-gates.json')['roofs']])
    decks=read(root/'reconcile-deck.json')
    compare('deck',[sh.Polygon(np.array(q['pts']).reshape(-1,2))for q in decks['solids']+decks['buildings']])
    tests['pads']=len(data)
    tests['connectors']=len(polys)-len(data)
    report=dict(play=token,garden=key,ipark=ipark,tests=tests,contacts=dict(contacts))
    atomic_write_text(root/('play-recheck-stage.json'if stage else 'play-recheck.json'),json.dumps(report,indent=2))
    print(tests,{n:len(v)for n,v in contacts.items()})
    assert not contacts
if __name__=='__main__':check()
