import {chromium} from 'playwright-core';
import {acquireRenderLock} from '../../render/render-lock.mjs';
import {guardBrowser} from '../../render/lab-load.mjs';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const root='refs/district-detail/';
const summary=JSON.parse(fs.readFileSync(root+'verification.json','utf8'));
const url=pathToFileURL(root+'index.html').href;
await acquireRenderLock('District viewer and 3D position links');
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']});
guardBrowser(browser);
const data={errors:[],widths:[],stations:[]};
try{
 const page=await browser.newPage();
 page.on('pageerror',e=>data.errors.push(e.message));
 page.on('response',r=>{if(r.status()>=400)data.errors.push(r.url())});
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:width>480?965:814});
  await page.goto(url+'#hospital-0');
  await page.waitForFunction(()=>document.getElementById('after').naturalWidth>100);
  const measure=await page.evaluate(async()=>{
   const check=await Promise.all([...document.querySelectorAll('#tray img')].map(async img=>{
     img.loading='eager';await img.decode();return img.naturalWidth;
   }));
   return [document.documentElement.scrollWidth,document.getElementById('list').options.length,check.filter(v=>v===1280||v===1400).length];
  });
  assert.deepEqual(measure,[width,44,44]);
  await page.click('#split');
  assert.equal(await page.inputValue('#slide'),'50');
  await page.click('#old');assert.equal(await page.inputValue('#slide'),'100');
  await page.click('#new');assert.equal(await page.inputValue('#slide'),'0');
  await page.click('#next');await page.waitForFunction(()=>location.hash==='#hospital-1'&&document.getElementById('list').value==='1');
  assert.equal(await page.inputValue('#list'),'1');
  await page.selectOption('#list','11');
  await page.waitForFunction(()=>document.getElementById('after').src.endsWith('streets-0.png'));
  await page.evaluate(async()=>{await document.getElementById('after').decode();scrollTo(0,0)});
  await page.screenshot({path:root+'work/gallery-'+width+'.png'});
  await page.click('#zoom');assert.equal(await page.getAttribute('#zoom','aria-pressed'),'true');await page.click('#zoom');
  const links=await page.evaluate(()=>[...document.links].map(a=>a.href));
  for(const link of links)if(link.startsWith('file:'))assert(fs.existsSync(new URL(link)),link);
  data.widths.push(measure);
 }
 data.approaches=[];
 for(const width of [1340,390]){
   await page.setViewportSize({width,height:width>480?940:820});
   await page.goto(pathToFileURL(root+'approaches.html').href+'#1');
   for(let n=1;n<=21;n++){
     await page.selectOption('#list',String(n));
     await page.waitForFunction(n=>document.querySelector('#number').textContent===n+' / 21',n);
     const m=await page.evaluate(async()=>{
       const img=document.getElementById('photo');await img.decode();
       return [document.documentElement.scrollWidth,document.querySelectorAll('#ground path').length,img.naturalWidth];
     });
     assert(m[0]===width&&m[1]>6&&m[2]>0,JSON.stringify([n,m]));
     if(n===10||n===7)await page.screenshot({path:root+'work/map-'+width+'-'+n+'.png',fullPage:true});
   }
   await page.click('#next');await page.waitForFunction(()=>location.hash==='#1');
   await page.click('#prev');await page.waitForFunction(()=>location.hash==='#21');
   data.approaches.push([width,21]);
 }
 // Verify offline scene links against the real orbit camera in the local build.
 for (const {url,id,key} of summary.scenes){
   const target=JSON.parse(fs.readFileSync(root+'dist/'+id+'.json','utf8'));
   const i=Number(key.split('-').at(-1));
   const [x,y,z,u,h,v]=target.poses[i];
   const q=new URL(url).searchParams,[lat,lon]=q.get('at').split(',').map(Number);
   const [pan,tilt,level,fov]=q.get('view').split(',').map(Number);
   assert(Math.abs(level-y)<1e-5&&Math.abs(fov-target.views[i].camera[7])<1e-5);
   assert(Math.abs((lon-127.115)*111320*Math.cos(37.5025*Math.PI/180)-x)<.001);
   assert(Math.abs((37.5025-lat)*110574-z)<.001);
   assert(Math.abs(pan-Math.atan2(u-x,z-v)*180/Math.PI)<1e-5&&Math.abs(tilt-Math.atan2(h-y,Math.hypot(u-x,v-z))*180/Math.PI)<1e-5);
 }
 await page.setViewportSize({width:1280,height:760});
 for(const which of ['hospital-0','streets-0','seooreung-4']){
   const {url,id}=summary.scenes.find(s=>s.key===which);
   const expected=JSON.parse(fs.readFileSync(root+'dist/'+id+'.json')).views[Number(which.split('-').at(-1))].camera;
   await page.goto(url,{waitUntil:'domcontentloaded',timeout:90000});
   await page.waitForFunction(()=>window.__lab?.world?.info?.chunks>=3,null,{timeout:85000});
   const observed=await page.evaluate(()=>{const {camera:c}=window.__lab;return [...c.position.toArray(),...c.quaternion.toArray(),c.fov,c.zoom]});
   const diff=Math.max(...observed.map((v,i)=>Math.abs(v-expected[i])));
   data.stations.push({which,diff,observed,expected});
   if(diff>=.001)data.errors.push([which,diff]);
 }
 assert(!data.errors.length,JSON.stringify(data.errors).slice(0,270));
 console.log(data.widths,data.stations.map(s=>[s.which,s.diff]));
}finally{
 fs.writeFileSync(root+'viewer-check.json',JSON.stringify(data,null,2));
 await browser.close();
}
