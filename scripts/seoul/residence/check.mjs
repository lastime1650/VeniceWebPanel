// Verify what was actually drawn. A panoramic direction is one comparison,
// not an independent building, street or observation of the entire district.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {atomicWrite} from '../../render/atomic-write.mjs';
import {views} from './views.mjs';
import {routes} from './drive.mjs';
const root='refs/residence/';
const read=file=>JSON.parse(fs.readFileSync(root+file,'utf8'));
const tags=process.argv.slice(2);
const ids=[70,71,72];
const digest=rows=>createHash('sha256').update(JSON.stringify(rows)).digest('hex');
const plans=ids.map(id=>read('baseline/batch-'+id+'.json').plan);
const sites=plans.flatMap(p=>p.sites);
const keys=sites.flatMap(s=>s.poses);
assert.equal(new Set(keys).size,keys.length);
const baseline=read('baseline/qa.json');
const reference=new Map(baseline.shots.map(q=>[q.pose[0],q]));
const count=new Set(sites.filter(s=>s.photos.length).map(s=>s.gu)).size;
assert.equal(count,25);
for(const plan of plans){
  const rows=views.filter(row=>plan.sites.some(s=>s.id===row[0]));
  assert.equal(digest(rows),plan.fingerprint);
}
function verify(tag){
  const m=read(tag+'/qa.json');
  const q=m.shots.filter(s=>keys.includes(s.pose[0]));
  const errors=[];
  const mark=(pass,where)=>{if(!pass)errors.push(where)};
  for(const field of ['missing','errors','consoleErrors'])mark(!m[field].length,field);
  assert.deepEqual(q.map(s=>s.pose[0]).sort(),[...keys].sort());
  for(const [j,id] of ids.entries())assert.deepEqual(read(tag+'/batch-'+id+'.json').plan,plans[j]);
  const stats={tag,shots:q.length,districts:count,groundSurvey:0,fieldAdjustments:0,
    pageErrors:m.errors.length,consoleErrors:m.consoleErrors.length,missing:m.missing.length,
    maxPoseDelta:0,levelSamples:0,levelIssues:0,maxLevelErrorM:0,example:[],modelChecks:{},paint:new Set(),viewsWithBed:0,
    skyMaps:0,skyInactive:0,skyWithoutMap:0,skyMeshChecks:0,skyMissingOnWalls:[],maplePanes:[],door:[],errors};
  const fps=q.map(s=>s.fps).sort((a,b)=>a-b);
  stats.fps={min:fps[0],median:fps[Math.floor(fps.length/2)],max:fps.at(-1)};
  const programs=new Set();
  for(const s of q){
    const k=s.pose[0],prev=reference.get(k);
    assert.deepEqual(s.pose,prev.pose);
    assert.deepEqual(s.rebuild.projection,prev.rebuild.projection);
    const delta=Math.max(...s.camera.map((a,i)=>Math.abs(a-prev.camera[i])));
    stats.maxPoseDelta=Math.max(stats.maxPoseDelta,delta);
    mark(delta<.001,k+' camera');
    mark(fs.statSync(root+tag+'/'+k+'.jpg').size>12000,k+' jpg');
    if(s.field){
      stats.groundSurvey++;
      mark(!s.field.inside,k+' camera in footprint');
      if(s.field.file){
        stats.fieldAdjustments++;
        mark(fs.statSync(root+tag+'/'+s.field.file).size>12000,k+' adjusted');
      }
    }
    if(tag==='baseline')continue;
    const {levels,plantings,cladding,sky,imports}=s.residence;
    if(k.startsWith('rv-p139-')){
      stats.maplePanes.push(s.residence.maplePanes);
      mark(s.residence.maplePanes===read('maple-service.json').centres.length,k+' window glass');
    }
    for(const [prefix,stem] of [['rv-p028-','asterium-grille'],['rv-p095-','magok17-portal']]){
      if(k.startsWith(prefix))mark(Object.keys(s.residence.names).some(n=>n.startsWith(stem)),k+' '+stem);
    }
    stats.levelSamples+=levels.seen;
    stats.levelIssues+=levels.issues;
    stats.maxLevelErrorM=Math.max(stats.maxLevelErrorM,levels.max);
    if(levels.issues&&stats.example.length<12)stats.example.push({k,issues:levels.examples});
    if(plantings.length)stats.viewsWithBed++;
    stats.skyMaps+=sky.maps;stats.skyInactive+=sky.maps-sky.active;stats.skyWithoutMap+=sky.missing.length;
    if(sky.unlit){
      stats.skyMeshChecks++;
      if(sky.unlit.length)stats.skyMissingOnWalls.push({k,meshes:sky.unlit});
    }
    for(const id of Object.keys(cladding))stats.paint.add(id);
    for(const [id,n] of Object.entries(imports??{}))stats.modelChecks[id]=Math.max(stats.modelChecks[id]??0,n);
    for(const id of Object.keys(s.residence.programs))programs.add(id);
    if(s.door){
      const d=s.door;stats.door.push({k,...d});
      mark(!d.inside&&d.pulls===2&&d.wall.some(w=>w.cover&&w.gap<.01&&Math.abs(w.grade)<.025)&&d.adjust.every(n=>Math.abs(n)<.025),k+' door');
    }
  }
  stats.paint=[...stats.paint].map(Number).sort((a,b)=>a-b);
  stats.programs=[...programs].sort();
  if(tag!=='baseline'){
    mark(!stats.skyInactive,'uninitialised sky');
    mark(!stats.skyMissingOnWalls.length,'facade without environment');
    if(tag==='dist')mark(stats.skyMeshChecks===keys.length,'missing facade diagnostics');
    mark(stats.levelSamples>0&&!stats.levelIssues,'threshold relative to surface');
    mark(stats.door.length===2,'door31');
    const models=read('models/checked.json');
    for(const [name,value]of Object.entries(models))mark(stats.modelChecks[name+'-model']===value.meshes,name+' glb');
    const travel={routes:[],points:0,overlaps:0,missing:0,stationary:0,contacts:0,gradeSteps:0};
    for(const [id] of Object.values(routes)){
      const samples=read(tag+'/travel/'+id+'.json');
      assert(samples.length>10);
      const contacts=samples.filter(s=>s.object||s.building);
      const trace={id,points:samples.length,cells:[...new Set(samples.map(x=>x.key))],contacts:contacts.length,example:contacts[0],maxStep:0};
      for(const [i,v] of samples.entries()){
        travel.points++;
        if(v.duplicate)travel.overlaps++;
        if(!v.ready||!v.surface)travel.missing++;
        if(!v.frame)travel.stationary++;
        if(v.object||v.building)travel.contacts++;
        const jump=i===0?0:Math.abs(v.y-samples[i-1].y);
        trace.maxStep=Math.max(trace.maxStep,jump);
        if(jump>.27)travel.gradeSteps++;
        if(v.file)assert(fs.statSync(root+tag+'/travel/'+v.file).size>12000);
      }
      travel.routes.push(trace);
    }
    stats.travel=travel;
    mark(!travel.overlaps&&!travel.missing&&!travel.stationary,'stream');
    mark(!travel.contacts&&!travel.gradeSteps,'movement');
    atomicWrite(root+tag+'/travel/summary.json',JSON.stringify(travel,null,2));
  }
  atomicWrite(root+tag+'/checks.json',JSON.stringify(stats,null,2));
  const {example,door,paint,programs:keysSeen,travel,...short}=stats;
  console.log(short,travel&&[travel.points,travel.overlaps,travel.missing,travel.contacts,travel.gradeSteps]);
  assert(!errors.length,JSON.stringify(errors));
}
for(const tag of (tags.length?tags:['baseline','final','dist']))verify(tag);
