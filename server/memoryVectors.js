// Durable, rebuildable E5-small candidates. Only committed edits enqueue work.
// Keep 384 signed bytes per item. Final ranking uses the original model again.
import path from 'node:path';
import {exactScan,scanAsync,readerStatus} from './vectorScan.js';
import {setTimeout as delay} from 'node:timers/promises';
import {connect,rejectLinks,transaction} from './memoryIndex.js';
import {generation,modelPresent,packVectors} from './memorySemantic.js';

export const passage=m=>m.title+' '+m.tags.join(' ')+' '+m.content;
const eligible="kind IN ('user','assistant','steering')";
export function ensureVectors(db,archive=false){
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='e5_v1'").get())return;
  const source=archive?'parts':'facts';
  // The same SQLite transaction records edits, invalidates old embeddings and
  // queues missing rows. The partial index makes restarts independent of a cursor.
  db.exec(`CREATE TABLE e5_v1(n INTEGER PRIMARY KEY REFERENCES ${source}(n) ON DELETE CASCADE,
      vector BLOB CHECK(vector IS NULL OR length(vector)=384));
    CREATE INDEX e5_pending ON e5_v1(n) WHERE vector IS NULL;
    INSERT INTO e5_v1(n) SELECT n FROM ${source} ${archive?'WHERE '+eligible:''};
    CREATE TRIGGER e5_insert AFTER INSERT ON ${source} ${archive?'WHEN NEW.'+eligible:''}
      BEGIN INSERT INTO e5_v1(n) VALUES(NEW.n); END;`);
  if(!archive)db.exec(`CREATE TRIGGER e5_update AFTER UPDATE OF record ON facts
      BEGIN UPDATE e5_v1 SET vector=NULL WHERE n=NEW.n; END;`);
}
function withStore(file,write,fn){
  rejectLinks(path.dirname(file),true);
  if(!rejectLinks(file))return null;
  const db=connect(file,!write);
  try{
    db.exec('PRAGMA busy_timeout=500');
    return write?transaction(db,()=>fn(db)):fn(db);
  }finally{db.close()}
}
export function indexStats(file){
  return withStore(file,false,db=>db.prepare(`SELECT count(*) AS total,
    count(vector) AS ready FROM e5_v1`).get());
}
const locks=new Map();
export const indexStatus=()=>({indexVersion:1,searchVersion:4,indexing:locks.size,...readerStatus()});
export function scheduleIndex(file,archive=false){
  if(!modelPresent())return;
  const existing=locks.get(file);
  if(existing){existing.dirty=true;return}
  const job={dirty:true,gen:generation};
  locks.set(file,job);
  const text=archive?'SELECT body AS value FROM idx WHERE rowid=?':'SELECT record AS value FROM facts WHERE n=?';
  async function processBatches(){
    // Yield between batches, never hold a SQLite lock during inference.
    while(job.gen===generation&&modelPresent()){
      job.dirty=false;
      const rows=withStore(file,false,db=>{
        const next=db.prepare('SELECT n FROM e5_v1 WHERE vector IS NULL ORDER BY n DESC LIMIT 32').all();
        const get=db.prepare(text);
        return next.map(({n})=>({n,value:get.get(n)?.value})).filter(r=>r.value!=null);
      });
      if(!rows?.length)break;
      const bodies=rows.map(r=>archive?r.value:passage(JSON.parse(r.value)));
      const vectors=await packVectors(bodies);
      if(!vectors||job.gen!==generation)break;
      const ok=withStore(file,true,db=>{
        const get=db.prepare(text);
        const save=db.prepare('UPDATE e5_v1 SET vector=? WHERE n=? AND vector IS NULL');
        for(const [i,r] of rows.entries()){
          if(get.get(r.n)?.value===r.value)save.run(vectors[i],r.n);
        }
        return true;
      });
      if(!ok)break;
      await delay(15);
    }
  }
  job.done=delay(25).then(processBatches).catch(e=>{
    // Search remains usable. Pending rows are retried on the next save.
    console.warn('[memory] Local vector indexing deferred',e.code||e.name);
  }).finally(()=>{
    locks.delete(file);
    if(job.dirty&&job.gen===generation)scheduleIndex(file,archive);
  });
}
export async function drainIndex(file,archive=false){
  scheduleIndex(file,archive);
  while(locks.has(file))await locks.get(file).done;
  return indexStats(file);
}

export async function vectorNeighbors(file,query,scope={}){
  if(!modelPresent())return [];
  try{
    const max=withStore(file,false,db=>db.prepare('SELECT max(n) AS last FROM e5_v1').get()?.last);
    if(!max)return [];
    const packed=await packVectors([query.slice(-900)],true);
    if(!packed)return [];
    const q=new Int8Array(packed[0]);
    // Large scans have a deadline and run outside the request event loop.
    if(max>4096)return (await scanAsync(file,q,scope,undefined,!/\d/.test(query))).ids;
    return withStore(file,false,db=>exactScan(db,q,scope))||[];
  }catch{return []}
}
