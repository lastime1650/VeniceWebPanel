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
const {estateCourts}=await import(dir+'estateCourt.ts');
const {courtTerrain,courtLevel,courtBlock,foreonPt,metroPt,gatePoint,screens,walkStrip}=await import(dir+'estateCourtPlan.ts');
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
globalThis.matchMedia=()=>({matches:false});
const {courtSoils,courtSoilAt,courtRootConflict,courtSoilIn}=await import(dir+'estateCourtSoil.ts');
const {courtBeds}=await import(dir+'estateCourtBeds.ts');
const {Rods}=await import(dir+'estateGardenKit.ts');
const {approachShapes}=await import(dir+'estateApproachData.ts');
const contains=(a,x,z)=>{
  let inside=false;
  for(let j=a.length-2,i=0;i<a.length;j=i,i+=2){
    if((a[i+1]>z)!==(a[j+1]>z) && x<a[i]+(a[j]-a[i])*(z-a[i+1])/(a[j+1]-a[i+1]))inside=!inside;
  }return inside;
};
const cells=new Set(),rings=[];
let expected=0;
for(const t of courtSoils){
  const {bb,sections,roots}=t;
  for(let i=Math.floor(bb[0]/200);i<=Math.floor(bb[2]/200);i++){
    for(let j=Math.floor(bb[1]/200);j<=Math.floor(bb[3]/200);j++)cells.add(i+'_'+j);
  }
  for(const [u,v] of roots){
    const [a,b]=courtSoilAt(t,u),p=t.point(u,v);
    assert(v>=a+.21&&v<=b-.21,[t.id,u,v,a,b]);
    assert(courtRootConflict(...p,0),t.id);
    assert(!courtBlock(...p,.21),t.id);
    for(const n of Object.values(approachShapes)){
      assert(!n.carr.some(shape=>shape.reduce((ok,a)=>contains(a,...p)?!ok:ok,false)),t.id+' on road');
    }
    expected++;
  }
  const lo=sections[0][0],hi=sections.at(-1)[0],steps=Math.ceil((hi-lo)/.08);
  const poly=[[],[]];
  for(let i=0;i<=steps;i++){
    const u=lo+(hi-lo)*i/steps;
    courtSoilAt(t,u).forEach((v,k)=>poly[k].push(t.point(u,v)));
  }
  rings.push({id:t.id,outline:[...poly[0],...poly[1].reverse()],roots:roots.map(([u,v,...meta])=>[...t.point(u,v),...meta])});
}
const summary={cells:[],expected,trees:0,shrubs:0,tufts:0,rejected:0,degenerate:0,triangles:0,missing:[],unsafe:[],rings};
const seen=new Set();
for(const cell of cells){
  const [x,z]=cell.split('_').map(n=>Number(n)*200);
  assert(courtSoilIn(x,z));
  await ground.ensure(x-115,z-115,x+315,z+315);
  const fixed=await openFacBlockersIn(x-30,z-30,x+230,z+230);
  const blockers=(x,z,r)=>!!(hitOpenBlocker(fixed,x,z,r)||courtBlock(x,z,r));
  const trees={},shrubs=[],g=new THREE.Group();
  const p=new Rods(),q=new Rods();
  courtBeds(g,x,z,H,shrubs,trees,p,q,blockers);
  const created=g.userData.courtBeds;
  if(!created)continue;
  for(const k of ['trees','shrubs','tufts','rejected'])summary[k]+=created[k];
  summary.cells.push({cell,...created});
  assert.equal(shrubs.length,created.shrubs);
  for(const [id,pts]of Object.entries(trees)){
    assert(fs.existsSync('public/plant-models/'+id),id);
    for(const {x,z} of pts){
      assert(!blockers(x,z,.4));
      assert(!seen.has([x,z].toString()));
      seen.add([x,z].toString());
    }
  }
  for(const m of g.children){
    const pos=m.geometry.getAttribute('position');
    for(let i=0;i<pos.count;i+=3){
      summary.triangles++;
      const [a,b,c]=[i,i+1,i+2].map(k=>new THREE.Vector3().fromBufferAttribute(pos,k));
      const area=new THREE.Triangle(a,b,c).getArea();
      if(!Number.isFinite(area)||area<1e-9)summary.degenerate++;
      if(m.name==='court-bed-stone'&&a.y-surface(a.x,a.z)>.29&&hitOpenBlocker(fixed,a.x,a.z,.039))summary.unsafe.push([m.name,a.x,a.z]);
    }
  }
}
for(const t of rings)for(const p of t.roots){
  if(!seen.has(p.slice(0,2).toString()))summary.missing.push([t.id,p]);
}
// Extract actual ground footprints after the current estate overlays.
// Include neighbouring 1km tiles. Some structures are owned across the border.
const {skylineTile}=await import(dir+'rapidBuildings.ts');
const index=JSON.parse(fs.readFileSync('public/seoul-bld/index.json')).tiles;
const included=new Set(),blocks=[];
for(const a of cells){
  const [x,z]=a.split('_').map(n=>Number(n)*200);
  for(let i=Math.floor((x-250)/1000);i<=Math.floor((x+450)/1000);i++)
    for(let j=Math.floor((z-250)/1000);j<=Math.floor((z+450)/1000);j++)included.add(i+'_'+j);
}
for(const key of included){
  if(!index[key])continue;
  const t=await skylineTile(key);
  assert(t,key);
  for(let i=0;i<t.n;i++){
    if(!Number.isFinite(t.cx[i]+t.cz[i])||t.minH[i]>5)continue;
    if(!courtSoils.some(({bb:[a,b,c,d]})=>t.cx[i]>=a-250&&t.cx[i]<=c+250&&t.cz[i]>=b-250&&t.cz[i]<=d+250))continue;
    const rings=[];
    for(let r=t.ringStart[i];r<t.ringStart[i+1];r++){
      const pts=[];
      for(let v=t.vertStart[r];v<t.vertStart[r+1];v++)pts.push([t.ox+t.verts[2*v]/20,t.oz+t.verts[2*v+1]/20]);
      if(pts.length>2)rings.push(pts);
    }
    if(rings.length)blocks.push([key,i,t.small[i*8],rings]);
  }
}
fs.writeFileSync('refs/residence/court-surfaces.json',JSON.stringify({blocks,approachShapes}));
const {rings:outlines,...totals}=summary;
fs.writeFileSync('refs/residence/court-soil.json',JSON.stringify(summary));
console.log({...totals,cells:cells.size,unsafe:summary.unsafe.slice(0,5),contacts:summary.unsafe.length});
assert.equal(summary.degenerate,0);
assert.equal(summary.trees+summary.missing.length,expected);
assert.equal(summary.unsafe.length,0);
