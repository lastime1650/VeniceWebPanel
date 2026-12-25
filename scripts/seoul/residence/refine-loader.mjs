// Local TypeScript decoder, without a browser or a network. Baseline keeps
// every earlier correction, bypassing only the two current registry passes.
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import ts from 'typescript';

export const read = path => JSON.parse(readFileSync(path,'utf8'));
export const base='refs/residence/city/refine-';
export function write(name,data) {
  mkdirSync('refs/residence/city',{recursive:true});
  writeFileSync(base+name+'.json',JSON.stringify(data)+'\n');
}
export function digest(key){
  return createHash('sha1').update(readFileSync('public/seoul-bld/'+key+'.bin')).digest('hex').slice(0,8);
}
export async function decoder(skipRefine=false, skipLocator=true) {
  registerHooks({
    resolve(spec, context, next) {
      if (spec.startsWith('.') && context.parentURL?.endsWith('.ts')) {
        const url = new URL(spec + '.ts',context.parentURL);
        if (existsSync(url)) return {url:url.href,shortCircuit:true};
      }
      return next(spec,context);
    },
    load(url,context,next) {
      if(!url.endsWith('.ts'))return next(url,context);
      for(const [name,skip] of [['registryLocator',skipLocator],['registryRefine',skipRefine]]){
        if(skip && url.endsWith('/'+name+'.ts'))return {format:'module',source:'export const '+name+'=t=>t;',shortCircuit:true};
      }
      const compilerOptions={target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext};
      return {format:'module',source:ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions}).outputText,shortCircuit:true};
    }
  });
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null}});
  globalThis.location={search:''};
  globalThis.fetch=async path=>{
    assert.match(path,/^\/seoul-(bld(-dong)?|ground|open-fac|residence)\//);
    const blob=readFileSync('public'+path.split('?')[0]);
    return {ok:true,arrayBuffer:()=>blob.buffer.slice(blob.byteOffset,blob.byteOffset+blob.byteLength),json:()=>JSON.parse(blob.toString())};
  };
  return import('../../../src/character/world/seoul/rapidBuildings.ts');
}
export function footprint(t,i){
  const rings=[];
  for(let j=t.ringStart[i];j<t.ringStart[i+1];j++)
    rings.push(Array.from(t.verts.subarray(t.vertStart[j]*2,t.vertStart[j+1]*2)));
  return rings;
}
export function record(t,i){
  return {key:t.key,index:i,h:t.h[i],base:t.minH[i],flags:t.flags[i],year:t.year[i],
    small:Array.from(t.small.subarray(i*8,i*8+8)),name:t.name[i]<0?null:t.names[t.name[i]],title:t.titles?.get(i)??null,
    center:[t.cx[i],t.cz[i]],rings:footprint(t,i)};
}
