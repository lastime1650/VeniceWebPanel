// Check unlinked pieces of the same old cadastral developments.
import './runtime.mjs';
import fs from 'node:fs';
import {atomicWrite} from '../../render/atomic-write.mjs';
import {registerHooks} from 'node:module';
registerHooks({load(u,c,next){
  if(u.endsWith('/registryLegacy.ts'))return {format:'module',shortCircuit:true,source:'export function registryLegacy(t){return t;}'};
  return next(u,c);
}});
const {skylineTile}=await import('../../../src/character/world/seoul/rapidBuildings.ts');
const root='refs/residence/city/';
const props=JSON.parse(fs.readFileSync(root+'legacy-probe.json'));
const rows=[];
function row(t,i){
  const id=t.key+':'+i, rings=[];
  for(let j=t.ringStart[i];j<t.ringStart[i+1];j++){
    const vs=Array.from(t.verts.subarray(t.vertStart[j]*2,t.vertStart[j+1]*2));
    rings.push(vs.map((v,l)=>+(v*.05+(l%2===0?t.ox:t.oz)).toFixed(3)));
  }
  return {id,rings,kind:t.small[8*i],name:t.names[t.name[i]]??'',h:t.h[i]/10,base:t.minH[i]/10,
          flags:t.flags[i],year:t.year[i],levels:t.small[i*8+2],title:t.titles?.get(i),small:Array.from(t.small.subarray(i*8,i*8+8))};
}

for (const k of ['-11_-1','-8_1','-4_1','-9_0','-10_-1','3_-5','2_-5']){
  const q=await skylineTile(k);
  for(let i=0;i<q.n;i++){
    if(!Number.isFinite(q.cx[i])||q.titles?.has(i)||!(q.flags[i]&2)||props.some(p=>p.id===k+':'+i))continue;
    if(!/우성아파트|신반포아파트|개포공무원|개포주공|가든맨션|신동아/.test(q.names[q.name[i]]??''))continue;
    rows.push(row(q,i));
  }
}
await atomicWrite(root+'legacy-extra.json',JSON.stringify(rows));
console.log(rows.length,'named neighbours');
