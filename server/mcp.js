import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { DATA_DIR, DURABLE, readJsonDurable, writeJsonAtomic } from './config.js';

const MCP_CONFIG_PATH = path.join(DATA_DIR, 'mcp-servers.json');

// Pictures of one MCP result that are passed on to the model
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const MAX_IMAGES = 4;
const MAX_IMAGE_BASE64 = 8_000_000;

function sanitizeSlug(name) {
  return String(name || 'mcp')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'mcp';
}

// Windows starts only .exe files directly: `npx`, `npm` and most CLI tools are .cmd shims, which spawn()
// cannot find by their bare name and which need cmd.exe. Everything else is started as it is written.
export function resolveMcpCommand(command, args, env = process.env, platform = process.platform) {
  const direct = { command, args, options: {} };
  if (platform !== 'win32') return direct;
  let file = command;
  if (!path.extname(command)) {
    const pathKey = Object.keys(env).filter((k) => k.toLowerCase() === 'path').pop();
    const dirs = /[\\/]/.test(command) ? [''] : String(env[pathKey] || '').split(';').filter(Boolean);
    const found = dirs
      .flatMap((dir) => ['.exe', '.cmd', '.bat'].map((ext) => (dir ? path.join(dir.replace(/^"|"$/g, ''), command) : command) + ext))
      .find((candidate) => fs.existsSync(candidate));
    if (!found) return direct;
    file = found;
  }
  if (!/\.(cmd|bat)$/i.test(file)) return { command: file, args, options: {} };
  // cmd.exe reads the line once, and the batch file reads its arguments (%*) a second time. Quotes protect an
  // argument there, unless it contains a quote itself: that one is escaped for both passes.
  const meta = /([()\][%!^"`<>&|;, *?])/g;
  const quote = (value) => {
    let s = `"${String(value).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`.replace(meta, '^$1');
    if (String(value).includes('"')) s = s.replace(meta, '^$1');
    return s;
  };
  const line = [path.normalize(file).replace(meta, '^$1'), ...args.map(quote)].join(' ');
  return {
    command: env.ComSpec || env.COMSPEC || process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', `"${line}"`],
    options: { windowsVerbatimArguments: true },
    viaCmd: true,
  };
}

export class StdioMcpClient {
  constructor(cfg) {
    this.cfg = cfg;
    this.child = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.connected = false;
    this.stderrTail = [];
    this.onExit = null; // the hub's listener: the server ended by itself
  }

  async connect() {
    if (this.connected && this.child) return;
    const args = Array.isArray(this.cfg.args) ? this.cfg.args : [];
    const env = { ...process.env, ...(this.cfg.env || {}) };
    const run = resolveMcpCommand(String(this.cfg.command || ''), args, env);
    const child = spawn(run.command, run.args, {
      cwd: this.cfg.cwd || process.cwd(),
      env,
      windowsHide: true,
      ...run.options,
    });
    this.child = child;
    this.viaCmd = Boolean(run.viaCmd);

    child.stdout.setEncoding('utf8'); // a Korean character may be split between two chunks
    child.stdout.on('data', (chunk) => {
      this.buffer += chunk;
      let nl;
      while ((nl = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id !== undefined && this.pending.has(msg.id)) {
            const p = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            clearTimeout(p.timer);
            if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
            else p.resolve(msg.result);
          }
        } catch {}
      }
    });

    child.stderr.on('data', (chunk) => {
      // cmd.exe reports its own errors in the Windows code page
      let txt = chunk.toString('utf8').trim();
      if (txt.includes('\uFFFD')) txt = new TextDecoder('euc-kr').decode(chunk).trim();
      if (txt) {
        this.stderrTail.push(txt.slice(0, 400));
        if (this.stderrTail.length > 20) this.stderrTail.shift();
      }
    });

    const gone = (reason) => {
      this.connected = false;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error(reason));
      }
      this.pending.clear();
      if (this.child !== child) return; // closed by us
      this.child = null;
      this.onExit?.(reason);
    };
    // Without these listeners a missing command or a write to a server that just died ends Venice Studio itself
    child.on('error', (err) => {
      gone(err.code === 'ENOENT'
        ? `MCP 서버 "${this.cfg.name}"를 시작할 수 없습니다. 명령(${this.cfg.command})${this.cfg.cwd ? ` 또는 작업 폴더(${this.cfg.cwd})` : ''}를 찾지 못했습니다.`
        : `MCP 서버 "${this.cfg.name}"를 시작할 수 없습니다: ${err.message}`);
    });
    child.stdin.on('error', () => {}); // the exit handler reports it
    child.on('exit', (code) => {
      const detail = this.stderrTail.slice(-3).join(' ').slice(0, 400);
      gone(`MCP stdio server "${this.cfg.name}" exited (${code ?? 'killed'}).${detail ? ` ${detail}` : ''}`);
    });

    await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'venice-studio', version: '1.0.0' },
    }, 60_000); // the first `npx -y` downloads the package before it answers
    this.notify('notifications/initialized', {});
    this.connected = true;
  }

  notify(method, params) {
    if (!this.child?.stdin?.writable) return;
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  request(method, params, timeoutMs = 20_000) {
    return new Promise((resolve, reject) => {
      if (!this.child?.stdin?.writable) {
        return reject(new Error(`MCP server "${this.cfg.name}" is not running.`));
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out (${timeoutMs}ms).`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  async listTools() {
    const res = await this.request('tools/list', {});
    return Array.isArray(res?.tools) ? res.tools : [];
  }

  async callTool(name, args) {
    return this.request('tools/call', { name, arguments: args || {} }, 45_000);
  }

  close() {
    this.connected = false;
    if (this.child) {
      try {
        // Killing only cmd.exe would leave the real server running behind it
        if (this.viaCmd && this.child.pid) {
          spawn('taskkill.exe', ['/PID', String(this.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
        } else this.child.kill();
      } catch {}
      this.child = null;
    }
  }
}

class HttpMcpClient {
  constructor(cfg) {
    this.cfg = cfg;
    this.nextId = 1;
    this.sessionId = null;
    this.connected = false;
  }

  async _postRpc(method, params, timeoutMs = 25_000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(this.cfg.headers || {}),
      };
      if (this.sessionId) headers['Mcp-Session-Id'] = this.sessionId;
      const res = await fetch(this.cfg.url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: this.nextId++, method, params }),
        signal: controller.signal,
      });
      const sid = res.headers.get('mcp-session-id');
      if (sid) this.sessionId = sid;
      const contentType = res.headers.get('content-type') || '';
      const rawText = await res.text();
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${rawText.slice(0, 300)}`);
      }
      let parsed = null;
      if (contentType.includes('text/event-stream')) {
        for (const line of rawText.split(/\r?\n/)) {
          if (line.startsWith('data:')) {
            try {
              const obj = JSON.parse(line.slice(5).trim());
              if (obj.result !== undefined || obj.error !== undefined) parsed = obj;
            } catch {}
          }
        }
      } else {
        parsed = JSON.parse(rawText);
      }
      if (parsed?.error) throw new Error(parsed.error.message || JSON.stringify(parsed.error));
      return parsed?.result;
    } finally {
      clearTimeout(timer);
    }
  }

  async connect() {
    await this._postRpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'venice-studio', version: '1.0.0' },
    });
    this.connected = true;
  }

  async listTools() {
    const res = await this._postRpc('tools/list', {});
    return Array.isArray(res?.tools) ? res.tools : [];
  }

  async callTool(name, args) {
    return this._postRpc('tools/call', { name, arguments: args || {} }, 45_000);
  }

  close() {
    this.connected = false;
    this.sessionId = null;
  }
}

