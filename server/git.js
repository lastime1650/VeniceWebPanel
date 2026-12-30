import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createTwoFilesPatch } from 'diff';
import { venicePostJson } from './venice.js';
import { loadSettings } from './config.js';
import { parseGitStatusZ } from './workspace.js';

function runGit(workspaceRoot, args, timeoutMs = 20_000) {
  return new Promise((resolve) => {
    const cwd = path.resolve(workspaceRoot);
    // Korean file names as they are, not as "\355\225..."
    const child = spawn('git', ['-c', 'core.quotepath=off', ...args], {
      cwd,
      windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C.UTF-8' },
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
      resolve({ code: -1, stdout, stderr: `${stderr}\nGit command timed out.` });
    }, timeoutMs);

    child.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout: '', stderr: err.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 0, stdout, stderr });
    });
  });
}

/** git names files from the top of the repository, also when the workspace is a folder inside it */
async function repoTop(root) {
  const res = await runGit(root, ['rev-parse', '--show-toplevel']);
  return res.code === 0 && res.stdout.trim() ? path.resolve(res.stdout.trim()) : root;
}
/** A command on exact file names (no patterns: "[a].txt" is a file) */
const runOnFiles = async (root, args, files) => runGit(await repoTop(root), ['--literal-pathspecs', ...args, '--', ...files]);
/** Both names of a renamed file: only together they undo or commit the rename */
async function withOldNames(root, files) {
  const res = await runGit(root, ['status', '--porcelain=v1', '-b', '-uall', '-z']);
  const from = new Map(parseGitStatusZ(res.stdout).entries.filter((e) => e.from && e.x === 'R').map((e) => [e.path, e.from]));
  return [...new Set(files.flatMap((f) => (from.has(f) ? [f, from.get(f)] : [f])))];
}

export async function getDetailedGitStatus(workspaceRoot) {
  const root = path.resolve(workspaceRoot);
  if (!fs.existsSync(root)) {
    return { isRepo: false, workspace: root, branch: null, ahead: 0, behind: 0, staged: [], unstaged: [], untracked: [], branches: [], recentCommits: [] };
  }

  const stRes = await runGit(root, ['status', '--porcelain=v1', '-b', '-uall', '-z']);
  if (stRes.code !== 0) {
    return { isRepo: false, workspace: root, branch: null, ahead: 0, behind: 0, staged: [], unstaged: [], untracked: [], branches: [], recentCommits: [] };
  }

  const { head: header, entries } = parseGitStatusZ(stRes.stdout);
  let branch = 'HEAD';
  let ahead = 0;
  let behind = 0;
  const staged = [];
  const unstaged = [];
  const untracked = [];

  if (header) {
    branch = header.split('...')[0].replace(/^No commits yet on /, '').trim();
    const aheadM = header.match(/ahead (\d+)/);
    const behindM = header.match(/behind (\d+)/);
    if (aheadM) ahead = Number(aheadM[1]);
    if (behindM) behind = Number(behindM[1]);
  }
  for (const { x, y, path: filePath, from } of entries) {
    if (x === '?' && y === '?') {
      untracked.push({ path: filePath, code: '??' });
    } else {
      if (x !== ' ' && x !== '?') staged.push({ path: filePath, code: x, ...(x === 'R' && from ? { from } : {}) });
      if (y !== ' ' && y !== '?') unstaged.push({ path: filePath, code: y });
    }
  }

  const [brRes, logRes, stashRes] = await Promise.all([
    runGit(root, ['branch', '--format=%(refname:short)|%(HEAD)']),
    runGit(root, ['log', '-n', '8', '--pretty=format:%h|%s|%cr|%an']),
    runGit(root, ['stash', 'list', '-n', '10']),
  ]);

  const branches = brRes.code === 0
    ? brRes.stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => {
          const [name, head] = l.split('|');
          return { name: name.trim(), current: head?.trim() === '*' };
        })
    : [];

  const recentCommits = logRes.code === 0
    ? logRes.stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => {
          const [hash, subject, relTime, author] = l.split('|');
          return { hash, subject, relTime, author };
        })
    : [];

  const stashes = stashRes.code === 0
    ? stashRes.stdout.split(/\r?\n/).filter(Boolean)
    : [];

  return {
    isRepo: true,
    workspace: root,
    branch,
    ahead,
    behind,
    staged,
    unstaged,
    untracked,
    branches,
    recentCommits,
    stashes,
  };
}

export async function getFileGitDiff(workspaceRoot, filePath = '', staged = false) {
  const root = path.resolve(workspaceRoot);
  if (filePath) {
    const res = await runOnFiles(root, staged ? ['diff', '--cached', '-M'] : ['diff'], staged ? await withOldNames(root, [filePath]) : [filePath]);
    if (res.stdout.trim()) {
      return { workspace: root, path: filePath, staged, diff: res.stdout.slice(0, 60_000) };
    }
    // Check if untracked file -> synthesize added diff
    const top = await repoTop(root);
    const full = path.resolve(top, filePath);
    if (full.toLowerCase().startsWith(top.toLowerCase() + path.sep) && fs.existsSync(full)) {
      const st = await fsp.stat(full);
      if (st.isFile() && st.size <= 300_000) {
        const content = await fsp.readFile(full, 'utf8');
        const patch = createTwoFilesPatch(`a/${filePath}`, `b/${filePath}`, '', content, '', '', { context: 3 });
        return { workspace: root, path: filePath, staged: false, diff: patch.slice(0, 60_000) };
      }
    }
    return { workspace: root, path: filePath, staged, diff: '' };
  }

  const args = staged ? ['diff', '--cached'] : ['diff'];
  const res = await runGit(root, args);
  return { workspace: root, path: '', staged, diff: res.stdout.slice(0, 80_000) };
}

