// Local inventory. Admission to the survey, a bearing crossing a footprint,
// and a visible observation of that face are three different things.
import './runtime.mjs';
import {captures,excluded,plans,views} from './views.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {atomicWrite} from '../../render/atomic-write.mjs';
const root='refs/residence/',source='refs/roadview/residence/';
const read=f=>JSON.parse(fs.readFileSync(root+f+'.json'));
const rays=read('street-ray'),surveys=read('walls').records;
const viewIds=new Set(views.filter(v=>/^p\d+$/.test(v[0])).map(v=>+v[0].slice(1)));
const samples=[70,71,72].flatMap(n=>read('baseline/batch-'+n).plan.sites.flatMap(s=>s.photos));
const selected=new Set(samples.map(s=>s.n));
const photos=new Set(),hash=createHash('sha256'),rows=[],districts={};
const sorted=[...captures.keys()].sort((a,b)=>a-b);
for(const n of sorted){
  const c=captures.get(n),p=plans.get(n);
  assert(p&&c&&c.id&&c.photodate&&Number.isFinite(c.lat+c.lon));
  const observed=surveys.filter(f=>f.n===n);
  const q=districts[p.gu]??={stations:0,photographs:0,references:0,frames:0,wallObservations:0};
  q.stations++;q.photographs+=c.shots.length;q.wallObservations+=observed.length;
  if(viewIds.has(n))q.references++;
  const frames=samples.filter(s=>s.n===n);q.frames+=frames.length;
  if(viewIds.has(n)){
    assert(!excluded.has(n));
    assert(rays[n]&&Array.isArray(rays[n].obs)&&Array.isArray(rays[n].high),String(n));
  }else assert(!observed.length&&!frames.length&&excluded.has(n));
  for(const f of c.shots){
    const path=c.id+'/'+f.file;
    assert(!photos.has(path));photos.add(path);
    const bytes=fs.readFileSync(source+path);
    assert(bytes.length>1024&&bytes.readUInt16BE(0)===0xffd8&&bytes.readUInt16BE(bytes.length-2)===0xffd9,path);
    hash.update(path);hash.update(bytes);
  }
  rows.push({n,gu:p.gu,site:p.site,date:c.photodate,offset:c.plannedOffsetM,photos:c.shots.length,
    admissible:viewIds.has(n),excluded:excluded.get(n),rays:viewIds.has(n)?rays[n].obs.length:0,wallObservations:observed.length,
    sampled:frames.map(v=>[v.pan,v.tilt])});
}
const totals={stations:rows.length,photos:photos.size,eligible:viewIds.size,eligiblePhotos:rows.filter(r=>r.admissible).reduce((n,r)=>n+r.photos,0),
  wallStations:new Set(surveys.map(s=>s.n)).size,observations:surveys.length,comparisonStations:selected.size,comparisonFrames:samples.length,districts:Object.keys(districts).length};
assert(Object.values(districts).every(v=>v.wallObservations&&v.frames));
const file={totals,sha256:hash.digest('hex'),districts,rows};
atomicWrite(root+'evidence.json',JSON.stringify(file,null,1));console.log(totals);
