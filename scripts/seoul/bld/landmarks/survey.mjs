// Resolve source footprints using the exact 200 m owner and tile decoder used by SeoulWorld.
import fs from 'node:fs';
import {buildSync} from 'esbuild';
import {createRequire} from 'node:module';
const api={exports:{}};
const code=buildSync({entryPoints:['src/character/world/seoul/rapidBuildings.ts'],bundle:true,format:'cjs',platform:'node',write:false,packages:'external'}).outputFiles[0].text;
new Function('module','require','localStorage',code)(api,createRequire(import.meta.url),{getItem:()=>null});
globalThis.fetch=async path=>new Response(fs.readFileSync('public'+path.split('?')[0]));
const idx=JSON.parse(fs.readFileSync('public/seoul-bld/index.json'));
const targets=/롯데월드타워|롯데월드몰|서울특별시청|서울시청$|서울도서관|광화문$|숭례문$|서울타워|남산타워|63빌딩|63스퀘어|63시티|파크원|여의도IFC|아이에프씨|IFC|국회의사당|국회본관|트레이드타워|무역센터|코엑스|동대문디자인|디자인플라자/i;
const catalog=[];
for(const key of Object.keys(idx.tiles)){
  const [x,z]=key.split('_').map(Number);
  if(x< -19||x>0||z< -10||z>1)continue;
  for(let i=x*5;i<x*5+5;i++)for(let j=z*5;j<z*5+5;j++){
    for(const [f,h,min,k,name] of await api.exports.rapidChunk(i,j,200)){
      const xs=f.filter((_,j)=>!(j%2)),zs=f.filter((_,j)=>j%2);
      const l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...zs),b=Math.max(...zs);
      const q=v=>Math.round(v*100)/100;
      const row={id:catalog.length,i,j,x:q((l+r)/2),z:q((t+b)/2),w:q(r-l),d:q(b-t),h,min,k,name,f:f.map(q)};
      if(!targets.test(name)&&!(h>110||[[-1150,-1150],[-12200,-7150],[-12200,-8150],[-12600,-5900],[-11550,-5400],[-16100,-1920],[-18100,-3200],[-16300,-2500],[-9750,-7100],[-4900,-1100],[-7750,620]].some(([a,b])=>Math.hypot(a-row.x,b-row.z)<710)))continue;
      catalog.push(row);
      if(targets.test(name))console.log(row.id,row.name,row.x,row.z,row.w,row.d,h,min);
    }
  }
}
fs.mkdirSync('refs/tier2',{recursive:true});
fs.writeFileSync('refs/tier2/survey.json',JSON.stringify(catalog));
console.log('catalog',catalog.length);
