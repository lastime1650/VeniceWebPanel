import assert from 'node:assert/strict';
import fs from 'node:fs';
import {views,references} from './views.mjs';
const root='refs/city-review/';
const read=p=>JSON.parse(fs.readFileSync(root+p+'.json','utf8'));
const store=(p,v)=>fs.writeFileSync(root+p+'.json',JSON.stringify(v,null,2));
const audit=read('audit'),joins=read('joins'),net=read('network-check');
assert.equal(audit.gu.length,25);
assert.equal(Object.keys(audit.poses).length,56);
assert.equal(new Set(Object.values(audit.poses)).size,25);
assert.equal(Object.values(audit.gaps).reduce((a,b)=>a+b),audit.empty);
assert.equal(read('cells').rows.length,audit.cells);
for(const k of ['finishMismatch','occlusionMismatch','ownerMismatch'])assert.equal(joins[k],0,k);
assert.equal(joins.missing.length,0);
assert(!net.road.uncovered&&net.railSeams>0&&net.bam.length);
assert.equal(read('buildings-geometry').overlapping.length,0);
assert.equal(read('low-cover').nearDuplicates,0);
const expected=views.flatMap(v=>v[3].map(p=>p[0]));
assert.equal(new Set(expected).size,expected.length);
const old=read('baseline/qa');
const tag=process.argv[2]||'final';
const run=read(tag+'/qa');
const partial=process.argv.includes('--partial');
for(const r of [old,run]){
  for(const k of ['errors','consoleErrors','missing'])assert.deepEqual(r[k],[],k);
  if(!partial||r===old)assert.deepEqual(r.shots.map(s=>s.pose[0]).sort(),expected.slice().sort(),r.tag);
}
const list=[];
for(const s of run.shots) {
  const key=s.pose[0],prior=old.shots.find(p=>p.pose[0]===key);
  assert(prior,key+' missing baseline');
  assert.deepEqual(s.pose,prior.pose,key+' pose');
  assert(s.camera.every((v,i)=>Math.abs(v-prior.camera[i])<.001),key+' camera');
  assert(s.camera.every((v,i)=>Math.abs(v-s.pose[1+i])<.01),key+' camera vs pose');
  const q=s.rebuild;
  assert(q&&q.horizon&&!q.horizon.failures&&q.horizon.shown>0&&q.horizon.created-q.horizon.freed>=q.horizon.cells,key+' distant');
  assert((q.geometries['city-skyline']??0)===q.horizon.cells,key+' visible horizon cells');
  assert(q.ground&&!q.ground.failures&&q.survey>0,key+' ground');
  assert(q.crowns&&!q.crowns.errors,key+' crowns');
  assert.equal(q.projection[0],references[key]?.fov??55,key+' fov');
  const {counts,status}=s.infra;
  assert(status&&!status.failures&&status.cells===s.chunks,key+' infrastructure');
  assert.equal(status.holes,status.models+status.portals,key);
  assert.equal(counts['infra-exit-number']??0,status.signs,key);
  assert.equal(counts['infra-exit-back']??0,status.signs,key);
  assert(status.signs>=status.models,key);
  assert(s.land.status.relief&&!s.land.status.failures&&s.land.status.time>0,key+' relief');
  assert.deepEqual(s.land.conflicts,[],key+' B1');
  assert(s.chunks>=25&&s.gateClear&&s.signal==='function'&&s.fps>0,key);
  assert.equal(s.life.created-s.life.disposed,s.batches,key);
  assert.equal(s.iconLife.created-s.iconLife.disposed,s.models.length,key);
  if(/^exit|^transfer$/.test(key))assert(status.models>0,key);
  if(/^nam[123]$|^bore1$/.test(key))assert(status.portals>0,key);
  if(['ramp','bore'].includes(key))assert(status.under,key);
  if(key==='sound')assert(status.screens>0&&counts['infra-acoustic-pane']&&q.geometries['rail-sleepers']>0,key);
  if(key==='post')assert(counts['infra-post'],key);
  if(key==='bench')assert(counts['infra-street-wood'],key);
  const sum=(ss,k)=>ss.reduce((n,c)=>n+(c[k]??0),0);
  for(const c of q.canopy)assert.equal(c.planted+c.rejected,c.candidates,key+' crown check');
  const inf=fs.statSync(root+tag+'/'+key+'.jpg');
  assert(inf.size>20000,key+' screenshot');
  list.push({key,gu:audit.poses[key],fps:s.fps,p95:s.p95,prior:prior.fps,triangles:s.triangles,calls:s.calls,
    chunks:s.chunks,survey:q.survey,buildings:q.draws,apartments:q.towers,distant:q.horizon.shown,
    suppressed:q.horizon.nearHidden,planted:sum(q.canopy,'planted'),low:sum(q.canopy,'low'),lawns:sum(s.land.zones,'lawns'),
    streetTrees:s.land.trees,priorTrees:sum(prior.land.zones,'planted'),exits:status.signs,barriers:status.screens,
    b1Conflicts:s.land.conflicts.length});
}
if(!partial) {
  const frames=read(tag+'/travel/frames');
  assert.equal(frames.length,113);
  assert(new Set(frames.map(f=>f.key)).size>=3);
  for(const f of frames)assert(f.ready&&f.survey&&!f.duplicate&&f.distant>0&&Number.isFinite(f.y),'coverage at '+f.f);
  const maxStep=Math.max(...frames.slice(1).map((f,i)=>Math.abs(f.y-frames[i].y)));
  store(tag+'/travel/summary',{samples:frames.length,maxStep,
    cells:[...new Set(frames.map(f=>f.key))],gaps:frames.filter(f=>!f.ready||!f.survey).length,
    duplicates:frames.reduce((n,f)=>n+f.duplicate,0)});
  const at=k=>run.shots.find(s=>s.pose[0]===k);
  // Keep the requested positions and view targets identical. OrbitControls
  // reconstructs world coordinates with a few ulps of trig roundoff.
  assert.deepEqual(at('apt-apt').pose.slice(1),at('return').pose.slice(1));
  const returnOffset=Math.hypot(...at('return').camera.map((x,i)=>x-at('apt-apt').camera[i]));
  assert(returnOffset<1e-9,'camera drift on return: '+returnOffset+' m');
  for(const k of ['hd-tactile','hd-tactile-guidance','hd-drains','hd-manholes'])
    assert(run.shots.some(s=>s.infra.counts[k]>0),k);
  assert(list.some(s=>s.lawns>0)&&list.some(s=>s.planted>0));
  assert(list.every(s=>s.survey===s.chunks),'ground coverage');
}
const fps=list.map(s=>s.fps).sort((a,b)=>a-b),n=list.length;
const stats={tag,shots:n,gu:new Set(list.map(s=>s.gu)).size,pageErrors:run.errors.length,
  consoleErrors:run.consoleErrors.length,missing:run.missing.length,b1Conflicts:0,
  fps:{min:fps[0],median:+((fps[(n-1)>>1]+fps[n>>1])/2).toFixed(2),max:fps[n-1]},
  slowest:list.find(s=>s.fps===fps[0])?.key,
  peakTriangles:Math.max(...list.map(s=>s.triangles))};
if(!partial)store(tag+'/checks',{...stats,list});
console.log(stats);
