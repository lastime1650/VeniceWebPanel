import * as THREE from 'three';
import { trafficPart } from './trafficSurfaces';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyCut } from './cuts';
import { getSigMats } from './hdFacilities';
import { deckAsphalt,streetPaint } from './roads';
import { formAsset,treeField,type FieldTree } from './treeModels';
import { approachShapes,approachProfiles } from './estateApproachData';
import { districtWorks } from './estateApproachDistricts';
import { trim28, trim95 } from './estateCornersPlan';
import { pbrMaterial } from '../../render/realism';

// Survey record and constraints: refs/residence/approach-plan.md.
// Snap in the existing HD distance field. The same 200 m chunk on either
// side sees the *whole* ring, including the 13 m HD sampling margin.
type Height=(x:number,z:number)=>number;
type Frame=[number,number,number,number];
type F=(s:number)=>number;
type V=[number,number];
const stations:Record<number,Frame>={
  1:[-4761.40277326,-10727.7678486,.872,.489],
  6:[1969.82451744,-2392.489638,.301,-.954],
  16:[-11152.068,1369.263,.917,-.399],
  24:[2242.10274966,-2263.4166078,.30235743,-.95319462],
  42:[4913.50448886,-6743.4991362,1,0]
};
for(const rec of districtWorks)stations[rec.id]=rec.at;
const sites=Object.entries(approachShapes).map(([key,shape])=>{
  let xmin=Infinity,xmax=-Infinity,zmin=Infinity,zmax=-Infinity;
  function store(r:number[]){
    for(let i=0;i<r.length;i+=2){
      xmin=Math.min(xmin,r[i]);xmax=Math.max(xmax,r[i]);
      zmin=Math.min(zmin,r[i+1]);zmax=Math.max(zmax,r[i+1]);
    }
    return new Float32Array(r);
  }
  const carr=shape.carr.map(pg=>pg.map(store)),walk=shape.walk.map(pg=>pg.map(store));
  return {id:+key,carr,walk,near:(x:number,z:number,w:number,pad:number)=>
    xmin<=x+w+pad&&xmax>=x-pad&&zmin<=z+w+pad&&zmax>=z-pad};
});
export function estateApproachRings(x0:number,z0:number,carr:Float32Array[][],walk:Float32Array[][]){
  for(const site of sites)if(site.near(x0,z0,200,16)){
    carr.push(...site.carr);walk.push(...site.walk);
  }
}
/** These sites have a confirmed footway on a former driveway.
 * Override the ground mask only inside the verified new walk.
 * Existing ground roads and all overhead decks retain their own fields. */
export function reclaimApproachWalk(x0:number,z0:number,inC:Uint8Array,inW:Uint8Array,
  fill:(rings:Float32Array[],mask:Uint8Array)=>void){
  for(const site of sites){
    if((site.id!==120&&site.id!==26&&site.id!==145&&site.id!==146&&site.id!==149)||!site.near(x0,z0,200,16))continue;
    const restore=new Uint8Array(inW.length);
    for(const polygon of site.walk)fill(polygon,restore);
    for(let k=0;k<restore.length;k++)if(restore[k]){inC[k]=0;inW[k]=1;}
  }
}
// A kerb can pass closer than one sample to the edge of a chunk. If the
// first pavement sample is in the next chunk, the 14× no-pavement slope
// would reach one side of a *shared* edge only. Use the common distance of
// the two source boundaries, exclusively on their painted road side.
export function blendApproachEdge(x0:number,z0:number,d:Float32Array,w:Float32Array,px:Uint8Array){
  function distance(x:number,z:number,rings:Float32Array[][]){
    let best=2;
    for(const poly of rings)for(const r of poly){
      for(let i=0,j=r.length-2;i<r.length;j=i,i+=2){
        const a=r[j],b=r[j+1],p=r[i]-a,q=r[i+1]-b;
        if(x<Math.min(a,a+p)-best||x>Math.max(a,a+p)+best||
           z<Math.min(b,b+q)-best||z>Math.max(b,b+q)+best)continue;
        const t=Math.max(0,Math.min(1,((x-a)*p+(z-b)*q)/(p*p+q*q||1)));
        best=Math.min(best,Math.hypot(x-a-t*p,z-b-t*q));
      }
    }
    return best;
  }
  for(const site of sites){
    if(!site.carr.length||!site.near(x0,z0,200,2))continue;
    function snap(i:number,j:number){
      const k=j*201+i,v=w[k];
      if(d[k]>=v-.08||v>=0||v< -1.6)return;
      const x=x0+i,z=z0+j;
      if(Math.abs(distance(x,z,site.carr)+v)>.008||Math.abs(distance(x,z,site.walk)+v)>.008)return;
      d[k]=v;px[k]=Math.round((v+6)*255/16);
    }
    for(let i=0;i<=200;i++){snap(i,0);snap(i,200);snap(0,i);snap(200,i);}
  }
}
// Only the superseded stripe groups in the original Seoul A004 layer.
export function oldApproachZebra(x:number,z:number){
  // The two pre-redevelopment crossings on Imun-ro now run through
  // the centre of the rebuilt intersection. Keep every other A004 row.
  if(x> -4703&&x< -4686&&z> -10692&&z< -10670){
    const [a,b,c,d]=stations[1];
    const u=(x-a)*c+(z-b)*d,v=(z-b)*c-(x-a)*d;
    return (u>69.55&&u<80.77&&v>-.14&&v<6.86)||(u>87.52&&u<91.81&&v>4&&v<14.19);
  }
  if(x> -2782&&x< -2774&&z> -10993&&z< -10979){
    const [a,b,c,d]=stations[94];
    const u=(x-a)*c+(z-b)*d,v=(z-b)*c-(x-a)*d;
    return (Math.abs(u+4.59)<.15||Math.abs(u+1.36)<.15)&&v> -2.47&&v<8.92;
  }
  if(x>3329&&x<3353&&z> -5489&&z< -5473){
    const [a,b,c,d]=stations[71];
    const u=(x-a)*c+(z-b)*d,v=(z-b)*c-(x-a)*d;
    return Math.abs(u+18.54)<.27&&v> -2.99&&v<8.01;
  }
  if(x> -6525&&x< -6508&&z> -16981&&z< -16961){
    const [a,b,c,d]=stations[54];
    const u=(x-a)*c+(z-b)*d,v=(z-b)*c-(x-a)*d;
    return Math.abs(u-8.03)<.37&&v> -5.05&&v<3.59;
  }
  if(x<1940||x>2260||z< -2410||z> -2200)return false;
  const n=x<2100?6:24,[a,b,c,d]=stations[n];
  const u=(x-a)*c+(z-b)*d,v=(z-b)*c-(x-a)*d;
  return n===6?Math.abs(u+9.71)<.14&&v> -8&&v<6.05:Math.abs(u+27.36)<.29&&v> -10.48&&v<4.7;
}
// Clip the closing kerb across the two hand-surveyed driveways only.
// Wangsan-ro 28-gil. The old edge is still valid outside the two fire
// access aprons. It has exactly one vertex inside, at station -5.306 m.
// Keep both outer pieces rather than deleting 79 m of surveyed kerb.
export function trimApproachKerb(ax:number,az:number,bx:number,bz:number):[number,number,number,number]|false|undefined{
  if(ax> -18241&&ax< -18190&&az> -11169&&az< -11137)return trim28(ax,az,bx,bz);
  if(ax> -26272&&ax< -26252&&az> -6255&&az< -6252)return trim95(ax,az,bx,bz);
  if(ax< -6720||ax> -6709||az< -8302||az> -8205||bx< -6720||bx> -6709||bz< -8302||bz> -8205)return;
  const q=Math.hypot(.35,7.5),c=.35/q,s=7.5/q;
  const u=(ax+6723.04)*c-(az+8249.2)*s,v=(bx+6723.04)*c-(bz+8249.2)*s;
  if(Math.abs((ax+6723.04)*s+(az+8249.2)*c-7.58)>.18||Math.abs((bx+6723.04)*s+(bz+8249.2)*c-7.58)>.18)return;
  const lo=-10.55,hi=19.49,first=u>lo&&u<hi,last=v>lo&&v<hi;
  if(!first&&!last)return;
  if(first&&last)return false;
  const cut=(first?v:u)<lo?lo:hi,t=(cut-u)/(v-u);
  const x=ax+t*(bx-ax),z=az+t*(bz-az);
  return first?[x,z,bx,bz]:[ax,az,x,z];
}
// The stone gate slabs and side kerbs are provided by estateCourt.
export function approachPortal(x:number,z:number){
  if(x> -4826&&x< -4768&&z> -10782&&z< -10708){
    const [a,b,c,d]=stations[1],s=(x-a)*c+(z-b)*d,v=(z-b)*c-(x-a)*d;
    return (s> -45.19&&s< -33.93&&Math.abs(v+21.65+(s+45.7)*.1016)<1.18)||
      (s> -43.19&&s< -35.07&&Math.abs(v-26+(s+43.45)*.0971)<1.18);
  }
  if(x>1947&&x<1972&&z> -2409&&z< -2385){
    const [a,b,c,d]=stations[6],u=(x-a)*c+(z-b)*d,v=(z-b)*c-(x-a)*d;
    return u> -2.59&&u<3.6&&v> -16.58&&v< -14.60;
  }
  if(x< -11157||x> -11128||z<1356||z>1377){
    if(x<2199||x>2226||z< -2270||z> -2232)return false;
    const [u,v,c,s]=stations[24],a=(x-u)*c+(z-v)*s;
    return a> -26.76&&a< -16.74&&Math.abs((z-v)*c-(x-u)*s+26)<1.35;
  }
  const [u,v,c,s]=stations[16],a=(x-u)*c+(z-v)*s;
  return a>9.19&&a<17.36&&Math.abs((z-v)*c-(x-u)*s-2)<1.35;
}
// Do not erect automatic OSM pedestrian panels across the garage ramp or
// in the strip already occupied by a photographed cycle railing.
export function approachFence(x:number,z:number){
  if(x> -8582&&x< -8530&&z> -6003&&z< -5967){
    const [a,b,c,d]=stations[93],u=(x-a)*c+(z-b)*d,v=(z-b)*c-(x-a)*d;
    if(u>=-20.87&&u<=26.54){
      const i=Math.floor(u)+23,profile=approachProfiles[93];
      const edge=profile[i][3]+(profile[i+1][3]-profile[i][3])*(u-Math.floor(u));
      if(v>edge-.27&&v<edge+1.11)return true;
    }
  }
  if(x<1930||x>2280||z< -2462||z> -2194)return false;
  const n=x<2100?6:24,[a,b,c,d]=stations[n],u=(x-a)*c+(z-b)*d,v=(z-b)*c-(x-a)*d;
  return n===6?u>=-44.7&&u<=59.4&&v>=-16.3&&v< -3.4
    :u>=-56.5&&u<=63.8&&v>=-15.1&&v<=9.26;
}

