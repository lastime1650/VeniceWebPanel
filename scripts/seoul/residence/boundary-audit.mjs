// Numeric checks with the deployed boundary decoder, HD road field and the
// same mesh builders as Maplab. No rendered image or shader here.
import './runtime.mjs';
import {ground} from './play-heights.mjs';
import fs from 'node:fs';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import * as THREE from 'three';
const dir='../../../src/character/world/seoul/';
const local='refs/residence/';
const read=name=>JSON.parse(fs.readFileSync(name,'utf8'));
const dry=process.argv.includes('--stage');
const meta=read(local+'boundary-counts.json');
const packed=dry?local+'boundary-packed.bin':'public/seoul-estate-boundary/'+meta.key+'.bin';
const raw=zlib.gunzipSync(fs.readFileSync(packed));
globalThis.fetch=async url=>{
  const key=String(url).split('?')[0];
  if(dry&&key==='/seoul-estate-boundary/index.json')return Response.json({...meta,version:1});
  const p=dry&&key.startsWith('/seoul-estate-boundary/')?packed:'public'+key;
  return fs.existsSync(p)?new Response(fs.readFileSync(p)):new Response(null,{status:404});
};
THREE.TextureLoader.prototype.load=(url)=>{
  assert.ok(fs.existsSync('public'+url),url);
  return new THREE.Texture();
};
const {estateBoundaryReady,estateBoundaryStatus,addEstateBoundary,decodeBoundary}=await import(dir+'estateBoundaryStore.ts');
const {BoundaryProfiles}=await import(dir+'estateBoundaryProfiles.ts');
const {verifiedEdges,originalEdges}=await import(dir+'estateBoundaryObserved.ts');
const {vergeEdges,vergeOld}=await import(dir+'estateBoundaryVergeData.ts');
const {hdCovers,hdStreetField,planeH}=await import(dir+'hdRoads.ts');
const H=(x,z)=>planeH(ground,x,z);
const {courtBlock}=await import(dir+'estateCourtPlan.ts');
const {gardenAnnexBlocked,gardenApproachBlocked}=await import(dir+'estateGardenAnnex.ts');
await estateBoundaryReady();
const stats=estateBoundaryStatus();assert.equal(stats.errors,0);
assert.equal(stats.segments,meta.segments);
assert.equal(stats.cells,meta.cells);
const bytes=raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength);
assert.throws(()=>decodeBoundary(bytes.slice(0,-2)),/length/);
const view=decodeBoundary(bytes),d=view.d;
const points=new Map(),special=new Map();
const summary={key:meta.key,stats,measured:{},joins:0,repeats:0,covered:0,additional:0,insideGate:0,insideStructure:0,insideRoad:0,samples:[]};
const ids=new Set(),heightCheck={maxGapM:0,unknown:0,tested:0,aboveOldDepth:0,lifted:0};
const runtimeRoadHits=[],surveyed=[];
summary.heightCheck=heightCheck;
let count=0;
for(const [key,cell]of view.cells){
  const i=Math.round(key/65536),j=key-i*65536;
  for(let r=0;r<cell.count;r++){
    const p=cell.start+r*12;
    const x=i*20000+d.getUint16(p,true),z=j*20000+d.getUint16(p+2,true);
    const u=i*20000+d.getUint16(p+4,true),v=j*20000+d.getUint16(p+6,true);
    const form=d.getUint8(p+8),n=d.getUint8(p+10);
    const len=Math.hypot(x-u,z-v)/100;
    if(len>.03){
      const width=[.15,.22,.21,.16,.18,.20,.20,.24,.43,.18,.15,.21,.17][form];
      const bays=Math.max(1,Math.round(len/(form===1||form===2?2.65:2.44)));
      const ax=x/100,az=z/100,dx=(u-x)/100,dz=(v-z)/100;
      for(let j=0;j<bays;j++){
        const sx=ax+j*dx/bays,sz=az+j*dz/bays;
        const a=H(sx,sz),b=H(sx+dx/bays,sz+dz/bays);
        let gap=0;
        for(let s=0;s<=4;s++)for(let side=-1;side<=1;side++){
          const r=width*side;
          const y=H(sx+dx*s/(4*bays)-dz*r/len,sz+dz*s/(4*bays)+dx*r/len);
          gap=Math.max(gap,a+(b-a)*s/4-y);
        }
        if(!Number.isFinite(gap)){heightCheck.unknown++;continue;}
        heightCheck.maxGapM=Math.max(heightCheck.maxGapM,gap);
        if(gap>.38)heightCheck.aboveOldDepth++;
        if(gap>(form===8?.54:.58))heightCheck.lifted++;
        heightCheck.tested++;
      }
    }
    const id=[x+','+z,u+','+v].sort().join('/');
    if(ids.has(id))summary.repeats++;
    ids.add(id);
    assert.ok(Math.hypot(x-u,z-v)>0);
    summary.covered+=Math.hypot(x-u,z-v)/100;
    if(n){const s=special.get(key)??new Set();s.add(n);special.set(key,s);}
    for(const [a,b] of [[x,z],[u,v]]){
      const k=a+','+b;
      if(a%20000===0||b%20000===0){
        if(!points.has(k))points.set(k,new Set());
        points.get(k).add(key);
      }
    }
    for(const a of [0,.5,1]){
      const tx=(x+(u-x)*a)/100,tz=(z+(v-z)*a)/100;
      if(courtBlock(tx,tz,.29,true))summary.insideGate++;
      if(gardenAnnexBlocked(tx,tz,.29,0))summary.insideStructure++;
      if(gardenApproachBlocked(tx,tz,.29)){
        runtimeRoadHits.push([tx,tz,i*200,j*200]);
        summary.insideRoad++;
      }
    }
    count++;
  }
}
summary.joins=[...points.values()].filter(p=>p.size>1).length;
assert.equal(summary.joins,meta.joins);
assert.equal(count,meta.segments);
assert.equal(summary.repeats,0);
assert.equal(heightCheck.lifted,0);
assert.equal(heightCheck.unknown,0);
let used=[];
const fill=BoundaryProfiles.prototype.fill;
const textureCheck={triangles:0,flat:0,areaMin:Infinity},supplement={bays:0,maxGapM:0};
summary.textureCheck=textureCheck;summary.supplement=supplement;
BoundaryProfiles.prototype.fill=function(p,H){
  used.push(p);
  if(p.form===7||p.form>=13){
    const dx=p.u-p.x,dz=p.v-p.z,len=Math.hypot(dx,dz);
    const a=H(p.x,p.z),b=H(p.u,p.v);
    for(let i=0;i<=4;i++)for(let j=-1;j<=1;j++){
      const t=i/4,r=p.w*j/len;
      const y=H(p.x+dx*t-dz*r,p.z+dz*t+dx*r);
      const gap=a+(b-a)*t-y;
      assert.ok(Number.isFinite(gap)&&gap<.58);
      supplement.maxGapM=Math.max(gap,supplement.maxGapM);
    }
    supplement.bays++;
  }
  fill.call(this,p,H);
};
for(const [id,rows]of Object.entries({...verifiedEdges,...vergeEdges})){
  const [a,b]=id.split(',').map(Number),idx=a/200*65536+b/200;
  special.set(idx,new Set(rows.map(r=>r[6]).filter(Boolean)));
}
summary.adjusted={extra:Object.values({...verifiedEdges,...vergeEdges}).flat().length+2,
  removed:Object.values({...originalEdges,...vergeOld}).flat().length};
