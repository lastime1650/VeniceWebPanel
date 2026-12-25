// Run with no argument for inventory checks, or pass final / dist for complete Edge captures.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {views} from './tier4-views.mjs';
const root='refs/tier4/';
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const data=read('public/seoul-infrastructure/index.json'),raw=read(root+'stations.json'),m=read(root+'metro-summary.json');
const {exits,colors,portals,under,walls,fixtures}=data;
const placement=read(root+'placement.json');
assert.equal(placement.checked,exits.length+fixtures.length);
for(const k of ['pairs','nearby','closePairs','roads'])assert.deepEqual(placement[k],[],k);
assert(placement.maxOffset<=12.01);
assert.equal(new Set(exits.map(e=>e.station+'|'+e.ref)).size,exits.length);
assert.deepEqual(exits,raw.exits.map(({node,source,sourceWidth,...row})=>row));
assert.equal(exits.length,m.total);
assert.equal(exits.length,new Set(exits.map(x=>x.id)).size);
assert.equal(m.total+m.excluded,m.matches);
assert.equal(exits.filter(x=>x.w>0).length,m.models);
assert.equal(exits.filter(x=>x.w>0&&x.es.length>0).length,m.es);
assert.equal(exits.filter(x=>x.w>0&&!['미확인','미설치'].includes(x.roof)).length,m.shelter);
const line={};
for(const x of [...exits,...portals,...fixtures,...under])assert([x.x,x.z,x.a].every(Number.isFinite));
for(const x of exits){
  assert(x.lines.length && x.station && x.ref);
  for(const n of x.lines){
    assert(n>0 && n<=9 && /^#[a-f\d]{6}$/i.test(colors[n]));
    line[n]=(line[n]??0)+1;
  }
  assert((x.w>0&&x.length>0)||(x.w===0&&x.length===0));
}
assert.equal(Object.keys(line).length,9);
for(const [n,total] of [[1,4],[2,2],[3,4]])assert.equal(portals.filter(o=>o.name==='남산'+n+'호터널').length,total);
for(const o of portals)assert(o.name&&o.width>3&&o.lanes>0&&o.depth>10&&Number.isFinite(o.base));
assert.equal(under.length,2);
for(const w of walls)assert(w.p.length>=2 && w.h>0 && w.p.flat().every(Number.isFinite));
const street={};
for(const o of fixtures)street[o.kind]=(street[o.kind]??0)+1;
assert.equal(new Set(fixtures.map(o=>o.id)).size,fixtures.length);
assert(street.bench&&street.bin&&street.post&&street.power);
const hd=fs.readFileSync('src/character/world/seoul/hdFacilities.ts','utf8');
assert(hd.includes('((sec % 48) + 48) % 48'));
const stats={...m,stations:new Set(exits.map(x=>x.station)).size,line,signOnly:m.total-m.models,
  tunnels:new Set(portals.map(o=>o.name)).size,mouths:portals.length,under:under.length,barriers:new Set(walls.map(o=>o.id)).size,
  screens:walls.length,clear:walls.filter(o=>o.clear).length,fixtures:fixtures.length,street};
fs.writeFileSync(root+'coverage.json',JSON.stringify(stats,null,2));
console.log(stats);
const tag=process.argv[2];
if(tag){
  const run=read(root+tag+'/qa.json');
  for(const key of ['errors','consoleErrors','missing'])assert.deepEqual(run[key],[],key);
  const shots=run.shots;
  assert.deepEqual(shots.map(s=>s.pose[0]),views.flatMap(v=>v[3].map(p=>p[0])));
  const checks=[];
  for(const s of shots){
    const k=s.pose[0],land=s.land,{counts,status}=s.infra;
    assert(status&&!status.failures && status.cells===s.chunks,k+' cell state');
    assert.equal(status.holes,status.models+status.portals,k);
    assert.equal(counts['infra-exit-number']??0,status.signs,k);
    assert.equal(counts['infra-exit-back']??0,status.signs,k);
    assert(status.signs>=status.models,k);
    assert(land.status.relief && !land.status.failures && land.status.time>0,k);
    assert.deepEqual(land.conflicts,[],k+' B1');
    assert(s.chunks>=25 && s.gateClear && s.signal==='function' && s.fps>0,k);
    assert.equal(s.life.created-s.life.disposed,s.batches,k);
    assert.equal(s.iconLife.created-s.iconLife.disposed,s.models.length,k);
    if(/^exit[1-9]$|^transfer$|^steps$/.test(k))assert(status.models>0,k);
    if(k==='signs')assert(status.signs-status.models>=2,k);
    if(k==='deck')assert(status.models>0,k);
    if(/^nam[123]$|^bore1$/.test(k))assert(status.portals>0,k);
    if(['ramp','bore'].includes(k))assert(status.under,k);
    if(k==='sound')assert(status.screens>0&&counts['infra-acoustic-pane'],k);
    if(k==='power')assert(counts['infra-utility'],k);
    if(k==='post')assert(counts['infra-post'],k);
    if(k==='bench')assert(counts['infra-street-wood'],k);
    if(k==='bin')assert(counts['infra-street-steel'],k);
    checks.push({k,...status,counts});
  }
  for(const key of ['hd-tactile','hd-tactile-guidance','hd-drains','hd-manholes'])assert(checks.some(c=>c.counts[key]>0),key);
  assert.deepEqual(shots.find(s=>s.pose[0]==='exit2').camera,shots.at(-1).camera);
  fs.writeFileSync(root+tag+'/checks.json',JSON.stringify(checks,null,2));
  console.log(tag,shots.length,'views, no B1 trunk conflicts or failed resources');
}
