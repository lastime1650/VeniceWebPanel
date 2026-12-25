/**
 * 진황도로68길 서측 (거리뷰 6hSVdBULH3G3hUvCQIAusA, 2026-02-09).
 * HD 차도 외곽의 방향과 DEM 고저차를 따랐다. 돌의 이음과 최상단 높이는
 * 194·239·284·329°에서 보이는 단수, 인접 등주 및 지표와 대조한 추정값이다.
 */
import * as THREE from 'three';
import { gardenMaterials, Patch, Rods, type H, type V } from './estateGardenKit';
import type { Understory } from './estateGardenPlants';

let stone:THREE.MeshStandardMaterial|undefined;
export function gardenStone(){
  if(stone)return stone;
  const load=(key:string)=>{
    const m=new THREE.TextureLoader().load('/textures/pbr/rock_boulder_dry/'+key+'.jpg');
    m.wrapS=m.wrapT=THREE.RepeatWrapping;
    m.anisotropy=4;
    return m;
  };
  const map=load('diff');
  map.colorSpace=THREE.SRGBColorSpace;
  stone=new THREE.MeshStandardMaterial({map,normalMap:load('nor'),roughnessMap:load('rough'),roughness:.94,
    vertexColors:true,side:THREE.DoubleSide});
  stone.normalScale.setScalar(.83);
  return stone;
}
const span=Math.hypot(24.45,56),sn=24.45/span,cs=56/span;
export function jinHwangdoWall(g:THREE.Group,H:H,beds:Understory[]){
  let seed=8126;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  const xyz=(u:number,w:number,y:number):V=>[2607.5-sn*u-cs*w,y,-2518+cs*u-sn*w];
  const base=(u:number,w:number)=>{
    const [x,,z]=xyz(u,w,0);
    return H(x,z);
  };
  // The wall occupies most of the 284° frame at the camera. A smoothed 5m
  // terrain grid misses the local rise at the centre of the retained edge.
  const rise=(u:number)=>Math.min(1,Math.max(0,Math.min(u,span-u)/4))*
    (THREE.MathUtils.clamp(base(u,26)-base(u,0)+.31,3.22,4.28)+.96*Math.exp(-(((u-23)/15)**2)));
  const top=(u:number)=>base(u,0)+rise(u);
  const mat=gardenMaterials();
  const turf=new Patch(),soil=new Patch(),stonework=new Patch(),posts=new Rods();
  const rows=3,kerb=new Patch(),mulch=new Patch();
  const seam=(u:number,row:number)=>base(u,0)+rise(u)*(row/rows+
    Math.sin(row*Math.PI/rows)*(.061*Math.sin(.59*u+row)+.031*Math.cos(.25*u+row)));
  const bed=(u:number,w:number,height:number,d:number,h:number)=>{
    const [x,y,z]=xyz(u,w,height);
    beds.push({x,y,z,d,h,ry:rand()*6.28,form:6});
  };

  // Covered earth backing and the short planted return to the measured mesh.
  // Both ends drop back to grade before the nearest road junction.
  const n=Math.ceil(span/.73);
  const level=(u:number,w:number)=>{
    const t=Math.max(0,(w-1.92)/(6.86-1.92));
    return THREE.MathUtils.lerp(top(u),base(u,w)-.22,t*(2-t));
  };
  for(let i=0;i<n;i++){
    const a=span*i/n,b=span*(i+1)/n;
    soil.quad(xyz(a,.3,base(a,.3)-.52),xyz(b,.3,base(b,.3)-.52),xyz(b,1.25,top(b)),xyz(a,1.25,top(a)));
    const strip=[1.25,1.92,2.66,3.44,4.32,5.53,6.86];
    for(let j=1;j<strip.length;j++){
      const u=strip[j-1],v=strip[j];
      turf.quad(xyz(a,u,level(a,u)),xyz(a,v,level(a,v)),xyz(b,v,level(b,v)),xyz(b,u,level(b,u)));
    }
    const edge=(u:number,w:number,h:number)=>xyz(u,w,base(u,w)+h);
    mulch.quad(edge(a,-.73,.105),edge(b,-.73,.105),edge(b,.21,.11),edge(a,.21,.11));
    kerb.quad(edge(a,-.88,.2),edge(b,-.88,.2),edge(b,-.73,.2),edge(a,-.73,.2));
    for(const d of [-.88,-.73])kerb.quad(edge(a,d,-.21),edge(b,d,-.21),edge(b,d,.2),edge(a,d,.2));
  }
  for(let u=1.75;u<span-1.75;u+=.27+rand()*.18){
    const w=-.36+.09*Math.sin(u*2.1);
    if(rand()<.72)bed(u,1.78,top(u)-.12,1.02+rand()*.35,.31+rand()*.32);
    if(Math.sin(u*.95)+rand()*.73>-.52)bed(u,w,base(u,w)+.09,.62+rand()*.24,.25+rand()*.28);
  }
  // Staggered irregular cut faces and recessed, dark edges. A buried rear
  // ring closes each side against the soil even when the course bends uphill.
  const palette:V[]=[[.61,.65,.68],[.71,.77,.81],[.42,.47,.52],[.61,.7,.81],[.84,.56,.35],[.92,.87,.78]];
  for(let row=0;row<rows;row++){
    let start=.25;
    while(start<span-.43){
      const end=Math.min(span-.24,start+.84+rand()*1.23);
      const c=(start+end)*.5;
      const color=palette[Math.floor(rand()*palette.length)];
      const ring:V[]=[],rear:V[]=[],front:V[]=[];
      const normal=rand()*.12-.08,plane=(row+.5)*.22+normal-.142;
      const slant=(rand()-.5)*.34,lean=(rand()-.5)*.28;
      stonework.rockAngle=(rand()-.5)*Math.PI;
      const corners=[[.1+.13*rand(),.01],[.71+.19*rand(),.02],[.99,.11+.18*rand()],[.99,.82],
        [.7+.21*rand(),.985],[.084+rand()*.22,.985],[.012,.72+rand()*.16],[.012,.18]];
      for(const [l,t] of corners){
        const u=THREE.MathUtils.lerp(start-.039,end+.039,l+(rand()-.5)*.075);
        const low=seam(u,row)-(row===0?.32:.026);
        const high=seam(u,row+1)+.031;
        const y=THREE.MathUtils.lerp(low,high,t+(rand()-.5)*.119);
        const w=(row+t)*.22+normal+rand()*.14+.096;
        const bevel=.57+.34*rand();
        const cut=plane+(l-.5)*slant+(t-.5)*lean+.038*(rand()-.5);
        ring.push(xyz(u,w,y));
        front.push(xyz(c+(u-c)*bevel,cut,THREE.MathUtils.lerp((low+high)*.5,y,bevel)));
        rear.push(xyz(u,w+.82,y));
      }
      const center=xyz(c,plane,(seam(c,row)+seam(c,row+1))*.5);
      for(let j=0;j<8;j++){
        const k=(j+1)%8;
        stonework.tint=color;
        stonework.tri(front[j],front[k],center);
        stonework.tint=[color[0]*.89,color[1]*.88,color[2]*.88];
        stonework.quad(front[j],ring[j],ring[k],front[k]);
        stonework.tint=[color[0]*.69,color[1]*.68,color[2]*.64];
        stonework.quad(ring[j],rear[j],rear[k],ring[k]);
      }
      start=end;
    }
  }
  // Fine painted steel guard. Main stanchions sit behind the last stone course.
  const panels=Math.round((span-8)/1.68);
  for(let k=0;k<=panels;k++){
    const u=4+(span-8)*k/panels;
    const post=(u:number,h:number)=>xyz(u,1.38,top(u)+h);
    posts.add(post(u,-.13),post(u,1.07),.028);
    if(!k)continue;
    const a=4+(span-8)*(k-1)/panels;
    for(const t of [.13,.94,1.04])posts.add(post(a,t),post(u,t),t>1?.027:.016);
    for(let j=1;j<11;j++){
      const v=THREE.MathUtils.lerp(a,u,j/11);
      posts.add(post(v,.13),post(v,.94),.009);
    }
  }
  soil.put(g,'estate-8-retaining-fill',mat.soil);
  mulch.put(g,'estate-8-retaining-bed',mat.soil);
  kerb.put(g,'estate-8-retaining-granite',mat.kerb);
  turf.put(g,'estate-8-retaining-slope',mat.grass);
  stonework.put(g,'estate-8-retaining-stone',gardenStone(),true);
  posts.put(g,'estate-8-retaining-rail',mat.steel);
}
