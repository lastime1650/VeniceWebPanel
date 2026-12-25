import fs from 'node:fs';
import {ensureGraph,indexFact,backfillGraph,learn,preferences,feedbackList,relatedFacts,consolidate,snapshotFacts} from './memoryGraph.js';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {ensureVectors,scheduleIndex} from './memoryVectors.js';
import {integrateFacts} from './memoryRelations.js';
import {connect,digest,expression,indexRow,indexSchema,normalize,rejectLinks,transaction} from './memoryIndex.js';

export const WORKSPACE_MEMORY_DIR='.venice';
export const memoryFilePath=ws=>path.join(path.resolve(ws),WORKSPACE_MEMORY_DIR,'memory.json');
export const memoryDatabasePath=ws=>path.join(path.resolve(ws),WORKSPACE_MEMORY_DIR,'memory.sqlite');
const categories=new Set(['preference','architecture','convention','bugfix','fact','workflow','skill']);
const schema=`CREATE TABLE config (key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE facts (
  n INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, titleKey TEXT NOT NULL, category TEXT NOT NULL,
  pinned INTEGER NOT NULL, updated TEXT NOT NULL, record TEXT NOT NULL);
CREATE INDEX byTitle ON facts(titleKey);
CREATE INDEX recent ON facts(pinned DESC,updated DESC,n DESC);
CREATE INDEX category ON facts(category,pinned DESC,updated DESC,n DESC);
CREATE TABLE versions (id TEXT NOT NULL,revision INTEGER NOT NULL,record TEXT NOT NULL,
  PRIMARY KEY(id,revision), FOREIGN KEY(id) REFERENCES facts(id) ON DELETE CASCADE);
${indexSchema}; PRAGMA user_version=1;`;

