// Inspect the live collision tests at the survey stations, using local dev data only.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {acquireRenderLock} from '../../render/render-lock.mjs';
import {openLab,guardBrowser} from '../../render/lab-load.mjs';
const root='refs/residence/city/';
const {x,z}=JSON.parse(fs.readFileSync(root+'scenes.json')).find(s=>s.name==='grove51');
await acquireRenderLock('seoul-residence-wall');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
guardBrowser(browser);
try{
  const page=await browser.newPage({viewport:{width:1280,height:760}});
  const imports={};
  page.on('response',r=>{
    const url=new URL(r.url());
    if(url.pathname.startsWith('/src/character/world/seoul/'))imports[url.pathname.split('/').at(-1)]=url.href;
  });
  page.on('pageerror',e=>console.error(e.message));
  const at=(37.5025-z/110574)+','+(127.115+x/(111320*Math.cos(37.5025*Math.PI/180)));
  await openLab(browser,page,'http://localhost:5173/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&at='+at,{tag:'survey',timeout:95000});
  await page.waitForFunction(()=>window.__lab?.photoreal.instance?.gov,null,{timeout:90000});
  await page.evaluate(([x,z])=>{
    const l=window.__lab,w=l.world,g=l.photoreal.instance.gov;
    g.state='run';g.cost=()=>{};g.set(0);window.__labHold=true;l.walker.visible=false;
    w.onRelocate=undefined;l.walker.position.set(x,w.groundAt(x,z),z);
    l.camera.position.set(x,15,z);l.controls.target.set(x+25,18,z+10);l.controls.update();
  },[x,z]);
  await page.waitForFunction(()=>{
    const w=window.__lab.world;
    return w.info.chunks>=(2*w.radius+1)**2&&![...w.states.values()].some(s=>s.loading)&&!w.buildQueue.length&&!w.detailQueue.length&&w.hd&&!w.hd.busy&&!w.infrastructure?.busy&&!w.buildingPending&&!w.landscape?.busy;
  },null,{timeout:360000,polling:250});
  const result=await page.evaluate(async urls=>{
    const w=window.__lab.world;
    const mod=k=>import(urls[k+'.ts']||'/src/character/world/seoul/'+k+'.ts');
    const {hdCovers,hdFilterRoads}=await mod('hdRoads'),{treeSightConflict,hitOpenBlocker}=await mod('hdFacilities');
    const {courtBlock}=await mod('estateCourtPlan'),{gardenAnnexBlocked,gardenApproachBlocked}=await mod('estateGardenAnnex');
    const {gocheokWall}=await mod('estateBoundaryGocheok'),{inCut}=await mod('cuts');
    const st=[...w.states.values()].find(s=>s.i===-111&&s.j===0);
    if(!st)throw Error('Missing survey cell');
    const gap=(s,x,z)=>{
      const dx=s.bx-s.ax,dz=s.bz-s.az;
      const t=Math.max(0,Math.min(1,((x-s.ax)*dx+(z-s.az)*dz)/(dx*dx+dz*dz||1)));
      return Math.hypot(x-s.ax-dx*t,z-s.az-dz*t)-s.w/2;
    };
    // Test the rendered lane independently of the obstacle routine.
    const filtered=hdFilterRoads(st.raw.r.flatMap(([kind,w,pts],id)=>
      kind==='residential'&&w>=6?[{pts,w,id}]:[]),st.hdField);
    const rendered=[];
    for(const {pts,w}of filtered)for(let i=2;i<pts.length;i+=2)
      rendered.push({ax:pts[i-2],az:pts[i-1],bx:pts[i],bz:pts[i+1],w});
    const cells=[];
    for(const [index,[a,b,c,d]] of gocheokWall.entries()){
      const len=Math.hypot(c-a,d-b)/100,n=Math.max(1,Math.round(len/2.44));
      const sample=[];
      const steps=4*n*Math.max(1,Math.ceil(len/(.1*4*n)));
      for(let j=0;j<=steps;j++){
        const t=j/steps,x=(a+(c-a)*t)/100,z=(b+(d-b)*t)/100;
        const osm=Math.min(...st.segs.filter(s=>s.car).map(s=>gap(s,x,z)));
        const hit=treeSightConflict(st.sight??[],x,z,.17);
        const near=Math.min(...st.trees.map(s=>Math.hypot(s.x-x,s.z-z)));
        const hd=hdCovers(st.hdField,x,z,.35);
        const paved=Math.min(200,...rendered.map(s=>gap(s,x,z)));
        // d has a steeper transfer function where there is no sidewalk.
        // Test its sign at the wall faces. Never report d as metres.
        const fieldAt=m=>w.sampleSurf(x+(d-b)*m/(100*len),z-(c-a)*m/(100*len))?.d??-1;
        const kerb=fieldAt(0),faces=Math.min(fieldAt(.17),fieldAt(-.17));
        const flags={land:w.landscape.distance(x,z)>-1,cut:inCut(x,z),inside:w.insideAny(st,x,z,true),
          solid:w.infrastructure?.solidAt(x,z,.17),hd,road:paved<.2||kerb<.35||faces<=0,
          facility:hitOpenBlocker(st.openBlockers??[],x,z,.45),sign:hit,tree:near<.52,
          court:courtBlock(x,z,.26,true),annex:gardenAnnexBlocked(x,z,.26,0),approach:gardenApproachBlocked(x,z,.26)};
        sample.push({x,z,t,osm,kerb,faces,paved,near,hit,flags:Object.keys(flags).filter(k=>flags[k])});
      }
      cells.push({index,len,n,blocked:[...new Set(sample.flatMap(q=>q.flags))],sample});
    }
    return {stats:st.group.userData.gocheokBoundary,cells};
  },imports);
  const rows=result.cells.flatMap(c=>c.sample);
  result.summary={samples:rows.length,blocked:rows.filter(s=>s.flags.length).length,
    rawOverlap:rows.filter(s=>s.osm<.2).length,laneFaceMinimumFieldValue:Math.min(...rows.map(s=>s.faces))};
  fs.writeFileSync(root+'gocheok-runtime.json',JSON.stringify(result,null,2)+'\n');
  console.log(result.stats,result.summary);
  for(const r of result.cells)console.log(r.index,r.len.toFixed(2),r.blocked.join('|')||'ok');
  const ref=JSON.parse(fs.readFileSync(root+'gocheok-wall.json'));
  assert.equal(result.summary.blocked,0);
  assert.equal(result.stats.bays,ref.expectedBays);
  assert.equal(result.stats.blocked,0);
  assert(Math.abs(result.stats.metres-ref.expectedMetres)<.001);
}finally{await browser.close()}
