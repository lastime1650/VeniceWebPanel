"""Place only recorded outdoor objects that clear station footprints, roads and buildings."""
from spatial import *
from collections import Counter,defaultdict
from shapely.ops import nearest_points
from shapely import prepare
city=seoul()
prepare(city)
sizes={'bench':(.57,1.76),'post':(.48,.58),'bin':(.435,.45),'power':(.64,1.24)}
def footprint(x,z,a,length,width):
    p=np.array([x,z]);f=unit(a)*(length/2+.035);u=unit(a+math.pi/2)*(width/2+.035)
    return Polygon([p-f-u,p+f-u,p+f+u,p-f+u])
stations=[]
for o in read(dest/'stations.json')['exits']:
    v=unit(o['a'])*o['length']/2
    stations.append(footprint(o['x']+v[0],o['z']+v[1],o['a'],o['length']+1,(o['w'] or .85)+.6))
access=STRtree(stations)
items=[];placed=defaultdict(list);skipped=Counter()
def put(id,x,z,t):
    kind='power' if t.get('street_cabinet')=='power' else {'bench':'bench','post_box':'post','waste_basket':'bin'}.get(t.get('amenity'))
    if not kind or t.get('indoor')=='yes' or t.get('level','0') not in ('0','0.0'):return
    pt=Point(x,z)
    if not city.covers(pt) or math.hypot(x+7180,z-1990)<160:return
    road,bridge,walk,obstacles=site(x,z,12)
    line=road if not road.is_empty else walk
    a=(tangent(line,pt) or 0)+math.pi/2
    if not line.is_empty:
        nx,nz=nearest_points(pt,line.boundary)[1].coords[0]
        # Frame -s is the front. Seats face the path, cabinets face away from traffic.
        if ((nx-x)*math.cos(a)+(nz-z)*math.sin(a)>0) != (kind!='bench' and not road.is_empty):a+=math.pi
    try:a=math.radians(float(t['direction'])+90)
    except (KeyError,ValueError):pass
    length,width=sizes[kind]
    shape=footprint(x,z,a,length,width)
    if shape.intersects(road) or shape.intersects(bridge) or len(obstacles.query(shape,predicate='intersects')) or len(access.query(shape,predicate='intersects')):
        skipped[kind]+=1;return
    i,j=math.floor(x/4),math.floor(z/4)
    if any(shape.intersects(other) for b in range(i-1,i+2) for c in range(j-1,j+2) for other in placed[b,c]):
        skipped[kind]+=1;return
    placed[i,j].append(shape)
    items.append(dict(id=id,x=x,z=z,a=round(a,5),kind=kind,length=length,width=width,back=kind=='bench' and t.get('backrest')!='no'))
for row in sorted(read(dest/'inventory.json')['stuff'],key=lambda t:(t[1]//1000,t[2]//1000)):
    put(*row)
write(dest/'furniture.json',dict(fixtures=items))
print(Counter(o['kind'] for o in items),'filtered',skipped)
print([o for o in items if o['id'] in (12033008389,3053006112,13872630970) or o['kind']=='power'])
