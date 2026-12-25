"""Reconstruct the reviewed approaches in metres. No imagery is rendered or distributed."""
import json,sys,math
sys.path[:0]=['data/seoul/tier4-work/lib','scripts/seoul/infrastructure']
from pathlib import Path
from shapely.affinity import affine_transform
from spatial import Point,LineString,read,K,site,buildings,near_files,unary_union,box
dst=Path('refs/district-detail')
out=Path('src/character/world/seoul/guideApproaches.json')
med=read(out.with_name('guideMedians.json'))
signs={t['id']:t for t in read('public/road-signs/seoul-guide.json')['signs']}
photos={a['id']:a['name'] for a in read('refs/traffic/work/guide-list.json')}
# ID, approach from installation and directions, map tangent clockwise from
# north, cross-road sample on the selected carriageway (+left), panel span.
# These are seeds, never a pole coordinate or a relocation distance.
surveyed=[
 ('WR(서울특별시 양천구)-[목동중앙서로]-상-1','목동중앙서로 동향',81,10,4.9381171875),
 ('WR(서울특별시 영등포구)-[영중로]-상-21','영중로 영등포로터리 방면',184,-37,7.028084960937501),
 ('WR(서울특별시 영등포구)-[양산로]-상-3','양산로 구청역 방면',100,9,6.657435546874999),
 ('WR(서울특별시 영등포구)-[영등포로]-하-47','영등포로로 진입하는 도신로',30,19,2.7835),
 ('WR(서울특별시 관악구)-[신원로]-하-2','신원로 문성로 방면',170,-5,2.6),
 ('WR(서울특별시 영등포구)-[여의대방로29길]-상-4','여의대방로 보라매역 방면',0,-23,4.792435546875),
 ('WR(서울특별시 종로구)-[세검정로9길]-하-2','세검정로9길 남동향',154,10,4.2531484375),
 ('UR(서울특별시)-66[내부순환도로]-상-57','내부순환로 홍은 방면',299,10,3.3888437500000004),
 ('WR(서울특별시 중구)-[수표로]-하-2','수표로 퇴계로 방면',174,-9,5.635210937500001),
 ('UR(서울특별시 중구)-[을지로]-상-4','을지로 동향',86,-19,5.1581259765625),
 ('WR(서울특별시 중구)-[마른내로]-하-28','마른내로 삼일대로 방면',276,-14,3.8861289062500006),
 ('WR(서울특별시 중구)-[충무로]-하-2','충무로 충무로역 방면',174,-11,5.3413808593750005),
 ('NR-6[종로]-상-397','종로 흥인지문 방면',86,14,6.1470546875),
 ('WR(서울특별시 서초구)-[도구로]-상-4','도구로 효령로 방면',156,11,3.214830078125),
 ('WR(서울특별시 도봉구)-[도봉로110길]-상-2','도봉로110길 서향',257,-7,6.2356630859375),
 ('WR(서울특별시 강북구)-[오패산로]-상-11','오패산로 북향',350,-11,7.064701171875),
 ('WR(서울특별시 동대문구)-[약령시로]-상-2','약령시로 청량리역 방면',86,14,7.9037587890625),
 ('WR(서울특별시 강남구)-[논현로61길]-상-1','논현로 역삼역 방면',338,-19,6.736092773437499),
 ('NR-3[동일로]-하-91','동일로 노원역 방면',167,-8,4.0505),
 ('WR(서울특별시 강남구)-[광평로9길]-하-5','광평로9길 북향',349,-22,5.610013671875),
 ('WR(서울특별시 동대문구)-[약령시로]-하-12','약령시로 안암오거리 방면',266,-14,7.9037587890625),
]

def parcel(x,z,yaw,k):
    angle=math.radians(yaw)
    u,v=math.sin(angle),-math.cos(angle)
    def local(g):
        return affine_transform(g,[v,-u,-u,-v,z*u-x*v,x*u+z*v])
    def world(a,b):
        return (x+v*a-u*b,z-u*a-v*b)
    car,j,walk,obstacles=site(x,z,91)
    border=box(x-91,z-91,x+91,z+91)
    shape=[]
    for key in near_files(x,z,276):
        tree=buildings(key)
        for ind in tree.query(border):
            shape.append(tree.geometries[ind].buffer(0).intersection(border))
    raw=[local(LineString([(p/100,q/100) for p,q in zip(s[::2],s[1::2])])) for s in med.get(k,[])]
    return world,u,v,local(car),local(j),local(walk),local(unary_union(shape)),raw,obstacles

