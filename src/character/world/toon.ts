// 거리 재질 공장과 캔버스 텍스처
//  애니: 셀 셰이딩(MeshToonMaterial) / 실사: 물리 기반 재질(render/realism.ts) — 화풍은 무대가 고르고, 바뀌면 거리를 다시 만듦
import * as THREE from 'three';
import { isReal, realSurface, type SurfaceKind } from '../render/realism';

/** 화풍에 따라 셀 셰이딩 또는 물리 기반 재질 */
export type WorldMat = THREE.MeshToonMaterial | THREE.MeshStandardMaterial;

let gradient: THREE.DataTexture | null = null;
/** 3단 셀 셰이딩용 그라데이션 맵 */
export function toonGradient() {
  if (gradient) return gradient;
  const data = new Uint8Array([110, 110, 110, 255, 190, 190, 190, 255, 255, 255, 255, 255]);
  gradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  gradient.minFilter = THREE.NearestFilter;
  gradient.magFilter = THREE.NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

const cache = new Map<string, WorldMat>();
/**
 * 같은 색 재질은 공유 (그리기 호출·메모리 절약).
 * kind: 실사일 때 재질 성격 (금속·도장·유리·고무·나뭇잎·천…), 애니에서는 무시
 */
export function toon(color: THREE.ColorRepresentation, opts: { map?: THREE.Texture; key?: string; emissive?: number; kind?: SurfaceKind } = {}): WorldMat {
  const real = isReal();
  const key = `${real ? 'R' : 'A'}|${opts.key ?? `${new THREE.Color(color).getHexString()}|${opts.map?.uuid ?? ''}|${opts.emissive ?? 0}|${opts.kind ?? ''}`}`;
  let m = cache.get(key);
  if (!m) {
    if (real) {
      m = realSurface(color, opts.kind ?? (opts.map ? 'light' : 'plain'), { map: opts.map ?? null, emissive: opts.emissive });
      if (opts.map) (m as THREE.MeshStandardMaterial).roughness = 0.55;
    } else {
      m = new THREE.MeshToonMaterial({ color, gradientMap: toonGradient(), map: opts.map ?? null });
      if (opts.emissive) { m.emissive = new THREE.Color(color); m.emissiveIntensity = opts.emissive; }
    }
    m.userData.baseColor = new THREE.Color(color);
    cache.set(key, m);
  }
  return m;
}
/** 실사 전용 재질도 젖음 효과를 받게 등록 (도로·보도·벽 사진 재질) */
export function registerWet(key: string, m: WorldMat) {
  m.userData.baseColor ??= m.color.clone();
  cache.set(`R|${key}`, m);
  return m;
}
/** 비 올 때 젖은 느낌: 애니는 살짝 어둡게, 실사는 어둡고 반들반들하게 (하늘이 비침) */
export function setWetness(w: number) {
  for (const m of cache.values()) {
    const base = m.userData.baseColor as THREE.Color | undefined;
    if (!base || m.userData.noWet) continue;
    if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
      const sm = m as THREE.MeshStandardMaterial;
      const r0 = (sm.userData.baseRough ??= sm.roughness) as number;
      sm.roughness = r0 * (1 - 0.62 * w);
      sm.color.copy(base).multiplyScalar(1 - 0.18 * w);
    } else m.color.copy(base).multiplyScalar(1 - 0.22 * w);
  }
}

// 같은 인자로 만든 텍스처는 하나만 (구간을 계속 새로 만들어도 텍스처가 늘지 않게)
const texMemo = new Map<string, THREE.CanvasTexture>();
function memo(key: string, make: () => THREE.CanvasTexture) {
  let t = texMemo.get(key);
  if (!t) texMemo.set(key, (t = make()));
  return t;
}

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** 아스팔트 + 차선 (x 방향 8m 반복, z 방향 도로 전체 폭) */
export function roadTexture(halfWidth: number) {
  const W = 256, H = 512;
  return canvas(W, H, (g) => {
    g.fillStyle = '#545862';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
      g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    }
    const zToY = (z: number) => ((z + halfWidth) / (halfWidth * 2)) * H;
    const px = H / (halfWidth * 2); // 1m당 픽셀
    // 중앙 노란 이중 실선
    g.fillStyle = '#f2c230';
    g.fillRect(0, zToY(-0.22) - 0.06 * px, W, 0.12 * px);
    g.fillRect(0, zToY(0.22) - 0.06 * px, W, 0.12 * px);
    // 차선 흰 점선 (3m 칠하고 5m 비움)
    g.fillStyle = '#eef0f2';
    for (const z of [-halfWidth / 2, halfWidth / 2]) g.fillRect(0, zToY(z) - 0.06 * px, (3 / 8) * W, 0.12 * px);
    // 가장자리 흰 실선
    for (const z of [-halfWidth + 0.35, halfWidth - 0.35]) g.fillRect(0, zToY(z) - 0.07 * px, W, 0.14 * px);
  });
}

