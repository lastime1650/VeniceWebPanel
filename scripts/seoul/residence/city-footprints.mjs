// Clip only the search, never the polygon. Keep old and new footprint holes.
// The 1 km source key is not the 200 m streaming owner near a boundary.
import './runtime.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {atomicWrite} from '../../render/atomic-write.mjs';
const {skylineTile}=await import('../../../src/character/world/seoul/rapidBuildings.ts');
const root='refs/residence/city/';
const load=f=>JSON.parse(fs.readFileSync(root+f+'.json','utf8'));
const {records,supported}=load('audit');
const tiles=Object.keys(JSON.parse(fs.readFileSync('public/seoul-bld/index.json','utf8')).tiles);
const ids=new Map(), index=new Map(), out=[];
for(const r of records.concat(supported)){
  if(!r.after)continue;
  const id=r.key+':'+r.index;
  assert(!ids.has(id));
  ids.set(id,{pk:r.pk||null,fresh:!r.before,change:!r.before||r.key==='-6_2'&&r.index===795});
}
function bins(b,fn){
  for(let i=Math.floor(b[0]/100);i<=Math.floor(b[2]/100);i++)
    for(let j=Math.floor(b[1]/100);j<=Math.floor(b[3]/100);j++)fn(i+','+j);
}
function row(t,i){
  const id=t.key+':'+i, rings=[];
  for(let j=t.ringStart[i];j<t.ringStart[i+1];j++){
    const vs=Array.from(t.verts.subarray(t.vertStart[j]*2,t.vertStart[j+1]*2));
    rings.push(vs.map((v,l)=>+(v*.05+(l%2===0?t.ox:t.oz)).toFixed(3)));
  }
  return {id,rings,kind:t.small[8*i],name:t.names[t.name[i]]??'',h:t.h[i]/10,base:t.minH[i]/10,
          flags:t.flags[i],year:t.year[i],levels:t.small[i*8+2],title:t.titles?.get(i),small:Array.from(t.small.subarray(i*8,i*8+8))};
}
function box(t,i){
  let x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity;
  for(let j=t.vertStart[t.ringStart[i]]*2;j<t.vertStart[t.ringStart[i]+1]*2;j+=2){
    const a=t.ox+t.verts[j]*.05,b=t.oz+t.verts[j+1]*.05;
    x=Math.min(a,x);z=Math.min(b,z);X=Math.max(a,X);Z=Math.max(b,Z);
  }
  return [x-.005,z-.005,X+.005,Z+.005];
}
function put(r,b){
  const a=ids.get(r.id);
  if(a){
    bins(b,k=>{const v=index.get(k)??[];v.push(b);index.set(k,v);});
    out.push({...r,...a});return;
  }
  let near=false;
  bins(b,k=>{
    if(index.get(k)?.some(l=>b[0]<=l[2]&&b[1]<=l[3]&&l[0]<=b[2]&&l[1]<=b[3]))near=true;
  });
  if(near)out.push(r);
}
for(const r of records.concat(supported)){
  if(!r.after||r.key.startsWith('osm:'))continue;
  const t=await skylineTile(r.key);
  put(row(t,r.index),box(t,r.index));
}
const border=Object.entries(load('hangdong-original')).flatMap(([k,rows])=>rows.map(([p,h,base,kind,name],i)=>{
  const x=p.filter((_,j)=>!(j%2)),z=p.filter((_,j)=>j%2);
  return [{id:'osm:'+k+':'+i,rings:[p],kind,name,h,base},[Math.min(...x),Math.min(...z),Math.max(...x),Math.max(...z)]];
}));
for(const [r,b]of border)if(ids.has(r.id))put(r,b);
assert.equal(out.length,ids.size);
for(const [r,b]of border)if(!ids.has(r.id))put(r,b);
for(const k of tiles){
  const t=await skylineTile(k);
  for(let i=0;i<t.n;i++){
    if(!Number.isFinite(t.cx[i])||ids.has(k+':'+i))continue;
    const b=box(t,i);
    let near=false;
    bins(b,c=>{if(index.has(c))near=true;});
    if(near)put(row(t,i),b);
  }
}
assert.equal(new Set(out.map(r=>r.id)).size,out.length);
await atomicWrite(root+'footprints.json',JSON.stringify({count:ids.size,rows:out}));
console.log('footprints',ids.size,'nearby',out.length-ids.size);
