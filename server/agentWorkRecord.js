import {changedEvidence} from './persistentJournal.js';
import path from 'node:path';
import {assertState} from './agentChecks.js';
import {assertionKey,reportedDeletions,testRunner} from './agentResults.js';
import {callKey} from './agentContinuation.js';

const canonical=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
const key=(workspace,file)=>callKey('work-file',canonical(path.resolve(workspace||'.',file)));

// A passing check belongs to a particular revision, even after the tool
// transcript has been folded. Do not store the text of assertions here.
function bindChecks(state, t, workspace) {
  const a=t.args||{}, m=t.meta||{};
  const bind=(file, group, identity)=>{
    if (!file || !workspace) return;
    const k=key(workspace,file);
    const f=state.latestFiles?.[k];
    if (!f) return; // a precondition observed before the first edit
    const id=callKey(group,[k,identity]);
    (f.checks ||= {})[id]={group,version:f.expected ?? null};
    if(state.unresolved)delete state.unresolved['stale:'+id];
  };
  if (t.name==='assert_state' && m.asserted) {
    // Resuming a task may only require confirming a previously completed
    // value. Keep the observed digest, never treat this as an actual write.
    if (m.path && workspace && (m.sha256 || a.check==='absent')) {
      const k=key(workspace,m.path);
      (state.observedVersions ||= {})[k]=m.sha256 ?? null;
    }
    // Several required substrings can coexist. A new exact version/size
    // assertion supersedes its predecessor on the same file.
    bind(m.path, t.name, [a.check,['contains','not_contains'].includes(a.check)?a.expected:null]);
  } else if ((t.name==='project_inspect'||t.name==='code_inspect') && a.operation==='diagnostics') {
    bind(m.path||a.path,t.name,a.configs||a.config);
  }
}

// Keep the original receipts for audit. Only reruns after a new report
// count towards the suites the user actually requested.
export function invalidateReportedTests(state) {
  if(!state.needTests)return;
  const root=state.workspace && canonical(state.workspace);
  for(const proof of Object.values(state.testProofs||{}))
    if(!root||proof.root===root)proof.beforeReport=true;
}

// A resumed, pre-versioning boolean is not proof. Stale tests already have
// specific blocking messages naming the tests to rerun.
export function missingTestRecord(state) {
  const root=state.workspace && canonical(state.workspace);
  const passed=Object.entries(state.testProofs||{}).filter(([id,p])=>
    (!root||p.root===root)&&!p.failed&&!p.beforeReport&&!state.unresolved?.['stale:test:'+id]);
  if(!passed.length || !state.testsPassed)return true;
  const covers=(p,test)=>(p.tests||[]).some(actual=>key(p.root,actual)===key(p.root,test));
  for(const {runner,files} of state.requiredRunners||[]){
    const runs=passed.filter(([,p])=>p.runner===runner);
    if(!runs.length||files.some(test=>!runs.some(([,p])=>covers(p,test))))return true;
  }
  return (state.requiredTests||[]).some(test=>!passed.some(([,p])=>covers(p,test)));
}

// Keep missing observations and unsupported concrete claims visible to both
// the normal completion gate and the independent review, even on a positive vote.
export function checkEvidence(state,answer=''){
  const open=state.unresolved ||= {};
  const root=state.workspace;
  for(const k of Object.keys(open))if(k.startsWith('read:')||k.startsWith('claim:'))delete open[k];
  for(const file of state.requiredReads||[]){
    const id=key(root,file);
    if(!state.readProofs?.[id])open['read:'+id]='조회 기록 없음 · '+file;
  }
  for(const file of reportedDeletions(answer)){
    const id=key(root,file);
    if(state.latestFiles?.[id]?.check!=='absent')open['claim:'+id]='삭제 근거 없음 · '+file;
  }
  if(state.needTests && missingTestRecord(state)){
    const scope=[...(state.requiredRunners||[]).map(r=>r.runner),...(state.requiredTests||[])];
    open['required:tests']='요청한 테스트 실행 및 통과 기록 없음'+(scope.length?' · '+scope.join(', '):'');
  }else delete open['required:tests'];
}

