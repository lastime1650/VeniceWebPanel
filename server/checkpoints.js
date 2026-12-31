import {withWorkspaceWrite} from './workspaceWrites.js';
import { scopedPath, textFile } from './agentChecks.js';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createTwoFilesPatch } from 'diff';
import { DATA_DIR, DURABLE, readJsonDurable, writeJsonAtomic } from './config.js';

export const CHECKPOINTS_DIR = path.join(DATA_DIR, 'checkpoints');
fs.mkdirSync(CHECKPOINTS_DIR, { recursive: true });

function safeSessionId(sessionId) {
  return String(sessionId || 'default').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80);
}

function getSessionMetaPath(sessionId) {
  return path.join(CHECKPOINTS_DIR, `${safeSessionId(sessionId)}.json`);
}

export function loadCheckpoints(sessionId) {
  return readJsonDurable(getSessionMetaPath(sessionId), [], Array.isArray);
}

async function saveCheckpoints(sessionId, list) {
  const metaPath = getSessionMetaPath(sessionId);
  await writeJsonAtomic(metaPath, list.slice(0, 40), DURABLE);
}

// Content is stored as exact bytes, outside the JSON used by the UI.
const sha = b=>crypto.createHash('sha256').update(b).digest('hex');
const keyOf = p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
const stat = p=>fsp.lstat(p).catch(e=>{if(e.code!=='ENOENT')throw e;return null});
const queues=new Map();
async function serialize(id,work) {
  const previous=queues.get(id)||Promise.resolve();
  const next=previous.catch(()=>{}).then(work);
  queues.set(id,next);
  try{return await next}finally{if(queues.get(id)===next)queues.delete(id)}
}
function objectDir(id) {
  if (!/^cp_[a-z0-9]+_[a-f0-9]+$/.test(id)) throw Error('Invalid checkpoint id');
  return path.join(CHECKPOINTS_DIR,id);
}
function blob(id,hash){
  if(!/^[a-f0-9]{64}$/.test(hash))throw Error('Invalid snapshot hash');
  return path.join(objectDir(id),hash);
}
// Read only the latest matching preimage. Never roll back, search another
// branch, or fall back to an older version when the latest one is ambiguous.
export async function priorCheckpoint(sessionId,root,relative,visible,signal){
  if(!sessionId||!root||!relative||!visible?.length)return;
  const target=keyOf(path.resolve(root,relative));
  for(const cp of loadCheckpoints(sessionId)){
    if(cp.sessionId!==sessionId||cp.restoredAt||cp.version!==2)continue;
    const file=cp.files?.find(f=>f.workspace&&f.relativePath&&keyOf(f.workspace)===keyOf(root)&&
      keyOf(path.resolve(f.workspace,f.relativePath))===target);
    if(!file)continue;
    if(!visible.includes(cp.label)||cp.incompleteShell||!file.existed||file.fullPath&&keyOf(file.fullPath)!==target)return;
    const source=blob(cp.id,file.beforeHash);
    const st=await stat(source);
    if(!st?.isFile()||st.size>2*1024*1024||(await stat(objectDir(cp.id)))?.isSymbolicLink())return;
    const bytes=await fsp.readFile(source,{signal});
    if(sha(bytes)!==file.beforeHash||bytes.includes(0))return;
    return {before:file.beforeHash,after:file.afterHash,at:cp.createdAt,
      text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)};
  }
}
// What the run has captured so far, beside the snapshots. A checkpoint only enters the session's list when the
// run ends: if the server stops before that, the next start builds it from this file (recoverCheckpoints).
const pendingFile = id=>path.join(objectDir(id),'pending.json');
async function state(file){
  const st=await stat(file);
  if(!st)return null;
  if(st.isSymbolicLink())throw Error('Cannot checkpoint a link. Use its real workspace path.');
  if(st.isDirectory())return 'directory';
  if(!st.isFile())throw Error('Expected a regular file.');
  const h=crypto.createHash('sha256');
  for await(const buf of fs.createReadStream(file))h.update(buf);
  return h.digest('hex');
}
export async function mutationManifest(root,target) {
  const {resolved}=scopedPath(root,target);
  if (!path.relative(root,resolved))throw Error('Cannot mutate the workspace root.');
  const entries=[];
  let bytes=0;
  async function walk(f){
    const st=await stat(f);
    if(st?.isSymbolicLink())throw Error('Snapshot cannot include links.');
    bytes+=st?.isFile()?st.size:0;
    if(entries.length>=5000||bytes>256*1024*1024)throw Error('Snapshot limit reached (5,000 entries or 256 MiB). Split the change. Nothing was removed.');
    const hash=await state(f);
    entries.push({fullPath:f,hash});
    if(hash==='directory'){
      const names=await fsp.readdir(f);
      for(const name of names.sort())await walk(path.join(f,name));
    }
  }
  await walk(resolved);
  return {resolved,entries,bytes,digest:sha(JSON.stringify(entries))};
}

