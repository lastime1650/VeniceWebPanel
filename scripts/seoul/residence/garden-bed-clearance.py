"""Compare actual bed mesh coordinates with surveyed plan geometry.
Widths include the foliage of low shrubs, and the trunks of taller trees.
"""
from importlib import import_module
from collections import defaultdict
import json,gzip
import numpy as np,shapely as sh
b=import_module('garden-bake')
geo=b.geo
from spatial import read
from atomic_write import atomic_write_text
root=geo.root
geo.inputs += [root/name for name in ('reconcile-imun.json','reconcile-street.json','approach-clear.json')]
geo.hidden,geo.new,geo.revision=geo.load_changes()
def polygon(p):return sh.Polygon(np.array(p).reshape(-1,2))
def poly(r):return sh.Polygon(np.array(r[0]).reshape(-1,2),[np.array(p).reshape(-1,2)for p in r[1:]])
def shapes(points):
    polys=sh.polygons(np.array(points).reshape(-1,3,2))
    return sh.union_all(polys[sh.is_valid(polys)])
def collect(g,tiles):
    items=defaultdict(list)
    for key in tiles:
        def add(k,t):
            if len(t):items[k].extend(t.geometries[t.query(g,predicate='dwithin',distance=9)])
        add('buildings',geo.current(key)[0])
        add('furniture',geo.objects(key))
        add('entries',b.approach(key))
        t,k=geo.terrain(key)
        ids=t.query(g,predicate='dwithin',distance=10)
        items['carriageway'].extend([t.geometries[j]for j in ids if k[j]==0])
        st,chm=b.treePts(key)
        if len(st):items['street'].extend(sh.buffer(sh.points(st[:,:2]),.28))
        if len(chm):items['canopy'].extend(sh.buffer(sh.points(chm[:,:2]),.24))
    for r in read(root/'approach-rings.json').values():
        items['roads'].extend(poly(a)for a in r['carr'])
    for r in read(root/'reconcile-deck.json')['solids']:
        if r.get('overhead'):continue
        if r.get('name')=='강동중앙도서관 경사 기단':
            items['supportedOnSlope'].append(polygon(r['pts']))
            continue
        items['deck'].append(polygon(r['pts']))
    return items

def run():
    data=read(root/'garden-bed-check.json')
    tiles={'1':['-6_-11','-5_-11'],'6':['1_-3','2_-3'],'20':['-10_-1'],'24':['2_-3'],'45':['-5_0'],'48':['-23_-5']}
    report={};conflicts={}
    for n,rows in data['sites'].items():
        beds=rows['beds'];trees=rows['planted']
        xy=np.array([(p['x'],p['z']) for p in beds+trees])
        radii=np.array([p['d']*.5 for p in beds]+[p['cw']*.5 if p.get('form')=='columnar' else .22 for p in trees])
        treehalf=np.array([p['d']*.5 for p in beds]+[p['cw']*.5 for p in trees])
        points=sh.points(xy)
        extent=sh.envelope(sh.union_all(points)).buffer(2,join_style='mitre')
        items=collect(extent,tiles[n])
        items['gate']=[polygon(p)for p in data['lagGateRoofs']]
        if n in ('45','48'):
            active=json.loads(gzip.decompress((root/'play-active.json.gz').read_bytes()))
            uid={'45':'21268','48':'17841'}[n]
            items['play']=[poly(r['floor'])for r in active if r['id'].endswith(uid)]
        turf=sh.union_all([shapes(p)for name,p in rows['mesh'].items()if name.endswith(('soil','curb','turf','end','mulch'))])
        if n=='20':
            for name in ('turn','promenade','paving','paving-band','promenade-seam','parking-canopy','granite'):
                parts=shapes(rows['mesh']['estate-20-'+name])
                items[name]=[parts]
                # The ramp roof overhangs the mulch. Test every stem and shrub
                # against the full roof, and report exposed mulch area only.
                if name=='parking-canopy':turf=turf.difference(parts)
        row={'shrubs':len(beds),'trees':len(trees),'area':round(turf.area,2)}
        for tag,parts in items.items():
            # Trunks of mapped trees only. These low plants sit below their branches.
            nearby=[g for g in parts if g.intersects(extent)]
            if not nearby:continue
            g=sh.union_all(nearby)
            dist=sh.distance(points,g)-radii
            hits=xy[dist<-.005]
            overlap=turf.intersection(g)
            area=round(float(overlap.area),4)
            crowns=int(np.sum(sh.distance(points,g)-treehalf<-.005))
            row[tag]={'plants':len(hits),'crown':crowns,'soilArea':area,'distance':round(float(dist.min()),3)}
            if tag!='supportedOnSlope' and (len(hits) or area>.002):
                marks=hits.round(3).tolist()
                conflicts[n+'-'+tag]={'points':marks,'soil':sh.get_coordinates(overlap).round(3).tolist(),
                    'objects':[[round(u,2) for u in k.bounds]for k in nearby if k.intersects(turf.buffer(.34))]}
                print(n,tag,len(hits),area,marks[:2])
        report[n]=row
    atomic_write_text(root/'garden-bed-measures.json',json.dumps(report,indent=2))
    atomic_write_text(root/'garden-bed-conflicts.json',json.dumps(conflicts,indent=2))
if __name__=='__main__':run()
