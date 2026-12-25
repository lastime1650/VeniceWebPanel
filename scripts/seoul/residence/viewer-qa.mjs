// Smoke test the local viewer and an actual user-facing link with no testing
// camera script injected. The station image is never used for the comparison.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {acquireRenderLock} from '../../render/render-lock.mjs';
import {guardBrowser,openLab} from '../../render/lab-load.mjs';
import {atomicWrite} from '../../render/atomic-write.mjs';
const draft=process.argv.includes('--draft'),root='refs/residence/';
await acquireRenderLock('seoul-residence-viewer');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless:true,args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
guardBrowser(browser);
const report={errors:[],failed:[],widths:[],draft};
const file=pathToFileURL(path.resolve(root+'index.html')).href;
const watch=p=>{
  p.on('pageerror',e=>report.errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,360))});
  p.on('response',r=>{if(r.status()>=400)report.failed.push(r.url())});
  p.on('requestfailed',r=>{if(!r.failure()?.errorText.includes('ABORTED'))report.failed.push(r.url())});
};
try{
  const p=await browser.newPage();watch(p);
  await p.goto(file+'#rv-p097-000/split');
  const link=await p.locator('#jump').getAttribute('href');
  assert(link.includes('view='));
  const survey=await p.evaluate(()=>window.SEOUL_VIEWS.rows.find(r=>r.key==='rv-p097-000'));
  for(const [width,height] of [[1560,1010],[390,844]]){
    await p.setViewportSize({width,height});
    await p.locator('#region').selectOption('');await p.locator('#search').fill('장승배기');
    await p.locator('#list button').nth(1).click();
    await p.locator('button[data-mode=split]').click();
    await p.evaluate(async()=>{await Promise.all(['now','past','photo'].map(k=>document.getElementById(k).decode()))});
    const measures=await p.evaluate(()=>({
      used:document.documentElement.scrollWidth,width:innerWidth,
      left:document.getElementById('past').naturalWidth,right:document.getElementById('now').naturalWidth,
      labels:document.getElementById('counter').value,hash:location.hash
    }));
    report.widths.push(measures);assert.equal(measures.used,width);
    assert.equal(measures.left,1400);assert.equal(measures.right,1400);
    assert.equal(measures.labels,'2 / 5');
    await p.evaluate(()=>scrollTo(0,0));
    await p.screenshot({path:root+'viewer-'+width+'.jpg',quality:91});
    await p.locator('button[data-mode=match]').click();
    assert((await p.locator('#past').getAttribute('src')).includes('roadview/residence/'));
    await p.locator('#slider').focus();await p.keyboard.press('ArrowRight');
    assert((await p.locator('#slider').inputValue())!=='38');
    await p.locator('#next').click();await p.locator('#prev').click();
    await p.locator('#search').fill('');await p.locator('#region').selectOption('강남구');
    assert((await p.locator('#area').innerText()).includes('강남구'));
  }
  await p.close();
  if(!draft){
    const main=await browser.newPage({viewport:{width:1400,height:860}});
    watch(main);
    await main.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      const ico=document.createElement('link');ico.rel='icon';ico.href='data:,';document.head.append(ico);
    }));
    await openLab(browser,main,link,{tag:'station',timeout:120000});
    await main.waitForFunction(()=>{
      const l=window.__lab,w=l.world;let m=false,n=0;
      for(const s of w.states.values())if(s.group){n++;if(s.group.getObjectByName('jangseung-model'))m=true}
      return m&&n>=20&&l.photoreal.instance?.gov?.draws>5;
    },null,{timeout:720000,polling:360});
    const actual=await main.evaluate(()=>{
      const l=window.__lab,c=l.camera,d=c.getWorldDirection(new l.THREE.Vector3());
      return {p:c.position.toArray(),pan:(Math.atan2(d.x,-d.z)*180/Math.PI+360)%360,tilt:Math.asin(d.y)*180/Math.PI,
        walker:l.walker.visible,mode:document.getElementById('cam').value,fov:c.fov};
    });
    report.station={link,actual,requested:survey.pose};
    assert(Math.hypot(...actual.p.map((v,i)=>v-survey.pose[i]))<.01);
    assert(Math.abs(((actual.pan-Number(survey.pan)+540)%360)-180)<.1);
    assert(Math.abs(actual.tilt-Number(survey.tilt))<.1);
    assert(!actual.walker&&actual.mode==='orbit'&&actual.fov===survey.fov);
    await main.screenshot({path:root+'station.jpg',quality:94});
    await main.locator('#cam').selectOption('follow');
    await main.waitForFunction(()=>window.__lab.walker.visible&&window.__lab.camera.fov===55);
  }
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.failed,[]);
}finally{
  atomicWrite(root+(draft?'viewer-draft.json':'viewer-qa.json'),JSON.stringify(report,null,2));
  console.log(report);await browser.close();
}
