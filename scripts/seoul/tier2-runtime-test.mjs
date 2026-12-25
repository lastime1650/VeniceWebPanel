// Run the TypeScript loader against controlled successes, failures and delayed responses.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {buildSync} from 'esbuild';
import {createRequire} from 'node:module';
const {Group,Vector3,Mesh,BoxGeometry,MeshStandardMaterial}=createRequire(import.meta.url)('three');
import {setImmediate as tick} from 'node:timers/promises';
const code=buildSync({entryPoints:['src/character/world/seoul/seoulLandmarks.ts'],bundle:true,format:'cjs',platform:'node',write:false,packages:'external'}).outputFiles[0].text;
const api={exports:{}};
const read=k=>JSON.parse(fs.readFileSync('public/seoul-landmarks/'+k+'.json'));
const lotte=read('buildings')[0],bridges=read('bridges');
const [i,j,x,z,n]=lotte.source[0];
const pts=JSON.parse(fs.readFileSync('refs/tier2/survey.json')).find(r=>r.i===i&&r.j===j&&r.f.length===n&&Math.round(r.f[0]*20)===x&&Math.round(r.f[1]*20)===z).f;
const fetch=async path=>Response.json(path.endsWith('bridges.json')?bridges:[lotte]);
const warnings=[];
new Function('module','require','fetch','console',code)(api,createRequire(import.meta.url),fetch,{warn:(...a)=>warnings.push(a)});
const pos=new Vector3(lotte.x,0,lotte.z),far=new Vector3();
const replica=async (load,roads=false)=>{
  const g=new Group(),layer=new api.exports.SeoulLandmarks(g,{ensure:async()=>{},at:()=>7},true,roads);
  await layer.ready;
  layer.loader.loadAsync=load;
  return {layer,g};
};
let released=0;
const model=async()=>{
  const scene=new Group(),m=new Mesh(new BoxGeometry(),new MeshStandardMaterial());
  m.geometry.addEventListener('dispose',()=>released++);
  scene.add(m);
  return {scene};
};
const bind=async layer=>{
  layer.update(pos,pos);
  await layer.prepare(i,j,[[pts]]);
};
{
  const {layer,g}=await replica(model,true);
  await bind(layer);
  assert.equal(g.children.length,1);
  assert.equal(g.children[0].position.y,7);
  assert.equal(layer.replacement(pts).key,'lotte');
  assert.equal(layer.replacement(pts.slice()),undefined);
  for(const [d,want] of [[410,0],[470,1],[410,1],[350,0]]){
    layer.update(pos,pos.clone().add(new Vector3(d,0,0)));
    await tick();assert.equal(layer.status()[0].lod,want);assert.equal(g.children.length,1);
  }
  layer.update(far,far);
  assert.equal(g.children.length,0);assert.equal(released,3);
  const other=[10,10,30,40];assert.deepEqual(layer.outsideDeck(other),[other]);
  for(const {x,z,axis:[s,o]} of bridges){
    const dx=1/Math.hypot(s,1),dz=-s*dx;
    const line=(a,b)=>[x+dx*a,z+dz*a,x+dx*b,z+dz*b];
    assert.equal(layer.outsideDeck(line(o-5,o+5)).length,0);
    const outside=layer.outsideDeck(line(o-80,o+80));
    assert.equal(outside.length,2);
    assert.deepEqual(outside[0].slice(0,2),line(o-80,o+80).slice(0,2));
  }
  layer.dispose();
}
{
  const fail=async()=>{throw Error('offline')};
  const {layer,g}=await replica(fail);
  await bind(layer);assert.equal(layer.replacement(pts),undefined);assert.equal(g.children.length,0);
  layer.dispose();
  const {layer:b}=await replica(path=>path.includes('.lod1.')?model():fail());
  await bind(b);assert.equal(b.status()[0].lod,1);
  assert.equal(b.replacement(pts).key,'lotte');
  b.dispose();
  assert.equal(warnings.length,3);
}
for(const destroy of [false,true]){
  let finish;
  const {layer,g}=await replica(()=>new Promise(resolve=>{finish=resolve}));
  const loading=bind(layer);await tick();
  if(destroy)layer.dispose();else layer.update(far,far);
  finish(await model());await loading;
  assert.equal(g.children.length,0);assert.equal(layer.replacement(pts),undefined);
  assert.deepEqual(layer.lifecycle,{created:1,disposed:1});
  layer.dispose();
}
console.log('LOD, hysteresis, 8 deck corridors, failed loads and disposal during fetch passed.');
