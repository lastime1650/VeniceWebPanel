"""Correspondence by measured building outline, not nearest available name."""
from pathlib import Path
import json,os,math,re,sqlite3
from collections import Counter,defaultdict
import numpy as np,shapely as sh,pyproj
root=Path('refs/residence')
def read(f):return json.loads((root/(f+'.json')).read_bytes())
def get(f):return read('city/refine-'+f)
def save(name,obj):
    (root/('city/refine-'+name+'.json')).write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf8')
def norm(v):
    return re.sub('아파트|공동주택|주상복합|apt|[\\s()·,.\\[\\]-]','',(v or '').strip().lower()).replace('view','뷰').replace('에스케이','sk').replace('이편한세상','e편한세상')
def num(v):
    m=re.fullmatch(r'(?:제)?0*([0-9]{1,4})동?',str(v or '').replace(' ',''))
    return int(m[1]) if m else 0
def road(v):
    m=re.search(r'\s([^\s]+(?:길|로))\s*(\d+)(?:-(\d+))?(?:\s|\(|$)',v or '')
    return [m[1],int(m[2]),int(m[3]or 0)] if m else None
def shape(rings):
    r=[np.asarray(a).reshape(-1,2)for a in rings]
    p=sh.Polygon(r[0],[a for a in r[1:]if len(a)>2])
    return p if p.is_valid else p.buffer(0)
def xy(g):return [round(a,3)for a in g.centroid.coords[0]]
d=read('reconcile-disposition')
target={q['pk']:q for q in d['rows']if q['category']in d['pending']and q['category']!='noCoordinate'}
full={q['pk']:q for q in read('reconcile-city')['records']}
rows={k:full[k]for k in target}
assert len(rows)==401
prior=defaultdict(list)
for source in ['reconcile-heights','reconcile-extras','reconcile-gaepo','expansion-corrections','reconcile-buildings','reconcile-imun',
    'approach-annex-runtime','approach-retail-runtime','approach-clear','../street-review/bld-retired','../street-review/bld-estates','../street-review/bld-corrections']:
    doc=read(source)
    for group in ('results','updated','buildings','records','attributes','removed'):
        for v in doc.get(group,[]):
            if 'key' in v and 'index' in v:prior[v['key'],v['index']].append(source)
    if source=='reconcile-extras':
        v=doc['welfare'];prior[v['key'],v['index']].append(source)
old=read('approach-bailey')
for row in old['changes']:prior[old['key'],row['index']].append('approach-bailey')
tiles=get('live')['tiles']
live=[];polys=[]
for key,t in tiles.items():
    for q in t['rows']:
        g=shape([(np.array(a).reshape(-1,2)*.05+t['origin'])for a in q['rings']])
        if g.area<.01:continue
        live.append(q)
        polys.append(g)
tree=sh.STRtree(polys)
T=get('titles')['byPk']
dbf=get('dbf')['addresses']
blocks=defaultdict(set);towers=defaultdict(list)
streetCodes=defaultdict(set);streetNames=defaultdict(set)
for key,row in full.items():
    blocks[(row['bj'],norm(row['site']),row['approved'])].add(key)
    if num(row['number']):towers[(row['bj'],norm(row['site']),num(row['number']))].append(key)
    if key not in T:continue
    roadTag=road(T[key]['newPlatPlc'])
    if not roadTag:continue
    for x in row['sourceNGII']:
        tag=dbf.get(x['id'])
        if not tag or not tag['roadCode'] or tag['mainNo']!=roadTag[1] or tag['subNo']!=roadTag[2]:continue
        if x['sameName'] and x['block']==row['number']:
            streetCodes[row['bj'][:5],tag['roadCode']].add(roadTag[0])
            streetNames[row['bj'][:5],tag['roadCode'],roadTag[0]].add(key)
layers={}
for k in ('ngii','osm','vw'):
    q=get(k)
    figs=[shape(v['r'])for v in q['features']]
    layers[k]=(q['features'],sh.STRtree(figs),{v['id']:j for j,v in enumerate(q['features'])if v['id']})
stamp=read('garden-cache/source')['stamp']
cache=root/'garden-cache'/(stamp+'.sqlite')
with sqlite3.connect(cache.resolve().as_uri()+'?mode=ro',uri=True)as db:
    estates=db.execute("SELECT source,title,wkb FROM f WHERE kind='estate' ORDER BY source").fetchall()
estateTree=sh.STRtree([sh.from_wkb(row[2])for row in estates])
K=111320*math.cos(math.radians(37.5025))
project=pyproj.Transformer.from_crs(4326,5179,always_xy=True)
def grid(x,z):
    e,n=project.transform(127.115+x/K,37.5025-z/110574)
    return (e-90112)*2,(n-1192896)*2
