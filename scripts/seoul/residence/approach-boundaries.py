import math,json,sys,os,hashlib
from pathlib import Path
sys.path[:0]=['scripts/seoul/infrastructure','scripts/seoul/street-review']
from spatial import *
from bld_tiles import items
import shapely as sh, numpy as np
C={n:d for j in Path('refs/roadview/residence').glob('*/meta.json')for d in [read(j)]for n in d['points']}
from shapely.affinity import affine_transform
U=(.917,-.399);V=(.399,.917);X=(-11152.068,1369.263)
def basis(origin,U,V):
 o=np.array(origin);M=np.array([U,V])
 def linear(p):
  if hasattr(p,'geom_type'):return affine_transform(p,[*U,*V,*(-M@o)])
  return ((np.array(p)-o)@M.T)
 def inv(p):return np.array(p)@np.linalg.inv(M.T)+o
 return linear,inv
gate,world=basis(X,U,V)
def pnt(n):
 a=C[n]
 return local(a['lon'],a['lat'])
t1,x1=basis(pnt(1),(.872,.489),(-.489,.872))
t6,x6=basis(pnt(6),(.301,-.954),(.954,.301))
frames={1:[t1,x1,(-405,-57,100,180)],16:[gate,world,(-61,-6,95,43)],6:[t6,x6,(-58,-28,68,27)]}
t24,x24=basis(pnt(24),(.30235743,-.95319462),(.95319462,.30235743))
frames[24]=[t24,x24,(-71,-43,71,24)]
for n in [23,42]:frames[n]=[*basis(pnt(n),(1,0),(0,1)),(-54,-54,54,54)]
if 86 in C:frames[86]=[*basis(pnt(86),(.773957,-.633238),(.633238,.773957)),(-50,-60,50,36)]
if all(i in C for i in (120,121,122)):frames[120]=[t1,x1,(58,-51,296,46)]
imun=read('refs/residence/reconcile-imun.json')
cleared=read('refs/residence/approach-clear.json')['removed']
if 26 in C:frames[26]=[*basis(pnt(26),(.987627,-.156824),(.156824,.987627)),(-128,-34,147,42)]
if 145 in C:frames[145]=[*basis(pnt(145),(1,0),(0,1)),(-73,-25,45,58)]
if 146 in C:frames[146]=[*basis(pnt(146),(.02,1),(-1,.02)),(-40,-72,86,41)]
if 149 in C:frames[149]=[*basis(pnt(149),(-.375,.927),(-.927,-.375)),(-78,-30,75,50)]
if 150 in C:frames[150]=[*basis(pnt(150),(.51581821,-.85669807),(.85669807,.51581821)),(-52,-52,80,33)]
if 152 in C:frames[152]=[*basis(pnt(152),(.65907085,-.75208085),(.75208085,.65907085)),(-49,-36,46,36)]
RB=read('refs/residence/reconcile-buildings.json')['tiles']
EC=read('refs/residence/expansion-corrections.json')
ER=read('refs/street-review/bld-estates.json')
RET=read('refs/street-review/bld-retired.json')
def bld(n):
 tx,iv,bb=frames[n];mask=box(*bb); keys=set(near_files(*pnt(n),430))
 for k in keys:
  d=RB.get(k,{})
  skip=set(d.get('hide',[]))|{v['index']for v in EC['removed']+ER['removed']+RET['removed'] if v['key']==k}
  if n==120 or 145<=n<=149:skip.update(v['index']for v in imun['removed']if v['key']==k)
  skip.update(v['index']for v in cleared if v['key']==k)
  geos=buildings(k)
  for j in geos.query(Polygon(iv(np.array(mask.buffer(100).envelope.exterior.coords)))):
   if j in skip:continue
   p=tx(geos.geometries[j]).buffer(0)
   if mask.intersects(p):yield (f'{k}#{j}',p)
  for row in d.get('add',[]):
   p=tx(Polygon(np.array(row[3]).reshape(-1,2))).buffer(0)
   if mask.intersects(p):yield (f'{k}+{row[0]}',p)
 for v in EC['buildings']+ER['buildings']:
  if v['key'] in keys:
   p=tx(Polygon(np.array(v['pts']).reshape(-1,2))).buffer(0)
   if mask.intersects(p):yield (f"{v['key']}+{v['dong']}",p)
 for row in read('refs/residence/reconcile-deck.json')['buildings']:
  if row['key'] in keys:yield (row['site'],tx(Polygon(np.array(row['pts']).reshape(-1,2))))
 if n==42:yield ('park',tx(Polygon(read('refs/residence/reconcile-structures.json')['onbit']['outlineInferred'])))
 if n==120 or 145<=n<=149:
  for row in imun['buildings']:
   yield (str(row['site'])+str(row['dong']),tx(Polygon(np.array(row['pts']).reshape(-1,2))))
