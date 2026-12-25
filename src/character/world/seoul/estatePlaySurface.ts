import * as THREE from 'three';
import { gardenMaterials,Patch,Rods,type V,type H } from './estateGardenKit';
import { treeField,type FieldTree } from './treeModels';
import type {PlayItem} from './estatePlayHardware';
type XY=[number,number];

function EPDM(){
  let seed=1197;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)|0)>>>0)/4294967296;
  const size=128,rgba=new Uint8Array(size*size*4);
  for(let i=0;i<rgba.length;i+=4){
    const value=130+118*random();
    rgba[i]=value;rgba[i+1]=value*.98;rgba[i+2]=value*.94;rgba[i+3]=255;
  }
  const mat=new THREE.DataTexture(rgba,size,size);
  mat.wrapS=mat.wrapT=THREE.RepeatWrapping;
  mat.magFilter=THREE.LinearFilter;
  mat.minFilter=THREE.LinearMipmapLinearFilter;
  mat.generateMipmaps=true;
  mat.needsUpdate=true;
  return new THREE.MeshStandardMaterial({map:mat,side:THREE.DoubleSide,roughness:.92,vertexColors:true});
}
const colors:V[]=[[.17,.28,.24],[.24,.24,.23],[.30,.18,.15],[.21,.28,.34],[.29,.31,.24]];
let mat:THREE.Material|undefined;
export class PlaySurfaces{
  private rubber=new Patch();
  private path=new Patch();
  private sand=new Patch();
  floor(H:H,rings:number[][],ground:number,seed:number,items:PlayItem[]){
    if(!rings.length)return;
    const path=ground<0;
    const g=path?this.path:ground===1?this.sand:this.rubber;
    g.rockAngle=0;
    const tone=ground===2?[.41,.17,.145] as V:colors[seed%colors.length];
    const v=rings.map(r=>{
      const out:THREE.Vector2[]=[];
      for(let j=0;j<r.length;j+=2)out.push(new THREE.Vector2(r[j],r[j+1]));
      return out;
    });
    const faces=THREE.ShapeUtils.triangulateShape(v[0],v.slice(1));
    const points=v.flat().map(a=>[a.x,a.y] as XY);
    const pos=(p:XY,off:number):V=>[p[0],H(p[0],p[1])+off,p[1]];
    const midpoint=(a:XY,b:XY):XY=>[(a[0]+b[0])*.5,(a[1]+b[1])*.5];
    const dist=(a:XY,b:XY)=>(a[0]-b[0])**2+(a[1]-b[1])**2;
    const lift=path?.232:.148;
    // Splitting the longest edge also subdivides long, narrow perimeter
    // triangles. Every midpoint samples the same triangle mesh used by roads.
    const triangle=(a:XY,b:XY,c:XY,steps:number)=>{
      const ab=dist(a,b),bc=dist(b,c),ca=dist(c,a),d=Math.max(ab,bc,ca);
      if(d>4.4&&steps<17){
        if(d===bc)[a,b,c]=[b,c,a];
        else if(d===ca)[a,b,c]=[c,a,b];
        const mid=midpoint(a,b);
        triangle(a,mid,c,steps+1);triangle(mid,b,c,steps+1);
      }else{
        if(!path){
          const x=(a[0]+b[0]+c[0])/3,z=(a[1]+b[1]+c[1])/3;
          const near=items.some(item=>Math.hypot(x-item[1],z-item[2])<item[5]*1.18);
          g.tint=near?tone:[tone[0]*.79,tone[1]*.76,tone[2]*.74];
        }
        g.tri(pos(a,lift),pos(b,lift),pos(c,lift));
      }
    };
    for(const [a,b,c]of faces)triangle(points[a],points[b],points[c],0);
    const border=(a:XY,b:XY)=>{
      if(dist(a,b)>4.4){
        const mid=midpoint(a,b);
        border(a,mid);border(mid,b);return;
      }
      g.tint=path?[1,1,1]:[tone[0]*.4,tone[1]*.4,tone[2]*.4];
      g.quad(pos(a,lift),pos(b,lift),pos(b,-.26),pos(a,-.26));
    };
    for(const ring of v)for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length];
      border([a.x,a.y],[b.x,b.y]);
    }
  }
  put(group:THREE.Group){
    this.rubber.put(group,'estate-play-mat',mat??=EPDM());
    this.path.put(group,'estate-play-access',gardenMaterials().block);
    this.sand.put(group,'estate-play-earth',gardenMaterials().soil);
  }
}

let dark:THREE.Material|undefined;
// Location C0385324 ...22106, view 60 (149,194,239 degrees). The south-facing
// approach shows two linked iron fence sections and trees between the fences.
// The end points below are from B002 ...603292 and ...603277 respectively.
export function songjeong(group:THREE.Group,H:H,blocked:(x:number,z:number,r:number)=>unknown){
  const X=-3902.872,Z=-5958.645;
  const metal=new Rods(),base=new Patch();
  function fence(a:number,b:number,c:number,d:number){
    const count=Math.max(1,Math.round(Math.hypot(a-c,b-d)/2.3));
    const at=(f:number,y:number,r=0):V=>{
      const x=X+a+(c-a)*f+r*(b-d)/Math.hypot(a-c,b-d);
      const z=Z+b+(d-b)*f+r*(c-a)/Math.hypot(a-c,b-d);
      return [x,H(x,z)+y,z];
    };
    for(let j=0;j<count;j++){
      const i=j/count,k=(j+1)/count;
      const [x,,z]=at((i+k)/2,0);
      if(blocked(x,z,.115))continue;
      for(const r of [-.09,.09])base.quad(at(i,-.15,r),at(k,-.15,r),at(k,.18,r),at(i,.18,r));
      base.quad(at(i,.18,.09),at(k,.18,.09),at(k,.18,-.09),at(i,.18,-.09));
      metal.add(at(i,.17),at(i,1.51),.041);
      if(j===count-1)metal.add(at(k,.17),at(k,1.51),.041);
      for(const y of [.28,.68,1.21])metal.add(at(i,y),at(k,y),.019);
      for(let t=1;t<=13;t++){
        const s=(j+t/14)/count,h=t%2?1.35:1.25;
        metal.add(at(s,.22),at(s,h),.013);
        if(t%2)metal.add(at(s,h-.063),at(s,h+.011),.03);
      }
    }
  }
  fence(-8.67,-6.48,21.14,-6.35);
  fence(-8.76,10.06,-8.91,-5.67);
  base.put(group,'estate-play-songjeong-edge',gardenMaterials().kerb);
  metal.put(group,'estate-play-songjeong-fence',dark??=new THREE.MeshStandardMaterial({color:0x2c3437,metalness:.52,roughness:.52}));
  const row:FieldTree[]=[];
  for(const [a,b,h,w] of [[-7.4,-5.69,11.6,4.6],[-4.41,-5.49,9.6,3.7],[-1.95,-5.43,11.6,4.6],
    [.71,-5.72,12.1,4.5],[3.62,-5.62,9.3,4.3],[7.65,-5.51,10.9,4.8],[11.3,-5.58,11.3,4.4],[15.73,-5.42,8.9,4.3]]){
    const x=X+a,z=Z+b;
    if(!blocked(x,z,.39))row.push({x,y:H(x,z)-.085,z,h,cw:w,ry:Math.sin(x*13.19+z)*3.12});
  }
  // January foliage in 135 is persistent behind the bare deciduous row.
  if(row.length)group.add(treeField('pine',row,{shadow:true}));
}
