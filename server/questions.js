import { randomUUID } from 'node:crypto';

const item = {
  question: { type: 'string', minLength: 1, maxLength: 400 },
  options: { type: 'array', minItems: 2, maxItems: 6, items: { type: 'string', minLength: 1, maxLength: 240 } },
  recommendedOption: { type: 'integer', minimum: 0, maximum: 5, description: 'Zero-based index of your recommended reversible option.' },
  recommendationReason: { type: 'string', minLength: 1, maxLength: 320, description: 'Brief user-facing benefit or tradeoff.' },
  allowMultiple: { type: 'boolean' },
};
export const askUserTool = { type: 'function', function: {
  name: 'ask_user',
  description: 'Ask for a material user preference in a live form, in the user’s language. Supply question, options, recommendedOption (zero based), recommendationReason, or group related questions in questions. Never ask for secrets, authorization or approval. The app adds custom input and automatic choice.',
  parameters: { type: 'object', additionalProperties: false, properties: {
    ...item,
    questions: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'object', properties: item,
      required: ['question','options','recommendedOption','recommendationReason'], additionalProperties: false } },
    importance: { type: 'string', enum: ['preference','design','normal','architecture','critical'] },
    timeoutSeconds: { type: 'integer', minimum: 5, maximum: 3600 },
    canContinueWorking: { type: 'boolean', description: 'True only for independent preparation while waiting, e.g. inspecting files, planning, testing or common implementation.' },
    independentFiles: { type:'array', maxItems:12, items:{type:'string',minLength:1,maxLength:500},
      description:'Optional exact workspace-relative files for implementation explicitly requested and identical for every option. Never include files affected by the answer.' },
    action: { type: 'string', enum: ['ask','wait','withdraw'], description: 'Default ask. For a pending question use wait, or withdraw with a reason if new evidence made it unnecessary.' },
    reason: { type: 'string', maxLength: 300 },
  } },
} };

export function questionInstructions(settings) {
  return [
    'Use ask_user for consequential unclear preferences or when the user requests a choice form. Check existing answers and project context first. Bundle related choices. Do not repeat a question, ask about routine details, ask for credentials or use choices to authorize an action.',
    'A timeout or delegation is only a recommendation within existing permissions. Always respect later instructions. Never use the form to bypass approvals or guess missing facts. If no safe recommendation exists, explain the blocker.',
    'When reporting a choice use the recorded selectionBy. Only a direct manual answer is a user selection. A delegated, timed-out or autonomous recommendation was chosen by the agent, never by the user.',
    settings.askUserFrequency==='rare' ? 'Ask only if the task would otherwise be blocked or the user explicitly requests a question.' :
      settings.askUserFrequency==='proactive' ? 'Offer a choice for meaningful tradeoffs in scope, design and architecture.' : 'Ask only when different answers materially affect the result.',
    settings.askUserContinue!==false ? 'Set canContinueWorking=true for independent work. Until answered, inspect files, plan, run existing checks or implement only the declared independentFiles common to every choice. Respect all approval gates. Use wait once dependent. Do not poll.' : '',
  ].join(' ');
}

const pending = new Map();
const subscribers = new Set();
const epoch = randomUUID();
let seq = 0;
export const questionSnapshot = () => ({ epoch, seq, now: Date.now(), questions: [...pending.values()].map(e=>e.form) });
export function subscribeQuestions(listener) {
  subscribers.add(listener);
  listener(questionSnapshot());
  return () => subscribers.delete(listener);
}
function broadcast(closed) {
  seq++;
  const data = { ...questionSnapshot(), closed };
  for (const send of subscribers) {
    try { send(data); } catch { subscribers.delete(send); }
  }
}
const fail = (message, status=400) => { throw Object.assign(Error(message), {status}); };
const clean = (v, max) => typeof v==='string' && v.trim().length<=max ? v.trim() : '';
const norm = s => s.normalize('NFKC').toLowerCase().replace(/[\s?？.!]+/gu,'');
function normalize(args, settings) {
  const items = args.questions ?? [args];
  if (!Array.isArray(items) || !items.length || items.length>4) fail('Supply 1–4 related questions.');
  const result = items.map(q=>{
    const question=clean(q?.question,400), reason=clean(q?.recommendationReason,320);
    const options=Array.isArray(q?.options) ? q.options.map(v=>clean(v,240)) : [];
    if (!question || !reason || options.length<2 || options.length>6 || options.some(v=>!norm(v) || /^(알아서하기|직접입력(?:하기)?|decideforme|chooseforme)$/.test(norm(v))) ||
        new Set(options.map(norm)).size!==options.length || !Number.isInteger(q.recommendedOption) || !options[q.recommendedOption]) {
      fail('Supply question, 2–6 different choices, zero-based recommendedOption and recommendationReason. Do not add automatic or custom choices.');
    }
    return { question, options, recommendedOption:q.recommendedOption, recommendationReason:reason,
      allowMultiple:settings.askUserMultiple!==false && q.allowMultiple===true };
  });
  if (new Set(result.map(q=>norm(q.question))).size!==result.length) fail('Remove duplicate questions.');
  return result;
}