for(const [key,indices] of special){
  const x0=Math.round(key/65536)*200,z0=(key-x0/200*65536)*200;
  const field=await hdStreetField(x0,z0);
  const scene=new THREE.Group();
  used=[];
  addEstateBoundary(scene,x0,z0,H,(x,z,pad)=>hdCovers(field,x,z,pad));
  let triangles=0;
  scene.traverse(m=>{
    if(!m.isMesh)return;
    const g=m.geometry;
    const attr=g.getAttribute('position');
    assert.ok(attr.array.every(Number.isFinite),m.name);
    if(/-(?:brick|caps|concrete|ashlar)$/.test(m.name)){
      const uv=g.getAttribute('uv');
      for(let i=0;i<attr.count;i+=3){
        const u=uv.getX(i),v=uv.getY(i);
        const a=Math.abs((uv.getX(i+1)-u)*(uv.getY(i+2)-v)-(uv.getY(i+1)-v)*(uv.getX(i+2)-u))*.5;
        textureCheck.triangles++;
        textureCheck.areaMin=Math.min(textureCheck.areaMin,a);
        if(a<1e-10)textureCheck.flat++;
      }
    }
    triangles+=(g.index?.count??attr.count)/3*(m.count??1);
    if(m.isInstancedMesh)assert.ok(m.instanceMatrix.array.every(Number.isFinite));
  });
  const n=[...indices][0];
  const styles=({28:[24],39:[25],41:[26],45:[7],47:[10],48:[1],51:[2,10],53:[11],54:[12],63:[14],68:[13],
     71:[15],72:[16],74:[23],80:[17],81:[18],83:[19],84:[20],86:[21],87:[22]})[n];
  const length=used.filter(p=>styles.includes(p.form)).reduce((acc,s)=>acc+Math.hypot(s.x-s.u,s.z-s.v),0);
  for(const p of used)if(styles.includes(p.form)){
    surveyed.push([n,p.form,p.x,p.z,p.u,p.v,p.h,p.w]);
    for(const t of [0,.25,.5,.75,1]){
      assert.ok(!gardenApproachBlocked(p.x+(p.u-p.x)*t,p.z+(p.v-p.z)*t,p.w+.089));
    }
  }
  summary.measured[n]=(summary.measured[n]??0)+length;
  summary.samples.push({x0,z0,n,matched:length,triangles,drawCalls:scene.children.length,...scene.userData.estateBoundary});
}
for(const key of [45,48,63,68])assert.ok(summary.measured[key]>24,JSON.stringify(summary.measured));
console.log(textureCheck,supplement);
summary.baseRoadHits=runtimeRoadHits;
summary.liveRoadHits=0;
for(const [x,z,x0,z0]of runtimeRoadHits){
  used=[];
  addEstateBoundary(new THREE.Group(),x0,z0,H,()=>false);
  for(const p of used){
    const dx=p.u-p.x,dz=p.v-p.z,r2=dx*dx+dz*dz;
    const t=Math.max(0,Math.min(1,((x-p.x)*dx+(z-p.z)*dz)/r2));
    if(Math.hypot(p.x+dx*t-x,p.z+dz*t-z)<.002)summary.liveRoadHits++;
  }
}
assert.equal(summary.liveRoadHits,0);
fs.writeFileSync(local+'boundary-live.json.tmp',JSON.stringify(surveyed));
fs.renameSync(local+'boundary-live.json.tmp',local+'boundary-live.json');
console.log(summary.measured,stats,summary.joins,summary.insideGate,summary.insideStructure,summary.insideRoad,heightCheck);
const target=local+'boundary-'+(dry?'stage':'runtime')+'.json';
fs.writeFileSync(target+'.tmp',JSON.stringify(summary,null,2));
fs.renameSync(target+'.tmp',target);