def garden(n):
 tx,iv,bb=frames[n];mask=box(*bb)
 root=Path('public/seoul-estate-garden')
 trees=[];walks=[]
 for k in near_files(*pnt(n),440):
  a,b=map(int,k.split('_')); file=root/read(root/'index.json')['key']/(k+'.bin')
  if not file.exists():continue
  data=file.read_bytes()
  if data[0]==31:data=gzip.decompress(data)
  _,_,_,ed,pl,tr=struct.unpack_from('<IiiIII',data)
  base=32+8*ed
  ps=np.frombuffer(data,dtype='<u2',count=pl*4,offset=base).reshape(-1,4)
  tree=tx(ps[:,:2]*.1+[a*1000,b*1000])
  trees.extend(tree[(tree[:,0]>bb[0])&(tree[:,1]>bb[1])&(tree[:,0]<bb[2])&(tree[:,1]<bb[3])])
  ts=np.frombuffer(data,dtype='<u2',count=tr*6,offset=base+8*pl).reshape(-1,2)
  mesh=tx(ts*.1+[a*1000,b*1000]).reshape(-1,3,2)
  if n==24 and k=='2_-3' and Path('refs/residence/garden-bridge-path.json').exists():
   edit=read('refs/residence/garden-bridge-path.json')
   def points(which):return tx(np.asarray(edit[which]).reshape(-1,2)).reshape(-1,3,2)
   center=iv(mesh.mean(axis=1))
   retain=~((center[:,0]>2200)&(center[:,0]<2400)&(center[:,1]> -2400)&(center[:,1]< -2200))
   assert int((~retain).sum())==len(points('before'))
   mesh=np.concatenate([mesh[retain],points('after')])
  use=mesh[(mesh[:,0,0]>bb[0])&(mesh[:,0,1]>bb[1])&(mesh[:,0,0]<bb[2])&(mesh[:,0,1]<bb[3])]
  walks.extend(sh.polygons(use))
 return np.asarray(trees).reshape(-1,2),unary_union(walks)
# n -> U, north kerb, lane median, south kerb. Control stations in metres.
# Projected tangents are normalized by the exact inverse of the survey basis.
profiles={
 16:[[-46,12.52,15.88,23.1],[-42,12.20,15.55,22.73],[-23,10.65,14,21],[-3,9.12,12.5,19.54],[8,8.60,12,19.05],[19.25,8.03,11.45,18.28],[27,7.49,10.91,17.89],[42,6.68,10.1,17.18],[55,6.14,9.55,16.62],[63,5.98,9.29,16.36],[73.85,6.15,9.54,16.33]],
 1:[[-306.5,88.3,96.1,100.74],[-300,85.38,92.24,96.44],[-292.1,81.3,88.41,92.54],[-282.36,76.55,83.92,88.04],[-276,73.44,80.87,84.99],[-260,66.4,73.68,77.72],[-249,61.25,67.1,72.68],[-239.21,57.32,60.96,68.15],[-220,49.03,52.95,60.18],[-205,42.67,46.55,53.72],[-194,37.95,41.81,49.28],[-184,33.55,37.35,44.83],[-174,29.46,33.45,40.76],[-167.7,27.86,31.75,39.08],[-133.5,17.46,21.22,28.54],[-104.2,9.67,13.32,20.46],[-85,5.01,8.62,15.73],[-68.5,1.56,5.22,12.44],[-56,-.07,3.72,10.86],[-50,-.74,3.21,10.38],[-37,-1.84,4.04,10.63],[-25,-2.08,4.46,11.02],[-4,-2.05,4.56,11.24],[16,-2,4.61,11.28],[35,-1.94,4.65,11.31],[49,-1.82,4.61,11.08],[57,-1.87,4.58,11.17],[61,-2,4.52,11.12],[64,-2.18,4.42,11.1],[68,-2.49,4.08,10.65],[72,-2.8,3.91,10.56]],
 24:[[-58,-7.44,-1.58,5.07],[-45,-7.94,-1.95,4.76],[-33.94,-8.37,-2.16,4.49],[-32.6,-8.73,-2.21,4.46],[-31.62,-9.59,-2.24,4.7],[-31.16,-10.6,-2.25,4.88],[-30.52,-10.65,-2.26,5.04],[-23.84,-10.74,-2.35,4.87],[-22.81,-9.55,-2.38,4.5],[-21.82,-9.10,-2.42,4.17],[-20.92,-9,-2.44,4.15],[-3.74,-9.94,-2.82,3.73],[9,-9.53,-2.99,3.43],[29.78,-8.86,-3.09,2.91],[64.66,-8.95,-3.23,2.08],[72,-9.24,-3.36,1.88]],
 6:[[-49,-6.65,0,7.9],[-33,-6.96,.03,7.91],[-13.97,-7.33,.07,7.95],[-12.61,-7.67,.07,7.95],[-11.49,-8.38,.07,7.95],[.34,-8.34,.07,7.95],[2.55,-7.23,.07,7.95],[33,-7.5,0,7.59],[51,-7.65,0,7.51],[65,-7.76,0,7.46]]
}
def maebongProfile():
 # Actual street location of point 93, not the requested camera pin.
 # Stop before the uphill side junction. Further south the other lane
 # merges with an old HD fork and its centre is not the border mean.
 v=np.asarray([.884,-.47]);v/=np.linalg.norm(v)
 tx,iv=basis((0,0),v,(-v[1],v[0]))
 road=tx(unary_union([shape(p)for k,p,_ in read('refs/residence/approach-district-layers.json')['93']['hd']if k=='road']))
 profile=[]
 for s in range(-23,30):
  g=road.intersection(LineString([(s,-22),(s,18)]))
  a=min([p.bounds for p in sh.get_parts(g)if p.length>4],key=lambda e:abs(e[1]+e[3]))
  profile.append([s,round(a[1],3),round((a[1]+a[3])/2,3),round(a[3],3)])
 return profile
