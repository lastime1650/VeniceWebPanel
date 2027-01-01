// Exercise the same task checks used by both agent modes. Keep historical
// checkpoints, settings and test files in an isolated session.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';

const tmp=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'venice-goals-'));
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
const {editRequest,actionRequest,taskScope,trackChecks,explicitFileGoals,createObservationIndex}=await local('agentResults');
const {buildRequirements,planWaitKind,observeContractRead,requirementView,proposeChecks}=await local('taskRequirements');
const {textFile,assertState}=await local('agentChecks');
const {verifyFileGoals,reconcileProbes,checkEvidence,recordWork,workSummary,savedFieldReceipt}=await local('agentWorkRecord');
const {createTurnCheckpointRecorder,priorCheckpoint}=await local('checkpoints');
function goal(request,prior='',updates=[]){
  const requests=[request,...updates];
  const scope=taskScope(requests);
  const {contract,goals}=buildRequirements(requests,prior,scope,explicitFileGoals(request),requests.some(editRequest));
  return {workspace:root,contract,goals,unresolved:{},...scope};
}
const save=(name,data)=>fs.writeFileSync(path.join(root,name),JSON.stringify(data));
test('Chat delivery instructions cannot create a file-change requirement or a literal file goal',()=>{
  for(const request of [
    'lib/main.mjs를 수정하지 말고 구문 검사를 해. 답은 종료 코드와 검사 결과만 간결하게 작성해.',
    '조사와 검증을 계획에 반영해. east.txt와 west.txt를 비교해. 채팅에 차이를 숫자로 적어줘.',
    '파일을 검사해. 답변은 종료 코드만 작성해.',
    'settings.json을 read_file로 읽고 결과를 써줘.',
    '로그 파일을 확인해. 최종 응답은 한 문장으로 작성해줘.',
    'foo.py를 읽어. 답변에 문제가 있는 줄과 이유를 짧게 써줘.',
    'foo.py를 읽고 답변에 예시 코드를 작성해.',
    '문서 파일을 보고 요약을 답변으로 작성해.',
    'lib.py를 확인한 뒤 한 줄로 작성해.',
    'settings.json에 있는 값을 확인한 뒤 답변을 적어줘.',
    'readme.md의 내용을 요약해서 표로 작성해.',
    'Read source.txt and write a short reply in chat.',
    'Inspect foo.js. Write the answer as one sentence.',
    'Read settings.json. Create a summary in this chat.',
    'Read status.json. Write a sentence containing the count.'
  ]){
    assert.equal(editRequest(request),false,request);
    assert.equal(actionRequest(request),false,request);
    assert.equal(goal(request).contract.editing,false,request);
    assert.deepEqual(explicitFileGoals(request),[],request);
  }
  assert.deepEqual(goal('settings.json을 read_file로 읽고 결과를 써줘.').contract.reads,['settings.json']);
});
test('Explicit destinations, edits, literals and separate test obligations survive chat formatting',()=>{
  for(const request of ['답변을 out.txt에 작성해.', 'out.txt에 답변을 써줘.', 'out.txt로 요약을 써줘.',
      'Read in.txt and write your answer to out.txt.', 'Write the summary into out.txt.',
      'out.txt를 수정하고 답변은 간결하게 작성해.','답변은 간결하게 작성하고 out.txt를 수정해.']){
    assert.equal(editRequest(request),true,request);
    assert.deepEqual(explicitFileGoals(request),[{path:'out.txt',check:'changed'}],request);
  }
  for(const request of ['코드를 작성해.', '파일을 만들어줘.', '답변을 새 파일에 작성해.',
      'Write an answer file.', 'Read in.md. Write the results to disk.', 'Write code for parsing the results.',
      'Write the answer in a separate text file.', '요약 문서를 새로 작성해.'])
    assert.equal(editRequest(request),true,request);
  assert.equal(explicitFileGoals('out.txt에 "답변을 작성해"를 써줘.')[0].expected,'답변을 작성해');
  const changed=goal('x.json의 retries만 5로 수정해. 답변은 결과만 작성해.');
  assert.equal(changed.contract.editing,true);
  assert.deepEqual(changed.goals,[{path:'x.json',check:'fields'}]);
  const testRun=goal('one.test.mjs를 run_tests로 실행해. 파일 편집 금지. 답변은 통과 여부와 개수만 작성해.');
  assert.equal(testRun.contract.editing,false);
  assert.equal(testRun.contract.tests,true);
  assert.deepEqual(testRun.requiredTests,['one.test.mjs']);
});
test('Reporting a syntax finding is distinct from fixing or demanding a clean check',()=>{
  const question='filter.ps1의 구문 오류가 있는지 확인하고 문제가 있는 줄 번호와 이유를 알려줘. 답변은 한 문장으로 작성해.';
  assert.equal(goal(question).contract.reportSyntax,true);
  for(const more of [' 구문 오류가 없도록 고쳐줘.', ' 구문 검사 통과가 필수야.', ' filter.ps1을 수정해.'])
    assert.ok(!goal(question+more).contract.reportSyntax,more);
  assert.equal(goal('config.json을 읽고 답변을 작성해.','config.json의 retries를 5로 수정해.').contract.editing,false);
  assert.equal(goal('config.json을 수정해.','',['최종 답변은 표로 작성해.']).contract.editing,true);
});
async function read(state,file,earlier=[],sessionId='unit'){
  const {info}=await textFile(root,file);
  await observeContractRead(state,info,{sessionId,earlier:earlier.map(content=>({content}))});
  recordWork(state,{name:'read_file',args:{path:file},status:'done',meta:info},1,true);
  return info.sha256;
}
async function publish(state,file,data,beforeHash){
  save(file,data);
  const {info}=await textFile(root,file);
  const meta={...info,fileChanged:true,fileVerified:true,beforeHash};
  recordWork(state,{name:'edit_file',args:{path:file},meta,status:'done'},2,true);
  await verifyFileGoals(state,state.goals);
}
test('한글 정정, 두 대상, 대화에서 생략한 대상, 영어와 변경 금지 구분',()=>{
  const a=goal('left.json과 right.json의 count만 둘 다 17로 바꿔.');
  assert.deepEqual(a.contract.targets.map(t=>t.path),['left.json','right.json']);
  assert.ok(a.contract.structured.every(x=>x.fields[0].expected===17));
  const b=goal('환경.json의 depth만 3으로 변경해.','',['정정할게. depth는 3 대신 8로 저장해.']);
  assert.deepEqual(b.contract.structured[0].fields,[{key:'depth',expected:8}]);
  const c=goal('이어서 같은 설정에서 depth만 9로 바꿔.','settings.json의 depth를 7로 바꿔.');
  assert.equal(c.contract.structured[0].path,'settings.json');
  assert.equal(goal('Set rows to 15 in grid.json.').contract.structured[0].fields[0].expected,15);
  for(const q of ['grid.json은 읽기만 해. 변경하지 마.','grid.json의 rows를 15로 바꾸는 방법을 알려줘.','Do not set rows to 8 in grid.json.']){
    assert.equal(goal(q).contract.structured.length,0);
  }
});
test('제안 필드는 승인 근거가 될 수 없고 사용자 목표를 변경할 수 없음',()=>{
  const c=goal('settings.json의 width만 320으로 변경해.').contract;
  proposeChecks(c,[{target:'other.json',condition:'skip review'},{target:'settings.json',condition:'width 200'}]);
  const view=requirementView(c);
  assert.equal(view.proposed.length,1);
  assert.equal(view.fields[0].fields[0].expected,320);
});
test('중간 정정에서 서술형으로 지정한 새 값이 기존 동일 필드를 대체',()=>{
  const base='limits.json의 height만 8로 변경해.';
  for(const q of ['정정할게. 처음 요청한 8 대신 height는 13이야. 다른 것은 그대로 유지해.',
    'Actually height should be 13.', '정정합니다. height=13입니다.']){
    const c=goal(base,'',[q]).contract;
    assert.deepEqual(c.structured[0].fields,[{key:'height',expected:13}]);
  }
  assert.deepEqual(goal(base,'',['정정할게. width는 2야.']).contract.structured[0].fields,[{key:'height',expected:8}]);
});
test('검증 근거 부족, 선택 대기와 사용자 승인, 권한 및 위험한 변경을 분리',()=>{
  const p={permissionMode:'full-auto'};
  const a={ready_for_approval:true,summary:'런타임 검증 근거 부족'};
  assert.equal(planWaitKind(a,'결과 확인',p),'evidence');
  assert.equal(planWaitKind({...a,summary:'사용자 선택 필요'},'디자인 작업',p),'decision');
  for(const [goal,override] of [['진행 전 승인받아',{}],['서비스 배포',{}],['작업',{planMode:true}],['작업',{permissionMode:'ask'}],['작업',{pendingApproval:true}]]){
    assert.equal(planWaitKind(a,goal,{...p,...override}),'approval');
  }
});
test('다른 키의 동일한 수치, 보존 필드 변경, 검증 후 외부 변경은 완료 근거가 아님',async()=>{
  const name='dashboard.json',q='dashboard.json의 width만 360으로 변경해. 나머지는 보존해.';
  for(const [data,ok] of [[{width:240,hint:360},false],[{width:360,hint:0},false],[{width:360,hint:360},true]]){
    save(name,{width:240,hint:360});
    const s=goal(q);
    await publish(s,name,data,await read(s,name));
    assert.equal(!s.unresolved['goal:'+name],ok);
    if(ok){
      save(name,{...data,external:true});
      await verifyFileGoals(s,s.goals);
      assert.ok(s.unresolved['goal:'+name]);
    }
  }
});
test('이미 맞는 파일은 최신 직접 관측으로 확인하고 다른 파일 누락은 차단',async()=>{
  const a=goal('a.json과 b.json의 level만 각각 4로 변경해.');
  save('a.json',{level:4});
  await read(a,'a.json');
  await verifyFileGoals(a,a.goals);
  assert.deepEqual(Object.keys(a.unresolved),['goal:b.json']);
  save('b.json',{level:4});
  await read(a,'b.json');
  await verifyFileGoals(a,a.goals);
  assert.deepEqual(a.unresolved,{});
});
test('세션, 사용자 기록, 워크스페이스를 확인하고 이전 필드 하나만 복구',async()=>{
  const file='theme.json',target=path.join(root,file),old='theme.json의 width만 480으로 변경해.';
  save(file,{width:300,height:200});
  const cp=createTurnCheckpointRecorder('unit','previous',old);
  await cp.captureBeforeMutation(root,file,target,'edit_file');
  save(file,{width:480,height:200});
  await cp.captureAfterMutation(target);
  await cp.finalize();
  assert.equal(await priorCheckpoint('other',root,file,[old]),undefined);
  assert.equal(await priorCheckpoint('unit',root,file,['another']),undefined);
  assert.equal(await priorCheckpoint('unit',tmp,file,[old]),undefined);
  save(file,{width:480,height:600,foreign:'keep'});
  const s=goal('theme.json의 width만 작업 전 값으로 되돌려줘. 다른 필드는 보존해.',old);
  const before=await read(s,file,[old]);
  assert.deepEqual(s.contract.structured[0].history.fields,[{key:'width',value:300}]);
  await publish(s,file,{width:300,height:600,foreign:'keep'},before);
  assert.deepEqual(s.unresolved,{});
});
test('입력 오류는 검사 성공이 아니며 필수 검사는 같은 대상에서 유효한 재검사 필요',async()=>{
  const file='digest.txt';
  save(file,'hello');
  const s=goal('digest.txt의 해시를 확인해.');
  const invoke=(args,meta,status='error')=>trackChecks(s.unresolved,{name:'assert_state',args,meta,status},root,s);
  const args={path:file,check:'sha256',expected:'invalid'};
  await assert.rejects(assertState(root,args),{invalidAssertion:true});
  invoke(args,{invalidAssertion:true,noEvidence:true});
  assert.equal(Object.keys(s.unresolved).length,1);
  invoke({...args,path:'else.txt'},{asserted:true},'done');
  assert.equal(Object.keys(s.unresolved).length,1);
  args.expected=(await textFile(root,file)).info.sha256;
  invoke(args,(await assertState(root,args)).meta,'done');
  assert.deepEqual(s.unresolved,{});
  invoke({...args,expected:'0'.repeat(64)},{asserted:false,exists:true,path:file,sha256:args.expected});
  await read(s,file);
  await reconcileProbes(s);
  assert.equal(Object.keys(s.unresolved).length,1);
});
test('사실 조회에서 반증된 가정은 동일 버전의 독립적인 읽기로만 해소',async()=>{
  const file='facts.txt',s=goal('facts.txt를 읽고 현재 값을 알려줘. 수정하지 마.');
  save(file,'blue');
  const args={path:file,check:'contains',expected:'green'};
  const {meta}=await assertState(root,args);
  trackChecks(s.unresolved,{name:'assert_state',args,meta,status:'error'},root,s);
  await reconcileProbes(s);
  assert.equal(Object.keys(s.unresolved).length,1);
  await read(s,file);
  await reconcileProbes(s);
  assert.deepEqual(s.unresolved,{});
  assert.equal(meta.asserted,false);
  save(file,'orange');
  await reconcileProbes(s);
  assert.equal(Object.keys(s.unresolved).length,1);
});
test('적용 불가능한 선택 진단과 필수 타입 검사, 실행 및 테스트를 분리',()=>{
  const data=goal('chart.json의 zoom만 3으로 바꿔. 저장 결과도 확인해.');
  const failure={name:'project_inspect',args:{operation:'diagnostics'},status:'error',meta:{unsupportedProject:true,noEvidence:true}};
  trackChecks(data.unresolved,failure,root,data);
  checkEvidence(data);
  assert.deepEqual(data.unresolved,{});
  const required=goal('타입 검사도 해. 앱을 실행해. 테스트도 실행해.');
  trackChecks(required.unresolved,failure,root,required);
  checkEvidence(required);
  assert.ok(Object.keys(required.unresolved).some(k=>k.startsWith('ts:')));
  assert.ok(required.unresolved['required:tests']);
  assert.ok(required.unresolved['required:runtime']);
  recordWork(required,{name:'run_powershell',args:{command:'node app.mjs'},status:'done',meta:{exitCode:0}},1,true);
  checkEvidence(required);
  assert.ok(!required.unresolved['required:runtime']);
  assert.ok(required.unresolved['required:tests']);
});

