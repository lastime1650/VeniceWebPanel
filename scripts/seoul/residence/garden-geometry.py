"""Current tower/ground assembly for Seoul estate gardens. Does not modify building tiles."""
import sys, gzip, hashlib, json, math, re, sqlite3, time
from pathlib import Path
from importlib import import_module
from functools import lru_cache
from collections import defaultdict, Counter
import shapely as sh
import numpy as np
src=import_module('garden-source')
sys.path.insert(0,'scripts/seoul/city-review')
from stock import Tile,keys
from spatial import source,near_files,read,terrain,objects
from atomic_write import atomic_write_bytes,atomic_write_text

root=src.root
work=src.work
previous=Path('refs/street-review')
inputs=[previous/name for name in ['bld-corrections.json','bld-estates.json','bld-retired.json']]
inputs.extend([root/'reconcile-buildings.json',root/'expansion-corrections.json'])
source_meta=read(work/'source.json')
osm=sqlite3.connect(work/(source_meta['stamp']+'.sqlite'))
osm.execute('pragma cache_size=-24576')
tile_keys=set(keys())
districts=[(a['NAME'],g) for a,g in source('G0100000') if a['BJCD'].startswith('11')]
assert len(districts)==25
city=sh.union_all([p for name,p in districts])
sh.prepare(city)
district_tree=sh.STRtree([p for name,p in districts])
def gu(p):return districts[district_tree.nearest(p)][0]

def load_changes():
    hidden=defaultdict(set);new=defaultdict(list)
    hash_inputs={};included=set()
    for path in inputs:
        if not path.exists(): continue
        raw=path.read_bytes()
        hash_inputs[path.name]=hashlib.sha256(raw).hexdigest()[:12]
        data=json.loads(raw)
        for r in data.get('removed',[]):hidden[r['key']].add(int(r['index']))
        for r in data.get('buildings',[]):
            p=sh.Polygon(np.array(r['pts']).reshape(-1,2))
            if not p.is_valid:p=p.buffer(0)
            stamp=sh.to_wkb(p)
            if stamp in included:continue
            included.add(stamp)
            site=r.get('site','메이플자이')
            floors=r.get('floors',0) if r.get('kind',1)==1 else 0
            new[r['key']].append((p,floors,site,r.get('dong','')))
    return hidden,new,hash_inputs

hidden,new,revision=load_changes()
def version():
    key=hashlib.sha256(Path(__file__).read_bytes())
    key.update(repr((source_meta['stamp'],revision)).encode())
    for f in ['seoul-bld','seoul-cover','seoul-canopy','seoul-hdroads','seoul-infrastructure','seoul-trees']:
        key.update((Path('public')/f/'index.json').read_bytes())
    return key.hexdigest()[:12]
stamp=version()
manifest=work/('boundaries-'+stamp+'.json.gz')

def bldid(k,j):
    return k+'/'+str(j)

def records(k):
    if k not in tile_keys:return
    t=Tile(k)
    for j in range(t.n):
        if j in hidden.get(k,set()): continue
        if t.area[j]<1:continue
        title=t.names[t.name[j]] if t.name[j]>=0 else ''
        tower=t.kind[j]==1 and t.area[j]>=65 and (t.fl[j]>=3 or t.tall[j]>=10.5)
        yield j,t.outer(j),bool(tower),int(t.year[j]),title
    for j,(p,floors,site,dong) in enumerate(new.get(k,[])):
        if p.is_empty or p.geom_type!='Polygon':continue
        yield -1-j,np.asarray(p.exterior.coords),floors>=3,2025,site

def residential():
    return [(i,title,flag,sh.from_wkb(w)) for i,title,flag,w in osm.execute("select source,title,r,wkb from f where kind='estate' order by source")]