if 93 in C:profiles[93]=maebongProfile()
def segment(n,a,b,i,shift=0):
 p=np.array(profiles[n]);us=[a]+[x for x in p[:,0] if a<x<b]+[b]
 return [(u,np.interp(u,p[:,0],p[:,i])+shift) for u in us]
def band(n,a,b,i,L,R):
 return Polygon(segment(n,a,b,i,L)+segment(n,a,b,i,R)[::-1])
profiles[120]=[
 [66,-2.25,4.35,10.84],[72,-3.65,2.41,10.48],[80,-5.84,-.14,9.51],
 [85.7,-6.66,-1.83,8.63],[92.1,-8.46,-3.64,6.67],[102,-11.27,-5.92,4.01],
 [113.4,-13.16,-8.5,1.81],[116.4,-13.94,-9.1,1.08],[123.4,-15.74,-10.5,-.86],
 [133,-17.31,-11.7,-3.72],[145,-19.45,-12.86,-4.47],[154.2,-20.93,-14,-5.02],
 [172,-22.91,-15.21,-6.05],[190.1,-24.84,-16.31,-6.37],[204.4,-25.87,-16.76,-6.75],
 [228,-26.52,-17.23,-6.78],[252.2,-26.88,-17.51,-6.21],[263.3,-26.83,-16.6,-5.73],
 [272.7,-25.72,-15.83,-5.08],[282,-24.44,-13.92,-3.19],[290,-22.99,-12.32,-1.69]]
def eastStreet():
 # The September 2026 survey shows two open one-way roads with a fenced,
 # uncommissioned centre. Retain the gap and the original HD junction.
 n=120
 north=segment(n,71.94,290,1)
 south=segment(n,71.94,290,3)
 divider=Polygon(segment(n,200.4,293,2,-3.27)+[(293,-8.74)]+segment(n,200.4,290,2,3.42)[::-1])
 through=Polygon(north+south[::-1]).difference(divider)
 # Southern fork to Imun-ro 34-gil and the garage opening opposite
 # the western corner of the commercial podium. End at observed apron.
 entrance=Polygon([(137.36,-17.02),(139.64,-18.68),(140.63,-20.13),(140.24,-22.65),(136.57,-35.23),(143.38,-36.65),(146.91,-24.64),(147.73,-23.07),(149.21,-21.42),(152.22,-20.03),(155.58,-18.21)])
 branch=Polygon([(108.02,.45),(114.38,4.91),(122.22,10.38),(128.32,20.91),(132.36,31.15),(141.06,28.97),(138.18,19.28),(134.89,12.52),(128,1.01),(128.11,-2.16),(129.79,-4.09)])
 road=unary_union([through,entrance,branch])
 upper=Polygon(segment(n,83.51,290,1)+segment(n,83.51,290,1,-4.24)[::-1])
 lower=Polygon(segment(n,90.21,290,3)+segment(n,90.21,290,3,4.7)[::-1])
 fork=Polygon([(125.78,-.91),(134.22,1.1),(139.44,9.77),(142.84,16.1),(145.52,26.15),(145.8,29.04),(139.42,30.28)])
 # Keep HD road priority where the old street already occupies old blocks.
 region=box(65,-48,297,45);pieces=[]
 for k in near_files(*x1((168,-8)),300):
  tree,cl=terrain(k)
  for j in tree.query(Polygon(x1(np.array(region.exterior.coords)))):
   if cl[j]==0:pieces.append(t1(tree.geometries[j]))
 # Only restore the new public pavement over the retired HD driveway.
 # The next service access and vehicular entrances stay open.
 replace=Polygon(segment(n,94.1,111.27,3)+segment(n,94.1,111.27,3,4.46)[::-1])
 outer=unary_union([upper,lower,fork]).difference(unary_union(pieces)).union(replace)
 return road,outer
