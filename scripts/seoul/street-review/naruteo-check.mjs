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
const known=['taebongTerrain','taebongStructure','naruteoPlay','naruteoChurch','taebongCrossing','naruteoSurvey','naruteoStreet','seochoEntry','streetField','jagokCrossing','roadGaps','hdRoads','railCells','portalMarks','railCorridor','landscapeDetails','civilWorks','infrastructureKit','roads'];
const fakeCanvas=()=>new Proxy({canvas:{}},{get:(target,k)=>target[k]??(()=>{})});
const doc={createElement:()=>({getContext:fakeCanvas})};
function load(name){
  if(name.startsWith('three'))return req(name);
  if(name==='./replica')return {replicaList:()=>[],replicasReady:()=>Promise.resolve()};
  if(name==='../../render/realism')return {pbrMaterial:()=>new THREE.MeshStandardMaterial()};
  if(name==='./cuts')return {applyCut:m=>m};
  if(name==='./structures')return {structOn:()=>true};
  if(name==='./treeModels')return {treeField:()=>new THREE.Group()};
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
const hd=load('./hdRoads'), street=load('./naruteoStreet'),s=load('./naruteoSurvey');
const h=(x,z)=>hd.planeH(ground,x,z);
const out='refs/street-review/';
const records=JSON.parse(fs.readFileSync(out+'naruteo-hd.json','utf8')).stripes;
const by=fn=>records.filter(([d,u])=>fn(...s.naruteoPoint(d,u)));
const excluded=by(s.formerNaruteoZebra),yellow=by(s.naruteoYellow);
assert.equal(excluded.length,9);
assert.equal(yellow.length,15);
assert(s.naruteoPlanted.every(q=>Math.abs(s.naruteoFrame(...q)[1]-3.24)<.001));
function sample(owners){
  const faces=[],parts={},footprint=new Map();
  let n=0;
  for(const own of owners){
    const g=new THREE.Group(),b={quad(pts){
      assert(pts.flat().every(Number.isFinite));
      for(const [x,y,z] of pts)assert(Math.abs(y-h(x,z)-.118)<.005);
      faces.push(pts);
    }};
    street.addNaruteoStreet(b,g,h,own);
    g.traverse(o=>{
      if(!o.isMesh)return;
      const a=o.geometry.getAttribute('position');
      assert(a.array.every(Number.isFinite));
      parts[o.name]=(parts[o.name]||0)+a.count;
      n+=a.count;
      if(o.name==='hd-naruteo-pavement'||o.name==='hd-naruteo-words'){
        for(let i=0;i<a.count;i+=4){
          const k=Array.from(a.array.slice(i*3,i*3+12)).join('/');
          footprint.set(k,(footprint.get(k)||0)+1);
        }
      }
    });
  }
  return {faces,parts,surfaces:[...footprint.entries()].sort(),n};
}
const all=sample([()=>true]);
const split=sample([-9200,-9000].map(x0=>(x,z)=>x>=x0&&x<x0+200&&z>=-1000&&z< -800));
assert.deepEqual(split.parts,all.parts);
assert.deepEqual(split.surfaces,all.surfaces);
assert.deepEqual(split.faces.map(p=>JSON.stringify(p)).sort(),all.faces.map(p=>JSON.stringify(p)).sort());
assert.equal(new Set(split.faces.map(p=>JSON.stringify(p))).size,split.faces.length);
assert(split.surfaces.every(([k,n])=>n===1));
const result={excluded,yellow,treeLocations:s.naruteoPlanted,parts:split.parts,vertices:split.n,roadQuads:split.faces.length,
  surfaceQuads:split.surfaces.length,duplicateFaces:0,lostOnBoundary:0};
fs.writeFileSync(out+'naruteo-check.json',JSON.stringify(result,null,2));
console.log(result.parts,result.roadQuads,result.surfaceQuads);
// Surface sample vertices are stored for a separate, GEOS-based road containment check.
const rows={road:split.faces.flat().map(([x,y,z])=>[x,z]),walk:[]};
for(const [values] of split.surfaces){
  const a=values.split('/').map(Number);
  for(let i=0;i<a.length;i+=3){
    const [x,y,z]=a.slice(i,i+3);
    rows[y-h(x,z)>.18?'walk':'road'].push([x,z]);
  }
}
fs.writeFileSync(out+'naruteo-samples.json',JSON.stringify(rows));