def build_sites():
    # Registered tower corrections retain the current NGII footprint. Update
    # type and approval year for site selection, leaving all footprint masks intact.
    corrected=defaultdict(dict)
    for q in read(root/'expansion-corrections.json').get('updated',[]):
        if q.get('kind',1)==1 and q.get('floors',0)>=3:
            corrected[q['key']][int(q['index'])]=int(str(q.get('date') or 0)[:4])
    estates=residential();cells=defaultdict(list);candidates=[];n=0;start=time.time()
    tree=sh.STRtree([p for i,title,flag,p in estates])
    totals=Counter();flags=Counter()
    outside=[]
    # Test all present tower centres and all non-tower buildings so mixed-use
    # neighbourhoods cannot be converted wholesale to a residential garden.
    for k in sorted(tile_keys):
        src.memory()
        t=Tile(k)
        if not t.n:continue
        keep=(t.area>=15)
        for j in hidden.get(k,[]):
            if j<t.n:keep[j]=False
        apt=(t.kind==1)&(t.area>=65)&((t.fl>=3)|(t.tall>=10.5))
        for j in corrected.get(k,()):
            if j<t.n and t.area[j]>=65:apt[j]=True
        points=sh.points(t.center)
        keep &= sh.contains(city,points)
        ids=np.flatnonzero(keep)
        ia,ib=tree.query(points[ids],predicate='within')
        for e in ib:totals[int(e)]+=1
        for j in ids[apt[ids]]:
            p=sh.Polygon(t.outer(j))
            if not p.is_valid:p=p.buffer(0)
            candidates.append((p,points[j],corrected.get(k,{}).get(j,int(t.year[j])),k,int(j)))
        n+=int(np.count_nonzero((t.kind==1)&keep))
        for j,(p,fl,site,dong) in enumerate(new.get(k,[])):
            if fl<3 or p.is_empty:continue
            c=p.centroid
            for e in tree.query(c,predicate='within'):totals[int(e)]+=1
            candidates.append((p,c,2025,k,-1-j))
        if len(candidates)%1000==0 and candidates:print('tower inventory',len(candidates),flush=True)
    candidate_pts=[q[1] for q in candidates]
    tc=sh.STRtree(candidate_pts)
    covered=set();result=[];stats=Counter()
    named=re.compile('아파트|주공|래미안|아이파크|힐스테이트|푸르지오|롯데캐슬|두산위브|아크로|센트럴|한신|한양|현대|자이|빌리지|타운|트리움|APT|단지',re.I)
    for e,(osm_id,title,flag,p) in sorted(enumerate(estates),key=lambda pair:pair[1][3].area):
        js=list(map(int,tc.query(p,predicate='contains')))
        if not js or not set(js).difference(covered):continue
        is_named=bool(flag or named.search(title) or (title and len(js)>=2))
        share=len(js)/max(1,totals[e])
        if share<.15 and not is_named:continue
        if p.area/len(js)>32000 or (p.area/len(js)>18000 and not is_named):continue
        if not is_named and len(js)<2:continue
        if not sh.contains(city,p): p=p.intersection(city)
        if p.is_empty:continue
        # A recently completed, identified residential site can retain construction-era bare soil.
        recent=sum(1 for j in js if candidates[j][2]>=2024)
        added=sum(1 for j in js if candidates[j][4]<0)
        rebuilt=bool((added>=2 or recent>=3 or (added==1 and len(js)==1 and is_named)) and recent/len(js)>.28)
        typ=4 if rebuilt else 3 if is_named else 2
        covered.update(js)
        result.append([typ,osm_id,title,p.wkb_hex,len(js),round(p.area,1),gu(p.centroid),recent])
        stats['rebuilt' if rebuilt else 'named' if is_named else 'otherBoundary']+=1
    for j,(p,c,year,k,i) in enumerate(candidates):
        if j in covered:continue
        if p.is_empty:continue
        # Missing residential polygon. Conservative skirt, limited later to explicit
        # land-cover/vegetation evidence. It cannot nominate new construction gardens.
        shell=p.buffer(18,quad_segs=3)
        if not sh.contains(city,shell):shell=shell.intersection(city)
        if shell.is_empty:continue
        result.append([1,bldid(k,i),'',shell.wkb_hex,1,round(shell.area,1),gu(c),int((i<0 or i in corrected.get(k,{})) and year>=2024)])
        stats['towerOnly']+=1
    meta=dict(key=stamp,revision=revision,classes=stats,towers=len(candidates),towersWithBoundary=len(covered),
              allBaseApt=n,added=sum(len(v) for v in new.values()),hidden=sum(len(v) for v in hidden.values()))
    atomic_write_bytes(manifest,gzip.compress(json.dumps([meta,result],ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
    atomic_write_text(work/'boundaries.json',json.dumps(meta,ensure_ascii=False,indent=2))
    print('site inventory',meta,round(time.time()-start,1),flush=True)

def load_sites():
    if not manifest.exists():build_sites()
    meta,sites=json.loads(gzip.decompress(manifest.read_bytes()))
    shapes=sh.from_wkb([bytes.fromhex(q[3]) for q in sites])
    for q in sites:q[3]=None
    active=set()
    for x,z,X,Z in sh.bounds(shapes):
        for i in range(math.floor((x-6)/1000),math.floor((X+6)/1000)+1):
            for j in range(math.floor((z-6)/1000),math.floor((Z+6)/1000)+1):
                if (Path('data/seoul/city-work/cover1/tiles')/f'{i}_{j}.png').exists():active.add((i,j))
    return meta,sites,sh.STRtree(shapes),active

@lru_cache(maxsize=48)
def current(k):
    geoms=[];towers=[];renewed=[]
    for idx,ring,tower,year,title in records(k):
        p=sh.Polygon(ring)
        if not p.is_valid:p=p.buffer(0)
        if p.is_empty:continue
        geoms.append(p);towers.append(tower);renewed.append(idx<0)
    return sh.STRtree(geoms),towers,renewed

def features(bounds):
    x,z,X,Z=bounds
    query='select f.kind,f.r,f.wkb,source from s join f on f.id=s.id where s.x0<=? and s.x1>=? and s.z0<=? and s.z1>=? order by f.id'
    for kind,r,wkb,fid in osm.execute(query,(X,x,Z,z)):
        if kind!='estate':yield kind,r,sh.from_wkb(wkb),fid

if __name__=='__main__':
    meta,sites,tree,active=load_sites()
    print('active',len(active),len(sites))
    for q in sites:
        if re.search('리센츠|헬리오시티|메이플자이|라그란데|포레온|원베일리|원페를라',q[2]):
            print(q)
