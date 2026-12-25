"""Survey the two modelled edges against current footprints and OSM/HD roads.
Run after garden-audit.mjs. All values in map metres, no geometry changes."""
from importlib import import_module
from collections import defaultdict
import json,math,gzip,struct,sys
from pathlib import Path
import numpy as np
import shapely as sh
from shapely.ops import nearest_points
b=import_module('garden-bake')
geo=b.geo
from spatial import read
from atomic_write import atomic_write_text

def shapes(points,group):
    if group.endswith(('promenade-base','parking-glass','parking-sill')):
        return sh.union_all([sh.MultiPoint(x).convex_hull for x in np.asarray(points).reshape(-1,3,2)])
    if group.endswith(('frames','sill','rail')):
        return sh.MultiPoint(points).convex_hull
    polys=sh.polygons(np.array(points).reshape(-1,3,2))
    return sh.union_all(polys[sh.is_valid(polys)])

def test():
    m=read('public/seoul-estate-garden/index.json')
    geom=read('refs/residence/garden-footprints.json')
    heights=read('refs/residence/garden-height.json')
    results={}
    for name,points in geom.items():
        first=name.startswith('estate-20')
        if '--maple' in sys.argv and not first:continue
        key='-10_-1' if first else '2_-3'
        g=shapes(points,name)
        assert not g.is_empty
        bounds=g.envelope.buffer(24)
        row={}
        def distance(title,tree):
            if not len(tree):return
            value=float(tree.geometries[tree.nearest(g)].distance(g))
            row[title]=round(value,3)
            assert value>.001,(name,title,value)
        distance('buildings',geo.current(key)[0])
        distance('HD',geo.terrain(key)[0])
        distance('furniture',geo.objects(key))
        distance('mappedDoorBuffers',b.approach(key))
        for k,r,line,fid in geo.features(bounds.bounds):
            if k in ('entry','drive','walk','walkPaver','artery','fence','fixture'):
                padding=g.distance(line)-r
                if name in ('estate-20-turn','estate-20-edge') and fid=='w1580978071':
                    continue # the verified road material and its white stripe
                row[fid]=round(padding,3)
                if padding<=0 and fid in ('n14389672254','w1580978072') and name in (
                    'estate-20-head','estate-20-ceiling','estate-20-roof-frame','estate-20-parking-canopy'):
                    # Every vertex of each triangle touching the mapped entrance
                    # cylinder must clear the road surface by more than 3 m.
                    footprint=[sh.MultiPoint(p).convex_hull for p in np.array(points).reshape(-1,3,2)]
                    over=sh.distance(footprint,line)<=r
                    lo=np.array(heights[name]).reshape(-1,3)[over].min()-.10
                    assert lo>3,(name,fid,lo)
                    row[fid+'OverheadM']=round(float(lo),3)
                    continue
                assert padding>0,(name,fid,padding)
        surveyed,chm=b.treePts(key)
        if len(surveyed):
            d=float(np.min(sh.distance(g,sh.points(surveyed))))
            row['surveyedTrees']=round(d,3);assert d>1.65
        if len(chm):
            d=float(np.min(sh.distance(g,sh.points(chm[:,:2]))-chm[:,2]))
            row['existingCrowns']=round(d,3);assert d>0
        raw=gzip.decompress((Path('public/seoul-estate-garden')/m['key']/(key+'.bin')).read_bytes())
        _,i,j,n,p,_,_,_=struct.unpack('<4siiIIIII',raw[:32])
        plants=np.frombuffer(raw,'u1',8*p,32+8*n).reshape(-1,8)
        xy=plants[:,:4].copy().view('<u2')*.1+[1000*i,1000*j]
        gap=sh.distance(g,sh.points(xy))-plants[:,5]*.05
        if name=='estate-20-mulch':
            # One low shrub is planted in this front bed. Its height follows
            # the mulch surface. Paving and the two hard edges are tested above.
            supported=(plants[:,6]>=5)&sh.contains(g,sh.points(xy))
            assert int(supported.sum())==1
            row['onRaisedBed']=xy[supported].tolist()
            gap=gap[~supported];xy=xy[~supported]
        row['gardenCenters']=round(float(np.min(sh.distance(g,sh.points(xy)))),3)
        row['gardenExtent']=round(float(np.min(gap)),3)
        row['gardenNearEdge']=xy[gap<0].tolist()
        assert row['gardenCenters']>0 and row['gardenExtent']>=0
        results[name]=row
    if '--maple' in sys.argv:
        output=geo.root/'garden-clearance.json'
        previous=read(output)
        assert previous['key']==m['key']
        assert set(results)=={k for k in previous['results'] if k.startswith('estate-20')}
        previous['results'].update(results)
        atomic_write_text(output,json.dumps(previous,ensure_ascii=False,indent=2))
        print('Maple Xi:',len(results),'checked')
        return
    p=read('refs/residence/profiles-evidence.json')
    annex={}
    runtime=read('refs/residence/garden-runtime.json')
    skipped=set(map(tuple,runtime['stream']['annexRejected']))
    assert runtime['key']==m['key']
    for row in read('refs/residence/reconcile-geometry.json')['structures']:
        key=row['source'].split('#')[0]
        physical=sh.union_all([sh.Polygon(item['corners']).buffer(0) for item in row['boxes']])
        src=Path('public/seoul-estate-garden')/m['key']/(key+'.bin')
        raw=gzip.decompress(src.read_bytes())
        _,i,j,n,k,t,_,_=struct.unpack_from('<4siiIIIII',raw)
        plants=np.frombuffer(raw,'u1',8*k,32+8*n).reshape(-1,8)
        xy=plants[:,:4].copy().view('<u2')*.1+[1000*i,1000*j]
        gap=sh.distance(physical,sh.points(xy))-plants[:,5]*.05
        used=np.array([tuple(pt) not in skipped for pt in xy])
        walks=np.frombuffer(raw,'<u2',6*t,32+8*(n+k)).reshape(-1,3,2)*.1+[i*1000,j*1000]
        hits=int(sh.intersects(physical,sh.polygons(walks)).sum())
        st,chm=b.treePts(key)
        live=0
        for a in (st,chm):
            if len(a):
                radius=3.65 if a.shape[1]==2 else a[:,2]
                live+=int((sh.distance(physical,sh.points(a[:,:2]))<radius).sum())
        assert gap[used].min()>0 and not hits and not live
        annex[row['source']]=dict(minLandscapeGapM=round(float(gap[used].min()),3),before=int((gap<0).sum()),
                                  after=int((gap[used]<0).sum()),pathContacts=hits,existingTreeContacts=live)
    report=dict(key=m['key'],entries=len(p['entries']),results=results,
      annex=annex, crossings=import_module('garden-crossings').check(runtime),
      note='Plan distances to hard edges and buffered OSM vectors. The entry driveway and road paint share their own OSM route. Existing CHM and generated vegetation use crown radius, gardenCenters uses ground contact.')
    atomic_write_text(geo.root/'garden-clearance.json',json.dumps(report,ensure_ascii=False,indent=2))
    for key,values in results.items():
        print(key,'building',values['buildings'],'hd',values['HD'],'new',values['gardenExtent'],values['gardenNearEdge'][:5])

if __name__=='__main__':test()