const white=0xe0ded6,yellow=0xe9ae30,amber=0xffb148,red=0xb95b4d,gray=0x545963;
const stencils=['30','○30','↑','↑←','↑→','◇','어린이','보호구역','우회전시','자전거','주  의','종점','기점','진입금지','20','서행','일방통행','주차금지','CCTV','녹화중','보호'];
stencils.push('소방차전용');
const colors=new Map<number,THREE.Color>();
function color(id:number){
  let c=colors.get(id);
  if(!c){c=new THREE.Color(id);colors.set(id,c);}
  return c;
}
let base:THREE.Material,paint:THREE.Material,mask:THREE.Material,form:THREE.Material;
function courtConcrete(){
  if(!form){
    const m=pbrMaterial('wallConcrete',2.89,{normalScale:.59,tint:0xbebcb5});
    m.vertexColors=true;m.side=THREE.DoubleSide;m.userData.shared=true;
    form=applyCut(m);
  }
  return form;
}
function surface(){
  if(!base){
    const m=deckAsphalt();m.vertexColors=true;
    m.polygonOffsetFactor=-3;m.polygonOffsetUnits=-3;base=applyCut(m);
  }
  return base;
}
// Text is drawn locally to a single alpha mask. Lighting, abrasion and fine
// aggregate remain in streetPaint. There is no projected photographic texture.
function symbols(){
  if(mask)return mask;
  const el=document.createElement('canvas');
  el.width=320;el.height=320*stencils.length;
  const ctx=el.getContext('2d')!;
  ctx.fillStyle='#000';ctx.fillRect(0,0,el.width,el.height);
  ctx.fillStyle=ctx.strokeStyle='#fff';ctx.textAlign='center';ctx.textBaseline='middle';
  for(const [i,text]of stencils.entries()){
    ctx.save();ctx.translate(160,i*320+160);ctx.lineWidth=14;
    if(text.startsWith('↑')){
      ctx.beginPath();ctx.moveTo(-18,150);ctx.lineTo(-18,-47);ctx.lineTo(-85,-26);
      ctx.lineTo(0,-152);ctx.lineTo(85,-26);ctx.lineTo(18,-47);ctx.lineTo(18,150);ctx.fill();
      if(text.length>1){
        ctx.scale(text.endsWith('←')?1:-1,1);ctx.beginPath();
        for(const [x,y] of [[0,113],[-85,48],[-91,83],[-148,-12],[-40,-2],[-60,21],[0,68]])ctx.lineTo(x,y);
        ctx.fill();
      }
    }else if(text==='◇'){
      ctx.lineWidth=24;ctx.beginPath();ctx.moveTo(0,-139);ctx.lineTo(137,0);ctx.lineTo(0,139);
      ctx.lineTo(-137,0);ctx.closePath();ctx.stroke();
    }else if(text.endsWith('30')||text==='20'){
      if(i===1){ctx.beginPath();ctx.arc(0,0,144,0,Math.PI*2);ctx.stroke();ctx.scale(1,1.24);}
      else ctx.scale(1,1.54);
      ctx.font='bold 216px Arial';ctx.fillText(text.slice(-2),0,10,i===1?208:296);
    }else{
      const fs=text.includes('  ')?125:text.length===2?140:text.length===3?99:75;
      ctx.scale(1,276/fs);ctx.font='900 '+fs+'px "Malgun Gothic",sans-serif';ctx.fillText(text,0,-1,303);
    }
    ctx.restore();
  }
  const m=streetPaint();m.alphaMap=new THREE.CanvasTexture(el);m.alphaMap.anisotropy=8;
  m.alphaTest=.48;m.polygonOffsetUnits=-8;m.polygonOffsetFactor=-8;
  return mask=applyCut(m);
}
class Layer{
  pos:number[]=[];rgb:number[]=[];uv:number[]=[];idx:number[]=[];
  put(g:THREE.Group,mat:()=>THREE.Material,name:string){
    if(!this.idx.length)return;
    const o=new THREE.BufferGeometry();
    o.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));
    o.setAttribute('color',new THREE.Float32BufferAttribute(this.rgb,3));
    o.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    o.setIndex(this.idx);o.computeVertexNormals();o.computeBoundingSphere();
    const m=new THREE.Mesh(o,mat());m.name=name;m.receiveShadow=true;g.add(m);
  }
}
const fixtures=new Map<number,THREE.MeshStandardMaterial>();
let schoolPlate: THREE.MeshStandardMaterial|undefined;
function schoolEntryPlate(){
  if(schoolPlate)return schoolPlate;
  const bitmap=document.createElement('canvas');bitmap.width=768;bitmap.height=316;
  const ctx=bitmap.getContext('2d')!;
  ctx.fillStyle='#27292a';ctx.fillRect(0,0,768,316);
  ctx.fillStyle='#efa92a';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.font='bold 87px "Malgun Gothic",sans-serif';ctx.fillText('어린이보호구역',384,67,695);
  ctx.fillRect(9,127,750,180);ctx.fillStyle='#24272a';
  ctx.font='900 103px "Malgun Gothic",sans-serif';ctx.fillText('여 기 부 터',481,215,477);
  ctx.fillStyle='#245ba0';ctx.beginPath();ctx.moveTo(124,139);ctx.lineTo(211,290);ctx.lineTo(37,290);ctx.closePath();ctx.fill();
  ctx.lineWidth=8;ctx.strokeStyle='#fafaf8';ctx.lineCap='round';ctx.fillStyle='#fafaf8';
  for(const [x,y,k]of [[112,201,1],[136,213,.78]]){
    ctx.beginPath();ctx.arc(x,y,8*k,0,Math.PI*2);ctx.fill();
    for(const pts of [[0,15,0,42],[-14,32,0,17,14,27],[-14,64,0,42,13,64]]){
      ctx.beginPath();ctx.moveTo(x+pts[0]*k,y+pts[1]*k);
      for(let i=2;i<pts.length;i+=2)ctx.lineTo(x+pts[i]*k,y+pts[i+1]*k);
      ctx.stroke();
    }
  }
  const tex=new THREE.CanvasTexture(bitmap);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=8;
  schoolPlate=applyCut(new THREE.MeshStandardMaterial({map:tex,roughness:.58,metalness:.12}));
  schoolPlate.userData.shared=true;
  return schoolPlate;
}
let limitPlate:THREE.MeshStandardMaterial|undefined;
function speedLimitPlate(){
  if(limitPlate)return limitPlate;
  const el=document.createElement('canvas');el.width=el.height=192;
  const c=el.getContext('2d')!;
  c.fillStyle='#b92922';c.fillRect(0,0,192,192);c.fillStyle='#e9e9e5';
  c.beginPath();c.arc(96,96,79,0,Math.PI*2);c.fill();
  c.fillStyle='#232426';c.textAlign='center';c.textBaseline='middle';
  c.font='bold 108px Arial';c.fillText('30',96,101,135);
  const map=new THREE.CanvasTexture(el);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;
  limitPlate=applyCut(new THREE.MeshStandardMaterial({map,roughness:.67,metalness:.08}));
  limitPlate.userData.shared=true;
  return limitPlate;
}
function fixtureMaterial(id:number){
  let m=fixtures.get(id);
  if(!m){
    const metal=id===gray||id===0x333438,reflector=id===0xcce0e5;
    m=applyCut(new THREE.MeshStandardMaterial({color:id,roughness:reflector?.105:metal?.49:.8,metalness:reflector?.76:metal?.44:.02,
      emissive:id===amber?0xff9409:0,emissiveIntensity:.82}));
    fixtures.set(id,m);
  }
  return m;
}
export class Survey{
  private asphalt=new Layer();private ink=new Layer();private glyph=new Layer();
  private gateRoad=new Layer();private gateWalk=new Layer();
  private retaining=new Layer();
  private parts=new Map<number,THREE.BufferGeometry[]>();
  private lenses=new Map<THREE.Material,THREE.BufferGeometry[]>();
  private trees:Record<string,FieldTree[]>={};
  private plates:THREE.BufferGeometry[]=[];
  private at:Frame;
  private skewRate=0;
  private pivot=0;
  skew(rate=0,d=0){this.skewRate=rate;this.pivot=d;}
  constructor(readonly n:number,readonly H:Height,readonly x0:number,readonly z0:number,readonly size:number){
    this.at=stations[n];
  }
  xy(s:number,d:number):V{
    const [x,z,a,b]=this.at,l=1/(a*a+b*b);
    return [x+(a*s-b*d)*l,z+(b*s+a*d)*l];
  }
  owns(x:number,z:number){return x>=this.x0&&x<this.x0+this.size&&z>=this.z0&&z<this.z0+this.size;}
  line(i:number,shift=0):F{
    const p=approachProfiles[this.n];
    return s=>{
      let a=p[0];
      for(let k=1;k<p.length;k++){
        const b=p[k];
        if(s<=b[0])return a[i]+(b[i]-a[i])*Math.max(0,(s-a[0])/(b[0]-a[0]))+shift;
        a=b;
      }
      return a[i]+shift;
    };
  }
  patch(from:number,to:number,left:F,right:F,c:number,h=.117,code=-1,reverse=false,gate=false){
    const buf=gate?(h<.2?this.gateRoad:this.gateWalk):code>=0?this.glyph:h<.115||h===.269?this.asphalt:this.ink;
    const count=Math.ceil((to-from)/.55),span=Math.ceil(Math.max(right(from)-left(from),right(to)-left(to))/.55);
    // deckAsphalt already supplies the 0.095 grey albedo. Use a tint in
    // linear space instead of multiplying dark sRGB markings into it twice.
    const col=buf!==this.asphalt&&buf!==this.gateRoad?color(c):c===0x4c4b4c?new THREE.Color().setRGB(.92,.91,.90)
      :c===0x806e4b?new THREE.Color().setRGB(1.20,.94,.68)
      :c===0x358879?new THREE.Color().setRGB(.43,1.44,1.27)
      :c===0xcf962e?new THREE.Color().setRGB(4.10,2.32,.23):new THREE.Color().setRGB(2.47,.55,.43);
    for(let i=0;i<count;i++)for(let j=0;j<span;j++){
      let mid=from+(to-from)*(i+.5)/count;
      if(this.skewRate)mid+=this.skewRate*(left(mid)+(right(mid)-left(mid))*(j+.5)/span-this.pivot);
      if(!this.owns(...this.xy(mid,left(mid)+(right(mid)-left(mid))*(j+.5)/span)))continue;
      const start=buf.pos.length/3;
      for(const [k,l]of [[i,j],[i,j+1],[i+1,j+1],[i+1,j]]){
        const a=k/count,b=l/span;
        let s=from+(to-from)*a;
        if(this.skewRate)s+=this.skewRate*(left(s)+(right(s)-left(s))*b-this.pivot);
        const [x,z]=this.xy(s,left(s)+(right(s)-left(s))*b);
        buf.pos.push(x,this.H(x,z)+h,z);
        buf.rgb.push(col.r,col.g,col.b);
        buf.uv.push(reverse?1-b:b,(stencils.length-1-code+(reverse?1-a:a))/stencils.length);
      }
      buf.idx.push(start,start+1,start+2,start,start+2,start+3);
    }
  }
  box(a:number,b:number,l:number,r:number,c=white,h=.117){
    this.patch(a,b,()=>l,()=>r,c,h);
  }
  threshold(a:number,b:number,l:number,r:number,walk=false){
    this.patch(a,b,()=>l,()=>r,walk?0xa3a09c:0x4c4b4c,walk?.274:.109,-1,false,true);
  }
  stripe(a:number,b:number,axis:F,width:number,c=yellow,h=.117){
    this.patch(a,b,s=>axis(s)-width/2,s=>axis(s)+width/2,c,h);
  }
  dash(a:number,b:number,axis:F,len=3,gap=5,c=white){
    for(let s=a;s<b;s+=len+gap)this.stripe(s,Math.min(s+len,b),axis,.14,c);
  }
  mark(s:number,d:number,len:number,w:number,name:string,reverse=false,col=white){
    this.patch(s-len/2,s+len/2,()=>d-w/2,()=>d+w/2,col,.121,stencils.indexOf(name),reverse);
  }
  zebra(a:number,b:number,from:F,to:F,c=white){
    const width=to(a)-from(a),count=Math.floor(width/.9);
    for(let i=0;i<count;i++)this.patch(a,b,
      s=>from(s)+(to(s)-from(s))*(i+.24)/count,s=>from(s)+(to(s)-from(s))*(i+.76)/count,c);
  }
  apron(a:number,b:number,l:number,r:number,count:number,c=white){
    for(let j=0;j<count;j++){
      const s=a+(b-a)*(j+.5)/count,w=(b-a)*.255/count;
      this.box(s-w,s+w,l,r,c);
    }
  }
  // Embossed warning squares and guiding bands on the raised sidewalk.
  tactile(s:number,d:number,sign:number){
    this.box(s-.90,s+.9,d-.285,d+.285,0xe7ad3d,.274);
    for(let j=-3;j<=3;j++){
      this.box(s+j*.26-.006,s+j*.26+.006,d-.28,d+.28,0xbd852b,.278);
    }
    for(let j=-10;j<=10;j++)for(let i=-2;i<=2;i++){
      const u=s+j*.082,v=d+i*.092;
      this.box(u-.022,u+.022,v-.022,v+.022,0xefc251,.283);
    }
    for(let j=-1;j<=1;j++)this.box(s+j*.092-.038,s+j*.092+.038,Math.min(d+sign*.3,d+sign*1.8),Math.max(d+sign*.3,d+sign*1.8),0xe0ab3b,.279);
  }
  // All components of a pole or tree belong to its ground point, even if a
  // cantilever or crown crosses the chunk seam.
  model(s:number,d:number,h=.26){
    const [x,z]=this.xy(s,d);
    if(!this.owns(x,z))return;
    const ground=this.H(x,z)+h,yaw=-Math.atan2(this.at[3],this.at[2]);
    const add=(geom:THREE.BufferGeometry,a:number,y:number,b:number,c:number)=>{
      geom.deleteAttribute('uv');geom.translate(a,y,b);geom.rotateY(yaw);geom.translate(x,ground,z);
      if(!this.parts.has(c))this.parts.set(c,[]);
      this.parts.get(c)!.push(geom);
    };
    const rod=(a:number,y:number,b:number,r:number,L:number,c:number,axis='y')=>{
      const geom=new THREE.CylinderGeometry(r,r,L,12);
      if(axis==='z')geom.rotateX(Math.PI/2);
      if(axis==='x')geom.rotateZ(Math.PI/2);
      add(geom,a,y,b,c);
    };
    const box=(a:number,y:number,b:number,w:number,t:number,q:number,c:number)=>add(new THREE.BoxGeometry(w,t,q),a,y,b,c);
    return {rod,box,add,x,z,ground};
  }
  bollard(s:number,d:number,plastic=false){
    const p=this.model(s,d,plastic?.10:.26);if(!p)return;
    const c=plastic?0xc65939:0x34353a;
    p.rod(0,.415,0,.064,.83,c);p.rod(0,.022,0,.105,.044,c);
    for(const y of [.62,.732])p.rod(0,y,0,.065,.049,plastic?white:0xa6a7a6);
  }
  mirror(s:number,d:number,yaw:number){
    const p=this.model(s,d);if(!p)return;
    const orange=0xcf631e,center=2.71;
    p.rod(0,1.23,0,.046,2.46,orange);
    p.rod(0,.039,0,.131,.078,gray);p.box(0,2.45,0,.172,.25,.13,gray);
    const mount=(geo:THREE.BufferGeometry,offset:number,c:number)=>{
      geo.translate(0,0,offset);geo.rotateX(.13);geo.rotateY(yaw);
      p.add(geo,0,center,0,c);
    };
    const back=new THREE.CylinderGeometry(.481,.423,.109,36);
    back.rotateX(Math.PI/2);mount(back,.01,orange);
    const lens=new THREE.SphereGeometry(.446,32,16);
    lens.scale(1,1,.25);mount(lens,.069,0xcce0e5);
    const rim=new THREE.TorusGeometry(.459,.024,8,36);
    mount(rim,.071,orange);
    const hood=new THREE.CylinderGeometry(.475,.483,.159,28,1,true,-1.15,2.3);
    hood.rotateX(-Math.PI*.5);mount(hood,.116,orange);
  }
  schoolShield(s:number,d:number){
    const p=this.model(s,d);if(!p)return;
    p.rod(0,5.48,-1.13,.049,2.29,gray,'z');
    p.box(0,5.12,-1.36,.071,.89,2.15,0x303338);
    p.rod(0,1.15,0,.117,2.25,0xeab32b);
    for(let i=0;i<4;i++)p.rod(0,.438+.487*i,0,.118,.173,0x242625);
    const g=new THREE.PlaneGeometry(2.116,.871);
    g.rotateY(-Math.PI*.5);
    g.translate(-.042,5.12,-1.36);g.rotateY(-Math.atan2(this.at[3],this.at[2]));g.translate(p.x,p.ground,p.z);
    this.plates.push(g);
  }
  /** Surveyed F004 centreline, approximate exposed face. Offset cap and
   * seams follow each short cast bay. Heights are relative to its two ends. */
  parkingWall(path:V[],rise:number,whiteFence=false){
    const wall=this.retaining;
    let length=0;
    for(let i=1;i<path.length;i++){
      const [a,b]=path[i-1],[c,d]=path[i],L=Math.hypot(c-a,d-b);
      const count=Math.ceil(L/2.1),W=L/count,ds=(c-a)/L,dd=(d-b)/L;
      for(let k=0;k<count;k++){
        const u=a+ds*k*W,v=b+dd*k*W;
        const mid=this.model(u+ds*W*.5,v+dd*W*.5,0);
        if(!mid)continue;
        const h0=this.H(...this.xy(u,v)),h1=this.H(...this.xy(u+ds*W,v+dd*W));
        const pos=(t:number,q:number,h:number,tint:number)=>{
          const [x,z]=this.xy(u+t*ds-q*dd,v+t*dd+q*ds);
          wall.pos.push(x,h0+(h1-h0)*t/W+h,z);
          wall.uv.push(length+k*W+t,h+q);
          wall.rgb.push(tint,tint*(whiteFence?1.014:1.006),tint*(whiteFence?1.047:.942));
        };
        const quad=(h:number,q:number,top:number,r:number,tint:number)=>{
          const j=wall.pos.length/3;
          pos(0,q,h,tint);pos(W,q,h,tint);pos(W,r,top,tint);pos(0,r,top,tint);
          wall.idx.push(j,j+1,j+2,j,j+2,j+3);
        };
        const tint=whiteFence?.64:.91;
        quad(-.64,-.13,rise-.24,-.13,tint);
        quad(-.64,.13,rise,.13,tint);
        quad(rise-.24,-.13,rise-.24,-.164,tint*.68);
        quad(rise-.24,-.164,rise,-.164,tint*1.08);
        quad(rise,-.164,rise,.13,tint*1.23);
        const block=(t:number,q:number,h:number,w:number,y:number,z:number,col:number)=>{
          const geo=new THREE.BoxGeometry(w,y,z);
          if(w>.4)geo.rotateZ(Math.atan2(h1-h0,W));
          geo.rotateY(-Math.atan2(dd,ds));
          mid.add(geo,(t-W*.5)*ds-q*dd,h0+(h1-h0)*t/W+h-mid.ground,(t-W*.5)*dd+q*ds,col);
        };
        block(.012,-.131,rise*.44,.023,rise*.88,.009,0x787874);
        if(whiteFence){
          const n=Math.ceil(W/.175);
          for(let j=0;j<n;j++){
            const t=(j+.5)*W/n;
            block(t,0,rise+.426,.084,.876,.039,0xdeebe9);
          }
          for(const y of [.24,.69])block(W*.5,.035,rise+y,W,.08,.047,0xe7e8e4);
        }
      }
      length+=L;
    }
  }
  speedLimit(s:number,d:number){
    const p=this.model(s,d);if(!p)return;
    const c=0xb77a36,span=4.57;
    p.rod(0,3,0,.098,6,c);p.rod(0,5.19,-span/2,.055,span,c,'z');
    p.rod(0,5.19,-2.83,.413,.09,gray,'x');
    for(const z of [-1.57,-4.08])p.box(0,5.19,z,.09,.358,1.45,0xe6a832);
    const g=new THREE.CircleGeometry(.405,32);
    g.rotateY(-Math.PI*.5);g.translate(-.05,5.19,-2.83);g.rotateY(-Math.atan2(this.at[3],this.at[2]));
    g.translate(p.x,p.ground,p.z);this.plates.push(g);
  }
  metalRail(a:number,b:number,edge:F,design:'plain'|'yellow'|'circle'|'school'='plain'){
    const count=Math.ceil((b-a)/2.25);
    for(let i=0;i<=count;i++){
      const L=(b-a)/count,s=a+L*i,d=edge(s),p=this.model(s,d);
      if(!p)continue;
      const steel=0x7f8585,cap=design==='yellow'?0xe5a73e:steel;
      p.rod(0,.433,0,.043,.872,steel);
      p.rod(0,.025,0,.104,.05,gray);
      if(i===count)continue;
      const dy=(this.H(...this.xy(s+L,edge(s+L)))+.26)-p.ground,dd=edge(s+L)-d;
      const axis=new THREE.Vector3(L,dy,dd);
      const Q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis.clone().normalize());
      for(const y of design==='plain'?[.83]:[.18,.71,.86]){
        const top=y>.8,rail=new THREE.CylinderGeometry(top?.041:.021,top?.041:.021,axis.length(),8);
        rail.applyQuaternion(Q);p.add(rail,L*.5,y+dy*.5,dd*.5,top?cap:steel);
      }
      if(design==='circle'){
        for(let j=1;j<=5;j++){
          const t=(j-.5)/5,ring=new THREE.TorusGeometry(.175,.018,5,14);
          p.add(ring,L*t,.445+dy*t,dd*t,i%2?0x438979:0xe3b04c);
        }
      }else if(design==='school'){
        for(let j=1;j<12;j++)p.rod(L*j/12,.458+dy*j/12,dd*j/12,.012,.548,steel);
        if(i%2===0)p.box(L/2,.79+dy/2,dd/2,.79,.15,.04,0xd79629);
      }else if(design==='yellow'){
        for(let j=1;j<11;j++)p.rod(L*j/11,.438+dy*j/11,dd*j/11,.013,.524,steel);
      }
    }
  }
  concreteEdge(a:number,b:number,edge:F,silver:boolean){
    // 122. A permanent concrete sill flanks the unfinished central
    // channel. The top tube and lower rail follow the road gradient.
    const count=Math.ceil((b-a)/2.47),spacing=(b-a)/count;
    for(let i=0;i<=count;i++){
      const s=a+i*spacing,d=edge(s);
      const p=this.model(s,d,.10);if(!p)continue;
      if(silver)p.box(0,.697,0,.109,.68,.127,0x919796);
      if(i===count)continue;
      const step=edge(s+spacing)-d;
      const dy=this.H(...this.xy(s+spacing,d+step))+.10-p.ground;
      const span=new THREE.Vector3(spacing,dy,step);
      const rotation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1,0,0),span.clone().normalize());
      for(const [y,h,w,c]of [[.18,.484,.45,0xb8b6af],[.43,.061,.465,0xc5c4bc],[.069,.028,.452,0xa4a19b]]){
        const curb=new THREE.BoxGeometry(span.length()+.013,h,w);
        curb.applyQuaternion(rotation);p.add(curb,spacing*.5,y+dy*.5,step*.5,c);
      }
      if(silver)for(const level of [.617,.997]){
        const tube=new THREE.CylinderGeometry(.072,.072,span.length()+.018,12);
        tube.rotateZ(Math.PI/2);tube.applyQuaternion(rotation);
        p.add(tube,spacing*.5,level+dy*.5,step*.5,0xabb0b0);
      }
    }
  }
  railing(a:number,b:number,edge:F){
    const n=Math.ceil((b-a)/2.24);
    for(let i=0;i<=n;i++){
      const s=a+(b-a)*i/n,ds=(b-a)/n,d=edge(s);
      const p=this.model(s,d);if(!p)continue;
      p.rod(0,.49,0,.045,.98,gray);
      p.rod(0,.053,0,.077,.106,gray);
      if(i===n)continue;
      const [x,z]=this.xy(s+ds,edge(s+ds)),dy=this.H(x,z)+.26-p.ground;
      const axis=new THREE.Vector3(x-p.x,dy,z-p.z);
      const rotation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis.clone().normalize());
      if(!this.parts.has(0x9da2a1))this.parts.set(0x9da2a1,[]);
      for(const y of [.26,.50,.72,.955]){
        const radius=y>.9?.035:.018;
        const rail=new THREE.CylinderGeometry(radius,radius,axis.length(),8);
        rail.applyQuaternion(rotation);rail.translate((x+p.x)*.5,p.ground+dy*.5+y,(z+p.z)*.5);
        rail.deleteAttribute('uv');this.parts.get(0x9da2a1)!.push(rail);
      }
    }
  }
  lamp(s:number,d:number,sign:number,arm=0,warning=false,facing=0){
    const p=this.model(s,d);if(!p)return;
    const dark=0x333438,ink=0x212328;
    p.rod(0,.15,0,.164,.30,dark);p.rod(0,3.63,0,.105,7.25,dark);
    if(this.n===24){
      p.rod(0,1.50,0,.116,2.92,0xf1b43a);
      p.box(0,2.85,0,.31,.77,.4,0x282828);
      p.box(0,3.65,0,.15,.86,.72,0xe4b236);
      for(const face of [-1,1]){
        p.rod(face*.085,3.65,0,.232,.019,0x2f5493,'x');
        p.box(face*.104,3.54,0,.018,.033,.28,0xe8e4ce);
        for(const offset of [-.07,0,.07])p.box(face*.105,3.47,offset,.015,.041,.037,white);
      }
    }
    p.rod(0,7.19,sign*.69,.055,1.4,dark,'z');p.box(0,7.13,sign*1.47,.28,.15,.9,gray);
    p.box(0,7.049,sign*1.5,.23,.021,.74,0xddd4b9);
    if(!arm)return;
    p.rod(0,5.53,sign*arm*.5,.071,arm,dark,'z');
    for(const station of [1,-1]){
      const f=facing||station;
      const head=warning?(station===1?arm-.54:2.34):(station===1?arm-.84:arm*.49);
      const b=head*sign,a=f*.13,w=warning?.79:1.44;
      p.box(a,5.16,b,.18,.46,w,ink);
      for(let j=0;j<(warning?2:4);j++){
        const k=b-f*(j-(warning?.5:1.5))*.32;
        p.rod(a+.099*f,5.16,k,.138,.04,warning&&j===0?amber:0x383a38,'x');
        if(!warning){
          const signal=getSigMats().A;
          const mat=[signal.lensR,signal.lensY,signal.lensGa,signal.lensG][j];
          const circle=new THREE.CircleGeometry(.126,16);
          circle.rotateY(f*Math.PI/2);circle.translate(a+.122*f,5.16,k);
          circle.rotateY(-Math.atan2(this.at[3],this.at[2]));circle.translate(p.x,p.ground,p.z);
          if(!this.lenses.has(mat))this.lenses.set(mat,[]);
          this.lenses.get(mat)!.push(circle);
        }
        p.box(a+.169*f,5.317,k,.24,.034,.27,ink);
      }
      p.rod(a,5.44,b,.035,.19,dark);
    }
  }
  // Gate 2 and Gate 4 are perpendicular to the through road. Both heads
  // on each arm face incoming traffic. Use the existing cross-street phase.
  gateSignal(s:number,d:number,dir:number,length:number){
    const p=this.model(s,d);if(!p)return;
    const steel=0x373839,face=-dir,mat=getSigMats().B;
    p.rod(0,.15,0,.157,.30,steel);
    p.rod(0,2.89,0,.105,5.78,steel);
    p.rod(length*dir*.5,5.6,0,.064,length,steel,'x');
    for(const scale of [.51,.93]){
      const u=scale*length*dir;
      p.box(u,5.23,0,1.19,.43,.18,0x212328);
      p.rod(u,5.5,0,.036,.18,steel);
      for(const [j,m]of [mat.lensR,mat.lensY,mat.lensG].entries()){
        const q=u+(j-1)*face*.343;
        p.rod(q,5.23,.099*face,.142,.036,0x363839,'z');
        p.box(q,5.374,.17*face,.274,.036,.218,0x212328);
        const circle=new THREE.CircleGeometry(.129,16);
        if(face<0)circle.rotateY(Math.PI);
        circle.translate(q,5.23,.119*face);
        circle.rotateY(-Math.atan2(this.at[3],this.at[2]));circle.translate(p.x,p.ground,p.z);
        if(!this.lenses.has(m))this.lenses.set(m,[]);
        this.lenses.get(m)!.push(circle);
      }
    }
  }
  tree(s:number,d:number,h:number,diameter:number){
    const p=this.model(s,d);if(!p)return;
    const key=formAsset('zelkova',p.x,p.z);
    (this.trees[key]??=[]).push({x:p.x,y:p.ground-.08,z:p.z,h,cw:diameter,ry:s*.25});
    // Survey shows new street trees with three stakes.
    for(let k=0;k<3;k++){
      const a=k*2*Math.PI/3;
      const geom=new THREE.CylinderGeometry(.034,.041,1.69,6);
      geom.rotateZ(.33);geom.translate(.32,.74,0);geom.rotateY(a-Math.atan2(this.at[3],this.at[2]));
      geom.translate(p.x,p.ground,p.z);geom.deleteAttribute('uv');
      if(!this.parts.has(0x66533c))this.parts.set(0x66533c,[]);
      this.parts.get(0x66533c)!.push(geom);
    }
    p.rod(0,1.45,0,.101,.15,0x534638);
  }
  finish(g:THREE.Group){
    const key='estate-approach-'+this.n+'-';
    this.retaining.put(g,courtConcrete,key+'retaining');
    for(const shape of this.plates){
      const plate=new THREE.Mesh(shape,this.n===93?speedLimitPlate():schoolEntryPlate());plate.name=key+'plate';
      trafficPart(shape,plate.material,'print');g.add(plate);
    }
    this.asphalt.put(g,surface,key+'surface');this.ink.put(g,()=>paint??=applyCut(streetPaint()),key+'paint');
    this.glyph.put(g,symbols,key+'stencils');
    this.gateRoad.put(g,surface,key+'threshold');this.gateWalk.put(g,()=>paint??=applyCut(streetPaint()),key+'lip');
    for(const [c,geos]of this.parts){
      const geom=mergeGeometries(geos);
      for(const o of geos)o.dispose();
      if(!geom)continue;
      const mesh=new THREE.Mesh(geom,fixtureMaterial(c));mesh.name=key+'fittings';
      trafficPart(geom,mesh.material,c===0xcce0e5?'glass':c===0xddd4b9||c===amber?'led':c===gray?'steel':'greyPaint');
      mesh.castShadow=true;mesh.receiveShadow=true;g.add(mesh);
    }
    for(const [mat,parts]of this.lenses){
      const geom=mergeGeometries(parts);
      for(const part of parts)part.dispose();
      if(!geom)continue;
      const mesh=new THREE.Mesh(geom,mat);mesh.name=key+'signal';
      trafficPart(geom,mat,'lensCover');g.add(mesh);
    }
    for(const [asset,trees]of Object.entries(this.trees)){
      const field=treeField(asset,trees,{tiers:[{lod:1,r:42,max:8}],shadow:true});field.name=key+'trees';g.add(field);
    }
  }
}

