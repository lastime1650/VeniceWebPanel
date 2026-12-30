import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { spawn } from 'node:child_process';

class BackgroundProcessManager {
  constructor() {
    this.processes = new Map(); // id -> record
    this.subscribers = new Set(); // (event, data) => void
  }

  _emit(event, data) {
    for (const fn of this.subscribers) {
      try {
        fn(event, data);
      } catch {}
    }
  }

  subscribe(listener) {
    this.subscribers.add(listener);
    try {
      listener('list', { processes: this.list() });
    } catch {}
    return () => {
      this.subscribers.delete(listener);
    };
  }

  _serialize(rec, includeLogs = false) {
    return {
      id: rec.id,
      name: rec.name,
      command: rec.command,
      cwd: rec.cwd,
      workspaceName: path.basename(rec.cwd) || rec.cwd,
      pid: rec.pid,
      status: rec.status, // 'running' | 'stopped' | 'exited' | 'error'
      exitCode: rec.exitCode,
      startedAt: rec.startedAt,
      endedAt: rec.endedAt,
      logCount: rec.logs.length,
      errorCount: rec.errorCount,
      // The agent session that started it (bg_start), and who stopped it: 'user' | 'agent' | 'api'
      ownerSessionId: rec.owner?.sessionId || null,
      stoppedBy: rec.stoppedBy || null,
      ...(includeLogs ? { logs: rec.logs.slice(-200) } : {}),
    };
  }

