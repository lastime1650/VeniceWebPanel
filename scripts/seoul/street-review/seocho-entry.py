"""Local geometry QA for the Seocho-daero 23-gil parking entrance, without a browser.
Read the cached plan, source road, building and facility geometry and measured pixel anchors.
"""
import sys, math, gzip, json
from pathlib import Path
sys.path[:0] = ['scripts/seoul/infrastructure','scripts/render']
from spatial import read, local, Polygon, Point, terrain, buildings, objects, near_files, K
from shapely.ops import unary_union
from pyproj import Transformer
import numpy as np
from atomic_write import atomic_write_text
out=Path('refs/street-review/seocho-entry')
out.mkdir(parents=True,exist_ok=True)
folder=Path('refs/roadview/rapid/seocho/ubGJL1lNaNJhCpzjc35_gw')
d=read(folder/'meta.json')
x,z=local(d['lon'],d['lat'])
to5179=Transformer.from_crs(4326,5179,always_xy=True)
theta=math.radians(63.5)
s,c=math.sin(theta),math.cos(theta)
def uv(X,Z):return ((X-x)*s-(Z-z)*c,(X-x)*c+(Z-z)*s)
def world(U,V):return (x+U*s+V*c,z-U*c+V*s)
def pixel(u,v,pan,h,delta):
    X,Z=world(u,v)
    a=math.radians(pan)
    f=430/math.tan(math.radians(40))
    t=f/((X-x)*math.sin(a)-(Z-z)*math.cos(a))
    return [700+t*((X-x)*math.cos(a)+(Z-z)*math.sin(a)),430+t*(2.65-h-delta)]
def pt(a):return [round(float(n),3) for n in a]
raw=gzip.decompress(Path('public/seoul-ground/-11_1.bin').read_bytes())
h=np.frombuffer(raw,'<i2',offset=32).reshape((201,201)).astype(float);h[:,0]=h[:,0].cumsum();h=h.cumsum(axis=1)*.02-24.8
def H(u,v):
    X,Z=world(u,v)
    xx=(X+11000)/5;zz=(Z-1000)/5
    i=int(xx);j=int(zz);uu=xx-i;vv=zz-j
    A,B,C,D=h[j,i],h[j,i+1],h[j+1,i],h[j+1,i+1]
    return A+(B-A)*uu+(C-A)*vv if uu+vv<=1 else D+(C-D)*(1-uu)+(B-D)*(1-vv)

def aerial(u,v):
    X,Z=world(u,v)
    p,q=to5179.transform(127.115+X/K,37.5025-Z/110574)
    return pt([(p-90112)*2-6756*256,5865*256-(q-1192896)*2])
def rect(u,v,r,t):return Polygon([world(a,b) for a,b in [(u,v),(r,v),(r,t),(u,t)]])
def circle(u,v,r):return Point(*world(u,v)).buffer(r)
region = rect(-5,-24,29,16)
shapes = dict(gate1=rect(7.485,-3.60,7.995,-3.08),gate2=rect(9.245,-3.60,9.755,-3.08),
              cabinet=rect(8.70,1.585,9.8,2.775),bins=rect(4.28,1.767,7.91,2.633),
              tree1=circle(7.60,-10.63,.24),tree2=circle(11.56,-10.15,.24),tree3=circle(3.675,2.539,.21),
              hedge1=rect(3.81,-12.41,4.92,-8.65),hedge2=rect(5.36,-8.38,11.61,-6.88),
              electricity=circle(2.79,2.24,.182),pole=circle(2.624,2.765,.075),lamp=circle(2.642,3.54,.084),
              rearLamp=circle(11.52,2.23,.051),
              wallSide=rect(2.727,2.98,2.993,5.72),wallBack=rect(2.86,2.847,11.7,3.113),
              rampLeft=rect(11.86,-6.8,15.8,-6.56),rampRight=rect(11.86,1.19,15.8,1.43),
              roadbed=Polygon([world(u,v) for u,v in [(3.648,-6.78),(2.55,.68),(2.55,1.48),(15.94,1.48),(15.94,-6.78)]]))
