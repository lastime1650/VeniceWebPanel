// Only user-authored clauses can define mandatory goals. Checklist proposals
// are explanatory; they never add permissions, erase constraints or prove work.
import path from 'node:path';
import {createHash} from 'node:crypto';
import {requestFiles,requestSentences,editRequest,stoppedTargets} from './agentResults.js';
import {priorCheckpoint} from './checkpoints.js';
import {textFile} from './agentChecks.js';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const canonical=p=>process.platform==='win32'?p.toLowerCase():p;
const same=(a,b)=>canonical(path.resolve(a))===canonical(path.resolve(b));
const json=p=>/\.json$/i.test(p);
const previous=/이어서|앞서|그대로|앞에서|방금|되돌|복원|같은\s*(?:설정|파일)|\b(?:previous|both|same|revert|restore)\b/i;
const restore=/되돌려|돌려놔|원복|복원|\b(?:revert|restore|roll back)\b/i;
const noEdit=/하지\s*(?:마|말|않)|금지|예시|예를 들어|방법|알려줘|(?:^|\s)(?:don't|do not|never|example|how to)\b/i;
const secret=/(?:passw(?:or)?d|secret|token|credential|cookie|private.?key|api.?key|authorization|비밀번호|인증키)/i;
const field=String.raw`([a-zA-Z_\p{L}][\p{L}\p{N}_.-]*)`;
const literal=String.raw`("(?:[^"\\]|\\.)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?|true|false|null)`;
const assignments=[
  new RegExp(String.raw`(?:^|[\s,])[\x60"]?`+field+String.raw`[\x60"]?(?:만|을|를|은|는|이|가)?\s*(?:(?:각각|모두|둘\s*다|전부)\s*)?(?:`+literal+String.raw`\s*(?:대신|말고)\s*)?`+literal+String.raw`(?:으)?로\s*(?:변경|바꾸|바꿔|수정|교체|고쳐|고치|맞춰|정정|저장|설정|조정)`,'gu'),
  new RegExp(String.raw`\b(?:change|set|update|correct|switch)\s+(?:the\s+)?`+field+String.raw`\s+(?:field\s+)?(?:to|=)\s*`+literal+String.raw`(?=$|[\s,;.]|[!?])`,'giu'),
  new RegExp(String.raw`(?:^|[\s,])`+field+String.raw`(?:은|는|이|가)?\s*(?:=|:)?\s*`+literal+String.raw`(?=(?:이?어야|여야)\s*(?:해|함|합니다)|\s*[,，].{1,70}(?:이?어야|여야))`,'gu'),
];
const backField=new RegExp(String.raw`(?:^|[\s,])`+field+String.raw`(?:만|을|를|은|는)?\s*(?:작업|수정|변경|편집)?\s*(?:이전|전|기존|원래|최초|원본)(?:의)?\s*(?:값|상태)?(?:으)?로\s*(?:복원|되돌려|원복|돌려놔)`,'u');
const backEnglish=new RegExp(String.raw`\b(?:restore|revert)\s+(?:the\s+)?`+field+String.raw`\s+(?:(?:field|key)\s+)?(?:in|of|to)\s`,'iu');
function cleanKey(k){
  return k?.replace(/(?:만|을|를|은|는)$/u,'');
}
// Corrections are frequently statements ("depth is 8") rather than edit
// verbs. Match only an already requested key during user steering.
const correction=new RegExp('(?:^|[\\s,])'+field+'\\s*(?:[=:]|은|는|이|가|\\bis\\b|should be)?\\s*'+literal+
  '(?:이야|야|입니다|로|으로)?(?=$|[\\s.,!?])','giu');
function fieldsIn(line,correcting=false){
  const result=[];
  for(const re of correcting?[...assignments,correction]:assignments)for(const m of line.matchAll(re)){
    const key=cleanKey(m[1]);
    const raw=m.at(-1);
    if(re===correction&&(result.some(r=>r.index===m.index)||/^\s*(?:대신|말고|아니라|instead of)/i.test(line.slice(m.index+m[0].length))))continue;
    if(!key||secret.test(key)||/^(?:값|내용|파일|설정|전체|둘|각각|모두|다|두|to|in|the)$/i.test(key))continue;
    try{
      const expected=JSON.parse(raw);
      if(typeof expected==='number'&&(!Number.isFinite(expected)||Number.isInteger(expected)&&!Number.isSafeInteger(expected)))continue;
      if(typeof expected==='string'&&expected.length>512)continue;
      result.push({key,expected,index:m.index,correctionOnly:re===correction});
    }catch{/* Never infer a value from an ambiguous literal. */}
  }
  const back=backField.exec(line)||backEnglish.exec(line);
  if(back&&!secret.test(back[1]))result.push({key:cleanKey(back[1]),restore:true,index:back.index});
  return result.sort((a,b)=>a.index-b.index);
}
function targetsAt(names,line,index){
  const prior=names.filter(n=>n.end<=index);
  if(!prior.length)return names.length===1?[names[0].path]:[];
  let i=prior.length-1;
  while(i>0&&/^(?:와|과|및|하고|,|and|,\s*and)$/i.test(line.slice(prior[i-1].end,prior[i].start).trim()))i--;
  return prior.slice(i).map(n=>n.path);
}
const labels=text=>[...new Set(requestFiles(text).filter(n=>json(n.path)).map(n=>n.path))];
export function buildRequirements(requests,prior,scope,baseGoals,editing,priorState){
  const text=requests.join('\n');
  const records=new Map();
  let last=[];
  for(const [at,request] of requests.entries()){
    const local=labels(request).filter(p=>!scope.protectedFiles.some(f=>canonical(f)===canonical(p)));
    const followup=previous.test(request)&&labels(prior).length===1&&/(?:같은|동일한|same)/i.test(request)&&editRequest(labels(prior)[0]+' '+request);
    const correcting=at>0&&editing&&/정정|대신|말고|아니라|correction|actually|instead/i.test(request);
    const edit=editRequest(request)||followup||correcting;
    for(const line of requestSentences(request)){
      for(const p of stoppedTargets(line,true))records.delete(canonical(p));
      if(!edit||/(?:새로|신규|새 파일|create|new file).{0,40}(?:생성|만들|\.json)/i.test(line)||noEdit.test(line)&&!/(?:대신|말고)\s*\d/.test(line))continue;
      const names=requestFiles(line).filter(f=>json(f.path));
      for(const rule of fieldsIn(line,correcting)){
        const {index,correctionOnly,...property}=rule;
        let paths=targetsAt(names,line,index);
        if(!paths.length&&at>0&&!local.length){
          const candidates=[...records.values()].filter(entry=>entry.fields.some(f=>f.key===property.key));
          if(candidates.length===1)paths=[candidates[0].path];
          else if(candidates.length>1&&!/(?:두\s*파일|둘\s*다|양쪽|모두|전부|각각|\bboth\b|\ball\b)/i.test(request))continue;
          else paths=candidates.length?candidates.map(x=>x.path):last;
        }
        if(!paths.length&&previous.test(request)&&/(?:둘\s*다|두\s*(?:설정|파일)|두\s*개|두곳|\bboth\b)/i.test(request)){
          const pair=labels(prior);
          if(pair.length===2)paths=pair;
        }
        if(!paths.length&&local.length===1)paths=local;
        if(!paths.length&&local.length>1&&/(?:두\s*파일|모두|둘\s*다|\bboth\b)/i.test(line))paths=local;
        if(!paths.length&&previous.test(request)&&/(?:같은|동일한|same)/i.test(request)&&labels(prior).length===1)paths=labels(prior);
        if(!paths.length)continue;
        for(const file of paths){
          if(scope.protectedFiles.some(p=>canonical(p)===canonical(file)))continue;
          const id=canonical(file);
          const entry=records.get(id)||{path:file,fields:[],preserveOthers:false};
          if(correctionOnly&&!entry.fields.some(f=>f.key===property.key))continue;
          last=paths;
          entry.fields=entry.fields.filter(f=>f.key!==property.key);
          entry.fields.push(property);
          if(/(?:만\s*(?:각각\s*)?(?:-?\d|["']|작업|기존|이전)|나머지|유지|건드리지|그 외|보존|다른\s*(?:값|필드|키)|\bonly\b|preserve (?:all|other)|leave .* unchanged)/i.test(request))entry.preserveOthers=true;
          records.set(id,entry);
        }
      }
    }
  }
  const structured=[...records.values()];
  editing=editing||structured.length>0;
  for(const r of structured){
    const old=priorState?.structured?.find(x=>canonical(x.path)===canonical(r.path));
    if(old&&digest(old.fields.map(f=>f.key).sort())===digest(r.fields.map(f=>f.key).sort())){
      r.original=old.original;
      r.history=old.history;
    }
  }
  const goals=baseGoals.filter(g=>!records.has(canonical(g.path))||g.check!=='changed');
  for(const r of structured)goals.push({path:r.path,check:'fields'});
  const tests=scope.needTests;
  let runtime=false;
  for(const instruction of requests.flatMap(requestSentences)){
    // Strip only the test invocation. Preserve any separate request to
    // launch the application, even when it occurs in the same sentence.
    const line=instruction.replace(/\.(?:py|[cm]?[jt]sx?)['"\x60]?(?:을|를)?\s*(?:unittest|pytest|vitest|jest|node\s+--test)(?:으)?로\s*(?:실행|검증|돌려)/gi,' ')
      .replace(/\b(?:run|execute)\s+node\s+--test\b/gi,' ')
      // Contrasting levels of proof is not a request to run the program.
      // Keep any separate imperative to launch it in the same sentence.
      .replace(/(?:실행|기동|런타임)\s*(?:검증|검사|결과|확인)?(?:을|를|의)?\s*(?:차이|구분|구별)/g,' ');
    if(/(?:프로그램|앱|서버|앱을|모듈|스크립트|바이너리|\.m?js|\.py|\.exe).{0,30}(?:실행|기동|띄워)|런타임\s*검증|\b(?:run|launch|start|execute)\s+(?:the\s+)?(?:app|program|server|module|script|binary|node\b)|\bruntime verification\b/i.test(line)&&
      !/(?:실행|기동)\s*(?:방법|여부)|how to |테스트|run_tests|\.test\./i.test(line)){
      runtime=!/실행(?:하거나\s*(?:편집|수정|변경))?하지\s*(?:마|말)|실행\s*금지|(?:do not|don't|never)\s+(?:run|execute|launch)\b/i.test(line);
    }
  }
  const diagnostic=/(?:타입\s*(?:검사|체크)|type.?check|tsc\b|project_inspect.{0,32}diagnostic)/i.test(text);
  // Only disambiguate a request for the saved result. A caller's observable
  // behaviour, data at runtime or a requested test always needs its own proof.
  const behavior=/(?:실행|런타임|기동|띄워|동작|작동|렌더|구동|출력|표시|화면|부팅|적용됐|반영됐|실사용|접속|호출해|호출하|응답|작업\s*결과물|\b(?:ui|ux|run|execute|start|launch|runtime|output|behaviou?r|response|display|render|invoke|browser|end.to.end|e2e|works?|working|integration)\b)/i.test(text);
  const savedData=structured.length>0&&goals.every(g=>g.check==='fields')&&!runtime&&!tests&&!diagnostic&&!behavior;
  const observation=!editing&&/(?:읽|조회|확인|알려|보고|사실|조사|inspect|read|report|what|whether)/i.test(text);
  const strictAssertions=/(?:assert_state|해시|바이트|sha-?256|byte[s]?|checksum|\bhash\b|[a-f0-9]{64}|파일\s*크기|포함(?:돼|되|하|해)|들어\s*있|반드시\s*포함|문자열|공백까지|글자\s*그대로|문구|금지어|\b(?:contain|contains|literal|substring|verbatim|exact text|must include|not_contains)\b)/i.test(text);
  // A request to locate syntax errors may have findings as its deliverable.
  // A successful build, fix, test or verification still requires clean checks.
  const reportSyntax=observation&&!runtime&&!tests&&!diagnostic&&!editing&&
    /(?:구문|문법)\s*(?:오류|에러|문제|진단)|\b(?:syntax|parse)\s+(?:errors?|issues?|diagnostics?)\b/i.test(text)&&
    /(?:알려|어디|이유|보고|찾아|있는지|\b(?:locate|report|identify|find|where|whether)\b)/i.test(text)&&
    !/(?:오류|문제|에러)\s*(?:가\s*)?없|통과|성공|\b(?:error.free|passes?|clean|no errors?)\b/i.test(text);
  const contract={structured,editing,observation,strictAssertions,diagnostic,tests,runtime,savedData,...(reportSyntax?{reportSyntax}:{}),
    namedConfig:/(?:tsconfig|jsconfig|타입스크립트\s*설정|(?:typescript|javascript)\s*config)/i.test(text),
    negativeConstraint:/없도록|없어야|없음을|남지|제거|삭제|금지|제외|나오지|들어가면|지워|않도록|없게|\b(?:not|never|without|remove|delete|exclude|forbid|absent|avoid)\b/i.test(text),
    restore:editing&&restore.test(text),protectedFiles:scope.protectedFiles,
    literalGoals:goals.filter(g=>g.check==='contains').map(g=>digest(g.expected)),
    targets:goals.map(g=>({path:g.path,check:g.check})),reads:scope.requiredReads};
  if(priorState?.proposed&&priorState.signature===digest(requests))contract.proposed=priorState.proposed;
  contract.signature=digest(requests);
  return {contract,goals};
}
// A missing tool cannot be enabled by approving a checklist. A real access
// denial, elevated privilege, external action or user decision still wins.
export function unavailableCheck(note){
  const t=String(note||'');
  const missing=/(?:도구|툴|함수|세션|셸|쉘|터미널|실행기|환경).{0,60}(?:없|미제공|미노출|비활성|활성화되지|노출되지|제공되지|지원하지|사용할 수 없|불가|0개)|\b(?:shell|tool[s]?|terminal|runner|command|capability|execution)\b.{0,50}\b(?:unavailable|not (?:available|provided|exposed|enabled)|missing|disabled|absent)|\b(?:no|missing|unavailable) (?:\w+ ){0,3}(?:tools?|shell|terminal|runner)\b/is.test(t);
  return missing&&/(?:검증|검수|확인|진단|실행|테스트|런타임|\b(?:check|validation|verification|verify|review|diagnostic|runtime|execute|run|test)\b)/i.test(t);
}
export function planWaitKind(args,goal,policy){
  if(!args.ready_for_approval||!policy)return;
  if(policy.planMode||policy.permissionMode!=='full-auto'||policy.pendingApproval)return 'approval';
  const note=[args.title,args.summary,...(Array.isArray(args.steps)?args.steps:[]).map(s=>s?.title)].join(' ');
  if(/승인|허락|허가|동의|먼저\s*물어|물어봐|확인받|대기해|보류해|멈춰|승낙|중단|진행하지\s*마|\b(?:approval|approve|permission|consent|confirm|ask first|wait for|stop|hold)\b/i.test(goal)||
    /인증|관리자|로그인|인허가|배포|삭제|결제|과금|공개|게시|외부\s*전송|초기화|포맷|허가|허락|위험|동의|접근\s*거부|권한\s*(?:거부|거절|상승|승격|부족)|(?:시스템|파일|OS|접근|쓰기|보안)\s*권한|\b(?:administrator|login|credentials?|oauth|consent|deploy|publish|transfer|delete|payment|destructive|elevation|UAC|EACCES|EPERM|access denied|permission denied|sudo)\b/i.test(goal+' '+note)||
    /권한|\bpermissions?\b/i.test(goal))return 'approval';
  if(/사용자 선택|선호|선택 필요|어느 쪽|\b(?:preference|choose|user decision)\b/i.test(note))return 'decision';
  if(unavailableCheck(note))return 'evidence';
  if(/권한|\bpermissions?\b/i.test(note))return 'approval';
  if(/(?:근거|증거|검증|검수|오탐|런타임|미확인|조사 부족|환경 제약|도구 제한|진단|테스트 불가|재확인|실행 실패|assert_state|\b(?:verification|evidence|validation|diagnostics?|runtime|unavailable|failed check|false positive)\b)/i.test(note))return 'evidence';
  return 'approval';
}
export function proposeChecks(c,items){
  if(!c||!Array.isArray(items))return;
  const targets=new Set(c.targets.map(x=>canonical(x.path)));
  c.proposed=items.filter(i=>typeof i?.target==='string'&&targets.has(canonical(i.target))&&
    typeof i.condition==='string'&&i.condition.trim()&&!secret.test(i.condition))
    .map(i=>({target:i.target,condition:i.condition.trim().slice(0,512)}));
}
export function requirementView(c){
  if(!c)return;
  const {structured,targets,protectedFiles,reads,runtime,tests,diagnostic,proposed}=c;
  const fields=structured.map(({path,fields,preserveOthers,history})=>({path,fields,preserveOthers,history}));
  return {type:c.editing?'edit':c.observation?'inspect':'other',targets,fields,protectedFiles,reads,
    ...(c.savedData?{resultScope:'saved fields, preservation and requested usage trace. Re-read the actual saved data. Do not infer a runtime requirement solely from "actual result" or from a proposed check. Only claim execution with direct evidence.'}:{}),
    requiredTests:tests,explicitRuntime:runtime,explicitTypecheck:diagnostic,...(proposed?.length?{proposed}:{})};
}

export const verificationPolicy=[
  'requirements describes the current task. User instructions prevail. Proposed plan checks are not proof or authorization.',
  'For data/config edits verify the saved values, preserved fields and usage path. Do not demand launching consumers solely to verify saved data. For behavior, explicit runtime requests, tests or UI effects require appropriate direct evidence.',
  'Do not invent additional requirements. Distinguish an unavailable optional check from a failed required one. Never claim execution from static evidence. Report limitations.',
  'A verified historical field proves only its previous value. Compare against fresh current observations. Never treat a checkpoint as proof of present success.'
].join(' ');

function readKey(obj,key){
  let x=obj;
  for(const k of key.split('.')){
    if(!x||typeof x!=='object'||!Object.hasOwn(x,k))return;
    x=x[k];
  }
  return x;
}
function remainder(data,fields){
  const clean=structuredClone(data);
  for(const {key} of fields){
    const parts=key.split('.'),last=parts.pop();
    const parent=parts.length?readKey(clean,parts.join('.')):clean;
    if(parent&&typeof parent==='object'&&Object.hasOwn(parent,last))delete parent[last];
  }
  const normalized=v=>Array.isArray(v)?v.map(normalized):v&&typeof v==='object'?
    Object.fromEntries(Object.keys(v).sort().map(k=>[k,normalized(v[k])])):v;
  return digest(normalized(clean));
}
const parse=text=>JSON.parse(text.replace(/^\uFEFF/,''));
export async function observeContractRead(state,meta,{sessionId,earlier,signal}){
  const c=state.contract;
  if(!c||!meta?.sha256||!meta.path||!state.workspace||meta.duplicateRead||meta.noEvidence)return;
  const root=state.workspace;
  if(meta.workspace&&!same(root,meta.workspace))return;
  const item=c.structured.find(x=>same(path.resolve(root,x.path),path.resolve(root,meta.path)));
  if(!item)return;
  try{
    const file=await textFile(root,item.path,2*1024*1024);
    if(file.info.sha256!==meta.sha256)return;
    const data=parse(file.text);
    const written=Object.values(state.latestFiles||{}).some(x=>same(path.resolve(x.workspace,x.path),path.resolve(root,item.path))&&!x.unchanged);
    if(!written)item.original={hash:meta.sha256,remainder:remainder(data,item.fields)};
    if(!item.fields.some(f=>f.restore)||item.history)return;
    const visible=earlier.map(m=>m.content.slice(0,72).trim());
    const old=await priorCheckpoint(sessionId,root,item.path,visible,signal);
    if(!old)return;
    const before=parse(old.text);
    const fields=[];
    for(const f of item.fields.filter(f=>f.restore)){
      if(secret.test(f.key))return;
      const value=readKey(before,f.key);
      if(value===undefined||value!==null&&typeof value==='object'||typeof value==='string'&&value.length>256)return;
      fields.push({key:f.key,value});
    }
    item.history={source:'verified pre-change checkpoint',beforeHash:old.before,afterHash:old.after,at:old.at,fields};
    return item.history;
  }catch{signal?.throwIfAborted()}
}

// Independent equality check for a field, including idempotent requests.
// A substring in some other field, version or file cannot satisfy the goal.
export async function checkFields(state,goal,written,observed,signal){
  const item=state.contract?.structured?.find(x=>x.path===goal.path);
  if(!item||!item.original)return '대상 원본을 먼저 읽어야 합니다';
  try{
    signal?.throwIfAborted();
    const file=await textFile(state.workspace,item.path,2*1024*1024);
    if(file.info.sha256!==(written?written.expected:observed))return '최신 변경 결과 확인 필요';
    const data=parse(file.text);
    for(const f of item.fields){
      const expected=f.restore?item.history?.fields.find(x=>x.key===f.key)?.value:f.expected;
      if(expected===undefined)return '복원할 원본 값 확인 필요 · '+f.key;
      if(readKey(data,f.key)!==expected)return '지정한 필드값 불일치 · '+f.key;
    }
    if(item.preserveOthers&&remainder(data,item.fields)!==item.original.remainder)return '보존 대상 필드 변경됨';
    return null;
  }catch{signal?.throwIfAborted();return '구조 또는 파일 판독 실패'}
}
