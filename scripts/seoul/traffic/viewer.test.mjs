import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import {acquireRenderLock} from '../../render/render-lock.mjs';
import {guardBrowser} from '../../render/lab-load.mjs';
await acquireRenderLock('Seoul traffic comparison UI');
const browser=await chromium.launch({channel:'msedge',headless:true});
guardBrowser(browser);
const errors=[];
try{
 const p=await browser.newPage(),result=JSON.parse(fs.readFileSync('refs/traffic/summary.json'));
 p.on('pageerror',e=>errors.push(e.message));p.on('requestfailed',r=>{if(!r.failure()?.errorText.includes('ABORTED'))errors.push(r.url())});
 await p.goto(pathToFileURL('refs/traffic/index.html').toString());
 await p.waitForSelector('#current');
 const load=()=>p.evaluate(()=>Promise.all([...document.images].map(im=>im.decode())));
 const check=async()=>{await load();assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth+1))};
 await p.setViewportSize({width:1440,height:1050});
 await check();
 await p.screenshot({path:'refs/traffic/desktop.png'});
 await p.locator('#slide').focus();await p.keyboard.press('ArrowRight');
 assert.equal(await p.locator('#slide').inputValue(),'51');
 let pairs=0;
 for(const [idx,s] of result.sites.entries()){
   await p.locator('#where').selectOption(''+idx);
   for(const key of s.core?['compare','both']:['both']){
    await p.locator('#'+key).click();
    for(const [j,id] of ['close','eye'].entries()){
      await p.locator('#'+id).click();await check();
      const [a,b]=await p.evaluate(()=>['prevImage','current'].map(id=>document.getElementById(id).getAttribute('src')));
      assert.equal(a,(key==='both'?'final/':'baseline/')+s.id+'-'+j+'.png');
      assert.equal(b,'dist/'+s.id+'-'+j+'.png');pairs++;
    }
   }
 }
 await p.locator('#next').click();await p.locator('#only').click();await check();
 assert.equal(await p.locator('#where').inputValue(),'0');
 await p.setViewportSize({width:390,height:844});await check();
 await p.locator('#catalog summary').click();await p.locator('#guides summary').click();
 await check();await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:'refs/traffic/mobile.png'});
 await p.goto(pathToFileURL('refs/traffic/ledger.html').toString());
 const expect=async text=>assert.equal(await p.locator('#count').textContent(),text+'행');
 await expect('92,255');
 await p.selectOption('#gu','city');await expect('91,189');
 await p.selectOption('#status','yes');await expect('41,535');
 await p.waitForSelector('canvas[data-ready=yes]');
 await p.selectOption('#status','pending');await expect('49,654');
 await p.click('#reset');await p.selectOption('#status','diff');await expect('831');
 await p.selectOption('#status','speed-conflict');await expect('76');
 await p.click('#next');assert.equal(await p.locator('#table tr').count(),36);
 await p.click('#reset');
 await p.fill('#search','횡단보도');assert(await p.locator('#table tr').count()>0);
 assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth+1));
 assert(!errors.length,errors.join(','));
 console.log('verified',pairs,'pairs, 2 viewport sizes');
}finally{await browser.close()}
