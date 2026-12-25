// Rebuild each registered approach with the actual road selection, signed-distance field and sign meshes.
import { chromium } from 'playwright-core';
import { build } from 'esbuild';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { guardBrowser } from '../../render/lab-load.mjs';
import fs from 'node:fs';
const root='./src/character/world/seoul/',base='refs/district-detail/',stage=process.argv[2]||'check',old=stage==='before';
if(!/^(before|check|final)$/.test(stage))throw Error(stage);
const out=base+'signs-'+stage+'.json';
if(old&&fs.existsSync(out))throw Error('Baseline protected');
const code=await build({stdin:{contents:`
import {buildGuideSigns} from '${root}furniture';
import {loadGuideSigns,guideSignsIn} from '${root}guideSigns';
import {loadReplicas,fixRoadWidths,replicasIn} from '${root}replica';
import {hdStreetField,hdFilterRoads,mergeHdField} from '${root}hdRoads';
import {streetField,sampleField} from '${root}streetField';
import {loadRoutes,routesReady} from '${root}routes';
import {metroGround} from '${root}estateCourtPlan';
window.kit={buildGuideSigns,loadGuideSigns,guideSignsIn,loadReplicas,fixRoadWidths,replicasIn,hdStreetField,hdFilterRoads,mergeHdField,streetField,sampleField,loadRoutes,routesReady,metroGround};`,
 resolveDir:process.cwd()},bundle:true,format:'iife',write:false,define:{'import.meta.env.DEV':'false','import.meta.env.BASE_URL':'"/"'},
 plugins:old?[{name:'original',setup(b){
   b.onLoad({filter:/[\\/](furniture|guideSigns)\.ts$/},({path})=>{
     const name=path.split(/[\\/]/).at(-1);
     const contents=fs.readFileSync('backup/rendering-bonseobu-20261216-0034/'+root+name,'utf8')
       .replace('grp.userData.guide = {','grp.userData.guide = { span:{off,arm:armLen,one:!!(roads[ri][3]&2),manual:fixArm>0,width:wAt},');
     return {contents,loader:'ts'};
   });
 }}]:[{name:'trace-exclusions',setup(b){
   b.onLoad({filter:/[\\/]furniture\.ts$/},({path})=>{
     const source=fs.readFileSync(path,'utf8'),at=source.indexOf('export function buildGuideSigns');
     const notes=['invalid-destination','unmatched-road','same-approach','overlapping-post'];
     const traced=source.slice(at).split('\n').map(line=>{
       if(!line.includes('continue;'))return line;
       const n=line.includes('gs.d.some')?0:line.includes('!best')?1:line.includes('sameDir && !signFixOf')?2:line.includes('!fixP && placed.some')?3:-1;
       return n===-1?line:line.replace('continue;',"{window.trace[gs.id]='"+notes[n]+"';continue;}");
     }).join('\n');
     return {contents:source.slice(0,at)+traced,loader:'ts'};
   });
 }}]});
