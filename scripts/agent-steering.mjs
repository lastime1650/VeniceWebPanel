// Imported by agent-harness.test.mjs inside its isolated workspace and fetch mock.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

function stream({visible,signal}) {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({
    start(c) {
      const emit = (delta,finish_reason=null)=>c.enqueue(enc.encode('data: '+JSON.stringify({choices:[{delta,finish_reason}]})+'\n\n'));
      emit(visible ? {content:'첫 문장을 출력합니다. '} : {reasoning_content:'waiting'});
      const timer = setTimeout(()=>{
        emit({content:'마지막 문장입니다.'},'stop');
        c.enqueue(enc.encode('data: [DONE]\n\n'));
        c.close();
      },450);
      signal.addEventListener('abort',()=>{clearTimeout(timer);c.error(signal.reason)},{once:true});
    },
  }),{headers:{'content-type':'text/event-stream'}});
}

export async function testSteering(t,{local,workspacePath,runChatOrAgentStream,openJob,explicitFileGoals,setup}) {
  const {whileBusy,questionKind,watchProgress,recentUpdates} = await local('agentSteering');
  const {resolveApproval,applyPlanUpdate} = await local('agent');
  const {messageViews} = await local('mobileChat');
  const prompt='지금까지의 프로젝트 현황을 간단히 설명해줘.';
  const status='지금 어디까지 진행됐어?';
  const question='이 단계가 왜 필요한가요?';
  let serial=0;
  await t.test('연속된 짧은 정정 내용은 순서대로 유지하고 답변 및 세션 보고는 제외',()=>{
    const updates=['소포 A','목적지 B','등급 C','색상 D','발송일 E'].map(text=>({text,origin:'user'}));
    assert.deepEqual(recentUpdates([...updates,{origin:'user',text:question,reply:'ok'},{origin:'event',text:'x'}]),updates.map(d=>d.text));
    assert(recentUpdates(Array(12).fill({text:'a'.repeat(800),origin:'user'})).join('').length<=1800);
  });
  async function run({input=openJob({}),sequence,probe,onEvent,goal=prompt,...options}) {
    const sessionId='steering'+(++serial),events=[],requests=[];
    setup(sequence,(body,signal,n)=>{
      requests.push(body);
      return probe?.(body,signal,n);
    });
    await runChatOrAgentStream({
      sessionId,runId:sessionId+'_run',mode:'agent',model:'mock',
      modelCapabilities:{supportsFunctionCalling:true,availableContextTokens:128000},
      messages:[{id:sessionId+'_input',role:'user',content:goal}],
      workspacePath,permissionMode:'auto-edits',headless:true,toolLoading:'all',
      parentSignal:AbortSignal.timeout(12000),turnInput:input,...options,
      sendEvent(event,data){events.push([event,data]);onEvent?.(event,data,input);},
    });
    const done=events.findLast(([e])=>e==='done')?.[1];
    assert.ok(done,JSON.stringify(events.find(([e])=>e==='error')));
    return {input,events,done,requests,all:e=>events.filter(([name])=>e===name).map(([,d])=>d)};
  }
  await t.test('질문, 작업 정정, 사용자 이외 보고, 첨부 분리',()=>{
    for(const text of [status,'진행 상황이 어때?','What is the status?','지금 뭐 하고 있어?',
      '지금 진행 상황이 어떻게 되나요?','현재 무슨 작업 중이야?','중간 진행 상황 좀 알려줘','지금 얼마나 진행됐어?'])
      assert.equal(questionKind({text,origin:'user'}),'status',text);
    for(const text of [question,'왜 두 번째 줄을 기다리는지 설명해 줘.','이 방법의 목적을 설명해줘'])
      assert.equal(questionKind({text,origin:'user'}),'question',text);
    for(const text of ['취소해 줘','모바일도 확인해줘','수정하지 말고 이유만 알려줘','기존 파일 대신 다른 파일로 변경할까요?','지금 어디까지 했어? 다음 단계는 취소해줘',
      '색상을 green으로 변경할 수 있어?','초록색으로 바꿀래?','파일을 수정하고 이유를 설명해 줘.','지금 진행 상황 알려주고 색상 변경해 줘'])
      assert.equal(questionKind({text,origin:'user'}),undefined,text);
    assert.equal(questionKind({text:status,origin:'event'}),undefined);
    assert.equal(questionKind({text:status,origin:'user',attachmentNames:['file']}),undefined);
    assert.equal(explicitFileGoals('a.txt 파일의 내용을 new로 수정해줘.',[{text:'Use green instead of new for a.txt.'}])[0].expected,'green');
  });
  await t.test('진행 상태를 물어도 조건 대기와 검수 요청 유지',async()=>{
    const {waitForCondition}=await local('persistent');
    const signal=AbortSignal.timeout(4000);
    const inbox=openJob({}), published=[];
    const ctx={inbox,signal,snapshot:()=>({steps:[]}),publish:d=>published.push(d.reply)};
    const wait=whileBusy(ctx,'condition','wait_for_condition',()=>
      waitForCondition(inbox,{condition:'timer',seconds:1},workspacePath,signal,()=>({remaining:4000})));
    inbox.enqueue({text:status});
    assert.equal(JSON.parse((await wait).output).reason,'timer_elapsed');
    const release=watchProgress(ctx,'review');
    const req=inbox.request(signal);
    inbox.enqueue({text:status});
    await delay(220);
    assert.equal(req.interrupted,false);
    assert.match(published[0],/조건/);
    assert.match(published[1],/검수/);
    assert.equal(inbox.pending,false);
    req.close();
    release();
  });
  await t.test('외부 파일 대기 중 연속 질문을 처리하며 원래 조건과 기한을 유지',async()=>{
    const {waitForCondition}=await local('persistent');
    const signal=AbortSignal.timeout(4500),inbox=openJob({}),published=[];
    const file='arriving.txt';
    const ctx={inbox,signal,model:'mock',snapshot:()=>({steps:[]}),canAsk:async()=>true,
      charge:()=>{},publish:d=>published.push(d.id)};
    setup(['표식을 읽기 위해 기다립니다.','도착한 파일을 읽는 단계입니다.']);
    const wait=whileBusy(ctx,'condition','wait_for_condition',()=>
      waitForCondition(inbox,{condition:'file_exists',path:file,seconds:4},workspacePath,signal,()=>({remaining:4000})));
    const until=inbox.data.state.wait.until;
    const ids=[status,'왜 이 파일을 기다리는 거야?',question,status].map(text=>inbox.enqueue({text}));
    await delay(120);
    assert.deepEqual(published,ids);
    assert.equal(inbox.data.state.wait.until,until);
    assert.equal(inbox.pending,false);
    fs.writeFileSync(path.join(workspacePath,file),'arrived');
    assert.equal(JSON.parse((await wait).output).reason,'condition_met');
    fs.unlinkSync(path.join(workspacePath,file));
  });
  for(const action of ['정정: 제목을 바꿔줘.','왜 이 파일을 기다리는 거야?'])await t.test('대기 중 새 지시 또는 별도 답변 불가 시 본 작업으로 전달 · '+action,async()=>{
    const {waitForCondition}=await local('persistent');
    const signal=AbortSignal.timeout(2000),inbox=openJob({});
    setup(['DEFER']);
    const ctx={inbox,signal,model:'mock',snapshot:()=>({steps:[]}),canAsk:async()=>true,charge:()=>{},publish:assert.fail};
    const wait=whileBusy(ctx,'condition','wait_for_condition',()=>
      waitForCondition(inbox,{condition:'timer',seconds:90},workspacePath,signal,()=>({remaining:90000})));
    inbox.enqueue({text:action});
    assert.equal(JSON.parse((await wait).output).reason,'user_input');
    assert.equal(inbox.take()[0].text,action);
  });
  await t.test('재계획 뒤 동일 대기의 기한과 최초 파일 상태 보존, 다른 조건은 새로 시작',async()=>{
    const {waitForCondition,recordResult}=await local('persistent');
    const signal=AbortSignal.timeout(3000),input=openJob({}),state=input.data.state;
    const file='watch.txt', target=path.join(workspacePath,file);
    fs.writeFileSync(target,'initial');
    const args={condition:'file_changed',path:file,seconds:90};
    const wait=options=>waitForCondition(input,options,workspacePath,signal,()=>({remaining:100000}));
    const first=wait(args), deadline=state.wait.until;
    input.enqueue({text:'최종 색상은 보라색'});
    assert.equal(JSON.parse((await first).output).reason,'user_input');
    input.take();
    recordResult(state,{name:'update_plan',args:{summary:'보라색으로 정정'},status:'done'});
    const again=wait({...args});
    assert.equal(state.wait.until,deadline);
    input.enqueue({text:'등급도 표시해 줘'});
    await again;
    input.take();
    fs.writeFileSync(target,'changed between calls');
    assert.equal(JSON.parse((await wait(args)).output).reason,'condition_met');
    assert.equal(state.pausedWait,undefined);
    const timer=wait({condition:'timer',seconds:10});
    input.enqueue({text:'더 기다려'});
    await timer;
    input.take();
    const longer=wait({condition:'timer',seconds:40});
    assert(state.wait.until>Date.now()+35000);
    input.enqueue({text:'다른 작업으로 전환'});
    await longer;
    input.take();
    recordResult(state,{name:'list_directory',args:{},status:'done',output:'watch.txt'});
    assert.equal(state.pausedWait,undefined);
    fs.unlinkSync(target);
  });
  await t.test('정정 후 계획 제목과 요약에 이전 목표를 복사하지 않고 완료 단계 유지',()=>{
    const steps=[{title:'결과 확인',status:'done'},{title:'blue 저장',status:'in_progress'}];
    const old=applyPlanUpdate(null,{title:'blue',summary:'blue 저장 예정',steps}).plan;
    const revised=applyPlanUpdate(old,{steps:[steps[0],{title:'green 저장',status:'in_progress'}]},{revision:true}).plan;
    assert.equal(revised.createdAt,old.createdAt);
    assert.equal(revised.steps[0].status,'done');
    assert.doesNotMatch(revised.title+revised.summary,/blue/);
  });
  await t.test('파일 이름이 생략된 짧은 정정도 이미 진행 중인 계획을 갱신',async()=>{
    const file=path.join(workspacePath,'a.txt');
    fs.writeFileSync(file,'old');
    const input=openJob({});
    const plan=value=>[['update_plan',{title:value,steps:[{title:value+' 저장',status:'in_progress'},{title:'내용 검증',status:'pending'}]}]];
    const r=await run({input,goal:'a.txt 파일 내용을 blue로 변경해줘.',
      sequence:[plan('blue'),plan('green'),[['write_file',{path:'a.txt',content:'green'}]],
        [['update_plan',{steps:[{title:'green 저장',status:'done'},{title:'내용 검증',status:'done'}]}]],'green으로 변경했습니다.'],
      onEvent(e,d){
        if(e==='tool_result'&&d.name==='update_plan'&&!input.data.inputs.length)
          input.enqueue({text:'정정: blue 말고 green'});
      }});
    assert.match(JSON.stringify(r.requests[1].messages),/incorporate the new instruction/);
    assert.equal(r.done.plan.title,'green');
    assert.equal(fs.readFileSync(file,'utf8'),'green');
  });
  await t.test('지시가 바뀌어도 기존 명령의 실행 이력은 보존하고 새 상태의 검증과 구분',async()=>{
    const {createInvestigation}=await local('agentInvestigation');
    const {recordResult}=await local('persistent');
    const work={workspace:workspacePath,requestedChange:true,evidence:[]};
    const inquiry=createInvestigation({work,roots:[workspacePath],root:workspacePath,goal:'코드 수정'});
    const command={name:'run_powershell',status:'done',args:{command:'Get-Content -Path a.txt'},
      meta:{exitCode:0,timeoutSeconds:35},output:'previous output'};
    inquiry.begin();
    inquiry.observe(command,true);
    recordResult(work,command);
    inquiry.steer('변경할 값 정정');
    assert.equal(work.evidence[0].timeout_seconds,35);
    const [check]=work.investigation.checks;
    assert.equal(check.beforeSteering,true);
    assert.equal(check.timeout_seconds,35);
    assert.equal(check.exitCode,0);
    assert.doesNotMatch(JSON.stringify(check),/previous output|Get-Content/);
    assert(inquiry.needsDiagnosis);
  });
  await t.test('정정 이후 승인 대기 중에는 최신 지시와 실제 실행 단계로 답변',async()=>{
    const input=openJob({}),change='정정: a.txt 내용을 new 말고 green으로 변경해줘.';
    fs.writeFileSync(path.join(workspacePath,'a.txt'),'old');
    let approval;
    const write=content=>[['write_file',{path:'a.txt',content}]];
    const r=await run({input,goal:'a.txt 파일의 내용을 new로 수정해줘.',permissionMode:'ask',headless:false,
      modelCapabilities:{supportsFunctionCalling:true,availableContextTokens:128000,supportsReasoningEffort:true,reasoningEffortOptions:['none','high']},
      sequence:[write('new'),write('green'),'최종 목표는 green입니다.','사용자가 거절했습니다.','사용자가 거절했습니다.'],
      onEvent(e,d){
        if(e==='approval_required'){
          const first=!approval;
          approval=d.approvalId;
          setTimeout(()=>{
            input.enqueue({text:first?change:'지금 목표 색상은 무엇인가요?'});
            if(first)resolveApproval(approval,'approve');
          },10);
        }
        if(e==='persistent_input'&&d.inputs.length===2)resolveApproval(approval,'reject');
      }});
    const side=r.requests[2], {snapshot}=JSON.parse(side.messages[1].content);
    assert.equal(side.reasoning_effort,'none');
    assert.deepEqual(snapshot.updates,[change]);
    assert.equal(snapshot.stage,'approval');
    assert.equal(snapshot.recent.some(t=>t.name==='write_file'),false);
    assert.equal(input.delivered[1].reply,'최종 목표는 green입니다.');
    assert.equal(fs.readFileSync(path.join(workspacePath,'a.txt'),'utf8'),'old');
  });
  await t.test('모델 응답 도중 단순 상태 질문은 재호출 없이 답변',async()=>{
    const input=openJob({});
    const r=await run({input,sequence:[],probe(body,signal,n){
      if(n!==1)return;
      setTimeout(()=>input.enqueue({text:status}),40);
      return stream({visible:true,signal});
    }});
    assert.equal(r.requests.length,1);
    assert.equal(r.all('generation_superseded').length,0);
    assert.match(r.input.delivered[0].reply,/응답을 작성/);
    assert.match(r.done.text,/마지막 문장/);
    assert.equal(r.done.aborted,false);
  });
  await t.test('이전 실행 거부, 구형 전송 호환, 취소 및 중지 시 미전달 입력 복원',async()=>{
    const rt=await local('runtime');
    const sessionId='steering-external', runId='active-1';
    const ext=rt.beginExternalRun({sessionId,runId,mode:'agent'});
    try {
      const send=(text,delivery='steer')=>rt.enqueueMessage(sessionId,{text,delivery,runId});
      assert.throws(()=>rt.enqueueMessage(sessionId,{text:'wrong',delivery:'steer',runId:'old'}));
      assert.throws(()=>rt.enqueueMessage(sessionId,{text:'wrong',delivery:'steer'}));
      assert.equal(ext.input.pending,false);
      const next=send('first','next');
      assert.equal(next.delivery,'steer');
      rt.enqueueMessage(sessionId,{delivery:'now',queuedId:next.id,runId});
      const now=send('second','now');
      assert.equal(now.runId,runId);
      assert.equal(now.delivery,'steer');
      const cancel=send('third');
      assert.equal(rt.cancelMessage(sessionId,cancel.id).text,'third');
      assert.deepEqual(rt.takeBack(sessionId,runId).map(x=>x.text),['first','second']);
      assert.equal(ext.input.pending,false);
    } finally {await ext.finish();}
    assert.throws(()=>rt.enqueueMessage(sessionId,{text:'late',delivery:'steer',runId}));
  });
  await t.test('대기 중 사용자 입력은 타이머를 깨우고 중지만 실행 신호를 취소',async()=>{
    const input=openJob({}), parent=new AbortController();
    const wait=input.sleep(5000,parent.signal);
    input.enqueue({text:'대기 해제'});
    await Promise.race([wait,delay(300).then(()=>{throw Error('wait did not wake')})]);
    assert.equal(input.take()[0].text,'대기 해제');
    const request=input.request(parent.signal,()=>false);
    input.enqueue({text:'정정',immediate:true});
    await delay(230);
    assert.equal(request.signal.aborted,false);
    parent.abort();
    assert.equal(request.signal.aborted,true);
    assert.equal(request.interrupted,false);
    request.close();
  });
  for(const visible of [true,false])await t.test(visible?'화면에 출력한 응답은 끝까지 보존':'첫 출력 전에는 모델 요청만 갱신',async()=>{
    const input=openJob({});
    const r=await run({input,sequence:['정정을 확인했습니다.'],probe(body,signal,n){
      if(n!==1)return;
      setTimeout(()=>input.enqueue({text:'정정: 두 문장으로 설명해줘.'}),40);
      return stream({visible,signal});
    }});
    assert.equal(r.requests.length,2);
    assert.equal(r.all('generation_superseded').length,visible?0:1);
    const messages=JSON.stringify(r.requests[1].messages);
    assert.ok(messages.includes(prompt)&&messages.includes('두 문장으로'));
    assert.equal(messages.includes('마지막 문장'),visible);
    assert.equal(messages.includes('appended verbatim'),visible);
    assert.equal(r.all('persistent_input').length,1);
    assert.equal(r.done.aborted,false);
  });
  await t.test('순서 보존, 첨부 회수, 이전 요청으로 쓰기 방지',async()=>{
    const input=openJob({}),ids=[];
    const file=path.join(workspacePath,'a.txt');
    fs.writeFileSync(file,'old');
    const write=content=>[['write_file',{path:'a.txt',content}]];
    const finish=[['update_plan',{steps:[{title:'수정',status:'completed'},{title:'검증',status:'done'}]}]];
    const r=await run({input,goal:'a.txt 파일의 내용을 new로 수정해줘.',sequence:[write('new'),write('green'),finish,'a.txt 파일을 수정했습니다.'],
      probe(body,signal,n){
        if(n!==1)return;
        ids.push(input.enqueue({text:'색상을 다시 지정할게요.'}));
        const cancel=input.enqueue({files:[{name:'withdraw.txt',extractedText:'not for model'}]});
        ids.push(input.enqueue({text:'정정: new 말고 green'}));
        assert.equal(input.withdraw(cancel)[0].files[0].name,'withdraw.txt');
      }});
    assert.deepEqual(r.all('persistent_input').flatMap(d=>d.applied),ids);
    assert.deepEqual(r.all('tool_start').filter(x=>x.name==='write_file').map(x=>x.args.content),['green']);
    assert.equal(r.all('tool_result').find(x=>x.name==='update_plan')?.status,'done');
    assert.equal(fs.readFileSync(file,'utf8'),'green');
    assert.equal(r.done.outcome,'completed');
  });
  await t.test('승인을 기다리는 동안 상태 답변, 별도 승인 전에는 실행 안 함',async()=>{
    const file=path.join(workspacePath,'a.txt');
    fs.writeFileSync(file,'old');
    let approval,accepted,before;
    const r=await run({goal:'a.txt 파일의 내용을 new로 수정해줘.',headless:false,permissionMode:'ask',
      sequence:[[['write_file',{path:'a.txt',content:'new'}]],'거절되었습니다.','거절되었습니다.'],
      onEvent(e,d,input){
        if(e==='approval_required'){
          approval=d.approvalId;
          setTimeout(()=>input.enqueue({text:status}),10);
        }
        if(e==='persistent_input'){
          before=fs.readFileSync(file,'utf8');
          accepted=resolveApproval(approval,'reject');
        }
      }});
    assert.equal(before,'old');
    assert.equal(accepted?.ok,true);
    assert.match(r.input.delivered[0].reply,/승인/);
    assert.equal(fs.readFileSync(file,'utf8'),'old');
    assert.equal(r.all('tool_result')[0].status,'rejected');
  });
  await t.test('승인 전 정정하면 이전 승인이 새 지시에 적용되지 않음',async()=>{
    const file=path.join(workspacePath,'a.txt');
    fs.writeFileSync(file,'old');
    const approvals=[], deferred=[];
    const r=await run({goal:'a.txt 파일의 내용을 new로 수정해줘.',headless:false,permissionMode:'ask',persistentMode:true,
      sequence:[[['write_file',{path:'a.txt',content:'new'}]],[['write_file',{path:'a.txt',content:'green'}]],'거절되었습니다.','거절되었습니다.'],
      onEvent(e,d,input){
        if(e==='tool_result'&&d.meta?.deferred)deferred.push(input.data.state.inFlight);
        if(e!=='approval_required')return;
        approvals.push(d.approvalId);
        setTimeout(()=>{
          if(approvals.length===1)input.enqueue({text:'정정: new 말고 green'});
          resolveApproval(d.approvalId,approvals.length===1?'approve':'reject');
        },15);
      }});
    assert.equal(new Set(approvals).size,2);
    assert.deepEqual(deferred,[undefined]);
    assert.equal(r.all('tool_result')[0].meta?.deferred,true);
    assert.equal(fs.readFileSync(file,'utf8'),'old');
  });
  if(process.platform==='win32')for(const persistentMode of [false,true])await t.test((persistentMode?'Persistent':'일반')+' · PowerShell 실행 중 상태·설명 답변과 원래 작업 완료',async()=>{
    const log=path.join(workspacePath,'steer.log');
    fs.writeFileSync(log,'begin\n');
    const cmd='Get-Content -Path steer.log -Wait | Select-Object -First 2';
    const reply='현재 단계는 명령의 결과를 확인하기 위한 단계입니다.';
    const r=await run({persistentMode,permissionMode:'full-auto',
      sequence:[[['run_powershell',{command:cmd,timeout_seconds:7}]],reply,
        ...(persistentMode?[[['update_plan',{steps:[{title:'명령 실행 결과 확인',status:'done'}]}]]]:[]),
        '실행 결과를 확인했습니다.','REVIEW_PASS'],
      onEvent(e,d,input){
        if(e==='tool_start'&&d.name==='run_powershell')setTimeout(()=>{
          input.enqueue({text:status,immediate:true});
          input.enqueue({text:question});
        },300);
        if(e==='persistent_input'&&d.inputs.length===2)fs.appendFileSync(log,'finished\n');
      }});
    const items=r.input.delivered;
    assert.equal(items.length,2);
    assert.match(items[0].reply,/PowerShell/);
    assert.equal(items[1].reply,reply);
    assert.equal(r.requests[1].tools,undefined);
    assert.ok(!JSON.stringify(r.requests[1]).includes(cmd));
    assert.equal(r.done.usage.nested_calls,1);
    const tool=r.all('tool_result')[0];
    assert.equal(tool.meta.exitCode,0);
    assert.match(tool.output,/finished/);
    assert.ok(r.events.findLastIndex(([e])=>e==='persistent_input')<r.events.findIndex(([e])=>e==='tool_result'));
    const messages=r.requests[2].messages;
    assert.equal(messages.findIndex(m=>m.role==='tool'),messages.findIndex(m=>m.tool_calls)+1);
    assert.equal(messages.filter(m=>String(m.content).includes(question)).length,1);
    assert.equal(messageViews({id:'m',role:'assistant',directives:items})[3].text,reply);
    assert.equal(r.done.aborted,false);
  });
  if(process.platform==='win32')for(const withStatus of [false,true])await t.test('실행 중 정정은 현재 명령을 끝내고 같은 묶음의 다음 호출을 보류'+(withStatus?' · 진행 질문 혼합':''),async()=>{
    const log=path.join(workspacePath,'pending.log');
    fs.writeFileSync(log,'started\n');
    const command='Get-Content -Path pending.log -Wait | Select-Object -First 2';
    const change='정정: 다음 파일 조회는 취소하고 결과만 설명해줘.';
    const ids=[];
    const r=await run({permissionMode:'full-auto',sequence:[
      [['run_powershell',{command,timeout_seconds:7}],['read_file',{path:'a.txt'}]],
      '첫 명령 결과를 확인했습니다.','첫 명령 결과입니다.'],
      onEvent(e,d,input){
        if(e==='tool_start'&&d.name==='run_powershell')setTimeout(()=>{
          ids.push(input.enqueue({text:change}));
          if(withStatus)ids.push(input.enqueue({text:status}));
          else fs.appendFileSync(log,'completed\n');
        },350);
        if(withStatus&&e==='persistent_input')fs.appendFileSync(log,'completed\n');
      }});
    assert.deepEqual(r.all('persistent_input').flatMap(d=>d.applied),ids);
    assert.deepEqual(r.all('tool_start').map(t=>t.name),['run_powershell']);
    assert.equal(r.all('tool_result')[0].meta?.exitCode,0);
    assert.match(r.all('tool_result')[0].output,/completed/);
    const messages=r.requests[1].messages;
    assert.deepEqual(messages.filter(m=>m.role==='tool').map(m=>m.tool_call_id),['c_1_0','c_1_1']);
    const at=messages.findIndex(m=>String(m.content).includes(change));
    assert.ok(at>messages.findLastIndex(m=>m.role==='tool'));
    if(withStatus){
      assert.equal(messages.filter(m=>String(m.content).includes(status)).length,1);
      assert.ok(String(messages[at+1].content).includes(status));
      assert.match(r.input.delivered[1].reply,/PowerShell/);
      assert.equal(r.input.pending,false);
    }
  });
  await t.test('테스트 중 정정·질문 교차 시 이전 지시의 답변과 다음 작업을 각각 한 번만 전달',async()=>{
    const inbox=openJob({}), published=[], snapshots=[];
    const ctx={inbox,signal:AbortSignal.timeout(4000),model:'mock',snapshot:()=>({steps:[]}),
      canAsk:async()=>true,charge:()=>{},publish:(item,prefix)=>published.push(...prefix,item)};
    const items=['무료 배송 기준을 120으로 정정해 줘.','지금 무료 배송 기준으로 요청한 금액은 얼마인가요?',
      '기본 배송비를 7 USD로 바꿔 줘.',status,'지금 요청한 기본 배송비가 얼마야?'];
    setup(['120입니다.','7 USD입니다.'],body=>{
      snapshots.push(JSON.parse(body.messages[1].content).snapshot);
      assert.equal(body.tools,undefined);
    });
    await whileBusy(ctx,'tool','run_tests',async()=>{
      const ids=items.map(text=>inbox.enqueue({text}));
      await delay(100);
      assert.deepEqual(published.map(x=>x.id),ids);
      assert.deepEqual(snapshots.map(s=>s.updates),[[items[0]],[items[0],items[2]]]);
      assert.ok(snapshots.every(s=>s.pendingChanges));
      assert.equal(published[1].reply,'120입니다.');
      assert.match(published[3].reply,/테스트 실행/);
      assert.equal(published[4].reply,'7 USD입니다.');
      assert.equal(inbox.waitingInputs.length,0);
      assert.equal(inbox.pending,true);
      assert.equal(inbox.interruptsWait,true);
      assert.deepEqual(inbox.withdraw(ids[0]),[]);
    });
    for(const job of [openJob({restored:structuredClone(inbox.data)}),inbox]){
      assert.ok(job.pending);
      const last=job.enqueue({text:'영수증도 검사해 줘.'});
      assert.deepEqual(job.queued.map(d=>d.id),[last]);
      assert.deepEqual(job.take().map(d=>d.id),[...published.map(d=>d.id),last]);
      assert.equal(job.pending,false);
      assert.deepEqual(job.take(),[]);
    }
  });
  await t.test('답변 중 앞선 지시를 회수하면 이전 금액 답변을 폐기하고 다시 판단',async()=>{
    const inbox=openJob({}),published=[],signal=AbortSignal.timeout(3000);
    const ctx={inbox,signal,model:'mock',snapshot:()=>({steps:[]}),canAsk:async()=>true,
      charge:()=>{},publish:d=>published.push(d.reply)};
    let old;
    setup(['기존 기준입니다.'],(body,signal,n)=>{
      if(n===1){old=signal;return stream({visible:true,signal})}
    });
    await whileBusy(ctx,'tool','run_tests',async()=>{
      const id=inbox.enqueue({text:'120으로 정정.'});
      inbox.enqueue({text:question});
      await delay(40);
      assert.equal(inbox.withdraw(id)[0].id,id);
      await delay(110);
      assert.equal(old.aborted,true);
      assert.deepEqual(published,['기존 기준입니다.']);
      assert.equal(inbox.pending,false);
    });
  });
  await t.test('첨부와 외부 보고를 건너뛰지 않으며 저장 실패 시 혼합 전달을 전부 복구',async()=>{
    for(const barrier of [{origin:'event'},{files:[{name:'a.txt'}]}]){
      const inbox=openJob({});
      inbox.enqueue({text:'자료',...barrier});
      inbox.enqueue({text:status});
      await whileBusy({inbox,signal:AbortSignal.timeout(1000)},'tool','run_tests',()=>delay(5));
      assert.equal(inbox.delivered.length,0);
      assert.equal(inbox.take().length,2);
    }
    const inbox=openJob({});
    inbox.enqueue({text:'120으로 정정'});
    inbox.enqueue({text:status});
    const [first,second]=inbox.queued;
    inbox.save=()=>{throw Error('disk')};
    assert.throws(()=>inbox.answer(second,'reply',[first]),/disk/);
    assert.equal(inbox.needsApply,false);
    assert.equal(second.reply,undefined);
    assert.equal(inbox.queued.length,2);
  });
  for(const mode of ['cancel','finish','stop','defer','error'])await t.test('별도 응답 수명과 중복 방지 · '+mode,async()=>{
    const inbox=openJob({}),ctrl=new AbortController(),published=[];
    const ctx={inbox,signal:ctrl.signal,model:'mock',snapshot:()=>({steps:[]}),
      canAsk:async()=>true,charge:()=>{},publish:item=>published.push(item.id)};
    let side;
    setup(['DEFER'],(body,signal)=>{
      side=signal;
      if(mode==='error')throw Error('offline');
      if(mode!=='defer')return stream({visible:true,signal});
    });
    const id=inbox.enqueue({text:question});
    await whileBusy(ctx,'tool','run_tests',async()=>{
      await delay(40);
      if(mode==='cancel')assert.equal(inbox.withdraw(id)[0].id,id);
      if(mode==='stop')ctrl.abort();
    });
    await delay(20);
    assert.deepEqual(published,[]);
    assert.equal(inbox.pending,mode!=='cancel');
    if(!['error','defer'].includes(mode))assert.equal(side.aborted,true);
    if(inbox.pending)assert.deepEqual(inbox.take().map(d=>d.id),[id]);
    assert.equal(inbox.stage,undefined);
  });
}
