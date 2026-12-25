// Safety-sign face atlas: official drawings (Commons KR road sign SVGs, public domain; 별표6 PNGs where Commons has none)
// rasterised AS IS (no redrawing) into 2048² pages of 256² cells (240 drawing + 8 px clear margin), alpha outside the sign.
//  node scripts/seoul/street/sign-atlas.mjs → data/seoul/street-work/signs/atlas-*.png + atlas.json (publish.py copies them)
// Uses headless Edge for SVG rasterising, so it takes the render lock (CLAUDE.md: no headless Edge outside the locked tools).
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../../render/render-lock.mjs';

const SRC = 'refs/roadsign/commons-svg/kr-safety', B6 = 'refs/roadsign/byeolpyo6', OUT = 'data/seoul/street-work/signs';
const SIZE = 2048, CELL = 256, PAD = 8, PER = (SIZE / CELL) ** 2;
fs.mkdirSync(OUT, { recursive: true });
const meta = JSON.parse(fs.readFileSync(path.join(SRC, 'index.json'), 'utf8'));
const items = meta.filter((m) => fs.existsSync(path.join(SRC, `${m.code}.svg`))).map((m) => ({ code: m.code, file: path.join(SRC, `${m.code}.svg`), mime: 'image/svg+xml', src: m.url, lic: m.lic }));
if (fs.existsSync(B6)) for (const f of fs.readdirSync(B6).filter((f) => f.endsWith('.png'))) {
  const code = f.replace(/\.png$/, '');
  if (!items.some((i) => i.code === code)) items.push({ code, file: path.join(B6, f), mime: 'image/png', src: '도로교통법 시행규칙 별표6 (law.go.kr)', lic: '공공저작물' });
}
items.sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
await acquireRenderLock('sign-atlas');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await b.newPage();
const cells = {}, src = {}, pages = [];
for (let pg = 0; pg * PER < items.length; pg++) {
  const chunk = items.slice(pg * PER, (pg + 1) * PER).map((it) => ({ code: it.code, url: `data:${it.mime};base64,${fs.readFileSync(it.file).toString('base64')}` }));
  const png = await p.evaluate(async ({ chunk, SIZE, CELL, PAD }) => {
    const c = document.createElement('canvas'); c.width = c.height = SIZE; const g = c.getContext('2d');
    const n = SIZE / CELL, out = {};
    for (let k = 0; k < chunk.length; k++) {
      const im = new Image(); im.src = chunk[k].url; await im.decode();
      const w = im.naturalWidth || 240, h = im.naturalHeight || 240, s = (CELL - 2 * PAD) / Math.max(w, h);
      const i = k % n, j = Math.floor(k / n), dw = w * s, dh = h * s;
      g.drawImage(im, i * CELL + (CELL - dw) / 2, j * CELL + (CELL - dh) / 2, dw, dh);
      out[chunk[k].code] = { i, j, aw: dw / CELL, ah: dh / CELL };
    }
    return { url: c.toDataURL('image/png'), out };
  }, { chunk, SIZE, CELL, PAD });
  const name = `atlas-${pg}.png`;
  fs.writeFileSync(path.join(OUT, name), Buffer.from(png.url.split(',')[1], 'base64'));
  pages.push(name);
  for (const [code, c] of Object.entries(png.out)) {
    // three.js uv (flipY): u right, v up from the bottom; the drawing's own box inside the cell
    const x0 = c.i * CELL + (CELL - c.aw * CELL) / 2, y0 = c.j * CELL + (CELL - c.ah * CELL) / 2;
    cells[code] = { page: pg, u0: x0 / SIZE, u1: (x0 + c.aw * CELL) / SIZE, v1: 1 - y0 / SIZE, v0: 1 - (y0 + c.ah * CELL) / SIZE };
  }
}
for (const it of items) src[it.code] = { src: it.src, lic: it.lic };
fs.writeFileSync(path.join(OUT, 'atlas.json'), JSON.stringify({ size: SIZE, cell: CELL, pad: PAD, colorSpace: 'srgb', pages, cells, src }, null, 1));
await b.close();
console.log(items.length, 'signs,', pages.length, 'pages');
