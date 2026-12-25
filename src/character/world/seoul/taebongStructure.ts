import * as THREE from 'three';
import {pbrMaterial} from '../../render/realism';
import {Kit,Frame,materials,type H,type V} from './infrastructureKit';
import {noiseScreen} from './civilWorks';
import {hitOpenBlocker,openFacBlockersIn,type OpenFacBlocker} from './hdFacilities';

const axis=45.88*Math.PI/180-Math.PI/2;
const x0=-8109.96315189,z0=4384.4581332;
const xy=(s:number,u:number):[number,number]=>[x0+s*Math.cos(axis)-u*Math.sin(axis),z0+s*Math.sin(axis)+u*Math.cos(axis)];
let palette:ReturnType<typeof materials>|undefined;
function inventory(){
  if(palette)return palette;
  palette=materials();
  const wall=pbrMaterial('wallConcrete',3.15,{normalScale:.32,gray:.85,flat:.31});
  wall.vertexColors=true;wall.side=THREE.DoubleSide;wall.userData.shared=true;
  wall.color.setRGB(1.46,1.52,1.58);palette.stone=wall;
  const turf=pbrMaterial('grass',2.8,{normalScale:.31});
  turf.vertexColors=true;turf.side=THREE.DoubleSide;turf.userData.shared=true;
  palette.wood=turf;
  return palette;
}

// Grass bridge north-east of the crossing. Front and rear are at s=104
// and s=136 on the local aerial. A single opening clears both carriageways.
function arch(f:Frame,H:H){
  const kit=f.kit;
  const road=H(...xy(120,-6))+.1;
  const top=road+11.4;
  const height=(u:number)=>road+4.55+4.95*(1-((u+6.55)/16.95)**2);
  const p=(s:number,u:number,h:number):V=>f.p(s,u,h);
  const skin=(s:number,u:number)=>p(s,u,height(u));
  const cap=(s:number,u:number)=>p(s,u,top);
  const end=(s:number,u:number)=>p(s,u,H(...xy(s,u))-.16);
  for(let i=0;i<48;i++){
    const l=-23.5+33.9*i/48,r=-23.5+33.9*(i+1)/48;
    kit.face('stone',0x767674,skin(104,l),skin(136,l),skin(136,r),skin(104,r));
    for(const s of [104,136]){
      const c=i%2===0?0xe4e0d5:0xe2ded3;
      kit.face('stone',c,skin(s,l),skin(s,r),cap(s,r),cap(s,l));
      const o=s===104?-.026:.026;
      kit.face('stone',0xaeaca4,skin(s+o,l),skin(s+o,r),p(s+o,r,height(r)+.4),p(s+o,l,height(l)+.4));
    }
  }
  for(const u of [-23.5,10.4]){
    const dir=u>0?1:-1;
    for(let j=104;j<136;j+=2){
      kit.face('stone',0xb4b2a7,end(j,u),end(j+2,u),skin(j+2,u),skin(j,u));
    }
    const out=u+dir*5;
    for(const s of [104,136]){
      kit.face('stone',0xe0dccf,end(s,u),cap(s,u),cap(s,out),end(s,out));
    }
    for(let j=104;j<136;j+=2){
      kit.face('stone',0xb6b3a7,end(j,out),cap(j,out),cap(j+2,out),end(j+2,out));
    }
  }
  // A path crosses the planted roof. Return the shoulders into the hill.
  for(const [a,b] of [[104,118.6],[118.6,121.4],[121.4,136]]){
    for(const [l,r] of [[-39,-28.5],[-28.5,15.4],[15.4,26]]){
      const q=(s:number,u:number)=>{
        const offset=s===104||s===136?0:u< -29?-13.1:u>16?4.3:0;
        return u< -29||u>16?end(s+offset,u):cap(s,u);
      };
      kit.face(a===118.6?'pave':'wood',a===118.6?0xe4e4e4:0x82d47d,q(a,l),q(a,r),q(b,r),q(b,l));
      if(l< -29||r>16)for(const s of [a,b])if(s===104||s===136)
        kit.face('stone',0xbab7aa,end(s,l),q(s,l),q(s,r),end(s,r));
    }
  }
  for(const s of [104.16,135.84]){
    f.box('stone',0xc0bdb3,s,-6.55,top-.01,.37,43.9,.38);
    for(let i=0;i<=23;i++)f.box('steel',0x414f51,s,-28.4+1.9*i,top+.34,.055,.055,.91);
    for(const y of [.63,1.19])f.box('steel',0x455253,s,-6.55,top+y,.056,43.81,.06);
  }
}