  list() {
    return [...this.processes.values()]
      .sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''))
      .map((r) => this._serialize(r, false));
  }

  getLogs(id, tailLines = 120) {
    const rec = this.processes.get(id);
    if (!rec) throw new Error(`Background process not found: ${id}`);
    const n = Math.min(400, Math.max(10, Number(tailLines) || 120));
    return {
      ...this._serialize(rec, false),
      logs: rec.logs.slice(-n),
    };
  }

  start({ name, command, cwd, owner }) {
    const cmd = String(command || '').trim();
    if (!cmd) throw new Error('Command is required to start a background process.');
    const workDir = path.resolve(cwd || process.cwd());
    if (!fs.existsSync(workDir)) throw new Error(`작업 폴더를 찾을 수 없습니다: ${workDir}`);
    const id = `bg_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const label = String(name || cmd.slice(0, 32)).trim();

    const fullCmd = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8; ${cmd}`;
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', fullCmd],
      { cwd: workDir, windowsHide: true }
    );

    const rec = {
      id,
      name: label,
      command: cmd,
      cwd: workDir,
      pid: child.pid || null,
      status: 'running',
      exitCode: null,
      startedAt: new Date().toISOString(),
      endedAt: null,
      logs: [],
      errorCount: 0,
      owner: owner?.sessionId ? { sessionId: String(owner.sessionId), runId: owner.runId || null } : null,
      stoppedBy: null,
      // A user stop the owning agent has not been told about yet (see takeUserStops)
      userStopPending: false,
      child,
    };

    const pushLines = (stream, chunk) => {
      const text = chunk.toString('utf8');
      const lines = text.split(/\r?\n/);
      for (const line of lines) {
        if (!line) continue;
        const entry = {
          time: new Date().toISOString(),
          stream,
          text: line.slice(0, 2000),
        };
        rec.logs.push(entry);
        if (rec.logs.length > 500) rec.logs.shift();
        if (stream === 'stderr' || /\b(error|exception|failed|fatal)\b/i.test(line)) {
          rec.errorCount++;
        }
        this._emit('log', { id, entry });
      }
    };

    child.stdout.setEncoding('utf8').on('data', (d) => pushLines('stdout', d));
    child.stderr.setEncoding('utf8').on('data', (d) => pushLines('stderr', d));
    rec.closed = new Promise((resolve) => { child.once('close', resolve); child.once('error', resolve); });

    child.on('error', (err) => {
      rec.status = 'error';
      rec.endedAt = new Date().toISOString();
      pushLines('stderr', Buffer.from(`Spawn error: ${err.message}`));
      this._emit('list', { processes: this.list() });
    });

    child.on('close', (code) => {
      if (rec.status === 'running') {
        rec.status = code === 0 ? 'exited' : 'error';
      }
      rec.exitCode = code ?? 0;
      rec.endedAt = new Date().toISOString();
      rec.child = null;
      this._emit('list', { processes: this.list() });
    });

    this.processes.set(id, rec);
    // Cap historical stopped records to 20
    if (this.processes.size > 20) {
      for (const [k, v] of this.processes.entries()) {
        if (v.status !== 'running' && k !== id) {
          this.processes.delete(k);
          if (this.processes.size <= 20) break;
        }
      }
    }
    this._emit('list', { processes: this.list() });
    return this._serialize(rec, false);
  }

  stop(id, { by = 'api' } = {}) {
    const rec = this.processes.get(id);
    if (!rec) throw new Error(`Background process not found: ${id}`);
    if (rec.status !== 'running') return this._serialize(rec, false); // ended by itself: keep how and when
    rec.stoppedBy = by;
    if (by === 'user' && rec.owner) rec.userStopPending = true;
    rec.status = 'stopped';
    rec.endedAt = new Date().toISOString();
    if (rec.child && rec.pid) {
      try {
        // On Windows, taskkill /T kills the entire PowerShell child process tree cleanly
        spawn('taskkill.exe', ['/PID', String(rec.pid), '/T', '/F'], { windowsHide: true });
      } catch {
        try {
          rec.child.kill('SIGTERM');
        } catch {}
      }
      rec.child = null;
    }
    this._emit('list', { processes: this.list() });
    return this._serialize(rec, false);
  }

  async restart(id) {
    const rec = this.processes.get(id);
    if (!rec) throw new Error(`Background process not found: ${id}`);
    const { name, command, cwd, owner } = rec;
    if (rec.status === 'running') {
      this.stop(id);
      // The old one must let go of its port before the new one asks for it
      let timer;
      await Promise.race([rec.closed, new Promise((resolve) => { timer = setTimeout(resolve, 8000); })]);
      clearTimeout(timer);
    }
    this.processes.delete(id);
    return this.start({ name, command, cwd, owner });
  }

  remove(id) {
    const rec = this.processes.get(id);
    if (!rec) return { removed: false };
    if (rec.status === 'running') this.stop(id);
    this.processes.delete(id);
    this._emit('list', { processes: this.list() });
    return { removed: true };
  }

  /** Tasks of this session the user stopped and the agent was not told about yet; marks them told. */
  takeUserStops(sessionId) {
    const out = [];
    if (!sessionId) return out;
    for (const rec of this.processes.values()) {
      if (rec.userStopPending && rec.owner?.sessionId === sessionId) {
        rec.userStopPending = false;
        out.push(this._serialize(rec, false));
      }
    }
    return out;
  }

  /** The owning agent was told about the user's stop (delivered into its running turn). */
  markUserStopReported(id) {
    const rec = this.processes.get(id);
    if (rec) rec.userStopPending = false;
  }

  stopAll() {
    for (const [id, rec] of this.processes.entries()) {
      if (rec.status === 'running') {
        try {
          this.stop(id);
        } catch {}
      }
    }
  }
}

export const processManager = new BackgroundProcessManager();

/** What the owning agent is told when the user stops one of its background tasks (also shown in the chat). */
export function backgroundStopNotice(p) {
  return `[작업 백그라운드] 사용자가 이 세션이 시작한 백그라운드 작업을 직접 중단했습니다: "${p.name}" (id: ${p.id}, 명령: ${String(p.command || '').slice(0, 300)}). ` +
    '이 작업은 더 이상 실행되지 않으며 새 출력도 없습니다. 결과를 기다리지 말고 계획을 조정하세요. ' +
    '다시 실행해야 한다면 사용자가 일부러 멈춘 것일 수 있으니 먼저 이유를 밝히고 확인하세요.';
}
