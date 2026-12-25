import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
import {acquireRenderLock} from '../../render/render-lock.mjs';
import {guardBrowser} from '../../render/lab-load.mjs';
await acquireRenderLock('Pavement comparison UI');
for(const script of ['measure','report']){
  execFileSync(process.execPath,['scripts/seoul/pavement/'+script+'.mjs'],{stdio:'inherit'});
}
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
guardBrowser(browser);
const errors=[];
try{
  const p=await browser.newPage();
  p.on('pageerror',e=>errors.push(String(e)));
  await p.goto(pathToFileURL('refs/pavement/index.html').href);
  const select=p.locator('#scene');
  assert.equal(await select.locator('option').count(),16);
  for(let i=0;i<16;i++){
    await select.selectOption({index:i});
    await p.evaluate(()=>Promise.all([...document.images].map(im=>im.decode())));
    assert(await p.evaluate(()=>[...document.images].every(im=>im.naturalWidth===1280)));
  }
  await p.locator('#next').click();
  assert.equal(await select.inputValue(),'paired-0');
  await p.locator('#after').click();
  assert.equal(await p.locator('#slider').inputValue(),'0');
  await p.locator('#split').click();
  await p.locator('#slider').press('ArrowRight');
  assert.equal(await p.locator('#slider').inputValue(),'51');
  assert.equal(await p.locator('#districts tr').count(),25);
  assert.equal(await p.locator('#issues tr').count(),262);
  await p.locator('details').filter({has:p.locator('#query')}).locator('summary').click();
  await p.locator('#query').fill('중앙');
  assert.equal(await p.locator('#issues tr').count(),10);
  for(const width of [1360,390]){
    await p.setViewportSize({width,height:850});
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  assert.deepEqual(errors,[]);
  console.log('16 paired images, mobile width, slider, district table OK');
}finally{await browser.close()}