const secondsByType={preference:30,design:60,normal:90,architecture:180,critical:300};
function duration(args, settings) {
  const base=Number(settings.askUserSeconds)||90;
  const importance=Object.hasOwn(secondsByType,args.importance) ? args.importance : 'normal';
  const suggested=settings.askUserAdaptive===false ? base : (args.timeoutSeconds ?? secondsByType[importance]);
  return Math.min(3600,Math.max(5,Math.round(settings.askUserAdaptive===false ? base : suggested*base/90)));
}
function answersFor(form, input, automatic) {
  if (!automatic && (!Array.isArray(input) || input.length!==form.questions.length)) fail('모든 질문에 답해 주세요.');
  return form.questions.map((q,i)=>{
    const a=input?.[i];
    // Retain the exact offered order and the precommitted recommendation.
    // A reviewer cannot reconstruct either from the selected label alone.
    const offered={question:q.question,options:q.options,recommendedOption:q.recommendedOption,allowMultiple:q.allowMultiple};
    if (automatic || a?.auto===true) return { ...offered, selectionBy:'agent',values:[q.options[q.recommendedOption]], recommended:true, reason:q.recommendationReason };
    const indices=a?.indices??[], text=clean(a?.text,2000);
    if (!Array.isArray(indices) || new Set(indices).size!==indices.length ||
        indices.some(n=>!Number.isInteger(n)||!q.options[n]) || (a?.text && !text) || (text && !form.freeText) ||
        (!indices.length && !text) || (!q.allowMultiple && indices.length + Number(!!text)>1)) fail('답변 형식을 확인해 주세요.');
    return { ...offered, selectionBy:'user',values:indices.map(n=>q.options[n]), ...(text?{text}:{}) };
  });
}

// The server owns the clock and settles a question synchronously before any I/O.
export function answerQuestion(id, body) {
  const e=pending.get(id);
  if (!e || e.form.sessionId!==body?.sessionId) fail('이미 처리됐거나 종료된 질문입니다.',409);
  const f=e.form;
  if (f.deadline && f.deadline<=Date.now()) {
    e.finish('timeout');
    fail('대기시간이 끝났습니다.',409);
  }
  if (body.action==='extend') {
    if (!f.deadline || f.deadline!==body.deadline) fail('대기시간이 이미 변경됐습니다.',409);
    f.deadline+=60000;
    e.schedule(); e.save(); broadcast();
  } else if (body.action==='answer') {
    if(Array.isArray(body.answers) && body.answers.length===f.questions.length && body.answers.every(a=>a?.auto===true))e.finish('delegated');
    else e.finish('user',body.answers);
  }
  else if (body.action==='auto') e.finish('delegated');
  else fail('알 수 없는 질문 동작입니다.');
  return questionSnapshot();
}

