/**
 * 건영아파트 101동 앞. C038 ...22106 includes the verge. Pans 60 (street)
 * and 135 (court) show the open eastern half, a low sandy verge, and the
 * opposite bay row against the setback from 101. Surveyed hard constraints
 * are C038, B002, the retained 101 footprint, and the two rows in 6812_5921.
 * Bay dividers, fine details, individual tree centres and heights are inferred.
 */
import * as THREE from 'three';
import { pbrMaterial } from '../../render/realism';
import { gardenMaterials,Patch,Rods,type V,type H } from './estateGardenKit';
import { treeField,type FieldTree } from './treeModels';

function materials(){
  const flat=(color:number)=>new THREE.MeshStandardMaterial({color,roughness:.72,side:THREE.DoubleSide});
  const asphalt=pbrMaterial('asphalt',3.7,{normalScale:.53,tint:0x939499,gray:.71,flat:.21});
  asphalt.side=THREE.DoubleSide;
  const tiles=new THREE.MeshStandardMaterial({roughness:.92,vertexColors:true,side:THREE.DoubleSide});
  return {asphalt,tiles,white:flat(0xecebe2),yellow:flat(0xd2a252),dark:flat(0x28333b),wood:flat(0x795343),
    booth:flat(0x60757c),glass:flat(0x293e4c)};
}
let mat:ReturnType<typeof materials>|undefined;
export function songjeongCourt(g:THREE.Group,H:H,blocked:(x:number,z:number,r:number)=>unknown){
  const m=mat??=materials(),shared=gardenMaterials();
  const rubber=new Patch(),soil=new Patch(),walk=new Patch(),edge=new Patch(),lane=new Patch();
  const stripe=new Patch(),yellow=new Patch(),bench=new Patch(),stand=new Patch(),glass=new Patch();
  const boards=new Patch(),sign=new Patch(),posts=new Rods(),metal=new Rods(),drain=new Patch();
  for(const a of [rubber,soil,walk,edge,lane,bench,boards])a.rockAngle=0;
  const p=(x:number,z:number,h:number):V=>[x,H(x,z)+h,z];
  function strip(a:Patch,x:number,z:number,X:number,Z:number,h:number,step=1.18){
    const nx=Math.ceil((X-x)/step),nz=Math.ceil((Z-z)/step);
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const u=x+(X-x)*i/nx,v=z+(Z-z)*j/nz;
      const U=x+(X-x)*(i+1)/nx,V=z+(Z-z)*(j+1)/nz;
      a.quad(p(u,v,h),p(U,v,h),p(U,V,h),p(u,V,h));
    }
  }
  function rim(x:number,z:number,X:number,Z:number,top=.26){
    const n=Math.ceil(Math.hypot(X-x,Z-z)/.86);
    const q=(i:number,h:number)=>p(x+(X-x)*i/n,z+(Z-z)*i/n,h);
    for(let i=0;i<n;i++)edge.quad(q(i,top),q(i+1,top),q(i+1,-.094),q(i,-.094));
  }
  function block(a:Patch,x:number,y:number,z:number,w:number,h:number,d:number){
    const q=(i:number,j:number,k:number):V=>[x+w*i*.5,y+h*j*.5,z+d*k*.5];
    const A=q(-1,-1,-1),B=q(1,-1,-1),C=q(1,-1,1),D=q(-1,-1,1);
    const E=q(-1,1,-1),F=q(1,1,-1),G=q(1,1,1),J=q(-1,1,1);
    a.quad(A,B,F,E);a.quad(B,C,G,F);a.quad(C,D,J,G);
    a.quad(D,A,E,J);a.quad(E,F,G,J);a.quad(A,D,C,B);
  }

  // Retain the chamfer on the measured northern corners. Last two metres
  // of the mapped play polygon are occupied by the two benches and tree pits.
  const west=-3910.97,east=-3887.83,north=-5963.01,south=-5952.22;
  const hue:V[]=[[.123,.083,.096],[.068,.121,.107]];
  for(let j=0;j<22;j++)for(let i=0;i<47;i++){
    const w=west+(east-west)*i/47,e=west+(east-west)*(i+1)/47;
    const a=north+(south-north)*j/22,b=north+(south-north)*(j+1)/22;
    const h=hue[(i+j)%2],f=.93+.07*Math.sin(i*2+j*13.64);
    rubber.tint=[h[0]*f,h[1]*f,h[2]*f];
    if(!j&&(i===0||i===46)){
      if(!i)rubber.tri(p(w,b,.148),p(e,a,.148),p(e,b,.148));
      else rubber.tri(p(w,a,.148),p(e,b,.148),p(w,b,.148));
    }else strip(rubber,w,a,e,b,.148);
  }
  for(const x of [west,east])rim(x,north+.49,x,south,.148);
  rim(west+.49,north,east-.49,north,.148);
  rim(west,north+.49,west+.49,north,.148);rim(east,north+.49,east-.49,north,.148);
  const lo=-3918.13,hi=-3880.21,back=-5950.64,opposite=-5936.97;
  // Keep the B002 return in its own island. Its surveyed southern end lies
  // 2.05 m beyond the line of the bay kerb. The western ramp meets asphalt
  // along one common edge, without an overlapping surface below the ramp.
  const tip=-5948.314;
  strip(lane,lo,tip,hi,opposite,.10);
  strip(lane,lo,back,-3917.62,tip,.10);
  strip(lane,-3917.62,back+.94,-3913.69,tip,.10);
  strip(lane,-3913.69,back,-3912.11,tip,.10);
  strip(lane,-3911.241,back,hi,tip,.10);
  for(const [a,b]of [[-3912.11,-3911.812],[-3911.563,-3911.241]]){
    strip(soil,a,back,b,tip-.111,.207);
    strip(edge,a,tip-.111,b,tip,.26);
  }
  strip(edge,-3911.812,tip-.111,-3911.563,tip,.26);
  rim(-3912.11,back,-3912.11,tip);rim(-3911.241,back,-3911.241,tip);
  rim(-3912.11,tip,-3911.241,tip);
  const arrival=-3908.34;
  strip(soil,arrival,south,east,back-.16,.207);
  // The second, step-free opening on the cone side is inside the west
  // B002 return. Join existing grade, then the rubber itself at +0.148.
  for(let j=0;j<3;j++){
    const a=west+(arrival-west)*j/3,b=west+(arrival-west)*(j+1)/3;
    walk.quad(p(a,south,.148),p(b,south,.148),p(b,back,.10),p(a,back,.10));
  }
  strip(walk,east,-5961.77,-3886.28,back-.16,.26);
  strip(soil,-3886.28,-5961.77,-3883.31,back-.16,.207);
  strip(walk,-3917.62,south,-3911.812,back-.16,.26);
  strip(walk,-3911.547,south,west,back-.16,.26);
  strip(walk,-3917.62,back-.16,-3913.69,back,.26);
  strip(edge,-3913.69,back-.16,-3911.812,back,.26);
  strip(edge,-3911.547,back-.16,west,back,.26);
  strip(edge,arrival,back-.16,-3883.31,back,.26);
  strip(edge,arrival,south,east,south+.106,.215);
  strip(edge,lo,opposite,hi,opposite+.16,.26);
  strip(soil,lo,opposite+.16,hi,-5935.84,.207);
  rim(lo,opposite,hi,opposite);
  rim(-3913.69,back,-3912.11,back);rim(-3911.241,back,west,back);
  rim(arrival,back,-3883.31,back);
  rim(west,south,west,back);rim(arrival,south,arrival,back,.207);
  rim(arrival,south,east,south,.215);
  rim(east,south,east,-5961.77);
  rim(-3886.28,-5961.77,-3886.28,back-.16);
  rim(-3883.31,back-.16,-3883.31,south,.207);
  // Lower the western access to meet the lane, avoiding the B002 fence end.
  for(let i=0;i<4;i++){
    const x=-3917.62+i*.9825;
    walk.quad(p(x,back,.26),p(x+.9825,back,.26),p(x+.9825,back+.94,.10),p(x,back+.94,.10));
  }
  const bay=(x:number,z:number,n:number,d:number)=>{
    const w=2.426,end=x+n*w;
    for(let i=0;i<=n;i++)strip(stripe,x+i*w-.052,Math.min(z,z+d),x+i*w+.052,Math.max(z,z+d),.113);
    for(const t of [z,z+d])strip(stripe,x+.052,t-.047,end-.052,t+.047,.114);
    if(d>0)strip(yellow,x,z+d+.048,end,z+d+.13,.114);
  };
  bay(-3904.84,back+.15,10,4.36);
  bay(-3917.83,opposite-.148,15,-4.43);
  strip(yellow,-3917.84,-5941.68,-3881.44,-5941.586,.117);
  for(let j=0;j<7;j++){
    const x=-3887.87+j*.054;
    strip(drain,x,back+.004,x+.029,back+.135,.116);
  }
  function seat(x:number,z:number,turned=false){
    if(blocked(x,z,.32))return;
    const y=H(x,z)+.205;
    const q=(a:number,b:number,c:number):V=>turned?[x+c,y+b,z+a]:[x+a,y+b,z+c];
    const board=(height:number,depth:number,h:number,d:number)=>{
      const [u,v,w]=q(0,height,depth);
      block(bench,u,v,w,turned?d:1.91,h,turned?1.91:d);
    };
    for(let i=0;i<5;i++)board(.417,-.2+i*.092,.055,.081);
    for(let i=0;i<4;i++)board(.539+.113*i,.203+i*.019,.099,.056);
    for(const s of [-.784,.784]){
      for(const d of [-.16,.157])posts.add(q(s,-.063,d),q(s,.411,d),.032);
      posts.add(q(s,.365,-.233),q(s,.365,.24),.032);
      posts.add(q(s,.375,.17),q(s,.911,.269),.03);
      posts.add(q(s,.397,-.18),q(s,.658,-.18),.021);
      posts.add(q(s,.658,-.18),q(s,.658,.215),.024);
    }
  }
  seat(-3896.47,-5951.54);seat(-3886.78,-5957.16,true);
  for(const [x,w,h]of [[-3903.05,.59,1.58],[-3901.78,.79,1.707]]){
    const z=-5951.44,y=H(x,z)+.206;
    if(blocked(x,z,.35))continue;
    for(const s of [-1,1])metal.add([x+s*w*.442,y-.071,z],[x+s*w*.442,y+h,z],.017);
    block(sign,x,y+h*.57,z,w,h*.797,.043);
    block(stand,x,y+h*.828,z+.025,w-.026,.17,.016);
    block(stand,x,y+h*.828,z-.025,w-.026,.17,.016);
  }
  const X=-3884.647,Z=-5954.84,Y=H(X,Z)+.207;
  if(!blocked(X,Z,1.06)){
    block(boards,X,Y+.486,Z,1.874,1.14,2.215);
    block(glass,X,Y+1.586,Z,1.848,1.082,2.2);
    block(stand,X,Y+2.23,Z,2.03,.227,2.34);
    for(const s of [-1,1]){
      for(const t of [-1,0,1])block(boards,X+.924*s,Y+1.586,Z+1.08*t,.06,1.082,.065);
      for(const t of [-1,1])block(boards,X+.286*t,Y+1.586,Z+1.103*s,.051,1.082,.05);
    }
  }
  const bulb=new THREE.IcosahedronGeometry(.21,2);
  const [L,M,N]=p(-3886.073,-5952.41,3.913);
  if(!blocked(L,N,.14)){
    metal.add([L,M-3.932,N],[L,M-.141,N],.057);
    metal.add([L,M-3.932,N],[L,M-3.41,N],.115);
    const lamp=new THREE.Mesh(bulb.translate(L,M,N),m.white);
    lamp.name='song-globe';g.add(lamp);
  }else bulb.dispose();
  const row:FieldTree[]=[];
  for(const [x,z,h,cw]of [[-3905.98,-5951.45,8.63,6.2],[-3894.49,-5951.44,9.44,6.72],
    [-3883.83,-5951.12,8.3,4.6],[-3885.17,-5958.83,8.22,4.85],
    [-3913.44,-5936.41,4.26,1.94],[-3904.21,-5936.43,3.9,1.84],[-3899.62,-5936.41,4.2,1.87],
    [-3896.2,-5936.47,4.64,1.81],[-3892.78,-5936.5,4.1,1.68],[-3885.9,-5936.51,3.97,1.53]]){
    if(!blocked(x,z,.22))row.push({x,z,h,cw,y:H(x,z)+.094,ry:Math.sin(x*13.5)*3.07});
  }
  if(row.length)g.add(treeField('zelkova',row,{shadow:true}));
  g.userData.songjeong={row,bays:[10,15],play:[west,north,east,south],road:[lo,back,hi,opposite]};
  lane.put(g,'song-parking',m.asphalt);stripe.put(g,'song-white',m.white);yellow.put(g,'song-yellow',m.yellow);
  drain.put(g,'song-drain',m.dark);
  rubber.put(g,'song-rubber',m.tiles);
  soil.put(g,'song-verge',shared.soil);walk.put(g,'song-path',shared.block);edge.put(g,'song-kerb',shared.kerb);
  bench.put(g,'song-seats',m.wood,true);stand.put(g,'song-cap',m.booth);
  glass.put(g,'song-pane',m.glass);boards.put(g,'song-kiosk',m.booth,true);sign.put(g,'song-sign',m.white);
  posts.put(g,'song-pedestal',m.dark);metal.put(g,'song-post',shared.steel);
}
