// Geometry-only verification of the actual tile loader, tile digests and all 200 m owner chunks.
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import ts from 'typescript';

registerHooks({
  resolve(id, parent, next) {
    if (id.startsWith('.') && parent.parentURL?.endsWith('.ts')) {
      const url = new URL(id + '.ts', parent.parentURL);
      if (existsSync(url)) return {url:url.href, shortCircuit:true};
    }
    return next(id,parent);
  },
  load(url, context, next) {
    if (!url.endsWith('.ts')) return next(url,context);
    const options = {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext};
    const source = ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:options}).outputText;
    return {format:'module',source,shortCircuit:true};
  }
});
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null}});
globalThis.location={search:''};
globalThis.fetch = async path => {
  assert.match(path,/^\/seoul-(bld(-dong)?|residence)\/([-_0-9]+\.bin|index\.json)/);
  const filename='public'+path.split('?')[0];
  if (!existsSync(filename)) return {ok:false};
  const blob=readFileSync(filename);
  return {ok:true,arrayBuffer:()=>blob.buffer.slice(blob.byteOffset, blob.byteOffset+blob.byteLength),
    json:()=>JSON.parse(blob.toString())};
};
const root='../../../src/character/world/seoul/';
const {rapidChunk,rapidInfoOf,skylineTile}=await import(root+'rapidBuildings.ts');
const {expansionData}=await import(root+'estateExpansionData.ts');
const {expandEstates}=await import(root+'estateExpansion.ts');
const records=JSON.parse(readFileSync('refs/residence/expansion-corrections.json','utf8'));
const targets=[...records.buildings,...records.updated];
const encode=pts=>Array.from(pts,x=>Math.round(x*20)).join(',');
const byShape=new Map(targets.map(t=>[encode(t.pts),t]));
assert.equal(targets.length,byShape.size);
const found=new Set(),origins=new Set(),slots=new Set();
const stats={tileCount:Object.keys(expansionData).length,ownerChunks:0,staleDigest:0,duplicateApply:0,added:records.buildings.length,
  updated:records.updated.length,retired:records.removed.length,visibleOnce:0,registration:0,floorEstimate:0,visibleOwners:0,oldHints:[]};
const retired=new Set(records.removed.map(r=>encode(r.pts)));
for(const [key,patch] of Object.entries(expansionData)){
  const sha=createHash('sha1').update(readFileSync('public/seoul-bld/'+key+'.bin')).digest('hex').slice(0,8);
  assert.equal(sha,patch.digest);
  const dummy={key,n:patch.before};
  assert.deepEqual(expandEstates(dummy,'stale'),{key,n:patch.before});
  const countMismatch={key,n:patch.before+1};
  assert.deepEqual(expandEstates(countMismatch,sha),{key,n:patch.before+1});
  stats.staleDigest++;
  const t=await skylineTile(key);
  assert.ok(t,key);
  const n=t.n;
  assert.equal(n,patch.before+patch.groups.reduce((sum,part)=>sum+part.add.length,0));
  expandEstates(t,sha);
  assert.equal(t.n,n);
  stats.duplicateApply++;
  const changed=targets.filter(b=>b.key===key);
  for (const {index} of records.removed.filter(b=>b.key===key))assert.equal(t.cx[index],Infinity);
  for (const rec of changed){
    const i=rec.index,id=key+'#'+i;
    assert(!slots.has(id));slots.add(id);
    const tag=t.titles.get(i);
    assert.equal(tag.site,rec.site,id);
    assert.equal(tag.dong,rec.dong,id);
    assert.equal(tag.inferredNumber,rec.dong===0||rec.inferred?.includes('dong')===true);
    assert.equal(t.small[i*8+2],rec.floors);
    assert.equal(t.year[i],Number(String(rec.date).slice(0,4)));
    assert(Math.abs(t.h[i]*.1-rec.height)<1e-8,id);
    assert.equal(t.minH[i],0,id);
    const estimate=rec.inferred?.includes('height')===true;
    assert.equal(t.flags[i]&(8|16),estimate?16:8);
    stats[estimate?'floorEstimate':'registration']++;
    origins.add(Math.floor(t.cx[i]/200)+','+Math.floor(t.cz[i]/200));
  }
  const [tx,tz]=key.split('_').map(Number);
  for(let u=0;u<5;u++)for(let v=0;v<5;v++){
    const i=5*tx+u,j=5*tz+v;
    const chunk=await rapidChunk(i,j);
    assert.ok(chunk,key);
    stats.ownerChunks++;
    for (const [pts,h,min,kind,name,color,fl] of chunk){
      const shape=encode(pts);
      const rec=byShape.get(shape);
      if (!rec) {assert(!retired.has(shape),'retired footprint visible '+key);continue;}
      const id=key+'#'+rec.index;
      const info=rapidInfoOf(pts);
      assert.equal(rec.key,key,id);
      assert(!found.has(id),id);
      found.add(id);
      assert.equal(rec.site,name,id);
      assert.equal(rec.floors,fl,id);
      assert.equal(info.title.dong,rec.dong,id);
      assert.equal(kind,rec.kind??'apartments',id);
      assert(Math.abs(h-rec.height)<1e-8,id);
      assert.equal(Math.floor(t.cx[rec.index]/200),i,id);
      assert.equal(Math.floor(t.cz[rec.index]/200),j,id);
      if(info.residence?.[2]>0&&info.residence[2]<3)stats.oldHints.push({id,name,dong:rec.dong,period:info.residence[2]});
    }
  }
}
stats.visibleOnce=found.size;
stats.visibleOwners=origins.size;
assert.equal(found.size,targets.length);
writeFileSync('refs/residence/expansion-runtime.json',JSON.stringify(stats,null,1));
console.log({...stats,oldHints:stats.oldHints.length});
