// Engine-independent ad/tracker blocking for the agent's own browser.
// Rules: EasyList + EasyPrivacy in data/adblock/ (downloaded with the user's OK, kept on this PC).
// The browser asks us about every request through CDP Fetch; this module answers with a
// token-indexed filter engine (the approach real blockers use), so a request is checked against a
// handful of candidate rules instead of all of them. Cosmetic (##) and rewrite rules are skipped.
// The page you open on purpose (the main document) is never blocked.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

export const ADBLOCK_DIR = path.join(DATA_DIR, 'adblock');
const LISTS = ['easylist.txt', 'easyprivacy.txt'];

// Options that change what a rule does (not a plain block/allow), or apply to whole documents.
const SKIP_OPTIONS = new Set([
  'redirect', 'redirect-rule', 'csp', 'removeparam', 'queryprune', 'rewrite', 'header', 'permissions', 'replace',
  'urltransform', 'popup', 'popunder', 'document', 'doc', 'elemhide', 'ehide', 'generichide', 'ghide',
  'specifichide', 'shide', 'genericblock', 'sitekey', 'empty', 'mp4', 'inline-script', 'inline-font', 'cname',
  'all', 'method', 'to', 'denyallow', 'ipaddress', 'strict1p', 'strict3p', 'webrtc', 'jsinject', 'content',
]);
const TYPE_ALIASES = {
  script: 'script', image: 'image', stylesheet: 'stylesheet', css: 'stylesheet', object: 'object',
  'object-subrequest': 'object', xmlhttprequest: 'xhr', xhr: 'xhr', subdocument: 'subdocument', frame: 'subdocument',
  ping: 'ping', beacon: 'ping', media: 'media', font: 'font', websocket: 'websocket', other: 'other',
};
// CDP Fetch resourceType -> filter type
const CDP_TYPES = {
  Document: 'subdocument', Stylesheet: 'stylesheet', Image: 'image', Media: 'media', Font: 'font',
  Script: 'script', TextTrack: 'other', XHR: 'xhr', Fetch: 'xhr', Prefetch: 'other', EventSource: 'xhr',
  WebSocket: 'websocket', Manifest: 'other', SignedExchange: 'other', Ping: 'ping', CSPViolationReport: 'ping',
  Preflight: 'other', Other: 'other',
};
// Second-level public suffixes common for the sites the agent visits (approximate eTLD+1).
const MULTI_SUFFIX = new Set([
  'co.kr', 'or.kr', 'go.kr', 'ne.kr', 'ac.kr', 're.kr', 'pe.kr', 'ms.kr', 'hs.kr', 'es.kr', 'sc.kr', 'kg.kr',
  'seoul.kr', 'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp', 'com.au',
  'net.au', 'org.au', 'com.cn', 'net.cn', 'org.cn', 'com.tw', 'com.hk', 'com.br', 'com.sg', 'co.in', 'co.nz',
  'com.mx', 'com.tr', 'co.za', 'com.vn', 'co.id', 'com.my', 'com.ph',
]);

export function siteOf(host) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!h || /^[\d.]+$/.test(h) || h.includes(':')) return h;
  const parts = h.split('.');
  if (parts.length <= 2) return h;
  const last2 = parts.slice(-2).join('.');
  return MULTI_SUFFIX.has(last2) ? parts.slice(-3).join('.') : last2;
}

function patternToRegex(p) {
  let src = '';
  let i = 0;
  if (p.startsWith('||')) {
    src = '^[a-z][a-z0-9+.-]*:\\/\\/(?:[^\\/?#]*\\.)?';
    i = 2;
  } else if (p.startsWith('|')) {
    src = '^';
    i = 1;
  }
  let end = '';
  let body = p.slice(i);
  if (body.endsWith('|')) {
    end = '$';
    body = body.slice(0, -1);
  }
  for (const ch of body) {
    if (ch === '*') src += '.*';
    else if (ch === '^') src += '(?:[^\\w\\-.%]|$)';
    else src += ch.replace(/[.+?${}()|[\]\\/]/g, '\\$&');
  }
  return new RegExp(src + end);
}

