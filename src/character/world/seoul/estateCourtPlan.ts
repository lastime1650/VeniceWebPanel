// Street-level corrections are bounded by the observed frontages. Elevations
// are relative to the project DTM. These are not surveyed engineering grades.
import { parkingCourtTerrain } from './estateApproachCourt';
import { cornerBlock, cornerLevel } from './estateCornersPlan';
import { miseongWall } from './miseongPlan';
import { retailBlock, retailWalk } from './jangseungPlan';
import { ricenzBlock, ricenzLevel } from './ricenzPlan';
import { nearBailey, baileyWalk, baileyConflict } from './estateFrontagePlan';
import { lagGateRoofs } from './resolvedEstatesGatesData';
export type PointXZ=readonly [number, number];
const ca=.917/Math.hypot(.917,.399),sa=.399/Math.hypot(.917,.399);
const X=-11152.068,Z=1369.263;
export function gatePoint(u:number,d:number):PointXZ{return [X+ca*u+sa*d,Z-sa*u+ca*d];}
export function atGate(x:number,z:number):PointXZ{return [(x-X)*ca-(z-Z)*sa,(x-X)*sa+(z-Z)*ca];}
export const gateBearing=Math.atan2(sa,ca);
export function courtTerrain(x:number,z:number,y:number) {
  if(x < -11268 || x > -11052 || z<1306 || z>1463)return parkingCourtTerrain(x,z,y);
  const [u,d]=atGate(x,z);
  // The former site grade cuts across the rebuilt Bangbae-ro 31-gil. The
  // perpendicular distances of the six rigs range from d=10 to 17 m.
  const w=d+.072*u;
  const t=Math.min(1,(u+112)/59,(86-u)/35,(w+17)/12,(62-w)/36);
  if(t<=0)return y;
  const grade=-24.27-.008*(u-17)+.006*(d-3) + .00047*Math.max(0,5-u)**2;
  return y+(grade-y)*t*t*(3-2*t);
}

