import fs from 'node:fs';
import assert from 'node:assert/strict';
const ref='refs/traffic-photo/';
const prior=f=>JSON.parse(fs.readFileSync('refs/traffic/'+f+'.json','utf8'));
const read=f=>JSON.parse(fs.readFileSync(ref+f+'.json','utf8'));
const [mode='dist']=process.argv.slice(2);
const tags=mode==='dist'?['before','final','dist']:[mode];
const all=[...prior('sites'),...prior('extras')],summary={};
const med=a=>{a=a.slice().sort((x,y)=>x-y);return +((a[a.length>>1]+a[(a.length-1)>>1])*.5).toFixed(3)};
const high=a=>a.slice().sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1];
for(const tag of tags){
 const sites=all;
 const bad=[],warnings=new Set(),scene=[],hits={};let calls=0;
 for(const [i,s]of sites.entries()){
   const src=read(tag+'/'+s.id),fixed=prior((i<10?'baseline':'focus')+'/'+s.id);
   assert.deepEqual(src.poses,fixed.poses);
   assert.equal(src.views.length,2);
   if(src.errors.length||src.gate.pending)bad.push(['errors',s.id,src.errors]);
   src.warnings.forEach(w=>warnings.add(w));
   for(const [j,v]of src.views.entries()){
     assert(fs.statSync(ref+tag+'/'+s.id+'-'+j+'.png').size>15000);
     if(v.camera.length!==fixed.views[j].camera.length||v.camera.some((c,k)=>Math.abs(c-fixed.views[j].camera[k])>1e-5))bad.push(['camera',s.id,j]);
     if(!v.ms||!v.calls||!v.heap)bad.push(['metrics',s.id]);
     if(!j)for(const [k,n] of Object.entries(v.marks))hits[k]=(hits[k]||0)+n;
     if(tag!=='before'){
       const m=v.marks,p=v.photo;
       if(p.missing.length||p.flat||!p.scanned||p.groups!==p.scanned||p.unready||!p.ktx||p.jpg)bad.push(['bindings',s.id,j,p]);
       if(p.prints<1)bad.push(['no print',s.id,j]);
       if(!j&&Object.keys(m).some(k=>m[k]!==read('before/'+s.id).views[j].marks[k]))bad.push(['placement',s.id,j]);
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
 const photo=Object.fromEntries(['groups','scanned','materials','flat','unready','prints','ktx','jpg'].map(k=>[k,scene.reduce((n,r)=>n+(r.photo[k]||0),0)]));
 const sources=[...new Set(scene.flatMap(r=>Object.keys(r.photo.sources)))].sort();
 const logs=read(tag+'/last');
 if(logs.errors.length||logs.warnings.some(w=>/traffic surface|PBR channel fallback|ktx2 load failed|shader error/i.test(w)))bad.push(['logs',logs.errors]);
 const report={photo,sources,warningsTotal:logs.warnings.length,bad,warnings:[...warnings],core:stats(scene.slice(0,20)),overall:stats(scene),hits,scene};
 fs.writeFileSync(ref+tag+'/verification.json',JSON.stringify(report));
 console.log(tag,JSON.stringify(report.overall),bad.length,'issues',warnings.size,'warnings',hits.plates,hits.poles,hits.clearOfGround);
 if(bad.length)console.log(JSON.stringify(bad.slice(0,2)).slice(0,350));
 assert(!bad.length);summary[tag]={overall:report.overall,hits,photo,sources,warnings:logs.warnings.length};
}
if(mode==='dist'){
  const proof=read('proof'),sources=read('sources'),assets=read('assets'),changes=[];
  for(const site of all){
    const a=read('final/'+site.id),b=read('dist/'+site.id);
    for(let j=0;j<2;j++)for(const key of ['marks','photo']){
      const x=a.views[j][key],y=b.views[j][key];
      for(const k of new Set([...Object.keys(x),...Object.keys(y)])){
        if(typeof x[k]==='number'&&x[k]!==y[k])changes.push([site.id,j,key,k,x[k],y[k]]);
      }
    }
  }
  const studio=read('studio/checks');
  assert(!studio.errors.length&&Object.keys(studio.result).length===12);
  const data={summary,studio:studio.result,changes,sites:all,models:proof.models,sources:sources.sources,files:assets.files,bindings:proof.checks};
  fs.writeFileSync(ref+'summary.json',JSON.stringify(data,null,2));
  const page=fs.readFileSync('scripts/seoul/traffic-photo/viewer.html','utf8');
  fs.writeFileSync(ref+'index.html',page.replace('/*RESULT*/null',()=>JSON.stringify(data).replaceAll('<','\\u003c')));
  console.log('dev / distribution',changes.length,'differences',JSON.stringify(changes.slice(0,3)));
}
