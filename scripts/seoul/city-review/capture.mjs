// Restart the Edge process between groups to bound integrated GPU memory.
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {views,stages} from './views.mjs';
const tag=process.argv[2];
assert(['final','dist','baseline'].includes(tag));
assert.deepEqual(stages.flat().sort(),views.map(s=>s[0]).sort());
const start=Number(process.argv[3]||1);
for(let i=start-1;i<stages.length;i++){
  const log='refs/city-review/'+tag+'-'+(i+1)+'.log';
  const fd=fs.openSync(log,'w');
  console.log('Capturing',tag,i+1);
  const r=spawnSync(process.execPath,['scripts/seoul/tier1-qa.mjs','--review',tag,...stages[i]],{stdio:['ignore',fd,fd],windowsHide:true});
  fs.closeSync(fd);
  console.log(fs.readFileSync(log,'utf8').trim().split(/\r?\n/).slice(-3).join('\n'));
  if(r.error)throw r.error;
  if(r.status!==0)process.exit(1);
}
