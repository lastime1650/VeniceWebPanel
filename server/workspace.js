import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createTwoFilesPatch } from 'diff';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.nuxt',
  'dist',
  'build',
  'out',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  '.cache',
  '.turbo',
  '.vs',
  'bin',
  'obj',
]);

const MAX_READ_BYTES = 512 * 1024;
const MAX_CMD_OUTPUT = 60_000;

export function resolveSafePath(workspaceRoot, targetPath = '.') {
  const root = path.resolve(workspaceRoot);
  const resolved = path.isAbsolute(targetPath)
    ? path.resolve(targetPath)
    : path.resolve(root, targetPath);
  return { root, resolved, relative: path.relative(root, resolved).replace(/\\/g, '/') || '.' };
}

export function assertInsideWorkspace(workspaceRoot, targetPath) {
  const info = resolveSafePath(workspaceRoot, targetPath);
  const rel = path.relative(info.root, info.resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path "${targetPath}" escapes the active workspace.`);
  }
  return info;
}

// When the caller names the workspace AND prefixes the path with that workspace's folder name
// ("Repo/src/x.ts" + workspace "Repo"), drop the redundant prefix unless "Repo/Repo/..." really exists.
function stripRedundantRootPrefix(root, targetPath) {
  if (!targetPath || typeof targetPath !== 'string' || path.isAbsolute(targetPath)) return targetPath;
  const norm = targetPath.replace(/\\/g, '/').replace(/^\.\//, '');
  const name = path.basename(root);
  const lower = norm.toLowerCase();
  const nameLower = (name || '').toLowerCase();
  if (!name || (lower !== nameLower && !lower.startsWith(`${nameLower}/`))) {
    return targetPath;
  }
  if (fs.existsSync(path.join(root, norm))) return targetPath;
  return norm.slice(name.length + 1) || '.';
}

export function resolveWorkspaceTarget(workspacePaths, primaryWorkspace, requestedWorkspace, targetPath, {readAlias=false}={}) {
  const primary = path.resolve(primaryWorkspace || process.cwd());
  const roots = Array.isArray(workspacePaths) && workspacePaths.length > 0
    ? workspacePaths.map((p) => path.resolve(p))
    : [primary];

  if (requestedWorkspace && String(requestedWorkspace).trim()) {
    const req = String(requestedWorkspace).trim();
    const reqLower = req.toLowerCase();
    const resolvedReq = path.isAbsolute(req) ? path.resolve(req).toLowerCase() : null;

    // 1. Exact path match
    const exact = roots.find((r) => r.toLowerCase() === reqLower || (resolvedReq && r.toLowerCase() === resolvedReq));
    if (exact) return { workspaceRoot: exact, adjustedPath: stripRedundantRootPrefix(exact, targetPath) };

    // 2. Folder basename match (e.g. "VeniceWeb")
    const byName = roots.find((r) => path.basename(r).toLowerCase() === reqLower);
    if (byName) return { workspaceRoot: byName, adjustedPath: stripRedundantRootPrefix(byName, targetPath) };

    // 3. Direct absolute directory path
    if (path.isAbsolute(req) && fs.existsSync(req)) {
      return { workspaceRoot: path.resolve(req), adjustedPath: targetPath };
    }
  }

  if (targetPath && typeof targetPath === 'string') {
    if (path.isAbsolute(targetPath)) {
      const resolvedTarget = path.resolve(targetPath);
      const owner = roots.find((r) => {
        const rel = path.relative(r, resolvedTarget);
        return !rel.startsWith('..') && !path.isAbsolute(rel);
      });
      return { workspaceRoot: owner || primary, adjustedPath: targetPath };
    }

    // Support "<folderName>/relative/path" shorthand across multi-root workspaces
    const normalizedRel = targetPath.replace(/\\/g, '/').replace(/^\.\//, '');
    const slashIdx = normalizedRel.indexOf('/');
    // read_file and discovery tools accept the documented Folder/path
    // shorthand for one workspace as well. A real same-named directory wins.
    // Never redirect a new file, a write or a traversal through this fallback.
    if (readAlias && roots.length===1 && roots[0]===primary && slashIdx>0) {
      const prefix=normalizedRel.slice(0,slashIdx);
      const rest=normalizedRel.slice(slashIdx+1);
      if (prefix.toLowerCase()===path.basename(primary).toLowerCase() &&
          rest && !path.isAbsolute(rest) && !rest.includes(':') &&
          !rest.split('/').some(p=>p==='.'||p==='..') &&
          !fs.existsSync(path.join(primary,prefix)) && fs.existsSync(path.join(primary,rest))) {
        return {workspaceRoot:primary,adjustedPath:rest,readAlias:true};
      }
    }
    if (slashIdx > 0 && roots.length > 1) {
      const prefix = normalizedRel.slice(0, slashIdx).toLowerCase();
      const rest = normalizedRel.slice(slashIdx + 1);
      const matchedRoot = roots.find((r) => path.basename(r).toLowerCase() === prefix);
      if (matchedRoot && !fs.existsSync(path.join(primary, normalizedRel))) {
        return { workspaceRoot: matchedRoot, adjustedPath: rest || '.' };
      }
    }
  }

  return { workspaceRoot: primary, adjustedPath: targetPath };
}

export async function listWindowsDrives() {
  const drives = [];
  for (let code = 65; code <= 90; code++) {
    const letter = `${String.fromCharCode(code)}:\\`;
    try {
      await fsp.access(letter);
      drives.push(letter);
    } catch {}
  }
  return drives.length ? drives : ['C:\\'];
}

export async function browseDirectory(dirPath) {
  const target = dirPath ? path.resolve(dirPath) : os.homedir();
  const entries = await fsp.readdir(target, { withFileTypes: true });
  const folders = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    if (e.name.startsWith('$') || e.name === 'System Volume Information') continue;
    folders.push({
      name: e.name,
      path: path.join(target, e.name),
    });
  }
  folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const parent = path.dirname(target);
  return {
    current: target,
    parent: parent !== target ? parent : null,
    drives: await listWindowsDrives(),
    folders,
  };
}

/**
 * The folder at relPath with every one of its own entries (up to TOP_MAX), then the contents of its
 * subfolders, level by level, while maxEntries lasts. A subfolder's contents are listed whole or not at
 * all: children undefined means "not loaded" (the page fetches it when the folder is opened), so a
 * cut list never looks complete. Depth-first filling used to spend the budget inside the first folders
 * and drop the top-level files and later folders.
 */
const TREE_TOP_MAX = 2000;
async function listDir(dir) {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => !(e.isDirectory() && IGNORED_DIRS.has(e.name)))
    .sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
}
async function treeNodes(root, dir, entries) {
  return Promise.all(entries.map(async (e) => {
    const fullPath = path.join(dir, e.name);
    const relativePath = path.relative(root, fullPath).replace(/\\/g, '/');
    if (e.isDirectory()) return { name: e.name, path: relativePath, fullPath, type: 'directory', children: undefined };
    let size = 0;
    try {
      size = (await fsp.stat(fullPath)).size;
    } catch {}
    return { name: e.name, path: relativePath, fullPath, type: 'file', size };
  }));
}

export async function getDirectoryTree(workspaceRoot, relPath = '.', depth = 2, maxEntries = 200) {
  const { root, resolved } = resolveSafePath(workspaceRoot, relPath);
  const top = await treeNodes(root, resolved, (await listDir(resolved)).slice(0, TREE_TOP_MAX));
  let budget = Math.max(0, maxEntries - top.length);
  // Breadth-first: folders of one level are filled before any folder of the next
  let level = top.filter((n) => n.type === 'directory');
  for (let d = 1; d < depth && level.length && budget > 0; d++) {
    const next = [];
    for (const node of level) {
      const entries = await listDir(node.fullPath);
      if (entries.length > budget) continue; // stays unloaded; opened on demand
      node.children = await treeNodes(root, node.fullPath, entries);
      budget -= entries.length;
      next.push(...node.children.filter((n) => n.type === 'directory'));
      if (budget <= 0) break;
    }
    level = next;
  }
  return top;
}

export async function readWorkspaceFile(workspaceRoot, targetPath, startLine, endLine, signal) {
  signal?.throwIfAborted();
  const { resolved, relative } = resolveSafePath(workspaceRoot, targetPath);
  const st = await fsp.stat(resolved);
  if (st.isDirectory()) throw new Error(`"${relative}" is a directory, not a file.`);
  const hasExplicitRange = Boolean(startLine || endLine);
  if (st.size > MAX_READ_BYTES * 4) {
    if (!hasExplicitRange) throw Error('Large file. Specify start_line and end_line or use grep_search.');
    const from=Math.max(1,Number(startLine)||1), to=Number(endLine)||from+399;
    if(to<from)throw Error('end_line must be at least start_line.');
    // Version the exact bytes that supplied this range. Continue hashing
    // beyond the window without decoding the rest of a large source file.
    const digest=createHash('sha256');
    const input=fs.createReadStream(resolved,{signal});
    let number=0,chars=0,truncated=false;
    const selected=[];
    const stream=Readable.from((async function*(){
      for await(const chunk of input){
        digest.update(chunk);
        if(!truncated)yield chunk;
      }
    })(),{objectMode:false});
    const lines=createInterface({input:stream,crlfDelay:Infinity});
    try{
      for await(const line of lines){
        if(truncated||++number<from)continue;
        if(number>to || chars>=2*1024*1024){truncated=true;continue}
        if(line.includes('\0'))throw Error('Binary file. Text range unavailable.');
        if(line.length>2*1024*1024)throw Error('Selected line exceeds 2 MiB. Use grep_search to locate an excerpt.');
        chars+=line.length;
        selected.push(line);
      }
    }finally{lines.close();stream.destroy();input.destroy()}
    signal?.throwIfAborted();
    if(!selected.length)throw Error('start_line exceeds the file length. Choose an existing line range.');
    const after=await fsp.stat(resolved);
    if(st.size!==after.size||st.ino!==after.ino||st.mtimeMs!==after.mtimeMs||st.ctimeMs!==after.ctimeMs)
      throw Error('File changed during read. Inspect its current version again.');
    return {path:relative,fullPath:resolved,binary:false,sha256:digest.digest('hex'),size:st.size,totalLines:truncated?'unknown':number,
      startLine:from,endLine:from+selected.length-1,truncated,content:selected.join('\n'),
      numbered:selected.map((line,i)=>(from+i)+': '+line).join('\n')};
  }
  const buf = await fsp.readFile(resolved);
  // Check binary
  let nulls = 0;
  for (let i = 0; i < Math.min(buf.length, 4096); i++) {
    if (buf[i] === 0) nulls++;
  }
  if (nulls > 0) {
    return {
      path: relative,
      fullPath: resolved,
      binary: true,
      size: st.size,
      totalLines: 0,
      content: `[Binary file: ${st.size} bytes]`,
    };
  }
  const text = buf.toString('utf8');
  const lines = text.split(/\r?\n/);
  const totalLines = lines.length;
  const from = Math.max(1, Number(startLine) || 1);
  const to = Math.min(totalLines, Number(endLine) || Math.min(totalLines, from + 399));
  const slice = lines.slice(from - 1, to);
  return {
    path: relative,
    fullPath: resolved,
    binary: false,
    sha256: sha256(buf),
    size: st.size,
    totalLines,
    startLine: from,
    endLine: to,
    truncated: to < totalLines,
    content: slice.join('\n'),
    numbered: slice.map((l, idx) => `${from + idx}: ${l}`).join('\n'),
  };
}

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function checkApprovedVersion(preview, approved) {
  if (approved && (approved.resolved !== preview.resolved || approved.beforeHash !== preview.beforeHash)) {
    throw new Error('File changed while awaiting approval. Read the current file and request a new approval before editing.');
  }
}

// Verify the exact bytes actually stored. A formatter or an independent edit
// can change the file after a successful write, so check after post-edit hooks.
export async function verifyFileWrite(result) {
  let actual;
  try {
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(result.fullPath)) hash.update(chunk);
    actual = hash.digest('hex');
  } catch {
    return { fileVerified: false };
  }
  return { fileVerified: actual === result.expectedHash, sha256: actual };
}

export async function previewWriteFile(workspaceRoot, targetPath, content) {
  const { resolved, relative } = resolveSafePath(workspaceRoot, targetPath);
  let oldContent = '';
  let beforeHash = null;
  let existed = false;
  try {
    const original = await fsp.readFile(resolved);
    oldContent = original.toString('utf8');
    beforeHash = sha256(original);
    existed = true;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const diff = createTwoFilesPatch(
    existed ? `a/${relative}` : '/dev/null',
    `b/${relative}`,
    oldContent,
    content,
    '',
    '',
    { context: 3 }
  );
  return { resolved, relative, existed, diff, beforeHash };
}

// Publish only after the complete staged file and the current source are checked.
async function publishText(preview,content){
  const target=preview.resolved;
  await fsp.mkdir(path.dirname(target),{recursive:true});
  const tmp=target+'.stage-'+randomUUID();
  const existing=await fsp.lstat(target).catch(e=>{if(e.code!=='ENOENT')throw e;return null});
  if(existing&&!existing.isFile())throw Error('Expected a regular file.');
  try{
    await fsp.writeFile(tmp,content,{encoding:'utf8',flag:'wx',mode:existing?.mode});
    if(sha256(await fsp.readFile(tmp))!==sha256(content))throw Error('Staged bytes failed verification.');
    if(preview.beforeHash===null)await fsp.copyFile(tmp,target,fs.constants.COPYFILE_EXCL);
    else{
      if(sha256(await fsp.readFile(target))!==preview.beforeHash)throw Error('File changed before publication. Inspect the new version.');
      await fsp.rename(tmp,target);
    }
  }finally{await fsp.unlink(tmp).catch(()=>{})}
}

export async function writeWorkspaceFile(workspaceRoot, targetPath, content, approved) {
  const preview = await previewWriteFile(workspaceRoot, targetPath, content);
  checkApprovedVersion(preview, approved);
  await publishText(preview,content);
  return {
    path: preview.relative,
    fullPath: preview.resolved,
    beforeHash: preview.beforeHash,
    expectedHash: sha256(content),
    created: !preview.existed,
    bytes: Buffer.byteLength(content, 'utf8'),
    diff: preview.diff,
  };
}

export async function previewEditFile(workspaceRoot, targetPath, oldText, newText, replaceAll = false) {
  const { resolved, relative } = resolveSafePath(workspaceRoot, targetPath);
  const original = await fsp.readFile(resolved);
  const current = original.toString('utf8');
  if(original.includes(0)||!Buffer.from(current).equals(original))throw Error('Expected a UTF-8 text file. No bytes changed.');
  if (!oldText) throw new Error('old_text must not be empty.');

  // Handle CRLF normalization smoothly on Windows
  const hasCrlf = current.includes('\r\n');
  const normalizedCurrent = current.replace(/\r\n/g, '\n');
  const normalizedOld = oldText.replace(/\r\n/g, '\n');
  const normalizedNew = newText.replace(/\r\n/g, '\n');

  let count=0;
  for(let i=0;(i=normalizedCurrent.indexOf(normalizedOld,i))>=0;i+=normalizedOld.length)count++;
  if(replaceAll&&count*Buffer.byteLength(normalizedNew)>32*1024*1024)throw Error('Replacement exceeds 32 MiB. Split the change.');
  if (count === 0) {
    throw new Error(`Could not find exact target text in "${relative}". Read the file again to verify exact indentation and lines.`);
  }
  if (count > 1 && !replaceAll) {
    throw new Error(`Target text matched ${count} places in "${relative}". Provide more surrounding context or set replace_all=true.`);
  }

  // Map each match to the original offsets so unrelated LF/CRLF bytes stay untouched.
  const escaped=normalizedOld.split('\n').map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\r?\\n');
  const finalContent=current.replace(new RegExp(escaped,replaceAll?'g':''),(match,at)=>{
    if(!normalizedNew.includes('\n'))return normalizedNew;
    const eol=match.match(/\r?\n/)?.[0] || current.slice(at).match(/\r?\n/)?.[0] || (hasCrlf?'\r\n':'\n');
    return normalizedNew.replace(/\n/g,eol);
  });
  const nextNormalized=finalContent.replace(/\r\n/g,'\n');
  const diff = createTwoFilesPatch(`a/${relative}`, `b/${relative}`, normalizedCurrent, nextNormalized, '', '', {
    context: 3,
  });

  return { resolved, relative, replacements: replaceAll ? count : 1, finalContent, diff, beforeHash: sha256(original) };
}

export async function editWorkspaceFile(workspaceRoot, targetPath, oldText, newText, replaceAll = false, approved) {
  const preview = await previewEditFile(workspaceRoot, targetPath, oldText, newText, replaceAll);
  checkApprovedVersion(preview, approved);
  await publishText(preview,preview.finalContent);
  return {
    path: preview.relative,
    fullPath: preview.resolved,
    beforeHash: preview.beforeHash,
    expectedHash: sha256(preview.finalContent),
    replacements: preview.replacements,
    diff: preview.diff,
  };
}

export async function deleteWorkspaceFile(workspaceRoot, targetPath) {
  if (!targetPath || !String(targetPath).trim()) {
    throw new Error('path is required for delete_file.');
  }
  const { root, resolved, relative } = resolveSafePath(workspaceRoot, targetPath);
  if (resolved.toLowerCase() === root.toLowerCase() || resolved.length <= 3 || relative === '.') {
    throw new Error(`Refusing to delete workspace root or drive root: "${resolved}".`);
  }
  const st = await fsp.stat(resolved);
  if (st.isDirectory()) {
    await fsp.rm(resolved, { recursive: true, force: true });
  } else {
    await fsp.unlink(resolved);
  }
  return { path: relative, deleted: true };
}

export async function createWorkspaceDirectory(workspaceRoot, targetPath) {
  if (!targetPath || !String(targetPath).trim()) {
    throw new Error('Directory path is required.');
  }
  const { resolved, relative } = assertInsideWorkspace(workspaceRoot, targetPath);
  await fsp.mkdir(resolved, { recursive: true });
  return { path: relative, fullPath: resolved, created: true };
}

export async function renameWorkspaceEntry(workspaceRoot, oldPath, newPath) {
  if (!oldPath || !String(oldPath).trim() || !newPath || !String(newPath).trim()) {
    throw new Error('Both oldPath and newPath are required.');
  }
  const src = assertInsideWorkspace(workspaceRoot, oldPath);
  const dst = assertInsideWorkspace(workspaceRoot, newPath);
  if (src.resolved.toLowerCase() === src.root.toLowerCase() || src.relative === '.') {
    throw new Error('Refusing to rename workspace root.');
  }
  if (src.resolved.toLowerCase() === dst.resolved.toLowerCase()) {
    return { oldPath: src.relative, newPath: dst.relative, renamed: false };
  }
  try {
    await fsp.access(dst.resolved);
    throw new Error(`Target already exists: "${dst.relative}"`);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  await fsp.mkdir(path.dirname(dst.resolved), { recursive: true });
  await fsp.rename(src.resolved, dst.resolved);
  return { oldPath: src.relative, newPath: dst.relative, fullPath: dst.resolved, renamed: true };
}

// Deterministic traversal. Count only returned rows and stop after the first overflow.
export async function workspacePage(root, kind, args, signal) {
  const {resolved}=assertInsideWorkspace(root,args.path||'.');
  const listing=kind==='list_directory',grep=kind==='grep_search';
  const limit=Math.min(args.limit||(listing?200:80),500),offset=args.offset||0;
  const depth=listing?Math.max(1,Math.min(args.depth||2,4)):Infinity;
  let skipped=0,ignored=0,seen=0,more=false,firstIssue,chars=0;
  let binaryAssets=0,scanned=0;
  const matchPaths=new Set();
  const rows=[];
  const rel=p=>path.relative(root,p).replaceAll('\\','/');
  const skip=(p,why)=>{skipped++;firstIssue||=rel(p)+' ('+why+')'};
  // A NUL in source can be UTF-16 or damaged input. Only known binary
  // assets with binary content are outside the scope of text search.
  const skipBinary=p=>{
    if(/\.(?:png|jpe?g|gif|webp|ico|bmp|tiff?|avif|woff2?|ttf|otf|mp[34]|ogg|wav|mov|webm|glb|zip|gz|7z|rar|pdf|exe|dll|pdb|pyc|class|wasm|bin|onnx)$/i.test(p))binaryAssets++;
    skip(p,'binary');
  };
  const push=line=>{
    if(++seen<=offset)return;
    if(rows.length>=limit||chars+line.length>110000){more=true;return}
    rows.push(line);chars+=line.length;
  };
  const needle=String(args.query||'').toLowerCase();
  let regex;
  if(grep){
    if(!args.pattern)throw Error('Provide a non-empty search pattern');
    try{regex=new RegExp(args.pattern,'i')}
    catch{regex=new RegExp(args.pattern.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&'),'i')}
  }
  // The pattern comes from the model. One with nested repeats can take minutes on a single line, and that would
  // stop the whole server, so each batch of lines gets a time limit.
  const matchBatch=lines=>{
    try{return vm.runInNewContext('find()',{find:()=>{
      const hits=[];
      for(let i=0;i<lines.length;i++){const m=regex.exec(lines[i]);if(m)hits.push([i,m.index])}
      return hits;
    }},{timeout:2000})}
    catch(e){
      if(e.code==='ERR_SCRIPT_EXECUTION_TIMEOUT')throw Object.assign(Error('This search pattern takes too long to match. Use a simpler pattern without nested repeats such as (a+)+.'),{slowPattern:true});
      throw e;
    }
  };
  async function scan(p){
    let stream,lines;
    try{
      const s=await fsp.stat(p);
      if(!s.isFile()||s.size>64*1024*1024){skip(p,'not a regular file or over 64 MiB');return}
      // `before` = lines of the file ahead of this batch. False = stop reading this file.
      const matchLines=(lines,before)=>{
        const nul=lines.findIndex(l=>l.includes('\0'));
        for(const [i,index] of matchBatch(nul<0?lines:lines.slice(0,nul))){
          const line=lines[i],start=Math.max(0,index-105);
          const text=(start?'…':'')+line.slice(start,start+300)+(line.length>start+300?'…':'');
          const previous=rows.length;
          push(rel(p)+':'+(before+i+1)+': '+text);
          if(rows.length>previous)matchPaths.add(rel(p));
          if(more)return false;
        }
        if(nul>=0){skipBinary(p);return false}
        return true;
      };
      if(s.size<=MAX_READ_BYTES){
        const content=await fsp.readFile(p,'utf8');
        if(content.includes('\0')){skipBinary(p);return}
        matchLines(content.split(/\r?\n/),0);
        if(!more)scanned++;
      }else{
        stream=fs.createReadStream(p,{encoding:'utf8',signal});
        lines=createInterface({input:stream,crlfDelay:Infinity});
        let before=0,batch=[],size=0,go=true;
        for await(const line of lines){
          batch.push(line);size+=line.length;
          if(batch.length<5000&&size<MAX_READ_BYTES)continue;
          if(!(go=matchLines(batch,before)))break;
          before+=batch.length;batch=[];size=0;
        }
        if(go&&batch.length)go=matchLines(batch,before);
        if(go)scanned++;
      }
    }catch(e){signal?.throwIfAborted();if(e.slowPattern)throw e;skip(p,e.code||'unreadable')}
    finally{lines?.close();stream?.destroy()}
  }
  async function walk(p,n){
    let entries;
    try{entries=await fsp.readdir(p,{withFileTypes:true})}catch(e){skip(p,e.code);return}
    entries.sort((a,b)=>Number(b.isDirectory())-Number(a.isDirectory())||a.name.localeCompare(b.name,'en'));
    for(const e of entries){
      signal?.throwIfAborted();
      if(more)return;
      const f=path.join(p,e.name);
      if(e.isSymbolicLink()){skip(f,'link');continue}
      if(e.isDirectory()&&IGNORED_DIRS.has(e.name)&&args.include_ignored!==true){ignored++;continue}
      if(listing)push((e.isDirectory()?'[DIR] ':'')+rel(f));
      if(e.isDirectory()){
        if(n<depth&&!more)await walk(f,n+1);
      } else if(!listing&&grep)await scan(f);
      else if(!listing&&rel(f).toLowerCase().includes(needle))push(rel(f));
    }
  }
  const entry=await fsp.stat(resolved).catch(e=>{skip(resolved,e.code);return null});
  if(entry?.isDirectory())await walk(resolved,1);
  else if(entry&&grep)await scan(resolved);
  else if(entry)skip(resolved,'expected a directory');
  const notes=[];
  if(more)notes.push('TRUNCATED: next offset='+ (offset+rows.length)+' with the same arguments');
  if(skipped)notes.push('SKIPPED '+skipped+' input(s), first: '+firstIssue);
  if(binaryAssets)notes.push(binaryAssets+' binary asset(s) outside text search. Other skipped inputs: '+(skipped-binaryAssets));
  if(ignored)notes.push('Excluded '+ignored+' generated/vendor directories. Use include_ignored=true to include.');
  const incomplete=skipped>binaryAssets||!!binaryAssets&&!scanned;
  const none=incomplete?'Search incomplete.':offset?'End of results.':listing?'(empty directory)':grep?'No matches found.':'No matching files found.';
  return {output:[...notes.map(n=>'['+n+']'),rows.join('\n')||none].join('\n'),
    meta:{count:rows.length,offset,truncated:more,nextOffset:more?offset+rows.length:undefined,skipped,ignored,
      ...(grep?{binaryAssets,scanned,matchPaths:[...matchPaths],partial:more||offset>0||incomplete}:{}),
      noEvidence:incomplete&&rows.length===0, searchFailed:!entry||!!(entry&&!entry.isDirectory()&&(!grep||skipped))}};
}

export function runPowerShellCommand(command, cwd, { timeoutMs = 90_000, signal, retainOutput = false, suppressProgress = false } = {}) {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ exitCode: -1, stdout: '', stderr: 'Cancelled before launch.', timedOut: false, aborted: true });
      return;
    }
    // Never fall back to the server's own folder: a relative delete or build would hit Venice Studio itself
    if (cwd && !fs.existsSync(cwd)) {
      resolve({ exitCode: -1, stdout: '', stderr: `작업 폴더를 찾을 수 없어 실행하지 않았습니다: ${cwd}`, timedOut: false });
      return;
    }
    const workingDir = cwd || process.cwd();
    // WinPS writes module-loading progress as CLIXML on stderr, crowding
    // actual table rows out of the agent's independent review. Leave errors,
    // warnings and the interactive terminal's own progress settings intact.
    const progress=suppressProgress?"$ProgressPreference='SilentlyContinue'\n":'';
    const wrapped = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n$OutputEncoding = [System.Text.Encoding]::UTF8\n${progress}${command}`;
    const encoded = Buffer.from(wrapped, 'utf16le').toString('base64');
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      cwd: workingDir,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, FORCE_COLOR: '0' },
    });

    let stdout = '',stderr = '';
    const capacity=retainOutput?1024*1024:MAX_CMD_OUTPUT;
    function clipOutput(value,max){
      if(value.length<=max)return value;
      const half=Math.floor((max-160)/2);
      return value.slice(0,half)+'\n[TRUNCATED: output exceeds '+max+' characters. Inspect a narrower range or redirect to a tracked log.]\n'+value.slice(-half);
    }
    function append(out,chunk){return clipOutput(out+String(chunk).replace(/\0/g,''),capacity)}
    let finished = false;
    let timedOut = false;

    let aborted = false;
    let releaseTimer;
    const running = () => child.exitCode === null && child.signalCode === null && !child.killed;
    const finish = (code, error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearTimeout(releaseTimer);
      signal?.removeEventListener('abort', onAbort);
      resolve({
        exitCode: timedOut || aborted || error ? -1 : code ?? -1,
        stdout: clipOutput(stdout,MAX_CMD_OUTPUT),
        stderr: error || clipOutput(stderr,MAX_CMD_OUTPUT),
        ...(retainOutput&&(stdout.length>MAX_CMD_OUTPUT||stderr.length>MAX_CMD_OUTPUT)?{retained:{stdout,stderr:error||stderr}}:{}),
        timedOut,
        ...(aborted ? {aborted: true} : {}),
      });
    };
    const stop = (timeout) => {
      if (finished || aborted || timedOut) return;
      timedOut = timeout;
      aborted = !timeout;
      clearTimeout(timer);
      const stopShell = () => {
        if (!finished && running()) {
          try { child.kill(); } catch {}
        }
      };
      // A descendant can hold the output pipes open after PowerShell exits.
      // Never let a stuck pipe or a failed termination block the next request.
      releaseTimer = setTimeout(() => {
        stopShell();
        child.stdout.destroy();
        child.stderr.destroy();
        child.unref();
        finish(-1, 'Could not confirm process tree exit. Check ongoing work before retrying.');
      }, 1500);
      if (process.platform !== 'win32' || !running() || !Number.isInteger(child.pid) || child.pid <= 0) {
        stopShell();
        return;
      }
      // Use the live, locally spawned PID only. Killing the shell first would orphan the tree.
      try {
        const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
        const killer = spawn(taskkill, ['/PID', String(child.pid), '/T', '/F'],
          { windowsHide: true, stdio: 'ignore', timeout: 1200 });
        killer.once('error', stopShell);
        killer.once('exit', code => { if (code !== 0) stopShell(); });
      } catch { stopShell(); }
    };
    const timer = setTimeout(() => stop(true), timeoutMs);
    const onAbort = () => stop(false);
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.setEncoding('utf8').on('data',chunk=>{stdout=append(stdout,chunk)});
    child.stderr.setEncoding('utf8').on('data',chunk=>{stderr=append(stderr,chunk)});

    child.once('error', err => finish(-1, err.message));
    child.once('close', code => finish(code));
  });
}