// A token of the pattern that must appear as a whole token of any matching URL.
function safeToken(p) {
  const body = p.replace(/^\|\|?/, '').replace(/\|$/, '');
  const anchoredStart = p.startsWith('|');
  const anchoredEnd = p.endsWith('|');
  let best = '';
  const re = /[a-z0-9%]+/g;
  let m;
  while ((m = re.exec(body))) {
    const before = m.index === 0 ? (anchoredStart ? '|' : '') : body[m.index - 1];
    const afterIdx = m.index + m[0].length;
    const after = afterIdx >= body.length ? (anchoredEnd ? '|' : '') : body[afterIdx];
    if (!before || before === '*' || !after || after === '*') continue;
    if (m[0].length > best.length) best = m[0];
  }
  return best.length >= 2 ? best : '';
}

function parseRule(line) {
  const exception = line.startsWith('@@');
  let text = exception ? line.slice(2) : line;
  let opts = '';
  const dollar = text.lastIndexOf('$');
  if (dollar > 0) {
    opts = text.slice(dollar + 1);
    text = text.slice(0, dollar);
  }
  if (!text || (text.startsWith('/') && text.endsWith('/') && text.length > 2)) return null; // regex rules: skipped
  const rule = { exception, pattern: text, re: null, types: null, notTypes: null, party: 0, domains: null, notDomains: null, important: false };
  if (opts) {
    for (let o of opts.split(',')) {
      o = o.trim();
      if (!o) continue;
      const neg = o.startsWith('~');
      const name = (neg ? o.slice(1) : o).split('=')[0];
      if (SKIP_OPTIONS.has(name)) return null;
      if (name === 'third-party' || name === '3p') rule.party = neg ? 1 : 3;
      else if (name === 'first-party' || name === '1p') rule.party = neg ? 3 : 1;
      else if (name === 'domain' || name === 'from') {
        for (const d of o.slice(o.indexOf('=') + 1).split('|')) {
          if (!d) continue;
          if (d.startsWith('~')) (rule.notDomains ||= []).push(d.slice(1));
          else (rule.domains ||= []).push(d);
        }
      } else if (name === 'important') rule.important = true;
      else if (name === 'match-case') continue;
      else if (TYPE_ALIASES[name]) {
        const t = TYPE_ALIASES[name];
        if (neg) (rule.notTypes ||= new Set()).add(t);
        else (rule.types ||= new Set()).add(t);
      } else return null; // unknown option: be conservative
    }
  }
  return rule;
}

class FilterEngine {
  constructor() {
    this.hostBlock = new Map(); // host -> rules without path (fast path) or with path
    this.hostAllow = new Map();
    this.tokenBlock = new Map();
    this.tokenAllow = new Map();
    this.loose = { block: [], allow: [] };
    this.count = 0;
  }

  add(rule) {
    const p = rule.pattern;
    const host = /^\|\|([a-z0-9.-]+)(?=$|[\^\/:?*|])/.exec(p)?.[1];
    if (host && !p.slice(2 + host.length).includes('*') && host.includes('.')) {
      rule.hostOnly = p.length === 2 + host.length || p.slice(2 + host.length) === '^' || p.slice(2 + host.length) === '^|';
      const map = rule.exception ? this.hostAllow : this.hostBlock;
      if (!map.has(host)) map.set(host, []);
      map.get(host).push(rule);
    } else {
      const tok = safeToken(p);
      if (tok) {
        const map = rule.exception ? this.tokenAllow : this.tokenBlock;
        if (!map.has(tok)) map.set(tok, []);
        map.get(tok).push(rule);
      } else (rule.exception ? this.loose.allow : this.loose.block).push(rule);
    }
    this.count += 1;
  }

  _optionsOk(rule, ctx) {
    if (rule.types && !rule.types.has(ctx.type)) return false;
    if (rule.notTypes && rule.notTypes.has(ctx.type)) return false;
    if (rule.party === 3 && !ctx.thirdParty) return false;
    if (rule.party === 1 && ctx.thirdParty) return false;
    const onDomain = (d) => ctx.pageHost === d || ctx.pageHost.endsWith('.' + d);
    if (rule.domains && !rule.domains.some(onDomain)) return false;
    if (rule.notDomains && rule.notDomains.some(onDomain)) return false;
    return true;
  }

