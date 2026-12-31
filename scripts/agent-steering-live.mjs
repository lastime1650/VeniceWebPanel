// Opt-in, billable Windows integration check: node scripts/agent-steering-live.mjs --live [--persistent]
// A real agent, provider stream and PowerShell process, with a private workspace and session store.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolveApiKey } from '../server/config.js';
import { dailyBudgetStatus } from '../server/analytics.js';

assert(process.argv.includes('--live'), 'Pass --live to use the configured Venice API key (billable).');
assert.equal(process.platform, 'win32');
const budget = dailyBudgetStatus();
assert(!budget.exceeded, 'Daily budget exceeded.');
const model = 'deepseek-v4-1-flash-1214-unrestricted';
const fetchVenice = globalThis.fetch;
let calls = 0, onReview;
globalThis.fetch = async (url,init)=>{
  const {origin,pathname} = new URL(url);
  assert.equal(origin,'https://api.venice.ai');
  if (pathname==='/api/v1/chat/completions') {
    const body = JSON.parse(init.body);
    assert.equal(body.model,model);
    assert(++calls<=24,'Test request limit exceeded');
    console.log('Venice',calls,body.model,body.reasoning_effort || 'default',body.tools?.length || 'no tools');
    if (body.messages[0]?.content?.startsWith('[Independent goal evaluation]')) onReview?.();
  } else assert.equal(pathname,'/api/v1/models');
  return fetchVenice(url,init);
};
const persistentMode = process.argv.includes('--persistent');
const cwd = process.cwd();
const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'venice-steering-'));
const workspacePath = path.join(dir, 'work');
const source = path.resolve(import.meta.dirname, '../server');
const tmpUrl = pathToFileURL(dir + path.sep).href;
const previous = process.env.VENICE_API_KEY;
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (ctx.parentURL?.startsWith(tmpUrl) && !id.startsWith('.') && !id.includes(':'))
      return next(id, {...ctx, parentURL:pathToFileURL(path.join(source,'agent.js')).href});
    return next(id,ctx);
  }
});
try {
  process.env.VENICE_API_KEY = resolveApiKey().key;
  assert(process.env.VENICE_API_KEY, 'Missing Venice API key.');
  fs.cpSync(source, path.join(dir,'server'), {
    recursive:true, filter:p=>fs.lstatSync(p).isDirectory() || /\.(m?js|json)$/.test(p)
  });
  process.chdir(dir);
  fs.mkdirSync('data');
  fs.mkdirSync(workspacePath);
  fs.writeFileSync('package.json','{"type":"module"}');
  fs.writeFileSync('data/settings.json', JSON.stringify({
    workspacePath, workspacePaths:[workspacePath], defaultAgentModel:model,defaultChatModel:model,compactModel:model,
    pushEnabled:false, notificationsEnabled:false, autoInjectMemory:false, desktopControlEnabled:false,
    hooksEnabled:false, smartRouterEnabled:false, agentStepLimit:18, persistentStepLimit:18,
    dailyBudgetEnforced:budget.enforced, dailyBudgetUsd:budget.limitUsd - budget.spentUsd
  }));
  const local = name=>import(tmpUrl+'server/'+name+'.js');
  const {veniceGet} = await local('venice');
  const spec = (await veniceGet('/models?type=text')).data.find(x=>x.id===model)?.model_spec;
  assert(spec?.capabilities?.supportsFunctionCalling, 'Select a Venice agent model with tool support.');
  const {runChatOrAgentStream, resolveApproval} = await local('agent');
  const {beginExternalRun, enqueueMessage, flushRuntimeState} = await local('runtime');
  const modelCapabilities = {...spec.capabilities,availableContextTokens:spec.availableContextTokens};
  const streamTrials = persistentMode ? 0 : process.argv.includes('--repeat-stream') ? 3 : 1;
  for (let trial=0; trial<streamTrials; trial++) {
    // Inject guidance from a real public delta. Both the tail of the first
    // response and the new instruction must survive in the same saved turn.
    const sessionId = 'stream_'+randomBytes(6).toString('hex'), runId = sessionId+'_run';
    const tail = 'END_'+randomBytes(4).toString('hex'), extra = 'ADD_'+randomBytes(4).toString('hex');
    const session = {id:sessionId,mode:'agent',workspacePath,model,title:'Streaming live'};
    const userMessage = {id:sessionId+'_input',role:'user',content:
      '도구 없이 겨울 바다를 다섯 문장으로 묘사해 줘. 마지막 줄에는 정확히 '+tail+' 만 적어 줘.'};
    const params = {sessionId,runId,mode:'agent',model};
    const ext = beginExternalRun({...params,turn:{session,userMessage,assistantId:sessionId+'_assistant'}});
    ext.detach();
    const ctrl = new AbortController();
    const sent=[], received=[];
    let first='',done,failed;
    try {
      await runChatOrAgentStream({...params,messages:[userMessage],workspacePath,modelCapabilities,
        toolLoading:'adaptive',maxTokens:2048,turnInput:ext.input,permissionMode:'ask',
        parentSignal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(60000)]),
        sendEvent(e,d) {
          ext.onEvent(e,d);
          if (e==='tool_start' || e==='generation_superseded' || e==='error') {
            failed = Error(d.message || 'Unexpected event '+e);
            ctrl.abort();
          }
          if (e==='persistent_input') received.push(...d.applied);
          if (e==='delta' && !first && d.text.trim()) {
            first=d.text;
            for (const text of ['지금 어디까지 진행됐어?', '앞의 묘사는 유지하고 반복 없이 마지막에 '+extra+' 한 줄만 덧붙여 줘.'])
              sent.push(enqueueMessage(sessionId,{text,runId,delivery:'steer'}).id);
          }
          if (e==='done') done=d;
        }});
    } finally { await ext.finish(); await flushRuntimeState(); }
    if (failed) throw failed;
    assert(first && !first.includes(tail));
    assert.equal(done.outcome,'completed');
    assert.deepEqual(received,sent);
    assert.equal(sent.length,2);
    assert.match(ext.input.delivered[0].reply,/응답을 작성/);
    const stored=JSON.parse(fs.readFileSync('data/sessions.json','utf8')).find(s=>s.id===sessionId);
    for (const text of [done.text,stored.messages.at(-1).content]) {
      assert(text.includes(first) && text.includes(tail) && text.indexOf(extra)>text.indexOf(tail),text);
      assert.equal(text.split(tail).length,2,text);
      assert.equal(text.split(extra).length,2,text);
    }
    console.log('PASS streaming',tail,extra,done.usage.total_tokens);
  }
  const command = 'Get-Content -Path steer.log -Wait | Select-Object -First 2';
  const log = path.join(workspacePath,'steer.log'), file = path.join(workspacePath,'color.txt');
  fs.writeFileSync(log,'begin\n');
  fs.writeFileSync(file,'gray');
  const content = 'run_powershell로 다음 읽기 전용 명령을 그대로 한 번만 실행해 줘. timeout_seconds는 35로 해 줘. '+
    '외부에서 두 번째 줄로 확인 코드를 보낼 때까지 기다려야 해.\n'+command+
    '\n명령이 성공한 후에만 write_file로 color.txt 파일 내용을 blue로 변경해 줘. '+
    '마지막에는 명령 결과의 확인 코드와 저장된 색상을 한 줄로 알려줘. 다른 파일은 건드리지 마.';
  const sessionId = 'live_'+randomBytes(6).toString('hex'), runId = sessionId+'_run';
  const userMessage = {id:sessionId+'_input', role:'user',content};
  const params = {sessionId,runId,mode:'agent',model,persistentMode};
  const session = {id:sessionId,mode:'agent',workspacePath,model,title:'Steering live'};
  const ext = beginExternalRun({...params,turn:{session,userMessage,assistantId:sessionId+'_assistant'}});
  ext.detach();
  const start = Date.now(), events = [], sent = [], writes = [];
  const report = (...args)=>console.log(Date.now()-start+'ms',...args);
  const send = text=>{
    report('send',text);
    sent.push(enqueueMessage(sessionId,{text,runId,delivery:'steer'}).id);
  };
  let token, timer, release, approved = false, done, failure, pendingApproval, approvalTimeout;
  const complete = ()=>{
    if (token) return;
    clearTimeout(release);
    send(persistentMode?'정정할게. color.txt 파일 내용을 blue 말고 green으로 변경해 줘. 확인 코드는 그대로 보고해 줘.'
      :'정정: blue 말고 green');
    token = randomBytes(6).toString('hex');
    fs.appendFileSync(log,token+'\n');
    report('released',token);
  };
  const ctrl = new AbortController();
  if (persistentMode) onReview = ()=>{
    onReview = undefined;
    send('지금 진행 상황은?');
  };
  const guard = fn=>()=>{try {fn()} catch(e) {failure=e;ctrl.abort()}};
  report(model,persistentMode?'Persistent':'normal');
  try {
    await runChatOrAgentStream({...params, messages:[userMessage],workspacePath,permissionMode:'ask',
      modelCapabilities,
      toolLoading:'adaptive',maxTokens:2048,turnInput:ext.input,persistentJob:ext.job,
      parentSignal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(240000)]),
      sendEvent(e,d) {
        ext.onEvent(e,d);
        if (e==='tool_start') {
          report(e,d.name,d.name==='run_powershell'?d.args:d.args?.steps?.map?.(s=>s.status) || '');
          if (!['run_powershell','write_file','list_directory','read_file','grep_search','search_files','assert_state','update_plan','tool_search','code_inspect','recall_evidence'].includes(d.name)) {
            failure = Error('Unexpected tool '+d.name);
            ctrl.abort();
          }
        }
        if (e==='approval_required') {
          const shell = !approved && d.name==='run_powershell' && d.args.command===command;
          const write = token && d.name==='write_file' && path.resolve(workspacePath,d.args.path)===file;
          if (write) writes.push(d.args.content.trim());
          queueMicrotask(guard(()=>{
            const allow = shell || write && d.args.content.trim()==='green';
            if (write && allow) {
              pendingApproval = d.approvalId;
              approvalTimeout = setTimeout(guard(()=>{throw Error('No reply during approval')}),15000);
              send('지금 최종 목표 색상은 무엇인가요?');
              return;
            }
            resolveApproval(d.approvalId,allow?'approve':'reject');
            if (!allow) throw Error('Unexpected approval request: '+JSON.stringify(d.args).slice(0,200));
            if (shell) {
              approved = true;
              timer = setTimeout(guard(()=>{
                assert.equal(ext.input.stage,'tool');
                send(persistentMode?'지금 어디까지 진행됐어?':'지금 진행 상황이 어떻게 되나요?');
                send(persistentMode?'왜 두 번째 줄을 기다리는 거야?':'왜 두 번째 줄을 기다리는지 설명해 줘.');
                release = setTimeout(guard(complete),14000);
              }),900);
            }
          }));
        }
        if (e==='persistent_input') {
          report(e,d.inputs.slice(-d.applied.length).map(i=>i.reply || i.text));
          if (d.inputs.length===2 && d.inputs[1].reply) complete();
          if (d.inputs.length===4 && pendingApproval && d.inputs[3].reply) {
            assert.equal(fs.readFileSync(file,'utf8'),'gray');
            clearTimeout(approvalTimeout);
            resolveApproval(pendingApproval,'approve');
            pendingApproval = undefined;
          }
        }
        if (e==='tool_result') report(e,d.name,d.status,d.output?.slice(0,160));
        if (e==='persistent_review') report(e,d.pass,d.gaps);
        if (e==='error') failure=Error(d.message);
        if (e==='done') {
          done=d;
          report(d.outcome,d.text,{tokens:d.usage?.total_tokens,inline:d.usage?.inline_tokens});
        }
        if (['tool_result','persistent_input','generation_superseded'].includes(e)) events.push({e,d});
      }
    });
  } finally {
    clearTimeout(timer);
    clearTimeout(release);
    clearTimeout(approvalTimeout);
    await ext.finish();
    await flushRuntimeState();
  }
  if (failure) throw failure;
  const shells = events.filter(x=>x.e==='tool_result'&&x.d.name==='run_powershell'&&x.d.meta?.exitCode!=null);
  assert.equal(shells.length,1);
  assert.equal(shells[0].d.meta?.exitCode,0);
  assert.equal(shells[0].d.meta.timeoutSeconds,35);
  assert(token && shells[0].d.output.includes(token) && done.text.includes(token));
  assert.equal(done.aborted,false);
  assert.equal(done.outcome,'completed');
  assert.deepEqual(writes,['green']);
  assert.equal(fs.readFileSync(file,'utf8').trim(),'green');
  assert.match(done.text,/green|초록|녹색/i);
  const consumed = events.filter(x=>x.e==='persistent_input');
  assert.equal(sent.length,persistentMode?5:4);
  if (persistentMode) assert.match(ext.input.delivered[4].reply,/검수/);
  assert.deepEqual(consumed.flatMap(x=>x.d.applied),sent);
  const saved = JSON.parse(fs.readFileSync('data/sessions.json','utf8')).find(s=>s.id===sessionId);
  assert.deepEqual(saved.messages.at(-1).directives.map(d=>[d.id,d.reply]),ext.input.delivered.map(d=>[d.id,d.reply]));
  assert(saved.messages.at(-1).content.includes(token));
  assert.equal(events.filter(x=>x.e==='generation_superseded').length,0);
  assert.match(ext.input.delivered[0].reply,/PowerShell/);
  assert.match(ext.input.delivered[1].reply,/확인|코드/);
  assert.match(ext.input.delivered[3].reply,/green|초록|녹색/i);
  assert.doesNotMatch(done.plan?.title||'',/blue/i);
  assert(events.indexOf(consumed[1])<events.indexOf(shells[0]));
  assert(done.usage.inline_tokens>0);
  report('PASS');
} finally {
  globalThis.fetch = fetchVenice;
  if (previous===undefined) delete process.env.VENICE_API_KEY;
  else process.env.VENICE_API_KEY = previous;
  hooks.deregister();
  process.chdir(cwd);
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:150});
}
