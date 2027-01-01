// A plan is a proposal. Only completed observations from earlier model rounds
// can support a change. Never trust evidence copied from client-supplied plans.
import path from 'node:path';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {scopedPath} from './agentChecks.js';
import {resolveWorkspaceTarget} from './workspace.js';
import {fileKey} from './workspaceWrites.js';
import {assertionKey,requestFiles} from './agentResults.js';
import {shellScope,isCheck} from './shellScope.js';

const paths={type:'array',items:{type:'string',minLength:1}};
export const investigationSchema={
  type:'object',additionalProperties:false,
  description:'After inspection, before changing code. Give public findings, not private reasoning. List existing and new targets, and actually read sources including existing targets.',
  required:['targets','sources','cause','impact','verification'],
  properties:{
    targets:{...paths,description:'Only actual writes. Use [] for inspection, syntax checks and tests without edits. Plain workspace-relative paths (absolute for secondary workspaces), no annotations.'},
    sources:{...paths,description:'Exact file paths from earlier successful read_file results. Include inspected inputs, callers, tests and configuration. No directories, commands or comments.'},
    cause:{type:'string',description:'Observed symptom → entry point → responsible behavior, or design and integration point for new work.'},
    impact:{type:'string',description:'Affected callers, data, constraints and regression risks.'},
    verification:{type:'string',description:'Specific check and expected behavior.'},
  },
};

export const investigateFirst=[
  'Investigation first, for every task. Identify intent, constraints, relevant scope and verification. Use supplied facts for self-contained questions. Inspect current state for lookups. Never claim unseen coverage.',
  'Before changes investigate the full relevant path. For defects inspect implementations, reproduce safely when possible, trace inputs → callers → failing behavior → consumers, check alternative causes, references, tests and limits. For new work inspect destination, conventions and integration. Resolve material gaps via read-only discovery or authorized isolated diagnostics. Never probe by editing.',
  'Code, configuration, defects or complex changes require separate investigation, diagnosis, implementation and verification milestones. Read all requested inputs and existing targets with read_file. Inspect related callers/tests and search references via grep_search or project_inspect. List the directory before creating code.',
  'Register the initial checklist before discovery. Wait for inspection results before submitting investigation. For inspection or verification alone use targets:[] and cite read files in sources. Directories and tool checks are recorded separately. For edits trace each existing target with a specific reference search or a cited caller/test before submitting.',
  'After results submit update_plan with summary or steps and investigation:{targets,sources,cause,impact,verification}. Use actual paths and concise findings in the user’s language. Separate observations, hypotheses and planned checks. Never invent evidence. Once accepted, act within scope, then verify. Omit investigation on progress and completion unless the scope or diagnosis needs revision. Simple exact text assignments need no diagnosis. Use file tools. Never bypass investigation via commands or delegation.',
  'Use separate calls for independent checks, builds and launches. Prefer code_inspect diagnostics for syntax, run_tests for tests, assert_state for files. A command exit covers the whole invocation. Never infer individual success from printed markers. Keep planned checks distinct from observed results.',
  'For PowerShell read explicit script and test inputs first. For launches include inspected scripts in investigation.sources. Declare extra inputs in input_paths. Use track_paths or output_paths only for actual writes and include those destinations in investigation.targets. Declare paths relative to workspace, even after cd. Reuse current reads.',
  'Respect user tool and command restrictions in discovery and recovery too. When only a specific command is allowed, use only that command and permitted dedicated tools. Never add auxiliary shell probes. Verify saved text against the requested content and independent inputs. Do not guess sizes or hashes. Verify byte identity when required.',
  'On failure stop changes. Inspect the failed assumption and current version, revise and verify. After plan validation errors reuse valid evidence and inspect only gaps. Track corrections and recheck final behavior. Identify concrete blockers if inspection is impossible.',
].join('\n');

const sourceFile=/(?:\.(?:[cm]?[jt]sx?|vue|svelte|astro|css|s[ac]ss|less|html?|xml|java|kt|kts|swift|dart|pyw?|rb|go|rs|php|cs|fs|cpp|cxx|cc|c|h|hpp|sh|bash|ps1|bat|cmd|sql|lua|toml|ya?ml|ini|conf|jsonc?|gradle|dockerfile|ipynb|r|exs?|scala|pl|prisma|graphql|proto|tf|lock)|(?:^|[\\/])(?:Dockerfile|Makefile|CMakeLists\.txt|\.env(?:\.\w+)?))$/i;
const technical=/(?:틀렸|틀린|잘못|이상하|이상해|버그|결함|오류|에러|오작동|먹통|고장|원인|재현|작동하지|안\s*(?:돼|되|됨|떠|나와)|중복|누락|예외|충돌|수리|리팩터|리팩토|회귀|함수|소스\s*코드|코드\s*(?:수정|변경|개선|구현)|기능\s*(?:구현|변경|수정|개선|추가)|하네스|프로젝트|최적화|전수조사|마이그레이션|연동|배포|\b(?:bug|defect|fix|debug|implement|refactor|regression|migrate|migration|broken|crash|fails?|failing|failure|investigate|root cause|deploy|optimize|codebase)\b)/i;
const plainData=/\.(?:txt|md|mdx|csv|tsv|log|rst|text|adoc)$/i;
const control=/^(?:browser_(?:click|type|press_key|select|drag|upload|dialog|eval)|desktop_(?:click|drag|type|hotkey)|mobile_(?:tap|swipe|type|key|press|input))/;
const views=/^(?:browser_(?:snapshot|read|screenshot)|desktop_(?:screenshot|windows)|mobile_(?:screen|info))$/;
const inspecting=/^(?:list_directory|search_files|grep_search|project_inspect|code_inspect|read_file|artifact_diff|git_status)$/;
const commandTool=name=>name==='run_powershell'||name==='bg_start';
const diagnostic=a=>isCheck(shellScope(a).kind);
const oneLine=s=>typeof s==='string'?s.replace(/\s+/g,' ').trim().slice(0,500):'';
const unique=a=>[...new Set(a)];
const pathList=a=>Array.isArray(a)?unique(a.filter(f=>typeof f==='string'&&f.trim())):[];

export function changePaths(name,a){
  if(['write_file','edit_file','delete_file'].includes(name))return [a.path];
  if(name==='apply_edits'&&!a.preview_only)return a.edits.map(e=>e.path);
  if(name==='init_agents_md')return [a.filename||'AGENTS.md'];
  if(name==='browser_downloads'&&a.action==='copy_to_workspace')return [a.target_path||a.filename];
  if(name==='skill_save'&&a.scope!=='global')return ['skills/'+a.slug+'/SKILL.md'];
  if(commandTool(name))return shellScope(a).targets;
  return [];
}

// Show the pre-change reviewer the same factual first submission as the
// final reviewer. No reconstructed display IDs, client plan or transcript.
// A checklist documents procedure; it cannot prove an inspection or edit.
function preflightPlan(history){
  if(!history)return;
  const first=history.events?.[0];
  if(history.version!==2||!history.fromStart||first?.attempt!==1)return {fromStart:false};
  // A compact, server-owned procedure receipt prevents the reviewer asking
  // the agent to prove a resubmission it cannot inspect. Never replay prose.
  const checklist=({attempt,afterObservation,accepted,stepCount,submittedSteps})=>{
    let partial=stepCount>0&&stepCount!==(submittedSteps?.length||0);
    const shorten=(v,n)=>{
      if(v==null||v.length<=n)return v;
      partial=true;
      return v.slice(0,n).replace(/[\uD800-\uDBFF]$/,'');
    };
    const steps=submittedSteps?.slice(0,24).map(s=>({
      id:shorten(s.id,100),title:shorten(s.title,160),status:shorten(s.status,20),
    }));
    return {attempt,afterObservation,...(accepted!==undefined?{accepted}:{}),stepCount,submittedSteps:steps,
      ...(partial||stepCount>24?{partial:true}:{})};
  };
  const attempts=history.events.slice(0,4).map(({attempt,accepted,afterObservation,
    investigation,reason,sameAsPrior,stepCount})=>({attempt,accepted,afterObservation,
      investigation,reason,sameAsPrior,stepCount}));
  return {fromStart:true,first:checklist(first),attempts,
    ...(history.acceptedChecklist?{acceptedChecklist:checklist(history.acceptedChecklist)}:{})};
}

