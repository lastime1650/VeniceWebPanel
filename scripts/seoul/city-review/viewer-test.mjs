import {chromium} from 'playwright-core';
import {acquireRenderLock} from '../../render/render-lock.mjs';
import {guardBrowser} from '../../render/lab-load.mjs';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {references} from './views.mjs';
const root='refs/city-review/';
const final=fs.existsSync(root+'dist/checks.json');
await acquireRenderLock('city-review-page-test');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
guardBrowser(browser);
try{
  const pg=await browser.newPage({viewport:{width:1440,height:1040}});
  const errors=[];
  pg.on('pageerror',e=>errors.push(e.message));
  pg.on('console',e=>{if(e.type()==='error')errors.push(e.text())});
  pg.on('requestfailed',e=>{if(!e.failure()?.errorText.includes('ABORTED'))errors.push(e.url())});
  await pg.goto(pathToFileURL(path.resolve(root+'index.html')).href);
  const total=await pg.locator('#list button').count();
  assert.equal(total,56);
  assert.equal(await pg.locator('#gu option').count(),26);
  await pg.waitForFunction(()=>document.querySelector('#right').naturalWidth>0);
  await pg.screenshot({path:root+'viewer.jpg',quality:92});
  const files=await pg.evaluate(async()=>{
    let count=0;
    for(const el of document.querySelectorAll('#list button')){
      el.click();
      const a=document.querySelector('#left'),b=document.querySelector('#right');
      await Promise.all([a.decode(),b.decode()]);
      if(a.naturalWidth!==b.naturalWidth||a.naturalHeight!==b.naturalHeight)throw Error(el.dataset.key);
      count+=2;
    }
    return count;
  });
  const mode=pg.locator('#mode');
  await pg.locator('#range').focus();
  await pg.keyboard.press('ArrowRight');
  assert.equal(await pg.locator('#line').evaluate(n=>n.style.left),'51%');
  await pg.locator('#range').press('ArrowLeft');
  const aerial=await pg.evaluate(async()=>{
    let references=0;
    const keys=new Set();
    for(const [key,plan] of Object.entries(d.plans)){
      selection=d.shots.find(s=>s.id===key);
      if(!selection?.observation)throw Error('Missing entry '+key);
      await drawAir();
      if(+$('air').dataset.loaded!==plan.tiles.length)throw Error('Aerial '+key);
      references+=plan.tiles.length;
      for(const [k] of plan.tiles)keys.add(k);
    }
    return {plans:Object.keys(d.plans).length,references,tiles:keys.size};
  });
  assert.equal(aerial.plans,55);
  for(const key of Object.keys(references)){
    await pg.locator('[data-key="'+key+'"]').click();
    await mode.selectOption('street');
    await pg.evaluate(async()=>document.querySelector('#left').decode());
    assert((await pg.locator('#left').getAttribute('src')).endsWith(references[key].file));
  }
  await pg.evaluate(()=>location.hash='rv-naruteo-060/street');
  await pg.waitForFunction(()=>document.querySelector('#mode').value==='street'&&document.querySelector('#right').src.includes('naruteo'));
  await pg.locator('[data-key="helio"]').click();
  if(final){
    await mode.selectOption('dev');
    assert.equal(await pg.locator('#left').getAttribute('src'),'final/helio.jpg');
    assert.equal(await pg.locator('#right').getAttribute('src'),'dist/helio.jpg');
  }
  await mode.selectOption('photo');
  await pg.waitForFunction(()=>document.querySelector('#airLegend').textContent);
  assert.equal(await pg.locator('#title').textContent(),'헬리오시티 전경');
  await pg.locator('#o3').check();
  await pg.evaluate(()=>drawAir());
  await pg.locator('#air').screenshot({path:root+'overlay-preview.png'});
  await pg.evaluate(()=>location.hash='density');
  await pg.waitForFunction(()=>document.querySelector('#density').classList.contains('active'));
  await pg.locator('#layer').selectOption('openFacilities');
  assert.equal(await pg.locator('#thin option').count(),20);
  await pg.locator('#thin').selectOption('11,-34');
  assert.equal(await pg.locator('#layer').inputValue(),'sparse');
  assert((await pg.locator('#cell').textContent()).includes('걸친 건물 0건'));
  await pg.locator('#showRegion').click();
  await pg.waitForFunction(()=>document.querySelector('#gridLegend').textContent);
  await pg.locator('#compareCell').screenshot({path:root+'gap-overlay.png'});
  const sparse=await pg.evaluate(async()=>{
    const idx=Object.keys(d.sparsePlans);
    let uses=0;
    const tiles=new Set();
    for(const key of idx){
      const p=d.sparsePlans[key];
      await drawAir(key);
      if(p.frame.length!==4||!p.tiles.length||+$('gridAir').dataset.loaded!==p.tiles.length)throw Error(key);
      uses+=p.tiles.length;
      p.tiles.forEach(k=>tiles.add(k[0]));
    }
    return {plans:idx.length,references:uses,tiles:tiles.size};
  });
  assert.equal(sparse.plans,99);
  await pg.locator('#gridClose').click();
  await pg.locator('#layer').selectOption('gap');
  assert.equal(await pg.locator('#gaps button').count(),3);
  await pg.locator('#gaps button').last().click();
  await pg.screenshot({path:root+'grid.jpg',quality:92});
  await pg.locator('[data-tab=table]').click();
  await pg.locator('[data-col=dong]').click();
  assert.equal(await pg.locator('tbody tr').count(),25);
  await pg.locator('[data-gu="송파구"]').click();
  await mode.selectOption('old');
  await pg.setViewportSize({width:390,height:844});
  for(const name of ['review','density','table','findings']){
    await pg.locator('[data-tab="'+name+'"]').click();
    assert(await pg.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'mobile overflow '+name);
  }
  assert.deepEqual(errors,[]);
  const summary={mode:final?'dist':'final',files,aerial,sparse,districts:25,roadviews:8,panels:4,errors};
  fs.writeFileSync(root+'viewer-checks.json',JSON.stringify(summary));
  console.log(summary);
}finally{await browser.close()}
