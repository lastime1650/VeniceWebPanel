// =========================================================================
// Scripting runtimes actually installed on this PC (Python, pip, Node.js, Git)
// -------------------------------------------------------------------------
// Detected from the server process itself (same PATH the agent's PowerShell uses) and given to the
// agent as verified facts, so it uses the Python that is there instead of installing a runtime or
// falling back to odd script hosts. On Windows `python3` is often the Microsoft Store alias
// (WindowsApps), which prints "Python was not found" — that message must not be read as "not installed".
// =========================================================================
import { execFile } from 'node:child_process';

const RECHECK_MS = 10 * 60 * 1000;
let cache = null; // { at, promise }

function run(cmd, args, timeout = 6000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || '').trim(), err: String(stderr || '').trim() });
    });
  });
}

const isStoreAlias = (p) => /\\Microsoft\\WindowsApps\\/i.test(String(p || ''));

async function whereAll(name) {
  if (process.platform !== 'win32') {
    const r = await run('which', ['-a', name]);
    return r.ok ? r.out.split(/\r?\n/).filter(Boolean) : [];
  }
  const r = await run('where.exe', [name]);
  return r.ok ? r.out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
}

const PY_PROBE = 'import sys;print(sys.executable);print("%d.%d.%d" % sys.version_info[:3])';

async function probePython(cmd, preArgs = []) {
  const r = await run(cmd, [...preArgs, '-c', PY_PROBE]);
  if (!r.ok) return null;
  const [exe, version] = r.out.split(/\r?\n/).map((s) => s.trim());
  if (!exe || !/^3\.\d+/.test(version || '') || isStoreAlias(exe)) return null;
  return { exe, version };
}

async function detect() {
  const out = { python: null, pythonCommands: [], python3IsStoreAlias: false, pip: null, node: null, git: null, checkedAt: new Date().toISOString() };

  // Which commands start a real Python 3 (not the Store alias)?
  const [pyLauncher, python, python3Paths, pythonPaths] = await Promise.all([
    process.platform === 'win32' ? probePython('py', ['-3']) : Promise.resolve(null),
    probePython('python'),
    whereAll('python3'),
    whereAll('python'),
  ]);
  const python3 = python3Paths.length && !isStoreAlias(python3Paths[0]) ? await probePython('python3') : null;
  out.python3IsStoreAlias = python3Paths.length > 0 && isStoreAlias(python3Paths[0]);
  const pythonIsStoreAlias = pythonPaths.length > 0 && isStoreAlias(pythonPaths[0]);
  if (python && !pythonIsStoreAlias) out.pythonCommands.push('python');
  if (pyLauncher) out.pythonCommands.push('py -3');
  if (python3) out.pythonCommands.push('python3');
  out.python = python || pyLauncher || python3 || null;

  if (out.python) {
    const pip = await run(out.python.exe, ['-m', 'pip', '--version']);
    const m = /^pip\s+(\S+)/.exec(pip.out);
    if (pip.ok && m) out.pip = { version: m[1], command: 'python -m pip' };
  }
  const node = await run(process.execPath, ['--version']);
  if (node.ok) out.node = { version: node.out.replace(/^v/, ''), exe: process.execPath };
  const git = await run('git', ['--version']);
  if (git.ok) out.git = { version: (/(\d+\.\d+\.\d+)/.exec(git.out) || [])[1] || git.out };
  return out;
}

/** Cached detection (re-checked every 10 minutes). Never rejects. */
export function getScriptingRuntimes() {
  if (!cache || Date.now() - cache.at > RECHECK_MS) {
    cache = { at: Date.now(), promise: detect().catch(() => null) };
  }
  return cache.promise;
}

/** Lines for the agent system prompt: verified runtimes + how to use them on this PC. */
export async function scriptingRuntimesPromptLines() {
  const rt = await Promise.race([getScriptingRuntimes(), new Promise((r) => setTimeout(() => r(null), 8000))]);
  if (!rt) return [];
  const lines = ['Scripting runtimes VERIFIED on this PC (already installed — never download/install another interpreter or runtime):'];
  if (rt.python) {
    const cmds = rt.pythonCommands.length ? rt.pythonCommands.map((c) => `\`${c}\``).join(' or ') : `\`& "${rt.python.exe}"\``;
    lines.push(`  - Python ${rt.python.version}: run with ${cmds} (${rt.python.exe})${rt.pip ? `; packages via \`${rt.pip.command}\` (pip ${rt.pip.version})` : ''}.`);
    if (rt.python3IsStoreAlias) {
      lines.push('  - NEVER call `python3` here: it is the Microsoft Store alias and prints "Python was not found" even though Python IS installed. Use the command above.');
    }
    lines.push(
      '  - Python-first: for parsing, data/file processing, HTTP calls, bulk or repeated steps and any multi-step automation, write a Python script file and run it — instead of long PowerShell one-liners, .bat/.vbs/.js(WSH) hosts, or installing new tools.'
    );
  } else {
    lines.push('  - Python 3 was NOT detected: use PowerShell; ask the user before installing anything.');
  }
  if (rt.node) lines.push(`  - Node.js ${rt.node.version}: \`node\` (use when the project is JavaScript/TypeScript).`);
  if (rt.git) lines.push(`  - Git ${rt.git.version}: \`git\`.`);
  return lines;
}
