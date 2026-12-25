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
  assert.match(path,/^\/seoul-(bld(-dong)?|ground)\/([-_0-9]+\.bin|index\.json)/);
  const blob = local(path.slice(1).split('?')[0]);
  return {ok:true, arrayBuffer:()=>blob.buffer.slice(blob.byteOffset,blob.byteOffset + blob.byteLength),
    json:()=>JSON.parse(blob.toString())};
};

const {rapidChunk, rapidInfoOf, rapidFacade, skylineTile} = await import('../../../src/character/world/seoul/rapidBuildings.ts');
const {FrontageIndex} = await import('../../../src/character/world/seoul/buildingFaces.ts');
const {facadeOf, FACADE, dongNumber} = await import('../../../src/character/world/seoul/facade.ts');
const {extrude} = await import('../../../src/character/world/seoul/rapidExtrusion.ts');
const {BuildingKit} = await import('../../../src/character/world/seoul/buildingKit.ts');
const {refreshNaruteo}=await import('../../../src/character/world/seoul/naruteoBuildingFix.ts');


const {SeoulGround}=await import('../../../src/character/world/seoul/ground.ts');
const data = f => JSON.parse(readFileSync('refs/street-review/bld-'+f+'.json','utf8'));
const fixes=data('corrections'), tae=data('taebong');
const estates=data('estates');
for(const rec of fixes.buildings)rec.site='메이플자이';
fixes.buildings.push(...estates.buildings);
fixes.removed.push(...estates.removed,...data('retired').removed);
const names=await skylineTile('-10_-1');
assert(names.manualWall===315 && names.h[315]===227 && names.small[315*8]===8 && names.name[315]===-1);
const summary = {stale:0,unique:0,maxRoofError:0,worstGap:-Infinity,trimInstances:0,labels:[],buildings:[]};
const ground = new SeoulGround();
function H(x,z) {const h=ground.sample(x,z);assert(Number.isFinite(h));return h;}
const area = f => {
  let total=0;
  for(let i=0,j=f.length-2;i<f.length;j=i,i+=2) total += (f[i]*f[j+1]-f[i+1]*f[j]);
  return Math.abs(total)*.5;
};
const chunks=new Set(), seen=new Set(), auditedTiles=new Set(), excluded=new Set();
const shape=pts=>Array.from(pts,x=>Math.round(x*20)).join(',');
const hidden=fixes.removed.concat(tae.removed);
assert.equal(hidden.length,new Set(hidden.map(r=>r.key+'#'+r.index)).size);
for (const {key,index,pts} of hidden) {
  const t=await skylineTile(key);
  assert.equal(t.cx[index],Infinity);
  auditedTiles.add(key);
  excluded.add(shape(pts));
  summary.stale++;
}
for (const {key,index,dong,height} of fixes.buildings) {
  const t=await skylineTile(key);
  auditedTiles.add(key);
  assert(t.titles.get(index).dong===dong);
  assert(Math.abs(t.h[index]-height*10)<1e-6);
  chunks.add([Math.floor(t.cx[index]/200),Math.floor(t.cz[index]/200)].join(','));
}
// Exercise all 25 owner chunks for each modified SBLD tile, including hidden-only chunks.
const tileCount=auditedTiles.size;
let church=false,visible=0;
for(const key of auditedTiles){
  const dummy={key};
  assert.deepEqual(refreshNaruteo(dummy,'stale'),{key});
  const [tx,tz]=key.split('_').map(Number);
  for(let u=0;u<5;u++)for(let v=0;v<5;v++) {
    const rows=await rapidChunk(5*tx+u,5*tz+v);
    assert(rows);
    for(const [pts,h,min,kind,name,colour,levels] of rows){
      const info=rapidInfoOf(pts);
      assert(!excluded.has(shape(pts)));
      if(info.title)visible++;
      if(info.manualWall){
        assert(!church && kind==='church' && name===null && levels===null && h===22.7);
        const fc=rapidFacade(facadeOf(kind,h,min,levels,colour,()=>.5),info);
        assert.equal(fc.fac[0],FACADE.CHURCH);
        const geo=extrude(pts,0,h,fc.tint,()=>.5,fc.fac,min,0,1);
        assert(geo.walls.attributes.aTxt.array.every((v,n)=>n%4!==0||v===-21));
        geo.walls.dispose(); geo.roof.dispose();
        church=true;
      }
    }
  }
}
assert(church && visible===fixes.buildings.length);
summary.audit={tiles:tileCount,chunks:tileCount*25,ownerChunks:chunks.size,visible,church,digestChecks:tileCount};
for(const chunk of chunks) {
  const [i,j] = chunk.split(',').map(Number);
  await ground.ensure(i*200-100,j*200-100,i*200+300,j*200+300);
  const rows=await rapidChunk(i,j);
  for(const [pts,h,min,kind,name,colour,levels] of rows) {
    const info=rapidInfoOf(pts);
    if(!info.title)continue;
    const id=info.title.dong, site=info.title.site, uid=site+' '+id, rec=fixes.buildings.find(b=>b.site===site&&b.dong===id);
    assert(rec&&!seen.has(uid));
    seen.add(uid);
    assert.equal(pts.length,rec.pts.length);
    assert(pts.every((x,k)=>Math.abs(x-rec.pts[k])<.0001));
    assert.equal(levels,rec.floors);
    assert(Math.abs(rec.height-h)<.0001);
    const Hs=[],profile=[];
    for(let a=0; a<pts.length;a+=2){
      const b=(a+2)%pts.length;
      const dx=pts[b]-pts[a],dz=pts[b+1]-pts[a+1],len=Math.hypot(dx,dz);
      for (const [out,N] of [[Hs,1+Math.floor(len/10)],[profile,1+Math.ceil(len*2)]])
        for(let k=0;k<N;k++)out.push(H(pts[a]+dx*k/N,pts[a+1]+dz*k/N));
    }
    const low=Math.min(...Hs)-.2, mean=Hs.reduce((a,v)=>a+v)/Hs.length, gap=low-Math.min(...profile);
    const rng=()=>.42;
    const fc=rapidFacade(facadeOf(kind,h,min,levels,colour,rng),info);
    const index=new FrontageIndex([],pts[0],pts[1],200);
    const plan=index.plan(pts,[],false);
    const geo=extrude(pts,low,mean+h,fc.tint,rng,fc.fac,min,dongNumber(name),-1,plan,mean-low);
    assert(geo);
    for(const mesh of Object.values(geo)) for(const attr of Object.values(mesh.attributes))assert(attr.array.every(Number.isFinite));
    const pos=geo.roof.attributes.position;
    const idx=geo.roof.index.array;
    let roof=0;
    for(let i=0;i<idx.length;i+=3) {
      const [a,b,c]=idx.subarray(i,i+3);
      const y=(pos.getZ(b)-pos.getZ(a))*(pos.getX(c)-pos.getX(a))-(pos.getX(b)-pos.getX(a))*(pos.getZ(c)-pos.getZ(a));
      assert(y>=-.003);
      roof+=.5*y;
    }
    const diff=Math.abs(roof-area(pts))/area(pts);
    assert(diff<.001);
    const nums=geo.walls.attributes.aNum.array.filter(t=>t>0);
    assert(nums.length===0||nums.length===6);
    if(nums.length){
      summary.labels.push(id);
      assert(nums.every(n=>n===id));
    }
    const kit=new BuildingKit(index,()=>false,H,[]);
    kit.add({pts,plan,fc,base:mean,top:mean+h,flat:true,levels,year:info.year});
    const batch=kit.build();
    if(batch){
      batch.update(new THREE.Vector3(pts[0],mean+2,pts[1]));
      summary.trimInstances+=batch.mesh.count;
      assert(batch.mesh.instanceMatrix.array.every(Number.isFinite));
      batch.dispose();
    }
    geo.walls.dispose();
    geo.roof.dispose();
    summary.buildings.push({id,site,chunk,low,mean,gap,levels,h,maxGround:Math.max(...profile),floor:fc.fac[1]});
    summary.maxRoofError=Math.max(summary.maxRoofError,diff);
    summary.worstGap=Math.max(summary.worstGap,gap);
    if(gap>0)console.log('ground',uid,gap);
  }
}
summary.unique=seen.size;
assert.equal(seen.size,fixes.buildings.length);
assert.deepEqual(summary.labels.sort(),[114,201]);
assert(summary.worstGap<=0);
console.log(JSON.stringify({...summary,buildings:undefined}));
writeFileSync('refs/street-review/bld-geometry.json',JSON.stringify(summary,null,2)+'\n');