export function createTurnCheckpointRecorder(sessionId, runId, promptSummary = '') {
  let id='cp_'+Date.now().toString(36)+'_'+crypto.randomBytes(6).toString('hex');
  const captured=new Map();
  const sid=safeSessionId(sessionId);
  let incompleteShell=false;
  let createdAt=null;
  const journal=async()=>{
    await fsp.mkdir(objectDir(id),{recursive:true});
    await writeJsonAtomic(pendingFile(id),{version:2,id,sessionId:sid,runId,label:promptSummary,savedAt:new Date().toISOString(),
      incompleteShell,files:[...captured.values()]},{compact:true});
  };
  const record={
    get id(){return id},
    // Prove which complete lines are byte-identical to this turn's original
    // snapshot. No diff text or historical source leaves the checkpoint.
    async unchangedLines(root,file,revision,signal){
      if(!root||!file||!revision)return;
      const {resolved}=scopedPath(root,file);
      const entry=captured.get(keyOf(resolved));
      if(!entry||entry.outside||keyOf(entry.workspace)!==keyOf(root)||entry.afterHash!==revision||
          !entry.beforeHash||entry.beforeHash==='directory'||entry.beforeHash===revision)return;
      const max=2*1024*1024,source=blob(id,entry.beforeHash);
      const prev=await fsp.stat(source);
      if(!prev.isFile()||prev.size>max)return;
      const {text,info}=await textFile(root,file,max);
      if(info.sha256!==revision)return;
      const old=await fsp.readFile(source,{signal});
      if(old.length>max||old.includes(0)||sha(old)!==entry.beforeHash)return;
      const original=new TextDecoder('utf-8',{fatal:true}).decode(old);
      // Byte offsets and line counts must agree even for CRLF and BOMs.
      if(Buffer.byteLength(original)!==old.length||Buffer.byteLength(text)!==info.bytes)return;
      const a=original.split('\n'),b=text.split('\n');
      if(a.at(-1)==='')a.pop();
      if(b.at(-1)==='')b.pop();
      const n=Math.min(a.length,b.length);
      const equal=(i,j)=>a[i]===b[j]&&(i<a.length-1||original.endsWith('\n'))===(j<b.length-1||text.endsWith('\n'));
      let prefix=0,suffix=0;
      while(prefix<n&&equal(prefix,prefix))prefix++;
      while(prefix+suffix<n&&equal(a.length-1-suffix,b.length-1-suffix))suffix++;
      if(!prefix&&!suffix)return;
      return {before:entry.beforeHash,after:revision,oldLines:a.length,lines:b.length,prefix,suffix};
    },
    snapshot(){
      if(!captured.size)return;
      return {id,sessionId:sid,incompleteShell,files:[...captured.values()]};
    },
    restore(saved,workspaces){
      if(!saved)return;
      if(saved.sessionId!==sid||captured.size)throw Error('Invalid recovery session.');
      objectDir(saved.id);
      const roots=new Set(workspaces.map(keyOf));
      const entries=[];
      for(const f of saved.files){
        const root=path.resolve(f.workspace);
        const {resolved}=scopedPath(root,f.relativePath);
        if(!roots.has(keyOf(root))||keyOf(resolved)!==keyOf(f.fullPath)||resolved===root)
          throw Error('Checkpoint workspace no longer active. Inspect the files before resuming.');
        if(f.beforeHash&&f.beforeHash!=='directory')blob(saved.id,f.beforeHash);
        entries.push([keyOf(f.fullPath),f]);
      }
      id=saved.id;
      incompleteShell=Boolean(saved.incompleteShell);
      createdAt=saved.savedAt||null;
      for(const entry of entries)captured.set(...entry);
    },
    markShell(){incompleteShell=true},
    async captureBeforeMutation(workspace,relativePath,fullPath,actionName,approved,seen) {
      const root=path.resolve(workspace);
      const manifest=await mutationManifest(root,fullPath);
      if(approved && approved.digest!==manifest.digest)throw Error('Target changed while awaiting approval. Inspect it again.');
      const additions=[];
      for(const {fullPath:f,hash} of manifest.entries){
        const prev=captured.get(keyOf(f));
        if(prev){
          if(Object.hasOwn(prev,'afterHash')&&prev.afterHash!==hash){
            // Someone else changed it since. The agent may go on once it has read that version, but undo must
            // not throw the other change away: see rollbackCheckpoint.
            if(!seen||seen(f)!==hash)throw Error('File changed outside this run. Re-read the current version before editing: '+path.basename(f));
            prev.outside=true;
          }
          prev.actions.push(actionName);
          continue;
        }
        if(hash&&hash!=='directory'){
          await fsp.mkdir(objectDir(id),{recursive:true});
          const dest=blob(id,hash);
          if(!await stat(dest))await fsp.copyFile(f,dest,fs.constants.COPYFILE_EXCL);
          if(await state(dest)!==hash)throw Error('Snapshot failed verification. No change made.');
        }
        additions.push({workspace:root,workspaceName:path.basename(root),relativePath:path.relative(root,f).replaceAll('\\','/'),
          fullPath:f,existed:hash!==null,beforeHash:hash,actions:[actionName]});
      }
      for(const entry of additions)captured.set(keyOf(entry.fullPath),entry);
      if(additions.length)await journal();
      return manifest;
    },
    async captureAfterMutation(fullPath,expected) {
      const key=keyOf(fullPath);
      for(const [k,entry] of captured){
        if(k!==key&&!k.startsWith(key+path.sep))continue;
        entry.afterHash=expected!==undefined?expected:await state(entry.fullPath);
      }
      // The change is already made: a failed note must not look like a failed edit
      if(captured.size)await journal().catch(e=>console.error('[checkpoints] could not note a change:',e.message));
      return captured.get(key)?.afterHash;
    },
    async finalize(){
      if(!captured.size)return null;
      const files=[];
      for(const f of captured.values()){
        if(!Object.hasOwn(f,'afterHash'))f.afterHash=await state(f.fullPath);
        if(f.beforeHash===f.afterHash)continue;
        f.afterExists=f.afterHash!==null;
        f.diff='';
        const a=f.beforeHash&&f.beforeHash!=='directory'?blob(id,f.beforeHash):null;
        const b=f.afterHash&&f.afterHash!=='directory'?f.fullPath:null;
        try{
          if((!a||(await stat(a)).size<=256*1024)&&(!b||(await stat(b)).size<=256*1024)){
            const left=a?await fsp.readFile(a):Buffer.alloc(0),right=b?await fsp.readFile(b):Buffer.alloc(0);
            if(!left.includes(0)&&!right.includes(0))f.diff=(createTwoFilesPatch('a/'+f.relativePath,'b/'+f.relativePath,
              left.toString(),right.toString(),'','',{context:3,maxEditLength:1500,timeout:150})||'').slice(0,32000);
          }
        }catch{/* The hashes and source blobs are authoritative. */}
        files.push(f);
      }
      const cp={id,sessionId:sid,runId,label:String(promptSummary||'Agent Turn').trim().slice(0,80),createdAt:createdAt||new Date().toISOString(),
        restoredAt:null,version:2,incompleteShell,files};
      if(files.length)await serialize(sid,async()=>{
        const list=loadCheckpoints(sid).filter(item=>item.id!==id);
        list.unshift(cp);
        await saveCheckpoints(sid,list);
        await fsp.rm(pendingFile(id),{force:true}).catch(()=>{});
        for(const old of list.slice(40))if(old.version===2)await discard(old.id);
      });
      else await discard(id);
      return files.length?cp:null;
    },
  };
  return record;
}

