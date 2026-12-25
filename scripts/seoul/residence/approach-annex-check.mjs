// Run in the batch lane. Exercise the loader and live 200 m chunk projection.
import './runtime.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root='../../../src/character/world/seoul/';
const {rapidChunk,rapidInfoOf,skylineTile,RAPID_KINDS}=await import(root+'rapidBuildings.ts');
const {estateFacilities}=await import(root+'estateExpansionAnnexData.ts');
const {expandEstates}=await import(root+'estateExpansion.ts');
const {clearFormerBuildings}=await import(root+'estateExpansionClear.ts');
const stable=t=>createHash('sha1').update(String(t.n)).update(JSON.stringify([...(t.titles||[])]))
 .update(['ringStart','vertStart','verts','minH','cx','cz'].map(k=>createHash('sha1').update(t[k]).digest('hex')).join('/')).digest('hex');
const record=t=>({small:t.small.slice(),name:t.name.slice(),names:[...t.names],h:Float64Array.from(t.h),year:t.year.slice(),flags:t.flags.slice()});
const results=[];
let scanned=0;
for(const [key,set]of Object.entries(estateFacilities)){
 const digest=createHash('sha1').update(readFileSync('public/seoul-bld/'+key+'.bin')).digest('hex').slice(0,8);
 assert.equal(digest,set.digest);
 delete estateFacilities[key];
 const t=await skylineTile(key);
 estateFacilities[key]=set;
 assert(t);
 const snapshot=stable(t),expected=record(t),v=t.verts.slice(),names=t.name.slice();
 scanned+=t.n;
 clearFormerBuildings(t,'stale');assert.deepEqual(record(t),expected);
 for(const [i]of set.rows)t.verts[t.vertStart[t.ringStart[i]]*2]++;
 clearFormerBuildings(t,digest);t.verts.set(v);assert.deepEqual(record(t),expected);
 for(const [i]of set.rows)t.name[i]=-1;
 clearFormerBuildings(t,digest);t.name.set(names);assert.deepEqual(record(t),expected);
 for(const [i,k,f,h,y,n,x,z,fc,from,to,kind,style,year,metres]of set.rows){
   const stamp=key+'#'+i;
   assert(!t.titles?.has(i),stamp+' has prior title');
   assert(Number.isFinite(t.cx[i]),stamp+' hidden by an earlier estate fix');
   assert.equal(t.names[t.name[i]],from,stamp+' earlier name');
   assert.equal(t.small[i*8],k,stamp);
   assert.equal(t.small[i*8+1],fc,stamp);
   assert.equal(t.small[i*8+2],f,stamp);
   assert.equal(t.year[i],y,stamp);
   assert.equal(t.h[i],h,stamp);
   assert.notEqual(k,kind);
   const index=expected.names.indexOf(to);
   expected.name[i]=index===-1?expected.names.push(to)-1:index;
   expected.year[i]=year;
   expected.small[i*8]=kind;expected.small[i*8+1]=style;
   if(metres){expected.h[i]=metres*10;expected.flags[i]=(expected.flags[i]&~112)|8}
 }
 expandEstates(t,digest);expandEstates(t,digest);
 assert.equal(stable(t),snapshot,key+' geometry or title map');
 for(const field of Object.keys(expected))assert.deepEqual(record(t)[field],expected[field],key+' '+field);
 for(const [i,k,f,h,y,n,x,z,fc,from,to,kind,style,year,metres]of set.rows){
  const xx=Math.floor(t.cx[i]/200),zz=Math.floor(t.cz[i]/200);
  const p=t.vertStart[t.ringStart[i]]*2,x0=t.ox+t.verts[p]/20,z0=t.oz+t.verts[p+1]/20;
  const chunk=await rapidChunk(xx,zz);
  assert(chunk,key+'#'+i+' no runtime chunk '+xx+','+zz);
  const match=chunk.filter(([pts, , , ,name])=>Math.hypot(pts[0]-x0,pts[1]-z0)<.002&&name===to);
  assert.equal(match.length,1,key+'#'+i);
  const [pts,mt,base,type,name,,floors]=match[0],info=rapidInfoOf(pts);
  assert.equal(type,RAPID_KINDS[kind]);assert(Math.abs(mt-(metres||h/10))<.00001);
  assert.equal(info.fc,style);assert.equal(floors,f||null);assert.equal(info.year,year);
  assert.equal(info.flags,expected.flags[i]);
  results.push({key,index:i,chunk:[xx,zz],name,origin:[x0,z0],floors,year,from:RAPID_KINDS[k],type,style,base,mt,heightSource:metres?'verified title':'preserved'});
 }
}
const totals={tiles:Object.keys(estateFacilities).length,scanned,reclassified:results.length,unchangedOnBadDigest:true,unchangedOnBadVertex:true,unchangedOnBadName:true,sameAfterSecondCall:true};
writeFileSync('refs/residence/approach-annex-runtime.json',JSON.stringify({totals,results},null,1));
console.log(totals);
