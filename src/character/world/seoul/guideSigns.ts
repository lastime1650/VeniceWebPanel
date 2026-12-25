/**
 * 실제 서울 도로안내표지 (방향표지) — 내용은 국토교통부 「전국도로안내표지표준데이터」(data.go.kr 15028193)의 실제 표지,
 * 모양은 「도로표지 제작·설치 및 관리지침」(국토교통부예규 제369호) 별표 1·9·22·23·25 와 실제 사진 기준:
 *
 *  A. 방향표지 (대부분): 진행 방향마다 판 하나 (왼쪽 03 · 앞 01 · 오른쪽 02 순서로 나란히)
 *     판 = 한글 지명(H) + 그 아래 영문(대문자 0.6H, Helvetica형 굵게) + 화살표 (좌·우는 아래, 앞은 지명 왼쪽 ↑)
 *     앞 판은 원거리 지명 위, 근거리 지명 아래. 테두리 흰색 0.05H, 모서리 둥글게 (별표 1)
 *     색과 형식은 국토교통부 표지 관리번호별 설치 사진 판독값을 따른다.
 *  B. 도로명 방향표지 (좌·우 원거리 칸이 같은 도로 이름일 때): 위 녹색 띠(← 지명 | ↑ 지명 | 지명 →) + 아래 청색 판(교차 도로명 + 영문, 양쪽 ‹ ›) (별표 22)
 *  지점명표지: 녹색 작은 판 (교차로 이름) — 본판 위
 *
 * 한길체는 공개 글꼴이 아니라서 맑은 고딕 굵게를 별표 23 비율(글자 높이 H, 글자 칸 0.85H, 자간 0.1H)에 맞춰 늘이고 줄여 씀.
 */
import { signFixOf } from './replica';
import { guideFitting } from './guidePlacement';
import * as THREE from 'three';
import { signEnglish } from './romanize';
import { shieldImage, type RouteTag } from './routes';

export type GuideDir = [number, string, string, string]; // 방향 코드(1 앞, 2 오른쪽, 3 왼쪽), 원거리, 근거리1, 근거리2
export interface GuideSignRec { layout?:string; bands?:[string,string]; metres?:number; singleArm?:boolean; place?:string; english?:Record<string,string>; id: string; lat: number; lon: number; road: string; drc: string; knd: string; y: number; d: GuideDir[] }
export interface GuideSign extends GuideSignRec { x: number; z: number }

let all: GuideSign[] | null = null;
let loading: Promise<void> | null = null;
/** 한 번만 읽기 (public/road-signs/seoul-guide.json) */
export function loadGuideSigns(toLocal: (lat: number, lon: number) => { x: number; z: number }) {
  if (!loading) {
    loading=Promise.all([
      fetch('/road-signs/seoul-guide.json').then(r=>r.json()),
      fetch('/seoul-traffic/guide-v1.json').then(r=>r.json())
    ]).then(([j,checked]:[{signs:GuideSignRec[]},Record<string,Pick<GuideSignRec,'layout'|'bands'|'metres'|'singleArm'|'place'|'english'>>])=>{
      all=j.signs.filter(s=>checked[s.id]?.layout).map(s=>({...s,...checked[s.id],...toLocal(s.lat,s.lon)}));
    }).catch(e=>{console.warn('Traffic guide record unavailable',e);all=[]});
  }
  return loading;
}
export function guideSignsIn(x0: number, z0: number, x1: number, z1: number): GuideSign[] {
  if (!all) return [];
  // 복제 구역에서 거리뷰로 자리를 고친 표지는 고친 자리로
  return all.map((s) => { const f = signFixOf(s.id); return f ? { ...s, x: f.x, z: f.z } : s; }).filter((s) => s.x >= x0 && s.x < x1 && s.z >= z0 && s.z < z1);
}

// ── 색 (반사지 녹색·청색, 사진 기준)
export const SIGN_GREEN = '#0b744a';
export const SIGN_BLUE = '#1a4ea3';
const WHITE = '#ffffff';

