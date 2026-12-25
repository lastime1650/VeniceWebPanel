/**
 * 실제 브랜드 로고 간판 (실험실 전용, 배포 금지 — 로고 그림은 위키미디어 공용에서 받은 것, 상표권은 각 회사)
 *
 *  진짜 로고 그림(public/brand-logos/)을 그대로 간판에 올리고 글자 한두 개만 바꾼다 (사용자 요청: 재생성 말고 살짝 변형).
 *   · swap: 로고 안의 글자 두 개를 서로 바꿈 (같은 글꼴 그대로)          예) GS25 → GS52
 *   · copy: 로고 안의 다른 글자를 이 자리에 복사                          예) SAMSUNG → SAMSΛNG (자기 Λ)
 *   · text: 원래 글자의 잉크 상자·색을 재서 그 상자에 맞춰 새 글자를 그림  예) STARBUCKS → STARBUGS
 *   · flipY: 상하 뒤집기                                                 예) 맥도날드 M → W
 *  x 범위는 로고 폭 기준 0~1 (글자 사이 빈 기둥을 찾아 잰 값), band 는 세로 범위 (두 줄 로고).
 */

import { LOGO_EDITS } from './logoEdits';

type Edit =
  | { t: 'text'; x: [number, number]; band?: [number, number]; text: string; italic?: boolean; font?: string }
  | { t: 'copy'; from: [number, number]; to: [number, number]; band?: [number, number] }
  | { t: 'swap'; a: [number, number]; b: [number, number] };
export interface LogoSign {
  file: string;
  bg: string;
  tint?: string;          // 로고를 한 색으로 (어두운 간판 위 흰 로고)
  ko?: string;            // 로고 옆 한글 (정사각 로고일 때)
  koColor?: string;
  flipY?: boolean;
  edits: Edit[];
}