function bangbae(r:Survey){
  const l=r.line(1),c=r.line(2),q=r.line(3);
  // Anti-aliased field ends vary up to 0.63 m at the diagonal driveway.
  r.threshold(9.25,17.3,1.96,2.76);
  for(const [a,b]of [[0,9.25],[17.3,22.6]])r.threshold(a,b,1.96,2.34,true);
  // Photos 100, 103, 101, 16 and 102, in ascending chainage.
  for(const [a,b] of [[-39.7,1.10],[25.5,61.6]]){
    r.stripe(a,b,c,.15);
    r.stripe(a,b,r.line(1,.34),.145);
    r.dash(a,b,s=>(q(s)+c(s))/2,3.2,4.8);
  }
  r.stripe(-39,3.0,r.line(3,-.32),.15);
  r.dash(3,18.96,r.line(3,-.32),1.65,1,yellow);
  r.stripe(18.96,61.6,r.line(3,-.32),.15);
  for(const [a,b]of [[1.12,4.42],[22.1,25.48],[61.8,65.3]]){
    r.zebra(a,b,s=>l(s)+.11,s=>q(s)-.11);
    const s=(a+b)/2;
    r.tactile(s,q(s)+.64,1);
    if(a>60)r.tactile(s,l(s)-.68,-1);
  }
  r.apron(3.68,22.03,4.81,7.31,18);
  r.tactile(2.02,5.91,-1);r.tactile(24.95,5.98,-1);
  r.box(-1.16,-.76,c(-1)+.09,q(-1)-.41);
  r.box(27.05,27.43,l(27.2)+.4,c(27.2)-.08);
  r.box(59.77,60.14,c(60)+.08,q(60)-.46);
  const lane=(s:number,j:number)=>j===0?(l(s)+c(s))*.5:c(s)+(q(s)-c(s))*(j===1?.25:.75);
  for(const j of [0,1,2]){
    r.mark(-27.4,lane(-27.4,j),3.8,1.23,'◇',!j);
    r.mark(-7.1,lane(-7.1,j),3.38,j?1.36:1.17,j?'30':'↑',!j);
    r.mark(34.5,lane(34.5,j),4.03,1.26,'◇',!j);
  }
  r.mark(29.8,lane(29.8,0),3.68,1.44,'↑→',true);
  r.mark(45.8,lane(45.8,1),3.55,1.19,'↑');
  r.mark(53.35,lane(53.35,1),3.98,1.49,'↑←');
  r.mark(53.35,lane(53.35,2),3.98,1.49,'↑→');
  r.mark(57.2,lane(57.2,0),3.36,1.48,'30',true);
  // Amber caution heads only. Separate from the network's 48 s active phases.
  r.lamp(19.29,18.66,-1,9.55,true);r.lamp(26.95,7.09,1);
  r.lamp(-.37,8.28,1);r.lamp(66.48,17.04,-1,9.25,true);
}
function imunWest(r:Survey){
  // The western arm is oblique in the survey frame. 110 and 111 show
  // opposite 1+2 / 2+1 tapers separated by the hatched central wedge.
  const n=r.line(1),m=r.line(2),s=r.line(3);
  for(const [a,b]of [[-291,-278.8],[-274.86,-261],[-241.8,-200.5],[-174.1,-141]]){
    r.stripe(a,b,r.line(2,.18),.14);r.stripe(a,b,r.line(2,-.18),.14);
    r.dash(a,b,t=>((a< -252?n(t):s(t))+m(t))*.5,3.2,4.8);
    r.stripe(a,b,r.line(1,.48),.16);
  }
  for(const [a,b]of [[-291,-200.24],[-174.1,-134]]){
    r.patch(a,b,r.line(1,-1.94),r.line(1,-.29),red,.269);
    r.patch(a,b,r.line(3,.28),r.line(3,1.93),red,.269);
  }
  const edge=(t:number)=>Math.max(.18,.18+1.36*(1-Math.abs(t+251.4)/9.6));
  r.stripe(-261,-241.8,t=>m(t)-edge(t),.14);
  r.stripe(-261,-241.8,t=>m(t)+edge(t),.14);
  for(let t=-259.88;t< -242.01;t+=1.3){
    const u=t;
    r.patch(u,u+.09,q=>m(q)-edge(q),q=>m(q)+edge(q),yellow);
  }
  for(const u of [-259.25,-252.8,-245.1,-200.54,-203.64,-206.93])r.bollard(u,m(u),true);
  for(const [a,b,count]of [[-278.8,-274.86,10],[-250.54,-246.96,9]]){
    const width=(s(a)-n(a)-1.74)/count;
    r.skew(a< -260?.35:.33,(n(a)+s(a))*.5);
    r.patch(a,b,r.line(1,.32),r.line(3,-.29),0xcf962e,.109);
    for(let i=0;i<count;i++){
      const left=(t:number)=>n(t)+.59+i*width+(t-a)*.19;
      r.patch(a,b,left,t=>left(t)+width*.53,white);
    }
    r.skew();
  }
  for(const [a,b]of [[-297.08,-293.39],[-198.95,-195.07],[-194.77,-191.63],[-180.89,-177.68],[-177.43,-174.24]]){
    r.skew(.35,(n(a)+s(a))*.5);
    r.zebra(a,b,t=>n(t)+.23,t=>s(t)-.22);
    r.skew();
  }
  r.apron(-189.68,-183.85,48.22,49.76,7);
  r.apron(-190.07,-183.59,31.78,33.41,7);
  r.lamp(-193.83,s(-193.83)+.65,-1,9.64);
  r.lamp(-177.41,n(-177.41)-.56,1,9.43);
  // The 143 and 144 complementary views show two rows of white bars,
  // the convex mirror on the south corner and short black bollards.
  r.mirror(-179.36,45.76,2.64);
  for(const u of [-176.61,-174.84,-173.14,-171.39,-169.67]){
    r.bollard(u,s(u)+.56);
  }
  for(const u of [-174.02,-172.43,-170.84])r.bollard(u,n(u)-.63);
  const mark=(u:number,d:number,code:string,flip=false)=>{
    r.skew(.36,d);
    const half=code==='30'?.71:.8;
    const mid=(t:number)=>d-(t-u)*.44;
    r.patch(u-1.71,u+1.71,t=>mid(t)-half,t=>mid(t)+half,white,.121,stencils.indexOf(code),flip);
    r.skew();
  };
  for(const i of [.25,.75]){
    mark(-270.16,n(-270.16)+(m(-270.16)-n(-270.16))*i,'◇',true);
    mark(-231.1,m(-231.1)+(s(-231.1)-m(-231.1))*i,'◇');
  }
  mark(-286.58,(m(-286.58)+s(-286.58))*.5,'30');
  mark(-285.1,n(-285.1)+1.89,'↑→',true);
  mark(-285.1,n(-285.1)+5.42,'↑←',true);
  r.skew(.36,m(-289.72));r.patch(-290.16,-289.77,r.line(1,.58),r.line(2,-.28),white);r.skew();
  for(const u of [-287.21,-279.05,-270.87,-262.18,-253.87,-245.28,-236.74,-227.95,-218.53,-209.61,-202.28]){
    r.tree(u,n(u)-2.88,5.71+.36*Math.sin(.37*u),3.59+.42*Math.cos(.73*u));
  }
  for(const u of [-287.7,-278.61,-268.96,-259.81,-250.13,-240.05,-230.56,-220.8,-211.94,-202.37]){
    r.tree(u,s(u)+2.64,5.43+.45*Math.cos(.9*u),3.41+.31*Math.sin(.77*u));
  }
}
function imun(r:Survey){
  imunWest(r);
  const c=r.line(2),n=r.line(1),s=r.line(3);
  // Western approach narrows to a single westbound lane. Do not continue
  // extrapolated paint around the unobserved bend or onto the old HD markings.
  for(const [a,b]of [[-141,-82.5],[-78.44,-53.85],[-23.84,52.1]]){
    r.stripe(a,b,r.line(2,.17),.14);r.stripe(a,b,r.line(2,-.17),.14);
    r.stripe(a,b,r.line(1,.51),.16);
    if(b<0)r.stripe(a,b,r.line(3,-.42),.14);
    if(a>-44)r.dash(a,b,t=>(n(t)+c(t))*.5);
    r.dash(a,b,t=>(s(t)+c(t))*.5);
  }
  // Red cycle paths lie behind the raised kerbs. Ends follow the planted
  // sidewalk to the existing measured eastern junction.
  for(const [a,b]of [[-134,-49.23],[-29.18,58.43]]){
    r.patch(a,b,r.line(1,-1.9),r.line(1,-.26),red,.269);
    r.patch(a,b,r.line(1,-3.53),r.line(1,-2.12),0x806e4b,.269);
    r.stripe(a,b,r.line(1,-4.18),.26,0xe3b841,.274);
    const start=a< -30?a:-27.16,limit=b<0?-53.76:57.84;
    r.patch(start,limit,r.line(3,.26),r.line(3,1.95),red,.269);
    r.patch(start,limit,r.line(3,2.04),r.line(3,3.25),0x806e4b,.269);
  }
  // Striped hump visible from 2. Keep the adjacent lane paint out of it.
  r.patch(-82.5,-78.44,r.line(1,.17),r.line(3,-.17),0xcf962e,.109);
  for(let i=0;i<8;i++){
    const left=(t:number)=>n(t)+.25+i*1.17+(t+82.5)*.25;
    r.patch(-82.5,-78.44,left,t=>left(t)+.54,white);
  }
  // The red paint photographed from the centre (117) stops at the
  // crossing. The white gate-side bars are on bare grey asphalt.
  for(const [a,b]of [[-52.29,-48.44],[-31.04,-27.14]]){
    const x=a< -40?a-1.32:b;
    r.patch(x,x+1.32,r.line(1,.13),r.line(3,-.13),0xa85646,.109);
    r.zebra(a,b,n,s);
    r.tactile((a+b)/2,n(a)-.68,-1);
    if(a< -40)r.tactile(-51.42,12.98,1);
    else r.tactile(-28.1,12.83,1);
  }
  r.apron(-45.21,-35.18,-7.14,-3.18,11);
  r.apron(-48.79,-30.32,11.64,15.12,19);
  r.box(-38.81,-38.65,-21.52,-7.36,yellow);
  r.box(-40.87,-40.72,15.31,25.38,yellow);
  r.box(-40.51,-40.36,15.31,25.38,yellow);
  r.box(-44.81,-39.11,-8.35,-7.95);
  r.box(-39.97,-34.34,15.75,16.12);
  // Narrow pavement join under the two independently surveyed ramp roofs.
  r.patch(-45.12,-34.01,u=>-21.77-(u+45.7)*.1016,u=>-20.71-(u+45.7)*.1016,0x4c4b4c,.109,-1,false,true);
  r.patch(-43.14,-35.11,u=>25.04-(u+43.45)*.0971,u=>26.11-(u+43.45)*.0971,0x4c4b4c,.109,-1,false,true);
  for(const u of [-48.72,-47.47,-46.31,-34.39,-33.12,-31.88,-30.5])r.bollard(u,n(u)-3.19);
  for(const u of [-27.49,-26.01,-24.43])r.bollard(u,s(u)+.56);
  for(const u of [-24.51,-22.03,-19.52])r.bollard(u,c(u),true);
  r.box(-56.85,-56.45,c(-56.7)+.25,s(-56.7)-.48);
  r.box(-22.11,-21.72,n(-21.9)+.6,c(-21.9)-.24);
  const lane=(t:number,j:number)=>j<2?n(t)+(c(t)-n(t))*(j?.75:.25):c(t)+(s(t)-c(t))*(j===2?.25:.75);
  for(const i of [0,1]){
    r.mark(8.4,lane(8.4,i),3.9,1.28,'◇',true);
    r.mark(-18.1,lane(-18.1,i),3.6,1.43,i?'↑←':'↑→',true);
    r.mark(-13.2,lane(-13.2,i),3.48,2.26,'보호구역',true);
    r.mark(-8.84,lane(-8.84,i),3.46,2.14,'어린이',true);
    r.mark(-4.44,lane(-4.44,i),3.3,1.43,'↑',true);
  }
  for(const j of [2,3]){
    r.mark(-60.90,lane(-60.90,j),3.87,1.45,j===2?'↑←':'↑→');
    for(const [u,word] of [[-66.51,'보호구역'],[-70.55,'어린이']] as const){
      const centre=(t:number)=>lane(t,j);
      r.skew(.14,centre(u));r.patch(u-1.57,u+1.57,t=>centre(t)-1.31,t=>centre(t)+1.31,white,.121,stencils.indexOf(word));r.skew();
    }
    r.mark(-93.8,lane(-93.8,j),3.82,1.34,'◇');
  }
  r.mark(-61.38,(n(-61.38)+c(-61.38))*.5,3.1,1.38,'30',true);
  for(const u of [-64,-60.63,-57.24])r.bollard(u,c(u),true);
  r.lamp(-53.75,-1.89,1,9.82,false,1);
  r.lamp(-28.57,11.85,-1,10.67,false,-1);
  r.gateSignal(-34.06,-5.3,-1,10.6);
  r.gateSignal(-50.78,14.4,1,13.71);
  for(const u of [-27.51,-1.67,20.64,44.43])r.lamp(u,n(u)-2.67,1);
  for(const u of [-53.87,-4.36,24.89,46.91])r.lamp(u,s(u)+2.67,-1);
  for(const u of [-100,-90.5,-82.6,-74.4,-66.3,-59,-29.48,-20.7,-10.1,5.91,15.48,24.9,32.86,40.12]){
    r.tree(u,n(u)-2.77,5.36+.42*Math.sin(u),3.45+.43*Math.sin(1.24*u));
  }
  for(const u of [-103.7,-92.24,-82.82,-73.52,-64.31,-55.1,-18.29,-9.46,1.02,11.3,20.7,31.88]){
    r.tree(u,s(u)+2.67,5.69+.48*Math.cos(u),3.13+.47*Math.cos(1.94*u));
  }
}
function library(r:Survey){
  const side=r.line(1);
  // 6,105 and 106: no HD runs or glyphs. One yellow line separates the
  // west-side lane from the two lanes up the east edge of the library.
  const centre=(s:number)=>Math.min(-.15,-.12-Math.max(0,-s-17)*.045);
  r.stripe(-49,55.67,centre,.15);
  r.dash(-49,55.67,s=>(centre(s)+r.line(3)(s))*.5);
  r.stripe(-47,-5.34,r.line(1,.37),.145);
  r.stripe(5.5,55.67,r.line(1,.39),.145);
  r.mark(-13.02,-3.79,3.63,1.42,'30',true);
  r.mark(10.03,-3.91,2.44,2.55,'우회전시',true);
  r.mark(13.48,-3.97,2.76,2.32,'자전거',true);
  r.mark(16.55,-3.87,2.56,2.26,'주  의',true);
  for(const d of [-3.81,1.88,5.85]){
    r.mark(21.11,d,2.60,1.82,d<0?'종점':'기점',d<0);
    r.box(19.56,19.68,d-1.16,d+1.16,yellow);
    r.box(22.58,22.7,d-1.16,d+1.16,yellow);
    for(const sign of [-1,1])r.box(19.68,22.58,d+sign*1.1-.06,d+sign*1.1+.06,yellow);
  }
  r.patch(23.07,24.98,r.line(1,.24),r.line(3,-.2),0xa95749,.109);
  for(const t of [35.07,37.22,40.49,43.98])r.patch(t,t+.89,r.line(1,.33),r.line(3,-.22),red,.109);
  for(const d of [1.88,5.61])r.mark(49.54,d,3.63,1.32,'◇');
  r.patch(55.67,59.27,r.line(1,.24),r.line(3,-.19),0xcf962e,.109);
  for(let i=0;i<12;i++){
    const left=(t:number)=>side(t)+.28+i*1.13+(t-55.67)*.30;
    r.patch(55.67,59.27,left,t=>left(t)+.56,white);
  }
  for(const d of [-3.81,1.88,5.85]){
    r.mark(27.9,d,3.4,1.54,'○30',d<0);
  }
  // The public A004 rectangle at u=-11.8..-7.6 is an *old* crossing.
  // Newer images 6,105,106 show the transverse bars over the library ramp.
  r.threshold(-2.61,3.6,-15.86,-14.96);
  r.apron(-2.68,3.71,-11.59,-8.02,7);
  for(const [a,b]of [[-43.33,-7.04],[7.69,58.12]]){
    r.patch(a,b,r.line(1,-1.76),r.line(1,-.24),red,.269);
    r.stripe(a,b,r.line(1,-1.05),.051,0xb6ada6,.274);
    r.railing(a,b,r.line(1,-.26));
  }
  // Continue the red cycle band through the driveway on one diagonal,
  // instead of kinking along the superseded turnout in the HD source.
  const ribbon=(u:number)=>-7.81+.096*u;
  r.patch(-5.44,5.74,u=>ribbon(u)-.14,u=>ribbon(u)+1.04,0xad554c,.109);
  r.stripe(-5.44,5.74,u=>ribbon(u)+1.12,.14,white);
  for(const sign of [-1,1]){
    const u=sign===1?5.36:-4.26;
    r.box(u-.25,u+.27,-11.97,-9.29,0xe0ae43,.274);
    for(let i=0;i<4;i++){
      const v=u+sign*(.89+i*1.85);
      r.bollard(v,Math.min(-9.05,side(v)-.92));
    }
  }
}
function foreon(r:Survey){
  // 24 and 108 look across the same pair of split yellow school crossings.
  // The approach itself lies between them under an oblique footbridge.
  const w=r.line(1),e=r.line(3),m=r.line(2);
  const school=0xe0ae45;
  r.threshold(-26.7,-16.8,-26.04,-25.24);
  for(const [a,b]of [[-28.12,-26.7],[-16.8,-14.09]])r.threshold(a,b,-26.04,-25.54,true);
  for(const [a,b]of [[-13.73,-4.43],[-36.59,-27.26]]){
    r.zebra(a,(a+b)/2-.28,s=>w(s)+.20,s=>e(s)-.19,school);
    r.zebra((a+b)/2+.28,b,s=>w(s)+.20,s=>e(s)-.19,school);
    r.patch(a,b,r.line(3,.21),r.line(3,1.59),school,.269);
    if(a< -30)r.box(-36.5,-31.85,-11.46,-10.89,school,.273);
  }
  for(const [a,b]of [[-15.62,-13.82],[-27.18,-25.35]]){
    r.patch(a,b,r.line(1,1.6),r.line(3,-.1),0x9e5046,.109);
    for(let d=-8;d<3.45;d+=1.95)r.box((a+b)/2-.051,(a+b)/2+.051,d,d+.76);
    r.stripe(a,b,r.line(3,-.23),.12,white);
  }
  // White stop bar and channel arrows inside the mouth. Both end short
  // of the independently sampled gate seam at d=-26.
  r.apron(-26.99,-15.79,-15.68,-12.04,12,school);
  r.box(-26.96,-15.85,-11.96,-10.84,0xa65c52,.109);
  r.box(-26.12,-22.01,-17.67,-17.27);
  r.box(-21.76,-21.6,-25.85,-17.31);
  r.box(-26.14,-26.02,-25.14,-17.27);
  for(const [a,b]of [[-55.4,-37.2],[-3.84,62.43]]){
    r.stripe(a,b,r.line(2,-.38),.15);r.stripe(a,b,r.line(2,.38),.15);
    r.dash(a,b,s=>(m(s)+e(s))*.5);
    r.dash(a,b,s=>(m(s)+w(s))*.5);
    r.patch(a,b,r.line(3,.22),r.line(3,1.99),0xab5449,.269);
    r.stripe(a,b,r.line(3,1.13),.041,0xc9a29b,.275);
    r.patch(a,b,r.line(1,-1.92),r.line(1,-.22),0xab5449,.269);
    r.stripe(a,b,r.line(1,-1.13),.041,0xc9a29b,.275);
    r.railing(a,b,r.line(1,-.25));
    r.railing(a,b,r.line(3,.24));
    for(let i=a+.34;i<b;i+=2.15){
      const p=r.model(i,m(i),.10);if(!p)continue;
      for(const offset of [-.14,.14]){
        p.rod(0,.43,offset,.046,.85,0x30333a);
        for(const y of [.35,.67])p.rod(0,y,offset,.047,.113,0xe3aa33);
      }
      const length=Math.min(2.15,b-i);
      for(const y of [.32,.58])p.rod(length*.5,y,m(i+length)*.5-m(i)*.5,.025,length,0x34353a,'x');
    }
  }
  r.lamp(-3.67,e(-3.67)+.82,-1,10.64);
  r.lamp(-37.13,w(-37.13)-.66,1,10.27);
  for(const u of [-35.77,-33.51,-31.27,-29.03,-12.42,-10.22,-8.01,-5.8])r.bollard(u,e(u)+.63);
  for(const t of [9.56,46.7]){
    for(const off of [.25,.75])r.mark(t,m(t)+(e(t)-m(t))*off,3.4,1.54,t<12?'○30':'◇');
  }
  // Camera 116, south side of the footbridge. Northbound warnings face
  // the approaching driver. Preserve the yellow crosswalk behind them.
  for(const t of [-56.66,-52.8,-48.44,-43.77,-39.62]){
    r.patch(t,t+.87,r.line(2,.56),r.line(3,-.37),red,.109);
  }
  for(const f of [.27,.735]){
    const centre=(u:number)=>m(u)+(e(u)-m(u))*f;
    r.mark(-50.4,centre(-50.4),2.55,2.26,'어린이');
    r.mark(-54.41,centre(-54.41),2.53,2.34,'보호구역');
    r.mark(-41.3,centre(-41.3),3.04,1.27,'↑');
  }
  r.stripe(-55.57,-37.02,r.line(3,-.35),.15);
  r.stripe(-3.83,59.56,r.line(3,-.35),.15);
}
function onbit(r:Survey){
  // White transverse stripe at the loading ramp, perpendicular to the wall.
  r.patch(-10.84,-10.54,u=>.29-.189*u-1.39,u=>.29-.189*u+1.39,white);
  for(const u of [-13.04,9.18,10.47])r.bollard(u,.24-u*.189-2.07);
}
export function addEstateApproach(g:THREE.Group,x0:number,z0:number,size:number,H:Height){
  for(const site of sites){
    if(!stations[site.id]||!site.near(x0,z0,size,3))continue;
    const r=new Survey(site.id,H,x0,z0,size);
    if(site.id===1)imun(r);
    if(site.id===16)bangbae(r);
    if(site.id===6)library(r);
    if(site.id===24)foreon(r);
    if(site.id===42)onbit(r);
    r.finish(g);
  }
  for(const {id,at,reach,draw}of districtWorks){
    if(at[0]+reach<x0||at[0]-reach>x0+size||at[1]+reach<z0||at[1]-reach>z0+size)continue;
    const r=new Survey(id,H,x0,z0,size);
    draw(r);r.finish(g);
  }
}
