// Isolated workspaces exercise the actual tool entry points and file receipts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';

const tmp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'venice-shell-'));
const src=path.resolve(import.meta.dirname,'../server');
const root=path.join(tmp,'work');
const tempURL=pathToFileURL(tmp+path.sep).href;
const parentURL=pathToFileURL(path.join(src,'agent.js')).href;
const local=name=>import(tempURL+'server/'+name+'.js');
const hooks=registerHooks({resolve(name,ctx,next){
  if(ctx.parentURL?.startsWith(tempURL)&&!name.startsWith('.')&&!name.includes(':'))return next(name,{...ctx,parentURL});
  return next(name,ctx);
}});
test.after(()=>{hooks.deregister();fs.rmSync(tmp,{recursive:true,force:true,maxRetries:4})});
fs.cpSync(src,path.join(tmp,'server'),{recursive:true,filter:f=>fs.statSync(f).isDirectory()||f.endsWith('.js')});
fs.writeFileSync(path.join(tmp,'package.json'),'{"type":"module"}');
fs.mkdirSync(root);
fs.mkdirSync(path.join(tmp,'data'));
const {shellScope,pythonSummary}=await local('shellScope');
const {createInvestigation,changePaths}=await local('agentInvestigation');
const {planFailureReason,createPlanWatch}=await local('agentPlan');
const {workspacePage}=await local('workspace');
const {toolNeedsApproval,executeAgentTool:execute}=await local('agent');
const {trackChecks,explicitFileGoals,resultFailed,editRequest,taskScope}=await local('agentResults');
const {recordWork,missingTestRecord}=await local('agentWorkRecord');
const {createTurnCheckpointRecorder}=await local('checkpoints');
const {testSelection}=await local('projectTools');
const {getScriptingRuntimes}=await local('scriptingRuntimes');
const {buildRequirements}=await local('taskRequirements');
const windows=process.platform==='win32',shell='run_powershell';
const scope=(command,options)=>shellScope({command,...options});
const guard=()=>AbortSignal.timeout(60000);
const put=(dir,file,data)=>{const f=path.join(dir,file);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,data)};
test('Output declarations can add but never hide a command destination',()=>{
  for(const c of [
    "Set-Content -Encoding utf8 -LiteralPath 'a b.txt' -Value ok",
    "Get-Content source.txt | Out-File -Encoding UTF8 -FilePath 'a b.txt'",
    "Get-Content source.txt > 'a b.txt'",
    "Get-Content source.txt >> 'a b.txt'",
    "Add-Content -Path 'a b.txt' -Value ok"
  ]){
    const spec=scope(c,{track_paths:['elsewhere.txt'],input_paths:['a b.txt'],output_paths:['also.txt']});
    assert.deepEqual(spec.targets,['a b.txt','also.txt','elsewhere.txt'],c);
    assert.ok(!spec.inputs.includes('a b.txt'));
  }
  assert.deepEqual(scope('cd docs; Get-Content source.txt | Set-Content dest.txt').targets,[path.join('docs','dest.txt')]);
  assert.deepEqual(scope('py -3 -m py_compile sample.py',{track_paths:['sample.py']}).targets,[]);
  assert.deepEqual(scope('py -3 -m py_compile sample.py',{track_paths:['sample.py']}).watched,['sample.py']);
});
test('Conservative parsing of read pipelines, syntax, tests and execution',()=>{
  const shapes=[
    ['Get-Content a; Get-Content b','lookup'],
    ['Get-Content "data file.txt" | Select-String -Pattern "needle"','lookup'],
    ['Set-Location -LiteralPath "a b"; node --check example.js; exit $LASTEXITCODE','syntax'],
    ['cd .; py -3 -B -m unittest test_x.py','test'],['python -m pytest -q test_data.py','test'],
    ['node --test test.mjs','test'],['npm run build','build'],['py -3 -B main.py','launch'],
    ['node src/main.mjs','launch'],['node --check main.mjs; node app.mjs','unknown'],
    ['pwsh -NoProfile -File scripts/check.ps1','launch'],['powershell -Command "exit 0"','unknown'],
    ['Get-Process | ForEach-Object { $_.Refresh() }','unknown'],
    ['Get-Content $file','unknown'],['Get-Content a; Start-Process app','unknown'],
    ['py -c "print(1)"','unknown'],['python -m unittest -h','unknown'],
    ['Get-ChildItem | Select-Object -Property @{Name="A";Expression={1}}','unknown'],
    ['git diff --output=report.txt','unknown'],['node --test --help','unknown'],
  ];
  for(const [cmd,kind] of shapes)assert.equal(scope(cmd).kind,kind,cmd);
  for(const cmd of ['Out-File $target','cd $directory; Get-Content a','Get-Content a > $log',
    'Set-Content -Path *.txt -Value hi','Get-Content x; Set-Content data.txt v','Get-Content a | Out-File -FilePath $out']){
    assert.ok(scope(cmd).issue,cmd);
  }
});
test('Explicit Korean content survives adverbs for saving and generating',()=>{
  assert.equal(explicitFileGoals('result.txt를 새로 저장해.')[0].check,'changed');
  assert.equal(explicitFileGoals('result.txt를 별도로 저장해.')[0].check,'changed');
  assert.equal(explicitFileGoals('result.txt에 "새"라고 적어.')[0].expected,'새');
});
test('Runner summaries cannot certify empty, failing or entirely skipped suites',()=>{
  assert.equal(pythonSummary('unittest','','Ran 1 test in 0.1s\n\nOK')?.ok,true);
  for(const text of ['OK','Ran 0 tests in 0.000s\nOK','Ran 1 test in 0.2s\nOK (skipped=1)','Ran 2 tests in 0.2s\nFAILED (failures=1)'])
    assert.ok(!pythonSummary('unittest','',text)?.ok,text);
  assert.equal(pythonSummary('pytest','=== 2 passed, 1 skipped in 0.01s ===').totals.pass,2);
  assert.ok(!pythonSummary('pytest','1 failed, 1 passed in 0.3s').ok);
});
test('Permission and restricted-profile gates are independent of classification',async()=>{
  for(const name of [shell,'run_tests','bg_start']){
    for(const permission of ['ask','auto-edits'])assert.equal(toolNeedsApproval(name,permission),true);
    assert.equal(toolNeedsApproval(name,'full-auto'),false);
  }
  await assert.rejects(execute(shell,{command:'Get-Location'},root,guard(),{restricted:true}),/Read-only/);
});
function setup(persistent,signal=guard(),goal='코드 오류 수정 후 결과 검증',options={}){
  const dir=fs.mkdtempSync(path.join(root,'work-')),work={workspace:dir,requestedChange:true};
  const observed=new Map(),readCache=new Map(),reviews=[];
  const inquiry=createInvestigation({work,root:dir,roots:[dir],signal,readCache,observed,persistent,goal,
    review:async data=>{reviews.push(data);return null},...options});
  const plan={steps:[{title:'진단',status:'in_progress'}]};
  const ctx={inquiry,planState:{plan},observedFiles:observed,readCache,permissionMode:'full-auto',
    checkpointRecorder:createTurnCheckpointRecorder(path.basename(dir),'trial','scope')};
  const read=async file=>{
    const args={path:file},r=await execute('read_file',args,dir,signal,ctx);
    inquiry.observe({name:'read_file',status:'done',args,...r},true);
  };
  const report=(targets,sources)=>{inquiry.begin();return inquiry.analyze({targets,sources,cause:'입력 파일에서 값이 변경됨',impact:'설정 소비자가 읽는 범위',verification:'출력과 새 값이 일치하는지 재검사'},plan)};
  const check=async args=>inquiry.before(shell,args,changePaths(shell,args),plan);
  return {dir,work,signal,inquiry,ctx,read,report,check,reviews};
}
test('Only unambiguous native checks can inherit a literal prelude and exit status',()=>{
  for(const command of [
    "Get-Item -LiteralPath 'dir a/main.mjs'; node --check 'dir a/main.mjs'; exit $LASTEXITCODE",
    "$ErrorActionPreference = 'Stop'; node --check 'dir a/main.mjs' 2>&1; exit $LASTEXITCODE",
    "cd 'dir a'; Get-FileHash main.mjs; node --check main.mjs"
  ]){
    const spec=scope(command,{track_paths:['dir a/main.mjs']});
    assert.equal(spec.kind,'syntax',command);
    assert.deepEqual(spec.inputs,[path.join('dir a','main.mjs')]);
    assert.deepEqual(spec.targets,[]);
  }
  for(const cmd of ['Get-Item $file; node --check a.js',"Get-Item a; node app.js",
    'Get-Item a; node --test t.mjs','node --check a.js; node --check b.js',
    "Get-Item a -ErrorAction Continue; node --check a.js","Get-Item 'a; b'; node --check a.js",
    'node --check a.js 2>&1; Set-Content a.js bad', 'node --check a.js 2>&1; exit 0',
    "$ErrorActionPreference='Continue'; node --check a.js",'Get-Item a; node --check a.js > bad.txt'])
    assert.equal(scope(cmd).kind,'unknown',cmd);
});
test('Korean result descriptions and comparisons preserve explicit values and launch requirements',()=>{
  assert.equal(explicitFileGoals('copy.mjs도 새로 만들고 변경한 선언 한 줄을 저장해.')[0].check,'changed');
  assert.equal(explicitFileGoals('copy.txt에 "새로"라고 저장해.')[0].expected,'새로');
  const runtime=goal=>buildRequirements([goal],'',taskScope([goal]),explicitFileGoals(goal),editRequest(goal)).contract.runtime;
  assert.equal(runtime('module.mjs의 경로를 읽고 문법과 실제 실행 검증을 구분해.'),false);
  assert.equal(runtime('module.mjs를 실행하고 구문과 실제 실행 검증을 구분해.'),true);
  assert.equal(runtime('프로그램을 실행해.'),true);
});
test('Indirect assignments bind the destination and require the cited source',()=>{
  for(const instruction of ['기준표에 적힌 승인 값으로 수정해','기준표에서 확인한 가격에 맞춰 변경해']){
    const goal='src/total.py의 unit_price만 '+instruction.replace('기준표','doc/limits.txt');
    assert.deepEqual(explicitFileGoals(goal),[{path:'src/total.py',check:'changed'}]);
    assert.deepEqual(taskScope([goal]).requiredReads,['doc/limits.txt']);
  }
  assert.deepEqual(explicitFileGoals('one.txt를 읽고 two.txt에 "value"라고 저장해.'),[{path:'two.txt',check:'contains',expected:'value'}]);
  assert.equal(explicitFileGoals('a.js를 b.txt에 적힌 값으로 수정하지 마.').length,0);
});
test('A distinct plan gap or a supplied observation does not force another redundant read',()=>{
  const watch=createPlanWatch();
  const reject=(planReason,autoEvidence)=>watch.observe({name:'update_plan',status:'error',meta:{planRejected:true,planIssue:'evidence',planReason,autoEvidence}});
  reject('missingScope');
  reject('missingRead');
  assert.equal(watch.takeInspection(),false);
  watch.observe({name:'read_file',status:'done'});
  reject('missingRead');
  assert.equal(watch.takeInspection(),true);
  reject('missingRead',1);
  assert.equal(watch.takeInspection(),false);
  watch.observe({name:'update_plan',status:'done'});
  assert.equal(watch.evidenceGap,false);
});
for(const persistent of [false,true]){
  const mode=persistent?'Persistent':'일반';
  const file='lib/metrics.py',caller='lib/service.py';
  const report={targets:[file],sources:[file],cause:'metrics rate has old value',impact:'rate changes revenue',verification:'compare saved rate to expected value'};
  const submit=(x,args={})=>execute('update_plan',{investigation:report,summary:'진단',...args},x.dir,x.signal,x.ctx);
  const edit=x=>x.inquiry.before('edit_file',{path:file},[file],x.ctx.planState.plan);
  const search=async (x,args={path:'.',pattern:'metrics'})=>{
    const result=await execute('grep_search',args,x.dir,x.signal,x.ctx);
    x.inquiry.observe({name:'grep_search',status:'done',args,...result},!result.meta.noEvidence);
    return result.meta;
  };
  test(mode+' · binary assets excluded from a complete text search do not lock edits',async()=>{
    const x=setup(persistent);
    put(x.dir,file,'# metrics\nrate = 1\n');
    for(let i=0;i<12;i++)put(x.dir,'assets/'+i+'.png',Buffer.from([137,80,78,71,0]));
    x.inquiry.begin();
    await x.read(file);
    const result=await search(x);
    assert.equal(result.binaryAssets,12);
    assert.equal(result.scanned,1);
    assert.equal(result.partial,false);
    assert.equal((await submit(x)).meta.planRejected,true,'no same-round credit');
    x.inquiry.begin();
    assert.ok(!(await submit(x)).meta?.planRejected);
    assert.equal(await edit(x),undefined);
    if(persistent){
      assert.equal(x.reviews.at(-1).searches[0].binaryAssets,12);
      assert.equal(x.reviews.at(-1).searches[0].partial,false);
    }
    const args={path:file,old_text:'rate = 1',new_text:'rate = 2'};
    const changed=await execute('edit_file',args,x.dir,x.signal,x.ctx);
    x.inquiry.observe({name:'edit_file',args,status:'done',...changed},true);
    assert.equal(fs.readFileSync(path.join(x.dir,file),'utf8'),'# metrics\nrate = 2\n');
    const count=x.reviews.length;
    x.inquiry.begin();
    const progress=await submit(x);
    assert.ok(!progress.meta?.planRejected,progress.output);
    assert.equal(x.reviews.length,count);
    assert.equal(x.inquiry.needsVerification,true);
    await x.read(file);
    assert.equal(x.inquiry.needsVerification,false);
    put(x.dir,file,'# metrics\nrate = 3\n');
    x.inquiry.begin();
    assert.match((await submit(x)).output,/changed/i);
    assert.ok(await edit(x));
  });
  test(mode+' · a binary-only, truncated, paged, source-skipping or target-only probe cannot prove impact',async()=>{
    for(const which of ['binary','partial','offset','source','self']){
      const x=setup(persistent);
      put(x.dir,file,'# metrics\nmetrics = 1\n');
      put(x.dir,'assets/b.png',Buffer.from([80,0,0]));
      if(which==='source')put(x.dir,'utf16.py',Buffer.from([112,0,121,0]));
      x.inquiry.begin();
      await x.read(file);
      await search(x,{path:which==='binary'?'assets':which==='self'?file:'.',pattern:'metrics',limit:which==='partial'?1:5,offset:which==='offset'?1:0});
      x.inquiry.begin();
      assert.match((await submit(x)).output,/Trace callers/,which);
      assert.ok(await edit(x));
    }
  });
  test(mode+' · omitted caller is bound by full hash and sent to review, stale caller is never reused',async()=>{
    const x=setup(persistent);
    put(x.dir,file,'rate = 1');
    put(x.dir,caller,'from metrics import rate');
    x.inquiry.begin();
    await x.read(file);
    await x.read(caller);
    x.inquiry.begin();
    const result=await submit(x);
    assert.equal(result.meta.linkedReads,1);
    if(persistent)assert.match(x.reviews.at(-1).sources.find(e=>e.path===caller).excerpt,/from metrics/);
    put(x.dir,caller,'from archive import rate');
    assert.match(await edit(x),/changed/);
    assert.ok(await edit(x));
  });
  test(mode+' · changing one file before submission preserves independent, hash-checked reads',async()=>{
    const x=setup(persistent);
    put(x.dir,file,'rate = 1');
    put(x.dir,caller,'from metrics import rate');
    x.inquiry.begin();
    await x.read(file);
    await x.read(caller);
    put(x.dir,file,'rate = 2');
    const proposal=()=>x.report([file],[file,caller]);
    assert.match(await proposal(),/Source changed/);
    assert.equal(x.inquiry.view().files,1);
    assert.ok(await edit(x));
    x.inquiry.begin();
    await x.read(file);
    assert.equal(await proposal(),null);
    assert.equal(await edit(x),undefined);
  });
  test(mode+' · mechanical recovery is observed once, keeps open work and grants no same-round change',async()=>{
    const signal=guard();
    const x=setup(persistent,signal,'코드 오류 수정',{discover:(root,kind,args)=>workspacePage(root,kind,args,signal)});
    put(x.dir,file,'rate = 1');
    put(x.dir,caller,'from metrics import rate');
    x.ctx.planState={plan:null,requireInitial:true};
    x.inquiry.begin();
    await x.read(file);
    x.inquiry.begin();
    const steps=[{title:'조사',status:'in_progress'},{title:'수정'},{title:'검증'}];
    const first=await submit(x,{steps});
    assert.equal(first.meta.checklistUpdated,true,first.output);
    assert.equal(first.meta.autoEvidence,1);
    assert.equal(first.meta.planRejected,true);
    assert.equal(x.ctx.planState.plan.steps.length,3);
    assert.ok(await edit(x));
    assert.equal((await submit(x)).meta.autoEvidence,undefined);
    assert.ok(await edit(x));
    x.inquiry.begin();
    const second=await submit(x);
    assert.ok(!second.meta?.planRejected,second.output);
    assert.equal(await edit(x),undefined);
    const other={...report,targets:['lib/build/output.py']};
    const newTarget=await submit(x,{investigation:other});
    assert.equal(newTarget.meta.autoEvidence,1);
    assert.ok(await edit(x));
    x.inquiry.begin();
    assert.ok(!(await submit(x,{investigation:other})).meta?.planRejected);
    assert.ok(await edit(x),'adding a destination did not authorize the previous file');
  });
  test(mode+' · a substantive independent veto cannot be bypassed by a progress or source reorder',async()=>{
    let count=0;
    const x=setup(persistent,guard(),'수정',{review:async()=>{count++;return 'actual caller behavior is unknown'}});
    put(x.dir,file,'rate = 1');
    put(x.dir,caller,'from metrics import rate');
    x.inquiry.begin();
    await x.read(file);
    await x.read(caller);
    for(const sources of [[file,caller],[caller,file]]){
      x.inquiry.begin();
      const r=await submit(x,{investigation:{...report,targets:[file,caller],sources}});
      assert.match(r.output,/actual caller behavior/);
      assert.ok(await edit(x));
    }
    assert.equal(count,1);
  });
}
test('Only fixed plan failure categories reach usage metrics',()=>{
  for(const [reason,code] of [
    ['Missing prior successful read_file for invisible.txt','missingRead'],
    ['Trace callers and effects for secret.js first','missingImpact'],
    ['no task action has succeeded yet','noWork'],
    ['Source or dependency changed: secret.json','staleSource'],
    ['Review needs more evidence: private reviewer text','review'],
    ['arbitrary text','evidence']
  ])assert.equal(planFailureReason({planRejected:true,planIssue:'evidence'},'update_plan rejected: '+reason),code);
  assert.equal(planFailureReason({stalledRepeat:true}),'notEvaluated');
  assert.equal(planFailureReason({},'Invalid update_plan.steps[0]: expected object.'),'format');
  assert.equal(planFailureReason({planRejected:true,planApprovalConflict:true}),'approvalConflict');
});
for(const persistent of [false,true]){
 const mode=persistent?'Persistent':'일반';
 test(mode+' · read-only inspection recognizes a redundant folder prefix and respects a real nested directory',async()=>{
   const file='broken.json',goal=file+'의 구문 오류가 있는지 보고해.';
   const x=setup(persistent,guard(),goal);
   const alias=path.basename(x.dir)+'/'+file;
   const scope=taskScope([goal]);
   Object.assign(x.work,scope,{requestedChange:false,contract:buildRequirements([goal],'',scope,[],false).contract});
   x.ctx.checkState=x.work;
   put(x.dir,file,'{ broken');
   const args={path:alias,operation:'diagnostics'};
   x.inquiry.begin();
   const result=await execute('code_inspect',args,x.dir,x.signal,x.ctx);
   assert.equal(result.meta.path,file);
   assert.equal(result.meta.syntaxFinding,true);
   x.inquiry.observe({name:'code_inspect',args,status:'done',...result},true);
   assert.equal(await x.report([],[alias]),null);
   assert.equal(x.inquiry.scopeAdjusted.diagnostics,1);
   put(x.dir,alias,'{}');
   const nested=await execute('code_inspect',args,x.dir,x.signal,x.ctx);
   assert.equal(nested.meta.path,alias);
   assert.equal(nested.meta.diagnostics,0);
   assert.match(await x.report([],[alias]),/Missing prior/);
   await assert.rejects(execute('code_inspect',{...args,path:'../outside.json'},x.dir,x.signal,x.ctx),/escapes/);
 });
 test(mode+' · check-subject aliases resolve to prior reads, never to a write destination',async()=>{
   const x=setup(persistent),file='item.js',alias=path.basename(x.dir)+'/'+file;
   put(x.dir,file,'const value = 1;');
   Object.assign(x.work,{requestedChange:false,protectedFiles:[file],contract:{editing:false,observation:true}});
   x.inquiry.begin();await x.read(file);
   assert.equal(await x.report([alias],[file,alias]),null);
   assert.deepEqual(x.work.investigation.decision.targets,[]);
   assert.equal(x.work.investigation.decision.sources.length,1);
   assert.equal(x.work.investigation.decision.sources[0].path,file);
   assert.ok(await x.inquiry.before('write_file',{path:alias},[alias],x.ctx.planState.plan));
   assert.ok(await x.inquiry.before('write_file',{path:file},[file],x.ctx.planState.plan));
 });
 test(mode+' · a diagnostic finding proves only the observed syntax, without a fictitious read',async()=>{
   const file='invalid.json',goal=file+'의 구문 오류가 있는지 확인하고 이유를 알려줘. 답은 한 줄로 작성해.';
   const x=setup(persistent,guard(),goal);
   const scope=taskScope([goal]),requestedChange=editRequest(goal);
   Object.assign(x.work,scope,{requestedChange,contract:buildRequirements([goal],'',scope,[],requestedChange).contract});
   x.ctx.checkState=x.work;
   assert.equal(x.work.contract.reportSyntax,true);
   put(x.dir,file,'{ invalid!');
   const args={operation:'diagnostics',path:file};
   const report={targets:[],sources:[file],cause:'JSON 구문 오류 발견',impact:'파싱 실패',verification:'진단 도구로 오류 건수 확인'};
   x.inquiry.begin();
   const result=await execute('code_inspect',args,x.dir,x.signal,x.ctx);
   assert.equal(result.meta.syntaxFinding,true);
   x.inquiry.observe({name:'code_inspect',args,status:'done',...result},true);
   assert.match(await x.inquiry.analyze(report,x.ctx.planState.plan),/Missing prior/);
   x.inquiry.begin();
   for(const sources of [[file],[]]){
     const r=await execute('update_plan',{summary:'진단 완료',investigation:{...report,sources}},x.dir,x.signal,x.ctx);
     assert.ok(!r.meta?.planRejected,r.output);
     assert.equal(r.meta.scopeAdjusted.diagnostics,1);
     const decision=x.work.investigation.decision;
     assert.deepEqual(decision.sources,[]);
     assert.deepEqual(decision.targets,[]);
     assert.deepEqual(decision.versions,{});
     assert.equal(x.inquiry.view().files,0);
     assert.match(await x.check({command:'node unverified.js'}),/Missing inspected inputs/);
     assert.match(await x.check({command:'Set-Content invalid.json changed'}),/reporting only/);
     assert.match(await x.inquiry.before('edit_file',{path:file},[file],x.ctx.planState.plan),/reporting only/);
   }
   if(persistent){
     assert.deepEqual(x.reviews.at(-1).sources,[]);
     assert.ok(x.reviews.at(-1).observations.some(o=>o.outcome==='finding'&&o.sha256===result.meta.sha256&&o.output===result.output));
   }
   assert.match(await x.report([],['different.json']),/Missing prior/);
   x.work.requiredReads=[file];
   assert.match(await x.report([],[file]),/Missing prior/);
   x.work.requiredReads=[];
   put(x.dir,file,'{}');
   assert.match(await x.report([],[file]),/Source changed/);
 });
 test(mode+' · missing, partial and pre-correction diagnostic results never authorize a report',async()=>{
   const file='broken.json',goal=file+'의 구문 오류가 있는지 보고해.';
   const x=setup(persistent,guard(),goal);
   const scope=taskScope([goal]);
   Object.assign(x.work,scope,{requestedChange:false,contract:buildRequirements([goal],'',scope,[],false).contract});
   put(x.dir,file,'{oops');
   x.inquiry.begin();
   assert.match(await x.report([],[]),/Missing workspace/);
   const args={operation:'diagnostics',path:file};
   const result=await execute('code_inspect',args,x.dir,x.signal,{...x.ctx,checkState:x.work});
   const event={name:'code_inspect',args,status:'done',...result};
   x.inquiry.observe({...event,output:JSON.stringify({...JSON.parse(result.output),truncated:true})},true);
   assert.match(await x.report([],[file]),/Missing prior/);
   x.inquiry.observe(event,true);
   x.inquiry.steer(goal);
   assert.match(await x.report([],[file]),/Missing prior/);
 });
 test(mode+' · inspected subjects and directory observations grant no write authority',async()=>{
   const x=setup(persistent);
   const file='lib/module.mjs',goal=file+'를 수정하지 말고 문법 검사 결과를 보고해. 답변은 종료 코드와 결과만 작성해.';
   const scope=taskScope([goal]);
   Object.assign(x.work,scope,{requestedChange:editRequest(goal),contract:buildRequirements([goal],'',scope,[],editRequest(goal)).contract});
   put(x.dir,file,'export const n=1;');
   x.inquiry.begin();
   await x.read(file);
   const submit=targets=>execute('update_plan',{summary:'현재 파일 조사',investigation:{
      targets,sources:[file,'./'],cause:'검사할 파일 확인',impact:'변경 없이 문법만 확인',verification:'node --check 종료 코드 확인'
   }},x.dir,x.signal,x.ctx);
   x.inquiry.begin();
   const missing=await submit([file]);
   assert.equal(missing.meta.planRejected,true);
   assert.match(missing.output,/Missing prior/);
   const list={path:'.'},result=await execute('list_directory',list,x.dir,x.signal,x.ctx);
   x.inquiry.observe({name:'list_directory',args:list,status:'done',...result},true);
   assert.equal((await submit([file])).meta.planRejected,true,'same-round directory evidence');
   x.inquiry.begin();
   const accepted=await submit([file,'./'+file]);
   assert.ok(!accepted.meta?.planRejected,accepted.output);
   assert.deepEqual(x.work.investigation.decision.targets,[]);
   assert.equal(x.work.investigation.decision.sources.length,1);
   assert.equal(accepted.meta.scopeAdjusted.directories,1);
   assert.equal(x.reviews.length,persistent?1:0);
   if(persistent){
     assert.deepEqual(x.reviews[0].targets,[]);
     assert.equal(x.reviews[0].sources.length,1);
     assert.ok(x.reviews[0].searches.some(s=>s.name==='list_directory'));
   }
   const shellArgs={command:'cd lib; node --check module.mjs; exit $LASTEXITCODE',track_paths:[file]};
   assert.equal(await x.check(shellArgs),undefined);
   assert.match(await x.check({command:'Set-Content lib/module.mjs broken'}),/not covered/);
   assert.ok(await x.check({command:'Invoke-Expression $cmd'}));
   assert.ok(await x.inquiry.before('write_file',{path:file},[file],x.ctx.planState.plan));
   put(x.dir,file,'export const n=2;');
   assert.match(await x.check(shellArgs),/changed/i);
 });
 test(mode+' · an inspection cannot fabricate reads or silently downgrade edit targets',async()=>{
   const x=setup(persistent),file='src.mjs';
   put(x.dir,file,'const value=1;');
   put(x.dir,'independent.mjs','const other=2;');
   Object.assign(x.work,{requestedChange:false,protectedFiles:[file],contract:{editing:false,observation:true}});
   assert.match(await x.report([file],[]),/Missing prior/);
   await x.read(file);
   assert.match(await x.report([file+' (input only)'],[file]),/exact file paths/);
   assert.match(await x.report([file],['unread.txt']),/Missing prior/);
   assert.equal(await x.report([file],[]),null);
   await x.read('independent.mjs');
   assert.match(await x.report(['independent.mjs'],[file]),/Trace callers/);
   Object.assign(x.work,{requestedChange:true,protectedFiles:[],contract:{editing:true},requiredReads:[file]});
   assert.match(await x.report([file,'independent.mjs'],[]),/Trace callers.*src\.mjs.*independent\.mjs/);
   assert.equal(x.work.investigation.decision,undefined);
 });
 test(mode+' · incomplete or unrelated directory probes do not count as successful reads',async()=>{
   const x=setup(persistent);put(x.dir,'sub/input.txt','ok');
   x.inquiry.begin();await x.read('sub/input.txt');
   x.inquiry.observe({name:'list_directory',status:'done',args:{path:'.'},meta:{truncated:true}},true);
   x.inquiry.observe({name:'list_directory',status:'done',args:{path:'sub'},meta:{}},true);
   assert.match(await x.report([],['sub/input.txt','.']),/Missing prior/);
   assert.match(await x.report([],['sub/input.txt','sub/not-a-file.txt']),/Missing prior/);
   assert.equal(await x.report([],['sub/input.txt','sub']),null);
 });
 test(mode+' · cancellation during input hashing is a single handled rejection',async()=>{
   const controller=new AbortController();
   const x=setup(persistent,controller.signal);
   put(x.dir,'check.mjs','export const n=1;\n'+' '.repeat(131073));
   x.inquiry.begin();await x.read('check.mjs');x.inquiry.begin();
   const args={command:'node --check check.mjs'};
   assert.equal(await x.check(args),undefined);
   const checking=x.check(args);
   controller.abort();
   await assert.rejects(checking,{name:'AbortError'});
   await assert.rejects(x.check(args),{name:'AbortError'});
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal(x.inquiry.blocked,false);
 });
 test(mode+' · discovery may list itself, never unrelated inputs or a write',async()=>{
   const x=setup(persistent);
   put(x.dir,'docs/value.txt','current');put(x.dir,'other.txt','independent');
   x.inquiry.begin();
   const command='cd docs; Get-Content -Raw value.txt';
   const args={command,input_paths:['docs/value.txt']};
   assert.equal(await x.check(args),undefined);
   assert.match(await x.check({...args,input_paths:['docs/value.txt','other.txt']}),/Missing inspected inputs: other.txt/);
   assert.match(await x.check({...args,command:command+' > report.txt'}),/Missing inspected inputs/);
   assert.ok(await x.check({...args,output_paths:['docs/value.txt']}));
 });
 test(mode+' · read dependency after plan, repeated gap and exact input proof',async()=>{
   const x=setup(persistent);
   put(x.dir,'a.js','const x=1;');put(x.dir,'b.js','const b=2;');
   x.inquiry.begin();await x.read('a.js');
   assert.equal(await x.report([],['a.js']),null);
   const a={command:'node --check b.js',track_paths:['b.js']};
   const reason=await x.check(a);
   assert.match(reason,/Missing inspected inputs/);
   assert.equal(x.inquiry.shellGap(a,reason).meta.shellIssue,'missing-input');
   assert.equal(x.inquiry.shellGap({command:a.command},reason).meta.repeatedGap,2);
   await x.read('b.js');
   assert.ok(await x.check(a),'same-round observation is not an earlier read');
   x.inquiry.begin();
   assert.equal(await x.check(a),undefined);
   const before=x.reviews.length;
   x.inquiry.observe({name:shell,args:a,status:'done',meta:{exitCode:0,shellKind:'syntax',shellFiles:['b.js']}},true);
   assert.equal(x.inquiry.blocked,false);assert.equal(x.reviews.length,before);
   put(x.dir,'b.js','const b=3;');
   assert.match(await x.check(a),/changed/);
 });
 test(mode+' · summary, declared paths and aliases cannot grant a new output',async()=>{
   const x=setup(persistent);put(x.dir,'a.txt','v');
   x.inquiry.begin();await x.read('a.txt');
   assert.equal(await x.report([],['a.txt']),null);
   for(const extra of [{},{track_paths:['a.txt']},{input_paths:['other.txt']}]){
     const args={command:"Get-Content a.txt | Out-File -Encoding UTF8 -FilePath 'other.txt'",...extra};
     assert.match(await x.check(args),/New target other.txt/);
   }
   assert.ok(await x.check({command:'Get-Content a.txt > $log',track_paths:['a.txt']}));
   assert.ok(await x.check({command:'Get-Content a.txt; Set-Content z.txt value',track_paths:['a.txt']}));
   await assert.rejects(x.check({command:'Set-Content ../forbidden.txt hi'}));
   assert.match(await x.check({command:'cd ..; Get-Content item.txt'}),/literal workspace subdirectory/);
   assert.equal(fs.existsSync(path.join(x.dir,'other.txt')),false);
 });
 test(mode+' · launch needs investigation and current sources even without track_paths',async()=>{
   const x=setup(persistent);put(x.dir,'main.py','print(7)');
   const args={command:'py -3 -B main.py'};
   x.inquiry.begin();await x.read('main.py');x.inquiry.begin();
   assert.match(await x.check(args),/Investigation required/);
   assert.equal(await x.report([],['main.py']),null);
   assert.equal(await x.check(args),undefined);
   put(x.dir,'main.py','print(8)');
   assert.match(await x.check(args),/changed/);
   assert.equal(x.inquiry.needsDiagnosis,true);
 });
 test(mode+' · actual write, rollback metadata and an unapproved second destination',{skip:!windows},async()=>{
   const x=setup(persistent);put(x.dir,'source.txt','paper');
   x.inquiry.begin();await x.read('source.txt');
   x.inquiry.observe({name:'list_directory',args:{path:'.'},status:'done',meta:{}},true);
   assert.equal(await x.report(['dest.txt'],['source.txt']),null);
   const a={command:'Get-Content source.txt | Set-Content -Encoding UTF8 -LiteralPath dest.txt'};
   const r=await execute(shell,a,x.dir,x.signal,x.ctx);
   assert.equal(r.meta.exitCode,0);assert.ok(r.meta.fileChanged);
   assert.deepEqual(r.meta.trackedChanges.map(f=>f.path),['dest.txt']);
   assert.equal(r.meta.trackedFiles,2);
   assert.ok(x.ctx.checkpointRecorder.snapshot().files.some(f=>f.relativePath==='dest.txt'&&f.afterHash));
   assert.equal(fs.readFileSync(path.join(x.dir,'dest.txt'),'utf8').trim(),'paper');
   await assert.rejects(execute(shell,{command:'Get-Content source.txt > other.txt',track_paths:['dest.txt']},x.dir,x.signal,x.ctx),/New target/);
   assert.equal(fs.existsSync(path.join(x.dir,'other.txt')),false);
 });
 test(mode+' · actual unittest with py launcher, evidence binding and syntax versus execution',{skip:!windows},async t=>{
   if(!(await getScriptingRuntimes()).python)return t.skip('Python 3 unavailable');
   const x=setup(persistent);
   const f='test_sample.py';put(x.dir,f,'import unittest\nclass Simple(unittest.TestCase):\n    def test_first(self): self.assertTrue(True)\n');
   x.inquiry.begin();await x.read(f);x.inquiry.begin();
   const args={command:'py -3 -B -m unittest '+f};
   const r=await execute(shell,args,x.dir,x.signal,x.ctx);
   assert.equal(r.meta.shellTestPassed,true,r.output);
   assert.equal(r.meta.shellTotals.pass,1);
   const w={workspace:x.dir,needTests:true,requiredTests:[f],requiredRunners:[{runner:'unittest',files:[f]}],contract:{runtime:true}};
   recordWork(w,{name:shell,args,status:'done',...r},1,true);
   assert.equal(missingTestRecord(w),false);assert.equal(w.runtimeProof,undefined);
   const suite={tests:[f],runner:'unittest'};
   const approval=await testSelection(x.dir,suite,x.signal);
   const ok=await execute('run_tests',suite,x.dir,x.signal,{approvedVersion:approval});
   assert.equal(ok.meta.testPassed,true,ok.output);
   put(x.dir,f,'import unittest\nclass Other(unittest.TestCase):\n    def test_bad(self): self.fail()\n');
   await assert.rejects(execute('run_tests',suite,x.dir,x.signal,{approvedVersion:approval}),/changed/);
   const failed=await execute('run_tests',suite,x.dir,x.signal);
   assert.ok(resultFailed(failed.meta));assert.equal(failed.meta.totals.fail,1);
   put(x.dir,f,'import unittest\n');
   const empty=await execute('run_tests',suite,x.dir,x.signal);
   assert.equal(empty.meta.testPassed,false);
 });
}
test('PowerShell syntax inspection never executes source, including valid source',{skip:!windows},async()=>{
 const file='example.ps1';
 for(const [source,broken] of [["Set-Content executed.txt '실행'",false],['if ($true { Write-Output ok }',true]]){
   put(root,file,source);
   const r=await execute('code_inspect',{operation:'diagnostics',path:file},root,guard());
   assert.equal(r.meta.diagnostics>0,broken,r.output);
   assert.equal(fs.existsSync(path.join(root,'executed.txt')),false);
 }
});
test('Requested syntax findings remain findings, cannot certify a fix or clear stale failures',async()=>{
 const file='broken.js';
 put(root,file,'const = ;');
 const request='스크립트를 실행하거나 편집하지 말고 구문 오류가 있는지 확인하고 줄 번호를 알려줘.';
 const {contract}=buildRequirements([request],'',{requiredReads:[],protectedFiles:[]},[],false);
 assert.ok(contract.reportSyntax);
 assert.equal(contract.runtime,false);
 const args={operation:'diagnostics',path:file};
 for(const [state,report] of [[{contract},true],[{contract,requestedChange:true},false],
     [{contract,latestFiles:{old:{}}},false],[{contract,unresolved:{check:'failed'}},false],[{contract:{}},false]]){
   const r=await execute('code_inspect',args,root,guard(),{checkState:state});
   assert.ok(r.meta.diagnostics>0);
   assert.equal(resultFailed(r.meta),!report);
   assert.equal(!!r.meta.syntaxFinding,report);
 }
});
test('Other recognized test receipts retain their investigation gate',()=>{
 for(const [cmd,runner] of [['cargo test','cargo test'],['go test ./...','go test'],['npx vitest run','vitest']]){
   const a=scope(cmd);
   assert.equal(a.kind,'unknown');assert.equal(a.runner,runner);
 }
 assert.equal(scope('cargo test --help').runner,undefined);
 assert.equal(scope('npm.cmd test').runner,'npm test');
});
test('Commands and named test invocations do not invent file edits or app launches',()=>{
 const task='example.py를 pytest로 실행해. 터미널에서 해당 명령어를 써. 파일 편집 금지.';
 const contract=t=>buildRequirements([t],'',taskScope([t]),[],editRequest(t)).contract;
 assert.equal(editRequest(task),false);
 assert.equal(contract(task).runtime,false);
 assert.equal(contract(task).tests,true);
 assert.equal(contract('example.py를 pytest로 실행하고 앱을 실행해.').runtime,true);
 assert.equal(contract('run node --test').runtime,false);
 assert.equal(contract('run the app after checks').runtime,true);
 assert.equal(editRequest('notes.md에 이 명령을 써줘.'),true);
});
test('Tool argument corrections never supersede a requested file mutation',()=>{
  const start='sample.mjs를 편집하지 말고 run_powershell로 구문 검사해. ';
  for(const clause of ['도구 호출을 조정해.', '필요하면 읽기 역할에 맞게 조정해.', 'input_paths만 변경해.']){
    assert.equal(editRequest(start+clause),false);
    assert.equal(editRequest(start+clause+' 그 다음에는 meta.json을 변경해.'),true);
  }
  assert.equal(editRequest(start+'config.json을 출력 역할에 맞게 조정해.'),true);
  assert.equal(editRequest('도구 호출은 유지하고 config.json을 조정해.'),true);
});
test('An unexecuted launch is a prerequisite for review, never a process receipt',async()=>{
 const x=setup(true);
 put(x.dir,'probe.py','print(9)\n');
 x.inquiry.begin();await x.read('probe.py');x.inquiry.begin();
 const args={command:'py -3 -B probe.py',track_paths:['probe.py']};
 const reason=await x.check(args);
 assert.match(reason,/Investigation required/);
 const gap=x.inquiry.shellGap(args,reason);
 const meta={investigationRequired:true,noEvidence:true,...gap.meta};
 x.inquiry.observe({name:shell,args,status:'error',meta,output:'Not executed. '+reason},false);
 assert.equal(await x.report([],['probe.py']),null);
 const {checks,observations}=x.reviews.at(-1);
 const blocked=checks.at(-1);
 assert.equal(blocked.outcome,'not_executed');
 assert.equal(blocked.scope,'launch');
 assert.equal(blocked.requiresInvestigationFirst,true);
 assert.equal(blocked.exitCode,undefined);
 assert.ok(!JSON.stringify(blocked).includes(args.command));
 assert.ok(!observations.some(o=>o.name===shell));
 assert.equal(await x.check(args),undefined);
});
