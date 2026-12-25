// 브랜드 로고 묶음 그림 (atlas): public/brand-logos/* 를 몇 장의 PNG 로 묶어 페이지 하나가 로고 200개를 따로 받지 않게 (2026-12-10 총괄: 폰 로딩)
//  node scripts/seoul/logo-atlas.mjs
//  결과: public/brand-logos-atlas/atlas-<n>.png + atlas.json { v, pages:[name], logos: { <파일이름>: [page, x, y, w, h, naturalW, naturalH] } }
//  · 그리는 건 브라우저(Edge, 화면 없음)가 <img> 로 읽은 그대로 — svg 의 고유 크기(naturalWidth/Height)와 같은 비율
//  · 해상도 (svg 는 상한까지 키워서, 비트맵은 원본 이하): 실사 구역 간판(1024 px 캔버스)에 쓰는 로고는 긴 변 2048, 나머지(거리 간판 256×64 칸, 최종 230 px 이하)는 512 — 원본이 더 작으면 원본 크기
//  · vite 를 거치지 않음 (page.route 로 디스크에서 바로) — 다른 세션 렌더와 vite 를 다투지 않게
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../render/render-lock.mjs';
const SRC = 'public/brand-logos', OUT = 'public/brand-logos-atlas';
// 실사 구역(public/replica/*.buildings.json 의 brand 간판)이 쓰는 로고 — 손으로 고른 목록이 아니라 간판 글자에서 (scratchpad logo-used.mjs 와 같은 규칙, 2026-12-10: mcd·cu·woori)
const HI = new Set((process.env.LOGO_HI || 'mcd.svg,cu.svg,woori.svg').split(','));
const PAGE = 4096, PAD = 3;
const files = fs.readdirSync(SRC).filter((f) => /\.(svg|png|jpe?g|gif|webp)$/i.test(f)).sort();
const mime = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
await acquireRenderLock('logo-atlas');   // 머리 없는 Edge 는 공용 잠금 안에서만 (2026-12-10 총괄 규칙)
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await b.newPage();
await p.route('http://atlas.local/**', (r) => {
  const u = decodeURIComponent(new URL(r.request().url()).pathname.slice(1));
  if (!u) return r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><body></body>' });
  const f = path.join(SRC, path.basename(u));
  if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
  r.fulfill({ status: 200, contentType: mime[path.extname(f).slice(1).toLowerCase()] || 'application/octet-stream', body: fs.readFileSync(f) });
});
await p.goto('http://atlas.local/');
// 1) 크기 재기 (브라우저가 읽은 고유 크기)
const dims = await p.evaluate(async (files) => {
  const out = {};
  for (const f of files) {
    const im = new Image(); im.src = '/' + encodeURIComponent(f);
    try { await im.decode(); out[f] = [im.naturalWidth, im.naturalHeight]; } catch { out[f] = null; }
  }
  return out;
}, files);
// 2) 자리 잡기 (높이 순 선반 쌓기)
const items = [];
for (const f of files) {
  const d = dims[f]; if (!d || !d[0] || !d[1]) { console.log('skip (no decode/size)', f); continue; }
  // svg 는 벡터라 원래 코드가 어떤 크기로든 선명하게 그렸음 → 상한까지 키워 굽기; 비트맵은 원본보다 키우지 않음
  // 자동 편집 결정은 logoEdits.ts 에 기준 해상도로 저장돼 있어 그림 해상도와 상관없음 → 512 면 충분 (거리 간판 최종 230 px 이하)
  const cap = HI.has(f) ? 2048 : 512, k = /\.svg$/i.test(f) ? cap / Math.max(d[0], d[1]) : Math.min(1, cap / Math.max(d[0], d[1]));
  items.push({ f, nw: d[0], nh: d[1], w: Math.max(1, Math.round(d[0] * k)), h: Math.max(1, Math.round(d[1] * k)) });
}
items.sort((a, c) => c.h - a.h || c.w - a.w);
const pages = [[]]; let x = PAD, y = PAD, rowH = 0;
for (const it of items) {
  if (x + it.w + PAD > PAGE) { x = PAD; y += rowH + PAD * 2; rowH = 0; }
  if (y + it.h + PAD > PAGE) { pages.push([]); x = PAD; y = PAD; rowH = 0; }
  it.p = pages.length - 1; it.x = x; it.y = y; pages[it.p].push(it);
  x += it.w + PAD * 2; rowH = Math.max(rowH, it.h);
}
// 3) 그리기 — 페이지마다 실제로 쓰인 높이까지만
fs.mkdirSync(OUT, { recursive: true });
const json = { v: 1, made: new Date().toISOString(), hi: [...HI], pages: [], logos: {} };
for (let i = 0; i < pages.length; i++) {
  const H = Math.min(PAGE, Math.max(...pages[i].map((it) => it.y + it.h)) + PAD);
  const data = await p.evaluate(async ({ list, W, H }) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    for (const it of list) { const im = new Image(); im.src = '/' + encodeURIComponent(it.f); await im.decode(); g.drawImage(im, it.x, it.y, it.w, it.h); }
    return c.toDataURL('image/png');
  }, { list: pages[i], W: PAGE, H });
  const name = `atlas-${i}.png`;
  fs.writeFileSync(path.join(OUT, name), Buffer.from(data.split(',')[1], 'base64'));
  json.pages.push(name);
  for (const it of pages[i]) json.logos[it.f] = [i, it.x, it.y, it.w, it.h, it.nw, it.nh];
}
fs.writeFileSync(path.join(OUT, 'atlas.json'), JSON.stringify(json));
await b.close();
const sz = json.pages.map((n) => (fs.statSync(path.join(OUT, n)).size / 1e6).toFixed(2) + ' MB');
console.log(`logos ${Object.keys(json.logos).length}/${files.length}, pages ${json.pages.length} (${sz.join(', ')})`);
