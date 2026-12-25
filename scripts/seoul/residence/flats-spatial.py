# Spatial cross-checks on cached aerial tiles and the original ground files.
import runpy
lib=runpy.run_path('scripts/seoul/residence/flats-align.py')
globals().update({k:v for k,v in lib.items() if not k.startswith('_')})
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/rapid']
from spatial import near_files,terrain
from air import local_to_en,tiles_for,tile_path,Mosaic,E0,N0
from collections import defaultdict
import functools
@functools.lru_cache(5)
def localset(key,source):
    path=Path('data/seoul/rapid')/source/(key+'.ndjson')
    rows=[r for r in map(json.loads,path.open('rb')) if r.get('r') and len(r['r'][0])>=6] if path.exists() else []
    return rows,sh.STRtree([polys(r['r'])for r in rows])
def spatial(p,k):
    x,z=pair(p)
    for key in near_files(x,z,120):
        rows,tree=localset(key,k)
        for i,a,v,y in query(tree,p):
            row=rows[i]
            yield dict(**{j:row.get(j)for j in ['id','bj','nm','fl','an','k','a','pnu','h','ymd','dong','u']if row.get(j)!=None},
                match=round(v,4),cover=round(y,4),tile=key)
def clear(p):
    areas=defaultdict(list)
    for key in near_files(*pair(p),120):
        tr,types=terrain(key)
        for i in tr.query(p,predicate='intersects'):
            overlay=p.intersection(tr.geometries[i])
            if overlay.area>.00001:areas[types[i]].append(overlay)
    return {j:round(sh.union_all(v).area,5) for j,v in areas.items()}
def images(p):
    m=Mosaic(13,*p.buffer(6).bounds,fetch=False)
    x,y=m.px(*pair(p))
    xx,yy=int(x),int(y)
    tile=tiles_for(13,*p.bounds)
    return dict(tiles=[f'{i}_{j}' for i in tile[0] for j in tile[1] if Path(tile_path(13,i,j)).is_file()],
        centre=bool(m.have[yy,xx] and m.img[yy,xx,:].sum()>38))
def run():
    a=load('flats-align')
    samples={}
    for r in sorted(a,key=lambda t:t['center']):
        if r['osm'] in samples:continue
        p=sh.set_precision(sh.Polygon(r['ring']),.05)
        samples[r['osm']]=dict(hd=clear(p),aerial=images(p),
            survey=sorted(spatial(p,'ngii'),key=lambda r:-r['match']),gis=sorted(spatial(p,'vw'),key=lambda r:-r['match']))
    store('flats-spatial',samples)
    print(len(samples),'shapes')
if __name__=='__main__':run()
