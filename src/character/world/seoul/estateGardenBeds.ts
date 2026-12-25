/** Narrow ground beds inside measured sidewalk rings. These locations are
 * intentionally pavements in the road mask. Keep the rest of the strip clear. */
import * as THREE from 'three';
import { approachProfiles,approachShapes } from './estateApproachData';
import { gardenMaterials,Patch,Rods,tripod,type H,type V } from './estateGardenKit';
import type { Understory } from './estateGardenPlants';
import { gardenAnnexBlocked } from './estateGardenAnnex';
import { courtBlock } from './estateCourtPlan';
import type {FieldTree} from './treeModels';
import { imunPark } from './estateGardenImun';

type Guard=(x:number,z:number,pad:number)=>boolean;
const frames:Record<number,[number,number,number,number]>={
  1:[-4761.40277326,-10727.7678486,.872,.489],
  6:[1969.82451744,-2392.489638,.301,-.954],
  24:[2242.10274966,-2263.4166078,.30235743,-.95319462]
};
const edges:Record<number,number[]>={1:[-5090,-4650,-10918,-10656],6:[1932,2032,-2469,-2310],24:[2202,2308,-2328,-2178]};
export function gardenBedsIn(x:number,z:number){
  return Object.values(edges).some(([a,b,c,d])=>x<=b&&x+200>=a&&z<=d&&z+200>=c);
}
function point(n:number,s:number,d:number):[number,number]{
  const [x,z,a,b]=frames[n],k=1/(a*a+b*b);
  return [x+(s*a-d*b)*k,z+(s*b+d*a)*k];
}
function edge(n:number,side:number,s:number){
  const rows=approachProfiles[n],j=side<0?1:3;
  let a=rows[0];
  for(let i=1;i<rows.length;i++){
    const b=rows[i];
    if(s<=b[0])return a[j]+(b[j]-a[j])*Math.max(0,(s-a[0])/(b[0]-a[0]));
    a=b;
  }
  return a[j];
}
function inside(n:number,x:number,z:number,r:number,road=false){
  const shapes=road?approachShapes[n].carr:approachShapes[n].walk;
  for(const rings of shapes){
    let ok=false;
    for(const a of rings)for(let i=0,j=a.length-2;i<a.length;j=i,i+=2){
      const u=a[j],v=a[j+1],dx=a[i]-u,dz=a[i+1]-v,d2=dx*dx+dz*dz;
      if(!d2)continue;
      const t=Math.max(0,Math.min(1,((x-u)*dx+(z-v)*dz)/d2));
      if((x-u-t*dx)**2+(z-v-t*dz)**2<=r*r)return road;
      if((v>z)!==(a[i+1]>z)&&x<u+(z-v)*dx/dz)ok=!ok;
    }
    if(ok)return true;
  }
  return false;
}
function plane(H:H,x:number,z:number){
  const a=Math.floor(x/5)*5,b=Math.floor(z/5)*5,u=(x-a)/5,v=(z-b)/5;
  const A=H(a,b),B=H(a+5,b),C=H(a,b+5),D=H(a+5,b+5);
  return u+v<=1?A+(B-A)*u+(C-A)*v:D+(C-D)*(1-u)+(B-D)*(1-v);
}
// Stations shared with measured trees and poles in estateApproach.
const clearNorth=[-287.21,-279.05,-270.87,-262.18,-253.87,-245.28,-236.74,-227.95,-218.53,-209.61,-202.28,
  -100,-90.5,-82.6,-74.4,-66.3,-59,-29.48,-20.7,-10.1,5.91,15.48,24.9,32.86,40.12,-53.78,-1.67,20.64,44.43];
const clearSouth=[-287.7,-278.61,-268.96,-259.81,-250.13,-240.05,-230.56,-220.8,-211.94,-202.37,
  -103.7,-92.24,-82.82,-73.52,-64.31,-55.1,-18.29,-9.46,1.02,11.3,20.7,31.88,-49.13,-4.36,24.89,46.91];
const east6=[-42.2,-35.3,-27.8,-20.3,-13,-5.4,2.3,9.9,17.1,24.6,31.9,38.7,49.1];
const east24=[1.3,8.4,15.9,23.6,31.4,39.2,46.6,54.2];