def cheonjangParkWalk():
 # 118 & 119. The older HD roadway is still aligned at the west park edge.
 # Join OSM 1456053201 and 1582801232 to the measured road, clear the lane,
 # and retain the stock supports and cropped garden paths.
 ref=read('refs/residence/approach-district-layers.json')
 parts=[]
 for n,osm,outline in [
   (118,'w1456053201',[(-57.30,-1.4),(45.58,-1.5),(45.58,10.79),(20.03,6.98),(17.97,6.68),(-17.25,5.28),(-46.45,4.11),(-49.54,5.28),(-52.47,7.69),(-53.1,9.37),(-53.1,13.92),(-57.30,13.92)]),
   (119,'w1582801232',[(-29.85,-1.8),(23.62,-1.8),(23.62,12.44),(17.65,12.39),(17.74,9.23),(17.55,7.88),(17.05,6.24),(16.17,5.72),(14.91,5.56),(11.20,5.72),(-29.85,9.18)])]:
  row=ref[str(n)];a,b=row['x'],row['z']
  assert any(id==osm for id,_,_ in row['osm'])
  axis,inv=basis((a,b),(.039968,-.999201),(.999201,.039968))
  road=unary_union([shape(g)for k,g,_ in row['hd']if k=='road'])
  region=axis(affine_transform(road,[1,0,0,1,a,b]))
  mask=Polygon(outline).difference(region.buffer(-.035,join_style=2))
  for part in sh.get_parts(mask):
   if part.area<1:continue
   parts.append(Polygon(t1(inv(np.asarray(part.exterior.coords)))))
 return unary_union(parts)
def imunNorth():
 # Camera 145, June. The west crosswalk is on the driveway south of
 # Imun-ro 42-gil. w1480713054 is the path crossing that public road.
 road=Polygon([(-57.8,.45),(-42,.35),(-22.3,.07),(-9.81,.16),(4.47,.18),(8.92,.28),(12.07,.36),(13.86,1.26),(14.11,3.38),
  (13.24,10.66),(12.96,31.4),(11.18,38.14),(6.55,41.13),(6.1,39.53),(5.47,29.31),(5.05,18.24),
  (4.78,13.42),(4.29,9.02),(3.89,7.35),(2.41,5.76),(.59,4.65),(-1.09,4.43),(-2.75,4.81),(-4.11,5.52),(-5,6.72),
  (-5.54,8.53),(-5.64,10.87),(-5.74,23.57),(-15.93,23.5),(-16.02,10.48),(-16.18,8.03),(-16.69,6.69),(-17.58,5.91),(-19.43,5.08),
  (-21.23,4.64),(-31.73,4.44),(-38.54,4.3),(-48.43,3.84),(-57.12,2.85)])
 path=Polygon([(-57.74,1.02),(-26.74,2.46),(-20.72,2.22),(-5,2.13),(9.31,1.41),(9.6,39.02),(4.94,41.07),(3.43,38.78),
  (2.69,25.87),(1.84,18.3),(-1.51,17.28),(-1.71,10.6),(-7.18,10.57),(-9.14,14.98),(-12.21,14.5),(-14.94,10.26),(-16.22,10.46),(-18.56,10.53),
  (-23.93,10.21),(-42.68,9.58),(-56.15,8.83)])
 return road,path