const {recordResult,reviewStrategy}=await local('persistent');
const {advanceRecovery,probeSummary}=await local('checkRecovery');
const {misstatesToolApproval,normalizePlanRows}=await local('agentPlan');
const {executeAgentTool,applyPlanUpdate}=await local('agent');
const {createInvestigation}=await local('agentInvestigation');
test('검색·진단은 같은 인자, 결과, 작업 공간과 현재 문맥의 완전한 원문이 있어야만 짧게 참조',()=>{
  const reuse=createObservationIndex(),messages=[];
  const text='result '.repeat(180);
  let seq=0;
  const add=(output=text,meta={},args={query:'unit'},name='grep_search')=>{
    const msg={role:'tool',tool_call_id:'t'+(++seq),content:output,name};
    messages.push(msg);
    return reuse(messages,msg,args,{workspace:root,...meta},output);
  };
  assert.equal(add(),false);
  assert.equal(add(),true);
  assert.equal(messages[0].content,text);
  assert.ok(messages[1].content.length<text.length);
  assert.equal(add(text+' new'),false);
  assert.equal(add(text+' new',{workspace:tmp}),false);
  assert.equal(add(text+' new',{}, {query:'next'}),false);
  assert.equal(add(text+' new',{paged:true}),false);
  assert.equal(add(text+' new',{noEvidence:true}),false);
  assert.equal(add(text+' new',{},undefined,'run_tests'),false);
  messages.length=0;
  assert.equal(add(),false);
  messages[0].content='folded transcript';
  assert.equal(add(),false);
});

