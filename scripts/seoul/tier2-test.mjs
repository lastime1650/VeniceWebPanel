// Validate the actual GLB binaries and tile ownership, then optionally verify all camera runs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {Box3} from 'three';
import {views} from './tier2-views.mjs';
const root='public/seoul-landmarks/',output='refs/tier2/';
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const survey=read(output+'survey.json');
const specs=[...read(root+'buildings.json'),...read(root+'bridges.json')];
const slots=new Set(),keys=new Set();
const report=[];
for(const {key,source,version} of specs){
  assert(!keys.has(key));keys.add(key);
  for(const [i,j,x,z,n] of source){
    const matches=survey.filter(r=>r.i===i&&r.j===j&&r.f.length===n&&Math.round(20*r.f[0])===x&&Math.round(20*r.f[1])===z);
    assert.equal(matches.length,1,key+' source');
    assert(!slots.has(matches[0].id));slots.add(matches[0].id);
  }
  const models=[];
  for(const level of [0,1]){
    const data=fs.readFileSync(root+key+(level?'.lod1':'')+'.glb');
    assert.equal(createHash('sha256').update(data).digest('hex').slice(0,12),version[level]);
    assert.equal(data.readUInt32LE(8),data.length);
    const {scene}=await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
    const box=new Box3().setFromObject(scene);
    let triangles=0,draws=0;
    scene.traverse(o=>{
      if(!o.isMesh)return;
      const g=o.geometry;
      assert(g.attributes.position.array.every(Number.isFinite));
      assert(g.attributes.normal.array.every(Number.isFinite));
      assert(g.index.array.every(v=>v<g.attributes.position.count));
      assert.equal(g.index.count%3,0);
      draws++;triangles+=g.index.count/3;
      g.dispose();o.material.dispose();
    });
    assert(draws>0&&draws<=5&&triangles>0);
    models.push({triangles,draws,bytes:data.length,min:box.min.toArray(),max:box.max.toArray()});
  }
  const [a,b]=models;
  assert(b.triangles<a.triangles,key+' LOD');
  assert(Math.abs(a.max[1]-b.max[1])<1.6,key+' crown');
  if(key==='lotte')assert(Math.abs(a.max[1]-555)<.5);
  report.push({key,models});
}
assert.equal(specs.length,29);
assert.equal(slots.size,25);
assert.equal(specs.filter(s=>s.source.length).length,21);
assert.equal(specs.find(s=>s.key==='gwang').piers.length,4);
for(const item of specs.filter(s=>!s.source.length)){
  assert(item.axis?.every(Number.isFinite));
  assert(item.river?.level < -20 && item.river?.level > -35);
  assert(item.river.runs.length>0);
  for(const [j,a,b] of item.river.runs){
    assert([j,a,b].every(Number.isInteger) && b>=a);
    assert(Math.abs(j*5-item.z)<900 && Math.abs(a*5-item.x)<900 && Math.abs(b*5-item.x)<900);
  }
}
console.log(keys.size,'landmarks,',slots.size,'matched source footprints');
for(const i of [0,1])console.log('LOD',i,...['triangles','bytes'].map(k=>report.reduce((a,m)=>a+m.models[i][k],0)));
fs.writeFileSync(output+'models.json',JSON.stringify(report,null,2));
if(process.argv[2]){
  const tag=process.argv[2],run=read(output+tag+'/qa.json');
  const original=['original-alt','original','baseline'].flatMap(k=>fs.existsSync(output+k+'/qa.json')?read(output+k+'/qa.json').shots:[]);
  const covered=new Set(),live=new Set(),seen=new Set();
  const expected=views.flatMap(v=>v[3].map(s=>s[0]));
  assert.deepEqual(run.shots.map(s=>s.pose[0]),expected);
  for(const k of ['errors','missing','consoleErrors'])assert.equal(run[k].length,0);
  for(const s of run.shots){
    const prev=original.find(b=>JSON.stringify(b.pose)===JSON.stringify(s.pose));
    assert(prev,s.pose[0]+' pose');
    assert(prev.camera.every((v,i)=>Math.abs(v-s.camera[i])<.001));
    assert(s.signal==='function'&&s.chunks>=25&&s.fps>0);
    const current=new Set(s.models.map(o=>o.key));
    assert.equal(current.size,s.models.length);
    assert.equal(s.iconLife.created-s.iconLife.disposed,s.models.length);
    for(const k of s.bound){covered.add(k);assert(current.has(k),k+' missing after replacement')}
    for(const k of current)live.add(k);
    for(const o of s.models)seen.add(o.lod);
    if(s.pose[0]==='gwang')assert(s.gateClear);
    const name=views.find(v=>v[3].some(p=>p[0]===s.pose[0]))[0];
    const primary={return:'lotte',yeouido:'parc1',gangnam:'samsung'}[name]??name;
    if(keys.has(primary))assert(current.has(primary),s.pose[0]+' '+primary);
    if(name==='b18')assert.equal(s.bound.length,0);
  }
  assert.equal(seen.size,2);
  assert.deepEqual([...keys].filter(k=>!live.has(k)),[]);
  assert.deepEqual(specs.filter(s=>s.source.length&&!covered.has(s.key)).map(s=>s.key),[]);
  for(const s of specs.filter(s=>s.source.length)){
    const max=Math.max(...run.shots.map(shot=>shot.bound.filter(k=>k===s.key).length));
    assert.equal(max,s.source.length,s.key+' duplicate or missing footprint');
  }
  console.log('All',run.shots.length,'matched. Lifecycle',run.shots.at(-1).iconLife);
}
