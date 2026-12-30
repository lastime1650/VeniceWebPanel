import fs from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import path from 'node:path';
import {checkReadVersion,fileKey} from './workspaceWrites.js';
import {scopedPath} from './agentChecks.js';
import {previewEditFile,previewWriteFile} from './workspace.js';
import {runHooksForEvent} from './hooks.js';

export const batchTool={type:'function',function:{
  name:'apply_edits',
  description:'Stage up to 128 distinct workspace files with at most 64 MiB of combined inputs and results. Each file takes either content (create/replace) or old_text and new_text (exact edit). Preflight all files, publish by rename, undo on failure. Supply expected_sha256 to bind the source. Use preview_only for a diff.',
  parameters:{type:'object',required:['edits'],additionalProperties:false,properties:{
    preview_only:{type:'boolean'},edits:{type:'array',minItems:1,maxItems:128,items:{
      type:'object',required:['path'],additionalProperties:false,properties:{
        path:{type:'string',minLength:1},content:{type:'string'},old_text:{type:'string'},
        new_text:{type:'string'},replace_all:{type:'boolean'},expected_sha256:{type:'string'}
      }
    }}
  }}
}};

const digest=b=>createHash('sha256').update(b).digest('hex');
const read=p=>fs.readFile(p).catch(e=>{if(e.code!=='ENOENT')throw e;return null});
const fingerprint=b=>b===null?null:digest(b);
export async function previewBatch(root,{edits},signal){
  const seen=new Set(),entries=[];
  let size=0;
  for(const e of edits){
    signal?.throwIfAborted();
    const {relative,resolved}=scopedPath(root,e.path);
    const key=resolved.toLowerCase();
    if(seen.has(key)||relative==='.')throw Error('Use distinct workspace file paths in apply_edits.');
    seen.add(key);
    const st=await fs.lstat(resolved).catch(err=>{if(err.code!=='ENOENT')throw err;return null});
    if(st&&!st.isFile())throw Error('Batch edits require regular files: '+relative);
    const replace=e.content!==undefined;
    if(replace?(e.old_text!==undefined||e.new_text!==undefined||e.replace_all!==undefined):(!e.old_text||e.new_text===undefined))
      throw Error('Provide exactly content OR an exact replacement for '+relative);
    size+=(st?.size||0)+Buffer.byteLength(e.content??e.new_text);
    if(size>64*1024*1024)throw Error('Batch exceeds 64 MiB. Split the change.');
    const p=replace?await previewWriteFile(root,relative,e.content):await previewEditFile(root,relative,e.old_text,e.new_text,e.replace_all);
    if(e.expected_sha256!==undefined && e.expected_sha256.toLowerCase()!==p.beforeHash)throw Error('Source hash mismatch for '+relative);
    const content=replace?e.content:p.finalContent;
    if(!replace)size+=Buffer.byteLength(content)-Buffer.byteLength(e.new_text);
    if(size>64*1024*1024)throw Error('Batch result exceeds 64 MiB. Split the change.');
    entries.push({resolved,relative,content,beforeHash:p.beforeHash,afterHash:digest(content),mode:st?.mode,diff:p.diff});
  }
  return {entries,diff:entries.map(e=>e.diff).join('\n'),version:digest(JSON.stringify(entries.map(e=>[e.resolved,e.beforeHash,e.afterHash])))};
}

