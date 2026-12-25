// Derived per-workspace lookup tables. Never create them on a read. Feedback
// is local, explicitly user-driven, revocable and separate from fact content.
import {digest,normalize} from './memoryIndex.js';
import {describeFact,integrateFacts,asOfMillis,historicalQuery} from './memoryRelations.js';
const ready=db=>!!db?.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='memory_keys_v4'").get();
const profileKey=profile=>profile===false?null:digest(String(profile||'local').normalize('NFKC').trim().slice(0,128)||'local');
const visible=(m,o)=>m&&(!o.category||o.category==='all'||o.category===m.category)&&(!o.pinnedOnly||m.pinned)&&(!o.unpinned||!m.pinned);
export function ensureGraph(db){
  if(ready(db))return;
  db.exec(`CREATE TABLE memory_keys_v4(n INTEGER PRIMARY KEY REFERENCES facts(n) ON DELETE CASCADE,facet TEXT);
    CREATE INDEX memory_facet_v4 ON memory_keys_v4(facet,n);
    CREATE INDEX memory_backfill_v4 ON memory_keys_v4(n) WHERE facet IS NULL;
    CREATE TABLE memory_edges_v4(n INTEGER REFERENCES facts(n) ON DELETE CASCADE,target TEXT NOT NULL,
      PRIMARY KEY(n,target));
    CREATE INDEX memory_reverse_v4 ON memory_edges_v4(target,n);
    CREATE TABLE memory_feedback_v4(profile TEXT NOT NULL,n INTEGER NOT NULL REFERENCES facts(n) ON DELETE CASCADE,
      revision INTEGER NOT NULL, signal REAL NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(profile,n));
    CREATE INDEX memory_interest_v4 ON memory_feedback_v4(profile,at DESC);
    INSERT INTO memory_keys_v4(n) SELECT n FROM facts;
    CREATE TRIGGER memory_key_insert_v4 AFTER INSERT ON facts BEGIN INSERT INTO memory_keys_v4(n) VALUES(NEW.n);END;
    CREATE TRIGGER memory_key_change_v4 AFTER UPDATE OF record ON facts BEGIN
      UPDATE memory_keys_v4 SET facet=NULL WHERE n=NEW.n;
      DELETE FROM memory_edges_v4 WHERE n=NEW.n;
      DELETE FROM memory_feedback_v4 WHERE n=NEW.n;
    END;`);
}
export function indexFact(db){
  const set=db.prepare('UPDATE memory_keys_v4 SET facet=? WHERE n=?');
  const edge=db.prepare('INSERT OR IGNORE INTO memory_edges_v4(n,target) VALUES(?,?)');
  return (n,m)=>{
    const {key,links}=describeFact(m);
    set.run(key,n);
    for(const link of links)edge.run(n,link.id);
  };
}
export function backfillGraph(db){
  const rows=db.prepare(`SELECT f.n,f.record FROM memory_keys_v4 k JOIN facts f USING(n)
    WHERE k.facet IS NULL ORDER BY k.n DESC LIMIT 512`).all();
  if(rows.length){
    const add=indexFact(db);
    for(const row of rows)add(row.n,JSON.parse(row.record));
  }
}
export function learn(db,profile,m,value){
  const key=profileKey(profile);
  if(!key)return;
  if(!value){db.prepare('DELETE FROM memory_feedback_v4 WHERE profile=? AND n=(SELECT n FROM facts WHERE id=?)').run(key,m.id);return}
  db.prepare(`INSERT OR REPLACE INTO memory_feedback_v4(profile,n,revision,signal,at)
    SELECT ?,n,?,?,? FROM facts WHERE id=?`).run(key,m.revision,value,Date.now(),m.id);
}
export function feedbackList(db,profile,ids){
  const key=profileKey(profile);
  if(!key||!ready(db)||!ids.length)return new Map();
  const rows=db.prepare(`SELECT f.id,x.signal,x.revision FROM facts f JOIN memory_feedback_v4 x USING(n)
    WHERE x.profile=? AND f.id IN (SELECT value FROM json_each(?)) AND abs(x.signal)=1`).all(key,JSON.stringify(ids));
  return new Map(rows.map(r=>[r.id,r]));
}
export function preferences(db,profile){
  const key=profileKey(profile);
  if(!key||!ready(db))return ()=>0;
  const examples=db.prepare(`SELECT f.record,x.signal,x.at,x.revision FROM memory_feedback_v4 x JOIN facts f USING(n)
    WHERE x.profile=? ORDER BY x.at DESC LIMIT 192`).all(key);
  const direct=new Map(),topics=new Map();
  const now=Date.now();
  const labels=m=>m.tags.filter(t=>!t.includes(':')).slice(0,8);
  for(const e of examples){
    const m=JSON.parse(e.record);
    if(e.revision!==m.revision)continue;
    const value=e.signal*Math.pow(.5,Math.max(0,now-e.at)/(90*86400000));
    direct.set(m.id,value);
    for(const tag of labels(m))topics.set(tag,(topics.get(tag)||0)+value);
  }
  return m=>{
    const personal=direct.get(m.id)||0;
    const related=labels(m).reduce((n,t)=>n+(topics.get(t)||0),0);
    return (personal<0 ? .051 : .029)*personal+.007*Math.tanh(related/2);
  };
}
// Starting at the search hits, follow the same narrow fact key and explicit
// source references. No inferred link can cross a workspace or visibility filter.
export function relatedFacts(db,seeds,o={}){
  if(!db||!seeds.length||!ready(db))return [];
  const byKey=db.prepare(`SELECT f.record FROM memory_keys_v4 k JOIN facts f USING(n)
    WHERE k.facet=? ORDER BY f.updated DESC LIMIT 12`);
  const incoming=db.prepare(`SELECT f.record FROM memory_edges_v4 e JOIN facts f USING(n)
    WHERE e.target=? ORDER BY f.updated DESC LIMIT 8`);
  const byID=db.prepare('SELECT record FROM facts WHERE id=?');
  const seen=new Set(seeds.map(m=>m.id)),out=[];
  const queue=seeds.slice(0,12).map(m=>[m,0]);
  const keys=new Set();
  for(let i=0;i<queue.length&&i<28&&out.length<24;i++){
    const [m,depth]=queue[i],f=describeFact(m);
    const rows=f.links.map(t=>byID.get(t.id)).filter(Boolean);
    rows.push(...incoming.all(m.id));
    if(!keys.has(f.key)){
      keys.add(f.key);
      rows.push(...byKey.all(f.key));
    }
    for(const row of rows){
      const other=JSON.parse(row.record);
      if(seen.has(other.id)||!visible(other,o))continue;
      seen.add(other.id);
      out.push(other);
      if(depth===0)queue.push([other,1]);
      if(out.length>=24)break;
    }
  }
  return out;
}
// Compute a read-time view. Never delete an original or silently resolve two
// conflicting claims lacking a scoped correction. Keep exact ID reads literal.
export function consolidate(list,query,limit,at=Date.now(),preserveAll=false){
  const all=[...new Map(list.map(m=>[m.id,m])).values()];
  if(!all.length)return [];
  const relations=integrateFacts(all,query,at);
  const history=historicalQuery(query),result=[],seen=new Set();
  const records=new Map(all.map(m=>[m.id,m]));
  const push=(m,depth=0)=>{
    if(!m||seen.has(m.id)||result.length>=limit||depth>3)return;
    seen.add(m.id);
    const row=relations.get(m.id);
    const same=row.links.find(x=>x.type==='same-content');
    const newer=row.links.find(x=>x.type==='superseded-by');
    if(!preserveAll&&!history&&!m.pinned&&m.id!==query){
      if(newer||same){push(records.get((newer||same).id),depth+1);return}
      if(row.status==='expired'||row.status==='future')return;
    }
    result.push(row.status==='current'&&!row.links.length?m:{...m,relation:row});
    if(depth>=2)return;
    for(const link of row.links){
      if(['possible-conflict','cites-cause','requires','superseded-by','unverified-replacement'].includes(link.type)||
        history&&['cited-by','revises','related'].includes(link.type))push(records.get(link.id),depth+1);
    }
  };
  for(const m of all)push(m);
  return result.slice(0,limit);
}
export function snapshotFacts(db,options,limit){
  const at=asOfMillis(options.asOf);
  if(!db||at==null)return [];
  const q=normalize(options.query);
  if(!q||q.length>180)throw Error('과거 조회에는 메모리 ID나 짧은 검색어가 필요합니다.');
  const exact=db.prepare('SELECT id FROM facts WHERE id=?').get(options.query);
  const cond=exact?' WHERE id=?':'';
  const sql=`WITH history AS (
    SELECT id,record FROM facts${cond} UNION ALL SELECT id,record FROM versions${cond}
  ), ranked AS (
    SELECT record,row_number() OVER(PARTITION BY id ORDER BY json_extract(record,'$.revision') DESC) AS pos
    FROM history WHERE julianday(json_extract(record,'$.updatedAt'))<=julianday(?)
  ) SELECT record FROM ranked WHERE pos=1 ORDER BY julianday(json_extract(record,'$.updatedAt')) DESC`;
  const args=exact?[exact.id,exact.id]:[];
  const rows=[];
  for(const row of db.prepare(sql).iterate(...args,new Date(at).toISOString())){
    const m=JSON.parse(row.record);
    if(!visible(m,options)||!exact&&!normalize(m.title+' '+m.tags.join(' ')+' '+m.content).includes(q))continue;
    rows.push(m);
    if(rows.length>=Math.max(256,limit))break;
  }
  rows.sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt));
  return consolidate(rows,options.query,limit,at,true);
}
