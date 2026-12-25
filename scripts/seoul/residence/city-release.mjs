// Cross-check the old survey, corrected model, published catalogue, profile
// assignment and rendering output. This checker has no network or map calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {atomicWrite} from '../../render/atomic-write.mjs';
const root='refs/residence/',base=root+'city/',backup='backup/residence-city-20261214-0313/';
const stage=process.argv[2]||'inputs';
assert(['inputs','final','dist'].includes(stage));
const data=f=>JSON.parse(fs.readFileSync(f+'.json','utf8'));
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const check={stage,files:{},rendering:{}};
const one=f=>data(root+f), load=f=>data(base+f);
const previous=data(backup+'evidence'),ev=one('evidence'),{stats,records}=load('audit');
assert.equal(ev.sha256,previous.sha256);
assert.equal(ev.totals.photos,2033);
assert.equal(stats.photos,sha(backup+'captures.json'));
assert.equal(stats.photos,sha('refs/roadview/residence/captures.json'));
assert.deepEqual(records,load('audit-before-retirement').records);
assert.equal(new Set(records.map(r=>r.pk)).size,1005);
const prof=one('profiles-review'),doors=one('doors-geometry'),pub=data('public/seoul-residence/index');
assert.equal(prof.source,doors.source);assert.equal(prof.revision,doors.version);
assert.equal(prof.total.active,stats.comparison.activeAfter);
assert.equal(prof.total.rows,stats.comparison.rows);
assert.equal(doors.active.length+doors.skip.length,doors.count);
const b=data('public/seoul-bld/index');
for(const [key,[digest]]of Object.entries(pub.tiles))assert.equal(digest,b.tiles[key][2]);
const geom=load('overlap'),prior=load('overlap-before-retirement');
const gross=x=>+x.contacts.reduce((n,q)=>n+q.area,0).toFixed(4);
assert.equal(geom.summary.checked,stats.titleRows+8);
assert(!geom.summary.newPlanContacts&&!geom.summary.newPlanHD);
assert.equal(stats.total.updated+stats.total.added,stats.titleRows);
const priorIds=new Set(prior.contacts.map(r=>r.ref.join('/')));
assert(geom.contacts.every(r=>priorIds.has(r.ref.join('/'))));
const sourceFiles='src/character/world/seoul/';
for(const file of fs.readdirSync(sourceFiles).filter(f=>f.endsWith('.ts')).sort()){
  check.files[file]=sha(sourceFiles+file);
}
for(const [k,v]of Object.entries(stats.inputSHA256))assert.equal(v,sha(base+k+'-decisions.json'));
const wall=load('gocheok-wall');
assert(wall.HDroad>.28&&wall.intersection===0&&wall.SBLD>.33&&wall.osmMin>.33&&wall.stem>.33);
assert(wall.existingBoundary>0&&wall.nearestOld>.5);
assert(wall.sections.every((s,i)=>!i||s[0]===wall.sections[i-1][2]&&s[1]===wall.sections[i-1][3]));
assert.equal(wall.sections.length,18);
assert(wall.length>28&&Math.abs(wall.length-wall.expectedMetres)<.05);
const grove=load('grove-results');
for(const [k,v] of Object.entries(grove.verification.checked))assert.equal(check.files[k],v,k);
check.data={profile:prof.source,revision:doors.version,building:prof.total,doorCount:doors.count,
   accepted:doors.active.length,tiles:Object.keys(pub.tiles).length,catalogue:sha('public/seoul-residence/index.json'),
   evidence:ev.sha256,changes:stats.total,height:stats.heightsChanged,levels:stats.floorsChanged,
   oldArea:gross(prior),remainingArea:gross(geom),overlap:geom.summary,groveFiles:Object.keys(grove.verification.checked).length};
