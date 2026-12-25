"""Plan audit for the two-view correction to Songjeong C038 ...22106.
Reads play-song-check.mjs output. No browser or data changes.
"""
from importlib import import_module
from pathlib import Path
import gzip
import json
import struct
import numpy as np
import shapely as sh
import pyproj

b=import_module('garden-bake')
geo=b.geo
from spatial import read,local
from atomic_write import atomic_write_text
root=geo.root
key='-4_-6'
geo.inputs += [root/name for name in ('reconcile-imun.json','reconcile-street.json','approach-clear.json')]
geo.hidden,geo.new,geo.revision=geo.load_changes()

def planar(q):
    p=sh.polygons(np.asarray(q).reshape(-1,3,2))
    return sh.union_all(p[sh.is_valid(p)])

def polygons(data):
    return sh.Polygon(np.asarray(data[0]).reshape(-1,2),
                      [np.asarray(x).reshape(-1,2) for x in data[1:]])

def capture(points):
    captures=read(root.parent/'roadview/residence/captures.json')
    project=pyproj.Transformer.from_crs(4326,5179,always_xy=True)
    out={}
    for i in points:
        c=next(c for c in captures.values() if i in c['points'])
        e,q=project.transform(c['lon'],c['lat'])
        u,v=(e-90112)/128,(q-1192896)/128
        tile=f'{int(u)}_{int(v)}'
        assert (root.parent/'satellite/rapid/13'/(tile+'.png')).exists()
        out[i]={'id':c['id'],'date':c['photodate'],'air':tile,
                'pixelAt256':[round((u%1)*256,2),round((1-v%1)*256,2)],
                'position':np.asarray(local(c['lon'],c['lat'])).round(4).tolist()}
    return out

def stock():
    base=Path('public/seoul-estate-garden')
    raw=gzip.decompress((base/read(base/'index.json')['key']/(key+'.bin')).read_bytes())
    _,i,j,n,k,m,_,_=struct.unpack_from('<4siiIIIII',raw)
    r=np.frombuffer(raw,'u1',8*k,32+8*n).reshape(-1,8)
    xy=r[:,:4].copy().view('<u2')*.1+[i*1000,j*1000]
    walk=np.frombuffer(raw,'<u2',6*m,32+8*(n+k)).reshape(-1,3,2)*.1+[i*1000,j*1000]
    return sh.points(xy),r[:,5]*.05,sh.polygons(walk)

def validate():
    data=read(root/'play-song-mesh.json')
    m={k.replace('song-',''):planar(q) for k,q in data['mesh'].items()}
    g=sh.union_all(list(m.values()))
    guard='estate-play-songjeong-edge'
    gear='estate-play-equipment'
    fences='estate-play-songjeong-fence'
    cuts=[('path','parking'),('parking','rubber'),('path','rubber'),('parking',guard),
          ('parking',fences),('kerb',guard),('kerb',fences),('path',guard),('path',fences),
          ('path','white'),('path','yellow'),('parking','seats'),('post','parking'),
          ('pedestal','parking'),('parking','kiosk'),('rubber','kiosk'),('rubber',guard)]
    interior={a+' / '+d:round(m[a].intersection(m[d]).area,5)for a,d in cuts}
    assert not any(interior.values()),interior
    # Verify the whole western entry, including the common grade at both ends.
    linked=m['path'].intersection(sh.box(-3910.972,-5952.222,-3908.338,-5950.638))
    joins=[linked.boundary.intersection(m[tag].boundary).length for tag in ('rubber','parking')]
    assert min(joins)>2.62
    assert m[gear].difference(m['rubber']).area<.00001
    assert m['white'].difference(m['parking']).area<.00001
    assert m['yellow'].difference(m['parking']).area<.00001
    current=geo.current(key)[0]
    tests={}
    for name,t in [('buildings',current),('HD',geo.terrain(key)[0]),
                   ('street objects',geo.objects(key)),('entrances',b.approach(key))]:
        if len(t):tests[name]=round(t.geometries[t.nearest(g)].distance(g),4)
    for kind,r,line,fid in geo.features(g.bounds):
        if kind in ('entry','drive','walk','walkPaver','artery','fence','fixture'):
            tests[fid]=round(g.distance(line)-r,4)
    xy,cw,walk=stock()
    tests['stock plant']=round(float((sh.distance(g,xy)-cw).min()),4)
    if len(walk):tests['stock path']=round(float(sh.distance(g,walk).min()),4)
    for name,t in zip(('surveyed trees','canopy'),b.treePts(key)):
        if len(t):
            r=t[:,2] if t.shape[1]>2 else .18
            tests[name]=round(float((sh.distance(g,sh.points(t[:,:2]))-r).min()),4)
    assert min(tests.values())>0,tests
    mapped=json.loads(gzip.decompress((root/'play-active.json.gz').read_bytes()))
    site=next(r for r in mapped if r['id'].endswith('22106'))
    src=polygons(site['floor'])
    assert src.contains(sh.Point(-3902.872,-5958.645))
    plant=data['site']['row']+data['north']
    trees={}
    for name,t in [('building',current),('kiosk',sh.STRtree([m['kiosk'],m['pane']])),
                   ('equipment',sh.STRtree([m[gear]])),('fence',sh.STRtree([m[guard]])),
                   ('rubber',sh.STRtree([m['rubber']])),('parking',sh.STRtree([m['parking']]))]:
        distances=[]
        for r in plant:
            pt=sh.Point(r['x'],r['z'])
            d=t.geometries[t.nearest(pt)].distance(pt)
            distances.append([d-.18,d-r['cw']*.5])
        stem,crown=np.min(distances,axis=0)
        trees[name]={'trunk':round(float(stem),4),'projectedCrown':round(float(crown),4)}
        assert stem>0,(name,stem)
        if name in ('building','kiosk','equipment'):assert crown>0,(name,crown)
    # Distinguish the immutable source pad from the corrected mesh.
    report={'id':site['id'],'controls':capture((60,135)),'units':'metres / square metres',
            'boundedBy':['C038 observation point','B002 603292 and 603277','101 tower -4_-6 #1140'],
            'sourcePadM2':round(src.area,4),'visibleRubberM2':round(m['rubber'].area,4),
            'parkingM2':round(m['parking'].area,4),'playToParkingM':round(m['rubber'].distance(m['parking']),4),
            'parkingBaysInferred':data['site']['bays'],'commonEdgeLengthsM':np.round(joins,4).tolist(),
            'externalGaps':tests,'interiorOverlapM2':interior,'plantGaps':trees,
            'pine':len(data['north']),'southAndEastTrees':len(data['site']['row']),
            'heightRangesAndTriangleCounts':data['sizes'],'apparatus':data['envelopes'],
            'method':'All emitted equipment triangles fit the corrected EPDM surface. Each plant tested using an 18 cm trunk radius and a separate nominal crown radius. An overhang is permitted above a low fence, the rubber surface or parking. Parking paint, benches on paving, supports and kerb on soil are intentional details.'}
    atomic_write_text(root/'play-song.json',json.dumps(report,indent=2,ensure_ascii=False))
    print(report['id'],tests,trees,report['commonEdgeLengthsM'])

if __name__=='__main__':validate()