/** Checkpoints of runs that never ended. Ask before new runs start: theirs look the same. */
export function unfinishedCheckpoints(){
  return fs.readdirSync(CHECKPOINTS_DIR,{withFileTypes:true})
    .filter(e=>e.isDirectory()&&/^cp_[a-z0-9]+_[a-f0-9]+$/.test(e.name)&&fs.existsSync(pendingFile(e.name))).map(e=>e.name);
}
/** Turn them into normal checkpoints, so what a cut run changed can still be undone. `skip`: runs that go on. */
export async function recoverCheckpoints(ids,skip=new Set()){
  let recovered=0;
  for(const id of ids){
    if(skip.has(id))continue;
    try{
      const saved=JSON.parse(await fsp.readFile(pendingFile(id),'utf8'));
      if(saved.id!==id||!Array.isArray(saved.files))throw Error('unexpected content');
      if(loadCheckpoints(saved.sessionId).some(c=>c.id===id)){await fsp.rm(pendingFile(id),{force:true});continue}
      const rec=createTurnCheckpointRecorder(saved.sessionId,saved.runId,saved.label);
      rec.restore(saved,[...new Set(saved.files.map(f=>f.workspace))]);
      if(await rec.finalize())recovered++;
    }catch(e){if(e.code!=='ENOENT')console.error('[checkpoints] could not recover '+id+':',e.message)}
  }
  return recovered;
}

