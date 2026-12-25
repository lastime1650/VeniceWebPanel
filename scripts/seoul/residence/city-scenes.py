"""Select clear, above-ground views of the changed envelopes. Local model only."""
import json
from math import cos, sin, radians, floor, hypot, exp
from pathlib import Path
from functools import lru_cache
from shapely.geometry import Polygon, LineString, Point

root = Path("refs/residence")
scene = root/"city"/"scenes.json"
cases = [["bulgwang","은평구","불광동 디앤제이하우징",-16303.755,-11995.78,0,35.8],
    ["boramae","영등포구","보라매 SK VIEW 105동",-17529.23,-33.461,93.8,20.35],
    ["dream","성북구","꿈의숲 아이파크 701동",-5772.252,-12973.864,94.2,35.12],
    ["nowon","노원구","포레나 노원 106동",-4601.476,-17907.831,92.8,37.6],
    ["sinbanpo","서초구","신반포르엘 103동",-8928.433,-1573.112,117.8,65.7],
    ["hongje","서대문구","홍제역 해링턴플레이스 118동",-14616.546,-9686.543,63.6,20.9],
    ["dmc","은평구","DMC센트럴자이 204동",-18628.001,-8702.265,68.2,34.95],
    ["banpo","서초구","반포르엘 103동",-9872.873,-535.804,70.7,103.95],
    ["godeok","강동구","고덕아르테온 304동",4820.808,-5698.726,48.2,74.95],
    ["gwangjin","광진구","e편한세상 광진 그랜드파크 105동",-3024.185,-4604.968,76.8,100.8]]

@lru_cache(4)
def tile(i,j):
    f=root/"profile-cache"/"62a227afa84b"/f"{i}_{j}.json"
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else None

cases.extend([["doksan","금천구","독산역 롯데캐슬 103동",-19730.76,4347.45,119.7,99.45],
    ["forest","강남구","개포 래미안 포레스트 115동",-5422.67,2699.32,118.2,102.85],
    ["gaebong","구로구","개봉역 센트레빌레우스 105동",-23026.83,720.62,112,98.8],
    ["mapo","마포구","마포그랑자이 108동",-14979.11,-5856.78,60.2,48.15]])
rows=[]
for name,gu,site,x,z,old,new in cases:
    obstacles=[]
    top=max(old,new)
    radius=top*.93+22
    eye=top*1.10+9
    target=Point(x,z)
    match=0
    for i in range(floor((x-radius-108)/1000),floor((x+radius+108)/1000)+1):
        for j in range(floor((z-radius-108)/1000),floor((z+radius+108)/1000)+1):
            p=tile(i,j)
            if not p: continue
            ox,oz=p["origin"]
            for index,kind,yr,fl,h,d,n,mh,u,v,b in p["rows"]:
                r=hypot(u-x,v-z)
                if r>radius+100 or len(b)<6: continue
                outer=Polygon([(ox+a/20,oz+c/20) for a,c in zip(b[::2],b[1::2])])
                if r<7 and old==h:
                    match+=1
                    assert target.distance(outer)<5
                    continue
                if h>3: obstacles.append((outer,h))
    assert match==bool(old)
    def score(theta):
        c,s=cos(theta),sin(theta)
        loss=0
        for side in (-9,0,9):
            q=Point(x-s*side,z+c*side)
            ray=LineString([q,(q.x+radius*c,q.y+radius*s)])
            for poly,h in obstacles:
                if not poly.intersects(ray):continue
                t=q.distance(poly.intersection(ray))/radius
                deficit=h+3-eye*t
                loss+=max(0,deficit)*(.6 if side else 1.4)+exp(min(0,deficit)/5)
        return loss
    angle=min((radians(a) for a in range(4,360,10) if min(abs(a%90),90-a%90)>=10),key=score)
    a,b=round(x+radius*cos(angle),3),round(z+radius*sin(angle),3)
    pose=["roof-"+name,a,"g"+str(round(eye,2)),b,x,"g"+str(round(top*.48,2)),z]
    rows.append(dict(name=name,gu=gu,site=site,x=x,z=z,poses=[pose]))
    print(name,round(score(angle),1))
rows.append(dict(name="gaepo101",gu="강남구",site="개포 래미안 포레스트 101·102동",x=-5457,z=2443,
    poses=[["roof-gaepo101",-5387,"g108",2476,-5457,"g20",2443],
           ["top-gaepo101",-5458,"g128",2443,-5457,"g0",2443]]))
