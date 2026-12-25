import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { callKey } from './agentContinuation.js';
import { controls, readControls, publication } from './customToolSchemas.js';
import { getRecord, listRecords, commitRecord, recordInvocation } from './customToolStore.js';
import { sandbox } from './customToolSandbox.js';

const types = new Set(['integer','number','boolean','string','array','object']);
const isObject = value => value!==null && typeof value==='object' && !Array.isArray(value);
const bytes = obj => Buffer.byteLength(JSON.stringify(obj));
const now = () => new Date().toISOString();
const permissions = ['synchronous computation on supplied JSON only'];
const check = (condition,message) => {if(!condition)throw new Error(message)};
const size = (value,min,max,label) => {
  check(typeof value==='string' && value.trim().length>=min && Buffer.byteLength(value)<=max,
    label+' must contain '+min+' or more characters and at most '+max+' bytes.');
  return value;
};
function validateJson(value,depth=0) {
  check(depth<=24,'Maximum JSON depth is 24.');
  if(value===null||typeof value==='string'||typeof value==='boolean'||Number.isFinite(value))return;
  check(Array.isArray(value)||isObject(value),'Only finite JSON values are supported.');
  for(const child of Object.values(value))validateJson(child,depth+1);
}
function normalizeInputs(fields) {
  check(Array.isArray(fields)&&fields.length>=1&&fields.length<=12,'Define 1 to 12 named inputs.');
  const seen=new Set();
  return fields.map(f=>{
    check(typeof f?.name==='string' && /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(f.name) &&
      !Object.hasOwn(Object.prototype,f.name) && f.name!=='prototype' && !seen.has(f.name),'Duplicate or invalid input name.');
    seen.add(f.name);
    check(types.has(f.type),'Unknown input type for '+f.name);
    if(f.optional!==undefined)check(typeof f.optional==='boolean','optional must be boolean.');
    const field={name:f.name,type:f.type,optional:!!f.optional};
    if(f.description)field.description=size(f.description,1,300,'Field description');
    return field;
  });
}
function validateInput(fields,input) {
  check(isObject(input),'Expected a named argument object.');
  validateJson(input);
  check(bytes(input)<=32768,'Arguments exceed 32 KiB.');
  for(const key of Object.keys(input))check(fields.some(f=>f.name===key),'Unexpected argument '+key.slice(0,50));
  for(const f of fields) {
    const key=f.name;
    if(!Object.hasOwn(input,key)) {
      check(f.optional,'Missing input '+key);
      continue;
    }
    const val=input[key];
    check(f.type==='array'?Array.isArray(val):f.type==='object'?isObject(val):
      f.type==='integer'?Number.isSafeInteger(val):typeof val===f.type,'Expected '+f.type+' for '+key);
  }
}
function examples(fields,items,previous) {
  check(Array.isArray(items)&&items.length<=24,'Expected a list of at most 24 examples.');
  const unique=new Map();
  for (const t of [...previous,...items]) {
    check(isObject(t)&&Object.hasOwn(t,'expected'),'Every example needs input and expected.');
    validateInput(fields,t.input);
    validateJson(t.expected);
    const key=callKey('input',t.input);
    check(!unique.has(key)||isDeepStrictEqual(unique.get(key).expected,t.expected),'Examples contradict a previously specified result.');
    unique.set(key,{input:t.input,expected:t.expected});
  }
  const tests=[...unique.values()];
  check(tests.length>=2&&tests.length<=24,'Supply at least two distinct inputs. Maximum 24 including regressions.');
  check(bytes(tests)<=10000,'Keep synthetic test data within 10000 bytes.');
  return tests;
}
function newDraft(row,args) {
  const base=row.versions.at(-1)?.spec;
  const description=size(args.description??base?.description,1,450,'Description');
  const code=size(args.code??base?.code,1,12000,'JS function body');
  const inputs=normalizeInputs(args.inputs??base?.inputs);
  // Inherit tests from every published revision. A broken draft can be corrected.
  const inherited=row.versions.filter(v=>v.publishedAt).flatMap(v=>v.spec.tests);
  const tests=examples(inputs,args.tests??base?.tests,inherited);
  const spec={description,code,inputs,tests};
  const digest=callKey(row.name,spec);
  check(row.versions.at(-1)?.digest!==digest,'No change to latest version. Test or inspect it instead.');
  return {number:row.versions.length+1,id:randomUUID(),digest,spec,createdAt:now(),
    stats:{calls:0,succeeded:0,elapsedMs:0,samples:[],outputBytes:0,failuresInARow:0}};
}
function versionOf(row,number) {
  const v=row.versions.find(x=>x.number===number);
  check(v,'Unknown version. Check tool_registry.');
  check(callKey(row.name,v.spec)===v.digest,'Tool definition changed outside version management.');
  return v;
}
function isPublished(v) {
  return !!v.publishedAt && v.test?.pass===true && v.test.digest===v.digest;
}
function schema(name,v) {
  const properties={},required=[];
  for(const field of normalizeInputs(v.spec.inputs)) {
    const {name:key,type,optional,description}=field;
    properties[key]={type,...(type==='array'?{items:{}}:{}),...(description?{description}:{})};
    if(!optional)required.push(key);
  }
  return {type:'function',function:{name,
    description:'[Workspace calculation v'+v.number+'] '+v.spec.description,
    parameters:{type:'object',properties,required,additionalProperties:false}}};
}
export function customSchemas(root) {
  return listRecords(root).filter(row=>row.active).map(row=>{
    const v=versionOf(row,row.active);
    check(isPublished(v),'Unverified active tool. Review the registry.');
    return {schema:schema(row.name,v),id:v.id};
  });
}
function summary(row) {
  const latest=row.versions.at(-1);
  const v=row.active?versionOf(row,row.active):latest;
  return {name:row.name,description:v.spec.description,activeVersion:row.active,
    latestVersion:latest.number,latestStatus:latest.test?.pass===false?'failed':
      row.active===latest.number?'active':latest.publishedAt?'inactive':latest.test?.pass?'tested':'draft',
    registeredVersions:row.versions.filter(r=>r.publishedAt).map(r=>r.number),calls:v.stats.calls,
    failuresInARow:v.stats.failuresInARow};
}
function evaluateVersion(row,v) {
  const s=v.stats;
  const times=[...s.samples].sort((a,b)=>a-b);
  return {name:row.name,version:v.number,active:v.number===row.active,
    passedTests:v.test?.pass??null,calls:s.calls,succeeded:s.succeeded,failed:s.calls-s.succeeded,
    successRate:s.calls?s.succeeded/s.calls:null,meanMs:s.calls?Math.round(s.elapsedMs/s.calls):null,
    p95MsRecent:times[Math.ceil(times.length*.95)-1]??null,
    lastUsed:s.lastUsed??null,outputBytes:s.outputBytes,modelCallsDuringCalculation:0,
    recommendation:v.test?.pass===false?'Fix failed tests with tool_update.':
      s.failuresInARow>=2?'Inspect failing inputs. Test a fix, disable or roll back.':
      !s.calls?'No invocation data. Verify a representative call.':
      s.succeeded<s.calls?'Check failures before reuse.':'Keep monitoring.'};
}
const display = v => JSON.stringify(v).slice(0,500);
async function checkExamples(v,signal) {
  const {code,tests}=v.spec;
  const started=performance.now();
  const entries=tests.flatMap(t=>[t,t]);
  let results;
  try {
    results=await sandbox(code,entries.map(t=>t.input),signal);
  } catch(err) {
    signal?.throwIfAborted();
    return {pass:false,reason:String(err.message).slice(0,300),at:now(),digest:v.digest};
  }
  const base={at:now(),digest:v.digest,examples:tests.length,durationMs:Math.ceil(performance.now()-started)};
  for (let i=0;i<entries.length;i++) {
    const result=results[i],expected=entries[i].expected;
    if(!result||result.error!==undefined||!isDeepStrictEqual(result.value,expected)) {
      return {...base,pass:false,case:Math.floor(i/2)+1,reason:result?.error??'Unexpected output',
        expected:display(expected),actual:result&&Object.hasOwn(result,'value')?display(result.value):undefined};
    }
  }
  return {...base,pass:true,checks:entries.length};
}

