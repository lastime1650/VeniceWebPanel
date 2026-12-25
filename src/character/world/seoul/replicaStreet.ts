/**
 * 복제 구역 길가 시설 (public/replica/<구역>.json objects): 거리뷰 사진에서 읽은 것만, 사진에서 잰 자리(rv-locate / rv-ground)에
 *  · signalMast   차량 신호 기둥: 회색 기둥 + 가로 팔, 팔에 매단 신호등(가로 3·4구)·표지판 (사진 7번 60° 등)
 *  · pedSignal    보행 신호등: 회색 기둥 위 2단 상자(빨강 사람 / 초록 사람)
 *  · lamp         가로등: 회색 기둥, 끝이 휜 팔, 납작 LED 등
 *  · pole         CCTV·통신 기둥 (위에 카메라·상자)
 *  · wallSign     벽 끝 안내판 (상가 입구 회색 판, 지하철 연결통로 세로 판) — 2026-12-12
 *  · regSign      기둥에 단 규제·지시 표지 (sign: speed50 / noUturn / straightOnly / noPedCross / pedCross / text)
 *  · railing      파이프 난간 (선)            · bollards  볼라드 (점들)
 *  · flagPole     깃대 + 깃발 (태극기 등)       · figure    흰 사람·동물 조형 판 (모퉁이 화단)
 *  · cabinet      회색 신호제어함·분전함       · hedgeBed  화단 (화강석 테두리 + 다듬은 관목 덩어리)
 *  · busShelter   버스 정류장 지붕(유리 뒷벽·의자)
 *  · tree         사진에서 잰 나무 (줄기 자리 rv-locate, 높이 h) — 같은 자리 가로수 자료 나무는 streetTrees 에서 뺌
 *  · coolingTowers 냉각탑 묶음 + 철 울타리 + 현수막 (12번 지점 0/60°)
 * 재질: 금속·도장면은 단색 PBR(realSurface), 돌은 Poly Haven granite
 */
import * as THREE from 'three';
import { trafficPart } from './trafficSurfaces';
import { BUDGET } from '../../render/budget';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pbrMaterial, realSurface } from '../../render/realism';
import type { ReplicaObject } from './replica';
import { treeGeo, treeMaterials, treeVariantAt } from './trees';
import { coverMaterial, coverLidGeometry } from './coverMaterial';
import { treeAoHook } from './treeModels';
import { fixture, standardPlate } from './hdFacilities';
import { knownPlate, signHeight } from './trafficPlates';
let TM: THREE.Material[] | null = null;

type H = (x: number, z: number) => number;
const SIDE = 0.26;   // 인도 윗면

let M: ReturnType<typeof makeMats> | null = null;
let SHADE_GREEN: THREE.MeshStandardMaterial | null = null;
let CT_MAT: THREE.MeshStandardMaterial | null = null;   // 고정 그늘막 지붕 (사진 7번 60°: 짙은 초록)
// 흰 조형 판 외곽 (사진 4번 149°, 높이 1 기준 x·y)
const FIG_PTS: Record<string, [number, number][]> = {
  boy: [[-0.12, 0], [-0.03, 0], [-0.02, 0.4], [0.02, 0.4], [0.03, 0], [0.12, 0], [0.1, 0.45], [0.14, 0.6], [0.17, 0.45], [0.2, 0.46], [0.17, 0.7], [0.12, 0.78], [0.05, 0.8], [0.06, 0.84], [0.1, 0.9], [0.09, 0.96], [0.02, 1.0], [-0.08, 1.0], [-0.12, 0.97], [-0.17, 0.95], [-0.09, 0.93], [-0.1, 0.86], [-0.05, 0.81], [-0.12, 0.78], [-0.2, 0.8], [-0.32, 0.86], [-0.34, 0.83], [-0.22, 0.74], [-0.14, 0.7], [-0.13, 0.5], [-0.1, 0.45]],
  girl: [[-0.1, 0], [-0.03, 0], [-0.02, 0.38], [0.02, 0.38], [0.03, 0], [0.1, 0], [0.14, 0.42], [0.11, 0.5], [0.15, 0.45], [0.17, 0.47], [0.14, 0.72], [0.1, 0.78], [0.04, 0.8], [0.11, 0.82], [0.12, 0.92], [0.07, 0.99], [0, 1.0], [-0.07, 0.99], [-0.12, 0.92], [-0.11, 0.82], [-0.04, 0.8], [-0.1, 0.78], [-0.14, 0.72], [-0.17, 0.47], [-0.15, 0.45], [-0.11, 0.5], [-0.14, 0.42]],
};
// 판 위 검은 선 그림 (투명 바탕): 얼굴(눈·입), 옷 선, 말 갈기·눈
const figArtCache = new Map<string, THREE.Material>();
function figArt(kind: string, side: number) {
  const key = kind + side; const hit = figArtCache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = kind === 'horse' ? 512 : 256; c.height = 256; const g = c.getContext('2d')!;
  g.strokeStyle = '#4a4a4a'; g.fillStyle = '#4a4a4a'; g.lineWidth = 3; g.lineCap = 'round';
  const W = c.width, P = (x: number, y: number): [number, number] => kind === 'horse' ? [W / 2 + (x / 2.4) * W * side, 256 - (y / 1.5) * 256] : [W / 2 + (x / 0.8) * W * side, 256 - y * 256];
  const line = (pts: [number, number][]) => { g.beginPath(); pts.forEach(([x, y], k) => { const [u, v] = P(x, y); if (k) g.lineTo(u, v); else g.moveTo(u, v); }); g.stroke(); };
  const dot = (x: number, y: number, r = 3) => { const [u, v] = P(x, y); g.beginPath(); g.arc(u, v, r, 0, 7); g.fill(); };
  if (kind === 'boy') { line([[-0.1, 0.95], [0.08, 0.95]]); dot(-0.03, 0.89); dot(0.04, 0.89); line([[-0.02, 0.84], [0.03, 0.84]]); line([[-0.1, 0.77], [0, 0.74], [0.1, 0.77]]); line([[-0.12, 0.5], [0.12, 0.5]]); line([[0, 0.74], [0, 0.5]]); line([[-0.06, 0.45], [-0.06, 0.4]]); }
  else if (kind === 'girl') { line([[-0.1, 0.9], [0, 0.95], [0.1, 0.9]]); dot(-0.03, 0.88); dot(0.04, 0.88); line([[-0.02, 0.84], [0.03, 0.84]]); line([[-0.08, 0.77], [0, 0.74], [0.08, 0.77]]); line([[-0.12, 0.45], [0.12, 0.45]]); line([[-0.06, 0.62], [0.06, 0.62]]); }
  else { dot(0.82, 1.32, 4); line([[0.6, 1.36], [0.5, 1.2], [0.45, 1.02]]); line([[0.66, 1.38], [0.56, 1.2]]); line([[-0.6, 0.62], [-0.55, 0.9]]); line([[0.2, 0.62], [0.22, 0.95]]); line([[-0.95, 0.75], [-1.05, 0.4]]); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mt = new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.3, depthWrite: false, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 });
  figArtCache.set(key, mt); return mt;
}
function makeMats() {
  const grey = realSurface('#9a9ea2', 'metal') as THREE.MeshStandardMaterial; grey.roughness = 0.55;
  const darkGrey = realSurface('#5d6166', 'metal') as THREE.MeshStandardMaterial; darkGrey.roughness = 0.6;
  const black = new THREE.MeshStandardMaterial({ color: '#1d1f21', roughness: 0.6, metalness: 0.2 });
  const yellow = new THREE.MeshStandardMaterial({ color: '#e7b416', roughness: 0.5, metalness: 0.1 });
  const lampOn = (c: string, i = 1.6) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i, roughness: 0.3 });
  const lampOff = new THREE.MeshStandardMaterial({ color: '#2a2c2e', roughness: 0.35, metalness: 0.1 });
  const white = new THREE.MeshStandardMaterial({ color: '#f1f1ee', roughness: 0.55 });
  const steel = new THREE.MeshStandardMaterial({ color: '#cfd3d6', metalness: 0.9, roughness: 0.28 });
  const cabinet = realSurface('#b9b6ab', 'metal') as THREE.MeshStandardMaterial; cabinet.roughness = 0.6;
  const glass = new THREE.MeshPhysicalMaterial({ color: '#cfe3e6', roughness: 0.05, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
  const liftGlass = new THREE.MeshPhysicalMaterial({ color: '#7fb5a4', metalness: 0.1, roughness: 0.06, clearcoat: 1, transparent: true, opacity: 0.66, depthWrite: false, side: THREE.DoubleSide });
  const liftFrame = realSurface('#8fa79e', 'metal') as THREE.MeshStandardMaterial;
  const ledHead = new THREE.MeshStandardMaterial({ color: '#e9ecef', emissive: '#fff6e8', emissiveIntensity: 0.15, roughness: 0.4 });
  const granite = pbrMaterial('granite', 0.8, { tint: '#c9c7c2' });
  const hedge = new THREE.MeshStandardMaterial({ color: '#33502a', roughness: 0.95 });   // 관목 속 그늘 (잎 덩어리 사이로 보이는 곳)
  const redPaint = new THREE.MeshStandardMaterial({ color: '#c8262d', roughness: 0.5 }), orange = new THREE.MeshStandardMaterial({ color: '#f07a1e', roughness: 0.5 });
  const teal = new THREE.MeshStandardMaterial({ color: '#24524f', roughness: 0.6, side: THREE.DoubleSide }), pink = new THREE.MeshStandardMaterial({ color: '#e7a3b8', roughness: 0.6 });
  // 맑은 옅은 초록 유리 (2026-12-12 길 감사, B24 계단 우물 사진 oNGoaC 060·tY43cv 000: 안쪽 계단·난간이 비침) — glassWell glass: 'clear'
  const glassClear = new THREE.MeshPhysicalMaterial({ color: '#a9d3c2', metalness: 0.1, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
  const glassGreen = new THREE.MeshPhysicalMaterial({ color: '#16352c', metalness: 0, roughness: 0.2, envMapIntensity: 0.25, clearcoat: 0.3, transparent: true, opacity: 0.88, depthWrite: false, side: THREE.DoubleSide });
  const latticeWood = pbrMaterial('wood', 1.2, { tint: '#7f96cd', normalScale: 0.6 });   /* 2026-12-12 길 감사: 격자 가림막 살 색 = 사진 19:239 밝은 살 (78,72,69) ÷ 참나무 평균 — 벤치용 붉은 tint 를 같이 쓰면 분홍빛으로 보였음 (WALK-E-north f022) */
  const wood = pbrMaterial('wood', 1.2, { tint: '#a8abea', normalScale: 0.6 })   /* 2026-12-12: 진짜 나무 PBR (oak_veneer_01). 예전엔 화강석 결에 갈색을 칠해 주황 상자로 보였음. tint = 사진 22·169:060 벤치 살 색 (105,83,80) ÷ 참나무 평균, 선형 */, brown = new THREE.MeshStandardMaterial({ color: '#6a4a33', roughness: 0.8 }), darkBrown = realSurface('#4a3f38', 'metal') as THREE.MeshStandardMaterial; darkBrown.roughness = 0.7; const maroon = realSurface('#7c2620', 'metal') as THREE.MeshStandardMaterial; maroon.roughness = 0.6;
  const binGreen = new THREE.MeshStandardMaterial({ color: '#3d8a4e', roughness: 0.5 });
  const blueBin = new THREE.MeshStandardMaterial({ color: '#3a6fb0', roughness: 0.5 });
  const figureWhite = new THREE.MeshStandardMaterial({ color: '#f4f4f1', roughness: 0.5, emissive: '#ffffff', emissiveIntensity: 0.22 });   // 흰 조형 판 (사진: 그늘에서도 밝음)
  return { figureWhite, liftGlass, liftFrame, blueBin, binGreen, wood, latticeWood, brown, darkBrown, maroon, glassGreen, glassClear, redPaint, orange, teal, pink, grey, darkGrey, black, yellow, red: lampOn('#ff3826'), green: lampOn('#27e0a0'), amber: lampOn('#ffb52a'), lampOff, white, steel, cabinet, glass, ledHead, granite, hedge };
}

// Text specific to surveyed placards. Traffic signs use the common, verified catalogue.
const faceCache = new Map<string, THREE.Material>();
let CRATE: THREE.Material | undefined, CRATE_D: THREE.Material | undefined;
const SIGN_NUM: Record<string, string> = {
  noEntry: '211', noStraight: '212', noRightTurn: '213', noLeftTurn: '214', noUturn: '216', noParking: '219', noStop: '218',
  speed30: '224-30', speed50: '224-50', speed60: '224-60', slow: '226', stop: '227', yield: '228', noPedCross: '230',
  straightOnly: '305', keepRight: '313', pedCross: '322', bikeCross: '325', oneWay: '326', warnCross: '132',
  yieldLed: '228', uTurnBlue: '311', busOnly: '330', pTurn: '316',
};
// 표지 아래 흰 보조판 (검은 글자)
function textPlate(text: string): THREE.Material {
  const key = 'plate|' + text; const hit = faceCache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 256; c.height = 96; const g = c.getContext('2d')!;
  g.fillStyle = '#fafafa'; g.fillRect(0, 0, 256, 96); g.strokeStyle = '#222'; g.lineWidth = 4; g.strokeRect(4, 4, 248, 88);
  g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 30px "Malgun Gothic", sans-serif';
  const lines = text.split('/'); lines.forEach((l, i) => g.fillText(l.trim(), 128, 48 + (i - (lines.length - 1) / 2) * 34, 240));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }); faceCache.set(key, m); return m;
}
// 깃발 (태극기 · 흰 바탕 깃발)
const flagCache = new Map<string, THREE.Material>();
function flagMat(kind: string) {
  const hit = flagCache.get(kind); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 300; c.height = 200; const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 300, 200);
  if (kind === 'taegukgi') {
    const cx = 150, cy = 100, R = 50;
    g.save(); g.translate(cx, cy); g.rotate(Math.atan2(2, 3));
    g.fillStyle = '#cd2e3a'; g.beginPath(); g.arc(0, 0, R, Math.PI, 0); g.fill();
    g.fillStyle = '#0047a0'; g.beginPath(); g.arc(0, 0, R, 0, Math.PI); g.fill();
    g.fillStyle = '#cd2e3a'; g.beginPath(); g.arc(-R / 2, 0, R / 2, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0047a0'; g.beginPath(); g.arc(R / 2, 0, R / 2, 0, Math.PI * 2); g.fill();
    g.restore();
    g.fillStyle = '#111';
    const tri = (ang: number, pat: number[]) => { g.save(); g.translate(cx, cy); g.rotate(ang); for (let k = 0; k < 3; k++) { const x = 78 + k * 11; if (pat[k]) g.fillRect(x, -25, 7, 50); else { g.fillRect(x, -25, 7, 22); g.fillRect(x, 3, 7, 22); } } g.restore(); };
    const a = Math.atan2(2, 3);
    tri(Math.PI + a, [1, 1, 1]); tri(-a, [0, 0, 0]); tri(Math.PI - a, [1, 0, 1]); tri(a, [0, 1, 0]);
  } else { g.fillStyle = '#2c6fb7'; g.beginPath(); g.arc(150, 80, 34, 0, 7); g.fill(); g.font = 'bold 34px "Malgun Gothic", sans-serif'; g.textAlign = 'center'; g.fillText(kind, 150, 160, 280); }   // 흰 구 깃발: 파란 표지 + 이름
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide, roughness: 0.85 });
  flagCache.set(kind, m); return m;
}

