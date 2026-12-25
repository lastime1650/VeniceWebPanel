// Rebuild the atlas from checked source illustrations. No examples selected as defaults.
import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { acquireRenderLock } from '../../render/render-lock.mjs';
import { guardBrowser } from '../../render/lab-load.mjs';
const base='refs/traffic/',work=base+'work/',dir='refs/roadsign/commons-svg/kr-safety/';
const read=p=>JSON.parse(fs.readFileSync(p)),save=(p,o)=>fs.writeFileSync(p,JSON.stringify(o));
const sha=(data,fn='sha256')=>crypto.createHash(fn).update(data).digest('hex');
const list=new Map();
function entry(code,filename,source,lic,expected){
  const data=fs.readFileSync(filename);
  if(expected)assert.equal(sha(data,'sha1'),expected,code);
  if(filename.endsWith('.svg'))assert(!/<script|<!ENTITY|href\s*=\s*["'](?:https?:|file:|javascript:)/i.test(data.toString()));
  const mime=filename.endsWith('.svg')?'svg+xml':'png';
  list.set(code,{code,source,lic,sha:sha(data),uri:'data:image/'+mime+';base64,'+data.toString('base64')});
}
for(const f of Object.values(read(work+'hashes.json').query.pages)){
  const m=/^File:KR road sign (\d{3}(?:의\d|-\d+)?)( \(newer\))?\.svg$/.exec(f.title);
  if(!m)continue;
  const code=m[1],i=f.imageinfo[0],lic=i.extmetadata.LicenseShortName.value;
  if(!['South Korea-Gov','Public domain'].includes(lic)||['132','133','303','321','324'].includes(code)&&!m[2])continue;
  const filename=work+'svg/'+code+'.svg';
  if(fs.existsSync(filename)&&!['220','222','223','116','117'].includes(code))
    entry(code,filename,i.descriptionurl,lic,i.sha1);
}
for(const r of read(dir+'index.json')){
  if(/^4\d\d$/.test(r.code)&&r.lic==='Public domain')
    entry(r.code,dir+r.code+'.svg',r.url,r.lic);
}
for(const code of ['322','326'])if(!list.has(code)){
  entry(code,'public/road-signs/svg/KR road sign '+code+'.png','https://commons.wikimedia.org/wiki/File:KR_road_sign_'+code+'.svg','South Korea-Gov');
}
// Never address a variable-height sign without a value.
if(list.has('221')){
  const a=list.get('221');list.delete('221');
  list.set('221-3.5',{...a,code:'221-3.5'});
}
// Annex 6, drawing 224, two digits 110 x 220 mm, 40 mm clear. Reuse the original
// ring, original zero and the exact bounding box of the tens glyph in the 50 drawing.
for(const n of [20,40,60,70,80,90]){
  const code='224-'+n;
  list.set(code,{...list.get('224-50'),code,tens:n/10});
}
save(base+'sources.json',Object.fromEntries([...list].map(([k,{uri,...v}])=>[k,v])));
const rows=[...list.values()].sort((a,b)=>a.code.localeCompare(b.code));
const pages=[],cells={};
await acquireRenderLock('Seoul sign vector registration');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
guardBrowser(browser);
try{
  const p=await browser.newPage();
  const S=2048,N=6;
  for(let pg=0;pg*N*N<rows.length;pg++){
    const out=await p.evaluate(async({page,images,S,N})=>{
      const canvas=(w,h=w)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
      const result=canvas(S),g=result.getContext('2d'),cells={};
      function hull(a){
        const half=arr=>{const o=[];for(const p of arr){
          while(o.length>1){
            const u=o.at(-2),v=o.at(-1);
            if((v[0]-u[0])*(p[1]-v[1])-(v[1]-u[1])*(p[0]-v[0])>0)break;
            o.pop();
          }o.push(p);
        }o.pop();return o};
        return half(a).concat(half(a.reverse()));
      }
      for(const [id,item]of images.entries()){
        const {code,uri,tens}=item;
        const img=new Image();img.src=uri;await img.decode();
        const side=Math.floor(S/N),max=side-18,w=img.naturalWidth,h=img.naturalHeight;
        if(!w||!h)throw Error(code);
        const scale=820/Math.max(w,h),c=canvas(Math.round(w*scale),Math.round(h*scale));
        const paint=c.getContext('2d',{willReadFrequently:true});
        if(code[0]==='4'){
          // Some outline-only auxiliary files rely on white reflective sheeting.
          paint.fillStyle='#fff';paint.beginPath();paint.roundRect(1,1,c.width-2,c.height-2,.075*Math.min(c.width,c.height));paint.fill();
        }
        paint.drawImage(img,0,0,c.width,c.height);
        if(tens){
          paint.save();paint.scale(c.width/604,c.height/604);
          paint.fillStyle='white';paint.fillRect(170,190,114,224);
          paint.font='bold 256px Arial';paint.fillStyle='#1e1e1e';
          const b=paint.measureText(String(tens));
          paint.translate(172,192);
          paint.scale(110/(b.actualBoundingBoxLeft+b.actualBoundingBoxRight),220/(b.actualBoundingBoxAscent+b.actualBoundingBoxDescent));
          paint.fillText(String(tens),b.actualBoundingBoxLeft,b.actualBoundingBoxAscent);paint.restore();
        }
        const data=paint.getImageData(0,0,c.width,c.height).data;
        let l=c.width,t=c.height,r=-1,b=-1;
        const pts=[];
        for(let x=0;x<c.width;x++){
          let y0=c.height,y1=-1;
          for(let y=0;y<c.height;y++)if(data[4*(x+c.width*y)+3]>=128){
            y0=Math.min(y0,y);y1=y;
          }
          if(y1<0)continue;
          pts.push([x,y0],[x,y1+1],[x+1,y0],[x+1,y1+1]);
          t=Math.min(t,y0);b=Math.max(b,y1+1);l=Math.min(l,x);r=x+1;
        }
        if(r<=l||b<=t)throw Error('empty face '+code);
        const f=max/Math.max(r-l,b-t),W=Math.round((r-l)*f),H=Math.round((b-t)*f);
        const u=(id%N)*side+9,v=Math.floor(id/N)*side+9;
        g.imageSmoothingQuality='high';
        g.drawImage(c,l,t,r-l,b-t,u,v,W,H);
        const outline=hull(pts.sort((a,b)=>a[0]-b[0]||a[1]-b[1])).map(([x,y])=>[Math.round((x-l)*1000/(r-l)),Math.round((y-t)*1000/(b-t))]);
        // Non-variable contours only. Measure the die from the artwork, including direction plates.
        const width=code[0]==='1'||code==='228'||code==='318'||code==='330'||code==='331'?.9:code==='226'?.8:
          ['321','322','323','324','325'].includes(code)?.66:code==='227'?(.4*(1+Math.SQRT2)):.6;
        cells[code]={page,u,v,W,H,width,height:+(width*(b-t)/(r-l)).toFixed(5),outline};
      }
      return {png:result.toDataURL().split(',')[1],cells};
    },{page:pg,images:rows.slice(pg*N*N,(pg+1)*N*N),S,N});
    const data=Buffer.from(out.png,'base64'),name='sign-'+pg+'.png';
    pages.push({name,sha:sha(data)});fs.writeFileSync(work+name,data);
    Object.assign(cells,out.cells);
  }
  save(work+'atlas.json',{size:S,pages,cells});
  console.log('approved',Object.keys(cells).length,'atlas pages',pages.length);
  // Contact sheet of the actual texels for local review.
  const sheet=await p.evaluate(async({cells,images})=>{
    const atlas=await Promise.all(images.map(async url=>{const i=new Image;i.src=url;await i.decode();return i}));
    const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=Math.ceil(Object.keys(cells).length/10)*114;
    const g=canvas.getContext('2d');g.fillStyle='#929da6';g.fillRect(0,0,canvas.width,canvas.height);
    g.fillStyle='black';g.font='13px Arial';
    Object.entries(cells).forEach(([code,f],i)=>{
      const x=i%10*100,y=Math.floor(i/10)*114,k=85/Math.max(f.W,f.H);
      g.drawImage(atlas[f.page],f.u,f.v,f.W,f.H,x+5,y+3,k*f.W,k*f.H);g.fillText(code,x+12,y+104);
    });
    return canvas.toDataURL().split(',')[1];
  },{cells,images:pages.map(v=>'data:image/png;base64,'+fs.readFileSync(work+v.name).toString('base64'))});
  fs.writeFileSync(base+'catalog.png',Buffer.from(sheet,'base64'));
}finally{await browser.close()}