// git is called directly (no shell). Every agent request reads the status, so
// one result per workspace is shared for a few seconds.
const GIT_STATUS_TTL_MS = 5000;
const gitStatusCache = new Map();
function runGit(args, cwd) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn('git', args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    } catch { resolve(null); return; }
    let out = '';
    const timer = setTimeout(() => { try { child.kill(); } catch {} }, 8000);
    child.stdout.setEncoding('utf8').on('data', (chunk) => { if (out.length < 4 * 1024 * 1024) out += chunk; });
    child.once('error', () => { clearTimeout(timer); resolve(null); });
    child.once('close', (code) => { clearTimeout(timer); resolve(code === 0 ? out : null); });
  });
}
/** `git status --porcelain=v1 -b -z` (or --short): names come unquoted, and a rename carries its old name separately. */
export function parseGitStatusZ(out) {
  const parts = String(out || '').split('\0');
  const head = parts[0]?.startsWith('## ') ? parts.shift().slice(3).trim() : '';
  const entries = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].length < 4) continue;
    const entry = { x: parts[i][0], y: parts[i][1], path: parts[i].slice(3) };
    if (/[RC]/.test(entry.x + entry.y)) entry.from = parts[++i];
    entries.push(entry);
  }
  return { head, entries };
}
async function readGitStatus(workspaceRoot) {
  const cwd = path.resolve(workspaceRoot || process.cwd());
  // A missing folder is not a repository (never fall back to the server's own folder).
  const out = fs.existsSync(cwd) ? await runGit(['status', '--porcelain=v1', '--branch', '-z'], cwd) : null;
  if (out == null) return { isRepo: false, branch: null, files: [] };
  const { head, entries } = parseGitStatusZ(out);
  const branch = /^(?:No commits yet on|Initial commit on)\s+(.+)$/.exec(head)?.[1]
    || (/^HEAD\b/.test(head) ? 'HEAD' : head.split('...')[0].split(' ')[0]) || 'HEAD';
  const files = entries.map((e) => ({ code: (e.x + e.y).trim(), path: e.path }));
  return { isRepo: true, branch, files };
}
// `maxAgeMs` reuses a recent result for the same folder (the agent passes 5 s when it
// builds a request). Without it the status is read fresh, e.g. for the git panel after a commit.
export function getGitStatus(workspaceRoot, { maxAgeMs = 0 } = {}) {
  const key = path.resolve(workspaceRoot || process.cwd()).toLowerCase();
  const hit = gitStatusCache.get(key);
  if (hit && maxAgeMs > 0 && Date.now() - hit.at < Math.min(maxAgeMs, GIT_STATUS_TTL_MS)) return hit.promise;
  const promise = readGitStatus(workspaceRoot);
  gitStatusCache.set(key, { at: Date.now(), promise });
  for (const [k, v] of gitStatusCache) if (Date.now() - v.at > GIT_STATUS_TTL_MS * 4) gitStatusCache.delete(k);
  return promise;
}
