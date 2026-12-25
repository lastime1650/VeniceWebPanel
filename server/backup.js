import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { backup as sqliteBackup } from 'node:sqlite';
import { connect, digest, rejectLinks } from './memoryIndex.js';
import { DATA_DIR } from './config.js';

const BACKUP_FILES = [
  'memory.json',
  'sessions.json',
  'mcp-servers.json',
  'schedules.json',
  'schedule-runs.json',
  'hooks.json',
  'usage-log.json',
  'settings.json',
];

const BACKUP_DIRS = ['skills', 'checkpoints', 'conversation-memory'];

function runPs(script, timeoutMs = 30_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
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
    child.stdout.on('data', (d) => (stdout += d.toString('utf8')));
    child.stderr.on('data', (d) => (stderr += d.toString('utf8')));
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

    const buffer = await fsp.readFile(zipPath);
    return {
      filename: `venice-studio-backup-${stamp}.zip`,
      buffer,
      bytes: buffer.length,
      included,
    };
  } finally {
    await fsp.rm(tmpBase, { recursive: true, force: true }).catch(() => {});
  }
}

export async function restoreBackupZip(zipBuffer) {
  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length < 22) {
    throw new Error('유효한 ZIP 백업 파일이 아닙니다.');
  }
  const tmpBase = await fsp.mkdtemp(path.join(os.tmpdir(), 'venice-restore-'));
  const zipPath = path.join(tmpBase, 'upload.zip');
  const extractDir = path.join(tmpBase, 'extracted');
  await fsp.writeFile(zipPath, zipBuffer);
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

    await verifyArchiveHeads(extractDir);
    for (const file of BACKUP_FILES) {
      const src = path.join(extractDir, file);
      if (!fs.existsSync(src)) continue;
      // Validate JSON before overwriting live file
      const parsed = JSON.parse(await fsp.readFile(src, 'utf8'));
      if (file === 'settings.json') {
        // Preserve existing local secrets if backup stripped them
        const livePath = path.join(DATA_DIR, 'settings.json');
        let live = {};
        if (fs.existsSync(livePath)) {
          try {
            live = JSON.parse(await fsp.readFile(livePath, 'utf8'));
          } catch {}
        }
        const merged = {
          ...live,
          ...parsed,
          apiKey: parsed.apiKey || live.apiKey || '',
          telegramBotToken: parsed.telegramBotToken || live.telegramBotToken || '',
          discordWebhookUrl: parsed.discordWebhookUrl || live.discordWebhookUrl || '',
        };
        await fsp.writeFile(livePath, JSON.stringify(merged, null, 2), 'utf8');
      } else {
        await fsp.copyFile(src, path.join(DATA_DIR, file));
      }
      restored.push(file);
    }

    for (const dir of BACKUP_DIRS) {
      const srcDir = path.join(extractDir, dir);
      if (fs.existsSync(srcDir)) {
        await copyDirRecursive(srcDir, path.join(DATA_DIR, dir));
        restored.push(`${dir}/`);
      }
    }

    if (restored.length === 0) {
      skipped.push('No recognized Venice Studio backup files found in ZIP.');
    }

    return { restored, skipped };
  } finally {
    await fsp.rm(tmpBase, { recursive: true, force: true }).catch(() => {});
  }
}
