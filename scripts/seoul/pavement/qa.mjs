// Dev reference / rev / local production. One Edge instance under the default render lock.
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { openLab, guardBrowser, waitProgramGate } from '../../render/lab-load.mjs';
const [tag,...only]=process.argv.slice(2), root='refs/pavement', out=root+'/'+tag;
if(!/^[a-z0-9-]+$/.test(tag))throw Error('Pass baseline, final or dist');
const sites=JSON.parse(fs.readFileSync(root+'/sites.json')).filter(s=>!only.length||only.includes(s.id));
const [{x,z}]=sites;
fs.mkdirSync(out,{recursive:true});
if(tag==='baseline'&&sites.some(s=>fs.existsSync(out+'/'+s.id+'.json')))throw Error('Baseline protected');
await acquireRenderLock('Seoul pavement '+tag);
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless:true,args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
const close=guardBrowser(browser);
let timer;
const alive=()=>{clearTimeout(timer);timer=setTimeout(()=>close(1,'pavement stream stalled'),240000)};
const errors=[],warnings=[];
try{
  alive();
  const p=await browser.newPage({viewport:{width:1280,height:760},deviceScaleFactor:1});
  // Use the maplab QA convention for the browser's implicit /favicon.ico request.
  await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
    const icon=document.createElement('link');icon.rel='icon';icon.href='data:,';document.head.append(icon);
  }));
  p.on('pageerror',e=>errors.push(String(e)));
  p.on('console',m=>{
    if(m.type()==='error')errors.push([m.location().url,m.text().slice(0,1000)]);
    if(m.type()==='warning'&&/pavement|road|shader|webgl/i.test(m.text()))warnings.push(m.text().slice(0,380));
  });
  p.on('response',r=>{if(r.status()>=400)errors.push([r.url(),r.status()])});
  p.on('requestfailed',r=>{if(!r.failure()?.errorText.includes('ABORTED'))errors.push([r.url(),r.failure()?.errorText])});
  const at=(37.5025-z/110574)+','+(127.115+x/(111320*Math.cos(37.5025*Math.PI/180)));
  await openLab(browser,p,'http://localhost:'+(tag.startsWith('dist')?3847:5173)+'/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&renderer=webgl&at='+at,{tag,timeout:118000});
  await p.waitForFunction(()=>window.__lab?.photoreal.instance?.gov,null,{timeout:70000});
  await p.evaluate(()=>{
    const l=window.__lab,g=l.photoreal.instance.gov;
    g.state='run';g.cost=()=>{};g.set(0);
    document.getElementById('cam').value='orbit';window.__labHold=true;l.walker.visible=false;
    l.world.onRelocate=undefined;l.controls.maxPolarAngle=Math.PI;l.controls.enableDamping=false;
    document.querySelectorAll('body > *:not(canvas):not(#credit)').forEach(o=>o.style.display='none');
    const info=l.renderer.info;info.autoReset=false;
    const upd=l.world.update.bind(l.world);
    l.world.update=(...a)=>{if(info.render.calls)window.prevStats={...info.render};info.reset();upd(...a)};
  });
  const settle=async()=>{
    await p.waitForFunction(()=>{
      const w=window.__lab.world;
      return w.info.chunks>=(2*w.radius+1)**2&&![...w.states.values()].some(s=>s.loading)&&!w.buildQueue.length&&!w.detailQueue.length&&w.hd&&!w.hd.busy&&!w.guidePending.length&&![...w.replicas.values()].includes('loading')&&!w.buildingPending&&!w.icons?.busy&&!w.landscape?.busy&&!w.skyline?.busy&&!w.blocks?.busy&&!w.infrastructure?.busy;
    },null,{timeout:165000,polling:220});
  };
  for(const s of sites){
    alive();console.log('loading',s.id);
    await p.evaluate(({x,z})=>{
      const l=window.__lab,w=l.world;
      window.__setSignalTime?.(9);l.walker.position.set(x,w.groundAt(x,z),z);
      l.camera.position.set(x,15,z);l.controls.target.set(x+25,18,z+10);l.controls.update();
    },s);
    await p.waitForTimeout(440);await settle();await p.waitForTimeout(640);await settle();
    const gate=await waitProgramGate(p);
    if(gate.pending)throw Error('Program gate');
    const poses=tag==='baseline'?await p.evaluate(({x,z,a,alt,near})=>{
      const w=window.__lab.world,h=w.groundAt(x,z),u=Math.cos(a),v=Math.sin(a);
      const poses=[[x-u*2,h+alt,z-v*2,x,h,z]];
      if(near){
        const xx=x-u*near,zz=z-v*near;
        poses.push([xx,w.groundAt(xx,zz)+1.48,zz,x,h+.28,z]);
      }
      return poses;
    },s):JSON.parse(fs.readFileSync(root+'/baseline/'+s.id+'.json')).poses;
    const views=[];
    for(const [id,pose] of poses.entries()){
      alive();
      await p.evaluate(([x,y,z,a,b,c])=>{
        const l=window.__lab;
        l.camera.position.set(x,y,z);l.controls.target.set(a,b,c);l.controls.update();window.__setSignalTime?.(9);
      },pose);
      await p.waitForTimeout(490);await settle();
      const stats=await p.evaluate(async()=>{
        const l=window.__lab,g=l.photoreal.instance.gov,ts=[];
        for(let i=0,n=g.draws;i<220&&ts.length<16;i++){
          const t=await new Promise(requestAnimationFrame);
          if(n!==g.draws){n=g.draws;ts.push(t)}
        }
        if(ts.length!==16)throw Error('stalled');
        const d=ts.slice(1).map((v,i)=>v-ts[i]).sort((a,b)=>a-b);
        const marks={};
        l.world.hd.group.traverse(o=>{if(o.userData.pavement)for(const [k,v] of Object.entries(o.userData.pavement))marks[k]=(marks[k]||0)+v});
        const state=l.world.states.get(Math.floor(l.walker.position.x/200)+','+Math.floor(l.walker.position.z/200));
        const surface=!!state?.surface;
        return {surface,ms:+d[7].toFixed(2),calls:window.prevStats?.calls,triangles:window.prevStats?.triangles,
          heap:Math.round(performance.memory.usedJSHeapSize/1048576),...l.renderer.info.memory,marks,
          camera:[...l.camera.position.toArray(),...l.camera.quaternion.toArray(),l.camera.fov,l.camera.zoom]};
      });
      await p.screenshot({path:out+'/'+s.id+'-'+id+'.png',timeout:35000});
      console.log(s.id,id,stats.ms,stats.calls,stats.heap,JSON.stringify(stats.marks));views.push(stats);
    }
    if(errors.length)throw Error(JSON.stringify(errors).slice(0,510));
    fs.writeFileSync(out+'/'+s.id+'.json',JSON.stringify({poses,views,gate,errors,warnings}));
  }
}finally{
  clearTimeout(timer);fs.writeFileSync(out+'/last.json',JSON.stringify({errors,warnings}));
  await browser.close();
}