// 현수막 (냉각탑 울타리): 연파랑 바탕, 줄마다 글 — 첫 줄 작게, 둘째 줄 크게, 셋째 줄 작게 (사진 글 그대로)
function bannerFace(lines: string[]): THREE.Material {
  // 사진 12번 60°: 흰 바탕, 양 끝 파란 그라데이션, 왼쪽 위 작은 파란 글, 가운데 큰 짙은 파랑 글(끝말 '물안개'는 밝은 파랑), 오른쪽 아래 작은 두 줄
  const key = 'banner2|' + lines.join('|'); const hit = faceCache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 176; const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 1024, 0); gr.addColorStop(0, '#5aa6dc'); gr.addColorStop(0.06, '#f5f8fb'); gr.addColorStop(0.9, '#f5f8fb'); gr.addColorStop(1, '#2f7fc4'); g.fillStyle = gr; g.fillRect(0, 0, 1024, 176);
  g.textBaseline = 'middle'; g.textAlign = 'left';
  g.fillStyle = '#3a78b8'; g.font = 'bold 24px "Malgun Gothic", sans-serif'; g.fillText(lines[0] ?? '', 70, 26);
  const big = lines[1] ?? '', k = big.lastIndexOf('물안개'); g.font = 'bold 68px "Malgun Gothic", sans-serif';
  const head = k >= 0 ? big.slice(0, k) : big, mid = k >= 0 ? '물안개' : '', tail = k >= 0 ? big.slice(k + 3) : '';
  const wA = g.measureText(head).width, wB = g.measureText(mid).width, wC = g.measureText(tail).width, x0 = Math.max(40, (1024 - (wA + wB + wC)) / 2);
  g.fillStyle = '#1d4f9a'; g.fillText(head, x0, 88); g.fillStyle = '#2f8fd8'; g.fillText(mid, x0 + wA, 88); g.fillStyle = '#1d4f9a'; g.fillText(tail, x0 + wA + wB, 88);
  g.textAlign = 'right'; g.fillStyle = '#2c4f7a'; g.font = '22px "Malgun Gothic", sans-serif'; const rest = (lines[2] ?? '').split(/\s{3,}/); g.fillText(rest[0] ?? '', 900, 138); g.fillText(rest[1] ?? '', 900, 164);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, side: THREE.DoubleSide }); faceCache.set(key, mat); return mat;
}
// 기둥 광고판 (LED) 면: 주황 바탕 광고 — 사진 글 (가게 이름은 살짝 바꿈)
function billboardFace(lines: string[]): THREE.Material {
  const key = 'bb|' + lines.join('|'); const hit = faceCache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d')!;
  g.fillStyle = '#f08a2c'; g.fillRect(0, 0, 1024, 512);
  g.fillStyle = '#e9eef3'; g.fillRect(0, 300, 330, 212); g.fillStyle = '#5b8fd0'; g.fillRect(40, 330, 250, 140);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.strokeStyle = '#c0392b'; g.lineWidth = 8; g.beginPath(); g.ellipse(660, 90, 300, 62, 0, 0, 7); g.stroke();
  g.fillStyle = '#b5281c'; g.font = 'bold 74px "Malgun Gothic", sans-serif'; g.fillText(lines[0] ?? '', 660, 92);
  g.fillStyle = '#3a2a1a'; g.font = '40px "Malgun Gothic", sans-serif'; g.fillText(lines[1] ?? '', 660, 190);
  g.fillStyle = '#ffffff'; g.fillRect(350, 250, 640, 150);
  g.fillStyle = '#1a1a1a'; g.font = 'bold 104px "Malgun Gothic", sans-serif'; g.fillText(lines[2] ?? '', 670, 328);
  g.font = 'bold 60px Arial'; g.fillText(lines[3] ?? '', 670, 455);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.35 }); faceCache.set(key, mat); return mat;
}
// 벽 끝 안내판 면 (2026-12-12 길 감사, 사진 178:329 B02 꽃담 끝): style 'mallEntrance' = 회색 판, 왼쪽 주황 ↙ 화살표 + 작은 두 줄 건물 이름 + 큰 흰 글 (건물 이름은 살짝 바꿈)
//  'metroTotem' = 짙은 남색 세로 판, 위 노란 네모 안 전동차 그림, 큰 흰 세로 글, 작은 글, 주황 → 화살표
function wallSignFace(style: string, lines: string[]): THREE.Material {
  const key = 'ws|' + style + '|' + lines.join('|'); const hit = faceCache.get(key); if (hit) return hit;
  const tall = style === 'metroTotem';
  const c = document.createElement('canvas'); c.width = tall ? 256 : 1024; c.height = tall ? 768 : 256; const g = c.getContext('2d')!;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const arrow = (x: number, y: number, s: number, ang: number) => { g.save(); g.translate(x, y); g.rotate(ang); g.strokeStyle = '#f08a3c'; g.lineWidth = s * 0.16; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(-s / 2, 0); g.lineTo(s / 2, 0); g.moveTo(s / 2 - s * 0.32, -s * 0.32); g.lineTo(s / 2, 0); g.lineTo(s / 2 - s * 0.32, s * 0.32); g.stroke(); g.restore(); };
  if (!tall) {
    g.fillStyle = '#8d9091'; g.fillRect(0, 0, 1024, 256); g.strokeStyle = '#6f7273'; g.lineWidth = 6; g.strokeRect(3, 3, 1018, 250);
    arrow(90, 128, 110, Math.PI * 0.75);
    g.fillStyle = '#f2f2ef'; g.font = '44px "Malgun Gothic", sans-serif'; g.fillText(lines[0] ?? '', 255, 92); g.fillText(lines[1] ?? '', 255, 160);
    g.font = 'bold 120px "Malgun Gothic", sans-serif'; g.fillText(lines[2] ?? '', 700, 132);
  } else {
    g.fillStyle = '#1c2340'; g.fillRect(0, 0, 256, 768);
    g.fillStyle = '#f3b51f'; g.fillRect(70, 30, 116, 116); g.fillStyle = '#1c2340'; g.fillRect(98, 52, 60, 58); g.fillStyle = '#f3b51f'; g.fillRect(106, 62, 44, 22);
    g.fillStyle = '#1c2340'; g.fillRect(100, 116, 12, 14); g.fillRect(144, 116, 12, 14);
    g.fillStyle = '#ffffff'; g.font = 'bold 120px "Malgun Gothic", sans-serif'; [...(lines[0] ?? '')].forEach((ch, i) => g.fillText(ch, 128, 235 + i * 125));
    g.font = 'bold 44px "Malgun Gothic", sans-serif'; g.fillText(lines[1] ?? '', 128, 235 + [...(lines[0] ?? '')].length * 125 - 10);
    arrow(128, 700, 90, 0);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 }); faceCache.set(key, mat); return mat;
}
// 정류장 표지 기둥 면·단속 카메라 안내판 면 (2026-12-12 길 감사, 서울 표준형: 공개 자료 표 승인)
function stopBoardFace(name: string): THREE.Material {
  const key = 'stop|' + name; const hit = faceCache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 128; c.height = 400; const g = c.getContext('2d')!;
  g.fillStyle = '#f4f4f2'; g.fillRect(0, 0, 128, 400); g.fillStyle = '#1d4f9c'; g.fillRect(0, 0, 128, 70);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 26px "Malgun Gothic", sans-serif'; g.fillText('정류소', 64, 36);
  g.fillStyle = '#1a1a1a'; g.font = 'bold 20px "Malgun Gothic", sans-serif'; [...name].slice(0, 6).forEach((ch, i) => g.fillText(ch, 64, 100 + i * 26));
  g.fillStyle = '#5a5a5a'; for (let i = 0; i < 6; i++) g.fillRect(18, 270 + i * 20, 92, 8);   // 노선 목록 줄
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }); faceCache.set(key, mat); return mat;
}
function stopDiscFace(): THREE.Material {
  const key = 'stopdisc'; const hit = faceCache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d')!;
  g.fillStyle = '#d7262b'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill(); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(64, 64, 48, 0, 7); g.fill();
  g.fillStyle = '#d7262b'; g.fillRect(36, 40, 56, 40); g.fillStyle = '#ffffff'; g.fillRect(42, 46, 44, 14); g.fillStyle = '#d7262b'; g.beginPath(); g.arc(46, 86, 7, 0, 7); g.arc(82, 86, 7, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, transparent: true, alphaTest: 0.4 }); faceCache.set(key, mat); return mat;
}
function parkNoticeFace(): THREE.Material {
  const key = 'parknotice'; const hit = faceCache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 256; c.height = 320; const g = c.getContext('2d')!;
  g.fillStyle = '#f3c614'; g.fillRect(0, 0, 256, 320); g.strokeStyle = '#1a1a1a'; g.lineWidth = 8; g.strokeRect(8, 8, 240, 304);
  g.fillStyle = '#1a1a1a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 46px "Malgun Gothic", sans-serif';
  ['불법', '주정차', '단속중'].forEach((s, i) => g.fillText(s, 128, 80 + i * 70)); g.font = '24px "Malgun Gothic", sans-serif'; g.fillText('CCTV', 128, 285);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }); faceCache.set(key, mat); return mat;
}
// 속도 표시판 면: lines = [머리, LED1 초록, LED1 빨강, 가운데 흰 글1, 흰 글2, LED2 초록, LED2 빨강] — 켜진 LED 라 스스로 빛남
function speedBoardFace(lines: string[]): THREE.Material {
  const key = 'sb|' + lines.join('|'); const hit = faceCache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 256; c.height = 512; const g = c.getContext('2d')!;
  g.fillStyle = '#e9ecef'; g.fillRect(0, 0, 256, 512); g.strokeStyle = '#b8bdc2'; g.lineWidth = 8; g.strokeRect(4, 4, 248, 504);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#30343a'; g.font = 'bold 30px "Malgun Gothic", sans-serif'; g.fillText(lines[0] ?? '', 140, 40);
  const led = (y: number, t1: string, t2: string) => { g.fillStyle = '#1b1d1f'; g.fillRect(28, y, 200, 150); g.fillStyle = '#3cff5a'; g.font = 'bold 50px "Malgun Gothic", sans-serif'; g.fillText(t1, 128, y + 42, 186); g.fillStyle = '#ff4a3a'; g.fillText(t2.split('').join('   '), 128, y + 110); };
  led(72, lines[1] ?? '', lines[2] ?? '');
  g.fillStyle = '#4a4f56'; g.font = 'bold 22px "Malgun Gothic", sans-serif'; g.fillText(lines[3] ?? '', 128, 252); g.fillText(lines[4] ?? '', 128, 280);
  led(306, lines[5] ?? '', lines[6] ?? '');
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.45 }); faceCache.set(key, mat); return mat;
}
// 난간 현수막 면: style 'blue' (파랑 바탕·노랑/흰 글) / 'white' (흰 바탕·파랑 글) — 사진 글, 전화번호 등은 살짝 바꿈
function railBannerFace(lines: string[], style: string): THREE.Material {
  const key = 'rb|' + style + '|' + lines.join('|'); const hit = faceCache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const g = c.getContext('2d')!;
  if (style === 'campaign') {
    // 사진 28번 239·284°: 흰 바탕, 왼쪽 작은 파란 칸(흰 두 줄) + 굵은 검정 큰 글 + 빨간 작은 띠 위 굵은 파랑 큰 글, 얼굴 사진 자리(회색), 오른쪽 파란 칸에 흰 이름 (실명 대신 ○○)
    g.fillStyle = '#f6f7fa'; g.fillRect(0, 0, 1024, 128);
    g.fillStyle = '#2f55c4'; g.fillRect(10, 40, 150, 62); g.fillRect(790, 0, 234, 128);
    g.fillStyle = '#ffffff'; g.font = 'bold 18px "Malgun Gothic", sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText(lines[0] ?? '', 85, 60); g.fillText(lines[1] ?? '', 85, 84);
    g.fillStyle = '#222428'; g.font = 'bold 84px "Malgun Gothic", sans-serif'; g.textAlign = 'left'; g.fillText(lines[2] ?? '', 175, 74);
    g.fillStyle = '#d8333a'; g.beginPath(); g.roundRect(420, 8, 150, 30, 15); g.fill(); g.fillStyle = '#ffffff'; g.font = 'bold 18px "Malgun Gothic", sans-serif'; g.textAlign = 'center'; g.fillText(lines[3] ?? '', 495, 24);
    g.fillStyle = '#2a4fc0'; g.font = 'bold 72px "Malgun Gothic", sans-serif'; g.textAlign = 'left'; g.fillText(lines[4] ?? '', 405, 84);
    g.fillStyle = '#9aa0a8'; g.fillRect(690, 6, 100, 122); g.fillStyle = '#7b8088'; g.beginPath(); g.ellipse(740, 50, 26, 32, 0, 0, Math.PI * 2); g.fill(); g.fillRect(704, 86, 72, 42);
    g.fillStyle = '#ffffff'; g.font = '16px "Malgun Gothic", sans-serif'; g.textAlign = 'center'; g.fillText(lines[5] ?? '', 907, 24); g.font = 'bold 64px "Malgun Gothic", sans-serif'; g.fillText(lines[6] ?? '', 907, 78);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }); faceCache.set(key, mat); return mat;
  }
  if (style === 'sitter') {
    // 사진 29번 284°: 흰 바탕, 왼쪽 QR, 위 작은 진회색 줄, 가운데 굵은 보라 큰 글(끝 낱말은 검정), 밑 작은 안내 두 칸, 오른쪽 연하늘 구름 + 분홍 머리 그림, 아래 작은 전화
    const gr = g.createLinearGradient(0, 0, 1024, 0); gr.addColorStop(0, '#f7f7fb'); gr.addColorStop(0.72, '#f7f7fb'); gr.addColorStop(1, '#d6e9f8'); g.fillStyle = gr; g.fillRect(0, 0, 1024, 128);
    g.fillStyle = '#ffffff'; g.fillRect(8, 30, 52, 52); g.fillStyle = '#111'; for (let k = 0; k < 49; k++) if (((k * 29) % 5) < 2) g.fillRect(12 + (k % 7) * 6.5, 34 + Math.floor(k / 7) * 6.5, 6, 6);
    g.fillStyle = '#3b6fd0'; g.fillRect(8, 84, 52, 10);
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = '#3a3a48'; g.font = 'bold 20px "Malgun Gothic", sans-serif'; g.fillText(lines[0] ?? '', 150, 18, 520);
    g.fillStyle = '#7a3fb8'; g.font = 'bold 50px "Malgun Gothic", sans-serif'; g.fillText(lines[1] ?? '', 120, 58, 470);
    const w1 = Math.min(470, g.measureText(lines[1] ?? '').width); g.fillStyle = '#26262e'; g.font = 'bold 54px "Malgun Gothic", sans-serif'; g.fillText(lines[2] ?? '', 132 + w1, 58);
    g.fillStyle = '#4a4a5a'; g.font = '13px "Malgun Gothic", sans-serif'; g.fillText(lines[3] ?? '', 90, 98); g.fillText(lines[4] ?? '', 430, 98); g.fillText(lines[5] ?? '', 330, 118);
    g.fillStyle = '#c4e2f6'; g.beginPath(); g.ellipse(940, 98, 80, 34, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f1a3c4'; g.beginPath(); g.ellipse(840, 58, 30, 26, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#fbe3d6'; g.beginPath(); g.ellipse(842, 82, 22, 18, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#3a3a48'; g.font = 'bold 14px "Malgun Gothic", sans-serif'; g.fillText(lines[6] ?? '', 760, 16);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }); faceCache.set(key, mat); return mat;
  }
  if (style === 'ceo') {
    // 사진 12번 194°: 흰 바탕, 양 끝 파란 그라데이션, 위 가운데 작은 파란 줄, 왼쪽 큰 검정 이름, 오른쪽 큰 파랑 모집 글, 그 밑 작은 일시 줄·자줏빛 전화, 후원, 오른쪽 QR 칸
    const gr = g.createLinearGradient(0, 0, 1024, 0); gr.addColorStop(0, '#7fa8de'); gr.addColorStop(0.07, '#f4f6fb'); gr.addColorStop(0.9, '#f4f6fb'); gr.addColorStop(1, '#3d78c8'); g.fillStyle = gr; g.fillRect(0, 0, 1024, 128);
    g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = '#2a55b0'; g.font = 'bold 15px "Malgun Gothic", sans-serif'; g.fillText(lines[0] ?? '', 420, 16);
    g.textAlign = 'left'; g.fillStyle = '#1a1a1a'; g.font = 'bold 36px "Malgun Gothic", sans-serif'; g.fillText(lines[1] ?? '', 60, 50, 380);
    g.fillStyle = '#1f4fae'; g.font = 'bold 34px "Malgun Gothic", sans-serif'; g.fillText(lines[2] ?? '', 450, 62, 435);
    g.fillStyle = '#2a55b0'; g.font = '13px "Malgun Gothic", sans-serif'; g.fillText(lines[3] ?? '', 60, 82);
    g.fillStyle = '#9a2a3a'; g.font = 'bold 26px Arial, "Malgun Gothic"'; g.fillText(lines[4] ?? '', 470, 104);
    g.fillStyle = '#1a1a1a'; g.font = 'bold 18px "Malgun Gothic", sans-serif'; g.fillText(lines[5] ?? '', 760, 108);
    g.fillStyle = '#2e68c0'; g.fillRect(900, 22, 80, 96); g.fillStyle = '#ffffff'; g.fillRect(908, 28, 64, 64);
    g.fillStyle = '#111'; for (let k = 0; k < 64; k++) if (((k * 37) % 7) < 3) g.fillRect(910 + (k % 8) * 7.5, 30 + Math.floor(k / 8) * 7.5, 7, 7);
    for (const [qx, qy] of [[910, 30], [954, 30], [910, 74]]) { g.fillRect(qx, qy, 16, 16); g.fillStyle = '#fff'; g.fillRect(qx + 3, qy + 3, 10, 10); g.fillStyle = '#111'; g.fillRect(qx + 5, qy + 5, 6, 6); }
    g.fillStyle = '#ffffff'; g.font = 'bold 12px "Malgun Gothic", sans-serif'; g.textAlign = 'center'; g.fillText('내용확인', 940, 106);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }); faceCache.set(key, mat); return mat;
  }
  const blue = style === 'blue';
  g.fillStyle = blue ? '#2a3f9a' : style === 'sky' ? '#cfe6f6' : '#f4f6fa'; g.fillRect(0, 0, 1024, 128);
  if (style === 'sky') {   /* 사진 35번 0°·29번 284°: 하늘색 그라데이션 바탕, 왼쪽 빨강·흰 파라솔 그림, 아래 흰 띠 */
    const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#8ec9f0'); gr.addColorStop(0.8, '#bfe2f7'); g.fillStyle = gr; g.fillRect(0, 0, 1024, 112);
    g.fillStyle = '#f8fbff'; g.fillRect(0, 112, 1024, 16);
    for (let k = 0; k < 6; k++) { g.fillStyle = k % 2 ? '#ffffff' : '#e8413a'; g.beginPath(); g.moveTo(60, 70); g.arc(60, 70, 52, Math.PI + (k * Math.PI) / 6, Math.PI + ((k + 1) * Math.PI) / 6); g.closePath(); g.fill(); }
    g.strokeStyle = '#6a5040'; g.lineWidth = 4; g.beginPath(); g.moveTo(60, 70); g.lineTo(66, 118); g.stroke();
  }
  if (!blue && style !== 'sky') { g.fillStyle = '#2b4fa8'; g.fillRect(0, 112, 1024, 16); }
  g.textBaseline = 'middle'; g.textAlign = 'left';
  g.fillStyle = blue ? '#ffffff' : '#2a3f7a'; g.font = 'bold 26px "Malgun Gothic", sans-serif'; g.fillText(lines[0] ?? '', 120, 30);
  g.fillStyle = blue ? '#ffd23a' : '#1f3c8f'; g.font = 'bold 56px "Malgun Gothic", sans-serif'; g.fillText(lines[1] ?? '', 120, 80);
  g.textAlign = 'right'; g.fillStyle = blue ? '#ffd23a' : '#1f3c8f'; g.font = 'bold 36px Arial, "Malgun Gothic"'; g.fillText(lines[2] ?? '', 1004, 92);
  if (blue) { g.fillStyle = '#8fb3d9'; g.fillRect(8, 10, 96, 108); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }); faceCache.set(key, mat); return mat;
}
// 도로명판 (파란 바탕, 양 끝 화살표 모양): 이름·영문·왼쪽/오른쪽 번호 — 사진 글 그대로 (공공 표지)
function nameSignFace(name: string, en: string, left: string, right: string): THREE.Material {
  const key = 'ns|' + [name, en, left, right].join('|'); const hit = faceCache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 512; c.height = 160; const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(0, 80); g.lineTo(40, 4); g.lineTo(472, 4); g.lineTo(512, 80); g.lineTo(472, 156); g.lineTo(40, 156); g.closePath(); g.fill();
  g.fillStyle = '#1d4fa3'; g.beginPath(); g.moveTo(8, 80); g.lineTo(45, 10); g.lineTo(467, 10); g.lineTo(504, 80); g.lineTo(467, 150); g.lineTo(45, 150); g.closePath(); g.fill();
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 54px "Malgun Gothic", sans-serif'; g.fillText(name, 256, 58);
  g.font = '28px Arial'; g.fillText(en, 256, 112);
  g.font = 'bold 34px Arial'; g.fillText(left, 70, 84); g.fillText(right, 442, 84);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.3, roughness: 0.5 }); faceCache.set(key, mat); return mat;
}
// 도로명 안내판 (기둥+팔): 위 초록 띠(작은 글) + 파란 몸통(도로명·영문, 양쪽 화살표) — 사진 글 그대로
function roadGuideFace(band: string, name: string, en: string): THREE.Material {
  const key = 'rg|' + [band, name, en].join('|'); const hit = faceCache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 768; c.height = 320; const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 768, 320);
  g.fillStyle = '#0b744a'; g.fillRect(6, 6, 756, 70);
  g.fillStyle = '#1a4ea3'; g.fillRect(6, 80, 756, 234);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 36px "Malgun Gothic", sans-serif'; g.fillText(band, 384, 42, 730);
  g.font = 'bold 96px "Malgun Gothic", sans-serif'; g.fillText(name, 384, 170);
  g.font = '40px Arial'; g.fillText(en, 384, 262);
  g.font = 'bold 90px Arial'; g.fillText('‹', 60, 180); g.fillText('›', 708, 180);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }); faceCache.set(key, mat); return mat;
}
function textPlateGreen(text: string): THREE.Material {
  const key = 'pg|' + text; const hit = faceCache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = 256; c.height = 108; const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 108); g.fillStyle = '#0b744a'; g.fillRect(5, 5, 246, 98);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 54px "Malgun Gothic", sans-serif'; g.fillText(text, 128, 56, 236);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 }); faceCache.set(key, mat); return mat;
}
const rad = (deg: number) => (deg * Math.PI) / 180;
const dirOf = (deg: number) => [Math.sin(rad(deg)), -Math.cos(rad(deg))] as const;   // 0 = 북(-z), 시계 방향