if(stage!=='inputs'){
  const runtime=load('gocheok-runtime');
  assert.equal(runtime.cells.length,wall.sections.length);
  assert.equal(runtime.summary.blocked,0);
  assert(runtime.summary.samples>300&&runtime.summary.laneFaceMinimumFieldValue>0);
  assert.equal(runtime.stats.bays,wall.expectedBays);
  const input=load('inputs');
  assert.deepEqual(check.data,input.data);
  assert.deepEqual(check.files,input.files);
  for(const k of (stage==='dist'?['final','dist']:['final'])){
    const panel=one(k+'/checks'),a=load(k+'/checks'),p=load(k+'/panel');
    const summaries=[a.stats,p.stats];
    assert.equal(a.stats.views,42);assert.equal(p.stats.views,170);
    assert.equal(panel.shots,p.stats.views);
    assert.deepEqual(panel.errors,[]);
    // This cell also contains unrelated fence runs. A count over the whole
    // cell can remain positive even when the surveyed wall is missing.
    const wallViews=load(k+'/qa').shots.concat(one(k+'/qa').shots)
      .filter(s=>/^rv-(?:grove51|p051)-/.test(s.pose[0]));
    assert.equal(wallViews.length,4);
    for(const s of wallViews){
      const row=s.residence.gocheok;
      assert.equal(row?.sections,wall.sections.length,s.pose[0]);
      assert.equal(row.blocked,0,s.pose[0]);
      assert.equal(row.bays,wall.expectedBays,s.pose[0]);
      assert(Math.abs(row.metres-wall.expectedMetres)<.001,s.pose[0]);
    }
    const g=wallViews[0].residence.gocheok;
    const byGu=load(k+'/districts');
    assert.equal(byGu.matched,212);
    assert.equal(Object.keys(byGu.details).length,25);
    assert.equal(byGu.districts.door,25);
    assert.equal(byGu.districts.apartment,25);
    assert.equal(byGu.districts.house,25);
    assert.equal(byGu.districts.planting,25);
    const districtCoverage={planting:byGu.districts.planting};
    for(const attr of ['apartmentFrames','sashTracks','domesticSashes','openWalks','portalHardware']){
      districtCoverage[attr]=new Set(summaries.flatMap(s=>s.geometry[attr]?.districts||[])).size;
    }
    const changecount=a.rows.concat(p.rows).filter(r=>r.pixels.avg>.01).length;
    const skys=panel.skyMeshChecks;
    check.rendering[k]={shots:a.stats.views+p.stats.views,comparedChanges:changecount,distinctSources:panel.districts,
      movements:panel.travel.points,contacts:panel.travel.contacts,missing:panel.travel.missing,duplicate:panel.travel.overlaps,
      gradeSteps:panel.travel.gradeSteps,gocheok:g,skyChecks:skys,levelSamples:panel.levelSamples+a.stats.levelSamples,
      maxCm:100*Math.max(a.stats.maxErrorM,p.stats.maxErrorM),field:panel.fieldAdjustments,streetFps:panel.fps,
      districtCoverage,maxDevDifference:summaries.map(t=>t.maxDevDifference)};
    assert.equal(panel.travel.points,359);
  }
}
if(stage==='dist'){
  const fronts=load('frontage');
  assert.equal(fronts.orders,40320);
  assert.equal(fronts.current.views,212);
  assert.equal(fronts.current.total,0,'Inspect loaded building counts in frontage.json');
  check.frontages={orders:fronts.orders,previous:fronts.first.total,remaining:fronts.current.total};
  const assets=one('assets');
  for(const k of ['missing','differ','streetErrors'])assert.deepEqual(assets[k],[]);
  assert.equal(sha('public/seoul-residence/index.json'),sha('dist/seoul-residence/index.json'));
  const reports=load('report-check');
  assert.equal(reports.layouts.length,2);assert(!reports.issues.length);
  assert(reports.layouts.every(q=>q.count===212));
  const bad=fs.readdirSync('dist',{recursive:true}).filter(k=>/(?:^|[\\/])(roadview|captures|refs|backup|reconcile-city|flats-decisions|legacy-decisions)(?:\.|[\\/])|pan-\d+(?:-t\d+)?\.jpg/i.test(k));
  assert.deepEqual(bad,[]);
  check.release={assets:assets.files,glbPairs:assets.glbPairs,distProfile:sha('dist/seoul-residence/index.json'),referencePaths:bad};
}
await atomicWrite(base+(stage==='inputs'?'inputs':stage+'/verification')+'.json',JSON.stringify(check,null,2)+'\n');
console.log(check.data,check.rendering,check.release??'');