other={key:[] for key in ['street','building','sidewalk','facility','tree','canopy']}
for k in near_files(x,z,40):
    hd,classes=terrain(k)
    for i in hd.query(region,predicate='intersects'):
        if classes[i] in [0,2]:other['street' if classes[i]==0 else 'sidewalk'].append(hd.geometries[i])
    for index,kind in [(buildings(k),'building'),(objects(k),'facility')]:
        for i in index.query(region,predicate='intersects'):other[kind].append(index.geometries[i])
    f=Path('public/seoul-trees')/(k+'.json')
    if f.exists():
        pts=np.array(read(f)['t']).reshape(-1,3)
        for X,Z,_ in pts:
            if region.contains(Point(X,Z)):other['tree'].append(Point(X,Z).buffer(.38))
    f=Path('public/seoul-canopy')/read('public/seoul-canopy/index.json')['key']/(k+'.bin')
    if f.exists():
        a=np.frombuffer(gzip.decompress(f.read_bytes()),np.uint8,offset=16).reshape((-1,8))
        for X,Z in a[:,:4].copy().view('<u2').astype(int)+np.array(list(map(int,k.split('_'))))*1000+.5:
            if region.contains(Point(X,Z)):other['canopy'].append(Point(X,Z).buffer(.4))
# NGII B001 geometry only. Query the SHX offsets using a memory map to avoid loading the DBF or full SHP.
import shapefile
from shapely.geometry import shape
from shapely import transform
b001=Path('data/seoul/src/ngii/contin5000/x_N3A_B0010000/N3A_B0010000.shp')
bidx=np.memmap(b001.with_suffix('.shx'),dtype='>i4',mode='r',offset=100).reshape(-1,2)
rawshp=np.memmap(b001,dtype=np.uint8,mode='r')
e0,n0=to5179.transform(d['lon'],d['lat'])
to4326=Transformer.from_crs(5179,4326,always_xy=True)
def toWorld(u,v,*z):
    return local(*to4326.transform(np.asarray(u),np.asarray(v)))
other['ngiiB001']=[]
with shapefile.Reader(str(b001),encoding='cp949',encodingErrors='replace') as b1:
    for start in range(0,len(bidx),50000):
        offsets=bidx[start:start+50000,0].astype(np.int64)*2+12
        view=rawshp[offsets[:,None]+np.arange(32)].copy().view('<f8')
        hit=(view[:,0]<e0+42)&(view[:,2]>e0-42)&(view[:,1]<n0+42)&(view[:,3]>n0-42)
        for j in np.flatnonzero(hit):
            a=transform(shape(b1.shape(start+int(j)).__geo_interface__),
                        lambda coords: np.column_stack(toWorld(coords[:,0],coords[:,1])))
            if a.intersects(region):other['ngiiB001'].append(a.buffer(0))

collisions={};clearance={}
for kind,geos in other.items():
    union=unary_union(geos)
    collisions[kind]={name:round(item.intersection(union).area,5) for name,item in shapes.items()
                      if item.intersection(union).area>1e-6}
    if geos:clearance[kind]=round(min(g.distance(union) for n,g in shapes.items() if n!='roadbed'),3)
selfPairs=[[a,b,round(A.intersection(B).area,4)] for a,A in shapes.items() for b,B in shapes.items()
           if a<b and 'roadbed' not in (a,b) and {a,b}!={'wallBack','wallSide'} and A.intersection(B).area>.0001]
targets=[
    ('gate1',7.74,-3.34,0,0,1133,641),('gate1',7.74,-3.34,0,59.8,517,601),
    ('gate2',9.50,-3.34,0,0,1198,620),('gate2',9.50,-3.34,0,59.8,556,569),
    ('lid',3.92,.51,.016,59.8,800,780),
    ('tree3',3.675,2.539,.16,104.28,659,723),
    ('electricity',2.79,2.24,.16,104.28,700,801)]
samples=[]
for name,u,v,height,pan,px,py in targets:
    flat=pixel(u,v,pan,height,0)
    delta=H(u,v)-H(0,0)
    dem=pixel(u,v,pan,height,delta)
    samples.append(dict(name=name,uv=pt([u,v]),world=pt(world(u,v)),air=pt(aerial(u,v)),pan=pan,observed=[px,py],
                        flat=pt(flat),map=pt(dem),rise=round(delta,3),
                        errFlatPx=round(math.dist(flat,(px,py)),2),errDEMpx=round(math.dist(dem,(px,py)),2)))
report=dict(point=d['id'],date=d['photodate'],center=pt([x,z]),heading=63.5,
            conflicts=collisions,internalConflicts=selfPairs,minSolidGap=clearance,
            inputFeatures={k:len(v) for k,v in other.items()},anchors=samples,
            note='Footprint checks on solids and street-side apron. Ground projection uses 5m terrain, estimated 2.65m eye height. Road-view pixels are manual control points.')