function updateTestProofs(state, t, workspace, good, edited) {
  const m=t.meta||{}, a=t.args||{};
  const suite=t.name==='run_tests' && typeof m.testPassed==='boolean';
  const shell=t.name==='run_powershell' && m.exitCode!=null && testRunner(a.command||'',true);
  if(!workspace || (!suite && !shell && !(edited && state.testProofs)))return;
  const root=canonical(workspace);
  const versions={};
  for(const [k,file] of Object.entries(state.latestFiles||{})){
    if(!file.unchanged && canonical(file.workspace)===root)versions[k]=file.expected??null;
  }
  const version=callKey('tested-files',versions);
  const proofs=state.testProofs ||= {};
  const record=(id,label,passed,runner,tests=[])=>{
    if(passed)proofs[id]={root,version,label,runner,tests};
    else if(proofs[id])proofs[id].failed=true;
  };
  if(suite){
    const runner=m.runner||a.runner||'node';
    // Key by actual tests so a subset, another runner or a different suite
    // cannot clear the remaining checks. Discovery and explicit runs can mix.
    for(const test of m.tests||a.tests||[]){
      record(callKey('run_tests',[root,runner,key(root,test)]),'run_tests '+runner+' '+test,good && m.testPassed,runner,[test]);
    }
  }else if(shell){
    // A command that also changed files cannot prove which bytes it tested.
    record(callKey('shell-test',[root,a.command.trim()]),'PowerShell 테스트 '+shell,good && m.exitCode===0 && !edited,shell,
      (state.requiredTests||[]).filter(test=>a.command.split(/[\s"']+/).some(t=>key(root,t)===key(root,test))));
  }
  const open=state.unresolved ||= {};
  const entries=Object.entries(proofs);
  state.testsPassed=entries.length>0;
  for(const [id,proof] of entries){
    const reason='stale:test:'+id;
    if(proof.root===root){
      if(proof.version===version)delete open[reason];
      else open[reason]=proof.label+' 검사 후 파일 변경 · 최신 버전에서 재실행 필요';
    }
    if(proof.failed || open[reason])state.testsPassed=false;
  }
}

// Rebuild only goal failures. A user correction must supersede the previous
// literal without clearing a failed test, command, write or explicit assertion.
export async function verifyFileGoals(state, goals, signal) {
  const failures = state.unresolved ||= {};
  for (const k of Object.keys(failures)) if (k.startsWith('goal:')) delete failures[k];
  const root = state.workspace;
  let missingTarget = false;
  if(state.allowedFiles?.length){
    const allowed=new Set(state.allowedFiles.map(p=>key(root,p)));
    for(const [id,f] of Object.entries(state.latestFiles||{}))if(!f.unchanged&&!allowed.has(id))
      failures['goal:outside:'+id]='지정 범위 외 변경 · '+f.path;
  }
  for(const p of state.protectedFiles||[]){
    const id=key(root,p);
    const prior=state.originalReads?.[id];
    if(state.latestFiles?.[id]&&!state.latestFiles[id].unchanged){
      failures['goal:'+p]='변경 금지 파일 수정 · '+p;
      continue;
    }
    if(!prior)continue;
    const result=await assertState(root,{path:p,check:'sha256',expected:prior},signal).catch(()=>null);
    signal?.throwIfAborted();
    if(!result?.meta.asserted) failures['goal:'+p]='변경 금지 파일 상태 불일치 · '+p;
    else if(!state.explicitDigest){
      for(const k of Object.keys(state.guessedHashes?.[id]||{}))delete failures[k];
    }
  }
  for (const goal of goals) {
    signal?.throwIfAborted();
    const pathKey = key(root,goal.path);
    const file = state.latestFiles?.[pathKey];
    const written = file && canonical(file.workspace) === canonical(root) &&
      (goal.check === 'absent' ? file.check === 'absent' : file.check === 'sha256');
    const observed = state.observedVersions?.[pathKey];
    const confirmed = !file && (goal.check==='absent' ? observed===null :
      goal.check==='contains' && typeof observed==='string');
    const k = 'goal:' + goal.path;
    if (!written && !confirmed) {
      missingTarget = true;
      failures[k] = (goal.check === 'absent' ? '삭제 기록 없음 · ' : '변경 기록 없음 · ') + goal.path;
      continue;
    }
    // The final byte version of every write is checked by verifyWork. For a
    // requested literal, also check that version against the actual request.
    if (goal.check === 'changed') {
      if (file.unchanged) failures[k]='변경 전후 내용 동일 · '+goal.path;
      continue;
    }
    const result = await assertState(root, goal, signal).catch(() => null);
    signal?.throwIfAborted();
    if (!result?.meta.asserted || (goal.check === 'contains' && result.meta.sha256 !== (written?file.expected:observed))) {
      failures[k] = '요청한 값 확인 필요 · ' + goal.path;
      continue;
    }
    // This fresh check establishes exactly this predicate for the final bytes.
    // Rebind only an existing identical assertion, never a test or another value.
    const proof=callKey('assert_state',[pathKey,[goal.check,goal.check==='contains'?goal.expected:null]]);
    if(file?.checks?.[proof]){
      file.checks[proof].version=file.expected??null;
      delete failures['stale:'+proof];
    }
    if (goal.whole && !state.explicitDigest && result.meta.sha256) {
      // Exact requested content plus a fresh hash supersedes a model's
      // guessed checksum for these same bytes. Never waive a user checksum.
      for(const [id,digest] of Object.entries(state.guessedHashes?.[pathKey]||{})){
        if(digest===result.meta.sha256)delete failures[id];
      }
    }
  }
  return { missingTarget };
}

// This record is independent of the short transcript window. Only paths, hashes,
// observation IDs and check results survive, never tool text or file contents.
export function recordWork(state,t,id,good){
  const m=t.meta||{};
  const workspace=m.workspace||state.workspace;
  if(good && workspace){
    const files=t.name==='read_file'&&m.sha256?[m.path]:t.name==='artifact_diff'?[t.args?.before,t.args?.after]:[];
    if(t.name==='read_file'&&m.path&&m.sha256)
      (state.observedVersions ||= {})[key(workspace,m.path)]=m.sha256;
    for(const f of files)if(f && state.requiredReads?.some(p=>key(workspace,p)===key(workspace,f)))
      (state.readProofs ||= {})[key(workspace,f)]=id;
  }
  if(good && t.name==='read_file' && m.sha256 && workspace && m.path &&
      state.protectedFiles?.some(p=>key(workspace,p)===key(workspace,m.path))){
    (state.originalReads ||= {})[key(workspace,m.path)] ??= m.sha256;
  }
  if(!good && t.name==='assert_state' && ['sha256','bytes'].includes(t.args?.check) &&
      m.asserted===false && workspace && m.path && !state.explicitDigest){
    const hashes=state.guessedHashes ||= {};
    (hashes[key(workspace,m.path)] ||= {})[assertionKey(m.path,t.args,workspace)]=m.sha256||null;
  }
  const step=state.plan?.steps?.find(s=>s.status==='in_progress')?.id;
  let edited=false;
  if(good || (t.name==='run_powershell' && m.trackedChanges?.length)){
    const put=(p,expected,check='sha256',beforeHash)=>{
      if(!p||!workspace)return;
      edited=true;
      const files=state.latestFiles ||= {};
      const k=key(workspace,p);
      const prior=files[k], checks=prior?.checks;
      // Keep the first preimage, even across multiple writes, undo and resume.
      // null means a newly created file. undefined means no preimage was available.
      const initial=prior ? prior.initial : beforeHash;
      const unchanged=initial!==undefined && initial===(expected??null);
      files[k]={id,workspace,path:p,check,expected,step,checks,initial,unchanged};
      // Only retire a proof if the tool saw precisely that version before
      // publishing. An unrelated external change must still fail validation.
      if(beforeHash!==undefined && beforeHash!==(expected??null)){
        for(const [n,proof] of Object.entries(state.assertions||{})){
          if(proof.workspace && canonical(proof.workspace)!==canonical(workspace))continue;
          for(const item of proof.files||[proof]){
            if(!item.path || item.replacedBy || key(workspace,item.path)!==k)continue;
            const digest=item.check==='absent'?null:item.check==='sha256'?item.expected:item.sha256;
            if(digest===beforeHash){item.replacedBy=id;changedEvidence(state,n)}
          }
        }
      }
      for (const [proof,verified] of Object.entries(checks||{})) {
        const failures=state.unresolved ||= {};
        const reason='stale:'+proof;
        if(verified.version===(expected??null))delete failures[reason];
        else failures[reason]=verified.group+' 검사 후 파일 변경 · '+p;
      }
    };
    if(t.name==='run_powershell'&&m.trackedChanges){
      for(const f of m.trackedChanges)put(f.path,f.sha256??undefined,f.sha256?'sha256':'absent',f.beforeHash);
    }else if(t.name==='apply_edits'&&m.fileVerified){
      for(const file of m.files||[])put(file.path,file.sha256,'sha256',file.beforeHash);
    }else if(t.name==='delete_file')put(m.path,undefined,'absent',m.beforeHash);
    else if(m.fileVerified&&m.sha256)put(m.path,m.sha256,'sha256',m.beforeHash);
    else if(t.name==='assert_state'&&m.asserted&&m.sha256&&m.path&&workspace&&
      ['contains','sha256'].includes(t.args?.check)&&state.latestFiles?.[key(workspace,m.path)]?.stale){
      put(m.path,m.sha256);
    }
    if(good)bindChecks(state,t,workspace);
  }
  updateTestProofs(state,t,workspace,good,edited);
  if(t.name==='run_tests'||t.name==='assert_state'||(['project_inspect','code_inspect'].includes(t.name)&&['diagnostics','architecture'].includes(t.args?.operation))){
    const group=t.args?.operation||t.name;
    const target=m.tests||t.args?.configs||[t.args?.config,t.args?.path].filter(Boolean);
    const k=callKey(group,[workspace,t.args]);
    const checks=state.latestChecks ||= {};
    checks[k]={id,group,step,targets:Array.isArray(target)?target.slice(0,4):[],good};
    if(Object.keys(checks).length>256)delete checks[Object.keys(checks)[0]];
  }
}

export function workSummary(state){
  const files=Object.values(state.latestFiles||{}).filter(f=>!f.unchanged);
  const byStep={};
  for(const {step} of files)if(step)byStep[step]=(byStep[step]||0)+1;
  return {changedFiles:files.length,byStep,
    unchanged:Object.values(state.latestFiles||{}).filter(f=>f.unchanged).slice(0,16).map(f=>f.path),
    changed:files.sort((a,b)=>b.id-a.id).slice(0,16).map(({id,path,check})=>({id,path,check})),
    drift:files.filter(f=>f.stale).slice(0,12).map(f=>f.path),
    latestChecks:Object.values(state.latestChecks||{}).sort((a,b)=>b.id-a.id).slice(0,12),
    openChecks:Object.values(state.unresolved||{}).slice(0,20)};
}

export async function verifyWork(job,signal){
  const {state,config}=job.data;
  return verifyVersions(state,[config?.workspacePath,...(config?.workspacePaths||[])],signal);
}

export async function verifyVersions(state,workspaces,signal){
  const roots=workspaces.filter(p=>typeof p==='string').map(canonical);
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
