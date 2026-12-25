"""Cross-check the emitted mesh, supported stems and joined walks."""
from importlib import import_module
import numpy as np,shapely as sh,json
v=import_module('garden-verge')
r=v.r
read=v.read
from atomic_write import atomic_write_text
detail=read(r/'garden-verge-footprints.json')
result={};conflicts={}
def relative(coords,tri):
    # coords are x,z,y. Use barycentric interpolation on the emitted surface.
    mat=sh.polygons(tri[:,:,[0,2]])
    indexes=sh.STRtree(mat)
    p=sh.points(coords[:,:2])
    a,k=indexes.query(p,predicate='intersects')
    base=tri[k,0];rv=tri[k,1:]-base[:,None,:]
    delta=coords[a,:2]-base[:,[0,2]]
    f=np.linalg.solve(rv[:,:,[0,2]].transpose(0,2,1),delta[:,:,None])[:,:,0]
    y=base[:,1]+(f*rv[:,:,1]).sum(axis=1)
    return np.c_[a,coords[a,2]-y]
for name,data in detail['props'].items():
    n=int(name)
    K=np.array(data['plants']);feet=np.array(data['feet'])
    mesh=np.array(data['sections']).reshape(-1,3,3)
    triangles=sh.polygons(mesh[:,:,[0,2]])
    cover=sh.union_all(triangles)
    front,side,buildings,canopy,prior=v.solids(v.axis(n),n)
    hard=front.union(side)
    paths=np.array(K[:,3])
    if len(feet):
        paths=np.r_[paths,[.035]*len(feet)]
        pts=np.vstack((K[:,:3],feet))
    else:pts=K[:,:3]
    p=sh.points(pts[:,:2])
    gap=sh.distance(p,hard)-paths
    crowns=np.array(K[:,4]);q=sh.points(K[:,:2])
    gc=sh.distance(q,buildings)-crowns
    errors=relative(pts,mesh);late=errors[errors[:,1]>.01]
    outside=np.setdiff1d(np.arange(len(pts)),errors[:,0].astype(int))
    row=dict(plants=len(K),feet=len(feet),emittedArea=round(float(cover.area),4),
        crossed=round(float(cover.intersection(hard).area),4),
        folded=round(float(sh.area(triangles).sum()-cover.area),4),
        penetration=int(np.sum(gap<-.002)),minGap=round(float(gap.min()),3),
        canopyBuilding=int(np.sum(gc<-.002)),outside=int(len(outside)),lifted=len(late),
        maximumLiftM=round(float(errors[:,1].max()),4))
    for tag in ('stones','paths'):
        if not data.get(tag):continue
        xyz=np.array(data[tag]).reshape(-1,3,3)
        surface=sh.union_all(sh.polygons(xyz[:,:,[0,2]]))
        row[tag]=dict(area=round(surface.area,3),hardOverlap=round(surface.intersection(hard).area,5),
            stemOverlap=int(np.sum(sh.distance(q[crowns>0],surface)<.22)),
            shrubOverlap=int(np.sum(sh.distance(q[crowns==0],surface)<K[crowns==0,3]-.003)))
        if any(row[tag][k]for k in ('hardOverlap','stemOverlap','shrubOverlap')):
            conflicts[name+'-'+tag]=row[tag]
    if np.any(gap<-.002)or len(outside)or len(late):
        conflicts[n]=dict(solids=np.c_[pts,gap][gap<-.002].round(4).tolist(),
            outside=pts[outside].round(3).tolist(),lift=np.c_[pts[late[:,0].astype(int)],late[:,1]].round(3).tolist())
    result[name]=row
    print(name,row,flush=True)
pathways=sh.union_all([sh.union_all(sh.polygons(np.array(q['faces']).reshape(-1,3,2)))for q in detail['walks'].values()])
actual=sh.union_all([v.polygon(k)for site in v.roads.values() for k in site['carr']+site['walk']])
result['pathAreaOverlap']=round(float(pathways.intersection(actual).area),6)
ipark=read(r/'garden-ipark-runtime.json')
if 'street'in ipark:
    table,_=v.packed(v.base/('ipark-'+read(r/'garden-ipark.json')['key']+'.bin'))
    hit=sh.distance(sh.points(table[:,:2]),actual)<table[:,2]+.14000001
    matches=set(map(tuple,table[hit,:2].round(2)))^set(map(tuple,np.array(ipark['street']).round(2)))
    result['iparkStreetRoots']=int(np.count_nonzero(hit))
    result['iparkMaskMismatch']=len(matches)
print('path',result['pathAreaOverlap'])
atomic_write_text(r/'garden-verge-measures.json',json.dumps(result,indent=2))
atomic_write_text(r/'garden-verge-conflicts.json',json.dumps(conflicts,indent=2))
assert not conflicts, list(conflicts)
assert result['pathAreaOverlap']<.0001 and not result.get('iparkMaskMismatch',0)
assert not any(row['canopyBuilding'] or row['folded']>.001 or row['crossed']>.001
    for row in result.values()if isinstance(row,dict))
