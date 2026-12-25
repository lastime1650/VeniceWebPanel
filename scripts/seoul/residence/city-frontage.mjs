// Exercise the exact queue predicate, then compare neighbourhood inventories.
// This script doesn't load the renderer or change the reference captures.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {transformSync} from 'esbuild';
import {atomicWrite} from '../../render/atomic-write.mjs';
const root='refs/residence/city/',first='backup/residence-city-20261214-0313/frontage/';
const file='src/character/world/seoul/seoulWorld.ts';
const src=fs.readFileSync(file,'utf8'),start=src.indexOf('  private frontageReady('),end=src.indexOf('  private fetchChunk(',start);
assert(start>0&&end>start);
const moduleSrc='export default class Harness {states = new Map();\n'+src.slice(start,end)+'}';
const js=transformSync(moduleSrc,{loader:'ts',format:'esm'}).code;
const {default:Harness}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const test=new Harness();
function state(i,j,loading=true){
  const key=i+','+j;
  const s={i,j,key,loading};
  test.states.set(key,s);
  return s;
}
const center=state(3,-7,false);
const neighbours=[];
for(let i=2;i<=4;i++)for(let j=-8;j<=-6;j++){
  if(i!==3||j!==-7)neighbours.push(state(i,j));
}
const distant=state(0,0);
let cases=0;
function arrival(index) {
  if(index<neighbours.length){
    for(let i=index;i<neighbours.length;i++){
      [neighbours[i],neighbours[index]]=[neighbours[index],neighbours[i]];
      arrival(index+1);
      [neighbours[i],neighbours[index]]=[neighbours[index],neighbours[i]];
    }
    return;
  }
  delete center.frontageWait;
  for(const s of neighbours)s.indexed=false;
  for(const s of neighbours){
    assert(!test.frontageReady(center));
    s.indexed=true;
  }
  assert(test.frontageReady(center));
  assert(distant.loading&&neighbours.every(n=>n.loading));
  cases++;
}
arrival(0);
assert.equal(cases,40320);
// A failed request, a retry and a change of view must not block the queue.
delete center.frontageWait;
const a=neighbours[0],b=neighbours[4];
a.indexed=b.indexed=false;
assert(!test.frontageReady(center));
a.loading=false;
assert(!test.frontageReady(center));
state(b.i,b.j);
assert(test.frontageReady(center));
test.states.clear();
assert(test.frontageReady(state(5,9,false)));
const old=kind=>JSON.parse(fs.readFileSync(first+kind+'/qa.json','utf8')).shots;
const now=kind=>JSON.parse(fs.readFileSync('refs/residence/'+kind+'/qa.json','utf8')).shots;
function compare(get) {
  const all=[];
  for(const pre of ['','city/']){
    const dev=get(pre+'final'),dist=get(pre+'dist');
    assert.equal(dev.length,pre?42:170);
    assert.equal(dev.length,dist.length);
    for(const [i,x] of dev.entries()){
      const b=dist[i],id=x.pose[0];
      assert.deepEqual(x.pose,b.pose);
      const left=x.counts,right=b.counts;
      const diff={};
      for(const k of ['shops','inferredDoors','portalHardware','apartmentFrames','sashTracks','domesticSashes','openWalks']){
        if(left[k]!==right[k])diff[k]=[left[k]??0,right[k]??0];
      }
      if(x.residence.levels.seen!==b.residence.levels.seen)
        diff.samples=[x.residence.levels.seen,b.residence.levels.seen];
      if(Object.keys(diff).length)all.push({id,diff});
    }
  }
  const count=keys=>all.filter(r=>keys.some(k=>r.diff[k])).length;
  return {views:212,shopOrEntry:count(['shops','inferredDoors']),levels:count(['samples']),total:all.length,differences:all};
}
const compareDist=process.argv[2]==='dist';
const result={orders:cases,first:compare(old),...(compareDist?{current:compare(now)}:{})};
console.log(cases,'orders tested');
for(const o of [result.first,result.current].filter(Boolean))
  console.log(o.views,'views, entry or shop',o.shopOrEntry,'levels',o.levels,'any',o.total);
await atomicWrite(root+(compareDist?'frontage':'frontage-before')+'.json',JSON.stringify(result,null,2)+'\n');
