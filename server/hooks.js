import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { DATA_DIR, loadSettings, writeJsonAtomic } from './config.js';

const HOOKS_PATH = path.join(DATA_DIR, 'hooks.json');

export function loadHooks() {
  try {
    if (fs.existsSync(HOOKS_PATH)) {
      const data = JSON.parse(fs.readFileSync(HOOKS_PATH, 'utf8'));
      return Array.isArray(data) ? data : [];
    }
  } catch {}
  return [];
}

export async function saveHook(payload) {
  const name = String(payload.name || '').trim();
  const command = String(payload.command || '').trim();
  if (!name || !command) throw new Error('Hook name and PowerShell command are required.');

  const list = loadHooks();
  const id = payload.id || `hook_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
  const entry = {
    id,
    name,
    event: ['post_edit', 'post_turn', 'pre_commit'].includes(payload.event) ? payload.event : 'post_edit',
    filePattern: String(payload.filePattern || '*').trim() || '*',
    workspace: String(payload.workspace || '').trim(), // empty = applies to all workspaces
    command,
    enabled: payload.enabled !== false,
    timeoutMs: Math.max(3000, Math.min(120_000, Number(payload.timeoutMs) || 30_000)),
    createdAt: payload.createdAt || new Date().toISOString(),
  };

  const idx = list.findIndex((h) => h.id === id);
  if (idx >= 0) list[idx] = { ...list[idx], ...entry };
  else list.unshift(entry);

  await writeJsonAtomic(HOOKS_PATH, list);
  return list;
}

export async function toggleHook(id) {
  const list = loadHooks();
  const target = list.find((h) => h.id === id);
  if (!target) throw new Error(`Hook not found: ${id}`);
  target.enabled = !target.enabled;
  await writeJsonAtomic(HOOKS_PATH, list);
  return list;
}

export async function deleteHook(id) {
  const list = loadHooks().filter((h) => h.id !== id);
  await writeJsonAtomic(HOOKS_PATH, list);
  return list;
}

function globMatches(patternList, filePath) {
  const cleanFile = String(filePath || '').replace(/\\/g, '/').toLowerCase();
  const baseName = path.basename(cleanFile);
  const raw = String(patternList || '*').trim();
  if (!raw || raw === '*') return true;
  const parts = raw.split(',').map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const escaped = part
      .toLowerCase()
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    const re = new RegExp(`^${escaped}$`, 'i');
    if (re.test(baseName) || re.test(cleanFile)) return true;
  }
  return false;
}

function runHookCommand(command, cwd, envVars, timeoutMs = 30_000, signal) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    if (signal?.aborted) {
      resolve({ exitCode: -1, stdout: '', stderr: 'aborted', timedOut: false, aborted: true, durationMs: 0 });
      return;
    }
    const fullCmd = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8; ${command}`;
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', fullCmd],
      {
        cwd: path.resolve(cwd),
        windowsHide: true,
        env: { ...process.env, ...envVars },
      }
    );
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let aborted = false;
    const killTree = () => {
      try {
        spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
      } catch {}
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree();
    }, timeoutMs);
    const onAbort = () => {
      aborted = true;
      killTree();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const settle = (result) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };

    child.stdout.on('data', (d) => (stdout += d.toString('utf8')));
    child.stderr.on('data', (d) => (stderr += d.toString('utf8')));
    child.on('error', (err) => {
      settle({ exitCode: -1, stdout, stderr: err.message, timedOut, aborted, durationMs: Date.now() - t0 });
    });
    child.on('close', (code) => {
      settle({
        exitCode: timedOut || aborted ? -1 : code ?? 0,
        stdout: stdout.trim().slice(0, 6000),
        stderr: stderr.trim().slice(0, 4000),
        timedOut,
        aborted,
        durationMs: Date.now() - t0,
      });
    });
  });
}

function hooksFor(event, wsResolved) {
  const wsKey = wsResolved.toLowerCase();
  return loadHooks().filter((h) => {
    if (!h.enabled || h.event !== event) return false;
    if (h.workspace && path.resolve(h.workspace).toLowerCase() !== wsKey) return false;
    return true;
  });
}