  _hit(rule, ctx) {
    if (!this._optionsOk(rule, ctx)) return false;
    if (rule.hostOnly) return true;
    if (!rule.re) {
      try {
        rule.re = patternToRegex(rule.pattern);
      } catch {
        rule.re = /$^/;
      }
    }
    return rule.re.test(ctx.url);
  }

  _find(hostMap, tokenMap, loose, ctx) {
    const labels = ctx.host.split('.');
    for (let i = 0; i < labels.length - 1; i++) {
      const rules = hostMap.get(labels.slice(i).join('.'));
      if (rules) for (const r of rules) if (this._hit(r, ctx)) return r;
    }
    for (const tok of ctx.tokens) {
      const rules = tokenMap.get(tok);
      if (rules) for (const r of rules) if (this._hit(r, ctx)) return r;
    }
    for (const r of loose) if (this._hit(r, ctx)) return r;
    return null;
  }

  match({ url, type = 'other', pageUrl = '' }) {
    let u;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    if (!/^(https?|wss?):$/.test(u.protocol)) return null;
    const host = u.hostname.toLowerCase();
    let pageHost = '';
    try {
      pageHost = new URL(pageUrl).hostname.toLowerCase();
    } catch {}
    const lower = url.toLowerCase();
    const ctx = {
      url: lower,
      host,
      type,
      pageHost,
      thirdParty: Boolean(pageHost) && siteOf(host) !== siteOf(pageHost),
      tokens: new Set(lower.match(/[a-z0-9%]{2,}/g) || []),
    };
    const block = this._find(this.hostBlock, this.tokenBlock, this.loose.block, ctx);
    if (!block) return null;
    if (!block.important && this._find(this.hostAllow, this.tokenAllow, this.loose.allow, ctx)) return null;
    return block;
  }
}

let cache = null;

function lists() {
  return LISTS.map((name) => {
    const file = path.join(ADBLOCK_DIR, name);
    try {
      const st = fs.statSync(file);
      return { name, file, mtimeMs: st.mtimeMs, bytes: st.size };
    } catch {
      return null;
    }
  }).filter(Boolean);
}

// The engine, built once and rebuilt when a list file changes. null when no list is installed.
export function adblockEngine() {
  const found = lists();
  const stamp = found.map((l) => `${l.name}:${l.mtimeMs}`).join('|');
  if (cache && cache.stamp === stamp) return cache.engine;
  if (!found.length) {
    cache = { stamp, engine: null, info: { rules: 0, lists: [] } };
    return null;
  }
  const engine = new FilterEngine();
  const info = { rules: 0, lists: [] };
  for (const l of found) {
    const text = fs.readFileSync(l.file, 'utf8');
    info.lists.push({ name: l.name, version: /^! Version: *(\S+)/m.exec(text)?.[1] || '', bytes: l.bytes });
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim().toLowerCase();
      if (!line || line[0] === '!' || line[0] === '[') continue;
      if (/#[@?$%]?#|\$\$|#\+js/.test(line)) continue; // cosmetic / HTML / scriptlet rules
      const rule = parseRule(line);
      if (rule) engine.add(rule);
    }
  }
  info.rules = engine.count;
  cache = { stamp, engine, info };
  return engine;
}

export function adblockInfo() {
  adblockEngine();
  return cache?.info || { rules: 0, lists: [] };
}

// Decision for one CDP Fetch.requestPaused event. Returns the matching rule text or null.
export function adblockDecision({ url, resourceType, pageUrl, isMainFrame, allowSites = [] }) {
  if (isMainFrame && resourceType === 'Document') return null;
  const engine = adblockEngine();
  if (!engine) return null;
  try {
    const pageHost = new URL(pageUrl).hostname.toLowerCase();
    if (allowSites.some((s) => pageHost === s || pageHost.endsWith('.' + s))) return null;
    if (/^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(pageHost) && /^https?:\/\/(localhost|127\.)/.test(url)) return null;
  } catch {}
  const rule = engine.match({ url, type: CDP_TYPES[resourceType] || 'other', pageUrl });
  return rule ? `${rule.exception ? '@@' : ''}${rule.pattern}` : null;
}