// 나무 격자 가림막 (사진 8번 0°·60°: 갈색 대각 격자, 사이로 비침)
// 다듬은 관목(회양목·철쭉) 잎 면: 잎 아틀라스(ambientCG LeafSet, CC0)를 촘촘히 깔아 잔잎 질감 — 불투명, 투명한 곳은 그늘처럼 짙게
let CLIP: THREE.MeshStandardMaterial | null = null;
let LAWN: THREE.Material | null = null;
/** 잔디 (Poly Haven leafy_grass) — 화단 앞 잔디 띠 */
function lawnMat() { return (LAWN ??= pbrMaterial('grass', 1.2, { tint: '#9fb882' })); }
// 다듬은 관목 겉 잎 (사진 1·12번: 매끈한 덩이가 아니라 잎 하나하나가 겉으로 삐죽): Poly Haven shrub_04 (CC0) 스캔 잎을 작은 카드로
//  덩이 겉면(삼각형 넓이 비례)에 흩뿌림 — 잎 칸은 public/plant-models/shrub_04/leaves.json (텍스처 알파에서 뽑은 잎 사각형)
let LEAFC: THREE.MeshStandardMaterial | null = null;
const LEAF_RECTS: number[][] = [[0.53, 0.616, 0.61, 0.923], [0.132, 0.681, 0.224, 0.899]];
fetch('/plant-models/shrub_04/leaves.json').then((r) => r.json()).then((j) => { const l = (j.leaves as number[][]).filter((q) => q[2] - q[0] < 0.25); if (l.length) LEAF_RECTS.splice(0, LEAF_RECTS.length, ...l); }).catch(() => {});
function leafCardMat() {
  if (LEAFC) return LEAFC;
  const tl = new THREE.TextureLoader(), t = tl.load('/plant-models/shrub_04/textures/shrub_04_diff_1k.png'); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const n = tl.load('/plant-models/shrub_04/textures/shrub_04_nor_gl_1k.jpg');
  LEAFC = new THREE.MeshStandardMaterial({ map: t, normalMap: n, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, metalness: 0, vertexColors: true });
  LEAFC.color.setRGB(0.21, 0.6, 0.34, THREE.LinearSRGBColorSpace);   /* 2026-12-10: shrub_04 잎 스캔 평균 선형 (0.19,0.15,0.09) → 잎 반사율 (0.04,0.09,0.03) 로 (나무 leafTint 와 같은 근거) */
  return LEAFC;
}
/** 덩이 겉면에 잎 카드 (밀도 /m²): 겉면에서 5–22° 만 일어선 짧은 잎 (다듬은 관목 겉), 크기 4–6.5 cm, 법선은 덩이 겉면 것 (덩이처럼 고르게 빛 받음) */
function leafSkin(g: THREE.BufferGeometry, density: number) {
  // 폰 메모리 예산 (budget.ts): 카드 수 × leafDensity, 카드는 1/√배 크게 → 덮는 넓이 같음 (700 장/m² 에 12 덩이 282 MB 였음)
  const lf = BUDGET.on ? BUDGET.leafDensity : 1, grow = 1 / Math.sqrt(lf);
  density *= lf;
  const src = g.index ? g.toNonIndexed() : g, P = src.getAttribute('position');
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], ao: number[] = []; const SA = src.getAttribute('treeAO');
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3(), T = new THREE.Vector3(), W = new THREE.Vector3(), Q = new THREE.Vector3();
  let sd = 1 + Math.floor(Math.abs(P.getX(0) * 31 + P.getZ(0) * 17)) % 99991; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < P.count; i += 3) {
    A.fromBufferAttribute(P, i); B.fromBufferAttribute(P, i + 1); C.fromBufferAttribute(P, i + 2);
    N.subVectors(B, A).cross(Q.subVectors(C, A)); const area = N.length() / 2; if (area < 1e-6) continue; N.normalize();
    if (N.y < -0.25) continue;   // 밑면 빼기
    let k = area * density; const cnt = Math.floor(k) + (r() < k % 1 ? 1 : 0);
    for (let c = 0; c < cnt; c++) {
      let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const px = A.x + (B.x - A.x) * u + (C.x - A.x) * v, py = A.y + (B.y - A.y) * u + (C.y - A.y) * v, pz = A.z + (B.z - A.z) * u + (C.z - A.z) * v;
      // 잎 방향: 겉면 위 아무 방향 → 법선 쪽으로 일으킴
      T.set(r() - 0.5, r() - 0.5, r() - 0.5).projectOnPlane(N).normalize(); if (!isFinite(T.x)) T.set(1, 0, 0);
      const lift = 0.08 + r() * 0.3;   /* 다듬은 겉: 잎이 겉면에 거의 붙어 누움 (사진 12번 0·60°) */ T.multiplyScalar(Math.cos(lift)).addScaledVector(N, Math.sin(lift)).normalize();
      W.crossVectors(N, T).normalize();
      const L = (0.04 + r() * 0.025) * grow, rc = LEAF_RECTS[Math.floor(r() * LEAF_RECTS.length)], ar = (rc[2] - rc[0]) / (rc[3] - rc[1]), Wd = L * Math.min(0.9, ar * 1.0);
      const bx = px - N.x * 0.01, by = py - N.y * 0.01, bz = pz - N.z * 0.01;   // 잎자루가 겉면 살짝 안쪽
      const corners = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 0], [0.5, 1], [-0.5, 1]];
      for (const [a, b] of corners) {
        pos.push(bx + W.x * a * Wd + T.x * b * L, by + W.y * a * Wd + T.y * b * L, bz + W.z * a * Wd + T.z * b * L);
        if (SA) ao.push(SA.getX(i) * (1 - u - v) + SA.getX(i + 1) * u + SA.getX(i + 2) * v);
        nor.push(N.x, N.y, N.z); uv.push(rc[0] + (a + 0.5) * (rc[2] - rc[0]), rc[1] + b * (rc[3] - rc[1]));
        { const up = Math.max(0, N.y), k = 1 + 0 * up; col.push(k, k, k); /* 2026-12-10: 윗면 밝힘(빛 흉내) 뺌 — 반사율은 재질 하나 */ }   // 사진 12번: 윗면 밝은 연두, 옆면 짙음 (잎 바탕 × 이 색)
      }
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (SA) out.setAttribute('treeAO', new THREE.Float32BufferAttribute(ao, 1));
  return out;
}
/* 2026-12-10 조정자 (p12 060 생울타리 CV 사진 0.71 / 우리 0.22): 다듬은 띠의 덩이 사이 틈·윗입술 밑은 기하 가림 — 나무 수관과 같은 모형(treeAO: 간접광 ×AO, 햇빛 ×sunVis). 반사율은 그대로 */
let CLIPB: THREE.MeshStandardMaterial | null = null, LEAFB: THREE.MeshStandardMaterial | null = null;
function clippedBandMat() {
  if (CLIPB) return CLIPB; const b = clippedMat(); CLIPB = new THREE.MeshStandardMaterial({ map: b.map, bumpMap: b.bumpMap, bumpScale: b.bumpScale, roughness: b.roughness, vertexColors: true }); CLIPB.color.copy(b.color);
  treeAoHook(CLIPB, 'attr'); const h = CLIPB.onBeforeCompile; CLIPB.onBeforeCompile = (sh, r) => { h.call(CLIPB, sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = mix(diffuse * vec3(0.55, 0.62, 0.45), mix(diffuse, diffuseColor.rgb, 0.45), 0.55 + 0.45 * texture2D(map, vMapUv).a);'); };
  CLIPB.customProgramCacheKey = () => 'clipBandAO'; return CLIPB;
}
function leafBandMat() { if (LEAFB) return LEAFB; LEAFB = leafCardMat().clone(); treeAoHook(LEAFB, 'attr'); LEAFB.customProgramCacheKey = () => 'leafBandAO'; return LEAFB; }
function clippedMat() {
  if (CLIP) return CLIP;
  const t = new THREE.TextureLoader().load('/textures/plants/leaf-atlas-broad.webp'); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 2); t.colorSpace = THREE.SRGBColorSpace;
  CLIP = new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: 4, roughness: 0.9, vertexColors: true }); CLIP.color.setRGB(0.05, 0.11, 0.036, THREE.LinearSRGBColorSpace);   /* 2026-12-10: 잎 반사율 (나무와 같은 값, 선형 ≈0.04/0.09/0.03 — 아래 섞기 뒤 ×≈0.8) — 예전 #587a44 + emissive 는 빛 흉내라 뺌 */   // bump: 잎 하나하나가 도드라진 겉면 (사진 1번 0·60°)
  t.anisotropy = 8;
  CLIP.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = mix(diffuse * vec3(0.55, 0.62, 0.45), mix(diffuse, diffuseColor.rgb, 0.45), 0.55 + 0.45 * texture2D(map, vMapUv).a);'); };
  return CLIP;
}


// 보행자 방향 안내 날개판 (사진 3번 239°): 짙은 회색 바탕, 흰 글씨(한글 + 영문 작은 줄), 화살표 쪽 끝
// 트레일러 옆 간판 글씨 (사진 1번 60°: 짙은 빨강 바탕에 노란 굵은 글씨) / 함 인쇄면 (연회색 청색 + 안내 그림·스티커)
function trailerSign(text: string) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 160; const g = c.getContext('2d')!;
  g.fillStyle = '#7c2620'; g.fillRect(0, 0, 512, 160);
  g.fillStyle = '#f3c43a'; g.font = 'bold 104px "Malgun Gothic", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 84);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 });
}
function cabinetPrint(seed: number) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 192; const g = c.getContext('2d')!;
  g.fillStyle = '#c3ccd3'; g.fillRect(0, 0, 256, 192);
  let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#8fa3b4'; g.fillRect(0, 150, 256, 42);
  g.fillStyle = '#e9edf0'; g.fillRect(18, 22, 110, 70);
  g.fillStyle = '#4f7fa8'; g.fillRect(24, 28, 98, 12); g.fillStyle = '#6d7a85'; for (let k = 0; k < 4; k++) g.fillRect(24, 48 + k * 10, 60 + r() * 36, 4);
  for (let k = 0; k < 4; k++) { g.fillStyle = ['#f0d24a', '#e7e7e7', '#d9534f', '#ffffff'][k]; g.fillRect(140 + r() * 90, 20 + r() * 120, 16 + r() * 22, 12 + r() * 20); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, metalness: 0.2 });
}

// 광고 판 그림 (사진 28번 0·60°: 분홍 바탕, 왼쪽 위 작은 흰 글 두 줄, 가운데 둥근 분홍 캐릭터 모양(단순 도형), 아래 큰 흰 글 + 노란 강조) — 캐릭터 자체는 베끼지 않음
function posterFace(lines: string[]) {
  // 사진 28번 60°: 연분홍·보라 바탕, 왼쪽 위 진분홍 둥근 칸(흰 두 줄), 가운데 굵은 흰 글(테두리), 아래 노란 큰 글, 오른쪽 노란 안전모 쓴 분홍 캐릭터(단순 도형) + 빨간 STOP 팔각 판
  const c = document.createElement('canvas'); c.width = 512; c.height = 240; const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 512, 0); gr.addColorStop(0, '#f0c8e4'); gr.addColorStop(1, '#c9c6f0'); g.fillStyle = gr; g.fillRect(0, 0, 512, 240);
  g.fillStyle = '#e0306e'; g.beginPath(); g.roundRect(8, 14, 210, 66, 12); g.fill();
  g.fillStyle = '#ffffff'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = 'bold 24px "Malgun Gothic", sans-serif'; g.fillText(lines[0] ?? '', 18, 34); g.fillText(lines[1] ?? '', 18, 64);
  g.font = 'bold 34px "Malgun Gothic", sans-serif'; g.lineWidth = 6; g.strokeStyle = '#3a3f8a'; g.strokeText(lines[2] ?? '', 14, 128); g.fillText(lines[2] ?? '', 14, 128);
  g.fillStyle = '#ffd21f'; g.font = 'bold 56px "Malgun Gothic", sans-serif'; g.strokeText(lines[3] ?? '', 14, 192); g.fillText(lines[3] ?? '', 14, 192);
  g.fillStyle = '#f27bb4'; g.beginPath(); g.ellipse(372, 160, 62, 86, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#f2c11b'; g.beginPath(); g.ellipse(372, 84, 58, 30, 0, Math.PI, 0); g.fill(); g.fillRect(310, 80, 124, 8);
  g.fillStyle = '#3a2a30'; g.beginPath(); g.arc(352, 128, 5, 0, 7); g.arc(392, 128, 5, 0, 7); g.fill();
  g.fillStyle = '#d72a2a'; g.beginPath(); for (let k = 0; k < 8; k++) { const an = Math.PI / 8 + k * Math.PI / 4; g.lineTo(470 + Math.cos(an) * 34, 100 + Math.sin(an) * 34); } g.fill();
  g.fillStyle = '#ffffff'; g.font = 'bold 18px Arial'; g.textAlign = 'center'; g.fillText('STOP', 470, 101);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.4, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.25 });
}

// 정류장 위 띠 (짙은 바탕, 흰 정류장 이름·번호 — 사진 10번 60°) / 끝 광고 상자 (연청색 바탕, 인물 실루엣은 단순 도형, 흰 글)
function shelterBand(name: string) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 48; const g = c.getContext('2d')!;
  g.fillStyle = '#26292d'; g.fillRect(0, 0, 512, 48); g.fillStyle = '#e8eaec'; g.font = 'bold 22px "Malgun Gothic", sans-serif'; g.textBaseline = 'middle'; g.fillText(name, 16, 24);
  g.fillStyle = '#3f8f5a'; g.fillRect(440, 10, 56, 28);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 });
}
function lightboxAd() {
  const c = document.createElement('canvas'); c.width = 200; c.height = 320; const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 0, 320); gr.addColorStop(0, '#d9eef6'); gr.addColorStop(1, '#8fc6dc'); g.fillStyle = gr; g.fillRect(0, 0, 200, 320);
  g.fillStyle = '#2a2524'; g.beginPath(); g.ellipse(112, 150, 52, 70, 0, 0, Math.PI * 2); g.fill(); g.fillRect(60, 150, 104, 120);
  g.fillStyle = '#f1d6c4'; g.beginPath(); g.ellipse(112, 158, 34, 46, 0, 0, Math.PI * 2); g.fill(); g.fillRect(98, 196, 28, 40); g.fillStyle = '#efe9e4'; g.fillRect(70, 236, 86, 84);
  g.fillStyle = '#1f3d6a'; g.font = 'bold 26px Georgia, serif'; g.textAlign = 'center'; g.fillText('LUMIRAN', 100, 40); g.font = '14px Arial'; g.fillText('new collection', 100, 300);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.4, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.35 });
}

function fingerFace(ko: string, en: string, left: boolean) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 112; const g = c.getContext('2d')!;
  g.fillStyle = '#3b3d40'; g.fillRect(0, 0, 512, 112);
  g.fillStyle = '#f2f2f2'; g.font = 'bold 44px "Malgun Gothic", sans-serif'; g.textBaseline = 'middle';
  g.textAlign = left ? 'right' : 'left'; g.fillText(ko, left ? 492 : 20, 44);
  g.font = '18px Arial, sans-serif'; g.fillText(en, left ? 492 : 20, 88);
  g.beginPath(); const ax = left ? 34 : 478, d = left ? 1 : -1; g.moveTo(ax, 44); g.lineTo(ax + d * 26, 18); g.moveTo(ax, 44); g.lineTo(ax + d * 26, 70); g.strokeStyle = '#f2f2f2'; g.lineWidth = 6; g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 });
}

