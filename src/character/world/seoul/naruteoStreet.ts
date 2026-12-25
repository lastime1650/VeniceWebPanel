import {churchFront} from './naruteoChurch';
import {maplePlayground} from './naruteoPlay';
import * as THREE from 'three';
import { trafficPart } from './trafficSurfaces';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {dx,dz,naruteoPoint as xy,naruteoFrame,naruteoPlanted} from './naruteoSurvey';
import {deckAsphalt,streetPaint} from './roads';
import {applyCut} from './cuts';

// 2026-07-01, panorama yIxf-oWXsN6rhRu1FDFjUw. See naruteo-plan.md.
// Ground heights are the two triangles of the same grid as the road mesh.
type Height=(x:number,z:number)=>number;
type Ink={quad(p:number[][],color:THREE.Color):void};
type Own=(x:number,z:number)=>boolean;
const white=new THREE.Color(0xe1e0da),yellow=new THREE.Color(0xe2b335);
const red=new THREE.Color().setRGB(2.65,.41,.31);
const ash=new THREE.Color().setRGB(1.04,1.0,.87);
let asphalt:THREE.MeshStandardMaterial,stencils:THREE.MeshStandardMaterial;
const colors=new Map<number,THREE.MeshStandardMaterial>();
function finish(color:number,metalness=0){
  let m=colors.get(color);
  if(m)return m;
  m=new THREE.MeshStandardMaterial({color,roughness:metalness?.42:.79,metalness});
  colors.set(color,m);return m;
}
function surface(){
  if(asphalt)return asphalt;
  const m=deckAsphalt();m.vertexColors=true;
  m.polygonOffsetFactor=-3;m.polygonOffsetUnits=-3;
  return asphalt=applyCut(m);
}
// Three paint stencils and a directional arrow. Only the shape comes from
// the alpha mask. Grain, colour, wear and shadow response use streetPaint.
function markings(){
  if(stencils)return stencils;
  const el=document.createElement('canvas');el.width=512;el.height=2048;
  const ctx=el.getContext('2d')!;
  ctx.fillStyle='black';ctx.fillRect(0,0,512,2048);
  ctx.fillStyle=ctx.strokeStyle='white';ctx.textAlign='center';ctx.textBaseline='middle';
  ['어린이','보호구역'].forEach((t,i)=>{
    ctx.save();ctx.translate(256,256+i*512);ctx.scale(1,2.85);
    ctx.font='900 158px "Malgun Gothic",sans-serif';ctx.fillText(t,0,0,490);ctx.restore();
  });
  ctx.beginPath();ctx.arc(256,1280,231,0,Math.PI*2);ctx.lineWidth=30;ctx.stroke();
  ctx.font='bold 282px Arial';ctx.fillText('30',256,1298,361);
  ctx.beginPath();
  for(const [x,y] of [[256,1555],[460,1755],[305,1715],[305,2015],[207,2015],[207,1715],[52,1755]])ctx.lineTo(x,y);
  ctx.closePath();ctx.fill();
  const m=streetPaint();m.alphaMap=new THREE.CanvasTexture(el);m.alphaMap.anisotropy=8;
  m.alphaTest=.48;m.polygonOffsetUnits=-8;m.polygonOffsetFactor=-8;
  return stencils=applyCut(m);
}
class Strip {
  pos:number[]=[];rgb:number[]=[];uv:number[]=[];idx:number[]=[];
  patch(p:number[],color:THREE.Color,a:number,b:number){
    this.pos.push(...p);this.rgb.push(color.r,color.g,color.b);this.uv.push(a,b);
  }
  finish(g:THREE.Group,mat:()=>THREE.Material,name:string){
    if(!this.idx.length)return;
    const o=new THREE.BufferGeometry();
    o.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));
    o.setAttribute('color',new THREE.Float32BufferAttribute(this.rgb,3));
    o.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    o.setIndex(this.idx);o.computeVertexNormals();o.computeBoundingSphere();
    const mesh=new THREE.Mesh(o,mat());mesh.name=name;mesh.receiveShadow=true;g.add(mesh);
  }
}
const shift=(s:number)=>Math.max(0,Math.min(1,(-s-5)/14))*.63-Math.max(0,s-36)*.031;
const center=(s:number)=>-5.37+shift(s);
// Keep both paint edges inside the measured kerbs at the two narrow sections.
const rightEdge=(s:number)=>.69+shift(s)-.13*Math.min(1,Math.max(0,(-26-s)/3));
const leftEdge=(s:number)=>-8.47+shift(s)+.14*Math.max(0,1-Math.abs(s+15.6)/3);
const lane=(s:number,i:number)=>center(s)+[-1.55,1.62,4.5][i];
export function addNaruteoStreet(b:Ink,g:THREE.Group,H:Height,owns:Own){
  const p=(s:number,u:number,lift:number)=>{
    const [x,z]=xy(s,u);return [x,H(x,z)+lift,z];
  };
  const base=new Strip(),symbols=new Strip();
  function face(s:number,t:number,u0:number,u1:number,v0:number,v1:number,c:THREE.Color,h=.118){
    if(owns(...xy((s+t)/2,(u0+u1+v0+v1)/4)))
      b.quad([p(s,u0,h),p(s,u1,h),p(t,v1,h),p(t,v0,h)],c);
  }
  function line(s:number,t:number,u:(d:number)=>number,w:number,color:THREE.Color){
    const n=Math.ceil((t-s)/.55);
    for(let i=0;i<n;i++){
      const a=s+(t-s)*i/n,e=s+(t-s)*(i+1)/n;
      face(a,e,u(a)-w/2,u(a)+w/2,u(e)-w/2,u(e)+w/2,color);
    }
  }
  function pave(s:number,t:number,l:(s:number)=>number,r:(s:number)=>number,h:number,c:THREE.Color,code=-1,flip=false){
    const buf=code<0?base:symbols,n=Math.ceil((t-s)/.5),m=Math.ceil((r(s)-l(s))/.5);
    for(let i=0;i<n;i++)for(let j=0;j<m;j++){
      const mid=s+(t-s)*(i+.5)/n;
      if(!owns(...xy(mid,l(mid)+(r(mid)-l(mid))*(j+.5)/m)))continue;
      const k=buf.pos.length/3;
      for(const [a,d] of [[i,j],[i,j+1],[i+1,j+1],[i+1,j]]){
        const y=a/n,x=d/m,v=s+(t-s)*y;
        buf.patch(p(v,l(v)+(r(v)-l(v))*x,h),c,flip?1-x:x,(3-code+(flip?1-y:y))/4);
      }
      buf.idx.push(k,k+1,k+2,k,k+2,k+3);
    }
  }
  // The old HD layer here has only municipal crossings, no recorded lane marks.
  for(let i=-12;i<=15;i++)pave(i*1.32,i*1.32+.65,leftEdge,rightEdge,.108,red);
  for(const [s,t] of [[-33,-27],[21,38]])pave(s,t,leftEdge,rightEdge,.108,red);
  for(const [s,t] of [[-34,-28],[-20,13],[22,41]])line(s,t,leftEdge,.14,yellow);
  line(-34,41,rightEdge,.15,yellow);
  for(const u of [-.19,.19])line(-34,41,s=>center(s)+u,.13,yellow);
  for(const [s,t] of [[-34,-30],[-26,-23],[-19,-16],[-4,-1],[1.7,4.45],[7.7,10.7],[13.7,16.7],[19.7,22.7],[32,40]])
    line(s,t,d=>center(d)+3.09,.142,white);
  // Symbols are read in each lane's own direction.
  const mark=(s:number,i:number,code:number,w:number,L:number)=>{
    pave(s-L/2,s+L/2,d=>lane(d,i)-w/2,d=>lane(d,i)+w/2,.123,white,code,i===0);
  };
  for(const i of [1,2]){
    for(const start of [-5.52,24.95]){
      mark(start,i,0,2.5,2.23);mark(start-2.9*(start<0?1:-1),i,1,2.54,2.26);
      if(start<0)mark(-12.1,i,2,2.16,3.05);
    }
    const d=5.5,u=lane(d,i);
    for(const side of [-1,1])for(const dir of [-1,1]){
      line(d+(dir<0?-1.45:0),d+(dir<0?0:1.45),x=>u+side*(1-Math.abs(x-d)/1.45)*.58,.18,white);
    }
    mark(34,i,3,.93,3.4);
  }
  mark(-3.1,0,0,2.42,2.2);mark(-6,0,1,2.46,2.2);mark(-13,0,3,.99,3.3);
  // The red path meets the new development's planted strip. The old kerb
  // widens at the driveway to the south. Avoid projecting over its drop.
  pave(-5.4,35.6,()=>1.46,()=>2.78,.27,red);
  pave(-31,-20,()=>2.05,()=>3.34,.27,red);
  // Narrow concrete planting border on the far side of the red path.
  pave(-5.25,34.3,()=>2.78,()=>2.94,.276,ash);
  base.finish(g,surface,'hd-naruteo-pavement');symbols.finish(g,markings,'hd-naruteo-words');
  addFurniture(g,p,owns);
  if(owns(...xy(.25,17)))maplePlayground(g,H);
  if(owns(-9039,-866))churchFront(g,H);
}
type GroundPoint=(s:number,u:number,y:number)=>number[];
const panels=new Map<string,THREE.MeshStandardMaterial>();
function panel(key:'school'|'speed'|'limit'){
  const prev=panels.get(key);if(prev)return prev;
  const c=document.createElement('canvas');c.width=512;c.height=key==='school'?100:512;
  const a=c.getContext('2d')!;a.textAlign='center';a.textBaseline='middle';
  if(key==='speed'){
    for(const [radius,color]of[[255,'#bf2930'],[214,'#f6f4f0']]as const){
      a.beginPath();a.arc(256,256,radius,0,2*Math.PI);a.fillStyle=color;a.fill();
    }
    a.fillStyle='#222';a.font='bold 274px Arial';a.fillText('30',256,275);
  }else if(key==='school'){
    a.fillStyle='#d9d9d7';a.fillRect(0,0,512,100);a.fillStyle='#27272d';
    a.font='bold 66px "Malgun Gothic",sans-serif';a.fillText('어 린 이 보 호 구 역',256,51,490);
  }else{
    a.fillStyle='#e7a523';a.fillRect(0,0,512,512);a.fillStyle='#eeede8';a.fillRect(0,417,512,95);
    a.fillStyle='#24211b';a.fillRect(105,41,305,125);a.strokeStyle='#fff';a.lineWidth=12;a.beginPath();a.arc(254,102,41,0,Math.PI*2);a.stroke();
    a.font='bold 123px "Malgun Gothic",sans-serif';a.fillText('단속중',256,262,428);
    a.font='bold 45px Arial';a.fillText('Photo enforcement',256,364,410);
    a.font='bold 80px Arial';a.fillText('150m',256,470);
  }
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;
  const m=new THREE.MeshStandardMaterial({map:t,roughness:.61,alphaTest:.45});
  panels.set(key,m);return m;
}
function addFurniture(g:THREE.Group,p:GroundPoint,owns:Own){
  const batches=new Map<THREE.Material,THREE.BufferGeometry[]>();
  const put=(m:THREE.Material,geo:THREE.BufferGeometry)=>{
    const arr=batches.get(m)??[];arr.push(geo);batches.set(m,arr);
  };
  const up=new THREE.Vector3(0,1,0);
  const pipe=(m:THREE.Material,r:number,a:number[],b:number[])=>{
    const v=new THREE.Vector3().fromArray(a),w=new THREE.Vector3().fromArray(b).sub(v);
    const length=w.length();v.addScaledVector(w,.5);
    put(m,new THREE.CylinderGeometry(r,r,length,10).applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(up,w.normalize())).translate(v.x,v.y,v.z));
  };
  const steel=finish(0xa8aaa8,.61),dark=finish(0x433e3b,.36),amber=finish(0xcf5132),silver=finish(0xe7ddd2,.28);
  // Flexible median posts. Bases and reflective sleeves sit on the centre stripe gap.
  for(let i=0;i<12;i++){
    const s=-2.35+i*1.94,u=center(s);
    if(!owns(...xy(s,u)))continue;
    const at=(h:number)=>p(s,u,.10+h);
    pipe(dark,.109,at(.002),at(.036));pipe(amber,.042,at(.036),at(.724));
    for(const h of [.508,.604])pipe(silver,.043,at(h),at(h+.052));
  }
  const rail=(start:number,end:number,u:number,n:number)=>{
    const step=(end-start)/n,point=(s:number,y:number)=>p(s,u,.26+y);
    for(let i=0;i<=n;i++){
      const s=start+i*step;
      if(owns(...xy(s,u))){
        pipe(steel,.033,point(s,-.005),point(s,.792));
        pipe(dark,.067,point(s,0),point(s,.025));
        pipe(steel,.033,point(s,.792),point(s,.838));
      }
      if(i===n||!owns(...xy(s+step/2,u)))continue;
      for(const h of [.363,.815])pipe(steel,h>.5?.03:.018,point(s,h),point(s+step,h));
      if(i%3===1){
        const yaw=Math.atan2(dz,-dx),[x,y,z]=point(s+step/2,.679);
        put(panel('school'),new THREE.PlaneGeometry(.72,.14).rotateY(yaw).translate(x+dz*.037,y,z-dx*.037));
      }
    }
  };
  rail(-4.81,33.58,1.29,19);
  // Two roadside markers visible to outbound traffic at the kindergarten.
  if(owns(...xy(-2.93,-10.17))){
    const at=(h:number)=>p(-2.93,-10.17,.26+h);
    pipe(dark,.053,at(-.01),at(4.34));pipe(steel,.099,at(.005),at(.19));
    const attach=(key:'speed'|'limit',h:number,w:number,L:number)=>{
      const [x,y,z]=at(h);
      put(steel,new THREE.BoxGeometry(w*.65,L*.66,.06).rotateY(Math.atan2(dx,dz)).translate(x,y,z));
      const geo=key==='speed'?new THREE.CircleGeometry(w/2,42):new THREE.PlaneGeometry(w,L);
      put(panel(key),geo.rotateY(Math.atan2(dx,dz)).translate(x+dx*.054,y,z+dz*.054));
    };
    attach('speed',4.01,.685,.685);attach('limit',3.21,.54,.76);
  }
  // New row of street trees tied back to untreated timber tripods.
  for(const [x,z] of naruteoPlanted){
    if(!owns(x,z))continue;
    const [s,u]=naruteoFrame(x,z);
    for(const d of [0,Math.PI*.667,Math.PI*1.333]){
      pipe(finish(0x846446),.039,p(s+.79*Math.cos(d),u+.39*Math.sin(d),.246),p(s+.065*Math.cos(d),u+.065*Math.sin(d),2.01));
    }
    pipe(dark,.124,p(s,u,1.867),p(s,u,1.955));
  }
  for(const [mat,geos]of batches){
    const geo=mergeGeometries(geos,false);
    geos.forEach(o=>o.dispose());
    trafficPart(geo,mat,mat===steel?'steel':mat===amber?'delineator':mat===silver?'reflector':
      mat===dark?'darkPaint':mat===finish(0x846446)?'wood':'print');
    const m=new THREE.Mesh(geo,mat);m.name='hd-naruteo-furniture';m.castShadow=m.receiveShadow=true;g.add(m);
  }
  shrubBed(g,p,owns);
}
let leaves:THREE.MeshStandardMaterial;
function leafMaterial(){
  if(leaves)return leaves;
  const loader=new THREE.TextureLoader();
  const t=loader.load('/plant-models/shrub_04/textures/shrub_04_diff_1k.png');
  t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;
  const normalMap=loader.load('/plant-models/shrub_04/textures/shrub_04_nor_gl_1k.jpg');
  leaves=new THREE.MeshStandardMaterial({map:t,normalMap,roughness:.83,vertexColors:true,side:THREE.DoubleSide,alphaTest:.46});
  return leaves;
}
// Individual leaves on the observed continuous hedge. Only the internal leaf
// distribution is sampled. Atlas windows are from shrub_04/leaves.json (CC0).
function shrubBed(g:THREE.Group,p:GroundPoint,owns:Own){
  const pos:number[]=[],uv:number[]=[],rgb:number[]=[],idx:number[]=[],stem:THREE.BufferGeometry[]=[];
  const rects=[[.5303,.6162,.6104,.92285],[.13184,.68066,.22363,.89941],[.13867,.3291,.26074,.58301]];
  let seed=72861;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for(let i=0;i<144;i++){
    const s=-5+i*.262,u=3.331+.061*Math.sin(i*.71);
    if(!owns(...xy(s,u)))continue;
    const h=.59+.088*Math.sin(i*.265)+(s>10&&s<19?.24:0);
    const [x,y,z]=p(s,u,.251);
    const core=new THREE.IcosahedronGeometry(1,1).scale(.218,h*.395,.206).translate(x,y+h*.57,z);
    stem.push(core);
    for(let a=0;a<167;a++){
      const phi=rand()*Math.PI*2,sin=Math.sin(phi),cos=Math.cos(phi),height=rand()*.96+.09;
      const r=.3*Math.sqrt(Math.max(.07,1-(height-.57)**2*3.6))*(.88+rand()*.51);
      const L=.083+.067*rand(),R=L*(.29+.19*rand());
      const u0=x+r*cos,v0=z+r*sin,k=pos.length/3;
      const [left,bottom,right,top]=rects[a%3],tint=.66+rand()*.56;
      for(const [l,m] of [[-1,0],[1,0],[1,1],[-1,1]]){
        pos.push(u0-sin*l*R+cos*L*m*.6,y+h*height+L*m*.8,v0+cos*l*R+sin*L*m*.6);
        uv.push(l<0?left:right,m===0?bottom:top);
        rgb.push(.29*tint,.67*tint,.27*tint);
      }
      idx.push(k,k+1,k+2,k,k+2,k+3);
    }
  }
  if(!idx.length)return;
  const geo=new THREE.BufferGeometry();
  for(const [key,data,n]of [['position',pos,3],['uv',uv,2],['color',rgb,3]] as const)
    geo.setAttribute(key,new THREE.Float32BufferAttribute(data,n));
  geo.setIndex(idx);geo.computeVertexNormals();
  const bush=new THREE.Mesh(geo,leafMaterial());
  const core=new THREE.Mesh(mergeGeometries(stem,false),finish(0x2e431c));stem.forEach(q=>q.dispose());
  for(const o of [bush,core]){o.name='hd-naruteo-hedge';o.castShadow=o.receiveShadow=true;g.add(o);}
}
