"""Sangdo-ro podium. Only use the commercial ring, not the construction
footprint, which also includes the towers and the northern service court."""
from residence_sources import *
from spatial import terrain,near_files
doc=load(root/'approach-lowrise.json')['97']
def poly(row):return sh.Polygon(np.array(row['pts']).reshape(-1,2)).buffer(0)
tower=sh.union_all([poly(r) for r in doc['changes']])
row=doc['osm'][-1]
osm=poly(row)
old=poly(doc['ngii'][1])
def hd(k):
    shapes=[]
    for key in near_files(-15404,-313,130):
        tree,cls=terrain(key)
        for i in tree.query(sh.box(-15493,-380,-15332,-260)):
            if cls[i]==k:shapes.append(tree.geometries[i])
    return sh.union_all(shapes)
road=hd(0);walk=hd(2)

assert row['id']=='w1432706395'
assert doc['ngii'][1]['id']=='B0010000000SHS8PA'
origin=np.array(row['pts'][10:12])
along=np.array(row['pts'][12:14])-origin
length=np.linalg.norm(along)
along=along/length
normal=np.array([-along[1],along[0]])
def local(p):return (p-origin)@np.array([along,normal]).T
def at(u,d):return origin+u*along+d*normal
gate=local(np.array(doc['ngii'][1]['pts']).reshape(-1,2)[14:18])
a,b=gate[1,0],gate[2,0]
cut=sh.Polygon([at(a,1),at(a,gate[1,1]),at(b,gate[2,1]),at(b,1)])
shape=sh.set_precision(osm.difference(tower.buffer(.025,join_style=2)).difference(cut),.001)
assert shape.geom_type=='Polygon' and shape.is_valid
for k in (road,walk,tower):assert not shape.intersects(k)
assert shape.area>1200 and shape.distance(road)>3.2
# 710x436 neutral pitch view. The portal is independently identifiable in
# the NGII ring. Retain its width when comparing the three visible bands.
c=doc['cameras'][0]; u0,v0=local(np.array([c['x'],c['z']]))
f=218/math.tan(math.radians(40))
def station(i):
    b=(i-355)/f
    return u0+v0*(b*along[0]-along[1])/(normal[1]-b*normal[0])
measured=[station(i)for i in [7,88,150,185,224,266,302,346,390,427,461,551,590,631,674]]
residual=np.array(measured[10:12])-[a,b]
assert max(abs(residual))<.18
faceHeight=(241-63)*v0/f
# First band ends at y=185. The upper edge includes a roof upstand.
lower=(241-185)*v0/f
upstand=faceHeight-lower-10.5
assert 4.5<lower<5.8 and .5<upstand<1.5
title=next(t for t in doc['titles'] if t['dongNm']=='근린생활시설')
assert title['heit']==10.5 and title['grndFlrCnt']==2
out=dict(ref=97,photo=c['date'],commercial=row['id'],portal=gate.tolist(),gateRayError=residual.tolist(),
         ringArea=osm.area,area=shape.area,overlapBefore=osm.intersection(tower).area,roadClearance=shape.distance(road),
         retailStoreys=2,registryHeight=10.5,streetPhotoHeight=faceHeight,columns=measured,
         inferred=['5.25 m street-level exposure below the two-storey datum and 0.99 m parapet','recess beyond visible portal','back walls, parapet and interior'])
save(root/'jangseung-fit.json',out)
# Keep road frontage ending at the left edge of the surveyed portal.
points=np.array(sh.orient_polygons(shape,exterior_cw=True).exterior.coords)[:-1]
i=np.argmin(np.linalg.norm(points-origin,axis=1))
points=np.roll(points,-i,axis=0)
assert abs(local(points[1])[0]-a)<.01
body='// Derived in jangseung-fit.py from w1432706395 and B0010000000SHS8PA. World metres.\n'
body+='export const podiumRing:number[]='+json.dumps(points.reshape(-1).tolist(),separators=(',',':'))+';\n'
body+='export const retailGap=['+str(round(float(a),3))+','+str(round(float(b),3))+'] as const;\n'
target=Path('src/character/world/seoul/jangseungRing.ts')
if '--write' in sys.argv: atomic_write_text(str(target),body)
else:assert target.read_text('utf8')==body
print(body,round(faceHeight,3),shape.area,residual,shape.distance(road))
