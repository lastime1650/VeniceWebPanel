// Local-only reference board. Never publish source images.
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { guardBrowser } from '../../render/lab-load.mjs';
const dir='refs/traffic/work/',rows=JSON.parse(fs.readFileSync(dir+'guide-list.json'));
const first=Number(process.argv[2]),last=Number(process.argv[3]);
await acquireRenderLock('MOLIT guide review');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
guardBrowser(browser);
try{
  const p=await browser.newPage({viewport:{width:1440,height:1040}});
  for(let i=first;i<last;i+=80){
    await p.setContent('<style>body{margin:0;background:#121822;color:white;font:14px monospace}canvas{display:block}</style><canvas width="1440" height="1040"></canvas>');
    for(let j=i;j<Math.min(i+80,last,rows.length);j++){
      const f=dir+'guide-ref/'+rows[j].name;
      const uri=fs.existsSync(f)?'data:image/jpeg;base64,'+fs.readFileSync(f).toString('base64'):null;
      await p.evaluate(async({id,idx,uri})=>{
        const g=document.querySelector('canvas').getContext('2d'),x=(idx%10)*144,y=Math.floor(idx/10)*130;
        if(uri){
          const b=await createImageBitmap(await(await fetch(uri)).blob(),{resizeWidth:142,resizeQuality:'high'});
          g.drawImage(b,x+1,y,142,110);b.close();
        }
        g.font='bold 15px monospace';g.fillStyle='#fff';g.fillText(String(id),x+8,y+125);
      },{id:j,idx:j-i,uri});
    }
    await p.screenshot({path:dir+'sheet-'+i+'.png'});
    console.log(i);
  }
}finally{await browser.close()}
