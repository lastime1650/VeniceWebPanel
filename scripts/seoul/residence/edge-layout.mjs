// Exercise actual court geometry, indices and DEM. Rasterization and shading
// are checked separately in Edge. This worker does not access any remote URL.
import './runtime.mjs';
import * as THREE from 'three';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir='../../../src/character/world/seoul/';
globalThis.fetch=async url=>{
  const p=path.resolve('public',String(url).split('?')[0].replace(/^\//,''));
  assert(p.startsWith(path.resolve('public')+path.sep));
  return fs.existsSync(p)?new Response(fs.readFileSync(p)):new Response(null,{status:404});
};
const {treesIn}=await import(dir+'streetTrees.ts');
const {openFacBlockersIn}=await import(dir+'hdFacilities.ts');
const {views}=await import('./views.mjs');
const axes={13:[-20.62,-57.82],14:[87.05,-32.7],23:[.91,.41],95:[.993,.121],96:[-.991,-.127],97:[89.81,-3.12],98:[11.64,-70.4]};
const plans={};
for(const [n,[a,b]]of Object.entries(axes)){
  const [,x,z]=views.find(([name])=>name==='p'+n.padStart(3,'0'));
  const H=Math.hypot(a,b),c=a/H,s=b/H;
  const pt=(u,v)=>[((u-x)*c+(v-z)*s),((v-z)*c-(u-x)*s)].map(m=>Math.round(m*100)/100);
  const box=[x-118,z-118,x+118,z+118];
  const trees=await treesIn(...box),stops=await openFacBlockersIn(...box);
  const exact=trees.map(t=>[...pt(t.x,t.z),t.sp]).filter(([u,d])=>Math.abs(u)<90&&d<10&&d> -44).sort((a,b)=>a[0]-b[0]);
  const facilities=stops.map(t=>[...pt(t.x,t.z),t.kind,t.uMin,t.uMax,t.vMin,t.vMax,
    t.ax*c+t.az*s,t.az*c-t.ax*s]).filter(([u,d])=>Math.abs(u)<90&&Math.abs(d)<44);
  plans[n]={frame:[x,z,c,s],trees:exact,facilities};
  console.log(n,exact.length,facilities.length);
}
fs.writeFileSync('refs/residence/edge-layout.json',JSON.stringify(plans,null,2)+'\n');
