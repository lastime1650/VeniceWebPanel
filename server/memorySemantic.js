// Optional, bounded local semantic reranking. A failed, congested or absent
// embedder always leaves lexical retrieval available. Never call a remote API.
import path from 'node:path';
import {variants,reconsider} from './memoryEvidence.js';
import {rankEvidence,passageWindow,canonical} from './memoryRanking.js';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';

const root=path.resolve(import.meta.dirname,'..');
const runner=path.join(root,'server','memoryEmbed.py');
const assets=path.join(root,'models','memory-e5');
export const modelPresent=()=>process.env.VENICE_LOCAL_MEMORY_VECTORS!=='0'&&
  [runner,path.join(assets,'tokenizer.json'),path.join(assets,'model_int8.onnx')].every(f=>fs.existsSync(f));
let worker=null,nextID=0,cooldown=0,idle;
const pending=new Map();
export function vectorStatus(){
  return {local:modelPresent(),running:!!worker,backoff:cooldown>Date.now(),pending:pending.size};
}
function stop(child,failed){
  if(worker!==child||!child)return;
  worker=null;
  clearTimeout(idle);
  if(failed)cooldown=Date.now()+60000;
  for(const p of pending.values()){clearTimeout(p.timer);p.resolve(null)}
  pending.clear();
  child.stdin.end();
  if(failed&&!child.killed)child.kill();
}
export let generation=0;
export function closeEmbedder(){generation++;stop(worker,false)}
function open(){
  if(worker)return worker;
  const child=spawn(process.env.VENICE_MEMORY_PYTHON||'python',['-I','-u',runner],{
    cwd:root,windowsHide:true,stdio:['pipe','pipe','ignore'],
    env:Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(?:path|systemroot|windir|temp|tmp|userprofile|localappdata|appdata|home|programfiles|programdata)$/i.test(k)))});
  worker=child;
  child.once('error',()=>stop(child,true));
  child.once('exit',()=>stop(child,true));
  child.stdin.on('error',()=>stop(child,true));
  const lines=createInterface({input:child.stdout});
  lines.on('line',line=>{
    if(worker!==child)return;
    try{
      const {id,scores}=JSON.parse(line),p=pending.get(id);
      if(!p||!Array.isArray(scores)||scores.length!==p.n||!scores.every(p.pack?x=>typeof x==='string'&&/^[a-zA-Z0-9+/]{512}$/.test(x):Number.isFinite))throw Error('Bad scores');
      clearTimeout(p.timer);pending.delete(id);p.resolve(scores);
      if(!pending.size)idle=setTimeout(()=>stop(child,false),120000);
    }catch{stop(child,true)}
  });
  return child;
}
export const semanticScores=(query,items)=>send(query,items,false);
export async function packVectors(items,isQuery=false){
  const data=await send(isQuery?'query':'',items,true);
  return data?.map(x=>Buffer.from(x,'base64'))||null;
}
async function send(query,items,pack){
  if(!pack&&!query?.trim()||!items.length||items.length>400||!modelPresent()||Date.now()<cooldown||pending.size>=6)return null;
  const cold=!worker;
  try{
    const child=open(),id=++nextID;
    clearTimeout(idle);
    return await new Promise(resolve=>{
      const timer=setTimeout(()=>stop(child,true),cold?8000:5000);
      pending.set(id,{n:items.length,timer,resolve,pack});
      child.stdin.write(JSON.stringify({id,pack,query:query.slice(-900),items:items.map(t=>t.slice(0,900))})+'\n');
    });
  }catch{return null}
}
// Preserve IDs and titles, then compare independent evidence from the text,
// domain terms, the semantic model and user-confirmed importance.
export async function fuse(query,lexical,candidates,options){
  const {key,body,limit,exact}=options;
  const unique=new Map(lexical.map(m=>[key(m),m]));
  const counts=new Map(),compact=!/\d/.test(query)&&limit<=48;
  for(const m of candidates){
    if(unique.has(key(m)))continue;
    if(compact){
      const family=canonical(body(m)),count=counts.get(family)||0;
      // Keep the nearest examples plus the original lexical results. Never
      // sample a numeric query or collapse the full browser listing.
      if(count>=4&&!exact(m))continue;
      counts.set(family,count+1);
    }
    unique.set(key(m),m);
    if(unique.size===400)break;
  }
  const pool=[...unique.values()].slice(0,400);
  if(!pool.length)return {items:[],semantic:false};
  const passages=pool.map(m=>passageWindow(body(m),query));
  const scores=options.dense===false?null:await semanticScores(query,passages);
  if(scores&&options.backgroundQuery&&scores.length>=5){
    // Captions like "landscape" can match nearly any photo request. Correct
    // their baseline affinity without admitting candidates below the raw floor.
    const background=await semanticScores(options.backgroundQuery,passages);
    if(background){
      const center=[...background].sort((a,b)=>a-b)[Math.floor(background.length/2)];
      for(let i=0;i<scores.length;i++){
        const correction=Math.max(-.025,Math.min(.025,(center-background[i])*.8));
        if(scores[i]>.77)scores[i]+=correction;
      }
    }
  }
  // A title can repeat the question without answering it. Compare the
  // content and title separately on a bounded shortlist before final ranking.
  if(scores&&options.content&&options.title&&query.trim().split(/\s+/).length>=3&&!/\d/.test(query)&&
     !lexical.some(m=>exact(m))){
    const top=scores.map((s,i)=>i).sort((a,b)=>scores[b]-scores[a]).slice(0,32);
    const selected=[...new Set([...top,...lexical.slice(0,10).map((_,i)=>i)])];
    const texts=selected.flatMap(i=>[passageWindow(options.content(pool[i]),query,460),options.title(pool[i])]);
    const separate=await semanticScores(query,texts);
    if(separate){
      for(const [j,i] of selected.entries())scores[i]=.45*scores[i]+.45*separate[j*2]+.10*separate[j*2+1];
    }
  }
  // A busy or unavailable local model must never cause recent, unrelated
  // items to appear as search results.
  const matches=scores?pool:lexical;
  const items=rankEvidence(query,matches,lexical,scores,options).slice(0,limit);
  const plan=options.retry&&variants(query);
  if(plan){
    const improved=await reconsider(query,plan,items,pool,lexical,scores,options,semanticScores);
    if(improved)return improved;
  }
  return {items,semantic:!!scores};
}