// Observed sight lines of the transparent screens in pan 060, 104, 149,
// 194 and 239. The rear edge of the surveyed sidewalk controls the alignment.
const barriers=[
  [[-8.8,13.65],[-3.1,11.37],[34,11.05],[43,11.1],[53,14.74],[80,14.61],[94,12.2],[102,10.74]],
  [[-37.9,14.6],[-43,12.02],[-70,12.3],[-105,12.74]],
  [[-41,-23.04],[-46,-21.86],[-66,-21.61],[-79,-24.62],[-103,-25.19]]
];
function screens(f:Frame,H:H,blocks:OpenFacBlocker[]){
  for(const [k,line] of barriers.entries()){
    const chain:[number,number][]=[];
    for(let i=1;i<line.length;i++){
      const [s,u]=line[i-1],[t,v]=line[i],n=Math.ceil(Math.hypot(t-s,v-u)/2.45);
      for(let j=0;j<n;j++)chain.push(xy(s+(t-s)*j/n,u+(v-u)*j/n));
    }
    const [s,u]=line[line.length-1];chain.push(xy(s,u));
    for(let j=1;j<chain.length;j++){
      const [x,z]=chain[j-1],[a,b]=chain[j];
      if([0,.25,.5,.75,1].some(q=>hitOpenBlocker(blocks,x+q*(a-x),z+q*(b-z),.27)))continue;
      noiseScreen(f.kit,{id:-1,p:[chain[j-1],chain[j]],h:k===2?5.7:7.35,clear:true},H);
    }
  }
}
function cycleLane(f:Frame,H:H,blocks:OpenFacBlocker[]){
  const kit=f.kit,center=(s:number)=>6.72-.012*s;
  const paint=(s:number,u:number)=>f.p(s,center(s)+u,H(...xy(s,center(s)+u))+.117);
  const line=(s:number,u:number,t:number,v:number,w=.056)=>{
    const a=Math.atan2(v-u,t-s),x=Math.sin(a)*w/2,z=Math.cos(a)*w/2;
    kit.face('lane',0xd9d9d3,paint(s-x,u+z),paint(t-x,v+z),paint(t+x,v-z),paint(s+x,u-z));
  };
  for(const w of [-.31,.31])for(let i=0;i<18;i++){
    const a=i*Math.PI/9,b=(i+1)*Math.PI/9;
    line(.12+.157*Math.cos(a),w+.157*Math.sin(a),.12+.157*Math.cos(b),w+.157*Math.sin(b),.043);
  }
  line(.12,-.31,.38,-.22);line(.38,-.22,.38,-.34);line(.38,-.22,.11,0);
  line(.11,0,.12,.31);line(.12,.31,.35,.2);line(.35,.2,.11,0);
  line(.35,.2,.38,-.22);line(.36,.13,.36,.25);
  line(1.22,0,1.62,0,.108);
  kit.face('lane',0xd9d9d3,paint(1.57,-.17),paint(1.9,0),paint(1.9,0),paint(1.57,.17));
  for(const s of [-.45,1.73,7.99]){
    const u=5.86-.012*s,[x,z]=xy(s,u);
    if(hitOpenBlocker(blocks,x,z,.14))continue;
    const at=(h:number,r:number,a:number)=>f.p(s+Math.cos(a)*r,u+Math.sin(a)*r,H(x,z)+.1+h);
    for(const [low,high,r,c] of [[0,.04,.115,0x88271c],[.04,.41,.045,0xc93e2c],[.41,.465,.046,0xc5c9be],
      [.465,.52,.045,0xc93e2c],[.52,.58,.046,0xc5c9be],[.58,.69,.045,0xc93e2c]])for(let i=0;i<10;i++){
      const a=i*Math.PI/5,b=(i+1)*Math.PI/5;
      kit.face('flat',c,at(low,r,a),at(low,r,b),at(high,r,b),at(high,r,a));
      if(high===.69||low===0)kit.face('flat',c,at(high,r,a),at(high,r,b),at(high,0,b),at(high,0,a));
    }
  }
}
export async function taebongStructure(g:THREE.Group,H:H){
  const kit=new Kit(g,inventory(),'taebong'),f=new Frame(kit,x0,0,z0,axis);
  const blocks=await openFacBlockersIn(-8215,4250,-7980,4485);
  arch(f,H);screens(f,H,blocks);cycleLane(f,H,blocks);kit.finish();
}