// Observations are small, scoped by canonical path. Stored hashes bind both
// targets and dependencies to the versions on which the diagnosis was based.
export function createInvestigation({work,roots,root,goal,observed,readCache,persistent,review,signal,book,discover}){
  const s=work.investigation ||= {round:0,probes:[],screens:{},pending:{}};
  // Keep raw observations out of the checkpoint. Persistent already journals
  // them. Rehydrate read identities from committed server observations only.
  const files=new Map(),excerpts=new Map(),samples=new WeakMap();
  const recovery=new Map();
  let collected=[];
  // Raw evidence belongs only to the review request, never to the saved plan.
  const observations=new Map(),receipts=[...(s.checks||[])];
  for(const item of work.evidence||[]){
    if(item.tool!=='read_file'||!item.good)continue;
    const proof=work.assertions?.[item.id];
    if(!proof?.path||proof.replacedBy||!item.sha256)continue;
    const base=proof.workspace||root, key=fileKey(path.resolve(base,proof.path));
    // An unchanged-version receipt after a failure points to earlier bytes.
    // Never re-enable an old observation until a new read has confirmed it.
    if(!item.revalidated||files.get(key)?.sha256!==item.sha256)excerpts.set(key,item.result);
    const round=item.id<=s.restartAfter?(s.after??-1):s.round;
    files.set(key,{root:base,path:proof.path,round,sha256:item.sha256});
  }
  let validFiles=0, refreshAfter=-1, findingRound=-1;
  // Ephemeral only. A restored or folded conversation must not reuse text
  // that is no longer available to the model.
  let priorInputs;
  for(const e of files.values())if(e.round>(s.after??-1))validFiles++;
  if(technical.test(goal))s.active=true;
  let text=goal;
  const location=(f,workspace,readAlias=false)=>{
    const {workspaceRoot,adjustedPath}=resolveWorkspaceTarget(roots,root,workspace,f,{readAlias});
    if(!roots.some(r=>fileKey(r)===fileKey(workspaceRoot)))throw Error('Outside current workspaces.');
    const {resolved,relative}=scopedPath(workspaceRoot,adjustedPath||'.');
    return {key:fileKey(resolved),resolved,root:workspaceRoot,path:relative};
  };
  const inputLocation=p=>location(p,undefined,true);
  const info=async f=>{
    signal?.throwIfAborted();
    const st=await fs.stat(f.resolved).catch(e=>{if(e.code!=='ENOENT')throw e;return null});
    signal?.throwIfAborted();
    if(!st)return null;
    if(st.isDirectory())return 'directory';
    if(!st.isFile())throw Error('Expected a regular file.');
    const digest=createHash('sha256');
    const handle=await fs.open(f.resolved,'r');
    // A signal already aborted during open() can make a newly created
    // ReadStream emit an unhandled error before the async iterator attaches.
    // Keep cancellation and close on this one promise, including empty files.
    try{
      const bytes=Buffer.allocUnsafe(Math.min(65536,Math.max(4096,st.size+1)));
      signal?.throwIfAborted();
      for(;;){
        const {bytesRead}=await handle.read(bytes,0,bytes.length,null);
        signal?.throwIfAborted();
        if(!bytesRead)break;
        digest.update(bytes.subarray(0,bytesRead));
      }
    }
    finally{await handle.close()}
    return digest.digest('hex');
  };
  // A failed action invalidates the diagnosis. Keep the former byte versions
  // in memory only so a new disk read can acknowledge unchanged content without
  // sending the full text twice. Old observations cannot satisfy relevant().
  function supportingInputs(approved){
    if(!approved?.targets?.length || !readCache?.get)return;
    const targets=new Set(approved.targets.map(f=>f.key)),versions=new Map();
    for(const f of approved.sources||[]){
      const e=files.get(f.key);
      if(!targets.has(f.key)&&e?.cacheKey&&e.sha256===approved.versions?.[f.key]&&
         readCache.get(e.cacheKey)===e.sha256)versions.set(f.key,e.sha256);
    }
    if(versions.size)return {targets,versions,paths:approved.targets.map(f=>f.path)};
  }
  function reproductionInputs(){
    // Running a test can change its inputs even if it only reports an
    // assertion failure. Discard all search results and require full-file
    // hashes for every reused read, including any proposed edit target.
    const versions=new Map();
    for(const [key,e] of files){
      // A new failing case may follow a correction or an earlier failure.
      // Keep only still-visible candidates, never their old diagnosis.
      if(!current(e)&&priorInputs?.versions.get(key)!==e.sha256)continue;
      if(e.cacheKey&&readCache?.get(e.cacheKey)===e.sha256)versions.set(key,e.sha256);
    }
    if(versions.size)return {reproduced:true,versions,targets:priorInputs?.targets};
  }
  const reset=(why,clear=false,recheckInputs=false)=>{
    recovery.clear();
    collected=[];
    delete s.postChangeProbe;
    const carried=!clear&&!s.decision&&priorInputs?.targets&&!priorInputs.reproduced?priorInputs:undefined;
    priorInputs=recheckInputs?(supportingInputs(s.decision)??carried):undefined;
    if(s.decision)s.previous=s.decision.cause;
    delete s.decision;
    delete s.reviewAfter;
    s.failure=why;
    delete s.reviewGap;
    s.after=s.round;
    s.screens={};
    s.phase='recheck';
    s.restartAfter=work.sequence||0;
    validFiles=0;
    delete s.reviewProposal;
    s.probes=[];
    if(clear){
      delete s.previous;
      delete s.blocked;
      delete s.checkGap;
      // Steering invalidates the diagnosis, not the fact that a command
      // already ran. These receipts cannot satisfy a fresh verification.
      if(s.checks)s.checks=s.checks.map(c=>({...c,beforeSteering:true}));
      for(const receipt of receipts)receipt.beforeSteering=true;
    }
  };
  // A known external revision invalidates the diagnosis and search results.
  // Keep only visible, previously cited supporting reads as candidates. Every
  // target must be reopened and each candidate must still pass checkSource.
  function drift(f){
    reset('조사 후 변경됨 · '+f.path,false,true);
    priorInputs?.versions.delete(f.key);
    if(!priorInputs?.versions.size)priorInputs=undefined;
  }
  // A reviewer requesting one missing fact has not observed a mutation.
  // Keep independent reads/searches and recheck their hashes before any edit.
  const requestEvidence=gap=>{
    delete s.decision;
    s.reviewAfter=s.round;
    s.screens={};
    s.phase='recheck';
    s.blocked=true;
    // Keep reviewer feedback for the agent, never as evidence against a
    // subsequent report. A genuine execution failure remains independently.
    s.reviewGap=oneLine(gap);
    s.failure ||= '조사 보고서 보완 필요';
    return 'Review needs more evidence: '+gap;
  };
  const current=entry=>entry && entry.round>(s.after??-1);
  const relevant=entry=>current(entry)&&entry.round<s.round;
  const reusableFiles=()=>[...files.values()].filter(current);
  function guidance(){
    const valid=reusableFiles();
    const names=valid.slice(-8).map(f=>f.path).join(', ').slice(0,360);
    const hint=priorInputs?.versions?.size?' Server can recheck previously approved supporting files by hash. Keep their paths in sources. ':'';
    return hint+(valid.length?'Reuse '+valid.length+' prior read(s) unless changed, including '+names+'. ':'')+
      'Check only the missing facts, then resubmit update_plan with corrected findings. Do not request user approval for an evidence gap.';
  }
  const tracked=()=>s.active||s.failure;
  const phase=()=>s.phase || 'inspect';
  function view(){
    if(!tracked())return;
    const d=s.decision;
    const rechecked=d?.rechecked?.filter(k=>!current(files.get(k))).length||0;
    // The display may advance after independent reconciliation. Never
    // resurrect the pre-failure write decision or its authorization.
    const probe=s.postChangeProbe&&work.probes?.[s.postChangeProbe];
    const verified=probe?.resolvedByRead&&probe.recheck?.hash===probe.resolvedByRead&&
      probe.recheck.id>probe.at&&!s.report&&!s.blocked&&!Object.keys(s.pending).length&&
      !Object.keys(work.unresolved||{}).length;
    const display=verified?'verify':phase();
    return {phase:display,files:validFiles+rechecked,checks:s.probes.length,
      ...(d?{cause:d.cause,impact:d.impact,verification:d.verification,targets:d.targets.map(t=>t.path),reviewed:d.reviewed}:{}),
      ...(s.failure&&display!=='verify'?{failure:s.reviewGap||s.failure}:{})};
  }
  // Report only observed outcomes to the independent reviewer. A refused
  // lookup did not run. Never turn a future check into a prerequisite for
  // the change that makes it possible.
  function recordCheck(t,good){
    const {name,meta:m={},args:a={}}=t;
    if(!['run_tests','run_powershell','code_inspect','project_inspect','assert_state','bg_start'].includes(name))return;
    if(m.interruptedByUser||t.status==='rejected')return;
    const skipped=!!(m.notExecuted||m.investigationRequired||m.protectedTarget||m.stalledRepeat||m.invalidTestSelection);
    const observed=m.exitCode!=null||typeof m.testPassed==='boolean'||m.asserted!=null||
      (name==='code_inspect'||name==='project_inspect')&&a.operation==='diagnostics'&&(good||m.diagnostics!=null);
    if(!skipped&&!observed)return;
    const check={name,round:s.round,outcome:skipped?'not_executed':good?(m.syntaxFinding?'finding':'passed'):'failed',
      ...(skipped?{}:{exitCode:m.exitCode,testPassed:m.testPassed,diagnostics:m.diagnostics,
        ...(name==='run_powershell' && Number.isFinite(m.timeoutSeconds) ? {timeout_seconds:m.timeoutSeconds} : {}),
        path:m.path||a.path,tests:m.tests?.slice(0,6)})};
    if(skipped&&name==='run_powershell'&&m.investigationRequired&&m.shellKind){
      // Distinguish a blocked prerequisite from a failed or completed test.
      // Never provide a free-form model command as reviewer instructions.
      check.scope=m.shellKind;
      check.blockedBy=m.shellIssue;
      if(m.shellIssue==='missing-investigation')check.requiresInvestigationFirst=true;
    }
    // Stage annotations are untrusted hints only. A failed process stays
    // failed. Keep the actual outcomes even during a burst of blocked calls.
    if(!skipped){
      if(name==='run_powershell'){
        check.scope=m.shellKind||'process';
        if(m.shellRunner)check.runner=m.shellRunner;
        if(m.shellTotals)check.totals=m.shellTotals;
        if(m.reportedStages?.length)check.reportedStages=m.reportedStages;
        if(m.reportedFailure)check.reportedFailure=m.reportedFailure;
        if(m.timedOut)check.timedOut=true;
      }
      if(name==='run_tests'&&m.totals){
        const {pass,fail,skipped,cancelled}=m.totals;
        check.totals={pass,fail,skipped,cancelled};
      }
      if(name==='code_inspect'&&m.diagnostics!=null)check.scope='syntax';
      if(m.sha256)check.sha256=m.sha256;
    }
    // Bounded, chronological, with separate slots for actual and skipped checks.
    // Shell stdout can contain unrelated private data. Keep all structured
    // outcomes, including failures, without forwarding commands or shell logs.
    if(!skipped)receipts.push({...check,tests:m.tests,
      ...(['run_tests','code_inspect','project_inspect'].includes(name)?{output:t.output}:{})});
    const entries=[...(s.checks||[]),check];
    const keep=new Set([true,false].flatMap(skip=>entries.filter(c=>
      (c.outcome==='not_executed')===skip).slice(skip?-3:-6)));
    s.checks=entries.filter(c=>keep.has(c));
  }
  function observe(t,good){
    recordCheck(t,good);
    const {name,args:a={},meta:m={}}=t;
    if(m.notExecuted||m.investigationRequired||m.interruptedByUser||m.protectedTarget||t.status==='rejected')return;
    if(!good){
      // No assertion has been evaluated. A mandatory invalid predicate is
      // still outstanding in trackChecks, but no prior read was invalidated.
      if(name==='assert_state'&&m.invalidAssertion&&m.noEvidence&&!m.fileChanged)return;
      if(name==='run_tests'&&typeof m.testPassed!=='boolean'&&m.exitCode==null&&!m.timedOut)return;
      if(t.status==='error'&&!m.invalidTestSelection&&!m.stalledRepeat&&
        (['write_file','edit_file','apply_edits','delete_file','run_tests','code_inspect','run_powershell','bg_start'].includes(name)||
        (name==='assert_state'&&(s.active||a.check==='contains'||a.check==='not_contains'))||m.hooksPassed===false||m.diagnostics>0)){
        const failure=name+' 실패 · '+oneLine(m.path||a.path||m.tests?.join(', ')||'원인 및 현재 상태 확인 필요');
        const readOnly=(name==='code_inspect'||name==='project_inspect')&&a.operation==='diagnostics'||name==='assert_state';
        const unchanged=!m.fileChanged&&!m.trackedChanges?.length&&m.hooksPassed!==false;
        const probeRoot=m.workspace||a.workspace||root;
        const afterChange=unchanged&&name==='assert_state'&&m.asserted===false&&m.sha256&&m.path&&
          ['implement','verify'].includes(phase())&&s.decision?.versions[fileKey(path.resolve(probeRoot,m.path))]===m.sha256;
        delete s.postChangeProbe;
        // A pre-edit diagnostic can be the very defect under investigation.
        // Keep prior observations, never credit the failure as a successful
        // probe. analyze() rechecks every digest and trackChecks keeps the
        // failed check open until that check actually passes.
        const exploring=unchanged&&!s.decision&&!s.report&&!Object.keys(s.pending).length;
        const reproduced=name==='run_tests'&&m.testPassed===false&&m.totals?.fail>0||
          name==='run_powershell'&&m.shellKind==='test'&&m.exitCode>0&&m.shellTestPassed===false&&m.shellTotals?.fail>0;
        if(exploring&&reproduced&&!m.timedOut&&!m.aborted&&!s.previous){
          const candidates=reproductionInputs();
          reset(failure);
          priorInputs=candidates;
        }else if(readOnly&&exploring){
          s.failure=failure;
          s.phase='recheck';
          findingRound=refreshAfter=s.round;
          if(m.diagnostics>0||m.asserted===false)delete s.reviewProposal;
        }else{
          // A failed foreground command may have changed even untracked
          // files. Revalidate cited dependencies by full digest, require a
          // new target read, and never carry forward the old authorization.
          const completedShell=name==='run_powershell'&&Number.isInteger(m.exitCode)&&m.exitCode>0;
          reset(failure,false,unchanged&&!m.timedOut&&!m.aborted&&
            (readOnly||name==='run_tests'||completedShell));
          if(afterChange)s.postChangeProbe=assertionKey(m.path,a,probeRoot);
        }
      }
      return;
    }
    if(m.syntaxFinding)return; // A reported finding cannot clear a failed or pending validation.
    if(s.blocked==='lookup'&&(inspecting.test(name)||name==='run_powershell'&&diagnostic(a)&&!m.fileChanged))
      delete s.blocked;
    if(s.blocked==='check'&&!m.fileChanged){
      const match=name==='run_powershell'&&m.exitCode===0&&s.checkGap?.id===shellId(a);
      const resolved=name==='code_inspect'&&a.operation==='diagnostics'&&m.diagnostics===0&&s.checkGap?.kind==='syntax'
        ?[m.path]:name==='run_tests'&&m.testPassed&&s.checkGap?.kind==='test'&&s.checkGap.runner===m.runner?m.tests:null;
      if(resolved?.length&&s.checkGap.paths.length){
        const done=new Set(resolved.map(p=>fileKey(path.resolve(m.workspace||root,p))));
        s.checkGap.paths=s.checkGap.paths.filter(p=>!done.has(p));
        if(!s.checkGap.paths.length)delete s.blocked;
      }
      if(match)delete s.blocked;
      if(!s.blocked)delete s.checkGap;
    }
    const round=s.round;
    if(s.reviewAfter!=null && round>s.reviewAfter &&
      (inspecting.test(name)||name==='run_tests'||name==='assert_state'||commandTool(name)&&m.exitCode===0))
      delete s.reviewProposal;
    if(name==='read_file'&&m.sha256&&m.path){
      const key=fileKey(path.resolve(m.workspace||root,m.path));
      if(!current(files.get(key)))validFiles++;
      if(!m.revalidated){
        // Keep recent disjoint excerpts of this byte version. A narrow second
        // lookup must not discard the caller or definition from the first.
        const previous=observations.get(key);
        const ranges=previous?.sha===m.sha256?previous.ranges:new Map();
        const start=m.startLine??a.start_line??1,end=m.endLine??a.end_line;
        ranges.set(JSON.stringify([start,end]),String(t.output||''));
        observations.set(key,{sha:m.sha256,ranges});
        excerpts.set(key,[...ranges.values()].join('\n…\n'));
        if(!m.paged&&!m.noEvidence)book?.remember({key},m.sha256,start,end);
      }
      files.set(key,{path:m.path,root:m.workspace||root,round,sha256:m.sha256,start:m.startLine??a.start_line??1,end:m.endLine??a.end_line,
        cacheKey:m.startLine!=null?JSON.stringify([key,m.startLine,m.endLine]):undefined});
      if(!s.decision&&sourceFile.test(m.path)&&work.requestedChange)s.active=true;
      if(!s.decision&&s.active&&!s.failure)s.phase='analyze';
    }else if(inspecting.test(name)){
      // Older receipts only report skipped. Never assume those are assets.
      const binaries=name==='grep_search'&&m.scanned>0?m.binaryAssets||0:0;
      const probe={name,round,path:a.path||'.',root:m.workspace||root,operation:a.operation,
        query:oneLine(a.pattern||a.query||a.name),count:m.count,
        ...(binaries?{binaryAssets:binaries,scanned:m.scanned}:{}),
        partial:!!(m.truncated||m.offset||m.partial||m.searchFailed||m.noEvidence||m.skipped>binaries)};
      s.probes=s.probes.filter(r=>r.name!==name||r.path!==probe.path||r.query!==probe.query||r.root!==probe.root);
      s.probes.push(probe);
      // Search excerpts help a reviewer distinguish a relevant hit from a
      // similarly named file. Keep the sample out of the on-disk checkpoint.
      samples.set(probe,{sample:String(t.output||''),query:a.pattern||a.query||a.name||probe.query,
        ...(m.matchPaths?.length?{matchPaths:m.matchPaths}:{})});
    }
    if(['browser_open','browser_tabs'].includes(name))delete s.screens.browser;
    if(name==='desktop_focus_window'||name==='desktop_open_app')delete s.screens.desktop;
    if(views.test(name))s.screens[name.split('_')[0]]=round;
    if(control.test(name)){
      delete s.blocked;
      delete s.screens[name.split('_')[0]];
    }
    if(m.fileChanged||m.trackedChanges?.length||name==='delete_file'||commandTool(name)&&!diagnostic(a)){
      delete s.postChangeProbe;
      if(commandTool(name)&&!m.fileChanged&&s.decision)s.phase='implement';
      delete s.blocked;
      if(s.decision){
        s.phase='implement';
        for(const f of m.files||m.trackedChanges||[m]){
          if(!f.path||f.changed===false)continue;
          const key=fileKey(path.resolve(m.workspace||root,f.path));
          s.decision.versions[key]=f.sha256??null;
          s.pending[key]=f.path;
          recovery.clear();
        }
      }
    }
    // A file re-read can already have cleared pending. A later command
    // can move phase back to implement. Honor a fresh passing test suite.
    if(s.report || Object.keys(s.pending).length ||
       (s.decision && s.phase==='implement' && name==='run_tests' && m.testPassed===true && !m.noEvidence)){
      const verifiedPath=m.path||a.path;
      const fileCheck=verifiedPath&&(name==='assert_state'||name==='read_file'&&m.sha256||
        (name==='code_inspect'||name==='project_inspect')&&a.operation==='diagnostics');
      const key=fileCheck?fileKey(path.resolve(m.workspace||root,verifiedPath)):null;
      const suite=name==='run_tests'&&m.testPassed||name==='project_inspect'&&!verifiedPath&&a.operation==='diagnostics'||
        name==='run_powershell'&&m.shellKind==='test'&&m.shellTestPassed&&!m.fileChanged;
      if(name==='run_powershell'&&m.shellKind==='syntax'&&!m.fileChanged&&m.exitCode===0)
        for(const p of m.shellFiles||[])delete s.pending[fileKey(path.resolve(m.workspace||root,p))];
      if(key)delete s.pending[key];
      if(suite)s.pending={};
      // A check that predates a user's correction cannot close the task.
      // An unrelated file lookup or a deferred tool call is not a recheck.
      if(s.report && round>s.report.after && (suite || key&&s.report.targets.includes(key)))
        delete s.report;
      if(!s.report&&!Object.keys(s.pending).length){
        // Reading a reported target establishes freshness, not a diagnosis.
        // A successful assertion, diagnostic or suite is a verification.
        s.phase=s.failure && !s.decision && work.requestedChange && !suite && name==='read_file' ? 'recheck' : 'verify';
      }
    }
  }

  const instructions='Inspect current files with read_file and related callers/tests via grep_search or project_inspect. Wait for results, then use update_plan with summary and investigation:{targets:[paths to change],sources:[read paths],cause:"observed path or design",impact:"affected callers and risks",verification:"expected result and test"}.';
  // For a syntax findings report the inspection itself can be the requested
  // evidence. It cannot supply source text, a mandatory read or a change
  // decision. Only full server receipts in this run carry the tool output.
  async function diagnosticScope(report){
    if(!work.contract?.reportSyntax||work.contract.editing||work.requestedChange!==false||
       work.requiredReads?.length||work.requiredTests?.length||work.investigationGoals?.length||
       s.failure||s.blocked||s.report||Object.keys(s.pending).length||
       Object.keys(work.latestFiles||{}).length||Object.keys(work.unresolved||{}).length)return;
    const names=new Set();
    for(const f of requestFiles(text)){
      try{names.add(inputLocation(f.path).key)}catch{return}
    }
    if(!names.size)return;
    const cited=[...pathList(report.targets),...pathList(report.sources)];
    if(cited.some(p=>!names.has(inputLocation(p).key)))return;
    const checks=new Map();
    for(const c of receipts){
      if(c.name!=='code_inspect'||c.scope!=='syntax'||!c.path||c.beforeSteering||!relevant(c))continue;
      const key=fileKey(path.resolve(root,c.path));
      if(names.has(key))checks.set(key,c);
    }
    if(checks.size!==names.size)return;
    const sources=[];
    for(const [key,c] of checks){
      if(!['passed','finding'].includes(c.outcome)||!c.sha256||!c.output)return;
      let data;
      try{data=JSON.parse(c.output)}catch{return}
      if(data?.operation!=='diagnostics'||data.truncated!==false||data.sha256!==c.sha256||
         data.count!==c.diagnostics||data.items?.length!==data.count)return;
      const f=location(c.path,root);
      if(f.key!==key)return;
      if(await info(f)!==c.sha256)return {error:'Source changed. Repeat the syntax diagnostics on the current version.'};
      if(relevant(files.get(key)))sources.push(f);
    }
    return {targets:[],sources,scopeAdjusted:{diagnostics:checks.size}};
  }
  // Classify paths using current user requirements and server observations,
  // never a model's prose. A check subject still needs a prior read and a
  // matching digest. A directory observation cannot stand in for a file.
  async function reportScope(report,inspected){
    const diagnostic=await diagnosticScope(report);
    if(diagnostic)return diagnostic;
    const inputs=new Set();
    if(work.requestedChange===false && work.contract?.editing===false && !work.investigationGoals?.length){
      for(const p of [...(work.protectedFiles||[]),...(work.requiredReads||[]),...(work.requiredTests||[])])
        inputs.add(fileKey(path.resolve(root,p)));
    }
    const sources=new Map(),targets=new Map();
    let moved=0,listed=0;
    for(const p of pathList(report.targets)){
      const input=inputs.size?inputLocation(p):null;
      if(input&&inputs.has(input.key)){
        sources.set(input.key,input);
        moved=sources.size;
      }else{
        const f=location(p);
        // A registered input with a trailing explanation must not turn
        // into permission to create a non-existent file of that name.
        const annotated=/^(.+?)\s+[(\[]/.exec(p);
        if(inputs.size&&annotated&&inputs.has(inputLocation(annotated[1]).key)&&await info(f)===null)
          return {error:'Cite exact file paths without notes. For inspection use targets:[] and place the inspected file in sources.'};
        targets.set(f.key,f);
      }
    }
    for(const p of pathList(report.sources)){
      const f=inputLocation(p);
      if(!files.has(f.key)&&!targets.has(f.key)&&!sources.has(f.key)&&
         inspected.some(e=>e.name==='list_directory'&&!e.partial&&fileKey(e.root)===fileKey(f.root)&&
           fileKey(path.resolve(e.root,e.path))===f.key)&&await info(f)==='directory'){
        listed++;
        continue;
      }
      sources.set(f.key,f);
    }
    return {targets:[...targets.values()],sources:[...sources.values()],
      ...(moved||listed?{scopeAdjusted:{inputs:moved,directories:listed}}:{})};
  }
  // Suggest only a mechanical observation within an inspected folder.
  // The new result is visible to the working model before it becomes
  // eligible in a later round. It cannot approve or run an edit.
  async function recover(kind,f,folder,pattern){
    if(!discover)return;
    const args={path:folder,limit:80,...(pattern?{pattern}:{depth:1})};
    const key=JSON.stringify([kind,f.root,folder,pattern,files.get(f.key)?.sha256]);
    if(recovery.has(key))return;
    const result=await discover(f.root,kind,args,text).catch(()=>{signal?.throwIfAborted()});
    if(!result?.meta||result.meta.searchFailed||result.meta.noEvidence)return;
    const {output,meta}=result;
    if(recovery.size>=128)recovery.delete(recovery.keys().next().value);
    recovery.set(key,true);
    observe({name:kind,args,status:'done',output,meta:{...meta,workspace:f.root}},true);
    collected.push({tool:kind,path:folder,pattern,partial:s.probes.at(-1)?.partial,output});
  }
  // A completed checklist may echo the pre-edit diagnosis. Do not compare
  // our own verified write against the old read, or approve a new proposal.
  // Keep the original decision only for identical scope and current bytes.
  async function verifiedClosure(report,progress=false){
    const d=s.decision;
    if(!d||d.scopeAdjusted?.diagnostics||s.failure||s.blocked||s.report)return;
    if(progress){
      if(!['implement','verify'].includes(phase())||
        ['cause','impact','verification'].some(k=>report[k]?.trim()!==d[k]))return;
    }else if(phase()!=='verify'||Object.keys(s.pending).length)return;
    const scope=await reportScope(report,s.probes.filter(relevant));
    if(scope.error)return scope.error;
    if(scope.scopeAdjusted?.diagnostics)return;
    const same=(items,paths)=>{
      const keys=new Set(paths.map(f=>f.key));
      return keys.size===items.length&&items.every(f=>keys.has(f.key));
    };
    if(!same(d.targets,scope.targets)||!same(d.sources,scope.sources)&&
       (!d.submittedSources||!same(d.submittedSources,scope.sources)))return;
    const seen=new Set();
    for(const f of [...d.targets,...d.sources]){
      if(seen.has(f.key))continue;
      seen.add(f.key);
      if(await info(location(f.path,f.root))!==d.versions[f.key]){
        drift(f);
        return 'Source or dependency changed: '+f.path+'. Inspect the latest version before closing.';
      }
    }
    return true;
  }
  // One live, approved preflight per run. Its identity is lost on failure,
  // steering, mutation, resume or any intervening proposal. Never cache a
  // network failure, a user permission, or the final independent verdict.
  let reviewed;
  async function analyze(report,plan){
    collected=[];
    s.active=true;
    if(plan?.readyForApproval)return 'Cannot combine investigation with ready_for_approval=true. For server validation, resubmit the investigation without the human approval flag. In Plan Mode or when user approval is required, submit the checklist with ready_for_approval=true without investigation and wait. No reread is needed for this conflict. No approval was granted.';
    const previous=reviewed&&reviewed.decision===s.decision&&s.phase==='ready'&&!s.failure&&!s.blocked?reviewed:null;
    reviewed=undefined;
    delete s.decision;
    s.phase=s.failure?'recheck':'analyze';
    if(!plan?.steps?.length)return 'Start a working plan with investigation, diagnosis, implementation and verification first.';
    const {cause,impact,verification}=Object.fromEntries(['cause','impact','verification'].map(k=>
      [k,typeof report?.[k]==='string'?report[k].trim():'']));
    if([cause,impact,verification].some(v=>!v||/^(?:todo|tbd|n\/a|미정|확인 예정|unknown)$/i.test(v))||
        new Set([cause,impact,verification]).size!==3)return 'Provide distinct, concrete public findings for cause, impact and verification.';
    if(s.previous===cause&&s.failure)return 'Reassess the failed assumption. Record what the fresh evidence changes.';
    const inspected=s.probes.filter(relevant);
    const {targets,sources,scopeAdjusted,error}=await reportScope(report,inspected);
    if(error)return error;
    const versions={};
    const submittedSources=sources.slice();
    // Report all missing source/target reads together. Resolving one name
    // at a time can otherwise take a separate model round for every file.
    const missing=new Set();
    const prechecked=new Map(), rechecked=new Set();
    // A pre-edit reproduction has no approved target yet. Reuse only
    // verified file bytes, after the failed test response. After a change
    // or a correction every target still needs a fresh read.
    const reproduced=priorInputs?.reproduced&&s.round>s.after;
    // Classify supporting reads even if a target has yet to be reopened.
    // supportingInputs never includes a target. The separate target loop
    // below still requires a fresh read and blocks same-response edits.
    const canReuse=priorInputs&&targets.length&&(!priorInputs.reproduced||reproduced)&&
      (priorInputs.targets?targets.every(f=>priorInputs.targets.has(f.key)):reproduced);
    const checkSource=async f=>{
      const e=files.get(f.key);
      if(!relevant(e)){
        if(!canReuse || !e?.cacheKey || e.round>(s.after??-1) ||
           priorInputs.versions.get(f.key)!==e.sha256 || readCache?.get?.(e.cacheKey)!==e.sha256)return false;
        if(!prechecked.has(f.key))prechecked.set(f.key,await info(f));
        if(prechecked.get(f.key)!==e.sha256)return false;
        rechecked.add(f.key);
      }
      versions[f.key]=e.sha256;
      return true;
    };
    for(const f of sources){
      if(!await checkSource(f))missing.add(f.path);
    }
    for(const f of targets){
      if(relevant(files.get(f.key))||reproduced&&await checkSource(f))continue;
      const version=prechecked.has(f.key)?prechecked.get(f.key):await info(f);
      prechecked.set(f.key,version);
      if((version!==null&&version!=='directory')||priorInputs?.versions.has(f.key))missing.add(f.path);
    }
    // Explicit inputs must be covered even if the proposed report omitted them.
    for(const p of unique([...(work.investigationGoals||[]).filter(f=>sourceFile.test(f)),
                          ...(work.requiredReads||[]),...(work.requiredTests||[])])){
      const f=location(p);
      if(targets.some(t=>t.key===f.key)||sources.some(t=>t.key===f.key))continue;
      const version=await info(f);
      if(!version&&!priorInputs?.versions.has(f.key))continue;
      prechecked.set(f.key,version);
      if(!await checkSource(f)){missing.add(f.path);continue}
      sources.push(f);
    }
    if(missing.size)return 'Missing prior successful read_file for '+[...missing].join(', ').slice(0,1300)+
      (rechecked.size?'. '+rechecked.size+' other cited files match their full hashes. Keep them in sources.':'.')+
      ' Correct invalid paths. Cite file paths only. Omit annotations and directories. For inspection only use targets:[]. The server tracks tool results separately. Read only missing inputs together and wait for results.'+
      (targets.length?' For existing files to edit, also trace each caller or search references before resubmitting.':'');
    if(!targets.length&&!sources.length&&!scopeAdjusted?.diagnostics&&!inspected.some(p=>p.name==='list_directory'))
      return 'Missing workspace observations. Inspect the destination and list actual targets.';
    const untraced=[],unlisted=[],linkedReads=[];
    const changed=new Map();
    const stem=x=>path.parse(x.path).name.replace(/\.(test|spec)$/i,'').toLowerCase();
    const linked=(x,y)=>{
      const content=String(excerpts.get(x.key)||'').toLowerCase();
      return stem(x)===stem(y)||content.includes(path.basename(y.path).toLowerCase())||
        stem(y).length>1&&content.split(/[^\p{L}\p{N}_-]+/u).includes(stem(y));
    };
    const inspectVersion=async f=>{
      if(!prechecked.has(f.key))prechecked.set(f.key,await info(f));
      return prechecked.get(f.key);
    };
    for(const f of targets){
      const current=await inspectVersion(f);
      const here=inspected.filter(p=>fileKey(p.root)===fileKey(f.root));
      if(current===null||current==='directory'){
        if(!here.some(p=>p.name==='list_directory'&&
            !path.relative(path.resolve(p.root,p.path),f.resolved).startsWith('..')))
          unlisted.push(f);
      }else{
        if(!relevant(files.get(f.key))&&!rechecked.has(f.key))return 'First read the current content of '+f.path+' with read_file. Then reconsider the change.';
        versions[f.key]=files.get(f.key).sha256;
        if(!sources.some(x=>x.key===f.key))sources.push(f);
        // A random second file is not evidence of this change's impact.
        const related=sources.some(x=>x.key!==f.key&&fileKey(x.root)===fileKey(f.root)&&(linked(x,f)||linked(f,x)));
        const searched=here.some(p=>!p.partial&&(
          p.name==='grep_search'&&p.query&&fileKey(path.resolve(p.root,p.path))!==f.key&&(
            p.query.replaceAll('\\.','.').toLowerCase().includes(path.basename(f.path).toLowerCase())||stem(f).length>1&&p.query.toLowerCase().includes(stem(f))||p.query.split(/[^\p{L}\p{N}_]+/u).some(token=>token.length>1&&excerpts.get(f.key)?.includes(token)))||
          p.name==='project_inspect'&&['references','dependencies','tests'].includes(p.operation)&&
            p.path!=='.'&&fileKey(path.resolve(p.root,p.path))===f.key));
        if(!related&&!searched){
          // Link only an actual read of a caller, never arbitrary context,
          // file lists, a proposed path, or a stale excerpt.
          let found=false;
          for(const [key,e] of files){
            if(key===f.key||!relevant(e)||fileKey(e.root)!==fileKey(f.root)||!sourceFile.test(e.path))continue;
            const content=String(excerpts.get(key)||'').toLowerCase();
            if(!content.includes(path.basename(f.path).toLowerCase())&&
               !content.split(/\r?\n/).some(line=>/\b(?:import|from|require|include|using|use|mod)\b/.test(line)&&
                 line.split(/[^\p{L}\p{N}_-]+/u).includes(stem(f))))continue;
            const x=location(e.path,e.root);
            if(x.key!==key||await inspectVersion(x)!==e.sha256)continue;
            versions[key]=e.sha256;
            sources.push(x);
            linkedReads.push(x.path);
            found=true;
            break;
          }
          if(!found)untraced.push(f);
        }
      }
      if(versions[f.key]!==undefined&&versions[f.key]!==current){
        changed.set(f.key,f.path);
      }
      versions[f.key]=current;
    }
    for(const f of sources)if(await inspectVersion(f)!==versions[f.key])changed.set(f.key,f.path);
    if(changed.size){
      // Revoke the diagnosis and search results. Preserve unrelated reads
      // as candidates only. Every candidate is hashed again at submission.
      const names=[...changed.values()].join(', ');
      for(const key of changed.keys()){
        if(current(files.get(key)))validFiles--;
        files.delete(key);
        priorInputs?.versions.delete(key);
      }
      s.failure='조사 후 변경됨 · '+names;
      s.phase='recheck';
      s.blocked=true;
      s.probes=[];
      recovery.clear();
      delete s.reviewProposal;
      return (targets.some(f=>changed.has(f.key))?'Source':'Dependency')+' changed. Read only changed files: '+names+'. Recheck affected references and revise the diagnosis.';
    }
    for(const f of unlisted){
      let dir=path.dirname(f.path);
      while(dir!=='.'&&await info(location(dir,f.root))===null)dir=path.dirname(dir);
      await recover('list_directory',f,dir);
    }
    for(const f of untraced){
      const pattern=path.basename(f.path).replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
      await recover('grep_search',f,path.dirname(f.path),pattern);
    }
    const gaps=[];
    if(unlisted.length)gaps.push('Inspect the destination with list_directory before creating or changing '+unlisted.map(f=>f.path).join(', ')+'.');
    if(untraced.length)gaps.push('Trace callers and effects for '+untraced.map(f=>f.path).join(', ')+' first. Search relevant references for each edit, or read and cite a related caller/test. Narrow any incomplete search. For inspection only, put read files in sources and use targets:[].');
    if(gaps.length)return gaps.join(' ');
    const findings={cause,impact,verification};
    const decision={...findings,targets,sources,versions,round:s.round,reviewed:false,
      ...(submittedSources.length!==sources.length?{submittedSources}:{}),
      ...(linkedReads.length?{linkedReads}:{}),
      ...(scopeAdjusted?{scopeAdjusted}:{}),
      ...(rechecked.size?{rechecked:[...rechecked]}:{})};
    // Independent assessment before consequential changes. It can veto a
    // proposal but never grants permissions or substitutes for an observation.
    if(review&&(persistent||s.failure||targets.length>1||targets.some(f=>versions[f.key]==='directory'))){
      // Do not charge for the same negative review twice when the model
      // only rewrites the checklist. New findings or checks are eligible.
      const planValidation=preflightPlan(work.planValidation);
      // Subsequent rejected submissions are procedure history, not a new
      // technical proposal. Include the first checklist and later acceptance.
      // The same negative decision cannot be retried by reordering paths.
      const proposal=createHash('sha256').update(JSON.stringify([findings,targets.map(f=>f.key).sort(),Object.keys(versions).sort().map(k=>[k,versions[k]]),
        planValidation?.fromStart,planValidation?.first,planValidation?.acceptedChecklist])).digest('hex');
      if(s.reviewProposal===proposal)
        return 'Review needs more evidence: '+(s.reviewGap||s.failure)+'. Inspect the missing fact or correct the unsupported claim first.';
      // Apply the version checks above before consulting any historical range.
      // Never count a recovered excerpt as a read by the working model.
      const evidence=[];
      for(const f of sources){
        const e=files.get(f.key);
        const previous=await book?.recover(f,e.sha256).catch(()=>{signal?.throwIfAborted()});
        evidence.push({path:e.path,start:e.start,end:e.end,sha256:e.sha256,
          ...(rechecked.has(f.key)?{unchangedOnDisk:true}:{}),
          excerpt:excerpts.get(f.key),...(previous?{previousRanges:previous}:{})});
      }
      const payload={goal:text,targets:targets.map(f=>f.path),findings,planValidation,
        targetState:targets.map(f=>({path:f.path,
          kind:versions[f.key]===null?'absent':versions[f.key]==='directory'?'directory':'file'})),
        sources:evidence,
        searches:inspected.map(p=>({name:p.name,path:p.path,operation:p.operation,query:p.query,
          count:p.count,partial:p.partial,binaryAssets:p.binaryAssets,scanned:p.scanned,...samples.get(p)})),
        observations:receipts.filter(c=>c.round<s.round),
        checks:(s.checks||[]).filter(c=>c.round<s.round),
        // Older saved jobs may have stored a prior review quote in failure.
        failure:/^조사 (?:보완 필요|보고서 보완 필요)/.test(s.failure||'')?undefined:s.failure};
      // checkSource() and info() have already re-hashed all files. Preserve
      // every evidence field, including ranges, tests, findings and searches.
      const fingerprint=createHash('sha256').update(JSON.stringify([versions,work.contract,payload])).digest('hex');
      const reuse=previous?.fingerprint===fingerprint;
      const gap=reuse?null:await review(payload);
      if(gap){
        s.reviewProposal=proposal;
        return requestEvidence(gap);
      }
      decision.reviewed=true;
      reviewed={fingerprint,decision,reuse};
    }
    s.decision=decision;
    delete s.postChangeProbe;
    delete s.reviewGap;
    priorInputs=undefined;
    delete s.reviewProposal;
    delete s.reviewAfter;
    delete s.report;
    delete s.blocked;
    delete s.checkGap;
    s.phase='ready';

    delete s.failure;
    delete s.previous;
    return null;
  }

  // Match rejections by operation and path, not tool-call ID or the
  // model's choice of rollback declarations. No raw command is persisted.
  const shellId=a=>createHash('sha256').update(JSON.stringify([a.workspace||root,String(a.command||'').trim()])).digest('hex');
  const attempts=new Map();
  const literal=(p,ws)=>{
    const base=location('.',ws);
    // Paths passed to PowerShell are literal relative to its cwd. A folder
    // alias accepted by read_file must never redirect a shell write.
    const {resolved,relative}=scopedPath(base.root,p);
    return {root:base.root,key:fileKey(resolved),path:relative,resolved};
  };
  function shellGap(a,reason){
    const spec=shellScope(a);
    const code=spec.issue||(/^New target/.test(reason)?'uncovered-target':
      /^Missing inspected/.test(reason)?'missing-input':/changed/i.test(reason)?'changed':
      /Investigation required/.test(reason)?'missing-investigation':'scope');
    const id=shellId(a),key=id+':'+code;
    const count=(attempts.get(key)||0)+1;
    if(attempts.size>=64&&!attempts.has(key))attempts.delete(attempts.keys().next().value);
    attempts.set(key,count);
    if(!spec.issue&&code!=='changed')refreshAfter=s.round;
    if(!spec.issue&&!spec.targets.length&&['syntax','test'].includes(spec.kind)&&
        code==='missing-input'&&(!s.blocked||s.blocked==='check'&&s.checkGap?.id===id)){
      s.blocked='check';
      s.checkGap={id,kind:spec.kind,runner:spec.runner,paths:spec.subjects.map(p=>literal(p,a.workspace).key)};
    }else if(spec.kind==='lookup'&&!spec.targets.length&&!s.blocked)s.blocked='lookup';
    else s.blocked=true;
    const hint=count===1?'':code==='missing-input'?
      ' Do not retry unchanged. Batch only missing read_file calls, wait for results. Use code_inspect for syntax or run_tests for an explicit suite.':
      ' Repeated gap. Changing track_paths alone is not a fix. Separate the check from writes and launch. Keep valid observations and submit only the missing scope.';
    return {hint,meta:{shellIssue:code,shellKind:spec.kind,...(count>1?{repeatedGap:count}:{})}};
  }
  async function shellInputs(spec,a,checked){
    if(spec.issue)return spec.issue==='dynamic-directory'
      ?'Use a literal workspace subdirectory or a workspace setting. Do not change directories dynamically.'
      :'Cannot resolve all shell outputs. Separate operations. Use file tools or one literal destination per write. Do not hide writes behind expressions or nested commands.';
    if(spec.cwd){
      const folder=literal(spec.cwd,a.workspace);
      if(await info(folder)!=='directory')return 'Inspect the working directory with list_directory before using Set-Location.';
    }
    const missing=[];
    // A literal read is itself a discovery operation. Listing that same
    // file in input_paths must not require a second read before discovery.
    const discovery=spec.kind==='lookup'&&!spec.targets.length&&spec.inputs.length
      ?new Set((spec.reads||[]).map(p=>literal(p,a.workspace).key)):null;
    for(const p of spec.inputs){
      const f=literal(p,a.workspace),e=files.get(f.key);
      if(discovery?.has(f.key))continue;
      const approved=s.decision?.versions[f.key];
      const expected=approved??(relevant(e)?e.sha256:undefined);
      if(!expected||expected==='directory'){missing.push(f.path);continue}
      if(await info(f)!==expected){
        if(approved)drift(f);
        return 'Input changed: '+f.path+'. Read the new version and reassess before executing.';
      }
      if(approved)checked.add(f.key);
    }
    if(missing.length)return 'Missing inspected inputs: '+missing.join(', ')+'. Use read_file only for these inputs and wait. Inputs are not edit targets. Keep previous current reads.';
  }

  async function before(name,a,targets,plan){
    if(control.test(name)){
      const family=name.split('_')[0],last=s.screens[family];
      if(!last||last>=s.round)return 'Inspect the current '+family+' screen or snapshot in a prior response before interacting.';
    }
    const command=commandTool(name);
    const spec=command?shellScope(a):null;
    // Reuse a digest only within this call. A queued operation gets a new
    // set and checks the actual bytes again while it owns the write lock.
    const checked=new Set();
    if(spec){
      const reason=await shellInputs(spec,a,checked);
      if(reason)return reason;
      targets=unique([...targets,...spec.targets]);
      if(name==='run_powershell'&&!targets.length&&isCheck(spec.kind))return;
    }
    if(!command&&!targets.length)return;
    if(s.decision?.scopeAdjusted?.diagnostics)
      return 'Diagnostic evidence supports reporting only. Inspect source files and submit a separate investigation before changing state.';
    const scope=targets.map(f=>command?literal(f,a.workspace):location(f,name==='apply_edits'?undefined:a.workspace));
    const code=scope.some(f=>sourceFile.test(f.path));
    const detailed=code||technical.test(text)||command||name==='delete_file'||!!s.decision||
      scope.some(f=>!plainData.test(f.path)&&name!=='init_agents_md');
    if(detailed)s.active=true;
    // A small text assignment still depends on the explicitly requested
    // inputs. Do not accept reads generated alongside the assignment.
    if(!detailed)for(const p of work.requiredReads||[]){
      const f=location(p),e=files.get(f.key);
      if(scope.some(t=>t.key===f.key)&&!e)continue;
      if(!e||!relevant(e))return 'Read the requested input '+p+' in a prior response before writing.';
      if(await info(f)!==e.sha256){
        reset('관련 파일 변경됨 · '+p);
        return 'Input changed. Re-read the current files before writing.';
      }
    }
    if(detailed&&(!s.decision||!plan?.steps?.length||plan.steps.every(t=>t.status==='done'||t.status==='skipped')))
      return 'Investigation required before changing state. '+
        (spec?.kind==='launch'?'For execution only, cite inspected entry points and dependencies in sources; targets are files to change, not scripts to read. ':
          command?'For syntax use code_inspect diagnostics, for tests use run_tests. Separate verification from launch, redirection and edits. Do not treat inline scripts as read-only. ':'')+instructions;
    if(detailed){
      const uncovered=scope.filter(f=>!s.decision.targets.some(t=>t.key===f.key));
      if(uncovered.length){
        const files=uncovered.map(f=>f.path).join(', ');
        if(!spec)return 'New target '+files+' is not covered. '+instructions;
        return 'New target '+files+' is not covered. Inspect new outputs (list_directory if absent, read_file and trace effects if existing). Include all writes in investigation.targets. Keep existing sources. Use input_paths only for additional read dependencies.';
      }
      if(!scope.length&&command&&s.decision.scopeAdjusted&&!s.decision.targets.length&&
         (spec.kind!=='launch'||s.decision.scopeAdjusted.inputs&&!work.contract?.runtime))
        return 'Inspection evidence covers only read-only checks. Declare the actual writes and investigate them before changing state.';
      if(!scope.length&&command&&s.decision.targets.length&&spec.kind!=='launch')
        return 'Declare the investigated files in track_paths for shell changes. Use code_inspect diagnostics for syntax, run_tests for tests. Keep verification separate from changes and launch.';
      if(spec?.kind==='launch'&&spec.inputs.some(p=>!s.decision.versions[literal(p,a.workspace).key]))
        return 'Cite the inspected script and its dependencies in investigation.sources. Declare only actual writes in targets. Reuse current reads.';
      for(const f of [...s.decision.targets,...s.decision.sources]){
        if(checked.has(f.key))continue;
        checked.add(f.key);
        const expected=s.decision.versions[f.key];
        if(await info(location(f.path,f.root))!==expected){
          drift(f);
          return 'Source or dependency changed: '+f.path+'. Read changed inputs and all edit targets, trace any new effects and resubmit the investigation.';
        }
      }
    }
    for(const f of scope){
      const version=detailed?s.decision.versions[f.key]:await info(f);
      if(s.failure&&(!files.has(f.key)||!relevant(files.get(f.key))))
        return 'After a failure, read '+f.path+' again and determine the cause before retrying.';
      // For a direct, unambiguous data assignment the server can inspect
      // existence and the entire byte version itself without another model call.
      const known=observed.get(f.key);
      if(known!==undefined&&known!==version){
        reset('파일 변경 감지 · '+f.path);
        return 'File changed. Re-read '+f.path+' and reassess.';
      }
      observed.set(f.key,version);
    }
    if(!detailed&&s.failure){delete s.failure;delete s.phase}
  }
  return {
    begin(){s.round++},
    steer(goal,failureReport=false,allowReuse=false){
      text=goal;
      if(failureReport){
        s.active=true;
        const targets=new Set([...(s.report?.targets||[]),...Object.keys(s.pending)]);
        for(const f of s.decision?.targets||[])targets.add(f.key);
        for(const f of Object.values(work.latestFiles||{}))
          if(f.path&&!f.unchanged)targets.add(fileKey(path.resolve(f.workspace||root,f.path)));
        if(targets.size||work.needTests&&work.testsPassed)s.report={after:s.round,targets:[...targets]};
      }
      reset(failureReport?'사용자 오류 보고 · 최신 상태 재조사':'사용자 지시 변경',true,allowReuse);
      if(!s.active&&!technical.test(goal)){delete s.failure;delete s.phase}
    },
    refreshHint(){
      if(!priorInputs)return '';
      if(priorInputs.reproduced)return 'The test reproduced a failure before edits. Reuse visible reads in investigation.sources. Server checks full hashes. Inspect gaps and rerun the test after correction.';
      const paths=JSON.stringify(priorInputs.paths);
      const targets=paths.length<260?' '+paths:'';
      return ' Reread edit targets'+targets+' and new or changed inputs. Reuse '+priorInputs.versions.size+
        ' prior supporting reads in investigation.sources without reopening them unless needed. Server checks full hashes and names stale files.';
    },
    get reproduced(){return !!priorInputs?.reproduced},
    get recheckedSources(){return s.decision?.rechecked?.length||0},
    get scopeAdjusted(){return s.decision?.scopeAdjusted},
    get reusedReview(){return !!(reviewed?.reuse&&s.decision===reviewed.decision)},
    get needPlan(){return technical.test(text)||/\.[cm]?[jt]sx?\b/i.test(text)},
    get instructions(){return instructions},
    get recheck(){return s.failure&&(s.after===s.round||s.reviewAfter===s.round)&&s.active},
    get reviewGap(){return s.reviewAfter!=null},
    get diagnosticFinding(){return !!(s.active&&s.failure&&s.round===findingRound&&validFiles)},
    guidance,
    refreshObservations(){refreshAfter=s.round},
    versionChanged(fullPath,sha256){
      const last=files.get(fileKey(fullPath));
      return !!last && last.sha256!==sha256;
    },
    canRevalidate(fullPath,sha256){
      const last=files.get(fileKey(fullPath));
      return !!last && last.sha256===sha256 && last.round<=Math.max(s.after??-1,s.reviewAfter??-1,refreshAfter);
    },
    analyze,before,observe,view,verifiedClosure,shellGap,
    get autoEvidence(){return collected},
    get linkedReads(){return s.decision?.linkedReads},
    get needsDiagnosis(){return !!(s.active&&s.failure&&!s.decision&&work.requestedChange)},
    get needsRecheck(){return !!s.report},
    get needsVerification(){return Object.keys(s.pending).length>0},
    get blocked(){return !!s.blocked},
    block({lookup=false}={}){
      // A successful alternative observation can resolve a refused lookup.
      // Never clear a missing change precondition this way.
      if(!lookup||!s.blocked)s.blocked=lookup?'lookup':true;
    },
    invalidate:reset,
  };
}
