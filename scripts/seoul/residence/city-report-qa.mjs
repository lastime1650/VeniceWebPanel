// Exercise the local inspector at both sizes. Only references on disk, no map queries.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {acquireRenderLock} from '../../render/render-lock.mjs';
import {guardBrowser} from '../../render/lab-load.mjs';
import {atomicWrite} from '../../render/atomic-write.mjs';
const draft=process.argv.includes('--draft'),root='refs/residence/city/';
const home=pathToFileURL(path.resolve(root,draft?'preview.html':'index.html')).href;
const summary={draft,layouts:[],issues:[],references:[]};
await acquireRenderLock('residential-comparison');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
guardBrowser(browser);
try{
  for(const [width,height]of [[1512,1000],[390,840]]){
    const p=await browser.newPage({viewport:{width,height}});
    p.on('pageerror',e=>summary.issues.push(e.message));
    p.on('requestfailed',r=>{if(!r.failure()?.errorText.includes('ABORTED'))summary.issues.push(r.url())});
    p.on('console',m=>{if(m.type()==='error')summary.issues.push(m.text().slice(0,160))});
    p.setDefaultTimeout(7000);
    await p.goto(home);
    const count=await p.locator('#picker option').count();
    if(!draft)assert.equal(count,212);
    const loaded=async()=>p.evaluate(async()=>{await Promise.all(['before','after'].map(id=>document.getElementById(id).decode()))});
    await loaded();
    const room=async()=>p.evaluate(()=>document.body.scrollWidth-innerWidth);
    assert(await room()<=0);
    await p.screenshot({path:root+'report-'+width+'.jpg',quality:90});
    await p.click('#next');
    await loaded();
    await p.click('#prev');
    await p.locator('#split').focus();
    await p.keyboard.press('End');
    assert.equal(await p.locator('#split').inputValue(),'100');
    await p.keyboard.press('Home');
    assert.equal(await p.locator('#split').inputValue(),'0');
    await p.click('[data-mode=after]');
    assert(await p.locator('#split').isHidden());
    await p.click('[data-mode=split]');
    await p.goto(home+'#rv-p053-153-t30');
    await p.waitForFunction(()=>document.getElementById('district').textContent.includes('노원구'));
    await p.click('[data-mode=photo]');
    await loaded();
    assert((await p.locator('#before').getAttribute('src')).includes('roadview'));
    await p.fill('#query','아델포레');
    assert.equal(await p.locator('#count').textContent(),'13건');
    await p.click('[data-status=added]');
    assert.equal(await p.locator('#count').textContent(),'13건');
    await p.click('#reset');
    assert.equal(await p.locator('#count').textContent(),'1,005건');
    for(const [k,n] of [['added',29],['held',397],['present',41],['updated',538]]){
      await p.click('[data-status='+k+']');
      assert.equal(await p.locator('#count').textContent(),n+'건');
    }
    await p.click('#reset');
    await p.selectOption('#gu',{label:'광진구'});
    await p.fill('#query','이스트폴');
    assert.equal(await p.locator('#count').textContent(),'6건');
    await p.locator('article summary').first().click();
    assert(await room()<=0);
    assert.equal(await p.locator('article details a').first().getAttribute('href'),'#roof-eastpole');
    await p.click('#reset');
    for(const [key,n]of [['height',493],['floor',156],['hold',3],['fallback',6]]){
      await p.selectOption('#change',key);
      assert.equal(await p.locator('#count').textContent(),n+'건');
    }
    await p.click('#reset');
    await p.click('#forward');
    assert.equal(await p.locator('#position').textContent(),'2 / 67');
    assert.equal(await p.locator('#gu option').count(),26);
    await p.fill('#query','1000000000000005503507');
    assert.equal(await p.locator('#count').textContent(),'1건');
    await p.click('article summary');
    await p.locator('article details a').first().click();
    await loaded();
    assert((await p.locator('#sceneTitle').textContent()).includes('이스트폴'));
    const url=await p.locator('#launch').getAttribute('href');
    assert(url.includes('&view=')&&url.includes('&at='));
    summary.layouts.push({width,count,url});
    await p.close();
  }
  for(const file of ['locator-review.html','refine-review.html','grove-survey.html','grove-overlay.html']){
    const p=await browser.newPage();
    p.on('pageerror',e=>summary.issues.push(file+' '+e.message));
    p.on('requestfailed',r=>{if(!r.failure()?.errorText.includes('ABORTED'))summary.issues.push(file+' '+r.url())});
    await p.goto(pathToFileURL(path.resolve(root,file)).href);
    const data=await p.evaluate(()=>({length:document.body.innerText.length,title:document.title}));
    assert(data.length>20,file);
    summary.references.push({file,...data});
    await p.close();
  }
}finally{
  await browser.close();
  await atomicWrite(root+(draft?'report-test':'report-check')+'.json',JSON.stringify(summary,null,2)+'\n');
  console.log(summary.layouts,summary.issues);
}
assert.deepEqual(summary.issues,[]);
