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
const {apartmentUses}=await import(root+'estateExpansionUseData.ts');
const {correctApartmentUse}=await import(root+'estateExpansionUse.ts');
const records=[];
const mutableFields=['small','titles','year','h','flags'];
const stable=t=>createHash('sha1').update(JSON.stringify(t.names)).update(String(t.n))
 .update(['ringStart','vertStart','verts','minH','name','cx','cz'].map(k=>createHash('sha1').update(t[k]).digest('hex')).join('/')).digest('hex');
let scanned=0;
for(const [key,set] of Object.entries(apartmentUses)){
 const digest=createHash('sha1').update(readFileSync('public/seoul-bld/'+key+'.bin')).digest('hex').slice(0,8);
 assert.equal(digest,set.digest);
 // Force the first read to include all ordinary estate and address patches except this use correction.
 delete apartmentUses[key];
 const t=await skylineTile(key);
 apartmentUses[key]=set;
 assert(t); scanned+=t.n;
 const old=stable(t),expected=t.small.slice(),titles=new Map(t.titles??[]);
 const heights=Float64Array.from(t.h),years=t.year.slice(),flags=t.flags.slice();
 const unchanged=()=>{assert.deepEqual(Float64Array.from(t.h),heights);assert.deepEqual(t.year,years);assert.deepEqual(t.flags,flags);};
 correctApartmentUse(t,'stale');unchanged();
 assert.deepEqual(t.small,expected);
 for(const [i,kind,facade,fl,h,site,dong,oldYear,year,metresFromTitle] of set.rows){
   assert(Number.isFinite(t.cx[i]),key+'#'+i);
   assert(!titles.has(i),key+'#'+i+' has a prior title');
   assert.deepEqual(Array.from(expected.slice(8*i,8*i+3)),[kind,facade,fl]);
   assert.equal(h,t.h[i]);assert.equal(oldYear,t.year[i]);years[i]=year;
   if(metresFromTitle){
     heights[i]=metresFromTitle*10;
     flags[i]=(flags[i]&~(16|32|64))|8;
   }else assert.equal(flags[i]&16,16);
   expected[8*i]=expected[8*i+1]=1;
   titles.set(i,{site,dong,inferredNumber:false});
 }
 expandEstates(t,digest);
 assert.deepEqual(t.small,expected);assert.deepEqual(t.titles,titles);assert.equal(stable(t),old);unchanged();
 expandEstates(t,digest);
 assert.deepEqual(t.small,expected);assert.deepEqual(t.titles,titles);assert.equal(stable(t),old);unchanged();
 for(const [i,kind,facade,fl,h,site,dong,oldYear,year,metresFromTitle] of set.rows){
   const x=Math.floor(t.cx[i]/200),z=Math.floor(t.cz[i]/200),p=t.vertStart[t.ringStart[i]]*2;
   const x0=t.ox+t.verts[p]/20,z0=t.oz+t.verts[p+1]/20;
   const chunk=await rapidChunk(x,z);
   const match=chunk.filter(([pts])=>Math.hypot(pts[0]-x0,pts[1]-z0)<.002&&rapidInfoOf(pts).title?.site===site);
   assert.equal(match.length,1,key+'#'+i);
   const [pts,metres,min,use,name,,floors]=match[0],info=rapidInfoOf(pts);
   assert(Math.abs(metres-(metresFromTitle||h/10))<1e-6);assert.equal(info.year,year);assert.equal(info.flags,flags[i]);assert.equal(floors,fl);assert.equal(info.fc,1);assert.equal(info.dong,dong);
   assert.equal(use,'apartments');
   records.push({key,index:i,chunk:[x,z],origin:[x0,z0],from:{kind,facade,height:h/10,year:oldYear},heightSource:metresFromTitle?'title':'estimate',site,number:dong,name,use,floors,metres,year:t.year[i],flags:t.flags[i]});
 }
 if(key==='0_-3'){
   assert.equal(t.small[166*8],4);assert.equal(t.small[166*8+2],2);
   assert.equal(t.small[184*8],1);
 }
}
const totals={tiles:Object.keys(apartmentUses).length,rows:scanned,changes:records.length,mutableFields};
writeFileSync('refs/residence/approach-retail-runtime.json',JSON.stringify({totals,records},null,1));
console.log(totals,records.find(r=>r.key==='0_-3'&&r.index===183));
