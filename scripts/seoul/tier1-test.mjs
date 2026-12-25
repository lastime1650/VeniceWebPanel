// CPU geometry regression, independent of WebGL. Run from project root.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { buildSync } from 'esbuild';
import * as THREE from 'three';

const compiled = buildSync({
  stdin: {contents: ['buildingFaces','buildingKit','facade','rapidBuildings'].map(s =>
    "export * from './src/character/world/seoul/"+s+"';").join('\n'),resolveDir:process.cwd()},
  platform:'node',format:'cjs',packages:'external',bundle:true,write:false
});
const api = {exports:{}};
new Function('module','require','localStorage', compiled.outputFiles[0].text)(api,createRequire(import.meta.url),{getItem:()=>null});
const {FrontageIndex,BuildingKit,shopBays,slotBay,inside,atFace,facadeOf,rapidFacade,fits}=api.exports;
const road={ax:-20,az:-4,bx:60,bz:-4,w:4,kind:'primary',car:true};
const pts=[0,0,24,0,24,14,0,14];
const makeIndex=(p,other=[])=>new FrontageIndex([{buildings:[{pts:p,bb:[0,0,24,14]},...other],segs:[road]}],0,0,200);
for(const f of [pts,[0,14,24,14,24,0,0,0],pts.concat([0,0])]) {
  const plan=makeIndex(f).plan(f,[{x:10,z:2}],true);
  assert.equal(plan.area,336);
  assert.equal(plan.faces.length,4);
  assert.equal(plan.faces[plan.front.face].nz,-1);
  for (const face of plan.faces){
    const p=atFace(face,face.length/2,.12);
    assert(!inside(f,p.x,p.z));
  }
}
assert.equal(makeIndex(pts).plan(pts,[],false).front,null);
const adj={pts:[0,-2,24,-2,24,-.25,0,-.25],bb:[0,-2,24,-.25]};
assert(!makeIndex(pts,[adj]).plan(pts,[],true).faces[0].clear);
const cornerIx=new FrontageIndex([{buildings:[{pts,bb:[0,0,24,14]}],segs:[road,{...road,ax:28,az:-6,bx:28,bz:20}]}],0,0,200);
const corner=cornerIx.plan(pts,[{x:2,z:.5},{x:22,z:13}],true);
assert(corner.corner && corner.front && corner.corner.face!==corner.front.face);
assert.deepEqual([...corner.front.indices,...corner.corner.indices].sort(),[0,1]);
for(let l=3.2;l<=200;l+=.25) {
  const n=shopBays(l);
  for(let count=1;count<=Math.min(n,6);count++){
    const slots=new Set(Array.from({length:count},(_,i)=>slotBay(n,count,i)));
    assert.equal(slots.size,count);
    for(const k of slots)assert(k>=0 && k<n);
  }
}
const notched=[[0,0],[18,0],[18,12],[9,12],[9,5],[8,5],[8,12],[0,12]].map(([u,d])=>({u,d}));
assert(!fits(notched,{u:10,d:6,w:3,h:3}));
assert(fits(notched,{u:4,d:6,w:2,h:3}));
const fc=rapidFacade(facadeOf('retail',54,0,13,null,()=>.55),{fc:20,year:2001,fl:13});
assert.equal(fc.fac[0],4);
const ix=makeIndex(pts);
function run(blocked,flat=true) {
  const plan=ix.plan(pts,[],true);Object.assign(plan.front,{first:0,count:2});
  const kit=new BuildingKit(ix,()=>blocked,()=>0,[{type:'sign',text:'카페',room:9},{type:'sign',text:'약국',room:15}]);
  kit.add({pts,fc,plan,base:-.2,top:54,levels:13,flat,year:2001,num:0});
  const batch=kit.build(new THREE.Texture());
  if(!batch)return null;
  const m=batch.mesh;
  batch.update(new THREE.Vector3(12,2,-4));
  const count=m.count;
  assert(count>0);
  for(let i=0;i<count;i++){
    const matrix=new THREE.Matrix4();m.getMatrixAt(i,matrix);
    assert(matrix.determinant()>0 && matrix.elements.every(Number.isFinite));
  }
  batch.update(new THREE.Vector3(1600,10,2000));assert.equal(m.count,0);
  batch.update(new THREE.Vector3(12,2,-4));assert.equal(m.count,count);
  let disposed=0;
  for(const o of [m,m.material,m.geometry])o.addEventListener('dispose',()=>disposed++);
  batch.dispose();assert.equal(disposed,3);
  return m.userData.tier1;
}
const regular=run(false);
assert.equal(regular.shops,2);
assert(regular.coolers && regular.penthouses && regular.awnings && regular.blades);
assert(!run(true).shops);
assert(!run(false,false).parapets);
console.log('PASS: winding, frontage, occlusion, sign slots, concave roof, high retail, blockers, transforms, LOD, disposal',regular);

if(process.argv.includes('--tiles')){
  const root='public/seoul-bld/';
  const index=JSON.parse(fs.readFileSync(root+'index.json','utf8'));
  globalThis.fetch=async path=>{
    assert(path.startsWith('/seoul-bld/'));
    return new Response(fs.readFileSync('public'+path.split('?')[0]));
  };
  const {rapidChunk,rapidInfoOf}=api.exports;
  const total={tiles:0,raw:0,convertedRetail:0,styles:{},shortFootprints:0,withHoles:0};
  for(const [key,[count]] of Object.entries(index.tiles)){
    const [x,z]=key.split('_').map(Number);
    const list=[];
    for(let i=0;i<5;i++)for(let j=0;j<5;j++){
      const rows=await rapidChunk(x*5+i,z*5+j,200);
      assert(rows);
      list.push(...rows);
    }
    const t=await api.exports.rapidDebug.tiles.get(key);
    const repeated=t.cx.reduce((n,v)=>n+Number(v===Infinity),0);
    assert.equal(list.length+repeated,count,'chunk membership '+key);
    total.tiles++;
    total.raw+=list.length;
    for(const [ring,h,minH,kind,,,levels] of list){
      const meta=rapidInfoOf(ring);
      const wall=rapidFacade(facadeOf(kind,h,minH,levels,null,()=>.5),meta);
      assert(wall.fac.every(Number.isFinite));
      const style=wall.fac[0];
      total.styles[style]=(total.styles[style]??0)+1;
      if(meta.courtyard)total.withHoles++;
      if(ring.length<6)total.shortFootprints++;
      if((meta.fc&15)===4 && kind==='retail'){assert.equal(style,4);total.convertedRetail++;}
    }
  }
  console.log('All indexed tile centres, before replica / shelter exclusions',total);
  console.log('Index total',index.counts.buildings,'identical edge duplicates',index.counts.buildings-total.raw);
}
