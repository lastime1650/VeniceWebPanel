import test from 'node:test';
import assert from 'node:assert/strict';
import {createQuestionFlow,answerQuestion,questionSnapshot,subscribeQuestions} from '../server/questions.js';

const q={question:'어떤 색상을 사용할까요?',options:['청록','보라'],recommendedOption:0,recommendationReason:'기존 배색과 잘 맞아요.'};
function setup(t, settings={},state={}){
  const cancel=new AbortController(), pushes=[];
  const flow=createQuestionFlow({settings,state,sessionId:'s',sessionName:'작업',signal:cancel.signal,save:()=>{},notify:f=>pushes.push(f.id),park:f=>f()});
  t.after(()=>flow.dispose());
  return {flow,state,cancel,pushes};
}
const reply=(form,action,answers)=>answerQuestion(form.id,{sessionId:'s',action,answers,deadline:form.deadline});
const latest=()=>questionSnapshot().questions[0];
test('모든 기기에 질문 전송, 먼저 도착한 응답만 확정, 중복 질문 재사용',async t=>{
  const {flow,pushes}=setup(t);
  const desktop=[],mobile=[];
  t.after(subscribeQuestions(d=>desktop.push(structuredClone(d))));
  const pending=flow.call(q,0);
  const form=latest();
  t.after(subscribeQuestions(d=>mobile.push(structuredClone(d))));
  assert.deepEqual(desktop.at(-1).questions,mobile[0].questions);
  assert.throws(()=>answerQuestion(form.id,{sessionId:'elsewhere',action:'auto'}),{status:409});
  assert.throws(()=>reply(form,'answer',[{indices:[8]}]),{status:400});
  reply(form,'answer',[{indices:[1]}]);
  assert.throws(()=>reply(form,'auto'),{status:409});
  const response=await pending;
  assert.deepEqual(response.answers[0].values,['보라']);
  assert.deepEqual(response.answers[0].options,['청록','보라']);
  assert.equal(response.answers[0].recommendedOption,0);
  assert.equal(response.answers[0].selectionBy,'user');
  assert.equal(response.presented,true);
  assert.equal(mobile.at(-1).closed.source,'user');
  assert.equal(desktop.at(-1).questions.length,0);
  assert.equal((await flow.call(q,1)).source,'previous');
  assert.equal(pushes.length,1);
});
test('서버 시계에서 연장 한 번만 적용, 만료되면 추천안 자동 결정',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:10000});
  const {flow}=setup(t), p=flow.call({...q,importance:'design'},0);
  const first=structuredClone(latest());
  assert.equal(first.deadline-first.created,60000);
  t.mock.timers.tick(30000);
  reply(first,'extend');
  assert.throws(()=>reply(first,'extend'),{status:409});
  t.mock.timers.tick(89999);
  assert.equal(flow.ready,false);
  t.mock.timers.tick(1);
  const a=await p;
  assert.equal(a.source,'timeout');
  assert.equal(a.answers[0].selectionBy,'agent');
  assert.deepEqual(a.answers[0].values,['청록']);
  assert.throws(()=>reply(first,'answer',[{indices:[1]}]),{status:409});
});
test('여러 질문에 복수 선택, 직접 입력, 개별 위임을 한 번에 처리',async t=>{
  const {flow}=setup(t);
  const p=flow.call({questions:[{...q,allowMultiple:true},{...q,question:'제목은?'},{...q,question:'부제는?'}]},0);
  assert.throws(()=>reply(latest(),'answer',[{auto:true}]),{status:400});
  reply(latest(),'answer',[{indices:[0,1],text:'하늘'},{text:'사용자 제목'},{auto:true}]);
  const {answers}=await p;
  assert.deepEqual(answers[0].values,q.options);
  assert.equal(answers[0].text,'하늘');
  assert.equal(answers[1].text,'사용자 제목');
  assert.equal(answers[2].recommended,true);
});
test('사용자 설정으로 자동 선택, 직접 입력, 복수 선택, 추천 표시 제한',async t=>{
  const {flow}=setup(t,{askUserAuto:false,askUserFreeText:false,askUserMultiple:false,askUserRecommend:false,askUserContinue:false});
  const p=flow.call({...q,allowMultiple:true,canContinueWorking:true},0),f=latest();
  assert.equal(f.deadline,null);
  assert.equal(f.background,false);
  assert.equal(f.showRecommendation,false);
  assert.throws(()=>reply(f,'answer',[{indices:[0,1]}]));
  assert.throws(()=>reply(f,'answer',[{text:'제안'}]));
  reply(f,'auto');
  assert.equal((await p).source,'delegated');
});
test('백그라운드 대기, 질문 철회 후 미응답 타이머 해제',async t=>{
  const {flow,state}=setup(t);
  assert.equal((await flow.call({...q,canContinueWorking:true},1)).source,'pending');
  assert.equal((await flow.call({action:'withdraw',reason:'설정 파일에 명시됨'},2)).source,'withdrawn');
  assert.equal(latest(),undefined);
  assert.equal(state.questionHistory.length,0);
});
test('자율 판단은 폼이나 푸시 없이 즉시 적용',async t=>{
  const {flow,pushes}=setup(t,{askUserAutonomous:true});
  const result=await flow.call(q,1);
  assert.equal(result.source,'autonomous');
  assert.equal(result.presented,false);
  assert.equal(result.answers[0].selectionBy,'agent');
  assert.deepEqual(result.answers[0].values,['청록']);
  assert.equal(pushes.length,0);
  assert.equal(latest(),undefined);
});
test('독립 준비는 명시한 경로만 허용하고 답이 도착하면 새 지시를 먼저 반영',async t=>{
  const {flow}=setup(t);
  await flow.call({...q,canContinueWorking:true,independentFiles:['shared.ts','../secret']},1);
  assert.equal(flow.allows('read_file',{},1),true);
  assert.equal(flow.allows('write_file',{path:'shared.ts'},1),false);
  assert.equal(flow.allows('write_file',{path:'shared.ts'},2),true);
  assert.equal(flow.allows('write_file',{path:'../secret'},2),false);
  assert.equal(flow.allows('apply_edits',{edits:[{path:'shared.ts'},{path:'dependent.ts'}]},2),false);
  assert.equal(flow.allows('delete_file',{path:'shared.ts'},2),false);
  assert.equal(flow.allows('run_powershell',{},2),false);
  assert.equal(flow.allows('run_tests',{},2),true);
  reply(latest(),'answer',[{auto:true}]);
  assert.equal(flow.allows('write_file',{path:'shared.ts'},2),false);
  assert.equal((await flow.take()).source,'delegated');
});
test('작업 중지 및 입력 개입 시 대기 해제',async t=>{
  const {flow,cancel}=setup(t);
  const task=flow.call(q,1);
  flow.interrupt();
  assert.equal((await task).source,'withdrawn');
  const p=flow.call(q,2);
  cancel.abort();
  await assert.rejects(p,{name:'AbortError'});
  assert.equal(latest(),undefined);
});
test('저장된 질문의 ID와 마감 시각을 복원하고 종료된 응답은 중복 처리하지 않음',async t=>{
  const {flow,state}=setup(t);
  await flow.call({...q,canContinueWorking:true},1);
  const form=structuredClone(latest()),saved=structuredClone(state);
  flow.dispose();
  const restored=setup(t,{},saved);
  restored.flow.restore();
  assert.deepEqual(latest(),form);
  assert.deepEqual(restored.pushes,[]);
  reply(form,'auto');
  const restart=setup(t,{},structuredClone(saved));
  restart.flow.restore();
  assert.equal((await restart.flow.take()).source,'delegated');
  assert.equal(latest(),undefined);
});
test('선택지가 중복이거나 추천 범위를 벗어난 질문은 열리지 않음',async t=>{
  const {flow}=setup(t);
  for(const arg of [{...q,options:['a','a']},{...q,options:['a','알아서 하기']},{...q,recommendedOption:2},{questions:[q,q]}])await assert.rejects(flow.call(arg,1));
  assert.equal(latest(),undefined);
});
