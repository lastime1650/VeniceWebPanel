// Run with npm run test:agent. Exercise the actual SSE parser, tools and
// checkpoints in a private temporary workspace. No network, API key or user data.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';

const cwd = process.cwd();
const repo = path.resolve(import.meta.dirname, '..');
// Match projectWorker's canonical root on Windows (including 8.3 temp paths).
const tempDir = fs.realpathSync.native(os.tmpdir());
const tmp = fs.mkdtempSync(path.join(tempDir, 'venice-audit-'));
const workspacePath = path.join(tmp, 'work');
const srcUrl = pathToFileURL(path.join(repo, 'server', 'agent.js')).href;
const tmpUrl = pathToFileURL(tmp + path.sep).href;
const mockBase = 'https://offline.invalid';
let serial=0, calls, replies, reviewCount;
const reviewLimits=[];
await test('VeniceWeb agent harness', async t => {
  t.after(() => {
    process.chdir(cwd);
    fs.rmSync(tmp, {recursive:true, force:true, maxRetries:4, retryDelay:150});
  });
  fs.cpSync(path.join(repo, 'server'), path.join(tmp, 'server'), {
    recursive: true,
    filter(file) {
      const s = fs.lstatSync(file);
      return s.isDirectory() || (s.isFile() && /\.(m?js|json)$/.test(file));
    }
  });
  process.chdir(tmp);
  fs.writeFileSync('package.json', '{"type":"module"}');
  fs.mkdirSync(workspacePath);
  fs.mkdirSync('data');
  fs.writeFileSync('data/settings.json', JSON.stringify({
    workspacePath, workspacePaths: [workspacePath], apiKey: 'mock', baseUrl: mockBase,
    pushEnabled: false, notificationsEnabled: false, autoInjectMemory: false,
    hooksEnabled: false, smartRouterEnabled: false, agentStepLimit: 12, persistentStepLimit: 12
  }));
  process.env.VENICE_RETRY_SCALE = '0.001';
  const hooks = registerHooks({
    resolve(specifier, ctx, next) {
      if (ctx.parentURL?.startsWith(tmpUrl) && !specifier.startsWith('.') && !specifier.includes(':')) {
        return next(specifier, { ...ctx, parentURL: srcUrl });
      }
      return next(specifier, ctx);
    }
  });
  t.after(() => hooks.deregister());
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).startsWith(mockBase + '/models?')) return Response.json({ data: [] });
    if (String(url) !== mockBase + '/chat/completions') throw Error('Unexpected URL blocked');
    calls++;
    const reply = replies.shift();
    if (reply == null) throw Error('Mock responses exhausted');
    if (reply === 'CUT') {
      return new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n');
    }
    if (reply === 'REVIEW_PASS' || reply === 'REVIEW_BOTH' || reply === 'REVIEW_LIMIT') {
      const payload = JSON.parse(init.body);
      reviewLimits.push(payload.max_completion_tokens);
      if (!payload.messages[0].content.includes('Independent goal evaluation')) throw Error('Unexpected review phase');
      reviewCount++;
    }
    const tools = Array.isArray(reply);
    const content = (reply === 'REVIEW_PASS'||reply==='REVIEW_LIMIT') ? '{"pass":true,"evidence":[1],"gaps":[]}' :
      reply === 'REVIEW_BOTH' ? '{"pass":true,"evidence":[1,2],"gaps":[]}' : reply;
    const delta = tools ? { tool_calls: reply.map(([name,args],index) => ({
      type: 'function', index, id: 'c_' + calls + '_' + index,
      function: { name, arguments: JSON.stringify(args) }
    })) } : { content };
    const chunk = {
      choices: [{ delta, finish_reason: tools ? 'tool_calls' : reply==='REVIEW_LIMIT'?'length':'stop' }],
      usage: { prompt_tokens: 20, completion_tokens: 20, total_tokens: 40 }
    };
    return new Response('data: ' + JSON.stringify(chunk) + '\n\ndata: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } });
  });
  const local = name => import(pathToFileURL(path.join(tmp, 'server', name + '.js')));
  const { runChatOrAgentStream, stepLimitSetting } = await local('agent');
  const { limitsFor, meter } = await local('persistent');
  const { rollbackCheckpoint } = await local('checkpoints');
  const { editRequest, explicitFileGoals } = await local('agentResults');
  const { openJob } = await local('persistentStore');
  const { recordWork, missingTestRecord } = await local('agentWorkRecord');
  const filename = name => path.join(workspacePath, name + '.txt');
  const read = name => fs.readFileSync(filename(name), 'utf8');
  const write = (name,content='new') => [['write_file', { path: name + '.txt', content }]];
  const finish = [['update_plan', { steps: [{ title: '수정 및 확인', status: 'done' }] }]];
  const check = [['assert_state', { path: 'a.txt', check: 'contains', expected: 'value' }]];
  const prompt = 'a.txt 파일의 내용을 new로 수정해줘.';
  const short = 'a.txt 내용을 new로 수정해줘.';
  const claim = 'a.txt 파일을 수정했습니다.';
  const normal = [write('a'), finish, claim];
  const wrong = [write('b'), finish, claim, claim];
  const task = '에이전트 채팅 패널을 평가해줘';
  const previous = { currentPlan: { goal: 'a.txt 수정', steps: [{ title: '확인', status: 'in_progress' }] } };
  const persistent = { persistentMode: true };
  function trial(label, text, sequence, expected, match, { onEvent, ...options } = {}, undo = '') {
    return t.test(label, async () => {
      calls = reviewCount = 0;
      replies = structuredClone(sequence);
      const events = [];
      const sessionId = 'test' + (++serial);
      for (const f of ['a','b']) fs.writeFileSync(filename(f), 'old');
      await runChatOrAgentStream({
        sessionId, runId: sessionId + '_run', mode: 'agent', model: 'mock',
        modelCapabilities: { supportsFunctionCalling: true, availableContextTokens: 128000 },
        messages: [{ id: sessionId + '_input', role: 'user', content: text }],
        workspacePath, permissionMode: 'auto-edits', headless: true, toolLoading: 'all',
        parentSignal: AbortSignal.timeout(12000), ...options,
        sendEvent: (event, data) => { events.push([event, data]); onEvent?.(event,data); }
      });
      const done = events.findLast(([event]) => ['done','error'].includes(event))?.[1];
      if (!done || done.outcome === 'failed' || done.aborted) throw Error(label + ' / ' + (done?.message || 'missing result'));
      const item = {
        label, prompt: text, expected, outcome: done.outcome, verified: !!done.verified,
        unverified: !!done.unverified, note: done.note, calls, reviewCount, a: read('a'), b: read('b'),
        plan: done.plan, text: done.text,
        planTouched: done.planTouched, checkpoint: !!done.checkpointId,
        tools: events.filter(([k]) => k === 'tool_result').map(([,v]) => v.name + '/' + v.status),
        retries: events.filter(([k]) => k === 'provider_retry').length
      };
      if (undo && done.checkpointId) {
        if (undo === 'conflict') fs.writeFileSync(filename('a'), 'outside');
        const result = await rollbackCheckpoint(sessionId, done.checkpointId);
        item.rollback = { complete: result.complete, conflicts: result.conflicts.length, a: read('a') };
      }
      assert.ok(match(item), expected+' / '+JSON.stringify(item));
    });
  }

  const {subscribeQuestions,answerQuestion,questionSnapshot}=await local('questions');
  const ask={question:'색상을 골라 주세요.',options:['청록','보라'],recommendedOption:0,recommendationReason:'기존 배색 유지'};
  const formCall=[['ask_user',ask]];
  const preference='ask_user 도구를 써서 색상을 물어봐. 파일 작업은 없어.';
  const stopQuestions=subscribeQuestions(snap=>{
    for(const f of snap.questions)if(!f.background)setImmediate(()=>answerQuestion(f.id,{sessionId:f.sessionId,action:'answer',answers:[{indices:[1]}]}));
  });
  await trial('ask_user 문구를 쓰기 요구와 구분',preference,[formCall,'보라색입니다.'],
    '사용자 선택으로 완료',x=>x.outcome==='completed' && x.text.includes('질문 답변') && x.text.includes('보라'),{headless:false});
  await trial('질문 응답은 파일 변경의 증거가 아님',prompt,[formCall,claim,claim],
    '검증 보류',x=>x.outcome==='unverified'&&x.a==='old',{headless:false});
  await trial('답변을 알기 전에 생성된 같은 묶음의 쓰기 차단',prompt,
    [[...formCall,...write('b')],...normal],'다음 단계의 요청한 변경만 반영',x=>x.a==='new' && x.b==='old' && x.outcome==='completed',{headless:false});
  await trial('질문은 실행 권한을 부여하지 않음',prompt,
    [formCall,write('a'),'승인이 필요합니다.'],'쓰기 승인 별도',x=>x.a==='old'&&x.tools.includes('write_file/rejected'),
    {headless:false,permissionMode:'ask',onEvent:async(event,data)=>{
      if(event==='approval_required'){const {resolveApproval}=await local('agent'); setImmediate(()=>resolveApproval(data.approvalId,'reject'));}
    }});
  await trial('질문 대기 중 독립적인 파일 읽기와 답변 반영',preference,
    [[['ask_user',{...ask,canContinueWorking:true}]],[['read_file',{path:'a.txt'}]],'보라색입니다.'],
    '읽기와 선택 둘 다 완료',x=>x.outcome==='completed'&&x.tools.includes('read_file/done')&&x.text.includes('질문 답변'),
    {headless:false,onEvent:(event,data)=>{
      if(event==='tool_result'&&data.name==='read_file'){
        const f=questionSnapshot().questions[0];
        answerQuestion(f.id,{sessionId:f.sessionId,action:'answer',answers:[{indices:[1]}]});
      }
    }});
  stopQuestions();
  await trial('일반 질문',task,['분석 결과입니다.'],'응답 완료',x => x.outcome === 'completed');
  await trial('수정 이력 분석','코드 변경 이력을 분석해줘',
    [[['read_file',{path:'a.txt'}]],'분석 결과입니다.'],'읽기만으로 응답 완료',
    x => x.outcome === 'completed' && x.tools.includes('read_file/done'));
  await trial('미완료 계획과 새 질문',task,['분석 결과입니다.'],'이전 계획을 보존하고 새 응답은 완료로 구분',
    x => x.outcome === 'completed' && !x.planTouched && x.plan?.goal === previous.currentPlan.goal,previous);
  await trial('근거 없는 완료 주장',prompt,[claim,claim],'검증 보류',
    x => x.outcome === 'unverified' && x.a === 'old');
  await trial('승인자 없음',prompt,[write('a'),'승인이 필요합니다.'],'쓰기 거절',
    x => x.a === 'old' && x.tools.includes('write_file/rejected'),{permissionMode:'ask'});
  await trial('계획 전용 모드',prompt,[write('a'),'수정할 계획입니다.'],'쓰기 차단',
    x => x.a === 'old' && x.tools.includes('write_file/error'),{planMode:true});
  await trial('정상 수정과 복원',prompt,normal,'수정 후 원본 복구',
    x => x.a === 'new' && x.outcome === 'completed' && x.rollback?.complete && x.rollback.a === 'old',{},'undo');
  await trial('외부 변경 후 복원',prompt,normal,'외부 변경 보존',
    x => x.rollback?.conflicts > 0 && !x.rollback.complete && x.rollback.a === 'outside',{},'conflict');
  await trial('스트림 단절 후 재시도',prompt,[write('a'),finish,'CUT',claim],'재시도 후 쓰기 1회',
    x => x.outcome === 'completed' && x.retries === 1 && x.tools.filter(t => t === 'write_file/done').length === 1);
  await trial('다른 파일 수정 A',short,wrong,'검증 보류',
    x => x.a === 'old' && x.b === 'new' && x.outcome === 'unverified');
  await trial('다른 파일 수정 B',prompt,wrong,'검증 보류',
    x => x.a === 'old' && x.b === 'new' && x.outcome === 'unverified');
  const valuePrompt = 'a.txt 파일의 내용을 value로 수정해줘.';
  await trial('명시적 검사 실패',valuePrompt,[write('a'),check,finish,claim,claim],'검증 보류',
    x => x.outcome === 'unverified' && x.tools.includes('assert_state/error'));
  await trial('수정 후 재검사',valuePrompt,[write('a'),check,write('a','value'),check,finish,claim],'검사 통과 후 완료',
    x => x.outcome === 'completed' && x.a === 'value' && x.tools.includes('assert_state/done'));
  await trial('검사 후 결과 변경',valuePrompt,[write('a','value'),check,write('a','old'),finish,claim,claim],
    '최종 상태 기준으로 검증 보류',x => x.a === 'old' && x.outcome === 'unverified');
  await trial('Persistent 정상 검수',prompt,[...normal,'REVIEW_PASS'],'검증됨',
    x => x.a === 'new' && x.verified && x.reviewCount === 1,persistent);
  await trial('Persistent 검수 오판 가정',prompt,[write('b'),finish,claim,'REVIEW_PASS'],
    '검수자가 잘못 승인해도 다른 파일만 바꾼 결과에 검증 배지 금지',
    x => x.a === 'old' && x.b === 'new' && !x.verified && x.outcome === 'unverified' && x.reviewCount === 1,persistent);

  const edit='a.txt의 오타를 수정해줘';
  const held=x=>x.outcome==='unverified' && !x.verified;
  const complete=x=>x.outcome==='completed';
  const readA=[['read_file',{path:'a.txt'}]];
  const batch=[['apply_edits',{edits:[{path:'a.txt',content:'new'},{path:'b.txt',content:'new'}]}]];
  await trial('일반 수정 대상과 다른 경로',edit,wrong,'이름이 다른 파일은 근거에서 제외',held);
  await trial('다른 경로를 수정한 완료 주장 차단',prompt,wrong,'검증 사유와 실제 경로 표시',
    x=>held(x) && !x.text.includes(claim) && x.text.includes('a.txt') && x.text.includes('b.txt'));
  await trial('파일 내용 전체 변경','a.txt 파일의 내용을 new로 바꿔줘',
    [write('a','renewed'),finish,claim,claim],'부분 문자열 일치로 완료 금지',held);
  await trial('부분 문자열 포함 요청','a.txt must contain new',
    [write('a','renewed'),finish,claim],'포함 조건 충족',complete);
  await trial('계획 승인 후 대상 보존','제시한 구현 계획을 승인합니다. 1단계부터 순서대로 실행해줘.',
    wrong,'이전 목표의 파일 이름으로 검증',held,previous);
  await trial('기존 값을 확인한 재개 요청','계속해줘',
    [[['assert_state',{path:'a.txt',check:'contains',expected:'old'}]],finish,'이미 요청한 값입니다.'],
    '확인한 최종값에 불필요한 쓰기 방지',x=>complete(x) && !x.checkpoint,
    {currentPlan:{...previous.currentPlan,goal:'a.txt 파일의 내용을 old로 수정해줘.'}});
  await trial('다른 파일의 검사는 대체 근거가 될 수 없음',prompt,
    [[['assert_state',{path:'b.txt',check:'contains',expected:'old'}]],claim,claim],
    '대상 파일을 확인하지 않았으므로 보류',held);
  await trial('값이 없는 수정 요청과 검사 이후 재편집',edit,
    [write('a','value'),check,write('a','other'),finish,claim,claim],'이전 검사 무효화',
    x=>held(x) && x.note.includes('검사 후 파일 변경'));
  await trial('새 파일 버전에서 같은 검사 재실행',edit,
    [write('a','value'),check,write('a','other value'),check,finish,claim],'새 검사로 이전 보류 해소',complete);
  await trial('무관한 파일 수정은 검사 결과를 유지',edit,
    [write('a','value'),check,write('b'),finish,claim],'검사한 파일의 버전이 같으면 완료',complete);
  await trial('마지막 응답 중 외부에서 변경',edit,normal,'최종 해시 불일치',
    x=>held(x) && x.a==='outside',{onEvent(event,data){
      if(event==='delta' && data.text)fs.writeFileSync(filename('a'),'outside');
    }});
  await trial('검수 통과 직후 변경',prompt,[...normal,'REVIEW_PASS'],'검증 배지 취소',
    x=>held(x) && x.a==='outside' && x.reviewCount===1,{...persistent,onEvent(event,data){
      if(event==='persistent_review' && data.pass)fs.writeFileSync(filename('a'),'outside');
    }});
  await trial('요청한 파일 중 일부만 변경','a.txt와 b.txt를 모두 수정해줘',
    [...normal,claim],'누락된 경로 표시',x=>held(x) && x.note.includes('b.txt'));
  await trial('일괄 수정의 파일별 근거','a.txt와 b.txt를 모두 수정해줘',
    [batch,finish,claim],'두 경로 확인',x=>complete(x) && x.a==='new' && x.b==='new');
  await trial('기존 계획이 있는 Persistent 조회','코드 변경 이력을 분석해줘',
    [readA,'분석 결과입니다.'],'기존 계획을 유지하고 새 질문만 완료',
    x=>complete(x) && x.plan?.goal===previous.currentPlan.goal && !x.planTouched,{...previous,...persistent});
  await trial('현재 계획은 대기 유지','파일을 확인해줘',
    [[['update_plan',{steps:[{title:'확인',status:'in_progress'}]}]],'추가 확인 필요','추가 확인 필요'],
    '새로 시작한 계획이 진행 중이면 대기',x=>x.outcome==='pending' && x.planTouched);
  const channel=openJob({});
  await trial('실행 도중 값 정정',prompt,[write('a'),write('a','green'),finish,claim],
    '최신 사용자 정정만 적용',x=>complete(x) && x.a==='green',{turnInput:channel,onEvent(event,data){
      if(event==='tool_result' && data.name==='write_file' && !channel.data.inputs.length)
        channel.enqueue({text:'정정: new 말고 green'});
    }});
  await t.test('읽기 요청과 수정 요청의 구분',()=>{
    for(const s of ['코드 변경 이력을 분석해줘','코드 변경 사항을 요약해 줘','파일을 수정하는 방법은?',
      '현재 수정하고 있는 코드를 설명해줘','코드는 수정하지 말고 분석만 해줘','Review the file changes.'])
      assert.equal(editRequest(s),false,s);
    for(const s of ['a.txt 파일을 수정해 주세요','a.txt를 수정해 줄 수 있어?','a.txt는 수정하지 말고 b.txt를 고쳐줘',
      'a.txt와 b.txt를 모두 변경해줘','Please update a.txt.'])
      assert.equal(editRequest(s),true,s);
  });
  await t.test('경로와 값 추출, 읽기 대상과 중간 정정 구분',()=>{
    const paths=s=>explicitFileGoals(s).map(g=>g.path);
    assert.deepEqual(paths('b.txt 대신 a.txt를 수정해줘'),['a.txt']);
    assert.deepEqual(paths('a.txt는 수정하지 말고 b.txt를 고쳐줘'),['b.txt']);
    assert.deepEqual(paths('a.txt를 읽고 b.txt를 수정해줘'),['b.txt']);
    assert.deepEqual(paths('Fix src/a.ts and src/b.ts.'),['src/a.ts','src/b.ts']);
    assert.deepEqual(paths('Edit ../a.txt'),[]);
    assert.deepEqual(paths('".\\src\\sample file.txt" 파일을 수정해줘'),['src/sample file.txt']);
    assert.equal(explicitFileGoals('a.txt 파일의 내용을 "blue sky"로 변경해줘.')[0].expected,'blue sky');
    assert.equal(explicitFileGoals('a.txt must contain blue',[{text:'not blue but green'}])[0].expected,'green');
    assert.equal(explicitFileGoals(prompt,[{origin:'session',text:'정정: new 말고 green'}])[0].expected,'new');
  });
  await t.test('추적된 셸 변경과 테스트 통과 버전',()=>{
    const state={workspace:workspacePath,unresolved:{}};
    const tracked=sha256=>({name:'run_powershell',meta:{trackedChanges:[{path:'a.txt',sha256}]}});
    const suite={name:'run_tests',args:{changed:['a.txt']},meta:{tests:['a.test.js'],testPassed:true}};
    recordWork(state,tracked('1'),1,true);
    recordWork(state,suite,2,true);
    recordWork(state,tracked('2'),3,true);
    assert.equal(Object.keys(state.unresolved).length,1);
    recordWork(state,suite,4,true);
    assert.deepEqual(state.unresolved,{});
  });
  const revision=(sha256,beforeHash,path='impl.js')=>({name:'write_file',status:'done',
    meta:{path,sha256,beforeHash,fileVerified:true,fileChanged:sha256!==beforeHash}});
  const testRun=(tests,runner='node',testPassed=true)=>({name:'run_tests',status:'done',
    args:{tests,runner},meta:{tests,runner,testPassed}});
  const direct=testRun(['impl.test.mjs']);
  await t.test('직접 지정한 테스트 통과 후 구현 재수정과 실패한 재검사',()=>{
    const state={workspace:workspacePath,unresolved:{}};
    recordWork(state,revision('v1','base'),1,true);
    recordWork(state,direct,2,true);
    assert.equal(state.testsPassed,true);
    recordWork(state,revision('v2','v1'),3,true);
    assert.equal(state.testsPassed,false);
    assert.match(Object.values(state.unresolved).join(' '),/impl\.test\.mjs/);
    recordWork(state,testRun(['impl.test.mjs'],'node',false),4,false);
    assert.equal(state.testsPassed,false);
    recordWork(state,direct,5,true);
    assert.equal(state.testsPassed,true);
    assert.deepEqual(state.unresolved,{});
  });
  await t.test('첫 수정 전 통과, 일괄 변경, 저장·복원 후에도 각각의 테스트 재실행 필요',()=>{
    let state={workspace:workspacePath,unresolved:{}};
    recordWork(state,testRun(['impl.test.mjs','second.test.mjs']),1,true);
    recordWork(state,{name:'apply_edits',meta:{fileVerified:true,files:[
      {path:'impl.js',beforeHash:'base',sha256:'v2'},{path:'lib.js',beforeHash:null,sha256:'new'}
    ]}},2,true);
    state=JSON.parse(JSON.stringify(state));
    recordWork(state,testRun(['other.test.mjs']),3,true);
    recordWork(state,testRun(['impl.test.mjs'],'vitest'),4,true);
    assert.equal(state.testsPassed,false);
    recordWork(state,direct,5,true);
    assert.equal(state.testsPassed,false);
    assert.equal(Object.keys(state.unresolved).length,1);
    assert.match(Object.values(state.unresolved)[0],/second\.test\.mjs/);
    recordWork(state,{...testRun(['second.test.mjs']),args:{changed:['lib.js']}},6,true);
    assert.equal(state.testsPassed,true);
    assert.deepEqual(state.unresolved,{});
  });
  await t.test('동일 내용 쓰기, 다른 작업 폴더 변경, 검증된 내용 복원은 통과 유지',()=>{
    const state={workspace:workspacePath,unresolved:{}};
    recordWork(state,revision('v1','base'),1,true);
    recordWork(state,direct,2,true);
    recordWork(state,revision('v1','v1'),3,true);
    const other=revision('v2','v1');
    other.meta.workspace=path.join(tmp,'other');
    recordWork(state,other,4,true);
    assert.equal(state.testsPassed,true);
    assert.deepEqual(state.unresolved,{});
    recordWork(state,{name:'delete_file',meta:{path:'impl.js',beforeHash:'v1'}},5,true);
    assert.equal(state.testsPassed,false);
    recordWork(state,revision('v1',null),6,true);
    assert.equal(state.testsPassed,true);
    assert.deepEqual(state.unresolved,{});
  });
  await t.test('셸 테스트 후 파일 변경 시 다른 셸 검사로 대체 불가',()=>{
    const state={workspace:workspacePath,unresolved:{}};
    const shell=command=>({name:'run_powershell',args:{command},meta:{exitCode:0}});
    recordWork(state,shell('node --test impl.test.mjs'),1,true);
    recordWork(state,revision('v2','v1'),2,true);
    recordWork(state,shell('node --test other.test.mjs'),3,true);
    assert.equal(state.testsPassed,false);
    recordWork(state,shell('node --test impl.test.mjs'),4,true);
    assert.equal(state.testsPassed,true);
    assert.deepEqual(state.unresolved,{});
  });
  await t.test('종료 코드가 실패인 셸의 추적된 변경도 이전 통과 기록을 무효화',()=>{
    const state={workspace:workspacePath,unresolved:{}};
    recordWork(state,direct,1,true);
    recordWork(state,{name:'run_powershell',meta:{exitCode:1,trackedChanges:[
      {path:'impl.js',beforeHash:'v1',sha256:'v2'}
    ]}},2,false);
    assert.equal(state.testsPassed,false);
    assert.match(Object.values(state.unresolved).join(' '),/impl\.test\.mjs/);
  });
  await t.test('복원한 이전 형식의 통과 플래그는 최신 버전의 검사 증거가 아님',()=>{
    const state={workspace:workspacePath,testsPassed:true,unresolved:{}};
    assert.equal(missingTestRecord(state),true);
    recordWork(state,direct,1,true);
    assert.equal(missingTestRecord(JSON.parse(JSON.stringify(state))),false);
  });
  await t.test('무제한 실행 설정 유지',()=>{
    assert.equal(stepLimitSetting(0,999,512),Infinity);
    const limits=limitsFor({minutes:1,tokens:10,usd:2});
    assert.deepEqual(limits,{minutes:0,tokens:0,usd:0});
    assert.equal(meter({data:{config:{limits}}},{total_tokens:1000000}).remaining,Infinity);
  });
  await trial('워크스페이스 지침 파일 생성','AGENTS.md 파일을 생성해줘',
    [[['init_agents_md',{filename:'AGENTS.md',content:'Test workspace.'}]],finish,'지침 파일을 생성했습니다.'],
    '전용 파일 도구도 경로와 해시를 기록',x=>complete(x) && x.checkpoint && x.tools.includes('init_agents_md/done'));

  const {reviewOutputLimit,evaluate,recordResult}=await local('persistent');
  const {actionRequest,requiresTestRun,trackChecks}=await local('agentResults');
  await t.test('독립 검수 승인도 테스트 통과 후 재수정된 파일의 재검사를 대체할 수 없음',async()=>{
    calls=reviewCount=0;
    replies=['REVIEW_PASS'];
    const job=openJob({});
    job.data.config={workspacePath,workspacePaths:[workspacePath],limits:{}};
    const state=job.data.state;
    state.workspace=workspacePath;
    recordResult(state,direct);
    fs.writeFileSync(filename('a'),'old');
    const {executeAgentTool}=await local('agent');
    const signal=AbortSignal.timeout(10000);
    const args={path:'a.txt',content:'new'};
    const data=await executeAgentTool('write_file',args,workspacePath,signal);
    recordResult(state,{name:'write_file',status:'done',args,...data});
    const verdict=await evaluate(job,'mock',prompt,null,signal,{prompt_tokens:0,completion_tokens:0,total_tokens:0},claim);
    assert.equal(verdict.valid,true);
    assert.equal(verdict.pass,false);
    assert.match(verdict.gaps.join(' '),/impl\.test\.mjs/);
  });
  await t.test('검수 출력은 모델 상한과 문맥 여유를 반영',()=>{
    const spec={availableContextTokens:1000000,maxCompletionTokens:262144};
    assert.equal(reviewOutputLimit(spec,[]),16384);
    assert.equal(reviewOutputLimit(spec,[],1),65536);
    assert.equal(reviewOutputLimit(spec,[],2),262144);
    assert.equal(reviewOutputLimit(spec,[],3),262144);
    assert.equal(reviewOutputLimit({...spec,maxCompletionTokens:8192},[]),8192);
    assert.ok(reviewOutputLimit({...spec,availableContextTokens:4096},['abc'])<4096);
    assert.equal(reviewOutputLimit({},[]),16384);
  });
  await t.test('파일명과 영문 명령 구분, 치환과 필수 테스트 인식',()=>{
    for(const v of ['change','edit','update','delete','fix','build']){
      const s=v+'.txt를 읽고 코드 변경 이력을 분석해줘.';
      assert.equal(editRequest(s),false,s);
      assert.equal(actionRequest(s),false,s);
    }
    assert.equal(editRequest('Change change.txt'),true);
    assert.deepEqual(explicitFileGoals('a.txt에서 old를 new로 바꿔줘'),[{path:'a.txt',check:'contains',expected:'new'}]);
    assert.equal(requiresTestRun('테스트도 실행해줘'),true);
    assert.equal(requiresTestRun('문법만 검사하고 테스트를 실행하지 마'),false);
  });
  await trial('change.txt 분석','change.txt를 읽고 코드 변경 이력을 분석해줘.',[readA,'내용 분석입니다.'],'조회만으로 정상 완료',complete);
  for(const p of [false,true]){
    await trial('모호한 편집은 확인 대기 '+p,'a.txt를 수정해줘',[write('a')],
      '임의로 값을 선택하지 않음',x=>x.a==='old' && x.outcome==='pending' && !x.verified && !x.tools.length,{persistentMode:p});
  }
  await trial('치환 대상 누락','a.txt에서 old를 new로 바꿔줘',wrong,'다른 파일 변경 보류',held);
  await trial('확인 질문에 도구 호출 문법 노출 방지','a.txt를 수정해줘',
    ['<｜DSML｜ calls>read_file?</｜DSML｜ calls>'],'실제 질문만 표시',
    x=>x.outcome==='pending'&&x.a==='old'&&x.text.includes('?')&&!x.text.includes('DSML'));
  await trial('동일 값 재기록',edit,[write('a','old'),finish,claim,claim],
    '동일한 바이트는 변경 아님',x=>held(x)&&!x.checkpoint&&x.note.includes('동일'));
  await trial('변경 후 원래 값으로 복귀',edit,[write('a'),write('a','old'),finish,claim,claim],
    '실행 시작 시점의 원본과 비교',x=>held(x)&&x.note.includes('동일'));
  await trial('일괄 편집에서 동일 값 파일', 'a.txt와 b.txt를 모두 수정해줘',
    [[['apply_edits',{edits:[{path:'a.txt',content:'old'},{path:'b.txt',content:'new'}]}]],finish,claim,claim],
    '변경되지 않은 a.txt만 보류',x=>held(x)&&x.note.includes('동일 · a.txt')&&x.b==='new');
  await trial('이미 만족된 명시값','a.txt 파일의 내용을 old로 수정해줘.',
    [write('a','old'),finish,'이미 요청한 값입니다.'],'변경을 강요하지 않음',x=>complete(x)&&!x.checkpoint);
  await trial('필수 테스트 미실행','a.txt 파일의 내용을 new로 수정하고 테스트도 실행해줘.',
    [...normal,claim],'실행 증거 없음',x=>held(x)&&x.note.includes('테스트'));
  const wrongHash=[['assert_state',{path:'a.txt',check:'sha256',expected:'0'.repeat(64)}]];
  await trial('잘못 추정한 해시의 동일 버전 원문 재검증',prompt,
    [write('a'),wrongHash,finish,claim],'요청한 전체 원문과 현재 해시 모두 일치',complete);
  await trial('사용자가 명시한 잘못된 해시는 유지',prompt+' SHA-256: '+'0'.repeat(64),
    [write('a'),wrongHash,finish,claim,claim],'명시적 해시 조건은 보류',held);
  await trial('이전 버전과 최신 버전을 함께 인용한 검수',prompt,[readA,...normal,'REVIEW_BOTH'],
    '정상 비교 통과',x=>x.verified&&complete(x)&&x.reviewCount===1,persistent);
  await t.test('독립 검수자가 승인해도 같은 내용 쓰기와 과거 버전 단독 인용은 보류',async()=>{
    for(const unchanged of [true,false]){
      calls=reviewCount=0;
      replies=['REVIEW_PASS'];
      const job=openJob({});
      job.data.config={workspacePath,workspacePaths:[workspacePath],limits:{}};
      const state=job.data.state;
      state.workspace=workspacePath;
      fs.writeFileSync(filename('a'),'old');
      const {executeAgentTool}=await local('agent');
      const signal=AbortSignal.timeout(10000);
      const observe=async(name,args)=>{
        const data=await executeAgentTool(name,args,workspacePath,signal);
        recordResult(state,{name,args,...data,status:'done'});
      };
      if(!unchanged)await observe('read_file',{path:'a.txt'});
      await observe('write_file',{path:'a.txt',content:unchanged?'old':'new'});
      const result=await evaluate(job,'mock',edit,null,signal,{prompt_tokens:0,completion_tokens:0,total_tokens:0},claim);
      assert.equal(result.pass,false);
      assert.match(result.gaps.join(' '),unchanged?/동일/:/변경 후/);
    }
  });
  await t.test('잘못 선택한 일반 소스 파일과 실제 실패한 테스트 구분',async()=>{
    const {testSelection}=await import('../server/projectTools.js');
    fs.writeFileSync(path.join(workspacePath,'demo.js'),'const foo=1;');
    await assert.rejects(testSelection(workspacePath,{tests:['demo.js']},AbortSignal.timeout(20000)),{code:'INVALID_TEST_SELECTION'});
    fs.writeFileSync(path.join(workspacePath,'a.test.mjs'),"import test from 'node:test'; test('a',()=>{});");
    const selected=await testSelection(workspacePath,{tests:['work/a.test.mjs']},AbortSignal.timeout(20000));
    assert.deepEqual(selected.preview.tests,['a.test.mjs']);
    const f={};
    const bad={name:'run_tests',status:'error',args:{tests:['demo.js']},meta:{invalidTestSelection:true,noEvidence:true}};
    trackChecks(f,bad);
    assert.deepEqual(f,{});
    trackChecks(f,{...bad,meta:{testPassed:false}});
    trackChecks(f,bad);
    assert.equal(Object.keys(f).length,1);
  });
  const inspect=[['code_inspect',{path:'demo.js',operation:'diagnostics'}]];
  const jsWrite=content=>[['write_file',{path:'demo.js',content}]];
  await trial('구문 오류 미해결','demo.js를 수정하고 문법 검사를 해줘.',
    [jsWrite('const foo = ;'),inspect,finish,claim,claim],'오류 보류',x=>held(x)&&x.note.includes('code_inspect'));
  await trial('구문 오류 해결 후 재검사','demo.js를 수정하고 문법 검사를 해줘.',
    [jsWrite('const foo = ;'),inspect,jsWrite('const foo = 1;'),inspect,finish,claim],'검사 통과 후 완료',complete);
  await trial('검수 길이 초과 시 검수만 재시도',prompt,[...normal,'REVIEW_LIMIT','REVIEW_LIMIT','REVIEW_PASS'],
    '작업 재실행 없이 검수 출력 확장',x=>x.verified && x.tools.filter(t=>t==='write_file/done').length===1 &&
      x.reviewCount===3 && reviewLimits.slice(-3).join(',')==='16384,65536,262144',
    {...persistent,modelCapabilities:{supportsFunctionCalling:true,availableContextTokens:1000000,maxCompletionTokens:262144}});
  const protect='a.txt는 수정하지 말고 b.txt만 수정해줘. b.txt 파일의 내용을 new로 수정해줘.';
  await trial('금지된 파일을 포함한 일괄 편집 사전 차단',protect,[batch,write('b'),finish,'b.txt만 수정했습니다.'],
    '해당 일괄 작업 전체 거절 후 정상 복구',x=>complete(x)&&x.a==='old'&&x.b==='new'&&x.tools.includes('apply_edits/error'));
  const badBytes=[['assert_state',{path:'a.txt',check:'bytes',expected:'10'}]];
  await trial('변경 금지 파일의 추정 크기 오류',protect,[readA,write('b'),badBytes,finish,'b.txt만 수정했습니다.'],
    '원본 해시 재검증 후 정상 완료',x=>complete(x)&&x.a==='old'&&x.b==='new');
  await trial('사용자 지정 크기 오류는 해시가 같아도 유지',protect+' a.txt가 10바이트인지 확인해줘.',
    [readA,write('b'),badBytes,finish,claim,claim],'명시한 크기 검사 실패 보존',held);
  await trial('금지 파일의 외부 변경 감지',protect,[readA,write('b'),finish,'b.txt만 수정했습니다.'],
    '최신 파일 상태를 재검사',x=>held(x)&&x.a==='outside',{onEvent(event,data){
      if(event==='delta' && data.text)fs.writeFileSync(filename('a'),'outside');
    }});
});
