// Verify both the mesh and the actual maplab zone/obstacle queries after streaming.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab,guardBrowser } from '../../render/lab-load.mjs';
import {station} from './station.mjs';
const stage=process.argv[2];
assert(['final','dist'].includes(stage));
const root='refs/district-detail/';
const camera=JSON.parse(fs.readFileSync(root+'before/seooreung.json'));
const url=station(camera.poses[4],80).replace('3847',stage==='final'?'5173':'3847');
await acquireRenderLock('Seoul hospital pedestrian checks '+stage);
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blacklist']});
guardBrowser(browser);
const data={stage,url,errors:[]};
try{
 const p=await browser.newPage({viewport:{width:1400,height:860}});
 p.on('pageerror',e=>data.errors.push(e.message));
 p.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('/favicon.ico'))data.errors.push([r.url(),r.status()])});
 await openLab(browser,p,url,{tag:stage,timeout:125000});
 await p.waitForFunction(()=>{
   const w=window.__lab?.world,g=w?.group;
   return g?.getObjectByName('district-corner/seooreung')&&g.getObjectByName('district-green/seat-caps')&&g.getObjectByName('district-green/bonseobu');
 },null,{timeout:126000,polling:400});
 const result=await p.evaluate(()=>{
   const {world:w,camera:c}=window.__lab;
   const pt=(a,d)=>[-16886.8+.59228*a+.80574*d,-11329.15+.80574*a-.59228*d];
   const solid=[pt(2.43,5.33),pt(5.79,5.12),pt(9.16,5.15),pt(4,1.2),[-17003,-10823],[-17008.5,-10811.3],[-16983,-10828]];
   const checks=solid.map(([x,z])=>{
     const zone=w.zoneAt(x,z),end=w.clampWalkable({x,z}),near=w.obstaclesNear({x,z},2.1);
     return {x,z,zone,exit:w.zoneAt(end.x,end.z),seen:near.some(b=>zone.name.startsWith(b.name))};
   });
   const path=[],trapped=[];
   let interior=0;
   for(let i=-8;i<=61;i++)for(let j=-16;j<=11;j++){
     const [x,z]=pt(i/4,j/4);
     if(w.zoneAt(x,z).name!=='최원호병원 화단 안')continue;
     interior++;
     const to=w.clampWalkable({x,z});
     if(w.zoneAt(to.x,to.z).kind==='blocked')trapped.push([x,z,to.x,to.z]);
   }
   // Clear walking aisle between the planter and the stone-capped seats.
   for(let i=0;i<=54;i++)path.push(pt(-.5+i*.25,3.78));
   // Pedestrian crossing through the centre of the paired bollards.
   for(let i=-5;i<=5;i++)path.push([-16879.67+.562*.13*i,-11337.84+.827*.13*i]);
   const blocked=[],contacts=[];
   for(const [x,z]of path){
     const q=w.zoneAt(x,z);
     if(q.kind==='blocked')blocked.push([x,z,q.name]);
     for(const o of w.obstaclesNear({x,z},.42))
       if(Math.hypot(x-o.x,z-o.z)<.28+o.r)contacts.push([x,z,o.name]);
   }
   const feet=w.group.getObjectByName('district-corner/seooreung').userData.corner;
   return {checks,interior,trapped,points:path.length,blocked,contacts,feet:feet.map(([x,y,z])=>({x,y,z,error:Math.abs(w.postBase(x,z)-y),seen:w.obstaclesNear({x,z},.15).some(o=>Math.hypot(o.x-x,o.z-z)<.001)})),
     camera:[...c.position.toArray(),...c.quaternion.toArray(),c.fov,c.zoom]};
 });
 Object.assign(data,result);
 const expected=camera.views[4].camera;
 data.poseError=Math.max(...result.camera.map((v,i)=>Math.abs(v-expected[i])));
 console.log(result.checks.map(t=>[t.zone.name,t.seen,t.exit.kind]),[result.points,result.blocked.length,result.contacts.length],data.poseError);
 assert(!data.errors.length&&data.poseError<.001);
 assert(result.checks.every(t=>t.zone.kind==='blocked'&&t.seen&&t.exit.kind!=='blocked'));
 assert(result.interior>600&&!result.trapped.length);
 assert(result.feet.every(t=>t.seen&&t.error<.002));
 assert(!result.blocked.length&&!result.contacts.length);
}finally{
 fs.writeFileSync(root+'walk-'+stage+'.json',JSON.stringify(data,null,2));
 await browser.close();
}
