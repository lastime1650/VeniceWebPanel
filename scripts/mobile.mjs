// VeniceWeb Mobile Control from the PC's command line: node scripts/mobile.mjs <command>
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const base = (process.env.VENICE_URL || 'http://127.0.0.1:3847') + '/api/mobile/';
let argv = process.argv.slice(2), id = '';
if (argv[0] === '-s') { id = argv[1]; argv = argv.slice(2); }
const [what, ...rest] = argv;
const USAGE = `VeniceWeb Mobile Control
  node scripts/mobile.mjs [-s <phone id>] <command>
    devices                     linked phones
    shell <command line>        run it on the phone
    screen [file.jpg]           elements on the screen, and the picture into a file
    tap <text> | tap <x> <y>    press something
    type <text>                 into the focused field
    key <back|home|recents|...>
    open <app name or url>
    ls [folder]                 files on the phone
    pull <phone path> [file]    phone -> PC
    push <file> [phone path]    PC -> phone
    notifications | info | clip [text] | ring`;
async function api(url, options) {
  const r = await fetch(base + url, options);
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `HTTP ${r.status}`);
  return r;
}
const run = async (cmd) => (await api('command', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, cmd }) })).json();
const q = (o) => new URLSearchParams({ id, ...o }).toString();
const show = (s) => { console.log(`${s.app}  ${s.width}x${s.height}${s.locked ? '  (locked)' : ''}`); for (const e of s.elements) console.log(`[${e.n}] ${e.kind}  ${e.label || e.id || ''}  @${e.x},${e.y}`); };
const text = rest.join(' ');
const commands = {
  devices: async () => { for (const d of (await (await api('status')).json()).devices) console.log(`${d.selected ? '*' : ' '} ${d.id}  ${d.name}  Android ${d.android}  ${d.online ? 'connected' : 'not connected'}`); },
  shell: async () => { const r = await run({ do: 'shell', command: text, timeout_s: 120 }); process.stdout.write(r.output); process.exitCode = r.exit < 0 ? 124 : r.exit; },
  screen: async () => { const r = await run({ do: 'look', image: Boolean(rest[0]) }); show(r.screen); if (rest[0]) { if (!r.image) throw new Error(r.imageError); fs.writeFileSync(rest[0], Buffer.from(r.image, 'base64')); } },
  tap: async () => { const r = await run(rest.length === 2 && rest.every((v) => /^\d+$/.test(v)) ? { do: 'tap', x: Number(rest[0]), y: Number(rest[1]) } : { do: 'tap', find: text }); console.log(r.did); show(r.screen); },
  type: async () => console.log((await run({ do: 'type', text })).did),
  key: async () => console.log((await run({ do: 'key', key: text })).did),
  open: async () => console.log((await run(/^[a-z][a-z0-9+.-]*:/i.test(text) ? { do: 'open', url: text } : { do: 'open', app: text })).did),
  ls: async () => { for (const f of (await run({ do: 'files', path: text })).files) console.log(`${f.dir ? '<folder>'.padStart(12) : String(f.size).padStart(12)}  ${new Date(f.at).toLocaleString()}  ${f.name}`); },
  pull: async () => {
    const r = await api('pull?' + q({ path: rest[0] }));
    const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(r.headers.get('content-disposition'))?.[1] || path.posix.basename(rest[0]));
    const to = rest[1] || path.basename(name);
    await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(to, { flags: 'wx' }));
    console.log(to);
  },
  push: async () => console.log((await (await api('push?' + q({ name: path.basename(rest[0]), path: rest[1] || '' }), { method: 'POST', body: await fs.openAsBlob(rest[0]), headers: { 'Content-Type': 'application/octet-stream' } })).json()).path),
  notifications: async () => { for (const n of (await run({ do: 'notes' })).notifications) console.log(`[${n.n}] ${n.app}  ${n.title}: ${n.text}`); },
  info: async () => console.log(await run({ do: 'info' })),
  clip: async () => { const r = await run({ do: 'clipboard', ...(rest.length ? { text } : {}) }); console.log(r.did || r.text); },
  ring: async () => console.log((await run({ do: 'ring' })).did),
};
if (!commands[what]) console.log(USAGE);
else try { await commands[what](); } catch (e) { console.error(e.cause?.code === 'ECONNREFUSED' ? 'VeniceWeb 서버가 꺼져 있습니다.' : e.message); process.exitCode = 1; }
