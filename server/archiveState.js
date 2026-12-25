// Work state of an archived stretch of a conversation, recorded from the tool runs and the turn
// text without any model call: files changed, the latest result of each check, failed tools,
// findings (causes, fixes, results) and pending items. /compact puts it at the head of the archive
// context, so "계속 진행해" after a compaction still knows where the work stood. Each archive
// segment stores the state of everything up to its end (it extends its parent's state).
import {countText} from './memoryDecisions.js';

const EDIT_TOOLS={write_file:'write',edit_file:'edit',apply_edits:'edit',delete_file:'delete'};
const CHECK_TOOLS=new Set(['run_tests','assert_state','run_powershell','bg_start','run_python']);
const FINDING=/(원인|해결|결론|확인\s*결과|발견|고쳤|수정했|추가했|만들었|바꿨|변경했|생성했|통과|실패|오류|root cause|fixed|resolved|because|found that|turned out|the (?:issue|problem|bug) (?:is|was))/i;
const PENDING=/(남은\s*(?:일|작업|과제|항목)|할\s*일|다음\s*(?:단계|작업|에\s*할)|TODO|아직\s*(?:안\s*했|못\s*했|남)|미완|후속\s*작업|pending|next steps?|remaining|to-?do|left to do)/i;
const MAX={files:40,checks:10,errors:6,findings:10,pending:6,reads:16};
const READ_TOOLS=new Set(['read_file','read_files']);

