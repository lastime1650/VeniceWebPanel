/** Numeric checks, no scene rendering or browser. Node 26 loads the TS implementation. */
import {registerHooks} from 'node:module';
import {readFileSync,existsSync,writeFileSync,renameSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import * as THREE from 'three';
globalThis.THREE=THREE;
registerHooks({resolve(specifier,ctx,next){
  if(specifier==='../../render/realism')return {shortCircuit:true,url:'data:text/javascript,export function pbrMaterial(){return new globalThis.THREE.MeshStandardMaterial()}'}; 
  if(specifier==='../../render/photoreal/tiers')return {shortCircuit:true,url:'data:text/javascript,export const defaultTier=()=>0,initialQuality=()=>({treeVariants:true})'};
  if(ctx.parentURL?.endsWith('.ts')&&specifier.startsWith('.')&&!specifier.endsWith('.ts'))return next(specifier+'.ts',ctx);
  return next(specifier,ctx);
}});
const json=p=>JSON.parse(readFileSync(p));
globalThis.fetch=async url=>new Response(readFileSync('public'+String(url).split('?')[0]));
THREE.TextureLoader.prototype.load=url=>{assert.ok(existsSync('public'+url),url);return new THREE.Texture()};
const {decodeEstateGarden,estateGardenIn,estateGardenStatus,applyEstateSurface,estateGardenField,updateEstateGarden}=
  await import('../../../src/character/world/seoul/estateGarden.ts');
const result={note:'No renderer. PBR factory and texture loading are stubbed. Real geometry, input coordinates, DEM and production chunk decoder.',
  sites:[],meshes:{},stream:null};
function save(p,obj){
  const tmp=p+'.tmp-'+process.pid;
  writeFileSync(tmp,JSON.stringify(obj,null,1));
  renameSync(tmp,p);
}
function terrain(name){
  const raw=gunzipSync(readFileSync('public/seoul-ground/'+name+'.bin'));
  const n=raw.readUInt16LE(6),ox=raw.readInt32LE(12),oz=raw.readInt32LE(16),step=raw.readFloatLE(8);
  const h=[],q=raw.readFloatLE(24),base=raw.readFloatLE(20);
  let start=0;
  for(let j=0;j<n;j++){
    start+=raw.readInt16LE(32+2*j*n);
    let v=start;h.push(base+v*q);
    for(let i=1;i<n;i++){v+=raw.readInt16LE(32+2*(j*n+i));h.push(base+v*q);}
  }
  return (x,z)=>{
    const xi=(x-ox)/step,zi=(z-oz)/step,i=Math.floor(xi),j=Math.floor(zi),k=i+j*n;
    const u=xi-i,v=zi-j;
    return u+v<=1?h[k]+(h[k+1]-h[k])*u+(h[k+n]-h[k])*v:h[k+n+1]+(h[k+n]-h[k+n+1])*(1-u)+(h[k+1]-h[k+n+1])*(1-v);
  };
}
const landmarks=process.argv.includes('--landmarks');
const geometry={};
const clearance={};
for(const [name,ci,cj,x,z] of [['-10_-1',-46,-5,-9053,-946.3],['2_-3',12,-13,2602.3,-2497.3]]){
  const H=terrain(name);
  const root=new THREE.Group();
  const garden=landmarks?{x0:ci*200,z0:cj*200,edits:[],plants:[],walks:[],terminals:[]}:await estateGardenIn(ci,cj);
  assert.ok(garden);
  const group=estateGardenField(root,garden,H,()=>false);
  updateEstateGarden(root,new THREE.Vector3(x,H(x,z)+1.7,z));
  await new Promise(r=>setImmediate(r));
  let tris=0,drawables=0;
  root.updateMatrixWorld(true);
  const vertex=new THREE.Vector3(),transform=new THREE.Matrix4();
  root.traverse(o=>{
    if(!o.isMesh||!o.visible)return;
    drawables++;
    const p=o.geometry.attributes.position;
    const n=o.isInstancedMesh?o.count:1;
    const f=(o.geometry.index?.count??p.count)*n/3;
    tris+=f;
    if(!o.name.match(/^estate-(20|8)-/))return;
    let min=1e3,max=-1e3;
    const xy=[];
    for(let j=0;j<n;j++){
      if(o.isInstancedMesh)o.getMatrixAt(j,transform);else transform.identity();
      for(let k=0;k<p.count;k++){
        vertex.fromBufferAttribute(p,k).applyMatrix4(transform);
        const y=vertex.y-H(vertex.x,vertex.z);
        assert.ok(Number.isFinite(y));
        max=Math.max(max,y);min=Math.min(min,y);
        xy.push([+vertex.x.toFixed(3),+vertex.z.toFixed(3)]);
        if(o.name.startsWith('estate-20-'))(clearance[o.name]??=[]).push(+y.toFixed(4));
      }
    }
    geometry[o.name]=xy;
    result.meshes[o.name]={tris:f,minY:+min.toFixed(3),maxY:+max.toFixed(3)};
  });
  assert.ok(root.getObjectByName(name==='2_-3'?'estate-8-retaining-stone':'estate-20-parking-canopy'));
  const near=root.getObjectByName('estate-shrub-leaves');
  assert.ok(near?.visible&&near.count>0);
  assert.ok(near.geometry.userData.shared);
  updateEstateGarden(root,new THREE.Vector3(x+560,400,z+240));
  assert.equal(near.visible,false);
  updateEstateGarden(root,new THREE.Vector3(x,H(x,z)+1.7,z));
  assert.ok(near.visible);
  result.sites.push({name,ci,cj,drawables,tris,near:near.count,planted:group,...root.userData.estateGarden});
}
save('refs/residence/garden-footprints.json',geometry);
save('refs/residence/garden-height.json',clearance);
if(process.argv.includes('--sites')){
  assert.ok(!landmarks);
  const path='refs/residence/garden-runtime.json';
  const previous=JSON.parse(readFileSync(path,'utf8'));
  assert.equal(previous.key,JSON.parse(readFileSync('public/seoul-estate-garden/index.json','utf8')).key);
  previous.sites=result.sites;
  previous.meshes=result.meshes;
  save(path,previous);
  console.log('Landmark sites refreshed',result.sites.map(x=>x.name));
  process.exit(0);
}
if(landmarks){
  save('refs/residence/garden-landmarks.json',result);
  console.log(result.sites,result.meshes);
  process.exit(0);
}
const {CityBlocks}=await import('../../../src/character/world/seoul/cityBlocks.ts');
const {gardenAnnexBlocked,gardenApproachBlocked,gardenHardscapeIn}=await import('../../../src/character/world/seoul/estateGardenAnnex.ts');
const {gardenBridgeWalk}=await import('../../../src/character/world/seoul/estateGardenBridgeWalk.ts');
const {courtBlock}=await import('../../../src/character/world/seoul/estateCourtPlan.ts');
const {loadTree}=await import('../../../src/character/world/seoul/treeModels.ts');
// The dedicated pine tint must never leak into street trees or forest crowns.
const pine=(await loadTree('pine',0)).parts.find(part=>part.leaves).mat;
const pineState=[pine.alphaTest,...pine.color.toArray()];
const field=new THREE.Group();
estateGardenField(field,{x0:0,z0:0,edits:[],walks:[],terminals:[],
  plants:[{x:5,z:5,h:6,d:3.5,form:1,source:4}]},()=>0,()=>false);
await new Promise(r=>setImmediate(r));
const pinePart=field.getObjectByName('tree0:leaves');
assert.ok(pinePart?.material);
assert.notEqual(pinePart.material,pine);
assert.equal(pinePart.material.alphaTest,.27);
assert.deepEqual([pine.alphaTest,...pine.color.toArray()],pineState);
result.pine={baseAlpha:pineState[0],estateAlpha:pinePart.material.alphaTest,sharedMaterialUntouched:true};
const blocks=new CityBlocks();
const base='public/seoul-estate-garden/';
const manifest=json(base+'index.json');
const summary=json('refs/residence/garden-validation.json');
assert.equal(manifest.key,summary.key);
const edges=new Map(),walks=new Map();
const q={chunks:0,nonempty:0,trees:0,shrubs:0,edits:0,walkTriangles:0,origins:[0,0,0,0,0],maxPlants:0,
  sharedVertices:0,deltaMismatches:0,renderedMismatches:0,walkCuts:0,walkTerminals:0,unpairedWalkEdges:0,
  annexRejected:[],annexVertices:0,deckVertices:0,streetRejected:[],streetVertices:0,courtRejected:{},renderedPathDelta:0};
for(const file of manifest.tiles){
  const [i,j]=file.split('_').map(Number);
  const group=await Promise.all(Array.from({length:25},(_,n)=>estateGardenIn(5*i+n%5,5*j+Math.floor(n/5))));
  for(const c of group){
    q.chunks++;
    if(!c)continue;
    q.nonempty++;
    const surface=await blocks.vertices(c.x0,c.z0);
    assert.ok(surface);
    applyEstateSurface(surface,c);
    q.maxPlants=Math.max(q.maxPlants,c.plants.length);
    const words=new Int32Array(surface.buffer);
    const hard=gardenHardscapeIn(c.x0,c.z0);
    if(c.x0===2200&&c.z0===-2400){
      const after=gardenBridgeWalk(c.x0,c.z0,c.walks);
      save('refs/residence/garden-bridge-path.json',{before:c.walks,after});
      q.renderedPathDelta+=(after.length-c.walks.length)/6;
    }
    for(let k=0;k<c.edits.length;k+=2){
      const id=c.edits[k],value=c.edits[k+1];
      const u=id%81,v=Math.floor(id/81);
      assert.ok(u>=0&&v>=0&&u<81&&v<81);
      if(u%80===0||v%80===0){
        const x=c.x0/2.5+u,z=c.z0/2.5+v,key=x+','+z;
        const last=edges.get(key);
        if(last){
          last.n++;
          if(last.value!==value)q.deltaMismatches++;
          if(last.final!==words[id])q.renderedMismatches++;
        }else edges.set(key,{n:1,need:x%80===0&&z%80===0?4:2,value,final:words[id]});
      }
      q.edits++;
      if(!hard)continue;
      const x=c.x0+u*2.5,z=c.z0+v*2.5;
      const solid=gardenAnnexBlocked(x,z,.36,0),street=gardenApproachBlocked(x,z,.36);
      if(solid||street){
        assert.equal(surface[id*4]+surface[id*4+1],0);
        assert.ok(surface[id*4+2]>=96);
        if(solid&&x>1940&&x<2310)q.deckVertices++;
        else if(solid)q.annexVertices++;
        if(street)q.streetVertices++;
      }
    }
    for(const p of c.plants){
      if(gardenAnnexBlocked(p.x,p.z,p.d*.5+.14,p.h))q.annexRejected.push([p.x,p.z]);
      if(gardenApproachBlocked(p.x,p.z,p.d*.5+.14))q.streetRejected.push([p.x,p.z]);
      const solid=courtBlock(p.x,p.z,p.d*.5,true);
      if(solid)(q.courtRejected[solid.name]??=[]).push([p.x,p.z]);
      assert.ok(p.x>=c.x0&&p.x<c.x0+200);
      assert.ok(p.z>=c.z0&&p.z<c.z0+200);
      if(p.form<5)q.trees++;else q.shrubs++;
      q.origins[p.source]++;
    }
    for(let k=0;k<c.terminals.length;k+=4){
      const [x,z,u,v]=c.terminals.slice(k,k+4);
      assert.ok(x>=c.x0&&x<=c.x0+200&&z>=c.z0&&z<=c.z0+200);
      assert.ok(u>=c.x0&&u<=c.x0+200&&v>=c.z0&&v<=c.z0+200);
      const key=[x+','+z,u+','+v].sort().join('/');
      if(walks.has(key))walks.delete(key);else walks.set(key,file);
      q.walkTerminals++;
    }
    for(let k=0;k<c.walks.length;k+=6){
      q.walkTriangles++;
      for(let t=0;t<3;t++){
        const p=k+2*t,r=k+(2*t+2)%6;
        const x=c.walks[p],z=c.walks[p+1],X=c.walks[r],Z=c.walks[r+1];
        assert.ok(x>=c.x0&&x<=c.x0+200&&z>=c.z0&&z<=c.z0+200);
        if((x===X&&x%200===0)||(z===Z&&z%200===0)){
          q.walkCuts++;
          const key=[x+','+z,X+','+Z].sort().join('/');
          if(walks.has(key))walks.delete(key);else walks.set(key,file);
        }
      }
    }
  }
}
for(const [k,v] of edges){
  assert.equal(v.n,v.need,k);
  q.sharedVertices++;
}
q.unpairedWalkEdges=walks.size;
q.residualPathLocations=Object.fromEntries(Array.from(walks).slice(0,12));
assert.equal(q.unpairedWalkEdges,0);
assert.equal(q.walkTerminals,summary.processed.walkTerminals);
assert.equal(q.deltaMismatches,0);
assert.equal(q.renderedMismatches,0);
const correction=json('refs/residence/garden-ipark.json');
assert.equal(correction.base,summary.key);
assert.equal(q.trees,summary.processed.trees+correction.trees);
assert.equal(q.shrubs,summary.processed.shrubs+correction.shrubs);
assert.equal(q.walkTriangles,summary.processed.walkTriangles+correction.triangles);
assert.deepEqual(q.origins,summary.origins.map((n,i)=>n+correction.sources[i]));
result.supplement=correction.key;
assert.equal(estateGardenStatus().errors,0);
assert.ok(estateGardenStatus().cached<=12);
assert.equal(blocks.status().failures,0);
const sample=gunzipSync(readFileSync(base+manifest.key+'/'+manifest.tiles[0]+'.bin'));
const exact=sample.buffer.slice(sample.byteOffset,sample.byteOffset+sample.byteLength);
assert.throws(()=>decodeEstateGarden(exact,-1000,-1000),/SCG1 header/);
assert.throws(()=>decodeEstateGarden(exact.slice(0,-1),...manifest.tiles[0].split('_').map(Number)),/SCG1 length/);
q.load=estateGardenStatus();
q.base=blocks.status();
blocks.dispose();
result.stream=q;
result.key=manifest.key;
save('refs/residence/garden-runtime.json',result);
console.log(result.stream);
