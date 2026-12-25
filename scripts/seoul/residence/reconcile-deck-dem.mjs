// Geometry-only review. Uses the shipped TypeScript modules and local SBLD files, no WebGL context.
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';
import * as THREE from 'three';

registerHooks({
  resolve(spec, parent, next) {
    if (spec.startsWith('.') && parent.parentURL?.endsWith('.ts')) {
      const url = new URL(spec + '.ts', parent.parentURL);
      if (existsSync(url)) return {url: url.href, shortCircuit: true};
    }
    return next(spec, parent);
  },
  load(url, context, next) {
    if (url.endsWith('.ts')) {
      const options = {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext};
      const source = ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:options}).outputText;
      return {format:'module',source,shortCircuit:true};
    }
    return next(url,context);
  }
});
const local = path => readFileSync('public/' + path);
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null}});
globalThis.location={search:''};
globalThis.fetch = async path => {
  assert.match(path,/^\/seoul-(bld(-dong)?|ground)\/([-_0-9]+\.bin|index\.json)/);
  const blob = local(path.slice(1).split('?')[0]);
  return {ok:true, arrayBuffer:()=>blob.buffer.slice(blob.byteOffset,blob.byteOffset + blob.byteLength),
    json:()=>JSON.parse(blob.toString())};
};

const {rapidChunk, rapidInfoOf, rapidFacade, skylineTile} = await import('../../../src/character/world/seoul/rapidBuildings.ts');
const {FrontageIndex} = await import('../../../src/character/world/seoul/buildingFaces.ts');
const {facadeOf, FACADE, dongNumber} = await import('../../../src/character/world/seoul/facade.ts');
const {extrude} = await import('../../../src/character/world/seoul/rapidExtrusion.ts');
const {BuildingKit} = await import('../../../src/character/world/seoul/buildingKit.ts');
const {refreshNaruteo}=await import('../../../src/character/world/seoul/naruteoBuildingFix.ts');


const {SeoulGround}=await import('../../../src/character/world/seoul/ground.ts');
const summary={};let ground = new SeoulGround();
function H(x,z) {const h=ground.sample(x,z);assert(Number.isFinite(h),[x,z,h].join('/'));return h;}
const area = f => {
  let total=0;
  for(let i=0,j=f.length-2;i<f.length;j=i,i+=2) total += (f[i]*f[j+1]-f[i+1]*f[j]);
  return Math.abs(total)*.5;
};
const shots=JSON.parse(readFileSync('refs/roadview/residence/captures.json','utf8'));
summary.cameras={};
for(const frame of Object.values(shots))for(const n of frame.points){
  if(!(n>=1 && n<=9 || n>=12 && n<=19 || n===24 || n>=27 && n<=44 || n>=95 && n<=110))continue;
  const x=111320*Math.cos(37.5025*Math.PI/180)*(frame.lon-127.115), z=110574*(37.5025-frame.lat);
  ground=new SeoulGround();
  await ground.ensure(x-40,z-40,x+40,z+40);
  summary.cameras[n]={id:frame.id,x,z,terrain:H(x,z)};
}
const grids={};
for (const n of [6,24]) {
ground=new SeoulGround();
const w=summary.cameras[n],v=[.30235743,-.95319462],d=[.95319462,.30235743];
await ground.ensure(w.x-165,w.z-165,w.x+165,w.z+165);
const rows=[];
for(let i=-122;i<=122;i++) {
 const r=[];
 for(let j=-44;j<=55;j++) r.push(H(w.x+v[0]*i+d[0]*j,w.z+v[1]*i+d[1]*j));
 rows.push(r);
 if(i%10===0)console.log(i,[-17,-7,0,8,15,18,22,30].map(j=>r[j+44].toFixed(2)).join(' '));
}
grids[n]={w,v,d,rows};
}
writeFileSync('refs/residence/reconcile-deck-dem.json',JSON.stringify({grids,view:summary.cameras},null,1));
