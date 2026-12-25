// Compare live tile reads with the obsolete-row table disabled and enabled separately.
import { registerHooks } from 'node:module';
import { existsSync,readFileSync,writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import ts from 'typescript';

registerHooks({
  resolve(id,parent,next) {
    if(id.startsWith('.')&&parent.parentURL?.endsWith('.ts')){
      const url=new URL(id+'.ts',parent.parentURL);
      if(existsSync(url))return {url:url.href,shortCircuit:true};
    }
    return next(id,parent);
  },
  load(url,context,next){
    if(!url.endsWith('.ts'))return next(url,context);
    const compilerOptions={target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext};
    const source=ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions}).outputText;
    return {format:'module',source,shortCircuit:true};
  }
});
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null}});
globalThis.location={search:''};
globalThis.fetch=async path=>{
  assert.match(path,/^\/seoul-(bld(-dong)?|residence)\/([-_0-9]+\.bin|index\.json)/);
  const file='public'+path.split('?')[0];
  if(!existsSync(file))return {ok:false};
  const buffer=readFileSync(file);
  return {ok:true,arrayBuffer:()=>buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength),
    json:()=>JSON.parse(buffer.toString())};
};
const root='../../../src/character/world/seoul/';
const {skylineTile,rapidChunk}=await import(root+'rapidBuildings.ts');
const {expandEstates}=await import(root+'estateExpansion.ts');
const {obsoleteEstates,reconciledNames,clearFormerBuildings}=await import(root+'estateExpansionClear.ts');
const report={rows:0,changes:0,tiles:[],unchangedOnBadDigest:true,unchangedOnBadVertex:true};
for(const [key,entry]of Object.entries(obsoleteEstates)){
 const digest=createHash('sha1').update(readFileSync('public/seoul-bld/'+key+'.bin')).digest('hex').slice(0,8);
 assert.equal(digest,entry.digest);
 delete obsoleteEstates[key];
 const t=await skylineTile(key);
 obsoleteEstates[key]=entry;
 assert(t);
 const expected=t.cx.slice(),saved=t.verts.slice(),n=t.n;
 clearFormerBuildings(t,'obsolete');assert.deepEqual(t.cx,expected);
 const tests=entry.rows.map(([i])=>{
   assert(!t.titles?.has(i));
   assert(Number.isFinite(t.cx[i]),key+' already hidden '+i);
   const j=t.vertStart[t.ringStart[i]]*2;t.verts[j]+=1;
   return {i,cx:t.cx[i],cz:t.cz[i]};
 });
 clearFormerBuildings(t,digest);assert.deepEqual(t.cx,expected);t.verts.set(saved);
 expandEstates(t,digest);expandEstates(t,digest);
 for(const test of tests)expected[test.i]=Infinity;
 assert.deepEqual(t.cx,expected);assert.deepEqual(t.verts,saved);assert.equal(t.n,n);
 report.rows+=n;report.changes+=tests.length;report.tiles.push({key,digest,n,tests});
}
report.corrected=[];
for(const [key,entry]of Object.entries(reconciledNames)){
 const digest=createHash('sha1').update(readFileSync('public/seoul-bld/'+key+'.bin')).digest('hex').slice(0,8);
 assert.equal(digest,entry.digest);
 delete reconciledNames[key];
 const t=await skylineTile(key);
 reconciledNames[key]=entry;
 const n=t.n, snapshot=()=>({n:t.n,geometry:t.verts.slice(),cx:t.cx.slice(),cz:t.cz.slice(),small:t.small.slice(),
  year:t.year.slice(),height:t.h.slice(),flags:t.flags.slice(),index:t.name.slice(),names:[...t.names]});
 const base=snapshot();
 clearFormerBuildings(t,'wrong');assert.deepEqual(snapshot(),base);
 for(const [i]of entry.rows)t.verts[t.vertStart[t.ringStart[i]]*2]++;
 clearFormerBuildings(t,digest);t.verts.set(base.geometry);assert.deepEqual(snapshot(),base);
 for(const [i]of entry.rows)t.name[i]=-1;
 clearFormerBuildings(t,digest);t.name.set(base.index);assert.deepEqual(snapshot(),base);
 expandEstates(t,digest);expandEstates(t,digest);
 for(const [i,k,f,h,y,,,,from,to,year,dm]of entry.rows){
  assert.equal(base.names[base.index[i]],from);
  const j=base.names.indexOf(to);
  base.index[i]=j<0?base.names.push(to)-1:j;
  base.year[i]=year;
  if(dm){base.height[i]=dm;base.flags[i]=(base.flags[i]&~112)|8}
  report.corrected.push({key,n,digest,i,from,to,k,f,h,y,year,dm,unchangedOnBadName:true});
 }
 assert.deepEqual(snapshot(),base);
}
writeFileSync('refs/residence/approach-clear-runtime.json',JSON.stringify(report,null,2));
console.log(report.rows,report.changes,report.tiles.map(x=>x.key));
