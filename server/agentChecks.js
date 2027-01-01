// Read-only, local evidence. Never execute or import the user's source code.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { getScriptingRuntimes } from './scriptingRuntimes.js';
import { createTwoFilesPatch } from 'diff';
import { assertInsideWorkspace } from './workspace.js';

const pathParam = {type:'string',description:'File relative to the current workspace.'};
const tool = (name,description,properties,required) => ({type:'function',function:{
  name,description,parameters:{type:'object',properties,required}
}});
const checks = ['exists','absent','contains','not_contains','sha256','bytes'];
export const evidenceTools = [
  tool('assert_state','Test a file against a required result. For text use contains or not_contains with expected. Absent means the entire path must be missing and takes no expected value. Use sha256 or bytes only with an independently known expected value. Never guess a digest or size, or copy the result under test as its own expected value. A failed assertion cannot support completion.',
    {path:pathParam,check:{type:'string',enum:checks},expected:{type:'string',description:'Literal non-empty text, SHA-256 hex, or decimal byte count.'}},['path','check']),
  tool('artifact_diff','Compare two local text artifacts, including exact hashes, sizes and a bounded unified diff. Does not edit files.',
    {before:pathParam,after:pathParam},['before','after']),
  tool('code_inspect','Read-only syntax diagnostics for JS/TS, JSON, Python 3 and PowerShell. No target code execution or output files. Symbols and references are JS/TS only.',
    {path:pathParam,operation:{type:'string',enum:['symbols','references','diagnostics']},name:{type:'string'}},['path','operation']),
  tool('vault_read','Retrieve an indexed knowledge vault excerpt by source_id from vault_search. Check freshness and cite the line range.',
    {source_id:{type:'string'}},['source_id']),
];

// Check the lexical path first, then every resolved target. For an absent
// destination validate its nearest existing parent as well (including links).
export function scopedPath(root,file) {
  if (typeof file!=='string' || !file.trim()) throw new Error('A workspace path is required.');
  const info=assertInsideWorkspace(root,file);
  const realRoot=fs.realpathSync(root);
  let cursor=info.resolved;
  while (true) {
    try {
      fs.lstatSync(cursor);
    } catch (err) {
      const parent=path.dirname(cursor);
      if(err.code!=='ENOENT'||parent===cursor)throw err;
      cursor=parent;
      continue;
    }
    assertInsideWorkspace(realRoot,fs.realpathSync(cursor));
    break;
  }
  return info;
}

const digest=b=>createHash('sha256').update(b).digest('hex');
export async function textFile(root,file,max=512*1024) {
  const {resolved,relative}=scopedPath(root,file);
  const st=await fsp.stat(resolved);
  if(!st.isFile()||st.size>max)throw new Error('Expected a regular text file no larger than '+max+' bytes.');
  const data=await fsp.readFile(resolved);
  if(data.length>max||data.includes(0))throw new Error('Expected bounded UTF-8 text.');
  return {text:new TextDecoder('utf-8',{fatal:true}).decode(data),
    info:{path:relative,sha256:digest(data),bytes:data.length}};
}

// A model sometimes includes its own quotes or pattern delimiters in a
// literal check. Record only the relation to the exact, complete file. Do
// not interpret a pattern, modify the check, or return the source.
function enclosesInput(expected,content){
  if(!content||content.length>=expected.length||!/[\p{L}\p{N}]/u.test(content))return false;
  const at=expected.indexOf(content);
  if(at<1)return false;
  const pair={'(':')','[':']','{':'}','^':'$',"'":"'","\"":"\"","`":"`",'“':'”','‘':'’'};
  let end=expected.length;
  for(let i=0;i<at;){
    if(!pair[expected[i]]||pair[expected[i]]!==expected[--end])return false;
    i+=i+3<=at&&expected.startsWith('(?:',i)?3:1;
  }
  return end===at+content.length;
}