// 가로등 세로 현수막 (사진 3번 194°): 흰 바탕에 분홍·보라 별, 세로 글씨 몇 줄
function lampBannerMat(seed: number) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 432; const g = c.getContext('2d')!;
  g.fillStyle = '#f6f5f8'; g.fillRect(0, 0, 128, 432);
  let s = seed > 0 ? 7 : 13; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 14; i++) { g.fillStyle = ['#e85a9a', '#9a6ad8', '#5aa8e8', '#f0b040'][i % 4]; const x = 10 + r() * 108, y = 10 + r() * 412; g.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5, R = k % 2 ? 3 : 7; g.lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R); } g.fill(); }
  g.fillStyle = '#6a5a8a'; g.font = 'bold 18px "Malgun Gothic", sans-serif'; g.textAlign = 'center';
  for (let k = 0; k < 3; k++) g.fillText(['행사 안내', '문화 축제', '함께해요'][k], 64 + (seed > 0 ? 0 : 4), 150 + k * 26);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
}
// Only the surveyed transport objects use these variants. M is also used by buildings,
// trees and garden features, which must keep their own materials and vertex layouts.
const transportKinds=new Set([
  'signalMast','pedSignal','lamp','pole','regSign','railing','parkingBooth','crashCushion','bollards',
  'cabinet','busStopPost','parkCam','railBanner','nameSign','roadGuide','utilityPole','fingerPost',
  'liftTower','cover','busShelter','bikeDocks','mirror','hydrant','shadeShelter','delineators','glassWell',
]);
const transportVariants=new WeakMap<THREE.Material,THREE.Material>();
function streetFinish(mat:THREE.Material) {
  if(mat.userData.trafficPhoto||mat.userData.pbrArgs)return mat;
  let variant=transportVariants.get(mat);
  if(!variant){variant=mat.clone();transportVariants.set(mat,variant)}
  return variant;
}
export function buildStreetObject(o: ReplicaObject, H: H, add0: (g: THREE.BufferGeometry, m: THREE.Material, s?: { cast: boolean; receive: boolean }) => void,
  plant0?: (x: number, z: number, y: number, s: number, sy: number) => void): boolean {
  M ??= makeMats();
  // 땅 따르기 (2026-12-11, 지형 세션 — 메인 승인 '긴 시설 1 m 이하 쪼개기'): 한 높이로 지은 넓은 것(잔디 띠·화단)은 dr 를 켜고
  //  꼭짓점마다 그 자리 땅과 기준 높이의 차를 더함 (평평한 땅에서는 0 → 예전과 같음). 테두리는 1 m 이하로 쪼갠 뒤 (dens).
  let dr: ((x: number, z: number) => number) | null = null;
  const drape = (g: THREE.BufferGeometry) => { if (!dr) return g; const P = g.getAttribute('position'); for (let i = 0; i < P.count; i++) P.setY(i, P.getY(i) + dr(P.getX(i), P.getZ(i))); P.needsUpdate = true; g.computeVertexNormals(); return g; };
  const transport=transportKinds.has(o.kind);
  const add = (g: THREE.BufferGeometry, mt: THREE.Material, s?: { cast: boolean; receive: boolean }) => {
    drape(g);
    if(transport){
      const source=mt;
      mt=streetFinish(source);
      const slot=source===M!.steel?'steel':source===M!.ledHead||source===M!.lampOff?'led':
        source===M!.orange||source===M!.yellow?'plastic':'';
      trafficPart(g,mt,slot);
    }
    add0(g,mt,s);
  };
  const plant = plant0 && ((x: number, z: number, y: number, s: number, sy: number) => plant0(x, z, y + (dr ? dr(x, z) : 0), s, sy));
  const dens = (r: number[][], closed: boolean, maxL = 1) => { const out: number[][] = []; const n = closed ? r.length : r.length - 1;
    for (let i = 0; i < n; i++) { const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length], k = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / maxL)); for (let t = 0; t < k; t++) out.push([ax + ((bx - ax) * t) / k, az + ((bz - az) * t) / k]); }
    if (!closed) out.push(r[r.length - 1]); return out; };
  const m = M;
  const lift = (o.lift as number | undefined) ?? SIDE;
  const y0 = H(o.x, o.z) + lift;
  const CAST = { cast: true, receive: true };
  const bucket = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const put = (mat: THREE.Material, g: THREE.BufferGeometry) => { const l = bucket.get(mat) ?? []; l.push(drape(g.index ? g.toNonIndexed() : g)); bucket.set(mat, l); };
  const flush = () => { for (const [mat, l] of bucket) add(mergeGeometries(l)!, mat, CAST); };
  // 원기둥 (a → b)
  const cyl = (mat: THREE.Material, a: number[], b: number[], r0: number, r1 = r0, seg = 12) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); if (L < 1e-3) return;
    const g = new THREE.CylinderGeometry(r1, r0, L, seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize()));
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); put(mat, g);
  };
  // 상자: 가운데, 크기(가로 w = 오른쪽, 높이 h, 깊이 d = 앞), 앞 방위 bear
  const box = (mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, bear: number) => {
    const g = new THREE.BoxGeometry(w, h, d); g.rotateY(-rad(bear) + Math.PI); g.translate(x, y, z); put(mat, g);
  };
  // 판 (앞 방위 bear 쪽을 봄)
  const plate = (mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, bear: number) => {
    const g = new THREE.PlaneGeometry(w, h); g.rotateY(-rad(bear) + Math.PI); g.translate(x, y, z); add(g, mat, { cast: false, receive: true });
  };
  const placeParts=(parts:ReturnType<typeof fixture>,x:number,y:number,z:number,bear:number,size=1)=>{
    for(const p of parts)put(p.mat,p.geo.clone().deleteAttribute('uv1').scale(size,size,1).rotateY(Math.PI-rad(bear)).translate(x,y,z));
  };
  const head=(x:number,y:number,z:number,bear:number,kind:string)=>{
    placeParts(fixture('head_'+kind,rad(bear)),x,y+(kind==='ped'?.4:0),z,bear);
  };
  const sign=(x:number,y:number,z:number,bear:number,kind:string,size=.6,text='')=>{
    const code=SIGN_NUM[kind],[fx,fz]=dirOf(bear);
    if(kind==='text'&&text){
      box(m.grey,x+fx*.05,y,z+fz*.05,size*2,size,.018,bear);
      plate(textPlate(text),x+fx*.061,y,z+fz*.061,size*2,size,bear);
    }else if(code&&knownPlate(code)){
      placeParts(standardPlate(code),x+fx*.057,y,z+fz*.057,bear,size/signHeight(code));
    }else return false;
    cyl(m.grey,[x,y,z],[x+fx*.054,y,z+fz*.054],.028);
    return true;
  };

  switch (o.kind) {
    case 'signalMast': {
      // 기둥 h(기본 7.5), 팔 여럿: 본 팔(armBearing·armLen·armH) + arm2 {armBearing, armLen, armH, faceBearing, items}
      //  items: {d (기둥에서 m), kind: h3|h4|h2 신호등 / 표지 종류, lit, size, faceBearing?, plate?(아래 흰 글자판)}
      const h = (o.h as number) ?? 7.5, thin = h < 5, pc = o.color === 'yellow' ? m.yellow : m.grey;   // 노란 칠 기둥 (37번)
      cyl(thin ? m.darkGrey : pc, [o.x, y0, o.z], [o.x, y0 + h, o.z], thin ? 0.07 : 0.17, thin ? 0.06 : 0.13);
      type Item = { d: number; kind: string; lit?: number; size?: number; text?: string; dy?: number; faceBearing?: number; plate?: string };
      type Arm = { armBearing: number; armLen: number; armH?: number; faceBearing?: number; items?: Item[] };
      const arms: Arm[] = [];
      if (((o.armLen as number) ?? 0) > 0) arms.push({ armBearing: (o.armBearing as number) ?? 0, armLen: o.armLen as number, armH: o.armH as number, faceBearing: o.faceBearing as number, items: o.items as Item[] });
      if (o.arm2) arms.push(o.arm2 as Arm);
      for (const A of arms) {
        const aH = A.armH ?? 6.2, L = A.armLen, [ax, az] = dirOf(A.armBearing);
        cyl(pc, [o.x, y0 + aH, o.z], [o.x + ax * L, y0 + aH - 0.1, o.z + az * L], 0.1, 0.06);
        if (h > aH + 0.8) cyl(m.grey, [o.x, y0 + h - 0.1, o.z], [o.x + ax * L * 0.55, y0 + aH + 0.02, o.z + az * L * 0.55], 0.012, 0.012, 4);   // 기둥 끝에서 팔로 당긴 줄
        const face = A.faceBearing ?? A.armBearing - 90;
        for (const it of A.items ?? []) {
          const x = o.x + ax * it.d, z = o.z + az * it.d, y = y0 + aH - 0.1 * (it.d / L) + (it.dy ?? 0), f = it.faceBearing ?? face;
          const beamY=y-(it.dy??0);
          if (/^h\d/.test(it.kind)) {
            head(x,y-.32,z,f,it.kind);
            cyl(m.black,[x,y-.21,z],[x,beamY,z],.03);
          }else{
            const sz=it.size??.75,mid=y-.12-sz/2;
            if(!sign(x,mid,z,f,it.kind,sz,it.text))continue;
            cyl(m.grey,[x,mid,z],[x,beamY,z],.03);
            if(it.plate){
              const [fx,fz]=dirOf(f),py=y-.12-sz-.25;
              cyl(m.grey,[x,mid,z],[x,py,z],.03);
              box(m.grey,x+fx*.031,py,z+fz*.031,sz*1.1,.4,.015,f);
              plate(textPlate(it.plate),x+fx*.041,py,z+fz*.041,sz*1.1,.4,f);
            }
          }
        }
      }
      for (const it of (o.poleItems as { y: number; kind: string; bear?: number; lit?: number; size?: number }[] | undefined) ?? []) {
        const b = it.bear ?? (o.faceBearing as number) ?? 0, [fx, fz] = dirOf(b);
        const signal=it.kind==='ped'||/^h\d/.test(it.kind),d=signal?.35:.18;
        const x=o.x+fx*d,y=y0+it.y,z=o.z+fz*d;
        if(signal)head(x,y,z,b,it.kind==='h3v'?'v3':it.kind);
        else if(!sign(x,y,z,b,it.kind,it.size??.6))continue;
        cyl(pc,[o.x,y,o.z],[x,y,z],.032);
      }
      break;
    }
    case 'pedSignal': {
      const b = (o.faceBearing as number) ?? 0, [fx, fz] = dirOf(b), h = (o.h as number) ?? 3.3;
      cyl(m.grey, [o.x, y0, o.z], [o.x, y0 + h, o.z], 0.065);
      const hy=y0+h-.55,hx=o.x+fx*.255,hz=o.z+fz*.255;
      head(hx,hy,hz,b,'ped');
      cyl(m.grey,[o.x,hy,o.z],[hx,hy,hz],.03);
      box(m.black, o.x + fx * 0.12, y0 + 1.1, o.z + fz * 0.12, 0.16, 0.3, 0.1, b);   // 잔여시간·버튼 상자
      break;
    }
    case 'lamp': {
      // 가로등: 기둥 h(10), 팔 길이 arm(1.8) armBearing 쪽, 위로 휜 끝에 납작 LED 머리
      const h = (o.h as number) ?? 10, A = (o.arm as number) ?? 1.8, [ax, az] = dirOf((o.armBearing as number) ?? 0);
      cyl(m.grey, [o.x, y0, o.z], [o.x, y0 + h, o.z], 0.12, 0.07);
      const pts: number[][] = [];
      if (o.crook) {
        // 휜 팔 (사진 8번 284°): 기둥 꼭대기 1.6 m 아래에서 반지름 1.6 m 로 둥글게 꺾여 armBearing 쪽 수평, A 까지 뻗음
        const r = 1.6, yb = y0 + h - r;
        for (let k = 0; k <= 10; k++) { const a = (k / 10) * Math.PI / 2; pts.push([o.x + ax * r * (1 - Math.cos(a)), yb + r * Math.sin(a), o.z + az * r * (1 - Math.cos(a))]); }
        for (let k = 1; k <= 4; k++) { const d = r + (A - r) * (k / 4); pts.push([o.x + ax * d, y0 + h - 0.15 * (k / 4), o.z + az * d]); }
        for (let k = 1; k < pts.length; k++) cyl(m.grey, pts[k - 1], pts[k], 0.08, 0.07, 8);
        const e = pts[pts.length - 1];
        placeParts(fixture('lampHead'),e[0]+ax*.31,e[1]-.062,e[2]+az*.31,(o.armBearing as number)??0);
        break;
      }
      for (let k = 0; k <= 8; k++) { const t = k / 8, a = t * Math.PI / 2; pts.push([o.x + ax * A * Math.sin(a), y0 + h + 0.6 * (1 - Math.cos(a)) * 0 + 0.6 * Math.sin(a) * (1 - t * 0.6), o.z + az * A * Math.sin(a)]); }
      for (let k = 1; k < pts.length; k++) cyl(m.grey, pts[k - 1], pts[k], 0.055, 0.05, 8);
      const e = pts[pts.length - 1];
      placeParts(fixture('lampHead'),e[0]+ax*.31,e[1]-.062,e[2]+az*.31,(o.armBearing as number)??0);
      if (o.twin) {
        const [bx, bz] = [-ax, -az];
        for (let k = 1; k <= 8; k++) { const a0 = (k - 1) / 16 * Math.PI, a1 = k / 16 * Math.PI; cyl(m.grey, [o.x + bx * A * Math.sin(a0), y0 + h + 0.36 * Math.sin(a0), o.z + bz * A * Math.sin(a0)], [o.x + bx * A * Math.sin(a1), y0 + h + 0.36 * Math.sin(a1), o.z + bz * A * Math.sin(a1)], 0.05, 0.05, 8); }
        placeParts(fixture('lampHead'),o.x+bx*(A+.31),y0+h+.298,o.z+bz*(A+.31),((o.armBearing as number)??0)+180);
      }
      if (o.banner === 'pair') {
        // 사진 3번 194°: 기둥 양옆 흰 세로 현수막 둘 (분홍·보라 별 무늬, 글씨) + 아래 노란 작은 판 (CCTV 안내)
        const [rx, rz] = [-az, ax], fb = (o.bannerFace as number) ?? ((o.armBearing as number) ?? 0);
        for (const sg of [-1, 1]) { plate(lampBannerMat(sg), o.x + rx * sg * 0.42, y0 + 4.3, o.z + rz * sg * 0.42, 0.62, 2.1, fb); plate(lampBannerMat(sg), o.x + rx * sg * 0.42, y0 + 4.3, o.z + rz * sg * 0.42, 0.62, 2.1, fb + 180); }
        cyl(m.grey, [o.x - rx * 0.75, y0 + 5.38, o.z - rz * 0.75], [o.x + rx * 0.75, y0 + 5.38, o.z + rz * 0.75], 0.02);
        box(m.yellow, o.x + Math.sin(rad(fb)) * 0.14, y0 + 2.6, o.z - Math.cos(rad(fb)) * 0.14, 0.36, 0.48, 0.03, fb);
      } else if (o.banner) { const [rx, rz] = [-az, ax]; plate(m.white, o.x + rx * 0.45, y0 + 4.2, o.z + rz * 0.45, 0.7, 2.0, (o.armBearing as number) ?? 0); cyl(m.grey, [o.x, y0 + 5.25, o.z], [o.x + rx * 0.85, y0 + 5.25, o.z + rz * 0.85], 0.02); }
      break;
    }
    case 'pole': {
      // CCTV 기둥 (h 8): 위에 팔 + 돔 카메라, 중간 상자
      const h = (o.h as number) ?? 8, [ax, az] = dirOf((o.armBearing as number) ?? 0), A = (o.arm as number) ?? 1.2;
      if (o.style === 'ledArm') {
        // 사진 9번 194°: 짙은 회색 각진 기둥 + 가로 팔 끝 납작한 LED 등(기울어짐), 팔 밑 작은 검은 카메라 둘, 3.6 m 에 흰 원통 카메라, 3.1 m 회색 함
        const bb = (o.armBearing as number) ?? 0;
        box(m.darkGrey, o.x, y0 + h / 2, o.z, 0.16, h, 0.16, bb);
        cyl(m.darkGrey, [o.x, y0 + h - 0.25, o.z], [o.x + ax * A, y0 + h - 0.25, o.z + az * A], 0.045);
        { const g = new THREE.BoxGeometry(0.34, 0.07, 0.62); g.rotateX(0.35); g.rotateY(-rad(bb)); g.translate(o.x + ax * (A + 0.25), y0 + h - 0.15, o.z + az * (A + 0.25)); put(m.darkGrey, g); }
        for (const t of [0.45, 0.8]) { const g = new THREE.CylinderGeometry(0.04, 0.04, 0.2, 8); g.rotateX(Math.PI / 2); g.rotateY(-rad(bb)); g.translate(o.x + ax * A * t, y0 + h - 0.4, o.z + az * A * t); put(m.black, g); }
        for (let k = 0; k < ((o.cams as number) ?? 1); k++) { const cb = bb + 180 + k * 70, [cx, cz] = dirOf(cb), g = new THREE.CylinderGeometry(0.08, 0.08, 0.42, 10); g.rotateX(Math.PI / 2 - 0.2); g.rotateY(-rad(cb)); g.translate(o.x + cx * 0.3, y0 + 3.6, o.z + cz * 0.3); put(m.white, g); }
        box(m.grey, o.x - ax * 0.25, y0 + 3.1, o.z - az * 0.25, 0.4, 0.5, 0.25, bb);
        break;
      }
      if (o.crown === 'cage') {
        // 통신 기둥 (사진 7번 194·239°): 굵은 아연 도금 기둥(~0.45 m), 1/3 높이 이음 고리, 꼭대기에 둥근 철망 바구니(지름 ~1.5 m, 높이 ~1.3 m) 안에 안테나 판, 위에 작은 뚜껑과 피뢰침
        cyl(m.grey, [o.x, y0, o.z], [o.x, y0 + h - 1.4, o.z], 0.23, 0.17);
        cyl(m.grey, [o.x, y0 + h / 3 - 0.15, o.z], [o.x, y0 + h / 3 + 0.15, o.z], 0.27, 0.27);
        const R0 = 0.75, yb = y0 + h - 1.4, yt = y0 + h - 0.1;
        for (const y of [yb, yb + 0.45, yt]) { const t = new THREE.TorusGeometry(R0, 0.03, 5, 24); t.rotateX(Math.PI / 2); t.translate(o.x, y, o.z); put(m.grey, t); }
        for (let k = 0; k < 12; k++) { const q = (k / 12) * Math.PI * 2; cyl(m.grey, [o.x + Math.cos(q) * R0, yb, o.z + Math.sin(q) * R0], [o.x + Math.cos(q) * R0, yt, o.z + Math.sin(q) * R0], 0.02, 0.02, 4); }
        for (let k = 0; k < 3; k++) { const q = (k / 3) * Math.PI * 2 + 0.4; box(m.white, o.x + Math.cos(q) * 0.42, yb + 0.65, o.z + Math.sin(q) * 0.42, 0.28, 1.1, 0.1, 90 - (q * 180) / Math.PI); }
        cyl(m.grey, [o.x, yb, o.z], [o.x, yt + 0.25, o.z], 0.14, 0.14);
        cyl(m.grey, [o.x, yt + 0.25, o.z], [o.x, yt + 1.6, o.z], 0.025, 0.015, 4);
        break;
      }
      cyl(o.color === 'brown' ? m.darkGrey : m.grey, [o.x, y0, o.z], [o.x, y0 + h, o.z], 0.13, 0.09);
      if ((o.cams as number ?? 1) > 0) {
        cyl(m.grey, [o.x, y0 + h - 0.4, o.z], [o.x + ax * A, y0 + h - 0.4, o.z + az * A], 0.04);
        const bearing=(o.armBearing as number)??0;
        placeParts(fixture('trafficDome'),o.x+ax*A,y0+h-.4,o.z+az*A,bearing);
        if((o.cams as number)>1)placeParts(fixture('trafficFixed'),o.x+ax*A*.5,y0+h-.4,o.z+az*A*.5,bearing);
      }
      box(m.cabinet, o.x, y0 + 3.2, o.z, 0.4, 0.55, 0.25, (o.armBearing as number) ?? 0);
      break;
    }
    case 'regSign': {
      const b = (o.faceBearing as number) ?? 0, h = (o.h as number) ?? 2.6, s = (o.size as number) ?? 0.6;
      const list=(o.signs as string[]|undefined)??[o.sign as string];
      if(!list.some(k=>knownPlate(SIGN_NUM[k])||(k==='text'&&o.text)))break;
      cyl(m.grey,[o.x,y0,o.z],[o.x,y0+h+s/2,o.z],.04);
      placeParts(fixture('foot76'),o.x,y0,o.z,b);
      list.forEach((k, i) => sign(o.x, y0 + h - i * (s + 0.08), o.z, b, k, s, o.text as string | undefined));
      if (list.includes('yieldLed')) {   /* 태양광 LED 표지: 검은 상자 몸통 + 위 태양광 판 (사진 35번 329°) */
        const [fx, fz] = dirOf(b); box(m.black, o.x - fx * 0.03, y0 + h, o.z - fz * 0.03, s, s, 0.08, b);
        cyl(m.grey, [o.x, y0 + h + s / 2, o.z], [o.x, y0 + h + s / 2 + 0.25, o.z], 0.03);
        const g = new THREE.BoxGeometry(s * 0.95, 0.04, s * 0.6); g.rotateX(0.5); g.rotateY(-rad(b) + Math.PI); g.translate(o.x, y0 + h + s / 2 + 0.3, o.z); put(m.darkGrey, g);
      }
      if (o.plate) { const [fx, fz] = dirOf(b); plate(textPlate(o.plate as string), o.x + fx * 0.03, y0 + h - list.length * (s + 0.08) + s / 2 - 0.25, o.z + fz * 0.03, s * 1.1, 0.45, b); }
      break;
    }
    case 'railing': {
      // 파이프 난간: 선 line [[x,z]…], 높이 h(0.9), 가로대 rails 개, 기둥 2m 마다
      const line = o.line as number[][], h = (o.h as number) ?? 0.9, n = (o.rails as number) ?? 2;
      if (o.posts === 'wbeam') {
        // W형 방호울타리 (사진 33번 104·149·194°): 아연도금 골판 띠(높이 0.31, 가운데 h−0.2) + 각기둥 2m 마다
        const SPw = (o.spacing as number) ?? 2;
        for (let k = 1; k < line.length; k++) {
          const [ax, az] = line[k - 1], [bx, bz] = line[k], L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
          const brg = Math.atan2(bx - ax, -(bz - az)) * 180 / Math.PI, np = Math.max(1, Math.ceil(L / 1));   // 띠는 1 m 이하 조각마다 그 자리 땅 높이
          for (let q = 0; q < np; q++) { const t = (q + 0.5) / np, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = H(x, z) + lift;
            // sides 2 (2026-12-12 길 감사, HD C3 type 2 가운데 방호울타리): 양면형 — 기둥 양쪽 0.2 m 에 띠 (도로안전시설 지침 표준형, 사진 없음 → inferred)
            const ux = (bx - ax) / L, uz = (bz - az) / L;
            for (const off of o.sides === 2 ? [-0.2, 0.2] : [0]) for (const dy of [-0.08, 0.08]) box(m.steel, x - uz * off, y + h - 0.2 + dy, z + ux * off, 0.045, 0.15, L / np + 0.04, brg); }
          for (let s2 = 0; s2 <= L + 1e-6; s2 += SPw) { const t = s2 / L, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = H(x, z) + lift; box(m.grey, x, y + (h - 0.05) / 2, z, 0.1, h - 0.05, 0.1, brg); }
        }
        break;
      }
      // posts: 'dark' → 검은 각기둥 + 주황 반사판, 가로대는 스테인리스 (12·34·8 번 지점 길가 난간)
      const darkPosts = o.posts === 'dark', medPosts = o.posts === 'median', brownPosts = o.posts === 'brown', SP = (o.spacing as number) ?? (o.posts === 'brown' ? 3 : 2);
      // posts: 'median' → 중앙선 무단횡단 방지 울타리 (사진 13번 0·60·104°, 17번): 검은 기둥이 둘씩 짝, 위·가운데 노란 반사띠, 짙은 회색 가로대
      const mat = medPosts ? m.darkGrey : darkPosts ? m.grey : brownPosts ? m.steel : o.color === 'white' ? m.white : o.color === 'yellow' ? m.yellow : o.color === 'dark' ? m.darkGrey : m.grey;
      const post = (x: number, y: number, z: number, r: number) => {
        if (medPosts) { for (const sg of [-0.11, 0.11]) { const qx = x + PDX * sg, qz = z + PDZ * sg; const g = new THREE.BoxGeometry(0.07, h + 0.05, 0.07); g.translate(qx, y + (h + 0.05) / 2, qz); put(m.black, g); for (const yy of [h - 0.1, h * 0.45]) { const q = new THREE.BoxGeometry(0.075, 0.1, 0.075); q.translate(qx, y + yy, qz); put(m.yellow, q); } } return; }
        // posts: 'brown' → 짙은 갈색 각기둥 + 스테인리스 가로대 (사진 27번 149°, 화단 둘레)
        if (brownPosts) { for (const sg of [-0.13, 0.13]) { const g = new THREE.BoxGeometry(0.1, h + 0.1, 0.1); g.translate(x + PDX * sg, y + (h + 0.1) / 2, z + PDZ * sg); put(m.darkBrown, g); } return; }   /* 사진 27번 149°: 이음매마다 기둥 둘씩 짝, 약 3 m 간격 */
        if (!darkPosts) { cyl(mat, [x, y, z], [x, y + h, z], r, r, 6); return; }
        const g = new THREE.BoxGeometry(0.08, h + 0.08, 0.08); g.translate(x, y + (h + 0.08) / 2, z); put(m.black, g);
        if (r >= 0.035) { const q = new THREE.BoxGeometry(0.085, 0.16, 0.085); q.translate(x, y + h - 0.12, z); put(m.orange, q); }   // 주황 반사판은 끝·꺾인 기둥에만 (사진 12번 0·60·329°)
      };
      const yAt = (x: number, z: number) => H(x, z) + lift;
      let acc = 0, next = 0, PDX = 0, PDZ = 0;
      for (let k = 0; k < line.length; k++) {
        { const [ax, az] = line[Math.max(0, k - 1)], [bx, bz] = line[Math.max(1, k)], LL = Math.hypot(bx - ax, bz - az) || 1; PDX = (bx - ax) / LL; PDZ = (bz - az) / LL; }
        const [x, z] = line[k], y = yAt(x, z);
        if (k) {
          const [px, pz] = line[k - 1], py = yAt(px, pz), seg = Math.hypot(x - px, z - pz);
          const np = Math.max(1, Math.ceil(seg / 1));   // 가로대는 1 m 이하 조각마다 그 자리 땅 높이 (꼭짓점 높이는 그대로)
          for (let q = 0; q < np; q++) { const t0 = q / np, t1 = (q + 1) / np, ax = px + (x - px) * t0, az = pz + (z - pz) * t0, bx = px + (x - px) * t1, bz = pz + (z - pz) * t1, ay = q ? yAt(ax, az) : py, by = q + 1 < np ? yAt(bx, bz) : y;
            for (let r = 1; r <= n; r++) { const hh = medPosts ? h * (r === n ? 0.97 : 0.2 + (0.6 * (r - 1)) / Math.max(1, n - 1)) : (h * r) / n; cyl(mat, [ax, ay + hh, az], [bx, by + hh, bz], medPosts ? 0.03 : 0.024, medPosts ? 0.03 : 0.024, 6); } }
          // 사이 기둥
          if (!(brownPosts && seg < SP * 1.3)) for (let s = next - acc; s < seg; s += SP) {   /* brown: 꼭짓점이 잰 기둥 자리 — 짧은 칸엔 사이 기둥 없음 */ const t = s / seg; if (s < 0) continue; const qx = px + (x - px) * t, qz = pz + (z - pz) * t, qy = yAt(qx, qz); post(qx, qy, qz, 0.03); }
          acc += seg; next = Math.ceil(acc / SP) * SP;
        }
        post(x, y, z, 0.035);
      }
      break;
    }
    case 'parkingBooth': {
      // 주차 관리 부스 (2026-12-12 길 감사, 사진 bgfne3 239·wo9je1 284): 스테인리스 아래 판(1.0 m) + 유리 띠(짙은 틀) + 납작한 스테인리스 지붕 덮개. w×d×h, faceBearing = 창 앞면
      const w = (o.w as number) ?? 1.6, d = (o.d as number) ?? 1.2, h = (o.h as number) ?? 2.7, b = (o.faceBearing as number) ?? 0, y = H(o.x as number, o.z as number) + lift, [fx, fz] = dirOf(b), rx = -fz, rz = fx;
      const low = 1.0, cap = 0.22, gH = h - low - cap;
      box(m.steel, o.x as number, y + low / 2, o.z as number, w, low, d, b);   // 아래 판
      box(m.darkGrey, o.x as number, y + low + gH / 2, o.z as number, w - 0.3, gH - 0.05, d - 0.3, b);   // 안 (사진: 유리 너머가 어두움)
      box(m.glass, o.x as number, y + low + gH / 2, o.z as number, w - 0.06, gH, d - 0.06, b);   // 유리 띠
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(m.darkGrey, (o.x as number) + rx * u * (w / 2 - 0.03) + fx * v * (d / 2 - 0.03), y + low + gH / 2, (o.z as number) + rz * u * (w / 2 - 0.03) + fz * v * (d / 2 - 0.03), 0.06, gH, 0.06, b);   // 모서리 틀
      box(m.darkGrey, (o.x as number) + fx * (d / 2 - 0.02), y + low + gH / 2, (o.z as number) + fz * (d / 2 - 0.02), 0.05, gH, 0.04, b);   // 앞 창 가운데 틀
      box(m.steel, o.x as number, y + h - cap / 2, o.z as number, w + 0.16, cap, d + 0.16, b);   // 지붕 덮개 (처마 0.08)
      break;
    }
    case 'crashCushion': {
      // 충격흡수시설 (2026-12-12 길 감사, HD C3 type 7): 표준형 노란 몸통 len×w×h + 앞면 검은 사선 띠 — 사진 없음 → inferred. bearing = 앞면이 보는 쪽
      const len = (o.len as number) ?? 1.8, w = (o.w as number) ?? 0.6, h = (o.h as number) ?? 0.85, b = (o.bearing as number) ?? 0, [fx, fz] = dirOf(b), y = H(o.x as number, o.z as number) + lift;
      const cx = (o.x as number) - fx * len / 2, cz = (o.z as number) - fz * len / 2;   // x,z = 앞면 가운데
      box(m.yellow, cx, y + h / 2, cz, w, h, len, b);
      for (const k of [-1, 0, 1]) {   // 앞면 사선 띠 셋 (45°)
        const g = new THREE.BoxGeometry(0.09, h * 0.62, 0.012); g.rotateZ(Math.PI / 4);
        g.translate(k * 0.19, 0, 0); g.rotateY(-(b * Math.PI) / 180 + Math.PI); g.translate((o.x as number) + fx * 0.007, y + h / 2, (o.z as number) + fz * 0.007); put(m.black, g);
      }
      break;
    }
    case 'bollards': {
      const style = (o.style as string) ?? 'steel';
      for (const [x, z] of o.pts as number[][]) {
        const y = H(x, z) + lift;
        if (style === 'stone') { const g = new THREE.CylinderGeometry(0.2, 0.22, 0.7, 16); g.translate(x, y + 0.35, z); put(m.granite, g); }
        else { cyl(style === 'dark' ? m.darkGrey : style === 'yellow' ? m.yellow : m.steel, [x, y, z], [x, y + 0.85, z], 0.075, 0.075, 12); const t = new THREE.SphereGeometry(0.075, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); t.translate(x, y + 0.85, z); put(style === 'dark' ? m.darkGrey : m.steel, t); }
      }
      break;
    }
    case 'flagPole': {
      const h = (o.h as number) ?? 9, [fx, fz] = dirOf((o.flagBearing as number) ?? 90);
      cyl(m.steel, [o.x, y0, o.z], [o.x, y0 + h, o.z], 0.05, 0.035, 10);
      const ball = new THREE.SphereGeometry(0.07, 10, 8); ball.translate(o.x, y0 + h + 0.05, o.z); put(m.steel, ball);
      const fw = (o.fw as number) ?? 1.35, fh = fw * 2 / 3;
      const g = new THREE.PlaneGeometry(fw, fh, 6, 1);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) { const u = p.getX(i) + fw / 2; p.setZ(i, Math.sin(u * 3.2) * 0.12 * u / fw); }
      g.translate(fw / 2, 0, 0); g.computeVertexNormals();
      if (o.limp) { g.rotateZ(-Math.PI / 2 + 0.18); g.translate(0.02, 0, 0); }   // 바람 없이 늘어진 깃발 (사진 1번 0°): 기둥을 따라 아래로
      g.rotateY(-Math.atan2(fz, fx)); g.translate(o.x, y0 + ((o.flagTop as number) ?? h - 0.15) - (o.limp ? 0 : fh / 2), o.z);
      add(g, flagMat((o.flag as string) ?? 'taegukgi'), { cast: true, receive: false });
      break;
    }
    case 'figure': {
      // 흰 조형 판 (사람·말): 높이 h, 두께 0.12, 앞 방위 faceBearing — 모양은 shape(person|child|horse)
      const b = (o.faceBearing as number) ?? 0, hh = (o.h as number) ?? 1.6, sh = new THREE.Shape(), kind = (o.shape as string) ?? 'person';
      if (kind === 'horse') {
        const s = hh / 1.5;
        sh.moveTo(-0.9 * s, 0); sh.lineTo(-0.75 * s, 0); sh.lineTo(-0.7 * s, 0.6 * s); sh.lineTo(0.45 * s, 0.6 * s); sh.lineTo(0.5 * s, 0); sh.lineTo(0.65 * s, 0); sh.lineTo(0.68 * s, 0.75 * s);
        sh.lineTo(0.95 * s, 1.25 * s); sh.lineTo(1.1 * s, 1.15 * s); sh.lineTo(0.85 * s, 1.5 * s); sh.lineTo(0.6 * s, 1.35 * s); sh.lineTo(0.45 * s, 1.0 * s); sh.lineTo(-0.75 * s, 1.0 * s); sh.lineTo(-1.0 * s, 0.75 * s); sh.lineTo(-0.9 * s, 0);
      } else {
        if (kind === 'boy' || kind === 'girl') {
          // 사진 4번 149°: 흰 오려 낸 판 — 모자 쓴 소년(왼팔을 들어 가리킴), 단발머리 소녀 (높이 1 = hh)
          const pts = FIG_PTS[kind];
          sh.moveTo(pts[0][0] * hh, pts[0][1] * hh); for (const [px, py] of pts.slice(1)) sh.lineTo(px * hh, py * hh); sh.lineTo(pts[0][0] * hh, pts[0][1] * hh);
        } else if (kind === 'slender') {
          // 사진 1번 0°: 가늘고 긴 흰 사람 판 — 작은 머리, 좁은 어깨, 몸에 붙은 팔(손 아래로), 두 다리 사이 좁은 틈, 굵기 고르지 않은 거친 외곽
          const s = hh;
          const pts: [number, number][] = [[-0.07, 0], [-0.02, 0], [-0.01, 0.42], [0.01, 0.42], [0.02, 0], [0.07, 0], [0.06, 0.45], [0.1, 0.62], [0.12, 0.42], [0.15, 0.43], [0.13, 0.66], [0.1, 0.8], [0.05, 0.84], [0.04, 0.87],
            [0.055, 0.93], [0.03, 0.985], [-0.03, 0.985], [-0.055, 0.93], [-0.04, 0.87], [-0.05, 0.84], [-0.1, 0.8], [-0.13, 0.66], [-0.15, 0.43], [-0.12, 0.42], [-0.1, 0.62], [-0.06, 0.45]];
          sh.moveTo(pts[0][0] * s, 0); for (const [px, py] of pts.slice(1)) sh.lineTo(px * s * ((o.wide as number) ?? 1), py * s); sh.lineTo(pts[0][0] * s, 0);
        } else {
        const s = hh / 1.7, w = kind === 'child' ? 0.8 : 1;
        sh.moveTo(-0.22 * s * w, 0); sh.lineTo(-0.05 * s, 0); sh.lineTo(-0.03 * s, 0.75 * s); sh.lineTo(0.03 * s, 0.75 * s); sh.lineTo(0.05 * s, 0); sh.lineTo(0.22 * s * w, 0); sh.lineTo(0.16 * s * w, 0.8 * s);
        sh.lineTo(0.3 * s * w, 1.3 * s); sh.lineTo(0.18 * s, 1.42 * s); sh.lineTo(0.1 * s, 1.42 * s); sh.absarc(0, 1.55 * s, 0.14 * s, -1.2, Math.PI + 1.2, false); sh.lineTo(-0.18 * s, 1.42 * s); sh.lineTo(-0.3 * s * w, 1.3 * s); sh.lineTo(-0.16 * s * w, 0.8 * s); sh.lineTo(-0.22 * s * w, 0);
        }
      }
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 1, curveSegments: 10 });
      g.translate(0, 0, -0.05); g.rotateY(-rad(b) + Math.PI); g.translate(o.x, y0 + ((o.base as number) ?? 0), o.z); put(m.figureWhite, g);
      // 앞뒤 면의 검은 선 그림 (얼굴·옷 선, 사진 4번 149°) — 사진에서 옮긴 그림
      if (kind === 'boy' || kind === 'girl' || kind === 'horse') for (const side of [1, -1]) {
        const W = hh * (kind === 'horse' ? 1.6 : 0.8), pl = new THREE.PlaneGeometry(W, hh);
        if (side < 0) pl.rotateY(Math.PI);
        pl.translate(0, hh / 2, side * 0.075); pl.rotateY(-rad(b) + Math.PI); pl.translate(o.x, y0 + ((o.base as number) ?? 0), o.z); put(figArt(kind, side), pl);
      }
      const st = new THREE.BoxGeometry(0.3, 0.06, 0.3); st.translate(o.x, y0 + 0.03, o.z); put(m.darkGrey, st);
      break;
    }
    case 'cabinet': {
      const b = (o.faceBearing as number) ?? 0, w = (o.w as number) ?? 1.0, d = (o.d as number) ?? 0.6, h = (o.h as number) ?? 1.5;
      box(m.granite, o.x, y0 + 0.1, o.z, w + 0.1, 0.2, d + 0.1, b);
      box(o.color === 'grey' ? m.grey : o.color === 'brown' ? m.darkBrown : m.cabinet, o.x, y0 + 0.2 + h / 2, o.z, w, h, d, b);
      box(o.color === 'grey' ? m.grey : o.color === 'brown' ? m.darkBrown : m.cabinet, o.x, y0 + 0.2 + h + 0.03, o.z, w + 0.08, 0.06, d + 0.08, b);
      if (o.print) { const [fx, fz] = dirOf(b); plate(cabinetPrint(Math.round(Math.abs(o.x * 7 + o.z * 13)) % 9973 + 1), o.x + fx * (d / 2 + 0.01), y0 + 0.2 + h / 2, o.z + fz * (d / 2 + 0.01), w * 0.98, h * 0.98, b); }
      if (o.louvre) {
        // 사진 8번 0°·60°: 철제 함 — 위 테두리(처마)가 밖으로 나오고, 옆·앞 위쪽에 가로 환기 날개(살)
        const mat = o.color === 'brown' ? m.darkBrown : m.cabinet, [fx, fz] = dirOf(b), [rx, rz] = [-fz, fx];
        box(mat, o.x, y0 + 0.2 + h + 0.1, o.z, w + 0.3, 0.08, d + 0.3, b);
        for (let yy = y0 + 0.2 + h * 0.55; yy < y0 + 0.2 + h - 0.12; yy += 0.11) {
          for (const sg of [1, -1]) {
            box(m.brown, o.x + fx * sg * (d / 2 + 0.03), yy, o.z + fz * sg * (d / 2 + 0.03), w * 0.8, 0.04, 0.06, b);           // 앞·뒤
            box(m.brown, o.x + rx * sg * (w / 2 + 0.03), yy, o.z + rz * sg * (w / 2 + 0.03), 0.06, 0.04, d * 0.75, b);          // 옆
          }
        }
        // 앞 문 테두리 + 작은 회색 계량기 함 (사진 오른쪽 위)
        box(m.grey, o.x + fx * (d / 2 + 0.04) + rx * w * 0.32, y0 + 0.2 + h * 0.62, o.z + fz * (d / 2 + 0.04) + rz * w * 0.32, 0.22, 0.28, 0.08, b);
      }
      break;
    }
    case 'lawn': {
      // 잔디 띠 (사진 27·31번: 연석과 난간 사이 풀밭): 고리 ring 을 인도 윗면 높이에 얇게 (Poly Haven leafy_grass)
      const ring = dens(o.ring as number[][], true), sh = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, H(ring[0][0], ring[0][1]) + lift - 0.02, 0);
      { const h0 = H(ring[0][0], ring[0][1]); dr = (x, z) => H(x, z) - h0; }
      put(lawnMat(), g); dr = null;
      break;
    }
    case 'hedgeBed': {
      // 화단: 고리 ring 안을 다듬은 관목 덩어리로 (높이 h), 테두리 화강석 (높이 0.25, 폭 0.2)
      // smooth: 꼭짓점 몇 개로 잰 둥근 화단 끝을 곡선으로 (Chaikin, 잰 점 사이만 깎음 — 사진 12번 0·60°: 화단이 휘어진 연석을 따라 돎)
      let ring = o.ring as number[][]; const hh = (o.h as number) ?? 0.8;
      for (let it = 0; it < ((o.smooth as number) ?? 0); it++) { const q: number[][] = []; for (let i = 0; i < ring.length; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length]; q.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]); } ring = q; }
      const ringD = dens(ring, true); { const h0 = H(ring[0][0], ring[0][1]); dr = (x, z) => H(x, z) - h0; }   // 땅 따르기: 판·옆면은 1 m 이하 테두리(ringD)로, 덩이·띠 배치는 잰 고리 그대로 (평평한 땅에선 예전과 같음)
      const shape = new THREE.Shape(ringD.map(([x, z]) => new THREE.Vector2(x, -z)));
      const y = H(ring[0][0], ring[0][1]) + lift;
      const edge = new THREE.Shape(ringD.map(([x, z]) => new THREE.Vector2(x, -z)));
      // 화강석 테두리 (사진 1번 0·60°: 낮은 회색 돌, 관목은 그 뒤): 다듬은 화단은 폭 0.2 띠, 나머지는 판 전체
      if (!o.clipped) { const eg = new THREE.ExtrudeGeometry(edge, { depth: 0.25, bevelEnabled: false }); eg.rotateX(-Math.PI / 2); eg.translate(0, y, 0); put(m.granite, eg); }
      else { let ar = 0; for (let i = 0; i < ring.length; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length]; ar += ax * bz - bx * az; }
        for (let i = 0; i < ring.length; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], ex = bx - ax, ez = bz - az, L = Math.hypot(ex, ez); if (L < 0.05) continue;
          const nx = (ar > 0 ? -ez : ez) / L, nz = (ar > 0 ? ex : -ex) / L;
          const np = Math.max(1, Math.ceil(L / 1));   // 1 m 이하 조각 (이음은 겹치지 않게, 양 끝만 예전처럼 0.05 m 더)
          for (let q = 0; q < np; q++) { const t0 = q / np - (q === 0 ? 0.05 / L : 0), t1 = (q + 1) / np + (q === np - 1 ? 0.05 / L : 0), tm = (t0 + t1) / 2;
            box(m.granite, ax + ex * tm + nx * 0.09, y + 0.13, az + ez * tm + nz * 0.09, 0.22, 0.26, (t1 - t0) * L, (Math.atan2(ex, -ez) * 180) / Math.PI); } } }
      // 속 (짙은 초록, 틈 메움) + 잎 덩어리를 촘촘히 (plant: replicaBuild 의 관목 인스턴스) — 윗면을 다듬은 듯 평평하게
      const core = new THREE.ExtrudeGeometry(shape, { depth: hh * 0.7, bevelEnabled: false }); core.rotateX(-Math.PI / 2); core.translate(0, y + 0.05, 0);
      if (!o.clipped) add(core, m.hedge, CAST);
      if (o.clipped) {
        // 사진 1번 0·60·329°: 둥글게 다듬은 관목 — 연석 쪽 테두리 생울타리(둥근 윗면) + 안쪽 둥근 덩이들, 사이는 흙(멀칭)
        const band = (o.grassBand as number) ?? 0; const tone = (o.tone as number) ?? 1;   /* tone: 관목 초록 밝기 배율 (사진 27번: 더 짙음) */
        const toned = (g: THREE.BufferGeometry) => { const C = g.getAttribute('color'); if (C && tone !== 1) for (let k = 0; k < C.count; k++) C.setXYZ(k, C.getX(k) * tone, C.getY(k) * tone, C.getZ(k) * tone); return g; };   /* grassBand: 테두리 안쪽 잔디 띠 폭 (사진 27번 149°: 난간과 관목 사이 잔디) */
        const mulch = new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelEnabled: false });   /* 화강석(0.26)보다 낮게 — 옆면이 돌 띠 뒤에 숨음 */ mulch.rotateX(-Math.PI / 2); mulch.translate(0, y, 0); put(band > 0 ? lawnMat() : m.darkBrown, mulch);
        let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        const inside = (x: number, z: number) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
        // 화단 가장자리(고리)까지 거리: 안쪽 +, 밖 −
        const sdRing = (x: number, z: number) => { let d = 1e9; for (let i = 0; i < ring.length; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez))); d = Math.min(d, Math.hypot(x - ax - ex * t, z - az - ez * t)); } return inside(x, z) ? d : -d; };
        // 덩이는 화강석 테두리 안에 (사진 1번 0·60°: 연석·테두리 돌이 보이고 관목은 그 뒤로 물러남) — 덩이 둘레가 고리에서 SET m 안쪽에 들도록 줄이고, 안 되면 심지 않음
        const SET = 0.15 + band;
        const fits = (x: number, z: number, r: number, sx: number, ang: number) => { for (let q = 0; q < 12; q++) { const lx = Math.cos((q / 12) * Math.PI * 2) * r * sx, lz = Math.sin((q / 12) * Math.PI * 2) * r; if (sdRing(x + lx * Math.cos(ang) + lz * Math.sin(ang), z - lx * Math.sin(ang) + lz * Math.cos(ang)) < SET) return false; } return true; };
        const mound = (x: number, z: number, r0: number, hgt0: number, sx = 1, ang = 0) => { let r = r0; while (r > 0.18 && !fits(x, z, r, sx, ang)) r *= 0.85; if (r <= 0.18) return; const hgt = hgt0 * Math.min(1, 0.6 + 0.4 * r / r0); const g = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(r * sx, hgt, r); { const P = g.getAttribute('position'); for (let i = 0; i < P.count; i++) { const px = P.getX(i), pz = P.getZ(i); P.setY(i, P.getY(i) * (1 + 0.07 * Math.sin(px * 9.1 + pz * 6.3 + x) * Math.cos(pz * 8.7 - px * 4.1 + z))); } g.computeVertexNormals(); }   // 다듬은 윗면이 살짝 울퉁불퉁 (사진 4번 104·149°)
          const hv = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5) % 1, tr = 0.8 + hv * 0.28, tg = 0.85 + ((hv * 7.13) % 1) * 0.2;   /* 덩이마다 초록이 조금씩 다름 */ g.rotateY(ang); g.translate(x, y + 0.25, z); { const P = g.getAttribute('position'), U = g.getAttribute('uv'); for (let i = 0; i < P.count; i++) U.setXY(i, (P.getX(i) + P.getY(i) * 0.6) * 5, (P.getZ(i) - P.getY(i) * 0.6) * 5); }
          { const P = g.getAttribute('position'), N = g.getAttribute('normal'), C = new Float32Array(P.count * 3); for (let i = 0; i < P.count; i++) { const up = Math.max(0, N.getY(i)), k = 1 + 0 * up   /* 빛 흉내 뺌 */; C[i * 3] = k * tr; C[i * 3 + 1] = k * tg; C[i * 3 + 2] = k * 0.9 * tr; } g.setAttribute('color', new THREE.BufferAttribute(C, 3)); } put(clippedMat(), toned(g)); put(leafCardMat(), leafSkin(g, (o.leafDensity as number) ?? 700)); };
        // keepClear: 화단 안에 선 조형물(글자·말·사람 판) 둘레는 비움 — 덩이가 그것들을 덮지 않게 (사진 1·2번: 글자와 조형이 관목 위로 다 보임)
        const KC = (o.keepClear as number[][] | undefined) ?? [];
        const clear = (x: number, z: number, r: number) => KC.some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < cr + r);
        // 테두리: 이어진 낮은 생울타리 (사진 1번 0·60°: 화강석 테두리 뒤로 한 줄로 다듬은 회양목 — 둥근 덩이 줄이 아니라 윗면이 둥근 띠)
        //  단면 = 폭 0.8 m, 높이 0.95·h, 위가 반타원. 변마다 0.5 m 조각으로 이어 붙이고, 조형물 둘레(keepClear)와 고리 밖으로 나가는 조각은 뺌
        const cx0 = ring.reduce((a, q) => a + q[0], 0) / ring.length, cz0 = ring.reduce((a, q) => a + q[1], 0) / ring.length;
        const HW = 0.4, HH = hh * 0.95, prof = new THREE.Shape();
        //  윗면: 사진 12번 0·60°: 위가 평평하게 깎인 회양목 띠, 윗모서리가 또렷함 → 평평한 윗면 + 모서리만 작게 둥글림 (r 0.1)
        { const RC = 0.22; /* 2026-12-10 사진 12번 60° 가까이: 윗면이 둥근 덩이들로 울퉁불퉁 — 모서리 반지름 0.1→0.22 */ const LIP = 0.08;   /* 2026-12-10 조정자: 깎은 윗면이 옆면보다 8 cm 튀어나옴 (사진 12번 60°: 윗입술 밑 옆면이 그늘) */ prof.moveTo(-HW + LIP, 0); prof.lineTo(-HW, HH - RC);
          for (let q = 1; q <= 4; q++) { const a = Math.PI - (q / 8) * Math.PI; prof.lineTo(-HW + RC + Math.cos(a) * RC, HH - RC + Math.sin(a) * RC); }
          for (let q = 4; q <= 8; q++) { const a = Math.PI - (q / 8) * Math.PI; prof.lineTo(HW - RC + Math.cos(a) * RC, HH - RC + Math.sin(a) * RC); }
          prof.lineTo(HW - LIP, 0); prof.lineTo(-HW + LIP, 0); }
        for (let i = 0; i < ring.length; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az), ex = (bx - ax) / L, ez = (bz - az) / L;
          const sg = sdRing(ax + ex * L / 2 - ez * 0.3, az + ez * L / 2 + ex * 0.3) > 0 ? 1 : -1, nx = -ez * sg, nz = ex * sg, inset = 0.15 + HW + band;
          let run0 = -1;
          const flush = (t1: number) => { if (run0 < 0) return; const len = t1 - run0; if (len > 0.3) { const g = new THREE.ExtrudeGeometry(prof, { depth: len, steps: Math.ceil(len / 0.1), bevelEnabled: false, curveSegments: 1 }); g.rotateY(Math.atan2(ex, ez)); g.translate(ax + ex * run0 + nx * inset, y + 0.25, az + ez * run0 + nz * inset);
              { const P = g.getAttribute('position'), U = g.getAttribute('uv'); for (let k = 0; k < P.count; k++) U.setXY(k, (P.getX(k) + P.getY(k) * 0.6) * 5, (P.getZ(k) - P.getY(k) * 0.6) * 5); }
              const CL = new Float32Array(g.getAttribute('position').count).fill(0.5);
              { const P = g.getAttribute('position'); for (let k = 0; k < P.count; k++) { const yy = P.getY(k) - (y + 0.25); if (yy < 0.05) continue; const X = P.getX(k), Y = P.getY(k), Z = P.getZ(k), w = Math.min(1, yy / (HH * 0.4));
                const n1 = Math.sin(X * 5.3 + Z * 3.1) * Math.cos(Z * 4.7 - X * 2.3) + 0.5 * Math.sin(X * 13.1 - Z * 9.7 + Y * 7.3), n2 = Math.sin(Z * 6.1 - X * 3.7 + Y * 5.9) + 0.5 * Math.cos(X * 11.3 + Z * 12.7), n3 = Math.cos(X * 7.9 + Z * 5.3 - Y * 4.1) + 0.5 * Math.sin(Z * 14.3 + X * 10.1);
                const clump = 0.6 * (Math.sin(X * 7.7 + Z * 2.9) * Math.sin(Z * 8.3 - X * 3.3) * 0.5 + 0.5) + 0.4 * (Math.sin(X * 15.1 + Z * 6.7) * Math.sin(Z * 16.3 - X * 7.1) * 0.5 + 0.5);   /* 0.4 m + 0.2 m 덩이 (사진 12번 60°: 낱포기 덩이와 그 사이 짙은 틈) */
                const gap = clump < 0.3 ? 0.06 * (0.3 - clump) / 0.3 : 0, rel = (0.07 * (clump - 0.5) - gap) * w;   /* 틈은 안으로 파임 */
                const sl = (X - (ax + ex * run0 + nx * inset)) * nx + (Z - (az + ez * run0 + nz * inset)) * nz, sg2 = sl >= 0 ? 1 : -1, top = yy > HH * 0.75;
                CL[k] = clump; P.setXYZ(k, X + 0.02 * n2 * w + (top ? 0 : sg2 * nx * rel), Y + (yy > HH * 0.3 ? 0.015 * n1 + (top ? rel * 1.3 : 0) : 0.01 * n1), Z + 0.02 * n3 * w + (top ? 0 : sg2 * nz * rel)); } }   // (사진 12번: 윗면·모서리 또렷 — 흔들림 작게) 다듬었어도 울퉁불퉁한 겉 (사진 1·12번: 매끈한 관이 아님)
              g.computeVertexNormals();
              { const P = g.getAttribute('position'), N = g.getAttribute('normal'), C = new Float32Array(P.count * 3); for (let k = 0; k < P.count; k++) { const up = Math.max(0, N.getY(k)), c = 1 + 0 * up   /* 빛 흉내 뺌 */, hv = Math.abs(Math.sin(Math.floor(P.getX(k) * 1.3) * 12.99 + Math.floor(P.getZ(k) * 1.3) * 78.23) * 43758.5) % 1, tr = 0.82 + hv * 0.22; C[k * 3] = c * tr; C[k * 3 + 1] = c * (0.9 + hv * 0.12); C[k * 3 + 2] = c * 0.88 * tr; } g.setAttribute('color', new THREE.BufferAttribute(C, 3)); }
              { const P = g.getAttribute('position'), A = new Float32Array(P.count); for (let k = 0; k < P.count; k++) { const yy = Math.max(0, P.getY(k) - (y + 0.25)), c = CL[k], sm = Math.min(1, Math.max(0, (c - 0.15) / 0.6));
                  A[k] = (0.5 + 0.5 * sm * sm * (3 - 2 * sm)) * (yy > HH * 0.75 ? 1 : 0.7 + 0.3 * Math.min(1, yy / HH)); } g.setAttribute('treeAO', new THREE.BufferAttribute(A, 1)); }   /* 덩이 꼭대기 1, 틈 0.5, 윗입술 밑 옆면 0.7–0.9 (땅 가까울수록 하늘 덜 봄) */
              put(clippedBandMat(), toned(g)); put(leafBandMat(), leafSkin(g, (o.leafDensity as number) ?? 700)); } run0 = -1; };
          for (let t = 0; t < L; t += 0.25) { const px = ax + ex * (t + 0.125) + nx * inset, pz = az + ez * (t + 0.125) + nz * inset;
            const ok = !clear(px, pz, 0.3) && sdRing(px + nx * HW, pz + nz * HW) >= 0.1 && sdRing(px - nx * HW, pz - nz * HW) >= 0.1;
            if (ok && run0 < 0) run0 = t; if (!ok) flush(t); }
          flush(L); }
        // 안쪽 덩이 (사진 1번: 크기 0.5–1.5 m 제각각, 자리 불규칙, 서로 붙어 이어짐): 의사난수로 흩뿌리고 반지름에 맞춰 높이도 다르게
        let sd = Math.round(Math.abs(cx0 * 13 + cz0 * 7)) % 99991 + 7; const rr = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
        const area = (x1 - x0) * (z1 - z0), n = Math.round(area / 0.45);   // 사진 1·4번: 화단 속이 관목으로 꽉 참 (흙이 거의 안 보임)
        for (let k = 0; k < n; k++) { const xx = x0 + rr() * (x1 - x0), zz = z0 + rr() * (z1 - z0), r = 0.25 + rr() * 0.5;
          if (inside(xx, zz) && inside(xx + r, zz) && inside(xx - r, zz) && inside(xx, zz + r) && inside(xx, zz - r) && !clear(xx, zz, r)) mound(xx, zz, r, hh * (0.5 + r * 0.5) * (0.85 + rr() * 0.25), 0.8 + rr() * 0.9, rr() * 6); }
        break;
      }
      if (plant) {
        let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        const inside = (x: number, z: number) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, zi] = ring[i], [xj, zj] = ring[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
        const st = o.wild ? 0.55 : 0.34;   // 다듬은 회양목·사철 생울타리는 잎이 잘아 촘촘히 작게 (사진 1번 0·60°)
        for (let x = x0 + 0.2; x < x1; x += st) for (let z = z0 + 0.2; z < z1; z += st) if (inside(x, z)) {
          const q = Math.abs(Math.sin(x * 3.7 + z * 5.3) * 43758.5) % 1;   // wild: 다듬지 않은 화단 (억새·관목 키가 제각각)
          if (o.wild) plant(x + (q - 0.5) * 0.4, z + (Math.cos(x * 4.3 - z * 9.7) * 0.2), y + 0.05, 0.6 + q * 0.7, (hh * (0.5 + q * 1.1)) / 0.84);
          else plant(x + (Math.sin(x * 12.9 + z * 7.1) * 0.06), z + Math.cos(x * 4.3 - z * 9.7) * 0.06, y + 0.05, 0.38, hh / 0.84);
        }
      }
      dr = null; break;
    }
    case 'tree': {
      // 잰 나무: 모양 k (trees.ts: 0 느티 / 4 소나무 …), 꼭대기 높이 h, 수관 폭 배율 w
      const k = (o.k as number) ?? 0, src = treeGeo(k, treeVariantAt(o.x, o.z));
      if (!src.boundingBox) src.computeBoundingBox();
      const top = src.boundingBox!.max.y, s = ((o.h as number) ?? top) / top, w = s * ((o.w as number) ?? 1);
      const g = src.clone(); g.userData = {};
      // 수관만 넓힘 (줄기 굵기는 그대로): 아래 35 % 높이까지는 s, 그 위는 w
      { const P = g.getAttribute('position') as THREE.BufferAttribute, yb = top * 0.35;
        for (let i = 0; i < P.count; i++) { const y = P.getY(i), f = y < yb ? s : w; P.setXYZ(i, P.getX(i) * f, y * s, P.getZ(i) * f); }
        P.needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere(); }
      g.rotateY((o.ry as number) ?? Math.abs(o.x * 7.3 + o.z * 3.1) % 6.28); g.translate(o.x, H(o.x, o.z) + ((o.lift as number | undefined) ?? 0.1), o.z);
      add(g, (TM ??= treeMaterials()) as unknown as THREE.Material, CAST);
      break;
    }
    case 'coolingTowers': {
      // 냉각탑 n 대 (스테인리스, 옆면 루버, 위 원통 덮개 + 모터) 가 앞면(faceBearing) 길이 len, 깊이 depth 안에 나란히, 둘레 철 울타리 fenceH, 앞 울타리에 현수막
      const b = (o.faceBearing as number) ?? 0, [fx, fz] = dirOf(b), [rx, rz] = [-fz, fx];
      const L = (o.len as number) ?? 9, D = (o.depth as number) ?? 4, n = (o.n as number) ?? 4, fh = (o.fenceH as number) ?? 1.8;
      const at = (r: number, f: number) => [o.x + rx * r + fx * f, o.z + rz * r + fz * f];
      const uw = (L - 0.6) / n, ud = D - 1.0, bh = (o.unitH as number) ?? 2.7;   // 몸통 높이: 사진 12번 60° (울타리 1.8 m 위로 ~0.9 m, 덮개·모터 더해 ~3.4 m)
      for (let i = 0; i < n; i++) {
        const r = -L / 2 + 0.3 + uw * (i + 0.5), [cx, cz] = at(r, 0);
        box((CT_MAT ??= new THREE.MeshStandardMaterial({ color: '#6c7176', metalness: 0.3, roughness: 0.6 })), cx, y0 + bh / 2, cz, uw - 0.08, bh, ud, b);   // 무광 스테인리스 (사진 12번: 하늘을 비추지 않는 중간 회색)
        for (const e of [-1, 1]) for (let j = 0; j < Math.floor((bh - 0.35) / 0.12); j++) { const [lx, lz] = at(r + e * ((uw - 0.08) / 2 + 0.015), 0); box(m.darkGrey, lx, y0 + 0.25 + j * 0.12, lz, 0.03, 0.035, ud - 0.25, b); }   // 짧은 옆면 루버
        for (const side of [1, -1]) for (let j = 0; j < Math.floor((bh - 0.35) / 0.12); j++) {   // 루버 (앞·뒤 긴 면)
          const [lx, lz] = at(r, side * (ud / 2 + 0.015));
          box(m.darkGrey, lx, y0 + 0.25 + j * 0.12, lz, uw - 0.3, 0.035, 0.03, b);
        }
        for (const e of [-1, 1]) { const [px, pz] = at(r + e * (uw / 2 - 0.08), ud / 2 + 0.03); box(CT_MAT!, px, y0 + bh / 2, pz, 0.12, bh, 0.06, b); }
        cyl(CT_MAT!, [cx, y0 + bh, cz], [cx, y0 + bh + 0.38, cz], Math.min(uw, ud) * 0.44, Math.min(uw, ud) * 0.4, 20);
        cyl(m.grey, [cx, y0 + bh + 0.38, cz], [cx, y0 + bh + 0.62, cz], 0.12, 0.12, 10);
        cyl(CT_MAT!, [cx, y0 + bh + 0.62, cz], [cx, y0 + bh + 0.95, cz], 0.16, 0.16, 10);
      }
      // 울타리: 둘레 사각 (앞 F = D/2), 세로 살 0.13 m, 위·아래 가로대, 2.5 m 마다 각기둥
      const corners = [at(-L / 2, D / 2), at(L / 2, D / 2), at(L / 2, -D / 2), at(-L / 2, -D / 2)];
      for (let c = 0; c < 4; c++) {
        const [ax, az] = corners[c], [bx, bz] = corners[(c + 1) % 4], seg = Math.hypot(bx - ax, bz - az);
        for (const yy of [0.12, fh - 0.05]) cyl(m.darkGrey, [ax, y0 + yy, az], [bx, y0 + yy, bz], 0.025, 0.025, 6);
        for (let s = 0; s < seg; s += 0.13) { const t = s / seg; cyl(m.darkGrey, [ax + (bx - ax) * t, y0, az + (bz - az) * t], [ax + (bx - ax) * t, y0 + fh, az + (bz - az) * t], 0.016, 0.016, 4); }
        for (let s = 0; s < seg; s += 2.5) { const t = s / seg; box(m.darkGrey, ax + (bx - ax) * t, y0 + (fh + 0.1) / 2, az + (bz - az) * t, 0.1, fh + 0.1, 0.1, b); }
      }
      if (o.banner) {
        const bw = (o.bannerW as number) ?? 6.4, [bx, bz] = at((o.bannerR as number) ?? 0, D / 2 + 0.04);
        const bhh = (o.bannerH as number) ?? bw * 0.15; plate(bannerFace(o.banner as string[]), bx, y0 + fh - bhh / 2 - 0.02, bz, bw, bhh, b);   // 울타리 위쪽에 맴 (사진 12번 60°: 관목 위로 다 보임)
      }
      break;
    }
    case 'busStopPost': {
      // 가로변 정류장 표지 기둥 (서울 표준형, 사진 CKfpKJ 243·k6Wcxr 194): 회색 기둥 2.8 m, 위에 빨간 테 원판(버스 그림) Ø0.34, 1.1–2.2 m 에 세로 노선판 0.32×1.1. 판 앞 = faceBearing
      const b = (o.faceBearing as number) ?? 0, [fx, fz] = dirOf(b);
      cyl(m.grey, [o.x, y0, o.z], [o.x, y0 + 2.8, o.z], 0.038, 0.038, 10);
      box(m.white, o.x + fx * 0.06, y0 + 1.65, o.z + fz * 0.06, 0.34, 1.12, 0.05, b);
      plate(stopBoardFace((o.name as string) ?? ''), o.x + fx * 0.088, y0 + 1.65, o.z + fz * 0.088, 0.32, 1.1, b);
      plate(stopDiscFace(), o.x + fx * 0.045, y0 + 2.62, o.z + fz * 0.045, 0.34, 0.34, b);
      break;
    }
    case 'parkCam': {
      // 불법주정차 단속 CCTV (서울 표준형): 회색 기둥 h (6), 꼭대기 짧은 팔 + 카메라 상자, 2.4–3.2 m 노란 안내판 (앞 = faceBearing), 팔 = armBearing
      const h = (o.h as number) ?? 6, b = (o.faceBearing as number) ?? 0, [fx, fz] = dirOf(b), [ax, az] = dirOf((o.armBearing as number) ?? b);
      cyl(m.grey, [o.x, y0, o.z], [o.x, y0 + h, o.z], 0.07, 0.06, 12);
      cyl(m.grey, [o.x, y0 + h - 0.15, o.z], [o.x + ax * 0.8, y0 + h - 0.15, o.z + az * 0.8], 0.035);
      box(m.white, o.x + ax * 0.85, y0 + h - 0.35, o.z + az * 0.85, 0.16, 0.18, 0.42, (o.armBearing as number) ?? b);
      box(m.yellow, o.x + fx * 0.09, y0 + 2.8, o.z + fz * 0.09, 0.52, 0.66, 0.03, b);
      plate(parkNoticeFace(), o.x + fx * 0.108, y0 + 2.8, o.z + fz * 0.108, 0.5, 0.62, b);
      break;
    }
    case 'wallSign': {
      // 벽 끝·기둥 없는 안내판 (2026-12-12 길 감사): 판 w×h, 밑 높이 bottom, 두께 d, 앞 방위 faceBearing, style mallEntrance | metroTotem, 글 lines
      const b = (o.faceBearing as number) ?? 0, [fx, fz] = dirOf(b), W = (o.w as number) ?? 1, Hh = (o.h as number) ?? 1, bot = (o.bottom as number) ?? 0, D = (o.d as number) ?? 0.08;
      const style = (o.style as string) ?? 'mallEntrance';
      box(style === 'metroTotem' ? m.black : m.darkGrey, o.x, y0 + bot + Hh / 2, o.z, W, Hh, D, b);
      plate(wallSignFace(style, (o.lines as string[]) ?? []), o.x + fx * (D / 2 + 0.005), y0 + bot + Hh / 2, o.z + fz * (D / 2 + 0.005), W - 0.02, Hh - 0.02, b);
      break;
    }
    case 'billboard': {
      // 기둥 하나 위 큰 광고판: 판 w×h, 밑 높이 bottom, 앞 방위 faceBearing, 글 lines (사진 그대로, 가게 이름 살짝 바꿈)
      const b = (o.faceBearing as number) ?? 0, [fx, fz] = dirOf(b), W = (o.w as number) ?? 9, Hh = (o.h as number) ?? 4.5, bot = (o.bottom as number) ?? 7;
      box(m.grey, o.x, y0 + (bot + 0.6) / 2, o.z, 0.9, bot + 0.6, 0.9, b);
      box(m.darkGrey, o.x, y0 + bot + Hh / 2, o.z, W + 0.3, Hh + 0.3, 0.6, b);
      plate(billboardFace((o.lines as string[]) ?? []), o.x + fx * 0.31, y0 + bot + Hh / 2, o.z + fz * 0.31, W, Hh, b);
      break;
    }
    case 'railBanner': {
      // 난간에 묶은 현수막: 선 a→b, 밑 높이 base (0.1), 높이 h (0.9), 글 lines, style
      const [a, b2] = o.line as number[][], L = Math.hypot(b2[0] - a[0], b2[1] - a[1]), hh = (o.h as number) ?? 0.9;
      const bear = (Math.atan2(b2[0] - a[0], -(b2[1] - a[1])) * 180) / Math.PI - 90;   // 판이 선을 따라가게 (앞 = 선의 왼쪽)
      const mx = (a[0] + b2[0]) / 2, mz = (a[1] + b2[1]) / 2;
      const by = H(mx, mz) + lift + ((o.base as number) ?? 0.1) + hh / 2, bm = railBannerFace((o.lines as string[]) ?? [], (o.style as string) ?? 'white');
      for (const turn of [0, Math.PI]) {   // 앞뒤 두 면 (어느 쪽에서 봐도 글이 바로 읽힘)
        const [ox, oz] = dirOf(bear + (turn ? 180 : 0));
        const g = new THREE.PlaneGeometry(L, hh); g.rotateY(-rad(bear) + Math.PI + turn); g.translate(mx + ox * 0.01, by, mz + oz * 0.01);
        add(g, bm, { cast: false, receive: true });
      }
      break;
    }
    case 'nameSign': {
      // 기둥(있는 것: x,z) 위 armH 높이에서 armBearing 쪽으로 armLen 가로 팔, 아래에 도로명판 (w×h, 앞 faceBearing, 앞뒤 두 면)
      const ab = (o.armBearing as number) ?? 0, [ax, az] = dirOf(ab), L = (o.armLen as number) ?? 1.7, ah = (o.armH as number) ?? 3.7;
      cyl(m.grey, [o.x, y0 + ah, o.z], [o.x + ax * L, y0 + ah, o.z + az * L], 0.035, 0.035, 8);
      const W = (o.w as number) ?? 1.4, Hh = (o.h as number) ?? 0.42, d = (o.at as number) ?? L * 0.55, fb = (o.faceBearing as number) ?? 0;
      const mat = nameSignFace((o.name as string) ?? '', (o.en as string) ?? '', (o.left as string) ?? '', (o.right as string) ?? '');
      const cx = o.x + ax * d, cz = o.z + az * d, cy = y0 + ah - 0.06 - Hh / 2;
      box(m.darkGrey, cx, cy, cz, W - 0.1, Hh - 0.04, 0.03, fb);
      for (const t of [0, 180]) { const [fx, fz] = dirOf(fb + t); plate(mat, cx + fx * 0.02, cy, cz + fz * 0.02, W, Hh, fb + t); }
      break;
    }
    case 'roadGuide': {
      // 회색 기둥 h, armH 에서 armBearing 쪽 armLen 팔 (버팀 사선), 팔 끝 쪽에 안내판 w×hh (앞 faceBearing, 뒤는 회색), 팔 위 작은 초록 판 top
      const h = (o.h as number) ?? 6.4, ab = (o.armBearing as number) ?? 0, [ax, az] = dirOf(ab), L = (o.armLen as number) ?? 3.5, ah = (o.armH as number) ?? 6.0;
      cyl(m.grey, [o.x, y0, o.z], [o.x, y0 + h, o.z], 0.12, 0.09);
      cyl(m.grey, [o.x, y0 + ah, o.z], [o.x + ax * L, y0 + ah, o.z + az * L], 0.06, 0.05, 10);
      cyl(m.grey, [o.x, y0 + ah - 0.9, o.z], [o.x + ax * L * 0.4, y0 + ah, o.z + az * L * 0.4], 0.035, 0.035, 8);
      const W = (o.w as number) ?? 3.0, Hh = (o.hh as number) ?? 1.35, fb = (o.faceBearing as number) ?? 0, [fx, fz] = dirOf(fb);
      const d = L - W / 2 - 0.1, cx = o.x + ax * d, cz = o.z + az * d, cy = y0 + ah - 0.1 - Hh / 2;
      box(m.grey, cx - fx * 0.03, cy, cz - fz * 0.03, W, Hh, 0.05, fb);
      plate(roadGuideFace((o.band as string) ?? '', (o.name as string) ?? '', (o.en as string) ?? ''), cx + fx * 0.0, cy, cz + fz * 0.0, W, Hh, fb);
      if (o.top) { const tx = o.x + ax * (L - 0.7), tz = o.z + az * (L - 0.7); box(m.grey, tx - fx * 0.03, y0 + ah + 0.3, tz - fz * 0.03, 1.0, 0.42, 0.04, fb); plate(textPlateGreen(o.top as string), tx, y0 + ah + 0.3, tz, 1.0, 0.42, fb); }
      break;
    }
    case 'utilityPole': {
      // 콘크리트 전봇대 h(11): 위 가로 팔(애자), 변압기 통 (사진에 있을 때 trans)
      const h = (o.h as number) ?? 11, b = (o.armBearing as number) ?? 0, [ax, az] = dirOf(b);
      cyl(m.cabinet, [o.x, y0, o.z], [o.x, y0 + h, o.z], 0.2, 0.13, 14);
      if (o.guard) { for (let k = 0; k < 6; k++) cyl(k % 2 ? m.black : m.yellow, [o.x, y0 + k * 0.18, o.z], [o.x, y0 + (k + 1) * 0.18, o.z], 0.225, 0.225, 14);   // 아래 노랑·검정 띠 보호대 + 회색 함·케이블 관 (사진 16번 239°)
        box(m.grey, o.x + ax * 0.32, y0 + 3.6, o.z + az * 0.32, 0.4, 0.5, 0.25, b); box(m.grey, o.x - ax * 0.3, y0 + 1.6, o.z - az * 0.3, 0.3, 1.4, 0.2, b); cyl(m.darkGrey, [o.x + az * 0.25, y0, o.z - ax * 0.25], [o.x + az * 0.25, y0 + 6, o.z - ax * 0.25], 0.06, 0.06, 6); }
      cyl(m.darkGrey, [o.x - ax * 1.0, y0 + h - 0.5, o.z - az * 1.0], [o.x + ax * 1.0, y0 + h - 0.5, o.z + az * 1.0], 0.05, 0.05, 6);
      if (o.trans) { const [px, pz] = [-az, ax]; cyl(m.grey, [o.x + px * 0.45, y0 + h - 3.6, o.z + pz * 0.45], [o.x + px * 0.45, y0 + h - 2.4, o.z + pz * 0.45], 0.28, 0.28, 14); }
      break;
    }
    case 'fingerPost': {
      // 보행자 방향 안내 기둥: 짙은 회색 네모 기둥 h, 날개판 blades [{ko, en, y, left}] — 앞(faceBearing)에서 볼 때 left 면 왼쪽으로 뻗음, 앞뒤 두 면
      const h = (o.h as number) ?? 3.8, fb = (o.faceBearing as number) ?? 0, [fx, fz] = dirOf(fb), [lx, lz] = [-fz, fx];   // 앞에서 보는 사람의 왼쪽
      box(m.darkGrey, o.x, y0 + h / 2, o.z, 0.14, h, 0.14, fb);
      for (const bl of (o.blades as { ko: string; en?: string; y: number; left?: boolean }[]) ?? []) {
        const W = 1.0, H = 0.22, sg = bl.left === false ? -1 : 1, cx = o.x + lx * sg * (W / 2 + 0.07), cz = o.z + lz * sg * (W / 2 + 0.07);
        box(m.darkGrey, cx, y0 + bl.y, cz, W, H, 0.04, fb);
        plate(fingerFace(bl.ko, bl.en ?? '', sg > 0), cx + fx * 0.025, y0 + bl.y, cz + fz * 0.025, W, H, fb);
        plate(fingerFace(bl.ko, bl.en ?? '', sg < 0), cx - fx * 0.025, y0 + bl.y, cz - fz * 0.025, W, H, fb + 180);
      }
      break;
    }
    case 'liftTower': {
      // 지하철 승강기 유리탑 (사진 21번 0°·60°): 초록빛 유리 네 벽 + 초록 회색 틀(모서리·세로살 ~1.2 m·높이 2/3 가로띠), 납작 지붕(처마), 문 위 작은 유리 차양, 화강석 받침
      const b = (o.faceBearing as number) ?? 0, W = (o.w as number) ?? 2.5, D = (o.d as number) ?? 3.5, h = (o.h as number) ?? 4.5, [fx, fz] = dirOf(b), [rx, rz] = [-fz, fx];
      box(m.granite, o.x, y0 + 0.15, o.z, W + 0.2, 0.3, D + 0.2, b);
      for (const [sx, sz, ww, dd] of [[0, D / 2, W, 0.02], [0, -D / 2, W, 0.02], [W / 2, 0, 0.02, D], [-W / 2, 0, 0.02, D]] as number[][])
        box(m.liftGlass, o.x + rx * sx + fx * sz, y0 + 0.3 + (h - 0.6) / 2, o.z + rz * sx + fz * sz, ww, h - 0.6, dd, b);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(m.liftFrame, o.x + rx * sx * W / 2 + fx * sz * D / 2, y0 + h / 2, o.z + rz * sx * W / 2 + fz * sz * D / 2, 0.12, h, 0.12, b);
      for (const yy of [0.32, (h - 0.3) * 0.66, h - 0.32]) for (const [sx, sz, ww, dd] of [[0, D / 2, W, 0.08], [0, -D / 2, W, 0.08], [W / 2, 0, 0.08, D], [-W / 2, 0, 0.08, D]] as number[][])
        box(m.liftFrame, o.x + rx * sx + fx * sz, y0 + yy, o.z + rz * sx + fz * sz, ww, 0.1, dd, b);
      for (const t of [-1 / 3, 1 / 3]) for (const sz of [-1, 1]) box(m.liftFrame, o.x + rx * t * W + fx * sz * D / 2, y0 + h / 2, o.z + rz * t * W + fz * sz * D / 2, 0.06, h - 0.6, 0.06, b);
      for (const t of [-1 / 4, 0, 1 / 4]) for (const sx of [-1, 1]) box(m.liftFrame, o.x + rx * sx * W / 2 + fx * t * D, y0 + h / 2, o.z + rz * sx * W / 2 + fz * t * D, 0.06, h - 0.6, 0.06, b);
      box(m.liftFrame, o.x, y0 + h - 0.1, o.z, W + 0.4, 0.2, D + 0.4, b);
      box(m.liftGlass, o.x + fx * (D / 2 + 0.6), y0 + 2.6, o.z + fz * (D / 2 + 0.6), W * 0.9, 0.04, 1.2, b);
      box(m.darkGrey, o.x + fx * (D / 2 + 0.03), y0 + 1.25, o.z + fz * (D / 2 + 0.03), 1.0, 2.2, 0.04, b);
      break;
    }
    case 'vendorStall': {
      // 가로판매대 (사진 3번 194·239·284°): 짙은 회색 철제 상자 w×d×h, 앞(faceBearing)이 열린 판매대 + 위로 내민 어두운 차양,
      //  진열 상자·물건(작은 색 상자들), 옆에 덧댄 천막 (teal) — 고정 구조물
      const b = (o.faceBearing as number) ?? 0, W = (o.w as number) ?? 2.6, D = (o.d as number) ?? 1.8, h = (o.h as number) ?? 2.3, [fx, fz] = dirOf(b), [rx, rz] = [-fz, fx];
      box(m.darkGrey, o.x - fx * 0.2, y0 + h / 2, o.z - fz * 0.2, W, h, D - 0.4, b);                         // 몸
      box(m.darkGrey, o.x, y0 + h + 0.06, o.z, W + 0.3, 0.12, D + 0.2, b);                                     // 지붕
      { const g = new THREE.BoxGeometry(W + 0.3, 0.05, 1.1); g.rotateX(0.32); g.rotateY(-rad(b) + Math.PI); g.translate(o.x + fx * (D / 2 + 0.45), y0 + h - 0.15, o.z + fz * (D / 2 + 0.45)); put(m.black, g); }   // 앞 차양
      box(m.white, o.x + fx * (D / 2 - 0.05), y0 + 0.9, o.z + fz * (D / 2 - 0.05), W * 0.92, 0.06, 0.5, b);   // 진열대
      let sd = 31; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
      const cols = [m.redPaint, m.yellow, m.orange, m.white, m.teal, m.pink];
      for (let k = 0; k < 14; k++) { const t = (r() - 0.5) * W * 0.85, yy = 0.95 + Math.floor(r() * 3) * 0.32, s2 = 0.12 + r() * 0.12;
        box(cols[k % cols.length], o.x + rx * t + fx * (D / 2 - 0.25), y0 + yy + s2 / 2, o.z + rz * t + fz * (D / 2 - 0.25), s2 * 1.3, s2, s2, b); }
      for (let k = 0; k < 6; k++) { const t = (r() - 0.5) * W, s2 = 0.3 + r() * 0.15; box(m.brown, o.x + rx * t + fx * (D / 2 + 0.3), y0 + s2 / 2, o.z + rz * t + fz * (D / 2 + 0.3), s2 * 1.4, s2, s2, b + r() * 20); }   // 바닥 상자
      if (o.wing) {
        // 왼쪽에 붙은 작은 판매대 (사진 3번 239°: 회색 철제, 앞 위 갈색 차양, 옆 청록 판)
        const wl = o.wing as number, cx = o.x + rx * (W / 2 + wl / 2), cz = o.z + rz * (W / 2 + wl / 2);
        box(m.grey, cx - fx * 0.2, y0 + 1.05, cz - fz * 0.2, wl, 2.1, D - 0.6, b);
        box(m.teal, cx - fx * 0.2 + rx * (wl / 2 + 0.02), y0 + 1.4, cz - fz * 0.2 + rz * (wl / 2 + 0.02), 0.04, 0.9, D - 0.8, b);
        const g = new THREE.BoxGeometry(wl + 0.2, 0.05, 1.0); g.rotateX(0.3); g.rotateY(-rad(b) + Math.PI); g.translate(cx + fx * (D / 2 + 0.15), y0 + 2.05, cz + fz * (D / 2 + 0.15)); put(m.brown, g);
      }
      // 매단 물건 (차양 끝 아래)
      for (let k = 0; k < 6; k++) { const t = (k / 5 - 0.5) * W * 0.8; box(cols[(k + 2) % cols.length], o.x + rx * t + fx * (D / 2 + 0.75), y0 + h - 0.55, o.z + rz * t + fz * (D / 2 + 0.75), 0.18, 0.3, 0.12, b); }
      break;
    }
    case 'trailer': {
      // 붙박이 트레일러 가게 (사진 1번 60·104°): 짙은 빨강 상자 w×d×h, 위 테두리, 옆(faceBearing 쪽) 노란 간판 글씨, 아래 바퀴, 끝에 회색 문, 옆에 흰 실외기
      const b = (o.faceBearing as number) ?? 0, W = (o.w as number) ?? 4.5, D = (o.d as number) ?? 2, h = (o.h as number) ?? 2.5, [fx, fz] = dirOf(b), [rx, rz] = [-fz, fx];
      box(m.maroon, o.x, y0 + 0.45 + (h - 0.45) / 2, o.z, W, h - 0.45, D, b);
      box(m.darkGrey, o.x, y0 + h + 0.04, o.z, W + 0.1, 0.08, D + 0.1, b);
      box(m.black, o.x, y0 + 0.4, o.z, W * 0.9, 0.12, D * 0.8, b);
      for (const sg of [-1, 1]) { const g = new THREE.CylinderGeometry(0.36, 0.36, 0.22, 16); g.rotateZ(Math.PI / 2); g.rotateY(-rad(b)); g.translate(o.x + rx * 0.4 + fx * sg * (D / 2 - 0.1), y0 + 0.36, o.z + rz * 0.4 + fz * sg * (D / 2 - 0.1)); put(m.black, g); }
      plate(trailerSign((o.sign as string) ?? ''), o.x + fx * (D / 2 + 0.02), y0 + h - 0.55, o.z + fz * (D / 2 + 0.02), W * 0.6, W * 0.6 * 160 / 512, b);
      box(m.grey, o.x + rx * (W / 2 + 0.02), y0 + 1.4, o.z + rz * (W / 2 + 0.02), 0.04, 1.9, D * 0.55, b);
      box(m.white, o.x - rx * (W / 2 - 0.3) + fx * (D / 2 + 0.25), y0 + 1.6, o.z - rz * (W / 2 - 0.3) + fz * (D / 2 + 0.25), 0.7, 0.55, 0.35, b);
      break;
    }
    case 'adBooth': {
      // 길가 판매대·광고 부스 (사진 28번 0·60°): 짙은 회색 철 상자 w×d×h + 위 테두리, 길 쪽(faceBearing) 면에 광고 판(poster)
      const b = (o.faceBearing as number) ?? 0, W = (o.w as number) ?? 2.6, D = (o.d as number) ?? 1.6, h = (o.h as number) ?? 2.3, [fx, fz] = dirOf(b);
      box(m.darkGrey, o.x, y0 + h / 2, o.z, W, h, D, b); box(m.black, o.x, y0 + h + 0.05, o.z, W + 0.12, 0.1, D + 0.12, b);
      box(m.black, o.x + fx * (D / 2 + 0.02), y0 + 0.75 + 0.62, o.z + fz * (D / 2 + 0.02), W * 0.92, 1.3, 0.04, b);
      plate(posterFace((o.poster as string[]) ?? []), o.x + fx * (D / 2 + 0.05), y0 + 0.75 + 0.62, o.z + fz * (D / 2 + 0.05), W * 0.88, W * 0.88 * 240 / 512, b);
      break;
    }
    case 'cover': {
      // 보도 위 맨홀·빗물받이 (길 세션이 원 찾기로 잡고 눈으로 확인한 자리): round 지름 d / grate 타원 격자 w×d, 보도 면과 같은 높이 (+0.01)
      const d = (o.d as number) ?? 0.8;
      if (o.shape === 'grate') {
        const b = (o.faceBearing as number) ?? 0, w = (o.w as number) ?? d * 1.3;
        box(m.darkBrown, o.x, y0 + 0.008, o.z, w, 0.02, d, b);
        const [fx, fz] = dirOf(b), [rx, rz] = [-fz, fx];
        for (let k = -3; k <= 3; k++) box(m.black, o.x + rx * k * (w / 8), y0 + 0.019, o.z + rz * k * (w / 8), 0.035, 0.005, d * 0.8, b);
        void fx;
      } else {
        put(coverMaterial(), coverLidGeometry(o.x, y0 + 0.02, o.z, d / 2, ((o.rot as number) ?? 0)));   // 길 세션 공용 CC0 주철 뚜껑 (ambientCG ManholeCover006)
        const ring = new THREE.CylinderGeometry(d / 2 + 0.06, d / 2 + 0.06, 0.012, 28); ring.translate(o.x, y0 + 0.004, o.z); put(m.darkGrey, ring);
      }
      break;
    }
    case 'busShelter': {
      // 정류장 지붕: 길이 len, 깊이 1.8, 높이 2.6, 앞(찻길) 방위 faceBearing; 뒷벽 유리, 의자
      const b = (o.faceBearing as number) ?? 0, L = (o.len as number) ?? 6, [fx, fz] = dirOf(b), [rx, rz] = [-fz, fx];
      // 사진 10번 60·104°: 짙은 각진 기둥(0.1 m), 두꺼운 지붕 판(0.22 m, 앞으로 내밈), 뒤 유리벽은 짙은 틀 안 맑은 유리 (가운데 가로살)
      for (const s of [-L / 2 + 0.15, -L / 6, L / 6, L / 2 - 0.15]) box(m.darkGrey, o.x + rx * s - fx * 0.72, y0 + 1.3, o.z + rz * s - fz * 0.72, 0.1, 2.6, 0.1, b);
      for (const s of [-L / 2 + 0.15, L / 2 - 0.15]) box(m.darkGrey, o.x + rx * s + fx * 0.55, y0 + 1.3, o.z + rz * s + fz * 0.55, 0.1, 2.6, 0.1, b);
      box(m.darkGrey, o.x + fx * 0.1, y0 + 2.7, o.z + fz * 0.1, L + 0.2, 0.22, 2.2, b);
      box(m.liftGlass, o.x - fx * 0.72, y0 + 1.35, o.z - fz * 0.72, L - 0.3, 2.3, 0.02, b);
      box(m.darkGrey, o.x - fx * 0.72, y0 + 1.25, o.z - fz * 0.72, L - 0.3, 0.06, 0.06, b); box(m.darkGrey, o.x - fx * 0.72, y0 + 0.2, o.z - fz * 0.72, L - 0.3, 0.06, 0.06, b);
      box(m.steel, o.x - fx * 0.4, y0 + 0.45, o.z - fz * 0.4, L * 0.6, 0.06, 0.4, b);
      if (o.band) plate(shelterBand(o.band as string), o.x + fx * 1.01, y0 + 2.45, o.z + fz * 1.01, L, 0.3, b);   // 앞 처마 밑 띠 (정류장 이름)
      if (o.adEnd) {
        // 끝 광고 상자 (사진 10번 60°: 짙은 틀, 안 밝은 광고, 높이 ~2 m, 폭 ~1.2 m) — adEnd: +1 오른쪽 끝 / -1 왼쪽 끝 (찻길에서 볼 때)
        const sg = o.adEnd as number, cx = o.x + rx * sg * (L / 2 + 0.1), cz = o.z + rz * sg * (L / 2 + 0.1);
        box(m.darkGrey, cx, y0 + 1.15, cz, 0.18, 2.1, 1.3, b);
        const ad = lightboxAd(); plate(ad, cx + rx * sg * 0.1, y0 + 1.2, cz + rz * sg * 0.1, 1.1, 1.75, b + sg * 90); plate(ad, cx - rx * sg * 0.1, y0 + 1.2, cz - rz * sg * 0.1, 1.1, 1.75, b - sg * 90);
      }
      if (o.bis) {
        // 버스 안내 단말 기둥 (초록·회색, 화면): bis = 정류장 가운데에서 오른쪽(+)으로 m
        const t = o.bis as number, cx = o.x + rx * t + fx * 0.6, cz = o.z + rz * t + fz * 0.6;
        box(m.darkGrey, cx, y0 + 1.1, cz, 0.45, 2.2, 0.3, b); box(m.binGreen, cx + fx * 0.16, y0 + 1.5, cz + fz * 0.16, 0.38, 1.1, 0.02, b); box(m.black, cx + fx * 0.17, y0 + 1.6, cz + fz * 0.17, 0.3, 0.55, 0.02, b);
      }
      break;
    }
    case 'block': {
      // 그 밖의 덩어리 구조물(환기탑·돌기둥·노점 부스·화분 상자…): 상자 w×d×h, 재질 mat — 사진 크기 그대로
      const mats: Record<string, THREE.Material> = { binGreen: m.binGreen, blue: m.blueBin, wood: m.wood, red: m.redPaint, brown: m.brown, pink: m.pink, granite: m.granite, steel: m.steel, grey: m.grey, dark: m.darkGrey, beige: m.cabinet, white: m.white, black: m.black, glass: m.glass, green: m.hedge, yellow: m.yellow, maroon: m.maroon };
      if (o.mat === 'recycle') {
        // 재활용 통 (사진 12번 60°): 연회색 몸통, 앞면 색 판(초록/흰), 색 뚜껑(초록/파랑) + 검은 투입구 둘
        const b = (o.faceBearing as number) ?? 0, [fx, fz] = dirOf(b), [rx, rz] = [-fz, fx], W = (o.w as number) ?? 0.42, D = (o.d as number) ?? 0.4, h = (o.h as number) ?? 0.85;
        box(m.grey, o.x, y0 + h / 2, o.z, W, h, D, b);
        box(o.front === 'white' ? m.white : m.binGreen, o.x + fx * (D / 2 + 0.005), y0 + h * 0.42, o.z + fz * (D / 2 + 0.005), W * 0.86, h * 0.62, 0.01, b);
        box(o.lid === 'blue' ? m.blueBin : m.binGreen, o.x, y0 + h + 0.03, o.z, W + 0.02, 0.06, D + 0.02, b);
        for (const u of [-0.1, 0.1]) cyl(m.black, [o.x + rx * u + fx * (D / 2), y0 + h - 0.1, o.z + rz * u + fz * (D / 2)], [o.x + rx * u + fx * (D / 2 + 0.012), y0 + h - 0.1, o.z + rz * u + fz * (D / 2 + 0.012)], 0.045, 0.045, 12);
        break;
      }
      if (o.mat === 'bench') {
        // 등받이 없는 나무 살 벤치 (사진 169:060·22:060): 길이 w (오른쪽 방향), 깊이 d, 앉는 면 높이 h.
        //  slats 줄 수, slatW 살 폭, slatT 살 두께 (살 사이 틈 = 남는 깊이를 고르게), legs 다리 틀 수 (양 끝 + 고른 간격), legW 다리 판 두께, legUp 다리 틀이 앉는 면 위로 솟는 높이 (칸막이)
        const b = (o.faceBearing as number) ?? 0, W = (o.w as number) ?? 1.8, D = (o.d as number) ?? 0.45, h = (o.h as number) ?? 0.45;
        const n = Math.max(1, (o.slats as number) ?? 5), sw = Math.min(D / n, (o.slatW as number) ?? 0.075), st = (o.slatT as number) ?? 0.035;
        const nl = Math.max(2, (o.legs as number) ?? 2), lw = (o.legW as number) ?? 0.05, up = (o.legUp as number) ?? 0;
        const [fx, fz] = dirOf(b), [rx, rz] = [-fz, fx], gap = n > 1 ? (D - n * sw) / (n - 1) : 0;
        const legMat = o.legColor === 'grey' ? m.steel : m.black;
        for (let i = 0; i < n; i++) { const v = -D / 2 + sw / 2 + i * (sw + gap); box(m.wood, o.x + fx * v, y0 + h - st / 2, o.z + fz * v, W, st, sw, b); }
        for (let k = 0; k < nl; k++) {
          const u = -W / 2 + 0.12 + (k * (W - 0.24)) / (nl - 1), cx = o.x + rx * u, cz = o.z + rz * u;
          box(legMat, cx + fx * (D / 2 - 0.03), y0 + (h - st) / 2, cz + fz * (D / 2 - 0.03), lw, h - st, 0.05, b);    // 앞다리
          box(legMat, cx - fx * (D / 2 - 0.03), y0 + (h - st) / 2, cz - fz * (D / 2 - 0.03), lw, h - st, 0.05, b);    // 뒷다리
          box(legMat, cx, y0 + h - st - 0.03, cz, lw, 0.05, D, b);                                                   // 살 받침
          box(legMat, cx, y0 + 0.12, cz, lw, 0.04, D - 0.06, b);                                                     // 아래 가로대
          if (up > 0) box(legMat, cx, y0 + h + up / 2, cz, lw, up, D * 0.5, b);                                       // 앉는 면 위 칸막이
        }
        break;
      }
      if (o.mat === 'lattice') {
        // 나무 격자 가림막 (사진 8번 0°): 테두리 각재 + 45° 엇갈린 가는 살 — 그린 무늬가 아닌 실제 살 (나무는 PBR wood)
        const b = (o.faceBearing as number) ?? 0, W = (o.w as number) ?? 1, h = (o.h as number) ?? 1, yb = y0 + ((o.y as number) ?? 0), [fx, fz] = dirOf(b), [rx, rz] = [-fz, fx];
        const P = (u: number, v: number): [number, number, number] => [o.x + rx * u, yb + v, o.z + rz * u];
        for (const [u0, v0, u1, v1] of [[-W / 2, 0.03, W / 2, 0.03], [-W / 2, h - 0.03, W / 2, h - 0.03], [-W / 2 + 0.03, 0, -W / 2 + 0.03, h], [W / 2 - 0.03, 0, W / 2 - 0.03, h]]) cyl(m.latticeWood, P(u0, v0), P(u1, v1), 0.035, 0.035, 4);
        const sp = 0.16;
        for (const sg of [1, -1]) for (let c = -h; c < W + h; c += sp) {
          // 선 u = -W/2 + c + sg·v (sg=-1 은 반대 기울기) 를 사각형 안으로 자름
          const pts: [number, number][] = [];
          for (const v of [0, h]) { const u = -W / 2 + c + (sg > 0 ? v : -v + h); if (u >= -W / 2 && u <= W / 2) pts.push([u, v]); }
          for (const u of [-W / 2, W / 2]) { const v = sg > 0 ? u + W / 2 - c : h - (u + W / 2 - c); if (v > 0 && v < h) pts.push([u, v]); }
          if (pts.length >= 2) cyl(m.latticeWood, P(pts[0][0], pts[0][1]), P(pts[1][0], pts[1][1]), 0.014, 0.014, 4);
        }
        break;
      }
      if (o.mat === 'speedBoard') {
        // 서초구 속도 표시판 (사진 33번 60·104°): 연회색 틀, 위 '서초구', 짙은 LED 칸 둘(초록 글 + 빨강 글), 가운데 흰 글 '당신의 현재속도'
        const h = (o.h as number) ?? 1.8, W = (o.w as number) ?? 0.7, b = (o.faceBearing as number) ?? 0, [fx, fz] = dirOf(b), yb = y0 + ((o.y as number) ?? 0);
        box(m.grey, o.x, yb + h / 2, o.z, W, h, (o.d as number) ?? 0.15, b);
        plate(speedBoardFace((o.lines as string[]) ?? []), o.x + fx * 0.08, yb + h / 2, o.z + fz * 0.08, W, h, b);
        break;
      }
      const mat = mats[(o.mat as string) ?? 'grey'] ?? m.grey, h = (o.h as number) ?? 1;
      box(mat, o.x, y0 + ((o.y as number) ?? 0) + h / 2, o.z, (o.w as number) ?? 1, h, (o.d as number) ?? 1, (o.faceBearing as number) ?? 0);
      break;
    }
    case 'bikeDocks': {
      // 따릉이 거치대: 선 line 위 간격 0.75m 마다 회색 기둥(1.0m) + 초록 위 (자전거는 움직이는 것이라 넣지 않음)
      const line = o.line as number[][];
      for (let k = 1; k < line.length; k++) {
        const [ax, az] = line[k - 1], [bx, bz] = line[k], L = Math.hypot(bx - ax, bz - az);
        if (o.style === 'black') {   // 일반 자전거 보관대 (2026-12-12 길 감사, B33 앞 사진 TxFtjo 329): 검은 세움 거치대 0.6 m 간격, 높이 0.55, 앞바퀴 끼우는 홈
          for (let s = 0; s <= L; s += 0.6) { const x = ax + ((bx - ax) * s) / L, z = az + ((bz - az) * s) / L, y = H(x, z) + lift, br = (Math.atan2(bx - ax, -(bz - az)) * 180) / Math.PI + 90; box(m.black, x, y + 0.28, z, 0.12, 0.55, 0.32, br); }
          continue;
        }
        for (let s = 0; s <= L; s += 0.75) { const x = ax + ((bx - ax) * s) / L, z = az + ((bz - az) * s) / L, y = H(x, z) + lift; cyl(m.grey, [x, y, z], [x, y + 0.9, z], 0.07); const t = new THREE.BoxGeometry(0.16, 0.12, 0.16); t.translate(x, y + 0.95, z); put(m.hedge, t); }
      }
      break;
    }
    case 'mirror': {
      // 도로 반사경: 빨강·흰 줄 기둥(h 2.8) 위 둥근 거울(지름 0.8), 앞 방위 faceBearing
      const b = (o.faceBearing as number) ?? 0, h = (o.h as number) ?? 2.8, [fx, fz] = dirOf(b);
      for (let k = 0; k < 6; k++) cyl(o.pole === 'grey' ? m.grey : k % 2 ? m.white : m.redPaint, [o.x, y0 + (k * h) / 6, o.z], [o.x, y0 + ((k + 1) * h) / 6, o.z], 0.04);
      const d = new THREE.CylinderGeometry(0.42, 0.42, 0.08, 24); d.rotateX(Math.PI / 2); d.rotateY(-rad(b) + Math.PI); d.translate(o.x + fx * 0.12, y0 + h + 0.2, o.z + fz * 0.12); put(m.orange, d);
      const g = new THREE.CircleGeometry(0.38, 24); g.rotateY(-rad(b) + Math.PI); g.translate(o.x + fx * 0.165, y0 + h + 0.2, o.z + fz * 0.165); put(m.steel, g);
      break;
    }
    case 'hydrant': {
      cyl(m.redPaint, [o.x, y0, o.z], [o.x, y0 + 0.7, o.z], 0.13, 0.11, 14); const t = new THREE.SphereGeometry(0.12, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); t.translate(o.x, y0 + 0.7, o.z); put(m.redPaint, t);
      const n = new THREE.CylinderGeometry(0.05, 0.05, 0.36, 8); n.rotateZ(Math.PI / 2); n.translate(o.x, y0 + 0.5, o.z); put(m.redPaint, n);
      break;
    }
    case 'planter': {
      // 둥근 화분 (지름 w, 높이 h, 짧은 다리) — 꽃·풀은 위에
      const w = (o.w as number) ?? 0.8, h = (o.h as number) ?? 0.5;
      const g = new THREE.CylinderGeometry(w / 2, w * 0.4, h, 20); g.translate(o.x, y0 + 0.15 + h / 2, o.z); put(o.color === 'pink' ? m.pink : o.color === 'brown' ? m.brown : m.grey, g);
      for (let k = 0; k < 3; k++) { const a = (k * 2 * Math.PI) / 3; cyl(m.darkGrey, [o.x + Math.cos(a) * w * 0.3, y0, o.z + Math.sin(a) * w * 0.3], [o.x + Math.cos(a) * w * 0.3, y0 + 0.16, o.z + Math.sin(a) * w * 0.3], 0.03); }
      const top = new THREE.SphereGeometry(w * 0.42, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); top.scale(1, 0.6, 1); top.translate(o.x, y0 + 0.12 + h, o.z); put(m.hedge, top);
      if (o.flowers) { let sd = Math.round(Math.abs(o.x * 31 + o.z * 17)) % 9973 + 3; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);   // 피튜니아 같은 분홍·자주 꽃 (사진 9번 0·329°)
        for (let k = 0; k < 40; k++) { const an = r() * 6.283, rr = Math.sqrt(r()) * w * 0.4, f = new THREE.SphereGeometry(0.045 + r() * 0.03, 6, 4); f.translate(o.x + Math.cos(an) * rr, y0 + 0.14 + h + (w * 0.25) * (1 - (rr / (w * 0.42)) ** 2), o.z + Math.sin(an) * rr); put(k % 3 ? m.pink : m.redPaint, f); } }
      break;
    }
    case 'shadeShelter': {
      // 고정 그늘막(사각): 휜 흰 기둥, 납작 짙은 청록 지붕 (길이 len × 폭 w, 높이 h), 지붕이 roofBearing 쪽으로
      const b = (o.roofBearing as number) ?? 0, L = (o.len as number) ?? 4, W = (o.w as number) ?? 1.5, h = (o.h as number) ?? 2.8, [fx, fz] = dirOf(b);
      // 사진 7번 60° x≈640: 곧은 회색 기둥 하나, 지붕은 기둥을 가운데쯤 두고 양쪽으로 (왼쪽이 조금 더 김), 짙은 초록 판 + 옅은 테두리
      cyl(m.grey, [o.x, y0, o.z], [o.x, y0 + h, o.z], 0.08, 0.07, 10);
      const base = new THREE.CylinderGeometry(0.3, 0.32, 0.06, 20); base.translate(o.x, y0 + 0.03, o.z); put(m.grey, base);
      const cx = o.x - fx * 0.4, cz = o.z - fz * 0.4;
      box((SHADE_GREEN ??= new THREE.MeshStandardMaterial({ color: '#2e6650', roughness: 0.75, side: THREE.DoubleSide })), cx, y0 + h + 0.1, cz, W, 0.16, L, b);
      box(m.grey, cx, y0 + h + 0.02, cz, W + 0.06, 0.05, L + 0.06, b);
      cyl(m.grey, [o.x, y0 + h - 0.6, o.z], [cx + fx * (L / 2 - 0.3), y0 + h, cz + fz * (L / 2 - 0.3)], 0.03, 0.03, 6); cyl(m.grey, [o.x, y0 + h - 0.6, o.z], [cx - fx * (L / 2 - 0.3), y0 + h, cz - fz * (L / 2 - 0.3)], 0.03, 0.03, 6);
      break;
    }
    case 'delineators': {
      for (const [x, z] of o.pts as number[][]) { const y = H(x, z) + ((o.lift as number) ?? 0.1); cyl(m.orange, [x, y, z], [x, y + 0.75, z], 0.04, 0.035, 8); for (const hh of [0.55, 0.65]) cyl(m.white, [x, y + hh, z], [x, y + hh + 0.05, z], 0.042, 0.042, 8); }
      break;
    }
    case 'bannerPost': {
      const h = (o.h as number) ?? 5.5; box(m.grey, o.x, y0 + h / 2, o.z, 0.18, h, 0.18, 0); break;
    }
    case 'glassWell': {
      // 유리 벽 계단 우물: 고리 ring 둘레에 화강석 받침(0.5m) + 초록빛 유리(1.0m) + 회색 파이프 손잡이, 안은 계단 (땅 구멍은 replica.ts)
      const ring = o.ring as number[][], open = (o.openEdge as number | undefined) ?? -1;
      for (let i = 0; i < ring.length; i++) {
        if (i === open) continue;
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az), y = H((ax + bx) / 2, (az + bz) / 2) + SIDE, bear = (Math.atan2(bx - ax, -(bz - az)) * 180) / Math.PI;
        const cx = (ax + bx) / 2, cz = (az + bz) / 2;
        box(m.granite, cx, y + 0.25, cz, 0.3, 0.5, L, bear); box(o.glass === 'clear' ? m.glassClear : m.glassGreen, cx, y + 1.0, cz, 0.03, 1.0, L, bear);
        cyl(m.darkGrey, [ax, y + 1.55, az], [bx, y + 1.55, bz], 0.045, 0.045, 8);   // 위 손잡이: 짙은 색 (사진 3번 239°)
      }
      // 우물 안벽·바닥 (2026-12-12 길 감사): 땅 구멍(고리) 둘레를 계단 맨 아래까지 막음 — 없으면 계단 옆으로 하늘이 비쳐 흰 빈 곳
      { const [q0, q1, q2] = ring, nW = Math.floor(Math.hypot(q2[0] - q1[0], q2[1] - q1[1]) / 0.3), cxr = ring.reduce((t, q) => t + q[0], 0) / ring.length, czr = ring.reduce((t, q) => t + q[1], 0) / ring.length;
        const yT = H(cxr, czr) + SIDE - 0.02, yB = yT - 0.17 * nW - 0.7;
        for (let i = 0; i < ring.length; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L2 = Math.hypot(bx - ax, bz - az), bear = (Math.atan2(bx - ax, -(bz - az)) * 180) / Math.PI; box(m.granite, (ax + bx) / 2, (yT + yB) / 2, (az + bz) / 2, 0.1, yT - yB, L2 + 0.1, bear); }
        const fp = ring.map(([x, z]) => new THREE.Vector2(x, -z)); if (THREE.ShapeUtils.isClockWise(fp)) fp.reverse(); const sh = new THREE.Shape(fp), fl = new THREE.ShapeGeometry(sh); fl.rotateX(-Math.PI / 2); fl.translate(0, yB, 0); put(m.granite, fl); void q0; }
      // 계단: 고리 첫 변(open 변이 입구)을 따라 내려감 — 단순히 바닥 쪽으로 어두운 디딤판
      const [p0, p1, p2] = ring, ux = p1[0] - p0[0], uz = p1[1] - p0[1], vx = p2[0] - p1[0], vz = p2[1] - p1[1], Lv = Math.hypot(vx, vz), n = Math.floor(Lv / 0.3);
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, cx = p0[0] + ux / 2 + vx * t, cz = p0[1] + uz / 2 + vz * t, y = H(cx, cz) + SIDE - 0.17 * (k + 1); box(m.granite, cx, y - 0.2, cz, Math.hypot(ux, uz) - 0.4, 0.4, 0.3, (Math.atan2(vx, -vz) * 180) / Math.PI); }
      break;
    }
    case 'crates': {
      // 쌓아 둔 초록 플라스틱 상자 (사진 25번 239·284·329°, XVmNZzjX 239°): stacks 줄 × n 단, 상자 0.55×0.37×0.155, 위 테·손잡이 구멍 자리는 짙은 띠
      const n = (o.n as number) ?? 8, st = (o.stacks as number) ?? 2, b = (o.bearing as number) ?? 0, [ux, uz] = dirOf(b + 90), y = H(o.x as number, o.z as number) + lift;
      if (!CRATE) { CRATE = new THREE.MeshStandardMaterial({ color: '#1f5a3c', roughness: 0.55, metalness: 0 }); CRATE_D = new THREE.MeshStandardMaterial({ color: '#143d29', roughness: 0.6, metalness: 0 }); }
      for (let k = 0; k < st; k++) {
        const off = (k - (st - 1) / 2) * 0.57, cx = (o.x as number) + ux * off, cz = (o.z as number) + uz * off;
        for (let q = 0; q < n; q++) { const yy = y + 0.155 * q; box(CRATE!, cx, yy + 0.07, cz, 0.37, 0.14, 0.55, b); box(CRATE_D!, cx, yy + 0.148, cz, 0.38, 0.014, 0.56, b); box(CRATE_D!, cx, yy + 0.1, cz, 0.375, 0.035, 0.12, b); }
      }
      break;
    }
    case 'bin': {
      // 둥근 통 (컵 모양 재활용 통 등): 지름 w, 높이 h, 몸 색 color, 흰 뚜껑
      const w = (o.w as number) ?? 0.7, h = (o.h as number) ?? 1.5;
      const g = new THREE.CylinderGeometry(w / 2, w * 0.38, h, 20); g.translate(o.x, y0 + h / 2, o.z); put(o.color === 'green' ? m.binGreen : o.color === 'cup' ? m.white : m.grey, g);
      if (o.color === 'cup') { const band = new THREE.CylinderGeometry(w / 2 + 0.012, w / 2 - 0.01, h * 0.22, 20, 1, true); band.translate(o.x, y0 + h * 0.86, o.z); put(m.binGreen, band); const lo = new THREE.CylinderGeometry(w * 0.43, w * 0.39, h * 0.3, 20, 1, true); lo.translate(o.x, y0 + h * 0.2, o.z); put(m.binGreen, lo); }
      const lid = new THREE.CylinderGeometry(w / 2 + 0.02, w / 2 + 0.02, 0.08, 20); lid.translate(o.x, y0 + h + 0.04, o.z); put(o.color === 'cup' ? m.binGreen : m.white, lid);
      break;
    }
    case 'letters': {
      // 서 있는 흰 글자 (모퉁이 화단 '양재말죽거리'): 선 a→b, 높이 h, 앞 방위 faceBearing
      const [a, b2] = o.line as number[][], L = Math.hypot(b2[0] - a[0], b2[1] - a[1]), hh = (o.h as number) ?? 1.3, text = o.text as string;
      const key = 'letters|' + text; let mat = faceCache.get(key);
      if (!mat) {
        const c = document.createElement('canvas'); c.width = 1024; c.height = 160; const g = c.getContext('2d')!;
        g.fillStyle = '#f4f4f2'; g.strokeStyle = '#f4f4f2'; g.lineWidth = 12; g.lineJoin = 'round'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 146px "Malgun Gothic", sans-serif';
        const ch = [...text]; ch.forEach((q, i) => { g.strokeText(q, (1024 / ch.length) * (i + 0.5), 84); g.fillText(q, (1024 / ch.length) * (i + 0.5), 84); });   // 사진 2번 104°: 굵은 통 글자
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; mat = new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.5, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: 0.28 }); faceCache.set(key, mat);   // 흰 칠 판: 나무 그늘 아래에서도 사진처럼 밝게 (하늘빛 반사가 렌더에 모자라는 만큼)
      }
      const ly = H((a[0] + b2[0]) / 2, (a[1] + b2[1]) / 2) + lift + ((o.base as number) ?? 0.5);
      const g = new THREE.PlaneGeometry(L, hh); g.rotateY(-rad((o.faceBearing as number) ?? 0) + Math.PI); g.translate((a[0] + b2[0]) / 2, ly + hh / 2, (a[1] + b2[1]) / 2);
      add(g, mat, { cast: true, receive: false });
      // 앞 끝 둥근 표장 (사진 2번 104°: 글자 왼쪽 흰 원판 + 회색 테)
      if (o.emblem) { const ex = a[0] + (a[0] - b2[0]) / L * 0.7, ez = a[1] + (a[1] - b2[1]) / L * 0.7, fb = (o.faceBearing as number) ?? 0, d = new THREE.CylinderGeometry(0.55, 0.55, 0.06, 28); d.rotateX(Math.PI / 2); d.rotateY(-rad(fb) + Math.PI); d.translate(ex, ly + hh / 2, ez); put(m.figureWhite, d); const r2 = new THREE.TorusGeometry(0.45, 0.035, 6, 28); r2.rotateY(-rad(fb) + Math.PI); const [nx, nz] = dirOf(fb); r2.translate(ex + nx * 0.04, ly + hh / 2, ez + nz * 0.04); put(m.darkGrey, r2); }
      break;
    }
    default: return false;
  }
  flush();
  return true;
}
