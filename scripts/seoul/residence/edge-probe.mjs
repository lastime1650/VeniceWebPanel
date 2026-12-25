// Run the actual HD generator with and without ONLY the class-2 mask.
// Both passes use one decoded data set. Every field node is compared.
import './runtime.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import path from 'node:path';
globalThis.fetch=async url=>{
  const p=path.resolve('public',String(url).split('?')[0].replace(/^\//,''));
  assert(p.startsWith(path.resolve('public')+path.sep));
  return fs.existsSync(p)?new Response(fs.readFileSync(p)):new Response(null,{status:404});
};
const dir='../../../src/character/world/seoul/';
import {registerHooks} from 'node:module';
import ts from 'typescript';
// Local diagnostic only. Expose the individual signed-field inputs in a separate process.
const [x=-3132,z=-8800]=process.argv.slice(2).map(Number);
const cell=(v,dx)=>Math.floor((v+dx)/200)*200;
const coordinates=new Set();
for(const dx of [-.3,.3])for(const dz of [-.3,.3]) coordinates.add([cell(x,dx),cell(z,dz)].join(','));
globalThis.checkInput=({x0,z0,N,inC,inW,cutWalk,jointC,dk,dW,dWB,dO,walk,carr,w,d,own,outer})=>{
  const k=(z-z0)*N+(x-x0);
  const q=Object.fromEntries(Object.entries({inC,inW,cutWalk,jointC,dk,dW,dWB,dO,w,d,own}).map(([key,a])=>[key,Math.round(a[k]*100000)/1e5]));
  console.log(x0,z0,N,k,JSON.stringify(q));
  const close=(name,polys)=>{
    for(const [shape,p] of polys.entries())for(const r of p){
      for(let a=0,b=r.length-2;a<r.length;b=a,a+=2){
        const ax=r[b]-x,az=r[b+1]-z,dx=r[a]-r[b],dz=r[a+1]-r[b+1];
        if(dx*dx+dz*dz<.0001)continue;
        const t=Math.min(1,Math.max(0,-(ax*dx+az*dz)/(dx*dx+dz*dz)));
        const dist=Math.hypot(ax+dx*t,az+dz*t);
        if(dist>1.3)continue;
        console.log(name,shape,...[r[b],r[b+1],r[a],r[a+1],dist].map(v=>+v.toFixed(3)));
      }
    }
  };
  close('walk',walk);close('carr',carr);
};
registerHooks({
  load(url,context,next){
    if(url.endsWith('/hdRoads.ts')){
      let text=fs.readFileSync(new URL(url),'utf8');
      const needle='if(rapidEnabledForPaving(x0,z0))await trimEstateWalk(x0,z0';
      assert(text.includes(needle));
      text=text.replace(needle,'globalThis.checkInput({x0:ox,z0:oz,N,inC,inW,cutWalk,jointC,dk,dW,dWB,dO,walk,carr,w,d,own,outer}); '+needle);
      return{format:'module',source:ts.transpileModule(text,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText,shortCircuit:true};
    }
    return next(url,context);
  }
});
const {hdStreetField}=await import(dir+'hdRoads.ts');
for(const c of coordinates)await hdStreetField(...c.split(',').map(Number));