export async function assertState(root,{path:file,check,expected,whole=false},signal) {
  const invalid=message=>{throw Object.assign(new Error(message),{invalidAssertion:true})};
  if(!checks.includes(check))invalid('Unknown assertion.');
  if(['contains','not_contains','sha256','bytes'].includes(check) && (typeof expected!=='string'||!expected||expected.length>4096))
    invalid('Supply expected as a non-empty string up to 4096 characters.');
  if(check==='sha256'&&!/^[a-f0-9]{64}$/i.test(expected))invalid('Expected a SHA-256 value.');
  if(check==='bytes'&&!/^\d{1,16}$/.test(expected))invalid('Expected an integer byte count.');
  const {resolved,relative}=scopedPath(root,file);
  const stat=await fsp.stat(resolved).catch(err=>{if(err.code!=='ENOENT')throw err;return null});
  const facts={path:relative,check,exists:!!stat,bytes:stat?.size};
  let enclosed=false;
  let pass=check==='absent'?!stat:check==='exists'&&!!stat?.isFile();
  if(stat?.isFile()){
    if(check==='bytes')pass=stat.size===Number(expected);
    if(check==='contains'||check==='not_contains'){
      const {text,info}=await textFile(root,file,2*1024*1024);
      facts.sha256=info.sha256;
      const at=text.indexOf(expected);
      const full=text.replace(/\r?\n$/,'');
      pass=check==='not_contains' ? at===-1 : whole ? full===expected : at!==-1;
      if(!pass&&!whole&&check==='contains')enclosed=enclosesInput(expected,full);
      if(pass&&at!==-1){
        facts.line=text.slice(0,at).split('\n').length;
        if(at===0&&full===expected)facts.wholeFile=true;
      }
    }
    // A guessed byte count must not be retired against a different revision
    // of equal size. Only hash bounded failures here. Larger inputs retain
    // their original blocking result unless the exact check passes.
    if(check==='sha256'||(check==='bytes'&&!pass&&stat.size<=2*1024*1024)){
      const hash=createHash('sha256');
      for await(const part of fs.createReadStream(resolved,{signal}))hash.update(part);
      facts.sha256=hash.digest('hex');
      if(check==='sha256')pass=facts.sha256===expected.toLowerCase();
    }
  }
  return {output:JSON.stringify({...facts,pass}),meta:{path:relative,asserted:pass,noEvidence:!pass,sha256:facts.sha256,
    ...(facts.line?{line:facts.line}:{}),...(facts.wholeFile?{wholeFile:true}:{}),...(enclosed?{enclosedInput:true}:{}),
    ...(!pass?{exists:facts.exists,bytes:facts.bytes}:{})}};
}

// A null digest denotes a first check of an explicit user request. Only expose the
// match the user supplied, never adjacent text or private test arguments.
export async function readMatchingEvidence(root,proof,expectedHash,signal) {
  signal.throwIfAborted();
  const {text,info}=await textFile(root,proof.path,2*1024*1024);
  signal.throwIfAborted();
  const start=text.indexOf(proof.expected);
  if((expectedHash!==null&&info.sha256!==expectedHash)||start===-1)return null;
  return {...info,match:text.slice(start,start+proof.expected.length),
    line:1+(text.slice(0,start).match(/\n/g)||[]).length,byteOffset:Buffer.byteLength(text.slice(0,start))};
}

export async function compareArtifacts(root,{before,after}) {
  const [a,b]=await Promise.all([textFile(root,before,256*1024),textFile(root,after,256*1024)]);
  const identical=a.info.sha256===b.info.sha256;
  const patch=identical?'':createTwoFilesPatch(a.info.path,b.info.path,a.text,b.text,'','',
    {context:2,maxEditLength:1500,timeout:500});
  const clipped=patch==null||patch.length>14000;
  return {output:JSON.stringify({identical,before:a.info,after:b.info,truncated:clipped})+
    (patch?'\n'+patch.slice(0,14000):identical?'':'\nDiff unavailable within limits. Compare smaller excerpts.'),
    meta:{identical,beforeHash:a.info.sha256,afterHash:b.info.sha256}};
}

// Parse a bounded in-memory copy. Do not import a workspace module, use
// its virtualenv, evaluate a command supplied by the model, or write pyc.
const pythonParser = [
  'import sys,json',
  'try:',
  '    compile(sys.stdin.buffer.read().decode("utf-8"), "<source>", "exec", dont_inherit=True)',
  'except SyntaxError as e:',
  '    print(json.dumps([{"line":e.lineno,"column":e.offset,"message":e.msg[:400]}]))',
  'else:',
  '    print("[]")',
].join('\n');
async function parsePython(text,signal) {
  const exe=(await getScriptingRuntimes())?.python?.exe;
  if(!exe||!path.isAbsolute(exe))throw Error('Python 3 interpreter unavailable for syntax inspection.');
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const child=execFile(exe,['-I','-B','-S','-c',pythonParser],
      {signal,timeout:15000,windowsHide:true,maxBuffer:65536,cwd:path.dirname(exe)},
      (err,out)=>{
        if(err)return reject(new Error('Python syntax inspection did not finish.'));
        try{
          const rows=JSON.parse(out);
          if(!Array.isArray(rows))throw Error();
          resolve(rows);
        }catch{reject(new Error('Invalid Python syntax result.'))}
      });
    child.stdin.on('error',reject);
    child.stdin.end(text,'utf8');
  });
}

