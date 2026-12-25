/** Recalculate the report summaries and local diagnostic links. This checks
 * the overlay's controls with a tiny markup collector, without a browser. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const base='refs/residence/city/';
const load=(k)=>JSON.parse(fs.readFileSync(base+k));
const data=(name)=>load('grove-'+name+'.json');
const save=(k,s)=>{
  fs.writeFileSync(base+k+'.tmp',s);fs.renameSync(base+k+'.tmp',base+k);
};
const avg=x=>x.reduce((a,b)=>a+b,0)/x.length;
const round=x=>+x.toFixed(4);
const result={};
const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const log=fs.readFileSync(base+'grove-run.log','utf8');
const checked=Object.fromEntries([...log.matchAll(/^([0-9a-f]{64}) (\w+\.ts)$/gm)].map(([,sha,file])=>[file,sha]));
const passed=log.match(/Local probes passed (\S+)/)?.[1];
assert.ok(passed);assert.equal(Object.keys(checked).length,12);
for(const [file,hash]of Object.entries(checked))assert.equal(digest('src/character/world/seoul/'+file),hash,file);
result.verification={passed,checked};
const samples={};
let views;
for(const label of ['prior','dense','updated']){
  const source=data('replay-'+label);
  views??=source.views;
  assert.deepEqual(views,source.views);
  const q=Object.values(source.samples);
  const aggregate=(key)=>round(avg(q.map(row=>row[key])));
  samples[label]={nearViews:q.length,meanTriangles:aggregate('triangles'),meanMeshCount:aggregate('meshes'),
    maxTriangles:Math.max(...q.map(r=>r.triangles)),landmarks:{}};
  for(const [key,row]of Object.entries(source.samples)){
    if(!key.startsWith('rv-p'))continue;
    const {triangles,instances,meshes}=row;
    samples[label].landmarks[key]={triangles,instances,meshes};
  }
}
result.beds=samples;
const q=data('check'),models=Object.values(q.limbModels),profile=Object.values(data('contact').profiles);
// Base publication by district plus a single supplementary SCG1 file in
// Imun-dong, Dongdaemun-gu. Count before local filtering in both sources.
const published=load('../garden-validation.json'),imun=load('../garden-ipark.json');
assert.equal(q.publicKey,published.key);assert.equal(imun.base,published.key);
const perDistrict=published.perDistrict;
assert.equal(Object.keys(perDistrict).length,25);
const added=perDistrict['동대문구'];
added.trees+=imun.trees;added.shrubs+=imun.shrubs;
added.inferredOnFormerConstruction+=imun.sources[4];
const cumulative=field=>Object.values(perDistrict).reduce((s,v)=>s+v[field],0);
assert.equal(cumulative('trees'),q.trees);
assert.equal(cumulative('shrubs'),q.bushes);
assert.equal(cumulative('inferredOnFormerConstruction'),q.source[4]);
assert.deepEqual(published.origins.map((v,i)=>v+imun.sources[i]),q.source);
result.districts={base:published.key,additional:imun.key,perDistrict,
  rawTrees:q.trees,rawShrubs:q.bushes,rawOrigins:q.source};
result.trees={parts:models.length,vertices:models.reduce((s,t)=>s+t.vertices,0),
  outsideBefore:models.reduce((s,t)=>s+t.sourceOutside,0),outsideAfter:models.reduce((s,t)=>s+t.finalOutside,0)};
result.slopes={sites:profile.length,minRadiusMargin:Math.min(...profile.map(a=>a.clearRadius)),
  minRootCover:Math.min(...profile.map(a=>a.minCover)),maxHeightResidual:Math.max(...profile.map(a=>a.maximumError))};
result.transition=q.transition;
const compare=data('measure');
result.court={};
for(const s of ['prior','guarded']){
  const summary=compare[s].summary;
  result.court[s]={...summary,percentCovered:round(100*summary.green/summary.totalArea),contact:compare[s].contact};
}
result.silhouette={};
for(const s of ['prior','updated']){
  const a=compare[s].silhouette;
  result.silhouette[s]=Object.fromEntries(['far','near','lower','mid','top','farTriangles','closeTriangles'].map(k=>[k,round(avg(a.map(v=>v[k])))]));
}
const normal=load('previous/qa.json').shots;
result.inspection={};
if(fs.existsSync(base+'baseline/qa.json')&&fs.existsSync(base+'final/qa.json')){
  const previous=load('baseline/qa.json'),current=load('final/qa.json');
  const paired=[];
  for(const y of current.shots){
    const x=previous.shots.find(a=>a.pose[0]===y.pose[0]);
    if(!x)continue;
    const max=Math.max(...x.pose.slice(1).map((p,i)=>Math.abs(p-y.pose[i+1])));
    const images=['baseline','final'].map(tag=>digest(base+tag+'/'+y.pose[0]+'.jpg'));
    paired.push({pose:y.pose[0],max,fps:[x.fps,y.fps],triangles:[x.triangles,y.triangles],calls:[x.calls,y.calls],images});
  }
  const values=[0,1].map(i=>paired.map(v=>v.fps[i]).sort((a,b)=>a-b));
  const fps=values.map(v=>({min:v[0],median:0.5*(v[Math.floor((v.length-1)/2)]+v[Math.floor(v.length/2)]),max:v.at(-1)}));
  result.frames={paired,page:current.errors.length,console:current.consoleErrors.length,missing:current.missing.length,
    fps,maxCameraDifference:Math.max(...paired.map(v=>v.max)),total:[previous.shots.length,current.shots.length]};
}
if(fs.existsSync(base+'grove-survey-check.json'))result.survey=data('survey-check');
if(fs.existsSync(base+'grove-sight.json')){
  const s=data('sight');
  result.neighbours={archive:s.archive,cells:s.cells,empty:Object.values(s.points).filter(
    item=>!Object.values(item.all).some(v=>v>0)).map(p=>p.id)};
}
for(const tag of ['pilot/final',...process.argv.slice(2)]){
  const name=tag+'/qa.json';
  const QA=load(name);
  const hits=[];
  for(const shot of QA.shots){
    const key=shot.pose[0];
    if(!/^rv-p(023|051|053|095|127|139)-/.test(key))continue;
    const prior=normal.find(o=>o.pose[0]===key);
    if(!prior||!fs.existsSync(base+tag+'/'+key+'.jpg'))continue;
    const residual=shot.pose.slice(1).map((f,k)=>Math.abs(f-prior.pose[k+1]));
    hits.push({key,maxParameterDifference:Math.max(...residual),fps:[prior.fps,shot.fps],triangles:[prior.triangles,shot.triangles]});
  }
  result.inspection[tag]={page:QA.errors?.length,console:QA.consoleErrors?.length,missing:QA.missing?.length,hits};
}
const html=fs.readFileSync(base+'grove-overlay.html','utf8');
const source=html.split('<script>')[1].split('</script>')[0];
const place={};
const context=vm.createContext({document:{getElementById:id=>place[id]??={checked:true},querySelectorAll:()=>[]}});
vm.runInContext(source,context,{timeout:6000});
const tiles=new Set();
for(let j=0;j<24;j++){
  place.site.value=j;
  vm.runInContext('draw()',context);
  const view=place.view.innerHTML;
  assert.equal((view.match(/<svg /g)??[]).length,2);
  for(const [,tile]of view.matchAll(/href="([^"]+)"/g)){
    assert.ok(fs.existsSync(path.resolve(base,tile)),tile);tiles.add(tile);
  }
}
place.ground.checked=false;place.trees.checked=false;place.shrubs.checked=false;
vm.runInContext('draw()',context);
assert.ok(!/<image |<circle |fill-opacity/.test(place.view.innerHTML));
const links=[];
for(const [,url]of fs.readFileSync(base+'grove-review.md','utf8').matchAll(/\]\(([^)\n]+)\)/g)){
  if(!url.startsWith('http')){
    const f=path.resolve(base,url.split('#')[0]);
    assert.ok(fs.existsSync(f),url);links.push(url);
  }
}
result.links={targets:links.length,tiles:tiles.size,planters:24};
save('grove-results.json',JSON.stringify(result,null,2));
console.log(result.links,result.beds);