// Only sweep the exact snapshot directory owned by the expired checkpoint.
async function discard(id){
  const folder=objectDir(id);
  if(path.dirname(folder)!==CHECKPOINTS_DIR)return;
  const s=await stat(folder);
  if(!s?.isDirectory()||s.isSymbolicLink())return;
  await fsp.rm(pendingFile(id),{force:true}).catch(()=>{});
  for(const n of await fsp.readdir(folder))if(/^[a-f0-9]{64}$/.test(n))await fsp.unlink(blob(id,n)).catch(()=>{});
  await fsp.rmdir(folder).catch(()=>{});
}

export function listCheckpointsSummary(sessionId){
  return loadCheckpoints(sessionId).map(cp=>({
    id:cp.id,sessionId:cp.sessionId,runId:cp.runId,label:cp.label,createdAt:cp.createdAt,restoredAt:cp.restoredAt,
    incompleteShell:cp.incompleteShell,legacy:cp.version!==2,fileCount:cp.files.length,
    files:cp.files.map(({workspace,workspaceName,relativePath,fullPath,existed,afterExists,actions,diff})=>
      ({workspace,workspaceName,relativePath,fullPath,existed,afterExists,actions,diff}))
  }));
}

export async function rollbackCheckpoint(sessionId,checkpointId){
  return serialize(safeSessionId(sessionId),async()=>{
    const list=loadCheckpoints(sessionId);
    const index=list.findIndex(c=>c.id===checkpointId);
    if(index<0)throw Error('Checkpoint not found');
    const result={checkpointId,rolledBackTurns:0,restoredFiles:[],workspacesTouched:[],conflicts:[],complete:false};
    if(list[index].restoredAt){result.conflicts.push('이미 복원한 체크포인트입니다.');return result}
    const undo=list.slice(0,index+1).filter(cp=>!cp.restoredAt);
    const roots=undo.flatMap(cp=>cp.files.map(f=>f.workspace)).filter(Boolean);
    return withWorkspaceWrite(roots,async()=>{
    const targets=new Map();
    // Validate the entire chain before changing the first file.
    for(const cp of undo){
      if(cp.version!==2){result.conflicts.push('이전 형식에 변경 후 해시가 없어 안전한 자동 복원을 중단했습니다.');break}
      for(const f of cp.files){
        const k=keyOf(f.fullPath);
        try{
          const {resolved}=scopedPath(f.workspace,f.relativePath);
          if(keyOf(resolved)!==k)throw Error('Invalid target path');
          const prev=targets.get(k);
          const before=prev?prev.beforeHash:await state(resolved);
          if(before!==f.afterHash)throw Error('후속 변경과 충돌');
          if(f.outside)throw Error('작업 중 다른 곳에서 고친 내용이 섞여 있어 자동으로 되돌리지 않음');
          if(f.beforeHash&&f.beforeHash!=='directory'&&await state(blob(cp.id,f.beforeHash))!==f.beforeHash)throw Error('저장된 원본이 없거나 손상됨');
          targets.set(k,{...f,cp:cp.id,current:prev?prev.current:before});
        }catch(err){result.conflicts.push(f.relativePath+' · '+err.message)}
      }
    }
    if(result.conflicts.length)return result;
    for(const f of targets.values()){
      const p=f.fullPath;
      let tmp;
      try{
        scopedPath(f.workspace,f.relativePath);
        if(f.beforeHash===f.current)continue;
        if(f.beforeHash&&f.beforeHash!=='directory'){
          await fsp.mkdir(path.dirname(p),{recursive:true});
          tmp=p+'.restore-'+crypto.randomUUID();
          await fsp.copyFile(blob(f.cp,f.beforeHash),tmp,fs.constants.COPYFILE_EXCL);
          if(await state(tmp)!==f.beforeHash)throw Error('복원 사본 검증 실패');
        }
        if(await state(p)!==f.current)throw Error('복원 중 원본 변경');
        if(f.beforeHash==='directory')await fsp.mkdir(p,{recursive:true});
        else if(f.beforeHash===null)await fsp.unlink(p);
        else await fsp.rename(tmp,p);
        if(await state(p)!==f.beforeHash)throw Error('복원 검증 실패');
        result.restoredFiles.push({path:f.relativePath,workspace:f.workspace,action:f.existed?'restored':'deleted'});
      }catch(err){result.conflicts.push(f.relativePath+' · '+err.message);return result}
      finally{if(tmp)await fsp.unlink(tmp).catch(()=>{})}
    }
    for(const cp of undo)cp.restoredAt=new Date().toISOString();
    await saveCheckpoints(sessionId,list);
    result.complete=true;
    result.rolledBackTurns=undo.length;
    result.workspacesTouched=[...new Set(result.restoredFiles.map(f=>f.workspace))];
    return result;
    });
  });
}
