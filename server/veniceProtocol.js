// OpenAI-compatible Venice chat validation. Never persist request bodies, provider
// prose, headers, tool arguments, or returned text in the diagnostic journal.
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './config.js';

const fields = new Set((
  'prompt_cache_key messages role content name tool_calls function arguments id tool_call_id index type text summary data ' +
  'image_url audio_url video_url input_audio url detail reasoning_details reasoning_content thought_signature ' +
  'response_format json_schema schema required properties additionalProperties strict ' +
  'tools tool_choice parallel_tool_calls model max_completion_tokens max_tokens stream stream_options include_usage ' +
  'temperature reasoning_effort top_p top_k stop venice_parameters include_venice_system_prompt enable_web_search ' +
  'enable_web_citations enable_web_scraping character_slug'
).split(' '));
const codes = new Set(['invalid_type', 'invalid_literal', 'invalid_union', 'too_big', 'too_small', 'invalid_string',
  'invalid_value', 'invalid_enum_value', 'custom', 'unrecognized_keys', 'context_length_exceeded', 'required']);
const safeId = value => typeof value === 'string' && /^[\w.:/-]{1,128}$/.test(value) ? value : undefined;
const keyPart = k => /^\d{1,7}$/.test(String(k)) ? Number(k) : fields.has(k) ? k : '?';
const fieldName = parts => parts.map((p,i) => typeof p === 'number' ? '['+p+']' : (i ? '.' : '') + p).join('');
const isRequired = s => typeof s === 'string' && /^required$|^field is required$/i.test(s);
const codeFor = item => isRequired(item?.message) ? 'required' : codes.has(item?.code) ? item.code : 'invalid';

// A failed Zod union lists errors for *every* role. Only keep the branch
// corresponding to the role we sent. Otherwise a bad assistant field looks
// like a missing user message and a missing tool_call_id at the same time.
function validationFields(json, body) {
  const found = new Map();
  function add(parts, code) {
    if (!parts.length || found.size >= 12) return;
    const name = fieldName(parts.slice(0,12).map(keyPart));
    if (!found.has(name) || found.get(name) === 'invalid') found.set(name,code);
  }
  let work = 0;
  function issues(list, depth=0) {
    if (!Array.isArray(list) || depth > 8) return;
    for (const issue of list) {
      if (++work > 600) break;
      if (!issue || typeof issue !== 'object') continue;
      const parts = Array.isArray(issue.path) ? issue.path : [];
      const groups = issue.unionErrors || issue.errors;
      if (Array.isArray(groups)) {
        const prior = found.size;
        for (const group of groups.slice(0,24)) {
          const sub = Array.isArray(group) ? group : group?.issues;
          if (!Array.isArray(sub)) continue;
          if (sub.some(i => i?.path?.at?.(-1) === 'role' && ['invalid_literal','invalid_value'].includes(i.code))) continue;
          issues(sub,depth+1);
        }
        if (found.size > prior) continue;
      }
      add(parts,codeFor(issue));
    }
  }
  issues(json?.issues || json?.error?.issues);
  const param = json?.error?.param ?? json?.param;
  if (!found.size && typeof param === 'string') {
    add(param.slice(0,180).split(/[.[\]]+/).filter(Boolean),codeFor(json.error));
  }
  function details(d, parts=[]) {
    if (!d || typeof d !== 'object' || parts.length>12 || ++work>900) return;
    const role = parts[0] === 'messages' && body.messages?.[parts[1]]?.role;
    const key = parts[2];
    if (role && ((key === 'tool_call_id' && role !== 'tool') || (key === 'role' && ['user','assistant','system','tool','developer'].includes(role)))) return;
    if (role === 'assistant' && key === 'content' && body.messages[parts[1]].content == null && body.messages[parts[1]].tool_calls?.length) return;
    if (d._errors?.length || (Array.isArray(d) && d.length && typeof d[0] === 'string')) {
      add(parts,isRequired((d._errors || d)[0]) ? 'required' : 'invalid');
    }
    for (const [k,v] of Object.entries(d).slice(0,200)) {
      if (k !== '_errors') details(v, [...parts,k]);
    }
  }
  if (!found.size || (found.size===1 && [...found.values()][0]==='invalid_union')) {
    details(json?.details || json?.error?.details);
  }
  return [...found].map(([field, code])=>({field,code})).slice(0,6);
}

export function chatValidation(res,json,body) {
  const schema = validationFields(json,body);
  const code = json?.error?.code || json?.code;
  const kind = code === 'context_length_exceeded' ? 'context_length_exceeded'
    : res.status === 413 ? 'payload_too_large'
    : [json?.error, json?.message, json?.error?.message].some(m=>typeof m==='string' && /^invalid request parameters\.?$/i.test(m.trim()))
      ? 'invalid_parameters' : 'other';
  return {kind, fields:schema,
    requestId:safeId(res.headers?.get('x-request-id')) || safeId(json?.venice_request_id),
    inferenceId:safeId(res.headers?.get('x-inference-request-id')) || safeId(json?.inference_request_id)};
}

export function validationMessage(info) {
  const details = info.fields.map(({field,code})=>field+' ('+code+')');
  return [details.length ? '요청 필드 ' + details.join(', ') : '응답에 세부 필드 없음',
    info.requestId && '요청 ID ' + info.requestId].filter(Boolean).join(' · ');
}

let pending=Promise.resolve();
export function logChatValidation(info,status,payload,bytes,trace,repair) {
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  const row = {
    at:new Date().toISOString(), status, ...info, bytes,
    stage:['agent','chat','review','diagnosing','summary','subagent'].includes(trace?.stage) ? trace.stage : 'chat',
    step:Number.isSafeInteger(trace?.step) ? trace.step : undefined,
    messages:messages.length, tools:payload.tools?.length || 0,
    results:messages.filter(m=>m?.role==='tool').length,
    images:messages.reduce((n,m)=>n+(Array.isArray(m?.content) ? m.content.filter(v=>v?.type==='image_url').length : 0),0),
    repair:repair || 'none',
  };
  const file=path.join(DATA_DIR,'venice-chat-errors.jsonl');
  pending=pending.then(async()=>{
    if ((await fs.stat(file).catch(()=>null))?.size > 512*1024) await fs.rename(file,file+'.1');
    await fs.appendFile(file,JSON.stringify(row)+'\n',{mode:0o600});
  }).catch(()=>{}); // Disk problems must not mask the original error.
  return pending;
}

// Some streaming providers send text continuations identified only by index.
// Venice requires a type on every replayed reasoning_details entry. Do not
// reinterpret or rewrite signed/encrypted reasoning.
export function reasoningForReplay(details) {
  const out=[];
  for (const part of details) {
    if (part && typeof part.type === 'string' && part.type) {
      out.push(part);
      continue;
    }
    if (!part || !Number.isSafeInteger(part.index) || !Object.keys(part).every(k=>['text','summary','index'].includes(k))) continue;
    const k=part.text != null ? 'text' : 'summary';
    const index=out.findLastIndex(v=>v.index===part.index);
    const prev=out[index];
    if (!prev || prev.signature || prev.data || prev.type !== 'reasoning.'+k || typeof prev[k] !== 'string' || typeof part[k] !== 'string') continue;
    out[index]={...prev,[k]:prev[k]+part[k]};
  }
  return out;
}
