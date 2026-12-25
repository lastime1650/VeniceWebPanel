/**
 * 복제 구역 노면 표시 (public/replica/<구역>.roads.json 의 markings) — 도로 세션 담당 파일
 *  거리뷰 사진을 위에서 본 정사영상(지면 투영)으로 펴서 그 위의 칠을 그대로 옮긴 것만 그린다 (규칙으로 채운 표시 없음).
 *  구역 안에서는 규칙 차선(roads.ts 셰이더)·OSM 횡단보도/정지선(furniture.ts)을 끄고 이것만 남는다 (roadMarks.junctionMask, furniture).
 *
 *  항목 (좌표: 지도 x 동, z 남, m)
 *   · rects  { t, c, r: [x, z, 방위°, 길이, 폭][] }      — 점선 한 칸, 정지선, 횡단보도 줄, 마름모 변 …  (방위 = 길이 축 방향, 0 = 북, 시계)
 *   · line   { t, c, w, pts: [x, z][], dash?: [칠, 빔, 시작] } — 실선/점선 (곡선 유도선)
 *   · poly   { t, c, pts: [x, z][], holes?: [x, z][][] } — 화살표, 마름모, 넓은 칠
 *   · text   { t, c, s, p: [x, z], b: 글자 위쪽 방위°, w: 가로 m, l: 세로 m } — 노면 글자 (한 차로에 한 낱말)
 *   · surf   { t, m: 재질 이름(realism SETS), tile: m, tint?, pts, holes? } — 차도 포장재가 아스팔트가 아닌 곳 (골목 벽돌·돌 포장), 도색 밑에 깔림
 *  c: 'w' 흰색, 'y' 노랑, 'p' 분홍(노면색깔유도선), 'g' 초록, 'b' 파랑(버스전용차로), 'r' 적색 포장, 'D' 장애인 주차면 파랑
 */
import * as THREE from 'three';
import type { ReplicaArea } from './replica';
import { pbrMaterial, type PbrName } from '../../render/realism';
import { coverMaterial, coverLidGeometry, mergeLids } from './coverMaterial';

type C = 'w' | 'y' | 'p' | 'g' | 'b' | 'B' | 't' | 'r' | 'D' | 'd';   // d: B05 앞마당 원판 (사진 wo9je1 239 원 안 가운데값)   // r: 적색 포장 앞마당, D: 장애인 주차면 파랑 (2026-12-12 길 감사, 하늘빌딩 앞 사진 HZV-jO 060·104 해 든 쪽 평균)
//   // B: 선명한 파랑 유도선 (사진 7번 239·284°: 아스팔트 대비 R×0.65 G×0.89 B×1.13)   // t: 균열 실링 (검은 아스팔트 실런트 줄, 사진 7번)
type Mark =
  | { t: 'rects'; c: C; r: number[][] }
  | { t: 'line'; c: C; w: number; pts: number[][]; dash?: number[] }
  | { t: 'poly'; c: C; pts: number[][]; holes?: number[][][] }
  | { t: 'text'; c: C; s: string; p: number[]; b: number; w: number; l: number; bold?: boolean }
  | { t: 'surf'; c?: C; m: PbrName; tile: number; tint?: string | number[]; gray?: number; pts: number[][]; holes?: number[][][] }
  // 맨홀·빗물받이 (사진에서 찾은 자리): k 'r' 둥근 뚜껑(반지름 rad, 둘레 콘크리트 collar m), 'g' 길가 빗물받이 (방위 b, 0.95×0.45)
  | { t: 'cover'; c?: C; k: 'r' | 'g' | 's'; p: number[]; rad?: number; collar?: number; collarC?: C | 'k'; b?: number; w?: number; l?: number };   // 's': 네모 뚜껑 (상수도 계량기·제수변 통, 통신·전력 함; w×l m, 방위 b)   // collarC 'k': 뚜껑 둘레를 새로 덧씌운 검은 아스팔트 고리 (사진 26번 000°)

