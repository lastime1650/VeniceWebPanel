// Exercise the actual v4 decoder, clipping and the renderer's projection math in Node.
// Load the pure definitions without the browser-only world and facility imports.
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
const dir='src/character/world/seoul';
const hd=fs.readFileSync(dir+'/hdRoads.ts','utf8');
function between(a,b) {
  const i=hd.indexOf(a),j=hd.indexOf(b,i+1);
  assert(i>=0&&j>i,a+' '+b);
  return hd.slice(i,j);
}
const {outputFiles}=await build({
  stdin:{contents:`
    import * as THREE from 'three';
    import { pavementArrow } from './pavementGlyphs';
    import { drapeGround, subtractPaint } from './pavementGeometry';
    export * from './pavementGeometry';
    export * from './pavementData';
    const DECK_E=.85;
    ${between('const MAGIC =','let indexP:')}
    ${between('type Tri =','let paintMat:')}
    export {decode,Builder,paintRun,paintGlyph,paintRect,DRAW_GLYPHS};
  `,resolveDir:path.resolve(dir),loader:'ts'},bundle:true,write:false,minify:true,format:'esm'
});
const lib=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const {decode,Builder,paintRun,paintGlyph,paintRect,planeH,subtractPaint,tilePaint,ownerCoord,glyphPatch,stripePatch,intersectsLeg}=lib;
assert.deepEqual(subtractPaint([[0,3],[8,11]],[[.1,.2],[.15,.4],[1.5,8.5],[9,9.2]]),[[0,.1],[.4,1.5],[8.5,9],[9.2,11]]);
assert.deepEqual(subtractPaint([[10,20]],[[0,4]],10),[[14,20]]);
const leg={x:0,z:0,dx:1,dz:0,w:12,L:4};
assert(intersectsLeg(leg,{...leg,x:7,dx:0,dz:1}));
assert(!intersectsLeg(leg,{...leg,x:4.01}));
const ix=JSON.parse(fs.readFileSync('public/seoul-hdroads/index.json'));
const delta=JSON.parse(zlib.gunzipSync(fs.readFileSync('public/seoul-pavement/paint-v1.bin')));
assert.equal(delta.base,ix.base);assert.equal(delta.builtAt,ix.builtAt);
const expected=JSON.parse(fs.readFileSync('refs/pavement/stock.json')).counts;
const counts={tiles:0,patch:0,runs:0,glyphs:0,stripes:0,restored:0,restoredGlyphs:0,restoredStripes:0,removedStripes:0,heldGlyphs:0,arrows:0,triangles:0,projected:0,pieces:0,cuts:0,invalid:0,maxError:0};
const H=(x,z)=>.52*Math.cos(.51*x)+.67*Math.sin(.42*z)+.22*Math.sin(.33*(x-z));
const cover=JSON.parse(fs.readFileSync('public/seoul-cover/index.json')).tiles;
let plateStep=5;
const b=new Builder(H),c={r:1,g:1,b:1};
const tri=(p)=>{
  const [a,b,c]=p;
  counts.triangles++;
  const area=(b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]);
  if (!(area<0&&Number.isFinite(a[1]+b[1]+c[1])))counts.invalid++;
  if (counts.triangles%91!==0) return;
  const x=(a[0]+b[0]+c[0])/3, z=(a[2]+b[2]+c[2])/3, y=(a[1]+b[1]+c[1])/3;
  counts.projected++;
  counts.maxError=Math.max(counts.maxError,Math.abs(planeH(H,x,z,plateStep)+.115-y));
};
b.tri=tri;
const all=()=>true;
for (const k of Object.keys(ix.tiles).sort()){
  const raw=fs.readFileSync('public/seoul-hdroads/'+k+'.bin');
  const u=raw[0]===31?zlib.gunzipSync(raw):raw;
  const t=decode(u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength),ix);
  plateStep=k in cover?2.5:5;
  b.plateStep=plateStep;
  const q=tilePaint(delta,t);
  if(q)counts.patch++;
  counts.tiles++;
  function owner(m){
    const i=ownerCoord(m.x,t.i,1000),j=ownerCoord(m.z,t.j,1000);
    assert(Math.floor(i/1000)===t.i&&Math.floor(j/1000)===t.j);
    return i!==m.x||j!==m.z;
  }
  for (const [j,r]of t.runs.entries()){
    const cuts=q?.c[j];
    counts.runs++;
    if (cuts) counts.cuts+=cuts.length;
    // Keep the surveyed horizontal geometry. Exercise every stroke over the
    // same synthetic sharply folded ground including records normally on a deck.
    r.y.fill(NaN);
    paintRun(b,r,ix.styles[r.style],all,null,null,0,cuts,q?.e[j]);
  }
  for(const [i,s] of t.stripes.entries()){
    counts.stripes++;
    const m=stripePatch(s,q?.z[i]);
    if(!m){counts.removedStripes++;continue}
    if(owner(s)){counts.restored++;counts.restoredStripes++}
    m.y=NaN;paintRect(b,m,c);
  }
  for(const [i,s] of t.glyphs.entries()){
    counts.glyphs++;
    const m=glyphPatch(s,q?.a[i]);
    if(!m){counts.heldGlyphs++;continue}
    const kind=ix.glyphs[m.k];
    if(!lib.DRAW_GLYPHS.has(kind))continue;
    if(owner(s)){counts.restored++;counts.restoredGlyphs++}
    if(/^(537|538|543)/.test(kind))counts.arrows++;
    m.y=NaN;paintGlyph(b,m,kind,c);
  }
  if(counts.tiles%100===0)console.log(counts.tiles,counts.triangles,counts.invalid,counts.maxError);
}
assert.equal(counts.patch,Object.keys(delta.tiles).length);
for(const field of ['runs','stripes','glyphs'])assert.equal(counts[field],expected[field]);
assert.equal(counts.invalid,0);
assert(counts.maxError<.0001);
const checkRun=(x,z,dbl,dash,cuts)=>{
  const r={x,z,y:x.map(()=>NaN),s0:0};
  const one=new Builder(H),two=new Builder(H);
  one.plateStep=two.plateStep=dbl?2.5:5;
  const st={c:'w',dbl,w:.15,d1:dash,d2:null};
  for(const [o,test] of [[one,all],[two,x=>x<200],[two,x=>x>=200]])paintRun(o,r,st,test,null,null,0,cuts);
  assert(one.pos.length>0);
  const canon=arr=>{
    const tris=[];
    for(let k=0;k<arr.length;k+=9)tris.push(arr.slice(k,k+9).join(' '));
    return tris.sort();
  };
  assert.deepEqual(canon(one.pos),canon(two.pos));counts.pieces++;
};
for(let i=0;i<50;i++)for(const dbl of [false,true])for(const d of [null,[3,5]]){
  checkRun([195,199.7+i*.013,202,207],[8,9,8.5,9.5],dbl,d,[[1.55,1.8],[9.1,9.8]]);
}
fs.writeFileSync('refs/pavement/geometry.json',JSON.stringify(counts));
console.log(JSON.stringify(counts));
