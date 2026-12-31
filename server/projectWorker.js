import ts from 'typescript';
import fs from 'node:fs';
import {createRequire,isBuiltin} from 'node:module';
import path from 'node:path';
import {buildIndex,sourceRE,defaults,architecture} from './projectIndex.js';
import {workerData,parentPort} from 'node:worker_threads';
const {root,args}=workerData;
const libDir=path.dirname(ts.getDefaultLibFilePath({}));
const inside=(dir,f)=>{const rel=path.relative(dir,f);return rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel)};
const rel=f=>path.relative(root,f).replaceAll('\\','/');
const canon=f=>ts.sys.useCaseSensitiveFileNames?path.resolve(f):path.resolve(f).toLowerCase();
const realPaths=new Map();
function allowed(p){
  if(realPaths.has(p))return realPaths.get(p);
  const result=checkPath(p);
  if(realPaths.size<120000)realPaths.set(p,result);
  return result;
}
function checkPath(p){
  try{
    if(!inside(root,p)&&!inside(libDir,p))return false;
    if(!fs.existsSync(p))return false;
    const real=fs.realpathSync.native(p);
    return inside(root,real)||inside(libDir,real);
  }catch{return false}
}
function file(p){
  const f=path.resolve(root,p);
  if(!inside(root,f)||!allowed(f)||!fs.statSync(f).isFile())throw Error('Project file missing or outside workspace: '+p);
  return f;
}
let nextIndex;
const ignore=['**/node_modules','**/backup','**/dist','**/.git','**/build','**/out','**/.venice','**/.cache'];
const memoize=fn=>{
  const cache=new Map();
  return f=>{
    if(cache.has(f))return cache.get(f);
    const hit=fn(f);
    if(cache.size<120000)cache.set(f,hit);
    return hit;
  };
};
const host={
  useCaseSensitiveFileNames:ts.sys.useCaseSensitiveFileNames,
  fileExists:memoize(f=>allowed(f)&&ts.sys.fileExists(f)),directoryExists:memoize(p=>allowed(p)&&ts.sys.directoryExists(p)),
  readFile:f=>allowed(f)?ts.sys.readFile(f):undefined,
  readDirectory:(dir,ext,exclude,include,depth)=>{
    if(!allowed(dir))return [];
    return ts.sys.readDirectory(dir,ext,[...ignore,...(exclude||[])],include,depth).filter(allowed);
  }
};
// Infer an environment per unconfigured JS entry. A Node test next to a
// browser file must not introduce Node globals into the browser's diagnostics.
function nodeEnvironment(source){
  if(!/\.[cm]?jsx?$/i.test(source))return;
  const text=host.readFile(source);
  if(!text||!ts.preProcessFile(text,true,true).importedFiles.some(x=>isBuiltin(x.fileName)))return;
  for(let dir=path.dirname(source);inside(root,dir);dir=path.dirname(dir)){
    const types=path.join(dir,'node_modules','@types');
    if(host.fileExists(path.join(types,'node','package.json'))||host.fileExists(path.join(types,'node','index.d.ts')))return types;
    if(canon(dir)===canon(root))break;
  }
  return 'bundled';
}
function nodeHost(environment,options,base){
  if(!environment)return host;
  options.types=['node'];
  if(environment!=='bundled'){
    options.typeRoots=[environment];
    base.nodeTypes??='workspace';
    return host;
  }
  // These are installed with the harness, not supplied by tool arguments.
  // Only this compiler host sees their manifests and declaration files.
  const require=createRequire(import.meta.url);
  const manifest=require.resolve('@types/node/package.json');
  const declarations=path.dirname(manifest);
  const undici=path.dirname(createRequire(manifest).resolve('undici-types/package.json'));
  const roots=[declarations,undici];
  options.typeRoots=[path.dirname(declarations)];
  options.paths={'undici-types':[path.join(undici,'index.d.ts')]};
  base.nodeTypes='bundled @types/node '+JSON.parse(ts.sys.readFile(manifest)).version;
  const trusted=memoize(f=>{
    try{
      return roots.some(d=>inside(d,f)&&inside(d,fs.realpathSync.native(f)));
    }catch{return false}
  });
  const declared=f=>/(?:\.d\.[cm]?ts|[/\\]package\.json)$/i.test(f)&&trusted(f);
  return {...host,
    directoryExists:d=>(canon(d)===canon(options.typeRoots[0])||trusted(d))?ts.sys.directoryExists(d):host.directoryExists(d),
    fileExists:f=>declared(f)?ts.sys.fileExists(f):host.fileExists(f),
    readFile:f=>declared(f)?ts.sys.readFile(f):host.readFile(f)};
}
function analyze(){
  const op=args.operation,target=args.path?file(args.path):undefined;
  let config=args.config?file(args.config):undefined;
  if(!config){
    let d=target?path.dirname(target):root;
    while(inside(root,d)){
      config=['tsconfig.json','jsconfig.json'].map(n=>path.join(d,n)).find(f=>host.fileExists(f));
      if(config||d===root)break;
      d=path.dirname(d);
    }
  }
  const base={operation:op,config:config?rel(config):null};
  let opts=defaults;
  let files=[],errors=[];
  const explicit=args.tests?.map(file);
  const graphOp=['tests','dependencies','architecture'].includes(op);
  const changed=args.changed?.map(file);
  if(explicit)files=explicit;
  else if(config){
    const json=ts.readConfigFile(config,host.readFile);
    if(json.error)throw Error(ts.flattenDiagnosticMessageText(json.error.messageText,' '));
    const cfg=ts.parseJsonConfigFileContent(json.config,host,path.dirname(config),{},config);
    files=cfg.fileNames.filter(f=>allowed(f)&&inside(root,f)&&sourceRE.test(f));
    opts={...cfg.options,noEmit:true};
    errors=cfg.errors;
    if(op==='diagnostics'&&!target&&cfg.projectReferences?.length){
      base.references=cfg.projectReferences.map(ref=>rel(file(ts.resolveProjectReferencePath(ref))));
      if(!files.length)return {...base,sourceFiles:0,items:errors.map(e=>({code:e.code,message:ts.flattenDiagnosticMessageText(e.messageText,' ')}))};
    }
    if(target&&!files.some(f=>canon(f)===canon(target))&&!graphOp){
      if(args.config)throw Error('Target excluded by the requested config. Choose its owning config or omit config.');
      base.inferred=true;
      base.excludedBy=base.config;
      base.config=null;
      opts=defaults;
      files=[target];
      errors=[];
    }
  }else if(!graphOp&&!target)files=host.readDirectory(root,['.ts','.tsx','.mts','.cts','.js','.jsx','.mjs','.cjs'],[],['**/*'],22);
  if(target)files.push(target);
  if(changed)files.push(...changed);
  files=Array.from(new Set(files)).filter(f=>inside(root,f)&&allowed(f)&&sourceRE.test(f));
  if(graphOp||op==='references'){
    const roots=explicit||changed||(target?[target]:[]);
    if(!roots.length&&op!=='architecture')throw Error('Supply a source path or changed paths.');
    const g=buildIndex({root,host,args,config:explicit?undefined:config,files,canon,allowed,rel,inside,prior:workerData.index,selected:explicit});
    if(!explicit)nextIndex=g.index;
    if(op==='dependencies')return {...base,...g.summary,items:g.dependencies(roots)};
    if(op==='tests')return {...base,...g.summary,items:g.tests(roots),scope:'Static imports, literal loader names and filename hints. Declare dynamic tests explicitly.'};
    if(op==='architecture')return {...base,...g.summary,items:architecture(g,args.rules||[])};
    for(const k of g.reach([target]).keys())files.push(g.records.get(k).f);
    files=[...new Set(files)];
    if(files.some(f=>/\.[cm]?jsx?$/i.test(f)))opts={...opts,allowJs:true};
    base.index=g.summary.index;
    base.partial=g.summary.partial;
    base.unresolved=g.summary.unresolved;
    base.skipped=g.summary.skipped;
  }
  if(files.length>12000)throw Error('Over 12,000 project files. Select a narrower config.');
  if(!files.length&&!errors.length)throw Error('No source files in this project.');
  base.sourceFiles=files.length;
  const language=(entries,options,compilerHost)=>ts.createLanguageService({...compilerHost,
    getCompilationSettings:()=>options,getScriptFileNames:()=>entries,
    getCurrentDirectory:()=>root,getDefaultLibFileName:o=>ts.getDefaultLibFilePath(o),getScriptVersion:()=>'1',
    getScriptSnapshot:f=>{const text=compilerHost.readFile(f);return text==null?undefined:ts.ScriptSnapshot.fromString(text)}});
  const pos=(source,offset)=>{
    const p=source.getLineAndCharacterOfPosition(offset);
    return {path:rel(source.fileName),line:p.line+1,column:p.character+1};
  };
  if(op==='diagnostics'){
    // Configured compilers (even types: []) are authoritative. For mixed
    // loose sources, diagnose each entry once in its owning environment.
    const groups=new Map();
    if(config||!files.length)groups.set(undefined,files);
    else for(const f of files){
      const env=nodeEnvironment(f);
      if(!groups.has(env))groups.set(env,[]);
      groups.get(env).push(f);
    }
    const item=d=>({...(d.file?pos(d.file,d.start||0):{}),code:d.code,
      message:ts.flattenDiagnosticMessageText(d.messageText,' ').slice(0,1000)});
    const items=errors.map(item);
    for(const [environment,entries] of groups){
      const options={...opts},compilerHost=nodeHost(environment,options,base);
      const service=language(entries,options,compilerHost);
      try{
        const program=service.getProgram();
        const add=list=>{for(const d of list)items.push(item(d))};
        add(program.getOptionsDiagnostics());
        add(program.getGlobalDiagnostics());
        const check=entry=>{
          const source=entry?program.getSourceFile(entry):undefined;
          if(entry&&!source)throw Error('Unsupported source file.');
          add(program.getSyntacticDiagnostics(source));
          add(program.getSemanticDiagnostics(source));
        };
        if(groups.size===1)check(target);
        else for(const entry of entries)check(entry);
      }finally{service.dispose()}
    }
    return {...base,items};
  }
  const service=language(files,opts,host);
  try{
    const program=service.getProgram();
    if(!target||!args.name)throw Error('Select path and symbol name.');
    const src=program.getSourceFile(target);
    if(!src)throw Error('Unsupported source file.');
    const matches=[];
    function visit(node){
      if(ts.isIdentifier(node)&&node.text===args.name&&(!args.line||pos(src,node.getStart(src)).line===args.line))matches.push(node);
      ts.forEachChild(node,visit);
    }
    visit(src);
    if(!matches.length)throw Error('No matching symbol in the selected file and line.');
    const chosen=matches.find(n=>n.parent.name===n)||matches[0];
    const refs=service.getReferencesAtPosition(src.fileName,chosen.getStart(src))||[];
    const items=[];
    for(const r of refs){
      const unit=program.getSourceFile(r.fileName);
      if(unit&&inside(root,r.fileName))items.push({...pos(unit,r.textSpan.start),write:r.isWriteAccess});
    }
    return {...base,selected:pos(src,chosen.getStart(src)),items};
  }finally{service.dispose()}
}
try{const data=analyze();parentPort.postMessage({data,index:nextIndex})}catch(e){parentPort.postMessage({error:e.message,code:e.code})}
