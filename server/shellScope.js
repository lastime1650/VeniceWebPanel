// Classify only literal operations. Unknown PowerShell stays behind the
// investigation gate. These are evidence roles, never shell permissions.
import path from 'node:path';

// A small positive grammar for inspection pipelines. Never evaluate a script
// to classify it. Dynamic expressions, writes, redirection and unknown stages
// still go through the ordinary change checks and shell permission handling.
const reader=/^(?:Get-(?:Location|ChildItem|Content|Item|ItemProperty|Command|Process|FileHash|Date|Service)|Select-String|Test-Path|Resolve-Path|git\s+(?:status|diff|log|show|grep|ls-files)|rg)(?=\s|$)/i;
const projection=/^(?:Select-Object|Sort-Object|Group-Object|Measure-Object|Select-String|Format-Table|Format-List|Out-String|ConvertFrom-Json|ConvertTo-Json)(?=\s|$)/i;
const predicate=/^Where-Object\s+\{\s*\$_(?:\.[\w]+)+\s+-(?:eq|ne|gt|ge|lt|le|(?:not)?(?:match|like))\s+(?:'[^']*'|"[^"]*"|-?\d+(?:\.\d+)?|\$(?:true|false|null))\s*\}$/i;
function lookup(command){
  const cmd=String(command||'').trim()
    .replace(/^\$ProgressPreference\s*=\s*(?:'SilentlyContinue'|"SilentlyContinue")\s*;\s*/i,'')
    .replace(/\|[ \t]*\r?\n[ \t]*/g,'|');
  if(!cmd||/\s(?:-o|--pathspec-from-file|--config|--textconv|--output[^\s]*)(?:[=\s]|$)/i.test(cmd)||/[\r\n;&><()@\x60#\u2018-\u201f]|--(?:output|exec|ext-diff|pre|open-files-in-pager|paginate|%)(?:\b|$)|-(?:PipelineVariable|pv)\b/i.test(cmd))return false;
  const stages=cmd.split('|').map(s=>s.trim());
  return stages.every((stage,i)=>{
    // Only this fixed comparison may contain a script block or variable.
    if(i&&predicate.test(stage)&&!/\$(?!_(?:\.|\b)|(?:true|false|null)\b)/i.test(stage))return true;
    if(/[$\{\}]/.test(stage))return false;
    // Prevent a quote from spanning a pipe and changing the parsed command.
    if(/['"]/.test(stage.replace(/'[^']*'|"[^"]*"/g,'')))return false;
    return i?projection.test(stage):reader.test(stage);
  });
}

const key=f=>process.platform==='win32'?path.normalize(f).toLowerCase():path.normalize(f);
const unique=items=>[...new Map(items.map(f=>[key(f),f])).values()];
const filename=s=>typeof s==='string'&&s.length>0&&!/^[-~]/.test(s)&&!/[?*[\]<>|\x00-\x1f]/.test(s)&&
  !s.replace(/^[a-z]:[\\/]/i,'').includes(':')&&!/^[\\/]{2}/.test(s)&&!/[. ]$/.test(s);
const inDir=(cwd,f)=>cwd&&!path.isAbsolute(f)?path.join(cwd,f):path.normalize(f);
const writer=/^(?:Set-Content|Add-Content|Clear-Content|Out-File|New-Item|Remove-Item|Copy-Item|Move-Item|Rename-Item|Export-Csv|Export-Clixml|Tee-Object|sc|ac|clc|rm|del|erase|ri|ni|cp|copy|cpi|mv|move|mi|ren|rni|tee)$/i;
const simpleWriter=/^(?:Set-Content|Add-Content|Clear-Content|Out-File|Export-Csv|Export-Clixml|Tee-Object|tee)$/i;
const writes=/(?:^|[;|\r\n&{}(])\s*(?:[\w.]+\\)?(?:Set-Content|Add-Content|Clear-Content|Out-File|Export-Csv|Export-Clixml|Tee-Object|New-Item|Remove-Item|Copy-Item|Move-Item|Rename-Item|sc|ac|clc|rm|del|erase|ri|ni|cp|copy|cpi|mv|move|mi|ren|rni|tee)\b|>+(?!&1\b)|-RedirectStandard(?:Output|Error)\b/i;
const movement=/^(?:cd|chdir|sl|Set-Location)\s+(?:(?:-LiteralPath|-Path)\s+)?/i;
const atom=/(?:'((?:[^']|'')*)'|"([^"$]*)"|([^\s'"\x60$;|<>@{}()[\]&,#]+))(?=\s|$)/y;
function words(s){
  const result=[];
  let i=0;
  while(i<s.length){
    if(/\s/.test(s[i])){i++;continue}
    atom.lastIndex=i;
    const m=atom.exec(s);
    if(!m)return;
    result.push(m[1]?.replaceAll("''","'")??m[2]??m[3]);
    i=atom.lastIndex;
  }
  return result;
}

// Parse a single destination, including flags preceding -LiteralPath.
// Unrecognized switches, wildcards and expandable destinations fail closed.
function destination(tokens){
  let result;
  for(let i=1;i<tokens.length;i++){
    const word=tokens[i];
    if(/^-(?:Encoding|Value|InputObject|Width|Delimiter|ErrorAction|QuoteFields)$/i.test(word)){i++;continue}
    if(/^-(?:Force|Append|NoClobber|NoNewline|NoTypeInformation|Confirm:\$false|PassThru|NoEnumerate)$/i.test(word))continue;
    const named=/^-(?:LiteralPath|Path|FilePath)$/i.test(word);
    if(!named&&word.startsWith('-'))return;
    const file=named?tokens[++i]:word;
    if(result){
      if(named||!/^(?:Set-Content|Add-Content)$/i.test(tokens[0]))return;
      continue;
    }
    if(!filename(file))return;
    result=file;
  }
  return result;
}
function native(parts){
  if(!parts?.length)return;
  const [bin,...args]=parts;
  const exe=bin.toLowerCase().replace(/\.exe$/,'').replace(/^(npm|pnpm|yarn)\.cmd$/,'$1');
  const py=/^(?:py|python|python3)$/.test(exe);
  if(py&&exe==='py'&&args[0]==='-3')args.shift();
  if(py&&args[0]==='-B')args.shift();
  const first=args.shift();
  if(!first)return;
  if(/^(?:pwsh|powershell)$/.test(exe)){
    const flags=[first,...args];
    while(/^-(?:NoProfile|NonInteractive|NoLogo)$/i.test(flags[0]))flags.shift();
    if(flags.length===2&&/^-File$/i.test(flags[0])&&filename(flags[1])&&/\.ps1$/i.test(flags[1]))
      return {kind:'launch',inputs:[flags[1]]};
    return;
  }
  if((py||/^(?:node|npm|pnpm)$/.test(exe))&&first==='--version'&&!args.length)return {kind:'lookup'};
  const syntax=(files,ext)=>files.length&&files.every(f=>filename(f)&&ext.test(f))?{kind:'syntax',inputs:files}:undefined;
  if(exe==='node'&&['--check','-c'].includes(first)&&args.length===1)return syntax(args,/\.[cm]?js$/i);
  if(py&&first==='-m'&&args[0]==='py_compile')return syntax(args.slice(1),/\.pyw?$/i);
  if(/^(?:npm|pnpm|yarn)$/.test(exe)){
    const action=first==='run'?args.shift():first;
    if(!/^(?:test|check|lint|typecheck|build|start|dev|serve)(?::[\w-]+)?$/.test(action)||args.some(a=>a!=='--'&&a!=='--runInBand'))return;
    const kind=/^(?:dev|start|serve)/.test(action)?'launch':action.startsWith('build')?'build':action.startsWith('test')?'test':'check';
    return {kind,inputs:['package.json'],runner:kind==='test'?exe+' '+action:undefined};
  }
  // Preserve other existing test receipts without promoting these processes
  // to diagnostic calls. They still require the normal investigation.
  if(['go','cargo','dotnet','bun'].includes(exe)&&first==='test'&&
      args.every(a=>/^[\w./\\-]+$/.test(a)&&!a.startsWith('-')))
    return {kind:'unknown',runner:exe+' test'};
  if((exe==='npx'&&['vitest','jest'].includes(first))||['vitest','jest'].includes(exe)){
    const params=exe==='npx'?args:[first,...args];
    const files=params.filter(p=>!['run','--run','--runInBand'].includes(p));
    if(files.every(f=>filename(f)&&/\.[cm]?[jt]sx?$/i.test(f)))
      return {kind:'unknown',runner:exe==='npx'?first:exe,inputs:files};
  }
  let runner,files;
  if(exe==='node'&&first==='--test'){runner='node';files=args}
  else if(py&&first==='-m'&&/^(?:unittest|pytest)$/.test(args[0])){runner=args.shift();files=args}
  else if(exe==='pytest'){runner='pytest';files=[first,...args]}
  if(runner){
    const tests=files.filter(f=>!['-v','-q','--verbose','--quiet','--'].includes(f));
    if(tests.every(f=>filename(f)&&(runner==='node'?/\.[cm]?[jt]sx?$/i:/\.py$/i).test(f)))
      return {kind:'test',runner,inputs:tests};
    return;
  }
  if(((py&&/\.pyw?$/i.test(first))||(exe==='node'&&/\.[cm]?js$/i.test(first)))&&filename(first)&&!args.length)
    return {kind:'launch',inputs:[first]};
}

function contentInputs(line){
  const [bin,...args]=words(line.split('|')[0].trim())||[];
  if(!/^Get-Content$/i.test(bin))return [];
  const inputs=[];
  for(let i=0;i<args.length;i++){
    const item=args[i];
    if(/^-(?:Encoding|ReadCount|TotalCount|Tail|Delimiter|ErrorAction)$/i.test(item)){i++;continue}
    if(/^-(?:Raw|Force|LiteralPath|Path)$/i.test(item))continue;
    if(!filename(item))return [];
    inputs.push(item);
  }
  return inputs;
}

function commandShape(raw){
  const text=raw.trim().replace(/^\$ProgressPreference\s*=\s*(?:'SilentlyContinue'|"SilentlyContinue")\s*;\s*/i,'')
    .replace(/\|[ \t]*\r?\n[ \t]*/g,'|');
  if(!text)return {kind:'unknown',issue:'empty'};
  // Do not split quoted separators into a fake second operation.
  const quoted=text.match(/'(?:''|[^'])*'|"(?:""|[^"])*"/g)||[];
  const opaque=/[\x60\u2018-\u201f]/.test(text)||quoted.some(s=>/[;|>\r\n]/.test(s));
  const fallback={kind:'unknown',...(writes.test(text)?{issue:'ambiguous-output'}:{})};
  if(opaque)return fallback;
  const lines=text.split(/\s*(?:;|\r?\n)\s*/).filter(Boolean);
  while(/^(?:\$ErrorActionPreference\s*=\s*(['"])Stop\1|\$ProgressPreference\s*=\s*(['"])SilentlyContinue\2)$/i.test(lines[0]))lines.shift();
  let cwd='';
  if(movement.test(lines[0])){
    const arg=words(lines.shift().replace(movement,''));
    if(arg?.length!==1||arg[0]!=='.'&&!filename(arg[0]))return {kind:'unknown',issue:'dynamic-directory'};
    cwd=arg[0];
  }
  const at=p=>inDir(cwd,p);
  if(!lines.length)return fallback;
  if(lines.every(lookup))return {kind:'lookup',cwd,reads:lines.flatMap(contentInputs).map(at)};
  const exit=/^exit\s+\$LASTEXITCODE$/i.test(lines.at(-1));
  if(exit)lines.pop();
  // One native check can be preceded by literal filesystem observations.
  // Never attribute an aggregate exit to several native commands. Do not
  // let printed output from a prelude manufacture a test summary.
  if(lines.length>1||/\s+2>&1$/.test(lines[0])){
    const action=native(words((lines.at(-1)||'').replace(/\s+2>&1$/,'')));
    if(action&&isCheck(action.kind)){
      const reads=[];
      for(const prelude of lines.slice(0,-1)){
        const parts=words(prelude);
        if(!parts||!/^Get-(?:Item|FileHash)$/i.test(parts[0])||
           !(parts.length===2||parts.length===3&&/^-(?:LiteralPath|Path)$/i.test(parts[1]))||
           !filename(parts.at(-1))||action.kind==='test')return fallback;
        reads.push(at(parts.at(-1)));
      }
      return {...action,inputs:action.inputs?.map(at),cwd,native:true,exit,reads,prelude:reads.length>0};
    }
    return fallback;
  }
  if(lines.length!==1)return fallback;
  const cmd=lines[0];
  const redirect=/^(.*?)\s+(?:[1-6*]?>{1,2})\s*(.+?)\s*$/.exec(cmd);
  if(redirect){
    const out=words(redirect[2]),left=redirect[1].replace(/\s+2>&1$/,'');
    const source=native(words(left));
    if(out?.length!==1||!filename(out[0])||(!source&&!lookup(left)))return fallback;
    return {kind:'write',cwd,outputs:[at(out[0])],inputs:(source?.inputs||contentInputs(left)).map(at),native:!!source,exit};
  }
  const pipeline=cmd.split('|').map(s=>s.trim()),tail=words(pipeline.at(-1));
  if(tail&&writer.test(tail[0])){
    if(!simpleWriter.test(tail[0])||exit)return fallback;
    const dest=destination(tail);
    if(!dest||pipeline.length>1&&!lookup(pipeline.slice(0,-1).join('|')))return fallback;
    return {kind:'write',cwd,outputs:[at(dest)],inputs:contentInputs(cmd).map(at)};
  }
  const action=native(words(cmd));
  if(action)return {...action,inputs:action.inputs?.map(at),cwd,native:true,exit};
  return fallback;
}

export function shellScope(a={}){
  const declared=Array.isArray(a.track_paths)?a.track_paths:[];
  const outputs=Array.isArray(a.output_paths)?a.output_paths:[];
  const extra=Array.isArray(a.input_paths)?a.input_paths:[];
  const shape=commandShape(String(a.command||''));
  const inferred=shape.inputs||[],keys=new Set([...inferred,...shape.reads||[]].map(key));
  const targets=unique([...shape.outputs||[],...outputs,...declared.filter(p=>!keys.has(key(p)))]);
  const targetKeys=new Set(targets.map(key));
  const inputs=unique([...inferred,...extra]).filter(p=>!targetKeys.has(key(p)));
  return {...shape,inputs,subjects:inferred,targets,watched:unique([...targets,...inputs,...declared])};
}

export const isCheck=kind=>['lookup','syntax','test','check','build'].includes(kind);

// Parse only the actual runner's final summary. The process exit status is
// checked separately. A selected file, a printed "OK" or zero cases is not a pass.
export function pythonSummary(runner,stdout='',stderr=''){
  const all=(stdout+'\n'+stderr).replace(/\r/g,'');
  if(runner==='unittest'){
    const matches=[...all.matchAll(/^Ran (\d+) tests? in [\d.]+s\s*\n(OK|FAILED)(?: \(([^)\n]*)\))?[ \t]*$/gm)];
    if(matches.length!==1)return;
    const [,n,state,details='']=matches[0];
    const num=k=>Number(new RegExp('(?:^|, )'+k+'=(\\d+)').exec(details)?.[1]||0);
    const tests=Number(n),fail=num('errors')+num('failures')+num('unexpected successes');
    const skipped=num('skipped')+num('expected failures');
    const pass=tests-skipped-fail;
    return {ok:state==='OK'&&!fail&&pass>0,totals:{tests,pass:Math.max(pass,0),fail,skipped}};
  }
  if(runner==='pytest'){
    const line=all.split('\n').filter(s=>/\b\d+ (?:passed|failed|skipped|errors?)\b.*\bin \d+(\.\d+)?s\b/.test(s)).at(-1);
    if(!line)return;
    const count=k=>Number(new RegExp('(\\d+) '+k+'\\b').exec(line)?.[1]||0);
    const pass=count('passed'),fail=count('failed')+count('errors?'),skipped=count('skipped')+count('xfailed');
    return {ok:!fail&&pass>0,totals:{tests:pass+fail+skipped,pass,fail,skipped}};
  }
}
