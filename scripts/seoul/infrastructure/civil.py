"""Fit surveyed road tunnel mouths to NGII polygons and ground; keep paired bores separate."""
from spatial import *
import sys,re
from collections import Counter
sys.path.insert(0,'scripts/seoul/terrain')
from tileread import read_tile
data=read(dest/'inventory.json')
city=seoul()
@lru_cache(24)
def load(i,j):return read_tile('public/seoul-ground/'+str(i)+'_'+str(j)+'.bin')[-1]
def grade(x,z):
    i,j=math.floor(x/1000),math.floor(z/1000);arr=load(i,j)
    u,v=(x-i*1000)/5,(z-j*1000)/5
    a,b=math.floor(u),math.floor(v);u-=a;v-=b
    return (1-u)*((1-v)*arr[b,a]+v*arr[b+1,a])+u*((1-v)*arr[b,a+1]+v*arr[b+1,a+1])
def norm(s):return re.sub(r'\s|제|\(.*?\)','',s)
ngii=list(source('A0110020'))
from scipy.spatial import cKDTree
_H=np.load('data/seoul/ground/work/hdmap_pts.npz');_k=_H['sk']!=1;HDT=cKDTree(np.c_[_H['x'][_k],_H['z'][_k]]);HDH=_H['h'][_k]
portals=[];used=[]
ends=Counter(p[k][2] for _,p,t in data['tunnel'] for k in (0,-1) if t['tunnel']=='yes')
for oid,p,t in data['tunnel']:
    name=norm(t.get('tunnel:name',t.get('name','')))
    if not name.endswith('터널') or t.get('tunnel')!='yes':continue
    if name=='남산2호터널' and oid==1502825271:continue
    path=LineString([v[:2] for v in p])
    if path.length<65:continue
    for end in [0,1]:
        seq=p[::-1] if end else p
        if ends[seq[0][2]]!=1:continue
        start=Point(seq[0][:2])
        if not city.covers(start):continue
        candidates=[(g.distance(start),r,g) for r,g in ngii if norm(r['NAME'])==name]
        if not candidates:continue
        dist,r,g=min(candidates,key=lambda a:a[0])
        if dist>28:continue
        u=np.array(start.coords[0]);target=path.interpolate(path.length-32 if end else 32)
        v=np.array(target.coords[0])-u;v/=np.linalg.norm(v)
        if name=='남산2호터널':
            other=next(item for oid2,item,_ in data['tunnel'] if oid2==1502825271)
            u=(u+np.array(other[0 if end else -1][:2]))/2
        if min((np.linalg.norm(u-c) for c in used),default=1e3)<7.9:continue
        cross=np.array([-v[1],v[0]])
        floor=float(np.median([grade(*(u-s*v)) for s in (10,13,16)]))+.10
        # (terrain-core 2026-12-15, 오케스트레이터) 입구 바닥은 진입로 HD 노면에서: 입구 밖 10·13·16 m 축 위 3 m 안 지상 HD 가운데값 (땅 기준과 3 m 안일 때만)
        hdf=[np.median(HDH[l]) for l in HDT.query_ball_point([u-s*v for s in (10,13,16)],3.0) if l]
        if hdf and abs(float(np.median(hdf))-29.24-floor)<3:floor=float(np.median(hdf))-29.24
        if max(grade(*(u+v*s)) for s in (25,36,42))<floor+6.25:continue
        if abs(grade(*(u-14*v))-floor)>1.85:continue
        twoway=name=='남산2호터널' or t.get('oneway') not in ('yes','-1')
        lanes=max(1,min(4,int(t.get('lanes','2').split(';')[0] or '2')))
        if name=='남산2호터널':lanes=2
        width=max(lanes*3.25+1,min(float(r['WIDT'] or 0),lanes*3.75+2))
        if name=='남산2호터널':width=11.2
        if name.startswith('남산') and name!='남산2호터널':width=9.4
        if max(grade(*(u+cross*s-v*4)) for s in (-width*.46,width*.46))>floor+12:continue
        used.append(u)
        portals.append(dict(id=oid,name=name,x=round(float(u[0]),2),z=round(float(u[1]),2),
            a=round(math.atan2(v[1],v[0]),6),width=round(width,2),lanes=lanes,base=round(floor,3),
            depth=min(100,int(path.length*.44)),entry=not end or twoway,shared=twoway))
walls=[]
for oid,pts,t in data['barrier']:
    line=LineString([v[:2] for v in pts])
    if t.get('area')=='yes' and line.is_ring:
        # Thin mapped polygons have two parallel faces. Follow one long boundary.
        mid=Point(line.coords[0])
        index=int(np.argmax([mid.distance(Point(p)) for p in line.coords]))
        if index<1:continue
        line=LineString(list(line.coords)[:index+1])
    line=line.intersection(city)
    if line.is_empty:continue
    for geom in getattr(line,'geoms',[line]):
        if geom.length<3 or geom.geom_type!='LineString':continue
        for j in range(0,math.ceil(geom.length),60):
            pts=[list(map(lambda a:round(a,2),geom.interpolate(d).coords[0])) for d in np.linspace(j,min(j+60,geom.length),math.ceil(min(60,geom.length-j)/3)+1)]
            if math.dist(pts[0],pts[-1])<.4:continue
            walls.append(dict(id=oid,p=pts,h=min(17,max(1,float(t.get('height',4.5)))),clear=t.get('material','glass')=='glass'))
# The existing Yangjae replica owns the shaft, curbs and lamp positions.
underpass=read('public/replica/yangjae.json')['underpass'][0]
mouths=[]
for i in (0,-1):
    p=underpass['tunnel'][::1 if i==0 else -1]
    x,z,depth,w,y=p[0]
    mouths.append(dict(x=x,z=z,y=y,depth=depth,w=w,clearance=underpass['section']['ceiling'],name=underpass['name'],
                       a=round(math.atan2(p[1][1]-z,p[1][0]-x),6)))
write(dest/'civil.json',dict(portals=portals,walls=walls,under=mouths))
print(len(portals),'mouths',len(set(p['name'] for p in portals)),'tunnels',len(set(w['id'] for w in walls)),'barriers',len(walls),'sections')
print([(p['name'],p['x'],p['z'],p['base']) for p in portals if '남산' in p['name']])