atomic_write_text(out/'geometry.json',json.dumps(report,indent=2))
print(report['conflicts'],selfPairs,clearance)
print([(r['name'],r['errFlatPx'],r['errDEMpx']) for r in samples])
assert not selfPairs and not any(collisions.values())
# Local-only SVG overlay. The photos stay in the source cache and are neither copied nor exported.
def outlines():
    projected=['<image href="../../satellite/rapid/13/6756_5864.png" width="256" height="256"/>',
               '<image href="../../satellite/rapid/13/6757_5864.png" x="256" width="256" height="256"/>']
    for name,shape in shapes.items():
        coords=[aerial(*uv(X,Z)) for X,Z in shape.simplify(.05).exterior.coords]
        points=' '.join(f'{u:.3f},{v:.3f}' for u,v in coords)
        shade='#c1fb68' if name.startswith(('tree','hedge')) else '#5cd8fe' if name=='roadbed' else '#ffd663'
        projected.append(f'<polygon points="{points}" stroke="{shade}" stroke-width=".20" fill="{shade}" fill-opacity=".18"><title>{name}</title></polygon>')
    px,py=aerial(0,0)
    projected.append(f'<circle cx="{px}" cy="{py}" r=".44" fill="#ff6871"/>')
    return ''.join(projected)

def view(pan,image):
    parts=[f'<image href="../../roadview/rapid/seocho/{d["id"]}/pan-{image}.jpg" width="1400" height="860"/>']
    for r in samples:
        if r['pan']!=pan:continue
        (u0,v0),(u1,v1),(u2,v2)=r['observed'],r['flat'],r['map']
        parts.append(f'<path d="M{u0} {v0} L{u2} {v2}" stroke="#ffe299" stroke-width="1.6"/>')
        parts.append(f'<circle cx="{u0}" cy="{v0}" r="9" fill="none" stroke="#6cfbfa" stroke-width="2.6"/>')
        parts.append(f'<circle cx="{u1}" cy="{v1}" r="3.8" fill="#ffc756"/>')
        parts.append(f'<circle cx="{u2}" cy="{v2}" r="6.5" fill="#ee5861" stroke="white" stroke-width="1"/>')
    return '<svg viewBox="0 0 1400 860">'+''.join(parts)+'</svg>'

html=f"""<!doctype html><html lang="ko"><meta charset="utf-8">
<title>서초대로23길 주차장 위치 대조</title>
<style>
body{{font:16px/1.6 'Malgun Gothic',sans-serif;background:#16212a;color:#dfeae9;margin:32px auto;max-width:1190px;padding:0 12px}}
h1,h2{{line-height:1.3}} h2{{margin-top:36px}} .pair{{display:grid;grid-template-columns:1fr 1fr;gap:16px}}
svg,img{{display:block;width:100%;height:auto}} p{{max-width:73ch}}a{{color:#68efe8}}
@media(max-width:760px){{.pair{{display:block}}}}
</style>
<h1>서초대로23길 주차장 위치 대조</h1>
<p>스마트서울맵 항공영상과 네이버 2025-08-07 거리뷰 원본을 로컬 경로에서만 읽는다. 밝은 파랑은 포장, 연두는 식재, 노랑은 시설물 바닥 범위, 붉은 점은 거리뷰 카메라다. <a href="geometry.json">계산 결과</a></p>
<div class="pair"><svg viewBox="229 47 96 86">{outlines()}</svg>
<div><h2>단면과 자료 시점</h2><p>좌측은 0.5m/픽셀인 항공 캐시를 확대했다. 새 차단기와 낮은 시설물은 항공 영상만으로 식별하기 어렵다. 차도·보도는 정밀도로지도, 실측 가로수·현재 건물과 시설물은 각 위치 자료로 검토했다.</p>
<p>아래 사진의 하늘색 테두리는 수동으로 지정한 접점, 노란 점은 평지 가정, 빨간 점은 5m DEM을 반영한 투영이다. 실제 지면과 공용 지형 사이의 차이는 빨간 점의 높이에 나타난다. 렌더링 결과와 사진을 직접 맞춘 잔차는 별도 검수가 필요하다.</p></div></div>
<h2>거리뷰 중앙 · 59.8°</h2>{view(59.8,'060')}
<div class="pair"><div><h2>북향 · 0°</h2>{view(0,'000')}</div>
<div><h2>동향 · 104.28°</h2>{view(104.28,'104')}</div></div>
</html>"""
atomic_write_text(out/'overlay.html',html)