def divider(lines,origin,back):
    hit=None
    for i,line in enumerate(lines):
        for (a,b),(c,d) in zip(line.coords,list(line.coords)[1:]):
            if d==b or abs(d-b)<.86*math.hypot(a-c,b-d):continue
            t=(back-b)/(d-b)
            value=a+t*(c-a)-origin
            if 0<=t<=1 and value>0 and (not hit or value<hit[0]):hit=(value,i)
    return hit

def options(row):
    k,approach,yaw,seed,width=row
    a=signs[k]
    x,z=(a['lon']-127.115)*K,(37.5025-a['lat'])*110574
    world,u,v,road,junction,walk,walls,medians,objects=parcel(x,z,yaw,k)
    one='세검정로9길' in k
    ramp='내부순환도로' in k
    paved=road.union(junction)
    marks=[]
    for tile in near_files(x,z,90):
        source=Path('public/seoul-hdroads/fac/'+tile+'.json')
        if not source.exists():continue
        for t in read(source)['items']:
            if t['t'] in ('C1','C6','B1'):
                marks.append(((t['x']-x)*v-(t['z']-z)*u,-(t['x']-x)*u-(t['z']-z)*v))
    for step in range(49):
        for back in ([0] if step==0 else [step*.5,-step*.5]):
            cross=road.intersection(LineString([(-73,back),(73,back)]))
            for segment in getattr(cross,'geoms',[cross]):
                if segment.is_empty:continue
                lo,_,hi,_=segment.bounds
                rw=hi-lo
                if not lo<seed<hi or (not ramp and rw>34) or rw<(3.4 if one else 6):continue
                if '수표로' in k and rw>16:continue # lateral opening is a side street
                for setback in (.9,1.16,1.42,.68,1.75,2.05):
                    pole=lo-setback
                    pt=Point(pole,back)
                    wall=pt.distance(walls)
                    if pt.distance(paved)<.48 or wall<.57:continue
                    onwalk=walk.contains(pt.buffer(.385))
                    if not onwalk and not one:continue
                    px,pz=world(pole,back)
                    p=Point(px,pz)
                    if len(objects) and p.distance(objects.geometries[objects.nearest(p)])<.5:continue
                    off=setback+rw*(1 if one else .5)
                    hit=divider(medians,pole,back)
                    limit=hit[0] if hit and hit[0]<=off+5 else off
                    arm=min(width+min(2.25,max(.85,.19*off))+.09,max(width/2+.09,limit-.36))
                    # Keep the board clear of signal heads, poles and the driver's sightline.
                    if any(-2<lat-pole<arm+2.6 and -3<bk-back<10.5 for lat,bk in marks):continue
                    toe=arm-width-.09
                    if limit-arm<.35:continue
                    deep=.33 if toe<.26 else .16
                    face=box(pole+toe,back+deep-.06,pole+toe+width,back+deep+.06)
                    shaft=box(pole-max(0,-toe-.18*width+.13),back-.11,pole+arm,back+.11)
                    if face.distance(walls)<.135 or shaft.distance(walls)<.135:continue
                    front=divider(medians,pole,back+deep)
                    if front and front[0]-(toe+width)<.12:continue
                    yield dict(id=k,photo=photos[k],approach=approach,px=px,pz=pz,fx=u,fz=v,x=x,z=z,
                          width=width,car=rw,off=off,arm=arm,toe=toe,end=arm-.09,limit=limit,
                          walk=onwalk,setback=setback,back=back,wall=wall,board=face.distance(walls),
                          movement=math.hypot(pole,back))
                    return

review={}
for row in surveyed:
    a=next(options(row),None)
    print(row[1], 'unresolved' if not a else 'shift %.1f back %+.1f road %.2f toe %.2f wall %.2f'%(a['movement'],a['back'],a['car'],a['toe'],a['board']))
    if a:review[row[0]]=a
if len(review)==len(surveyed):
    selected={k:[a[t] for t in ['x','z','px','pz','fx','fz','off','car','width']] for k,a in review.items()}
    encoded=json.dumps(selected,separators=(',',':'),ensure_ascii=False)+'\n'
    if '--write' in sys.argv:
        out.write_bytes(encoded.encode('utf8'))
    elif out.exists():assert out.read_bytes()==encoded.encode('utf8')
    if '--write' in sys.argv:(dst/'approaches.json').write_text(json.dumps(review,ensure_ascii=False,indent=2),encoding='utf8')
else:raise ValueError('Review failed')
