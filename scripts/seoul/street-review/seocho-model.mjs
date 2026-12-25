// Inspect geometry only. Use the source 5 m DEM and the production mesh generator without opening a WebGL context.
import {registerHooks} from 'node:module';
import {readFileSync,existsSync,writeFileSync,renameSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import * as THREE from 'three';
globalThis.THREE=THREE;
registerHooks({resolve(specifier,ctx,next){
  if(specifier==='./roads')return {shortCircuit:true,url:'data:text/javascript,export function streetPaint(){return new globalThis.THREE.MeshStandardMaterial()}'};
  if(specifier==='../../render/realism')return {shortCircuit:true,url:'data:text/javascript,export function pbrMaterial(){return new globalThis.THREE.MeshStandardMaterial()}'};
  if(specifier==='../../render/photoreal/tiers')return {shortCircuit:true,url:'data:text/javascript,export const defaultTier=()=>0,initialQuality=()=>({treeVariants:true})'};
  if (ctx.parentURL?.endsWith('.ts') && specifier.startsWith('.') && !specifier.endsWith('.ts')) return next(specifier+'.ts',ctx);
  return next(specifier,ctx);
}});
globalThis.fetch=async url=>new Response(readFileSync('public'+url));
THREE.TextureLoader.prototype.load=url=>{assert.ok(existsSync('public'+url),url);return new THREE.Texture();};
const {addSeochoEntry,seochoEntryOpening}=await import('../../../src/character/world/seoul/seochoEntry.ts');
const raw=gunzipSync(readFileSync('public/seoul-ground/-11_1.bin'));
const n=raw.readUInt16LE(6),ox=raw.readInt32LE(12),oz=raw.readInt32LE(16),step=raw.readFloatLE(8);
const h=[],q=raw.readFloatLE(24),base=raw.readFloatLE(20);
let start=0;
for(let j=0;j<n;j++){
  start+=raw.readInt16LE(32+2*j*n);
  let v=start;h.push(base+v*q);
  for(let i=1;i<n;i++){v+=raw.readInt16LE(32+2*(j*n+i));h.push(base+v*q);}
}
function H(x,z){
  const xi=(x-ox)/step,zi=(z-oz)/step,i=Math.floor(xi),j=Math.floor(zi),k=i+j*n;
  const u=xi-i,v=zi-j;
  return u+v<=1?h[k]+(h[k+1]-h[k])*u+(h[k+n]-h[k])*v:h[k+n+1]+(h[k+n]-h[k+n+1])*(1-u)+(h[k+1]-h[k+n+1])*(1-v);
}
const root=new THREE.Group();
for(const x of [-11200,-11000,-10800])for(const z of [1000,1200,1400])addSeochoEntry(root,x,z,200,H);
await new Promise(r=>setImmediate(r));
assert.equal(root.children.length,4);
const site=root.getObjectByName('seocho-entry');
root.updateMatrixWorld(true);
const result={trees:0,triangles:0,geometry:[],note:'No WebGL. PBR and texture load mocked. Ground and source geometry are real.'};
root.traverse(o=>{if(o.name==='treeImpostor')result.trees+=o.count;});
assert.equal(result.trees,3);
const v=new THREE.Vector3();
site.traverse(o=>{
  if(!o.isMesh)return;
  const p=o.geometry.attributes.position;
  const tris=(o.geometry.index?.count??p.count)/3;
  result.triangles+=tris;
  let min=1e6,max=-1e6;
  for(let k=0;k<p.count;k++){
    v.fromBufferAttribute(p,k).applyMatrix4(o.matrixWorld);
    assert.ok(Number.isFinite(v.x+v.y+v.z),o.name+' '+k+' '+p.getX(k)+','+p.getY(k)+','+p.getZ(k));
    const height=v.y-H(v.x,v.z);
    min=Math.min(min,height);max=Math.max(max,height);
  }
  result.geometry.push({name:o.name||'lid',tris,min:min.toFixed(3),max:max.toFixed(3)});
});
const pt=new THREE.Vector3(3.06,0,-2.8).applyMatrix4(site.matrixWorld);
assert.ok(seochoEntryOpening(pt.x,pt.z));
assert.ok(!seochoEntryOpening(site.position.x,site.position.z));
const dest='refs/street-review/seocho-entry/model.json';
writeFileSync(dest+'.tmp',JSON.stringify(result,null,2));
renameSync(dest+'.tmp',dest);
console.log(result);
