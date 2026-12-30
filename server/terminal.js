import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const MAX_BUFFER_CHARS = 200_000;

class StreamingTerminalManager {
  constructor() {
    this.sessions = new Map();
  }

  listSessions() {
    return [...this.sessions.values()].map((s) => ({
      id: s.id,
      name: s.name,
      cwd: s.cwd,
      pid: s.pid,
      alive: s.alive,
      createdAt: s.createdAt,
    }));
  }

  getSession(id) {
    return this.sessions.get(id) || null;
  }

  createSession({ cwd, name } = {}) {
    const workDir = path.resolve(cwd || process.cwd());
    if (!fs.existsSync(workDir)) throw new Error(`작업 폴더를 찾을 수 없습니다: ${workDir}`);
    const id = `term_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const label = String(name || path.basename(workDir) || 'PowerShell').trim();

    const child = spawn(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-NoExit', '-Command', '-'],
      {
        cwd: workDir,
        windowsHide: true,
        env: { ...process.env, TERM: 'xterm-256color', FORCE_COLOR: '1' },
      }
    );

    const session = {
      id,
      name: label,
      cwd: workDir,
      pid: child.pid || null,
      alive: true,
      createdAt: new Date().toISOString(),
      buffer: '',
      child,
      subscribers: new Set(),
    };

    const emit = (event, payload) => {
      for (const fn of session.subscribers) {
        try {
          fn(event, payload);
        } catch {}
      }
    };

    const append = (stream, chunk) => {
      const text = chunk.toString('utf8');
      if (!text) return;
      session.buffer += text;
      if (session.buffer.length > MAX_BUFFER_CHARS) {
        session.buffer = session.buffer.slice(-MAX_BUFFER_CHARS);
      }
      emit('data', { stream, text });
    };

    child.stdout.setEncoding('utf8').on('data', (d) => append('stdout', d));
    child.stderr.setEncoding('utf8').on('data', (d) => append('stderr', d));
    child.on('error', (err) => {
      append('stderr', Buffer.from(`\r\n[Terminal error: ${err.message}]\r\n`));
    });
    child.on('close', (code) => {
      session.alive = false;
      emit('exit', { code: code ?? 0 });
    });

    // Input that arrives while PowerShell is exiting must not end the server
    child.stdin.on('error', () => {});

    // Initialize UTF-8 & clean prompt banner
    try {
      child.stdin.write(
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; [Console]::InputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8; Write-Host "PS $PWD>" -ForegroundColor Cyan\r\n'
      );
    } catch {}

    this.sessions.set(id, session);
    // Keep at most 8 active terminal sessions
    if (this.sessions.size > 8) {
      // One that has ended goes first, before a terminal somebody may still be using
      const others = [...this.sessions.values()].filter((s) => s.id !== id);
      const out = others.find((s) => !s.alive) || others[0];
      if (out) this.closeSession(out.id);
    }

    return {
      id: session.id,
      name: session.name,
      cwd: session.cwd,
      pid: session.pid,
      alive: session.alive,
      createdAt: session.createdAt,
    };
  }

  subscribe(id, listener) {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`Terminal session not found: ${id}`);
    session.subscribers.add(listener);
    if (session.buffer) {
      listener('snapshot', { text: session.buffer, alive: session.alive, cwd: session.cwd });
    } else {
      listener('snapshot', { text: '', alive: session.alive, cwd: session.cwd });
    }
    return () => session.subscribers.delete(listener);
  }

  writeInput(id, data, appendNewline = false) {
    const session = this.sessions.get(id);
    if (!session || !session.alive || !session.child?.stdin?.writable) {
      throw new Error('Terminal session is not running.');
    }
    const raw = String(data ?? '');
    // Windows PowerShell reads its piped input in the system code page, so Korean in a command (a folder name,
    // a commit message) arrived broken. Such a command goes as plain ASCII and is decoded by PowerShell itself.
    const line = appendNewline && /[^\x00-\x7f]/.test(raw)
      ? `Invoke-Expression ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(raw, 'utf8').toString('base64')}')))`
      : raw;
    const payload = appendNewline ? `${line}\r\n` : raw;
    // Echo command clearly for piped stdin shell so user sees input inline
    if (appendNewline && raw.trim()) {
      const echo = `\x1b[36mPS>\x1b[0m ${raw}\r\n`;
      session.buffer += echo;
      for (const fn of session.subscribers) {
        try {
          fn('data', { stream: 'stdin', text: echo });
        } catch {}
      }
    }
    session.child.stdin.write(payload);
    return { ok: true };
  }

  interruptSession(id) {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`Terminal session not found: ${id}`);
    // Kill child processes spawned by this PowerShell shell (Ctrl+C equivalent on piped Windows shell)
    if (session.pid) {
      const psKillChildren = `Get-CimInstance Win32_Process -Filter "ParentProcessId=${session.pid}" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
      spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psKillChildren],
        { windowsHide: true }
      );
    }
    const notice = `\r\n\x1b[33m^C (Interrupted foreground command)\x1b[0m\r\n`;
    session.buffer += notice;
    for (const fn of session.subscribers) {
      try {
        fn('data', { stream: 'stderr', text: notice });
      } catch {}
    }
    return { ok: true };
  }

  clearBuffer(id) {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`Terminal session not found: ${id}`);
    session.buffer = '';
    for (const fn of session.subscribers) {
      try {
        fn('clear', {});
      } catch {}
    }
    return { ok: true };
  }

  closeSession(id) {
    const session = this.sessions.get(id);
    if (!session) return { closed: false };
    session.alive = false;
    if (session.pid) {
      try {
        spawn('taskkill.exe', ['/PID', String(session.pid), '/T', '/F'], { windowsHide: true });
      } catch {
        try {
          session.child?.kill('SIGKILL');
        } catch {}
      }
    }
    session.subscribers.clear();
    this.sessions.delete(id);
    return { closed: true };
  }

  closeAll() {
    for (const id of [...this.sessions.keys()]) {
      this.closeSession(id);
    }
  }
}

export const terminalManager = new StreamingTerminalManager();
