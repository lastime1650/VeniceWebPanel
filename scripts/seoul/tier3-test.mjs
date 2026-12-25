import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {views} from './tier3-views.mjs';

const root='refs/tier3/',assets='public/seoul-landscape/';
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const data=read(root+'coverage.json');
const idx=read('public/seoul-trees/index.json');
const histogram=Object.fromEntries(idx.species.map(k=>[k,0]));
for(const key of idx.tiles){
  const {t}=read('public/seoul-trees/'+key+'.json');
  assert.equal(t.length%3,0);
  for(let i=2;i<t.length;i+=3){
    const sp=idx.species[t[i]];
    assert(sp!==undefined && Number.isFinite(t[i-2]) && Number.isFinite(t[i-1]));
    histogram[sp]++;
  }
}
const trees=Object.values(histogram).reduce((a,b)=>a+b);
assert.equal(trees,287635);
const species={source:idx.source,tiles:idx.tiles.length,trees,histogram};
fs.writeFileSync(root+'species.json',JSON.stringify(species,null,2));
const zones=read(assets+'index.json'),grid=new Set();
let wet=0;
for(const name of zones){
  const buf=gunzipSync(fs.readFileSync(assets+name+'.bin'));
  assert.equal(buf.toString('ascii',0,4),'SW03');
  assert.equal(buf.length,8+buf.readUInt32LE(4)*120004);
  for(let p=8;p<buf.length;p+=120004){
    const x=buf.readInt16LE(p),z=buf.readInt16LE(p+2),key=x+'_'+z;
    assert.equal((x>>2)+'_'+(z>>2),name);
    assert(!grid.has(key));grid.add(key);
    const d=new Int8Array(buf.buffer,buf.byteOffset+p+80004,40000);
    for(let k=0;k<d.length;k++)if(d[k]>0)wet++;
  }
}
assert.equal(wet,data.waterSamples);
assert.equal(grid.size,data.waterTiles);
assert.equal(gunzipSync(fs.readFileSync(assets+'relief.bin')).length,4*data.reliefSamples);
console.log({trees,wet,zones:zones.length,tiles:grid.size,relief:data.reliefSamples});
const tag=process.argv[2];
if(tag){
  const run=read(root+tag+'/qa.json');
  for(const key of ['errors','consoleErrors','missing'])assert.deepEqual(run[key],[],key);
  const shots=run.shots;
  const expected=views.flatMap(v=>v[3].map(p=>p[0]));
  assert.deepEqual(shots.map(s=>s.pose[0]),expected);
  const checks=[];
  for(const s of shots){
    const k=s.pose[0],land=s.land;
    assert(land.status.relief && !land.status.failures && land.status.time>0,k);
    assert.deepEqual(land.conflicts,[],k+' B1');
    assert(s.chunks>=25 && s.gateClear && s.signal==='function' && s.fps>0,k);
    assert.equal(s.life.created-s.life.disposed,s.batches,k);
    assert.equal(s.iconLife.created-s.iconLife.disposed,s.models.length,k);
    assert(land.layers['land-relief']===1,k);
    if(['han','seok','cheong','yang','tan','return'].includes(k))assert(land.layers['land-water'] && land.layers['land-shore'],k);
    if(['nam','buk','gwan','um'].includes(k))assert(land.layers['land-grove'] && land.layers['land-earth'] && land.layers['land-ridge']===1,k);
    if(k==='bike')assert(land.layers['land-cycleway'],k);
    if(k==='zelkova')assert(land.layers['land-grate'],k);
    const sum=key=>land.zones.reduce((a,b)=>a+(b[key]??0),0);
    checks.push({k,trees:land.trees,grates:sum('grates'),beds:sum('beds'),b1Excluded:sum('b1'),groveTrees:sum('planted'),shoreSections:sum('shore'),pathSections:sum('paths')});
  }
  for(const key of ['grates','beds','b1Excluded','groveTrees','shoreSections','pathSections'])assert(checks.some(c=>c[key]>0),key);
  assert.deepEqual(shots[0].camera,shots.at(-1).camera);
  assert.deepEqual(shots[0].land.layers,shots.at(-1).land.layers);
  fs.writeFileSync(root+tag+'/checks.json',JSON.stringify(checks,null,2));
  console.log(tag,shots.length,'views, no B1 trunk conflicts or failed resources');
}
