// Photo vectors are rebuildable and stay in the existing per-session database.
// Revalidate the immutable segment before reading, never hold a DB across ONNX.
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {connect,rejectLinks,transaction} from './memoryIndex.js';
import {cachedVector,clipAvailable,imageVectors} from './visualEmbedding.js';
import {scanAsync} from './vectorScan.js';
import {readOriginal} from './photoMemory.js';

export function ensurePhotoIndex(db){
 db.exec(`CREATE TABLE IF NOT EXISTS photo_clip_v2(
   n INTEGER PRIMARY KEY REFERENCES parts(n) ON DELETE CASCADE,
   origin TEXT NOT NULL,code BLOB NOT NULL CHECK(length(code)=704));
   CREATE INDEX IF NOT EXISTS visual_parts ON parts(n) WHERE kind='photo';`);
}
export function saveCachedPhoto(db,n,p){
 const v=cachedVector(p.id);
 if(v)db.prepare('INSERT OR IGNORE INTO photo_clip_v2(n,origin,code) VALUES(?,?,?)').run(n,p.origin,v);
}
function using(file,write,fn){
 rejectLinks(path.dirname(file),true);
 if(!rejectLinks(file))return;
 const db=connect(file,!write);
 try{
   db.exec('PRAGMA busy_timeout=350');
   return transaction(db,()=>fn(db),!write);
 }finally{db.close()}
}
const jobs=new Map(),complete=new Map();
export const photoIndexJobs=()=>jobs.size;
export function cancelPhotos(file){complete.delete(file);const job=jobs.get(file);if(job){job.ac.abort();jobs.delete(file)}}
export function schedulePhotos(file,chain,head){
 if(!head||!clipAvailable())return Promise.resolve();
 if(complete.get(file)===head)return Promise.resolve();
 const prev=jobs.get(file);
 if(prev&&!prev.ac.signal.aborted){
   if(prev.head!==head){prev.head=head;prev.reset=true}
   return prev.done;
 }
 const job={head,ac:new AbortController()};
 jobs.set(file,job);
 job.done=(async()=>{
   await delay(12);
   const exists=using(file,false,db=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='photo_clip_v2'").get());
   if(!exists)using(file,true,ensurePhotoIndex);
   let before=Number.MAX_SAFE_INTEGER;
   const cache=new Map();
   while(!job.ac.signal.aborted){
     if(job.reset){before=Number.MAX_SAFE_INTEGER;job.reset=false}
     const active=job.head;
     const todo=using(file,false,db=>{
       const rows=db.prepare(chain+`SELECT p.n,p.segment,p.seq,idx.title AS id FROM parts p
         JOIN active a ON a.id=p.segment JOIN idx ON idx.rowid=p.n
         WHERE p.kind='photo' AND p.n<? AND NOT EXISTS(SELECT 1 FROM photo_clip_v2 v WHERE v.n=p.n)
         ORDER BY p.n DESC LIMIT 8`).all(active,before);
       if(!rows.length)return;
       before=rows.at(-1).n;
       return rows.map(r=>({...r,photo:readOriginal(db,chain,active,r,cache)})).filter(r=>r.photo);
     });
     if(!todo){
       if(complete.size>=512)complete.delete(complete.keys().next().value);
       complete.set(file,active);
       break;
     }
     if(!todo.length)continue;
     const codes=await imageVectors(todo.map(r=>r.photo),{background:true,signal:job.ac.signal});
     if(job.ac.signal.aborted||!codes.some(Boolean))break;
     if(active!==job.head)continue;
     using(file,true,db=>{
       const save=db.prepare(`INSERT OR IGNORE INTO photo_clip_v2(n,origin,code)
         SELECT n,?,? FROM parts WHERE n=? AND segment=? AND kind='photo'`);
       todo.forEach((r,i)=>{if(codes[i])save.run(r.photo.origin,codes[i],r.n,r.segment)});
     });
     await delay(8);
   }
 })().catch(e=>{if(!job.ac.signal.aborted)console.warn('[visual memory] deferred',e.code||e.name)})
   .finally(()=>{if(jobs.get(file)===job)jobs.delete(file)});
 return job.done;
}
export async function photoScores(file,chain,head,query,uploadsOnly){
 if(!head||!query)return new Map();
 try{
   if(complete.get(file)!==head){
     const work=schedulePhotos(file,chain,head);
     await Promise.race([work,delay(1800,null,{ref:false})]);
   }
   const r=await scanAsync(file,query,{head,uploadsOnly},'clip-v2');
   return new Map(r.ids.map((id,i)=>[id,r.scores[i]]));
 }catch{return new Map()}
}
