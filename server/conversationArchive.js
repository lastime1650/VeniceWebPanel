// Immutable segments. The session record points to the last committed segment.
// An interrupted write may leave an unreferenced segment, never a missing prefix.
import fs from 'node:fs';
import {ensurePhotoIndex,saveCachedPhoto,schedulePhotos,photoScores,cancelPhotos} from './photoIndex.js';
import {scanAsync} from './vectorScan.js';
import {textVector,imageVectors,clipAvailable} from './visualEmbedding.js';
import {originals,describe,archiveCandidates,readOriginal,selectPhotos} from './photoMemory.js';
import {ensureVectors,scheduleIndex,vectorNeighbors} from './memoryVectors.js';
import {fuse} from './memorySemantic.js';
import {expandQuery} from './memoryRanking.js';
import {ensureFacts,indexFacts,catchUpFacts,statementCandidates,consolidateStatements,statement} from './archiveFacts.js';
import {canRank} from './memoryRecall.js';
import path from 'node:path';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import {DATA_DIR,loadSessions,loadSettings,mutateSessions,bumpSessionRev,sessionWritesSettled,resolveApiKey} from './config.js';
import {connect,digest,expression,indexRow,indexSchema,rejectLinks,transaction} from './memoryIndex.js';
import {digestMessages,protectedLines,countText} from './conversationContext.js';
import {workState} from './archiveState.js';
import {pickBriefModel,summarizeArchive,fullTranscript,modelFacts} from './compactBrief.js';
import {readRows,eventsOf,ensureDecisionIndex,saveDecisions,backfillDecisions,
  decisionView,decisionContext,forgetDecisions,searchDecisions} from './decisionArchive.js';
import {decisionMatches,topicsOf,decisionEvent,shorten} from './memoryDecisions.js';