export function cleanMemoryItem(m){
  if(!m||typeof m.id!=='string'||!m.id||typeof m.title!=='string'||!m.title.trim()||typeof m.content!=='string'||!m.content.trim())return null;
  const created=m.createdAt||new Date().toISOString();
  return {id:m.id,category:categories.has(m.category)?m.category:'fact',title:m.title.trim(),content:m.content.trim(),
    tags:Array.isArray(m.tags)?m.tags.map(String):[],pinned:!!m.pinned,source:m.source==='user'?'user':'agent',
    createdAt:String(created),updatedAt:String(m.updatedAt||created),revision:1};
}
const fingerprints=new Map();
function legacyHash(file,st){
  if(!st)return '-';
  const signature=[st.size,st.mtimeMs,st.ctimeMs,st.ino].join(':');
  const prev=fingerprints.get(file);
  if(prev?.signature===signature)return prev.hash;
  const hash=digest(fs.readFileSync(file));
  if(fingerprints.size>64)fingerprints.clear();
  fingerprints.set(file,{signature,hash});
  return hash;
}
function insertStatements(db,graph=true){
  const project=graph?indexFact(db):null;
  const add=db.prepare('INSERT INTO facts(id,titleKey,category,pinned,updated,record) VALUES(?,?,?,?,?,?)');
  const idx=db.prepare('INSERT INTO idx(rowid,title,tags,body,features) VALUES(?,?,?,?,?)');
  return m=>{
    const {lastInsertRowid:n}=add.run(m.id,normalize(m.title),m.category,+m.pinned,m.updatedAt,JSON.stringify(m));
    indexRow(idx,n,m.title,m.tags.join(' ')+' '+m.category,m.content);
    project?.(n,m);
  };
}
function init(db,file,signature,graph){
  let items=[];
  if(signature!=='-'){
    const bytes=fs.readFileSync(file);
    if(digest(bytes)!==signature)throw Error('이관 중 원본 메모리가 달라졌습니다.');
    try{
      const data=JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''));
      const rows=Array.isArray(data)?data:data.memories;
      if(!Array.isArray(rows)||(!Array.isArray(data)&&data.version!=null&&data.version!==1))throw Error();
      items=rows.map(cleanMemoryItem);
      if(items.some(x=>!x)||new Set(items.map(x=>x.id)).size!==items.length)throw Error();
    }catch{throw Error('memory.json을 읽을 수 없습니다. 원본을 유지했습니다. 복구한 뒤 다시 시도하세요.')}
  }
  db.exec(schema);
  db.prepare("INSERT INTO config VALUES('legacy',?)").run(signature);
  if(graph)ensureGraph(db);
  const add=insertStatements(db,graph);
  for(const m of items.reverse())add(m);
}
// Read-only lookups of a legacy folder never create a database or change project files.
// The first authorized change imports it under the same transaction as the change.
function access(ws,write,fn){
  const root=path.resolve(String(ws||''));
  if(!ws||!fs.statSync(root,{throwIfNoEntry:false})?.isDirectory()){
    if(write)throw Error('작업 폴더를 확인하세요.');
    return fn(null,root);
  }
  const file=memoryFilePath(root),folder=path.dirname(file),store=memoryDatabasePath(root);
  rejectLinks(folder,true);
  const legacy=legacyHash(file,rejectLinks(file)),exists=rejectLinks(store);
  if(!write&&!exists&&legacy==='-')return fn(null,root);
  if(write){
    fs.mkdirSync(folder,{recursive:true});
    const ignore=path.join(folder,'.gitignore');
    if(!fs.existsSync(ignore))fs.writeFileSync(ignore,'# Venice Studio local memory\n*\n',{flag:'wx'});
  }
  const transient=!write&&!exists;
  const temp=write&&!exists?store+'.'+randomUUID()+'.tmp':null;
  let value;
  try{
    const db=connect(transient?':memory:':temp||store,!write&&!transient);
    try{
      value=transaction(db,()=>{
        const version=db.prepare('PRAGMA user_version').get().user_version;
        if(version===0&&(transient||temp)&&!db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get())init(db,file,legacy,write);
        else if(version!==1||db.prepare("SELECT value FROM config WHERE key='legacy'").get()?.value!==legacy)
          throw Error('메모리 저장소 형식 또는 이관한 JSON 원본이 달라졌습니다. 두 파일을 보존하고 변경을 확인하세요.');
        if(write){ensureVectors(db);ensureGraph(db);backfillGraph(db)}
        return fn(db,root);
      },!write&&!transient);
    }finally{db.close()}
    if(temp){
      if(legacyHash(file,rejectLinks(file))!==legacy)throw Error('이관 중 원본 메모리가 달라졌습니다.');
      // Publish a fully committed database without replacing another writer.
      fs.linkSync(temp,store);
    }
    if(write)scheduleIndex(store);
    return value;
  }finally{if(temp&&fs.existsSync(temp))fs.unlinkSync(temp)}
}
const record=r=>r?JSON.parse(r.record):null;
function select(db,{category,query,pinnedOnly=false,unpinned=false,limit=100,offset=0,omitIds}={}){
  if(!db)return [];
  const cond=[],args=[];
  if(category&&category!=='all'){cond.push('f.category=?');args.push(category)}
  if(pinnedOnly)cond.push('f.pinned=1');
  if(unpinned)cond.push('f.pinned=0');
  if(omitIds?.length){
    cond.push('f.id NOT IN (SELECT value FROM json_each(?))');
    args.push(JSON.stringify(omitIds.slice(0,10)));
  }
  const q=normalize(query),match=expression(q);
  const n=Math.max(1,Math.min(10000,Math.trunc(Number(limit)||100))),skip=Math.max(0,Math.trunc(Number(offset)||0));
  if(q){
    const direct=db.prepare('SELECT * FROM facts WHERE id=?').get(String(query).trim());
    if(direct&&!skip&&(!pinnedOnly||direct.pinned)&&(!unpinned||!direct.pinned)&&(!category||category==='all'||category===direct.category))return [record(direct)];
    if(!match)return [];
    cond.push('idx MATCH ?');args.push(match);
  }
  const from=q?'idx JOIN facts f ON f.n=idx.rowid':'facts f';
  const where=cond.length?' WHERE '+cond.join(' AND '):'';
  const rank=q?'(f.titleKey=?) DESC,bm25(idx,9,5,1,0.55),':'';
  if(q)args.push(q);
  return db.prepare(`SELECT f.record FROM ${from}${where} ORDER BY ${rank}f.pinned DESC,f.updated DESC,f.n DESC LIMIT ? OFFSET ?`).all(...args,n,skip).map(record);
}
export function listMemories({workspace,...opts}={}){
  if(!workspace)return [];
  return access(workspace,false,(db,root)=>select(db,opts).map(x=>({...x,workspace:root})));
}
export function denseRecords({workspace,pinnedOnly,unpinned,category},ns){
  if(!ns.length)return [];
  return access(workspace,false,(db,root)=>{
    if(!db)return [];
    const one=db.prepare('SELECT record FROM facts WHERE n=?');
    return ns.map(n=>record(one.get(n))).filter(m=>m&&(!pinnedOnly||m.pinned)&&(!unpinned||!m.pinned)&&
      (!category||category==='all'||category===m.category)).map(m=>({...m,workspace:root}));
  });
}
export function currentRecords(workspace,ids){
  return access(workspace,false,(db,root)=>{
    if(!db)return [];
    const one=db.prepare('SELECT record FROM facts WHERE id=?');
    return ids.map(id=>record(one.get(id))).filter(Boolean).map(m=>({...m,workspace:root}));
  });
}
export function loadWorkspaceMemories(workspace){
  if(!workspace)return [];
  return access(workspace,false,db=>db?db.prepare('SELECT record FROM facts ORDER BY n DESC').all().map(record):[]);
}
// Pinned memories sent with every request. Beyond the budget the highest-priority pins that fit are sent
// (user pins before agent pins, newest first) and the rest is counted in `omittedPins`, never an error:
// an oversized pin set must not block every request of the folder.
export const PINNED_BUDGET=120000;
// Pins the agent itself may create; beyond this a memory the agent asks to pin is stored unpinned.
export const AGENT_PIN_LIMIT={entries:8,chars:16000};
function pinsWithinBudget(pins,budget=PINNED_BUDGET){
  const order=[...pins.filter(m=>m.source==='user'),...pins.filter(m=>m.source!=='user')];
  const keep=new Set();
  let used=0;
  for(const m of order){
    const size=JSON.stringify(m).length;
    if(used+size>budget)continue;
    used+=size;keep.add(m.id);
  }
  // Keep the usual order (recent first) for the ones that are sent
  return {sent:pins.filter(m=>keep.has(m.id)),omitted:pins.length-keep.size};
}
export function memorySelection(workspace,query,ranked){
  return access(workspace,false,db=>{
    if(!db)return {total:0,selected:[],omittedPins:0};
    const total=db.prepare('SELECT COUNT(*) AS n FROM facts').get().n;
    const pins=db.prepare('SELECT COUNT(*) AS n, SUM(length(record)) AS size FROM facts WHERE pinned=1').get();
    const allPinned=select(db,{pinnedOnly:true,limit:pins.n||1});
    const {sent:pinned,omitted:omittedPins}=pins.size>PINNED_BUDGET?pinsWithinBudget(allPinned):{sent:allPinned,omitted:0};
    const hits=ranked?ranked.map(m=>byID(db,m.id)).filter(m=>m&&!m.pinned).slice(0,10):query?select(db,{query,unpinned:true,limit:10}):[];
    const selected=[...pinned,...hits];
    if(hits.length<4){
      for(const m of select(db,{unpinned:true,limit:6})){
        if(selected.length>=pinned.length+4)break;
        if(!hits.some(x=>x.id===m.id))selected.push(m);
      }
    }
    const more=relatedFacts(db,selected);
    const merged=consolidate([...selected,...more],query,selected.length+more.length);
    const live=new Map(merged.map(m=>[m.id,m]));
    return {total,omittedPins,selected:[...pinned.map(m=>live.get(m.id)||m),...merged.filter(m=>!m.pinned).slice(0,10)]};
  });
}
function change(db,m,old){
  if(old){
    db.prepare('INSERT INTO versions VALUES(?,?,?)').run(old.id,old.revision,JSON.stringify(old));
    const {n}=db.prepare('SELECT n FROM facts WHERE id=?').get(old.id);
    db.prepare('UPDATE facts SET titleKey=?,category=?,pinned=?,updated=?,record=? WHERE n=?').run(
      normalize(m.title),m.category,+m.pinned,m.updatedAt,JSON.stringify(m),n);
    db.prepare('DELETE FROM idx WHERE rowid=?').run(n);
    indexRow(db.prepare('INSERT INTO idx(rowid,title,tags,body,features) VALUES(?,?,?,?,?)'),n,m.title,m.tags.join(' ')+' '+m.category,m.content);
    indexFact(db)(n,m);
  }else insertStatements(db)(m);
}
function guard(old,source,revision){
  if(!old)throw Error('메모리를 찾을 수 없습니다.');
  if(source!=='user'&&(old.source==='user'||old.pinned))throw Error('사용자 또는 고정 메모리를 보호했습니다. 변경은 메모리 허브에서 직접 할 수 있습니다.');
  if(revision!=null&&old.revision!==revision)throw Error('기억이 변경되었습니다. 새로고침 후 확인해 주세요.');
}
const byID=(db,id)=>record(db.prepare('SELECT record FROM facts WHERE id=?').get(id));
export async function saveMemory({workspace,id,category,title,content,tags,pinned,source='agent',revision,profile}){
  title=String(title||'').trim();content=String(content||'').trim();
  if(!title||!content||title.length>140||content.length>8000)throw Error('메모리 제목은 1~140자, 내용은 1~8,000자입니다.');
  const labels=tags==null?null:[...new Set((Array.isArray(tags)?tags:String(tags).split(',')).map(normalize).filter(Boolean))];
  if(labels&&(labels.length>12||labels.some(t=>t.length>100)))throw Error('태그는 최대 12개, 각 100자 이하입니다.');
  return access(workspace,true,(db,root)=>{
    const same=db.prepare('SELECT record FROM facts WHERE titleKey=? LIMIT 2').all(normalize(title)).map(record);
    const old=id?byID(db,id):same[0];
    if(id||old)guard(old,source,revision);
    if(same.some(x=>x.id!==old?.id))throw Error('동일한 제목이 여러 개입니다. 제목을 구분해 주세요.');
    if(source==='user'&&!id&&old)throw Error('같은 제목이 있습니다. 해당 기억의 수정 버튼을 사용하세요.');
    const now=new Date().toISOString();
    const item={id:old?.id||'mem_'+randomUUID(),category:categories.has(category)?category:old?.category||'fact',
      title,content,tags:labels??old?.tags??[],pinned:typeof pinned==='boolean'?pinned:!!old?.pinned,
      source:source==='user'?'user':'agent',createdAt:old?.createdAt||now,updatedAt:now,revision:(old?.revision||0)+1};
    // Pins the agent creates are capped (AGENT_PIN_LIMIT); beyond that the memory is stored unpinned
    let pinLimited=false;
    if(item.pinned&&source!=='user'){
      const agentPins=db.prepare('SELECT record FROM facts WHERE pinned=1').all().map(record)
        .filter(m=>m.source!=='user'&&m.id!==item.id);
      const chars=agentPins.reduce((n,m)=>n+m.title.length+m.content.length,0);
      if(agentPins.length>=AGENT_PIN_LIMIT.entries||chars+title.length+content.length>AGENT_PIN_LIMIT.chars){
        item.pinned=false;
        pinLimited=true;
      }
    }
    change(db,item,old);
    if(source==='user')learn(db,profile,item,item.pinned ? .8 : old ? .52 : .32);
    return {item:{...item,workspace:root},updated:!!old,...(pinLimited?{pinLimited:true,
      note:`에이전트가 고정할 수 있는 메모리는 ${AGENT_PIN_LIMIT.entries}개·${AGENT_PIN_LIMIT.chars.toLocaleString()}자까지라 고정하지 않고 저장했습니다.`}:{})};
  });
}
export async function deleteMemory(id,workspace,source='agent',revision){
  return access(workspace,true,db=>{
    const old=byID(db,id);
    if(!old)return {deleted:false};
    guard(old,source,revision);
    db.prepare('DELETE FROM idx WHERE rowid=(SELECT n FROM facts WHERE id=?)').run(id);
    db.prepare('DELETE FROM facts WHERE id=?').run(id);
    return {deleted:true};
  });
}
export async function togglePinMemory(id,workspace,revision,profile){
  return access(workspace,true,(db,root)=>{
    const old=byID(db,id);
    guard(old,'user',revision);
    const m={...old,pinned:!old.pinned,updatedAt:new Date().toISOString(),revision:old.revision+1};
    change(db,m,old);learn(db,profile,m,m.pinned ? .8 : 0);return {...m,workspace:root};
  });
}
export function memoryAnnotations(workspace,items,profile){
  if(!items.length||!workspace)return items;
  return access(workspace,false,db=>{
    const extra=relatedFacts(db,items);
    const relations=integrateFacts([...items,...extra]);
    const votes=feedbackList(db,profile,items.map(m=>m.id));
    return items.map(m=>{
      const vote=votes.get(m.id),row=relations.get(m.id);
      const feedback=vote?.revision===m.revision?(vote.signal>0?'useful':'irrelevant'):null;
      return {...m,feedback,...(row.links.length||row.status!=='current'?{relation:row}:{})};
    });
  });
}
export async function resumeMemoryGraph(workspace){
  const store=memoryDatabasePath(workspace);
  if(!rejectLinks(store))throw Error('기존 작업 폴더 메모리 데이터베이스가 필요합니다.');
  let pending,commits=0;
  do{
    // The write path indexes at most 512 older records per transaction.
    // Release the lock between batches so cancellation is resumable.
    pending=access(workspace,true,db=>!!db.prepare('SELECT 1 FROM memory_keys_v4 WHERE facet IS NULL LIMIT 1').get());
    commits++;
    if(pending)await new Promise(resolve=>setImmediate(resolve));
  }while(pending);
  return {commits,pending:false};
}
export function memoryPrior(workspace,profile){
  if(!workspace||!fs.existsSync(memoryDatabasePath(workspace))||profile===false)return ()=>0;
  return access(workspace,false,db=>preferences(db,profile));
}
export function memoryFeedback({workspace,id,revision,profile,signal}){
  const value=({useful:1,irrelevant:-1,clear:0})[signal];
  if(typeof value!=='number'||!Number.isSafeInteger(revision)||profile===false)throw Error('피드백과 현재 메모리 버전을 확인하세요.');
  return access(workspace,true,db=>{
    const m=byID(db,id);
    guard(m,'user',revision);
    learn(db,profile,m,value);
    return {id:m.id,revision:m.revision,signal};
  });
}
export function historicalMemories(options,limit){
  return access(options.workspace,false,(db,root)=>snapshotFacts(db,options,limit).map(m=>({...m,workspace:root})));
}
export function memoryView(options,hits,limit){
  const {workspace,query}=options;
  if(!workspace||!hits.length)return [];
  return access(workspace,false,(db,root)=>{
    if(!db)return [];
    const fetch=db.prepare('SELECT record FROM facts WHERE id=?');
    let seeds=hits.map(m=>record(fetch.get(m.id)));
    if(seeds.some((m,i)=>!m||m.revision!==hits[i].revision))seeds=select(db,{...options,limit});
    const direct=seeds.find(m=>m.id===query);
    const more=relatedFacts(db,seeds,options);
    if(direct){
      const relation=integrateFacts([...seeds,...more]).get(direct.id);
      return [{...direct,workspace:root,...(relation.links.length||relation.status!=='current'?{relation}:{})}];
    }
    return consolidate([...seeds,...more],query,limit,Date.now(),!!options.preserveAll).map(m=>({...m,workspace:root}));
  });
}
export function priorVersions(workspace,id){
  return access(workspace,false,db=>db?db.prepare('SELECT record FROM versions WHERE id=? ORDER BY revision DESC LIMIT 50').all(id).map(record):[]);
}
export function importLegacy(workspace,item){
  return access(workspace,true,db=>{
    if(db.prepare('SELECT 1 FROM facts WHERE id=? OR titleKey=?').get(item.id,normalize(item.title)))return false;
    change(db,item);return true;
  });
}