function result(obj,meta={}) {
  return {output:JSON.stringify(obj),meta};
}
function proof(name,row) {
  return {name,revision:row?.revision??null};
}
export function confirmToolState(root,expected) {
  return (getRecord(root,expected.name)?.revision??null)===expected.revision;
}
export function previewToolChange(root,op,args) {
  check(publication.has(op),'Unsupported state transition.');
  const row=getRecord(root,args.name);
  check(row,'Tool not found in this workspace.');
  const v=versionOf(row,args.version);
  return {revision:row.revision,preview:{active:row.active,latest:row.versions.length,sha256:v.digest,
    description:v.spec.description,permissions,testsPassed:v.test?.pass??false}};
}

export async function manageTool(root,op,args,signal,ctx={}) {
  signal?.throwIfAborted();
  check(controls.has(op),'Unknown management action.');
  if(ctx.restricted)check(readControls.has(op),'Read-only profile.');
  if(op==='tool_registry') {
    const query=String(args.query||'').toLowerCase();
    const items=listRecords(root).map(summary).filter(t=>(t.name+' '+t.description).toLowerCase().includes(query));
    return result({tools:items,count:items.length});
  }
  const {name,version}=args;
  let row=getRecord(root,name);
  const before=row?.revision??null;
  if(ctx.approvedVersion)check(before===ctx.approvedVersion.revision,'Tool changed while awaiting approval. Inspect again.');
  if(op==='tool_create') {
    check(!row,'Tool already exists. Inspect it and use tool_update.');
    row={name,versions:[],active:null};
  } else check(row,'Tool not found in this workspace. Call tool_registry.');
  const latest=row.versions.length;
  let v;
  if(op==='tool_create'||op==='tool_update') {
    if(op==='tool_update')check(version===latest,'Update the latest version shown in tool_registry.');
    v=newDraft(row,args);
    row.versions.push(v);
  } else {
    const optional=['tool_test','tool_evaluate','tool_inspect'].includes(op);
    const defaultVersion=op==='tool_evaluate'&&row.active?row.active:latest;
    v=versionOf(row,optional && version===undefined?defaultVersion:version);
  }
  let enable=false, deleted=false, test;
  switch (op) {
    case 'tool_inspect':
      return result({...summary(row),version:v.number,createdAt:v.createdAt,publishedAt:v.publishedAt,
        permissions,sha256:v.digest,...v.spec,test:v.test,performance:evaluateVersion(row,v)},
        {version:v.number,toolState:proof(name,row)});
    case 'tool_evaluate':
      return result(evaluateVersion(row,v),{version:v.number,toolState:proof(name,row)});
    case 'tool_register':
      check(version===latest && v.test?.pass && v.test?.digest===v.digest,
        'Run tool_test successfully on the latest version before registering.');
      check(row.active!==version,'This version is already active.');
      enable=true;
      break;
    case 'tool_rollback':
      check(v.publishedAt && row.active!==version,'Choose a different previously registered version.');
      enable=true;
      break;
    case 'tool_disable':
      check(row.active===version,'Only the active version can be disabled.');
      row.active=null;
      break;
    case 'tool_delete':
      check(!row.active && version===latest,'Disable the active tool first and specify the latest version for deletion.');
      deleted=true;
      break;
  }
  if(enable||op==='tool_test') {
    test=await checkExamples(v,signal);
    v.test=test;
    if(!test.pass && row.active===v.number)row.active=null;
    if(enable && test.pass) {
      v.publishedAt ||= now();
      row.active=v.number;
    }
  }
  signal?.throwIfAborted();
  ctx.account?.check();
  const saved=commitRecord(root,name,before,deleted?null:row);
  if(ctx.catalog?.syncCustom)ctx.catalog.syncCustom(customSchemas(root),enable&&test?.pass?name:undefined);
  return result(deleted?{name,deleted:true,removedVersions:latest}:
    {...summary(saved),version:v.number,sha256:v.digest,test,
      ...(enable && test?.pass ? {callableOnNextRequest:true} : {})},
    {toolState:proof(name,saved),version:v.number,testPassed:test?.pass,
      noEvidence:test?.pass===false,registryChanged:true});
}

