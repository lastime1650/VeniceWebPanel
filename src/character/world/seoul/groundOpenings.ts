import * as THREE from 'three';

// One lookup per 16 m cell, then an exact rectangle test. Relative coordinates
// keep the local mask independent from Yangjae's existing high resolution ramp SDF.
export type Opening={x:number;z:number;a:number;length:number;width:number;ceiling?:number};
export function infrastructureOn(){
  return typeof location!=='undefined' && new URLSearchParams(location.search).get('infrastructure')!=='0';
}
const N=128, first=N*N;
const table=new Float32Array((first+N*64)*4);
const tex=new THREE.DataTexture(table,N,N+64,THREE.RGBAFormat,THREE.FloatType);
tex.minFilter=tex.magFilter=THREE.NearestFilter;tex.needsUpdate=true;
const origin=new THREE.Vector3(0,0,0);
/** 새 렌더 경로(WebGPU) 이식용: 같은 표·원점 객체 (src/rendering/materials/ports/cuts.ts) */
export const openingUniforms=()=>({tex,origin});
let owner:object|undefined;
export function setOpenings(source:object,x:number,z:number,rects:Opening[]){
  if (!rects.length && owner!==source)return;
  owner=source;
  const ox=Math.floor(x/200)*200-928,oz=Math.floor(z/200)*200-928;
  const cells=new Map<number,Opening[]>();
  for(const r of rects){
    const dx=Math.cos(r.a),dz=Math.sin(r.a);
    const w=(Math.abs(dx)*r.length+Math.abs(dz)*r.width)*.5+.1;
    const h=(Math.abs(dz)*r.length+Math.abs(dx)*r.width)*.5+.1;
    for(let j=Math.max(0,Math.floor((r.z-h-oz)/16));j<=Math.min(N-1,Math.floor((r.z+h-oz)/16));j++)
      for(let i=Math.max(0,Math.floor((r.x-w-ox)/16));i<=Math.min(N-1,Math.floor((r.x+w-ox)/16));i++){
        const k=i+j*N;
        if(!cells.has(k))cells.set(k,[]);
        cells.get(k)!.push(r);
      }
  }
  table.fill(0,0,first*4);
  let p=first;
  for(const [k,list] of cells){
    if((p+list.length*2)*4>table.length)throw Error('Seoul ground opening capacity');
    table[k*4]=p;table[k*4+1]=list.length;
    for(const r of list){
      table.set([r.x,r.z,Math.cos(r.a),Math.sin(r.a),r.length*.5,r.width*.5,r.ceiling??1e4,0],p*4);
      p+=2;
    }
  }
  origin.set(ox,oz,cells.size);tex.needsUpdate=true;
}
export function releaseOpenings(source:object){
  if(portalWorld===source){mouths.clear();portalWorld=undefined;}
  if(owner===source){origin.z=0;owner=undefined;tex.dispose();}
}
export function openingShader(sh:THREE.WebGLProgramParametersWithUniforms,relief=false){
  if(!relief)sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying float vCutHeight;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvCutHeight=(modelMatrix*vec4(transformed,1.)).y;');
  sh.uniforms.uOpening={value:tex};
  sh.uniforms.uOpeningOrigin={value:origin};
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
    ${relief?'':'varying float vCutHeight;'}
    uniform highp sampler2D uOpening;
    uniform vec3 uOpeningOrigin;
    vec4 openingRecord(int address){return texelFetch(uOpening,ivec2(address%128,address/128),0);}
    bool openGround(vec2 p,float y){
      if(uOpeningOrigin.z<.5)return false;
      ivec2 cell=ivec2(floor((p-uOpeningOrigin.xy)/16.));
      if(any(lessThan(cell,ivec2(0)))||any(greaterThanEqual(cell,ivec2(128))))return false;
      vec2 range=texelFetch(uOpening,cell,0).xy;
      for(int i=0;i<int(range.y);i++){
        int index=int(range.x)+2*i;
        vec4 rec=openingRecord(index);
        vec2 d=p-rec.xy;
        vec2 uv=vec2(dot(d,rec.zw),dot(d,vec2(-rec.w,rec.z)));
        vec3 bounds=openingRecord(index+1).xyz;
        if(y<bounds.z&&all(lessThan(abs(uv),bounds.xy)))return true;
      }
      return false;
    }
  `).replace('void main() {',`void main() {\n if(openGround(${relief?'vRelief.xz,vRelief.y':'vCutXZ,vCutHeight'}))discard;`);
}

// Use the same projected portal coordinates for signs, sight checks and terrain queries.
type Mouth={x:number;z:number;a:number;width:number;base:number;depth:number};
const mouths=new Map<string,Mouth[]>();
let portalWorld:object|undefined;
export function registerPortals(world:object,list:Mouth[]){
  portalWorld=world;mouths.clear();
  for(const o of list){
    const r=o.depth+o.width+16;
    for(let i=Math.floor((o.x-r)/200);i<=Math.floor((o.x+r)/200);i++)
      for(let j=Math.floor((o.z-r)/200);j<=Math.floor((o.z+r)/200);j++){
        const key=i+','+j;
        if(!mouths.has(key))mouths.set(key,[]);
        mouths.get(key)!.push(o);
      }
  }
}
export function inPortal(x:number,z:number){
  const list=mouths.get(Math.floor(x/200)+','+Math.floor(z/200));
  if(!list)return;
  for(const o of list){
    const dx=Math.cos(o.a),dz=Math.sin(o.a),a=x-o.x,b=z-o.z;
    const s=a*dx+b*dz,u=b*dx-a*dz;
    if(s>=-13&&s<o.depth&&Math.abs(u)<o.width/2+.1)return {o,s,u,dx,dz};
  }
}
// B1 points on the tunnel axis can describe overhead signs. A ground-mounted pole
// at that point is unsafe in the model. Anchor its existing plate beside the wing wall.
export function portalSign(x:number,z:number):[number,number]|undefined{
  const slot=inPortal(x,z);
  if(!slot||slot.s>8)return;
  const {o,s,u,dx,dz}=slot;
  const offset=(u<0?-1:1)*(o.width/2+1.18),t=Math.min(s,-2.2);
  return [o.x+t*dx-offset*dz,o.z+t*dz+offset*dx];
}
