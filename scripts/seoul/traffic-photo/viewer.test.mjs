import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import {acquireRenderLock} from '../../render/render-lock.mjs';
import {guardBrowser} from '../../render/lab-load.mjs';
await acquireRenderLock('Seoul traffic surface comparison');
if(process.argv.includes('--refresh')){
  execFileSync(process.execPath,['scripts/seoul/traffic-photo/report.mjs','dist'],{stdio:'inherit'});
}
const browser=await chromium.launch({channel:'msedge',headless:true});
guardBrowser(browser);
const errors=[],dir='refs/traffic-photo/';
try{
 const p=await browser.newPage(),data=JSON.parse(fs.readFileSync(dir+'summary.json'));
 p.on('pageerror',e=>errors.push(e.message));p.on('requestfailed',r=>{if(!r.failure()?.errorText.includes('ABORTED'))errors.push(r.url())});
 await p.goto(pathToFileURL(dir+'index.html').toString());
 await p.waitForSelector('#frames img');
 const images=()=>p.evaluate(()=>Promise.all([...document.images].map(im=>im.decode())));
 await images();
 assert.equal(await p.locator('#sources a').count(),7);
 assert.equal(await p.locator('#frames img').count(),17);
 const wide=async(w,h)=>{
   await p.setViewportSize({width:w,height:h});await images();
   const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
   assert(overflow<=1,'viewport '+w+' overflow '+overflow);
   await p.screenshot({path:dir+'work/view-'+w+'.png'});
 };
 await wide(1440,990);
 await wide(390,844);
 await p.locator('#next').click();await p.locator('#prev').click();
 await p.locator('#zoom').click();
 assert(await p.locator('#pair').evaluate(el=>el.classList.contains('zoom')));
 await p.locator('#zoom').click();
 await p.locator('#cut').press('Home');
 assert.equal(await p.locator('#cut').inputValue(),'0');
 await p.locator('#cut').press('End');
 assert.equal(await p.locator('#cut').inputValue(),'100');
 let checked=0;
 assert.equal(await p.locator('#models option').count(),12);
 for(const key of Object.keys(data.studio)){
   await p.selectOption('#models',key);await images();
   const captions=await p.evaluate(()=>['past','now'].map(id=>document.getElementById(id).naturalWidth));
   assert.deepEqual(captions,[720,720]);
 }
 for(const key of ['dist','final']){
   await p.selectOption('#build',key);
   for(const [i,site]of data.sites.entries()){
     await p.selectOption('#site',String(i));
     for(const [j,id]of ['near','walk'].entries()){
       await p.locator('#'+id).click();await images();
       const names=await p.evaluate(()=>['before','after'].map(id=>decodeURIComponent(document.getElementById(id).src).split('/').slice(-2).join('/')));
       assert.deepEqual(names,['before',key].map(t=>t+'/'+site.id+'-'+j+'.png'));
       checked++;
     }
   }
 }
 assert(!errors.length,JSON.stringify(errors));
 fs.writeFileSync(dir+'viewer.json',JSON.stringify({checked,errors,widths:[390,1440]}));
 console.log('compared',checked,'pairs,',errors.length,'errors');
}finally{await browser.close()}
