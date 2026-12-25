/** Maple Xi 20 / 139. Beam stations are perspective intersections with
 * the visible long side. The lip ends alongside n14389672254, before the
 * turn toward w1580978072. The ground itself remains intact. */
import * as THREE from 'three';
import { gardenMaterials,Patch,Rods,type H,type V } from './estateGardenKit';
type XY=(u:number,v:number)=>[number,number];
let glass:THREE.MeshStandardMaterial|undefined,roofGlass:THREE.MeshStandardMaterial|undefined;
let frame:THREE.MeshStandardMaterial|undefined;
export function mapleScreen(g:THREE.Group,H:H,xy:XY){
  const mat=gardenMaterials();
  const low=new Patch(),edge=new Patch(),roof=new Patch(),sides=new Patch(),rail=new Patch();
  const portal=new Patch(),inside=new Patch(),duct=new Patch(),lintel=new Patch();
  const supports=new Rods();
  for(const m of [low,edge,roof,sides,rail,portal,inside,duct,lintel])m.rockAngle=0;
  const front=2.29,end=28.37,far=-3.86,near=4.56;
  const y=(u:number,v:number)=>H(...xy(u,v));
  // 20 (front 104°) and 139 (side 0°, 59.8°, 104.28°) at a common
  // simulated lens height of 2.65 m above the +0.10 m court. The long
  // slope and the shallow transverse ridge are independent.
  const fraction=(u:number)=>(u-front)/(end-front);
  const top=(u:number,v:number)=>{
    const t=fraction(u);
    const lip=1.796+2.545*t+.12*Math.sin(t*Math.PI);
    const ridge=(.635-.486*t)*(1-Math.abs((v-.35)/4.21));
    return y(u,v)+lip+ridge;
  };
  const sill=(u:number,v:number)=>{
    const t=fraction(u);
    return y(u,v)+1.471+.407*t+.278*Math.sin(t*Math.PI);
  };
  function at(u:number,v:number,h:number):V{
    const [x,z]=xy(u,v);
    return [x,h,z];
  }
  function beam(m:Patch,u:number,v:number,a:number,b:number,lo:number,hi:number){
    const A=at(u,v,lo),B=at(a,v,lo),C=at(a,b,lo),D=at(u,b,lo);
    const E=at(u,v,hi),F=at(a,v,hi),G=at(a,b,hi),I=at(u,b,hi);
    m.quad(A,B,F,E);m.quad(B,C,G,F);m.quad(C,D,I,G);
    m.quad(D,A,E,I);m.quad(E,F,G,I);m.quad(A,D,C,B);
  }
  const span=[front,3.98,5.62,7.28,8.92,10.54,12.18,13.79,15.36,17.03,18.72,
    20.52,22.18,23.97,25.93,27.42,end];
  function crossbar(m:Patch,u:number,v:number,w:number,half:number,lo:number,hi:number){
    const q=(a:number,b:number,h:number)=>at(u+a,b,top(u,b)+h);
    const A=q(-half,v,lo),B=q(half,v,lo),C=q(half,w,lo),D=q(-half,w,lo);
    const E=q(-half,v,hi),F=q(half,v,hi),G=q(half,w,hi),J=q(-half,w,hi);
    m.quad(A,B,F,E);m.quad(B,C,G,F);m.quad(C,D,J,G);
    m.quad(D,A,E,J);m.quad(E,F,G,J);m.quad(A,D,C,B);
  }
  for(let i=1;i<span.length;i++){
    const a=span[i-1],b=span[i];
    const cross=(u:number,v:number,dy=0)=>at(u,v,top(u,v)+dy);
    for(let j=0;j<6;j++){
      const l=far+(near-far)*j/6,r=far+(near-far)*(j+1)/6;
      roof.quad(cross(a,l),cross(b,l),cross(b,r),cross(a,r));
      rail.quad(cross(a,l-.019,.009),cross(a,l+.019,.009),cross(b,l+.019,.009),cross(b,l-.019,.009));
      crossbar(rail,b,l,r,.047,-.126,.015);
      if(i===1){
        crossbar(rail,a,l,r,.042,-.126,.015);
        sides.quad(at(a,l,sill(a,l)+.023),cross(a,l,-.096),cross(a,r,-.096),at(a,r,sill(a,r)+.023));
      }
      if(i%2===0)crossbar(duct,(a+b)*.5,l+(j===0?.17:0),r-(j===5?.17:0),.036,-.108,-.041);
    }
    for(const v of [far,near]){
      const lower=(u:number,d=0)=>at(u,v,sill(u,v)+d);
      low.tint=[.88,.831,.739];
      low.quad(at(a,v,y(a,v)-.165),lower(a),lower(b),at(b,v,y(b,v)-.165));
      const coping=(u:number,d:number,h:number)=>at(u,v+d,sill(u,v)+h);
      edge.quad(coping(a,-.11,.026),coping(b,-.11,.026),coping(b,.11,.026),coping(a,.11,.026));
      for(const k of [-.11,.11])edge.quad(coping(a,k,-.055),coping(b,k,-.055),coping(b,k,.026),coping(a,k,.026));
      sides.quad(lower(a,.009),cross(a,v,-.089),cross(b,v,-.089),lower(b,.009));
      beam(rail,b-.046,v-.065,b+.046,v+.065,sill(b,v),top(b,v));
      for(const k of [-.063,.063]){
        const q=(u:number,f:number)=>at(u,v+k,top(u,v)+f);
        rail.quad(q(a,-.139),q(b,-.139),q(b,.025),q(a,.025));
      }
      if(i%3===0&&b>10&&b<25){
        const c=v+(v>0?-.225:.225);
        beam(duct,b-.34,c-.046,b+.34,c+.046,y(b,c)+.84,y(b,c)+.965);
      }
    }
  }
  beam(low,front,far,front+.109,near,y(front,0)-.165,sill(front,0));
  beam(edge,front-.028,far-.1,front+.14,near+.1,sill(front,0)-.044,sill(front,0)+.021);
  beam(rail,front,far,front+.082,near,sill(front,0)+.021,sill(front,0)+.081);
  for(let k=0;k<=6;k++){
    const v=far+(near-far)*k/6;
    beam(rail,front-.027,v-.026,front+.04,v+.026,sill(front,v)+.052,top(front,v)-.092);
  }
  // A solid return on each side. The crossbar is wholly overhead.
  for(const v of [far,near]){
    const w=v>0?near+.118:far-.118;
    beam(portal,end-.169,w-.134,end+.087,w+.134,y(end,v)-.204,y(end,v)+4.965);
    beam(portal,end-.127,v-.07,end+.244,v+.07,y(end,v)-.166,y(end,v)+4.96);
  }
  beam(lintel,end-.15,far-.08,end+.316,near+.08,y(end,0)+4.284,y(end,0)+4.965);
  // Visible top of the ramp only. The underground portion is not excavated.
  for(let j=0;j<21;j++){
    const a=front+.136+j*1.065,b=a+1.065;
    const t=(u:number,v:number)=>at(u,v,y(u,v)+.209+.006*(u-front));
    inside.quad(t(a,far+.09),t(b,far+.09),t(b,near-.09),t(a,near-.09));
    for(const v of [far+.29,near-.29]){
      const q=(u:number,h:number)=>at(u,v,y(u,v)+.213+.006*(u-front)+h);
      supports.add(q(a,.068),q(b,.068),.069);
      if(j%2===0)edge.quad(q(a,-.025),q(a,.121),q(b,.121),q(b,-.025));
    }
  }
  frame??=new THREE.MeshStandardMaterial({color:0x4a4c44,metalness:.44,roughness:.47,side:THREE.DoubleSide});
  glass??=new THREE.MeshStandardMaterial({color:0xbdd0be,transparent:true,opacity:.246,roughness:.235,
    metalness:.29,depthWrite:false,side:THREE.DoubleSide});
  roofGlass??=new THREE.MeshStandardMaterial({color:0xabc2bd,transparent:true,opacity:.565,roughness:.31,
    metalness:.23,depthWrite:false,side:THREE.DoubleSide});
  glass.forceSinglePass=roofGlass.forceSinglePass=true;
  low.put(g,'estate-20-parking-sill',mat.cut,true);
  edge.put(g,'estate-20-coping',mat.kerb);
  rail.put(g,'estate-20-roof-frame',frame,true);
  inside.put(g,'estate-20-ramp-apron',mat.turn);
  portal.put(g,'estate-20-return',mat.cut,true);
  lintel.put(g,'estate-20-head',mat.cut,true);
  duct.put(g,'estate-20-ceiling',mat.steel);
  supports.put(g,'maple-ramp-kerb',mat.tie);
  const side=sides.put(g,'estate-20-parking-glass',glass);
  const topPane=roof.put(g,'estate-20-parking-canopy',roofGlass);
  if(side)side.renderOrder=3;
  if(topPane)topPane.renderOrder=2;
}