class McpServerHub {
  constructor() {
    this.servers = this._loadConfigs();
    this.clients = new Map(); // id -> client
    this.runtime = new Map(); // id -> { status, error, tools, updatedAt }
    this.toolIndex = new Map(); // agentToolName -> { serverId, serverSlug, toolName, tool }
  }

  _loadConfigs() {
    return readJsonDurable(MCP_CONFIG_PATH, [], Array.isArray);
  }

  async _persistConfigs() {
    await writeJsonAtomic(MCP_CONFIG_PATH, this.servers, DURABLE);
  }

  /** After a backup was restored: drop the running servers and start the restored ones. */
  reload() {
    this.disconnectAll();
    this.runtime.clear();
    this.servers = this._loadConfigs();
    this._rebuildToolIndex();
    this.connectAllEnabled().catch(() => {});
  }

  _rebuildToolIndex() {
    this.toolIndex.clear();
    for (const srv of this.servers) {
      if (!srv.enabled) continue;
      const rt = this.runtime.get(srv.id);
      if (!rt || rt.status !== 'connected' || !Array.isArray(rt.tools)) continue;
      const slug = sanitizeSlug(srv.name);
      for (const t of rt.tools) {
        const cleanTool = sanitizeSlug(t.name);
        const fullName = `mcp__${slug}__${cleanTool}`.slice(0, 64);
        this.toolIndex.set(fullName, {
          serverId: srv.id,
          serverName: srv.name,
          toolName: t.name,
          tool: t,
        });
      }
    }
  }

