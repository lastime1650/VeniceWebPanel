// A fresh Edge between groups bounds site and shader residency. The browser
// receives the same set, order, initial location and camera list in all passes.
// Examples: node scripts/seoul/residence/capture.mjs list
//           node scripts/seoul/residence/capture.mjs baseline 1-4
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {views,names,groups,references,complexes} from './views.mjs';
import {atomicWrite} from '../../render/atomic-write.mjs';
const root='refs/residence';
const [tag='list',range='all']=process.argv.slice(2);
const flags=process.argv.slice(4);
assert(['list','baseline','final','dist','test'].includes(tag));
// The fixed panel spans all 25 districts. The full plan remains available without --panel.
const panel=flags.includes('--panel');
const samples=[
  'p013 p014 p023 p024 p097 p113 p127 p128 p135 p139 p153',
  'p001 p016 p026 p028 p045 p047 p048 p049 p050 p051 p052 p053 p054 p057 p058 p061 p063 p064 p065 p067 p068 p095 p120 p150 p152',
  'p125 p126 court135 court139 p145 p149 court150 p151 court152 maple gaepo foreon ricenz door31 b18 city junghwa lotte gangnam yeouido hannam gwang'
].map(list=>list.split(' '));
const groupFor=id=>{
  if(panel)return samples.findIndex(set=>set.includes(id))+70;
  const p=/^p(\d+)$/.exec(id);
  if(p){
    const index=[16,33,44,57,69,82,94,108,119,132,144,154,164,176,183,196,208].findIndex(t=>+p[1]<=t);
    if(index>=0)return index+1;
    return 26+Math.floor((+p[1]-209)/14);
  }
  if(complexes.some(r=>r[0]===id))return 18;
  if(id.startsWith('walk'))return 19;
  if(id.startsWith('door'))return Number(id.slice(4))<=16?20:21;
  if(['b18','city','junghwa','lotte','gangnam','yeouido','hannam','gwang'].includes(id))return 22;
  const i=extra.indexOf(id);
  return 23+Math.floor(i/16);
};
const extra=views.map(v=>v[0]).filter(id=>!/^p\d+$/.test(id)&&!/^(walk|door)/.test(id)&&!complexes.some(r=>r[0]===id));
const batches=new Map();
assert.equal(views.length,new Set(views.map(v=>v[0])).size);
for(const row of views) {
  const k=groupFor(row[0]);
  if(panel&&k<70)continue;
  const batch=batches.get(k)??[];
  batch.push(row);batches.set(k,batch);
}
if(panel)for(const [i,set] of samples.entries())assert.deepEqual(batches.get(70+i).map(r=>r[0]).sort(),[...set].sort());
const wanted=i=>range==='all'||range.split(',').some(s=>{
  const [a,b=a]=s.split('-').map(Number);
  return i>=a&&i<=b;
});
const work=[...batches].filter(([i])=>wanted(i)).sort((a,b)=>a[0]-b[0]);
assert(work.length,'no groups selected');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
function checkRun(folder,rows){
  const result=read(folder+'/qa.json');
  for(const field of ['missing','errors','consoleErrors'])assert.equal(result[field].length,0,field);
  const ids=rows.flatMap(row=>row[3].map(p=>p[0]));
  const frames=result.shots.filter(s=>ids.includes(s.pose[0]));
  assert.deepEqual(frames.map(s=>s.pose[0]),ids);
  for(const s of frames){
    const file=folder+'/'+s.pose[0]+'.jpg';
    assert(fs.statSync(file).size>12000,file+' appears blank');
    if(s.field?.file)assert(fs.statSync(folder+'/'+s.field.file).size>12000);
    const baseline=read(root+'/baseline/poses/'+rows.find(r=>r[3].some(p=>p[0]===s.pose[0]))[0]+'.json');
    assert.deepEqual(baseline.find(p=>p[0]===s.pose[0]),s.pose);
  }
}
const folder=root+'/'+tag;
for(const [i,rows] of work){
  const sites=rows.map(v=>v[0]);
  const frames=rows.flatMap(v=>v[3]);
  const fingerprint=createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  console.log(tag,i,sites.length,frames.length,sites.at(0),sites.at(-1),fingerprint.slice(0,14));
  if(tag==='list')continue;
  const spec={id:i,fingerprint,sites:rows.map(([id,x,z,poses])=>({
    id,x,z,location:names[id],gu:groups[id],poses:poses.map(p=>p[0]),photos:poses.map(p=>references[p[0]]).filter(Boolean)
  }))};
  const manifest=folder+'/batch-'+i+'.json';
  if(['dist','final'].includes(tag))assert.deepEqual(read(root+'/baseline/batch-'+i+'.json').plan,spec,'Recalibrate affected group');
  if(tag==='baseline'&&i===70&&panel&&flags.includes('--adopt-checked-baseline')&&!fs.existsSync(manifest)){
    checkRun(folder,rows);
    const stats=read(folder+'/qa.json');
    assert.deepEqual(stats.shots.map(s=>s.pose[0]),frames.map(p=>p[0]));
    const data=fs.readFileSync(root+'/resume-base.log');
    const lines=data.toString(data[0]===255?'utf16le':'utf8').split(/\r?\n/);
    assert(lines.some(l=>l.includes('ANGLE')));
    await atomicWrite(manifest,JSON.stringify({plan:spec,sourceLog:'resume-base.log',header:lines.find(l=>l.includes('ANGLE')),date:fs.statSync(folder+'/qa.json').mtime.toISOString(),shots:frames.length,total:stats.shots.length},null,2));
    continue;
  }
  if(flags.includes('--resume')&&fs.existsSync(manifest)){
    assert.deepEqual(read(manifest).plan,spec,'Unexpected group change');
    checkRun(folder,rows);continue;
  }
  if(tag==='baseline'&&fs.existsSync(manifest)&&!flags.includes('--retake'))throw Error('Protected baseline '+i);
  const start=Date.now(),log=root+'/'+tag+'-'+i+'.log';
  const fd=fs.openSync(log,'w');
  let r;
  try{
    r=spawnSync(process.execPath,['scripts/seoul/tier1-qa.mjs','--residence',tag,...sites],{
      stdio:['ignore',fd,fd],windowsHide:true
    });
  }finally{fs.closeSync(fd);}
  const lines=fs.readFileSync(log,'utf8').trim().split(/\r?\n/);
  console.log(lines.slice(r.status===0?-2:-12).join('\n'));
  if(r.error)throw r.error;
  if(r.status!==0)process.exit(1);
  if(tag!=='test')checkRun(folder,rows);
  const stats=read(folder+'/qa.json');
  const header=lines.find(l=>l.includes('ANGLE')||l==='webgl')??'';
  const elapsed=Date.now()-start;
  await atomicWrite(manifest,JSON.stringify({plan:spec,elapsed,header,date:new Date().toISOString(),shots:frames.length,total:stats.shots.length},null,2));
}
console.log('groups',work.length,'stations',work.reduce((a,[,b])=>a+b.length,0),'poses',work.reduce((a,[,b])=>a+b.reduce((c,v)=>c+v[3].length,0),0));
