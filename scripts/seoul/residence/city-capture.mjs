// Add-on cameras are kept outside the original 70–72 regression panel.
// Each list starts a fresh, lock-protected local Edge in its baseline order.
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {atomicWrite} from '../../render/atomic-write.mjs';
const root='refs/residence/city/';
const load=f=>JSON.parse(fs.readFileSync(root+f+'.json','utf8'));
const [tag,selection='all']=process.argv.slice(2);
assert(['final','dist'].includes(tag));
const scenes=load('scenes');
const groups=[scenes.slice(0,27),scenes.slice(27,29),scenes.slice(29)];
const baseline=load('baseline/qa');
assert.deepEqual(baseline.shots.map(s=>s.pose[0]),scenes.flatMap(q=>q.poses.map(a=>a[0])));
const prior=new Map(baseline.shots.map(q=>[q.pose[0],q]));
const manifest={tag,groups:[]};
for(const [i,items] of groups.entries()){
  const ids=items.map(r=>r.name), file=root+tag+'-set'+i+'.log';
  const keys=items.flatMap(q=>q.poses.map(p=>p[0]));
  if(selection==='all'||selection.split(',').includes(String(i))){
    const start=Date.now();
    const fd=fs.openSync(file,'w');
    console.log('rendering',i,keys.length,ids[0],ids.at(-1));
    const p=spawnSync(process.execPath,['scripts/seoul/tier1-qa.mjs','--residence',tag,...ids],
      {env:{...process.env,RESIDENCE_CORRECTIONS:'1'},stdio:['ignore',fd,fd],windowsHide:true});
    fs.closeSync(fd);
    if(p.error)throw p.error;
    if(p.status!==0)throw Error('Inspect '+file);
    const qa=load(tag+'/qa');
    const frames=qa.shots.filter(r=>keys.includes(r.pose[0]));
    assert.deepEqual(frames.map(f=>f.pose[0]),keys);
    for(const name of ['errors','missing','consoleErrors'])assert(!qa[name].length);
    for(const f of frames){
      const r=prior.get(f.pose[0]);
      assert.deepEqual(f.pose,r.pose);
      assert.deepEqual(f.rebuild.projection,r.rebuild.projection);
    }
    const info={group:i,sites:ids,keys,elapsed:Date.now()-start,date:new Date().toISOString()};
    await atomicWrite(root+tag+'/group-'+i+'.json',JSON.stringify(info,null,2));
    console.log('complete',i,frames.length,info.elapsed);
  }
  manifest.groups.push({ids,keys});
}
if(selection==='all'){
  assert.deepEqual(load(tag+'/qa').shots.map(r=>r.pose[0]),[...prior.keys()]);
  await atomicWrite(root+tag+'/manifest.json',JSON.stringify(manifest,null,2)+'\n');
}
