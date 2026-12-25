"""Control points and uncertainty from rectilinear panorama bearings.
Run from repository root. Observations in x display pixels, not screen GPS."""
import runpy
from pathlib import Path
src=Path(__file__).parent
m=runpy.run_path(str(src/'approach-boundaries.py'))
globals().update({k:v for k,v in m.items() if not k.startswith('_')})
ref=Path('refs/residence')
focal=860*.5/math.tan(math.radians(40))
def ray(i,h,x,w=650,tx=gate):
 c=C[i];s=next(s for s in c['shots'] if s['file']=='pan-%03d.jpg'%h)
 assert s['tilt']==0 and s['fov']==80
 hd=math.radians(s['pan'])+math.atan((x/w-.5)*1400/focal)
 o=tx(pnt(i));f=tx(np.array(pnt(i))+[math.sin(hd),-math.cos(hd)])-o
 return o,f
def cross(rays,tx):
 A=[];B=[]
 for item in rays:
  o,f=ray(*item,tx=tx);w=np.array([-f[1],f[0]]);w=w/np.linalg.norm(w);A.append(w);B.append(o@w)
 return np.linalg.lstsq(A,B,rcond=None)[0],np.asarray(A),np.asarray(B)
def assess(rays,tx,model):
 sol,A,B=cross(rays,tx);miss=[]
 for i,h,x,w in rays:
  o,f=ray(i,h,w*.5,w,tx=tx);delta=np.array(model)-o
  fore=delta@f
  assert fore>0
  pix=w*.5+w/1400*focal*(delta@[-f[1],f[0]])/fore
  miss.append(round(float((pix-x)/w*1400),1))
 return dict(measurements=rays,intersection=sol.round(3).tolist(),crossTrack=(A@sol-B).round(3).tolist(),
   model=model,offset=round(math.dist(model,sol),3),residualPxAt1400=miss,
   confidence='multi-station' if len(rays)>2 else 'two bearings only, algebraic residual zero by definition')
def complete(o):return [list(t)if len(t)==4 else list(t)+[650]for t in o]
records={
 'onePerlaArm':(16,[(100,60,383),(103,60,434),(16,239,232),(102,239,282)],[19.29,18.66]),
 'onePerlaNE':(16,[(100,60,284),(103,60,254),(101,60,158),(16,284,485),(102,239,478)],[26.95,7.09]),
 'onePerlaNW':(16,[(103,239,545),(101,239,431),(16,239,401),(102,239,383)],[-.37,8.28]),
 'onePerlaHead':(16,[(100,60,350),(103,60,376),(16,239,294),(102,239,311)],[19.16,16.32]),
 'foreonNE':(24,[(24,194,60,620),(108,0,440,620)],[-3.67,4.55]),
 'foreonWBridge':(24,[(24,239,248,620),(108,284,220,620)],[-30.70,-16.03]),
 'laGrandeWestShade':(1,[(117,329,278,680),(117,0,89,680),(2,60,476,680),(2,104,267,680)],[-55.96,-3.977]),
 'laGrandeEastShade':(1,[(117,60,489,680),(117,104,278,680),(1,284,483,680),(1,329,277,680)],[-26.022,-6.835]),
 'laGrandeNWSignal':(1,[(117,329,220,595),(2,104,277,595)],[-53.75,-1.89]),
 'laGrandeSESignal':(1,[(117,149,343,595),(1,284,282,595)],[-28.57,11.85]),
 'laGrandeSWSignal':(1,[(117,239,335,595),(2,104,526,595)],[-50.78,14.4])
}
result={}
for key,(n,rays,model) in records.items():
 tx,iv,_=frames[n];row=assess(complete(rays),tx,model)
 row['xy']=np.round(iv(model),3).tolist();row['site']=n;result[key]=row
 print(key,row['intersection'],row['offset'],row['residualPxAt1400'])
# The camera platform height is not recorded. The numbers below are
# checks of plausible extents only. No runtime projection of the photos.
def floorPoint(i,h,x,y,w,tx,rh=2.35):
 c=C[i];s=next(s for s in c['shots']if s['file']=='pan-%03d.jpg'%h)
 hd=math.radians(s['pan'])
 off=(x-w*.5)/w*1400/focal
 delta=np.array([math.sin(hd)+off*math.cos(hd),-math.cos(hd)+off*math.sin(hd)])
 hit=np.array(pnt(i))+delta*rh*w*focal/1400/(y-w*430/1400)
 return tx(hit)
floor=[]
for n,v in [(45,(.671777,-.740754)),(48,(.064993,-.997886)),(113,(.04661,-.9989)),(114,(.04661,-.9989)),(119,(.039968,-.999201))]:
 frames[n]=[*basis(pnt(n),v,(-v[1],v[0])),()]
for name,n,i,h,x,y,w in [
 ('daechi-mirror-left',45,45,0,123,244,560),('daechi-mirror-right',45,45,0,158,242,560),
 ('daechi-yellow-crossing',45,45,0,339,264,560),('daechi-stop',45,45,0,369,237,560),
 ('deungchon-hump',48,48,149,260,226,470),('wangsan-north-near',113,113,0,193,233,470),
 ('wangsan-north-far',113,113,0,214,193,470),('wangsan-south-near',114,114,194,172,185,470),
 ('wangsan-south-far',114,114,194,198,172,470),('cheonjang-near',119,119,0,247,172,470),
 ('cheonjang-back',119,112,194,273,165,426),
 ('perla-east-near',16,16,239,252,261,490),('perla-east-far',16,16,239,252,221,490),
 ('perla-west-far',16,100,60,150,136,290),('perla-west-far',16,103,239,148,146,290),
 ('laGrande-west',1,2,104,323,217,595),('laGrande-hump',1,2,284,320,233,595),
 ('foreon-north-near',24,24,194,310,317,620),('foreon-north-far',24,108,0,310,248,620),
 ('foreon-south-near',24,108,194,310,303,620),('foreon-south-far',24,108,194,310,224,620),
 ('foreon-gate',24,108,284,310,228,620)]:
  pts=[np.round(floorPoint(i,h,x,y,w,frames[n][0],rh),2).tolist()for rh in [2.1,2.35,2.6]]
  floor.append(dict(name=name,observation=[i,h,x,y,w],range=pts))
write(ref/'approach-controls.json',dict(focalPxAt1400=focal,bearings=result,assumedHeights=[2.1,2.35,2.6],floor=floor))