def imunCourt():
 # Same alignment as the survey of the vertical fence (d=3.53).
 # The hardstanding ends by the service courtyard. The east end of
 # photograph 148 is under construction with no identified through lane.
 strip=Polygon([(-19.61,4.68),(-17.52,1.56),(-14.3,-.12),(-11.04,-2.86),(-8.48,-3.61),
  (-2.15,-3.44),(9.71,-3.17),(28.41,-2.92),(46.27,-2.63),(53.81,-3.11),(56.04,-2.93),(56.34,.19),
  (55.63,1.54),(53.73,1.78),(49.06,1.82),(-7.25,1.82),(-9.56,2.19),(-11.21,2.78),
  (-13.48,3.89),(-17.31,7.24),(-19.41,7.94)])
 outer=Polygon([(-19.24,6.78),(-17.68,3.96),(-13.28,-.62),(-8.54,-5.21),(2.25,-5.21),(12.8,-4.76),
  (29.13,-4.08),(45.22,-3.38),(49.55,-2.54),(51.81,.76),(54.18,.83),(56.69,.48),(56.07,3.61),
  (52.61,3.71),(-7.82,3.71),(-9.94,4.11),(-12.6,5.21),(-18.51,10.45)])
 # 147 and 148 were surveyed relative to r15073106. Its south edge
 # runs at d=2.2 in frame 147. Keep the new retaining wall outside.
 tx=frames[146][0];_,iv=basis(pnt(147),(.998,.058),(-.058,.998))
 turn=Polygon(tx(iv([(-27.04,-7.58),(-22.61,-7.46),(-21.97,-4.16),(-19.84,-3.82),
  (-16.5,-3.32),(-8,-3.49),(-1.64,-3.66),(2.22,-3.43),(6.78,-3.28),(10.86,-2.55),
  (15.43,-2.42),(21.43,-2.43),(25.52,-2.02),(26.41,-.16),(26.32,1.93),(23.01,2.01),(-23.18,1.97),
  (-25,1.58),(-26.73,.49),(-27,-1.43)])))
 return strip.union(turn),outer
profiles[149]=[
 [-60.65,-.28,4.11,8.49],[-55,-1.8,2.74,7.04],[-51.9,-2.13,2.29,6.54],[-46,-2.12,1.87,5.97],
 [-35,-1.94,1.63,5.16],[-19,-1.68,1.52,4.98],[-6,-1.48,1.46,4.57],[0,-1.38,1.39,4.37],
 [8,-1.25,1.29,4.10],[14,-1.16,1.4,4.22],[24,-.99,1.76,4.66],[36,-.80,2.24,5.45],
 [40,-.74,2.51,5.76],[44,-1.32,2.66,5.89],[52,-.9,2.69,6.13],[60.87,-.74,2.73,6.16]]
def imunSouth():
 # Join the KCC frontage at the exact end of the preceding fork.
 # The east footway follows w1582801227. At s=5.6 the OSM service road
 # runs through a surviving shop which is visible in both 239° and 284°.
 westTip,eastTip,footTip=frames[149][0](x1(np.array([[132.36,31.15],[141.06,28.97],[145.8,29.04]])))
 r=Polygon([eastTip]+segment(149,-55,60.87,1)+segment(149,-55,60.87,3)[::-1]+[westTip])
 east=Polygon([footTip,(-53.02,-5.21),(39.71,-3.74),(41.68,-4.27),(44.66,-5.66),(47.26,-7.91),
              (48.62,-5.89),(44.21,-2.1),(42.29,.06),(38,1.17),(-40,.07),(-56,1.44),eastTip])
 west=Polygon([westTip,(-55,5.77),(-35.24,4.81),(-9,3.81),(36,4.8),(46.77,4.67),(48,8.66),(20.91,8.28),
  (16.84,8.5),(13.1,9.95),(10.52,10.08),(7.57,9.37),(-29.43,9.78),(-35.71,6.67),(-37.7,6.82),
  (-39.03,9.62),(-42.41,9.7),(-45.61,10.55),(-48.32,11.77),(-59.17,11.89)])
 return r,east.union(west)