// Narrow columnar specimens beneath the canopy, compared from the two ends.
// Width, pitch and the obscured stems are estimates, in metres.
export const row=[[3.43,2.4],[7.8,2.62],[11.99,2.4],[16.29,2.83],[17.67,2.45],
  [20.95,3.19],[22.36,3.17],[23.74,2.02]];
let fronds:THREE.MeshStandardMaterial|undefined,petals:THREE.MeshStandardMaterial|undefined;
export function mapleConifers(g:THREE.Group,H:H,xy:XY,blocked:(x:number,z:number,r:number)=>boolean){
  const stems=new Rods(),tips=new Patch(),tuft=new Patch();
  const pos:number[]=[],uv:number[]=[],colors:number[]=[];
  const specimens:number[][]=[];
  for(const [u,v,h,r]of [...row.map(([a,b])=>[a,5.155,b,.425]),[10.52,12.52,1.96,.265]]){
    const [x,z]=xy(u,v);
    if(blocked(x,z,r))continue;
    specimens.push([x,z,r,h]);
    const base=H(x,z)+.165;
    stems.add([x,base-.18,z],[x,base+.78*h,z],.034);
    for(let i=0;i<23;i++){
      const t=i/23;
      const width=r*(.76+.235*Math.sin(Math.PI*t))*(1-.9*t*t);
      for(let j=0;j<7;j++){
        const a=j*2*Math.PI/7+i*2.39996+u;
        const co=Math.cos(a),si=Math.sin(a);
        const wide=width*(.82+.082*Math.cos(j*13.08+a));
        const y=base+h*(.098+.786*t+.022*Math.sin(i+3*a));
        const lift=Math.min(base+h-y,h*(.119+.038*Math.sin(a*3.3)));
        const point=(d:number,w:number,l:number):V=>[x+co*d-si*w,y+l,z+si*d+co*w];
        const a0=point(.07*wide,-.41*wide,0),a1=point(.05*wide,.41*wide,.01);
        const b0=point(wide,-.52*wide,lift),b1=point(wide,.52*wide,lift*.91);
        pos.push(...a0,...a1,...b1,...a0,...b1,...b0);
        uv.push(0,0,1,0,1,1,0,0,1,1,0,1);
        const ao=.7+.25*t+.13*Math.sin(3*a);
        for(const q of [.44,.44,1,.44,1,1])colors.push(.76*q*ao,1.47*q*ao,1.17*q*ao);
      }
    }
  }
  if(pos.length){
    if(!fronds){
      const map=new THREE.TextureLoader().load('/plant-models/pine/textures/leaves_2.png');
      map.colorSpace=THREE.SRGBColorSpace;
      fronds=new THREE.MeshStandardMaterial({map,side:THREE.DoubleSide,roughness:.89,vertexColors:true,alphaTest:.294,alphaToCoverage:true});
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    geo.computeVertexNormals();
    const mesh=new THREE.Mesh(geo,fronds);
    mesh.name='maple-cypress';
    mesh.castShadow=mesh.receiveShadow=true;
    g.add(mesh);
    stems.put(g,'maple-cypress-stem',gardenMaterials().tie);
  }
  // The low grassy edge is continuous in 139° 000 and 060. Only the two
  // photographed patches of white-flowering shrubs receive visible blooms.
  for(let i=0;i<695;i++){
    const u=9.64+i*.0234,v=5.51+.101*Math.sin(9.31*i);
    const [x,z]=xy(u,v);
    if(blocked(x,z,.066))continue;
    const y=H(x,z)+.146;
    for(let j=0;j<4;j++){
      const a=i*1.345+1.61*j;
      tuft.tri([x-.017,y,z-.012],[x+.013,y,z+.011],
        [x+.062*Math.sin(a),y+.194+.055*Math.sin(a*1.28),z+.061*Math.cos(a)]);
    }
  }
  for(const u of [14.16,14.63,15.1,18.39,18.86,19.33,19.8,24.97,25.44]){
    const [x,z]=xy(u,5.18);
    if(blocked(x,z,.41))continue;
    const y=H(x,z)+.17+.63+.14*Math.sin(u*2.23);
    for(let i=0;i<9;i++){
      const a=u*13.9+2.4*i,r=.115+.031*i;
      const X=x+Math.sin(a)*r,Z=z+Math.cos(a)*r;
      const Y=y-.13*(r/.4)**2;
      for(let j=0;j<9;j++){
        const b=a+2.4*j,w=.006*j,l=X+Math.cos(b)*w,m=Z+Math.sin(b)*w;
        tips.tri([l-.022,Y-w,m],[l+.021,Y-w,m],[l,Y+.021-w,m+.024]);
        tips.tri([l,Y+.017-w,m-.019],[l,Y-w,m+.017],[l+.025,Y-w,m]);
      }
    }
  }
  petals??=new THREE.MeshStandardMaterial({color:0xefe9cc,roughness:.79,side:THREE.DoubleSide});
  tuft.put(g,'maple-verge',gardenMaterials().grass);
  tips.put(g,'maple-blossoms',petals);
  g.userData.mapleConifers=specimens;
  return specimens.length;
}
