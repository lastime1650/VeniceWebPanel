// 글래스 UI 시험판 서버 (127.0.0.1:46675) — `node server/glass-preview.js`
//  dist-glass/ (vite build --mode glass) 의 파일은 여기서 내고, 그 밖의 모든 요청(/api, /media, 지도·텍스처, /maplab/ …)은
//  본 서버 127.0.0.1:3847 로 그대로 넘긴다 (SSE 스트림 포함). 3847 은 건드리지 않음.
//  이 PC 에서만 열림 (127.0.0.1): 3847 처럼 터미널·파일을 다루는 스튜디오라 밖으로 내지 않는다.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist-glass');
const PORT = Number(process.env.GLASS_PORT || 46675);
const UPSTREAM = { host: '127.0.0.1', port: Number(process.env.GLASS_UPSTREAM_PORT || 3847) };
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.map': 'application/json', '.ico': 'image/x-icon',
};

function local(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  if (p === '/' || p === '/index.html') p = '/index.html';
  else if (!p.startsWith('/assets/')) return null;          // 시험판이 낸 것은 index.html 과 assets/ 뿐
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT + path.sep)) return null;
  return fs.existsSync(f) && fs.statSync(f).isFile() ? f : null;
}

function proxy(req, res) {
  const up = http.request({ ...UPSTREAM, method: req.method, path: req.url, headers: { ...req.headers, host: `${UPSTREAM.host}:${UPSTREAM.port}` } }, (r) => {
    res.writeHead(r.statusCode || 502, r.headers);
    r.pipe(res);                                             // 스트림(SSE)도 그대로 흘려보냄
  });
  up.on('error', (e) => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`3847 연결 실패: ${e.code || e.message}`);
  });
  req.on('aborted', () => up.destroy());
  res.on('close', () => up.destroy());
  req.pipe(up);
}

const server = http.createServer((req, res) => {
  const f = req.method === 'GET' || req.method === 'HEAD' ? local(req.url || '/') : null;
  if (!f) return proxy(req, res);
  const ext = path.extname(f);
  res.writeHead(200, {
    'content-type': TYPES[ext] || 'application/octet-stream',
    'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(f).pipe(res);
});
server.on('upgrade', (req, socket, head) => {                // 웹소켓이 생기면 그것도 넘김
  const up = http.request({ ...UPSTREAM, method: req.method, path: req.url, headers: req.headers });
  up.on('upgrade', (r, upSock, upHead) => {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(r.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`);
    if (upHead?.length) socket.write(upHead);
    if (head?.length) upSock.write(head);
    upSock.pipe(socket); socket.pipe(upSock);
  });
  up.on('error', () => socket.destroy());
  up.end();
});
server.listen(PORT, '127.0.0.1', () => console.log(`글래스 UI 시험판: http://127.0.0.1:${PORT}/  (dist-glass + 나머지는 ${UPSTREAM.host}:${UPSTREAM.port})`));