/** 보도블록 (2m 반복) */
export function paverTexture() {
  const W = 256;
  return canvas(W, W, (g) => {
    const cols = ['#d9c8b4', '#cdb9a3', '#e2d3c2', '#c9b09c', '#d4c3b6'];
    const n = 8; // 0.25m 블록
    const s = W / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n * 2; x++) {
      g.fillStyle = cols[(x * 7 + y * 3 + ((x * y) % 5)) % cols.length];
      const off = (y % 2) * s * 0.5;
      g.fillRect(x * s * 0.5 * 2 - off, y * s, s - 2, s - 2);
    }
    g.strokeStyle = 'rgba(90,70,60,0.25)';
    g.lineWidth = 2;
    for (let y = 0; y <= n; y++) { g.beginPath(); g.moveTo(0, y * s); g.lineTo(W, y * s); g.stroke(); }
  });
}

/** 점자블록 (노란 돌기) */
export function tactileTexture() {
  return canvas(64, 64, (g) => {
    g.fillStyle = '#f1c40f';
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#d9ab0a';
    for (let y = 0; y < 4; y++) g.fillRect(4, y * 16 + 5, 56, 6);
  });
}

/** 건물 창문 (한 층 3m × 창 간격 2.5m 단위로 반복) */
export function windowTexture(frame: string, glass: string) {
  return memo(`win|${frame}|${glass}`, () => canvas(64, 64, (g) => {
    g.fillStyle = frame;
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = glass;
    g.fillRect(12, 14, 40, 34);
    // 애니메이션 풍 하이라이트 사선
    g.fillStyle = 'rgba(255,255,255,0.45)';
    g.beginPath(); g.moveTo(14, 44); g.lineTo(30, 16); g.lineTo(37, 16); g.lineTo(21, 44); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(12, 48, 40, 3);
  }));
}

/** 실사 창문: 벽(액자) + 유리 + 창틀 그늘 (반사는 재질이 하늘을 비춰서) */
export function windowTextureReal(frame: string, glass: string) {
  return memo(`winR|${frame}|${glass}`, () => canvas(128, 128, (g) => {
    g.fillStyle = frame;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(22, 26, 84, 72);
    g.fillStyle = '#d8d8d8';
    g.fillRect(24, 28, 80, 68);
    const grad = g.createLinearGradient(0, 30, 0, 96);
    grad.addColorStop(0, glass);
    grad.addColorStop(1, '#22313f');
    g.fillStyle = grad;
    g.fillRect(28, 32, 72, 60);
    g.fillStyle = '#cfcfcf';
    g.fillRect(62, 32, 4, 60);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(20, 98, 88, 5);
  }));
}
/** 창문 거칠기: 유리 0.05, 창틀·벽 0.85 (G 채널) */
export function windowRoughness() {
  return memo('winRough', () => {
    const t = canvas(128, 128, (g) => {
      g.fillStyle = 'rgb(0,217,0)';
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = 'rgb(0,13,0)';
      g.fillRect(28, 32, 34, 60);
      g.fillRect(66, 32, 34, 60);
    });
    t.colorSpace = THREE.NoColorSpace;
    return t;
  });
}
/** 실사 쇼윈도: 안쪽 가게가 어둡게 비치는 유리 + 은색 틀 */
export function storefrontTextureReal(tint: string) {
  return memo(`shopR|${tint}`, () => canvas(256, 128, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#3a4a58');
    grad.addColorStop(1, '#151b22');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 128);
    g.globalAlpha = 0.25;
    g.fillStyle = tint;
    g.fillRect(0, 0, 256, 128);
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(255,236,200,0.55)';
    for (let i = 0; i < 6; i++) g.fillRect(150 + i * 16, 70 + (i % 2) * 10, 10, 22);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    for (let i = 0; i < 4; i++) g.fillRect(20 + i * 30, 60, 22, 50);
    g.fillStyle = '#b9bec4';
    g.fillRect(0, 0, 256, 5); g.fillRect(0, 123, 256, 5); g.fillRect(124, 0, 6, 128);
  }));
}

