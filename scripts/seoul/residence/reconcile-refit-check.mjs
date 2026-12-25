// Geometry-only review. Uses the shipped TypeScript modules and local SBLD files, no WebGL context.
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';
import * as THREE from 'three';

registerHooks({
  resolve(spec, parent, next) {
    if (spec.startsWith('.') && parent.parentURL?.endsWith('.ts')) {
      const url = new URL(spec + '.ts', parent.parentURL);
      if (existsSync(url)) return {url: url.href, shortCircuit: true};
    }
    return next(spec, parent);
  },
  load(url, context, next) {
    if (url.endsWith('.ts')) {
      const options = {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext};
      const source = ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:options}).outputText;
      return {format:'module',source,shortCircuit:true};
    }
    return next(url,context);
  }
});
const local = path => readFileSync('public/' + path);
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null}});
globalThis.location={search:''};
globalThis.fetch = async path => {
  if(path.startsWith('/seoul-open-fac/'))return {ok:true,json:()=>JSON.parse(local(path.slice(1)).toString())};
  assert.match(path,/^\/seoul-(bld(-dong)?|ground)\/([-_0-9]+\.bin|index\.json)/);
  const blob = local(path.slice(1).split('?')[0]);
  return {ok:true, arrayBuffer:()=>blob.buffer.slice(blob.byteOffset,blob.byteOffset + blob.byteLength),
    json:()=>JSON.parse(blob.toString())};
};

// Compile the two pure blocker routines with their original loader; leave the rest of the browser scene untouched.

const {skylineTile,rapidChunk,rapidInfoOf}=await import('../../../src/character/world/seoul/rapidBuildings.ts');

