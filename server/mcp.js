import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { DATA_DIR, writeJsonAtomic } from './config.js';

const MCP_CONFIG_PATH = path.join(DATA_DIR, 'mcp-servers.json');

function sanitizeSlug(name) {
  return String(name || 'mcp')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28) || 'mcp';
}

class StdioMcpClient {
  constructor(cfg) {
    this.cfg = cfg;
    this.child = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.connected = false;
    this.stderrTail = [];
  }

  async connect() {
    if (this.connected && this.child) return;
    const args = Array.isArray(this.cfg.args) ? this.cfg.args : [];
    const env = { ...process.env, ...(this.cfg.env || {}) };
    const isWinCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(this.cfg.command || '');
    const child = spawn(this.cfg.command, args, {
      cwd: this.cfg.cwd || process.cwd(),
      env,
      shell: isWinCmd,
      windowsHide: true,
    });
    this.child = child;

    child.stdout.on('data', (chunk) => {
      this.buffer += chunk.toString('utf8');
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
      const txt = chunk.toString('utf8').trim();
      if (txt) {
        this.stderrTail.push(txt.slice(0, 400));
        if (this.stderrTail.length > 20) this.stderrTail.shift();
      }
    });

    child.on('exit', () => {
      this.connected = false;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error(`MCP stdio server "${this.cfg.name}" exited.`));
      }
      this.pending.clear();
      this.child = null;
    });

    await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'venice-studio', version: '1.0.0' },
    });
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
        this.child.kill();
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
    try {
      if (fs.existsSync(MCP_CONFIG_PATH)) {
        const data = JSON.parse(fs.readFileSync(MCP_CONFIG_PATH, 'utf8'));
        return Array.isArray(data) ? data : [];
      }
    } catch (err) {
      console.error('[mcp] Failed to load mcp-servers.json:', err.message);
    }
    return [];
  }

  async _persistConfigs() {
    await writeJsonAtomic(MCP_CONFIG_PATH, this.servers);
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
    try {
      await client.connect();
      const tools = await client.listTools();
      this.clients.set(id, client);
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

  async callAgentTool(fullName, args) {
    const entry = this.toolIndex.get(fullName);
    if (!entry) throw new Error(`MCP tool not connected: ${fullName}`);
    const client = this.clients.get(entry.serverId);
    if (!client) throw new Error(`MCP server "${entry.serverName}" is not connected.`);
    const res = await client.callTool(entry.toolName, args || {});
    if (Array.isArray(res?.content)) {
      const textParts = res.content.map((c) => {
        if (c.type === 'text') return c.text || '';
        if (c.type === 'resource') return `[Resource ${c.resource?.uri || ''}]: ${c.resource?.text || ''}`;
        return JSON.stringify(c);
      });
      return {
        output: textParts.join('\n\n').slice(0, 28_000) || '(empty MCP tool output)',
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