def junction(n):
 if n==150:
  # Woosung block 12. Both sides of the parking court between the
  # remaining original tower and F004 1679462. The corner faces 150.
  inner=[(-23.92,-36.1),(-14.14,-23.77),(-8.47,-16.73),(-4.24,-10.74),(-3.74,-8.42),
    (-2.91,-6.78),(-1.54,-4.33),(-.05,-2.19),(2.65,.57),(5.37,2.84),(7.14,3.91),(9.61,4.43),
    (16.03,4.51),(31.39,4.78),(54.26,5.33),(62.18,5.52)]
  outer=[(62.18,18.79),(58.92,18.31),(8.91,17.63),(6.76,16.28),(2.93,13.66),(1.37,11.97),
         (-1.33,8.96),(-5.44,3.85),(-17.49,-10.97),(-30.11,-26.5)]
  R=Polygon(inner+outer)
  W=Polygon(inner+[(61.97,3.49),(54.6,3.16),(27.72,2.25),(10.52,2.27),(8.26,2.13),(5.72,.89),
    (2.41,-2.14),(.73,-3.89),(-1.04,-6.93),(-2.76,-10.28),(-4.82,-14.68),(-12.74,-24.86),(-22.23,-37.32)])
  return R,W
 if n==152:
  # Sindonga River Park. F004 1288513 and 1288514 enclose a single
  # open-air car park. A right-angle approach stops at the existing HD.
  R=Polygon([(-34.04,-10.36),(0.23,-9.28),(15.01,-8.79),(15.12,-5.01),(15.39,-4.22),
             (16.1,-4.41),(16.38,-6.94),(16.54,-8.83),(16.8,-10.82),(22.3,-10.86),
             (22.81,-8.18),(23.79,-6.39),(23.45,4.3),(22.72,20.38),(14.74,20.32),(15.12,7.29),
             (14.61,7.2),(-15.79,6.37),(-34.4,5.78)])
  return R,Polygon()
 if n==145:return imunNorth()
 if n==146:return imunCourt()
 if n==149:return imunSouth()
 if n==120:return eastStreet()
 if n==26:
  # The old HD kerb follows a row of pre-redevelopment houses remaining
  # in the cadastral layer. Join it to the new parking strip and footway.
  # Roadside railing surveyed at +7.47, path w1456459309 at +9.17.
  road=Polygon([(-111.2,3.64),(-108.23,2.28),(-19.89,1.71),(11.34,1.78),(88,2.71),(124.3,3.02),(134.96,4.13),(135.09,5.1),(130.3,7.01),(-104.33,7.01),(-109.76,5.7)])
  walk=Polygon([(-114.84,4.26),(-109,4.82),(26,5.14),(126.6,5.18),(134.96,5.18),(134.98,10.78),(-97.53,10.78),(-97.53,17.74),(-114.68,17.75)])
  return road,walk
 if n==86:
  # 86, Jeongneung-ro 52-gil. The two measured kerbs do not
  # align with the old OSM centre line around the bus stop. Follow the
  # observed turn before meeting w416461519, and connect w380308682
  # to the HD street at the opening between both old HD sidewalks.
  street=Polygon([(-28,-1.47),(-19.1,-2.62),(-16.84,-3.73),(-14.2,-4.13),(-12.16,-3.25),(-6.8,-2.72),(-3.7,-2.27),(.6,-2.1),(9.05,-2.04),(11.9,-1.42),(14.8,-.08),(17.46,1.98),(20.76,5.04),(24.22,6.22),(26.98,7.76),(29.33,8.91),(29.22,13.41),(26.41,13.01),(21.08,11.29),(18.15,9.06),(14.51,5.97),(12.04,4.03),(9.46,3.24),(6.04,2.97),(.1,2.95),(-5,3.11),(-7.2,3.59),(-10.04,5.07),(-15,4.31),(-20.88,2.61),(-24.5,2.56),(-28,3.34)])
  link=Polygon([(-19.47,-2),(-16.34,-4.91),(-15.89,-6.37),(-16.47,-9.71),(-16.98,-18.6),(-19.21,-34.2),(-20.02,-36.04),(-22.39,-38.21),(-22.61,-40.26),(-12.6,-41.22),(-12.8,-38.41),(-13.8,-35.27),(-13.11,-25.04),(-12.05,-18.94),(-12.49,-10.25),(-12.95,-6.3),(-13.1,-4.17),(-12.46,-3.02),(-10.73,-2.18)])
  walk=Polygon([(-16.1,-6.4),(-12.3,-7.01),(-8.75,-7.34),(-6.08,-5.50),(-3.71,-5.08),(8.45,-4.65),(22.33,-3.31),(23.16,-2.69),(25.33,1.6),(21.73,6.08),(19.58,10.01),(15.88,8.89),(12.62,7.21),(6.5,7.18),(-1.2,7.63),(-7.61,7.39),(-10.52,6.12),(-15.61,4.26),(-15.9,-5.96)])
  return street.union(link),walk
 if n==16:
  # Left through opening, westbound 1 + eastbound 2. The third zebra crosses the apron.
  road=Polygon(segment(n,-46,1,1)+[(2,8.85),(2.7,8.4),(3.28,7.35),(3.38,4.6),(7.9,4.28),(8.75,3.8),(9.25,3.1),(9.25,2),(17.3,2),(17.3,3.1),(17.65,3.7),(18.42,4.13),(22.1,4.26),(22.28,5.56),(22.85,6.31),(24,7.14),(25.47,7.46)]+
               segment(n,26,69,1)+[(70.8,5.6),(71.6,4.94),(71.85,4.03),(71.87,2.4),(74,2.4),(74.6,16.32)]+
               segment(n,-46,73,3)[::-1])
  outer=Polygon(segment(n,-46,-3,1,-3.27)+[(-1.7,5.30),(-.5,4.22),(0,3.28),(0,2),(22.6,2),(22.68,2.95),(23.4,3.69),(24.6,4.1)]+segment(n,26,68,1,-3.20)+[(69,2.18),(69.65,1.5),(72,1.55),(73.15,1.8),(74.4,16.33),(73.02,18.72)]+segment(n,-40,68,3,3.12)[::-1]+[(-40.34,24.15),(-42,23),(-46,23)])
  return road,outer
 if n==1:
  # through axis w1455917361. Secondary gate access w1455917384.
  # At the west end the 2026 highway connects Cheonjangsan-ro.
  # The old road plus the w1524795943 service opening remain continuous.
  road=Polygon(segment(n,-306.5,-192,1)+[(-190.6,36.14),(-190.15,35.41),(-190.34,34.41),(-195.57,21.84),(-188.23,18.82),(-183.11,31.24),(-182,32.05),(-180.95,32.17)]+
   # The north and south ramps are aligned to the surveyed gate roofs
   # and barrier feet, not projected through the residential plaza.
   segment(n,-180,-49.25,1)+[(-47.2,-1.77),(-45.93,-2.78),(-45.52,-4.35),(-45.51,-8.35),(-46.39,-10.7),(-50.82,-13.28),(-51.78,-15.66),(-51.78,-20.75),(-45.68,-21.64),(-33.42,-22.91),(-28.46,-23.41),(-28.51,-17.23),(-29.87,-14.76),(-33.8,-11.86),(-35,-9.86),(-35.01,-5.64),(-34.42,-4.15),(-33.77,-3.08),(-32.18,-2.47)]+
   segment(n,-30,72,1)+segment(n,-27,72,3)[::-1]+[(-28.74,11.29),(-29.69,12.53),(-29.94,14.02),(-29.6,20),(-29.46,22.26),(-34.8,22.83),(-34.8,25.16),(-43.45,26),(-43.45,23.23),(-49.5,23.23),(-49.57,19.7),(-49.21,15.72),(-49.57,13.45),(-50.71,11.97),(-52.41,10.98)]+segment(n,-178,-54,3)[::-1]+[(-180.3,44.9),(-181.61,46.53),(-181.71,49.77),(-188.24,52.89),(-189.73,49.99),(-191.1,48.98),(-192.68,48.91)]+segment(n,-306.5,-194.7,3)[::-1])
  outer=unary_union([Polygon(segment(n,-302,66,1,-6.47)+segment(n,-298,66,3,5.85)[::-1]),LineString([(-191.92,20.13),(-185.4,36.1)]).buffer(7.25,cap_style=2),
    Polygon([(-55.51,-20.44),(-51.78,-20.75),(-28.46,-23.41),(-24.3,-23.83),(-24.1,-17.4),(-27.37,-13.27),(-28,-5.24),(-25.09,17.23),(-26.86,22.14),(-34.79,22.83),(-43.23,23.22),(-53.1,23.47),(-55.36,16.75),(-50.87,-8),(-55.3,-15.78)])])
  # Gate 3. Frontage from OSM 1524795945 and the 109/000 + 060 views.
  # Extend to the back of the surveyed 1.8 m lintel, not across the plaza.
  G3=Polygon([(-195.48,22.06),(-196.696,19.094),(-189.598,15.474),(-188.13,19.06)])
  lip=Polygon([(-198.08,24.13),(-197.671,19.603),(-187.821,14.578),(-184.38,21.13)])
  # Two measured stair landings at Imundong Church. s is distance
  # along the east facade, d positive towards the street.
  _,front=basis((-4941.15,-10771.15),(.9795,.2014),(.2014,-.9795))
  steps=[Polygon(t1(front(np.asarray(box(a,1.54,b,3.18).exterior.coords))))for a,b in [(5.2,10),(14.65,17)]]
  return unary_union([road,G3]),unary_union([outer,lip,cheonjangParkWalk(),*steps])
 if n==6:
  # 1_-3 #1197. The 4.4m wall encloses the pavement. Join the door sill
  # behind its barrier at original face stations 28.40..34.68.
  road=Polygon([(-5.84,-7.12),(-5.72,-8.44),(-3.38,-9.89),(-2.61,-11.4),(-2.64,-15.72),(3.61,-15.79),(3.67,-11.46),(4.54,-9.72),(5.65,-8.33),(6.10,-7.12),(6.1,-6.52),(-5.84,-6.52)])
  outer=Polygon([(-48,-8.68),(-45.2,-10.9),(-37.43,-11.34),(-12,-11.68),(-7,-12.43),(-4.2,-14.82),(5.3,-14.65),(7.55,-12.7),(13,-12.56),(36.0,-12.3),(42,-11.09),(44,-10.68),(49,-10.72),(56,-10.42),(61,-9.19)]+segment(n,-48,61,1,.06)[::-1])
  return road,outer
 if n==24:
  # Foreon Gate 8. West facade d=-26 measured in refs/residence/gate8-fit.json.
  road=Polygon([(-30.72,-9.61),(-29.38,-10.68),(-28.39,-11.62),(-27.68,-12.88),(-27.25,-15.11),(-26.7,-26),(-16.8,-26),(-16.16,-20.21),(-15.06,-15.13),(-14.1,-13.05),(-12.89,-11.21),(-10.58,-9.51),(-8.59,-8.74),(-9.2,-7.86),(-30.83,-7.86)])
  west=Polygon(segment(n,-56,65,1,.11)+[(65,-14.73),(-3,-15.21),(-5.62,-19.14),(-6.54,-26),(-29.47,-26),(-31.57,-23.4),(-34,-19.1),(-39,-15.72),(-56,-14)])
  east=Polygon(segment(n,-56,64,3,-.1)+[(64,9.32),(9.8,11.81),(-3,14.61),(-35.3,14.97),(-40,11.58),(-56,11.42)])
  return road,unary_union([west,east])
 if n==42:
  # Clearance from cross-checked NGII #848 fitness centre and parking awning.
  # Its western junction is estimated from the street images and the service way.
  spine=LineString([(-31.4,18.74),(-26.8,18.3),(-22.9,17.65),(-21.65,17.2),(-20.4,16.1),(-19.5,14.5),(-18.65,10.35),(-17.55,6.22),(-16.75,4.94),(-15.63,3.92),(-13.8,3.06),(-10.2,2.25),(-4.5,1.15),(4.5,-.56),(10.6,-1.74),(12.32,-2.64),(13.92,-4.1),(15.11,-6.38),(16.55,-9.53)])
  road=unary_union([spine.buffer(1.70,cap_style=2,quad_segs=4),LineString([(-26.8,18.3),(9.7,12.5)]).buffer(2.17,cap_style=2)])
  outer=Polygon([(-22.75,14.03),(-22.5,7.28),(-20.87,3.27),(-18.2,1.01),(-14.35,-1.32),(-9.85,-2.21),(7.73,-5.57),(10.47,-6.78),(12.15,-9.42),(13.42,-11.06),(16.55,-9.53),(13.5,-2.16),(-15.06,3.8),(-20.4,15.7)])
  return road,outer
 if n==23:
  # p23 is at the edge of existing HD walk. Widen the existing T, preserve garden path.
  outer=unary_union([LineString([(-9.83,11.7),(-2.9,4.3),(1.4,-1.9),(0.3,-5.41)]).buffer(2.26,cap_style=2),LineString([(-1.34,.57),(13.8,10.34)]).buffer(2.15,cap_style=2)])
  return Polygon(),outer