export function gardenBeds(g:THREE.Group,x0:number,z0:number,H:H,beds:Understory[],trees:Record<string,FieldTree[]>,
  posts:Rods,ties:Rods,blocked?:Guard){
  const earth=new Patch(),kerb=new Patch();
  earth.rockAngle=kerb.rockAngle=0;
  const owns=(x:number,z:number)=>x>=x0&&z>=z0&&x<x0+200&&z<z0+200;
  const grade=(x:number,z:number)=>plane(H,x,z);
  const begin=beds.length;
  let planted=imunPark(g,x0,z0,grade,beds,trees,posts,ties,blocked);
  for(const [id,[a,b,c,d]]of Object.entries(edges)){
    if(x0>b||x0+200<a||z0>d||z0+200<c)continue;
    const n=Number(id);
    const clear=(x:number,z:number,r:number,walk=false)=>{
      if(inside(n,x,z,r,true)||blocked?.(x,z,r)||courtBlock(x,z,r,true)||gardenAnnexBlocked(x,z,r,0))return false;
      return !walk||inside(n,x,z,r);
    };
    const axis=(sgn:number,u:number,off:number)=>point(n,u,edge(n,sgn,u)+sgn*off);
    function strip(u0:number,u1:number,sign:number,off:number,half:number,roots:number[],verifiedWalk:boolean,rear=false){
      const count=Math.ceil((u1-u0)/.75);
      for(let j=0;j<count;j++){
        const l=u0+(u1-u0)*j/count,r=u0+(u1-u0)*(j+1)/count,s=(l+r)/2;
        const [x,z]=axis(sign,s,off);
        if(!owns(x,z)||!clear(x,z,half+.045,verifiedWalk))continue;
        // Public bus-stop buffer. Leave the full platform free at both ends.
        if(n===1&&Math.hypot(x+4886.01,z+10780.63)<1.5)continue;
        const at=(t:number,v:number,h:number):V=>{
          const [X,Z]=axis(sign,t,off+v);
          return [X,grade(X,Z)+h,Z];
        };
        const lift=rear?.313:.3;
        earth.quad(at(l,-half,lift),at(r,-half,lift),at(r,half,lift),at(l,half,lift));
        for(const dir of [-1,1]){
          const v=dir*half;
          kerb.quad(at(l,v,.19),at(r,v,.19),at(r,v,lift+.038),at(l,v,lift+.038));
          kerb.quad(at(l,v,lift+.038),at(r,v,lift+.038),at(r,v-dir*.039,lift+.038),at(l,v-dir*.039,lift+.038));
        }
        if(roots.some(t=>Math.abs(s-t)<.93))continue;
        const t=s+Math.sin(s*12.553)*.065;
        const side=.102*Math.sin(.66*t)+.048*Math.cos(s*8.14);
        const [X,Z]=axis(sign,t,off+side);
        const diam=Math.min(2*half-2*Math.abs(side)-.11,.74+.15*Math.sin(s*8.57));
        const conic=n===1&&Math.cos(.83*s)>.87;
        const h=conic?.82:rear?.43+.24*Math.cos(t*2.8):.28+.089*Math.sin(t*3.45);
        beds.push({x:X,z:Z,y:grade(X,Z)+lift,h,d:conic?Math.min(.58,diam):diam,form:conic?6:5,ry:s*2.75});
      }
    }
    if(n===1){
      const intervals=[[-133,-47.7],[-28.8,57.4]];
      if(approachProfiles[1][0][0]< -300)intervals.push([-290.4,-200.8],[-173.2,-133.2]);
      for(const [l,r]of intervals){
        strip(l,r,-1,2.81,.61,clearNorth,true);
        strip(l,r,1,2.65,.53,clearSouth,true);
      }
      continue;
    }
    if(n===6){
      // Book delivery ramp. Local bed grade is taken from the sloped face,
      // including the two short returns on either side of the garage opening.
      for(const [lo,hi]of [[.72,27.18],[35.75,40.38]]){
        for(let u=lo;u<=hi;u+=.79){
          const v=2.48+.23*Math.sin(u*1.73);
          const x=1964.05-.29076262*u+.95679522*v,z=-2427.9+.95679522*u+.29076262*v;
          const diameter=.7+.21*Math.cos(.59*u);
          if(!owns(x,z)||blocked?.(x,z,.2)||inside(6,x,z,diameter/2,true))continue;
          beds.push({x,z,y:-2.46-.552*v-.094,d:diameter,h:.44+.21*Math.sin(u*.63),form:6,ry:1.73*u});
        }
      }
      strip(-43,-8.8,-1,2.42,.46,[],false);
      strip(9.53,34.25,-1,2.35,.42,[],false);
      strip(-46.7,39.65,1,2.65,.53,east6,false);
      strip(-39.4,35.64,1,7.77,.78,[],false,true);
    }
    if(n===24){
      strip(-2.26,58.72,1,2.84,.58,east24,false);
      strip(-2.46,13.44,1,8.78,.87,[],false,true);
      strip(17,42.3,1,11.04,.61,[],false,true);
    }
    const roots=n===6?east6:east24;
    for(const u of roots){
      const [x,z]=axis(1,u,n===6?2.65:2.84);
      if(!owns(x,z)||!clear(x,z,.48))continue;
      const y=grade(x,z)+.3,h=5.92+.52*Math.sin(1.29*u),cw=3.01+.38*Math.cos(.76*u);
      const species=n===24?'ginkgo':'zelkova';
      (trees[species]??=[]).push({x,z,y:y-.071,h,cw,ry:u*2.51});
      tripod(posts,ties,(x,z)=>grade(x,z)+.29,x,z,h,cw,u*.9);
      planted++;
    }
  }
  if(beds.length>begin||planted){
    earth.put(g,'estate-verge-soil',gardenMaterials().soil);
    kerb.put(g,'estate-verge-curb',gardenMaterials().kerb);
    g.userData.estateBeds={shrubs:beds.length-begin,trees:planted};
  }
  return planted;
}
