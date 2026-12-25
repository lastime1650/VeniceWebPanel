import fs from 'node:fs';
import zlib from 'node:zlib';
import ts from 'typescript';
const src=fs.readFileSync('src/character/world/seoul/hdRoads.ts','utf8');
const section=src.slice(src.indexOf('const MAGIC'),src.indexOf('return { i, j, runs, polys, glyphs, stripes, edges: E.xs };'))+'return {runs,stripes,glyphs};}';
const decode=new Function(ts.transpileModule(section,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return decode;')();
const folder='public/seoul-hdroads/';
const ix=JSON.parse(fs.readFileSync(folder+'index.json','utf8'));
const beta=-50.3401730246*Math.PI/180;
const su=(x,z)=>{x+=9022.847216;z+=855.533153;return [x*Math.cos(beta)+z*Math.sin(beta),-x*Math.sin(beta)+z*Math.cos(beta)].map(v=>Math.round(v*100)/100)};
let out={stripes:[],lines:[],glyphs:[]};
const near=([s,u])=>Math.abs(u)<14&&Math.abs(s)<69;
for(const k of ['-10_-1','-9_-1']){
 const b=zlib.gunzipSync(fs.readFileSync(folder+k+'.bin'));
 const r=decode(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),ix);
 for(const t of r.stripes)if(near(su(t.x,t.z)))out.stripes.push([...su(t.x,t.z),t.L,t.W]);
 for(const t of r.glyphs)if(near(su(t.x,t.z)))out.glyphs.push([ix.glyphs[t.k],...su(t.x,t.z)]);
 for(const t of r.runs){
   const points=Array.from(t.x,(x,i)=>su(x,t.z[i])).filter(near);
   if(points.length)out.lines.push([t.style,points[0],points.at(-1)]);
 }
}
console.log(JSON.stringify(out));
fs.writeFileSync('refs/street-review/naruteo-hd.json',JSON.stringify(out));