def geometry(n,g):
 iv=frames[n][1]
 result=[]
 for p in sh.get_parts(g):
  if p.geom_type!='Polygon' or p.area<.1:continue
  def ring(r):return np.round(iv(np.array(r.coords)[:-1]),3).ravel().tolist()
  result.append([ring(r)for r in [p.exterior,*p.interiors]])
 return result
def finalize():
 data={}
 for n in frames:
  tx,iv,bb=frames[n]
  R,O=junction(n)
  assert R.is_valid and O.is_valid
  T,W=garden(n);B=list(bld(n))
  envelope=unary_union([g for k,g in B if g.intersects(O.buffer(.25))])
  walk=O.difference(R).difference(envelope.buffer(.13,join_style=2)).difference(W)
  assert all(not g.intersects(R) for k,g in B)
  data[n]={'carr':geometry(n,R),'walk':geometry(n,walk)}
  print(n,'area',round(R.area,1),round(walk.area,1),'tree',int(sh.contains_xy(R.union(walk),*T.T).sum()))
  for g in data[n]['carr']+data[n]['walk']:
   assert Polygon(np.array(g[0]).reshape(-1,2),[np.array(r).reshape(-1,2)for r in g[1:]]).is_valid
 write('refs/residence/approach-rings.json',data)
 out='// Generated by scripts/seoul/residence/approach-boundaries.py. Seoul local metres.\n'
 out+='export const approachShapes: Record<number,{carr:number[][][];walk:number[][][]}> = {\n'
 for n,p in data.items():out+='  %d: %s,\n'%(n,json.dumps(p,separators=(',',':')))
 out+='};\n\nexport const approachProfiles: Record<number,number[][]> = {\n'
 for n,p in profiles.items():out+='  %d: %s,\n'%(n,json.dumps(p,separators=(',',':')))
 out+='};\n'
 Path('src/character/world/seoul/estateApproachData.ts').write_text(out,'utf8')
if __name__=='__main__':finalize()
