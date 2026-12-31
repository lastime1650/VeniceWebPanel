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
let serial=0, calls, replies, reviewCount, lastAudit, lastAgentPrompt, choices=[], offered=[];
let steeringProbe;
const reviewLimits=[],preflights=[],preflightLimits=[];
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
    if(steeringProbe){
      const response=steeringProbe(body,init.signal,calls);
      if(response)return response;
    }
    if(body.tools?.length)lastAgentPrompt=body.messages[0]?.content;
    offered.push(body.tools?.map(t=>t.function.name)||[]);
    choices.push(body.tool_choice?.function?.name || body.tool_choice || null);
    if (body.messages[0]?.content?.includes('Independent goal evaluation')) lastAudit=JSON.parse(body.messages[1].content);
    if(body.messages[0]?.content?.includes('Independent investigation review')){
      const review=replies.shift();
      const data=JSON.parse(body.messages[1].content);
      preflights.push(data);
      preflightLimits.push(body.max_completion_tokens);
      assert(data.findings?.cause && Array.isArray(data.sources));
      assert.equal(body.tools,undefined);
      if(!['INV_OK','INV_GAP'].includes(review))throw Error('Unexpected preflight '+JSON.stringify(review));
      const a=review==='INV_OK'?{pass:true,gap:''}:{pass:false,gap:'Inspect the affected caller before editing.'};
      const chunk={choices:[{delta:{content:JSON.stringify(a)},finish_reason:'stop'}]};
      return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
    }
    const reply = replies.shift();
    if (reply == null) throw Error('Mock responses exhausted');
    if (reply === 'CUT') {
      return new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n');
    }
    if(reply==='INV_FINAL'){
      assert.ok(body.messages[0].content.includes('Independent goal evaluation'));
      reviewCount++;
      const evidence=lastAudit.observations.filter(o=>o.good&&['write_file','code_inspect'].includes(o.tool)).map(o=>o.id);
      const chunk={choices:[{delta:{content:JSON.stringify({pass:true,evidence,gaps:[]})},finish_reason:'stop'}]};
      return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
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
  const { limitsFor, meter, planCheckLimit, reviewInvestigation } = await local('persistent');
  const { saveSettings, getPublicSettings, validPlanCheckTokens } = await local('config');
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
  await t.test('작업 중 메시지 전달',async suite=>{
    const { testSteering } = await import('./agent-steering.mjs');
    await testSteering(suite,{local,workspacePath,runChatOrAgentStream,openJob,explicitFileGoals,
      setup(sequence,probe){calls=reviewCount=0;replies=sequence;steeringProbe=probe;}});
    steeringProbe=undefined;
  });
  function trial(label, text, sequence, expected, match, { onEvent, ...options } = {}, undo = '') {
    return t.test(label, async () => {
      calls = reviewCount = 0;
      replies = structuredClone(sequence);
      choices=[];offered=[];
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
        choices, offered, plans:events.filter(([event])=>event==='plan_update').map(([,d])=>d),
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
  await trial('수정 후 재검사',valuePrompt,[write('a'),check,[['read_file',{path:'a.txt'}]],write('a','value'),check,finish,claim],'검사 통과 후 완료',
    x => x.outcome === 'completed' && x.a === 'value' && x.tools.includes('assert_state/done'));
  await trial('검사 후 결과 변경',valuePrompt,[write('a','value'),check,write('a','old'),finish,claim,claim],
    '최종 상태 기준으로 검증 보류',x => x.a === 'old' && x.outcome === 'unverified');
  await trial('Persistent 정상 검수',prompt,[...normal,'REVIEW_PASS'],'검증됨',
    x => x.a === 'new' && x.verified && x.reviewCount === 1,persistent);
  await t.test('플랜 검증 기본값, 저장 범위, 모델 한도, 잘린 검수 거부',async()=>{
    assert.equal(getPublicSettings().planCheckTokens,6144);
    for(const invalid of [-1,1,1499,1500.5,50001,null,'0',false,NaN]){
      assert.equal(validPlanCheckTokens(invalid),false);
      assert.equal(planCheckLimit({},[],invalid),6144);
    }
    assert.equal(planCheckLimit({maxCompletionTokens:4096},[],50000),4096);
    assert.ok(planCheckLimit({availableContextTokens:8192},[{content:'abc'}],50000)<8192);
    try {
      for (const value of [0,1500,6144,50000]){
        assert.ok(validPlanCheckTokens(value));
        await saveSettings({planCheckTokens:value});
        assert.equal(getPublicSettings().planCheckTokens,value);
        let request;
        steeringProbe = body => {
          request=body;
          const chunk={choices:[{delta:{content:'{"pass":true,"gap":""}'},finish_reason:value?'length':'max_tokens'}]};
          return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
        };
        await assert.rejects(reviewInvestigation('mock',{}, {}, {prompt_tokens:0,completion_tokens:0,total_tokens:0}),/output limit/);
        assert.equal(request.max_completion_tokens,value||undefined);
        assert.equal('max_completion_tokens' in request,value>0);
      }
    } finally {
      steeringProbe=undefined;
      await saveSettings({planCheckTokens:6144});
    }
  });
  for (const [review,limit] of [[false,6144],[true,1500],[true,0],[false,50000]]) {
    const job = openJob({});
    job.data.state.recovery = { review, attempt: 1, delayMs: 0, evidence: ['확인 필요'] };
    const requests = [];
    const maxTokens = review ? 512 : undefined;
    steeringProbe = body => { requests.push(body); };
    try {
      await saveSettings({planCheckTokens:limit});
      await trial('Persistent · ' + (review ? '검수 보완' : '진전 정체') + ' 진단 한도 '+limit,
        prompt, [JSON.stringify({cause:'누락',alternative:'대상 확인',check:'파일 내용 확인'}),...normal,'REVIEW_PASS'],
        '무도구 진단 후 기존 응답 한도와 독립 검수 유지', x => {
          const [diagnostic, action] = requests;
          return x.verified && x.a === 'new' && x.reviewCount === 1 &&
            diagnostic.messages.at(-1).content.includes('Persistent recovery — diagnostic only') &&
            !diagnostic.tools && diagnostic.max_completion_tokens === (limit||undefined) && !('max_tokens' in diagnostic) &&
            action.tools?.length && action.max_completion_tokens === maxTokens &&
            reviewLimits.at(-1) === 16384;
        }, {...persistent, persistentJob:job, maxTokens});
    } finally {
      steeringProbe = undefined;
      await saveSettings({planCheckTokens:6144});
    }
  }
  for(const invalid of [[],[997]]) {
    const approvals=[];
    await trial('독립 검수 통과 응답의 잘못된 인용만 재시도 '+JSON.stringify(invalid),prompt,
      [...normal,JSON.stringify({pass:true,evidence:invalid,gaps:[],issue:'none'}),'REVIEW_PASS'],
      '기존 답변을 검수만 다시 하고 계획·작업·조회는 반복하지 않음',
      x=>x.verified && x.a==='new' && x.calls===5 && x.reviewCount===1 &&
        x.tools.join()==='write_file/done,update_plan/done' && x.plan.steps.length===2 &&
        lastAudit.citationCorrection && lastAudit.proposedAnswer===claim &&
        lastAudit.reviewedThrough===0 && approvals.join()==='true',
      {...persistent,onEvent:(e,d)=>{if(e==='persistent_review')approvals.push(d.pass)}});
  }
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
  await t.test('새 오류 보고 이후에는 요청한 각 테스트를 다시 통과해야 함 · 저장 후 복원 포함',async()=>{
    const {invalidateReportedTests,checkEvidence}=await local('agentWorkRecord');
    const requiredTests=['impl.test.mjs','second.test.mjs'];
    let state={workspace:workspacePath,needTests:true,requiredTests};
    recordWork(state,testRun(requiredTests),1,true);
    assert.equal(missingTestRecord(state),false);
    invalidateReportedTests(state);
    state=JSON.parse(JSON.stringify(state));
    checkEvidence(state);
    assert.ok(state.unresolved['required:tests']);
    recordWork(state,direct,2,true);
    recordWork(state,testRun(['other.test.mjs']),3,true);
    assert.equal(missingTestRecord(state),true);
    recordWork(state,testRun(['second.test.mjs']),4,true);
    checkEvidence(state);
    assert.equal(missingTestRecord(state),false);
    assert.equal(state.unresolved['required:tests'],undefined);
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
  const heldPlan={title:'이전 단계',goal:'앞서 처리한 일',steps:Array.from({length:6},(_,i)=>({
    id:String(i+1),title:'이전 작업 '+i,status:i===5?'in_progress':'done',
  }))};
  const freshSteps=Array.from({length:5},(_,i)=>({id:String(i+1),title:'새 작업 '+i,status:i?'pending':'in_progress'}));
  await t.test('검증 보류 후 1~5 ID를 전부 재사용해도 새 단계는 완료 처리되지 않음',()=>{
    const updated=applyPlanUpdate(heldPlan,{steps:freshSteps}).plan;
    assert.equal(updated.steps.filter(s=>s.status==='done').length,5);
    assert.deepEqual(updated.steps.slice(5).map(s=>[s.title,s.status]),freshSteps.map(s=>[s.title,s.status]));
    assert.equal(new Set(updated.steps.map(s=>s.id)).size,10);
    const again=applyPlanUpdate(updated,{steps:freshSteps}).plan;
    assert.deepEqual(again.steps,updated.steps);
    const separate=applyPlanUpdate(heldPlan,{steps:freshSteps},{newTurn:true}).plan;
    assert.deepEqual(separate.steps,freshSteps);
    const same=applyPlanUpdate(heldPlan,{steps:heldPlan.steps},{newTurn:true}).plan;
    assert.deepEqual(same.steps,heldPlan.steps);
  });
  await t.test('계획 삭제와 새 단계가 함께 오면 삭제만 성공하지 않고 새 목록을 그대로 검증',()=>{
    const args={clear:true,steps:freshSteps};
    const revised=applyPlanUpdate(heldPlan,args,{newTurn:true});
    assert.deepEqual(revised.plan.steps,freshSteps);
    assert.equal(args.clear,true);
    assert.equal(applyPlanUpdate(heldPlan,{clear:true}).plan,null);
    assert.ok(applyPlanUpdate(heldPlan,{clear:true,advance:true}).error);
    assert.ok(applyPlanUpdate(heldPlan,{clear:true,investigation:{}}).error);
    assert.ok(applyPlanUpdate(heldPlan,{clear:true,steps:[{title:'  '}]}).error);
  });
  await t.test('다른 요청에서 같은 단계명·번호를 모두 재사용해도 새 작업으로 시작',()=>{
    const again=freshSteps.map((s,i)=>({...s,title:heldPlan.steps[i].title}));
    for(const shared of [1,3,5]){
      const steps=again.map((s,i)=>i<shared?s:freshSteps[i]);
      const next=applyPlanUpdate(heldPlan,{steps},{newTurn:true}).plan;
      assert.deepEqual(next.steps,steps);
      assert.equal(next.summary,'');
    }
  });
  await t.test('완료 번호와 충돌한 열린 단계는 완료 갱신과 반복 전송 뒤에도 유지',()=>{
    const prior=applyPlanUpdate(null,{steps:[
      {id:'1',title:'앞선 준비',status:'done'},{id:'2',title:'앞선 작업',status:'done'},{id:'3',title:'보류'},
    ]}).plan;
    const active=applyPlanUpdate(prior,{steps:freshSteps.slice(0,2)}).plan;
    const finish=freshSteps.slice(0,2).map(s=>({...s,status:'done'}));
    const closed=applyPlanUpdate(active,{steps:finish}).plan;
    assert.deepEqual(closed.steps,active.steps.map(s=>({...s,status:'done'})));
    assert.deepEqual(applyPlanUpdate(closed,{steps:finish}).plan.steps,closed.steps);
  });
  await t.test('새 작업과 추가 작업에서 중복 제목·번호 조합의 순서와 ID를 모든 갱신에 보존',async()=>{
    const {provisionalPlan}=await local('agentPlan');
    const snapshot=(names,at)=>names.map((title,i)=>({
      id:String(i+1),title,status:i<at?'done':i===at?'in_progress':'pending',
    }));
    let count=0;
    for(let n=1;n<=9;n++)for(let m=2;m<=8;m++){
      const old=snapshot(Array.from({length:n},(_,i)=>'part-'+i),n);
      const prior={steps:[...old,{id:'held',title:'보류',status:'in_progress'}]};
      for(const name of [i=>'new-'+i,i=>'part-'+i,i=>i?'step-'+i:'part-0',()=>'part-0',()=>'same',i=>'part-'+(n-i)]){
        const titles=Array.from({length:m},(_,i)=>name(i));
        for(const extra of [true,false]){
          let plan=extra?provisionalPlan({steps:old},'read_file',{path:'demo.js'},'extra',true):prior;
          let stableIds;
          for(let at=0;at<=m;at++){
            const steps=snapshot(titles,at);
            const next=applyPlanUpdate(plan,{steps},{newTurn:!extra&&at===0});
            assert.ifError(next.error);
            plan=next.plan;
            const ids=plan.steps.map(s=>s.id);
            assert.equal(new Set(ids).size,ids.length);
            stableIds??=ids;
            assert.deepEqual(ids,stableIds);
            const expected=extra?[...old,...steps]:steps;
            assert.deepEqual(plan.steps,expected.map((s,i)=>({...s,id:ids[i]})));
            if(extra)assert.deepEqual(plan.steps.slice(0,n),old);
            count++;
          }
        }
      }
    }
    assert.equal(count,4536);
  });
  await t.test('임시 계획에서 생략된 상태는 pending으로 처리하고 번호가 같아도 새 행 보존',async()=>{
    const {provisionalPlan}=await local('agentPlan');
    const old={steps:heldPlan.steps.slice(0,5)};
    const temp=provisionalPlan(old,'read_file',{path:'demo.js'},'next',true);
    const addition=[{id:'1',title:'추가 작업'},{id:'2',title:'추가 검증'}];
    const result=applyPlanUpdate(temp,{steps:addition});
    assert.ifError(result.error);
    assert.deepEqual(result.plan.steps.slice(0,5),old.steps);
    assert.deepEqual(result.plan.steps.slice(-2).map(s=>s.status),['in_progress','pending']);
    assert.equal(new Set(result.plan.steps.map(s=>s.id)).size,7);
  });
  await t.test('FULL 안내가 명시적인 승인 조건, 시스템 권한, 외부 인증을 대신하지 않음',async()=>{
    const {misstatesToolApproval}=await local('agentPlan');
    const draft='사용자 승인이 필요합니다.';
    assert.ok(misstatesToolApproval(draft,'코드 변경 후 확인해줘'));
    assert.ok(misstatesToolApproval('I need your approval to proceed.','Fix the file'));
    for(const task of ['시작 전 반드시 내 승인을 받아','먼저 물어봐','Ask first before editing.'])
      assert.equal(misstatesToolApproval(draft,task),false,task);
    for(const response of ['운영체제 관리자 권한과 사용자 승인이 필요합니다.', '외부 서비스에서 사용자 승인이 필요합니다.',
        '도구 승인이 필요하지 않습니다.', 'No approval is required.', '로그인 인증 후 작업이 가능합니다.'])
      assert.equal(misstatesToolApproval(response,'코드 수정'),false,response);
  });
  await t.test('구체적인 중간 결함 보고와 단순 질문·오류 해소 확인 구분',async()=>{
    const {reportsFailure}=await local('agentPlan');
    for(const line of ['지금도 같은 오류가 반복돼요.','업데이트 계획이 무한히 거절됩니다.','버그가 또 나네.',
        '버그 보고: 변경 직후 저장 버튼이 먹통입니다.','계속 멈춰요','Still broken. The on-screen balance never updates.','Tests failed again.',
        '지금 갑자기 내 대화세션에서 지속적으로 Update Plan이 거절된다고 하는데, 도대체 왜 이러는거지',
        '업데이트 플랜이 계속 거절되는데 왜 그런 거지?', '모바일 버튼이 안 눌립니다', '저장하면 화면이 깨져요',
        '저장은 정상 동작하지만 전송 버튼은 여전히 먹통이에요.', 'It still fails, why?', 'The page still crashes.'])
      assert.equal(reportsFailure(line),true,line);
    for(const line of ['진행 상황 알려줘','오류 없이 정상 동작해.','이제 오류가 안 나요','오류가 있나요?', '오류 메시지를 설명해 주세요.',
        '해결된 버그 목록을 보여줘','오류가 해결됐습니다','The bug is fixed.','No errors now.','Why did the last test fail?',
        '오류 발생하면 알려주세요', '오류가 발생한다면', '여전히 오류가 안 납니다', '왜 테스트가 실패했나요?',
        '또 오류가 날 수도 있어', '오류가 발생하지 않습니다', 'If the page still crashes, let me know.'])
      assert.equal(reportsFailure(line),false,line);
  });
  await t.test('조사 근거가 없을 때 강제 계획 갱신을 해제하고 재시작 이후에도 진단 기회 제공',()=>{
    const watch=createPlanWatch();
    const plan={...heldPlan,provisionalFrom:5};
    const request=w=>w.request(plan,{initial:true,revision:true,render:()=>''});
    assert.ok(request(watch));
    for(let i=0;i<13;i++){
      watch.observe({name:'update_plan',status:'error',meta:{planRejected:true,planIssue:'evidence'},args:{summary:'attempt '+i}});
      assert.equal(request(watch),undefined);
    }
    const restored=createPlanWatch(structuredClone(watch.snapshot()));
    assert.equal(request(restored),undefined);
    assert.ok(restored.takeInspection());
    assert.equal(restored.takeInspection(),false);
    restored.observe({name:'read_file',status:'done'});
    assert.equal(request(restored),undefined);
    restored.observe({name:'update_plan',status:'done',args:{steps:freshSteps}});
    assert.ok(request(restored));
  });
  await t.test('검수에는 계획 거절과 재승인 순서만 전달하고 작업 증거 번호에는 영향 없음',async()=>{
    const {recordResult}=await local('persistent');
    const state={workspace:workspacePath,evidence:[]};
    const args={steps:freshSteps,investigation:{targets:['demo.js'],sources:['demo.js'],cause:'unverified hypothesis',extra:'private proposal'}};
    const bad={name:'update_plan',args,status:'error',meta:{planRejected:true,planIssue:'evidence'},output:'missing read'};
    for(let i=0;i<15;i++)recordResult(state,bad);
    assert.equal(state.evidence.length,0);
    recordResult(state,{name:'list_directory',args:{},status:'done',output:'demo.js'});
    recordResult(state,{name:'update_plan',args,status:'done'});
    assert.equal(state.evidence.length,1);
    assert.equal(state.planValidation.count,16);
    assert.equal(state.planValidation.events.length,12);
    assert.equal(state.planValidation.events[0].afterObservation,0);
    assert.equal(state.planValidation.events[1].sameAsPrior,true);
    assert.equal(state.planValidation.events[0].proposedCause,'unverified hypothesis');
    assert.equal(state.planValidation.events[0].stepCount,5);
    assert.equal(state.planValidation.events.at(-1).afterObservation,1);
    assert.equal(state.planValidation.events.at(-1).accepted,true);
    assert.ok(!JSON.stringify(state.planValidation).includes('private proposal'));
    for(let i=0;i<32;i++)recordResult(state,{name:'update_plan',args:{summary:'progress'},status:'done'});
    assert.equal(state.planValidation.events.length,12);
    assert.equal(state.planValidation.events[0].accepted,false);
    assert.equal(state.planValidation.acceptedChecklist.attempt,16);
    assert.equal(state.planValidation.acceptedChecklist.afterObservation,1);
    assert.deepEqual(state.planValidation.acceptedChecklist.submittedSteps,freshSteps);
  });
  await t.test('첫 steps와 후속 조사, 요약의 순서를 보존하고 생략된 중간 기록과 구형 저장본을 구분',()=>{
    const state={workspace:workspacePath,evidence:[]};
    const send=(args)=>recordResult(state,{name:'update_plan',args,status:'done'});
    const steps=freshSteps.map((s,i)=>({...s,id:'phase-'+(i+11)}));
    send({steps,summary:'not part of a receipt'});
    recordResult(state,{name:'list_directory',args:{},status:'done',output:'demo.js'});
    send({investigation:{targets:['demo.js'],sources:['demo.js']}});
    for(let i=0;i<30;i++)send({summary:'some progress'});
    const {events,fromStart,version,count}=state.planValidation;
    assert.equal(count,32);
    assert.equal(version,2);
    assert.equal(fromStart,true);
    assert.equal(events.length,12);
    assert.equal(events[0].attempt,1);
    assert.equal(events[0].kind,'steps');
    assert.deepEqual(events[0].submittedSteps,steps);
    assert.equal(events[1].kind,'investigation');
    assert.equal(events[1].hasSteps,false);
    assert.equal(events[1].afterObservation,1);
    assert.equal(events.at(-1).attempt,32);
    assert.equal(state.evidence.length,1);
    assert.ok(!JSON.stringify(events).includes('not part of a receipt'));
    state.planValidation={count:2,events:[{attempt:1},{attempt:2}]};
    send({steps});
    assert.equal(state.planValidation.fromStart,false);
    assert.equal(state.planValidation.events.at(-1).attempt,3);
  });
  await t.test('긴 조사 자료와 끝부분의 가설을 실제 제출 수대로 보존하고 오래된 일부 기록과 구분',async()=>{
    const {auditDraft}=await local('persistentReview');
    const snapshot=async (planValidation,context=128000)=>{
      const rows=[{id:1,good:true,tool:'read_file',result:'verified'}];
      let payload;
      await auditDraft({state:{evidence:rows},context,data:{goal:'제출 내역 확인',planValidation},rows,draft:'기록 검토 결과',
        request:async messages=>{
          assert.ok(Buffer.byteLength(JSON.stringify(messages))<=context-Math.min(16384,Math.floor(context/5))-1024);
          payload=JSON.parse(messages[1].content).planValidation;
          return {pass:true,valid:true,ids:[1]};
        }});
      assert.ok(payload);
      return payload;
    };
    for(const n of [1,4,5,9,25,128]){
      const state={evidence:[],sequence:0};
      const send=(args,accepted=true)=>recordResult(state,{name:'update_plan',args,status:accepted?'done':'error',
        output:'validation '.repeat(55),meta:accepted?{}:{planRejected:true,planIssue:'format',planApprovalConflict:true}});
      const steps=Array.from({length:32},(_,i)=>({title:'검사 '+i,id:String(i+1),status:i?'pending':'in_progress'}));
      const sources=Array.from({length:n},(_,i)=>'lib/'+i+'/항목_'+i+'.ts');
      sources[n-1]='a/'.repeat(60)+'긴 경로 🧪.ts';
      const targets=sources.slice(-6);
      const investigation={sources,targets,cause:'관찰 근거 '.repeat(80)+'아직 읽지 않은 부분은 가설입니다.',
        impact:'계산 결과와 호출부에 영향을 줌',verification:'모든 경계값 검증',extra:'never retain arbitrary fields'};
      send({steps});
      for(let i=0;i<7;i++)send({summary:'진행'});
      state.sequence=6;
      send({investigation,ready_for_approval:true},false);
      state.sequence=9;
      send({investigation:{...investigation,cause:'확인된 새 근거'}});
      for(let i=0;i<25;i++)send({summary:'추가 진행'});
      const saved=JSON.stringify(state.planValidation);
      assert.ok(!saved.includes(investigation.extra));
      const restored=JSON.parse(saved);
      assert.equal(restored.events.length,12);
      assert.equal(restored.archived.length,2);
      const history=await snapshot(restored);
      const [rejected,accepted]=history.events.filter(e=>e.investigation);
      assert.deepEqual(history.events[0].submittedSteps,steps);
      assert.deepEqual([rejected.attempt,accepted.attempt],[9,10]);
      assert.deepEqual([rejected.afterObservation,accepted.afterObservation],[6,9]);
      assert.equal(rejected.approvalConflict,true);
      assert.equal(rejected.detailTruncated,true);
      assert.equal(rejected.proposedCause,investigation.cause);
      assert.equal(rejected.proposedImpact,investigation.impact);
      assert.equal(rejected.proposedVerification,investigation.verification);
      assert.equal(accepted.proposedCause,'확인된 새 근거');
      for(const r of [rejected,accepted]){
        assert.deepEqual(r.sources,sources);
        assert.deepEqual(r.targets,targets);
        assert.equal(r.sourceCount,n);
        assert.equal(r.targetCount,targets.length);
        assert.ok(!r.legacyExcerpt);
      }
      assert.equal(JSON.stringify(restored),saved);
      assert.equal(state.sequence,9);
      if(n===128){
        const small=await snapshot(restored,16000);
        for(const e of small.events.filter(e=>e.investigation)){
          assert.equal(e.sourceCount,n);
          if(e.sources)assert.deepEqual(e.sources,sources);
          else assert.ok(e.omittedFields.includes('sources'));
        }
        assert.equal(JSON.stringify(restored),saved);
      }
    }
    const old={version:2,count:1,fromStart:true,events:[{attempt:1,investigation:true,targets:['x'],sources:['a','b','c','d']}]};
    const legacy=(await snapshot(old)).events[0];
    assert.equal(legacy.legacyExcerpt,true);
    assert.equal(legacy.sourceCount,undefined);
    assert.equal(old.events[0].legacyExcerpt,undefined);
  });
  await t.test('검증 게이트 · 실행 전 차단은 보완 후 실제 게이트에서 다시 평가, 실행 실패 잠금은 유지',async()=>{
    const {createProgressGuard}=await local('agentContinuation');
    const guard=createProgressGuard();
    const blocked={name:'run_powershell',args:{command:'check'},status:'error',meta:{investigationRequired:true}};
    const executed={...blocked,args:{command:'other'},meta:{exitCode:1}};
    for(let i=0;i<4;i++)guard.observe([blocked,executed]);
    const resumed=createProgressGuard(guard.snapshot());
    assert.equal(resumed.blocked(blocked.name,blocked.args),false);
    assert.equal(resumed.blocked(executed.name,executed.args),true);
  });

  await t.test('검증 게이트 · 개별 출력은 참고용, 전체 실패는 동일 검사를 실제 통과해야 해소',async()=>{
    const {executeAgentTool}=await local('agent'),{trackChecks}=await local('agentResults');
    const args={command:"Write-Output 'compile=0'; Write-Output 'private-note=99'; Write-Output 'test_exit=1'; Write-Output 'fail 2'; Write-Output 'AssertionError private'; Write-Output '  17 !== 42'; exit 1"};
    const result=await executeAgentTool('run_powershell',args,workspacePath,AbortSignal.timeout(30000));
    assert.deepEqual(result.meta.reportedFailure,{type:'AssertionError',failCount:2,comparison:[17,'!==',42]});
    assert.deepEqual(result.meta.reportedStages,[{stage:'compile',reportedCode:0},{stage:'test',reportedCode:1}]);
    assert.equal(result.meta.exitCode,1);
    const failures={}, record=(a,status,meta)=>trackChecks(failures,{name:'run_powershell',args:a,status,meta},workspacePath);
    record(args,'error',result.meta);
    record({command:'another'},'done',{exitCode:0});
    assert.equal(Object.keys(failures).length,1);
    record(args,'done',{exitCode:0});
    assert.deepEqual(failures,{});
  });

  await t.test('검증 게이트 · 내부 근거 면제와 외부 작업의 실제 승인을 구별',async()=>{
    const {validationApproval}=await local('agentPlan');
    const args={ready_for_approval:true,summary:'검증 예외 승인 요청'};
    assert.equal(validationApproval(args,'합계 계산 개선'),true);
    assert.equal(validationApproval(args,'수정 전 반드시 물어보고 진행'),false);
    assert.equal(validationApproval({...args,investigation:{}},'수정'),false);
    for(const action of ['배포','결제','삭제','로그인','관리자 권한','사용자 선택']){
      assert.equal(validationApproval({...args,summary:'검증 후 '+action+' 승인 요청'},'검사'),false);
    }
  });
  await t.test('검증 게이트 · 동일한 복합 검사를 분리해서 전부 재실행한 경우에만 해소',async()=>{
    const {trackChecks}=await local('agentResults');
    const first='node --check price.js',second='node --test price.test.js',pair=first+'; '+second;
    for(const script of [pair,first+'; Write-Output ok; '+second,first+'; '+first,first+' | '+second,first+'; '+second+' > out.log']){
      let work={unresolved:{}};
      const record=(command,exitCode=0,root=workspacePath,extra={})=>trackChecks(work.unresolved,{
        name:'run_powershell',args:{command},status:exitCode?'error':'done',meta:{exitCode,...extra}
      },root,work);
      record(script,1);
      record(first);
      work=structuredClone(work);
      assert.ok(!JSON.stringify(work).includes('price.js'));
      record(second,0,tmp);
      record(second,0,workspacePath,{noEvidence:true});
      assert.equal(Object.keys(work.unresolved).length,1);
      record(first);
      trackChecks(work.unresolved,{name:'edit_file',args:{path:'price.js'},status:'done',meta:{fileChanged:true}},workspacePath,work);
      record(second);
      assert.equal(Object.keys(work.unresolved).length,1);
      record(first);
      assert.equal(Object.keys(work.unresolved).length,script===pair?0:1,script);
    }
  });

  await t.test('검증 게이트 · JSON과 Python 구문만 검사하고 소스 부작용·출력 파일 없음',async t=>{
    const {inspectCode}=await local('agentChecks');
    const root=fs.mkdtempSync(path.join(tmp,'syntax-'));
    const probe=async(file,text)=>{
      fs.writeFileSync(path.join(root,file),text);
      const result=await inspectCode(root,{path:file,operation:'diagnostics'},AbortSignal.timeout(30000));
      assert.equal(fs.readFileSync(path.join(root,file),'utf8'),text);
      assert.equal(result.meta.sha256.length,64);
      return result.meta.diagnostics;
    };
    assert.equal(await probe('data.json','{"count":2}'),0);
    assert.equal(await probe('data.json','{"count":}'),1);
    if((await (await local('scriptingRuntimes')).getScriptingRuntimes())?.python){
      assert.equal(await probe('calc.py',"raise RuntimeError('never execute this source')"),0);
      assert.equal(await probe('calc.py','def broken(:\n pass'),1);
      assert.deepEqual(fs.readdirSync(root).sort(),['calc.py','data.json']);
    }else t.diagnostic('No local Python 3 interpreter');
    await assert.rejects(()=>inspectCode(root,{path:'../outside.json',operation:'diagnostics'}));
  });

  for(const persistent of [false,true]){
    await t.test('검증 게이트 · '+(persistent?'Persistent':'일반')+' 부분 실패 뒤 재조사와 체크리스트·사용자 승인 분리',async()=>{
      const {createInvestigation}=await local('agentInvestigation');
      const {executeAgentTool}=await local('agent');
      const {recordResult}=await local('persistent');
      const signal=AbortSignal.timeout(30000),root=fs.mkdtempSync(path.join(tmp,'recheck-'));
      const work={requestedChange:true},readCache=new Map(),observedFiles=new Map(),seen=[];
      const goal='요금 계산 수정',planState={goal,plan:null};
      const steps=['파일 조사','원인 확인','수정','검사'].map((title,i)=>({id:String(i+1),title,status:i?'pending':'in_progress'}));
      const report={targets:['price.js'],sources:['price.js','client.js'],cause:'price subtracts a percentage as a fixed amount',impact:'client.js calls price',verification:'check percentage calculation and totals'};
      const inquiry=createInvestigation({work,root,roots:[root],observed:observedFiles,readCache,goal,persistent,signal,
        review:async e=>{seen.push(e);return e.findings.cause.startsWith('unsupported')?'OBSOLETE_ASSERTION: missing result':null}});
      const ctx={planState,inquiry,observedFiles,readCache,permissionMode:'full-auto'};
      const send=async(name,args)=>{
        const res=await executeAgentTool(name,args,root,signal,ctx);
        const good=!res.meta?.planRejected;
        const event={name,args,...res,status:good?'done':'error'};
        inquiry.observe(event,good);
        if(name==='update_plan')recordResult(work,event);
        return res;
      };
      const submit=async args=>{inquiry.begin();return send('update_plan',args)};
      const lookup=file=>send('read_file',{path:file});
      fs.writeFileSync(path.join(root,'price.js'),'export const price = (n,p)=>n-p;');
      fs.writeFileSync(path.join(root,'client.js'),"import {price} from './price.js';");
      await submit({steps});
      inquiry.begin();await lookup('price.js');await lookup('client.js');
      assert.ok(!(await submit({investigation:report})).meta?.planRejected);
      const before=structuredClone(planState.plan.steps);
      inquiry.begin();
      inquiry.observe({name:'run_powershell',args:{command:'never send raw command'},status:'error',output:'private output',
        meta:{exitCode:1,fileChanged:false,trackedChanges:[],reportedStages:[{stage:'compile',reportedCode:0}]}},false);
      assert.match(inquiry.refreshHint(),/supporting/);
      assert.ok(await inquiry.before('write_file',{},['price.js'],planState.plan));
      for(let i=0;i<8;i++)inquiry.observe({name:'run_powershell',status:'error',meta:{investigationRequired:true}},false);
      const bad={...report,cause:'unsupported claim of complete success'};
      const missing=await submit({investigation:bad});
      assert.match(missing.output,/Missing prior successful read_file for price\.js\./);
      assert.equal(missing.meta.checklistRetained,true);
      inquiry.begin();await lookup('price.js');
      assert.match((await submit({investigation:bad})).output,/OBSOLETE_ASSERTION/);
      assert.deepEqual(planState.plan.steps,before);
      const last=seen.at(-1);
      assert.equal(last.checks.filter(c=>c.outcome==='not_executed').length,3);
      const failed=last.checks.find(c=>c.outcome==='failed');
      assert.equal(failed.exitCode,1);
      assert.equal(failed.reportedStages[0].reportedCode,0);
      assert.doesNotMatch(JSON.stringify(last),/private output|never send raw command/);
      const count=seen.length;
      assert.match((await submit({investigation:bad})).output,/OBSOLETE_ASSERTION/);
      assert.equal(seen.length,count);
      const denied=await submit({ready_for_approval:true,summary:'근거 부족으로 검증 예외 승인 요청'});
      assert.ok(denied.meta.planApprovalConflict);
      inquiry.begin();
      inquiry.observe({name:'run_powershell',status:'error',meta:{notExecuted:true,noEvidence:true}},false);
      assert.match(inquiry.refreshHint(),/supporting/);
      assert.ok(!planState.plan.readyForApproval);
      assert.ok(!(await submit({summary:'현재 결과 재조사 중'})).meta?.planRejected);
      assert.ok(await inquiry.before('write_file',{},['price.js'],planState.plan));
      const revised={...report,cause:'Current price returns n-p. Combined check failed. No separate success claimed.'};
      const fixed=await submit({investigation:revised});
      assert.equal(fixed.meta.recheckedSources,1);
      assert.doesNotMatch(JSON.stringify(seen.at(-1)),/OBSOLETE_ASSERTION/);
      assert.equal(seen.at(-1).checks.at(-1).outcome,'not_executed');
      assert.equal(seen.at(-1).checks.find(c=>c.outcome==='failed').exitCode,1);
      assert.equal(seen.at(-1).planValidation.attempts[0].accepted,true);
      assert.equal(await inquiry.before('write_file',{},['price.js'],planState.plan),undefined);
      assert.ok(await inquiry.before('run_powershell',{command:'unknown'},['extra.txt'],planState.plan));
      inquiry.begin();
      await send('write_file',{path:'price.js',content:'export const price = (n,p)=>n*(1-p/100);'});
      inquiry.begin();await lookup('price.js');
      assert.equal(inquiry.view().phase,'verify');
      inquiry.begin();
      inquiry.observe({name:'run_powershell',args:{command:'node --check price.js; node --test price.test.js'},
        status:'done',meta:{exitCode:0,fileChanged:false,trackedChanges:[]}},true);
      inquiry.begin();
      inquiry.observe({name:'run_tests',status:'done',meta:{testPassed:true,exitCode:0}},true);
      assert.equal(inquiry.view().phase,'verify');
      assert.equal(await inquiry.verifiedClosure({...report,targets:['client.js']}),undefined);
      const priorPlan=structuredClone(planState.plan);
      const beforeReviews=seen.length;
      const closure={steps:steps.map(s=>({...s,status:'done'})),investigation:{...report,cause:'new text cannot replace approved cause'}};
      const closed=await submit(closure);
      assert.match(closed.output,/Kept the original investigation/);
      assert.equal(inquiry.view().cause,revised.cause);
      assert.equal(seen.length,beforeReviews);
      planState.plan=priorPlan;
      fs.writeFileSync(path.join(root,'client.js'),'outside change');
      assert.match(await inquiry.before('write_file',{},['price.js'],planState.plan),/changed/i);
      assert.equal(fs.readFileSync(path.join(root,'client.js'),'utf8'),'outside change');
      planState.goal='검증 후 사용자가 승인할 때까지 대기해';
      assert.ok(!(await submit({ready_for_approval:true,summary:'검증 후 승인 요청'})).meta?.planRejected);
      assert.equal(planState.plan.readyForApproval,true);
    });
  }

  await t.test('반복 거절은 정확한 인자만 차단하고 실제 조회 후 재시도 허용',async()=>{
    const {createProgressGuard}=await local('agentContinuation');
    const guard=createProgressGuard();
    const rejected={name:'update_plan',status:'error',args:{summary:'자료 확인'},meta:{planRejected:true},output:'update_plan rejected: missing data'};
    for(let i=0;i<4;i++)guard.observe([rejected]);
    assert.ok(guard.blocked(rejected.name,rejected.args));
    assert.equal(guard.blocked('update_plan',{steps:freshSteps}),false);
    const restored=createProgressGuard(guard.snapshot());
    assert.ok(restored.blocked(rejected.name,rejected.args));
    restored.observe([{name:'read_file',args:{path:'demo.js'},status:'done',output:'now read'}]);
    assert.equal(restored.blocked(rejected.name,rejected.args),false);
    for(let i=0;i<6;i++)restored.observe([{name:'update_plan',status:'done',args:{advance:true},output:'successful'}]);
    assert.equal(restored.blocked('update_plan',{advance:true}),false);
  });
  await t.test('시각과 길이가 같은 외부 변경도 최신 파일을 표시하고 실제 중복만 억제',async()=>{
    const {executeAgentTool}=await local('agent');
    const cache={readCache:new Map(),observedFiles:new Map()};
    const file=filename('cache');
    const lookup=()=>executeAgentTool('read_file',{path:'cache.txt'},workspacePath,AbortSignal.timeout(5000),cache);
    for(const value of ['old','new','old']){
      fs.writeFileSync(file,value);
      fs.utimesSync(file,1700000000,1700000000);
      const current=await lookup();
      assert.equal(current.meta.duplicateRead,undefined);
      assert.ok(current.output.endsWith(value));
      assert.equal((await lookup()).meta.duplicateRead,true);
    }
    assert.equal(cache.readCache.size,1);
  });
  await t.test('런타임에 실제 로드한 공통 작업 계획 모듈 버전 표시',async()=>{
    const {livePlanVersion}=await local('agentPlan');
    const {getRuntimeState}=await local('runtime');
    assert.ok(livePlanVersion>=2);
    assert.equal(getRuntimeState().livePlanVersion,livePlanVersion);
  });
  await t.test('PowerShell 검수 기록에서 조회 결과와 실제 오류가 남음',{skip:process.platform!=='win32'},async()=>{
    const {runPowerShellCommand}=await local('workspace');
    const {recordResult}=await local('persistent');
    const root=fs.mkdtempSync(path.join(tmp,'powershell-'));
    fs.writeFileSync(path.join(root,'answer.txt'),'12345');
    const command='Get-ChildItem -File | Select-Object Name,Length | Format-Table -AutoSize';
    const diagnostic=await runPowerShellCommand(command,root,{suppressProgress:true});
    assert.equal(diagnostic.exitCode,0);
    assert.doesNotMatch(diagnostic.stderr,/S="progress"/);
    const state={workspace:root,evidence:[]};
    recordResult(state,{name:'run_powershell',args:{command},status:'done',meta:{workspace:root,exitCode:0},output:diagnostic.stdout+'\n'+diagnostic.stderr});
    assert.match(state.evidence[0].result,/answer\.txt\s+5/);
    const failed=await runPowerShellCommand("Write-Error 'diagnostic-test'; exit 2",root,{suppressProgress:true});
    assert.equal(failed.exitCode,2);
    assert.match(failed.stderr,/diagnostic-test/);
  });
  await t.test('읽기 전용 PowerShell 조회 파이프라인 구분 및 부작용 명령 차단',async()=>{
    const {createInvestigation,changePaths}=await local('agentInvestigation');
    const inquiry=createInvestigation({work:{},root:workspacePath,roots:[workspacePath],goal:'프로젝트 조사',
      observed:new Map(),readCache:new Set(),signal:AbortSignal.timeout(5000)});
    const check=command=>inquiry.before('run_powershell',{command},changePaths('run_powershell',{command}),null);
    for(const command of [
      "Get-Process | Where-Object { $_.ProcessName -match 'node' } | Select-Object Id,ProcessName,StartTime | Format-Table -AutoSize",
      'Get-ChildItem -File | Sort-Object Length -Descending | Select-Object -First 4 Name,Length',
      "Get-Content -Raw 'settings.json' | ConvertFrom-Json | Select-Object version",
      'Get-Content -LiteralPath "test.txt" | Select-String -Pattern "demo"',
      'git status --short | Out-String',
      "$ProgressPreference='SilentlyContinue'; Get-ChildItem -File |\n Select-Object Name,Length",
    ])assert.equal(await check(command),undefined,command);
    for(const command of [
      "Get-ChildItem | ForEach-Object { Set-Content a.txt foo }","Get-Process | Where-Object { $_.Kill() }",
      "Get-ChildItem | Select-Object Name; Set-Content a.txt 1","Get-ChildItem | Out-File a.txt",
      "Get-ChildItem | Where-Object { $_.Name -eq $(Get-Date) }","Get-Content a.txt > b.txt",
      'Get-ChildItem | Select-Object -Property @{n="v";e={1}}','Get-Content a.txt | Invoke-Expression',
      'Get-Process | Select-Object -PipelineVariable foo','Get-ChildItem | Select-Object Name\nSet-Content a.txt bad',
      'Get-ChildItem | Select-Object Name &','py -c "print(42)"',
    ])assert.ok(await check(command),command);
    inquiry.block({lookup:true});
    inquiry.observe({name:'read_file',status:'done',meta:{path:'a.txt',sha256:'observed'}},true);
    assert.equal(inquiry.blocked,false);
    inquiry.block();
    inquiry.block({lookup:true});
    inquiry.observe({name:'read_file',status:'done',meta:{path:'a.txt',sha256:'observed'}},true);
    assert.equal(inquiry.blocked,true);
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
  const readDemo=[['read_file',{path:'demo.js'}]];
  const refs=[['grep_search',{pattern:'foo'}]];
  const diagnosis=(cause='demo.js의 foo 선언에서 초기값이 틀림')=>[['update_plan',{
    summary:'변경 범위와 호출 경로 확인',investigation:{
      targets:['demo.js'],sources:['demo.js'],cause,impact:'foo를 참조하는 호출에 영향',verification:'구문 진단과 변경값 확인',
    },
  }]];
  const trace=[[...readDemo,...refs],diagnosis()];
  for(const p of [false,true]){
    const label=p?'Persistent':'일반';
    fs.writeFileSync(path.join(workspacePath,'demo.js'),'const foo=1;');
    const newTask='demo.js에서 foo 값을 6으로 수정하고 구문을 검사해줘.';
    const program=[[...readDemo,...refs],diagnosis(),...(p?['INV_OK']:[]),
      jsWrite('const foo = 6;'),inspect,checklist(true),'foo를 6으로 수정하고 확인했습니다.',...(p?['INV_FINAL']:[])];
    const done=x=>complete(x)&&(!p||x.verified)&&x.plan.investigation?.phase==='verify'&&
      x.tools.filter(z=>z==='write_file/done').length===1;
    const startTitles=checklist()[0][1].steps.map(x=>x.title);
    const intro=Array.from({length:43},(_,i)=>'// paragraph '+(i+70)).join('\n');
    fs.writeFileSync(path.join(workspacePath,'demo.js'),intro+'\nconst foo = 1;\n');
    const checkLine=n=>[['assert_state',{path:'demo.js',check:'contains',expected:'// paragraph '+n+'\nconst foo = 6;'}]];
    const changed=jsWrite(intro+'\nconst foo = 6;\n');
    let normalized=false,verifiedLines;
    await trial(label+' · 문자열 계획과 주변 행 단언 정정 후 실제 코드와 조사 상태 검증',newTask+' 설명은 유지해.',
      [[['update_plan',{steps:startTitles}]],[...readDemo,...refs],diagnosis(),...(p?['INV_OK']:[]),
        changed,checkLine(113),readDemo,checkLine(112),inspect,checklist(true),
        'foo를 6으로 수정했습니다. 설명은 보존됐고 구문 진단을 통과했습니다.',...(p?['INV_FINAL']:[])],
      '모든 단계 유지, 원래 검사 실패는 남기고 같은 변경 영역의 독립 검증으로 완료',
      x=>done(x)&&normalized&&verifiedLines?.prefix===43&&x.tools.includes('assert_state/error')&&x.tools.includes('assert_state/done'),
      {persistentMode:p,onEvent(event,d){
        if(event!=='tool_result')return;
        if(d.meta?.planNormalized)normalized=true;
        if(d.meta?.lineProof)verifiedLines=d.meta.lineProof;
      }});
    fs.writeFileSync(path.join(workspacePath,'demo.js'),'const foo=1;');
    await trial(label+' · 이전 보류 계획 ID를 재사용하는 별도 요청',newTask,
      [[['update_plan',{title:'새 프로젝트 작업',steps:freshSteps}]],...program],
      '이전 완료 상태와 분리',x=>done(x)&&x.choices[0]==='update_plan'&&x.plans[0].steps.length===5&&x.plans[0].steps[0].status==='in_progress'&&
        x.plans[0].steps.every(s=>s.title.startsWith('새 작업')),{persistentMode:p,currentPlan:heldPlan});
    if(p){
      assert.ok(lastAudit.initialChecklist?.includes(freshSteps[0].title)&&!lastAudit.initialChecklist.includes(heldPlan.steps[0].title));
      assert.equal(lastAudit.planValidation.fromStart,true);
      assert.deepEqual(lastAudit.planValidation.events[0].submittedSteps,freshSteps);
      const receipt=preflights.at(-1).planValidation;
      assert.deepEqual(receipt.first.submittedSteps,freshSteps);
      assert.equal(receipt.first.accepted,true);
      assert.equal(receipt.first.afterObservation,0);
      assert.equal(receipt.first.attempt,1);
      assert.equal(receipt.fromStart,true);
      assert.ok(!('events' in receipt));
    }
    fs.writeFileSync(path.join(workspacePath,'demo.js'),'const foo=1;');
    await trial(label+' · 새 복합 작업이 보류 계획을 첫 계획으로 쓰거나 계획 전 도구를 실행하지 않음',newTask,
      [readDemo,[['update_plan',{title:'새 작업',steps:freshSteps}]],...program],
      '조사 거절과 달리 기존 계획만으로 새 작업 시작 금지',
      x=>done(x)&&x.choices[0]==='update_plan'&&x.tools[0]==='read_file/error'&&
        x.tools[1]==='update_plan/done'&&x.tools[2]==='read_file/done',
      {persistentMode:p,currentPlan:heldPlan,permissionMode:'full-auto'});
    fs.writeFileSync(path.join(workspacePath,'demo.js'),'const foo=1;');
    await trial(label+' · 보류된 계획을 지우면서 새 단계도 제출하면 한 번에 등록',newTask,
      [[['update_plan',{clear:true,title:'새 작업',steps:freshSteps}]],...program],
      '삭제만 성공하거나 기존 미완료 행을 잘못 붙이지 않음',
      x=>done(x)&&x.choices[0]==='update_plan'&&x.tools[0]==='update_plan/done'&&
        x.plans[0].steps?.length===5&&x.plans[0].steps[0].title===freshSteps[0].title&&
        !x.tools.includes('update_plan/error'),
      {persistentMode:p,currentPlan:heldPlan,permissionMode:'full-auto'});
    fs.writeFileSync(path.join(workspacePath,'demo.js'),'const foo=1;');
    const oldShared={...heldPlan,steps:heldPlan.steps.map((s,i)=>({...s,title:freshSteps[i]?.title||s.title}))};
    await trial(label+' · 기존 제목까지 일치하는 다른 작업의 진행 단계 보존',newTask,
      [[['update_plan',{title:'새 프로젝트 작업',steps:freshSteps}]],...program],
      '이전 제목이 같아도 새 작업의 단계는 미완료',x=>done(x)&&x.plans[0].steps.length===5&&x.plans[0].steps[0].status==='in_progress'&&
        !x.tools.includes('update_plan/error'),{persistentMode:p,currentPlan:oldShared});
    fs.writeFileSync(path.join(workspacePath,'demo.js'),'const foo=1;');
    const turn=openJob({});
    const interim=[],priorReviews=preflights.length;
    const second=[['update_plan',{...diagnosis('새 보고 후 현재 foo 선언과 사용처 재확인')[0][1],steps:checklist()[0][1].steps}]];
    await trial(label+' · 명령어 없는 중간 오류 보고가 기존 수정 근거를 무효화',newTask,
      [checklist(),[...readDemo,...refs],diagnosis(),...(p?['INV_OK']:[]),jsWrite('const foo = 99;'),
       [...readDemo,...refs],second,'INV_OK',jsWrite('const foo = 6;'),inspect,checklist(true),'foo 확인 완료',...(p?['INV_FINAL']:[])],
      '기존 진단에 따른 변경을 막고 재확인 후 수정',
      x=>done(x)&&x.plans.some(a=>a.investigation?.phase==='recheck')&&interim.join('|')==='const foo=1;|const foo = 6;',
      {persistentMode:p,turnInput:turn,onEvent(event,d){
        if(event==='plan_update'&&d.investigation?.phase==='ready'&&!turn.data.inputs.length)
          turn.enqueue({text:'같은 오류가 계속 발생해요.'});
        if(event==='tool_result'&&d.name==='write_file')interim.push(fs.readFileSync(path.join(workspacePath,'demo.js'),'utf8'));
      }});
    fs.writeFileSync(path.join(workspacePath,'demo.js'),'const foo=1;');
    assert.ok(preflights.length>priorReviews);
    assert.ok(preflightLimits.slice(priorReviews).every(limit=>limit===6144));
    for(const {planValidation:v} of preflights.slice(priorReviews)){
      assert.equal(v.first.attempt,1);
      assert.equal(v.first.accepted,true);
      assert.equal(v.first.afterObservation,0);
      assert.deepEqual(v.first.submittedSteps,checklist()[0][1].steps.map(s=>({id:null,...s})));
      assert.ok(!v.acceptedChecklist);
    }
    const late=openJob({});
    const lateStatuses=[];
    await trial(label+' · 검증 직후 오류 보고가 오면 무관한 파일 조회나 이전 근거로 완료하지 않음',newTask,
      [checklist(),...program.slice(0,p?5:4),checklist(true),readA,checklist(true),inspect,checklist(true),
       'foo 값을 재검증했습니다.',...(p?['INV_FINAL']:[])],
      '두 차례 종료 보류 후 최신 구문 검사로 완료',
      x=>done(x)&&!x.plan.investigation.failure&&lateStatuses.join('|')==='error|error|done',
      {persistentMode:p,turnInput:late,onEvent(event,d){
        if(event==='tool_result'&&d.name==='code_inspect'&&!late.data.inputs.length)
          late.enqueue({text:'여전히 같은 오류가 발생해요.'});
        if(event==='tool_result'&&d.name==='update_plan'&&late.data.inputs.length)lateStatuses.push(d.status);
      }});
    fs.writeFileSync(path.join(workspacePath,'demo.js'),'const foo=1;');
    const stale=openJob({});
    let observations=0,freshObserved=false;
    await trial(label+' · 장기 대화에서 누적된 동일 조회 차단은 새 보고의 재조사를 방해하지 않음',newTask,
      [checklist(),[...readDemo,...refs],readDemo,readDemo,readDemo,readDemo,
       [...readDemo,...refs],second,'INV_OK',jsWrite('const foo = 6;'),[...inspect,...checklist(true)],
       'foo 확인 완료',...(p?['INV_FINAL']:[])],
      '중간 제보 뒤 기존 경로를 새로 읽고 원인 재검증',
      x=>done(x)&&freshObserved&&observations===6,
      {persistentMode:p,turnInput:stale,onEvent(event,d){
        if(event!=='tool_result'||d.name!=='read_file')return;
        if(++observations===5)stale.enqueue({text:'여전히 같은 오류가 발생해요. 왜 이럴까요?'});
        if(observations===6)freshObserved=d.status==='done'&&!!d.meta?.sha256&&!d.meta.duplicateRead;
      }});
    fs.writeFileSync(path.join(workspacePath,'demo.js'),'const foo=1;');
    fs.writeFileSync(path.join(workspacePath,'helper.js'),'// related to demo.js\nconst foo=2;');
    fs.writeFileSync(path.join(workspacePath,'caller.js'),'// demo.js and helper.js use foo\n');
    const linked=(fresh=false)=>{
      const targets=['demo.js','helper.js'];
      const sources=fresh?[...targets,'caller.js']:targets;
      const report=diagnosis(fresh?'사용처와 선언부 대조 완료':'초기 선언 확인')[0][1];
      return [['update_plan',{...report,investigation:{...report.investigation,targets,sources}}]];
    };
    const seenReads=[],denials=[],planTimes=[];
    let approvals=0;
    await trial(label+' · FULL 사전 검수 보완 시 이전 두 파일을 다시 읽지 않고 빠진 사용처만 확인 후 실행',newTask,
      [checklist(),[...readDemo,['read_file',{path:'helper.js'}],...refs],linked(),'INV_GAP',
       [['read_file',{path:'caller.js'}]],linked(true),'INV_OK',
       jsWrite('const foo = 6;'),inspect,checklist(true),'변경 및 검증 완료',...(p?['INV_FINAL']:[])],
      '권한 요청 없음, 조회 3건, 수정 1회, 검증 완료',
      x=>done(x)&&approvals===0&&seenReads.sort().join(',')==='caller.js,demo.js,helper.js'&&
        denials.length===1&&/Reuse 2 prior/.test(denials[0])&&/Full Auto is active for this turn/.test(lastAgentPrompt)&&
        planTimes.some(m=>m.planElapsedMs>=0&&m.planReviewMs==null)&&
        planTimes.filter(m=>m.planReviewMs>=0&&m.planElapsedMs>=m.planReviewMs).length===2,
      {persistentMode:p,permissionMode:'full-auto',onEvent(event,d){
        if(event==='approval_required')approvals++;
        if(event==='tool_result'&&d.name==='read_file')seenReads.push(d.meta.path);
        if(event==='tool_result'&&d.name==='update_plan')planTimes.push(d.meta);
        if(event==='tool_result'&&d.name==='update_plan'&&d.status==='error')denials.push(d.output);
      }});
    fs.writeFileSync(path.join(workspacePath,'demo.js'),'const foo=1;');
    await trial(label+' · FULL 근거 부족을 사용자 승인으로 오인한 초안은 실제 조사로 바로잡음',newTask,
      [checklist(),diagnosis(),'사용자 승인이 필요합니다. 도구 실행을 승인해 주세요.',...program],
      '허위 권한 요청을 내보내지 않고 근거 보완 후 수정과 검증',
      x=>done(x)&&!x.text.includes('사용자 승인이 필요')&&!x.text.includes('실행을 승인해')&&
        x.tools.slice(0,4).join(',')==='update_plan/done,update_plan/error,read_file/done,grep_search/done',
      {persistentMode:p,permissionMode:'full-auto'});
    for(const initial of [true,false]){
      fs.writeFileSync(path.join(workspacePath,'demo.js'),'const foo=1;');
      const first=i=>[['update_plan',{...diagnosis('근거 부족 '+i)[0][1],steps:freshSteps}]];
      await trial(label+' · '+(initial?'최초':'임시')+' 계획 거절 연속 2회 뒤 자료 조회와 새 계획 허용',newTask,
        [first(1),first(2),[...readDemo,...refs],[['update_plan',{...diagnosis()[0][1],steps:checklist()[0][1].steps}]],...program.slice(2)],
        '자동 도구 복원, 같은 오류 반복 시 조회만 제공, 새 근거로 복구 후 한 번만 작성',
        x=>done(x)&&x.choices[0]==='update_plan'&&x.choices[1]==='auto'&&x.choices[2]==='auto'&&
          x.offered[2].includes('read_file')&&!x.offered[2].includes('update_plan')&&!x.offered[2].includes('write_file')&&
          x.offered[3].includes('update_plan')&&x.tools.slice(0,4).join()==='update_plan/error,update_plan/error,read_file/done,grep_search/done',
        {persistentMode:p,...(initial?{}:{currentPlan:{...heldPlan,provisionalFrom:5}})});
      if(p){
        assert.deepEqual(lastAudit.planValidation.events.slice(0,3).map(r=>r.accepted),[false,false,true]);
        const receipt=preflights.at(-1).planValidation;
        assert.equal(receipt.first.accepted,false);
        assert.deepEqual(receipt.first.submittedSteps,freshSteps);
        assert.ok(!receipt.acceptedChecklist); // pending submission is not an approval
        assert.deepEqual(receipt.attempts.map(x=>x.accepted),[false,false]);
      }
      fs.writeFileSync(path.join(workspacePath,'demo.js'),'const foo=1;');
      await trial(label+' · 검증 게이트 · '+(initial?'최초':'임시')+' 복구 중 미실행 계획 호출 이후 허용된 조회 유지',newTask,
        [first(1),first(2),[...readDemo,...first(99),...refs],[['update_plan',{...diagnosis()[0][1],steps:checklist()[0][1].steps}]],...program.slice(2)],
        '계획과 변경 도구는 계속 숨기고, 금지된 호출은 실행하지 않으며 나머지 읽기는 허용',
        x=>done(x)&&!x.offered[2].includes('update_plan')&&!x.offered[2].includes('write_file')&&
          x.tools.slice(0,5).join()==='update_plan/error,update_plan/error,read_file/done,update_plan/error,grep_search/done',
        {persistentMode:p,...(initial?{}:{currentPlan:{...heldPlan,provisionalFrom:5}})});
    }
  }
  for(const p of [false,true]){
    const label=p?'Persistent':'일반';
    const verify=p?['INV_FINAL']:[];
    const file=path.join(workspacePath,'demo.js');
    fs.writeFileSync(file,'export const foo = 1;');
    const snapshots=[];
    await trial(label+' · 선편집과 동일 응답의 자기 승인 차단 후 실제 조사로 복구','demo.js의 foo를 7로 수정하고 구문을 검사해줘.',
      [checklist(),jsWrite('premature'),[...readDemo,...refs,...diagnosis()],diagnosis(),...(p?['INV_OK']:[]),
        jsWrite('export const foo = 7;'),checklist(true),inspect,checklist(true),'foo를 7로 수정하고 구문을 검사했습니다.',...verify],
      '근거 전 원본 보존, 조사 승인 후 한 번만 쓰고 검증',
      x=>complete(x)&&(!p||x.verified)&&x.tools.filter(v=>v==='write_file/done').length===1&&
        x.tools.includes('write_file/error')&&x.tools.filter(v=>v==='update_plan/error').length>=2&&
        snapshots.join('|')==='export const foo = 1;|export const foo = 7;'&&x.plan.investigation.phase==='verify'&&
        x.plans.some(v=>v?.investigation?.phase==='ready'&&v.investigation.reviewed===p),
      {persistentMode:p,onEvent:(event,data)=>{
        if(event==='tool_result'&&data.name==='write_file')snapshots.push(fs.readFileSync(file,'utf8'));
      }});
  }
  await t.test('조사 근거 검증 · 미열람, 무관한 검색, 누락된 호출자, 변경된 의존성, 재시작',async()=>{
    const {createInvestigation}=await local('agentInvestigation');
    const {createHash}=await import('node:crypto');
    const dir=fs.mkdtempSync(path.join(tmp,'investigation-'));
    const work={sequence:0,assertions:{},evidence:[],requestedChange:true,requiredReads:['caller.js']};
    const opts={root:dir,roots:[dir],goal:'버그 수정',work,observed:new Map(),readCache:new Set(),signal:AbortSignal.timeout(10000)};
    const plan={steps:[{status:'in_progress'}]};
    const impl='demo.js',caller='caller.js';
    const proposal=diagnosis()[0][1].investigation;
    let inquiry=createInvestigation(opts);
    const inspectFile=(name,body)=>{
      fs.writeFileSync(path.join(dir,name),body);
      const sha256=createHash('sha256').update(body).digest('hex');
      const id=++work.sequence;
      work.evidence.push({id,tool:'read_file',result:body,good:true,sha256});
      work.assertions[id]={path:name,workspace:dir};
      inquiry.observe({name:'read_file',output:body,meta:{path:name,sha256}},true);
    };
    inquiry.begin();
    inspectFile(caller,'import {foo} from "./demo.js";');
    assert.match(await inquiry.analyze(proposal,plan),/read_file/);
    inspectFile(impl,'export const foo = 0;');
    assert.match(await inquiry.analyze(proposal,plan),/read_file/);
    inquiry=createInvestigation({...opts,work:structuredClone(work)});
    inquiry.begin();
    assert.equal(await inquiry.analyze(proposal,plan),null);
    const edit=(files=[impl])=>inquiry.before('apply_edits',{},files,plan);
    assert.equal(await edit(),undefined);
    assert.match(await edit([impl,caller]),/not covered/);
    fs.writeFileSync(path.join(dir,caller),'new dependency');
    assert.match(await edit(),/changed/);
    assert.equal(inquiry.view().phase,'recheck');
    assert.match(await edit(),/Investigation/);
    inquiry.begin();
    inspectFile(impl,'export const foo = 0;');
    inquiry.observe({name:'grep_search',args:{pattern:'irrelevant'}},true);
    inquiry.begin();
    const changed={...proposal,cause:'기존 전제와 호출자 변경 확인'};
    assert.match(await inquiry.analyze(changed,plan),/caller.js/);
    inspectFile(caller,'unrelated');
    inquiry.begin();
    assert.match(await inquiry.analyze(changed,plan),/Trace callers/);
    inquiry.observe({name:'grep_search',args:{pattern:'foo'},meta:{truncated:true}},true);
    inquiry.begin();
    assert.match(await inquiry.analyze(changed,plan),/Trace callers/);
    inquiry.observe({name:'grep_search',args:{pattern:'foo'}},true);
    inquiry.begin();
    assert.equal(await inquiry.analyze(changed,plan),null);
    inquiry.steer('caller.js로 변경');
    assert.match(await edit(),/Investigation/);
  });
  await t.test('진행 중 한 줄 및 일부 단계만 갱신해도 누락된 조사·구현·검증은 남고 완료 행은 유지',()=>{
    const initial=applyPlanUpdate(null,{steps:freshSteps}).plan;
    for(const update of [[0],[1],[2],[3],[4],[0,1],[1,3],[1,2,4]]){
      const sparse=update.map(i=>({...initial.steps[i],status:'done'}));
      const next=applyPlanUpdate(initial,{steps:sparse}).plan;
      assert.deepEqual(next.steps.map(s=>s.id),initial.steps.map(s=>s.id));
      assert.equal(next.steps.filter(s=>s.status==='in_progress').length,1);
      assert.equal(next.steps.filter(s=>s.status==='done').length,update.length);
      assert.deepEqual(applyPlanUpdate(next,{steps:sparse}).plan.steps,next.steps);
    }
    const active=applyPlanUpdate(initial,{steps:[{title:'관련 경로 추가 확인',status:'in_progress'}]}).plan;
    assert.deepEqual(active.steps.slice(0,5).map(s=>s.title),freshSteps.map(s=>s.title));
    assert.equal(active.steps[5].status,'in_progress');
    assert.equal(active.steps.filter(s=>s.status==='in_progress').length,1);
    assert.deepEqual(applyPlanUpdate(active,{steps:[active.steps[5]]}).plan.steps,active.steps);
    const closed=applyPlanUpdate(initial,{advance:true}).plan;
    assert.deepEqual(applyPlanUpdate(closed,{steps:[initial.steps[0]]}).plan.steps,closed.steps);
    assert.notEqual(initial.steps[0].status,'done');
  });
  await t.test('계획의 일반 진행만 짧게 전달하고 전체 목록·검수 근거·거절 사유는 보존',async()=>{
    const {executeAgentTool}=await local('agent');
    const events=[],planState={plan:null};
    const signal=AbortSignal.timeout(10000);
    const send=args=>executeAgentTool('update_plan',args,workspacePath,signal,{
      planState,sendEvent:(name,data)=>events.push({name,data:structuredClone(data)}),
    });
    const rows=Array.from({length:16},(_,i)=>({
      id:String(i+1),title:'조사 및 구현 항목 '+(i+1),status:i?'pending':'in_progress',
    }));
    const initial=await send({steps:rows});
    assert.equal(initial.retained,undefined);
    const advanced=await send({advance:true});
    assert.match(advanced.retained,/1\/16 done.*Current 2.*항목 2/);
    assert.ok(advanced.retained.length<advanced.output.length/3);
    assert.ok(advanced.output.includes('항목 16'));
    assert.equal(events.at(-1).data.steps.length,16);
    assert.equal(events.at(-1).data.steps[0].status,'done');
    const update=await send({summary:'작업 중'});
    assert.match(update.retained,/Current 2/);
    const added=await send({append_steps:[{title:'최종 검사'}]});
    assert.ok(!added.retained && added.output.includes('최종 검사'));
    const partial=await send({steps:[{title:'한 단계만'}]});
    assert.ok(!partial.retained && planState.plan.steps.length>=17 && partial.output.includes('최종 검사'));
    const rejected=await send({append_steps:[{title:'최종 검사'}]});
    assert.ok(!rejected.retained && rejected.meta.planRejected && rejected.output.includes('최종 검사'));
    const approval=await send({ready_for_approval:true});
    assert.ok(!approval.retained && planState.plan.readyForApproval);
  });
  await t.test('양 모드에서 조사 보고와 사용자 승인 요청의 충돌을 추가 열람 없이 정정하고 명시적 승인은 유지',async()=>{
    const {executeAgentTool}=await local('agent');
    const {createInvestigation}=await local('agentInvestigation');
    const {createPlanWatch}=await local('agentPlan');
    const signal=AbortSignal.timeout(10000);
    const steps=['파일 조사','원인 판단','수정','테스트'].map((title,i)=>({title,id:String(i+1),status:i?'pending':'in_progress'}));
    const investigation={targets:['unit.js'],sources:['unit.js','entry.js'],cause:'unit.js returns the unadjusted input',impact:'entry.js uses unit for each measurement',verification:'Check a representative conversion and rerun the suite.'};
    for(const persistent of [false,true]){
      const root=fs.mkdtempSync(path.join(tmp,'planflag-'));
      fs.writeFileSync(path.join(root,'unit.js'),'export const unit = n => n;');
      fs.writeFileSync(path.join(root,'entry.js'),"import {unit} from './unit.js'; export const sample=unit(12);");
      const planState={plan:null},observedFiles=new Map(),watch=createPlanWatch(),readCache=new Map();
      let checks=0;
      const inquiry=createInvestigation({work:{requestedChange:true},root,roots:[root],goal:'unit.js 코드 수정',observed:observedFiles,readCache,persistent,signal,
        review:async()=>{checks++;return null}});
      const ctx={planState,inquiry,observedFiles,readCache};
      const send=async(args)=>{
        inquiry.begin();
        const z=await executeAgentTool('update_plan',args,root,signal,ctx);
        watch.observe({name:'update_plan',args,status:z.meta?.planRejected?'error':'done',meta:z.meta});
        return z;
      };
      await send({steps});
      inquiry.begin();
      for(const file of investigation.sources){
        const args={path:file};
        const result=await executeAgentTool('read_file',args,root,signal,ctx);
        inquiry.observe({name:'read_file',args,status:'done',...result},true);
      }
      const prior=structuredClone(planState.plan);
      for(const update of [{investigation,ready_for_approval:true},{steps,investigation,ready_for_approval:true}]){
        const rejected=await send(update);
        assert.equal(rejected.meta?.planRejected,true);
        assert.equal(rejected.meta?.planIssue,'format');
        assert.equal(rejected.meta?.planApprovalConflict,true);
        assert.match(rejected.output,/ready_for_approval/);
        assert.doesNotMatch(rejected.output,/missing facts|Use read-only tools|Start a working plan/i);
        assert.deepEqual(planState.plan,prior);
        assert.equal(checks,0);
      }
      assert.equal(watch.evidenceGap,false);
      assert.equal(watch.takeInspection(),false);
      assert.equal(inquiry.view().files,2);
      assert.ok(await inquiry.before('edit_file',{},['unit.js'],planState.plan));
      const corrected=await send({investigation});
      assert.equal(corrected.meta?.planRejected,undefined);
      assert.equal(inquiry.view().phase,'ready');
      assert.equal(checks,persistent?1:0);
      inquiry.begin();
      assert.equal(await inquiry.before('edit_file',{},['unit.js'],planState.plan),undefined);
      const hold=await send({steps,ready_for_approval:true});
      assert.equal(hold.meta?.planRejected,undefined);
      assert.equal(planState.plan.readyForApproval,true);
      assert.equal(fs.readFileSync(path.join(root,'unit.js'),'utf8'),'export const unit = n => n;');
    }
  });
  await t.test('다른 구간에서 변경을 본 뒤 이전 바이트로 복원된 파일은 이전 캐시로 숨기지 않음',async()=>{
    const {createInvestigation}=await local('agentInvestigation');
    const {executeAgentTool}=await local('agent');
    const root=fs.mkdtempSync(path.join(tmp,'ranges-')),file=path.join(root,'source.js');
    const observed=new Map(),work={requestedChange:true},signal=AbortSignal.timeout(10000);
    const inquiry=createInvestigation({work,root,roots:[root],observed,goal:'코드 오류 수정',signal});
    const ctx={inquiry,observedFiles:observed,readCache:new Map()};
    async function range(line){
      inquiry.begin();
      const args={path:'source.js',start_line:line,end_line:line};
      const result=await executeAgentTool('read_file',args,root,signal,ctx);
      inquiry.observe({name:'read_file',args,status:'done',...result},!result.meta.duplicateRead);
      return result;
    }
    const saved='first\nsecond';
    fs.writeFileSync(file,saved);
    const a=await range(1);
    fs.writeFileSync(file,'changed\nnewer');
    assert.notEqual((await range(2)).meta.sha256,a.meta.sha256);
    fs.writeFileSync(file,saved);
    const b=await range(1);
    assert.equal(b.meta.sha256,a.meta.sha256);
    assert.match(b.output,/1: first/);
    assert.ok((await range(1)).meta.duplicateRead);
  });
  {
    const pathName='large-observation.txt',paged=[];
    const call=[['read_file',{path:pathName}]];
    fs.writeFileSync(path.join(workspacePath,pathName),('alpha '+'.'.repeat(235)+'\n').repeat(225));
    await trial('일부만 전달된 페이지는 전체 파일을 본 것으로 캐시하지 않음',
      'large-observation.txt 파일 첫 단어를 확인해줘.',
      [checklist(),call,call,checklist(true),'alpha'],
      '같은 범위를 다시 요청하면 생략된 본문 확인 경로 유지',
      x=>complete(x)&&paged.length===2&&paged.every(m=>m.paged&&!m.duplicateRead&&!m.revalidated),
      {onEvent(event,d){if(event==='tool_result'&&d.name==='read_file')paged.push(d.meta)}});
    fs.unlinkSync(path.join(workspacePath,pathName));
  }
  await t.test('2MiB 초과 소스의 일부를 읽어도 전체 버전과 실제 조회 범위로 조사 및 재검증',async()=>{
    const {createHash}=await import('node:crypto');
    const {executeAgentTool}=await local('agent');
    const {createInvestigation}=await local('agentInvestigation');
    const base=fs.mkdtempSync(path.join(tmp,'large-'));
    const text='export const price=1;\r\n'+'// 단가와 할인 계산\r\n'.repeat(105000);
    const source=path.join(base,'large.js');
    assert.ok(Buffer.byteLength(text)>2*1024*1024);
    fs.writeFileSync(source,text);
    const signal=AbortSignal.timeout(12000);
    const ctx={readCache:new Map(),observedFiles:new Map()};
    const inquiry=createInvestigation({root:base,roots:[base],goal:'코드 오류 수정',observed:ctx.observedFiles,work:{requestedChange:true},signal});
    ctx.inquiry=inquiry;
    const check=async()=>{
      const args={path:'large.js',start_line:1,end_line:2};
      const result=await executeAgentTool('read_file',args,base,signal,ctx);
      inquiry.observe({name:'read_file',args,status:'done',...result},!result.meta.duplicateRead);
      return result;
    };
    inquiry.begin();
    const first=await check();
    assert.ok(first.output.includes('2: // 단가와 할인 계산'));
    assert.ok(!first.output.includes('3: // 단가'));
    assert.equal(first.meta.sha256,createHash('sha256').update(text).digest('hex'));
    assert.ok((await check()).meta.duplicateRead);
    inquiry.observe({name:'grep_search',args:{pattern:'price'}},true);
    inquiry.begin();
    const report={...diagnosis()[0][1].investigation,targets:['large.js'],sources:['large.js']};
    const plan={steps:[{title:'조사',status:'in_progress'}]};
    assert.equal(await inquiry.analyze(report,plan),null);
    fs.appendFileSync(source,'// a change outside the selected range\n');
    assert.match(await inquiry.before('edit_file',{},['large.js'],plan),/changed/);
    inquiry.begin();
    const next=await check();
    assert.notEqual(next.meta.sha256,first.meta.sha256);
    assert.equal(next.meta.duplicateRead,undefined);
    await assert.rejects(()=>executeAgentTool('read_file',{path:'large.js',start_line:1},base,AbortSignal.abort(),ctx),
      e=>e.name==='AbortError');
  });
  await t.test('단일 작업 폴더 접두어는 조회 시에만 보정하고 실제 같은 이름의 하위 폴더 우선',async()=>{
    const {executeAgentTool}=await local('agent');
    const {resolveWorkspaceTarget}=await local('workspace');
    const base=path.join(fs.mkdtempSync(path.join(tmp,'prefix-')),'sample');
    fs.mkdirSync(base);
    fs.writeFileSync(path.join(base,'a.js'),'root');
    const signal=AbortSignal.timeout(10000);
    const lookup=p=>executeAgentTool('read_file',{path:p},base,signal);
    for(const p of ['sample/a.js','sample\\a.js','./sample/a.js']){
      const found=await lookup(p);
      assert.equal(found.meta.path,'a.js');
      assert.ok(found.output.endsWith('root'));
    }
    for(const p of ['sample/a.js','sample/new.js','sample/../elsewhere.txt']){
      assert.equal(resolveWorkspaceTarget([base],base,undefined,p).adjustedPath,p);
      if(p!=='sample/a.js')assert.equal(resolveWorkspaceTarget([base],base,undefined,p,{readAlias:true}).readAlias,undefined);
    }
    fs.mkdirSync(path.join(base,'sample'));
    await assert.rejects(()=>lookup('sample/a.js'),/ENOENT/);
    fs.writeFileSync(path.join(base,'sample','a.js'),'nested');
    const nested=await lookup('sample/a.js');
    assert.equal(nested.meta.path,'sample/a.js');
    assert.ok(nested.output.endsWith('nested'));
  });
  await t.test('project_inspect · 무설정 JS 내장 모듈을 식별하고 브라우저·사용자 설정과 실제 오류는 보존',async()=>{
    // projectWorker runs outside the main thread's temporary import hooks.
    const {inspectProject}=await import(pathToFileURL(path.join(repo,'server','projectTools.js')).href);
    const dir=fs.mkdtempSync(path.join(tmp,'inferred-'));
    const put=(file,text)=>fs.writeFileSync(path.join(dir,file),text);
    const diagnose=async file=>{
      const r=await inspectProject(dir,{operation:'diagnostics',path:file});
      const report=JSON.parse(r.output);
      assert.equal(!!r.meta.noEvidence,report.total>0);
      assert.equal(r.meta.counts[0].count,report.total);
      return report;
    };
    put('folder.cjs',"const path=require('path');path.basename('abc')");
    put('codec.mjs',"import {Buffer} from 'node:buffer';import assert from 'node:assert/strict';assert.equal(Buffer.from('aa').length,2);");
    put('bad.mjs',"import {notReal} from 'node:crypto';import typo from 'node:missing-native';import pkg from 'missing-library';\n/** @type {number} */\nconst wrong='text';");
    put('view.js','document.title=process.version;');
    await assert.rejects(inspectProject(dir,{operation:'diagnostics',path:'codec.mjs',config:'tsconfig.json'}),
      e=>e.missingProjectConfig===true&&e.message.includes('automatic discovery'));
    await assert.rejects(inspectProject(dir,{operation:'diagnostics',path:'codec.mjs',config:'../tsconfig.json'}),
      e=>!e.missingProjectConfig);
    const mixed=await diagnose();
    const auto=await inspectProject(dir,{operation:'diagnostics',path:'bad.mjs',config:'.'});
    assert.ok(auto.meta.noEvidence&&auto.meta.counts.some(c=>c.count>0));
    await assert.rejects(()=>inspectProject(dir,{operation:'diagnostics',path:'bad.mjs',config:'missing.json'}));
    assert.match(mixed.nodeTypes,/^bundled @types\/node /);
    assert.deepEqual(mixed.items.filter(x=>x.path==='bad.mjs').map(x=>x.code).sort(),[2305,2307,2307,2322]);
    assert.ok(mixed.items.some(x=>x.path==='view.js'&&/process/.test(x.message)));
    assert.equal(mixed.items.some(x=>!['bad.mjs','view.js'].includes(x.path)),false);
    assert.equal((await diagnose('codec.mjs')).total,0);
    const local='node_modules/@types/node';
    fs.mkdirSync(path.join(dir,local),{recursive:true});
    put(local+'/index.d.ts',"declare module 'path' {export function custom(): number}");
    const overridden=await diagnose('folder.cjs');
    assert.equal(overridden.nodeTypes,'workspace');
    assert.ok(overridden.items.some(d=>d.code===2339&&/basename/.test(d.message)));
    put('jsconfig.json',JSON.stringify({compilerOptions:{module:'nodenext',target:'es2022',checkJs:true,types:[]}}));
    const explicit=await diagnose('codec.mjs');
    assert.equal(explicit.nodeTypes,undefined);
    assert.ok(explicit.items.some(d=>d.code===2307&&/node:buffer/.test(d.message)));
    await assert.rejects(()=>diagnose('../server/agent.js'),/outside workspace/);
  });
  for(const persistent of [false,true])await t.test((persistent?'Persistent':'일반')+' · 조사 중 진단에 실패해도 읽기 근거 유지, 수정·완료는 재검증',async()=>{
    const {createInvestigation}=await local('agentInvestigation');
    const {executeAgentTool}=await local('agent');
    const {trackChecks}=await local('agentResults');
    const root=fs.mkdtempSync(path.join(tmp,'diagnose-'));
    const sources=['calendar.js','screen.js','calendar.spec.js'];
    const report={targets:[sources[0]],sources,cause:'월 인덱스를 0부터 계산해 화면에 그대로 노출',
      impact:'screen에서 달력의 월이 하나 작게 표시됨',verification:'calendar.spec.js의 경계값과 진단 결과 재검증'};
    for(const origin of ['project_inspect','code_inspect','assert_state','changed']){
      const changed=origin==='changed',name=changed?'project_inspect':origin;
      for(const p of sources)fs.writeFileSync(path.join(root,p),p==='calendar.js'?'export const month=d=>d.getMonth()':"import {month} from './calendar.js';");
      const plan={steps:[{id:'a',title:'조사',status:'in_progress'}]},reviews=[];
      const ctx={readCache:new Map(),observedFiles:new Map(),planState:{plan}};
      const failures={},signal=AbortSignal.timeout(10000);
      const inquiry=ctx.inquiry=createInvestigation({root,roots:[root],work:{requestedChange:true},goal:'달력 버그 수정',
        persistent,observed:ctx.observedFiles,readCache:ctx.readCache,signal,review:async e=>{reviews.push(e);return null}});
      inquiry.begin();
      for(const p of sources){
        const result=await executeAgentTool('read_file',{path:p},root,signal,ctx);
        inquiry.observe({name:'read_file',args:{path:p},status:'done',...result},true);
      }
      inquiry.begin();
      const check=bad=>{
        const assertion=name==='assert_state';
        const args={path:sources[0],...(assertion?{check:'contains',text:'getMonth()+1'}:{operation:'diagnostics'})};
        const meta=assertion?{asserted:!bad}:{diagnostics:bad?1:0,counts:[{config:null,count:bad?1:0}]};
        const result={name,args,meta,status:bad?'error':'done'};
        inquiry.observe(result,!bad);
        trackChecks(failures,result,root);
      };
      check(true);
      assert.equal(inquiry.view().files,3);
      assert.equal(inquiry.diagnosticFinding,true);
      assert.equal(inquiry.needsDiagnosis,true);
      assert.equal(Object.keys(failures).length,1);
      assert.ok(await inquiry.before('edit_file',{},['calendar.js'],plan));
      inquiry.begin();
      if(changed)fs.appendFileSync(path.join(root,'screen.js'),'\n// external change');
      const outcome=await inquiry.analyze(report,plan);
      if(changed){
        assert.match(outcome,/changed.*screen\.js/i);
        assert.equal(reviews.length,0);
        continue;
      }
      assert.equal(outcome,null);
      assert.equal(reviews.at(-1).checks.at(-1).outcome,'failed');
      assert.equal(reviews.at(-1).checks.at(-1).name,name);
      assert.equal(await inquiry.before('edit_file',{},['calendar.js'],plan),undefined);
      assert.equal(Object.keys(failures).length,1);
      inquiry.begin();
      check(false);
      assert.deepEqual(failures,{});
      check(true);
      assert.equal(inquiry.view().files,0); // once accepted, discard stale authority
      assert.ok(await inquiry.before('edit_file',{},['calendar.js'],plan));
    }
  });
  for(const persistent of [false,true])await t.test((persistent?'Persistent':'일반')+' · 수정 전 테스트 실패 시 원문·해시·시점과 재검증을 모두 요구',async()=>{
    const {createInvestigation}=await local('agentInvestigation');
    const {executeAgentTool}=await local('agent');
    const {trackChecks}=await local('agentResults');
    const root=fs.mkdtempSync(path.join(tmp,'reproduce-'));
    const sources=['decode.js','pipeline.js','decode.test.js'];
    const report={targets:[sources[0]],sources,cause:'빈 문자열을 정수로 변환하여 NaN 발생',impact:'pipeline 합계에 NaN이 전파됨',
      verification:'빈 문자열 및 일반 숫자 입력에 대해 decode.test.js 재실행'};
    for(const kind of ['same','source','target','removed','fold','timeout','post-write','post-approval']){
      const plan={steps:[{id:'a',title:'조사',status:'in_progress'}]},reviews=[];
      const ctx={readCache:new Map(),observedFiles:new Map(),planState:{plan}};
      const failures={},signal=AbortSignal.timeout(10000);
      const inquiry=ctx.inquiry=createInvestigation({root,roots:[root],work:{requestedChange:true},goal:'코드 오류 수정',
        persistent,observed:ctx.observedFiles,readCache:ctx.readCache,signal,review:async e=>{reviews.push(e);return null}});
      inquiry.begin();
      for(const file of sources){
        fs.writeFileSync(path.join(root,file),file==='decode.js'?'export const decode=s=>parseInt(s)':"import {decode} from './decode.js';");
        const result=await executeAgentTool('read_file',{path:file},root,signal,ctx);
        inquiry.observe({name:'read_file',args:{path:file},status:'done',...result},true);
      }
      inquiry.begin();
      if(kind==='post-write'||kind==='post-approval'){
        assert.equal(await inquiry.analyze(report,plan),null);
        if(kind==='post-write')inquiry.observe({name:'edit_file',meta:{path:sources[0],fileChanged:true}},true);
        inquiry.begin();
      }
      const failed={name:'run_tests',args:{tests:[sources[2]]},status:'error',
        meta:{exitCode:1,testPassed:false,totals:{pass:2,fail:1},timedOut:kind==='timeout'}};
      inquiry.observe(failed,false);
      trackChecks(failures,failed,root);
      assert.ok(await inquiry.before('edit_file',{},[sources[0]],plan));
      assert.ok(await inquiry.analyze(report,plan)); // no same-response diagnosis
      if(kind==='fold')ctx.readCache.clear();
      if(kind==='removed')fs.unlinkSync(path.join(root,sources[1]));
      if(kind==='source'||kind==='target'){
        const file=path.join(root,sources[kind==='source'?1:0]);
        const mtime=fs.statSync(file).mtime;
        fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('decode','rename'));
        fs.utimesSync(file,mtime,mtime);
      }
      inquiry.begin();
      const result=await inquiry.analyze({...report,cause:'재현 테스트의 빈 문자열 분기에서 NaN 발생'},plan);
      if(kind!=='same'){
        assert.ok(result,kind);
        if(kind==='source'||kind==='removed')assert.match(result,/pipeline\.js/);
        if(kind==='target')assert.match(result,/decode\.js/);
        assert.ok(await inquiry.before('edit_file',{},[sources[0]],plan));
        continue;
      }
      assert.equal(result,null);
      assert.equal(inquiry.recheckedSources,3);
      assert.equal(inquiry.view().files,3);
      inquiry.observe({name:'edit_file',meta:{path:sources[0],fileChanged:true,sha256:[...ctx.observedFiles.values()][0]}},true);
      assert.equal(inquiry.needsVerification,true);
      const diagnose=path=>inquiry.observe({name:'project_inspect',args:{operation:'diagnostics',path},status:'done'},true);
      diagnose(sources[1]);
      assert.equal(inquiry.needsVerification,true);
      diagnose(sources[0]);
      assert.equal(inquiry.needsVerification,false);
      assert.ok(reviews.at(-1).sources.every(item=>item.unchangedOnDisk));
      assert.equal(reviews.at(-1).checks.at(-1).outcome,'failed');
      assert.equal(Object.keys(failures).length,1);
      assert.equal(await inquiry.before('edit_file',{},[sources[0]],plan),undefined);
      fs.appendFileSync(path.join(root,sources[1]),'\n// changed after review');
      assert.match(await inquiry.before('edit_file',{},[sources[0]],plan),/changed/);
    }
  });
  await t.test('Persistent 오류 보고 직후 재가동해도 재확인한 버전의 근거만 복원',async()=>{
    const {createInvestigation}=await local('agentInvestigation');
    const {executeAgentTool}=await local('agent');
    const ids={sessionId:'rechecked-files',assistantId:'review-A',userId:'review-U'};
    const job=openJob(ids);
    const root=fs.mkdtempSync(path.join(tmp,'recheck-'));
    const sources=['core.js','consumer.js'];
    fs.writeFileSync(path.join(root,sources[0]),'export const foo=3;');
    fs.writeFileSync(path.join(root,sources[1]),'import {foo} from "./core.js";');
    job.data.config={model:'mock',workspacePath:root,workspacePaths:[root],limits:{}};
    const work=job.data.state;
    Object.assign(work,{requestedChange:true,workspace:root});
    const review=[];
    const opts={root,roots:[root],observed:new Map(),goal:'코드의 변수 값 오류 수정',readCache:new Map(),
      persistent:true,signal:AbortSignal.timeout(10000),review:async e=>{review.push(e);return null}};
    const inquiry=createInvestigation({...opts,work});
    const plan={steps:[{id:'a',title:'조사',status:'in_progress'}]};
    const report={...diagnosis()[0][1].investigation,sources,targets:['core.js']};
    const inspect=async(p,rechecked)=>{
      const result=await executeAgentTool('read_file',{path:p},root,opts.signal,{inquiry,readCache:opts.readCache,observedFiles:opts.observed});
      const t={name:'read_file',status:'done',args:{path:p},...result};
      assert.equal(!!t.meta.revalidated,rechecked);
      inquiry.observe(t,true);
      recordResult(work,t);
    };
    inquiry.begin();
    for(const file of sources)await inspect(file,false);
    inquiry.begin();
    assert.equal(await inquiry.analyze(report,plan),null);
    inquiry.steer('오류가 또 발생합니다.',true);
    assert.ok(inquiry.needsRecheck);
    inquiry.begin();
    await inspect('consumer.js',true);
    job.save(true);
    const checkpoint=()=>pendingJobs().find(x=>x.sessionId===ids.sessionId);
    let restored=createInvestigation({...opts,observed:new Map(),readCache:new Map(),work:checkpoint().state});
    assert.equal(restored.view().files,1);
    assert.equal(restored.needsRecheck,true);
    restored.begin();
    assert.match(await restored.analyze(report,plan),/core\.js/);
    await inspect('core.js',true);
    job.save(true);
    const restoredJob=openJob({...ids,restored:checkpoint()});
    restored=createInvestigation({...opts,observed:new Map(),readCache:new Map(),work:restoredJob.data.state});
    restored.begin();
    assert.equal(restored.view().files,2);
    assert.equal(await restored.analyze(report,plan),null);
    assert.ok(review.at(-1).sources.find(x=>x.path==='consumer.js').excerpt.includes('import {foo}'));
    assert.equal(await restored.before('edit_file',{},['core.js'],plan),undefined);
    fs.writeFileSync(path.join(root,'consumer.js'),'external change');
    assert.match(await restored.before('edit_file',{},['core.js'],plan),/changed/);
    job.close();
    restoredJob.close();
  });
  for(const persistentMode of [false,true])await t.test((persistentMode?'Persistent':'일반')+' · 중간 제보 뒤 대상은 다시 읽고 검증된 참고 파일만 원문과 디스크 해시가 같을 때 재사용',async()=>{
    const {createInvestigation}=await local('agentInvestigation');
    const {executeAgentTool}=await local('agent');
    const root=fs.mkdtempSync(path.join(tmp,'recheck-'));
    const put=(file,text)=>fs.writeFileSync(path.join(root,file),text);
    const targets=['price.js'],inputs=['caller.js','receipt.js','test.js'];
    const all=[...targets,...inputs],signal=AbortSignal.timeout(12000);
    const report={targets,sources:all.slice(0,3),cause:'price가 퍼센트를 그대로 뺌',
      impact:'caller의 결제와 receipt의 금액에 영향',verification:'test.js에서 입력과 할인 결과를 비교'};
    for(const failure of ['same','correction','drift','gone','fold','explicit','new-target','unapproved','diagnostic','failed-edit',
        'repro','repro-drift','repro-fold','repro-new-target','repro-timeout','repro-explicit']){
      report.cause='price가 퍼센트를 그대로 뺌';
      put('price.js','export const price=(x,p)=>x-p;');
      for(const f of [...inputs,'other.js'])put(f,"import {price} from './price.js';\nprice(100,10);");
      const reviews=[],work={requestedChange:true,requiredReads:['test.js']};
      const ctx={readCache:new Map(),observedFiles:new Map(),planState:{plan:{steps:[{title:'원인',status:'in_progress'}]}}};
      const inquiry=ctx.inquiry=createInvestigation({root,roots:[root],work,goal:'price 오류 수정',persistent:persistentMode,signal,
        observed:ctx.observedFiles,readCache:ctx.readCache,review:async data=>{reviews.push(data);return null}});
      const lookup=async file=>{
        const args={path:file};
        const result=await executeAgentTool('read_file',args,root,signal,ctx);
        inquiry.observe({name:'read_file',args,status:'done',...result},!result.meta.duplicateRead);
        return result;
      };
      const submit=async (investigation=report)=>executeAgentTool('update_plan',{summary:'경로 검증',investigation},root,signal,ctx);
      inquiry.begin();
      for(const file of [...all,'other.js'])await lookup(file);
      inquiry.begin();
      assert.ok(!(await submit()).meta?.planRejected);
      if(failure==='diagnostic'||failure==='failed-edit'){
        const diagnostic=failure==='diagnostic';
        inquiry.observe({name:diagnostic?'run_tests':'edit_file',status:'error',args:{path:'price.js'},
          meta:diagnostic?{testPassed:false,exitCode:1}:{fileChanged:true}},false);
        assert.equal(!!inquiry.refreshHint(),diagnostic);
        report.cause='실패한 검사를 확인해 할인율 환산이 빠진 경로 재확인';
      }else if(failure==='correction')inquiry.steer('정정. 할인율은 7%로 변경해줘.',false,true);
      else inquiry.steer('여전히 오류가 발생합니다.',true,!failure.endsWith('explicit'));
      const hint=inquiry.refreshHint();
      if(failure.endsWith('explicit')||failure==='failed-edit')assert.equal(hint,'');
      else{
        assert.match(hint,/price\.js/);
        assert.match(hint,/Reuse 3 prior/);
        assert.doesNotMatch(hint,/other\.js/);
      }
      inquiry.begin();
      if(failure==='drift')put('receipt.js','// edited outside worker');
      const pending=await submit(); // still no fresh target
      assert.ok(pending.meta.planRejected);
      assert.match(pending.output,/price\.js/);
      if(failure==='same'||failure==='diagnostic'||failure==='drift'){
        assert.doesNotMatch(pending.output,/caller\.js|test\.js/);
        if(failure==='drift'){
          assert.match(pending.output,/receipt\.js/);
          assert.match(pending.output,/2 other cited files/);
        }else{
          assert.doesNotMatch(pending.output,/receipt\.js/);
          assert.match(pending.output,/3 other cited files/);
        }
        assert.ok(await inquiry.before('edit_file',{},['price.js'],ctx.planState.plan));
      }
      const fresh=await lookup('price.js');
      assert.equal(fresh.meta.revalidated,true);
      assert.ok((await submit()).meta?.planRejected); // same response
      inquiry.begin();
      if(failure.startsWith('repro')){
        const failed={name:'run_tests',status:'error',args:{tests:['test.js']},
          meta:{exitCode:1,testPassed:false,totals:{pass:1,fail:1},timedOut:failure==='repro-timeout'}};
        inquiry.observe(failed,false);
        assert.ok((await submit()).meta?.planRejected);
        inquiry.begin();
        if(failure==='repro'){
          inquiry.observe(failed,false);
          inquiry.begin();
        }
        if(failure==='repro-drift')put('receipt.js','// external change during test');
        if(failure==='repro-fold')ctx.readCache.clear();
        const r=await submit(failure==='repro-new-target'?{...report,targets:['caller.js']}:report);
        if(failure==='repro'){
          assert.equal(r.meta.recheckedSources,4);
          assert.equal(reviews.at(-1).sources.filter(s=>s.unchangedOnDisk).length,4);
          assert.equal(await inquiry.before('edit_file',{},targets,ctx.planState.plan),undefined);
          put('test.js','// changed again after independent review');
          assert.match(await inquiry.before('edit_file',{},targets,ctx.planState.plan),/changed/);
        }else{
          assert.ok(r.meta?.planRejected,failure);
          assert.ok(await inquiry.before('edit_file',{},targets,ctx.planState.plan));
        }
        continue;
      }
      if(failure==='gone')fs.unlinkSync(path.join(root,'test.js'));
      if(failure==='fold')ctx.readCache.clear();
      const result=await submit(failure==='new-target'?{...report,targets:['caller.js']}:
        failure==='unapproved'?{...report,sources:[...report.sources,'other.js']}:report);
      if(failure!=='same'&&failure!=='diagnostic'&&failure!=='correction'){
        assert.ok(result.meta?.planRejected,failure);
        const gap={drift:'receipt.js',gone:'test.js',fold:'caller.js',explicit:'caller.js','new-target':'caller.js',unapproved:'other.js','failed-edit':'caller.js'}[failure];
        assert.ok(result.output.includes(gap),result.output);
        assert.match(await inquiry.before('edit_file',{},targets,ctx.planState.plan),/Investigation/);
        continue;
      }
      assert.equal(result.meta.recheckedSources,3);
      assert.equal(inquiry.view().files,4);
      assert.equal(reviews.at(-1).sources.filter(s=>s.unchangedOnDisk).length,3);
      assert.equal(await inquiry.before('edit_file',{},targets,ctx.planState.plan),undefined);
      put('test.js','// changed after review');
      assert.match(await inquiry.before('edit_file',{},targets,ctx.planState.plan),/changed/);
    }
  });
  await t.test('검수 중복 비용 방지, 보완 근거와 실행 기록 전달, 파일 버전 변경 재검증',async()=>{
    const {createInvestigation}=await local('agentInvestigation');
    const {executeAgentTool}=await local('agent');
    const dir=fs.mkdtempSync(path.join(tmp,'selective-'));
    for(const f of ['calc.js','caller.js','fixture.js'])fs.writeFileSync(path.join(dir,f),
      ('// fixture body '.repeat(8)+'\n').repeat(16)+'export const foo=7;');
    const previous={count:7,events:[{attempt:1,submittedSteps:[{title:'legacy or client data'}]}]};
    const opts={work:{workspace:dir,requestedChange:true,planValidation:previous},root:dir,roots:[dir],goal:'코드 수정',observed:new Map(),
      readCache:new Map(),signal:AbortSignal.timeout(10000),persistent:true};
    const seen=[];
    const inquiry=createInvestigation({...opts,review:async e=>{
      seen.push(e);
      return seen.length===1?'Check caller.js current output.':null;
    }});
    const plan={steps:[{title:'조사',status:'in_progress'}]};
    const request={...diagnosis()[0][1].investigation,targets:['calc.js'],sources:['caller.js','fixture.js']};
    const lookup=async p=>{
      const args={path:p};
      const t=await executeAgentTool('read_file',args,dir,opts.signal,{readCache:opts.readCache,observedFiles:opts.observed,inquiry});
      inquiry.observe({name:'read_file',...t,args,status:'done'},!t.meta.duplicateRead);
      return t;
    };
    inquiry.begin();
    const missing=await inquiry.analyze(request,plan);
    assert.match(missing,/Cite file paths only/);
    for(const p of [...request.targets,...request.sources])assert.ok(missing.includes(p));
    for(const p of [...request.targets,...request.sources])await lookup(p);
    inquiry.observe({name:'grep_search',args:{pattern:'foo'}},true);
    inquiry.observe({name:'run_powershell',status:'error',meta:{investigationRequired:true}},false);
    inquiry.observe({name:'run_powershell',args:{command:'git status'},status:'done',
      meta:{exitCode:0},output:'diagnostic output must stay private'},true);
    inquiry.begin();
    assert.match(await inquiry.analyze(request,plan),/Review needs more/);
    assert.deepEqual(seen[0].checks.map(c=>c.outcome),['not_executed','passed']);
    assert.deepEqual(seen[0].planValidation,{fromStart:false});
    assert.ok(!JSON.stringify(seen[0]).includes('legacy or client data'));
    assert.ok(!JSON.stringify(seen[0]).includes('diagnostic output must stay private'));
    assert.equal(inquiry.view().files,3);
    inquiry.begin();
    assert.match(await inquiry.analyze(request,plan),/Review needs more/);
    assert.equal(seen.length,1);
    assert.match(await inquiry.before('write_file',{},['calc.js'],plan),/Investigation/);
    const wrongSource=await inquiry.analyze({...request,sources:[...request.sources,'grep_search']},plan);
    assert.match(wrongSource,/grep_search.*tracks tool results separately/);
    assert.equal(inquiry.view().files,3);
    assert.equal(seen.length,1);
    inquiry.begin();
    const short=await lookup('caller.js');
    assert.equal(short.meta.revalidated,true);
    assert.doesNotMatch(short.output,/fixture body/);
    assert.ok(short.output.length<200);
    inquiry.begin();
    assert.equal(await inquiry.analyze(request,plan),null);
    assert.equal(seen.length,2);
    assert.ok(seen[1].sources.find(f=>f.path==='caller.js').excerpt.includes('fixture body'));
    assert.equal(await inquiry.before('write_file',{},['calc.js'],plan),undefined);
    fs.writeFileSync(path.join(dir,'caller.js'),'external change');
    assert.match(await inquiry.before('write_file',{},['calc.js'],plan),/changed/);
    assert.equal(inquiry.view().files,0);
    inquiry.begin();
    assert.match((await lookup('caller.js')).output,/external change/);
    assert.equal((await lookup('fixture.js')).meta.revalidated,true);
    assert.equal((await lookup('calc.js')).meta.revalidated,true);
    assert.equal((await lookup('calc.js')).meta.duplicateRead,true);
    assert.equal(inquiry.view().files,3);
    // A real final-review gap can request a fresh observation. A disk read
    // is mandatory, but unchanged bytes still in context need no second copy.
    inquiry.refreshObservations();
    inquiry.begin();
    assert.equal((await lookup('calc.js')).meta.revalidated,true);
    assert.equal((await lookup('calc.js')).meta.duplicateRead,true);
    fs.writeFileSync(path.join(dir,'fixture.js'),'changed during review');
    assert.match((await lookup('fixture.js')).output,/changed during review/);
    opts.readCache.clear();
    assert.match((await lookup('calc.js')).output,/fixture body/);
  });
  for(const persistent of [false,true]){
    await t.test((persistent?'Persistent':'일반')+' · 검증 전용 문맥에 동일 버전 이전 범위와 긴 원문, 검색 및 실행 근거를 전달',async()=>{
      const {createInvestigation}=await local('agentInvestigation');
      const {rangeBook,forgetPlanRanges}=await local('planEvidence');
      const {readWorkspaceFile}=await local('workspace');
      const root=fs.mkdtempSync(path.join(tmp,'review-')),id='review-'+persistent;
      const file=path.join(root,'price.js');
      const original='const secretPrior = 42;\n// DO_NOT_FILL\n'+('a'.repeat(53000))+' tailEvidence\n';
      fs.writeFileSync(file,original);
      fs.writeFileSync(path.join(root,'client.js'),"import './price.js';");
      const start=()=>{
        const book=rangeBook(id,root),seen=[];
        const i=createInvestigation({book,root,roots:[root],persistent,work:{requestedChange:true},goal:'계산 수정',
          observed:new Map(),review:async data=>{seen.push(data);return null}});
        i.begin();
        return {i,seen,book,read:async(p,l)=>{
          const x=await readWorkspaceFile(root,p,l,l);
          i.observe({name:'read_file',args:{path:p},output:x.numbered,meta:{sha256:x.sha256,path:p,startLine:x.startLine,endLine:x.endLine}},true);
        }};
      };
      const first=start();await first.read('price.js',1);first.book.flush();
      const plan={steps:[{status:'in_progress'}]},report={targets:['price.js','client.js'],sources:['price.js','client.js'],
        cause:'price.js '+ 'x'.repeat(750)+' causeTail',impact:'affects client.js',verification:'check displayed price'};
      const second=start();await second.read('client.js',1);second.i.begin();
      assert.match(await second.i.analyze(report,plan),/Missing prior/);
      await second.read('price.js',3);
      for(let n=0;n<16;n++){
        second.i.observe({name:'grep_search',args:{pattern:'lookup'+n},output:'z'.repeat(1900)+' hit'+n},true);
        second.i.observe({name:'run_tests',args:{},meta:{testPassed:true},output:'checked '+n},true);
      }
      second.book.flush();
      second.i.begin();assert.equal(await second.i.analyze(report,plan),null);
      const data=second.seen[0],src=data.sources.find(x=>x.path==='price.js');
      assert.match(src.previousRanges,/secretPrior/);assert.doesNotMatch(JSON.stringify(data),/DO_NOT_FILL/);
      assert.doesNotMatch(src.previousRanges,/tailEvidence/);
      assert.match(src.excerpt,/tailEvidence/);assert.match(data.findings.cause,/causeTail/);
      assert.equal(data.searches.length,16);assert.match(data.searches[0].sample,/hit0/);
      assert.equal(data.observations.length,16);assert.equal(data.observations[0].output,'checked 0');
      const index=path.join(tmp,'data','plan-ranges');
      for(const n of fs.readdirSync(index))assert.doesNotMatch(fs.readFileSync(path.join(index,n),'utf8'),/price\.js|secretPrior/);
      const noPrior=async()=>{
        const other=start();await other.read('price.js',3);await other.read('client.js',1);
        other.i.begin();assert.equal(await other.i.analyze(report,plan),null);
        assert.ok(other.seen[0].sources.every(x=>!x.previousRanges));
      };
      fs.writeFileSync(file,original.replace('42','43'));await noPrior();
      fs.writeFileSync(file,original);forgetPlanRanges(id);await noPrior();
    });
  }
  await t.test('검증 전용 컨텍스트 · 원문 전송, 분할과 종합, 일부 실패 시 판정 중단',async()=>{
    const src=('a😀b'+'c'.repeat(90)+'\n').repeat(600);
    const evidence={goal:'fix',findings:{cause:'abcdef'},sources:[{path:'x.js',excerpt:src}]};
    let progress,fragments=[],synthesis=0,bad=false,overflow=false;
    const usage={prompt_tokens:0,completion_tokens:0,total_tokens:0};
    const run=availableContextTokens=>reviewInvestigation('mock',evidence,{availableContextTokens},usage,undefined,{progress:s=>progress=s});
    try{
      steeringProbe=body=>{
        const data=JSON.parse(body.messages[1].content);
        assert.equal(body.tools,undefined);
        let reply={pass:true,gap:''};
        if(data.parts){
          fragments.push(...data.parts.filter(r=>r.field==='excerpt').map(x=>x.text));
          if(!bad)reply={notes:'checked part',conflicts:[]};
        }else if(data.reports){
          synthesis++;
          assert.ok(data.reports.length>1);
          reply={pass:false,gap:'unsupported price'};
        }else{
          assert.equal(data.sources[0].excerpt,src);
          if(overflow)return Response.json({error:{message:'context length exceeded',code:'context_length_exceeded'}},{status:400});
        }
        const chunk={choices:[{delta:{content:JSON.stringify(reply)},finish_reason:'stop'}],usage:{prompt_tokens:312,completion_tokens:27}};
        return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
      };
      assert.equal(await run(128000),null);assert.equal(progress.requests,1);assert.equal(progress.input,312);
      assert.equal(await run(8192),'unsupported price');assert.equal(fragments.join(''),src);
      assert.ok(progress.windows>1);assert.equal(progress.phase,'synthesis');
      assert.equal(progress.total,312*progress.requests);
      overflow=true;fragments=[];
      assert.equal(await run(128000),'unsupported price');assert.equal(fragments.join(''),src);
      bad=true;await assert.rejects(run(8192),/Incomplete evidence window/);assert.equal(synthesis,2);
    }finally{steeringProbe=undefined}
  });
  await t.test('새 코드 생성, 도구별 사전 조사, 독립 검수 거절과 재조사',async()=>{
    const {createInvestigation,changePaths}=await local('agentInvestigation');
    const root=fs.mkdtempSync(path.join(tmp,'new-code-'));
    const plan={steps:[{status:'in_progress'}]};
    let count=0;
    const inquiry=createInvestigation({work:{},root,roots:[root],goal:'기능 추가',persistent:true,observed:new Map(),
      readCache:new Set(),signal:AbortSignal.timeout(10000),review:async data=>{
        assert.deepEqual(data.targetState,[{path:'demo.js',kind:'absent'}]);
        assert.equal(data.searches[0].sample,'empty directory');
        return ++count===1?'Check the destination again.':null;
      }});
    const proposal={...diagnosis()[0][1].investigation,sources:[]};
    inquiry.begin();
    assert.match(await inquiry.analyze(proposal,plan),/list_directory/);
    assert.match(await inquiry.before('desktop_click',{},[],plan),/screen/);
    inquiry.observe({name:'desktop_screenshot'},true);
    assert.match(await inquiry.before('desktop_click',{},[],plan),/prior response/);
    assert.deepEqual(changePaths('apply_edits',{preview_only:true,edits:[{path:'demo.js'}]}),[]);
    const command={command:'Set-Content -Path "demo.js" foo'};
    assert.deepEqual(changePaths('run_powershell',command),['demo.js']);
    assert.match(await inquiry.before('run_powershell',command,['demo.js'],plan),/Investigation/);
    assert.equal(await inquiry.before('run_powershell',{command:'git status'},[],plan),undefined);
    for(const pass of [false,true]){
      inquiry.begin();
      inquiry.observe({name:'list_directory',args:{path:'.'},output:'empty directory'},true);
      inquiry.begin();
      const result=await inquiry.analyze(proposal,plan);
      if(!pass){
        assert.match(result,/Review needs/);
        assert.match(await inquiry.before('write_file',{},['demo.js'],plan),/Investigation/);
      }else assert.equal(result,null);
    }
    assert.equal(count,2);
    assert.match(await inquiry.before('desktop_click',{},[],plan),/screen/);
    inquiry.observe({name:'desktop_screenshot'},true);
    inquiry.begin();
    assert.equal(await inquiry.before('desktop_click',{},[],plan),undefined);
    assert.equal(await inquiry.before('write_file',{},['demo.js'],plan),undefined);
    fs.writeFileSync(path.join(root,'demo.js'),'external');
    assert.match(await inquiry.before('write_file',{},['demo.js'],plan),/changed/);
  });
  await trial('구문 오류 미해결','demo.js를 수정하고 문법 검사를 해줘.',
    [checklist(),...trace,jsWrite('const foo = ;'),inspect,checklist(true),claim,claim],'오류 보류',x=>held(x)&&x.note.includes('code_inspect'));
  await trial('구문 오류 해결 후 재검사','demo.js를 수정하고 문법 검사를 해줘.',
    [checklist(),...trace,jsWrite('const foo = ;'),inspect,jsWrite('const foo = 3;'),
      [...readDemo,...refs],diagnosis('진단 결과 foo 대입문의 우변 누락'),'INV_OK',jsWrite('const foo = 1;'),inspect,checklist(true),claim],'실패 직후 수정 차단, 재조사 및 검수 뒤 통과',x=>complete(x)&&x.tools.includes('write_file/error')&&
      x.plans.some(p=>p?.investigation?.phase==='recheck')&&x.plan.investigation.phase==='verify');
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
    assert.deepEqual(taskScope(['a.txt랑 b.txt를 읽고 c.txt에 정리해줘.']).requiredReads,['a.txt','b.txt']);
    assert.deepEqual(taskScope(['a.txt와 b.txt를 비교해 c.txt에 정리해줘.']).requiredReads,['a.txt','b.txt']);
    assert.deepEqual(taskScope(['a.js는 절대 수정하지 마. b.js는 손대지 마.']).protectedFiles,['a.js','b.js']);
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
    await trial(mode+' 검증 복구 · 기술 문제를 승인으로 보류하지 않고 후속 조회 후 수정',
      prompt,[checklist(),[['update_plan',{ready_for_approval:true,summary:'셸 도구가 없어 검증 실행 권한이 필요합니다.'}],
        ...write('b'),...readA],write('a'),finish,claim,...(isPersistent?['INV_FINAL']:[])],
      '승인 우회 없이 같은 묶음 쓰기를 차단하고 조사를 계속',
      x=>complete(x)&&x.a==='new'&&x.b==='old'&&x.tools.includes('update_plan/error')&&
        x.tools.includes('read_file/done')&&x.tools.filter(k=>k==='write_file/done').length===1&&
        !x.plans.some(p=>p?.readyForApproval),{...config,permissionMode:'full-auto'});
    await trial(mode+' 검증 복구 · 사용자가 요청하지 않은 추정 크기로 변경되지 않은 입력을 재작업하지 않음',
      prompt,[write('a'),[['read_file',{path:'b.txt'}]],[['assert_state',{path:'b.txt',check:'bytes',expected:'140'}]],
        finish,claim,...(isPersistent?['REVIEW_PASS']:[])],
      '원래 실패 결과는 보존하고 실제 내용과 수정 목표 확인 후 완료',
      x=>complete(x)&&x.tools.includes('assert_state/error')&&x.a==='new'&&x.b==='old',config);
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