/** 도로 표시만 (투명 배경): 실사에서 아스팔트 사진 위에 얹음 */
export function roadMarkingsTexture(halfWidth: number) {
  const W = 256, H = 512;
  return canvas(W, H, (g) => {
    g.clearRect(0, 0, W, H);
    const zToY = (z: number) => ((z + halfWidth) / (halfWidth * 2)) * H;
    const px = H / (halfWidth * 2);
    g.fillStyle = '#e8b92c';
    g.fillRect(0, zToY(-0.22) - 0.06 * px, W, 0.12 * px);
    g.fillRect(0, zToY(0.22) - 0.06 * px, W, 0.12 * px);
    g.fillStyle = '#e9ebec';
    for (const z of [-halfWidth / 2, halfWidth / 2]) g.fillRect(0, zToY(z) - 0.06 * px, (3 / 8) * W, 0.12 * px);
    for (const z of [-halfWidth + 0.35, halfWidth - 0.35]) g.fillRect(0, zToY(z) - 0.07 * px, W, 0.14 * px);
    // 오래 밟혀 닳은 페인트
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 1800; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.5})`; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
  });
}

/** 실사 나뭇잎 덩어리 (투명 배경에 잎 수백 장): 엇갈린 판 여러 장에 붙여 나무 윤곽을 만듦 */
export function leafClusterTexture(seed: number) {
  return memo(`leaf|${seed}`, () => {
    let s = seed * 9301 + 49297;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    return canvas(256, 256, (g) => {
      g.clearRect(0, 0, 256, 256);
      for (let i = 0; i < 520; i++) {
        // 가운데로 몰리게 (덩어리 모양)
        const a = r() * Math.PI * 2, d = Math.pow(r(), 0.7) * 118;
        const x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d * 0.9;
        const len = 7 + r() * 9, wid = len * (0.38 + r() * 0.15);
        const shade = 0.55 + r() * 0.45 - d / 400;
        const hue = 88 + r() * 30;
        g.fillStyle = `hsl(${hue}, ${42 + r() * 18}%, ${Math.max(10, 18 + shade * 22)}%)`;
        g.save();
        g.translate(x, y);
        g.rotate(r() * Math.PI * 2);
        g.beginPath();
        g.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      // 잔가지
      g.strokeStyle = 'rgba(70,52,38,0.8)';
      g.lineWidth = 1.5;
      for (let i = 0; i < 14; i++) { const a = r() * Math.PI * 2; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(a) * 90 * r(), 128 + Math.sin(a) * 90 * r()); g.stroke(); }
    }, false);
  });
}

/** 가게 간판 */
export function signTexture(text: string, bg: string, fg: string) {
  return memo(`sign|${text}|${bg}|${fg}`, () => canvas(512, 128, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, 512, 128);
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 6;
    g.strokeRect(8, 8, 496, 112);
    g.fillStyle = fg;
    g.font = 'bold 72px "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 256, 68);
  }, false));
}

/** 쇼윈도 유리 */
export function storefrontTexture(tint: string) {
  return memo(`shop|${tint}`, () => canvas(128, 64, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, tint);
    grad.addColorStop(1, '#1d2a3a');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 64);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath(); g.moveTo(10, 64); g.lineTo(40, 0); g.lineTo(52, 0); g.lineTo(22, 64); g.fill();
    g.fillStyle = 'rgba(255,240,200,0.5)';
    for (let i = 0; i < 5; i++) g.fillRect(70 + i * 10, 40 + (i % 2) * 6, 6, 10);
    g.fillStyle = '#e8e8e8';
    g.fillRect(0, 0, 128, 3); g.fillRect(62, 0, 3, 64);
  }));
}

/** 애니메이션 풍 뭉게구름 스프라이트 */
export function cloudTexture(seed: number) {
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return canvas(512, 256, (g) => {
    const blobs: [number, number, number][] = [];
    for (let i = 0; i < 9; i++) blobs.push([90 + r() * 330, 120 + r() * 60 - (i % 3) * 25, 45 + r() * 55]);
    // 아래쪽 그늘 → 위쪽 흰색 (셀 셰이딩 느낌으로 두 겹)
    g.fillStyle = '#d6e2f3';
    for (const [x, y, rad] of blobs) { g.beginPath(); g.arc(x, y + 10, rad, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#ffffff';
    for (const [x, y, rad] of blobs) { g.beginPath(); g.arc(x - 4, y - 4, rad * 0.9, 0, Math.PI * 2); g.fill(); }
    g.globalCompositeOperation = 'destination-out';
    g.fillRect(0, 205, 512, 60);
  }, false);
}
