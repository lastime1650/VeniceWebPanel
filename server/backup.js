import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { backup as sqliteBackup } from 'node:sqlite';
import { connect, digest, rejectLinks } from './memoryIndex.js';
import { DATA_DIR, loadSessions, loadSettings, mutateSessions, saveSettings, whenUnlocked } from './config.js';

const BACKUP_FILES = [
  'memory.json',
  'sessions.json',
  'mcp-servers.json',
  'schedules.json',
  'schedule-runs.json',
  'hooks.json',
  'usage-log.json',
  'research-reports.json',
  'settings.json',
];

const BACKUP_DIRS = ['skills', 'checkpoints', 'conversation-memory', 'rt-memory'];
// Copies the stores keep for themselves: not part of a backup
const OWN_COPY = /\.(?:bak|tmp)$|\.corrupt-/;
const ARCHIVE_TIMEOUT_MS = 20 * 60_000;

// Memory lives in each workspace folder (.venice/memory.sqlite, memoryStore.js), not in data/
function knownWorkspaces() {
  const s = loadSettings();
  const seen = new Map();
  for (const w of [s.workspacePath, ...(s.recentWorkspaces || []), ...loadSessions().map((x) => x?.workspacePath)]) {
    if (typeof w === 'string' && w.trim()) seen.set(path.resolve(w).toLowerCase(), path.resolve(w));
  }
  return [...seen.values()];
}
async function snapshotWorkspaceMemory(dst) {
  const index = [];
  for (const workspace of knownWorkspaces()) {
    const folder = path.join(workspace, '.venice');
    const store = path.join(folder, 'memory.sqlite');
    const legacy = path.join(folder, 'memory.json');
    if (!fs.existsSync(store) && !fs.existsSync(legacy)) continue;
    const name = String(index.length + 1);
    await fsp.mkdir(path.join(dst, name), { recursive: true });
    if (fs.existsSync(store)) {
      const db = connect(store, true);
      try { await sqliteBackup(db, path.join(dst, name, 'memory.sqlite')); } finally { db.close(); }
    }
    if (fs.existsSync(legacy)) await fsp.copyFile(legacy, path.join(dst, name, 'memory.json'));
    index.push({ name, workspace });
  }
  if (index.length) await fsp.writeFile(path.join(dst, 'index.json'), JSON.stringify(index, null, 2), 'utf8');
  return index.length;
}

function runPs(script, timeoutMs = ARCHIVE_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
        `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $ErrorActionPreference = 'Stop'; ${script}`],
      { windowsHide: true }
    );
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
      reject(new Error('Backup archive operation timed out.'));
    }, timeoutMs);
    child.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(stderr.trim() || `Archive process failed (${code})`));
      resolve(stdout.trim());
    });
  });
}

async function copyDirRecursive(src, dst) {
  await fsp.mkdir(dst, { recursive: true });
  const entries = await fsp.readdir(src, { withFileTypes: true });
  for (const e of entries) {
    if (OWN_COPY.test(e.name)) continue;
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) {
      await copyDirRecursive(s, d);
    } else if (e.isFile()) {
      await fsp.copyFile(s, d);
    }
  }
}

