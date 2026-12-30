import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {createHash} from 'node:crypto';

export const sourceRE=/\.[cm]?[jt]sx?$/i;
const testRE=/(?:^|\/)(?:test|tests|__tests__)\/.*\.[cm]?[jt]sx?$|(?:\.|^|\/)(?:test|spec)\.[cm]?[jt]sx?$/i;
const ignored=/^(?:node_modules|backup|\.git|\.svn|\.hg|dist(?:-.*)?|build|out|coverage|\.venice|\.cache|\.next|\.secrets|\.codex-attachments)$/i;
const hash=b=>createHash('sha256').update(b).digest('hex');
export const defaults={target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.NodeNext,moduleResolution:ts.ModuleResolutionKind.NodeNext,
  allowJs:true,checkJs:true,noEmit:true,skipLibCheck:true,types:[]};

function testInfo(text){
  const runner=/['"]node:test['"]/.test(text)?'node':/['"]vitest(?:\/[^'"]*)?['"]/.test(text)?'vitest':
    /['"]@jest\/globals['"]|\bjest\.(?:mock|fn|spyOn)\b/.test(text)?'jest':'unknown';
  const loaders=[...text.matchAll(/\b(?:load|loadModule|importModule)\s*\(\s*['"]([^'"]+)['"]\s*\)/g)]
    .map(m=>path.basename(m[1]).replace(sourceRE,''));
  return {runner,loaders};
}

// Index only import metadata. No source text, project programs or handlers survive
// the worker. Resolve edges on each request so additions and changed configs count.
export function buildIndex({root,host,args,config,files,canon,allowed,rel,inside,prior,selected}){
  const begin=Date.now();
  const records=new Map(),old=new Map(prior);
  const folders=(args.roots||['.']).map(p=>{
    const dir=path.resolve(root,p);
    if(!inside(root,dir)||!allowed(dir)||!fs.lstatSync(dir).isDirectory())throw Error('Invalid workspace source directory: '+p);
    return dir;
  });
  const inScope=p=>folders.some(dir=>inside(dir,p));
  const sources=new Set(files.filter(inScope)),configs=new Set(),packages=new Map(),owners=new Map();
  const relativeMiss=[],skipped=[],index=[];
  const stats={reused:0,parsed:0,excludedDirectories:0,skipped:0,unresolved:0,configs:[]};
  const note=(f,reason)=>{stats.skipped++;if(skipped.length<20)skipped.push({path:rel(f),reason})};
  function walk(dir){
    let entries;
    try{entries=fs.readdirSync(dir,{withFileTypes:true})}catch(e){note(dir,e.code);return}
    for(const e of entries){
      const f=path.join(dir,e.name);
      if(e.isSymbolicLink()){if(sourceRE.test(f))note(f,'link');else stats.excludedDirectories++;continue}
      if(e.isDirectory()){
        if(ignored.test(e.name)){stats.excludedDirectories++;continue}
        walk(f);
      }else if(e.isFile()){
        if(sourceRE.test(f))sources.add(f);
        else if(/^(tsconfig|jsconfig)(?:\.[\w-]+)?\.json$/i.test(e.name))configs.add(f);
        else if(e.name==='package.json'){
          try{
            const json=JSON.parse(fs.readFileSync(f,'utf8'));
            if(json.name&&typeof json.name==='string')packages.set(json.name,{dir,entry:json.types||json.module||json.main});
          }catch{note(f,'unreadable package.json')}
        }
      }
      if(sources.size>30000)throw Error('Workspace index exceeds 30,000 source files. Use a smaller workspace or explicit tests.');
    }
  }
  if(!selected)for(const dir of folders){
    walk(dir);
    if(args.roots)for(let parent=path.dirname(dir);inside(root,parent);parent=path.dirname(parent)){
      for(const candidate of fs.readdirSync(parent)){
        if(/^(tsconfig|jsconfig)(?:\.[\w-]+)?\.json$/i.test(candidate))configs.add(path.join(parent,candidate));
      }
      if(parent===root)break;
    }
  }
  if(config)configs.add(config);
  // Prefer the nearest owning config. An unrelated root tsconfig must not
  // remove unconfigured folders such as a sibling JavaScript backend.
  stats.scanMs=Date.now()-begin;
  const ordered=[...configs].sort((a,b)=>b.split(path.sep).length-a.split(path.sep).length||
    Number(b===config)-Number(a===config)||a.localeCompare(b));
  if(ordered.length>512)throw Error('Too many project configs. Select a smaller workspace.');
  function resolver(opts){
    return {opts,cache:ts.createModuleResolutionCache(root,canon,opts)};
  }
  const inferred=resolver(defaults);
  for(const cfg of ordered){
    if(!allowed(cfg))continue;
    const json=ts.readConfigFile(cfg,host.readFile);
    if(json.error){note(cfg,'invalid config');continue}
    const parsed=ts.parseJsonConfigFileContent(json.config,host,path.dirname(cfg),{},cfg);
    const owner=resolver({...parsed.options,allowJs:true,noEmit:true});
    stats.configs.push(rel(cfg));
    if(parsed.errors.some(e=>e.code!==18003))note(cfg,'config has errors');
    for(const f of parsed.fileNames){
      if(!sourceRE.test(f)||!inside(root,f)||!inScope(f)||!allowed(f))continue;
      sources.add(f);
      if(!owners.has(canon(f)))owners.set(canon(f),owner);
    }
  }
  if(sources.size>30000)throw Error('Index exceeds 30,000 files. Select a smaller workspace.');
  stats.configMs=Date.now()-begin-stats.scanMs;
  let bytes=0;
  function addSource(f){
    const k=canon(f);
    if(records.has(k)||!inside(root,f)||!sourceRE.test(f))return;
    if(records.size>=30000)throw Error('Index exceeds 30,000 files. Select a smaller workspace.');
    const test=testRE.test(rel(f));
    try{
      const st=fs.lstatSync(f,{bigint:true});
      if(!st.isFile()||!allowed(f)){note(f,'not a workspace source');return}
      if(st.size>16n*1024n*1024n){note(f,'source exceeds 16 MiB');return}
      const stamp=[st.dev,st.ino,st.size,st.mtimeNs,st.ctimeNs].join(':');
      let item=old.get(k);
      if(item?.stamp===stamp&&!test){
        stats.reused++;
      }else{
        bytes+=Number(st.size);
        if(bytes>512*1024*1024)throw Error('Project source scan exceeds 512 MiB.');
        const buffer=fs.readFileSync(f);
        const text=buffer.toString('utf8');
        const imports=/\b(?:import|export|require|reference)\b/.test(text)?
          [...new Set(ts.preProcessFile(text,true,true).importedFiles.map(r=>r.fileName))]:[];
        item={stamp,imports,sha256:hash(buffer),...(test?testInfo(text):{})};
        stats.parsed++;
      }
      records.set(k,{f,test,item});
      index.push([k,item]);
    }catch(e){if(!e.code)throw e;note(f,e.code)}
  }

  for(const f of sources)addSource(f);
  stats.parseMs=Date.now()-begin-stats.scanMs-stats.configMs;
  const incoming=new Map(),outbound=new Map();
  function workspacePackage(name){
    const parts=name.split('/');
    const n=name.startsWith('@')?2:1;
    const pkg=packages.get(parts.slice(0,n).join('/'));
    if(!pkg)return;
    const sub=parts.slice(n).join('/');
    for(const base of sub?[sub,'src/'+sub]:[pkg.entry,'src/index','index']){
      if(typeof base!=='string'||!base)continue;
      for(const ext of ['','.ts','.tsx','.js','.jsx','.mjs','.mts','/index.ts','/index.js']){
        const key=canon(path.resolve(pkg.dir,base+ext));
        if(records.has(key))return key;
      }
    }
  }
  for(const [k,{f,item}] of records){
    const {opts,cache}=owners.get(k)||inferred;
    for(const name of item.imports){
      if(name.startsWith('node:'))continue;
      const dep=ts.resolveModuleName(name,f,opts,host,cache).resolvedModule;
      let dest=dep&&canon(dep.resolvedFileName);
      // Folder filters seed the graph. Follow actual workspace source edges
      // without globbing unrelated snapshots or walking up through dependencies.
      if(args.roots&&!records.has(dest)&&dep&&!dep.isExternalLibraryImport&&inside(root,dep.resolvedFileName)&&
          sourceRE.test(dep.resolvedFileName)&&!rel(dep.resolvedFileName).split('/').some(p=>ignored.test(p))){
        addSource(dep.resolvedFileName);
        if(records.has(dest))stats.followedImports=(stats.followedImports||0)+1;
      }
      if(!records.has(dest))dest=workspacePackage(name);
      if(!dest){
        if(dep&&sourceRE.test(dep.resolvedFileName)&&!dep.isExternalLibraryImport&&inside(root,dep.resolvedFileName)&&!inScope(dep.resolvedFileName)){
          stats.outsideRoots=(stats.outsideRoots||0)+1;
          const outside=stats.outsideExamples ||= [];
          if(outside.length<12)outside.push({from:rel(f),to:rel(dep.resolvedFileName)});
        }
        if(name.startsWith('.')&&!dep){
          const asset=path.resolve(path.dirname(f),name.split(/[?#]/)[0]);
          if(!sourceRE.test(asset)&&inside(root,asset)&&host.fileExists(asset))continue;
          stats.unresolved++;
          if(relativeMiss.length<30)relativeMiss.push({path:rel(f),specifier:name});
        }
        continue;
      }
      for(const [map,a,b] of [[outbound,k,dest],[incoming,dest,k]]){
        if(!map.has(a))map.set(a,new Set());
        map.get(a).add(b);
      }
    }
  }
  stats.resolveMs=Date.now()-begin-stats.scanMs-stats.configMs-stats.parseMs;
  const name=k=>rel(records.get(k).f);
  const fingerprint=hash(JSON.stringify([...records].map(([k,r])=>[k,r.item.sha256,[...outbound.get(k)||[]]])));
  const summary={roots:folders.map(f=>rel(f)||'.'),sourceFiles:records.size,index:stats,unresolved:relativeMiss,skipped,
    partial:Boolean(stats.skipped||stats.unresolved||stats.outsideRoots),fingerprint};
  function reach(roots){
    const queue=roots.map(canon);
    for(const k of queue)if(!records.has(k))throw Error('Source is missing or excluded from project analysis: '+rel(k));
    const distance=new Map(queue.map(k=>[k,0]));
    for(const k of queue)for(const next of incoming.get(k)||[]){
      if(!distance.has(next)){queue.push(next);distance.set(next,distance.get(k)+1)}
    }
    return distance;
  }
  function dependencies(roots){
    const items=[];
    for(const f of roots)for(const child of outbound.get(canon(f))||[]){
      items.push({path:name(child),relation:'imports',from:rel(f)});
    }
    for(const [k,distance] of reach(roots))if(distance)items.push({path:name(k),relation:'used_by',distance});
    return items;
  }
  function tests(roots){
    const distances=reach(roots),stems=new Set(roots.map(f=>path.basename(f).replace(sourceRE,'').toLowerCase()));
    const items=[];
    for(const [k,{f,item,test}] of records){
      if(!test)continue;
      const distance=distances.get(k);
      const loader=item.loaders.some(l=>stems.has(l.toLowerCase()));
      if(!selected&&distance===undefined&&!loader&&!stems.has(path.basename(f).replace(/\.(?:test|spec)\.[^.]+$/i,'').toLowerCase()))continue;
      items.push({path:rel(f),runner:item.runner,node:item.runner==='node'||(!!selected&&item.runner==='unknown'),
        reason:selected?'explicit':distance!==undefined?'dependency':loader?'literal loader name':'same basename',
        distance,sha256:item.sha256});
    }
    if(selected&&items.length!==new Set(selected.map(canon)).size)
      throw Object.assign(Error('Expected regular test files (.test, .spec or test directory). Use code_inspect diagnostics to check source syntax.'),{code:'INVALID_TEST_SELECTION'});
    return items;
  }
  return {summary,index,dependencies,tests,records,outbound,incoming,name,reach};
}

// Iterative SCC walk so a deep import chain does not overflow the JS stack.
// Cycles are findings. Only explicitly supplied forbidden edges fail a check.
export function architecture(graph,rules){
  const {records,outbound,incoming,name}=graph;
  const seen=new Set(),finish=[],items=[];
  for(const source of records.keys()){
    if(seen.has(source))continue;
    const stack=[[source,false]];
    while(stack.length){
      const [v,exit]=stack.pop();
      if(exit){finish.push(v);continue}
      if(seen.has(v))continue;
      seen.add(v);stack.push([v,true]);
      for(const w of outbound.get(v)||[])if(!seen.has(w))stack.push([w,false]);
    }
  }
  seen.clear();
  for(const source of finish.reverse()){
    if(seen.has(source))continue;
    const component=[source];seen.add(source);
    for(const v of component)for(const w of incoming.get(v)||[]){
      if(!seen.has(w)){seen.add(w);component.push(w)}
    }
    if(component.length>1||outbound.get(source)?.has(source)){
      items.push({kind:'cycle',count:component.length,paths:component.slice(0,100).map(name).sort()});
    }
  }
  const prefix=s=>{
    const p=s.replaceAll('\\','/').replace(/^\.\//,'').replace(/\/+$/,'');
    if(!p||p.startsWith('/')||p.includes(':')||p.split('/').includes('..'))throw Error('Use workspace-relative rule paths.');
    return p;
  };
  const under=(target,dir)=>target===dir||target.startsWith(dir+'/');
  for(const rule of rules){
    const a=prefix(rule.from),b=prefix(rule.disallow);
    let matched=false;
    for(const k of records.keys()){
      const from=name(k);
      if(!under(from,a))continue;
      matched=true;
      for(const dest of outbound.get(k)||[]){
        const to=name(dest);
        if(under(to,b))items.push({kind:'forbidden_import',from,to});
      }
    }
    if(!matched)throw Error('No indexed source matches rule: '+a);
  }
  return items;
}
