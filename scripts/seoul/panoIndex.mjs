// public/panos/index.json 읽고 쓰기 (파노라마 목록: 위치·방향·높이·날짜·출처)
import fs from 'node:fs';
import path from 'node:path';
export const PANO_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..', 'public', 'panos');
export const INDEX = path.join(PANO_DIR, 'index.json');
export const readIndex = () => (fs.existsSync(INDEX) ? JSON.parse(fs.readFileSync(INDEX, 'utf8')) : []);
export function upsert(entry) {
  const list = readIndex().filter((e) => e.id !== entry.id);
  list.push(entry);
  fs.mkdirSync(PANO_DIR, { recursive: true });
  fs.writeFileSync(INDEX, JSON.stringify(list, null, 1));
  return list.length;
}
/** 2:1 등장방형(equirectangular) 그림을 최대 4096×2048 JPEG 로 (설치된 Edge 캔버스로 줄임 — 폰에서도 쓸 수 있는 크기) */
export async function toEquirectJpeg(srcPath, outPath, maxW = 4096) {
  const { chromium } = await import('file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs');
  const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--allow-file-access-from-files'] });
  const p = await b.newPage();
  const data = fs.readFileSync(srcPath).toString('base64');
  const mime = /\.png$/i.test(srcPath) ? 'image/png' : 'image/jpeg';
  const res = await p.evaluate(async ({ data, mime, maxW }) => {
    const img = new Image(); img.src = `data:${mime};base64,${data}`; await img.decode();
    const w = Math.min(maxW, img.naturalWidth), h = Math.round(w / 2);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return { url: c.toDataURL('image/jpeg', 0.88), w0: img.naturalWidth, h0: img.naturalHeight, w, h };
  }, { data, mime, maxW });
  await b.close();
  fs.writeFileSync(outPath, Buffer.from(res.url.split(',')[1], 'base64'));
  return res;
}
