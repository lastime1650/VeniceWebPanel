"""Stratified, reproducible street-view candidate selection from local survey layers.
Select two different residential periods per gu. This writes a plan, not a match.
The panorama's actual camera is always recovered from the saved metadata.
"""
import sys,math,json,re,ctypes
from pathlib import Path
from collections import defaultdict
import numpy as np
import shapely as sh
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/city-review']
from spatial import source,K,local
from stock import Tile,keys,load,save
out=Path('refs/residence')
photo=Path('refs/roadview/residence')
cache=out/'sample-roads.json'
def memory():
    if sys.platform!='win32':return
    v=(ctypes.c_uint64*8)()
    v[0]=64
    if ctypes.windll.kernel32.GlobalMemoryStatusEx(v) and v[2]<2*2**30:raise SystemExit('Low memory. Run again to resume')
def roads():
    if cache.is_file():return load(cache)
    rows={}
    for f in sorted(Path('data/seoul/region/osm-tiles').glob('*.ndjson')):
        memory()
        for line in f.open(encoding='utf8'):
            if '"highway"' not in line or '"geometry"' not in line:continue
            r=json.loads(line)
            if r['type']!='way' or r['id'] in rows:continue
            t=r['tags']
            if t['highway'] not in ('residential','living_street','primary','tertiary','secondary','unclassified') or t.get('access')=='private' or t.get('tunnel') or t.get('bridge') or t.get('area')=='yes' or t.get('layer','0')!='0':continue
            xy=[[round(v,2) for v in local(p['lon'],p['lat'])] for p in r['geometry'] if p]
            if len(xy)>1:rows[r['id']]=[r['id'],t['highway'],t.get('name',''),xy]
    items=list(rows.values());save(cache,items)
    return items
def main():
    paths=roads()
    line=[sh.LineString(v[3]) for v in paths]
    ids=sh.STRtree(line)
    dist=sorted([(row['NAME'],g) for row,g in source('G0100000') if row['BJCD'].startswith('11')])
    assert len(dist)==25
    names,geom=zip(*dist)
    gu=sh.STRtree(geom)
    sh.prepare(geom)
    idx=load('public/seoul-bld-dong/index.json')['tiles']
    titles=defaultdict(list)
    retired=defaultdict(set)
    for f in ('street-review/bld-retired','residence/reconcile-buildings','residence/expansion-corrections'):
        for r in load('refs/'+f+'.json').get('removed',[]):retired[r['key']].add(r['index'])
    for k in keys():
        t=Tile(k)
        if not t.n:continue
        labels=idx.get(k,['',{}])[1]
        for i in np.flatnonzero((t.kind==1)&(t.area>168)&(t.fl>=5)&(t.year>=1968)&(t.year<=2025)&(t.h/t.fl.clip(min=1)>2.3)):
            if i in retired[k]:continue
            ss=t.names[t.name[i]] if t.name[i]>=0 else ''
            if not ss or len(ss)>42 or re.fullmatch(r'[\d\s동-]*',ss):continue
            p=sh.Polygon(t.outer(i))
            if not p.is_valid:p=p.buffer(0)
            c=p.centroid
            dd=gu.query(c,predicate='within')
            if len(dd)!=1:continue
            titles[int(dd[0])].append((k,int(i),ss,labels.get(str(i),0),int(t.year[i]),int(t.fl[i]),p,c))
        memory()
    print('roads',len(paths),'targets',sum(map(len,titles.values())),flush=True)
    from functools import lru_cache
    @lru_cache(maxsize=16)
    def blocked(k):
        t=Tile(k)
        return sh.STRtree([sh.Polygon(t.outer(i)) for i in np.flatnonzero((t.h>=2)&(t.area>=8)) if i not in retired[k]])
    tiles=set(keys())
    known=[(p['x'],p['z']) for f in ('plan','plan-b','plan-c','plan-d') for p in load(photo/(f+'.json'))['points']]
    third='--third' in sys.argv
    if third:
        for f in sorted(photo.glob('plan*.json')):
            if f.stem=='plan-gu-c':continue
            known.extend((p['x'],p['z']) for p in load(f).get('points',[]) if 'x'in p and 'z'in p)
    def find(d,preferred):
        results=[]
        for k,i,title,dong,yr,fl,p,c in titles[d]:
            near=ids.query(c,predicate='dwithin',distance=83)
            if not len(near):continue
            best=None
            for j in near:
                rid,typ,road,_=paths[j]
                if not road:continue
                l=line[j]
                eye=l.interpolate(l.project(c));x,z=eye.x,eye.y
                if not geom[d].contains(eye):continue
                gap=p.distance(eye)
                if gap<13 or gap>63:continue
                turn=sh.LineString([eye,c])
                cut=sh.intersection(turn,p)
                if sh.is_empty(cut):continue
                contact=eye.distance(cut)
                if contact>gap+11:continue
                # Prefer a different decade in the second pass, without forcing a missing period.
                period=(1987,2000,2016)[preferred]
                score=20*(bool(dong))+15*(('아파트' in title) or ('주공' in title)) + min(fl,16) +min(5,p.area/150) + (6 if typ in ('residential','tertiary') else 0)-abs(gap-28)*.9 - 3.75*abs(yr-period)
                if best is not None and score<=best[0]:continue
                if any(abs(x-u)<290 and abs(z-v)<290 for u,v in known):continue
                best=(score,(k,i,title,dong,yr,fl,c,eye,contact,road,rid,typ,gap))
            if best:results.append(best)
        for _,v in sorted(results,reverse=True,key=lambda s:s[0]):
            k,i,title,dong,yr,fl,c,eye,s,road,rid,typ,gap=v
            x,z=eye.x,eye.y
            ray=sh.LineString([eye,sh.LineString([eye,c]).interpolate(s-.75)]).buffer(.42)
            if any(len(blocked(u).query(ray,predicate='intersects')) for u in [f'{a}_{b}' for a in range(math.floor((x-130)/1000),math.floor((x+130)/1000)+1) for b in range(math.floor((z-130)/1000),math.floor((z+130)/1000)+1)] if u in tiles):continue
            known.append((x,z))
            title=re.sub(r'\s*'+str(dong)+'동$','',title).strip() or title
            return dict(n=45+d+25*preferred,id=f'gu{d+1:02}'+('b' if preferred else 'a'),gu=names[d],site=title+(f' {dong}동' if dong else '')+' · '+road,lat=round(37.5025-z/110574,8),lon=round(127.115+x/K,8),x=round(x,3),z=round(z,3),pan=round(math.degrees(math.atan2(c.x-x,z-c.y)))%360,up=True,target=dict(key=k,index=i,yearHint=yr,levels=fl,dong=dong,x=round(c.x,2),z=round(c.y,2),way=rid,kind=typ,gap=round(gap,2)))
        raise ValueError(names[d])
    for r,f in ([(2,'plan-gu-c')] if third else enumerate(('plan-gu','plan-gu-b'))):
        pts=[]
        for d in range(len(names)):
            memory()
            p=find(d,(d+r+1)%3)
            p['n']=45+d+25*r
            p['id']=f'gu{d+1:02}'+('abc'[r])
            if third:p['n']=184+d
            pts.append(p)
        save(photo/(f+'.json'),dict(points=pts))
        print(f,len(pts))
if __name__=='__main__':main()
