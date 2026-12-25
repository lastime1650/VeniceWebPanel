// Local search over a single, already authorized SQLite file and scope.
// Cache numbers and compact vectors only. Callers re-fetch the current records
// and validate the branch / category / pin filter after each asynchronous scan.
import fs from 'node:fs';
import path from 'node:path';
import {Worker,workerData,parentPort} from 'node:worker_threads';
import {readOriginal} from './photoMemory.js';
import {scanPhotos} from './photoMetric.js';
import {connect,rejectLinks} from './memoryIndex.js';

const dims=384,keep=48,codeSize=dims/4,cacheLimit=128*1024*1024;
const levels=[-10,-3,3,10];
const active=`WITH RECURSIVE active(id) AS (
  SELECT ? UNION SELECT s.parent FROM segments s JOIN active a ON a.id=s.id WHERE s.parent IS NOT NULL
) `;
function select(scope){
  const args=[];
  let sql='SELECT v.n,v.vector FROM e5_v1 v';
  if(scope.head){
    sql=active+sql+' JOIN parts p ON p.n=v.n JOIN active a ON p.segment=a.id WHERE v.vector IS NOT NULL';
    if(scope.photosOnly)sql+=" AND p.kind='photo'";
    else sql+=" AND p.kind<>'photo'";
    args.push(scope.head);
  }else{
    sql+=' JOIN facts f ON f.n=v.n WHERE v.vector IS NOT NULL';
    if(scope.pinnedOnly)sql+=' AND f.pinned=1';
    if(scope.unpinned)sql+=' AND f.pinned=0';
    if(scope.category&&scope.category!=='all'){sql+=' AND f.category=?';args.push(scope.category)}
  }
  return {sql,args};
}
function stamp(file){
  rejectLinks(path.dirname(file),true);
  if(!rejectLinks(file))throw Error('Missing vector database');
  return [file,file+'-wal',file+'-journal'].map(f=>{
    const st=fs.statSync(f,{bigint:true,throwIfNoEntry:false});
    return st?[st.ino,st.mtimeNs,st.ctimeNs,st.size].join('/'):'-';
  }).join('|');
}
function insert(best,n,score){
  let k=best.length;
  if(k===keep&&score<=best[k-1].score)return;
  while(k&&score>best[k-1].score)k--;
  best.splice(k,0,{n,score});
  if(best.length>keep)best.pop();
}
function scoreRow(best,n,v,q){
  if(v?.byteLength!==dims)return;
  const bytes=new Int8Array(v.buffer,v.byteOffset,dims);
  let dot=0,len=0;
  for(let j=0;j<dims;j++){dot+=bytes[j]*q[j];len+=bytes[j]*bytes[j]}
  if(len)insert(best,n,dot/Math.sqrt(len));
}
export function exactScan(db,q,scope){
  const {sql,args}=select(scope),best=[];
  for(const {n,vector} of db.prepare(sql).iterate(...args))scoreRow(best,n,vector,q);
  return best.map(x=>x.n);
}
// For large corpora keep a two-bit scalar quantization of each normalized
// dimension. Recheck the shortlist with the original int8 vectors from SQLite.
function fill(db,scope,count,approximate){
  const stride=approximate?codeSize:dims;
  if(!count||count*(stride+16)>cacheLimit)return null;
  const bytes=new Int8Array(count*stride),ids=new Float64Array(count),norms=new Float64Array(count);
  const {sql,args}=select(scope);
  let rows=0;
  for(const {n,vector} of db.prepare(sql).iterate(...args)){
    if(rows===count)return null;
    if(vector?.byteLength!==dims)continue;
    const raw=new Int8Array(vector.buffer,vector.byteOffset,dims);
    const base=rows*stride;
    let len=0;
    if(!approximate){
      bytes.set(raw,base);
      for(let j=0;j<dims;j++)len+=raw[j]*raw[j];
    }else{
      for(let j=0;j<codeSize;j++){
        let code=0;
        for(let k=0;k<4;k++){
          const x=raw[4*j+k];
          const bin=x<0?(x< -6?0:1):(x>6?3:2);
          len+=levels[bin]*levels[bin];code|=bin<<(k*2);
        }
        bytes[base+j]=code;
      }
    }
    if(len){ids[rows]=n;norms[rows]=Math.sqrt(len);rows++}
  }
  return {bytes,ids,norms,rows,approximate};
}
// Preserve the unmodified nearest neighbours. When numeric templates crowd
// the first page, add representatives for other passages before reranking.
// Group codes are in-memory hints only and never remove a raw candidate.
function families(db,cache,ids){
  if(cache.groups||!ids.length||cache.rows>200000)return;
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='idx'").get())return;
  const code=(title,text)=>{
    const s=(title||'')+'\n'+(text||'');
    if(!/\d/.test(s))return 0;
    let h=2166136261;
    for(const ch of s.toLowerCase().replace(/\d+/g,'#'))h=Math.imul(h^ch.charCodeAt(0),16777619);
    return h||1;
  };
  const seen=new Set();
  for(const row of db.prepare('SELECT title,body FROM idx WHERE rowid IN (SELECT value FROM json_each(?))').iterate(JSON.stringify(ids))){
    const c=code(row.title,row.body);
    seen.add(c||-seen.size);
  }
  if(seen.size>=ids.length*.65)return;
  // Match IDs explicitly. Filtered scopes and partially built indexes can
  // have gaps. Reading the FTS content table sequentially avoids random IO.
  const groups=new Int32Array(cache.rows);
  const positions=new Map();
  for(let i=0;i<cache.rows;i++)positions.set(cache.ids[i],i);
  for(const row of db.prepare('SELECT rowid,title,body FROM idx').iterate()){
    const i=positions.get(row.rowid);
    if(i!=null)groups[i]=code(row.title,row.body);
  }
  cache.groups=groups;
}
function exactCached({bytes,ids,norms,rows,groups},q,diverse=false){
  const best=[],extras=[],clusters=diverse&&groups?new Map():null;
  for(let i=0,base=0;i<rows;i++,base+=dims){
    let dot=0;
    for(let j=0;j<dims;j++)dot+=bytes[base+j]*q[j];
    const score=dot/norms[i];
    insert(best,ids[i],score);
    if(clusters){
      const group=groups[i];
      if(!group)insert(extras,ids[i],score);
      else if(!clusters.has(group)||clusters.get(group).score<score)clusters.set(group,{n:ids[i],score});
    }
  }
  if(clusters)for(const {n,score} of clusters.values())insert(extras,n,score);
  return [...new Set([...best,...extras].map(x=>x.n))];
}
function shortlist({bytes,norms,ids,rows},q){
  const tbl=new Int16Array(codeSize*256);
  for(let j=0;j<codeSize;j++)for(let val=0;val<256;val++){
    let dot=0;
    for(let k=0;k<4;k++)dot+=levels[(val>>>(k*2))&3]*q[j*4+k];
    tbl[j*256+val]=dot;
  }
  // A bounded minimum heap. No result objects or vector copies per scan row.
  const capacity=Math.min(rows,Math.max(2048,Math.min(12000,Math.ceil(rows*.02))));
  const scores=new Float64Array(capacity),indices=new Uint32Array(capacity);
  let size=0;
  for(let i=0,base=0;i<rows;i++,base+=codeSize){
    let dot=0;
    for(let j=0;j<codeSize;j++)dot+=tbl[j*256+(bytes[base+j]&255)];
    const score=dot/norms[i];
    if(size===capacity&&scores[0]>=score)continue;
    let pos=0;
    if(size<capacity){
      pos=size++;
      while(pos>0){
        const parent=(pos-1)>>1;
        if(scores[parent]<=score)break;
        scores[pos]=scores[parent];indices[pos]=indices[parent];pos=parent;
      }
    }else{
      while(pos*2+1<size){
        let next=pos*2+1;
        if(next+1<size&&scores[next+1]<scores[next])next++;
        if(scores[next]>=score)break;
        scores[pos]=scores[next];indices[pos]=indices[next];pos=next;
      }
    }
    scores[pos]=score;indices[pos]=i;
  }
  return Array.from(indices,i=>ids[i]).sort((a,b)=>a-b);
}
function rerank(db,cache,q){
  const best=[],ids=shortlist(cache,q);
  for(const {n,vector} of db.prepare('SELECT n,vector FROM e5_v1 WHERE n IN (SELECT value FROM json_each(?)) ORDER BY n').iterate(JSON.stringify(ids))){
    scoreRow(best,n,vector,q);
  }
  return best.map(x=>x.n);
}
let cache=null;
function search({file,q,scope,mode,diverse}){
  if(mode==='photo-read-v2'){
    stamp(file);
    const db=connect(file,true),decoded=new Map();
    try{
      const photos=q.map(row=>readOriginal(db,active,scope.head,row,decoded));
      return {ids:[],photos,method:'photo-read'};
    }finally{db.close()}
  }
  if(mode==='clip-v2'){
    stamp(file);
    const db=connect(file,true);
    try{return scanPhotos(db,q,scope)}finally{db.close()}
  }
  const before=stamp(file),key=JSON.stringify([file,scope,mode,before]);
  if(cache?.key===key&&!cache.approximate&&(!diverse||cache.groups))return {ids:exactCached(cache,q,diverse),method:'exact-cache'};
  const db=connect(file,true);
  try{
    db.exec('PRAGMA busy_timeout=300');
    if(cache?.key!==key){
      cache=null;
      const n=db.prepare('SELECT count(*) AS n FROM e5_v1').get().n;
      const compact=mode==='compact'||(mode!=='exact'&&n>200000);
      cache=fill(db,scope,n,compact);
      if(cache)cache.key=key;
    }
    let ids=cache?(cache.approximate?rerank(db,cache,q):exactCached(cache,q,diverse)):exactScan(db,q,scope);
    if(diverse&&cache&&!cache.approximate&&!cache.groups){
      families(db,cache,ids);
      if(cache.groups)ids=exactCached(cache,q,true);
    }
    if(before!==stamp(file)){cache=null;return {ids:[],method:'changed'}}
    return {ids,method:!cache?'exact-stream':cache.approximate?'two-stage':'exact-cache'};
  }finally{db.close()}
}
if(workerData?.vectorReader===import.meta.url){
  parentPort.on('message',request=>{
    try{parentPort.postMessage(search(request))}
    catch{cache=null;parentPort.postMessage({ids:[],method:'error'})}
  });
}
const pool=new Set();
export const readerStatus=()=>({scanning:[...pool].filter(x=>x.busy).length,readers:pool.size});
function discard(slot){
  if(!pool.delete(slot))return;
  clearTimeout(slot.idle);
  slot.pending?.({ids:[],method:'unavailable'});
  void slot.worker.terminate();
}
export function closeReaders(){for(const slot of pool)discard(slot)}
function open(){
  const worker=new Worker(new URL(import.meta.url),{workerData:{vectorReader:import.meta.url},execArgv:[]});
  const slot={worker,busy:false};
  worker.on('message',answer=>slot.pending?.(answer));
  worker.once('error',()=>discard(slot));
  worker.once('exit',()=>discard(slot));
  pool.add(slot);
  return slot;
}
export function scanAsync(file,q,scope,mode=process.env.VENICE_MEMORY_EXACT==='1'?'exact':'auto',diverse=false){
  const key=JSON.stringify([file,scope,mode]);
  let slot=[...pool].find(s=>s.key===key&&!s.busy);
  if(!slot&&pool.size<2)slot=open();
  if(!slot)slot=[...pool].find(s=>!s.busy);
  if(!slot)return Promise.resolve({ids:[],method:'busy'});
  // A changed database is a cold read even if the worker was already open.
  const revision=stamp(file);
  const warm=slot.key===key&&slot.revision===revision;
  slot.revision=revision;slot.key=key;slot.busy=true;slot.worker.ref();clearTimeout(slot.idle);
  return new Promise(resolve=>{
    const deadline=setTimeout(()=>discard(slot),warm?3500:8000);
    slot.pending=answer=>{
      clearTimeout(deadline);
      slot.pending=null;slot.busy=false;slot.worker.unref();
      if(pool.has(slot))slot.idle=setTimeout(()=>discard(slot),60000).unref();
      resolve(answer);
    };
    try{slot.worker.postMessage({file,q,scope,mode,diverse})}
    catch{discard(slot)}
  });
}
