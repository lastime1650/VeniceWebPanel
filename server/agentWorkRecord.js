import path from 'node:path';
import {assertState} from './agentChecks.js';
import {callKey} from './agentContinuation.js';

const canonical=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
const key=(workspace,file)=>callKey('work-file',canonical(path.resolve(workspace||'.',file)));

// This record is independent of the short transcript window. Only paths, hashes,
// observation IDs and check results survive, never tool text or file contents.
export function recordWork(state,t,id,good){
  const m=t.meta||{};
  const workspace=m.workspace||state.workspace;
  const step=state.plan?.steps?.find(s=>s.status==='in_progress')?.id;
  if(good){
    const put=(p,expected,check='sha256')=>{
      if(!p||!workspace)return;
      const files=state.latestFiles ||= {};
      const k=key(workspace,p);
      files[k]={id,workspace,path:p,check,expected,step};
    };
    if(t.name==='run_powershell'&&m.trackedChanges){
      for(const f of m.trackedChanges)put(f.path,f.sha256??undefined,f.sha256?'sha256':'absent');
    }else if(t.name==='apply_edits'&&m.fileVerified){
      for(const file of m.files||[])put(file.path,file.sha256);
    }else if(t.name==='delete_file')put(m.path,undefined,'absent');
    else if(m.fileChanged&&m.fileVerified&&m.sha256)put(m.path,m.sha256);
    else if(t.name==='assert_state'&&m.asserted&&m.sha256&&m.path&&workspace&&
      ['contains','sha256'].includes(t.args?.check)&&state.latestFiles?.[key(workspace,m.path)]?.stale){
      put(m.path,m.sha256);
    }
  }
  if(t.name==='run_tests'||t.name==='assert_state'||(t.name==='project_inspect'&&['diagnostics','architecture'].includes(t.args?.operation))){
    const group=t.args?.operation||t.name;
    const target=m.tests||t.args?.configs||[t.args?.config,t.args?.path].filter(Boolean);
    const k=callKey(group,t.args);
    const checks=state.latestChecks ||= {};
    checks[k]={id,group,step,targets:Array.isArray(target)?target.slice(0,4):[],good};
    if(Object.keys(checks).length>256)delete checks[Object.keys(checks)[0]];
  }
}

export function workSummary(state){
  const files=Object.values(state.latestFiles||{});
  const byStep={};
  for(const {step} of files)if(step)byStep[step]=(byStep[step]||0)+1;
  return {changedFiles:files.length,byStep,
    changed:files.sort((a,b)=>b.id-a.id).slice(0,16).map(({id,path,check})=>({id,path,check})),
    drift:files.filter(f=>f.stale).slice(0,12).map(f=>f.path),
    latestChecks:Object.values(state.latestChecks||{}).sort((a,b)=>b.id-a.id).slice(0,12),
    openChecks:Object.values(state.unresolved||{}).slice(0,20)};
}

export async function verifyWork(job,signal){
  const {state,config}=job.data;
  const roots=[config?.workspacePath,...(config?.workspacePaths||[])].filter(p=>typeof p==='string').map(canonical);
  const changed=[];
  for(const f of Object.values(state.latestFiles||{})){
    signal?.throwIfAborted();
    try{
      if(!roots.includes(canonical(f.workspace)))throw Error('Workspace changed');
      const result=await assertState(f.workspace,f,signal);
      if(!result.meta.asserted)throw Error('Changed file');
      delete f.stale;
    }catch{
      signal?.throwIfAborted();
      f.stale=true;
      changed.push(f.path);
    }
  }
  return changed;
}
