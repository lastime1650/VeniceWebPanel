"""Plan intersections. Count pavement under the planted median separately from
a driveway, structural wall, stairs or a through walk inside the estate."""
from residence_sources import *
from spatial import terrain,near_files
def aspolygon(pts):
    r=[np.array(x).reshape(-1,2) for x in pts if len(x)>=3]
    p=sh.Polygon(r[0],r[1:])
    return p if p.is_valid else p.buffer(0)
def zone(k,x,y,r):
    pairs=[]
    for cell in near_files(x,y,r):
        v,cls=terrain(cell)
        for j,c in enumerate(cls):
            if c==k:pairs.append(v.geometries[j])
    return pairs
def main():
    data=load(root/'court-surfaces.json')
    soil=load(root/'court-soil.json')
    b=data['blocks']
    assert b
    bb=[aspolygon(r[-1]) for r in b]
    a=data['approachShapes']
    carr=[aspolygon(p) for n in a.values() for p in n['carr']]
    walk=[aspolygon(p) for n in a.values() for p in n['walk']]
    def sr(s):return sh.STRtree(s)
    trees=[sr(t) for t in [bb,carr,walk]]
    checks=[]
    for r in soil['rings']:
        p=sh.Polygon(r['outline'])
        assert p.is_valid,r['id']
        xy=np.array(p.centroid.coords[0])
        drives=[sr(zone(c,*xy,120))for c in [0,2,1]]
        result={'id':r['id'],'area':round(p.area,4),'trees':len(r['roots'])}
        for typ,tree in zip(['building','approach','path','road','pavement','raised'],trees+drives):
            idx=tree.query(p,predicate='intersects')
            seg=sh.union_all([tree.geometries[i] for i in idx])
            result[typ]=round(p.intersection(seg).area,4)
            if typ=='building':result['overlap']=[b[i][:3] for i in idx]
            if typ in ('building','approach','path','road'):
                v=[sh.Point(q[:2]) for q in r['roots']]
                result[typ+'Clearance']=round(min((x.distance(tree.geometries[tree.nearest(x)]) for x in v),default=999),3)if tree.geometries.size else None
        if r['id']=='gate8-zebra':
            # Measured 208-dong street tree. Keep a continuous path on the
            # outside of the bed. X is the along-road station, D cross-road.
            xz=np.array([2242.10275,-2263.41661])
            along=np.array([.30235743,-.95319462])
            normal=np.array([-along[1],along[0]])
            walk_line=sh.union_all(walk).difference(p)
            def pt(u,d):return xz+u*along+d*normal
            widths=[]
            for u in np.arange(-6.31,2.04,.04):
                line=sh.LineString([pt(u,-14.7),pt(u,-9.25)])
                parts=sh.get_parts(walk_line.intersection(line))
                widths.append(max((q.length for q in parts),default=0))
            result['continuousWalkMin']=round(min(widths),4)
            print('clear footway',result['continuousWalkMin'])
            assert min(widths)>=3.0
        elif result['path']>.005:
            raise AssertionError((result['id'],result['path']))
        checks.append(result)
        if any(result[k] for k in ('building','approach','path','road')):print(result)
    totals={s:round(sum(r[s]for r in checks),4)for s in ['area','trees','building','approach','path','road','pavement','raised']}
    totals['surfaces']=[len(bb),len(carr),len(walk)]
    print(totals)
    save(root/'court-clearance.json',dict(totals=totals,sites=checks))
    assert totals['building']+totals['approach']+totals['road']<.01
if __name__=='__main__':main()
