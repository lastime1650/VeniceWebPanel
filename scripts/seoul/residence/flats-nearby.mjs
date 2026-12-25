// Project each household match onto the actual tile set and its neighbours.
import './runtime.mjs';
import fs from 'node:fs';
import {atomicWrite} from '../../render/atomic-write.mjs';
import {registerHooks} from 'node:module';
const root='refs/residence/city/',read=k=>JSON.parse(fs.readFileSync(k,'utf8'));
const hits=read(root+'flats-remaining.json');
const tiles=read('public/seoul-bld/index.json').tiles,labels=read('public/seoul-bld-dong/index.json').tiles;
const calls=new Map();
for(const {options}of hits)for(const {center:[x,z]}of options){
  for(let i=Math.floor((x-260)/1000);i<=Math.floor((x+260)/1000);i++){
    for(let j=Math.floor((z-260)/1000);j<=Math.floor((z+260)/1000);j++){
      const key=i+'_'+j;
      if(!tiles[key])continue;
      if(!calls.has(key))calls.set(key,[]);
      calls.get(key).push([x,z]);
    }
  }
}
// Always generate this input before the final supplementary pass.
registerHooks({load(u,c,next){
  if(u.endsWith('/registryLegacy.ts'))return {format:'module',shortCircuit:true,source:'export function registryLegacy(t){return t;}'};
  if(u.endsWith('/registryFlats.ts'))return {format:'module',shortCircuit:true,source:'export function registryFlats(t){return t;} export function applyBorder(){}'};
  return next(u,c);
}});
const {skylineTile}=await import('../../../src/character/world/seoul/rapidBuildings.ts');
const groups={},rows=[];
for(const [key,targets] of calls){
  const t=await skylineTile(key),digest=tiles[key][2];
  const d=labels[key]?.[0]===digest?labels[key][1]:{};
  groups[key]={n:t.n,digest,x:t.ox,z:t.oz};
  for(let i=0;i<t.n;i++){
    if(!Number.isFinite(t.cx[i])||!targets.some(([x,z])=>(t.cx[i]-x)**2+(t.cz[i]-z)**2<253**2))continue;
    const rings=[],s=Array.from(t.small.subarray(i*8,i*8+8));
    for(let j=t.ringStart[i];j<t.ringStart[i+1];j++)rings.push(Array.from(t.verts.subarray(t.vertStart[j]*2,t.vertStart[j+1]*2)));
    rows.push({key,i,x:t.cx[i],z:t.cz[i],name:t.names[t.name[i]]??'',kind:s[0],fl:s[2],h:t.h[i]/10,
      base:t.minH[i]/10,s,year:t.year[i],flags:t.flags[i],dong:d[i]??null,title:t.titles?.get(i),rings});
  }
}
await atomicWrite(root+'flats-nearby.json',JSON.stringify({groups,rows}));
console.log('Nearby',rows.length,calls.size);