// 도료 색 (사진에서 그늘 아닌 곳 평균, sRGB) — 아스팔트(roads.ts) 와 같은 빛에서 사진과 맞춘 값
const COL: Record<C, string> = { w: '#d9d9d4', y: '#e0ae2c', p: '#e7869f', g: '#3f9a5e', b: '#7e8fa0', B: '#4a76ab', t: '#1f1e1d', r: '#ad584d', D: '#5f96c5', d: '#8a9185' };  // b: 바랜 버스전용차로 파랑 (p3·p26 사진: 아스팔트 대비 R×0.88 G×1.0 B×1.08)
const LIFT = 0.135;

let mats: Record<string, THREE.Material> | null = null;
/** 닳은 도료: 월드 좌표 잡음으로 조금 비치고 얼룩지게 (사진의 색 빠진 선) */
function paintMat(c: C) {
  const m = new THREE.MeshStandardMaterial({ color: COL[c], roughness: c === 't' ? 0.45 : 0.72, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  if (c !== 't') addWear(m);
  return m;
}
/** 닳은 도료 (사진: 선 사이로 아스팔트 결이 비치고, 군데군데 벗겨짐) — 월드 좌표 잡음, 결 단위 구멍 + 큰 얼룩 */
function addWear(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vMW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vMW = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vMW;
float mH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float mN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mH(i), mH(i + vec2(1, 0)), f.x), mix(mH(i + vec2(0, 1)), mH(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  {
    float big = mN(vMW * 0.9) * 0.55 + mN(vMW * 3.1) * 0.45;          // 큰 닳음 얼룩 (바퀴 지나는 곳 등)
    float worn = 1.0 - smoothstep(0.22, 0.5, big);                      // 1 = 많이 닳음
    float grain = mN(vMW * 38.0) * 0.6 + mN(vMW * 90.0) * 0.4;           // 아스팔트 골재 결
    float hole = smoothstep(0.6, 0.85, grain * 0.55 + worn * 0.6);       // 닳은 곳만 결 사이로 바닥이 비침 (사진 2·7번: 검은 점이 아니라 회색으로 바램)
    vec3 asph = diffuseColor.rgb * 0.0 + vec3(0.21, 0.21, 0.215);
    diffuseColor.rgb = mix(diffuseColor.rgb * (0.9 + 0.1 * (1.0 - worn)), asph, hole * 0.7);
  }`);
  };
  m.customProgramCacheKey = () => 'replicaPaint3';
}
const matOf = (c: C) => ((mats ??= {})[c] ??= paintMat(c));

const RAD = Math.PI / 180;
/** 방위(0 북, 시계) → 단위 벡터 (x 동, z 남) */
const dirOf = (b: number) => [Math.sin(b * RAD), -Math.cos(b * RAD)];

/** 땅 따르기 (2026-12-12, ground=3d): 높이는 꼭짓점에서만 재므로, 칠한 면을 한 변 ≤ SEG m 로 쪼개야 5 m 지형 격자의 꺾임을 따라감 (안 쪼개면 꺾인 곳에서 칠이 땅에 묻힘) */
const SEG = 1.0;
/** 땅 H 의 기울기에서 법선 (평평한 땅 → 정확히 (0, 1, 0), 그래서 평지 화면은 그대로) */
function groundNormal(H: (x: number, z: number) => number, x: number, z: number): [number, number, number] {
  const e = 0.25, gx = (H(x + e, z) - H(x - e, z)) / (2 * e), gz = (H(x, z + e) - H(x, z - e)) / (2 * e);
  if (gx === 0 && gz === 0) return [0, 1, 0];
  const L = Math.hypot(gx, 1, gz); return [-gx / L, 1 / L, -gz / L];
}

class Acc {
  pos: number[] = [];
  constructor(private H: (x: number, z: number) => number, private lift = LIFT) {}
  v(x: number, z: number) { this.pos.push(x, this.H(x, z) + this.lift, z); }
  quad(a: number[], b: number[], c: number[], d: number[]) {
    // a b c d 둘레 순서 — 위(+y)를 보게. 변 a→b(d→c) 와 b→c(a→d) 를 각각 ≤ SEG 로 나눈 격자로 (평평한 땅에선 같은 면)
    const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const nu = Math.max(1, Math.ceil(Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - d[0], c[1] - d[1])) / SEG));
    const nv = Math.max(1, Math.ceil(Math.max(Math.hypot(c[0] - b[0], c[1] - b[1]), Math.hypot(d[0] - a[0], d[1] - a[1])) / SEG));
    const P = (u: number, v: number) => {
      const x0 = a[0] + (b[0] - a[0]) * u, z0 = a[1] + (b[1] - a[1]) * u, x1 = d[0] + (c[0] - d[0]) * u, z1 = d[1] + (c[1] - d[1]) * u;
      return [x0 + (x1 - x0) * v, z0 + (z1 - z0) * v];
    };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const A = P(i / nu, j / nv), B = P((i + 1) / nu, j / nv), Cc = P((i + 1) / nu, (j + 1) / nv), D = P(i / nu, (j + 1) / nv);
      const q = cr < 0 ? [A, B, Cc, A, Cc, D] : [A, Cc, B, A, D, Cc];
      for (const p of q) this.v(p[0], p[1]);
    }
  }
  /** 삼각형 하나를 가장 긴 변 가운데에서 거듭 나눠 모든 변 ≤ SEG 로 (감김은 그대로) */
  tri(A: number[], B: number[], Cc: number[], depth = 0) {
    const ab = Math.hypot(B[0] - A[0], B[1] - A[1]), bc = Math.hypot(Cc[0] - B[0], Cc[1] - B[1]), ca = Math.hypot(A[0] - Cc[0], A[1] - Cc[1]);
    const m = Math.max(ab, bc, ca);
    if (m <= SEG || depth > 18) { this.v(A[0], A[1]); this.v(B[0], B[1]); this.v(Cc[0], Cc[1]); return; }
    if (m === ab) { const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]; this.tri(A, M, Cc, depth + 1); this.tri(M, B, Cc, depth + 1); }
    else if (m === bc) { const M = [(B[0] + Cc[0]) / 2, (B[1] + Cc[1]) / 2]; this.tri(A, B, M, depth + 1); this.tri(A, M, Cc, depth + 1); }
    else { const M = [(Cc[0] + A[0]) / 2, (Cc[1] + A[1]) / 2]; this.tri(A, B, M, depth + 1); this.tri(M, B, Cc, depth + 1); }
  }
  rect(x: number, z: number, b: number, l: number, w: number) {
    const [fx, fz] = dirOf(b), rx = -fz, rz = fx, hl = l / 2, hw = w / 2;
    this.quad([x - fx * hl - rx * hw, z - fz * hl - rz * hw], [x + fx * hl - rx * hw, z + fz * hl - rz * hw], [x + fx * hl + rx * hw, z + fz * hl + rz * hw], [x - fx * hl + rx * hw, z - fz * hl + rz * hw]);
  }
  /** 폴리라인 띠 (모서리 이음) — 점선이면 길이 따라 칠/빔 */
  strip(pts: number[][], w: number, dash?: number[]) {
    const hw = w / 2;
    if (pts.length < 2) return;
    // 누적 길이
    const s = [0];
    for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const at = (d: number) => {
      let i = 1; while (i < pts.length - 1 && s[i] < d) i++;
      const t = (d - s[i - 1]) / (s[i] - s[i - 1] || 1);
      const a = pts[i - 1], b = pts[i];
      const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
      return { x: a[0] + dx * t, z: a[1] + dz * t, nx: -dz / L, nz: dx / L };
    };
    const span = (d0: number, d1: number) => {
      // d0..d1 구간을 꼭짓점마다 끊어 띠로
      const cuts = [d0, ...s.filter((v) => v > d0 && v < d1), d1];
      for (let k = 1; k < cuts.length; k++) {
        const p = at(cuts[k - 1] + 1e-4), q = at(cuts[k] - 1e-4);
        const a = at(cuts[k - 1]), b = at(cuts[k]);
        this.quad([a.x + p.nx * hw, a.z + p.nz * hw], [b.x + q.nx * hw, b.z + q.nz * hw], [b.x - q.nx * hw, b.z - q.nz * hw], [a.x - p.nx * hw, a.z - p.nz * hw]);
      }
    };
    const L = s[s.length - 1];
    if (!dash) { span(0, L); return; }
    const [on, off, ph = 0] = dash, P = on + off;
    for (let d = -((ph % P) + P) % P; d < L; d += P) { const a = Math.max(0, d), b = Math.min(L, d + on); if (b > a + 0.02) span(a, b); }
  }
  poly(pts: number[][], holes: number[][][] = []) {
    const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
    const hs = holes.map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
    const tri = THREE.ShapeUtils.triangulateShape(contour, hs);
    const all = [...contour, ...hs.flat()];
    for (const [a, b, c] of tri) {
      const A = all[a], B = all[b], Cc = all[c];
      const cr = (B.x - A.x) * (Cc.y - A.y) - (B.y - A.y) * (Cc.x - A.x);
      const [p, q, r] = cr < 0 ? [A, B, Cc] : [A, Cc, B];
      this.tri([p.x, p.y], [q.x, q.y], [r.x, r.y]);
    }
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    const n = new Float32Array(this.pos.length);
    for (let i = 0; i < n.length; i += 3) { const [nx, ny, nz] = groundNormal(this.H, this.pos[i], this.pos[i + 2]); n[i] = nx; n[i + 1] = ny; n[i + 2] = nz; }
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    return g;
  }
}

/** 노면 글자: 캔버스에 굵은 고딕으로 그려 가로 w × 세로 l (m) 판에 붙임 (서울 노면 글자처럼 길이 방향으로 늘림) */
function textMesh(m: Extract<Mark, { t: 'text' }>, H: (x: number, z: number) => number) {
  // 글자 한 자마다 같은 칸 (노면 글자는 칸이 고정): 칸 안에 굵기 고른 고딕을 꽉 채워 세로(길이 방향)로 늘림
  const chars = [...m.s], n = Math.max(1, chars.length), CW = 256, CH = 1024;
  const cv = document.createElement('canvas'); cv.width = CW * n; cv.height = CH;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.strokeStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'miter'; g.font = `${m.bold ? 'bold ' : ''}200px "Malgun Gothic", "Noto Sans KR", sans-serif`;   // 노면 글자: 굵지 않고 획이 고름 (사진 1번 104·149°)
  for (let i = 0; i < n; i++) {
    const c = chars[i], mw = g.measureText(c).width || 200;
    const sx = (CW * 0.9) / mw, sy = (CH * 0.92) / 200;      // 칸 너비 90%, 높이 92%
    g.save(); g.translate(CW * (i + 0.5), CH / 2 + 8 * sy); g.scale(sx, sy);
    g.lineWidth = m.bold ? 12 : 4; g.fillText(c, 0, 0); g.strokeText(c, 0, 0);   // 획을 고르게 굵게 (노면 도료 글자처럼)
    g.restore();
  }
  const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 16; tex.colorSpace = THREE.SRGBColorSpace;
  const base = matOf(m.c) as THREE.MeshStandardMaterial;
  const mat = new THREE.MeshStandardMaterial({ color: base.color, alphaMap: tex, transparent: true, alphaTest: 0.4, roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  addWear(mat);
  // 판: 글자 위쪽 = 방위 b, 가로 = 오른쪽
  const [fx, fz] = dirOf(m.b), rx = -fz, rz = fx, [x, z] = m.p, hw = m.w / 2, hl = m.l / 2;
  // 판을 ≤ SEG m 격자로 (ground=3d: 꺾인 땅을 따라감, 평평한 땅에선 같은 면)
  const nu = Math.max(1, Math.ceil(m.w / SEG)), nv = Math.max(1, Math.ceil(m.l / SEG));
  const C = (i: number, j: number) => { const s = i / nu, t = j / nv, u = -hw + m.w * s, v = -hl + m.l * t, px = x + rx * u + fx * v, pz = z + rz * u + fz * v; return [px, H(px, pz) + LIFT + 0.002, pz, s, t]; };
  const pos: number[] = [], uv: number[] = [];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const corners = [C(i, j), C(i + 1, j), C(i + 1, j + 1), C(i, j + 1)];
    for (const k of [0, 2, 1, 0, 3, 2]) { pos.push(corners[k][0], corners[k][1], corners[k][2]); uv.push(corners[k][3], corners[k][4]); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  // 위를 보게 (감김 방향이 반대면 뒤집음)
  const nrm = geo.getAttribute('normal');
  if (nrm.getY(0) < 0) { const p2: number[] = [], u2: number[] = []; for (let t = 0; t < pos.length / 9; t++) for (const k of [0, 2, 1]) { const q = t * 3 + k; p2.push(pos[q * 3], pos[q * 3 + 1], pos[q * 3 + 2]); u2.push(uv[q * 2], uv[q * 2 + 1]); } geo.setAttribute('position', new THREE.Float32BufferAttribute(p2, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(u2, 2)); }
  { const P = geo.getAttribute('position'), n = new Float32Array(P.count * 3); for (let i = 0; i < P.count; i++) { const g = groundNormal(H, P.getX(i), P.getZ(i)); n[i * 3] = g[0]; n[i * 3 + 1] = g[1]; n[i * 3 + 2] = g[2]; } geo.setAttribute('normal', new THREE.BufferAttribute(n, 3)); }   // 법선 = 땅 기울기 (평지: (0,1,0))
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true;
  return mesh;
}

/** 맨홀 뚜껑(주철, 사진처럼 어두운 갈회색) + 콘크리트 테두리, 빗물받이 (틀 + 검은 틈) */
function coverMeshes(list: Extract<Mark, { t: 'cover' }>[], H: (x: number, z: number) => number) {
  const iron = new Acc(H, LIFT + 0.004), collar = new Acc(H, LIFT + 0.002), slot = new Acc(H, LIFT + 0.007), ycol = new Acc(H, LIFT + 0.002), kcol = new Acc(H, LIFT + 0.002);
  const lids: THREE.BufferGeometry[] = [];
  const circ = (x: number, z: number, r: number) => Array.from({ length: 28 }, (_, i) => [x + Math.cos((i / 28) * Math.PI * 2) * r, z + Math.sin((i / 28) * Math.PI * 2) * r]);
  for (const c of list) {
    const [x, z] = c.p;
    if (c.k === 'g') {
      const b = c.b ?? 0, [fx, fz] = dirOf(b);
      iron.rect(x, z, b, 0.95, 0.45);
      for (let i = -3; i <= 3; i++) slot.rect(x + fx * i * 0.12, z + fz * i * 0.12, b, 0.05, 0.34);
    } else if (c.k === 's') {
      const b = c.b ?? 0, w = c.w ?? 0.5, l = c.l ?? w, cw = c.collar ?? 0.08;
      if (cw > 0) (c.collarC === 'k' ? kcol : collar).rect(x, z, b, l + 2 * cw, w + 2 * cw);
      iron.rect(x, z, b, l, w);
      slot.rect(x, z, b, l - 0.06, 0.02); slot.rect(x, z, b + 90, w - 0.06, 0.02);   // 사진: 뚜껑 가운데 십자 홈
    } else {
      const r = c.rad ?? 0.33;
      const cw = c.collar ?? 0.12;   // 사진: 거의 모든 뚜껑에 밝은 콘크리트 테
      if (cw > 0) (c.collarC === 'y' ? ycol : c.collarC === 'k' ? kcol : collar).poly(circ(x, z, r + cw), [circ(x, z, r)]);   // 노란 칠 테 (사진 24·25·26번)
      lids.push(coverLidGeometry(x, H(x, z) + LIFT + 0.004, z, r, ((x * 12.9898 + z * 78.233) % 6.283)));   // 무늬 돌림은 자리마다 다르게
    }
  }
  const off = (m: THREE.Material) => { m.polygonOffset = true; m.polygonOffsetFactor = -4.5; m.polygonOffsetUnits = -4.5; return m; };
  const out: THREE.Mesh[] = [];
  const add = (a: Acc, m: THREE.Material, n: string) => { if (!a.pos.length) return; const mesh = new THREE.Mesh(a.geo(), off(m)); mesh.receiveShadow = true; mesh.name = n; out.push(mesh); };
  add(collar, pbrMaterial('concrete', 1.5, { tint: '#cfcac2' }), 'cover:collar');
  add(kcol, pbrMaterial('asphalt', 2, { tint: '#5a5a58', normalScale: 0.6, gray: 0.9 }), 'cover:asphaltRing');
  add(iron, pbrMaterial('metalPanel', 0.6, { tint: '#6a6b6d', normalScale: 1.0, gray: 0.95 }), 'cover:iron');   // 2026-12-09: 짙은 무채색 주철 (사진 p25·p12, 녹빛 없음)
  add(slot, new THREE.MeshStandardMaterial({ color: '#1a1918', roughness: 0.95 }), 'cover:slot');
  const lg = mergeLids(lids);
  if (lg) { const cm = coverMaterial(), c2 = cm.clone(); c2.onBeforeCompile = cm.onBeforeCompile; c2.customProgramCacheKey = cm.customProgramCacheKey; const mesh = new THREE.Mesh(lg, off(c2)); mesh.receiveShadow = true; mesh.name = 'cover:lid'; out.push(mesh); }   // clone 은 onBeforeCompile(닳은 테·무채색)을 안 옮기므로 직접
  if (ycol.pos.length) { const mesh = new THREE.Mesh(ycol.geo(), matOf('y')); mesh.receiveShadow = true; mesh.name = 'cover:yring'; out.push(mesh); }
  return out;
}

export function buildMarks(area: ReplicaArea, H: (x: number, z: number) => number): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const list = (area.markings ?? []) as unknown as Mark[];
  if (!list.length) return out;
  const acc = new Map<string, { c: C; a: Acc }>();
  // lift: 칠이 놓인 면 높이 (없으면 찻길 LIFT). 인도 높이 앞마당 등은 0.262 (인도 윗면 0.26 + 0.002) — 2026-12-12 길 감사
  const A = (c: C, lift?: number) => { const k = `${c}|${lift ?? ''}`; return (acc.get(k) ?? acc.set(k, { c, a: new Acc(H, lift ?? LIFT) }).get(k)!).a; };
  const surfs = new Map<string, { a: Acc; m: Extract<Mark, { t: 'surf' }> }>();
  const covers: Extract<Mark, { t: 'cover' }>[] = [];
  for (const m of list) {
    if (m && m.t === 'surf') {
      const key = `${m.m}|${m.tile}|${m.tint ?? ''}|${m.gray ?? 0}`;
      const e = surfs.get(key) ?? surfs.set(key, { a: new Acc(H, LIFT - 0.008), m }).get(key)!;
      e.a.poly(m.pts, m.holes);
      continue;
    }
    if (m && m.t === 'cover') { covers.push(m); continue; }
    if (!m || !m.c || !COL[m.c]) continue;
    const lf = (m as { lift?: number }).lift;
    if (m.t === 'rects') for (const [x, z, b, l, w] of m.r) A(m.c, lf).rect(x, z, b, l, w);
    else if (m.t === 'line') A(m.c, lf).strip(m.pts, m.w, m.dash);
    else if (m.t === 'poly') A(m.c, lf).poly(m.pts, m.holes);
    else if (m.t === 'text') out.push(textMesh(m, H));
  }
  for (const { a, m } of surfs.values()) {
    if (!a.pos.length) continue;
    // tint: '#rrggbb' 또는 [r, g, b] 선형 배율 (1 넘게 — 어두운 텍스처를 사진 밝기로)
    const tint = Array.isArray(m.tint) ? new THREE.Color().setRGB(m.tint[0], m.tint[1], m.tint[2]) : (m.tint ?? '#ffffff');
    const mat = pbrMaterial(m.m, m.tile, { tint, normalScale: 0.8, gray: m.gray });   // gray: 사진 색을 무채색 쪽으로 (보도블록 회색)
    mat.polygonOffset = true; mat.polygonOffsetFactor = -3.5; mat.polygonOffsetUnits = -3.5;
    const mesh = new THREE.Mesh(a.geo(), mat); mesh.receiveShadow = true; mesh.name = `surf:${m.m}`;
    out.push(mesh);
  }
  if (covers.length) out.push(...coverMeshes(covers, H));
  for (const { c, a } of acc.values()) {
    if (!a.pos.length) continue;
    const mesh = new THREE.Mesh(a.geo(), matOf(c)); mesh.receiveShadow = true; mesh.name = `marks:${c}`;
    out.push(mesh);
  }
  return out;
}
