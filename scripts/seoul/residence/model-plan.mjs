// Exercise actual court geometry, indices and DEM. Rasterization and shading
// are checked separately in Edge. This worker does not access any remote URL.
import './runtime.mjs';
import * as THREE from 'three';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir='../../../src/character/world/seoul/';
globalThis.fetch=async url=>{
  const p=path.resolve('public',String(url).split('?')[0].replace(/^\//,''));
  assert(p.startsWith(path.resolve('public')+path.sep));
  return fs.existsSync(p)?new Response(fs.readFileSync(p)):new Response(null,{status:404});
};
const {ricenzCabin}=await import(dir+'ricenzCourt.ts');
const {isRicenzCabin}=await import(dir+'ricenzPlan.ts');
const {rapidChunk}=await import(dir+'rapidBuildings.ts');
const {shopLine}=await import(dir+'jangseungPlan.ts');
const {estateCourts}=await import(dir+'estateCourt.ts');
const {courtTerrain,courtLevel,courtBlock,foreonPt,metroPt,gatePoint,screens,walkStrip}=await import(dir+'estateCourtPlan.ts');
const {south,east,winter,baileyStop}=await import(dir+'estateFrontagePlan.ts');
const {SeoulGround}=await import(dir+'ground.ts');
const {planeH}=await import(dir+'hdRoads.ts');
const {hitOpenBlocker,openFacBlockersIn}=await import(dir+'hdFacilities.ts');
THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
const ctx={save(){},restore(){},fillText(){},translate(){},scale(){},measureText(){return{width:120}}};
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const ground=new SeoulGround();
const H=(x,z)=>{
  const h=ground.sample(x,z);assert(Number.isFinite(h),[x,z,h].join('/'));
  return courtTerrain(x,z,h);
};
const surface=(x,z)=>planeH(H,x,z);

const {jangseungShop}=await import(dir+'jangseungCourt.ts');
const base='refs/residence/models/';
fs.mkdirSync(base,{recursive:true});
for(const [name,build,x,z,anchors]of [
  ['ricenz',ricenzCabin,-2199,-1184,[-2198.50,-1186.75]],
  ['jangseung',jangseungShop,-15413,-313,shopLine.point(26,.2)]
]){
  const group=new THREE.Group();
  await ground.ensure(x-300,z-300,x+300,z+300);
  const y=surface(...anchors);
  build(group,surface);
  const layers=[];
  for(const m of group.children){
    if(m.userData.footway)continue;
    const {position:pos,color:col,uv}=m.geometry.attributes;
    const vertices=Array.from({length:pos.count},(_,i)=>[
      pos.getX(i)-x,pos.getY(i)-y,pos.getZ(i)-z,
      uv.getX(i),uv.getY(i),col.getX(i)/8,col.getY(i)/8,col.getZ(i)/8
    ]);
    assert(vertices.flat().every(Number.isFinite));
    layers.push({name:m.name,vertices,idx:[...m.geometry.index.array]});
  }
  const notes={ricenz:{stations:[23,127,128],outline:'SBLD, 3.70 x 4.74 m',inferred:['rear door','sills and reveals','apron pattern']},
    jangseung:{stations:[97],outline:'OSM w1432706395, NGII B0010000000SHS8PA',inferred:['back walls','store fit-out','relative storey datum','parapet detail']}};
  fs.writeFileSync(base+name+'.json',JSON.stringify({name,origin:[x,y,z],notes:notes[name],layers}));
  console.log(name,x,y,z,layers.length,layers.reduce((s,l)=>s+l.idx.length/3,0));
}