export function createQuestionFlow({state,sessionId,sessionName,settings,signal,save,notify,park}) {
  let current;
  const history=state.questionHistory??=[];
  function launch(form, restored=false) {
    const {promise,resolve}=Promise.withResolvers();
    let timer;
    const entry=current={form,save,promise,schedule,finish};
    function schedule(){
      clearTimeout(timer);
      if (form.deadline) timer=setTimeout(()=>finish('timeout'),Math.max(0,form.deadline-Date.now()));
    }
    function finish(source,input,reason){
      if(entry.result)return;
      const skipped=source==='withdrawn'||source==='cancelled';
      const attribution={user:'직접 입력·선택한 항목은 사용자, 맡긴 항목은 에이전트가 선택함',
        delegated:'사용자는 결정을 위임함. 선택 주체는 에이전트 (알아서 하기)',
        timeout:'사용자 응답 없음. 선택 주체는 에이전트 (시간 만료)',
        autonomous:'사용자에게 묻지 않음. 선택 주체는 에이전트 (완전 자율 판단)'};
      const fresh=skipped?[]:answersFor(form,input,source!=='user');
      let pos=0;
      const order=state.questionOrder;
      const answers=skipped||!order ? fresh : order.map(a=>a??fresh[pos++]);
      delete state.questionOrder;
      const result={source,attribution:attribution[source],formId:form.id,presented:source!=='autonomous',
        answers,...(reason?{reason}:{})};
      clearTimeout(timer);
      pending.delete(form.id);
      entry.result=result;
      delete state.openQuestion;
      if(!skipped){
        history.push(result);
        state.pendingAnswer=result;
      }
      resolve(result);
      broadcast({id:form.id,source});
      save();
    }
    state.openQuestion=form;
    if (form.deadline && form.deadline<=Date.now()) return finish('timeout');
    if (settings.askUserAutonomous===true) return finish('autonomous');
    pending.set(form.id,entry);
    schedule();
    save();
    broadcast();
    if(!restored)notify(form);
  }
  function start(args,step) {
    if(current)return;
    const questions=normalize(args,settings);
    // Never reinterpret a previous answer using a changed list of choices.
    const previous=questions.map(q=>history.flatMap(h=>h.answers).findLast(a=>
      norm(a.question)===norm(q.question) && a.allowMultiple===q.allowMultiple &&
      a.recommendedOption===q.recommendedOption && a.options?.length===q.options.length &&
      q.options.every((option,i)=>option===a.options[i])));
    if(previous.every(Boolean)) {
      current={result:{source:'previous',answers:previous}};
      return;
    }
    const now=Date.now();
    const form={id:randomUUID(),sessionId,sessionName,step,questions:questions.filter((_,i)=>!previous[i]),
      created:now,deadline:settings.askUserAuto===false ? null : now+duration(args,settings)*1000,
      freeText:settings.askUserFreeText!==false,showRecommendation:settings.askUserRecommend!==false,
      background:settings.askUserContinue!==false && args.canContinueWorking===true,
      independentFiles:(args.independentFiles||[]).filter(p=>!/(?:^|[\\/])\.\.(?:[\\/]|$)|^[/\\]|:/.test(p))};
    if(previous.some(Boolean))state.questionOrder=previous.map(a=>a??null);
    launch(form);
  }
  function close(){current?.finish?.('cancelled');current=null;}
  signal.addEventListener('abort',close,{once:true});
  return {
    get active(){return !!current;},
    get ready(){return !!current?.result;},
    get step(){return current?.form?.step;},
    allows(name,args,step){
      if(['read_file','list_directory','search_files','grep_search','read_output','recall_evidence','tool_search','code_inspect','project_inspect','git_status','artifact_diff','read_earlier_message'].includes(name))return true;
      if(name==='update_plan' && !args.ready_for_approval)return true;
      const f=current?.form;
      if(!f?.background || current.result || step<=f.step)return false;
      if(name==='run_tests' || (name==='apply_edits' && args.preview_only))return true;
      if(!['write_file','edit_file','apply_edits'].includes(name) || args.workspace)return false;
      const targets=name==='apply_edits' ? args.edits?.map(e=>e.path) : [args.path];
      return !!targets?.length && targets.every(p=>f.independentFiles?.includes(p));
    },
    restore(){
      if (state.pendingAnswer)current={result:state.pendingAnswer};
      else if(state.openQuestion)launch(state.openQuestion,true);
    },
    async take() {
      if(!current)fail('There is no outstanding question.');
      const result=current.result || await park(()=>current.promise);
      signal.throwIfAborted();
      delete state.pendingAnswer;
      current=null;
      return result;
    },
    async call(args,step) {
      const action=args.action??'ask';
      if(action==='withdraw'){
        const reason=clean(args.reason,300);
        if(!reason || !current)fail('Withdrawing a pending question requires a reason.');
        current.finish?.('withdrawn',null,reason);
      } else if(action==='ask' && !current) {
        start(args,step);
        if(current.form?.background && !current.result)return {source:'pending',message:'Proceed only with independent preparation. Use ask_user with action wait before dependent work. Do not poll.'};
      }
      return this.take();
    },
    interrupt(){current?.finish?.('withdrawn',null,'New user guidance received.');},
    dispose(){signal.removeEventListener('abort',close);close();},
  };
}