export async function applyBatch(root,args,ctx,signal){
  const plan=await previewBatch(root,args,signal);
  if(args.preview_only)return {output:plan.diff,diff:plan.diff,meta:{preview:true,noEvidence:true}};
  if(ctx.approvedVersion&&ctx.approvedVersion.version!==plan.version)throw Error('Batch changed while awaiting approval. Request a new preview.');
  for(const e of plan.entries)checkReadVersion(ctx,e.resolved,e.beforeHash);
  const cp=ctx.checkpointRecorder;
  const staged=[],published=[],createdDirs=[];
  const check=async(e,expected)=>{
    scopedPath(root,e.relative);
    if(fingerprint(await read(e.resolved))!==expected)throw Error('Concurrent file change: '+e.relative);
  };
  try {
    for(const e of plan.entries){
      signal?.throwIfAborted();
      e.original=await read(e.resolved);
      if(fingerprint(e.original)!==e.beforeHash)throw Error('Source changed: '+e.relative);
      await cp?.captureBeforeMutation(root,e.relative,e.resolved,'apply_edits',undefined,f=>ctx.observedFiles?.get(fileKey(f)));
      const folder=path.dirname(e.resolved);
      const first=await fs.mkdir(folder,{recursive:true});
      if(first){
        for(let d=folder;d!==path.dirname(d);d=path.dirname(d)){
          createdDirs.push(d);if(d===first)break;
        }
      }
      e.tmp=e.resolved+'.stage-'+randomUUID();
      staged.push(e);
      await fs.writeFile(e.tmp,e.content,{flag:'wx',mode:e.mode});
      if(digest(await fs.readFile(e.tmp))!==e.afterHash)throw Error('Invalid staged file: '+e.relative);
    }
    for(const e of staged){
      signal?.throwIfAborted();
      await check(e,e.beforeHash);
      if(e.beforeHash===null)await fs.copyFile(e.tmp,e.resolved,fs.constants.COPYFILE_EXCL);
      else await fs.rename(e.tmp,e.resolved);
      published.push(e);
    }
    let hooked=false;
    // A formatter hook may rewrite any of the files just written: what it leaves is part of this change
    const adopt=async()=>{
      if(!hooked)return;
      for(const e of published){
        scopedPath(root,e.relative);
        const now=fingerprint(await read(e.resolved));
        if(now!==e.afterHash){e.wrote??=e.afterHash;e.afterHash=now}
      }
    };
    try{
      for(const e of published){
        signal?.throwIfAborted();
        const hooks=await runHooksForEvent('post_edit',{workspace:root,filePath:e.relative,signal});
        if(hooks?.ran){hooked=true;ctx.sendEvent?.('hook_result',{filePath:e.relative,...hooks})}
        signal?.throwIfAborted();
        if(hooks?.passed===false)throw Error('Post-edit checks failed: '+e.relative);
      }
    }finally{await adopt()}
    for(const e of published){
      if(e.afterHash===null)throw Error('A hook removed the file: '+e.relative);
      await check(e,e.afterHash);
      await cp?.captureAfterMutation(e.resolved,e.afterHash);
    }
    for(const e of published)ctx.observedFiles?.set(fileKey(e.resolved),e.wrote??e.afterHash);
    const files=published.map(e=>({path:e.relative,beforeHash:e.beforeHash,sha256:e.afterHash,changed:e.beforeHash!==e.afterHash,...(e.wrote?{reformatted:true}:{})}));
    const changed=files.filter(f=>f.changed).length;
    return {output:JSON.stringify({applied:files.length,changed,files})+(files.some(f=>f.reformatted)?'\nHooks reformatted the files marked reformatted. Re-read them before editing them again.':''),diff:plan.diff,
      meta:{files,fileChanged:changed>0,fileVerified:true,hooksPassed:true,workspace:root}};
  }catch(err){
    const conflicts=[];
    for(const e of published.reverse()){
      try{
        await check(e,e.afterHash);
        if(e.original===null)await fs.unlink(e.resolved);
        else{
          await fs.writeFile(e.tmp,e.original,{flag:'wx',mode:e.mode});
          await fs.rename(e.tmp,e.resolved);
        }
        await check(e,e.beforeHash);
        await cp?.captureAfterMutation(e.resolved,e.beforeHash);
      }catch{
        conflicts.push(e.relative);
        await cp?.captureAfterMutation(e.resolved,e.afterHash);
      }
    }
    throw Error(err.message+(conflicts.length?' Rollback conflict, inspect: '+conflicts.join(', '):' No batch changes remain.'));
  }finally{
    for(const e of staged)await fs.unlink(e.tmp).catch(()=>{});
    for(const d of createdDirs)await fs.rmdir(d).catch(()=>{});
  }
}