// HD edge of Arisu-ro west of the 5 km tile boundary, continuing the
// red strip and paving from the neighbouring survey. x,z in metres.
const edge:PointXZ[]=[
  [4901.4,-6617.34],[4905.22,-6617.58],[4906.08,-6617.78],[4907.06,-6618.24],
  [4912.9,-6618.58],[4914.48,-6618.44],[4915.8,-6618.62],[4917.26,-6619.06],
  [4922.2,-6619.76],[4927.6,-6620.82],[4930.02,-6621.36],[4935.36,-6622.7],
  [4939.22,-6623.78],[4942.56,-6624.8],[4944.44,-6625.48],[4948.14,-6626.98],
  [4951.36,-6628.4],[4956.78,-6630.96],[4959.02,-6632.06],[4961.64,-6633.54],
  [4962.9,-6634.32],[4964.14,-6635.16],[4966.14,-6636.66],[4981.48,-6648.72],
  [5000,-6663.42],
];
export const walkStrip=edge.map(([x,z],i)=>{
  const a=edge[Math.max(i-1,0)],b=edge[Math.min(i+1,edge.length-1)];
  const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const k=Math.min(1,(5000-x)/12);
  // Approach the seam along x=5000 exactly. The next HD ring has a
  // diagonal end cut, so a constant normal offset would leave a triangle.
  const px=x+(b[1]-a[1])/length*5.5*k;
  const pz=z-((b[0]-a[0])/length*5.5*k+6.34*(1-k));
  return {left:[x,z] as PointXZ,right:[px,pz] as PointXZ};
});
const outside=walkStrip.map(l=>l.left), inside=walkStrip.map(l=>l.right);
const walkRing=Float32Array.from([...outside,...inside.slice().reverse(),outside[0]].flat());
export function onbitWalk(x0:number,z0:number,walk:Float32Array[][]) {
  if(x0>5011 || x0+211<4898 || z0 > -6605 || z0+211< -6678)return;
  walk.push([walkRing]);
}
// The wall follows the *back* of the sidewalk visible in views 12, 43 and
// 44. The former landuse polygon runs through the private landscaping.
const corners:PointXZ[]=[
  [4901.25,-6624.47],[4914.6,-6625.5],[4926.9,-6627.18],[4938.3,-6630.45],
  [4948.7,-6634.43],[4957.6,-6638.82],[4966.72,-6645.43],[4985.15,-6659.44],
  [4999.43,-6670.68],[5024.82,-6691.08],[5043.7,-6706.28],[5045.47,-6707.58],
  [5047.38,-6710.04],[5049.62,-6714.14],[5051.66,-6720.45],[5052.12,-6723.18],
  [5052.12,-6726.66],[5043.31,-6754.25],[5040.82,-6760.71],
];
// 12, 43 and 44 show a continuous flush kerb here. The construction-time
// C3-7 cushions from the HD layer would cover the finished red cycle path.
// Only omit their measured line along this specific apartment frontage.
export function oldOnbitCushion(x:number,z:number){
  if(x<4913||x>5046.12||z< -6700||z> -6617.75)return false;
  for(let i=1;i<corners.length;i++){
    const [a,b]=corners[i-1],[u,v]=corners[i],dx=u-a,dz=v-b;
    const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz)));
    const gap=Math.hypot(a+t*dx-x,b+t*dz-z);
    if(gap>=4.5&&gap<=8.3)return true;
  }
  return false;
}
export const screens:PointXZ[]=[corners[0]];
for(let j=1;j<corners.length;j++){
  const [ax,az]=corners[j-1],[bx,bz]=corners[j];
  const count=Math.max(1,Math.round(Math.hypot(bx-ax,bz-az)/2.0));
  for(let i=1;i<=count;i++)screens.push([ax+(bx-ax)*i/count,az+(bz-az)*i/count]);
}
const gateSupports=[
  [-5.96,.02,-3.75,.38],[8.74,9.37,-4.05,.12],[16.87,17.38,-4.05,.12],
  [22.53,27.79,-3.76,.29],[9.18,9.46,-17.45,-3.4],[16.97,17.26,-17.45,-3.4],
  [12.81,13.72,-2.92,1.78],[22.8,27.68,-.1,2.78],
  [-5.89,-5.38,-4.1,3.39],[27.42,28.14,-3.97,3.61],
];
const inPerla=(x:number,z:number)=>x> -11188&&x< -11104&&z>1318&&z<1389;
const inOnbit=(x:number,z:number)=>x>4882&&x<5067&&z> -6776&&z< -6605;
const quad=(u:number,v:number,d:number,e:number)=>[gatePoint(u,d),gatePoint(v,d),gatePoint(v,e),gatePoint(u,e)];
const gateBlocks=gateSupports.map(([u,v,d,e])=>({name:'원페를라 문주',pts:quad(u,v,d,e).flat()}));
const barrier=screens.slice(1).map(([x,z],i)=>{
  const [a,b]=screens[i],dx=x-a,dz=z-b,len=Math.hypot(dx,dz);
  const ux=dx/len,uz=dz/len,nx=uz*.177,nz=-ux*.177;
  return {a,b,ux,uz,len,name:'온빛채 방음벽',
    pts:[a+nx,b+nz,x+nx,z+nz,x-nx,z-nz,a-nx,b-nz]};
});
// 24 and 108, fixed reference axis from the east sidewalk survey. The
// independent second camera puts the gate front at d=-26.0 m (±0.5 m).
const fu=.30235743,fv=.95319462;
export const foreonBearing=Math.atan2(fv,fu);
export function foreonPt(s:number,d:number):PointXZ{
  return [2242.10275+fu*s+fv*d,-2263.41661-fv*s+fu*d];
}
export function foreonSD(x:number,z:number):PointXZ{
  return [(x-2242.10275)*fu-(z+2263.41661)*fv,(x-2242.10275)*fv+(z+2263.41661)*fu];
}
// 35. The garage opening lies between the two retained towers. Axis from
// the two corners of face 20 of the southern footprint.
const mx=-6723.04,mz=-8249.20;
export const metroBearing=Math.atan2(7.50,.35);
const mc=Math.cos(metroBearing),ms=Math.sin(metroBearing);
export function metroPt(s:number,d:number):PointXZ{
  return [mx+s*mc+d*ms,mz-s*ms+d*mc];
}
export function metroSD(x:number,z:number):PointXZ{
  return [(x-mx)*mc-(z-mz)*ms,(x-mx)*ms+(z-mz)*mc];
}
const foreonRange=(x:number,z:number)=>x>2154&&x<2231&&z> -2298&&z< -2226;
const metroRange=(x:number,z:number)=>x> -6756&&x< -6702&&z> -8281&&z< -8222;
type Rect=[number,number,number,number];
function blocks(rects:Rect[],fn:(s:number,d:number)=>PointXZ,name:string){
  return rects.map(([u,v,d,e])=>({u,v,d,e,name,pts:[fn(u,d),fn(v,d),fn(v,e),fn(u,e)].flat()}));
}
const gateways=blocks([[-29.51,-28.12,-30.34,-25.96],[-9.53,-6.86,-30.34,-25.96],
  [-14.11,-9.51,-30.29,-26.19],[-26.98,-26.40,-58.6,-51.45],[-15.33,-14.75,-58.6,-51.45],
  [-26.96,-14.78,-58.7,-58.31],[-19.01,-18.5,-52.36,-49.79]],foreonPt,'포레온 문주');
