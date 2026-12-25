"""Check the only two pilot corrections, in local metres and the archived panorama projection."""
import sys,math,json
from pathlib import Path
import numpy as np,shapely as sh
from shapely.affinity import affine_transform
sys.path[:0]=['scripts/seoul/city-review','scripts/seoul/infrastructure']
from stock import Tile,keys
from spatial import K,read
from shapely.geometry import Point,LineString,Polygon,box
a0=read('refs/residence/approach-district-layers.json')
w0=read('refs/residence/approach-district-walls.json')

def access(n):
    global a,U,V,B,t,d0,limit,stock,lines,walk,road,osm
    a=a0[str(n)]
    U=np.array([-.315,.949]if n==51 else [103.998,-29.129]);U/=np.linalg.norm(U)
    V=np.array([-U[1],U[0]])
    B=np.array([U,V])
    t=np.array([a['x'],a['z']])
    limit=box(-28,-25,58,33)
    stock=[]
    for i in range(int((t[0]-190)//1000),int((t[0]+190)//1000)+1):
      for j in range(int((t[1]-190)//1000),int((t[1]+190)//1000)+1):
        k=f'{i}_{j}'
        if k not in keys(): continue
        tile=Tile(k)
        for ix in np.where(np.linalg.norm(tile.center-t,axis=1)<160)[0]:
            p=Polygon((tile.outer(ix)-t)@B.T).buffer(0)
            if p.intersects(limit):stock.append((k,int(ix),float(tile.h[ix]),p))
    lines=[(i,LineString(np.array(pts)@B.T)) for i,pts in w0[str(n)]]
    def move(g):return affine_transform(sh.geometry.shape(g),[U[0],U[1],V[0],V[1],0.,0.])
    road=sh.union_all([move(g)for key,g,*_ in a['hd']if key=='road'])
    walk=sh.union_all([move(g)for key,g,*_ in a['hd']if key!='road'])
    osm=[(k,move(g))for k,g,*_ in a['osm']]


import pyproj
from PIL import Image
from functools import lru_cache
project=pyproj.Transformer.from_crs(4326,5179,always_xy=True)
@lru_cache(32)
def tile(name):return np.array(Image.open(name).convert('RGB')) if 'satellite' in name else np.array(Image.open(name))
def measure(s,r):
 x,z=t+np.array([s,r])@B
 E,N=project.transform(127.115+x/K,37.5025-z/110574)
 i,j=(E-90112)/128,(N-1192896)/128
 fg=tile(f'data/seoul/city-work/cover1/tiles/{x//1000:.0f}_{z//1000:.0f}.png')
 tag=fg[int(z%1000)+4,int(x%1000)+4]
 name=f'refs/satellite/rapid/13/{int(i)}_{int(j)}.png'
 pix=tile(name)[255-int(j%1*256),int(i%1*256)]
 return np.array(pix[:3],int),int(tag)//16

import gzip
folder=Path('refs/residence/city')
rows=read(folder/'grove-survey.json')
infra=read('public/seoul-infrastructure/index.json')
images=read('refs/roadview/residence/captures.json')
garden=Path('public/seoul-estate-garden')
gardenIndex=read(garden/'index.json')
court=read('refs/residence/court-soil.json')['rings']
paths=read('refs/residence/approach-rings.json')
sources={51:{'239':810,'284':366},53:{'149':1286,'194':735,'239':255}}
result={}
for n in (51,53):
    access(n)
    item=rows[str(n)];p=item['replacement']
    crown=Point(p['x'],p['z']).buffer(p['d']*.5,quad_segs=32)
    disks=[Point(o['x'],o['z']).buffer(o['d']*.5) for o in item['beds']]
    extent=sh.MultiPoint(item['vertices']).convex_hull
    assert extent.contains(Point(p['x'],p['z']))
    assert all(extent.contains(g)for g in disks)
    envelope=sh.union_all([extent,crown,*disks])
    plates=[g.buffer(r)for x,z,r,k in item['adjacent'] for g in [Point(x,z)]]
    occupied=sh.union_all([crown,*disks])
    localEnvelope=affine_transform(envelope,[U[0],U[1],V[0],V[1],-U@t,-V@t])
    def toLocal(g):return affine_transform(sh.geometry.shape(g),[U[0],U[1],V[0],V[1],0.,0.])
    layers={'HDroad':road,'HDwalk':walk,'B002':sh.union_all([q for i,q in lines]),
            'SBLD':sh.union_all([b for k,i,h,b in stock]),'OSM':sh.union_all([g for k,g in osm])}
    for k in ['ngiiRoad','ngiiWalk','seoulA004']:layers[k]=sh.union_all([toLocal(g)for name,g,*rest in a[k]])
    def measured(d):return round(d,3)if math.isfinite(d)else None
    clearance={k:measured(g.distance(localEnvelope))for k,g in layers.items()}
    clearance['otherPlants']=measured(occupied.distance(sh.union_all(plates)))
    clearance['otherCrownToTurf']=measured(envelope.distance(sh.union_all(plates)))
    clearance['court']=measured(envelope.distance(sh.union_all([Polygon(q['outline'])for q in court])))
    for key in ('exits','fixtures','portals','under'):
        clearance[key]=measured(min(Point(r['x'],r['z']).distance(envelope)-max(r.get('width',0),r.get('length',0))*.5 for r in infra[key]))
    clearance['infraWalls']=measured(min(LineString(r['p']).distance(envelope)for r in infra['walls'] if len(r['p'])>=2))
    def poly(shape):return Polygon(np.array(shape[0]).reshape(-1,2),[np.array(r).reshape(-1,2)for r in shape[1:]])
    for k in ['walk','carr']:
        clearance['approach'+k]=measured(min(poly(row).distance(envelope)for v in paths.values()for row in v[k]))
    streets=[];walks=[]
    for key in {k for k,j,h,b in stock}:
        file=Path('public/seoul-trees')/(key+'.json')
        if file.exists():streets.extend(np.array(read(file)['t']).reshape(-1,3)[:,:2])
        if key not in gardenIndex['tiles']:continue
        raw=gzip.decompress((garden/gardenIndex['key']/(key+'.bin')).read_bytes())
        import struct
        _,i,j,v,m,f,*rest=struct.unpack_from('<4siiIIIII',raw)
        tri=np.frombuffer(raw,'<u2',f*6,32+8*(v+m)).reshape(-1,3,2)*.1+[i*1000,j*1000]
        walks.extend(sh.polygons(tri))
    if streets:clearance['streetTrees']=measured(sh.MultiPoint(streets).distance(envelope))
    if walks:clearance['SCGwalks']=measured(min(sh.distance(walks,envelope)))
    # These are same-centre views, not independent parallax observations.
    # Hold horizontal distance from the camera and inspect angular residuals.
    shots={}
    for label,pixel in sources[n].items():
        f=next(q for q in images[a['id']]['shots']if q['file']==f'pan-{label}.jpg')
        focus=430/math.tan(math.radians(f['fov']/2))
        def projectStem(s):
            vec=np.array([s['x'],s['z']])-t
            az=math.degrees(math.atan2(vec[0],-vec[1]))
            u=700+focus*math.tan(math.radians(az-f['pan']))
            return round(u,2)
        x=projectStem(p)
        shots[label]=dict(image=a['id']+'/pan-'+label+'.jpg',observed=pixel,
            previous=projectStem(item['row']),current=x,pxDelta=round(x-pixel,3))
    # Inspect every touched 1m pixel via a 10cm sampling lattice.
    site=(np.array(item['vertices'])-t)@B.T
    lo,hi=site.min(0),site.max(0)
    tags=[]
    for u in np.linspace(lo[0],hi[0],int(10*(hi[0]-lo[0]))+2):
        for v in np.linspace(lo[1],hi[1],int(10*(hi[1]-lo[1]))+2):
            tags.append(measure(u,v)[1])
    rr=np.array([p['x'],p['z']]);prev=np.array([item['row']['x'],item['row']['z']])
    E,N=project.transform(127.115+rr[0]/K,37.5025-rr[1]/110574)
    i,j=(E-90112)/128,(N-1192896)/128
    tileName=f'{int(i)}_{int(j)}.png'
    rawPixel=[int(i%1*256),255-int(j%1*256)]
    info={'id':n,'source':item['row'],'final':p,'shift':measured(np.linalg.norm(rr-prev)),
      'rangeDelta':measured(np.linalg.norm(rr-t)-np.linalg.norm(prev-t)),
      'localRoot':((rr-t)@B.T).round(3).tolist(),'visibleStrip':extent.area,
      'surveyBounds':[lo.round(2).tolist(),hi.round(2).tolist()],
      'coverSamples':len(tags),'L3':sorted(set(tags)),'extraLow':len(disks),'clearance':clearance,
      'photos':shots,'satellite':tileName,'rootPixel':rawPixel,'testedOpenFacilities':item['fixtures']}
    result[n]=info
    print(n,'positions',shots,'guards',clearance,'turf',info['L3'],info['visibleStrip'])
f=folder/'grove-survey-check.json'
temp=f.with_suffix('.tmp');temp.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8');temp.replace(f)
for n,info in result.items():
    assert info['L3']==[5]
    for k,d in info['clearance'].items():
        if d is not None and k!='otherCrownToTurf':assert d>.08,(n,k,d)
    assert all(abs(q['pxDelta'])<5 for q in info['photos'].values())
