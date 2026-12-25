import fs from 'node:fs';
import assert from 'node:assert/strict';
const ref='refs/traffic/';
const read=f=>JSON.parse(fs.readFileSync(ref+f+'.json','utf8'));
const [mode='dist']=process.argv.slice(2);
const tags=mode==='dist'?['baseline','final','dist']:[mode];
const all=[...read('sites'),...read('extras')],summary={};
const med=a=>{a=a.slice().sort((x,y)=>x-y);return +((a[a.length>>1]+a[(a.length-1)>>1])*.5).toFixed(3)};
const high=a=>a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1];
for(const tag of tags){
 const sites=tag==='baseline'?read('sites'):all;
 const bad=[],warnings=new Set(),scene=[],hits={};let calls=0;
 for(const [i,s]of sites.entries()){
   const src=read(tag+'/'+s.id),fixed=read((i<10?'baseline':'focus')+'/'+s.id);
   assert.deepEqual(src.poses,fixed.poses);
   assert.equal(src.views.length,2);
   if(src.errors.length||src.gate.pending)bad.push(['errors',s.id,src.errors]);
   src.warnings.forEach(w=>warnings.add(w));
   for(const [j,v]of src.views.entries()){
     assert(fs.statSync(ref+tag+'/'+s.id+'-'+j+'.png').size>15000);
     if(v.camera.length!==fixed.views[j].camera.length||v.camera.some((c,k)=>Math.abs(c-fixed.views[j].camera[k])>1e-5))bad.push(['camera',s.id,j]);
     if(!v.ms||!v.calls||!v.heap)bad.push(['metrics',s.id]);
     if(!j)for(const [k,n] of Object.entries(v.marks))hits[k]=(hits[k]||0)+n;
     if(tag!=='baseline'){
       const m=v.marks;
       if(!m.registered||m.missing||m.unattached||m.noBase||m.invalid||(m.faces??0)!==m.plates||(m.plate??0)!==m.plates)bad.push(['anchor',s.id,j,m]);
       if(i>=10&&s.kind==='guide'&&src.target.k!==s.record)bad.push(['guide',s.id]);
       if(tag==='dist'){
         const a=read('final/'+s.id),b=a.views[j];
         if(i>=10&&(src.target.k!==a.target.k||Math.abs(src.target.dist-a.target.dist)>.02))bad.push(['target',s.id]);
         if(a.poses[j].some((v,k)=>Math.abs(src.poses[j][k]-v)>1e-6))bad.push(['source',s.id,j]);
       }
     }
     scene.push({id:s.id,j,...v});calls+=v.calls;
   }
 }
 const stats=a=>({n:a.length,medianMs:med(a.map(v=>v.ms)),p95Ms:high(a.map(v=>v.ms)),medianCalls:med(a.map(v=>v.calls)),medianHeapMiB:med(a.map(v=>v.heap)),peakHeapMiB:Math.max(...a.map(v=>v.heap)),medianTriangles:med(a.map(v=>v.triangles))});
 const report={bad,warnings:[...warnings],core:stats(scene.slice(0,20)),overall:stats(scene),hits,scene};
 fs.writeFileSync(ref+tag+'/verification.json',JSON.stringify(report));
 console.log(tag,JSON.stringify(report.overall),bad.length,'issues',warnings.size,'warnings',hits.plates,hits.poles,hits.clearOfGround);
 if(bad.length)console.log(JSON.stringify(bad.slice(0,2)).slice(0,350));
 assert(!bad.length);summary[tag]={overall:report.overall,core:report.core,hits,warnings:warnings.size};
}
if(mode==='dist'){
 const checks=read('checks'),audit=read('audit'),proof=read('proof'),assets=read('assets'),guide=read('guide-check');
 const changes=[];
 for(const s of all){
   const a=read('final/'+s.id),b=read('dist/'+s.id);
   for(const k of new Set([...Object.keys(a.views[0].marks),...Object.keys(b.views[0].marks)])){
     if((a.views[0].marks[k]??0)!==(b.views[0].marks[k]??0))changes.push([s.id,k,a.views[0].marks[k],b.views[0].marks[k]]);
   }
 }
 const result={summary,changes,checks,sites:all.map((s,i)=>({...s,core:i<10})),districts:audit.districts,models:proof.models,plates:proof.sheets,
   types:proof.types,installed:guide.records,assets:assets.files,flags:audit.signs.typeCounts};
 fs.writeFileSync(ref+'summary.json',JSON.stringify(result));
 fs.writeFileSync(ref+'index.html',fs.readFileSync('scripts/seoul/traffic/report.html','utf8').replace('/*DATA*/',()=>JSON.stringify(result).replaceAll('<','\\u003c')));
 console.log('differences',changes.length,'scenes',[...new Set(changes.map(x=>x[0]))]);
}
