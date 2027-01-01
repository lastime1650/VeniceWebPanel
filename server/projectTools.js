import {analyzeProject} from './projectPool.js';
export {analyzeProject};
import {createHash} from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import {scopedPath} from './agentChecks.js';
import {resolveWorkspaceTarget,runPowerShellCommand} from './workspace.js';
import {getScriptingRuntimes} from './scriptingRuntimes.js';
import {pythonSummary} from './shellScope.js';

const file={type:'string',minLength:1};
const files={type:'array',items:file,minItems:1,maxItems:64};
const roots={type:'array',items:file,minItems:1,maxItems:32,description:'Optional source directories for dependencies, architecture or test discovery, e.g. ["src","server","bench"]. Follows their local imports. Include all relevant importer and test folders.'};
const config={type:'string',description:'Optional confirmed tsconfig/jsconfig path. Omit to discover the nearest config. Do not guess a filename.'};
export const projectTools=[
  {type:'function',function:{name:'project_inspect',description:'Read-only TypeScript/JS workspace analysis. Inspect import cycles with architecture and optionally enforce rules from one path prefix to another. For diagnostics supply one config or a list of configs to check sequentially. Find cross-file symbol references, diagnostics, direct dependencies and transitive importers, or related tests. Use path for a source file. For references give a name and optional declaration line. Page via offset.',
    parameters:{type:'object',required:['operation'],additionalProperties:false,properties:{config,roots,path:file,
      operation:{type:'string',enum:['references','dependencies','diagnostics','tests','architecture']},name:file,line:{type:'integer',minimum:1},
      configs:{type:'array',items:file,minItems:1,maxItems:16},
      rules:{type:'array',maxItems:64,items:{type:'object',required:['from','disallow'],additionalProperties:false,properties:{from:file,disallow:file}}},
      offset:{type:'integer',minimum:0},limit:{type:'integer',minimum:1,maximum:100},changed:files}}}},
  {type:'function',function:{name:'run_tests',description:'Execute with shell permissions. Use tests (explicit files) OR changed (JS/TS discovery). Default node; jest/vitest if installed. Python requires tests with .py files and runner unittest or installed pytest. Returns counts, failures and output.',
    parameters:{type:'object',additionalProperties:false,properties:{config,roots,changed:files,tests:files,runner:{type:'string',enum:['node','vitest','jest','unittest','pytest']},timeout_seconds:{type:'integer',minimum:5,maximum:180}}}}}
];

export async function inspectProject(root,args,signal){
  // A workspace-root shorthand is not a tsconfig file. Use normal config
  // discovery, while still executing diagnostics and reporting real errors.
  // Never substitute a missing named config or widen a multi-project query.
  if(args.operation==='diagnostics'&&!args.configs&&typeof args.config==='string'&&/^\.([\\/])?$/.test(args.config)){
    args={...args,config:undefined};
  }
  if(args.roots&&!['dependencies','architecture','tests'].includes(args.operation))throw Error('Use roots for dependency, architecture or test discovery. Use config for type queries.');
  if(args.rules&&args.operation!=='architecture')throw Error('Rules require architecture.');
  if(args.configs&&(args.config||args.operation!=='diagnostics'))throw Error('Use configs only for multi-project diagnostics, without config.');
  let data;
  if(args.operation==='diagnostics'){
    const todo=[...new Set(args.configs||[args.config])],seen=new Set(),projects=[],items=[];
    for(const config of todo){
      signal?.throwIfAborted();
      const key=config?path.resolve(root,config):null;
      if(seen.has(key))continue;
      if(projects.length>=32)throw Error('More than 32 referenced configs. Diagnose smaller groups.');
      let result;
      try{result=await analyzeProject(root,{...args,configs:undefined,config},signal)}
      catch(error){
        // An auto-discovered project check can replace a missing, guessed
        // default selector, but never access errors, bad source paths, an
        // executed failing check, a named project or a multi-project run.
        if(!args.configs&&args.path&&config===args.config&&/^(?:ts|js)config\.json$/i.test(path.basename(config||''))&&
           error.message==='Project file missing or outside workspace: '+config){
          try{
            const src=scopedPath(root,args.path),candidate=scopedPath(root,config);
            if((await fs.stat(src.resolved)).isFile()){
              const absent=await fs.lstat(candidate.resolved).then(()=>false,e=>e.code==='ENOENT');
              if(absent){
                error.missingProjectConfig=true;
                error.message+=' Use diagnostics on the same path without config for automatic discovery, unless this config is required.';
              }
            }
          }catch{/* Preserve the original file/access error. */}
        }
        throw error;
      }
      const {items:found,...project}=result;
      seen.add(key);
      if(project.config)seen.add(path.resolve(root,project.config));
      if(!project.references?.length&&!args.configs&&!projects.length){data=result;break}
      projects.push({...project,count:found.length});
      items.push(...found.map(item=>({...item,config:project.config})));
      for(const child of project.references||[])if(!seen.has(path.resolve(root,child)))todo.push(child);
    }
    data??={operation:'diagnostics',projects,items};
  }else data=await analyzeProject(root,args,signal);
  const violations=data.items.filter(x=>x.kind==='forbidden_import').length;
  const counts=args.operation==='diagnostics'?(data.projects||[data]).map(p=>({config:p.config,count:p.count??p.items.length})):undefined;
  const {offset=0,limit=60}=args;
  const count=data.items.length;
  data.items=data.items.slice(offset,offset+limit);
  data.total=count;
  if(offset+data.items.length<count)data.nextOffset=offset+data.items.length;
  const failed=(args.operation==='diagnostics'&&count>0)||violations>0;
  if(args.operation==='architecture')data.violations=violations;
  const inconclusive=data.partial&&args.operation==='architecture'&&args.rules?.length>0;
  return {output:JSON.stringify(data,null,2),meta:{path:args.path,diagnostics:failed?(violations||count):undefined,counts,partial:data.partial,asserted:inconclusive?false:undefined,noEvidence:failed||inconclusive||(!count&&!['diagnostics','architecture'].includes(args.operation))}};
}

