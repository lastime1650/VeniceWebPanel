// Run from the repository root. Geometry, UVs and material routing use the
// production code. The three photo channels are placeholders for this CPU test.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { delimiter } from 'node:path';
import {build} from 'esbuild';
import * as THREE from 'three';
import assert from 'node:assert/strict';
const src = './src/character/world/seoul/districtUtility';
const bundle = await build({
  stdin:{contents:`export * from '${src}';export * from '${src}Sites';export {street} from './src/character/world/seoul/districtGreenSurvey';export {seoreung} from './src/character/world/seoul/districtGreenSeoreung';`, resolveDir:process.cwd()},
  format:'esm',platform:'node',bundle:true,write:false,logLevel:'error',
  plugins:[{
    name:'cpu-only',
    setup(b) {
      b.onResolve({filter:/\/render\/realism$/},()=>({path:'photo',namespace:'qa'}));
      b.onLoad({filter:/.*/,namespace:'qa'},()=>({contents:'export async function loadPbrMixChannel(){return new globalThis.testTexture()} export function worldMapped(m){return m}'}));
    },
  }],
});
globalThis.testTexture = THREE.Texture;
const {buildDistrictUtility,districtUtilityConflict,districtUtilitySites,districtUtilityRuns,street,seoreung} = await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

const read = file => JSON.parse(readFileSync(file,'utf8'));
const run = process.argv.includes('--seoreung');
const baseline = run ? {position:[-16874.980165,0,-11346.318805]} : read('refs/district-detail/before/hospital.json').target.guides[0];
const [x, base, z] = baseline.position;
const site = run ? districtUtilityRuns.find(s=>s.id==='seoreung-066') : districtUtilitySites.find(s => s.id === 'eungam-331');
assert.ok(site);
const x0 = Math.floor(x/200)*200, z0 = Math.floor(z/200)*200;
const stage = process.argv.find(s=>s.startsWith('--stage='))?.slice(8);
let observed, obstacles = [];
if(stage){
  assert(['proof','final','dist'].includes(stage));
  const name = process.argv.find(s=>s.startsWith('--scene='))?.slice(8) || (run?'seooreung':'hospital');
  assert(/^[\w-]+$/.test(name));
  const runtime = read('refs/district-detail/'+stage+'/'+name+'.json');
  const found = runtime.target.near.filter(([name])=>name==='district-utility/'+site.id);
  assert.equal(found.length,1);
  observed = found[0][1].feet;
  obstacles = runtime.target.raw.flatMap(row => row[2] ?? []).filter(t=>Math.hypot(x-t.x,z-t.z)<27);
  assert(obstacles.length > 0);
  if(run) baseline.position[1] = observed[0][1];
  assert.deepEqual(observed.map(([u,,w])=>[u,w]),site.posts);
  assert(runtime.views.every(view=>view.photo.unready===0));
}
const yy = (u,w) => observed?.find(([x,,z])=>u===x && w===z)?.[1] ?? base + (w-z)*.008 - (u-x)*.003;
const make = (floor = yy) => {
  const g = new THREE.Group();
  buildDistrictUtility(g,x0,z0,200,floor);
  assert.equal(g.children.length,1);
  return g.children[0];
};
const start = performance.now(), group = make(), coldMs = performance.now()-start;
assert.equal(group.name,'district-utility/'+site.id);
assert.equal(group.userData.utility.posts,run?4:3);
assert.equal(group.userData.utility.spans,run?12:21);
assert.equal(group.children.length,4);
const surfaces = {}, meshes = [];
let bytes=0, triangles=0;
for(const mesh of group.children){
  const {geometry:g,material:m}=mesh, n=g.attributes.position.count;
  assert(!g.userData.shared && m.userData.shared);
  assert.equal(m.userData.trafficPrint,false);
  for(const a of [m.map,m.normalMap,m.roughnessMap]) assert.equal(a.userData.polyHaven,m.userData.trafficPhoto);
  for(const name of ['position','normal','color','uv1']){
    assert.equal(g.attributes[name].count,n);
    assert(g.attributes[name].array.every(Number.isFinite));
  }
  assert(g.index.array.every(i=>i<n));
  surfaces[mesh.name.split('/').at(-1)]=m.userData.trafficPhoto;
  bytes += Object.values(g.attributes).reduce((a,v)=>a+v.array.byteLength,0)+g.index.array.byteLength;
  triangles += g.index.count/3;
  meshes.push({name:mesh.name,position:Array.from(g.attributes.position.array),indices:Array.from(g.index.array)});
}
assert.deepEqual(surfaces,{concrete:'concrete_wall_008',rubber:'rubber_tiles',plastic:'weathered_pvc_tank',steel:'blue_metal_plate'});
assert.equal(districtUtilityConflict(x,z,.55),false);
for(const [u,w] of site.posts) assert(districtUtilityConflict(u,w,0));
for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)if(i||j){
  const empty = new THREE.Group();
  buildDistrictUtility(empty,x0+200*i,z0+200*j,200,()=>assert.fail('foreign chunk sampled'));
  assert.equal(empty.children.length,0);
}
const times=[];
for(let t=0;t<12;t++){
  const h = (u,w)=>base+(u-x)*.021-(w-z)*.031+t*.2;
  const a = performance.now(), run = make(h);
  times.push(performance.now()-a);
  for(const [u,y,w] of run.userData.utility.feet) assert.equal(h(u,w),y);
  for(const [i,o] of run.children.entries()){
    assert.equal(o.material,group.children[i].material);
    assert.notEqual(o.geometry,group.children[i].geometry);
    o.geometry.dispose();
  }
}
times.sort((a,b)=>a-b);
const org = group.position.toArray();
const verify = spawnSync('python',['-B','scripts/seoul/district-detail/utility/spatial_check.py',...(process.argv.includes('--osm')?['--osm']:[])],{
  input:JSON.stringify({site,street:run?seoreung:street,obstacles,baseline,meshes,org,feet:group.userData.utility.feet}),
  encoding:'utf8',
  env:{...process.env,PYTHONPATH:['data/seoul/tier4-work/lib','scripts/seoul/infrastructure','scripts/seoul/city-review'].join(delimiter),PYTHONUTF8:'1'},
});
if(verify.status!==0)throw Error(verify.stderr||String(verify.error));
const report = {
  source:site.id, posts:group.userData.utility.posts, spans:group.userData.utility.spans, surfaces,
  supportHeightsFrom:stage || 'inclined CPU test plane', browserFeet:observed,
  indexedMeshes:group.children.length, triangles, attributeAndIndexBytes:bytes,
  node:process.version, coldCpuMs:+coldMs.toFixed(2),medianTwelveWarmCpuMs:+((times[5]+times[6])/2).toFixed(2),
  changingTerrainBuilds:times.length,emptyAdjacentChunks:8, ...JSON.parse(verify.stdout),
};
for(const mesh of group.children)mesh.geometry.dispose();
if(process.argv.includes('--out')){
  const dir='refs/district-detail/utility';
  mkdirSync(dir,{recursive:true});
  writeFileSync(dir+'/check'+(run?'-066':'')+(stage?'-'+stage:'')+'.json',JSON.stringify(report,null,2)+'\n');
}
console.log(JSON.stringify(report,null,2));
