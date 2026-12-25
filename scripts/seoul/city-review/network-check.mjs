// CPU-only check of the TypeScript geometry generators with the actual HD and DTM tiles.
// DOM-only loading is stubbed here. WebGL/shader and visual tests run in the parent QA pass.
import fs from 'node:fs';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {createRequire} from 'node:module';
const req=createRequire(import.meta.url), THREE=req('three');
const root='src/character/world/seoul/';
const cache=new Map();
const localFetch=async path=>{
  const src='public'+path.split('?')[0];
  return fs.existsSync(src)?new Response(fs.readFileSync(src)):new Response(null,{status:404});
};
function signal(){return Object.fromEntries(['lensR','lensY','lensGa','lensG','pedR','pedG'].map(k=>[k,new THREE.MeshStandardMaterial()]))}
const known=['estateCourtPlan','resolvedEstatesGatesData','estateApproach','estateApproachData','estateApproachDistricts','estateApproachSurfaceData','residencePavingData','residencePaving','taebongTerrain','taebongStructure','naruteoPlay','naruteoChurch','taebongCrossing','naruteoSurvey','naruteoStreet','seochoEntry','streetField','jagokCrossing','roadGaps','hdRoads','railCells','portalMarks','railCorridor','landscapeDetails','civilWorks','infrastructureKit','roads'];
// Use the real title and ring decoder when a revised parcel is within the
// test area. The network fixture keeps its own canvas, signals and local fetch.
await import('../residence/runtime.mjs');
globalThis.fetch=localFetch;
const rapid=await import('../../../src/character/world/seoul/rapidBuildings.ts');
const fakeCanvas=()=>new Proxy({canvas:{}},{get:(target,k)=>target[k]??(()=>{})});
const doc={createElement:()=>({getContext:fakeCanvas})};
function load(name){
  if(name.startsWith('three'))return req(name);
  if(name==='./rapidBuildings')return rapid;
  if(name==='./replica')return {replicaList:()=>[],replicasReady:()=>Promise.resolve()};
  if(name==='../../render/realism')return {pbrMaterial:()=>new THREE.MeshStandardMaterial()};
  if(name==='./cuts')return {applyCut:m=>m};
  if(name==='./structures')return {structOn:()=>true};
  if(name==='./treeModels')return {treeField:()=>new THREE.Group(),formAsset:name=>name};
  if(name==='./hdFacilities')return {hdFacilitiesCell:async()=>null,openFacBlockersIn:async()=>[],hitOpenBlocker:()=>false,getSigMats:()=>({A:signal(),B:signal()})};
  if(name==='./groundOpenings')return {infrastructureOn:()=>true};
  const key=name.replace(/^\.\//,'');
  if(!known.includes(key))return {};
  if(cache.has(key))return cache.get(key);
  const code=fs.readFileSync(root+key+'.ts','utf8');
  const js=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const result={};cache.set(key,result);
  new Function('require','exports','fetch','document','location',js)(load,result,localFetch,doc,{search:''});
  return result;
}
const dem=new Map();
function ground(x,z){
  const i=Math.floor(x/1000),j=Math.floor(z/1000),key=i+'_'+j;
  if(!dem.has(key)){
    const raw=zlib.gunzipSync(fs.readFileSync('public/seoul-ground/'+key+'.bin'));
    const n=raw.readUInt16LE(6),base=raw.readFloatLE(20),q=raw.readFloatLE(24);
    const y=new Float64Array(n*n);
    for(let k=0;k<n*n;k++)y[k]=raw.readInt16LE(32+2*k)*q+(k%n?y[k-1]:k?y[k-n]:base);
    dem.set(key,{n,y});
  }
  const {n,y}=dem.get(key);
  return y[Math.round((z-j*1000)/5)*n+Math.round((x-i*1000)/5)];
}
THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
const hd=load('./hdRoads'), sf=load('./streetField');
const raw=await hd.hdStreetField(-3200,-11000);
const field=hd.mergeHdField(raw,sf.streetField([],-3200,-11000));
const seen=new Map();
for(const [key,entry] of Object.entries(load('./railCells').railCells)){
  const [i,j]=key.split(',').map(Number);
  for(const row of JSON.parse(entry)){
    assert.equal((row.length-4)%5,0);
    assert.ok(row.length>=14);
    assert.ok(row.every(Number.isFinite));
    for(const k of [4,row.length-5]){
      const [x,z,y,a,width]=row.slice(k,k+5);
      if(x%20000 && z%20000)continue;
      const id=(x+i*20000)+','+(z+j*20000);
      if(!seen.has(id))seen.set(id,[]);
      seen.get(id).push([row[0],row[1],y,a,width]);
    }
  }
}
for(const [key,sections] of seen){
  assert.equal(sections.length,2,key);
  assert.deepEqual(sections[0],sections[1],key);
}
const report={railSeams:seen.size,rail:[],road:{},tunnel:{},bam:[]};
function verify(group){
  assert.ok(group);
  for(const obj of group.children){
    if(!obj.geometry)continue;
    const geo=obj.geometry;
    for(const key of ['position','normal','color']){
      const buf=geo.getAttribute(key);
      if(buf)assert.ok(buf.array.every(Number.isFinite),obj.name+' '+key);
    }
    if(obj.instanceMatrix)assert.ok(obj.instanceMatrix.array.every(Number.isFinite));
    if(geo.index)assert.ok(geo.index.array.every(k=>k<geo.attributes.position.count));
  }
}
const rail=load('./railCorridor'),civil=load('./civilWorks'),kit=load('./infrastructureKit');
for(const [i,j] of [[-35,-36],[-35,-35],[-34,-36],[-23,-13],[-8,-15]]){
  const g=new THREE.Group();
  rail.addRailCorridor(g,i,j,ground);
  verify(g);
  const n=g.getObjectByName('rail-sleepers')?.count;
  if(n)report.rail.push({i,j,sleepers:n});
}
assert.ok(report.rail[0].sleepers>300);
const check=(x,z)=>x+3200+(z+11000)*201;
const r=check(-3114,-10952);
assert.ok(field.d[r]>.1&&field.d[r]<.32);
assert.ok(Math.abs(field.d[r]-field.w[r])<.02);
report.road.junghwa=[field.d[r],field.w[r]];
let cracks=0,samples=0;
const mask={...field,d:field.w};
for(let x=-3118;x<=-3109;x+=.05)for(let z=-10953;z<=-10949;z+=.02){
  const d=sf.sampleField(field,x,z),w=sf.sampleField(mask,x,z);
  if(d>.02&&d<.34){
    samples++;
    if(w<-.05)cracks++;
  }
}
assert.equal(cracks,0);
report.road.sidewalkSamples=samples;
report.road.uncovered=cracks;
for(const x of [-1000,-800]){
  const g=await hd.hdRoadsCell(x,2800,200,ground);
  verify(g);
  const median=g.getObjectByName('hd-bam-median'),paint=g.getObjectByName('hd-paint');
  assert.ok(median&&paint);
  report.bam.push({x,medianVertices:median.geometry.attributes.position.count,
    paintVertices:paint.geometry.attributes.position.count});
}
const portals=JSON.parse(fs.readFileSync('public/seoul-infrastructure/index.json','utf8')).portals;
const mats=kit.materials();
let lines=0;
for(const o of portals){
  const g=new THREE.Group(),q=new kit.Kit(g,mats,'tunnel'),holes=[];
  civil.portal(q,o,ground,holes);q.finish();verify(g);
  assert.equal(holes.length,1);
  assert.equal(holes[0].length,o.depth+13);
  const paint=g.getObjectByName('infra-tunnel-lane');
  assert.ok(paint);
  assert.ok(paint.material.polygonOffsetFactor<g.getObjectByName('infra-tunnel-tarmac').material.polygonOffsetFactor);
  lines+=paint.geometry.attributes.position.count;
}
report.tunnel={portals:portals.length,paintVertices:lines};
const jf=await hd.hdStreetField(-800,2600);
const j=load('./jagokCrossing'),jg=new THREE.Group(),jfaces=[];
const cangle=33.62*Math.PI/180;
const jagPt=(s,u)=>[-707.80329791+Math.sin(cangle)*s-Math.cos(cangle)*u,2637.2673018+Math.cos(cangle)*s+Math.sin(cangle)*u];
j.jagokCrossing({quad:p=>jfaces.push(p)},jg,(x,z)=>hd.planeH(ground,x,z));
let max=-100,off=0,bad=[];
for(const [i,q] of jfaces.entries()){
  for(const [x,y,z] of q){
    let d=sf.sampleField(jf,x,z);max=Math.max(max,d);if(d>.02){off++;bad.push([i,d.toFixed(2)])}
  }
}
const poles=j.jagokPoles.map(([s,u])=>{let [x,z]=jagPt(s,u);return {x,z,d:sf.sampleField(jf,x,z),w:sf.sampleField({...jf,d:jf.w},x,z)}});
verify(jg);
assert.equal(off,0);
assert.ok(poles.every(o=>o.w>.34&&o.d>.34));
const jagCell=await hd.hdRoadsCell(-800,2600,200,ground);
verify(jagCell);
assert.ok(jagCell.getObjectByName('hd-jagok-signals'));
report.jagok={paintCorners:jfaces.length*4,beyondRoad:off,nearestEdge:-max,poles};
fs.writeFileSync(process.argv.includes('--residence')?'refs/residence/network-check.json':'refs/city-review/network-check.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