const folder=path.join(DATA_DIR,'conversation-memory');
const file=id=>path.join(folder,digest(String(id))+'.sqlite');
const scope=s=>JSON.stringify([s.mode||'chat',s.mode==='agent'?path.resolve(s.workspacePath||'.'):'']);
const one=db=>db.prepare('SELECT * FROM segments WHERE id=?');
const chain=`WITH RECURSIVE active(id) AS (
  SELECT ? UNION SELECT s.parent FROM segments s JOIN active a ON a.id=s.id WHERE s.parent IS NOT NULL
) `;
function use(s,write,fn){
  if(!s.id)throw Error('세션 식별자가 없습니다.');
  rejectLinks(folder,true);
  if(write)fs.mkdirSync(folder,{recursive:true});
  const target=file(s.id);
  if(!fs.existsSync(target)&&(!write||s.archive))throw Error('대화 보관 파일이 없습니다. 백업을 확인하세요.');
  const db=connect(target,!write);
  try{
    return transaction(db,()=>{
      if(write){
        if(!db.prepare('SELECT name FROM sqlite_master WHERE name=?').get('segments')){
          db.exec(`CREATE TABLE segments(id TEXT PRIMARY KEY,parent TEXT,scope TEXT NOT NULL,meta TEXT NOT NULL,raw BLOB NOT NULL);
            CREATE TABLE parts(n INTEGER PRIMARY KEY,segment TEXT NOT NULL,seq INTEGER,part INTEGER,kind TEXT,important TEXT);
            CREATE INDEX positions ON parts(segment,seq,part);
            CREATE INDEX constraints_idx ON parts(segment) WHERE important IS NOT NULL;
            ${indexSchema};`);
        }
        ensureVectors(db,true);
        ensureDecisionIndex(db);
        ensureFacts(db);
        // Model-written summaries of a segment (compactBrief.js). Derived data: the raw segment stays the source.
        db.exec('CREATE TABLE IF NOT EXISTS briefs(segment TEXT PRIMARY KEY,model TEXT,focus TEXT,text TEXT NOT NULL,at TEXT NOT NULL)');
      }
      if(s.archive&&db.prepare('SELECT scope FROM segments WHERE id=?').get(s.archive.id)?.scope!==scope(s))
        throw Error('대화 보관본과 현재 작업 폴더가 일치하지 않습니다.');
      return fn(db);
    },!write);
  }finally{db.close()}
}
// Automatic compaction works like Claude Code: only when the context the model actually received (the last
// request of the latest turn) reaches a token threshold. The session's own threshold (chat token menu or
// /compact <N>) wins over settings.autoCompactTokens; unset = the model's usable input limit (its window
// minus the 10% margin and the output reserve, as fitHistory counts it); 0 = never automatic. A threshold
// above that limit is capped to it. Message counts and tool OUTPUT sizes (never sent again) no longer
// count: they used to compact almost every agent turn.
export const AUTO_COMPACT_DEFAULT=200000;
export const usableContext=w=>w>0?Math.floor(w*.9)-Math.min(8192,Math.floor(w*.15)):0;
const lastWithUsage=s=>(s?.messages||[]).findLast(m=>m?.role==='assistant'&&m.usage);
export function contextOccupancy(s){
  const u=lastWithUsage(s)?.usage;
  return Number(u?.last_prompt_tokens)||Number(u?.prompt_tokens)||0;
}
const setValue=v=>v!==undefined&&v!==null&&v!==''&&Number.isFinite(Number(v));
export function autoCompactThreshold(s){
  const usable=usableContext(Number(lastWithUsage(s)?.usage?.context_limit)||0);
  const own=s?.autoCompactTokens,global=loadSettings().autoCompactTokens;
  const raw=setValue(own)?Number(own):setValue(global)?Number(global):usable;
  if(!(raw>0))return 0;
  return usable>0?Math.min(raw,usable):raw;
}
export function shouldArchive(s){
  const a=s.messages||[];
  // Already compacted right after this message (two save paths can end the same turn)
  if(s.archive?.lastId&&s.archive.lastId===a.at(-1)?.id)return false;
  // Stored photos only bloat the session file: move them into the archive
  if(a.length>40&&a.reduce((n,m)=>n+(Array.isArray(m.photos)?m.photos.reduce((b,x)=>b+(x?.base64?.length||0),0):0),0)>1500000)return true;
  const threshold=autoCompactThreshold(s);
  return threshold>0&&a.length>=4&&contextOccupancy(s)>=threshold;
}
// What a kept message costs in the next request: its text and the short tool trace (not tool outputs).
const keptCost=m=>countText(typeof m?.content==='string'?m.content:'')+(m?.toolTrace?countText(JSON.stringify(m.toolTrace)):0)+6;
export function keepTokensFor(automatic,s){
  const n=Number(loadSettings().compactKeepTokens);
  if(Number.isFinite(n)&&n>=1000)return n;
  if(!automatic)return 12000;
  // Automatic: keep 25% of the threshold as original recent conversation (24k-250k)
  const t=autoCompactThreshold(s)||AUTO_COMPACT_DEFAULT;
  return Math.min(250000,Math.max(24000,Math.floor(t*.25)));
}
export function archiveSession(s,automatic=false,opts={}){
  const a=s.messages||[];
  // trigger:false = the caller already decided (tests replaying the former size rule)
  if(automatic&&opts.trigger!==false&&!shouldArchive(s))return false;
  if(a.length<4){if(automatic)return false;throw Error('원문 두 차례 이상을 저장한 뒤 압축할 수 있습니다.')}
  // Kept as original: at most a third of the messages, up to 12 (manual) or 200 (automatic; was 32, far less
  // than the token budget below allows once a long context is compacted), then within keepTokens.
  let cut=a.length-Math.min(automatic?200:12,Math.max(2,Math.floor(a.length/3)));
  while(cut>0&&a[cut].role!=='user')cut--;
  // The kept tail must also fit a token budget: archive whole older turns until it does,
  // but always keep the latest user request and everything after it.
  const lastUser=a.findLastIndex(m=>m?.role==='user');
  const keepTokens=Number(opts.keepTokens)>0?Number(opts.keepTokens):keepTokensFor(automatic,s);
  const suffix=new Array(a.length+1).fill(0);
  for(let i=a.length-1;i>=0;i--)suffix[i]=suffix[i+1]+keptCost(a[i]);
  while(cut>0&&cut<lastUser&&suffix[cut]>keepTokens){
    let next=cut+1;
    while(next<lastUser&&a[next].role!=='user')next++;
    cut=next;
  }
  if(cut<1){if(automatic)return false;throw Error('최근 요청을 보존할 수 있도록 대화를 더 진행해 주세요.')}
  const older=a.slice(0,cut);
  const raw=JSON.stringify(older);
  const parent=s.archive?.id||null;
  const id=digest(JSON.stringify([scope(s),parent,raw]));
  const before=s.archive?.total||0;
  const usage={prompt_tokens:0,completion_tokens:0,total_tokens:0,...s.archive?.usage};
  for(const m of older)for(const k of Object.keys(usage))usage[k]+=Number(m.usage?.[k])||0;
  const meta={id,total:before+cut,size:cut,usage,summary:digestMessages(older,before),at:new Date().toISOString(),lastId:a.at(-1)?.id||null};
  const saved=use(s,true,db=>{
    backfillDecisions(db,chain,parent);
    catchUpFacts(db,chain,parent);
    // Work state of everything archived so far: this segment continues its parent's state
    let parentState=null;
    if(parent){try{parentState=JSON.parse(one(db).get(parent)?.meta||'{}').state||null}catch{}}
    meta.state=workState(older,before,parentState);
    const existing=one(db).get(id);
    if(existing){
      if(inflateRawSync(existing.raw).toString()!==raw)throw Error('저장된 대화 해시가 달라졌습니다.');
      saveDecisions(db,id,eventsOf(older,before));
      indexFacts(db,id,2048);
      return JSON.parse(existing.meta);
    }
    const packed=deflateRawSync(raw,{level:3});
    db.prepare('INSERT INTO segments VALUES(?,?,?,?,?)').run(id,parent,scope(s),JSON.stringify(meta),packed);
    const insert=db.prepare('INSERT INTO parts(segment,seq,part,kind,important) VALUES(?,?,?,?,?)');
    const idx=db.prepare('INSERT INTO idx(rowid,title,tags,body,features) VALUES(?,?,?,?,?)');
    let queuePhoto;
    for(let i=0;i<older.length;i++){
      let part=0;
      for(const [kind,body] of readRows(older[i])){
        const rule=kind==='steering'?body:kind==='user'?protectedLines(body):'';
        for(let p=0;p<body.length;p+=1200){
          const row=insert.run(id,before+i+1,part++,kind,p===0&&rule?rule:null);
          indexRow(idx,row.lastInsertRowid,'','',body.slice(Math.max(0,p-60),p+1200));
        }
      }
      for(const p of originals(older[i])){
        const n=insert.run(id,before+i+1,part++,'photo',null).lastInsertRowid;
        indexRow(idx,n,p.id,p.origin,describe(p));
        if(!queuePhoto)ensurePhotoIndex(db);
        saveCachedPhoto(db,n,p);
        queuePhoto??=db.prepare('INSERT OR IGNORE INTO e5_v1(n) VALUES(?)');
        queuePhoto.run(n);
      }
    }
    saveDecisions(db,id,eventsOf(older,before));
    indexFacts(db,id,4096);
    if(inflateRawSync(one(db).get(id).raw).toString()!==raw)throw Error('원문 저장을 확인하지 못했습니다.');
    return meta;
  });
  scheduleIndex(file(s.id),true);
  if(older.some(m=>m.photos?.length))void schedulePhotos(file(s.id),chain,saved.id);
  s.messages=a.slice(cut);
  s.archive=saved;
  s.memoryRev=(s.memoryRev||0)+1;
  return true;
}
export function restoreSession(s){
  if(!s.archive)throw Error('복원할 원문이 없습니다.');
  const {prefix,previous}=use(s,false,db=>{
    const row=one(db).get(s.archive.id);
    const raw=inflateRawSync(row.raw).toString();
    if(digest(JSON.stringify([scope(s),row.parent,raw]))!==row.id)throw Error('원문 무결성 검사 실패');
    const previous=row.parent?JSON.parse(one(db).get(row.parent).meta):undefined;
    const brief=previous?readBrief(db,previous.id):null;
    if(previous&&brief)previous.brief={model:brief.model,at:brief.at,text:brief.text};
    return {prefix:JSON.parse(raw),previous};
  });
  s.messages=prefix.concat(s.messages||[]);
  s.archive=previous;
  s.memoryRev=(s.memoryRev||0)+1;
}
export function autoArchive(s){
  try{return archiveSession(s,true)}catch(e){
    console.warn('[archive] Kept original conversation',e.message);
    return false;
  }
}
function lookup(db,id,query,limit){
  const ref=/^#(\d{1,10})(?:\.(\d{1,6}))?$/.exec(String(query).trim());
  if(ref)return db.prepare(chain+`SELECT p.seq,p.kind,p.part,idx.body AS text FROM parts p JOIN idx ON idx.rowid=p.n JOIN active ON p.segment=active.id
    WHERE p.seq=? AND p.part>=? ORDER BY p.part LIMIT ?`).all(id,Number(ref[1]),Number(ref[2])||0,limit);
  const match=expression(query);
  if(!match)return [];
  return db.prepare(chain+`SELECT p.seq,p.kind,p.part,idx.body AS text FROM idx JOIN parts p ON idx.rowid=p.n
    JOIN active ON p.segment=active.id WHERE p.kind<>'photo' AND idx MATCH ? ORDER BY bm25(idx,9,5,1,.55),p.seq DESC LIMIT ?`)
    .all(id,match,limit);
}
export function archiveSearch(s,query,limit=12){
  if(!s?.archive)return [];
  return use(s,false,db=>lookup(db,s.archive.id,query,limit));
}
export async function hybridArchive(s,query,limit=12){
  if(!s?.archive)return [];
  if(!canRank(query))return use(s,false,db=>consolidateStatements(db,chain,s.archive.id,String(query||''),lookup(db,s.archive.id,query,limit),limit));
  const head=s.archive.id;
  const {lexical,recent}=use(s,false,db=>{
    const lexical=lookup(db,s.archive.id,query,48);
    const expanded=expandQuery(query);
    if(expanded&&s.archive.total<=250000){
      const known=new Set(lexical.map(h=>h.seq+'.'+h.part));
      for(const hit of lookup(db,s.archive.id,expanded,24)){
        if(!known.has(hit.seq+'.'+hit.part))lexical.push(hit);
      }
    }
    const recent=db.prepare(`SELECT p.seq,p.kind,p.part,idx.body AS text FROM parts p JOIN idx ON p.n=idx.rowid
      WHERE p.segment=? AND p.kind IN ('user','steering','assistant') ORDER BY p.seq DESC,p.part LIMIT 128`).all(s.archive.id);
    return {lexical,recent};
  });
  if(s.archive.total>128||recent.length===128||s.archive.total>s.archive.size){
    const ns=await vectorNeighbors(file(s.id),query,{head});
    if(s.archive?.id!==head)return [];
    if(ns.length)recent.push(...use(s,false,db=>db.prepare(chain+`SELECT p.seq,p.kind,p.part,idx.body AS text
        FROM parts p JOIN idx ON idx.rowid=p.n JOIN active a ON p.segment=a.id
        WHERE p.n IN (SELECT value FROM json_each(?)) AND p.kind IN ('user','steering','assistant')`)
      .all(head,JSON.stringify(ns))));
  }
  const key=h=>h.seq+'.'+h.part;
  const q=query.toLowerCase().trim();
  const retry=async({focus,alternate},semantic)=>{
    const ids=semantic&&focus!==q&&s.archive.total>128?await vectorNeighbors(file(s.id),focus,{head}):[];
    if(s.archive?.id!==head)return {};
    return use(s,false,db=>{
      const lexical=s.archive.total<=250000?lookup(db,head,alternate,32):[];
      const candidates=semantic?statementCandidates(db,chain,head):[];
      if(ids.length)candidates.push(...db.prepare(chain+`SELECT p.seq,p.kind,p.part,idx.body AS text FROM parts p JOIN idx ON p.n=idx.rowid
        JOIN active a ON p.segment=a.id WHERE p.n IN (SELECT value FROM json_each(?))`).all(head,JSON.stringify(ids)));
      return {lexical,candidates};
    });
  };
  const answer=await fuse(query,lexical,recent,{key,body:h=>h.text,exact:h=>h.text.toLowerCase().includes(q),limit,
    archive:true,statement,retry});
  if(s.archive?.id!==head)return [];
  return use(s,false,db=>consolidateStatements(db,chain,head,query,answer.items,limit));
}
// Resolve only originals on this session's current, workspace-matched branch.
export async function recallPhotos(sessionId,workspace,mode,query='',limit=2,uploadsOnly=false,options={}){
  if(!sessionId)return [];
  const find=()=>loadSessions().find(x=>x.id===sessionId);
  const s=find(),allowed=scope({mode,workspacePath:workspace});
  if(!s||scope(s)!==allowed)return [];
  const head=s.archive?.id;
  const byExample=!!options.example,signal=options.signal;
  if(signal?.aborted)return [];
  const visual=options.visual!==false&&clipAvailable()&&(byExample||query.trim().length>=2);
  if(!head&&!s.messages.some(m=>m.photos?.length))return [];
  const [ids,vector]=await Promise.all([
    head&&!byExample&&canRank(query)?vectorNeighbors(file(s.id),query,{head,photosOnly:true}):[],
    !visual?null:byExample?imageVectors([options.example],{signal}).then(list=>list[0]):textVector(query,true)
  ]);
  if(signal?.aborted)return [];
  const scores=await photoScores(file(s.id),chain,head,vector,uploadsOnly);
  const ns=[...new Set([...ids,...scores.keys()])];
  const archived=head?use(s,false,db=>archiveCandidates(db,chain,head,vector?.alternate?query+' '+vector.alternate:query,ns,uploadsOnly)):{recent:[],dense:[],lexical:[]};
  const results=await selectPhotos({session:s,query,archived,uploadsOnly,vector,scores,byExample,signal,limit:Math.min(2,Math.max(1,limit)),
    fetchOriginal:async rows=>{
      if(signal?.aborted)return [];
      const read=await scanAsync(file(s.id),rows,{head},'photo-read-v2');
      if(read.photos)return read.photos;
      if(read.method!=='busy')return [];
      return use(s,false,db=>rows.map(row=>readOriginal(db,chain,head,row)));
    }});
  const current=find();
  if(signal?.aborted||!current||scope(current)!==allowed||current.archive?.id!==head)return [];
  return results.filter(p=>p.seq<=(s.archive?.total||0)||originals(current.messages[p.seq-(s.archive?.total||0)-1]).some(x=>x.id===p.id));
}
// Source excerpts scale with the budget: 6 at the floor, up to 14 for large windows
const matchLimit=budget=>Math.min(14,Math.max(6,Math.floor(Number(budget||0)/400)));
export async function recallArchive(sessionId,workspace,mode,query,budget=5000){
  if(!sessionId)return '';
  if(!canRank(query))return archivedContext(sessionId,workspace,mode,query,null,budget);
  const session=loadSessions().find(x=>x.id===sessionId);
  if(!session?.archive||scope(session)!==scope({mode,workspacePath:workspace}))return '';
  const matches=await hybridArchive(session,query,matchLimit(budget));
  return archivedContext(sessionId,workspace,mode,query,{id:session.archive.id,matches},budget);
}
export function archivedContext(sessionId,workspace,mode,query,ranked,budget=5000){
  if(!sessionId)return '';
  const s=loadSessions().find(x=>x.id===sessionId);
  if(!s?.archive||scope(s)!==scope({mode,workspacePath:workspace}))return '';
  return use(s,false,db=>{
    const id=s.archive.id;
    const first=db.prepare(chain+`SELECT seq,kind,body AS text FROM parts p JOIN active ON p.segment=active.id JOIN idx ON p.n=idx.rowid
      WHERE p.seq=1 AND p.kind='user' ORDER BY p.seq,p.part LIMIT 1`).get(id);
    const meta=JSON.parse(db.prepare('SELECT meta FROM segments WHERE id=?').get(id).meta);
    const limit=matchLimit(budget);
    const matches=ranked?.id===id?ranked.matches:consolidateStatements(db,chain,id,String(query||''),lookup(db,id,query,limit),limit);
    return decisionContext(db,chain,s,scope(s),query,first,meta.summary,matches,budget,{state:meta.state,brief:readBrief(db,id)?.text});
  });
}
// User-authored decisions only. Traverse the active branch, including its
// unarchived tail. Page by source position rather than string truncation.
export function sessionDecisions(s,query,cursor,limit=12,accept=()=>true){
  if(cursor!=null&&!/^#?\d{1,12}(?:\.\d{1,8})?$/.test(String(cursor)))throw Error('올바른 결정 위치 번호가 필요합니다.');
  const [seq,part=0]=cursor==null?[Infinity]:String(cursor).replace(/^#/,'').split('.').map(Number);
  const before={seq,part};
  const q=String(query||'').trim();
  const max=Math.max(1,Math.min(50,Math.floor(limit)||12));
  const active=eventsOf(s.messages||[],s.archive?.total||0).reverse()
    .filter(e=>(e.seq<seq||e.seq===seq&&e.part<part)&&decisionMatches(e,q)&&accept(e));
  if(!s.archive||active.length>=max)return active.slice(0,max);
  return active.concat(use(s,false,db=>searchDecisions(decisionView(db,chain,s,scope(s)),q,before,max-active.length,accept)));
}
// A last relevance check when the prompt could only carry a subset of the
// decisions. It never grants approval or calls a tool. Recheck once per topic
// per run. Arguments are only used as local search terms, never in the result.
export function omittedRestrictions(s,tool,args,seen,messages,inputs=[]){
  if((!s?.id&&!inputs.length)||args.preview_only)return [];
  const operations={
    delete_file:'data',write_file:'edit',edit_file:'edit',apply_edits:'edit',
    browser_upload:'send',session_send:'send',memory_delete:'data',tool_delete:'data',
    tool_publish:'release',init_agents_md:'edit',
  };
  const terms=String(args.command||args.script||args.action||'').slice(0,2000);
  const topics=new Set(topicsOf(tool.replace(/_/g,' ')+' '+terms));
  if(operations[tool])topics.add(operations[tool]);
  const paths=[args.path,...(Array.isArray(args.edits)?args.edits.map(x=>x.path):[])]
    .filter(Boolean).map(p=>String(p).split(/[\\/]/).at(-1).toLowerCase());
  if(!topics.size)return [];
  const visible=messages.map(m=>typeof m.content==='string'?m.content:'').join('\n');
  const unseen=e=>['restrict','limit','correct'].includes(e.intent)&&
    !visible.includes(e.text)&&!visible.includes(JSON.stringify(e.text));
  const found=new Map();
  const journal=[];
  for(let i=inputs.length-1;i>=0;i--){
    const d=inputs[i];
    if(!d.origin||d.origin==='user'){
      const e=decisionEvent(i+1,0,'steering',d.text);
      if(e&&unseen(e))journal.push(e);
    }
  }
  // Filter before applying the result limit so an old file-specific veto
  // cannot be hidden behind hundreds of newer edits to other files.
  const names=paths.filter(Boolean).map(p=>new RegExp('(?:^|[^\\p{L}\\p{N}_.-])'+
    p.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![a-z0-9_-]|\\.[a-z0-9])','iu'));
  const exact=e=>names.some(pattern=>pattern.test(e.text));
  for(const topic of [...(paths.length?['path']:[]),...topics]){
    const key=JSON.stringify([topic,paths,inputs.length,s?.archive?.id]);
    if(seen.has(key))continue;
    seen.add(key);
    const matches=e=>topic==='path'?exact(e):
      (e.topics.includes(topic)||!e.topics.length&&e.intent==='limit')&&
      (!paths.length||!/\.[a-z0-9]{1,8}\b/i.test(e.text)||exact(e));
    const add=(e,live)=>{
      if(!e)return;
      const source=live?{input:e.seq}:{seq:e.seq,part:e.part};
      found.set(JSON.stringify(source),{...source,text:shorten(e.text,600),excerpt:e.text.length>600});
    };
    add(journal.find(matches),true);
    if(found.size<3&&s?.id)add(sessionDecisions(s,'*',undefined,1,e=>matches(e)&&unseen(e))[0],false);
    if(found.size>=3)break;
  }
  return [...found.values()];
}
// ---------- model-written summary of the archived part (compactBrief.js) ----------
function readBrief(db,id){
  if(!id||!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='briefs'").get())return null;
  return db.prepare('SELECT model,focus,text,at FROM briefs WHERE segment=?').get(id)||null;
}
const briefJobs=new Map();
/**
 * Files to show again after a compaction, newest first: those changed or read in the archived stretch
 * (Claude Code re-reads its recent files after compacting). Paths are workspace-relative.
 */
export function archivedFiles(sessionId,max=10){
  const s=loadSessions().find(x=>x.id===sessionId);
  if(!s?.archive)return [];
  try{
    const state=use(s,false,db=>JSON.parse(db.prepare('SELECT meta FROM segments WHERE id=?').get(s.archive.id).meta).state)||{};
    const all=[...(state.files||[]).filter(f=>!(f.ops||[]).includes('delete')||(f.ops||[]).at(-1)!=='delete').map(f=>({path:f.path,seq:f.seq||0,changed:true})),
      ...(state.reads||[]).map(r=>({path:r.path,seq:r.seq||0,changed:false}))];
    const seen=new Map();
    for(const f of all.sort((a,b)=>b.seq-a.seq))if(!seen.has(f.path))seen.set(f.path,f);
    return [...seen.values()].slice(0,max);
  }catch{return []}
}
/** A summary of this session's newest archived stretch is still being written. */
export const briefPending=sessionId=>briefJobs.has(sessionId);
/** Waits (at most ms) for that summary, so the next request carries it instead of only the extract. */
export async function awaitBrief(sessionId,ms=180000,signal){
  const job=briefJobs.get(sessionId);
  if(!job)return null;
  let timer;
  const stop=new Promise(r=>{timer=setTimeout(r,ms);signal?.addEventListener('abort',r,{once:true})});
  try{return await Promise.race([job,stop])}finally{clearTimeout(timer)}
}
/**
 * Summarise the session's newest archive segment with a cheap model and keep it with the segment;
 * the session record gets a copy (archive.brief) for the panel. One job per session at a time.
 * Returns {ok, model, reason}. Failure leaves the deterministic extract and work state in charge.
 */
export function briefArchive(sessionId,{focus='',timeoutMs=120000,force=false}={}){
  const running=briefJobs.get(sessionId);
  if(running&&!focus&&!force)return running;
  const job=(async()=>{
    try{return await makeBrief(sessionId,String(focus||'').slice(0,600),timeoutMs,force)}
    catch(e){console.warn('[archive] brief kept the extract:',e.message);return {ok:false,reason:String(e.message||e).slice(0,200)}}
    finally{if(briefJobs.get(sessionId)===job)briefJobs.delete(sessionId)}
  })();
  briefJobs.set(sessionId,job);
  return job;
}
async function makeBrief(sessionId,focus,timeoutMs,force){
  if(loadSettings().compactBrief===false)return {ok:false,reason:'disabled'};
  // The segment is written inside a session mutation: read the session only after it is saved
  await sessionWritesSettled();
  const s=loadSessions().find(x=>x.id===sessionId);
  if(!s?.archive)return {ok:false,reason:'no archive'};
  const input=use(s,false,db=>{
    const row=one(db).get(s.archive.id);
    const meta=JSON.parse(row.meta);
    return {segment:row.id,older:JSON.parse(inflateRawSync(row.raw).toString()),offset:meta.total-meta.size,state:meta.state||null,
      previous:row.parent?readBrief(db,row.parent)?.text||'':'',existing:readBrief(db,row.id)};
  });
  if(input.existing&&!focus&&!force)return attachBrief(sessionId,input.segment,input.existing);
  // Automatic choice: the session's own model when it can read the whole stretch at once (see pickBriefModel)
  const need=countText(fullTranscript(input.older,input.offset))+countText(input.previous||'');
  const model=await pickBriefModel(s.model,need);
  if(!model)return {ok:false,reason:'no model'};
  const {window}=await modelFacts(model);
  // timeoutMs bounds each request; a stretch read in parts makes several
  const {text,usage}=await summarizeArchive({model,messages:input.older,offset:input.offset,state:input.state,previous:input.previous,
    focus,sessionId,window,timeoutMs});
  const now=loadSessions().find(x=>x.id===sessionId);
  if(now?.archive?.id!==input.segment)return {ok:false,reason:'archive changed'};
  const brief={model,focus:focus||null,text,at:new Date().toISOString()};
  use(now,true,db=>{db.prepare('INSERT OR REPLACE INTO briefs VALUES(?,?,?,?,?)').run(input.segment,model,brief.focus,text,brief.at)});
  return attachBrief(sessionId,input.segment,brief,usage);
}
async function attachBrief(sessionId,segment,brief,usage=null){
  await mutateSessions(list=>{
    const s=list.find(x=>x.id===sessionId);
    if(!s)return;
    // What summaries cost, per model. Spent money: kept when the archive is restored or replaced.
    if(usage){
      const c=s.compactUsage&&typeof s.compactUsage==='object'?s.compactUsage:{calls:0,byModel:{}};
      const m=c.byModel[brief.model]||{prompt_tokens:0,completion_tokens:0,total_tokens:0};
      c.byModel[brief.model]={prompt_tokens:m.prompt_tokens+usage.prompt_tokens,completion_tokens:m.completion_tokens+usage.completion_tokens,
        total_tokens:m.total_tokens+usage.total_tokens};
      c.calls=(c.calls||0)+1;
      s.compactUsage=c;
    }
    if(s.archive?.id===segment)s.archive={...s.archive,brief:{model:brief.model,at:brief.at,text:brief.text}};
    bumpSessionRev(s);
  });
  return {ok:true,model:brief.model};
}

/** After an automatic archive (inside a session write): summarise in the background once the write is saved. */
export function scheduleBrief(sessionId){
  if(!sessionId||loadSettings().compactBrief===false||!resolveApiKey().key)return;
  setTimeout(()=>{void briefArchive(sessionId)},0).unref?.();
}

export function copyArchive(source,target){
  if(!source?.archive||scope(source)!==scope(target))throw Error('이 세션의 보관본을 복제할 수 없습니다.');
  use(source,false,()=>{});
  fs.copyFileSync(file(source.id),file(target.id),fs.constants.COPYFILE_EXCL);
  target.archive=source.archive;
  scheduleIndex(file(target.id),true);
}
export function removeArchive(id){
  cancelPhotos(file(id));
  forgetDecisions(id);
  rejectLinks(folder,true);
  const f=file(id);
  if(rejectLinks(f))fs.unlinkSync(f);
}