const TURN_HOOK_OUTPUT_LIMIT = 8000;

/**
 * Run the enabled post_turn hooks of this workspace once an agent turn has ended, with the same
 * PowerShell runner and per-hook timeouts as post_edit. A hook with a file pattern other than "*" runs
 * only when one of `changedFiles` matches it. Aborting `signal` kills the running hook and skips the rest.
 * @returns {Promise<{ran: number, passed: boolean, output: string}>}
 */
export async function runTurnHooks({ workspaceRoot, sessionId = '', changedFiles = [], signal } = {}) {
  if (loadSettings().hooksEnabled === false) return { ran: 0, passed: true, output: '' };
  const wsResolved = workspaceRoot ? path.resolve(workspaceRoot) : '';
  const files = (Array.isArray(changedFiles) ? changedFiles : [])
    .filter((f) => typeof f === 'string' && f.trim())
    .map((f) => f.trim());
  const matched = hooksFor('post_turn', wsResolved).filter((h) => {
    const pattern = String(h.filePattern || '*').trim();
    if (!pattern || pattern === '*') return true;
    return files.some((f) => globMatches(pattern, f));
  });
  if (matched.length === 0) return { ran: 0, passed: true, output: '' };

  const parts = [];
  let ran = 0;
  let passed = true;
  for (const hook of matched) {
    if (signal?.aborted) {
      passed = false;
      parts.push(`[${hook.name}] skipped: turn stopped`);
      break;
    }
    const res = await runHookCommand(
      hook.command,
      wsResolved || process.cwd(),
      {
        VENICE_HOOK_EVENT: 'post_turn',
        VENICE_HOOK_WORKSPACE: wsResolved,
        VENICE_HOOK_SESSION: String(sessionId || ''),
        VENICE_HOOK_FILE: files[0] || '',
        // Newline-separated list of the files the turn changed (bounded)
        VENICE_HOOK_FILES: files.join('\n').slice(0, 30_000),
      },
      hook.timeoutMs || 30_000,
      signal
    );
    ran++;
    const ok = res.exitCode === 0 && !res.timedOut && !res.aborted;
    if (!ok) passed = false;
    const state = res.aborted ? 'stopped' : res.timedOut ? `timeout after ${hook.timeoutMs || 30_000}ms` : `exit ${res.exitCode}`;
    parts.push([`[${hook.name}] ${state} (${res.durationMs}ms)`, res.stdout, res.stderr && `stderr: ${res.stderr}`].filter(Boolean).join('\n'));
  }
  let output = parts.join('\n\n');
  if (output.length > TURN_HOOK_OUTPUT_LIMIT) output = `${output.slice(0, TURN_HOOK_OUTPUT_LIMIT)}\n…(hook output truncated)`;
  return { ran, passed, output };
}

export async function runHooksForEvent(event, { workspace, filePath = '' } = {}) {
  const settings = loadSettings();
  if (settings.hooksEnabled === false) {
    return { ran: 0, passed: true, results: [] };
  }

  const wsResolved = workspace ? path.resolve(workspace) : '';
  const wsKey = wsResolved.toLowerCase();
  const matched = loadHooks().filter((h) => {
    if (!h.enabled || h.event !== event) return false;
    if (h.workspace && path.resolve(h.workspace).toLowerCase() !== wsKey) return false;
    if (filePath && !globMatches(h.filePattern, filePath)) return false;
    return true;
  });

  if (matched.length === 0) {
    return { ran: 0, passed: true, results: [] };
  }

  const results = [];
  for (const hook of matched) {
    const res = await runHookCommand(
      hook.command,
      wsResolved || process.cwd(),
      {
        VENICE_HOOK_EVENT: event,
        VENICE_HOOK_WORKSPACE: wsResolved,
        VENICE_HOOK_FILE: filePath,
      },
      hook.timeoutMs || 30_000
    );
    results.push({
      hookId: hook.id,
      name: hook.name,
      command: hook.command,
      ...res,
    });
  }

  return {
    ran: results.length,
    passed: results.every((r) => r.exitCode === 0),
    results,
  };
}
