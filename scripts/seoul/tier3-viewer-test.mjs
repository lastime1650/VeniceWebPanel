import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {acquireRenderLock} from '../render/render-lock.mjs';
await acquireRenderLock('tier3-report-test');
const b=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});try{
const pg=await b.newPage({viewport:{width:1240,height:1000}}),errors=[];
pg.on('pageerror',e=>errors.push(e.message));pg.on('console',e=>{if(e.type()==='error')errors.push(e.text())});
await pg.goto(pathToFileURL(path.resolve('refs/tier3/index.html')).href);
assert.equal(await pg.locator('#grid tr').count(),33);assert.equal(await pg.locator('#pick').inputValue(),'stream');
await pg.evaluate(()=>Promise.all(Array.from(document.images,im=>im.decode())));
await pg.screenshot({path:'refs/tier3/report-view.jpg',quality:88});
await pg.locator('[data-pose="olympic"]').click();
await pg.locator('#mode').selectOption('1');
assert.equal(await pg.locator('#new').getAttribute('src'),'final/olympic.jpg');
await pg.locator('#allNew').click();assert.equal(await pg.locator('#split').inputValue(),'0');
const total=await pg.evaluate(async()=>{const keys=Array.from(document.querySelector('#pick').options,o=>o.value);let count=0;
for(const m of ['1','2']){
const e=document.querySelector('#mode');e.value=m;e.onchange();
for(const key of keys){const selector=document.querySelector('#pick');selector.value=key;selector.onchange();
const link=new URL(document.querySelector('#explore').href);
if(link.port!==(m==='2'?'3847':'5173')||link.pathname!=='/maplab/'||link.searchParams.get('photoreal')!=='1')throw Error(key+' bad server');
const [lat,lon]=link.searchParams.get('at').split(',').map(Number);
if(!(lat>37.3&&lat<37.8&&lon>126.7&&lon<127.3))throw Error('location '+key);
const f=Array.from(document.images);await Promise.all(f.map(im=>im.decode()));if(f.some(im=>im.naturalWidth!==1280||im.naturalHeight!==760))throw Error('unexpected size');count++}}
return count});
await pg.setViewportSize({width:390,height:844});
const overflow=await pg.evaluate(()=>document.documentElement.scrollWidth-innerWidth);console.log('horizontal overflow',overflow);assert.equal(overflow,0);
console.log('Loaded pairs',total,'errors',errors.slice(0,3));assert.equal(errors.length,0);assert.equal(total,66);
}finally{await b.close()}