const PX = 240; // 1m 당 픽셀
const KO_FONT = (px: number) => `bold ${px}px "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
const EN_FONT = (px: number) => `bold ${px}px Arial, Helvetica, sans-serif`;

// 맑은 고딕 굵게: 글자 높이(잉크) / 글꼴 크기
let koInk = 0.86, enCap = 0.716;
function measureInk(g: CanvasRenderingContext2D) {
  g.font = KO_FONT(100);
  const m = g.measureText('한');
  const h = (m.actualBoundingBoxAscent || 0) + (m.actualBoundingBoxDescent || 0);
  if (h > 10) koInk = h / 100;
  g.font = EN_FONT(100);
  const e = g.measureText('H');
  if (e.actualBoundingBoxAscent > 10) enCap = e.actualBoundingBoxAscent / 100;
}

/** 한글·영문 섞인 이름을 덩어리로: 한글은 글자 칸, 영문·숫자(IC, 1, 2가)는 한 덩어리 */
const runs = (t: string) => t.match(/[A-Za-z0-9.&·\-]+|[^A-Za-z0-9.&·\-]/g) ?? [];
const latinW = (r: string, H: number) => r.length * 0.48 * H;     // 한길체 영문 대문자 칸 약 0.4~0.5H (높이 0.8H로 씀)
/** 한글 줄 폭 (m) — 글자 칸 0.85H + 자간 0.1H */
const koWidth = (t: string, H: number) => { const rs = runs(t); return rs.reduce((a, r) => a + (/^[A-Za-z0-9]/.test(r) ? latinW(r, H) : 0.85 * H), 0) + Math.max(0, rs.length - 1) * 0.1 * H; };
function enWidth(g: CanvasRenderingContext2D, t: string, H: number) { g.font = EN_FONT((0.6 * H * PX) / enCap); return (g.measureText(t).width * 0.92) / PX; }

/** 한글 (x 왼쪽, yTop 위, m 단위) — 칸마다 글자를 맞춰 그림. maxW 넘으면 가로로 줄임 */
function drawKo(g: CanvasRenderingContext2D, t: string, x: number, yTop: number, H: number, maxW = 99) {
  const chars = runs(t); const w = koWidth(t, H), sc = Math.min(1, maxW / w);
  const fpx = (H * PX) / koInk;
  g.font = KO_FONT(fpx); g.textBaseline = 'alphabetic'; g.textAlign = 'center';
  const m0 = g.measureText('한'); const desc = m0.actualBoundingBoxDescent || 0;
  let cx = x;
  for (const ch of chars) {
    if (/^[A-Za-z0-9]/.test(ch)) {
      // 영문·숫자 덩어리: 대문자 높이 0.8H, 한글 아래선에 맞춤
      const cw = latinW(ch, H) * sc;
      g.font = EN_FONT((0.8 * H * PX) / enCap);
      const mw = g.measureText(ch).width;
      g.save(); g.translate((cx + cw / 2) * PX, (yTop + H * 0.9) * PX); g.scale(Math.min((cw * PX) / Math.max(1, mw), 1.0), 1); g.fillText(ch, 0, 0); g.restore();
      g.font = KO_FONT(fpx);
      cx += cw + 0.1 * H * sc;
      continue;
    }
    const cw = 0.85 * H * sc;
    const mw = g.measureText(ch).width;
    const sx = Math.min((cw * PX) / Math.max(1, mw), 1.0);   // 글자 칸(0.85H)에 맞춰 장체로
    g.save(); g.translate((cx + cw / 2) * PX, (yTop + H) * PX - desc); g.scale(sx, 1); g.fillText(ch, 0, 0); g.restore();
    cx += cw + 0.1 * H * sc;
  }
  return w * sc;
}
/** 영문 (대문자 높이 0.6H, 장체 90%) */
function drawEn(g: CanvasRenderingContext2D, t: string, x: number, yTop: number, H: number, align: 'l' | 'c' | 'r', maxW = 99) {
  const fpx = (0.6 * H * PX) / enCap;
  g.font = EN_FONT(fpx); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  const w = (g.measureText(t).width * 0.92) / PX, sc = Math.min(0.92, (0.92 * maxW) / Math.max(w, 1e-3));
  const rw = (g.measureText(t).width * sc) / PX;
  const x0 = align === 'l' ? x : align === 'c' ? x - rw / 2 : x - rw;
  g.save(); g.translate(x0 * PX, (yTop + 0.6 * H) * PX); g.scale(sc, 1); g.fillText(t, 0, 0); g.restore();
  return rw;
}
function rrect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  rrect4(g, x, y, w, h, r, r, r, r);
}
/** 4개 귀퉁이 반경을 개별 지정하는 둥근 사각형 (B형 도로명표지 상단 녹색 띠 외곽 정합용) */
function rrect4(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, tl: number, tr: number, br: number, bl: number) {
  x *= PX; y *= PX; w *= PX; h *= PX;
  tl = Math.min(tl * PX, w / 2, h / 2); tr = Math.min(tr * PX, w / 2, h / 2);
  br = Math.min(br * PX, w / 2, h / 2); bl = Math.min(bl * PX, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + tl, y);
  g.lineTo(x + w - tr, y); g.arcTo(x + w, y, x + w, y + tr, tr);
  g.lineTo(x + w, y + h - br); g.arcTo(x + w, y + h, x + w - br, y + h, br);
  g.lineTo(x + bl, y + h); g.arcTo(x, y + h, x, y + h - bl, bl);
  g.lineTo(x, y + tl); g.arcTo(x, y, x + tl, y, tl);
  g.closePath();
}
/** 국토교통부 예규 제369호 별표 24 표준 화살표 (안쪽 패인 barbed/notched 화살촉 + 굵은 줄기) */
function arrow(g: CanvasRenderingContext2D, x: number, y: number, ang: number, len: number, th: number) {
  const hl = Math.min(th * 2.55, len * 0.52);
  const hw = th * 2.85;
  const notch = hl * 0.24; // 별표 24 특유의 안쪽 패임(barb)
  g.save(); g.translate(x * PX, y * PX); g.rotate(ang); g.scale(PX, PX);
  g.beginPath();
  g.moveTo(0, -th / 2);
  g.lineTo(len - hl + notch, -th / 2);
  g.lineTo(len - hl, -hw / 2);
  g.lineTo(len, 0);
  g.lineTo(len - hl, hw / 2);
  g.lineTo(len - hl + notch, th / 2);
  g.lineTo(0, th / 2);
  g.closePath();
  g.fill(); g.restore();
}
/** ‹ › 모양 (도로명표지) */
function chevron(g: CanvasRenderingContext2D, x: number, yMid: number, h: number, left: boolean) {
  const w = h * 0.29, th = h * 0.117, s = left ? -1 : 1;
  g.beginPath();
  g.moveTo((x - s * w / 2) * PX, (yMid - h / 2) * PX); g.lineTo((x + s * w / 2) * PX, yMid * PX); g.lineTo((x - s * w / 2) * PX, (yMid + h / 2) * PX);
  g.lineTo((x - s * w / 2 - s * th) * PX, (yMid + h / 2) * PX); g.lineTo((x + s * w / 2 - s * th * 1.3) * PX, yMid * PX); g.lineTo((x - s * w / 2 - s * th) * PX, (yMid - h / 2) * PX);
  g.closePath(); g.fill();
}

/** 표지에 새길 노선번호 (별표 21): on = 지금 달리는 길, left/straight/right = 그쪽으로 가면 만나는 노선 */
export interface SignRoutes { on: RouteTag[]; left: RouteTag[]; straight: RouteTag[]; right: RouteTag[] }
/** 노선번호 그림 폭 (높이 h 일 때, m) */
function shieldW(tags: RouteTag[], h: number) { let w = 0; for (const t of tags) { const im = shieldImage(t); if (im) w += (h * im.naturalWidth) / im.naturalHeight + 0.06; } return w; }
/** 노선번호 그림 여러 개를 (x, yTop) 부터 가로로 */
function drawShields(g: CanvasRenderingContext2D, tags: RouteTag[], x: number, yTop: number, h: number) {
  let cx = x;
  for (const t of tags) { const im = shieldImage(t); if (!im) continue; const w = (h * im.naturalWidth) / im.naturalHeight; g.drawImage(im, cx * PX, yTop * PX, w * PX, h * PX); cx += w + 0.06; }
  return cx - x;
}

const clean = (t: string) => t.replace(/\s+/g, '').replace(/(전철|지하철)역$/, '역');
const prettyEng = (ko: string) => signEnglish(ko)
  .replace(/^Seoul([a-z])/, (_, c: string) => `Seoul ${c.toUpperCase()}`)
  .replace(/([a-z])(Intersection|Rotary|Office|Park|Bridge|Station|Tunnel)/g, '$1 $2');

export interface SignSplit { x0: number; x1: number; u0: number; u1: number }
export interface SignTex { tex: THREE.CanvasTexture; w: number; h: number; radius: number; splits?: SignSplit[] }

/** A road name is printed only when present on the recorded name panel. */
export function crossRoadOf(s: GuideSignRec):string|null{
  return s.layout==='B'?(s.bands?.[0]||s.bands?.[1]||null):null;
}
/** Single-board advance diagram. The printed legs, colour and any distance are
 * explicit evidence. There is no inferred straight-ahead or turning branch. */
function diagram(c:HTMLCanvasElement,g:CanvasRenderingContext2D,dirs:GuideDir[],s:GuideSignRec,R:SignRoutes):SignTex {
  const h=.24,step=.49,leg=.62,gap=.12;
  const labels=(n:number)=>[...new Set((dirs.find(d=>d[0]===n)?.slice(1) as string[]??[]).filter(Boolean).map(clean))];
  const top=labels(1),left=labels(3),right=labels(2);
  const need=(l:string[])=>Math.max(0,...l.map(n=>Math.max(koWidth(n,h),enWidth(g,prettyEng(n),h))));
  const sideW=Math.max(.75,Math.min(2.16,Math.max(need(left),need(right))));
  const w=2*(.17+sideW+gap+leg),yTop=.12+top.length*step;
  const sideH=Math.max(1,left.length,right.length)*step;
  const y=yTop+Math.max(.67,sideH/2+.12),H=y+Math.max(sideH/2+.13,.64);
  c.width=Math.round(w*PX);c.height=Math.round(H*PX);
  const cx=w*(left.length&&right.length?.5:left.length?.64:right.length?.36:.5);
  g.fillStyle=s.layout==='T'?SIGN_BLUE:SIGN_GREEN;rrect(g,0,0,w,H,.15);g.fill();
  g.strokeStyle=WHITE;g.lineWidth=.04*PX;rrect(g,.052,.052,w-.104,H-.104,.13);g.stroke();
  const block=(lines:string[],x:number,y0:number,width:number,align:'l'|'r'|'c')=>{
    for(const n of lines){
      const ww=Math.min(width,koWidth(n,h));
      g.fillStyle=WHITE;
      drawKo(g,n,x-(align==='l'?0:align==='r'?ww:ww/2),y0,h,width);
      drawEn(g,prettyEng(n),x,y0+h+.035,h,align,width);y0+=step;
    }
  };
  block(top,cx,.126,2*Math.min(cx,w-cx)-.32,'c');
  block(left,.15,y-left.length*step/2,sideW,'l');block(right,w-.15,y-right.length*step/2,sideW,'r');
  g.fillStyle=WHITE;
  const base=y+.24;
  g.fillRect((cx-.05)*PX,y*PX,.1*PX,.245*PX);
  if(top.length)arrow(g,cx,y+.012,-Math.PI/2,y-yTop-.024,.1);
  if(left.length)arrow(g,cx,y,Math.PI,cx-sideW-.23,.1);
  if(right.length)arrow(g,cx,y,0,w-cx-sideW-.23,.1);
  if(s.metres)drawEn(g,s.metres+'m',cx,base+.054,.31,'c',.96);
  const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=8;
  return {tex,w,h:H,radius:.15};
}


/** 방향표지 그림 (A형 또는 도로명 B형). crossRoad 가 있으면 B형 */
export function guideSignTexture(s: GuideSignRec, crossRoad: string | null, rt?: SignRoutes): SignTex {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  measureInk(g);
  const green=s.layout==='g', fittings=green?guideFitting(s.id):undefined;
  const R = rt ?? { on: [], left: [], straight: [], right: [] };
  const order = [3, 1, 2];
  const dirs = order.map((k) => s.d.find((d) => d[0] === k)).filter((d): d is GuideDir => !!d);
  if(s.layout==='J'||s.layout==='T')return diagram(c,g,dirs,s,R);
  if(crossRoad)return roadNameSign(c,g,dirs,crossRoad,R,s);
  // ── A형: 판 나란히
  const H = 0.3, pad = 0.42 * H, gap = 0.04;
  const names = (d: GuideDir) => {
    const list = [d[1],d[2],d[3]].filter(Boolean).map(clean);
    return [...new Set(list)];
  };
  const lineH = H + 0.18 * H + 0.6 * H;      // 한글 + 틈 + 영문
  const english=(name:string)=>s.english?.[name]||prettyEng(name);
  const panels = dirs.map((d) => {
    const ns = names(d);
    const tw = Math.max(...ns.map((n) => Math.max(koWidth(n, H), enWidth(g, english(n), H))), 1.2 * H);
    const straight = d[0] === 1;
    const tags = (d[0] === 3 ? R.left : d[0] === 2 ? R.right : R.straight).slice(0, 2);
    const SH = 0.75 * H;                                        // 노선번호 그림 높이
    const sw = shieldW(tags, SH);
    const arrowW = straight ? Math.max(0.75 * H, sw + 0.1 * H) : 0;
    const contentH = ns.length * lineH + (ns.length - 1) * 0.3 * H + (straight ? (tags.length ? SH + 0.2 * H : 0) : 0.95 * H);
    const tw2 = Math.max(Math.min(tw, 2.6), straight ? 0 : 1.7 * H + sw + 0.15 * H);
    return { d, ns, w: tw2 + arrowW + 2 * pad, contentH, straight, tw: tw2, tags, sw, SH };
  });
  const PH = Math.max(...panels.map((p) => p.contentH)) + 2 * pad;
  const W = panels.reduce((a, p) => a + p.w, 0) + gap * (panels.length - 1);
  const radA = .05;
  c.width = Math.ceil(W * PX); c.height = Math.ceil(PH * PX);
  // 배경 투명 유지 (회색 사각 귀퉁이·분할틈 막힘 원천 제거 → 3D 분할 둥근판 메쉬와 100% 정합)
  g.clearRect(0, 0, c.width, c.height);
  const splits: SignSplit[] = [];
  let x = 0;
  for (const p of panels) {
    splits.push({ x0: x, x1: x + p.w, u0: x / W, u1: (x + p.w) / W });
    g.fillStyle = green ? SIGN_GREEN : SIGN_BLUE; rrect(g, x, 0, p.w, PH, radA); g.fill();
    g.strokeStyle = WHITE; g.lineWidth = 0.015 * PX; rrect(g, x + .025, .025, p.w - .05, PH - .05, radA * .70); g.stroke();
    g.fillStyle = WHITE;
    const tx = x + pad + (p.straight ? Math.max(0.75 * H, p.sw + 0.1 * H) : 0);
    let y = pad + (PH - 2 * pad - p.contentH) / 2;
    const labels=p.straight && fittings?.straightLabels && p.ns.length===2 ? fittings.straightLabels : p.ns;
    for (const n of labels) {
      // 좌 판은 왼쪽 맞춤, 우 판은 오른쪽 맞춤, 앞 판은 가운데
      const kw = Math.min(koWidth(n, H), p.tw);
      const kx = p.d[0] === 2 ? tx + p.tw - kw : p.d[0] === 3 ? tx : tx + (p.tw - kw) / 2;
      drawKo(g, n, kx, y, H, p.tw);
      const ea = p.d[0] === 2 ? 'r' : p.d[0] === 3 ? 'l' : 'c';
      drawEn(g, english(n), ea === 'l' ? tx : ea === 'r' ? tx + p.tw : tx + p.tw / 2, y + H + 0.18 * H, H, ea, p.tw);
      y += lineH + 0.3 * H;
    }
    if (p.straight) {
      const top = pad + (PH - 2 * pad - p.contentH) / 2, bot = top + p.contentH;
      // 앞 방향 노선번호: 화살표 위 (사진: ③ 성남)
      let atop = top;
      const column=fittings?.ahead;
      if(column?.length){
        const size=Math.min(.218,(bot-top)*.25), x0=x+pad-.03;
        drawShields(g,column.slice(0,1),x0,top,size);
        atop=top+size+.044;
        if(column.length>1)drawShields(g,column.slice(1),x0,bot-size,size);
      }
      if (p.tags.length) { drawShields(g, p.tags, x + pad, top, p.SH); atop = top + p.SH + 0.2 * H; }
      const colW = Math.max(0.75 * H, p.sw + 0.1 * H);
      const end=column&&column.length>1?bot-.24:bot;
      const alen = Math.max(Math.min(end - atop, 2.35 * H),column?.length ? .28 : 1.35 * H);
      arrow(g, x + pad + colW / 2 - 0.05 * H, end, -Math.PI / 2, alen, 0.2 * H);
    } else {
      const ay = PH - pad - 0.38 * H, al = Math.min(3.1*H,Math.max(1.75*H,.72*(p.tw-p.sw)));
      const sides=p.d[0]===3?fittings?.left:fittings?.turn;
      if(sides?.length){
        const sh=Math.min(.22,p.tw*.21), edge=shieldW(sides,sh);
        const length=Math.min(al,p.tw-edge);
        const left=x+pad+(p.tw-edge-length)*.5;
        const tagBefore=p.d[0]===3||sides.length===2;
        let ax=left;
        if(tagBefore)ax+=drawShields(g,sides.slice(0,1),left,ay-sh/2,sh);
        const reverse=p.d[0]===3;
        arrow(g,ax+(reverse?length:0),ay,reverse?Math.PI:0,length,.2*H);
        if(!tagBefore||sides.length>1)drawShields(g,sides.slice(-1),ax+length+.05,ay-sh/2,sh);
        x+=p.w+gap;continue;
      }
      // 좌·우 노선번호: 화살표 옆 (사진: ← (92) / (92) →)
      if (p.d[0] === 3) { arrow(g, x + pad + al, ay, Math.PI, al, 0.2 * H); if (p.tags.length) drawShields(g, p.tags, x + pad + al + 0.15 * H, ay - p.SH / 2, p.SH); }
      else { arrow(g, x + p.w - pad - al, ay, 0, al, 0.2 * H); if (p.tags.length) drawShields(g, p.tags, x + p.w - pad - al - 0.15 * H - p.sw, ay - p.SH / 2, p.SH); }
    }
    x += p.w + gap;
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return { tex, w: W, h: PH, radius: radA, splits };
}

/** 도로명 방향표지 (별표 22): 위 녹색 띠 420mm(글자 210mm) + 아래 청색 판 874mm(도로명 330mm, ‹ › 500mm) */
function roadNameSign(c: HTMLCanvasElement, g: CanvasRenderingContext2D, dirs: GuideDir[], road: string, R: SignRoutes, s:GuideSignRec): SignTex {
  const B = 0.04, SH = 0.42, MH = 0.874, Hs = 0.21, Hm = 0.33, radOut = 0.15;
  const cells = dirs.map((d) => ({ code: d[0], name: clean(d[2] || d[3] || d[1]) })).filter((c2) => c2.name && c2.name !== road);
  const cellW = cells.map((c2) => 0.06 + 0.2 + 0.08 + koWidth(c2.name, Hs) + 0.12);
  const eng = prettyEng(road);
  const crossTags = R.left.filter((t) => R.right.includes(t)).length ? R.left.filter((t) => R.right.includes(t)) : [...R.left, ...R.right];
  const cTags = [...new Set(crossTags)].slice(0, 2), cSH = Hm * 0.95, cSW = shieldW(cTags, cSH);
  const split=!!(s.bands?.[0]&&s.bands[1]&&s.bands[0]!==s.bands[1]);
  const inset=dirs.length>=3?.4:.3;
  const mainW=split?Math.max(...s.bands!.map(n=>koWidth(n,Hm)+inset+.58))*2:
    koWidth(road,Hm)+cSW+(cSW?.1:0)+2*(inset+.24)+.4;
  const W=Math.max(mainW,cellW.reduce((a,b)=>a+b,0)+2*B+.03*Math.max(0,cells.length-1),2.6);
  const Ht=B+SH+.026+MH+(s.metres?.32:0);
  c.width = Math.ceil(W * PX); c.height = Math.ceil(Ht * PX);
  g.clearRect(0, 0, c.width, c.height);
  // 판 전체 흰 둥근 외곽 테두리
  g.fillStyle = WHITE; rrect(g, 0, 0, W, Ht, radOut); g.fill();
  // 상단 녹색 띠: 좌측 끝 칸은 좌상단 r=0.11, 우측 끝 칸은 우상단 r=0.11, 내부 모서리는 0.022로 흰 외곽선과 완벽 정합!
  const sumW = cellW.reduce((a, b) => a + b, 0) || 1, k = (W - 2 * B - 0.026 * Math.max(0, cells.length - 1)) / sumW;
  let x = B;
  cells.forEach((c2, i) => {
    const w = cellW[i] * k;
    const isFirst = i === 0, isLast = i === cells.length - 1;
    g.fillStyle = SIGN_GREEN;
    rrect4(g, x, B, w, SH - B, isFirst ? 0.11 : 0.022, isLast ? 0.11 : 0.022, 0.022, 0.022);
    g.fill();
    g.fillStyle = WHITE;
    const ty = B + (SH - B - Hs) / 2, aw = 0.2;
    if (c2.code === 3) { arrow(g, x + 0.06 + aw, ty + Hs / 2, Math.PI, aw, 0.052); drawKo(g, c2.name, x + 0.06 + aw + 0.08, ty, Hs, w - 0.4); }
    else if (c2.code === 1) { arrow(g, x + 0.06 + aw / 2, ty + Hs, -Math.PI / 2, Hs, 0.052); drawKo(g, c2.name, x + 0.06 + aw + 0.08, ty, Hs, w - 0.4); }
    else { const kw = Math.min(koWidth(c2.name, Hs), w - 0.4); drawKo(g, c2.name, x + w - 0.06 - aw - 0.08 - kw, ty, Hs, w - 0.4); arrow(g, x + w - 0.06 - aw, ty + Hs / 2, 0, aw, 0.052); }
    x += w + 0.026;
  });
  // 하단 청색 본판: 하단 좌·우 모서리만 r=0.11, 상단 띠 접합 모서리는 0.022
  const my = B + SH + 0.026 - B;
  g.fillStyle = SIGN_BLUE;
  rrect4(g, B, my, W - 2 * B, MH, cells.length ? 0.022 : 0.11, cells.length ? 0.022 : 0.11, 0.11, 0.11);
  g.fill();
  g.fillStyle = WHITE;
  const by=my+(MH-(Hm+.08+.6*Hm))/2;
  const caption=(name:string,x:number,w:number)=>{
    const kw=Math.min(koWidth(name,Hm),w);
    drawKo(g,name,x-kw/2,by,Hm,w);drawEn(g,prettyEng(name),x,by+Hm+.08,Hm,'c',w);
  };
  if(split){
    g.fillRect((W/2-.014)*PX,my*PX,.028*PX,MH*PX);
    caption(s.bands![0],W*.25+(inset+.21)/2,W*.5-inset-.57);
    caption(s.bands![1],W*.75-(inset+.21)/2,W*.5-inset-.57);
  }else{
    const kw=Math.min(koWidth(road,Hm),W-2*(inset+.3)-cSW);
    if(cTags.length)drawShields(g,cTags,W/2-(kw+cSW+.1)/2,by+(Hm-cSH)/2,cSH);
    caption(road,W/2+(cSW?(cSW+.1)/2:0),W-2*(inset+.37)-cSW);
  }
  if(dirs.some(d=>d[0]===3))chevron(g,B+inset+.1,my+MH/2,.5,true);
  if(dirs.some(d=>d[0]===2))chevron(g,W-B-inset-.1,my+MH/2,.5,false);
  if(s.metres){
    g.fillStyle=SIGN_BLUE;rrect(g,B,my+MH+.019,W-2*B,.30,.06);g.fill();
    g.fillStyle=WHITE;drawEn(g,s.metres+'m',W/2,my+MH+.064,.30,'c',1.4);
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return { tex, w: W, h: Ht, radius: radOut };
}

/** 지점명표지 (녹색 작은 판, 한글만) */
export function plateTexture(name: string): SignTex {
  const c = document.createElement('canvas'); const g = c.getContext('2d')!; measureInk(g);
  const H = 0.25, pad = 0.12, rad = 0.055;
  const w = koWidth(name, H) + 2 * pad + 0.1, h = H + 2 * pad;
  c.width = Math.ceil(w * PX); c.height = Math.ceil(h * PX);
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = SIGN_GREEN; rrect(g, 0, 0, w, h, rad); g.fill();
  g.strokeStyle = WHITE; g.lineWidth = 0.02 * PX; rrect(g, 0.03, 0.03, w - 0.06, h - 0.06, rad * 0.78); g.stroke();
  g.fillStyle = WHITE; drawKo(g, name, pad + 0.05, pad, H);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return { tex, w, h, radius: rad };
}

/** 노선방향표지 (별표 21: 직진 노선을 본판 위에) — 청색 작은 판, 방위(동E·서W·남S·북N) + 노선번호 */
export function routeBoardTexture(tags: RouteTag[], fx: number, fz: number): SignTex | null {
  const list = tags.filter((t) => shieldImage(t)).slice(0, 2);
  if (!list.length) return null;
  const c = document.createElement('canvas'); const g = c.getContext('2d')!; measureInk(g);
  const SH = 0.5, pad = 0.07, dirH = 0.13, rad = 0.055;
  const sw = shieldW(list, SH);
  const w = Math.max(sw + 2 * pad, 0.62), h = dirH + 0.06 + SH + 2 * pad;
  c.width = Math.ceil(w * PX); c.height = Math.ceil(h * PX);
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = SIGN_BLUE; rrect(g, 0, 0, w, h, rad); g.fill();
  g.strokeStyle = WHITE; g.lineWidth = 0.015 * PX; rrect(g, 0.025, 0.025, w - 0.05, h - 0.05, rad * 0.78); g.stroke();
  // 방위: 진행 방향 (three.js -z 가 북)
  const dir = Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? ['동', 'E'] : ['서', 'W']) : (fz < 0 ? ['북', 'N'] : ['남', 'S']);
  g.fillStyle = WHITE;
  const kw = koWidth(dir[0], dirH);
  drawKo(g, dir[0], w / 2 - (kw + 0.02 + dirH * 0.5) / 2, pad, dirH);
  g.font = EN_FONT((dirH * PX) / enCap); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.fillText(dir[1], (w / 2 - (kw + 0.02 + dirH * 0.5) / 2 + kw + 0.02) * PX, (pad + dirH) * PX);
  drawShields(g, list, (w - sw + 0.06) / 2, pad + dirH + 0.06, SH);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return { tex, w, h, radius: rad };
}
