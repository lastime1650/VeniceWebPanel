import {createHash} from 'node:crypto';
import pathUtils from 'node:path';
import {failedProbe} from './checkRecovery.js';
const keyOf=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');

// Compare *after* running the lookup. Retain full output for the UI, audit,
// reviewer and output pages. Only replace an exact duplicate in the active
// model transcript if the first copy is still there, complete and unchanged.
const repeatableObservations=new Set(['list_directory','search_files','grep_search','project_inspect','code_inspect','artifact_diff']);
export function createObservationIndex(){
  const recent=new Map();
  return (messages,msg,args,meta,output)=>{
    if(!msg||msg.role!=='tool'||messages.at(-1)!==msg||!repeatableObservations.has(msg.name)||
       meta?.noEvidence||meta?.paged||meta?.fileChanged||meta?.truncated||meta?.partial||
       typeof output!=='string'||output.length<512||msg.content!==output)return false;
    const key=keyOf([msg.name,meta?.workspace,meta?.path,meta?.sha256,args]);
    const prior=recent.get(key);
    const earlier=prior&&messages[prior.index];
    if(earlier&&earlier!==msg&&earlier.role==='tool'&&earlier.name===msg.name&&earlier.tool_call_id===prior.id&&
        earlier.content===output){
      msg.content='Fresh result is identical to the complete '+msg.name+' output above (call '+JSON.stringify(prior.id)+'). Reuse that result.';
      return true;
    }
    // Positions and opaque call IDs only. A fold, replacement or eviction
    // loses the optimization, never the original observation.
    recent.delete(key);
    if(recent.size>=64)recent.delete(recent.keys().next().value);
    if(msg.tool_call_id)recent.set(key,{id:msg.tool_call_id,index:messages.length-1});
    return false;
  };
}

// Validate the advertised subset of JSON Schema. Callers run coerceArgs first,
// which only turns unambiguous forms ("3", "true", one string for a list, null
// for an optional field) into the declared type. Anything still mistyped after
// that is rejected here. Workspace tools have separate, versioned validators.
export function validateArgs(schema, value, at = 'arguments') {
  if (!schema || schema === true) return;
  const fail = why => { throw new Error('Invalid ' + at + ': ' + why + '. No action taken.'); };
  const type = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  if (schema.type && ![schema.type].flat().some(t => t === type || (t === 'integer' && Number.isSafeInteger(value)))) fail('expected ' + schema.type);
  if (schema.enum && !schema.enum.includes(value)) fail('not an allowed value');
  if (type === 'object') {
    for (const k of schema.required || []) if (!Object.hasOwn(value, k)) fail('missing ' + k);
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined && !schema.required?.includes(k)) continue;
      const known = Object.hasOwn(schema.properties || {}, k);
      if (!known && schema.additionalProperties === false) fail('unknown field ' + k);
      validateArgs(known ? schema.properties[k] : schema.additionalProperties, v, at + '.' + k);
    }
  } else if (type === 'array') {
    if (value.length < schema.minItems || value.length > schema.maxItems) fail('invalid item count');
    if (schema.items) value.forEach((v,i) => validateArgs(schema.items, v, at + '[' + i + ']'));
  } else if (type === 'number') {
    if (!Number.isFinite(value) || value < schema.minimum || value > schema.maximum) fail('out of range');
  } else if (type === 'string' && (value.length < schema.minLength || value.length > schema.maxLength)) fail('invalid length');
}

// ---------- Argument coercion (all tools, before validation) ----------
// Models differ in how they send arguments: "3" for 3, "true" for true, one
// path for a list, null for "not set". Only those obvious forms are converted;
// the strict validator still rejects everything else.
const fits = (type, v) => type === 'integer' ? Number.isSafeInteger(v)
  : type === 'number' ? typeof v === 'number' && Number.isFinite(v)
  : type === 'array' ? Array.isArray(v)
  : type === 'object' ? v !== null && typeof v === 'object' && !Array.isArray(v)
  : type === 'null' ? v === null : typeof v === type;
