// Compare poses, projection, stream counts and rendered frame cadence.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const root='refs/pavement/';
const read=k=>JSON.parse(fs.readFileSync(root+k+'.json'));
const sites=read('sites');
const stages=process.argv.includes('--dev')?['baseline','checked']:['baseline','checked','dist'];
const summary={},poses=[];
const median=input=>{
  const sorted=[...input].sort((a,b)=>a-b), i=sorted.length>>1;
  return +(sorted.length%2?sorted[i]:(sorted[i]+sorted[i-1])/2).toFixed(2);
};
for(const name of stages){
  const data=sites.map(s=>read(name+'/'+s.id));
  const entries=data.flatMap(d=>d.views);
  const errors=data.at(-1).errors;
  const warnings=data.at(-1).warnings;
  const stats={
    views:entries.length,errors,warnings:warnings.length,distinctWarnings:[...new Set(warnings)],
    gateTimeouts:Math.max(...data.map(d=>d.gate.timeouts)),
    camera:0,paint:0,missingPatches:0,maximumCameraDelta:0,
    streaming:[],samples:entries.map(({ms,calls,heap,geometries,textures,marks})=>({ms,calls,heap,geometries,textures,marks}))
  };
  for (const metric of ['ms','calls','heap','geometries','textures','triangles']) {
    const a=entries.map(v=>v[metric]);assert(a.every(Number.isFinite));
    stats[metric]=[Math.min(...a),median(a),Math.max(...a)];
  }
  for(const [i,s] of sites.entries()){
    const item=data[i],ref=read('baseline/'+s.id),dev=read('checked/'+s.id);
    assert.deepEqual(item.poses,ref.poses);assert.equal(item.views.length,ref.views.length);
    for(const [j,v] of item.views.entries()){
      if(name==='baseline')poses.push({id:s.id+'-'+j,pose:item.poses[j],camera:v.camera});
      const diff=Math.max(...v.camera.map((x,h)=>Math.abs(x-ref.views[j].camera[h])));
      if(diff>1e-6)stats.camera++;
      stats.maximumCameraDelta=Math.max(stats.maximumCameraDelta,diff);
      if(name!=='baseline' && !(v.marks.tiles>0))stats.missingPatches++;
      if(name==='dist'&&JSON.stringify(v.marks)!==JSON.stringify(dev.views[j].marks)){
        stats.paint++;stats.streaming.push([s.id,j,v.marks,dev.views[j].marks]);
      }
      assert(fs.statSync(root+name+'/'+s.id+'-'+j+'.png').size>4096);
    }
  }
  summary[name]=stats;
  console.log(name,stats.views,'views',stats.ms[1],stats.calls[1],stats.heap[1],'camera',stats.camera,'stream',stats.paint,'errors',errors.length,'missing',stats.missingPatches);
}
fs.writeFileSync(root+'checks.json',JSON.stringify({summary,poses},null,1));
for(const stat of Object.values(summary)) {
  assert.equal(stat.camera,0);assert.equal(stat.missingPatches,0);assert.equal(stat.errors.length,0);
  assert(!stat.distinctWarnings.some(w=>w.includes('[pavement]')));
}