export async function testSelection(root,args,signal){
  if(args.tests&&args.roots)throw Error('Use roots only for changed-file test discovery.');
  if(Boolean(args.tests)===Boolean(args.changed))throw Error('Supply either tests or changed paths. Use tests:["relative test file"] for explicit files, or changed:["relative source file"] for discovery. Omit the other key. No test ran.');
  // Use the same workspace-relative path as read_file. Keep real nested
  // directories with the same name as the workspace, and the worker checks.
  const relative=p=>resolveWorkspaceTarget([root],root,root,p).adjustedPath;
  const tests=args.tests?.map(relative), changed=args.changed?.map(relative);
  const runner=args.runner||'node';
  if(runner==='unittest'||runner==='pytest'){
    if(!tests?.length||tests.length>64||args.config)throw Error('Use tests with explicit Python filenames only. No config or changed selection.');
    const entry=(await getScriptingRuntimes())?.python?.exe;
    if(!entry||!path.isAbsolute(entry))throw Error('Python 3 unavailable. No test ran.');
    const digest=createHash('sha256').update(JSON.stringify([runner,entry]));
    const selected=[];
    for(const p of tests){
      signal?.throwIfAborted();
      const f=scopedPath(root,p);
      if(!/\.py$/i.test(f.relative)||/^[-@]/.test(f.relative)||/[\r\n\0:]/.test(f.relative)||!(await fs.stat(f.resolved)).isFile())
        throw Error('Select Python test files inside the workspace.');
      const name=f.relative.replaceAll('\\','/');
      if(selected.includes(name))continue;
      const hash=createHash('sha256').update(await fs.readFile(f.resolved,{signal})).digest('hex');
      digest.update(JSON.stringify([name,hash]));
      selected.push(name);
    }
    return {version:digest.digest('hex'),preview:{runner,tests:selected},entry,excluded:[]};
  }
  const r=await analyzeProject(root,{...args,tests,changed,operation:'tests',path:changed?.[0]||tests?.[0]},signal);
  const belongs=t=>t.runner===runner||Boolean(args.tests&&t.runner==='unknown');
  const selected=r.items.filter(belongs).map(t=>t.path);
  if(args.tests&&r.items.some(t=>!belongs(t)))throw Error('Explicit tests require a matching runner. Split mixed suites.');
  if(!selected.length)throw Error('No related '+runner+' tests. Inspect test discovery and select an installed runner or explicit tests.');
  if(selected.length>64)throw Error('Over 64 tests selected. Specify a smaller tests list.');
  const entry=runner==='node'?null:scopedPath(root,runner==='jest'?'node_modules/jest/bin/jest.js':'node_modules/vitest/vitest.mjs').resolved;
  const digest=createHash('sha256').update(JSON.stringify([runner,r.items,r.fingerprint]));
  if(entry){
    try{digest.update(await fs.readFile(entry))}
    catch{throw Error('Local '+runner+' runner not found in this workspace. Nothing executed.')}
  }
  return {version:digest.digest('hex'),preview:{runner,tests:selected},entry,
    excluded:r.items.filter(t=>!belongs(t)).map(t=>t.path)};
}