function convert(type, v, round) {
  if ((type === 'integer' || type === 'number') && typeof v === 'string' && /^\s*-?\d+(?:\.\d+)?\s*$/.test(v)) {
    const n = Number(v);
    return type === 'number' || Number.isInteger(n) ? n : round ? Math.round(n) : undefined;
  }
  if (type === 'integer' && typeof v === 'number' && Number.isFinite(v)) return round ? Math.round(v) : undefined;
  if (type === 'boolean' && typeof v === 'string' && /^\s*(?:true|false)\s*$/i.test(v)) return v.trim().toLowerCase() === 'true';
  if (type === 'string' && typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (type === 'array' && typeof v === 'string') {
    if (/^\s*\[/.test(v)) { try { const a = JSON.parse(v); if (Array.isArray(a)) return a; } catch {} }
    return [v];
  }
  if (type === 'object' && typeof v === 'string' && /^\s*\{/.test(v)) {
    try { const o = JSON.parse(repairJsonText(v)); if (fits('object', o)) return o; } catch {}
  }
  return undefined;
}
function coerceValue(def, v, round, depth) {
  if (!def || typeof def !== 'object' || v === undefined || depth > 8) return v;
  const types = [def.type].flat().filter(Boolean);
  let out = v;
  if (types.length && !types.some(t => fits(t, v))) {
    for (const t of types) {
      const next = convert(t, v, round);
      if (next !== undefined && fits(t, next)) { out = next; break; }
    }
  }
  if (Array.isArray(out) && def.items && typeof def.items === 'object') out = out.map(item => coerceValue(def.items, item, round, depth + 1));
  else if (fits('object', out) && (def.properties || (def.additionalProperties && typeof def.additionalProperties === 'object'))) coerceArgs(def, out, { round, depth: depth + 1 });
  if (typeof out === 'string' && Array.isArray(def.enum) && !def.enum.includes(out)) {
    const hit = def.enum.find(e => typeof e === 'string' && e.toLowerCase() === out.trim().toLowerCase());
    if (hit !== undefined) out = hit;
  }
  return out;
}
// Mutates and returns args. `round` keeps the browser tools' old behaviour of
// rounding fractional coordinates; elsewhere a fractional integer stays invalid.
export function coerceArgs(schema, args, { round = false, depth = 0 } = {}) {
  if (!schema || typeof schema !== 'object' || !fits('object', args) || depth > 8) return args;
  const props = schema.properties || {};
  const required = new Set(schema.required || []);
  for (const key of Object.keys(args)) {
    const def = Object.hasOwn(props, key) ? props[key]
      : schema.additionalProperties && typeof schema.additionalProperties === 'object' ? schema.additionalProperties : null;
    if (args[key] === null && !required.has(key) && ![def?.type].flat().includes('null')) { delete args[key]; continue; }
    if (def) args[key] = coerceValue(def, args[key], round, depth + 1);
  }
  return args;
}

// Light repair of tool-call JSON: code fences, trailing commas, a double-encoded
// object. Never guesses missing values.
export function repairJsonText(text) {
  let s = String(text ?? '').trim();
  const fence = /^```[\w-]*[ \t]*\r?\n?([\s\S]*?)\r?\n?```$/.exec(s);
  if (fence) s = fence[1].trim();
  let out = '', inString = false, escaped = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      out += c;
      if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; out += c; continue; }
    if (c === ',') {
      let j = i + 1;
      while (j < s.length && /\s/.test(s[j])) j++;
      if (s[j] === '}' || s[j] === ']') continue;
    }
    out += c;
  }
  return out;
}
export function parseToolArguments(raw) {
  if (raw == null || raw === '') return {};
  if (typeof raw === 'object') return raw;
  let value;
  try { value = JSON.parse(raw); } catch (first) {
    const repaired = repairJsonText(raw);
    if (repaired === String(raw).trim()) throw first;
    try { value = JSON.parse(repaired); } catch { throw first; }
  }
  if (typeof value === 'string' && /^\s*\{/.test(value)) {
    try { value = JSON.parse(repairJsonText(value)); } catch {}
  }
  return value;
}

export function resultFailed(meta = {}) {
  return !!((meta.diagnostics>0&&!meta.syntaxFinding) || meta.shellFault || meta.searchFailed || meta.timedOut || meta.aborted || meta.refused || meta.investigationRequired || meta.planRejected || meta.testPassed === false ||
    meta.hooksPassed === false || meta.asserted === false || meta.fileVerified === false || meta.subagentFailed > 0 ||
    (meta.exitCode != null && meta.exitCode !== 0));
}

// A transport success, a checklist and an assertion are different observations.
const normalizedRoot=p=>p?fileKey(pathUtils.resolve(p)):'';
export const assertionKey=(path,args,root='')=>'assert:'+keyOf([normalizedRoot(root),fileKey(pathUtils.normalize(path||'.')),args.check,args.check==='exists'||args.check==='absent'?null:args.expected]);
// Reconcile independent validation commands without changing the
// execution of a script. Unknown syntax, dependencies, paths with quoting,
// side effects and mixed launch/check commands require the original result.
// Persist only digests. Printed markers are never accepted as receipts.
function checkParts(command) {
  if(typeof command!=='string'||command.length>4096)return;
  const parts=command.trim().split(/\s*(?:;|\r?\n)\s*/);
  const check=/^(?:node\s+--(?:check|test)|(?:py(?:\s+-3)?|python3?)\s+-m\s+(?:py_compile|pytest)|pytest)(?:[ \t]+[\w.][\w./\\-]*)+$/;
  if(parts.length>12||!parts.every(s=>check.test(s)))return;
  if(new Set(parts).size!==parts.length)return;
  return parts;
}

function trackShellChecks(work,failures,t,scoped,bad) {
  if(!work)return;
  const m=t.meta||{}, a=t.args||{};
  const actual=t.name==='run_powershell'&&(m.exitCode!=null||m.timedOut||m.aborted);
  const parts=actual&&checkParts(a.command);
  const single=parts?.length===1?scoped(parts[0]):null;
  const groups=work.pendingCommandChecks;
  if(groups)for(const [key,group] of Object.entries(groups)){
    if(!failures[key]){delete groups[key];continue}
    if(m.fileChanged||m.trackedChanges?.length||m.timedOut||m.aborted||
       (actual&&!group.parts.includes(single))||['write_file','edit_file','apply_edits','delete_file','bg_start','run_tests'].includes(t.name)){
      group.passed=[];
      continue;
    }
    if(!single||!group.parts.includes(single))continue;
    group.passed=group.passed.filter(id=>id!==single);
    if(!bad&&t.status==='done'&&!m.noEvidence&&m.exitCode===0)group.passed.push(single);
    if(group.parts.every(id=>group.passed.includes(id))){
      delete failures[key];
      delete groups[key];
    }
  }
  if(parts?.length>1&&bad&&!m.timedOut&&!m.aborted&&!m.fileChanged&&!m.trackedChanges?.length&&m.exitCode>0){
    const key='cmd:'+scoped(a.command);
    // Bound auxiliary data for long runs. Older failures still require
    // an exact rerun if their split receipts have been evicted.
    const pending=work.pendingCommandChecks||={};
    pending[key]={parts:parts.map(scoped),passed:[]};
    const keys=Object.keys(pending);
    if(keys.length>64)delete pending[keys[0]];
  }
}

export function trackChecks(failures,t,workspace='',work,sequence) {
  const m=t.meta||{}, a=t.args||{};
  if(m.notExecuted||m.protectedTarget||m.investigationRequired)return;
  const path=m.path||a.path||'';
  const root=normalizedRoot(m.workspace||a.workspace||workspace);
  const scoped=k=>keyOf([root,k]);
  const bad=t.status==='error'||resultFailed(m);
  const set=(key,label)=>{
    if (bad) failures[key]=label;
    else if(t.status==='done'&&!m.noEvidence)delete failures[key];
  };
  if(t.name==='assert_state'){
    const invalid='assert:invalid:'+scoped([path,a.check]);
    if(work?.contract&&m.invalidAssertion){
      // Invalid arguments do not evaluate a predicate. If the user asked
      // for this kind of check, require a valid successful replacement.
      if(work.contract.strictAssertions)failures[invalid]='유효한 검사 인자 필요 · '+path+' ('+a.check+')';
      return;
    }
    if(!bad&&t.status==='done'&&m.asserted&&!m.noEvidence)delete failures[invalid];
    const check=['exists','absent','contains','not_contains','sha256','bytes'].includes(a.check) ? ' ('+a.check+')' : '';
    const id=assertionKey(path,a,root);
    if(bad||!work?.contract||m.asserted===true)set(id,'assert_state '+path+check);
    if(work?.contract&&m.asserted===false)failedProbe(work,id,root,path,a,m,sequence);
    else if(work?.probes&&!(id in failures))delete work.probes[id];
    // A successful content, digest or size assertion on this exact file
    // also establishes existence after a previously failed preflight.
    if(!bad && t.status==='done' && m.asserted && !m.noEvidence && path &&
        ['contains','not_contains','sha256','bytes'].includes(a.check))
      delete failures[assertionKey(path,{check:'exists'},root)];
  }
  if(t.name==='code_inspect' && a.operation==='diagnostics'&&!m.syntaxFinding)
    set('syntax:'+scoped(path),'code_inspect '+path);
  if(t.name==='run_tests'&&!m.invalidTestSelection){
    const targets=m.tests||a.tests||a.changed||[];
    if(!Array.isArray(targets))return;
    for(const f of targets)set('test:'+scoped(f),'run_tests '+f);
  }
  if(t.name==='run_powershell' && (m.exitCode!=null||m.timedOut||m.aborted))set('cmd:'+scoped(a.command||''),m.shellFault|| (m.timedOut?'PowerShell timeout':'PowerShell exit '+m.exitCode));
  trackShellChecks(work,failures,t,scoped,bad);
  if(t.name==='project_inspect'&&a.operation==='diagnostics'){
    const selection='ts:selector:'+scoped(path)+':';
    if(path&&work?.contract&&!work.contract.namedConfig&&!work.contract.diagnostic&&!a.configs){
      if(m.missingProjectConfig&&a.config){
        failures[selection+keyOf(a.config)]='설정 파일 없음 · '+a.config+' · '+path+' 자동 탐색 진단 필요';
        return;
      }
      if(t.status==='done'&&!bad&&!m.noEvidence&&m.counts?.length&&m.counts.every(r=>r.count===0)){
        if(a.config)delete failures[selection+keyOf(a.config)];
        else for(const id of Object.keys(failures))if(id.startsWith(selection))delete failures[id];
      }
    }
    if(m.invalidProjectSelection&&work?.contract&&!work.contract.diagnostic)return;
    if(m.unsupportedProject&&work?.contract&&!work.contract.diagnostic&&!a.config&&!a.configs?.length)return;
    const rows=m.counts||(Array.isArray(a.configs)?a.configs:[a.config]).map(config=>({config,count:bad?1:0}));
    for(const row of rows){
      const key='ts:'+scoped([row.config||a.config||'default',path]);
      if(row.count)failures[key]='TypeScript '+[row.config,path].filter(Boolean).join(' ');
      else if(t.status==='done'||m.counts)delete failures[key];
    }
  }
  if(t.name==='project_inspect'&&a.operation==='architecture')set('ts:architecture:'+scoped(a.rules||[]),'Architecture');
  if(m.fileChanged||['write_file','edit_file','delete_file','apply_edits'].includes(t.name)){
    for(const f of Array.isArray(a.edits)?a.edits.map(e=>e?.path):[path])set('file:'+scoped(f),'file '+f);
  }
}
// ---------- Action requests and completion claims (no file noun required) ----------
// Conservative on purpose: a question, a how-to, a writing task or a negated
// request is never an action request. "Run"/"check" verbs are not counted.
const KO_ACTION = /(?:고쳐|고치|수정|변경|바꿔|바꾸|추가|삭제|지워|지우|제거|생성|만들어|설치|배포|적용|반영|저장|업데이트|업그레이드|구현|리팩터링|리팩토링|빌드|커밋|푸시|전송|보내|등록|설정|재시작|재부팅|옮겨|이동|복사|해결|패치|마이그레이션|초기화|올려)\s*(?:해\s*(?:줘|주세요|주십시오|줄래|주라|봐|요|라|야|줄\s*수|주실|주시겠)?|하(?:세요|라|자|십시오|도록)|해서|하고|줘|주세요|주십시오|줄래|주라|부탁)/;
const KO_REQUEST_QUESTION = /(?:줄래|줄\s*수\s*있|주실|주시겠|해\s*줄|해\s*봐)/;
const EN_ACTION = /(?:^|[.!;:\n]\s*|\b(?:please|pls|kindly|can you|could you|would you|will you|go ahead and|now|then|and)\s+)(?:fix|change|update|modify|edit|create|add|remove|delete|install|deploy|apply|save|implement|refactor|build|commit|push|send|rename|move|copy|configure|enable|disable|restart|migrate|upgrade|patch|resolve|replace|set\s+up)\b/i;
const STATUS_QUESTION = /^\s*(?:did|have|has|is|are|was|were|do|does|why|how|what|which|where|when|who)\b/i;
const QUESTION_KO = /(?:어떻게|왜|무엇|뭐(?:야|지|예요|에요|가)?|어디|언제|누가|방법|가능(?:해|할까|한가|합니까)|인가요|일까|맞(?:아|나요|습니까)|설명(?:해|하)|알려\s*(?:줘|주세요|줄래)|가르쳐|어때)/;
const NEGATED = /(?:하지\s*마|하지\s*말|하지\s*않|말고는|금지|설명만|검토만|확인만|분석만|계획만|제안만|보기만|\bdo not\b|\bdon't\b|\bwithout (?:changing|editing|touching)\b|\bonly (?:explain|describe|review|check)\b)/i;
const FILE_NOUN = /(?:파일|폴더|문서|코드|프로젝트|저장소|스크립트|앱|[\w가-힣-]\.[a-z][a-z0-9_]{0,15}\b|\b(?:files?|repo|code|project|directory|folder|script)\b)/i;
// In "코드 변경 이력을 분석해줘", 변경 is a noun. Require a request
// ending on the edit verb itself, or a short imperative such as "a.txt 수정".
const KO_FILE_EDIT = /(?:변경|수정|생성|저장|삭제|구현|추가|제거|교체|작성|업데이트|업그레이드|리팩터링|리팩토링|패치)\s*(?:해(?:\s*(?:줘|주|줄|봐|라|요|서)|(?=[\s.!]|$))|하(?:고(?!\s*있)|세요|라|자|십시오|도록)|요청|부탁|진행|후\s|[.!]*$)|(?:고쳐|바꿔|만들어|지워|옮겨|적어|써)\s*(?:줘|주|줄|봐|라|요|서|[.!]*$)|(?:고치|바꾸|지우)(?:고(?!\s*있)|세요|자|기\s*바라)/;
const EN_FILE_EDIT = /(?:^|[\n;:]\s*|\b(?:please|kindly|can you|could you|would you|will you|then|and)\s+)(?:edit|change|write|rewrite|create|save|replace|delete|remove|modify|implement|fix|update|patch|refactor|add|rename)\b/i;
// These verbs express an edit only as a directive. A description of a change,
// a prohibition, a question, and an unrelated read are not edit requests.
const REVISION = /(?:정정|원복|되돌리기|복원|복구|갱신|수정|변경|조정|교체|설정)(?:해(?:줘|주세요|라|서)?|하(?:고|되|세요|자|라))(?=\s|[.!?？,]|$)|(?:되돌려|돌려놔|되돌리되|바꾸되|고치되|맞춰)(?:줘|주세요|라|서)?(?=\s|[.!?？,]|$)|\b(?:restore|revert|roll back|set|correct)\s+(?:the\s+)?(?:file\b|[\w.-]+\s+(?:to|in)\b)/i;
const DESIRED_STATE=/(?:^|\s)[\w가-힣.-]+\s*(?:은|는|=|:)?\s*(?:-?\d+(?:\.\d+)?|true|false|["'][^"']+["'])(?:이?어야|여야)\s*(?:해|합니다|함)(?:[.!]|$)/i;
function revisionRequest(line) {
  if (/(?:하지\s*마|하지\s*말|금지|말고|예시|예를\s*들|왜\s|방법|알려\s*줘|확인만|설명|검토만|if\s+you|example|whether)/i.test(line))return false;
  return REVISION.test(line)||DESIRED_STATE.test(line)||
    /(?:고쳐|바꿔|교체해|수정해)\s+(?!놓은|둔|봤|놓고|있는).{0,60}(?:검증|실행|확인|테스트|재검사|재시도)(?:해|하라|하세요|해줘|해라|해봐|해요|해\s*주세요)[.!]*$/.test(line);
}
// A file mentioned as an input does not make the delivery format a disk
// operation. Neutralize only the composition verb, locally, for intent and
// goal extraction. Keep the prompt, quoted payloads and other actions intact.
const replyKo=/(?:^|[\s,(])(?:최종\s*)?(?:답변?|응답|회신|대답|채팅창?|메시지|요약(?:문)?|검사\s*결과|분석\s*결과|결과|종료\s*코드|설명|이유|차이(?:점)?)(?=$|[은는을를에만과와의도\s,:]|(?:으)?로)|(?:(?:한|두|세|\d+)\s*(?:문장|줄|문단)|[표글]|목록|문단|줄글|불릿)(?:으)?로\s*(?:만\s*)?$/u;
const replyEn=/\b(?:answer|reply|response|summary|explanation|findings|results?|sentence|paragraph|in (?:this |the )?chat|as (?:a |one )?table)\b/i;
const fileDestination=/(?:file|파일|문서|디스크|폴더|저장소|경로|스크립트|노트|리드미)(?:에(?!서|\s*(?:대한|있는|관한))|로|으로|안에)|\b(?:to|into|in|on|as|under)\s+(?:(?:an?|the|new|output|existing|this|that|separate|text|markdown)\s+)*(?:file|folder|directory|disk|document|repo|readme)\b/i;
function deliveryNeutral(text){
  let names,index=0;
  return text.replace(/"[^"\n]*"|\x60[^\x60\n]*\x60|'[^'\n]+'|작성|적어|써|만들어|생성|\b(?:write|rewrite|create)\b/gi,(verb,i)=>{
    if(/^["'\x60]/.test(verb))return verb;
    const en=/^[a-z]/i.test(verb);
    const context=en?text.slice(i+verb.length,i+verb.length+320).split(/(?:[;；\n]|[.!?]\s|\s+(?:then|and)\s+(?=write|edit|save|create|change|run|update)\b)/i)[0]
      :text.slice(Math.max(0,i-320),i).split(/(?:[;；\n]|[.?!。]\s|말고|읽고|읽어서|확인하고|검사하고|(?:수정|변경|작성|저장)하고)/).at(-1);
    if(!(en?replyEn:replyKo).test(context))return verb;
    names??=requestFiles(text);
    while(index<names.length&&names[index].end<=i)index++;
    if(names[index]?.start<=i)return verb;
    const subject=maskFilenames(context);
    if(fileDestination.test(subject))return verb;
    if(en){
      if(/^\s*(?:an? |the )?(?:file|script|code|document|module)\b|\b(?:answer|reply|response|results?|summary)\s+(?:file|document|script)\b/i.test(subject))return verb;
      return 'describe';
    }
    if(!/(?:채팅창?|답변|응답)(?:에|으로|로)/.test(subject)&&
       /(?:파일|문서|스크립트|함수|모듈|보고서|(?<!종료\s)(?<!종료)코드|file)\s*(?:을|를|만)?\s*(?:(?:새로|다시|직접|따로)\s*)?$/i.test(subject))return verb;
    return '서술';
  });
}
export function editRequest(text) {
  const t=deliveryNeutral(String(text||'').trim());
  if(!FILE_NOUN.test(t))return false;
  const toolContext=/(?:도구\s*(?:호출|인수|인자|파라미터)|\b(?:run_powershell|run_tests|track_paths|input_paths|output_paths|code_inspect)\b)/i.test(t);
  return maskFilenames(t).split(/(?:[.!?？]\s+|\n+|(?<=말고|하고)\s+(?!있)|\s+without\s+(?=changing|editing|touching))/i).some(part=>{
    // "ask_user 도구를 써서" requests a question, not a write to a file
    // mentioned elsewhere. Keep any real edit verb in the same sentence.
    const line=part.trim().replace(/\bask_user\b(?:\s*도구)?(?:을|를)?\s*써(?:서|줘|주세요|봐)/gi,'ask_user로')
      .replace(/((?:run_powershell|powershell|셸|터미널|콘솔)(?:에서|로)\s*(?:(?:이|해당|지정한|다음|위)\s*)?명령어?(?:을|를)?\s*)써/gi,'$1사용해');
    if(!line || NEGATED.test(line) || STATUS_QUESTION.test(line) ||
       /(?:어떻게|하는\s*(?:방법|법)|\bhow (?:to|do|can|should)\b)/i.test(line))return false;
    // A directive to adapt a tool call is not a request for a disk mutation.
    // Other clauses and any named edit subject still count independently.
    if(toolContext&&!FILE_NOUN.test(line)&&!/(?:설정|내용|값|속성|함수|데이터|소스|저장|기록|구현|작성|삭제|생성)/.test(line)&&
       /(?:도구\s*(?:호출|인자|인수|파라미터)|(?:입력|출력|읽기|쓰기)\s*(?:역할|인자|인수)|(?:track|input|output)_paths)(?:을|를|에|만)?\s*(?:맞게\s*)?(?:조정|변경|수정)해(?:줘|주세요|라)?[.!]*$/i.test(line))return false;
    if(KO_FILE_EDIT.test(line)||revisionRequest(line))return !/[?？]$/.test(line)||KO_REQUEST_QUESTION.test(line);
    if(/\bmust\s+contain\b/i.test(line)||/의\s*값[은는이가].+(?:이?어야|여야)/.test(line))return true;
    return EN_FILE_EDIT.test(line) && !/^(?:explain|describe|review|check|analy[sz]e|summari[sz]e)\b/i.test(line);
  });
}
const WRITING = /(?:이메일|메일|편지|답장|초안|문장|문단|단락|글을|글\s|시를|소설|가사|대본|기사|블로그|에세이|자기소개서|발표문|요약|번역|문구|카피|슬로건|맞춤법|\b(?:email|letter|essay|poem|story|lyrics|summary|draft|translation|blog|article|tweet|caption|sentence|paragraph|wording|grammar|tagline)s?\b)/i;
const TARGET = /(?:파일|폴더|코드|스크립트|프로젝트|저장소|레포|서버|빌드|패키지|데이터베이스|설정|버그|오류|에러|테스트|함수|클래스|모듈|컴포넌트|페이지|화면|버튼|엔드포인트|브랜치|커밋|[^\s]+\.[a-z0-9]{1,9}\b|\b(?:file|folder|code|script|project|repo|app|server|build|package|database|config|bug|error|test|function|class|module|component|page|button|endpoint|branch|commit|API|DB)s?\b)/i;
export function actionRequest(text) {
  if(editRequest(text))return true;
  const t = maskFilenames(deliveryNeutral(String(text || '').trim())).slice(-1600)
    .replace(/(?:계획|플랜|체크리스트|update_plan)에\s*(?:반영|추가)해/gi,'계획에 기록');
  if (!t || NEGATED.test(t)) return false;
  if (WRITING.test(t) && !TARGET.test(t)) return false;
  const ko = KO_ACTION.exec(t);
  if (ko) {
    const question = /[?？]\s*$/.test(t) && !KO_REQUEST_QUESTION.test(t);
    return !question && !QUESTION_KO.test(t.slice(ko.index));
  }
  if (!EN_ACTION.test(t) || STATUS_QUESTION.test(t)) return false;
  return !/\bhow (?:to|do|can|should)\b|\bexplain\b|\bwhat (?:is|are|does)\b/i.test(t);
}
const KO_DONE = /(?:고쳤|(?:수정|변경|추가|삭제|제거|생성|설치|배포|적용|반영|저장|업데이트|업그레이드|구현|해결|커밋|푸시|전송|발송|등록|설정|재시작|재부팅|초기화|실행|업로드|마이그레이션|이동|복사|패치|처리|완료)(?:했|하였|됐|되었|시켰)|(?:수정|변경|추가|삭제|생성|설치|배포|적용|반영|저장|업데이트|구현|해결|커밋|푸시|전송|등록|설정|처리)\s*완료|완료(?:입니다|됨)|바꿨|바꾸었|지웠|만들었|보냈|옮겼|마쳤|끝냈|✅)/;
const EN_DONE = /\b(?:I(?:'ve| have)?\s+(?:just\s+|now\s+|successfully\s+|already\s+)?(?:fixed|changed|updated|modified|edited|created|added|removed|deleted|installed|deployed|applied|saved|implemented|refactored|built|committed|pushed|sent|renamed|moved|copied|configured|enabled|disabled|restarted|migrated|upgraded|patched|resolved|replaced|rewrote|set up|ran|executed|launched|started|uploaded|initiali[sz]ed|reset|rebooted|published|posted)|(?:has|have) (?:now )?been (?:successfully\s+)?(?:fixed|changed|updated|modified|created|added|removed|deleted|installed|deployed|applied|saved|implemented|resolved|configured|restarted|replaced)|(?:is|are) (?:now |already )?(?:fixed|updated|resolved|installed|deployed|configured|in place))\b|^\s*(?:all\s+)?done\b/im;
const NOT_DONE = /(?:(?:완료|변경|수정|저장|실행|통과|적용|고치|해결)(?:하지|할 수 없|되지|못)|못\s*(?:했|하였)|않았|실패|보류|불가|\b(?:failed|unable|cannot|can't|couldn't|could not|did not|didn't|not (?:yet )?(?:completed|done|fixed|applied|changed))\b)/i;
export const completionClaim = text => {
  const t = String(text || '');
  return (KO_DONE.test(t) || EN_DONE.test(t)) && !NOT_DONE.test(t);
};

// Bind direct edit instructions to paths, not every filename mentioned in a
// request. Only infer content when the user supplies an unambiguous literal.
const FILE_TOKEN=/(?<![\p{L}\p{N}_./\\:@-])(?:["'\x60]([^"'\x60\r\n]{1,240}\.\w{1,16})["'\x60]|((?:\.?[\\/]|[a-z]:[\\/])?[\p{L}\p{N}_.-][\p{L}\p{N}_./\\-]*\.\w{1,16}))(?![\w/\\-]|\.[\w])/giu;
const KO_VALUE=/^(?:값[은는이가]\s*["'\x60]?([\p{L}\p{N}_-]+?)["'\x60]?(?:이?어야|여야)|(?:내용(?:을|은)?\s*)?(?:["'\x60]([^"'\x60]+)["'\x60]|([\p{L}\p{N}_-]+?))\s*(?:으로|로)\s*(?:수정|변경|바꿔|바꾸|교체|저장)(?!하[지였]|했|된|한))/u;
const EN_VALUE=/^(?:must\s+contain|(?:the\s+)?contents?\s+to)\s+(?:["'\x60]([^"'\x60]+)["'\x60]|([\p{L}\p{N}_-]+)(?=[.!,;\s]|$))/iu;
const EN_EDIT=/(?:^|\s)(edit|fix|update|modify|change|rewrite|replace|create|write|save|delete|remove|refactor|patch)\s+(?:(?:the|a)\s+)?(?:file\s+)?$/i;
const FILE_JOIN=/^(?:,|와|과|랑|이랑|하고|및|and|,\s*and)$/i;
const KO_EDIT=/^(?:(?:모두|전부|각각)\s*)?(?:(?:내용|코드|오류|에러|버그|오탈자|오타|함수|설정|값|한\s*줄)(?:을|를|만)?\s*)?(수정|변경|바꿔|바꾸|고쳐|고치|추가|생성|만들어|저장|삭제|지워|제거|리팩터링|리팩토링|업데이트|구현|적어|써)(?=\s*(?:[.,!;]|$|해|하[고세라자도록]|줘|주세|줄래|부탁|진행|후\s))/u;
const KO_WRITE=/^(?:["'\x60]([^"'\x60]+)["'\x60]|([\p{L}\p{N}_-]+?))\s*(?:을|를|만)\s*(?:저장|적어|써|작성|추가)/u;
const EN_WRITE=/\b(?:write|save|append)\s+["'\x60]([^"'\x60]+)["'\x60]\s+(?:to|in|into)\s+$/i;
const GOAL_NEGATION=/(?:취소|하지\s*마|하지\s*말|하지\s*않|대신|아니라|필요\s*없|예시|예를\s*들|example|unless|except|\bdo not\b|\bdon't\b)/i;

// A filename such as change.txt is a noun even at the beginning of a sentence.
// Keep the particle and clause boundaries, and parse paths from the original.
function maskFilenames(text) {
  return text.replace(FILE_TOKEN,'file');
}

export function bareEditRequest(text) {
  const t=String(text||'').trim();
  return [...t.matchAll(FILE_TOKEN)].length===1 &&
    /^(?:file\s*(?:파일)?(?:을|를|만|좀)?\s*(?:좀\s*)?(?:수정|변경|편집)(?:해\s*(?:줘|주세요|주십시오|줄래|줘요)?|하세요|부탁(?:해)?)?|(?:please\s+)?(?:edit|modify|change|update)\s+(?:the\s+)?file)[.!?？]*$/i.test(maskFilenames(t));
}

// Keep file extensions, decimals and quoted literals intact. A negated
// instruction in a later sentence must not cancel an earlier edit.
function sentences(text){
  const lines=[];
  let start=0;
  const s=String(text||'');
  for(const m of s.matchAll(/"[^"\n]*"|\x60[^\x60\n]*\x60|'[^'\n]+'|\r?\n|[;；]|(?<=[.!?。])\s+/g)){
    if(/^["'\x60]/.test(m[0]))continue;
    lines.push(s.slice(start,m.index));
    start=m.index+m[0].length;
  }
  lines.push(s.slice(start));
  return lines;
}
const pathOf=m=>(m[1]||m[2]).replaceAll('\\','/').replace(/^\.\//,'');
const fileKey=p=>process.platform==='win32'?p.toLowerCase():p;
const usable=p=>!p.split('/').includes('..')&&!/^\d+\.\d+$/.test(p);
export function requestFiles(text){
  return [...String(text).matchAll(FILE_TOKEN)].filter(m=>usable(pathOf(m)))
    .map(m=>({path:pathOf(m),start:m.index,end:m.index+m[0].length}));
}
export { sentences as requestSentences, stoppedTargets };
const noChange=/^(?:파일\s*)?(?:은|는|을|를|만)?\s*(?:절대\s*)?(?:(?:수정|변경|삭제|편집|추가|저장)(?:하지\s*(?:마|말|않)|\s*금지)|(?:건드리|손대)지\s*(?:마|말)|그대로\s*(?:유지|두|둬))/u;
function stoppedTargets(text,includeCancelled){
  const result=new Set();
  for(const line of sentences(text)){
    const names=[...line.matchAll(FILE_TOKEN)];
    let keep=false;
    for(let i=names.length-1;i>=0;i--){
      const m=names[i], right=line.slice(m.index+m[0].length,names[i+1]?.index).trim();
      const left=line.slice(0,m.index);
      keep=noChange.test(right)|| (keep&&FILE_JOIN.test(right)) ||
        /\b(?:do not|don't|never)\s+(?:edit|modify|change|delete|touch)\s+(?:[\w./-]+(?:,| and)\s+)*$/i.test(left) ||
        (includeCancelled && (/^(?:은|는|을|를)?\s*(?:대신|말고|아니라|(?:수정|변경|작업|편집|삭제)?(?:은|는|을|를)?\s*취소)/u.test(right) ||
          /\b(?:instead of|cancel (?:editing )?)\s+$/i.test(left)));
      if(keep&&usable(pathOf(m)))result.add(pathOf(m));
    }
  }
  return [...result];
}
export const protectedFilePaths=text=>stoppedTargets(text,false);

const testFile=/(?:^|[./_-])(?:test|spec)(?:[._-][^/]*)?$|(?:^|\/)tests?\/[^/]+$/i;
const testAction=/(?:실행해|실행하|실행을|실행\s*[.!]?\s*$|\brun_tests\b|돌려|돌리|수행해|테스트해|\b(?:run|rerun|execute)\b)/i;
// Compare explicit runner requests with the executed command. A package
// script can have its own setup and is not equivalent to a direct file run.
const runnerToken=/\b(?:(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:run\s+)?test(?:\:[\w-]+)*|node\s+--test|(?:(?:npx|python\s+-m)\s+)?(?:pytest|vitest|jest|unittest)|cargo\s+test|go\s+test|dotnet\s+test)\b/i;
export function testRunner(text,command=false){
  const s=command?text.trim():maskFilenames(text);
  const match=runnerToken.exec(s);
  if(!match || (command && (match.index!==0 || !/^(?:\s|$)/.test(s.slice(match[0].length)))))return '';
  return match[0].toLowerCase().replace(/\s+/g,' ').replace('.cmd ',' ').replace(' run test',' test')
    .replace(/^(?:npx |python -m )/,'').replace(/^node --test$/,'node');
}
function testIntent(text) {
  const s=maskFilenames(text);
  if(NEGATED.test(s)||/(?:실행|돌리)(?:하지|지)\s*(?:마|말|않)|\bhow (?:to|do)\b/i.test(s))return false;
  return /(?:테스트|시험)(?:도|를|까지|만|는|을)?\s*(?:다시\s*)?(?:실행해|실행하|돌려|돌리|수행해|해\s*줘|실행\s*$)|\b(?:run|rerun|execute)\s+(?:the\s+)?(?:(?:all|\d+|unit|integration|related|existing)\s+)*tests?\b/i.test(s) ||
    (runnerToken.test(s)&&
      (testAction.test(s)||/검증|확인|^\s*(?:npm test|pytest)\s*$/i.test(s))) ||
    (testAction.test(s)&&[...text.matchAll(FILE_TOKEN)].some(m=>testFile.test(pathOf(m))));
}
export function requiresTestRun(text) {
  return sentences(text).some(line=>line.split(/말고/).some(testIntent));
}

// In "change X's field to the value recorded in Y", the change verb
// follows Y. Bind it to X and keep Y as a required observation. Only
// join adjacent paths with an explicit object and a source qualifier.
function indirectSources(line,names){
  const sources=new Set();
  for(let i=1;i<names.length;i++){
    const prev=names[i-1],here=names[i];
    const object=line.slice(prev.index+prev[0].length,here.index).trim();
    const reference=line.slice(here.index+here[0].length,names[i+1]?.index).trim();
    if(GOAL_NEGATION.test(object+reference)||/(?:하고|해서|한\s*후|다음|말고)/.test(object))continue;
    if(!/^(?:파일\s*)?(?:(?:의|에서|안의)\s*)?[\p{L}\p{N}_. -]{0,50}(?:을|를|만)$/u.test(object))continue;
    if(/^(?:파일\s*)?(?:에\s*(?:적힌|있는|기록된|저장된|기재된|표시된|정의된|명시된)|에서\s*(?:읽은|가져온|확인한|추출한))\s*[\p{L}\p{N}_. -]{1,50}(?:(?:으)?로|에\s*맞춰)\s*(?:수정|변경|바꿔|바꾸|고쳐|고치|업데이트|교체)/u.test(reference))
      sources.add(i);
  }
  return sources;
}

// Derive positive and negative constraints from user turns in chronological
// order; tool results and delegated session messages never authorize edits.
export function taskScope(requests){
  const protectedSet=new Map(),reads=new Map(),tests=new Map(),runners=new Map();
  let only=false,needTests=false;
  for(const text of requests){
    const goals=explicitFileGoals(text);
    const stopped=stoppedTargets(text,true);
    for(const p of stopped){
      protectedSet.set(fileKey(p),p);
      reads.delete(fileKey(p)); tests.delete(fileKey(p));
    }
    for(const g of goals)if(!stopped.some(p=>fileKey(p)===fileKey(g.path)))protectedSet.delete(fileKey(g.path));
    if(/다른\s*(?:파일|경로)(?:은|는|을|를)?\s*(?:건드리지|수정하지|변경하지|편집하지)|\bonly\s+(?:edit|modify|change|write)\b/i.test(text)||
      [...text.matchAll(FILE_TOKEN)].some(m=>/^\s*(?:파일\s*)?(?:의\s*내용\s*)?만\s*(?:[\p{L}\p{N}_-]+\s*(?:으)?로\s*)?(?:변경|수정|저장|편집|삭제|바꿔|고쳐|작성)/u.test(text.slice(m.index+m[0].length))))only=true;
    for(const line of sentences(text)){
      if(/(?:테스트|시험)(?:는|은|를|을)?\s*(?:실행)?(?:하지\s*(?:마|말)|취소)|\b(?:skip|cancel) (?:the )?tests?\b/i.test(line)){needTests=false;tests.clear();runners.clear()}
      const names=[...line.matchAll(FILE_TOKEN)].filter(m=>usable(pathOf(m)));
      const clause=line.split(/말고/).at(-1);
      if(testIntent(clause)){
        needTests=true;
        const runner=testRunner(clause);
        if(runner&&!runners.has(runner))runners.set(runner,new Set());
        for(const m of clause.matchAll(FILE_TOKEN)){
          const p=pathOf(m);
          if(!usable(p)||!testFile.test(p))continue;
          tests.set(fileKey(p),p);
          if(runner)runners.get(runner).add(p);
        }
      }
      const compare=/(?:비교해|비교하|대조해|비교한|차이(?:점)?를?\s*(?:확인|분석|알려)|\bcompare\b|\bdiff\b)/i.test(line);
      const related=indirectSources(line,names);
      const compareAt=compare?line.search(/비교|대조|차이/):-1;
      for(let i=names.length-1;i>=0;i--){
        const m=names[i], p=pathOf(m);
        const right=line.slice(m.index+m[0].length,names[i+1]?.index).trim();
        const direct=/^(?:파일\s*)?(?:을|를|만|의)?\s*(?:내용을?\s*)?(?:다시\s*)?(?:read_file(?:으)?로\s*)?(?:읽어|읽고|읽은|읽기)/i.test(right) ||
          /\bread\s+$/i.test(line.slice(0,m.index));
        const source= /^(?:파일\s*)?(?:의\s*)?(?:내용|값|데이터)(?:을|를)?\s*(?:이어|합쳐|하이픈|붙여|결합|참고|기반|바탕)/.test(right);
        const pair=compare&&(compareAt<0||m.index<compareAt);
        if((direct||source||pair||related.has(i+1)&&FILE_JOIN.test(right)) && !/(?:읽지\s*(?:마|말)|비교하지|대신|취소|말고)/.test(right) &&
           !/^(?:how |설명|예시)/i.test(line.trim()))related.add(i);
      }
      for(const i of [...related].reverse()){
        const p=pathOf(names[i]);
        reads.set(fileKey(p),p);
      }
    }
  }
  return {protectedFiles:[...protectedSet.values()],only,requiredReads:[...reads.values()],requiredTests:[...tests.values()],
    requiredRunners:[...runners].map(([runner,files])=>({runner,files:[...files]})),needTests};
}
export function reportedDeletions(text){
  const files=[];
  for(const s of sentences(text)){
    if(!completionClaim(s)||!/(?:삭제|제거|지웠|deleted|removed)/i.test(s))continue;
    for(const m of s.matchAll(FILE_TOKEN)){
      if(/^\s*(?:파일\s*)?(?:도|을|를|은|는)?\s*(?:삭제(?:했|하였|되었|됐|\s*완료)|지웠)/.test(s.slice(m.index+m[0].length))||
         /\bdeleted\s+$/i.test(s.slice(0,m.index)))files.push(pathOf(m));
    }
  }
  return files;
}

function fileGoalsInLine(raw){
  const line=deliveryNeutral(raw);
  const names=[...line.matchAll(FILE_TOKEN)].filter(m=>usable(pathOf(m)));
  const indirect=indirectSources(line,names);
  const verbs=[];
  let start=0;
  for(const m of names){
    const left=line.slice(start,m.index);
    verbs.push(FILE_JOIN.test(left.trim())?verbs.at(-1):EN_EDIT.exec(left)?.[1]);
    start=m.index+m[0].length;
  }
  const goals=[];
  let following;
  for(let i=names.length-1;i>=0;i--){
    const m=names[i];
    const path=(m[1]||m[2]).replaceAll('\\','/').replace(/^\.\//,'');
    const left=line.slice(i?names[i-1].index+names[i-1][0].length:0,m.index);
    const right=line.slice(m.index+m[0].length,names[i+1]?.index).trim();
    const rest=right.replace(/^(?:파일\s*)?(?:의|을|를|만|은|는|에서|에)?\s*(?:(?:모두|전부|각각|둘\s*다)\s*)?/u,'').replace(/^내용만\s*/,'내용을 ')
      .replace(/^(?:읽고|읽은\s*뒤|확인한\s*뒤)\s*/,'');
    const replace=/^(?:안의\s+)?(?:["'\x60][^"'\x60]+["'\x60]|[\p{L}\p{N}_-]+)(?:을|를)\s*(.+)$/u.exec(rest);
    // An unquoted adverb describes how to save a file, not its contents.
    const fresh=/^(?:도\s*)?(?:새로|새롭게|다시|따로|별도로)\s*(?:저장|생성|작성|만들|써|기록)/.test(rest);
    const value=!fresh&&(/^[\p{L}\p{N}_ -]{1,50}(?:인|값은)\s+([\p{L}\p{N}_-]+?)(?:으)?로\s*(?:수정|변경)/u.exec(rest)
      ||/^["'\x60]?([\p{L}\p{N}_-]+(?: [\p{L}\p{N}_-]+)*?)["'\x60]?\s*(?:라고|이라고|을|를)\s*(?:적어|써|저장)/u.exec(rest)||/^(?:값(?:을|은)?\s*)?(-?\d+\.\d+)\s*(?:으로|로)\s*(?:수정|변경|바꿔)/u.exec(rest)||KO_VALUE.exec(rest)||EN_VALUE.exec(rest)||EN_WRITE.exec(left)||KO_WRITE.exec(rest)||(replace&&KO_VALUE.exec(replace[1])));
    const verb=fresh?'저장':/^(?:그|해당|선택한)\s*\S+(?:으로|로)\s*(?:수정|변경)/.exec(rest)?.[0]||/^(?:수정|변경|저장|편집)한\s*(?:뒤|후|다음)/.exec(rest)?.[0]||KO_EDIT.exec(rest)?.[1]||verbs[i]||/\b(fix|patch)\s+(?:the\s+)?(?:[\w-]+\s+){1,4}in\s+$/i.exec(left)?.[1];
    const next=FILE_JOIN.test(right)?following:null;
    following=null;
    if(path.split('/').includes('..')||path.includes('://')||GOAL_NEGATION.test(right)||
      GOAL_NEGATION.test(left.split(/(?:말고|대신|아니라|,\s*)/).at(-1)))continue;
    // An unquoted "answer" is the deliverable, not required literal text.
    const replyFile=/^(?:파일\s*)?(?:에|으로|로)\s*(?:(?:최종\s*)?(?:답변?|응답|결과|요약)(?:을|를|만)?\s*)?(?:작성|적어|써|저장)/u.test(right)||
      /\b(?:write|save)\s+(?:(?:the|your|my|an?)\s+)?(?:answer|reply|response|summary|results?)\s+(?:to|into|in)\s+$/i.test(left);
    if(indirect.has(i))continue;
    if(indirect.has(i+1)){
      following={check:'changed'};
    }else if(replyFile){
      following={check:'changed'};
    }else if(value){
      following={check:'contains',expected:value.slice(1).find(Boolean)};
      // Replacing a file's contents is stricter than asking it to contain a word.
      if(/^(?:내용(?:을|은)?\s|(?:the\s+)?contents?\s+to\s)/i.test(rest))following.whole=true;
    }else if(verb){
      following={check:/^(?:delete|remove|삭제|지워|제거)$/i.test(verb)?'absent':'changed'};
    }else if(next)following=next;
    if(following)goals.push({path,...following});
  }
  return goals.reverse();
}
const CORRECTION_MARK=/^(?:[-*]\s*)?(?:정정|correction|fix)\s*[:：]\s*/i;
const WORD='["\']?([\\p{L}\\p{N}_-]+?)["\']?';
const GREEDY=WORD.replace('+?','+');
// English words end at a word boundary (a lazy word must not split "purple").
const WORD_EN=WORD+'(?![\\p{L}\\p{N}_-])';
const PAIRS=[
  [new RegExp(WORD+'\\s*(?:말고|아니고|대신(?:에)?|(?:이|가)?\\s*아니라)\\s*,?\\s*'+GREEDY,'iu'),1,2],
  [new RegExp('\\bnot\\s+'+WORD_EN+'\\s*,?\\s*but\\s+'+GREEDY,'iu'),1,2],
  [new RegExp(WORD_EN+'\\s+instead\\s+of\\s+'+GREEDY,'iu'),2,1],
  [new RegExp('\\binstead\\s+of\\s+'+WORD_EN+'\\s*,?\\s*(?:use\\s+|make\\s+it\\s+)?'+GREEDY,'iu'),1,2],
  [new RegExp(WORD_EN+'\\s*,\\s*not\\s+'+GREEDY,'iu'),2,1],
];
// "green으로" -> "green". A Hangul word ("고양이") is never cut: only a particle
// after a non-Hangul literal is removed.
const literal=v=>{
  const s=String(v||'');
  const m=/^(.*[^\uAC00-\uD7A3\s])(?:으로요|로요|으로|로|이어야|여야|이에요|예요|입니다|이다|을|를|이|가|은|는)$/u.exec(s);
  return m?m[1]:s;
};
function correctionOf(line,marked){
  if(!marked&&!/(?:말고|아니고|대신|아니라|\bnot\b|\binstead\b)/i.test(line))return null;
  for(const [re,from,to] of PAIRS){
    const m=re.exec(line);
    // Do not turn "b.txt 대신 a.txt" into a fabricated filename.
    if(m&&!/[./\\]/.test(line[m.index-1]||'')&&!/[./\\]\w/.test(line.slice(m.index+m[0].length,m.index+m[0].length+2)))
      return {old:literal(m[from]),value:literal(m[to]),match:m[0],raw:m[to]};
  }
  const alone=/^(?:(?:use|make it|set it to|change it to)\s+)?["']?([\p{L}\p{N}_-]+)["']?\s+instead[.!]?$/iu.exec(line)
    || (marked&&/^(?:값은\s*)?["']?([\p{L}\p{N}_-]+)["']?[.!]?$/u.exec(line));
  return alone?{old:null,value:literal(alone[1])}:null;
}
export function explicitFileGoals(goal,inputs=[]){
  const active=new Map();
  for(const text of [goal,...inputs.filter(i=>!i.origin||i.origin==='user').map(i=>i.text)]){
    for(const raw of sentences(text)){
      for(const p of stoppedTargets(raw,true))active.delete(fileKey(p));
      let line=raw.trim();
      const marked=CORRECTION_MARK.test(line);
      if(marked)line=line.replace(CORRECTION_MARK,'');
      const fix=correctionOf(line,marked);
      // "note.txt 내용을 purple 말고 green으로 변경": read the line without the rejected value.
      const stated=fix?.match?line.replace(fix.match,fix.raw):line;
      const removed=new Set(stoppedTargets(raw,true).map(fileKey));
      const found=fileGoalsInLine(stated).filter(g=>!removed.has(fileKey(g.path)));
      if(found.length){
        for(const proof of found){
          const key=fileKey(proof.path);
          if(proof.check!=='changed'||!active.has(key))active.set(key,proof);
        }
        continue;
      }
      if(!fix?.value)continue;
      const goals=[...active.values()].filter(g=>g.check==='contains');
      const targets=fix.old?goals.filter(g=>g.expected.toLowerCase()===fix.old.toLowerCase()):goals.length===1?goals:[];
      for(const g of targets)g.expected=fix.value;
    }
  }
  return [...active.values()];
}

// ---------- Text tool-call protocol (models without native function calling) ----------
const OPENERS=['<tool_call','<function=','[TOOL_CALLS]'];
// Holds back any text from a possible call opener (and, for models without
// native calls, from a code fence) so call syntax never reaches the visible answer.
export function createToolTextFilter(emit,{fences=false}={}){
  const openers=fences?[...OPENERS,'```']:OPENERS;
  const longest=Math.max(...openers.map(o=>o.length));
  let pending='',held='';
  return {
    push(chunk){
      if(!chunk)return;
      if(held){held+=chunk;return}
      pending+=chunk;
      let cut=-1;
      for(const o of openers){const i=pending.indexOf(o);if(i!==-1&&(cut===-1||i<cut))cut=i}
      if(cut!==-1){
        if(cut>0)emit(pending.slice(0,cut));
        held=pending.slice(cut);pending='';
        return;
      }
      let keep=0;
      for(let k=Math.min(longest-1,pending.length);k>0;k--){
        if(openers.some(o=>o.startsWith(pending.slice(-k)))){keep=k;break}
      }
      if(pending.length>keep)emit(pending.slice(0,pending.length-keep));
      pending=pending.slice(pending.length-keep);
    },
    // Text still withheld at the end of the response, to be parsed by the caller.
    finish(){const rest=held+pending;held='';pending='';return rest},
    get holding(){return Boolean(held)},
  };
}
function balanced(text,start){
  const open=text[start],close=open==='['?']':'}';
  let depth=0,inString=false,escaped=false;
  for(let i=start;i<text.length;i++){
    const c=text[i];
    if(inString){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')inString=false;continue}
    if(c==='"')inString=true;
    else if(c===open)depth++;
    else if(c===close&&--depth===0)return i+1;
  }
  return -1;
}
function callFrom(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const fn=value.function&&typeof value.function==='object'?value.function:value;
  const name=typeof fn.name==='string'?fn.name.trim():'';
  if(!name)return null;
  let args=fn.arguments??fn.parameters??fn.args??fn.input??{};
  if(typeof args==='string'){try{args=parseToolArguments(args)}catch{return {name,raw:args}}}
  return {name,arguments:args,raw:JSON.stringify(args)};
}
function jsonCalls(body){
  const text=String(body||'').trim();
  if(!text)return [];
  let value;
  try{value=parseToolArguments(text)}catch{
    const at=text.search(/[[{]/);
    const end=at===-1?-1:balanced(text,at);
    if(end===-1)return null;
    try{value=parseToolArguments(text.slice(at,end))}catch{return null}
  }
  const list=(Array.isArray(value)?value:[value]).map(callFrom);
  return list.every(Boolean)?list:null;
}
// Parses Hermes/Qwen <tool_call>, <function=name>, Mistral [TOOL_CALLS] and
// (with fences) ```json {"name","arguments"} blocks. Returns the remaining text.
// fences=true is the text protocol (models without native calls): a malformed block comes back
// as an error call so the model can correct it. fences=false is the fallback for function-calling
// models: only a complete block that names an offered tool and sits outside code counts as a call.
// Anything else (an answer that explains the <tool_call> format, an example in a code block or in
// `inline code`) stays visible text, and the text comes back unchanged when no call was found.
export function extractToolCalls(text,{names=null,fences=false}={}){
  const source=String(text||'');
  const calls=[],kept=[];
  let at=0;
  const known=n=>!names||names.has(n);
  const strict=!fences;
  const inCode=pos=>{
    if(source[pos-1]==='`')return true;
    let n=0;
    for(let i=source.indexOf('```');i!==-1&&i<pos;i=source.indexOf('```',i+3))n++;
    return n%2===1;
  };
  // Strict mode: keep the opener as text and scan on after it.
  const skip=(rest,offset,len)=>{kept.push(rest.slice(0,offset+len));at+=offset+len};
  while(at<source.length){
    const rest=source.slice(at);
    const hits=[
      ['tag',rest.search(/<tool_call\b[^>]*>/i)],
      ['function',rest.search(/<function=/i)],
      ['mistral',rest.indexOf('[TOOL_CALLS]')],
      ...(fences?[['fence',rest.indexOf('```')]]:[]),
    ].filter(h=>h[1]!==-1).sort((a,b)=>a[1]-b[1]);
    if(!hits.length){kept.push(rest);break}
    const [kind,offset]=hits[0];
    if(strict&&inCode(at+offset)){skip(rest,offset,1);continue}
    const block=rest.slice(offset);
    if(kind==='tag'){
      const open=/^<tool_call\b[^>]*>/i.exec(block)[0];
      const close=block.search(/<\/tool_call\s*>/i);
      const body=close===-1?block.slice(open.length):block.slice(open.length,close);
      const parsed=jsonCalls(body);
      const end=close===-1?block.length:close+block.slice(close).indexOf('>')+1;
      if(strict){
        if(parsed&&close!==-1&&/^\s*[[{]/.test(body)&&parsed.every(c=>c.arguments&&known(c.name))){kept.push(rest.slice(0,offset));calls.push(...parsed);at+=offset+end}
        else skip(rest,offset,open.length);
        continue;
      }
      kept.push(rest.slice(0,offset));
      if(parsed&&close!==-1)calls.push(...parsed);
      else calls.push({name:parsed?.[0]?.name||'',raw:body.trim().slice(0,400),error:close===-1?'incomplete <tool_call> block':'invalid JSON in <tool_call>'});
      at+=offset+end;
    }else if(kind==='function'){
      const head=/^<function=([\w.:-]+)\s*>?/i.exec(block);
      const close=block.search(/<\/function\s*>/i);
      const end=close===-1?block.length:close+block.slice(close).indexOf('>')+1;
      if(!head){skip(rest,offset,10);continue}
      const body=block.slice(head[0].length,close===-1?block.length:close);
      const params=[...body.matchAll(/<parameter=([\w.-]+)\s*>([\s\S]*?)<\/parameter\s*>/gi)];
      let args=null;
      if(params.length)args=Object.fromEntries(params.map(([,k,v])=>{
        const s=v.trim();
        try{return [k,JSON.parse(s)]}catch{return [k,s]}
      }));
      else{try{args=parseToolArguments(body.trim()||'{}')}catch{args=null}}
      const ok=args&&typeof args==='object'&&!Array.isArray(args)&&close!==-1;
      if(strict){
        if(ok&&known(head[1])){kept.push(rest.slice(0,offset));calls.push({name:head[1],arguments:args,raw:JSON.stringify(args)});at+=offset+end}
        else skip(rest,offset,head[0].length);
        continue;
      }
      kept.push(rest.slice(0,offset));
      if(ok)calls.push({name:head[1],arguments:args,raw:JSON.stringify(args)});
      else calls.push({name:head[1],raw:body.trim().slice(0,400),error:close===-1?'incomplete <function> block':'invalid arguments'});
      at+=offset+end;
    }else if(kind==='mistral'){
      const start=block.indexOf('[',12);
      const end=start===-1?-1:balanced(block,start);
      const parsed=end===-1?null:jsonCalls(block.slice(start,end));
      if(strict){
        if(parsed?.length&&parsed.every(c=>c.arguments&&known(c.name))){kept.push(rest.slice(0,offset));calls.push(...parsed);at+=offset+end}
        else skip(rest,offset,12);
        continue;
      }
      kept.push(rest.slice(0,offset));
      if(parsed)calls.push(...parsed);
      else calls.push({name:'',raw:block.slice(12,412).trim(),error:'invalid [TOOL_CALLS] list'});
      at+=offset+(end===-1?block.length:end);
    }else{
      kept.push(rest.slice(0,offset));
      const close=block.indexOf('```',3);
      if(close===-1){kept.push(block);at=source.length;break}
      const whole=block.slice(0,close+3);
      const body=whole.slice(3,-3).replace(/^[\w-]*[ \t]*\r?\n/,'');
      const parsed=/^\s*[[{]/.test(body)?jsonCalls(body):null;
      if(parsed?.length&&parsed.every(c=>c.arguments&&known(c.name)))calls.push(...parsed);
      else kept.push(whole);
      at+=offset+whole.length;
    }
  }
  if(!calls.length)return {calls,text:source};
  return {calls,text:kept.join('').replace(/\n{3,}/g,'\n\n').trim()};
}

export const outputTool = { type:'function', function:{
  name:'read_output', description:'Retrieve a page of a long tool result from this run by output_id. Offset counts characters from zero.',
  parameters:{ type:'object', required:['output_id'], properties:{
    output_id:{type:'string'}, offset:{type:'integer',minimum:0}, limit:{type:'integer',minimum:1,maximum:28000}
  }}
}};

export const MIN_OUTPUT_CAP=2000, MAX_OUTPUT_CAP=32000;
const clampCap=n=>Math.max(MIN_OUTPUT_CAP,Math.min(MAX_OUTPUT_CAP,Math.floor(Number(n)||MAX_OUTPUT_CAP)));
// `cap` follows the model's context window and the remaining input budget.
export function outputPages() {
  const cache = new Map();
  let bytes = 0, cap = MAX_OUTPUT_CAP;
  function keep(id, text) {
    const size = Buffer.byteLength(text);
    if (size > 8 * 1024 * 1024) return false;
    if (cache.has(id)) { bytes -= Buffer.byteLength(cache.get(id)); cache.delete(id); }
    while (cache.size && (bytes + size > 24 * 1024 * 1024 || cache.size >= 400)) {
      const oldest = cache.keys().next().value;
      bytes -= Buffer.byteLength(cache.get(oldest));
      cache.delete(oldest);
    }
    bytes += size;
    cache.set(id, text);
    return true;
  }
  return {
    get cap() { return cap; },
    set cap(value) { cap = clampCap(value); },
    keep,
    has: id => cache.has(id),
    send(id, text, limit = cap) {
      const max = clampCap(limit);
      if (text.length <= max) return text;
      const retained = keep(id, text);
      const head = Math.floor(max * 0.4625), tail = Math.floor(max * 0.5);
      const hint = retained ? 'read_output output_id=' + id + ' offset=' + head + ' for omitted content.' : 'Use a narrower source range.';
      return text.slice(0,head) + '\n[TRUNCATED: ' + text.length + ' characters. ' + hint + ' Last ' + tail + ' characters follow.]\n' + text.slice(-tail);
    },
    read({output_id, offset=0, limit=24000}) {
      const t=cache.get(output_id);
      if (!t) throw Error('Output unavailable or expired. Request a narrower range from the original source.');
      if (offset>=t.length) throw Error('Offset exceeds result length.');
      const size=Math.max(500,Math.min(limit,cap-400));
      const end=Math.min(t.length,offset+size);
      return {output:'['+offset+'..'+end+' of '+t.length+(end<t.length?', next offset='+end:'')+']\n'+t.slice(offset,end),
        meta:{noEvidence:true,outputId:output_id}};
    }
  };
}
