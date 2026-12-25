import fs from 'node:fs';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const { outputFiles }=await build({entryPoints:['src/character/world/seoul/pavementGlyphs.ts'],bundle:true,format:'esm',write:false,minify:true});
const {pavementArrow}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const shapes={};
for(const k of ['5371','5372','5373','5374','5379','5381','5382','5383','5431','5432']){
  const a=pavementArrow(k,5,1);
  assert(a.length>=3&&a.flat().every(Number.isFinite));
  const points=a.flatMap(t=>[[t[0],t[1]],[t[2],t[3]],[t[4],t[5]]]);
  const meanStem=points.filter(([x])=>x===-2.5).map(p=>p[1]);
  const stem=Math.max(...meanStem)-Math.min(...meanStem);
  assert(stem>=.128 && stem<=.175,'missing or tapering tail '+k);
  const c=(Math.max(...meanStem)+Math.min(...meanStem))/2;
  const max=Math.max(...points.map(p=>p[1])),min=Math.min(...points.map(p=>p[1]));
  if(['5372','5374','5381','5383'].includes(k))assert(max-c>.85);
  if(['5373','5374','5382','5383'].includes(k))assert(c-min>.85);
  if(['5371','5381','5382','5383','5431','5432'].includes(k))assert(points.some(([x,y])=>x===2.5&&Math.abs(y-c)<1e-5));
  if(k==='5372'||k==='5373')assert(points.some(([x,y])=>Math.abs(x-1.4)<1e-5&&Math.abs(y-c)>.85));
  if(k==='5381'||k==='5382')assert(points.some(([x,y])=>Math.abs(x+1)<1e-5&&Math.abs(y-c)>.85));
  // Export at the unscaled width, to be compared with actual W in the v4 records.
  const span={5371:.6,5372:1.155,5373:1.155,5374:2.16,5379:1.225,5381:1.42,5382:1.42,5383:2.24,5431:.6,5432:.6}[k];
  shapes[k]=[span,pavementArrow(k,5,span)];
}
fs.writeFileSync('refs/pavement/shapes.json',JSON.stringify(shapes));
console.log('arrow head and branch geometry OK',Object.keys(shapes).length);
