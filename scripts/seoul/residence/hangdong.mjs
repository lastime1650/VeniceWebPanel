// Snapshot the original packed fallback, not the client-side corrected data.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {atomicWrite} from '../../render/atomic-write.mjs';
const file='refs/residence/city/hangdong-original.json';
const data={};
for(let i=-134;i<=-131;i++)for(let j=13;j<=15;j++){
  const res=await fetch('http://127.0.0.1:3847/api/seoul/chunk?cx='+i+'&cz='+j);
  if(!res.ok) throw Error('chunk '+i+','+j+' '+res.status);
  const {b}=await res.json();
  assert(Array.isArray(b));
  data[i+','+j]=b;
}
if(!fs.existsSync(file))await atomicWrite(file,JSON.stringify(data));
else assert.deepEqual(data,JSON.parse(fs.readFileSync(file,'utf8')),'OSM boundary changed. Reconcile the original snapshot first.');
console.log(Object.keys(data).length,'baseline OSM chunks compared');