const moduleAt=stem=>import('../../../src/character/world/seoul/'+stem+'.ts');
const {applyGaepo}=await moduleAt('resolvedEstatesGaepo');
const {refitResidentialUses}=await moduleAt('resolvedEstatesRefit');
const {FrontageIndex}=await moduleAt('buildingFaces');
const {rapidFacade}=await moduleAt('rapidBuildings');
const {facadeOf,dongNumber}=await moduleAt('facade');
const {extrude}=await moduleAt('rapidExtrusion');
const {SeoulGround}=await moduleAt('ground');
const read=p=>JSON.parse(readFileSync('refs/residence/reconcile-'+p+'.json','utf8'));
const gp=read('gaepo'),extra=read('extras'),w=extra.welfare;
const validation={gaepo:0,refit:0,welfare:0,hidden:0,held:0,offsets:0,digest:0,tiles:0,chunks:0,seen:0,roofError:0,maxBaseGap:-Infinity,rows:[]};
const shapes=new Map(),affected=new Set(),tileKeys=new Set(),forbidden=new Set();
const keyOf=pts=>Array.from(pts,x=>Math.round(x*20)).join(',');
const ring=(t,j)=>Array.from(t.verts.subarray(2*t.vertStart[t.ringStart[j]],2*t.vertStart[t.ringStart[j]+1]),(v,i)=>(i%2?t.oz:t.ox)+v*.05);
const chunk=(x,z)=>[Math.floor(x/200),Math.floor(z/200)].join(',');
function raw(t){
  const bytes=local('seoul-bld/'+t.key+'.bin'),buf=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
  const [ox,oz,n,nr,nv]=new Int32Array(buf,8,5);
  const ringStart=new Uint32Array(buf,32,n+1),vertStart=new Uint32Array(buf,36+4*n,nr+1);
  const verts=new Int16Array(buf,40+4*(n+nr),2*nv),b=40+4*(n+nr+nv),pad=(n*2+3)&~3;
  const [h,minH,flags,year]=[0,1,2,3].map(i=>new Uint16Array(buf,b+i*pad,n));
  const small=new Uint8Array(buf,b+4*pad,n*8),name=new Int32Array(buf,b+4*pad+n*8,n);
  return {key:t.key,n,ox,oz,h,minH,flags,year,small,ringStart,vertStart,verts,cx:t.cx.slice(),cz:t.cz.slice(),name,names:[...t.names]};
}
for(const [source,rows] of [['gaepo',gp.updated],['refit',extra.updated],['welfare',[w]]]){
  for (const row of rows){
    const {key,index:i,height,floors}=row,t=await skylineTile(key);
    assert(t);
    tileKeys.add(key);
    const o=raw(t);
    const pts=ring(t,i);
    assert.equal(keyOf(pts),keyOf(source==='refit'?ring(o,i):row.pts));
    assert.equal(t.flags[i]&8,8);
    assert.equal(t.small[i*8],source==='welfare'?13:1);
    assert(Math.abs(height-t.h[i]/10)<.000001,[source,key,i,height,t.h[i]].join('/'));
    assert.equal(floors,t.small[i*8+2]);
    assert.equal(t.year[i],+row.date.slice(0,4));
    assert.equal(t.titles.get(i).dong,row.dong||0);
    assert.equal(t.names[t.name[i]],row.name||row.site);
    assert(Number.isFinite(t.cx[i]));
    if(source==='welfare'){
      assert.equal(keyOf(ring(o,i)),keyOf(w.oldPts));
      for(let j=0;j<o.n;j++)if(j!==i){assert.equal(keyOf(ring(o,j)),keyOf(ring(t,j)));validation.offsets++;}
      assert.equal(t.vertStart.at(-1)*2,t.verts.length);
      forbidden.add(keyOf(w.oldPts));
      const changed=structuredClone(t);
      assert(changed.titles.delete(i));
      changed.small[i*8]=3;changed.small[i*8+2]=3;changed.h[i]=100;changed.year[i]=1967;changed.flags[i]=275;
      refitResidentialUses(changed,w.digest);
      assert.equal(changed.year[i],1967);
    }
    const batch=chunk(t.cx[i],t.cz[i]);
    affected.add(batch);
    assert(!shapes.has(keyOf(pts)));
    shapes.set(keyOf(pts),{source,row,batch});
    validation[source]++;
    const original=structuredClone(t);
    applyGaepo(t,gp.digest);
    refitResidentialUses(t,source==='welfare'?w.digest:JSON.parse(local('seoul-bld/index.json').toString()).tiles[t.key][2]);
    assert.deepEqual(t,original);
  }
}
for(const key of tileKeys){
  const q={key};
  applyGaepo(q,'bad');refitResidentialUses(q,'bad');
  assert.deepEqual(q,{key});validation.digest++;
}
const gt=await skylineTile(gp.key);
for(const r of gp.removed){
  assert.equal(gt.cx[r.index],Infinity);
  forbidden.add(keyOf(r.pts));validation.hidden++;
}
for(const r of gp.held){
  const i=r.index;assert(Number.isFinite(gt.cx[i]));assert.equal(gt.h[i],Math.round(r.oldHeight*10));assert.equal(gt.small[i*8],r.oldKind);validation.held++;
}
const faulty=raw(gt);
for(const r of gp.removed)faulty.cx[r.index]=r.location[0];
faulty.h[gp.updated.at(-1).index]+=1;
const copy=structuredClone(faulty);
applyGaepo(faulty,gp.digest);
assert.deepEqual(faulty,copy);
for(const k of [gp.key,w.key]){
  const [x,z]=k.split('_').map(Number);
  for(let i=0;i<5;i++)for(let j=0;j<5;j++)affected.add([x*5+i,z*5+j].join(','));
}
const seen=new Set();
for(const k of affected){
  const [i,j]=k.split(',').map(Number);
  const rows=await rapidChunk(i,j);
  const ground=new SeoulGround();
  let loaded=false;
  const H=(x,z)=>ground.sample(x,z);
  for(const [pts,h,min,kind,name,colour,levels] of rows){
    const id=keyOf(pts);
    assert(!forbidden.has(id));
    const target=shapes.get(id);
    if(!target)continue;
    assert(!seen.has(id));seen.add(id);
    const {source,row,batch}=target;
    assert.equal(k,batch);assert.equal(levels,row.floors);
    assert.equal(min,0);assert.equal(kind,source==='welfare'?'social':'apartments');
    const info=rapidInfoOf(pts);
    assert.equal(info.dong,row.dong||0);
    assert(Math.abs(h-row.height)<.000001);
    if(!loaded){await ground.ensure(i*200-100,j*200-100,i*200+300,j*200+300);loaded=true;}
    const z0=[],z1=[];let area=0;
    for(let m=0;m<pts.length;m+=2){
      const n=(m+2)%pts.length;
      const u=pts[n]-pts[m],v=pts[n+1]-pts[m+1],L=Math.hypot(u,v);
      area+=pts[m]*pts[n+1]-pts[n]*pts[m+1];
      for(const [a,count]of [[z0,1+Math.floor(L/10)],[z1,1+Math.ceil(2*L)]]){
        for(let p=0;p<count;p++)a.push(H(pts[m]+u*p/count,pts[m+1]+v*p/count));
      }
    }
    const low=Math.min(...z0)-.2,top=z0.reduce((a,b)=>a+b)/z0.length+h;
    const gap=low-Math.min(...z1);
    const front=new FrontageIndex([],pts[0],pts[1],200),plan=front.plan(pts,[],false);
    const fc=rapidFacade(facadeOf(kind,h,min,levels,colour,()=>.42),info);
    const geo=extrude(pts,low,top,fc.tint,()=>.42,fc.fac,min,dongNumber(name),-1,plan,0,H);
    assert(geo);
    const pos=geo.roof.attributes.position,idx=geo.roof.index.array;
    let roof=0;
    for(let k=0;k<idx.length;k+=3){
      const [a,b,c]=idx.subarray(k,k+3);
      roof+=(pos.getZ(b)-pos.getZ(a))*(pos.getX(c)-pos.getX(a))-(pos.getX(b)-pos.getX(a))*(pos.getZ(c)-pos.getZ(a));
    }
    const error=Math.abs(roof/Math.abs(area)-1);
    assert(error<.001);
    for(const mesh of Object.values(geo)){
      for(const attr of Object.values(mesh.attributes))assert(attr.array.every(Number.isFinite));
      mesh.dispose();
    }
    validation.rows.push({source,key:row.key,index:row.index,name,kind,levels,h,dong:info.dong,owner:k,min:low,max:top,error,gap});
    validation.roofError=Math.max(validation.roofError,error);
    validation.maxBaseGap=Math.max(validation.maxBaseGap,gap);
  }
}
validation.seen=seen.size;validation.tiles=tileKeys.size;validation.chunks=affected.size;
assert.equal(validation.seen,shapes.size);
console.log(JSON.stringify({...validation,rows:undefined}));
console.log(validation.rows.filter(q=>q.gap>0));
assert(validation.maxBaseGap<=0);
writeFileSync('refs/residence/reconcile-refit-check.json',JSON.stringify(validation));
