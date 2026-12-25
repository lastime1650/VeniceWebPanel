import { deckData, deckOverhead, deckSolids } from './resolvedEstatesDeckData';
import { approachShapes } from './estateApproachData';
import { lagGateRoofs } from './resolvedEstatesGatesData';
import { iparkStructures } from './estateGardenIparkData';

/**
 * 두 부속 구조의 최소 외접 사각형. 입면이 등록된 뒤 추가한 환기부와
 * 주차장 상부까지 포함한다. refs/residence/reconcile-geometry.json의
 * structures[].boxes[].corners 전체에 대한 계산값이며 원래 동은 그대로 둔다.
 * 각 행은 중심 x,z / 첫 모서리 단위벡터 / 두 반폭이다.
 */
const annexes=[
  [4914.35768,-6737.55242,.98101821,-.19391562,10.30638,4.24261], // 고덕 온빛채 #848
  [-6725.73036,-8253.97934,-.99891289,-.04661593,2.74126,4.62826], // 청량리 #3879
];
function footprint(rings:number[][],overhead=false){
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  const outer=rings[0];
  for(let j=0;j<outer.length;j+=2){
    left=Math.min(left,outer[j]);
    right=Math.max(right,outer[j]);
    top=Math.min(top,outer[j+1]);
    bottom=Math.max(bottom,outer[j+1]);
  }
  return {rings,overhead,left,right,top,bottom};
}
type Footprint=ReturnType<typeof footprint>;
// The same buffers apply to both sides of x=2000. Two spans and the lift
// link clear low plants. Piers, stairs and benches remain solid.
const deck=deckSolids.map((pts,i)=>footprint([pts],deckOverhead.includes(i)));
const imun=lagGateRoofs.map(pts=>footprint([pts]));
const ipark=iparkStructures.map(pts=>footprint([pts]));
for(const row of Object.values(deckData))for(const add of row.add)deck.push(footprint([add[3]]));
const streets=Object.values(approachShapes).flatMap(row=>[...row.carr,...row.walk].map(r=>footprint(r)));

function hit(p:Footprint,x:number,z:number,r:number){
  if(x+r<p.left||x-r>p.right||z+r<p.top||z-r>p.bottom)return false;
  let inside=false;
  for(const a of p.rings){
    for(let i=0,j=a.length-2;i<a.length;j=i,i+=2){
      const u=a[j],v=a[j+1],dx=a[i]-u,dz=a[i+1]-v,den=dx*dx+dz*dz;
      if(!den)continue;
      const t=Math.max(0,Math.min(1,((x-u)*dx+(z-v)*dz)/den));
      if((x-u-t*dx)**2+(z-v-t*dz)**2<=r*r)return true;
      if((v>z)!==(a[i+1]>z)&&x<u+(z-v)*dx/dz)inside=!inside;
    }
  }
  return inside;
}
export function gardenAnnexBlocked(x:number,z:number,r:number,h=Infinity){
  if(x+r>=-4780&&x-r<=-4350&&z+r>=-10890&&z-r<=-10300){
    for(const p of ipark)if(hit(p,x,z,r))return true;
  }
  if(x+r>=-4980&&x-r<=-4730&&z+r>=-10830&&z-r<=-10640){
    for(const p of imun)if(hit(p,x,z,r))return true;
  }
  if(x+r>=1940&&x-r<=2310&&z+r>=-2460&&z-r<=-2170){
    for(const p of deck)if((!p.overhead||h>=2)&&hit(p,x,z,r))return true;
  }
  if(x<4888&&x>-6700)return false;
  for(const [cx,cz,u,v,l,w] of annexes){
    const dx=x-cx,dz=z-cz;
    if(Math.abs(dx)>l+w+r||Math.abs(dz)>l+w+r)continue;
    const a=Math.max(0,Math.abs(dx*u+dz*v)-l),b=Math.max(0,Math.abs(dz*u-dx*v)-w);
    if(a*a+b*b<=r*r)return true;
  }
  return false;
}

// The road distance field covers stems. Also check the whole generated bed
// or crown against the surveyed edge, independent of the sampling interval.
export function gardenApproachBlocked(x:number,z:number,r:number){
  for(const p of streets)if(hit(p,x,z,r))return true;
  return false;
}
export function gardenHardscapeIn(x0:number,z0:number){
  if((x0===4800&&z0===-6800)||(x0===-6800&&z0===-8400))return true;
  const overlaps=(p:Footprint)=>p.left<=x0+201&&p.right>=x0-1&&p.top<=z0+201&&p.bottom>=z0-1;
  return deck.some(overlaps)||streets.some(overlaps)||imun.some(overlaps)||ipark.some(overlaps);
}