export async function stageGitFiles(workspaceRoot, files = []) {
  const root = path.resolve(workspaceRoot);
  const res = Array.isArray(files) && files.length > 0 ? await runOnFiles(root, ['add'], files) : await runGit(root, ['add', '-A']);
  if (res.code !== 0) throw new Error(res.stderr.trim() || 'git add failed');
  return getDetailedGitStatus(root);
}

export async function unstageGitFiles(workspaceRoot, files = []) {
  const root = path.resolve(workspaceRoot);
  const names = Array.isArray(files) && files.length > 0 ? await withOldNames(root, files) : [];
  const res = names.length ? await runOnFiles(root, ['reset', 'HEAD'], names) : await runGit(root, ['reset', 'HEAD']);
  if (res.code !== 0 && !res.stderr.includes('Unstaged changes')) {
    // Handle initial repo with no HEAD commit yet
    const fallback = names.length
      ? await runOnFiles(root, ['rm', '--cached'], names)
      : await runGit(root, ['rm', '-r', '--cached', '.']);
    if (fallback.code !== 0) throw new Error(res.stderr.trim() || 'git reset failed');
  }
  return getDetailedGitStatus(root);
}

export async function discardGitFile(workspaceRoot, filePath) {
  const root = path.resolve(workspaceRoot);
  if (!filePath) throw new Error('File path is required.');
  const res = await runOnFiles(root, ['checkout'], [filePath]);
  if (res.code !== 0) throw new Error(res.stderr.trim() || 'git checkout failed');
  return getDetailedGitStatus(root);
}

export async function commitGitChanges(workspaceRoot, message) {
  const root = path.resolve(workspaceRoot);
  const msg = String(message || '').trim();
  if (!msg) throw new Error('Commit message is required.');
  const res = await runGit(root, ['commit', '-m', msg]);
  if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim() || 'git commit failed');
  return {
    output: (res.stdout || res.stderr).trim(),
    status: await getDetailedGitStatus(root),
  };
}

export async function pushGitChanges(workspaceRoot) {
  const root = path.resolve(workspaceRoot);
  const res = await runGit(root, ['push'], 45_000);
  if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim() || 'git push failed');
  return {
    output: (res.stdout || res.stderr).trim() || 'Pushed successfully.',
    status: await getDetailedGitStatus(root),
  };
}

export async function pullGitChanges(workspaceRoot) {
  const root = path.resolve(workspaceRoot);
  const res = await runGit(root, ['pull', '--ff-only'], 45_000);
  if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim() || 'git pull failed');
  return {
    output: (res.stdout || res.stderr).trim() || 'Already up to date.',
    status: await getDetailedGitStatus(root),
  };
}

export async function checkoutGitBranch(workspaceRoot, branch, createNew = false) {
  const root = path.resolve(workspaceRoot);
  const name = String(branch || '').trim();
  if (!name) throw new Error('Branch name is required.');
  const args = createNew ? ['checkout', '-b', name] : ['checkout', name];
  const res = await runGit(root, args);
  if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim() || 'git checkout failed');
  return {
    output: (res.stdout || res.stderr).trim(),
    status: await getDetailedGitStatus(root),
  };
}

export async function stashGitChanges(workspaceRoot, action = 'push', message = '') {
  const root = path.resolve(workspaceRoot);
  let args = ['stash', 'push', '-u'];
  if (action === 'push' && message.trim()) args = ['stash', 'push', '-u', '-m', message.trim()];
  else if (action === 'pop') args = ['stash', 'pop'];
  const res = await runGit(root, args);
  if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim() || `git stash ${action} failed`);
  return {
    output: (res.stdout || res.stderr).trim(),
    status: await getDetailedGitStatus(root),
  };
}

export async function generateAiCommitMessage(workspaceRoot, model) {
  const root = path.resolve(workspaceRoot);
  const st = await getDetailedGitStatus(root);
  if (!st.isRepo) throw new Error('Not a Git repository.');

  let diffRes = await runGit(root, ['diff', '--cached', '--stat']);
  let fullDiff = await runGit(root, ['diff', '--cached']);
  if (!fullDiff.stdout.trim()) {
    diffRes = await runGit(root, ['diff', '--stat']);
    fullDiff = await runGit(root, ['diff']);
  }
  const untrackedNote = st.untracked.length > 0 ? `\nUntracked files:\n${st.untracked.map((u) => `- ${u.path}`).join('\n')}` : '';
  const context = `${diffRes.stdout}\n\n${fullDiff.stdout.slice(0, 14_000)}${untrackedNote}`.trim();
  if (!context) throw new Error('커밋 메시지를 생성할 변경사항이 없습니다.');

  const settings = loadSettings();
  const targetModel = model || settings.defaultChatModel || settings.defaultAgentModel;
  const resp = await venicePostJson('/chat/completions', {
    model: targetModel,
    temperature: 0.25,
    max_tokens: 180,
    messages: [
      {
        role: 'system',
        content:
          'Generate ONE concise Conventional Commit message (e.g. "feat(ui): add git workflow panel") based strictly on the provided git diff. Output ONLY the commit message text without quotes, markdown fences, or explanations.',
      },
      { role: 'user', content: context },
    ],
    venice_parameters: { include_venice_system_prompt: false },
  });

  const msg = String(resp?.choices?.[0]?.message?.content || '')
    .replace(/^```[^\n]*\n?|\n?```$/g, '')
    .trim();
  return { message: msg || 'chore: update workspace files' };
}