// Pass source only as data. Never interpolate the workspace file into
// the executable command or dot-source it to obtain diagnostics.
const parseScript=Buffer.from([
  '[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)',
  '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)',
  '$ErrorActionPreference="Stop"',
  '$tokens=$null; $errors=$null',
  '$null=[System.Management.Automation.Language.Parser]::ParseInput([Console]::In.ReadToEnd(),[ref]$tokens,[ref]$errors)',
  '$rows=@($errors | Select-Object -First 51 | ForEach-Object { @{line=$_.Extent.StartLineNumber;column=$_.Extent.StartColumnNumber;message=$_.ErrorId} })',
  'ConvertTo-Json -InputObject $rows -Compress',
].join('\n'),'utf16le').toString('base64');
async function parsePowerShell(text,signal){
  const bin=process.platform==='win32'?path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'):'pwsh';
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const child=execFile(bin,['-NoProfile','-NonInteractive','-EncodedCommand',parseScript],
      {signal,timeout:15000,windowsHide:true,maxBuffer:65536},(err,out)=>{
        if(err)return reject(Error('PowerShell syntax inspection did not finish.'));
        try{
          const rows=JSON.parse(out);
          if(!Array.isArray(rows))throw Error();
          resolve(rows);
        }catch{reject(Error('Invalid PowerShell syntax result.'))}
      });
    child.stdin.on('error',reject);
    child.stdin.end(text,'utf8');
  });
}

export async function inspectCode(root,{path:file,operation,name},signal) {
  if(operation==='diagnostics'&&/\.(?:json|pyw?|ps[dm]?1)$/i.test(file)){
    const {text,info}=await textFile(root,file);
    let items=[];
    if(/\.json$/i.test(file)){
      try{JSON.parse(text)}catch{items=[{message:'Invalid JSON syntax.'}]}
    }else if(/\.ps[dm]?1$/i.test(file))items=await parsePowerShell(text,signal);
    else items=await parsePython(text,signal);
    return {output:JSON.stringify({...info,operation,scope:'single file',count:items.length,items:items.slice(0,50),truncated:items.length>50}),
      meta:{path:info.path,sha256:info.sha256,diagnostics:items.length,noEvidence:items.length>0}};
  }
  if(!/\.[cm]?[jt]sx?$/i.test(file))throw new Error('Use JS/TS for symbols and references. Syntax diagnostics also support JSON, Python and PowerShell.');
  const {text,info}=await textFile(root,file);
  const ts=(await import('typescript')).default;
  const unit='sample'+path.extname(file).toLowerCase();
  const source=ts.createSourceFile(unit,text,ts.ScriptTarget.Latest,true);
  const position=(index)=>{
    const {line,character}=source.getLineAndCharacterOfPosition(index);
    return {line:line+1,column:character+1};
  };
  const items=[];
  if(operation==='diagnostics'){
    for(const d of source.parseDiagnostics)items.push({code:d.code,...position(d.start||0),message:ts.flattenDiagnosticMessageText(d.messageText,' ')});
  }else if(operation==='symbols'||operation==='references'){
    const refs=operation==='references';
    if(refs&&(!name||typeof name!=='string'))throw new Error('Supply the declared symbol name.');
    const declarations=[];
    function visit(node){
      if(node.name&&ts.isIdentifier(node.name)&&ts.isDeclaration(node)&&(!refs||node.name.text===name)){
        const index=node.name.getStart(source);
        if(refs)declarations.push(index);
        else items.push({name:node.name.text.slice(0,160),kind:ts.SyntaxKind[node.kind],...position(index)});
      }
      ts.forEachChild(node,visit);
    }
    visit(source);
    if(refs){
      // A single-file language service with no module/file-system resolution.
      const service=ts.createLanguageService({
        getScriptFileNames:()=>[unit],getScriptVersion:()=>'1',getCurrentDirectory:()=>'',
        getCompilationSettings:()=>({noLib:true,noResolve:true,allowJs:true,target:ts.ScriptTarget.Latest}),
        getDefaultLibFileName:()=>'',fileExists:p=>p===unit,readFile:p=>p===unit?text:undefined,
        getScriptSnapshot:p=>p===unit?ts.ScriptSnapshot.fromString(text):undefined
      });
      try {
        const seen=new Set();
        for(const index of declarations.slice(0,20)){
          const refs=service.getReferencesAtPosition(unit,index)||[];
          for(const r of refs){
            if(seen.has(r.textSpan.start))continue;
            seen.add(r.textSpan.start);
            items.push({...position(r.textSpan.start),declarationLine:position(index).line,write:!!r.isWriteAccess});
          }
        }
      }finally{service.dispose()}
    }
  }else throw new Error('Unknown inspection operation.');
  const shown=items.slice(0,100);
  for(const item of shown)if(item.message)item.message=item.message.slice(0,500);
  while(JSON.stringify(shown).length>20000)shown.pop();
  return {output:JSON.stringify({...info,operation,scope:'single file',count:items.length,items:shown,truncated:shown.length<items.length}),
    meta:{path:info.path,sha256:info.sha256,diagnostics:operation==='diagnostics'?items.length:undefined,noEvidence:operation==='diagnostics'&&items.length>0}};
}
