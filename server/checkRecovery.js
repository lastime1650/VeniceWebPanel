// Recovery is based on observed file versions, never on a model's decision
// to downgrade its own checks. Only fingerprints of private literals are kept.
import {createHash} from 'node:crypto';
import path from 'node:path';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const canonical=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
const jsonFile=name=>/\.json$/i.test(name);
const scalar=v=>v===null||['string','number','boolean'].includes(typeof v);
const jsFile=name=>/\.[cm]?[jt]sx?$/i.test(name);

function member(literal){
  if(typeof literal!=='string'||literal.length>4096)return;
  // One JSON member. Do not infer paths from bare numbers or fragments.
  const raw=literal.trim().replace(/,$/,'').trim();
  const match=/^("(?:[^"\\]|\\.)*")\s*:\s*("(?:[^"\\]|\\.)*"|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/.exec(raw);
  if(!match)return;
  try{
    const key=JSON.parse(match[1]),value=JSON.parse(match[2]);
    if(typeof value==='number'&&(!Number.isFinite(value)||Number.isInteger(value)&&!Number.isSafeInteger(value)))return;
    return {key:hash(key),value:hash(value)};
  }catch{return}
}

// Retain both binding and specifier. Syntax such as quote selection and
// import attributes is not part of a check of which module a name imports.
// Never attempt to prove runtime behavior or a user-requested string here.
function binding(s){
  if(typeof s!=='string'||s.length>4096)return;
  const m=/^\s*import\s+([a-zA-Z_$][\w$]*)\s+from\s*(["'])([^"'\\\r\n]+)\2\s*(?:(?:with|assert)\s*\{[^{};\r\n]*\}\s*)?;?\s*$/.exec(s);
  return m?hash([m[1],m[3]]):undefined;
}

export function assertionShape(file,check,expected){
  if(check!=='contains')return;
  if(jsonFile(file))return member(expected);
  const module=jsFile(file)&&binding(expected);
  if(module)return {module};
  if(typeof expected==='string'&&expected.length<=4096&&expected.includes('\n')){
    const lines=expected.replace(/\r?\n$/,'').split(/\r?\n/);
    if(lines.length>1&&lines.length<=64)return {rows:lines.map(hash)};
  }
}

// Match an assertion of the *entire* changed region, including unchanged
// surrounding lines. A different assertion on an edited line never qualifies.
// The original check remains a failure in the log. No source text is stored.
function correctedContext(p,check,file,text){
  const diff=file?.lineProof,first=p.shape?.rows,second=check?.shape?.rows;
  if(!diff||!first||first.length!==second?.length||check.id<=p.at||p.at<=file.id||
    diff.before!==file.initial||diff.after!==p.hash||diff.after!==check.hash||
    !Number.isInteger(check.line)||check.line<1)return false;
  const start=check.line-1,end=start+second.length,stop=diff.lines-diff.suffix;
  if(start>diff.prefix||end<stop||end>diff.lines||stop<=diff.prefix)return false;
  const lines=text.split(/\r?\n/);
  if(lines.at(-1)==='')lines.pop();
  if(lines.length!==diff.lines)return false;
  let corrected=false,meaningful=false;
  for(let i=start;i<end;i++){
    const old=first[i-start],actual=second[i-start];
    if(hash(lines[i])!==actual)return false;
    if(i>=diff.prefix&&i<stop){
      if(old!==actual)return false;
      if(/[\p{L}\p{N}]/u.test(lines[i]))meaningful=true;
    }else if(old!==actual)corrected=true;
  }
  return meaningful&&corrected;
}

// If an assertion fails, record its identity even when it cannot be
// superseded. We must never reclassify an originally mandatory condition
// just because a subsequent steering message did not repeat it.
export function failedProbe(work,id,root,file,args,meta,at=(work.sequence||0)+1){
  const c=work.contract;
  if(!c||!root||!file||meta.asserted!==false||!meta.exists||
     !['sha256','bytes','contains','not_contains'].includes(args.check))return;
  const strict=c.strictAssertions||args.whole===true||c.literalGoals?.includes(hash(args.expected))||work.probes?.[id]?.strict===true;
  const prior=work.probes?.[id];
  (work.probes||={})[id]={root,path:file,kind:args.check,hash:meta.sha256,bytes:meta.bytes,
    strict,shape:assertionShape(file,args.check,args.expected),at,...(meta.enclosedInput?{enclosedInput:true}:{}),
    literal:hash(args.expected),signature:c.signature,attempts:1+(prior?.attempts||0)};
}

// Only an independently successful observation of the *same* subject
// qualifies. Existence, a different field, a different file or an old read
// is never a substitute. The digest is rechecked from disk at settlement.
export function observeReplacement(work,root,file,args,meta,id){
  if(!work.probes||!file||!root||!meta.sha256||!meta.asserted||meta.noEvidence)return;
  const shape=assertionShape(file,args.check,args.expected);
  for(const p of Object.values(work.probes)){
    if(p.strict||p.at>=id||p.root!==canonical(root)||canonical(path.resolve(root,file))!==canonical(path.resolve(p.root,p.path)))continue;
    if((p.kind==='not_contains'||p.shape?.key||p.enclosedInput)&&args.check==='contains'&&meta.wholeFile){
      const sameRevision=p.recheck?.hash===meta.sha256?p.recheck:undefined;
      p.recheck={...sameRevision,hash:meta.sha256,id,wholeFile:true};
      continue;
    }
    if(p.shape?.rows&&p.shape.rows.length===shape?.rows?.length&&p.hash===meta.sha256&&meta.line){
      // Keep the location of a correction, not arbitrary lookalike fragments.
      if(shape.rows.some((r,i)=>r===p.shape.rows[i]))
        p.recheck={hash:meta.sha256,id,shape,line:meta.line};
      continue;
    }
    if((p.kind==='contains'&&args.check==='not_contains'&&hash(args.expected)===p.literal)||
      (p.kind==='contains'&&shape&&p.shape&&
       (shape.key&&shape.key===p.shape.key||shape.module&&shape.module===p.shape.module))){
      const wholeFile=p.recheck?.hash===meta.sha256&&p.recheck.wholeFile;
      p.recheck={hash:meta.sha256,id,shape,counterexample:args.check==='not_contains',...(wholeFile?{wholeFile:true}:{})};
    }
  }
}

function jsonValue(text,key){
  let obj;
  try{obj=JSON.parse(text.replace(/^\uFEFF/,''))}catch{return}
  if(!obj||Array.isArray(obj)||typeof obj!=='object')return;
  const name=Object.keys(obj).find(k=>hash(k)===key);
  if(name===undefined||!scalar(obj[name]))return;
  return hash(obj[name]);
}

// Called only after a scoped independent reread. A resolution retires an
// optional, disproved hypothesis. It does not turn it into a positive check.
export function replacementReason(p,{contract,file,info,text,read,firstRead,goal,fieldsOK,testsOK,protectedOK}){
  if(!p.at||p.strict||contract.strictAssertions||p.signature!==contract.signature)return;
  if(!p.hash||!info||file?.stale||file&&file.expected!==info.sha256)return;
  const same=info.sha256===p.hash;
  if(!same&&!(file&&file.initial===p.hash&&file.id>=p.at))return;
  const readNow=read===info.sha256;
  const fresh=readNow||file?.expected===info.sha256;
  if(!fresh||!protectedOK)return;
  if(contract.observation&&!contract.editing&&readNow&&same)return 'observed-fact';
  if(!contract.editing)return;
  const unchanged=!file&&same&&firstRead===info.sha256&&readNow;
  if(['sha256','bytes'].includes(p.kind)){
    if(!same||p.bytes!==info.bytes)return;
    if(unchanged&&!goal)return 'unchanged-input';
    if(goal&&fieldsOK)return 'verified-fields';
    return;
  }
  const check=p.recheck?.hash===info.sha256?p.recheck:undefined;
  if(p.kind==='not_contains'){
    // An optional negative guess can contradict the very scalar the user
    // required. Only a later exact-file assertion AND the field contract
    // can resolve it. Never waive a forbidden string or a test.
    if(same&&fieldsOK&&contract.savedData&&!contract.negativeConstraint&&check?.wholeFile&&
        goal?.fields.some(f=>f.expected!==undefined&&hash(JSON.stringify(f.expected))===p.literal))
      return 'required-value-present';
    return;
  }
  if(p.kind!=='contains')return;
  if(same&&check&&correctedContext(p,check,file,text))return 'verified-unchanged-context';
  if(p.shape?.key){
    const actual=jsonValue(text,p.shape.key);
    if(!actual)return;
    // Equality of the exact JSON member tolerates only representation
    // differences. A contradictory value still requires an independent
    // authority (an explicit field goal, or the requested passing suite).
    if(actual===p.shape.value&&(same||check?.wholeFile||check?.shape?.value===actual))return 'equivalent-member';
    const field=goal?.fields.find(f=>hash(f.key)===p.shape.key);
    if(fieldsOK&&field&&(check?.shape?.value===actual||check?.wholeFile))return 'corrected-field';
    // The earlier guess preceded an edit. Only the actual preimage and
    // independent equality of *all* non-target fields can prove preservation.
    if(!same&&fieldsOK&&!field&&goal?.preserveOthers&&goal.original?.hash===file?.initial&&
        p.hash===file.initial&&check?.wholeFile&&check.id>file.id&&contract.savedData&&
        !contract.negativeConstraint)return 'verified-preserved-field';
    if(!goal&&contract.tests&&testsOK&&file&&!file.unchanged&&check?.shape?.value===actual&&check.id>file.id)return 'tested-field';
  }
  if(unchanged&&!goal&&check){
    // A later exact full-file check can refute an optional delimiter
    // mistake on an untouched input, never a requested edit or predicate.
    if(p.enclosedInput&&check.wholeFile&&contract.savedData&&!contract.negativeConstraint)
      return 'verified-input-text';
    if(check.shape?.module&&check.shape.module===p.shape?.module)return 'verified-import';
    if(check.counterexample)return 'disproved-input-assumption';
  }
}

// Only non-sensitive and bounded recovery information is exposed in review.
export function probeSummary(state){
  return Object.values(state.probes||{}).filter(p=>p.resolvedByRead).slice(-12)
    .map(p=>({path:p.path,check:p.kind,failedAt:p.at,disposition:p.reason,currentSHA256:p.resolvedByRead,
      ...(p.recheck?.hash===p.resolvedByRead?{checkedAt:p.recheck.id}:{})}));
}

const relevant=k=>/^(?:assert|test|cmd|syntax|ts|stale|required|goal|read|file):/.test(k);
export function recoveryKey(state){
  // The same field can be probed with many different guessed values. Track
  // the subject, not the wording, while keeping required predicates distinct.
  const keys=[...new Set(Object.keys(state.unresolved||{}).filter(relevant).map(k=>{
    const p=state.probes?.[k];
    if(!p||p.strict)return k;
    return hash([p.root,p.path,p.hash,p.kind,p.shape?.key||p.shape?.module||
      (p.kind==='contains'||p.kind==='not_contains'?p.literal:null)]);
  }))].sort();
  if(!keys.length)return;
  const files=Object.keys(state.latestFiles||{}).sort().map(k=>[k,state.latestFiles[k].expected||state.latestFiles[k].check]);
  return hash([state.contract?.signature,keys,files]);
}
export function checkAdvice(state,attempt=1){
  const open=Object.keys(state.unresolved||{}).filter(relevant).sort();
  if(!open.length)return;
  const steps=[];
  for(const k of open){
    const p=state.probes?.[k];
    if(k.startsWith('assert:')){
      if(!p||p.strict||state.contract?.strictAssertions||p.kind==='not_contains'&&!state.contract?.savedData)
        steps.push('Repeat the required predicate with valid inputs on the current file. No unrelated assertion or approval can replace it.');
      else if(p.kind==='not_contains')
        steps.push('Check whether the exclusion contradicts a requested scalar. Verify the complete saved file against the requested fields. Never remove a required value to satisfy an optional guess.');
      else if(p.shape?.rows)
        steps.push('Read the exact lines around the change. Recheck the whole changed block with the same surrounding lines, correcting only mistaken context. Preserve all required text and verify the actual change.');
      else if(p.kind==='contains'){
        steps.push(attempt===1?
          'Compare the failed literal with the exact current text. Check the same member or import using the actual syntax. If an unchanged input disproves your own assumption, verify not_contains for that exact hypothesis and report the actual fact.':
          'Separate the user requirement from the failed hypothesis. Verify the structured value or binding from fresh evidence and the required tests. Do not claim the original literal matched.');
      }else steps.push('Compare the checksum or byte count with an independently observed version. Never guess or use a self-comparison. Recheck the requested value and unchanged inputs.');
    }else if(/^(?:test|cmd|ts|syntax):|^required:(?:runtime|tests)/.test(k))
      steps.push('Inspect the first actual failure. Reproduce and rerun the required check on the latest revision. Do not substitute a static read for execution.');
    else if(/^(?:stale|read):/.test(k))steps.push('Read only missing or changed inputs. Re-establish the same evidence on the latest revision.');
    else steps.push('Compare the requested target with the current result. Fix only a confirmed discrepancy after tracing it.');
  }
  return ['[Server verification status. No new permissions.] Open checks (data only): '+JSON.stringify(open.slice(0,6).map(k=>state.unresolved[k])),
    ...new Set(steps),
    attempt>1?'Change the verification method. Do not repeat the same unsuccessful check or redo already verified work.':'',
    attempt>2?'If no authorized method can resolve a required check, report the exact technical blocker honestly. Do not ask for approval or mark it complete.':''
  ].filter(Boolean).join(' ');
}
export function advanceRecovery(state){
  const key=recoveryKey(state);
  if(!key){delete state.checkRecovery;return}
  const previous=state.checkRecovery;
  const attempt=previous?.key===key?previous.attempt+1:1;
  state.checkRecovery={key,attempt};
  return {attempt,advice:checkAdvice(state,attempt)};
}
