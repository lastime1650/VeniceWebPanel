// Test the production predicates on the full inventory, prior to road/building filtering.
import {transformSync} from 'esbuild';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const source=fs.readFileSync('src/character/world/seoul/hdFacilities.ts','utf8');
const scope=source.slice(source.indexOf('const facCache ='),source.indexOf('interface ModelPart'));
const compiled=transformSync(scope,{loader:'ts',format:'cjs'}).code;
const base='public/seoul-hdroads/fac';
const tiles=new Set(fs.readdirSync(base).filter(k=>/^-?\d+_-?\d+\.json$/.test(k)).map(k=>k.slice(0,-5)));
const read=path=>JSON.parse(fs.readFileSync(path,'utf8'));
const api={exports:{}};
new Function('module','FAC_BASE','fetch',compiled)(api,base,async path=>({ok:true,json:()=>read(path)}));
const {treeSightIn,treeSightConflict}=api.exports;
const test=[{x:2,z:0,fx:0,fz:1,plate:true,reach:18}];
assert(treeSightConflict(test,2,17.5) && treeSightConflict(test,1,0));
assert(!treeSightConflict(test,2,-2) && !treeSightConflict(test,2,18.1) && !treeSightConflict(test,4,10));
const counts={tiles:tiles.size,plates:0,directional:0,trees:0,nearBase:0,inSight:0,crossCell:0,crossTile:0};
const cells=new Map(),size=200;
for(const file of tiles)for(const f of read(base+'/'+file+'.json').items){
  if(f.t!=='B1')continue;
  counts.plates++;
  if(f.hdg!=null)counts.directional++;
}
for(const key of read('public/seoul-trees/index.json').tiles){
  const {t}=read('public/seoul-trees/'+key+'.json');
  for(let i=0;i<t.length;i+=3){
    const x=t[i],z=t[i+1],k=Math.floor(x/size)+','+Math.floor(z/size);
    if(!cells.has(k))cells.set(k,[]);
    cells.get(k).push([x,z]);
  }
}
for(const [k,list] of [...cells.entries()].sort()){
  const [i,j]=k.split(',').map(Number);
  const plates=(await treeSightIn(tiles,i*size,j*size,size)).filter(p=>p.plate);
  for(const [x,z] of list){
    counts.trees++;
    const p=treeSightConflict(plates,x,z);
    if(!p)continue;
    if(Math.hypot(x-p.x,z-p.z)<1.5)counts.nearBase++;
    else counts.inSight++;
    const across=m=>Math.floor(x/m)!==Math.floor(p.x/m)||Math.floor(z/m)!==Math.floor(p.z/m);
    if(across(200))counts.crossCell++;
    if(across(1000))counts.crossTile++;
  }
}
assert.equal(counts.tiles,571);assert.equal(counts.trees,287635);
assert(counts.crossTile>0 && counts.inSight>0 && counts.nearBase>0);
fs.writeFileSync('refs/tier3/sight.json',JSON.stringify(counts,null,2));
console.log(counts);