// 패러디 이름(brands.ts의 text) → 로고 간판
export const LOGO_SIGNS: Record<string, LogoSign> = {
  GS52: { file: 'gs25.svg', bg: '#ffffff', edits: [{ t: 'swap', a: [0.536, 0.737], b: [0.765, 0.981] }] },
  CV: { file: 'cu.svg', bg: '#ffffff', ko: '씨브이', koColor: '#652d90', edits: [{ t: 'text', x: [0.47, 0.78], band: [0.25, 0.75], text: 'V' }] },
  세븐일레본: { file: 'seven.svg', bg: '#ffffff', ko: '세븐일레본', koColor: '#0a7a3c', edits: [{ t: 'text', x: [0.62, 0.77], band: [0.45, 0.7], text: 'A' }] },
  이마투24: { file: 'emart24.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.384, 0.521], text: 'e' }] },
  이마투: { file: 'emart.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.555, 0.755], text: 'e' }] },
  스타벅수: { file: 'starbucks.svg', bg: '#00623b', tint: '#ffffff', edits: [{ t: 'text', x: [0.655, 0.965], text: 'GS' }] },
  이디아커피: { file: 'ediya.svg', bg: '#1b2c6b', tint: '#ffffff', edits: [{ t: 'text', x: [0.189, 0.413], text: 'IA' }] },
  메가코피: { file: 'mega.png', bg: '#ffd200', edits: [{ t: 'text', x: [0.871, 0.997], text: 'Y' }] },
  컴포조커피: { file: 'compose.svg', bg: '#222222', edits: [{ t: 'text', x: [0.379, 0.437], text: 'Z' }] },
  파리바게또: { file: 'parisb.svg', bg: '#0d2a6e', tint: '#ffffff', edits: [{ t: 'text', x: [0.934, 0.997], text: 'O' }] },
  덩킨: { file: 'dunkin.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.689, 0.929], text: 'EN' }] },
  배스킹라빈스: { file: 'baskin.svg', bg: '#ffffff', ko: '배스킹라빈스', koColor: '#e0457b', edits: [{ t: 'text', x: [0, 1], band: [0.8, 1.0], text: 'BASKIN•RABBINS' }] },
  맥도널두: { file: 'mcd.svg', bg: '#d71920', flipY: true, ko: "McDONUT'S", koColor: '#ffffff', edits: [] },
  버거퀸: { file: 'bk.svg', bg: '#f5ebdc', ko: '버거퀸', koColor: '#d62300', edits: [{ t: 'text', x: [0.1, 0.9], band: [0.45, 0.72], text: 'QUEEN' }] },
  롯떼리아: { file: 'lotteria.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.661, 0.787], text: 'O' }] },
  KFG: { file: 'kfc.svg', bg: '#a3080c', tint: '#ffffff', edits: [{ t: 'text', x: [0.63, 1.0], text: 'G', italic: true }] },
  맘스터취: { file: 'momstouch.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.353, 0.527], band: [0, 0.6], text: 'A' }] },
  써브왜이: { file: 'subway.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.661, 0.789], text: 'H' }] },
  KP국먼은행: { file: 'kb.svg', bg: '#ffffff', ko: '국먼은행', koColor: '#60584c', edits: [{ t: 'text', x: [0.802, 1.0], text: 'P' }] },
  신환은행: { file: 'shinhan.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.463, 0.671], text: 'hwan' }] },
  우리은헹: { file: 'woori.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.47, 0.608], text: 'RY', italic: true }] },
  하냐은행: { file: 'hana.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.355, 0.434], text: 'e' }] },
  NH놉협: { file: 'nh.png', bg: '#ffffff', ko: '놉협은행', koColor: '#0a8a3a', edits: [{ t: 'text', x: [0, 1], band: [0.6, 1.0], text: 'NopHyup' }] },
  IBG기엄은행: { file: 'ibk.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.367, 1.0], band: [0, 0.5], text: 'Industreal' }] },
  삼상: { file: 'samsung.png', bg: '#1428a0', tint: '#ffffff', edits: [{ t: 'copy', from: [0.174, 0.276], to: [0.587, 0.676] }] },
  헬지: { file: 'lg.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.182, 1.0], text: 'HellG Electronics' }] },
  올리브엉: { file: 'oliveyoung.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.576, 1.0], text: 'YUNG', italic: true }] },
  롯떼마트: { file: 'lottemart.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.497, 0.568], text: 'A' }] },
  'S-OYL': { file: 'soil.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.725, 0.79], text: 'Y' }] },
  CGB: { file: 'cgv.svg', bg: '#ffffff', edits: [{ t: 'text', x: [0.54, 0.86], band: [0.2, 1.0], text: 'B' }] },
};

/** 로고 그림: 낱장 <img> 이거나 묶음 그림(atlas)의 한 칸. naturalWidth/Height 는 늘 원본 로고의 고유 크기 (비율용) */
interface LogoImg { el: CanvasImageSource; naturalWidth: number; naturalHeight: number; sx?: number; sy?: number; sw?: number; sh?: number }
const imgs = new Map<string, LogoImg>();
let started = false;
// 묶음 그림: scripts/seoul/logo-atlas.mjs → public/brand-logos-atlas/ (로고 200개를 따로 받던 것을 몇 장으로, 2026-12-10). ?logoAtlas=0 이면 예전처럼 낱장 (A/B 용)
const ATLAS = '/brand-logos-atlas/';
function atlasOff() { try { return new URLSearchParams(location.search).get('logoAtlas') === '0'; } catch { return false; } }
/** 로고 그림 미리 받기 (묶음 그림 몇 장, 없으면 작은 낱장 파일들, 한 번) */
export function preloadLogos(extra: string[] = []) {
  if (started || typeof Image === 'undefined') return;
  started = true;
  const want = [...new Set([...Object.values(LOGO_SIGNS).map((s) => s.file), ...extra])];
  const single = (list: string[]) => {
    for (const f of list) {
      if (imgs.has(f)) continue;
      // 원본(svg 등)이 없으면 같은 이름의 png (위키미디어 표준 크기 썸네일로 받은 것)
      const tryLoad = (src: string, next?: string) => {
        const im = new Image();
        im.decoding = 'async';
        im.src = src;
        im.decode().then(() => imgs.set(f, { el: im, naturalWidth: im.naturalWidth, naturalHeight: im.naturalHeight })).catch(() => { if (next) tryLoad(next); });
      };
      const png = f.replace(/\.[a-z]+$/i, '.png');
      tryLoad(`/brand-logos/${encodeURIComponent(f)}`, png !== f ? `/brand-logos/${encodeURIComponent(png)}` : undefined);
    }
  };
  if (atlasOff() || typeof fetch === 'undefined') { single(want); return; }
  fetch(ATLAS + 'atlas.json').then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then(async (a: { pages: string[]; logos: Record<string, [number, number, number, number, number, number, number]> }) => {
    const pages = await Promise.all(a.pages.map(async (n) => { const im = new Image(); im.decoding = 'async'; im.src = ATLAS + n; await im.decode(); return im; }));
    const miss: string[] = [];
    for (const f of want) {
      const png = f.replace(/\.[a-z]+$/i, '.png');
      const e = a.logos[f] ?? a.logos[png];
      if (!e) { miss.push(f); continue; }
      const [pi, sx, sy, sw, sh, nw, nh] = e;
      imgs.set(f, { el: pages[pi], sx, sy, sw, sh, naturalWidth: nw, naturalHeight: nh });
    }
    if (miss.length) single(miss);
  }).catch(() => single(want));
}

const FONT_LAT = '"Arial Black", "Arial", "Malgun Gothic", sans-serif';
const FONT_KO = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

/** 로고 그림을 (w×h) 캔버스에 (색 바꾸기·뒤집기) */
function logoCanvas(im: LogoImg, w: number, h: number, s: LogoSign) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  if (s.flipY) { g.translate(0, h); g.scale(1, -1); }
  // 낱장 svg 는 예전 그대로 (그릴 크기로 벡터를 바로 굽게) 5인자로; 묶음 그림은 그 칸만
  if (im.sw) g.drawImage(im.el, im.sx!, im.sy!, im.sw, im.sh!, 0, 0, w, h); else g.drawImage(im.el, 0, 0, w, h);
  g.setTransform(1, 0, 0, 1, 0, 0);
  // 흰 배경 그림(PNG)은 흰색을 투명으로
  if (/\.(png|jpg)$/.test(s.file)) {
    const d = g.getImageData(0, 0, w, h);
    for (let i = 0; i < d.data.length; i += 4) { const m = Math.min(d.data[i], d.data[i + 1], d.data[i + 2]); if (m > 225) d.data[i + 3] = Math.round(d.data[i + 3] * (1 - (m - 225) / 30)); }
    g.putImageData(d, 0, 0);
  }
  if (s.tint) { g.globalCompositeOperation = 'source-in'; g.fillStyle = s.tint; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'source-over'; }
  return { c, g };
}

/** x 범위(px)·세로 띠 안의 잉크 상자와 가장 많은 색 */
function inkBox(g: CanvasRenderingContext2D, w: number, h: number, x0: number, x1: number, y0: number, y1: number) {
  const ax = Math.max(0, Math.floor(x0)), bx = Math.min(w, Math.ceil(x1)), ay = Math.max(0, Math.floor(y0)), by = Math.min(h, Math.ceil(y1));
  if (bx <= ax || by <= ay) return null;
  const d = g.getImageData(ax, ay, bx - ax, by - ay).data;
  let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
  const cnt = new Map<number, number>();
  for (let y = 0; y < by - ay; y++) for (let x = 0; x < bx - ax; x++) {
    const k = (y * (bx - ax) + x) * 4;
    if (d[k + 3] < 90) continue;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    if (d[k + 3] > 220) { const q = ((d[k] >> 4) << 8) | ((d[k + 1] >> 4) << 4) | (d[k + 2] >> 4); cnt.set(q, (cnt.get(q) ?? 0) + 1); }
  }
  if (maxX < 0) return null;
  let best = 0, bn = -1; for (const [q, n] of cnt) if (n > bn) { bn = n; best = q; }
  const col = `rgb(${((best >> 8) & 15) * 17},${((best >> 4) & 15) * 17},${(best & 15) * 17})`;
  return { x: ax + minX, y: ay + minY, w: maxX - minX + 1, h: maxY - minY + 1, col };
}

/** 글자 t를 상자(x,y,w,h)에 잉크가 꼭 맞게 */
function fitGlyphs(g: CanvasRenderingContext2D, t: string, x: number, y: number, w: number, h: number, col: string, italic = false, font = '') {
  const ko = /[가-힣]/.test(t);
  const px = 100;
  g.save();
  g.font = `${italic ? 'italic ' : ''}${ko ? 'bold' : '900'} ${px}px ${font || (ko ? FONT_KO : FONT_LAT)}`;
  const m = g.measureText(t);
  const gw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, gh = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  g.translate(x, y);
  g.scale(w / Math.max(gw, 1), h / Math.max(gh, 1));
  g.fillStyle = col;
  g.textBaseline = 'alphabetic';
  g.fillText(t, m.actualBoundingBoxLeft, m.actualBoundingBoxAscent);
  g.restore();
}

/** 로고 간판을 그림 (로고가 아직 안 받아졌으면 false → 그린 간판으로) */
export function drawLogoSign(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, key: string): boolean {
  const s = LOGO_SIGNS[key];
  const im = s && imgs.get(s.file);
  if (!s || !im || !im.naturalWidth) return false;
  g.save();
  g.fillStyle = s.bg; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x, y, w, 2); g.fillRect(x, y + h - 2, w, 2);
  const ar = im.naturalWidth / im.naturalHeight;
  // 로고 크기: 옆 한글이 있으면 왼쪽에 높이 82%, 아니면 가운데 (폭 90%, 높이 72%)
  const maxW = s.ko ? w * 0.42 : w * 0.9, maxH = h * (s.ko ? 0.82 : 0.72);
  const lw = Math.max(4, Math.round(Math.min(maxW, maxH * ar))), lh = Math.max(4, Math.round(lw / ar));
  // 작은 간판 칸(256×64)에서도 글자를 재려면 크게 그려 두고 줄여 붙임
  const S = 4;
  const { c, g: lg } = logoCanvas(im, lw * S, lh * S, s);
  const W = lw * S, H = lh * S;
  for (const e of s.edits) {
    if (e.t === 'swap') {
      const A = inkBox(lg, W, H, e.a[0] * W, e.a[1] * W, 0, H), B = inkBox(lg, W, H, e.b[0] * W, e.b[1] * W, 0, H);
      if (!A || !B) continue;
      const ca = document.createElement('canvas'); ca.width = A.w; ca.height = A.h; ca.getContext('2d')!.drawImage(c, A.x, A.y, A.w, A.h, 0, 0, A.w, A.h);
      const cb = document.createElement('canvas'); cb.width = B.w; cb.height = B.h; cb.getContext('2d')!.drawImage(c, B.x, B.y, B.w, B.h, 0, 0, B.w, B.h);
      lg.clearRect(A.x - 1, A.y - 1, A.w + 2, A.h + 2); lg.clearRect(B.x - 1, B.y - 1, B.w + 2, B.h + 2);
      // 바닥선 맞춰 서로 자리에 (너비가 다르면 가운데)
      lg.drawImage(cb, A.x + (A.w - B.w) / 2, A.y + A.h - B.h);
      lg.drawImage(ca, B.x + (B.w - A.w) / 2, B.y + B.h - A.h);
    } else if (e.t === 'copy') {
      const b0 = (e.band?.[0] ?? 0) * H, b1 = (e.band?.[1] ?? 1) * H;
      const F = inkBox(lg, W, H, e.from[0] * W, e.from[1] * W, b0, b1), T = inkBox(lg, W, H, e.to[0] * W, e.to[1] * W, b0, b1);
      if (!F || !T) continue;
      const cf = document.createElement('canvas'); cf.width = F.w; cf.height = F.h; cf.getContext('2d')!.drawImage(c, F.x, F.y, F.w, F.h, 0, 0, F.w, F.h);
      lg.clearRect(T.x - 1, T.y - 1, T.w + 2, T.h + 2);
      lg.drawImage(cf, T.x + (T.w - F.w) / 2, T.y + T.h - F.h);
    } else {
      const b0 = (e.band?.[0] ?? 0) * H, b1 = (e.band?.[1] ?? 1) * H;
      const B = inkBox(lg, W, H, e.x[0] * W, e.x[1] * W, b0, b1);
      if (!B) continue;
      lg.clearRect(B.x - 2, B.y - 2, B.w + 4, B.h + 4);
      fitGlyphs(lg, e.text, B.x, B.y, B.w, B.h, s.tint ?? B.col, e.italic, e.font);
    }
  }
  const lx = s.ko ? x + w * 0.04 : x + (w - lw) / 2, ly = y + (h - lh) / 2;
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, lx, ly, lw, lh);
  if (s.ko) {
    const tx = lx + lw + w * 0.04, tw = x + w - tx - w * 0.04;
    g.fillStyle = s.koColor ?? '#222';
    g.font = `bold ${Math.round(h * 0.56)}px ${FONT_KO}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const mw = g.measureText(s.ko).width;
    g.translate(tx + tw / 2, y + h * 0.54);
    g.scale(Math.min(1, tw / mw), 1);
    g.fillText(s.ko, 0, 0);
  }
  g.restore();
  return true;
}

const hashS = (t: string) => { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/**
 * 손으로 정한 편집이 없는 로고 (지도 브랜드 1천여 개 중 공용 로고가 있는 것): 자동으로 살짝 바꿈
 *  · 글자가 4개 이상 떨어져 있으면 가운데 쪽 이웃 두 글자를 서로 바꿈 (로고 글꼴 그대로)
 *  · 아니면 상징(정사각에 가까움)은 좌우 뒤집기, 글자 덩어리는 색을 조금 돌리고 살짝 넓게
 *  옆에 패러디 이름(text)을 씀 (로고가 정사각에 가까울 때)
 */
/** 자동 편집 결정 (로고 폭 대비 x 범위, 0~1): 해상도와 상관없이 한 번 정해 둔 것 (logoEdits.ts, scripts/seoul/logo-edits.mjs 가 기준 해상도에서 만듦) */
//  ab / bb: 글자 잉크 상자 [x, y, w, h] (로고 폭·높이 대비 0~1) — 기준 해상도에서 잰 것. 그릴 때 다시 재지 않음 (재면 그림 해상도에 따라 글자가 몇 px 움직임)
export type Box4 = [number, number, number, number];
export type AutoEdit = { k: 'swap'; a: [number, number]; b: [number, number]; ab?: Box4; bb?: Box4 } | { k: 'flip'; a: [number, number]; ab?: Box4 } | { k: 'hue' };
const fbox = (q: { x: number; y: number; w: number; h: number }, W: number, H: number): Box4 => [q.x / W, q.y / H, q.w / W, q.h / H].map((v) => Math.round(v * 1e5) / 1e5) as Box4;
const pbox = (b: Box4, W: number, H: number) => { const x = Math.round(b[0] * W), y = Math.round(b[1] * H); return { x, y, w: Math.max(1, Math.round((b[0] + b[2]) * W) - x), h: Math.max(1, Math.round((b[1] + b[3]) * H) - y) }; };

/** 글자 기둥을 나눠 어떤 편집을 할지 정함 (기준 해상도의 로고 캔버스에서만 부름 — 그리는 크기마다 다시 정하면 크기에 따라 결과가 달라짐) */
export function decideAutoEdit(lg: CanvasRenderingContext2D, W: number, H: number, file: string): AutoEdit {
  const d = lg.getImageData(0, 0, W, H).data;
  const col = new Uint8Array(W);
  for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) if (d[(yy * W + xx) * 4 + 3] > 90) col[xx] = 1;
  const runs: [number, number][] = [];
  let st = -1;
  for (let xx = 0; xx <= W; xx++) { const on = xx < W && col[xx]; if (on && st < 0) st = xx; if (!on && st >= 0) { if (xx - st > W * 0.015) runs.push([st, xx]); st = -1; } }
  const hs = hashS(file);
  if (runs.length >= 4) {
    const cand: number[] = [];
    for (let i = runs.length === 3 ? 0 : 1; i + 1 < runs.length - (runs.length >= 5 ? 1 : 0); i++) {
      const a = runs[i][1] - runs[i][0], b = runs[i + 1][1] - runs[i + 1][0];
      if (Math.max(a, b) / Math.min(a, b) < 1.6) cand.push(i);
    }
    if (cand.length) {
      const i = cand[hs % cand.length];
      const A = inkBox(lg, W, H, runs[i][0], runs[i][1], 0, H), B = inkBox(lg, W, H, runs[i + 1][0], runs[i + 1][1], 0, H);
      if (A && B && Math.abs(A.h - B.h) < H * 0.25) return { k: 'swap', a: [runs[i][0] / W, runs[i][1] / W], b: [runs[i + 1][0] / W, runs[i + 1][1] / W], ab: fbox(A, W, H), bb: fbox(B, W, H) };
    }
  }
  if (runs.length >= 2) {
    // 좁은 글자 하나를 제자리에서 좌우 뒤집기 (K → ꓘ 같은 느낌) — 뒤집어도 같아 보이는 글자(A·O·H…)는 빼고, 가장 달라지는 것
    let bi = -1, bestAsym = 0.18;
    for (let i = 0; i < runs.length; i++) {
      const rw = runs[i][1] - runs[i][0];
      if (rw > W * 0.3 || rw < W * 0.03) continue;
      const dd = lg.getImageData(runs[i][0], 0, rw, H).data;
      let diff = 0, ink = 0;
      for (let yy = 0; yy < H; yy += 2) for (let xx = 0; xx < rw; xx += 2) {
        const a = dd[(yy * rw + xx) * 4 + 3] > 90, b = dd[(yy * rw + (rw - 1 - xx)) * 4 + 3] > 90;
        if (a) ink++; if (a !== b) diff++;
      }
      const asym = ink ? diff / ink : 0;
      if (asym > bestAsym) { bestAsym = asym; bi = i; }
    }
    const F = bi >= 0 ? inkBox(lg, W, H, runs[bi][0], runs[bi][1], 0, H) : null;
    if (F) return { k: 'flip', a: [runs[bi][0] / W, runs[bi][1] / W], ab: fbox(F, W, H) };
  }
  return { k: 'hue' };
}

/** 기준 해상도 (긴 변 px): 자동 편집 결정을 이 크기의 로고 캔버스에서 내림 */
export const AUTO_EDIT_REF = 1024;
/** 결정이 없는 로고(새로 넣은 것): 기준 해상도에서 한 번 정해 기억 (그리는 크기와 상관없음) */
const liveEdits = new Map<string, AutoEdit>();
function editFor(file: string, im: LogoImg): AutoEdit {
  const e = LOGO_EDITS[file] ?? liveEdits.get(file);
  if (e) return e;
  const ar = im.naturalWidth / im.naturalHeight;
  const W = ar >= 1 ? AUTO_EDIT_REF : Math.round(AUTO_EDIT_REF * ar), H = ar >= 1 ? Math.round(AUTO_EDIT_REF / ar) : AUTO_EDIT_REF;
  const { g } = logoCanvas(im, W, H, { file, bg: '#fff', edits: [] });
  const r = decideAutoEdit(g, W, H, file); liveEdits.set(file, r); return r;
}
/** 기준 해상도에서 결정 내보내기 (scripts/seoul/logo-edits.mjs 용) */
export function exportAutoEdits(files: string[]) {
  const out: Record<string, AutoEdit> = {};
  for (const f of files) { const im = imgs.get(f); if (!im || !im.naturalWidth) continue; liveEdits.delete(f); const save = LOGO_EDITS[f]; delete LOGO_EDITS[f]; out[f] = editFor(f, im); if (save) LOGO_EDITS[f] = save; }
  return out;
}
export function logosReady(files: string[]) { return files.filter((f) => imgs.get(f)?.naturalWidth).length; }

/**
 * 손으로 정한 편집이 없는 로고 (지도 브랜드 1천여 개 중 공용 로고가 있는 것): 자동으로 살짝 바꿈
 *  · 글자가 4개 이상 떨어져 있으면 가운데 쪽 이웃 두 글자를 서로 바꿈 (로고 글꼴 그대로)
 *  · 아니면 상징(정사각에 가까움)은 좌우 뒤집기, 글자 덩어리는 색을 조금 돌리고 살짝 넓게
 *  옆에 패러디 이름(text)을 씀 (로고가 정사각에 가까울 때)
 *  어떤 편집을 할지는 기준 해상도에서 정해 둔 것(logoEdits.ts)을 씀 — 그리는 크기·받은 그림(낱장/묶음)과 상관없이 같은 편집 (2026-12-10 총괄)
 */
export function drawAutoLogoSign(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, file: string, text: string, fg = '#222'): boolean {
  const im = imgs.get(file);
  if (!im || !im.naturalWidth || !im.naturalHeight) return false;
  const ar = im.naturalWidth / im.naturalHeight;
  const wide = ar >= 2.2;
  const maxW = wide ? w * 0.88 : w * 0.36, maxH = h * (wide ? 0.7 : 0.84);
  const lw = Math.max(4, Math.round(Math.min(maxW, maxH * ar))), lh = Math.max(4, Math.round(lw / ar));
  const S = 4, W = lw * S, H = lh * S;
  const spec: LogoSign = { file, bg: '#fff', edits: [] };
  const { c, g: lg } = logoCanvas(im, W, H, spec);
  const d = lg.getImageData(0, 0, W, H).data;
  let lum = 0, nInk = 0;
  for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 90) { lum += (0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]) / 255; nInk++; }
  if (!nInk) return false;
  lum /= nInk;
  const ed = editFor(file, im);
  let out: HTMLCanvasElement = c;
  let done = false;
  if (ed.k === 'swap') {
    const A = ed.ab ? pbox(ed.ab, W, H) : inkBox(lg, W, H, ed.a[0] * W, ed.a[1] * W, 0, H), B = ed.bb ? pbox(ed.bb, W, H) : inkBox(lg, W, H, ed.b[0] * W, ed.b[1] * W, 0, H);
    if (A && B) {
      const ca = document.createElement('canvas'); ca.width = A.w; ca.height = A.h; ca.getContext('2d')!.drawImage(c, A.x, A.y, A.w, A.h, 0, 0, A.w, A.h);
      const cb = document.createElement('canvas'); cb.width = B.w; cb.height = B.h; cb.getContext('2d')!.drawImage(c, B.x, B.y, B.w, B.h, 0, 0, B.w, B.h);
      lg.clearRect(A.x - 1, A.y - 1, A.w + 2, A.h + 2); lg.clearRect(B.x - 1, B.y - 1, B.w + 2, B.h + 2);
      // 두 글자 자리를 통째로 바꿔 (왼쪽 끝부터 이어서)
      lg.drawImage(cb, A.x, A.y + A.h - B.h);
      lg.drawImage(ca, A.x + B.w + (B.x - (A.x + A.w)), B.y + B.h - A.h);
      done = true;
    }
  } else if (ed.k === 'flip') {
    const A = ed.ab ? pbox(ed.ab, W, H) : inkBox(lg, W, H, ed.a[0] * W, ed.a[1] * W, 0, H);
    if (A) {
      const ca = document.createElement('canvas'); ca.width = A.w; ca.height = A.h;
      const cg = ca.getContext('2d')!; cg.translate(A.w, 0); cg.scale(-1, 1); cg.drawImage(c, A.x, A.y, A.w, A.h, 0, 0, A.w, A.h);
      lg.clearRect(A.x - 1, A.y - 1, A.w + 2, A.h + 2);
      lg.drawImage(ca, A.x, A.y);
      done = true;
    }
  }
  if (!done) {
    const o = document.createElement('canvas'); o.width = W; o.height = H;
    const og = o.getContext('2d')!;
    // 글자를 못 나누는 로고: 뒤집지 않고 색만 조금 돌림 (옆 패러디 이름이 바뀐 곳)
    og.filter = 'hue-rotate(28deg) saturate(1.1)';
    if (ar < 1.6) og.drawImage(c, 0, 0);
    else og.drawImage(c, W * 0.04, 0, W * 0.92, H);
    out = o;
  }
  const bg = lum > 0.75 ? '#1d1e21' : '#ffffff';
  g.save();
  g.fillStyle = bg; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x, y, w, 2); g.fillRect(x, y + h - 2, w, 2);
  const lx = wide ? x + (w - lw) / 2 : x + w * 0.04, ly = y + (h - lh) / 2;
  g.imageSmoothingQuality = 'high';
  g.drawImage(out, lx, ly, lw, lh);
  if (!wide) {
    const tx = lx + lw + w * 0.04, tw = x + w - tx - w * 0.04;
    const dom = inkBox(lg, W, H, 0, W, 0, H);
    g.fillStyle = bg === '#ffffff' ? (dom && lumOf(dom.col) < 0.8 ? dom.col : fg) : '#ffffff';
    g.font = `bold ${Math.round(h * 0.5)}px ${FONT_KO}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const mw = g.measureText(text).width;
    g.translate(tx + tw / 2, y + h * 0.54);
    g.scale(Math.min(1, tw / mw), 1);
    g.fillText(text, 0, 0);
  }
  g.restore();
  return true;
}
function lumOf(rgb: string) { const m = rgb.match(/\d+/g)!.map(Number); return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255; }
