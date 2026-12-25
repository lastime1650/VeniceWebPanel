/** Run inside scripts/render/render-lock.mjs in the batch lane. CPU and local
 * data only. Each script starts fresh to release the decoder's cache. */
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
// The lane owner intentionally clears RENDER_LANE for nested children.
const here='scripts/seoul/residence/grove-';
const dest='refs/residence/city/grove-';
const runtime='src/character/world/seoul/';
const names='estateGarden estateGardenKit estateGardenVerge estateGardenPlants estateGardenShoots estateCourtBeds groveCourt groveFringe groveGrowth groveTrees groveTwigs groveSurvey'.split(' ');
const hash=filename=>crypto.createHash('sha256').update(readFileSync(filename)).digest('hex');
const signed=()=>names.map(k=>hash(runtime+k+'.ts')+' '+k+'.ts').join('\n');
const start=signed();
const log=[];
function note(...items){
  const message=items.join(' ');
  console.log(message);log.push(message);
}
note(new Date().toISOString(),process.version,'local CPU verification');
note(start);
const env={...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8',PYTHONPATH:path.resolve('data/seoul/tier4-work/lib')};
const scripts=['check.mjs','sample.mjs --prior','sample.mjs','sample.mjs --guarded',
  'sample.mjs --prior --replay','sample.mjs --replay','contact.mjs','measure.py',
  'survey.mjs','survey.py','sight.mjs'];
if(existsSync(here+'overlay.py'))scripts.push('overlay.py');
if(existsSync(here+'compare.py'))scripts.push('compare.py');
for(const spec of scripts){
  const file=here+spec;
  const command=file.endsWith('.py')?'python':process.execPath;
  const args=file.split(' ');
  note(new Date().toISOString(),file);
  const p=spawnSync(command,args,{env,encoding:'utf8',windowsHide:true});
  note(p.stdout??'');
  if(p.stderr)note(p.stderr);
  if(p.error)throw p.error;
  assert.equal(p.status,0,file);
}
assert.equal(start,signed(),'Source changed during check. Run again on a single revision.');
note('Local probes passed',new Date().toISOString());
const f=dest+'run.log';
writeFileSync(f+'.tmp',log.join('\n')+'\n');renameSync(f+'.tmp',f);