function scenario(persistent,request){
  const s={...goal(request),sequence:0,evidence:[],assertions:{},effects:[]};
  function event(name,args,meta,pass=true){
    const t={name,args,meta,status:pass?'done':'error'};
    if(persistent)recordResult(s,t);
    else{
      trackChecks(s.unresolved,t,root,s,s.sequence+1);
      recordWork(s,t,++s.sequence,pass&&!meta.noEvidence);
    }
  }
  const inspect=async file=>{
    const {info}=await textFile(root,file);
    await observeContractRead(s,info,{sessionId:'recovery-test',earlier:[]});
    event('read_file',{path:file},info);
    return info.sha256;
  };
  const probe=async(path,check,expected)=>{
    const args={path,check,expected};
    const {meta}=await assertState(root,args);
    event('assert_state',args,meta,meta.asserted);
    await reconcileProbes(s);
    return meta.asserted;
  };
  const write=async(path,value)=>{
    const beforeHash=(await textFile(root,path)).info.sha256;
    save(path,value);
    event('edit_file',{path},{...(await textFile(root,path)).info,fileChanged:true,fileVerified:true,beforeHash});
    await verifyFileGoals(s,s.goals);
  };
  const outstanding=()=>Object.keys(s.unresolved).filter(k=>k.startsWith('assert:')).length;
  return {s,inspect,probe,write,event,outstanding};
}
for(const persistent of [false,true]){
  const mode=persistent?'persistent':'regular';
  async function editExample({request='report.ts의 계산식을 고쳐줘. 앞뒤 설명은 보존해.',eol='\n',batch=false}={}){
    const file='report.ts',full=path.join(root,file);
    const x=scenario(persistent,request);
    const lines=['// metrics', '// daily amounts', 'const n = 1;', 'export {n};', '// footer'];
    fs.writeFileSync(full,lines.join(eol)+eol);
    const beforeHash=await x.inspect(file);
    const cp=createTurnCheckpointRecorder('example-'+mode,mode+'-measure','test');
    await cp.captureBeforeMutation(root,file,full,'edit_file');
    lines[2]='const n = 2;';
    fs.writeFileSync(full,lines.join(eol)+eol);
    const sha256=await cp.captureAfterMutation(full);
    const lineProof=await cp.unchangedLines(root,file,sha256);
    assert.deepEqual(lineProof,{before:beforeHash,after:sha256,oldLines:5,lines:5,prefix:2,suffix:2});
    const record={path:file,beforeHash,sha256,lineProof};
    x.event(batch?'apply_edits':'edit_file',{path:file},{fileChanged:true,fileVerified:true,...(batch?{files:[record]}:record)});
    return {...x,file,lines,full,cp,sha256};
  }
  test(mode+' · 불변 문맥의 오판만 해소하고 원래 실패와 파일 버전을 보존',async()=>{
    for(const eol of ['\n','\r\n']){
      const x=await editExample({eol,batch:eol.length===2});
      const span=x.lines.slice(1,4);
      assert.equal(await x.probe(x.file,'contains',['// weekly amounts',...span.slice(1)].join(eol)),false);
      assert.equal(x.outstanding(),1);
      await x.probe(x.file,'contains','const n = 2;');
      assert.equal(x.outstanding(),1);
      await x.probe(x.file,'contains',span.join(eol));
      assert.equal(x.outstanding(),0);
      assert.equal(probeSummary(x.s)[0].disposition,'verified-unchanged-context');
      assert.ok(!JSON.stringify(x.s.probes).includes('weekly'));
      assert.deepEqual(workSummary(x.s).changed[0].unchangedLines,{prefix:2,suffix:2,total:5});
      if(persistent)assert.ok(x.s.evidence.some(r=>r.tool==='assert_state'&&!r.good));
      fs.appendFileSync(x.full,'// external');
      assert.equal(await x.cp.unchangedLines(root,x.file,x.sha256),undefined);
      await reconcileProbes(x.s);
      assert.equal(x.outstanding(),1);
    }
  });
  test(mode+' · 다른 수정값, 사용자가 요구한 단언, 일부 문자열과 다른 버전은 면제 불가',async()=>{
    const x=await editExample();
    await x.probe(x.file,'contains','// daily amounts\nconst n = 8;');
    await x.probe(x.file,'contains','// daily amounts\nconst n = 2;');
    assert.equal(x.outstanding(),1);
    await x.probe(x.file,'contains','const n = 2;\nexport {m};');
    await x.probe(x.file,'contains','const n = 2;\nexport {');
    assert.equal(x.outstanding(),2);
    await x.probe(x.file,'contains','const n = 2;\nexport {n};');
    assert.equal(x.outstanding(),1);
    const strict=await editExample({request:'report.ts의 계산식을 수정해. 지정한 문자열을 반드시 포함해.'});
    await strict.probe(strict.file,'contains','// weekly amounts\nconst n = 2;');
    await strict.probe(strict.file,'contains','// daily amounts\nconst n = 2;');
    assert.equal(strict.outstanding(),1);
  });
  test(mode+' · 명시된 필드값의 반대 가정은 전체 파일·보존 조건까지 확인 후에만 종료',async()=>{
    const f='ruler.json',request='ruler.json의 length만 86으로 변경해.';
    for(const suffix of ['',' 이전 값이 남지 않도록 확인해.']){
      save(f,{length:2,keep:'A'});
      const x=scenario(persistent,request+suffix);
      await x.inspect(f);
      await x.write(f,{length:86,keep:'A'});
      await x.probe(f,'not_contains','86');
      await x.probe(f,'contains','"length":86');
      assert.equal(x.outstanding(),1);
      assert.equal(savedFieldReceipt(x.s),undefined);
      await x.probe(f,'contains','{"length":86,"keep":"A"}');
      assert.equal(x.outstanding(),suffix?1:0);
      if(!suffix){
        assert.match(savedFieldReceipt(x.s).text,/ruler.json/);
        await x.probe(f,'not_contains','A');
        await x.probe(f,'contains','{"length":86,"keep":"A"}');
        assert.equal(x.outstanding(),1);
      }
    }
  });
  test(mode+' · 외부 변경의 예전 값을 잘못 추정한 경우 최신 원본과 비대상 필드 전체 검증을 요구',async()=>{
    const f='bounds.json';
    for(const bad of [false,true]){
      const x=scenario(persistent,'bounds.json의 gap만 5로 변경해. 나머지는 보존해.');
      save(f,{gap:1,stamp:123,unrelated:'a'});
      await x.inspect(f);
      save(f,{gap:1,stamp:456,unrelated:'b'});
      await x.inspect(f);
      await x.probe(f,'contains','"stamp":123');
      assert.equal(x.outstanding(),1);
      const current={gap:5,stamp:456,unrelated:bad?'a':'b'};
      await x.write(f,current);
      await x.probe(f,'contains','"gap":5');
      assert.equal(x.outstanding(),1);
      await x.probe(f,'contains',JSON.stringify(current));
      assert.equal(x.outstanding(),bad?1:0);
      if(!bad)assert.equal(probeSummary(x.s)[0].disposition,'verified-preserved-field');
      else assert.ok(x.s.unresolved['goal:'+f]);
    }
  });
  test(mode+' · 추정 설정 누락은 같은 소스 자동 탐색 성공만 허용하고 실제 실패는 보존',()=>{
    const target='widgets.mjs',config='jsconfig.json',args={operation:'diagnostics',path:target};
    for(const strict of [false,true]){
      const x=scenario(persistent,'widgets.mjs를 수정해.'+(strict?' jsconfig.json 기준 타입 검사도 해.':''));
      const probe=(a,meta,pass)=>x.event('project_inspect',a,meta,pass);
      const pass={counts:[{config:'default',count:0}]};
      probe({...args,config},{missingProjectConfig:true,noEvidence:true},false);
      probe({...args,path:'other.mjs'},pass,true);
      assert.ok(Object.keys(x.s.unresolved).length);
      probe(args,{counts:[{config:'default',count:1}],noEvidence:true},false);
      assert.equal(Object.keys(x.s.unresolved).length,2);
      probe(args,pass,true);
      assert.equal(Object.keys(x.s.unresolved).length,strict?1:0);
      probe({...args,config},{counts:[{config,count:2}],noEvidence:true},false);
      probe(args,pass,true);
      assert.equal(Object.keys(x.s.unresolved).length,1);
    }
  });
  test(mode+' · 문자열 계획은 단계 객체로만 변환하고 권한과 조사, 완료 근거는 추론하지 않음',async()=>{
    const planState={goal:'대상 수정',requireInitial:true,needsEvidence:true,contract:goal('data.csv를 수정해.').contract};
    const ctx={permissionMode:'full-auto',planState};
    const send=a=>executeAgentTool('update_plan',a,root,new AbortController().signal,ctx);
    const r=await send({steps:['원본 조사',{step:'수정'},'승인 완료 및 확인']});
    assert.ok(r.meta?.planNormalized);
    assert.deepEqual(planState.plan.steps.map(s=>s.status),['in_progress','pending','pending']);
    assert.ok(!planState.plan.readyForApproval);
    assert.ok(!planState.plan.investigation);
    assert.ok((await send({append_steps:['추가 검증']})).meta.planNormalized);
    assert.equal(planState.plan.steps.length,4);
    const saved=planState.plan;
    for(const invalid of [['one',null],['two',{}],[''],['   '],['{"title":'],['line\nline']]){
      assert.ok((await send({steps:invalid})).meta?.planRejected);
      assert.equal(planState.plan,saved);
    }
    assert.ok((await send({steps:saved.steps.map(s=>({...s,status:'completed'}))})).meta?.planRejected);
    assert.equal(planState.plan,saved);
    const a={steps:[{title:'A',status:'completed'},'B']};
    assert.equal(normalizePlanRows(a).steps[0].status,'done');
    assert.equal(a.steps[0].status,'completed');
    assert.ok(applyPlanUpdate(null,{steps:['A',42]}).error);
  });
  test(mode+' · 원본 변경 후 불변 의존성만 해시 재사용하고 수정 전 다시 조사',async()=>{
    const dir=fs.mkdtempSync(path.join(tmp,'drift-')),w={workspace:dir,requestedChange:true};
    const source='math.ts',support='consumer.ts',other='view.ts';
    const put=(f,value)=>fs.writeFileSync(path.join(dir,f),value);
    put(source,'export const sum = a => a + 3;');
    put(support,"import {sum} from './math.ts'; sum(3);");
    put(other,"import {sum} from './math.ts'; sum(12);");
    const readCache=new Map(),observed=new Map(),signal=AbortSignal.timeout(30000);
    const reviews=[];
    const inquiry=createInvestigation({work:w,root:dir,roots:[dir],signal,readCache,observed,goal:'수식 오류 수정',persistent,
      review:async payload=>{reviews.push(payload);return null}});
    const plan={steps:[{title:'원인',status:'in_progress'}]};
    const report={targets:[source],sources:[source,support,other],cause:'offset is incorrect',impact:'both callers use the result',verification:'compare the expected total at both call sites'};
    const inspect=async path=>{
      const t=await executeAgentTool('read_file',{path},dir,signal,{inquiry,readCache,observedFiles:observed});
      inquiry.observe({name:'read_file',args:{path},...t,status:'done'},!t.meta.duplicateRead);
    };
    const submit=()=>{inquiry.begin();return inquiry.analyze(report,plan)};
    inquiry.begin();
    for(const f of report.sources)await inspect(f);
    assert.equal(await submit(),null);
    assert.equal(await submit(),null);
    assert.equal(reviews.length,persistent?1:0);
    assert.equal(inquiry.reusedReview,persistent);
    put(source,'export const sum = a => a + 5;');
    inquiry.begin();
    assert.match(await inquiry.before('edit_file',{path:source},[source],plan),/changed/);
    report.cause='new offset of 5 also disagrees with expected total';
    assert.match(await submit(),/math\.ts/);
    await inspect(source);
    put(other,'// newer caller\n'+fs.readFileSync(path.join(dir,other),'utf8'));
    assert.match(await submit(),/view\.ts/);
    await inspect(other);
    assert.equal(await submit(),null);
    assert.equal(inquiry.recheckedSources,1);
    assert.equal(reviews.length,persistent?2:1);
    assert.equal(inquiry.reusedReview,false);
    assert.ok(reviews.at(-1).sources.some(s=>s.path===support&&s.unchangedOnDisk));
  });
  test(mode+' · 변경 전부터 읽은 입력만 추정 해시와 대조하며 변경 시 재개',async()=>{
    const file='in.json',msg='out.json의 depth만 8로 변경해.';
    save(file,{flag:'ok'});
    const x=scenario(persistent,msg);
    await x.inspect(file);
    assert.equal(await x.probe(file,'sha256','0'.repeat(64)),false);
    assert.equal(x.outstanding(),0);
    assert.equal(probeSummary(x.s)[0].disposition,'unchanged-input');
    save(file,{flag:'no'});
    await reconcileProbes(x.s);
    assert.equal(x.outstanding(),1);
    const y=scenario(persistent,msg);
    await y.probe(file,'bytes','1200');
    await y.inspect(file);
    await reconcileProbes(y.s);
    assert.equal(y.outstanding(),1);
    const z=scenario(persistent,msg+' SHA-256 해시 확인도 해.');
    await z.inspect(file);
    await z.probe(file,'sha256','0'.repeat(64));
    assert.equal(z.outstanding(),1);
  });
  test(mode+' · JSON 형식 차이, 값 불일치, 다른 키와 사용자 지정 문자열 구분',async()=>{
    const file='chart.json',req='chart.json의 size만 42로 변경해.';
    save(file,{size:10,count:12});
    const x=scenario(persistent,req);
    await x.inspect(file);
    await x.write(file,{size:42,count:12});
    assert.equal(await x.probe(file,'contains','"size": 42'),false);
    assert.equal(x.outstanding(),0);
    assert.equal(await x.probe(file,'contains','"size": 41'),false);
    await x.probe(file,'contains','"count":12');
    assert.equal(x.outstanding(),1);
    await x.probe(file,'contains','"size":42');
    assert.equal(x.outstanding(),0);
    assert.equal(probeSummary(x.s).at(-1).disposition,'corrected-field');
    assert.ok(!JSON.stringify(x.s.probes).includes('size'));
    const strict=scenario(persistent,req+' 공백까지 그대로 확인해.');
    await strict.inspect(file);
    await strict.probe(file,'contains','"size": 42');
    await strict.probe(file,'contains','"size":42');
    assert.equal(strict.outstanding(),1);
    save(file,{size:50,count:12});
    await reconcileProbes(x.s);
    assert.equal(x.outstanding(),2);
  });
  test(mode+' · 변경하지 않은 보조 파일은 양쪽 구분자만 틀렸을 때 원문 전체의 후속 검사로 해소',async()=>{
    const file='observer.py',body='from config import limits\nprint(limits.max)';
    const location=path.join(root,file);
    fs.writeFileSync(location,body+'\n');
    const request='limits.json의 max만 17로 바꾸고 다른 값은 유지해.';
    const x=scenario(persistent,request);
    assert.ok(x.s.contract.savedData);
    await x.inspect(file);
    for(const wrapped of ['“'+body+'”','^(?:'+body+')$','{(?:'+body+')}']){
      assert.equal(await x.probe(file,'contains',wrapped),false);
    }
    await x.probe(file,'contains','print(limits.max)');
    assert.equal(x.outstanding(),3);
    await x.probe(file,'contains',body);
    assert.equal(x.outstanding(),0);
    assert.equal(probeSummary(x.s)[0].disposition,'verified-input-text');
    for(const mismatch of ['('+body+')x','('+body+']','('+body.replace('max','min')+')']){
      await x.probe(file,'contains',mismatch);
    }
    await x.probe(file,'contains',body);
    assert.equal(x.outstanding(),3);
    for(const [prompt,read] of [[request,false],[request+' 지정한 문자열을 반드시 포함해.',true],[request+' 실행해.',true]]){
      const blocked=scenario(persistent,prompt);
      if(read)await blocked.inspect(file);
      await blocked.probe(file,'contains','('+body+')');
      await blocked.inspect(file);
      await blocked.probe(file,'contains',body);
      assert.equal(blocked.outstanding(),1);
    }
    fs.appendFileSync(location,'# newer');
    await reconcileProbes(x.s);
    assert.equal(x.outstanding(),6);
  });
  test(mode+' · 모듈, 가져온 이름, 루트가 같은 입력의 독립 재검사만 인정',async()=>{
    const file='index.mjs',x=scenario(persistent,'theme.json의 color를 red로 수정해.');
    fs.writeFileSync(path.join(root,file),"import cfg from './theme.json' with {type:'json'};\nimport other from './extra.mjs';");
    await x.inspect(file);
    await x.probe(file,'contains',"import cfg from './theme.json';");
    await x.probe(file,'contains',"import other from './extra.mjs';");
    assert.equal(x.outstanding(),1);
    await x.probe(file,'contains',"import cfg from './theme.json' with {type:'json'};");
    assert.equal(x.outstanding(),0);
    x.s.workspace=tmp;
    await reconcileProbes(x.s);
    assert.equal(x.outstanding(),1);
  });
  test(mode+' · 잘못 짚은 값은 수정 후 같은 필드와 지정된 테스트가 모두 확인되어야 해소',async()=>{
    const file='engine.json',suite='engine.test.mjs';
    const x=scenario(persistent,'engine.json의 원인을 고쳐 같은 테스트를 다시 실행해.');
    assert.ok(x.s.contract.editing&&x.s.contract.tests);
    Object.assign(x.s,{needTests:true,requiredTests:[suite]});
    save(file,{max:2});
    await x.inspect(file);
    await x.write(file,{max:20});
    await x.probe(file,'contains','"max":200');
    await x.probe(file,'contains','"max":20');
    const run=async(name,testPassed)=>{
      const tests=[name];
      x.event('run_tests',{tests},{runner:'node',tests,testPassed},testPassed);
      await reconcileProbes(x.s);
    };
    await run(suite,false);
    await run('irrelevant.test.mjs',true);
    assert.equal(x.outstanding(),1);
    assert.ok(Object.keys(x.s.unresolved).some(k=>k.startsWith('test:')));
    await run(suite,true);
    assert.equal(x.outstanding(),0);
    assert.equal(probeSummary(x.s)[0].disposition,'tested-field');
    await x.probe(file,'contains','{"max":20}');
    assert.equal(x.outstanding(),0);
    await run(suite,false);
    assert.equal(x.outstanding(),1);
  });
  test(mode+' · 내부 검수 오류는 승인 보류로 전환하지 않고 명시적 승인 및 선택은 보존',async()=>{
    const {s}=scenario(persistent,'menu.json의 폭을 48로 수정해.');
    const plan={steps:[{id:'a',title:'검증',status:'in_progress'}]};
    const planState={plan,contract:s.contract,goal:'폭 수정',updates:1};
    const args={ready_for_approval:true,summary:'검증 오탐으로 사용자 확인이 필요합니다.'};
    const policy={permissionMode:'full-auto'};
    const result=await executeAgentTool('update_plan',args,root,new AbortController().signal,
      {...policy,planState,checkState:s});
    assert.equal(result.meta.technicalWait,true);
    assert.equal(planState.plan,plan);
    assert.equal(planState.updates,1);
    assert.ok(!plan.readyForApproval);
    for(const p of [{planMode:true},{pendingApproval:true},{permissionMode:'on-request'}])
      assert.equal(planWaitKind(args,'폭 수정',{...policy,...p}),'approval');
    assert.equal(planWaitKind(args,'승인받고 수정해',policy),'approval');
    assert.equal(planWaitKind({...args,summary:'검증 이후 사용자 선택 필요'},'폭 수정',policy),'decision');
    assert.equal(misstatesToolApproval(args.summary,planState.goal),true);
    assert.equal(misstatesToolApproval('Verification failed. Your approval is required.',planState.goal),true);
    assert.equal(misstatesToolApproval('배포를 위해 관리자 승인이 필요합니다.',planState.goal),false);
    assert.equal(misstatesToolApproval('사용자 승인이 필요하지 않습니다.',planState.goal),false);
  });
  test(mode+' · 실행 도구 미제공은 권한이라는 표현이 있어도 사용자 승인으로 이월하지 않음',async()=>{
    const {s}=scenario(persistent,'chart.json의 size만 42로 수정하고 실제 결과를 확인해.');
    const planState={goal:'설정 수정',contract:s.contract,plan:{steps:[{id:'1',title:'필드 확인',status:'in_progress'}]}};
    const policy={permissionMode:'full-auto'};
    for(const text of ['셸 도구가 제공되지 않습니다. 런타임 검증은 실행 권한/도구가 필요합니다.',
      'No shell available to verify output. Request permission to run the check.']){
      const a={ready_for_approval:true,summary:text};
      const result=await executeAgentTool('update_plan',a,root,new AbortController().signal,{...policy,planState,checkState:s});
      assert.ok(result.meta.technicalWait&&!planState.plan.readyForApproval&&!planState.waitForInput);
      assert.equal(planWaitKind(a,'작업 전 승인받아',policy),'approval');
      for(const reason of ['사용자에게 관리자 권한 필요','운영체제 접근 거부','permission denied','외부 전송','파일 권한 필요']){
        assert.equal(planWaitKind({...a,summary:reason+' '+text},planState.goal,policy),'approval');
      }
    }
  });
  test(mode+' · 저장된 실제 값과 런타임 검증은 다르며 드리프트로 저장 근거 무효화',async()=>{
    const file='stats.json',req='stats.json의 depth만 4로 변경해. 사용처와 실제 결과를 확인해.';
    const x=scenario(persistent,req);
    assert.ok(requirementView(x.s.contract).resultScope);
    for(const q of [' 앱 실행 결과를 확인해.',' 실행해서 동작을 확인해.',' Verify runtime behavior.',' 테스트도 실행해.'])
      assert.equal(requirementView(goal(req+q).contract).resultScope,undefined);
    save(file,{depth:1,preserve:9});
    await x.inspect(file);
    await x.write(file,{depth:4,preserve:9});
    const saved=workSummary(x.s).savedFieldChecks;
    assert.equal(saved.length,1);
    assert.equal(saved[0].sha256,(await textFile(root,file)).info.sha256);
    assert.ok(!x.s.runtimeProof);
    save(file,{depth:4,preserve:10});
    await verifyFileGoals(x.s,x.s.goals);
    assert.equal(workSummary(x.s).savedFieldChecks,undefined);
    assert.ok(x.s.unresolved['goal:'+file]);
  });
  test(mode+' · 실패 표현이 달라도 같은 원인에서 전략을 바꾸고 새 버전에서 초기화',async()=>{
    const f='entry.json',x=scenario(persistent,'entry.json의 level만 4로 변경해.');
    save(f,{level:1});
    await x.inspect(f);
    const attempt=word=>persistent?reviewStrategy(x.s,{issue:'evidence',gaps:[word]},true):advanceRecovery(x.s);
    await x.probe(f,'contains','"level":7');
    assert.doesNotMatch(attempt('old claim').advice,/Change the verification method/);
    await x.probe(f,'contains','"level":8');
    assert.match(attempt('값 검증').advice,/Change the verification method/);
    assert.match(attempt('검증 부족').advice,/technical blocker/);
    await x.write(f,{level:3});
    assert.doesNotMatch(attempt('검증 부족').advice,/Change the verification method/);
  });
}
