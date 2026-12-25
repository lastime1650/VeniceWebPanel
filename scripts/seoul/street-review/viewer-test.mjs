import {chromium} from 'playwright-core';
import {acquireRenderLock} from '../../render/render-lock.mjs';
import {guardBrowser} from '../../render/lab-load.mjs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const root='refs/street-review/';
const final=fs.existsSync(root+'dist/checks.json');
await acquireRenderLock('street-review-page-test');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
guardBrowser(browser);
try{
  const pg=await browser.newPage({viewport:{width:1440,height:1040}});
  const errors=[];
  pg.on('pageerror',e=>errors.push(e.message));
  pg.on('console',e=>{if(e.type()==='error')errors.push(e.text())});
  pg.on('requestfailed',e=>{if(!e.failure()?.errorText.includes('ABORTED'))errors.push(e.url())});
  await pg.goto(pathToFileURL(path.resolve(root+'index.html')).href);
  const metrics=await pg.evaluate(async()=>{
    const bad=[];let frames=0,refs=0,maps=0;
    for(const row of data.rows){
      for(const tag of ['baseline','final',...(data.dist==='dist'?['dist']:[])]){
        const im=new Image();im.src=tag+'/'+row.key+'.jpg';await im.decode();
        if(im.naturalWidth!==(row.ref?1400:1280)||im.naturalHeight!==(row.ref?860:760))bad.push([im.src,im.naturalWidth,im.naturalHeight]);
        frames++;
      }
      if(row.ref){
        const im=new Image();im.src='../../'+row.ref.file;await im.decode();refs++;
        if(!im.naturalWidth)bad.push(row.ref.file);
      }
      if(!row.name)bad.push(row.key);
    }
    for(const k of Object.keys(data.aerial)){
      const p=data.aerial[k];maps+=p.tiles.length;
    }
    return {frames,refs,maps,bad,scenes:data.rows.length};
  });
  assert.equal(metrics.scenes,57);
  assert.equal(metrics.frames,57*(final?3:2));assert.equal(metrics.refs,25);assert.equal(metrics.maps,112);
  assert.deepEqual(metrics.bad,[]);
  const visible=()=>pg.waitForFunction(()=>['left','right'].every(id=>{const p=document.getElementById(id);return p.complete&&p.naturalWidth>0}));
  await visible();
  await pg.screenshot({path:root+'viewer.jpg',quality:92,fullPage:true});
  const select=id=>pg.locator('#sites button[data-id="'+id+'"]').click();
  const mode=id=>pg.locator('button[data-mode="'+id+'"]').click();
  for(const id of ['naruteo','seocho','taebong','eco','maple','lagrande','foreon']){
    await select(id);await visible();
    await mode('air');
    await pg.waitForFunction(k=>document.querySelector('canvas').dataset.ready===k,id);
    if(id==='maple'){
      await pg.locator('#old').check();
      await pg.waitForFunction(k=>document.querySelector('canvas').dataset.ready===k,id);
      await pg.screenshot({path:root+'viewer-aerial.jpg',quality:90,fullPage:true});
    }
    await mode('old');
  }
  await select('naruteo');await mode('ref');await visible();
  assert((await pg.locator('#left').getAttribute('src')).includes('pan-060'));
  await pg.locator('#scrub').focus();await pg.keyboard.press('ArrowRight');
  assert.equal(await pg.locator('#scrub').inputValue(),'34');
  await pg.locator('#next').click();await visible();
  assert((await pg.locator('#right').getAttribute('src')).includes('104'));
  if(final){await mode('dev');await visible();assert((await pg.locator('#left').getAttribute('src')).startsWith('final/'))}
  await mode('only');await select('hubs');assert.equal(await pg.locator('#angles button').count(),8);
  await select('travel');await mode('old');await visible();
  assert.equal(await pg.locator('#angles button').count(),9);
  await pg.reload();await visible();
  assert.equal(await pg.locator('#title').innerText(),'이동 경로');
  await pg.setViewportSize({width:390,height:844});
  await pg.selectOption('#mobile','taebong');await visible();
  await mode('ref');await visible();
  await pg.screenshot({path:root+'viewer-mobile.jpg',quality:90,fullPage:true});
  const mobile=await pg.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth}));
  assert.equal(mobile.viewport,mobile.width);
  await mode('air');
  await pg.waitForFunction(()=>document.querySelector('canvas').dataset.ready==='taebong');
  assert.equal(await pg.evaluate(()=>document.documentElement.scrollWidth),390);
  await pg.goto(pathToFileURL(path.resolve(root+'candidates.html')).href);
  await pg.waitForFunction(()=>document.querySelector('canvas').dataset.ready);
  assert.equal(await pg.locator('#list button').count(),42);
  await pg.selectOption('#issue',{label:'추가 현장 대조'});
  assert.equal(await pg.locator('#list button').count(),6);
  assert.equal(await pg.evaluate(()=>document.documentElement.scrollWidth),390);
  await pg.setViewportSize({width:1440,height:968});
  await pg.selectOption('#issue','');
  const plans=await pg.locator('#list button').evaluateAll(items=>items.map(b=>b.dataset.key));
  for(const id of plans){
    await pg.locator('button[data-key="'+id+'"]').click();
    await pg.waitForFunction(key=>document.querySelector('canvas').dataset.ready===key,id);
  }
  await pg.selectOption('#issue',{label:'추가 현장 대조'});
  await pg.waitForFunction(()=>document.querySelector('canvas').dataset.ready);
  await pg.screenshot({path:root+'viewer-candidates.jpg',quality:90,fullPage:true});
  metrics.candidatePlans=plans.length;
  assert.deepEqual(errors,[]);
  const summary={final,...metrics,errors,mobile};
  fs.writeFileSync(root+'viewer-checks.json',JSON.stringify(summary,null,2));console.log(summary);
}finally{await browser.close()}
