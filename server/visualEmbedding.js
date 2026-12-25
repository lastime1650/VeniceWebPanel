// Bounded local CLIP inference. Only normalized preview bytes and plain search
// terms cross this pipe. No prompts, URLs, file names, API secrets or chat logs.
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {digest} from './memoryIndex.js';

const root=path.resolve(import.meta.dirname,'..'),script=path.join(root,'server','visualClip.py');
const weights=['vision_model_int8.onnx','model_quint8_avx2.onnx','model.safetensors','tokenizer.json']
 .map(n=>path.join(root,'models','visual-clip',n));
export const clipAvailable=()=>process.env.VENICE_LOCAL_VISUAL_VECTORS!=='0'&&fs.existsSync(script)&&weights.every(f=>fs.existsSync(f));
const cache=new Map(),queue=[];
let worker,current,idle,deadline,failedUntil=0;
export const clipStatus=()=>({local:clipAvailable(),running:!!worker,pending:queue.length+Number(!!current),
 backoff:Date.now()<failedUntil,dimensions:512,revision:2});
function stop(proc,failed){
 if(!proc||worker!==proc)return;
 clearTimeout(deadline);clearTimeout(idle);
 worker=null;proc.kill();
 if(failed)failedUntil=Date.now()+30000;
 current?.resolve(null);current=null;
 for(const item of queue.splice(0))item.resolve(null);
}
export function closeClip(){stop(worker,false);cache.clear()}
function start(){
 const proc=spawn(process.env.VENICE_MEMORY_PYTHON||'python',['-I','-u',script],{cwd:root,windowsHide:true,
   stdio:['pipe','pipe','ignore'],env:Object.fromEntries(Object.entries(process.env).filter(([k])=>
    /^(?:path|systemroot|windir|temp|tmp|userprofile|localappdata|appdata|home|programfiles|programdata)$/i.test(k)))});
 worker=proc;
 proc.once('error',()=>stop(proc,true));proc.once('exit',()=>stop(proc,true));proc.stdin.on('error',()=>stop(proc,true));
 createInterface({input:proc.stdout}).on('line',line=>{
   if(proc!==worker||!current)return;
   try{
     const {vectors,alternate}=JSON.parse(line);
     if(!Array.isArray(vectors)||vectors.length!==current.batch.length)throw Error('Unexpected visual result');
     const size=current.kind==='image'?704:512;
     const rows=vectors.map(v=>v?Buffer.from(v,'base64'):null);
     if(rows.some(r=>r&&r.length!==size))throw Error('Invalid visual embedding');
     if(current.kind==='recall'&&alternate&&rows[0])rows[0].alternate=String(alternate).slice(0,240);
     clearTimeout(deadline);current.resolve(rows);current=null;
     idle=setTimeout(()=>stop(proc,false),90000).unref();pump();
   }catch{stop(proc,true)}
 });
}
function pump(){
 if(current||!queue.length)return;
 clearTimeout(idle);
 if(!worker)start();
 const proc=worker;
 current=queue.shift();
 deadline=setTimeout(()=>stop(proc,true),12000);
 proc.stdin.write(JSON.stringify({kind:current.kind,batch:current.batch})+'\n');
}
function infer(kind,batch,background=false){
 if(!clipAvailable()||failedUntil>Date.now()||queue.length>=12)return Promise.resolve(null);
 return new Promise(resolve=>{
   const item={kind,batch,resolve,background};
   const i=background?-1:queue.findIndex(x=>x.background);
   if(i<0)queue.push(item);else queue.splice(i,0,item);
   pump();
 });
}
export async function textVector(query,recall=false){
 if(!query?.trim())return null;
 return (await infer(recall?'recall':'text',[query.trim().slice(0,320)]))?.[0]||null;
}
export function cachedVector(id){return cache.get(id)}
export async function imageVectors(photos,{background=false,signal}={}){
 if(!clipAvailable())return photos.map(()=>null);
 const fresh=new Map(),result=new Map();
 for(const p of photos){
   if(!p||typeof p.base64!=='string'||p.base64.length>65536||digest(Buffer.from(p.base64,'base64'))!==p.id)continue;
   if(cache.has(p.id))result.set(p.id,cache.get(p.id));
   else fresh.set(p.id,p.base64);
 }
 const entries=[...fresh];
 for(let i=0;i<entries.length&&!signal?.aborted;i+=8){
   const part=entries.slice(i,i+8);
   const vectors=await infer('image',part.map(([,value])=>value),background);
   if(!vectors)break;
   for(const [j,[id]] of part.entries())if(vectors[j]){
     result.set(id,vectors[j]);cache.set(id,vectors[j]);
     if(cache.size>2048)cache.delete(cache.keys().next().value);
   }
 }
 return photos.map(p=>result.get(p?.id)||null);
}
