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
let serial=0, calls, replies, reviewCount, lastAudit, choices=[];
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
    const body=JSON.parse(init.body);
    choices.push(body.tool_choice?.function?.name || body.tool_choice || null);
    if (body.messages[0]?.content?.includes('Independent goal evaluation')) lastAudit=JSON.parse(body.messages[1].content);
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
  const finish = [['update_plan', { steps: [{ title: '수정', status: 'done' }, {title:'결과 확인',status:'done'}] }]];
  const checklist=(done=false)=>[['update_plan',{steps:['대상 확인','요청 변경','결과 검증'].map((title,i)=>({
    title,status:done?'done':i?'pending':'in_progress',
  }))}]];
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
      choices=[];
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
        choices, plans:events.filter(([event])=>event==='plan_update').map(([,d])=>d),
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
    [checklist(),write('a'),checklist(true),claim,claim],'누락된 경로 표시',x=>held(x) && x.note.includes('b.txt'));
  await trial('일괄 수정의 파일별 근거','a.txt와 b.txt를 모두 수정해줘',
    [checklist(),batch,checklist(true),claim],'두 경로 확인',x=>complete(x) && x.a==='new' && x.b==='new');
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
  const {reviewStrategy}=await local('persistent');
  const {auditDraft}=await local('persistentReview');
  const {recallEvidence,selectObservations,stepIndex}=await local('persistentEvidence');
  const {pendingJobs}=await local('persistentStore');
  const proof={id:1,tool:'read_file',target:'a.txt',good:true,result:'old'};
  const auditOptions={state:{evidence:[proof]},rows:[proof],data:{goal:'보고서 검증'},context:128000};
  const approval={valid:true,pass:true,ids:[1],coverage:'old',gaps:[]};
  await t.test('긴 답변의 앞뒤 공백과 마지막 줄을 한 요청에 보존',async()=>{
    const draft='  '+'줄바꿈\n'.repeat(3200)+'마지막 결론 🧪  ';
    let requests=0;
    const result=await auditDraft({...auditOptions,draft,request:async(messages,part)=>{
      assert.equal(part,false);
      assert.equal(JSON.parse(messages[1].content).proposedAnswer,draft);
      requests++;
      return approval;
    }});
    assert.equal(requests,1);
    assert.equal(result.pass,true);
  });
  await t.test('분할 검수에서 유니코드와 인용 부호 보존 및 전체 종합 검수',async()=>{
    const draft=('한글🧪"\\').repeat(2200)+'최종값';
    const chunks=[];
    const result=await auditDraft({...auditOptions,context:10000,draft,request:async(messages,part)=>{
      const body=JSON.parse(messages[1].content);
      assert.ok(Buffer.byteLength(JSON.stringify(messages))<=10000-2000-1024);
      if(part) {
        assert.equal(body.proposedAnswer.isWellFormed(),true);
        chunks.push(body.proposedAnswer);
        assert.equal(body.part,chunks.length);
      } else assert.equal(body.excerptReports.length,chunks.length);
      return {...approval};
    }});
    assert.ok(chunks.length>1);
    assert.equal(result.parts,chunks.length);
    assert.equal(chunks.join(''),draft);
    assert.equal(result.pass,true);
  });
  await t.test('마지막 부분의 상충·요약 누락·종합 거절·문맥 부족 시 승인 금지',async()=>{
    for(const reason of ['tail','coverage','summary','context']){
      const draft='a'.repeat(16000)+'WRONG';
      const result=await auditDraft({...auditOptions,draft,context:reason==='context'?1500:10000,
        request:async(messages,part)=>{
          assert.notEqual(reason,'context');
          const tail=JSON.parse(messages[1].content).proposedAnswer?.endsWith('WRONG');
          if(reason==='coverage')return {...approval,coverage:''};
          if((reason==='tail'&&tail)||(reason==='summary'&&!part))return {pass:false,valid:true,gaps:['모순'],ids:[]};
          return {...approval};
        }});
      assert.equal(result.pass,false,reason);
    }
  });
  await t.test('2,048건 체크포인트 복구 및 단계별·ID별·검색어별 조회는 신규 증거가 아님',async()=>{
    const ids={sessionId:'long-checkpoint',assistantId:'test-a',userId:'test-u'};
    const j=openJob(ids);
    j.data.config={model:'mock',workspacePath,workspacePaths:[workspacePath],limits:{}};
    const s=j.data.state;
    s.workspace=workspacePath;
    const {executeAgentTool}=await local('agent');
    const signal=AbortSignal.timeout(10000);
    fs.writeFileSync(filename('a'),'old');
    for(let i=1;i<=2048;i++){
      s.plan={steps:[{id:'s'+Math.floor((i-1)/256),status:'in_progress'}]};
      if(i===2){
        const args={path:'a.txt'};
        recordResult(s,{name:'read_file',args,status:'done',...await executeAgentTool('read_file',args,workspacePath,signal)});
      }else recordResult(s,{name:'list_directory',args:{path:'p'+i},status:'done',output:'data '+i});
      if(i%256===0)j.save(true);
    }
    const saved=pendingJobs().find(d=>d.sessionId===ids.sessionId);
    const restored=openJob({...ids,restored:saved});
    const state=restored.data.state;
    assert.equal(state.evidence.length,2048);
    assert.equal(stepIndex(state).length,8);
    assert.equal(state.assertions[2].expected,s.assertions[2].expected);
    const recall=args=>JSON.parse(recallEvidence(state,args).output);
    const first=recall({limit:3});
    assert.equal(first.nextAfter,3);
    assert.equal(recall({after:first.nextAfter,limit:1}).observations[0].id,4);
    assert.equal(recall({stepId:'s1'}).observations[0].id,257);
    assert.equal(recall({query:'a.txt'}).observations[0].id,2);
    const old=recallEvidence(state,{ids:[2]});
    assert.ok(old.meta.noEvidence);
    assert.equal(JSON.parse(old.output).observations[0].recalledAfter,2048);
    restored.save(true);
    assert.equal(pendingJobs().find(d=>d.sessionId===ids.sessionId).state.evidence[1].recalledAfter,2048);
    assert.equal(old.output.includes(workspacePath),false);
    recordResult(state,{name:'recall_evidence',args:{ids:[2]},status:'done',...old});
    assert.equal(state.sequence,2048);
    const selected=selectObservations(state,state.evidence,8000);
    assert.ok(selected.some(e=>e.id===2));
    assert.ok(selected.some(e=>e.id===2048));
    assert.ok(selected.length<2048);
    assert.equal(new Set(selected.map(e=>e.stepId)).size,8);
    const audit=()=>evaluate(restored,'mock','a.txt 확인',null,signal,{prompt_tokens:0,completion_tokens:0,total_tokens:0},'old');
    replies=Array(3).fill('{"pass":true,"evidence":[2],"gaps":[]}');
    assert.equal((await audit()).pass,true);
    assert.deepEqual(lastAudit.recall_evidence.find(e=>e.id===2),{id:2,recalledAfter:2048});
    assert.equal(lastAudit.observations.find(e=>e.id===2).recalledAfter,2048);
    assert.ok(!JSON.stringify(lastAudit).includes(state.assertions[2].workspace || workspacePath));
    state.reviewedThrough=2048;
    assert.equal((await audit()).pass,false);
    delete state.reviewedThrough;
    fs.writeFileSync(filename('a'),'outside');
    assert.equal((await audit()).pass,false);
    assert.equal(state.evidence[1].stale,true);
    restored.close();
    assert.ok(!pendingJobs().some(d=>d.sessionId===ids.sessionId));
  });
  await t.test('검수 반복 원인에 따라 전략 변경, 미해결 검사 보존, 권한 없는 질문 방지',()=>{
    const s={evidence:[proof]};
    const issue=(kind,id=1)=>({issue:kind,gaps:['a.txt 검증 #'+id+' 미흡']});
    assert.equal(reviewStrategy(s,issue('evidence'),true).action,'verify');
    assert.equal(reviewStrategy(structuredClone(s),issue('evidence',99),true).action,'switch');
    const missing={evidence:[]};
    reviewStrategy(missing,{issue:'evidence',gaps:['No read of proof.txt.']},true);
    assert.equal(reviewStrategy(missing,{issue:'evidence',gaps:['proof.txt 원문 누락']},true).action,'switch');
    assert.equal(reviewStrategy(missing,{issue:'evidence',gaps:['result.txt 원문 누락']},true).action,'verify');
    assert.equal(reviewStrategy(s,issue('draft'),true).action,'rewrite');
    assert.match(reviewStrategy(s,issue('preference'),true).advice,/ask_user/);
    assert.doesNotMatch(reviewStrategy(s,issue('preference'),true).advice,/ask_user/);
    assert.doesNotMatch(reviewStrategy({evidence:[]},issue('preference'),false).advice,/ask_user/);
    s.unresolved={'test:one':'검사 실패'};
    assert.equal(reviewStrategy(s,issue('draft'),true).action,'verify');
    assert.equal(s.unresolved['test:one'],'검사 실패');
  });
  const draftIssue=JSON.stringify({pass:false,evidence:[1],gaps:['잘못된 답변만 정정'],issue:'draft'});
  await trial('답변만 틀렸을 때 쓰기 반복 없이 수정본 독립 재검수',prompt,
    [...normal,draftIssue,'new로 정정했습니다.','REVIEW_PASS'],'파일은 한 번만 변경',
    x=>x.verified && x.calls===6 && x.tools.filter(t=>t==='write_file/done').length===1,persistent);
  const violation=JSON.stringify({pass:false,evidence:[1],gaps:['이미 b.txt 조회'],issue:'historical'});
  await trial('동일한 과거 위반을 독립적으로 재확인하면 도구 반복 없이 검증 보류',
    'a.txt의 내용만 읽고 알려줘. b.txt 열람 금지.',
    [[['read_file',{path:'b.txt'}]],finish,'old',violation,violation],
    '근거가 일치한 제약 위반은 성공 처리하지 않음',
    x=>held(x)&&x.calls===5&&x.tools.filter(t=>t==='read_file/done').length===1&&x.note.includes('제약 위반'),persistent);
  const {actionRequest,requiresTestRun,trackChecks}=await local('agentResults');
  const {applyPlanUpdate}=await local('agent');
  const {createPlanWatch,needsInitialPlan}=await local('agentPlan');
  await t.test('확인한 파일만 이전 존재 검사 실패를 해소',()=>{
    const failures={};
    const observe=(path,check,ok)=>trackChecks(failures,{name:'assert_state',status:ok?'done':'error',
      args:{path,check},meta:{asserted:ok,path}});
    observe('a.txt','exists',false);
    observe('b.txt','exists',false);
    observe('a.txt','sha256',false);
    observe('a.txt','absent',true);
    assert.equal(Object.keys(failures).length,3);
    observe('a.txt','contains',true);
    assert.deepEqual(Object.values(failures).sort(),['assert_state a.txt (sha256)','assert_state b.txt (exists)']);
  });
  await t.test('질문과 단일 조회는 유지하고 복합 작업만 선행 계획 요청',()=>{
    const initial=text=>needsInitialPlan(text,{fileGoals:[],requestedChange:false,needsTests:false});
    for(const q of ['현재 진행 상황 알려줘','change.txt를 읽고 코드 변경 이력을 분석해줘.','How do I create and test a file?','Read foo.txt and summarize it.'])
      assert.equal(initial(q),false,q);
    for(const q of ['파일 목록을 조사하고 결과를 정리해줘','Please inspect the files, then build and verify the report.','다음 순서대로 해줘.\n1. 표 만들기\n2. 파일 비교'])
      assert.equal(initial(q),true,q);
  });
  await t.test('진행 중 새 단계 추가와 완료 후 부분 갱신은 이전 단계 번호·상태를 보존',()=>{
    const base=applyPlanUpdate(null,{steps:[{id:'s',title:'조사',status:'done'},{id:'t',title:'편집'}]}).plan;
    const extra=applyPlanUpdate(base,{append_steps:[{title:'검증'},{title:'검증'}]}).plan;
    assert.deepEqual(extra.steps.slice(0,2),base.steps);
    assert.equal(extra.steps.length,3);
    assert.equal(extra.steps[2].status,'pending');
    const closed=applyPlanUpdate(base,{advance:true}).plan;
    const changed=applyPlanUpdate(closed,{steps:[{id:'t',title:'편집 결과 확인',status:'done'},{id:'s',title:'추가 검사',status:'in_progress'}]}).plan;
    assert.deepEqual(changed.steps.slice(0,2),closed.steps);
    assert.equal(changed.steps.length,3);
    assert.equal(new Set(changed.steps.map(s=>s.id)).size,3);
    assert.ok(applyPlanUpdate(closed,{append_steps:[{title:'조사'}]}).error);
  });
  await t.test('추가 지시에는 기존 계획만 확장하고 임시 계획은 전체 갱신하도록 안내',()=>{
    const watch=createPlanWatch();
    const plan=applyPlanUpdate(null,checklist(true)[0][1]).plan;
    const notify=plan=>watch.request(plan,{revision:true,finished:true,render:()=>''});
    assert.match(notify(plan),/append_steps/);
    assert.doesNotMatch(notify({...plan,provisionalFrom:0}),/append_steps/);
    assert.doesNotMatch(notify(null),/append_steps/);
  });
  await t.test('재시작 이후에도 계획 알림 주기 유지, 거절된 업데이트는 진전으로 세지 않음',()=>{
    const watch=createPlanWatch();
    for(let i=0;i<7;i++)watch.observe({name:'read_file',status:'done'});
    const restored=createPlanWatch(structuredClone(watch.snapshot()));
    restored.observe({name:'update_plan',status:'error',meta:{planRejected:true}});
    restored.observe({name:'read_file',status:'done'});
    const plan=applyPlanUpdate(null,checklist()[0][1]).plan;
    assert.match(restored.request(plan,{render:()=>''}),/append_steps/);
  });
  for(const p of [false,true]){
    const label=p?'Persistent':'일반';
    const multi='a.txt를 읽고 내용을 new로 수정한 뒤 다시 확인해줘.';
    const run={persistentMode:p};
    const final=[claim,...(p?['REVIEW_PASS']:[])];
    const ok=x=>complete(x)&&(!p||x.verified);
    const runAndRead=[checklist(),readA,write('a'),checklist(true),claim,...(p?['REVIEW_BOTH']:[])];
    await trial(label+' 복합 작업에서 계획을 무시한 쓰기와 동시 읽기는 실행하지 않음',multi,[
      [...write('b'),...readA,['read_file',{path:'b.txt'}]],...runAndRead],
      '선행 계획 후에만 실행',x=>ok(x)&&x.choices[0]==='update_plan'&&x.choices[1]==='update_plan'&&x.b==='old'&&
        x.tools.filter(t=>t==='read_file/done').length===1&&x.tools.filter(t=>t==='write_file/done').length===1,run);
    await trial(label+' 복합 작업은 1단계 또는 사전 완료로 우회 불가',multi,
      [[['update_plan',{steps:[{title:'전체 작업'}]}]],checklist(true),...runAndRead],
      '작업 전 한 단계 및 가짜 완료를 거부',x=>ok(x)&&x.tools.filter(t=>t==='update_plan/error').length===2&&x.plans[0]?.steps.length===3,run);
    await trial(label+' 임시 계획에서 파일 저장만으로 완료되지 않고 정식 계획 동기화',
      '요청한 내용으로 진행해줘.',[write('a'),[['update_plan',{advance:true}]],checklist(),readA,checklist(true),...final],
      '단일 완료 금지',x=>ok(x)&&x.plans[0]?.provisionalFrom===0&&x.plans[0]?.steps.length>=2&&
        x.plans[0].steps.some(s=>s.status==='pending')&&x.choices[1]==='update_plan'&&
        x.tools.includes('update_plan/error')&&x.plan?.provisionalFrom==null&&x.plan?.steps.length===3,run);
    await trial(label+' 계획 완료 이후 추가 조회 시 즉시 재개하고 정식 계획으로 확장',prompt,
      [write('a'),finish,readA,[['update_plan',{append_steps:[{title:'추가 확인'}]}]],[['update_plan',{advance:true}]],...final],
      '기존 완료 단계 유지',x=>ok(x)&&x.plans.some(d=>d.provisionalFrom===2&&d.steps[2].status==='in_progress')&&
        x.choices[3]==='update_plan'&&x.plan?.steps.length===3&&x.plan?.steps[0].status==='done'&&
        x.tools.filter(t=>t==='write_file/done').length===1,run);
    await trial(label+' 순수 질문에는 계획 없음','한 줄로 인사해줘.',['안녕하세요.'],'계획 강제 없음',
      x=>complete(x)&&!x.planTouched&&x.choices[0]!=='update_plan',run);
  }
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
  fs.writeFileSync(filename('change'),'history');
  await trial('change.txt 분석','change.txt를 읽고 코드 변경 이력을 분석해줘.',[[['read_file',{path:'change.txt'}]],'내용 분석입니다.'],'조회만으로 정상 완료',complete);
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
    [checklist(),[['apply_edits',{edits:[{path:'a.txt',content:'old'},{path:'b.txt',content:'new'}]}]],checklist(true),claim,claim],
    '변경되지 않은 a.txt만 보류',x=>held(x)&&x.note.includes('동일 · a.txt')&&x.b==='new');
  await trial('이미 만족된 명시값','a.txt 파일의 내용을 old로 수정해줘.',
    [write('a','old'),finish,'이미 요청한 값입니다.'],'변경을 강요하지 않음',x=>complete(x)&&!x.checkpoint);
  await trial('필수 테스트 미실행','a.txt 파일의 내용을 new로 수정하고 테스트도 실행해줘.',
    [checklist(),write('a'),checklist(true),claim,claim],'실행 증거 없음',x=>held(x)&&x.note.includes('테스트'));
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
    [checklist(),jsWrite('const foo = ;'),inspect,checklist(true),claim,claim],'오류 보류',x=>held(x)&&x.note.includes('code_inspect'));
  await trial('구문 오류 해결 후 재검사','demo.js를 수정하고 문법 검사를 해줘.',
    [checklist(),jsWrite('const foo = ;'),inspect,jsWrite('const foo = 1;'),inspect,checklist(true),claim],'검사 통과 후 완료',complete);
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
  await t.test('문장별 부정·복수 대상·명시 범위와 파일 교체를 서로 구분한다',async()=>{
    const {taskScope}=await local('agentResults');
    assert.deepEqual(explicitFileGoals(prompt+' 테스트는 실행하지 마.'),explicitFileGoals(prompt));
    for(const s of ['a.txt와 b.txt를 모두 new로 바꿔줘.', 'a.txt랑 b.txt 둘 다 수정해줘.'])
      assert.deepEqual(explicitFileGoals(s).map(t=>t.path),['a.txt','b.txt']);
    const target='a.txt와 b.txt는 수정하지 마. c.txt만 new로 수정해줘.';
    assert.deepEqual(taskScope([target]).protectedFiles.sort(),['a.txt','b.txt']);
    assert.equal(taskScope([target]).only,true);
    assert.deepEqual(explicitFileGoals(prompt,[{text:'정정: a.txt 대신 b.txt 파일의 내용을 new로 수정해줘.'}]).map(f=>f.path),['b.txt']);
    assert.deepEqual(explicitFileGoals(prompt,[{text:'a.txt 수정은 취소해줘.'}]),[]);
    assert.equal(taskScope(['테스트는 실행하지 마.']).needTests,false);
    for(const s of ['수정하고 npm test로 검증해줘.','pytest를 실행해줘.','node --test 실행해줘.','a.test.mjs를 실행해줘.'])
      assert.equal(requiresTestRun(s),true,s);
  });
  await t.test('다른 작업 폴더나 다른 테스트로 필수 테스트를 충족할 수 없음',()=>{
    const root=path.join(tmp,'alt');
    const state={workspace:workspacePath,requiredTests:['required.test.mjs'],unresolved:{}};
    const run=(workspace,file)=>recordWork(state,{name:'run_tests',status:'done',
      meta:{workspace,tests:[file],runner:'node',testPassed:true}},1,true);
    run(root,'required.test.mjs');
    run(workspacePath,'other.test.mjs');
    assert.equal(missingTestRecord(state),true);
    run(workspacePath,'required.test.mjs');
    assert.equal(missingTestRecord(state),false);
    const f={};
    const result=(workspace,ok)=>trackChecks(f,{name:'assert_state',status:ok?'done':'error',
      args:{path:'a.txt',check:'contains',expected:'a'},meta:{workspace,asserted:ok}});
    result(root,false);result(workspacePath,true);
    assert.equal(Object.keys(f).length,1);
    result(root,true);assert.deepEqual(f,{});
  });
  await t.test('지정된 실행기와 테스트 파일을 같은 실행에서 확인하고 패키지 스크립트를 구별',async()=>{
    const {taskScope}=await local('agentResults');
    const state={workspace:workspacePath,unresolved:{},...taskScope(['npm test로 검증해줘.'])};
    recordWork(state,direct,1,true);
    assert.equal(missingTestRecord(state),true);
    const shell=command=>({name:'run_powershell',args:{command},meta:{exitCode:0}});
    recordWork(state,shell('npm run test:agent'),2,true);
    assert.equal(missingTestRecord(state),true);
    recordWork(state,shell('npm.cmd run test'),3,true);
    assert.equal(missingTestRecord(state),false);
    Object.assign(state,taskScope(['vitest로 impl.test.mjs 테스트를 실행해줘.']));
    recordWork(state,testRun(['other.test.mjs'],'vitest'),4,true);
    assert.equal(missingTestRecord(state),true);
    recordWork(state,testRun(['impl.test.mjs'],'vitest'),5,true);
    assert.equal(missingTestRecord(state),false);
    assert.equal(taskScope(['npm test로 검증해줘.','테스트는 취소해줘.']).requiredRunners.length,0);
  });
  await t.test('모든 내장 도구의 축약 스키마에 필수 속성 유지',async()=>{
    const {compactToolSchema}=await local('agentCatalog');
    const {AGENT_TOOLS}=await local('agent');
    function compare(original,reduced){
      assert.deepEqual(Object.keys(reduced?.properties||{}),Object.keys(original?.properties||{}));
      for(const key of original?.required||[])assert.ok(reduced.properties[key],key);
      for(const [k,v] of Object.entries(original?.properties||{}))compare(v,reduced.properties[k]);
      if(original?.items)compare(original.items,reduced.items);
    }
    for(const tool of AGENT_TOOLS)compare(tool.function.parameters,compactToolSchema(tool).function.parameters);
  });
  await t.test('계획 갱신 중 완료 단계 보존, 임시 계획 축소와 전체 건너뜀 방지',async()=>{
    const {revisePlan}=await local('persistent');
    const {provisionalPlan}=await local('agentPlan');
    const temp=provisionalPlan(null,'write_file',{path:'a.txt'},prompt,true);
    assert.ok(applyPlanUpdate(temp,{steps:[{title:'전체',status:'done'}]}).error);
    const previous=applyPlanUpdate(null,{steps:[{id:'a',title:'조사',status:'done'},{title:'수정'}]}).plan;
    const next=applyPlanUpdate(previous,{steps:[{title:'검증'},{title:'보고'}]}).plan;
    assert.deepEqual(next.steps[0],previous.steps[0]);
    assert.ok(applyPlanUpdate(null,{steps:[{title:'검증',status:'skipped'}]}).error);
    for(const n of [19,20,21,100]){
      const plan={steps:Array.from({length:n},(_,i)=>({id:String(i),title:String(i),status:'done'}))};
      const repaired=revisePlan(plan,['보완','추가 검사'],true);
      assert.equal(repaired.steps.length,n+2);
      assert.equal(repaired.steps[n].status,'in_progress');
    }
  });
  await t.test('질문 보기 변경 시 재질문하고 기존 응답과 새 응답을 원래 순서로 반환',async()=>{
    const {createQuestionFlow}=await local('questions');
    const state={}, params={state,sessionId:'combo',settings:{askUserAuto:false},signal:new AbortController().signal,save(){},notify(){},park:fn=>fn()};
    const f=createQuestionFlow(params);
    const submit=async q=>{
      const p=f.call(q,1);
      const form=questionSnapshot().questions.find(v=>v.sessionId==='combo');
      assert.equal(form.questions.length,1);
      answerQuestion(form.id,{sessionId:'combo',action:'answer',answers:[{indices:[1]}]});
      return p;
    };
    try{
      const changed={...ask,options:['빨강','노랑']};
      await submit(ask);
      assert.equal((await submit(changed)).answers[0].values[0],'노랑');
      const mixed=await submit({questions:[changed,{...ask,question:'두 번째 색상을 고르세요.'}]});
      assert.deepEqual(mixed.answers.map(a=>a.values[0]),['노랑','보라']);
    }finally{f.dispose()}
  });
  for(const isPersistent of [false,true]){
    const mode=isPersistent?'Persistent':'일반';
    const config={persistentMode:isPersistent};
    const answers=isPersistent?['REVIEW_PASS']:[claim];
    await trial(mode+' 원래 문자열 소멸과 파일 삭제를 구분',prompt,
      [write('a'),readA,[['assert_state',{path:'a.txt',check:'contains',expected:'new'}],
        ['assert_state',{path:'a.txt',check:'absent',expected:'old'}]],finish,claim,...(isPersistent?['REVIEW_PASS']:[])],
      '두 내용 확인 성공',x=>complete(x)&&x.tools.filter(v=>v==='assert_state/done').length===2,config);
    await trial(mode+' 다른 문장의 금지가 수정 목표를 지우지 않음',prompt+' 테스트는 실행하지 마.',
      [write('b'),finish,claim,...answers],'누락 보류',held,config);
    await trial(mode+' 단일 변경 범위 외 쓰기 차단','a.txt 파일의 내용만 new로 수정해줘. 다른 파일은 건드리지 마.',
      [checklist(),write('a'),write('b'),checklist(true),claim,...answers],
      'a만 변경',x=>complete(x)&&x.a==='new'&&x.b==='old'&&x.tools.includes('write_file/error'),config);
    await trial(mode+' 일부 파일은 목표 충족 상태, 나머지만 수정',
      'a.txt의 내용을 old로 수정하고 b.txt의 내용을 new로 수정해줘.',
      [checklist(),[['assert_state',{path:'a.txt',check:'contains',expected:'old'}]],write('b'),checklist(true),'b.txt를 변경했습니다.',...(isPersistent?['REVIEW_BOTH']:[])],
      '두 파일 최종값 검증',x=>complete(x)&&x.a==='old'&&x.b==='new',config);
    await trial(mode+' 조회 없는 비교 결과 거절','a.txt와 b.txt를 읽고 비교해줘.',
      ['두 파일이 같습니다.','두 파일이 같습니다.'],'관찰 없는 완료 불가',held,config);
    await trial(mode+' 잘못된 사전 완료를 거절하고 정상 진행',prompt,
      [checklist(),checklist(true),write('a'),checklist(true),claim,...answers],
      '쓰기 전 완료 거절',x=>complete(x)&&x.tools.includes('update_plan/error'),config);
    await trial(mode+' 계속 명령에서 종료된 과거 지시 제외','계속해줘',[write('a'),finish,claim,...answers],
      '최근 미완료 작업만 확인',complete,{...config,messages:[
        {role:'user',content:'b.txt 파일의 내용을 old로 수정해줘.'},{role:'assistant',content:'완료했습니다.'},
        {role:'user',content:prompt},{role:'assistant',content:'진행하겠습니다.'},{role:'user',content:'계속해줘'}]});
  }
  await trial('동일 조건의 최종 재검증만 만료된 증거를 갱신',prompt,
    [write('a','new\n'),[['assert_state',{path:'a.txt',check:'contains',expected:'new'}]],write('a'),finish,claim],
    '다시 검사한 최종 버전과 일치',complete);

  await t.test('문자열 미포함은 실제 파일이 존재할 때만 통과하고 삭제 검사는 별도로 유지',async()=>{
    const {assertState}=await local('agentChecks');
    const dir=fs.mkdtempSync(path.join(tmp,'not-contains-'));
    const file=path.join(dir,'test.txt');
    const check=async (check,expected)=>(await assertState(dir,{path:'test.txt',check,expected})).meta.asserted;
    assert.equal(await check('absent'),true);
    assert.equal(await check('not_contains','old'),false);
    fs.writeFileSync(file,'new old');
    assert.equal(await check('not_contains','old'),false);
    fs.writeFileSync(file,'new');
    assert.equal(await check('not_contains','old'),true);
    assert.equal(await check('absent'),false);
    await assert.rejects(check('not_contains',''));
  });
  await t.test('장기 증거 증분 저장과 중단 직후 복원, 이전 형식 호환',async()=>{
    const {pendingJobs}=await local('persistentStore');
    const {recallEvidence}=await local('persistentEvidence');
    const {recordResult}=await local('persistent');
    const sid='journal_test', ids={sessionId:sid,userId:'u',assistantId:'v'};
    const job=openJob(ids);
    job.data.config={model:'mock',workspacePath};
    const s=job.data.state;
    s.workspace=workspacePath;
    const push=i=>recordResult(s,{name:'read_file',status:'done',id:'tool'+i,
      args:{path:'a.txt'},output:'가나다'.repeat(180),meta:{workspace:workspacePath,path:'a.txt',sha256:'hash'+i}});
    const resume=()=>pendingJobs().find(j=>j.sessionId===sid);
    push(0);job.save();
    assert.equal(resume().state.evidence.length,1);
    for(let i=1;i<300;i++)push(i);
    job.save(true);
    const dir=path.resolve('data/persistent');
    const journal=path.join(dir,fs.readdirSync(dir).find(x=>x.endsWith('.ndjson')));
    const n=fs.statSync(journal).size;
    job.save();
    assert.equal(n,fs.statSync(journal).size);
    fs.appendFileSync(journal,'incomplete-tail');
    const first=resume();
    assert.equal(first.state.evidence.length,300);
    recallEvidence(s,{ids:[1]});
    recordResult(s,{id:'edit',name:'write_file',status:'done',args:{path:'a.txt'},
      meta:{workspace:workspacePath,path:'a.txt',fileChanged:true,fileVerified:true,sha256:'after',beforeHash:'hash0'}});
    job.save(true);
    assert.ok(fs.statSync(journal).size<n+6000);
    const second=resume();
    assert.deepEqual(second.state.evidence,JSON.parse(JSON.stringify(s.evidence)));
    assert.deepEqual(second.state.assertions,JSON.parse(JSON.stringify(s.assertions)));
    assert.equal(second.state.evidence[0].recalledAfter,300);
    assert.equal(second.state.assertions[1].replacedBy,301);
    const recovered=openJob({...ids,restored:second});
    recovered.enqueue({text:'계속해줘'});
    assert.equal(resume().inputs.length,1);
    recovered.close();
    assert.equal(fs.existsSync(journal),false);
    assert.equal(resume(),undefined);
  });
  await t.test('대기열 설정 고정, 저장된 계획 버전이 일치하는 승인만 실행',async()=>{
    const rt=await local('runtime'),cfg=await local('config');
    const version={createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:01.000Z'};
    const ids=['queueN','queueP','approveN','approveP','wrongVersion'];
    await cfg.saveSessions(ids.map(id=>({id,mode:'agent',title:id,workspacePath,messages:[],
      ...(id.startsWith('queue')?{}:{plan:{...version,steps:[{title:'작업',status:'pending'}],readyForApproval:true}})})));
    const log=[];
    rt.configureRuntime({runStream:async o=>{
      log.push([o.sessionId,o.model,o.systemPrompt,o.currentPlan?.readyForApproval]);
      o.sendEvent('delta',{text:'ok'});o.sendEvent('done',{outcome:'completed'});
    }});
    for(const id of ids){
      const queued=id.startsWith('queue');
      for(const i of queued?[1,2,3]:[1]){
        const approvePlan=queued?undefined:id==='wrongVersion'?{...version,updatedAt:'old'}:version;
        rt.enqueueMessage(id,{text:'진행',approvePlan,config:{model:'m'+i,systemPrompt:'p'+i,persistentMode:id.endsWith('P')}});
      }
      for(let n=0;n<300&&rt.isSessionBusy(id);n++)await new Promise(r=>setTimeout(r,15));
      assert.equal(rt.isSessionBusy(id),false);
      const events=log.filter(e=>e[0]===id);
      if(queued)assert.deepEqual(events.map(e=>e.slice(1,3)),[['m1','p1'],['m2','p2'],['m3','p3']]);
      else if(id==='wrongVersion')assert.equal(events.length,0);
      else assert.deepEqual(events.map(e=>e[3]),[false]);
    }
  });
  await trial('금지 파일의 외부 변경 감지',protect,[readA,write('b'),finish,'b.txt만 수정했습니다.'],
    '최신 파일 상태를 재검사',x=>held(x)&&x.a==='outside',{onEvent(event,data){
      if(event==='delta' && data.text)fs.writeFileSync(filename('a'),'outside');
    }});
});