export async function invokeCustom(root,name,args,signal,ctx={}) {
  signal?.throwIfAborted();
  check(!ctx.restricted,'Read-only profile cannot execute workspace code.');
  const row=getRecord(root,name);
  check(row?.active,'Inactive or missing workspace tool. Use tool_registry.');
  const v=versionOf(row,row.active);
  check(isPublished(v),'This version has not passed testing.');
  if (ctx.customSnapshot)check(ctx.customSnapshot.get(name)===v.id,
    'Tool version changed since this request. Inspect the new version first.');
  const started=performance.now();
  let output,ok=false,current;
  try {
    validateInput(v.spec.inputs,args);
    const [execution]=await sandbox(v.spec.code,[args],signal);
    signal?.throwIfAborted();
    if(execution.error!==undefined)throw new Error('Workspace calculation failed: '+execution.error);
    validateJson(execution.value);
    output=JSON.stringify(execution.value);
    ok=true;
  } finally {
    if(!signal?.aborted)current=recordInvocation(root,name,v.id,ok,Math.ceil(performance.now()-started),output?Buffer.byteLength(output):0);
  }
  check(current,'Active version changed during the call. Recheck before using its result.');
  return {output,meta:{toolState:proof(name,row),version:v.number,sha256:v.digest}};
}