rows.append(dict(name="central",gu="서초구",site="신반포센트럴자이 101~107동",x=-10004,z=-514,
    poses=[["roof-central",-9796,"g213",-376,-10004,"g38",-514],
           ["inner-central",-9875,"g91",-504,-9960.65,"g43",-445.39]]))
rows.append(dict(name="signature",gu="송파구",site="송파시그니처롯데캐슬 115~117동",x=2994,z=739,
    poses=[["roof-signature",3110,"g104",602,2994,"g24",739],
           ["court-signature",3043,"g80",684,2997,"g22",742]]))
# Independent from the new automatic rank of entrances after the tile changes.
for row in json.loads(Path("backup/residence-city-20261214-0313/doors-views.json").read_text(encoding="utf-8")):
    if row['id'] in ('door01','door03','door08','door29','door32'):
        poses=[["local-"+p[0],*p[1:]] for p in row["poses"]]
        rows.append(dict(name="local-"+row["id"],site=row["name"],gu=row["gu"],x=row["x"],z=row["z"],poses=poses))
rows.extend([
    dict(name="adel",gu="영등포구",site="e편한세상 영등포 아델포레",x=-18360,z=900,
         poses=[["roof-adel",-18137,"g195",971,-18360,"g24",900],["inner-adel",-18215,"g92",858,-18275,"g22",784]]),
    dict(name="eastpole",gu="광진구",site="롯데캐슬 이스트폴·어울채",x=-2312,z=-3618,
         poses=[["roof-eastpole",-2013,"g221",-3447,-2312,"g48",-3618],["south-eastpole",-2356,"g107",-3362,-2313,"g38",-3529]]),
    dict(name="gildong",gu="강동구",site="길동생활 A·B",x=2238,z=-4123,
         poses=[["roof-gildong",2335,"g86",-4110,2238,"g31",-4123]]),
    dict(name="hangdong",gu="구로구",site="항동 제일풍경채 포레스트",x=-26410,z=2970,
         poses=[["roof-hangdong",-26277,"g142",3010,-26410,"g27",2970]]),
    dict(name="smart",gu="중랑구",site="망우로 스마트트라움",x=-3191,z=-10139,
         poses=[["roof-smart",-3140,"g77",-10193,-3191,"g26",-10139]]),
])
# The camera comes from the archived local panorama headers. The rendering
# script takes its eye height from the BEFORE model, then freezes it.
archive=json.loads(Path('refs/roadview/residence/captures.json').read_bytes())
for n,gu,site,pans in [(51,'구로구','고척동 동아한신 울타리 안쪽',['239','284']),
                      (53,'노원구','상계주공 314동 반복 식재 구간',['239'])]:
    m=next(v for v in archive.values() if n in v['points'])
    x=(m['lon']-127.115)*111320*cos(radians(37.5025))
    z=(37.5025-m['lat'])*110574
    poses=[]
    for pan in pans:
        q=next(w for w in m['shots'] if w['file']=='pan-'+pan+'.jpg')
        a=radians(q['pan'])
        assert q['fov']==80 and q['tilt']==0
        poses.append([f'rv-grove{n}-{pan}',x,'g2.65',z,x+30*sin(a),None,z-30*cos(a)])
    rows.append(dict(name='grove'+str(n),gu=gu,site=site,x=x,z=z,poses=poses,reference=m['id']))
rows.extend([
    dict(name="pentas",gu="서초구",site="래미안 원펜타스",x=-10724,z=-155,
        poses=[["roof-pentas",-10587,"g205",-4,-10724,"g45",-155]]),
    dict(name="leaders",gu="서초구",site="래미안 리더스원",x=-7570,z=1454,
        poses=[["roof-leaders",-7772,"g203",1574,-7570,"g34",1454]]),
    dict(name="heritage",gu="강동구",site="강동 헤리티지 자이",x=3078,z=-4105,
        poses=[["roof-heritage",3291,"g202",-4243,3078,"g31",-4105]]),
    dict(name="dhgaepo",gu="강남구",site="디에이치 자이 개포",x=-3504,z=1240,
        poses=[["roof-dhgaepo",-3682,"g190",1361,-3504,"g32",1240]]),
    dict(name="daeche",gu="강남구",site="대치르엘",x=-4456,z=130,
        poses=[["roof-daeche",-4542,"g157",284,-4456,"g26",130]])])
scene.write_text(json.dumps(rows,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
