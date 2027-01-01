// Plan state depends on instructions and structured tool events only.
// Never infer milestones or their completion from private reasoning.
export const livePlanVersion=2;

const planning = new Set(['update_plan','tool_search','ask_user']);
export const workCall = name => !planning.has(name);
// These tools may gather missing evidence even when the initial checklist was
// rejected. The normal tool catalog, argument checks and permissions still apply.
const inspections=new Set(['read_file','list_directory','search_files','grep_search','project_inspect','code_inspect',
  'artifact_diff','git_status','read_output','assert_state','tool_search','recall_evidence']);
export const planInspection=name=>inspections.has(name);

// A plain list of titles carries no evidence about completion. Convert only
// unambiguous rows, atomically, before schema validation and plan merging.
// Do not extract statuses, permissions or actions from prose/checkboxes.
export function normalizePlanRows(args){
  if(!args||typeof args!=='object')return args;
  let out=args;
  for(const field of ['steps','append_steps']){
    const rows=args[field];
    if(!Array.isArray(rows))continue;
    const mapped=[];
    for(let item of rows){
      if(typeof item==='string'){
        const title=item.trim();
        if(!title||title.length>160||/^[\[{]|[\r\n]/.test(title))return args;
        item={title};
      }else if(item&&typeof item==='object'&&!Array.isArray(item)){
        if(!Object.hasOwn(item,'title')&&typeof item.step==='string'&&
          Object.keys(item).every(k=>k==='step'||k==='id'||k==='status')){
          const {step,...rest}=item;
          item={...rest,title:step};
        }
        if(field==='steps'&&item.status==='completed')item={...item,status:'done'};
      }
      if(typeof item?.title!=='string'||!item.title.trim())return args;
      mapped.push(item);
    }
    if(mapped.some((item,i)=>item!==rows[i]))out={...out,[field]:mapped};
  }
  return out;
}

// A single row (or a subset of existing rows) is progress, not a new
// checklist. Merge it in place so omitted investigation/test steps survive.
// A new multi-row revision still goes through the general reconciler.
function mergePartialSteps(previous,incoming){
  if(!incoming.length || incoming.length>=previous.length ||
     previous.some(s=>s.status==='cancelled'))return;
  const byId=new Map(),byTitle=new Map();
  previous.forEach((s,i)=>{
    byId.set(s.id,i);
    byTitle.set(s.title,byTitle.has(s.title)?-1:i);
  });
  const merged=previous.slice(),seen=new Set();
  let active=-1;
  for(const row of incoming){
    let i=byId.get(row.id);
    if(i===undefined||previous[i].title!==row.title)i=byTitle.get(row.title);
    if(i===undefined||i<0||seen.has(i)){
      if(incoming.length!==1)return;
      // An anonymous new row cannot safely rename an existing requirement.
      // If a title is repeated, prefer the row actually in progress.
      i=previous.findIndex(s=>s.title===row.title&&s.status==='in_progress');
      if(i<0)i=previous.findIndex(s=>s.title===row.title&&s.status==='pending');
      if(i<0){
        if(byTitle.has(row.title)&&['done','skipped'].includes(row.status))return previous;
        i=merged.length;
      }
    }
    seen.add(i);
    const old=previous[i];
    if(old?.status==='done'||old?.status==='skipped')continue;
    merged[i]=old?{...row,id:old.id}:row;
    if(row.status==='in_progress'&&active<0)active=i;
  }
  if(active>=0)for(const [i,row]of merged.entries()){
    if(i!==active&&row.status==='in_progress')merged[i]={...row,status:'pending'};
  }
  return merged;
}

// Match an active snapshot by its still-open milestones before falling back
// to an old completed ID. Models often number only their new rows from 1
// again, even after the server has assigned distinct IDs to those rows.
export function reconcileActiveSteps(previous,incoming){
  // The model may send only the newest suffix on every update, reusing
  // both names and IDs from completed work. Keep the verified prefix in
  // its original order, even as the active rows themselves become done.
  const offset=previous.length-incoming.length;
  if(incoming.length && offset>=0 &&
    previous.slice(0,offset).every(s=>s.status==='done'||s.status==='skipped') &&
    incoming.every((s,i)=>previous[offset+i].title===s.title)){
    return [...previous.slice(0,offset),...incoming.map((s,i)=>{
      const before=previous[offset+i];
      return before.status==='done'?before:{...s,id:before.id};
    })];
  }
  const partial=mergePartialSteps(previous,incoming);
  if(partial)return partial;
  const byId=new Map(), open=new Map(), completed=new Map();
  const done=[], used=new Set();
  const add=(index,row)=>{
    const bucket=index.get(row.title);
    if(bucket)bucket.push(row);
    else index.set(row.title,[row]);
  };
  for(const row of previous){
    if(row.status==='done'){
      done.push(row);
      byId.set(row.id,row);
      add(completed,row);
    }else if(row.status==='in_progress'||row.status==='pending')add(open,row);
  }
  const remaining=new Map();
  for(const row of incoming)remaining.set(row.title,(remaining.get(row.title)||0)+1);
  const updated=incoming.map(row=>{
    const count=remaining.get(row.title);
    remaining.set(row.title,count-1);
    const active=open.get(row.title);
    const prior=completed.get(row.title);
    // In a full snapshot consume the completed prefix first. A partial
    // snapshot can contain just the new verification row with the same name.
    if(active?.length && (!prior?.length || count<=active.length || row.status!=='done')){
      const earlier=active.shift();
      return {...row,id:earlier.id};
    }
    let match=prior?.shift();
    if(!match && row.status==='done'){
      const old=byId.get(row.id);
      if(old&&!used.has(old)&&!remaining.get(old.title))match=old;
    }
    if(!match)return row;
    used.add(match);
    return match;
  });
  return [...done.filter(row=>!used.has(row)),...updated];
}

// A user can report a new failure without giving an imperative. Such a
// report invalidates the active diagnosis, never grants a new permission.
// Classify each clause on its own. "It still fails, why?" contains both a
// current observation and a question. A hypothetical failure is not an event.
const resolvedIssue=/(?:문제|이상|오류|버그|에러|결함|실패)(?:가|는|이|은|도)?\s*(?:계속\s*)?(?:없|해결|사라|고쳐|안\s*(?:나|납|떠|뜨|생|발생)|(?:발생|재현|반복)(?:하|되)?지\s*않)|정상\s*(?:작동|동작)(?!하지\s*않)|\b(?:no (?:more )?(?:errors?|issues?|failures?)|(?:bug|error|issue) (?:is |was )?(?:fixed|resolved|gone)|no longer (?:fails?|crashes?|broken))\b/i;
const possibleIssue=/(?:발생|반복|재현|거절|실패|멈추|깨지|오류가?\s*나)\s*(?:하|되|한|된|할|될|했|됐|이)?(?:면|다면|을까|[을를]?\s*경우)|(?:날|할|될|생길|있을)\s*(?:수도?|가능성)|가정하|예시|^(?:if|suppose|imagine|in case)\b/i;
const statusQuestion=/(?:있나요|인가요|했나요|됐나요|하나요|되나요|는지|인지|무슨|설명해|목록)|^(?:왜\s|어떻게|why |what |how |is |did |does |can |could |are )/i;
const repeatedIssue=/(?:여전히|계속|아직도|지속적|무한히|반복|또|다시).{0,72}(?:거절|거부|안\s*(?:돼|되|됨|나와|떠|와|눌|보|열|바뀌)|오류|실패|잘못|틀리|멈|먹통|깨|사라|누락|작동하지)/;
const currentIssue=/(?:결함|버그|오류|에러|장애)\s*(?:보고|제보)|(?:결함|버그|오류|에러|장애|실패)(?:가|이|도|는|를)?\s*(?:또\s*|계속\s*|다시\s*)?(?:발생|반복|재현|뜨|떠|나네|나요|납니다|났|나고|남아|생|이야|예요|입니다)|먹통|무한\s*(?:루프|반복)|멈췄|작동하지\s*않|실패했|거절(?:됩|됐|된다|되는데)|안\s*(?:눌|열려|보여|켜져|저장돼)|깨(?:져요|집니다|졌)/;
const englishIssue=/\b(?:still (?:broken|wrong|failing|not working|fails|crashes|rejected)|(?:crashes|fails|failed|broke|rejected) (?:again|repeatedly)|(?:is |are )?not working|bug report|regression)\b/i;
export function reportsFailure(text){
  const clauses=String(text||'').replace(/\x60\x60\x60[\s\S]*?\x60\x60\x60/g,' ')
    .split(/(?:[,\n.!?？]+(?=\s|$)|지만\s+|\s+(?:but|however)\s+)/iu);
  return clauses.some(line=>{
    const s=line.trim();
    if(!s||resolvedIssue.test(s)||possibleIssue.test(s)||statusQuestion.test(s))return false;
    return repeatedIssue.test(s)||currentIssue.test(s)||englishIssue.test(s);
  });
}

// No new authority. A request to waive an internal verification condition
// cannot satisfy that condition. Genuine user decisions still pause the run.
export function validationApproval(args,goal=''){
  if(!args.ready_for_approval||args.investigation)return false;
  if(/승인|허락|허가|동의|확인받|묻고|물어봐|물어보|대기해|보류해|멈춰|\b(?:approval|approve|permission|consent|confirm|ask first|wait for)\b/i.test(goal))return false;
  const message=[args.title,args.summary,...(Array.isArray(args.steps)?args.steps:[]).map(s=>s?.title)].join(' ');
  if(/관리자|시스템 권한|로그인|인증|배포|결제|삭제|외부 서비스|사용자 선택|\b(?:UAC|administrator|elevation|login|deploy(?:ment)?|payment|delete|OAuth|user decision)\b/i.test(message))return false;
  return /(?:검증|검수|근거|증거|조사|계획 거절|서버 기록|게이트).{0,45}(?:면제|예외|대신 승인|통과로 인정|승인 요청|승인이 필요)|\b(?:waive|override|bypass|approve exception).{0,45}\b(?:verification|review|evidence|validation|investigation)\b/i.test(message);
}
// Correct a narrow class of draft replies only after a server-side evidence
// rejection. The caller checks the live mode, open forms and actual denials.
// Never turn a user decision, OS privilege or deployment gate into permission.
export function misstatesToolApproval(answer,goal){
  if(/승인|허락|허가|동의|묻고|물어봐|물어보|확인받|멈춰|대기해|보류해|\b(?:approve|approval|permission|consent|confirm|ask first|wait for)\b/i.test(goal))return false;
  const t=String(answer||'');
  if(/관리자|시스템 권한|운영체제|로그인|인증|배포|결제|외부 서비스|필요(?:가)?\s*없|필요하지\s*않|승인\s*없이|\b(?:UAC|administrator|elevation|login|deploy|OAuth|EACCES|no approval|without approval)\b/i.test(t))return false;
  if(/(?:검수|검증|오탐|근거|도구 제한|assert_state|false positive|verification|evidence)/i.test(t)&&
     /(?:승인\s*요청|사용자(?:의)?\s*확인(?:을|이)?\s*(?:필요|요청|기다)|승인해\s*주|(?:your|user)\s+(?:approval|confirmation)\s+(?:is\s+)?(?:needed|required))/i.test(t))return true;
  return /(?:사용자|도구|툴|실행|하네스|update[_ ]?plan|조사|작업)\s*(?:의\s*)?(?:실행\s*)?승인(?:을|이|이\s*다시)?\s*(?:필요|요청|기다|대기|거절|거부|받아)|(?:도구|툴|실행|계획|작업)(?:을|를)?\s*승인해\s*주|\b(?:need|require|awaiting|waiting for)(?:s|ed)?\s+(?:the\s+)?(?:your|user|tool)\s+approval\b/i.test(t);
}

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

// Keep diagnosis after short-lived sessions expire. Only fixed categories
// reach usage metrics, never model arguments, reviewer text or file paths.
export function planFailureReason(meta={},output=''){
  if(meta.interruptedByUser)return 'interrupted';
  if(meta.planNotEvaluated||meta.stalledRepeat&&!meta.planRejected)return 'notEvaluated';
  if(meta.planApprovalConflict)return 'approvalConflict';
  if(/^Invalid update_plan\b/.test(output))return 'format';
  if(!meta.planRejected)return 'callError';
  const reason=String(output).replace(/^update_plan rejected: /,'');
  if(/^Missing prior|^First read/.test(reason))return 'missingRead';
  if(/^Trace callers/.test(reason))return 'missingImpact';
  if(/^Inspect the destination|^Missing workspace/.test(reason))return 'missingScope';
  if(/^Source (?:or dependency )?changed|^Dependency changed/.test(reason))return 'staleSource';
  if(/^Review needs/.test(reason))return 'review';
  if(/^no task action/.test(reason))return 'noWork';
  if(/^before multi-step|^include the new instruction/.test(reason))return 'checklist';
  return meta.planIssue==='evidence'?'evidence':meta.planIssue==='verify'?'verify':'format';
}

export function createPlanWatch(saved) {
  const counters={actions:0,since:0,sinceSnapshot:0,...saved};
  // Keep rejection state separate from the reminder cadence. A rejected
  // proposal is not a milestone, and a forced function cannot gather evidence.
  const clearRejection=()=>{
    delete counters.issue;
    delete counters.reason;
    delete counters.repeats;
    delete counters.inspectNext;
  };
  return {
    snapshot:()=>({...counters}),
    clearRejection,
    get evidenceGap(){return counters.issue==='evidence'},
    repeated(issue,reason){return counters.issue===issue&&(!reason||reason===counters.reason)&&counters.repeats>=2},
    takeInspection(){
      if(!counters.inspectNext)return false;
      delete counters.inspectNext;
      return true;
    },
    observe(t) {
      if(t.name==='update_plan'){
        // Unoffered calls and duplicate suppression never reached the plan
        // validator. Do not turn an evidence gap into a formatting error.
        if(t.meta?.planNotEvaluated||t.meta?.stalledRepeat&&!t.meta?.planRejected)return;
        if(t.status==='done'&&!t.meta?.planRejected){
          clearRejection();
          counters.since=0;
          if(t.args?.steps?.length||t.args?.append_steps?.length)counters.sinceSnapshot=0;
        }else if(t.status==='error'){
          const issue=t.meta?.planIssue||'format';
          const reason=t.meta?.planReason;
          counters.repeats=counters.issue===issue&&reason===counters.reason?counters.repeats+1:1;
          counters.issue=issue;
          counters.reason=reason;
          counters.inspectNext=issue==='evidence'&&counters.repeats>=2&&!t.meta?.autoEvidence;
        }
        return;
      }
      if(!workCall(t.name)||t.meta?.interruptedByUser)return;
      if(t.status==='done'&&!t.meta?.duplicateRead&&!t.meta?.noEvidence){
        // One read may lead to further lookups. Do not restore the named
        // choice until a corrected report or a plain checklist is accepted.
        if(counters.issue==='evidence'||counters.issue==='verify'){
          // Reading an unrelated file must not hide a recurring named gap.
          if(counters.issue!=='evidence'||!counters.reason)counters.repeats=0;
          delete counters.inspectNext;
        }else clearRejection();
      }
      counters.actions++;
      counters.since++;
      counters.sinceSnapshot++;
    },
    get actions(){return counters.actions},
    // prepareChecklist reopens a completed plan before any further operation.
    request(plan, {initial,revision,finished,render}) {
      if(counters.issue||plan?.readyForApproval || (finished&&!revision&&!initial))return;
      const provisional=plan?.provisionalFrom!=null;
      const single=plan?.steps?.length===1 && counters.sinceSnapshot>=2;
      if(!initial && !provisional && !revision && !single && counters.since<(plan?8:2))return;
      counters.since=0;
      const hint=initial
        ? 'Before doing any work call update_plan with the complete ordered steps array (at least two objects with title and status). Use separate concrete milestones for each requirement and verification, one in_progress and the others pending. Do not report work as done in advance.'
        : revision && plan?.steps?.length && !provisional && !plan.steps.some(s=>s.status==='cancelled')
        ? 'Call update_plan now to incorporate the new instruction. For additional work use append_steps with just the NEW milestones and verification. For changes to existing milestones send a current title, summary and revised full steps array. Replace superseded targets in the title and remaining steps. Respect the requested update method. Preserve completed work with status "done". Do not use just advance or summary.'
        : provisional || !plan || single || revision
        ? 'Call update_plan now with the whole steps array. Replace temporary placeholders with the actual milestones. Preserve verified completed work, include all remaining requirements, new work and verification. Record only verified results as done. Do not use just advance or summary for this update.'
        : 'Call update_plan now. Advance only after verification. Add newly discovered work with append_steps or revise the whole steps array. If still on the same milestone, report progress with summary.';
      return ['[Live checklist check — automatic, no new permission]',
        initial&&plan?'Register the checklist for the current request. An earlier plan does not cover new work.':render(plan),hint,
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
