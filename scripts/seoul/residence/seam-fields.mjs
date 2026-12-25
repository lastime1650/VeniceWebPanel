// Compare tile boundaries at the working resolution, using the actual road decoder.
import './runtime.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import ts from 'typescript';
import path from 'node:path';
globalThis.fetch=async url=>{
  const p=path.resolve('public',String(url).split('?')[0].replace(/^\//,''));
  assert(p.startsWith(path.resolve('public')+path.sep));
  return fs.existsSync(p)?new Response(fs.readFileSync(p)):new Response(null,{status:404});
};
const dir='../../../src/character/world/seoul/';
// Adjacent-cells scan of unmerged HD width, ownership and carriageway fields.
// Results distinguish changed gradients from a visible cut to the opposite side.
import os from 'node:os';
import {atomicWrite} from '../../render/atomic-write.mjs';
const [tag='road-joins',scope='seoul']=process.argv.slice(2);
const prepad=process.argv.includes('--prepad');
if(prepad)registerHooks({
  load(url,context,next) {
    if(!url.endsWith('/hdRoads.ts'))return next(url,context);
    const source=fs.readFileSync('backup/residence-20261213-2054/hdRoads-pre-padding.ts','utf8');
    return {format:'module',source:ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText,shortCircuit:true};
  }
});
const {hdStreetField}=await import(dir+'hdRoads.ts');
const {SF_N:N}=await import(dir+'streetField.ts');
const data=JSON.parse(fs.readFileSync('refs/city-review/cells.json'));
const area=new Set();
if(scope==='sample'){
  const plans=JSON.parse(fs.readFileSync('refs/roadview/residence/captures.json'));
  for(const p of [...Object.values(plans),{lat:37.5025+8800/110574,lon:127.115-3132/(111320*Math.cos(37.5025*Math.PI/180))}]){
    const x=(p.lon-127.115)*111320*Math.cos(37.5025*Math.PI/180),z=(37.5025-p.lat)*110574;
    for(const a of [-170,0,170])for(const b of [-170,0,170])area.add(Math.floor((x+a)/200)+','+Math.floor((z+b)/200));
  }
}
const cells=data.rows.filter(([i,j])=>!area.size||area.has(i+','+j)).sort((a,b)=>a[1]-b[1]||a[0]-b[0]);
const qs=['lane','walk','owners','surf','laneFlip','walkFlip','edgeA','edgeB','coverage'];
const result={cells:cells.length,withHD:0,edges:0,points:0,adjacentEmpty:0,emptyHits:0,mask:0,coverage:0,lane:0,walk:0,owners:0,surf:0,laneFlip:0,walkFlip:0,edgeA:0,edgeB:0,maxLane:0,maxWalk:0,focus:[],breaks:[]};
const byGu={},pending=new Map();
let done=0;
function face(r,side,along){
  const a=new Float64Array(4*N);
  if(!r)return a;
  const pad=(r.covN-N)/2;
  for(let j=0;j<N;j++){
    const k=side?j*N+along:along*N+j;
    const index=side?(j+pad)*r.covN+along+pad:(along+pad)*r.covN+j+pad;
    a[j*4]=r.d[k];a[j*4+1]=r.w[k];a[j*4+2]=r.own[k];a[j*4+3]=r.cov[index];
  }return a;
}
for(const [i,j,gu]of cells){
  const code=i+','+j;
  if(done%500===0){
    console.log('edges',done,'of',cells.length,result.lane,result.walk,result.laneFlip,result.walkFlip,'rss',Math.round(process.memoryUsage().rss/2**20));
    if(os.freemem()<1.2*2**30){
      const until=Date.now()+2700000;
      while(os.freemem()<2.4*2**30){
        if(Date.now()>until)throw Error('Low memory. Retry when free.');
        await new Promise(r=>setTimeout(r,5000));
      }
    }
  }
  done++;
  const r=await hdStreetField(i*200,j*200);
  if(r)result.withHD++;
  const district=byGu[gu]??={cells:0,points:0,...Object.fromEntries(qs.map(k=>[k,0]))};
  district.cells++;
  for(const side of [1,0]){
    const key=(i-side)+','+(j+side-1)+'/'+side;
    const a=pending.get(key);
    if(!a)continue;
    pending.delete(key);
    if(!a.present&&!r)continue;
    const b=face(r,side,0);
    if(a.present!==!!r){
      result.adjacentEmpty++;
      for(let v=2;v<b.length;v+=4)if(a.values[v]||b[v])result.emptyHits++;
      continue;
    }
    result.edges++;
    for(let v=0;v<b.length;v+=4){
      const A=a.values,ox=i*200+(side?0:v/4),oz=j*200+(side?v/4:0);
      const lane=Math.abs(A[v]-b[v]),walk=Math.abs(A[v+1]-b[v+1]);
      const left=A[v+2],right=b[v+2];
      if(!(left||right))continue;
      result.points++;district.points++;
      const cover=A[v+3]!==b[v+3],different=left!==right;
      const active=left&&right;
      const test=[active&&lane>.01,active&&walk>.01,different,active&&walk>.01&&(A[v+1]>0||b[v+1]>0),
        active&&(A[v]<0)!==(b[v]<0),active&&(A[v+1]>0)!==(b[v+1]>0),
        active&&lane>.1&&Math.min(A[v],b[v])<3.4&&Math.max(A[v],b[v])>-6,
        active&&walk>.1&&Math.max(A[v+1],b[v+1])>-.5,cover];
      if(ox===-3132&&oz===-8800)result.focus.push([A[v],b[v],A[v+1],b[v+1]]);
      if(!test.some(Boolean))continue;
      let mask=0;
      for(const [n,k]of qs.entries())if(test[n]){
        result[k]++;district[k]++;mask+=1<<n;
      }
      result.mask++;
      if(active){result.maxLane=Math.max(result.maxLane,lane);result.maxWalk=Math.max(result.maxWalk,walk);}
      if(mask>3&&result.breaks.length<30000)result.breaks.push([ox,oz,mask,...[A[v],b[v],A[v+1],b[v+1]].map(t=>+t.toFixed(4)),left,right]);
    }
  }
  for(const side of [1,0])pending.set(code+'/'+side,{present:!!r,values:face(r,side,N-1)});
  r?.tex?.dispose();
  if(done%65===0)for(const id of pending.keys())if(Number(id.split(',')[1].split('/')[0])<j-1)pending.delete(id);
}
const {breaks,...summary}=result;
console.log(summary,breaks.slice(0,3));
await atomicWrite('refs/residence/'+tag+'.json',JSON.stringify({...result,prepad,byGu,maskLabels:qs}));