def focus(p):
    x,y=grid(*p.centroid.coords[0]);a,b=int(x//256),int(y//256)
    ref=f'{a}_{b}'
    return dict(file=ref,x=round(x%256,1),y=round(256-y%256,1),present=(Path('refs/satellite/rapid/13')/(ref+'.png')).is_file())
usable={r['n']for r in read('evidence')['rows']if r['admissible']}
cameras=[]
for f in sorted(Path('refs/roadview/residence').glob('*/meta.json')):
    shot=json.loads(f.read_bytes())
    for numId in shot['points']:
        if numId in usable:cameras.append((numId,(shot['lon']-127.115)*K,(37.5025-shot['lat'])*110574))
def nearest(c):
    x,z=c
    delta,n,bearing=min((math.hypot(x-u,z-v),n,math.degrees(math.atan2(x-u,v-z))%360)for n,u,v in cameras)
    return dict(n=n,distance=round(delta,1),bearing=round(bearing,1))
def overlap(p,t):
    q=p.intersection(t).area
    if q<.05:return None
    return dict(coverage=round(q/p.area,5),reverse=round(q/t.area,5),square=round(q,3),distance=round(p.centroid.distance(t.centroid),3))
def match(p):
    hits=[]
    for i in tree.query(p):
        u=live[i];g=polys[i];meta=overlap(p,g)
        if not meta:continue
        hits.append(dict(**meta,key=u['key'],index=u['index'],name=u['name'],area=round(g.area,3),center=xy(g),
           label=u['label'],title=u['title'],kind=u['small'][0],floors=u['small'][2],height=round(u['h']/10,5),
           year=u['year'],flags=u['flags'],base=u['base'],prior=prior[u['key'],u['index']]))
    return sorted(hits,key=lambda v:-v['square'])
def support(p,k):
    q,t,_=layers[k];joint=[]
    for i in t.query(p):
        r=q[i];g=t.geometries[i];m=overlap(p,g)
        if not m or m['square']<1:continue
        a={x:y for x,y in r.items() if x not in ('r','fm','uc','ref','st','sgg','gfa')}
        if k=='osm':
            a['t']={x:y for x,y in a['t'].items()if x in ('ref','building:levels','building','height','name','start_date','building:part','addr:housenumber')}
        joint.append(dict(m,**a))
    return sorted(joint,key=lambda v:-v['square'])
components=defaultdict(list)
for idx,s in enumerate(layers['osm'][0]):components[s['id']].append(idx)
def marker(a,v):
    p=layers[a][1].geometries[layers[a][2][v]]
    if a=='osm':p=sh.unary_union([layers[a][1].geometries[k] for k in components[v]])
    if p.area<.01:raise ValueError(v)
    q=layers[a][0][layers[a][2][v]]
    db=dbf.get(v)
    confidence=None
    if db and street:
        if db['mainNo']==street[1] and db['subNo']==street[2]:
            code=q['bj'][:5],db['roadCode']
            confidence='otherRecords' if streetCodes[code]=={street[0]} and streetNames[code+(street[0],)]-{pk} else 'numberMatches'
        elif db['mainNo']:confidence='differentNumber'
    ng=support(p,'ngii')
    osm=support(p,'osm')
    vw=support(p,'vw')
    nearby=[[estates[i][0],estates[i][1],round(estateTree.geometries[i].intersection(p).area/p.area,4)]for i in estateTree.query(p,predicate='intersects')]
    meta={k:value for k,value in q.items()if k not in ('r','fm','uc','st','sgg','ref')}
    return dict(kind=a,id=v,source=meta,dbf=db,address=confidence,center=xy(p),area=round(p.area,3),outerArea=round(sh.Polygon(np.asarray(q['r'][0]).reshape(-1,2)).area,3),components=len(components[v])if a=='osm'else 1,
          air=focus(p),camera=nearest(xy(p)),inEstate=nearby,ng=ng,osm=osm,gis=vw,matches=match(p))
results={}
for pk,row in rows.items():
    title=T[pk]
    street=road(title['newPlatPlc'])
    tags=[(layer,s['osm']if layer=='osm'else s['id']) for layer,z in [('ngii','sourceNGII'),('vw','gis'),('osm','osm')]for s in row[z]]
    anchors=[marker(a,v)for a,v in dict.fromkeys(tags)]
    assert anchors
    # Follow a title-linked OSM outline back to a newer individual NGII outline
    # even where the original audit could not resolve an abbreviated complex name.
    for a in anchors.copy():
        if a['kind']=='ngii':continue
        for n in a['ng']:
            if n['id'] and n['fl']>=3 and max(n['coverage'],n['reverse'])>.12 and ('ngii',n['id'])not in tags:
                tags.append(('ngii',n['id']))
                anchors.append(marker('ngii',n['id']))
    results[pk]=dict(street=street,siblings=len(blocks[row['bj'],norm(row['site']),row['approved']]),
       sameNumber=towers[row['bj'],norm(row['site']),num(row['number'])],anchors=anchors)
save('links',results)
print('Records',len(results),'anchors',sum(len(v['anchors'])for v in results.values()),'known prior rows',len(prior))
