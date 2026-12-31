// Plan state depends on instructions and structured tool events only.
// Never infer milestones or their completion from private reasoning.
const planning = new Set(['update_plan','tool_search','ask_user']);
export const workCall = name => !planning.has(name);

export function needsInitialPlan(text, {requestedChange,needsTests,fileGoals}) {
  const t=String(text||'').trim();
  if (!t) return false;
  const numbered=(t.match(/(?:^|\n)\s*(?:\d+[.)]|[-*])\s+/g)||[]).length;
  const request=/(?:해\s*줘|해주세요|해\s*주세요|하자|하세요|진행|만들어|부탁|\b(?:please|implement|create|perform|run|build|fix|update|edit|write|read|inspect)\b)/i.test(t);
  if (!requestedChange && (!request || /(?:방법|설명|무슨 뜻|어떻게|진행 상황|\bhow (?:can|do|to)|\bexplain\b)/i.test(t))) return false;
  if (numbered>=2 || /(?:여러\s*단계|단계별로|순서대로|각각|multi[- ]step|step by step|in order)/i.test(t)) return true;
  if (requestedChange && (needsTests || new Set(fileGoals.map(f=>f.path)).size>1)) return true;
  const actions=t.replace(/[\w-]+\.[a-z0-9]+/gi,'')
    .replace(/(?:수정|변경|편집|삭제)하지\s*(?:말고|마)/g,'')
    .replace(/(?:수정|변경)\s*(?:이력|사항)/g,'');
  const verbs=actions.match(/(?:분석|조사|확인|검토|검사|수정|변경|개선|구현|추가|저장|생성|정리|비교|검증|테스트|실행|작성|점검|읽고|읽어|만들|고쳐|바꿔)|\b(?:read|inspect|analyze|edit|change|create|write|build|implement|fix|check|compare|run|test|verify|validate|save|update)\b/gi);
  if(!requestedChange && !needsTests && /^(?:읽고|읽어|read)$/i.test(verbs?.[0]) &&
    verbs.length===2 && /^(분석|정리|확인|analyze|check)$/i.test(verbs[1]))return false;
  return (verbs?.length||0)>=2 && /(?:하고|한\s*뒤|한\s*후|해서|고\s|다음|,|\n|\b(?:and|then|after|before)\b)/i.test(actions);
}

export function createPlanWatch(saved) {
  const counters={actions:0,since:0,sinceSnapshot:0,...saved};
  return {
    snapshot:()=>({...counters}),
    observe(t) {
      if(t.name==='update_plan'){
        if(t.status==='done'&&!t.meta?.planRejected){
          counters.since=0;
          if(t.args?.steps?.length||t.args?.append_steps?.length)counters.sinceSnapshot=0;
        }
        return;
      }
      if(!workCall(t.name)||t.meta?.interruptedByUser)return;
      counters.actions++;
      counters.since++;
      counters.sinceSnapshot++;
    },
    get actions(){return counters.actions},
    // prepareChecklist reopens a completed plan before any further operation.
    request(plan, {initial,revision,finished,render}) {
      if(plan?.readyForApproval || (finished&&!revision))return;
      const provisional=plan?.provisionalFrom!=null;
      const single=plan?.steps?.length===1 && counters.sinceSnapshot>=2;
      if(!initial && !provisional && !revision && !single && counters.since<(plan?8:2))return;
      counters.since=0;
      const hint=initial
        ? 'Before doing any work call update_plan with the complete ordered steps. Use separate concrete milestones for each requirement and verification, one in_progress and the others pending. Do not report work as done in advance.'
        : revision && plan?.steps?.length && !provisional && !plan.steps.some(s=>s.status==='cancelled')
        ? 'Call update_plan now to incorporate the new instruction. For additional work use append_steps with just the NEW milestones and verification. For changes to existing milestones send the revised full steps array. Respect the requested update method. Preserve completed work. Do not use just advance or summary.'
        : provisional || !plan || single || revision
        ? 'Call update_plan now with the whole steps array. Replace temporary placeholders with the actual milestones. Preserve verified completed work, include all remaining requirements, new work and verification. Record only verified results as done. Do not use just advance or summary for this update.'
        : 'Call update_plan now. Advance only after verification. Add newly discovered work with append_steps or revise the whole steps array. If still on the same milestone, report progress with summary.';
      return ['[Live checklist check — automatic, no new permission]',render(plan),hint,
        'Usually use 3–8 steps in the user’s language. Never repeat a completed action or change scope to fill a plan.'].join('\n');
    },
  };
}

// This temporary view covers only the work actually starting. Its steps are
// replaced by a model snapshot, never closed by a tool success or a timer.
export function provisionalPlan(previous, name, args, goal, korean, batch=false) {
  const prior=previous?.steps||[];
  const path=args?.path||args?.filename||args?.edits?.[0]?.path;
  const target=typeof path==='string'?path.slice(0,90):'';
  const label=korean?(prior.length?'추가 작업':'작업 진행'):(prior.length?'Additional work':'Work in progress');
  const first=label+' · '+name+(target?' · '+target:'');
  const now=new Date().toISOString();
  const titles=[first];
  if(batch)titles.push(korean?'나머지 요청 사항 처리':'Complete remaining requirements');
  titles.push(korean?'요청 결과 검증':'Verify the requested result');
  return {
    ...previous, title:previous?.title||(korean?'작업 계획':'Task plan'),
    provisionalFrom:prior.length, goal:goal.slice(0,12000),
    steps:[...prior,...titles.map((title,i)=>({id:'temp_'+(prior.length+i+1),title,status:i?'pending':'in_progress'}))],
    createdAt:previous?.createdAt||now, updatedAt:now,
  };
}
