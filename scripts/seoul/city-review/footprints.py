"""Distinguish an empty inventory from empty ground. Intersect actual building
footprints (including off-cell origins) with the city-clipped review cells."""
from stock import *
import sys
sys.path.insert(0,'scripts/seoul/infrastructure')
from spatial import source
import shapely as sh
from collections import Counter

def run():
    inventory=load(out/'cells.json')
    districts=load(out/'audit.json')['gu']
    labels=inventory['header']
    samples=[]
    for record in inventory['rows']:
        item=dict(zip(labels,record))
        # The thresholds select a group for review. They do not prescribe land use.
        sparse=item['area']>=10000 and item['urban']>=25 and item['buildings']<10
        if item['gap'] or sparse:
            samples.append(dict(i=item['i'],j=item['j'],district=districts[item['gu']]['name'],
                buildings=item['buildings'],inventoryGap=item['gap'],urban=item['urban'],sparse=sparse))
    city=sh.union_all([g for r,g in source('G0100000') if r['BJCD'].startswith('11')])
    xx,zz=np.asarray([[s['i']*200,s['j']*200] for s in samples]).T
    bounds=sh.box(xx,zz,xx+200,zz+200)
    regions=sh.intersection(city,bounds)
    search=sh.STRtree(bounds)
    clipped=[[] for _ in samples]
    high=np.zeros(len(samples))
    repaired=0
    for key in keys():
        t=Tile(key)
        if not t.n:continue
        v=t.v[t.r[:-1]]
        lo=np.minimum.reduceat(t.pts,v,axis=0)
        hi=np.maximum.reduceat(t.pts,v,axis=0)
        if not search.query(sh.box(*lo.min(axis=0),*hi.max(axis=0))).size:continue
        order,pair=search.query(sh.box(*lo.T,*hi.T))
        cache={}
        for i,p in zip(order,pair):
            if i not in cache:
                rings=[t.pts[t.v[l]:t.v[l+1]] for l in range(t.r[i],t.r[i+1])]
                shape=sh.Polygon(rings[0],rings[1:])
                if not shape.is_valid:
                    shape=sh.make_valid(shape)
                    repaired+=1
                cache[i]=shape
            piece=sh.intersection(cache[i],regions[p])
            if piece.area<.01:continue
            clipped[p].append(piece)
            high[p]=max(high[p],t.h[i])
    for s,geoms,x,region in zip(samples,clipped,high,regions):
        area=sh.union_all(geoms).area
        assert 0<=area<=region.area+.01
        s.update(overlapping=len(geoms),footprint=round(area,2),ground=round(region.area,2),
            share=round(100*area/max(region.area,.01),2),highest=round(float(x),1))
    gaps=[s for s in samples if s['inventoryGap']]
    low=[s for s in samples if s['sparse']]
    def groups(items):
        return dict(Counter('zero' if s['overlapping']==0 else 'under2' if s['share']<2 else 'under10' if s['share']<10 else 'over10' for s in items))
    summary=dict(cells=len(samples),gapCells=len(gaps),gapsWithBuilding=sum(s['overlapping']>0 for s in gaps),
        sparseCells=len(low),sparseByShare=groups(low),repairedInAnalysis=repaired,
        priority=[s for s in samples if s['inventoryGap']=='urban'])
    assert len(gaps)==load(out/'audit.json')['empty']
    save(out/'footprints.json',dict(summary=summary,samples=samples))
    print(summary,flush=True)
if __name__=='__main__':run()