  listServers() {
    return this.servers.map((s) => {
      const rt = this.runtime.get(s.id) || { status: 'disconnected', error: '', tools: [] };
      return {
        ...s,
        status: rt.status,
        error: rt.error || '',
        tools: (rt.tools || []).map((t) => ({
          name: t.name,
          agentToolName: `mcp__${sanitizeSlug(s.name)}__${sanitizeSlug(t.name)}`.slice(0, 64),
          description: t.description || '',
        })),
      };
    });
  }

  async saveServer(cfg) {
    const name = String(cfg.name || '').trim();
    if (!name) throw new Error('MCP server name is required.');
    const transport = cfg.transport === 'http' ? 'http' : 'stdio';
    if (transport === 'http' && !String(cfg.url || '').trim()) {
      throw new Error('HTTP MCP server URL is required.');
    }
    if (transport === 'stdio' && !String(cfg.command || '').trim()) {
      throw new Error('Stdio MCP server command is required.');
    }

    const id = cfg.id || `mcp_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const entry = {
      id,
      name,
      transport,
      enabled: cfg.enabled !== false,
      command: transport === 'stdio' ? String(cfg.command).trim() : undefined,
      args: transport === 'stdio' ? (Array.isArray(cfg.args) ? cfg.args.map(String) : []) : undefined,
      cwd: transport === 'stdio' && cfg.cwd ? String(cfg.cwd).trim() : undefined,
      env: transport === 'stdio' && cfg.env && typeof cfg.env === 'object' ? cfg.env : undefined,
      url: transport === 'http' ? String(cfg.url).trim() : undefined,
      headers: transport === 'http' && cfg.headers && typeof cfg.headers === 'object' ? cfg.headers : undefined,
    };

    const idx = this.servers.findIndex((s) => s.id === id);
    if (idx >= 0) this.servers[idx] = entry;
    else this.servers.push(entry);
    await this._persistConfigs();

    if (entry.enabled) {
      await this.connectServer(id).catch(() => {});
    } else {
      this.disconnectServer(id);
    }
    return this.listServers();
  }

  async deleteServer(id) {
    this.disconnectServer(id);
    this.servers = this.servers.filter((s) => s.id !== id);
    this.runtime.delete(id);
    await this._persistConfigs();
    this._rebuildToolIndex();
    return this.listServers();
  }

  disconnectServer(id) {
    const client = this.clients.get(id);
    if (client) {
      try {
        client.close();
      } catch {}
      this.clients.delete(id);
    }
    this.runtime.set(id, { status: 'disconnected', error: '', tools: [], updatedAt: new Date().toISOString() });
    this._rebuildToolIndex();
  }

  async connectServer(id) {
    const cfg = this.servers.find((s) => s.id === id);
    if (!cfg) throw new Error(`MCP server not found: ${id}`);
    this.disconnectServer(id);

    const client = cfg.transport === 'http' ? new HttpMcpClient(cfg) : new StdioMcpClient(cfg);
    // Known to the hub from the start, so deleting or reconnecting during startup also ends this process
    this.clients.set(id, client);
    const replaced = () => this.clients.get(id) !== client;
    this.runtime.set(id, { status: 'connecting', error: '', tools: [], updatedAt: new Date().toISOString() });
    let ended = false;
    client.onExit = (reason) => {
      if (replaced()) return;
      ended = true;
      this.clients.delete(id);
      this.runtime.set(id, { status: 'error', error: reason, tools: [], updatedAt: new Date().toISOString() });
      this._rebuildToolIndex();
    };
    try {
      await client.connect();
      const tools = await client.listTools();
      if (replaced()) throw new Error('연결하는 동안 설정이 바뀌어 이 연결을 닫았습니다.');
      this.runtime.set(id, {
        status: 'connected',
        error: '',
        tools,
        updatedAt: new Date().toISOString(),
      });
      this._rebuildToolIndex();
      return this.listServers().find((s) => s.id === id);
    } catch (err) {
      client.close();
      // A newer connection, a disconnect or a deletion owns the status now
      if (replaced() && !ended) throw err;
      this.clients.delete(id);
      this.runtime.set(id, {
        status: 'error',
        error: err.message || String(err),
        tools: [],
        updatedAt: new Date().toISOString(),
      });
      this._rebuildToolIndex();
      throw err;
    }
  }

  async connectAllEnabled() {
    await Promise.all(
      this.servers
        .filter((s) => s.enabled)
        .map((s) => this.connectServer(s.id).catch(() => {}))
    );
  }

  getAgentToolSchemas() {
    const schemas = [];
    for (const [fullName, entry] of this.toolIndex.entries()) {
      const inputSchema = entry.tool.inputSchema && typeof entry.tool.inputSchema === 'object'
        ? entry.tool.inputSchema
        : { type: 'object', properties: {} };
      schemas.push({
        type: 'function',
        function: {
          name: fullName,
          description: `[MCP:${entry.serverName}] ${entry.tool.description || entry.toolName}`.slice(0, 500),
          parameters: inputSchema,
        },
      });
    }
    return schemas;
  }

  hasAgentTool(fullName) {
    return this.toolIndex.has(fullName);
  }

  /** The server declares this tool as one that changes nothing. */
  isReadOnly(fullName) {
    return this.toolIndex.get(fullName)?.tool?.annotations?.readOnlyHint === true;
  }

  async callAgentTool(fullName, args) {
    const entry = this.toolIndex.get(fullName);
    if (!entry) throw new Error(`MCP tool not connected: ${fullName}`);
    const client = this.clients.get(entry.serverId);
    if (!client) throw new Error(`MCP server "${entry.serverName}" is not connected.`);
    const res = await client.callTool(entry.toolName, args || {});
    if (Array.isArray(res?.content)) {
      // Pictures go to the model as pictures (executeAgentTool): their base64 text would only fill the context
      const images = [];
      const picture = (mimeType, data, from = '') => {
        const mime = String(mimeType || '').toLowerCase().split(';')[0];
        const size = `${mime || 'unknown type'}, ${Math.ceil(String(data || '').length * 0.75 / 1024)} KB`;
        if (!IMAGE_TYPES.has(mime) || !data || data.length > MAX_IMAGE_BASE64 || images.length >= MAX_IMAGES) return `[Image not shown: ${size}${from}]`;
        images.push({ mime, data });
        return `[Image ${images.length}: ${size}${from}]`;
      };
      const textParts = res.content.map((c) => {
        if (c.type === 'text') return c.text || '';
        if (c.type === 'image') return picture(c.mimeType, c.data);
        if (c.type === 'audio') return `[Audio not shown: ${c.mimeType || 'unknown type'}]`;
        if (c.type === 'resource_link') return `[Resource link ${c.uri || ''}] ${c.title || c.name || ''} ${c.description || ''}`.trim();
        if (c.type === 'resource') {
          const from = ` from ${c.resource?.uri || 'resource'}`;
          if (typeof c.resource?.blob === 'string') {
            return /^image\//i.test(c.resource.mimeType || '') ? picture(c.resource.mimeType, c.resource.blob, from) : `[Binary resource ${c.resource?.uri || ''}: ${c.resource.mimeType || 'unknown type'}]`;
          }
          return `[Resource ${c.resource?.uri || ''}]: ${c.resource?.text || ''}`;
        }
        return JSON.stringify(c).slice(0, 2000);
      });
      if (!textParts.length && res.structuredContent) textParts.push(JSON.stringify(res.structuredContent, null, 2));
      return {
        output: textParts.join('\n\n').slice(0, 28_000) || '(empty MCP tool output)',
        images,
        isError: Boolean(res.isError),
      };
    }
    return {
      output: JSON.stringify(res, null, 2).slice(0, 28_000),
      isError: Boolean(res?.isError),
    };
  }

  disconnectAll() {
    for (const id of [...this.clients.keys()]) {
      this.disconnectServer(id);
    }
  }
}

export const mcpHub = new McpServerHub();
