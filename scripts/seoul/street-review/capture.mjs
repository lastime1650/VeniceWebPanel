import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {views} from './views.mjs';
const tag=process.argv[2];
if(!['baseline','final','dist','test'].includes(tag))throw Error('Expected tag');
const groups=[views.slice(0,6),views.slice(6,14),views.slice(14)];
for(const [i,g] of groups.entries()){
  if(process.argv[3]&&Number(process.argv[3])!==i+1)continue;
  const log='refs/street-review/'+tag+'-'+(i+1)+'.log';
  const fd=fs.openSync(log,'w');
  const r=spawnSync(process.execPath,['scripts/seoul/tier1-qa.mjs','--street',tag,...g.map(v=>v[0])],{stdio:['ignore',fd,fd],windowsHide:true});
  fs.closeSync(fd);
  console.log(fs.readFileSync(log,'utf8').trim().split(/\r?\n/).slice(-5).join('\n'));
  if(r.error)throw r.error;
  if(r.status!==0)process.exit(1);
}