const metrob=blocks([[.32,1,-5.52,-.11],[8.34,8.95,-5.52,-.11],[.33,8.94,-5.54,-5.38]],
  metroPt,'메트로블 주차장');
function addOnBlock(x:number,z:number,r:number,tree:boolean){
  if(foreonRange(x,z)){
    const [s,d]=foreonSD(x,z);
    if(tree&&s> -29.68-r&&s< -6.76+r&&d< -25.84+r&&d> -30.45-r)return gateways[0];
    if(tree&&s> -28.65-r&&s< -14.21+r&&d< -28.09+r&&d> -59.17-r)return gateways[0];
    for(const o of gateways)if(s>o.u-r&&s<o.v+r&&d>o.d-r&&d<o.e+r)return o;
  }
  if(metroRange(x,z)){
    const [s,d]=metroSD(x,z);
    if(tree&&s> -10.56-r&&s<19.53+r&&d> -1.35-r&&d<9.17+r)return metrob[0];
    if(tree&&s> -r&&s<9.24+r&&d> -10-r&&d<0)return metrob[0];
    for(const o of metrob)if(s>o.u-r&&s<o.v+r&&d>o.d-r&&d<o.e+r)return o;
  }
}
const lagCovered=lagGateRoofs.map((pts,i)=>({pts,name:i<2?'라그란데 4번 출입구':i<4?'라그란데 2번 출입구':'라그란데 3번 출입구'}));
export function lagCanopyConflict(x:number,z:number,r:number){
  if(x< -4826-r||x> -4764+r||z< -10792-r||z> -10698+r)return;
  for(const item of lagCovered){
    const p=item.pts,dx=p[2]-p[0],dz=p[3]-p[1],u=p[6]-p[0],v=p[7]-p[1];
    const a=x-p[0],b=z-p[1],s=a*dx+b*dz,t=a*u+b*v;
    const w=dx*dx+dz*dz,h=u*u+v*v,m=r*Math.sqrt(w),n=r*Math.sqrt(h);
    if(s>=-m&&s<=w+m&&t>=-n&&t<=h+n)return item;
  }
}
export function courtBlock(x:number,z:number,r=0,tree=false){
  if(x< -18210){const item=cornerBlock(x,z,r,tree);if(item)return item;}
  if(x> -17440&&x< -17403&&z>3265&&z<3293)return miseongWall(x,z,r);
  if(x> -15474&&x< -15344&&z> -354&&z< -294)return retailBlock(x,z,r,tree);
  if(nearBailey(x,z))return baileyConflict(x,z,r,tree);
  if(x< -2160&&x> -2225&&z< -1160&&z> -1246)return ricenzBlock(x,z,r,tree);
  if(tree){
    const covered=lagCanopyConflict(x,z,r);
    if(covered)return covered;
  }
  if(foreonRange(x,z)||metroRange(x,z)){
    const o=addOnBlock(x,z,r,tree);
    if(o)return o;
  }
  if(inPerla(x,z)){
    const [u,d]=atGate(x,z);
    if(tree){
      if(u>= -6.15-r&&u<=28.34+r&&d>=-5.28-r&&d<=4.4+r)return gateBlocks[0];
      if(u>=8.74-r&&u<=17.52+r&&d>=-18.34-r&&d<=-.52+r)return gateBlocks[0];
      if(u>=-.32-r&&u<=8.8+r&&d>=-10.42-r&&d< -4)return gateBlocks[0];
      if(u>=17.17-r&&u<=22.95+r&&d>=-10.42-r&&d< -4)return gateBlocks[0];
    }
    for(let i=0;i<gateSupports.length;i++){
      const [a,b,c,e]=gateSupports[i];
      if(u>a-r && u<b+r && d>c-r && d<e+r)return gateBlocks[i];
    }
  }
  if(inOnbit(x,z)){
    const width=r+.18;
    for(const s of barrier){
      const dx=x-s.a,dz=z-s.b;
      if(Math.abs(dx)>width+3 || Math.abs(dz)>width+3)continue;
      const t=s.ux*dx+s.uz*dz;
      if(t> -width && t<s.len+width && Math.abs(s.uz*dx-s.ux*dz)<width)return s;
    }
  }
  return null;
}
// Join the new driveway to the existing low-speed road. Its kerb rounds
// outwards at the zebra. The same curve owns the plane, field and walk height.
// The HD kerb varies from 7.58 to 7.63 metres along the two towers.
export const metroLip=7.605;
export function metroFlare(d:number){
  const t=Math.max(0,Math.min(1,(d-2.18)/(metroLip-2.18)));
  return 2.08*t*t*(1.35-.35*t);
}
export function metroPortal(x:number,z:number){
  if(!metroRange(x,z))return false;
  const [s,d]=metroSD(x,z);
  if(d>metroLip-.74&&d<metroLip+.75&&s> -10.56&&s<19.5)return true;
  return d>-.87&&d<metroLip+.7&&s> -1.12-metroFlare(d)&&s<10.37+metroFlare(d);
}
export function metroGround(field:{x0:number;z0:number;d:Float32Array;tex:{image:{data:ArrayBufferView|null};needsUpdate:boolean}}) {
  if(field.x0> -6701||field.x0< -6956||field.z0> -8221||field.z0< -8481)return;
  const n=Math.round(Math.sqrt(field.d.length)),data=field.tex.image.data as Uint8Array;
  const channels=data.length/(n*n);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const x=field.x0+i,z=field.z0+j;
    if(!metroRange(x,z))continue;
    const [s,d]=metroSD(x,z);
    if(d< -1.58||d>11.04||s< -4.3||s>13.7)continue;
    const k=j*n+i;
    const r=Math.max(.34-s-metroFlare(d),s-8.953-metroFlare(d),-d-.41,d-10.66);
    if(field.d[k]>r){
      field.d[k]=Math.max(-6,r);
      data[k*channels]=Math.round(((field.d[k]+6)/16)*255);
    }
  }
  field.tex.needsUpdate=true;
}
export function courtLevel(x:number,z:number){
  if(x< -18210){const h=cornerLevel(x,z);if(h!==undefined)return h;}
  if(x> -15441&&x< -15348&&z> -316&&z< -301&&retailWalk(x,z))return .26;
  if(nearBailey(x,z)&&baileyWalk(x,z))return .26;
  if(x< -2181&&x> -2226&&z< -1160&&z> -1205)return ricenzLevel(x,z);
  if(foreonRange(x,z)){
    const [s,d]=foreonSD(x,z);
    if(d< -25.999&&d> -58.7&&s> -26.7&&s< -16.8)return .10;
    if(d< -25.999&&d> -38&&s> -28.1&&s< -14.11)return .26;
  }
  if(metroRange(x,z)){
    const [s,d]=metroSD(x,z);
    if(d<metroLip&&d> -5.45&&s>.34-metroFlare(d)&&s<8.953+metroFlare(d))return .1;
    if(d<metroLip&&d>.16&&s> -10.55&&s<19.49)return .26;
  }
  if(!inPerla(x,z))return;
  const [u,d]=atGate(x,z);
  if(d>2.01||d< -17.45||u<0||u>22.65)return;
  if(u>9.25&&u<17.3)return .1;
  if(d>= -10.4)return .26;
}