const clip=(t,n)=>{t=String(t||'').replace(/\s+/g,' ').trim();return t.length<=n?t:t.slice(0,n-1)+'…'};
const firstLine=(t,n)=>clip(String(t||'').split(/\r?\n/).find(l=>l.trim())||'',n);
function sentences(text){
  return String(text||'').split(/\r?\n+|(?<=[.!?。])\s+/).map(s=>s.replace(/^[\s>*#\-•·\d.)]+/,'').trim())
    .filter(s=>s.length>=6&&s.length<=600);
}
function toolPaths(t){
  const a=t.args&&typeof t.args==='object'?t.args:{};
  const list=[];
  if(Array.isArray(a.edits))for(const e of a.edits)if(e&&typeof e.path==='string')list.push(e.path);
  if(typeof a.path==='string')list.push(a.path);
  if(Array.isArray(a.paths))for(const p of a.paths)if(typeof p==='string')list.push(p);
  return [...new Set(list.map(p=>p.trim()).filter(Boolean))].slice(0,128);
}
function checkName(t){
  const a=t.args&&typeof t.args==='object'?t.args:{};
  if(t.name==='assert_state')return clip(['assert',a.path,a.kind||a.check||a.mode].filter(Boolean).join(' '),140);
  const detail=a.command||a.script||a.code||(Array.isArray(a.paths)?a.paths.join(' '):'')||(Array.isArray(a.files)?a.files.join(' '):'')||a.path||'';
  return clip(t.name+(detail?' '+detail:''),140);
}
function checkOk(t){
  const m=t.meta&&typeof t.meta==='object'?t.meta:{};
  return t.status==='done'&&!(Number(m.exitCode)>0||m.timedOut||m.testPassed===false||m.asserted===false||m.fileVerified===false);
}
function dedupe(list){
  const seen=new Set(),out=[];
  for(let i=list.length-1;i>=0;i--){
    const key=list[i].text.toLowerCase();
    if(seen.has(key))continue;
    seen.add(key);out.unshift(list[i]);
  }
  return out;
}

/** State after `messages` (numbered from offset+1), continuing `previous` (the parent segment's state). */
export function workState(messages,offset=0,previous=null){
  const files=new Map((previous?.files||[]).map(f=>[f.path,{...f,ops:[...(f.ops||[])]}]));
  const checks=new Map((previous?.checks||[]).map(c=>[c.cmd,{...c}]));
  const errors=[...(previous?.errors||[])];
  const findings=[...(previous?.findings||[])];
  const pending=[...(previous?.pending||[])];
  const reads=new Map((previous?.reads||[]).map(r=>[r.path,{...r}]));
  let n=offset;
  for(const m of messages||[]){
    n++;
    for(const t of Array.isArray(m?.tools)?m.tools:[]){
      if(!t||typeof t.name!=='string')continue;
      const op=EDIT_TOOLS[t.name];
      // Files the agent read (re-attached as they are now after a compaction)
      if(READ_TOOLS.has(t.name)&&t.status==='done'){
        for(const p of toolPaths(t)){reads.delete(p);reads.set(p,{path:p,seq:n})}
        continue;
      }
      if(op){
        if(t.status!=='done')continue;
        for(const p of toolPaths(t)){
          const f=files.get(p)||{path:p,ops:[]};
          if(!f.ops.includes(op))f.ops.push(op);
          f.seq=n;
          files.delete(p);files.set(p,f);
        }
      }else if(CHECK_TOOLS.has(t.name)&&(t.status==='done'||t.status==='error')){
        const cmd=checkName(t);
        if(!cmd)continue;
        const ok=checkOk(t);
        checks.delete(cmd);
        checks.set(cmd,ok?{cmd,ok,seq:n}:{cmd,ok,seq:n,note:firstLine(t.output,160)});
      }else if(t.status==='error'){
        errors.push({seq:n,tool:t.name,text:firstLine(t.output,160)});
      }
    }
    const text=typeof m?.content==='string'?m.content:'';
    for(const s of sentences(text)){
      if(m.role==='assistant'&&FINDING.test(s))findings.push({seq:n,text:clip(s,240)});
      if(PENDING.test(s))pending.push({seq:n,role:m.role,text:clip(s,240)});
    }
  }
  return {
    files:[...files.values()].slice(-MAX.files),
    checks:[...checks.values()].slice(-MAX.checks),
    errors:errors.slice(-MAX.errors),
    findings:dedupe(findings).slice(-MAX.findings),
    pending:dedupe(pending).slice(-MAX.pending),
    reads:[...reads.values()].slice(-MAX.reads),
  };
}

export const stateEntries=s=>s?['files','checks','errors','findings','pending'].reduce((n,k)=>n+(s[k]?.length||0),0):0;

/** Smaller copies of a state for tight budgets: level 1 trims lists, level 2 keeps the essentials. */
export function trimState(s,level=0){
  if(!s||!stateEntries(s))return null;
  if(level===0)return s;
  const take=(list,n)=>(list||[]).slice(-n);
  if(level===1)return {files:take(s.files,15),checks:take(s.checks,5),errors:take(s.errors,3),
    findings:take(s.findings,5).map(f=>({...f,text:clip(f.text,160)})),pending:take(s.pending,4)};
  return {files:take(s.files,8).map(f=>({path:f.path,ops:f.ops})),checks:take((s.checks||[]).filter(c=>!c.ok),3).map(({cmd,ok,seq})=>({cmd,ok,seq})),
    findings:take(s.findings,3).map(f=>({...f,text:clip(f.text,120)})),pending:take(s.pending,3).map(p=>({...p,text:clip(p.text,140)}))};
}

/** Plain-text form for the summary model and the UI. */
export function stateText(s){
  if(!s||!stateEntries(s))return '';
  const lines=[];
  if(s.files?.length)lines.push('Files changed: '+s.files.map(f=>`${f.path} (${f.ops.join('/')}, #${f.seq})`).join('; '));
  if(s.checks?.length)lines.push('Latest checks: '+s.checks.map(c=>`${c.cmd} → ${c.ok?'pass':'FAIL'+(c.note?' ('+c.note+')':'')} #${c.seq}`).join('; '));
  if(s.errors?.length)lines.push('Tool errors: '+s.errors.map(e=>`#${e.seq} ${e.tool}: ${e.text}`).join('; '));
  if(s.findings?.length)lines.push('Findings: '+s.findings.map(f=>`#${f.seq} ${f.text}`).join(' | '));
  if(s.pending?.length)lines.push('Pending: '+s.pending.map(p=>`#${p.seq} ${p.text}`).join(' | '));
  return lines.join('\n');
}
export const stateTokens=s=>countText(JSON.stringify(s||{}));
export {FINDING,PENDING};
