// 자동 로고 편집 결정 만들기: 로고마다 어떤 글자를 바꾸거나 뒤집을지 기준 해상도(긴 변 1024 px, 원본 svg 를 바로 구움)에서 한 번 정해
// src/character/world/seoul/logoEdits.ts 에 적음 → 그리는 크기·낱장/묶음 그림과 상관없이 같은 편집 (2026-12-10 총괄: 결정은 한 번, 저장)
//  node scripts/seoul/logo-edits.mjs      (vite 5173 필요, 공용 렌더 잠금 안에서)
import fs from 'node:fs';
import { chromium } from 'file:///C:/VeniceWeb/node_modules/playwright-core/index.mjs';
import { acquireRenderLock } from '../render/render-lock.mjs';
await acquireRenderLock('logo-edits');
const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
const p = await b.newPage();
await p.routeWebSocket(/.*/, () => {});
await p.goto('http://localhost:5173/brand-logos-atlas/atlas.json?logoAtlas=0', { waitUntil: 'domcontentloaded', timeout: 120000 });
const res = await p.evaluate(async () => {
  const S = await import('/src/character/world/seoul/signLogos.ts');
  const { BRAND_LIST } = await import('/src/character/world/seoul/brandList.ts');
  const files = [...new Set(BRAND_LIST.filter((x) => x.logo).map((x) => x.logo))];
  S.preloadLogos(files);
  let last = -1, same = 0;
  for (let i = 0; i < 240 && same < 6; i++) { await new Promise((r) => setTimeout(r, 500)); const n = S.logosReady(files); same = n === last ? same + 1 : 0; last = n; }
  return { n: files.length, ready: last, edits: S.exportAutoEdits(files) };
});
await b.close();
const keys = Object.keys(res.edits).sort();
const body = keys.map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(res.edits[k])},`).join('\n');
fs.writeFileSync('src/character/world/seoul/logoEdits.ts',
  `// 자동 로고 편집 결정 (생성 파일: node scripts/seoul/logo-edits.mjs, ${new Date().toISOString().slice(0, 10)}) — 로고 파일 → 편집 (x 범위는 로고 폭 대비 0~1)\n` +
  `//  기준: 원본 svg/그림을 긴 변 1024 px 로 바로 구운 캔버스 (signLogos.ts AUTO_EDIT_REF). 손으로 고치지 말 것 — 다시 만들 것\n` +
  `import type { AutoEdit } from './signLogos';\nexport const LOGO_EDITS: Record<string, AutoEdit> = {\n${body}\n};\n`);
const kinds = keys.reduce((m, k) => ((m[res.edits[k].k] = (m[res.edits[k].k] || 0) + 1), m), {});
console.log(`logos ${res.n}, ready ${res.ready}, edits ${keys.length}`, JSON.stringify(kinds));
