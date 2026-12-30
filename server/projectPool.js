import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

// TS may hold a full program and its declaration files. Keep at most one such
// program resident across sessions and release it before admitting another.
const pending=[];
let running=false;
const indexes=new Map();
const maxIndexBytes=16*1024*1024;
let indexBytes=0;

export function memoryPlan(available,operation){
  const heavy=['references','diagnostics'].includes(operation);
  const ceiling=Math.min(heavy?3072:1536,Math.floor(available*0.42/128)*128);
  if(ceiling<512)throw Error('Insufficient available memory for project analysis. Retry after other work finishes.');
  const initial=Math.min(ceiling,heavy?2048:768);
  return {initial,ceiling};
}
function freeMiB(){
  const available=process.availableMemory?.()||os.freemem();
  return Math.floor(Math.min(os.freemem(),available)/1048576);
}
function remember(root,entries){
  if(!entries)return;
  const size=Buffer.byteLength(JSON.stringify(entries));
  if(indexes.has(root)){indexBytes-=indexes.get(root).size;indexes.delete(root)}
  if(size>maxIndexBytes)return;
  while(indexBytes+size>maxIndexBytes||indexes.size>=4){
    const key=indexes.keys().next().value;
    indexBytes-=indexes.get(key).size;
    indexes.delete(key);
  }
  indexes.set(root,{entries,size});
  indexBytes+=size;
}

function runWorker(root,args,signal,heapMiB,deadline){
  signal?.throwIfAborted();
  const indexed=['dependencies','tests','references','architecture'].includes(args.operation)&&!args.tests;
  const cacheKey=JSON.stringify([root,args.roots||[]]);
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./projectWorker.js',import.meta.url),{
      workerData:{root,args,index:indexed?indexes.get(cacheKey)?.entries:undefined},
      resourceLimits:{maxOldGenerationSizeMb:heapMiB}
    });
    const cancel=()=>finish(signal.reason||Error('Cancelled'));
    const timer=setTimeout(()=>finish(Error('Project analysis timed out. Use a narrower config or module.')),Math.max(1,deadline-Date.now()));
    let settled=false;
    async function finish(error,result){
      if(settled)return;
      settled=true;
      clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
      await worker.terminate().catch(()=>{});
      if(error)return reject(error);
      if(signal?.aborted)return reject(signal.reason);
      try{
        if(indexed)remember(cacheKey,result.index);
        resolve(result.data);
      }catch(e){reject(e)}
    }
    signal?.addEventListener('abort',cancel,{once:true});
    worker.once('message',msg=>finish(msg.error?Object.assign(Error(msg.error),{code:msg.code}):null,msg));
    worker.once('error',e=>finish(e));
    worker.once('exit',code=>{if(!settled)finish(Error('Analysis worker stopped ('+code+')'))});
  });
}
async function analyze({root,args,signal,enqueued}){
  const start=Date.now();
  const deadline=start+120000;
  const {initial,ceiling}=memoryPlan(freeMiB(),args.operation);
  let heapMiB=initial;
  for(;;){
    try{
      const data=await runWorker(root,args,signal,heapMiB,deadline);
      data.analysis={heapMiB,attempts:heapMiB===initial?1:2,waitMs:start-enqueued,elapsedMs:Date.now()-start};
      return data;
    }catch(e){
      if(e.code!=='ERR_WORKER_OUT_OF_MEMORY')throw e;
      const room=memoryPlan(freeMiB(),args.operation).ceiling;
      if(heapMiB!==initial||Math.min(room,ceiling)<=heapMiB||Date.now()>=deadline)
        throw Error('Project analysis exceeded '+heapMiB+' MiB. Run diagnostics per config or a smaller source scope.');
      heapMiB=Math.min(room,ceiling);
    }
  }
}
async function drain(){
  if(running)return;
  running=true;
  try{
    while(pending.length){
      const task=pending.shift();
      task.signal?.removeEventListener('abort',task.cancel);
      try{task.resolve(await analyze(task))}catch(e){task.reject(e)}
    }
  }finally{running=false}
}
export async function analyzeProject(root,args,signal){
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const task={root:path.resolve(root),args,signal,resolve,reject,enqueued:Date.now()};
    task.cancel=()=>{
      const i=pending.indexOf(task);
      if(i>=0)pending.splice(i,1);
      reject(signal.reason||Error('Cancelled'));
    };
    signal?.addEventListener('abort',task.cancel,{once:true});
    pending.push(task);
    void drain();
  });
}
