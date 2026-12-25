import assert from 'node:assert/strict';
import fs from 'node:fs';
import {views,references} from './views.mjs';
const root='refs/street-review/';
const read=p=>JSON.parse(fs.readFileSync(root+p+'.json','utf8'));
const store=(p,v)=>fs.writeFileSync(root+p+'.json',JSON.stringify(v,null,2));
const audit=JSON.parse(fs.readFileSync('refs/city-review/audit.json','utf8'));
const bld=read('bld-geometry');
assert.equal(bld.unique,111);
assert.equal(bld.stale,550);
assert.equal(Object.keys(references).length,25);
const kerb=read('naruteo-check');
assert.equal(kerb.excluded.length,9);
assert.equal(kerb.yellow.length,15);
assert.equal(kerb.lostOnBoundary+kerb.duplicateFaces,0);
const points=read('naruteo-alignment');
assert(Object.values(points).every(a=>a.samples>0&&a.outside===0));
const cross=read('taebong-check');
assert.equal(cross.bars,113);
assert.equal(cross.arch.missed+cross.screen.roadConflicts,0);
assert.equal(cross.arch.roadSamples,6746);
assert.equal(read('seocho-entry/model').trees,3);
const gu=key=>audit.poses[key]??(key.startsWith('lagrande')?'동대문구':key.startsWith('foreon')?'강동구':'서초구');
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
const list=[];let drift=0;
for(const s of run.shots) {
  const key=s.pose[0],prior=old.shots.find(p=>p.pose[0]===key);
  assert(prior,key+' missing baseline');
  assert.deepEqual(s.pose,prior.pose,key+' pose');
  assert(s.camera.every((v,i)=>Math.abs(v-prior.camera[i])<.001),key+' camera');
  assert(s.camera.every((v,i)=>Math.abs(v-s.pose[1+i])<.01),key+' camera vs pose');
  drift=Math.max(drift,Math.hypot(...s.camera.map((v,i)=>v-prior.camera[i])));
  const q=s.rebuild;
  assert.equal(q.projection[0],prior.rebuild.projection[0],key+' original FOV');
  if(key.startsWith('rv-naruteo'))for(const name of ['words','yard','kindergarten','pavement','furniture','hedge'])
    assert(q.geometries['hd-naruteo-'+name],key+' '+name);
  if(key.startsWith('rv-seocho'))assert(q.geometries['seocho-entry-road']&&q.geometries['seocho-entry-steel'],key+' entry');
  if(key.startsWith('rv-taebong'))assert(q.geometries['hd-taebong-paving']&&q.geometries['hd-taebong-stencil'],key+' crossing');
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
  const sum=(ss,k)=>ss.reduce((n,c)=>n+(c[k]??0),0);
  for(const c of q.canopy)assert.equal(c.planted+c.rejected,c.candidates,key+' crown check');
  const inf=fs.statSync(root+tag+'/'+key+'.jpg');
  assert(inf.size>20000,key+' screenshot');
  list.push({key,gu:gu(key),fps:s.fps,p95:s.p95,prior:prior.fps,triangles:s.triangles,calls:s.calls,
    chunks:s.chunks,survey:q.survey,buildings:q.draws,apartments:q.towers,distant:q.horizon.shown,
    suppressed:q.horizon.nearHidden,planted:sum(q.canopy,'planted'),low:sum(q.canopy,'low'),lawns:sum(s.land.zones,'lawns'),
    streetTrees:s.land.trees,priorTrees:sum(prior.land.zones,'planted'),exits:status.signs,barriers:status.screens,
    b1Conflicts:s.land.conflicts.length});
}
const travel=[];
if(!partial) {
  for(const [name,start,end] of [['school',-26,40],['walk',-4,31],['eco',69,166]]){
    const frames=read(tag+'/travel/'+name),base=read('baseline/travel/'+name);
    assert.equal(frames.length,end-start+1);assert.equal(base.length,frames.length);
    for(const [i,f] of frames.entries()){
      assert(f.s===start+i&&f.ready&&f.frame&&Number.isFinite(f.y),name+' '+i);
      for(const k of ['x','z','s','eye'])assert.equal(f[k],base[i][k]);
    }
    const maxStep=a=>Math.max(...a.slice(1).map((f,i)=>Math.abs(f.y-a[i].y)));
    for(const s of [start,Math.floor((start+end)/2),end])assert(fs.statSync(root+tag+'/travel/'+name+'-'+s+'.jpg').size>20000);
    travel.push({name,samples:frames.length,maxStep:maxStep(frames),previousMax:maxStep(base),cells:[...new Set(frames.map(f=>f.key))],gaps:0});
  }
  assert.equal(travel.reduce((n,f)=>n+f.samples,0),201);
  store(tag+'/travel/summary',travel);
  for(const k of ['hd-tactile','hd-tactile-guidance','hd-drains','hd-manholes'])
    assert(run.shots.some(s=>s.infra.counts[k]>0),k);
  assert(list.every(s=>s.survey===s.chunks),'ground coverage');
}
const fps=list.map(s=>s.fps).sort((a,b)=>a-b),n=list.length;
const stats={tag,shots:n,panoramas:25,drift,travel,gu:new Set(list.map(s=>s.gu)).size,pageErrors:run.errors.length,
  consoleErrors:run.consoleErrors.length,missing:run.missing.length,b1Conflicts:0,
  fps:{min:fps[0],median:+((fps[(n-1)>>1]+fps[n>>1])/2).toFixed(2),max:fps[n-1]},
  slowest:list.find(s=>s.fps===fps[0])?.key,
  peakTriangles:Math.max(...list.map(s=>s.triangles))};
if(!partial)store(tag+'/checks',{...stats,list});
console.log(stats);
