// Rebuild the atlas from checked source illustrations. No examples selected as defaults.
import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { guardBrowser } from '../../render/lab-load.mjs';
const base='refs/traffic/',work=base+'work/',dir='refs/roadsign/commons-svg/kr-safety/';
await acquireRenderLock('Seoul plate value inventory');
const browser=await chromium.launch({channel:'msedge',headless:true});guardBrowser(browser);
try{
 const files={};
 for(const code of ['116','117','140','141','220','221','222','223','316','318','319','320','330','332','333']){
   const f=work+'svg/'+code+'.svg';
   if(fs.existsSync(f))files[code]=fs.readFileSync(f,'base64');
 }
 for(const row of JSON.parse(fs.readFileSync(dir+'index.json')))if(row.code.startsWith('4')&&row.lic==='Public domain')files[row.code]=fs.readFileSync(dir+row.code+'.svg','base64');
 const page=await browser.newPage();
 const sheet=await page.evaluate(async list=>{
    const c=document.createElement('canvas');c.width=840;c.height=Math.ceil(list.length/6)*120;
    const g=c.getContext('2d');
    g.fillStyle='#ddd';g.fillRect(0,0,c.width,c.height);
    for(const [i,[k,s]] of list.entries()){
      const img=new Image();img.src='data:image/svg+xml;base64,'+s;await img.decode();
      const sc=Math.min(125/img.naturalWidth,94/img.naturalHeight),x=(i%6)*140,y=Math.floor(i/6)*120;
      g.drawImage(img,x+6,y,img.naturalWidth*sc,img.naturalHeight*sc);
      g.fillStyle='#222';g.font='15px sans-serif';g.fillText(k,x+60,y+110);
    }
    return c.toDataURL().split(',')[1];
 },Object.entries(files));
 fs.writeFileSync(work+'values.png',Buffer.from(sheet,'base64'));
}finally{await browser.close()}