// Capture committed pages even while the local vector queue is being drained.
// A raw file copy could combine pages from different SQLite transactions.
async function snapshotArchives(src,dst){
  rejectLinks(src,true);
  await fsp.mkdir(dst,{recursive:true});
  for(const ent of await fsp.readdir(src,{withFileTypes:true})){
    if(!ent.isFile()||!(/^[a-f0-9]{64}\.sqlite$/).test(ent.name))continue;
    const db=connect(path.join(src,ent.name),true);
    try{await sqliteBackup(db,path.join(dst,ent.name))}finally{db.close()}
  }
}
async function verifyArchiveHeads(base){
  const json=path.join(base,'sessions.json');
  if(!fs.existsSync(json))return;
  for(const s of JSON.parse(await fsp.readFile(json,'utf8'))){
    if(!s.archive?.id)continue;
    const f=path.join(base,'conversation-memory',digest(String(s.id))+'.sqlite');
    if(!fs.existsSync(f))throw Error('대화 보관본이 누락된 백업입니다.');
    const db=connect(f,true);
    try{
      const row=db.prepare('SELECT meta FROM segments WHERE id=?').get(s.archive.id);
      if(!row||JSON.parse(row.meta).total!==s.archive.total)throw Error('대화 보관본의 최신 구간이 일치하지 않습니다.');
    }finally{db.close()}
  }
}
/** The caller sends the file at `path` and then calls `cleanup()`. */
export async function createBackupZip({ includeSecrets = false } = {}) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const tmpBase = await fsp.mkdtemp(path.join(os.tmpdir(), 'venice-backup-'));
  const stageDir = path.join(tmpBase, 'stage');
  const zipPath = path.join(tmpBase, `venice-studio-backup-${stamp}.zip`);
  await fsp.mkdir(stageDir, { recursive: true });

  const included = [];
  try {
    for (const file of BACKUP_FILES) {
      const src = path.join(DATA_DIR, file);
      if (!fs.existsSync(src)) continue;
      if (file === 'settings.json' && !includeSecrets) {
        const raw = JSON.parse(await fsp.readFile(src, 'utf8'));
        const sanitized = { ...raw, apiKey: '', telegramBotToken: '', discordWebhookUrl: '' };
        await fsp.writeFile(path.join(stageDir, file), JSON.stringify(sanitized, null, 2), 'utf8');
      } else {
        await fsp.copyFile(src, path.join(stageDir, file));
      }
      included.push(file);
    }

    for (const dir of BACKUP_DIRS) {
      const srcDir = path.join(DATA_DIR, dir);
      if (fs.existsSync(srcDir)) {
        if(dir==='conversation-memory')await snapshotArchives(srcDir,path.join(stageDir,dir));
        else await copyDirRecursive(srcDir, path.join(stageDir, dir));
        included.push(`${dir}/`);
      }
    }

    if (await snapshotWorkspaceMemory(path.join(stageDir, 'workspace-memory'))) included.push('workspace-memory/');

    await verifyArchiveHeads(stageDir);
    await fsp.writeFile(
      path.join(stageDir, 'backup-manifest.json'),
      JSON.stringify({ app: 'venice-studio', version: 2, createdAt: new Date().toISOString(), includeSecrets, included }, null, 2),
      'utf8'
    );

    const sEsc = stageDir.replace(/'/g, "''");
    const zEsc = zipPath.replace(/'/g, "''");
    await runPs(
      `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${sEsc}', '${zEsc}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`
    );

    return {
      filename: `venice-studio-backup-${stamp}.zip`,
      path: zipPath,
      included,
      cleanup: () => fsp.rm(tmpBase, { recursive: true, force: true }).catch(() => {}),
    };
  } catch (err) {
    await fsp.rm(tmpBase, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

const SAFETY_DIR = path.join(DATA_DIR, 'restore-safety');
const SAFETY_KEEP = 3;

/**
 * Replaces files one by one and remembers what was there. `undo` puts everything back, so a restore that fails
 * half way does not leave a mix of both states. The replaced files stay in data/restore-safety/<time>/.
 */
function replacer(safety) {
  const done = [];
  const put = async (src, dest) => {
    const tmp = `${dest}.${process.pid}.${done.length}.tmp`;
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    try {
      await fsp.copyFile(src, tmp);
      whenUnlocked(() => fs.renameSync(tmp, dest));
    } finally {
      await fsp.rm(tmp, { force: true }).catch(() => {});
    }
  };
  const keep = async (file, label) => {
    const kept = path.join(safety, label);
    await fsp.mkdir(path.dirname(kept), { recursive: true });
    await fsp.copyFile(file, kept);
    return kept;
  };
  return {
    keep,
    async replace(src, dest, label) {
      const kept = fs.existsSync(dest) ? await keep(dest, label) : null;
      done.push({ dest, kept });
      await put(src, dest);
    },
    async undo() {
      for (const { dest, kept } of done.reverse()) {
        try {
          if (kept) await put(kept, dest);
          else await fsp.rm(dest, { force: true });
        } catch (err) {
          console.error('[backup] could not put back', dest, err.message);
        }
      }
    },
  };
}

async function listFiles(dir, base = dir) {
  const out = [];
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...await listFiles(p, base));
    else if (e.isFile() && !OWN_COPY.test(e.name)) out.push(path.relative(base, p));
  }
  return out;
}

async function pruneSafety() {
  const old = (await fsp.readdir(SAFETY_DIR).catch(() => [])).filter((n) => /^\d{4}-\d\d-\d\dT[\d-]+$/.test(n)).sort().slice(0, -SAFETY_KEEP);
  for (const n of old) await fsp.rm(path.join(SAFETY_DIR, n), { recursive: true, force: true }).catch(() => {});
}

/**
 * Nothing may run meanwhile (the route checks). In-memory lists (schedules, MCP servers, character memory) must
 * be reloaded by the caller afterwards, or their next save would put the old state back.
 */
export async function restoreBackupZip(zipPath) {
  const head = Buffer.alloc(4);
  const zip = await fsp.open(zipPath, 'r');
  try { await zip.read(head, 0, 4, 0); } finally { await zip.close(); }
  if (head.toString('latin1') !== 'PK\x03\x04') throw Object.assign(new Error('ZIP 백업 파일이 아니거나 손상된 파일입니다. 아무것도 바꾸지 않았습니다.'), { status: 400 });
  const tmpBase = await fsp.mkdtemp(path.join(os.tmpdir(), 'venice-restore-'));
  const extractDir = path.join(tmpBase, 'extracted');
  await fsp.mkdir(extractDir, { recursive: true });

  const restored = [];
  const skipped = [];
  try {
    const zEsc = zipPath.replace(/'/g, "''");
    const eEsc = extractDir.replace(/'/g, "''");
    // Safe extraction with Zip-Slip path containment verification
    await runPs(`
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      $destRoot = [System.IO.Path]::GetFullPath('${eEsc}')
      $archive = [System.IO.Compression.ZipFile]::OpenRead('${zEsc}')
      try {
        foreach ($entry in $archive.Entries) {
          if ([string]::IsNullOrEmpty($entry.Name)) { continue }
          $target = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($destRoot, $entry.FullName))
          if (-not $target.StartsWith($destRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
            throw "Unsafe zip entry path: $($entry.FullName)"
          }
          $parent = [System.IO.Path]::GetDirectoryName($target)
          if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
          [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $true)
        }
      } finally {
        $archive.Dispose()
      }
    `);

    // Check everything before the first change
    await verifyArchiveHeads(extractDir);
    const parsed = new Map();
    for (const file of BACKUP_FILES) {
      const src = path.join(extractDir, file);
      if (!fs.existsSync(src)) continue;
      const data = JSON.parse(await fsp.readFile(src, 'utf8'));
      const isList = Array.isArray(data);
      if (file === 'settings.json' ? isList || !data || typeof data !== 'object' : file !== 'memory.json' && !isList) {
        throw new Error(`백업의 ${file} 내용이 올바르지 않습니다. 아무것도 바꾸지 않았습니다.`);
      }
      parsed.set(file, data);
    }
    const memoryIndex = path.join(extractDir, 'workspace-memory', 'index.json');
    const memories = fs.existsSync(memoryIndex) ? JSON.parse(await fsp.readFile(memoryIndex, 'utf8')) : [];
    const dirs = BACKUP_DIRS.filter((dir) => fs.existsSync(path.join(extractDir, dir)));
    if (!parsed.size && !dirs.length && !memories.length) throw new Error('Venice Studio 백업 파일이 아닙니다.');

    const safety = path.join(SAFETY_DIR, new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19));
    const files = replacer(safety);
    let previousSessions = null;
    let previousSettings = null;
    try {
      for (const dir of dirs) {
        for (const rel of await listFiles(path.join(extractDir, dir))) {
          await files.replace(path.join(extractDir, dir, rel), path.join(DATA_DIR, dir, rel), path.join(dir, rel));
        }
        restored.push(`${dir}/`);
      }
      for (const m of memories) {
        const from = path.join(extractDir, 'workspace-memory', path.basename(String(m?.name)));
        const workspace = path.resolve(String(m?.workspace || ''));
        const folder = path.join(workspace, '.venice');
        // The database records which memory.json it was imported from: they only fit together
        if (!m?.workspace || !fs.statSync(workspace, { throwIfNoEntry: false })?.isDirectory()) {
          skipped.push(`메모리 ${workspace} (폴더 없음)`);
          continue;
        }
        if (fs.existsSync(path.join(folder, 'memory.json')) && !fs.existsSync(path.join(from, 'memory.json'))) {
          skipped.push(`메모리 ${workspace} (이전 형식 memory.json 이 있어 건드리지 않음)`);
          continue;
        }
        rejectLinks(folder, true);
        for (const file of ['memory.json', 'memory.sqlite']) {
          if (!fs.existsSync(path.join(from, file))) continue;
          rejectLinks(path.join(folder, file));
          await files.replace(path.join(from, file), path.join(folder, file), path.join('workspace-memory', path.basename(from), file));
        }
        restored.push(`메모리 ${path.basename(workspace)}`);
      }
      for (const [file, data] of parsed) {
        const live = path.join(DATA_DIR, file);
        if (file === 'settings.json') {
          if (fs.existsSync(live)) await files.keep(live, file);
          await saveSettings((current) => {
            previousSettings = current;
            const next = { ...data };
            // A backup without secrets keeps the ones in use here
            for (const secret of ['apiKey', 'telegramBotToken', 'discordWebhookUrl']) if (!next[secret]) delete next[secret];
            return next;
          });
        } else if (file === 'sessions.json') {
          if (fs.existsSync(live)) await files.keep(live, file);
          await mutateSessions((list) => {
            previousSessions = [...list];
            const revs = new Map(list.map((s) => [s?.id, s?.rev || 0]));
            // Newer than any copy an open page still holds, so that page's next save is merged and not trusted
            list.splice(0, list.length, ...data.map((s) => ({ ...s, rev: Math.max(s?.rev || 0, revs.get(s?.id) || 0) + 1 })));
          });
        } else {
          await files.replace(path.join(extractDir, file), live, file);
        }
        restored.push(file);
      }
    } catch (err) {
      await files.undo();
      if (previousSettings) await saveSettings(previousSettings).catch((e) => console.error('[backup]', e.message));
      if (previousSessions) await mutateSessions((list) => { list.splice(0, list.length, ...previousSessions); }).catch((e) => console.error('[backup]', e.message));
      throw new Error(`복원하지 못해 이전 상태로 되돌렸습니다: ${err.message}`, { cause: err });
    }
    await pruneSafety();
    return { restored, skipped };
  } finally {
    await fsp.rm(tmpBase, { recursive: true, force: true }).catch(() => {});
  }
}