await acquireRenderLock('District guide coverage '+stage);
const browser=await chromium.launch({channel:'msedge',headless:true});
guardBrowser(browser);
const start=Date.now();
try{
 const p=await browser.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));p.on('response',r=>{if(r.status()>=400)errors.push(r.url())});
 p.on('console',m=>{if(m.text().startsWith('audit '))console.log(m.text())});
 await p.route('**/district-proof*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">'}));
 await p.goto('http://localhost:5173/district-proof?light=replica&photoreal=1&renderer=webgl');
 await p.addScriptTag({content:code.outputFiles[0].text});
 const a=await p.evaluate(async()=>{
  window.trace={};
  const k=window.kit,xz=(lat,lon)=>({x:(lon-127.115)*111320*Math.cos(37.5025*Math.PI/180),z:-(lat-37.5025)*110574});
  await Promise.all([k.loadGuideSigns(xz),k.loadReplicas(xz),k.loadRoutes()]);
  for(let i=0;!k.routesReady()&&i<300;i++)await new Promise(r=>setTimeout(r,100));
  if(!k.routesReady())throw Error('routes');
  const all=k.guideSignsIn(-1e5,-1e5,1e5,1e5),cells=new Map(),records=[],skipped=[];
  for(const g of all){
   const a=Math.floor(g.x/200),b=Math.floor(g.z/200),id=a+','+b;
   cells.set(id,[a,b]);
  }
  const car=new Set(['trunk','primary','secondary','tertiary','unclassified','residential','living_street','motorway_link','trunk_link','primary_link','secondary_link','tertiary_link']);
  let zone='',places=[],calls=0;
  const roads=new Map();
  const get=async path=>{const r=await fetch('/api/seoul/'+path);if(!r.ok)throw Error(path+' '+r.status);return r.json()};
  const read=async(a,b)=>{
   const key=a+','+b;
   if(roads.has(key))return roads.get(key);
   const rr=(await get('chunk?cx='+a+'&cz='+b)).r||[];
   k.fixRoadWidths(rr);roads.set(key,rr);return rr;
  };
  // A fixed place query per 3km cell makes both runs independent of camera traversal.
  const bucket=([a,b])=>Math.floor(a/15)*1000+Math.floor(b/15);
  for(const [i,j] of [...cells.values()].sort((a,b)=>bucket(a)-bucket(b))){
   const x=i*200,z=j*200,g=k.guideSignsIn(x,z,x+200,z+200);
   if(zone!==bucket([i,j])){
    zone=bucket([i,j]);
    places=(await get('places?x='+(Math.floor(i/15)*3000+1500)+'&z='+(Math.floor(j/15)*3000+1500)+'&r=6000')).places||[];
    roads.clear();
   }
   const jobs=[];
   for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++)jobs.push(read(i+dx,j+dz));
   const [hd,groups]=await Promise.all([k.hdStreetField(x,z),Promise.all(jobs)]),froads=[];
   groups.forEach((rr,n)=>rr.forEach(([kind,w,pts],index)=>{
    if(!car.has(kind)||w<6)return;
    for(let m=0;m<pts.length;m+=2)if(pts[m]>x-20-w&&pts[m]<x+220+w&&pts[m+1]>z-20-w&&pts[m+1]<z+220+w){
     froads.push({pts,w,id:n*10000+index});return;
    }
   }));
   const near=k.replicasIn(x-20,z-20,x+220,z+220);
   const osm=k.streetField(hd?k.hdFilterRoads(froads,hd):froads,x,z,near.flatMap(a=>a.roadFill??[]),near.flatMap(a=>a.raised??[]));
   const fld=hd?k.mergeHdField(hd,osm):osm;
   k.metroGround(fld);
   const result=k.buildGuideSigns(g,groups.flat(),places,()=>0,(x,z)=>k.sampleField(fld,x,z),undefined,[x,z,x+200,z+200]);
   const seen=new Set();
   for(const o of result.objs){
    const v=o.matrix.elements,meta=o.userData.guide,ph=o.children.find(t=>t.userData.guidePanel);
    if(!meta||!ph||!v.every(Number.isFinite))throw Error('guide assembly');
    seen.add(meta.id);
    records.push({id:meta.id,px:v[12],pz:v[14],fx:-v[8],fz:-v[10],w:meta.pw,h:meta.ph,cx:ph.position.x,span:meta.span});
    o.traverse(c=>c.geometry?.dispose());
   }
   skipped.push(...g.filter(t=>!seen.has(t.id)).map(t=>t.id));
   result.mats.forEach(m=>m.dispose());result.tex.forEach(t=>{t.dispose();t.image.width=t.image.height=1});
   fld.tex?.dispose();if(osm!==fld)osm.tex?.dispose();if(hd&&hd!==fld)hd.tex?.dispose();
   if(++calls%60===0)console.log('audit '+calls+'/'+cells.size+' '+records.length);
  }
  return {n:all.length,cells:cells.size,records,skipped,trace:window.trace};
 });
 if(!a.n||errors.length||a.n!==a.records.length+a.skipped.length)throw Error(JSON.stringify(errors).slice(0,280));
 a.ms=Date.now()-start;a.errors=errors;
 fs.writeFileSync(out,JSON.stringify(a));
 console.log([a.n,a.cells,a.records.length,a.skipped.length,a.ms]);
}finally{await browser.close()}