function suiteResults(stdout,stderr){
  for(const text of [stdout,stderr]){
    const start=text.indexOf('{'),end=text.lastIndexOf('}');
    if(start<0||end<start)continue;
    try{
      const report=JSON.parse(text.slice(start,end+1));
      if(!Number.isInteger(report.numTotalTests)||!Number.isInteger(report.numPassedTests)||!Number.isInteger(report.numFailedTests))continue;
      const errors=[];
      for(const suite of report.testResults||[]){
        for(const t of suite.assertionResults||[])if(t.status==='failed'){
          errors.push([suite.name,t.location?.line,t.fullName,...(t.failureMessages||[])].filter(Boolean).join(' ').slice(0,1000));
        }
        if(suite.status==='failed'&&suite.message)errors.push(suite.message.slice(0,1000));
      }
      return {ok:report.success===true&&!(report.numFailedTestSuites>0),errors:errors.slice(0,35),
        totals:{tests:report.numTotalTests,pass:report.numPassedTests,fail:report.numFailedTests,skipped:report.numPendingTests||0,todo:report.numTodoTests||0}};
    }catch{/* Missing or truncated JSON never counts as success. */}
  }
}

export async function runTests(root,args,ctx,signal){
  const selection=await testSelection(root,args,signal);
  if(ctx.approvedVersion&&ctx.approvedVersion.version!==selection.version)throw Error('Tests changed while awaiting approval.');
  const quote=s=>"'"+s.replaceAll("'","''")+"'";
  const paths=selection.preview.tests.map(f=>quote(scopedPath(root,f).resolved));
  const {runner}=selection.preview;
  const python=runner==='unittest'||runner==='pytest';
  const flags=runner==='node'?'--test --test-concurrency=1 --test-reporter=tap --':
    quote(selection.entry)+(runner==='jest'?' --runInBand --json --runTestsByPath':' run --reporter=json');
  const command=python?'& '+quote(selection.entry)+' -B -m '+(runner==='pytest'?'pytest -p no:cacheprovider --':'unittest')+' '+
    selection.preview.tests.map(quote).join(' ')+'\nexit $LASTEXITCODE':
    '$env:NODE_TEST_CONTEXT=$null\n& '+quote(process.execPath)+' '+flags+' '+paths.join(' ')+'\nexit $LASTEXITCODE';
  if(command.length>11200)throw Error('Test command exceeds the Windows process limit. Split the selection.');
  const result=await runPowerShellCommand(command,root,{timeoutMs:(args.timeout_seconds||120)*1000,signal,retainOutput:true});
  const {stdout,stderr}=result.retained||result;
  const output=result.stdout+'\n'+result.stderr;
  const suite=python?pythonSummary(runner,stdout,stderr):runner!=='node'?suiteResults(stdout,stderr):undefined;
  const totals=suite?.totals||Object.fromEntries([...output.matchAll(/^# (tests|pass|fail|cancelled|skipped|todo) (\d+)/gm)].map(m=>[m[1],Number(m[2])]));
  const errors=suite?.errors||output.split(/\r?\n/).filter(line=>/^\s*not ok\b|^\s*(location|error|expected|actual|operator|code):|\b(?:Error|TypeError|SyntaxError|ReferenceError):|:\d+:\d+\)?$/.test(line)).slice(0,40).map(l=>l.trim().replaceAll(root+path.sep,'').slice(0,320));
  const passed=(runner==='node'||suite?.ok===true)&&result.exitCode===0&&!result.timedOut&&totals.pass>0&&totals.fail===0&&!totals.cancelled;
  const diagnosis=passed?undefined:result.timedOut?'Timed out. Isolate the slow case before rerunning.':
    /ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND/.test(output)?'Dependency resolution failed. Check the named import and project configuration.':
    /ERR_ASSERTION|AssertionError/.test(output)?'Assertion failed. Compare the actual and expected values at the first failing test.':
    /SyntaxError/.test(output)?'Parser error. Inspect the first source location.':
    !totals.pass&&!totals.fail?'No passing test confirmed. Check test selection and runner output.':'Inspect the first failing test and its stack.';
  const header=JSON.stringify({...selection.preview,excluded:selection.excluded,totals,exitCode:result.exitCode,diagnosis,errors},null,2)+'\n';
  return {output:header+output,retained:result.retained?header+stdout+'\n'+stderr:undefined,
    meta:{runner,testPassed:passed,noEvidence:!passed,exitCode:result.exitCode,timedOut:result.timedOut,tests:selection.preview.tests,totals}};
}
