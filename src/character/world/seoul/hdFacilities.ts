/**
 * 서울 전역 정밀도로 시설물 · 횡단보도 보행 디테일 3D 자동 배치 엔진 (571개 fac/*.json · 202,904건 실측 시설 + 48,325개 HD 횡단보도)
 *  · 자료: public/seoul-hdroads/fac/<i>_<j>.json (국토지리정보원 정밀도로지도 C6 지주 · C1 신호등 · B1 교통안전표지 · C4 과속방지턱)
 *  · 장비 원형은 seoul-street/models, 안전표지 근거와 보정된 도안은 seoul-traffic/field-v1.json을 사용한다.
 *  · 횡단보도: HD/시 횡단보도 스트라이프(t.stripes) 군집화 → 양 끝 보도 연석 뒤에 점자블록·스테인리스 볼라드·음향신호기 자동 배치
 *  · 배수 디테일: 차도-보도 경계 우수받이 배수구 격자(storm drain) · 주철 맨홀 뚜껑
 *  · 모든 시설물은 양재 복제 핵심부(core)와 지하터널(y - H < -3 m)을 자동 제외하고, InstancedMesh + 거리 LOD 로 고성능 렌더링
 */
import * as THREE from 'three';
import { streetPart, trafficPart, trafficSurface } from './trafficSurfaces';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { realSurface } from '../../render/realism';
import { applyCut } from './cuts';
import { cushionMesh } from './pavementCushion';
import { tactileMaterial } from './furniture';
import { paving, surround } from './streetSurfaces';
import { formerNaruteoZebra, naruteoCell } from './naruteoSurvey';
import { infrastructureOn, portalSign } from './groundOpenings';
import { oldOnbitCushion } from './estateCourtPlan';
import { baileyStop } from './estateFrontagePlan';
import { hardware } from './trafficKit';
import { plateFittings, signHeight, signWidth, trafficArea } from './trafficPlates';

export interface FacItem {
  t: 'B1' | 'C1' | 'C4' | 'C6' | string;
  type: string;
  x: number;
  z: number;
  y: number | null;
  hdg: number | null;
  id: string;
  sub?: string;
  post?: string;
  lane?: string;
  rem?: string;
  link?: string;
  schema?: string;
  poly?: [number, number][];
}
interface FacTile { v: number; tile: string; items: FacItem[] }

export interface FacTileSource {
  i: number;
  j: number;
  runs: { x: Float32Array; z: Float32Array }[];
  polys: { cls: number; rings: Float32Array[] }[];
  stripes: { x: number; z: number; a: number; L: number; W: number; y: number; c: number }[];
}

export interface FacCellOpts {
  trafficBase?: string;
  x0: number;
  z0: number;
  size: number;
  tileSize: number;
  facSet: Set<string>;
  tiles: FacTileSource[];
  H: (x: number, z: number) => number;
  cushionSurface?: { step:number; at: (x:number,z:number)=>number };
  deckY?: (x: number, z: number) => number | null;
  core?: ((x: number, z: number) => boolean) | null;
}

const FAC_BASE = '/seoul-hdroads/fac';
const OPEN_FAC_BASE = '/seoul-open-fac';
const STREET_BASE = '/seoul-street';
const ROAD = 0.1;
const WALK = 0.26;
const UP = new THREE.Vector3(0, 1, 0);

// ── 서울시 열린데이터 631타일 로더 (BRT·버스승차대·따릉이·소화전·CCTV·그늘막·스마트폴·택시승차대·승강기·중앙방호울타리)
type OpenFacRows = Record<string, number[][]>;
// 이문로35길. 라그란데 정문 공사 이전의 단일 좌표가 새 진입 차로 안에 있다.
// 1, 2, 117번의 양방향 시선으로 잡은 서·동 보도 좌표를 충돌과 그리기에 같이 적용한다.
const lagShades=[[-4808.278,-10758.616],[-4780.761,-10746.462]];
function imungateTile(rows:OpenFacRows|null):OpenFacRows|null {
  if(!rows?.shade)return rows;
  const index=rows.shade.findIndex(([x,z])=>Math.abs(x+4791.47)<.025&&Math.abs(z+10762.29)<.025);
  if(index<0)return rows;
  const shade=rows.shade.filter((_,i)=>i!==index);
  for(const [x,z] of lagShades){
    if(!shade.some(([a,b])=>Math.hypot(x-a,z-b)<3.8))shade.push([x,z,0]);
  }
  return {...rows,shade};
}
let openIdxP: Promise<Set<string> | null> | null = null;
const openTileCache = new Map<string, Promise<OpenFacRows | null>>();
function loadOpenFacIndex(): Promise<Set<string> | null> {
  openIdxP ??= fetch(`${OPEN_FAC_BASE}/index.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { tiles?: string[] } | null) => (j?.tiles ? new Set(j.tiles) : null))
    .catch(() => null);
  return openIdxP;
}
async function openFacTileAt(i: number, j: number): Promise<OpenFacRows | null> {
  const set = await loadOpenFacIndex();
  const k = `${i}_${j}`;
  if (!set || !set.has(k)) return null;
  let p = openTileCache.get(k);
  if (p) {
    openTileCache.delete(k);
    openTileCache.set(k, p);
  } else {
    p = fetch(`${OPEN_FAC_BASE}/tiles/${k}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if(k==='-5_-11')p=p.then(imungateTile);
    if(k==='-11_-1'&&infrastructureOn())p=p.then(baileyStop);
    openTileCache.set(k, p);
    if (openTileCache.size > 64) {
      const first = openTileCache.keys().next().value;
      if (first !== undefined) openTileCache.delete(first);
    }
  }
  return p;
}
// Coverage masks only the older woodwork at measured lamp positions. It never changes blockers.
export async function lampSurvey(x:number,z:number,size:number){
  const rows:number[][]=[],margin=26;
  for(let i=Math.floor((x-margin)/1000);i<=Math.floor((x+size+margin)/1000);i++)
    for(let j=Math.floor((z-margin)/1000);j<=Math.floor((z+size+margin)/1000);j++){
      const t=await openFacTileAt(i,j);
      for(const p of t?.lamp??[])if(p[0]>=x-margin&&p[0]<=x+size+margin&&p[1]>=z-margin&&p[1]<=z+size+margin)rows.push(p);
    }
  return rows;
}
// The photo-matched core, separate street dataset and the HD layer share one set of optics.
const fixtures=new Map<string, ModelPart[]>();
export function fixture(name:string, yaw=0){
  const axis=Math.abs(Math.cos(yaw))>=Math.SQRT1_2?'A':'B';
  const key=name.startsWith('head_')?name+'@'+axis:name;
  let parts=fixtures.get(key);
  if(!parts){
    parts=(hardware(name,getMats())??[]).map(p=>SIG_SLOTS.has(p.slot)
      ?{...p,mat:getSigMats()[axis][p.slot as SigSlot]}:p);
    fixtures.set(key,parts);
  }
  return parts;
}
export function streetLightKit(){return fixture('lamp')}
export function standardPlate(code:string){return plateFittings(code,getMats())}

/** 타 모듈(seoulWorld·furniture)이 가로수·1층 소형건물·흰색 보행울타리 충돌을 회피하도록 열린데이터 주요 시설물 풋프린트 조회 */
export interface OpenFacBlocker {
  kind: 'brtShelter' | 'busShelter' | 'taxiShelter' | 'bikeDock' | 'shade';
  x: number; z: number;
  ax: number; az: number;   // 길이 축 단위벡터
  fx: number; fz: number;   // 정면 축 단위벡터
  uMin: number; uMax: number;
  vMin: number; vMax: number;
  r: number;                // 빠른 원형 바운딩 반경
}
export async function openFacBlockersIn(x0: number, z0: number, x1: number, z1: number): Promise<OpenFacBlocker[]> {
  const T = 1000;
  const pad = 20;
  const ps: Promise<OpenFacRows | null>[] = [];
  for (let i = Math.floor((x0 - pad) / T); i <= Math.floor((x1 + pad) / T); i++) {
    for (let j = Math.floor((z0 - pad) / T); j <= Math.floor((z1 + pad) / T); j++) {
      ps.push(openFacTileAt(i, j));
    }
  }
  const tiles = await Promise.all(ps);
  const out: OpenFacBlocker[] = [];
  for (const ot of tiles) {
    if (!ot) continue;
    const pushRows = (kind: OpenFacBlocker['kind']) => {
      for (const r of ot[kind] ?? []) {
        const [rx, rz, ydeg] = r;
        if (rx < x0 - pad || rx > x1 + pad || rz < z0 - pad || rz > z1 + pad) continue;
        const baseRad = (ydeg * Math.PI) / 180;
        const yr = kind === 'brtShelter' || kind === 'bikeDock' ? baseRad - Math.PI / 2 : baseRad;
        const fx = Math.sin(yr), fz = Math.cos(yr);
        const ax = Math.cos(yr), az = -Math.sin(yr);
        if (kind === 'brtShelter') {
          out.push({ kind, x: rx, z: rz, ax, az, fx, fz, uMin: -13.0, uMax: 13.0, vMin: -2.2, vMax: 2.2, r: 13.4 });
        } else if (kind === 'busShelter') {
          out.push({ kind, x: rx, z: rz, ax, az, fx, fz, uMin: -4.4, uMax: 4.4, vMin: -1.6, vMax: 2.2, r: 5.0 });
        } else if (kind === 'taxiShelter') {
          out.push({ kind, x: rx, z: rz, ax, az, fx, fz, uMin: -2.4, uMax: 2.4, vMin: -1.4, vMax: 1.8, r: 3.1 });
        } else if (kind === 'bikeDock') {
          const nd = Math.min(r[3] ?? 8, 10);
          const L = nd * 0.82 + 0.9;
          out.push({ kind, x: rx, z: rz, ax, az, fx, fz, uMin: -0.9, uMax: L, vMin: -1.3, vMax: 1.3, r: L + 1.0 });
        } else {
          out.push({ kind, x: rx, z: rz, ax: 1, az: 0, fx: 0, fz: 1, uMin: -2.4, uMax: 2.4, vMin: -2.4, vMax: 2.4, r: 2.5 });
        }
      }
    };
    pushRows('brtShelter'); pushRows('busShelter'); pushRows('taxiShelter'); pushRows('bikeDock'); pushRows('shade');
  }
  return out;
}
export function hitOpenBlocker(list: OpenFacBlocker[], x: number, z: number, pad = 0, kinds?: ReadonlySet<string>): boolean {
  for (const b of list) {
    if (kinds && !kinds.has(b.kind)) continue;
    const dx = x - b.x, dz = z - b.z;
    const rr = b.r + pad;
    if (dx * dx + dz * dz > rr * rr) continue;
    if (b.kind === 'shade') {
      if (dx * dx + dz * dz <= (2.3 + pad) * (2.3 + pad)) return true;
      continue;
    }
    const lu = dx * b.ax + dz * b.az;
    const lv = dx * b.fx + dz * b.fz;
    if (lu >= b.uMin - pad && lu <= b.uMax + pad && lv >= b.vMin - pad && lv <= b.vMax + pad) return true;
  }
  return false;
}

// ── fac/*.json LRU 캐시 (64타일)
const facCache = new Map<string, Promise<FacTile | null>>();
function facTileAt(facSet: Set<string>, i: number, j: number): Promise<FacTile | null> {
  const k = `${i}_${j}`;
  if (!facSet.has(k)) return Promise.resolve(null);
  let p = facCache.get(k);
  if (p) {
    facCache.delete(k);
    facCache.set(k, p);
  } else {
    p = fetch(`${FAC_BASE}/${k}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    facCache.set(k, p);
    if (facCache.size > 64) {
      const first = facCache.keys().next().value;
      if (first !== undefined) facCache.delete(first);
    }
  }
  return p;
}

// Share the HD facility tile cache with the street tree pass. Include neighbouring
// tiles so a row of trees cannot hide a plate across the 1 km boundary.
export type TreeSight = {x:number;z:number;fx:number;fz:number;plate:boolean;reach:number};
export async function treeSightIn(set:Set<string>,x0:number,z0:number,size:number){
  const out:TreeSight[]=[],pad=22;
  const jobs=[];
  for(let i=Math.floor((x0-pad)/1000);i<=Math.floor((x0+size+pad)/1000);i++)
    for(let j=Math.floor((z0-pad)/1000);j<=Math.floor((z0+size+pad)/1000);j++)jobs.push(facTileAt(set,i,j));
  for(const tile of await Promise.all(jobs))for(const s of tile?.items??[]){
    const {x,z}=s;
    if(x<x0-pad||z<z0-pad||x>x0+size+pad||z>z0+size+pad)continue;
    if(s.t!=='B1'&&s.t!=='C6'&&s.t!=='C1')continue;
    const plate=s.t==='B1',yaw=-(s.hdg??0)*Math.PI/180;
    out.push({x,z,fx:Math.sin(yaw),fz:Math.cos(yaw),plate,reach:plate&&s.hdg!=null?18:0});
    const moved=plate&&portalSign(x,z);
    if(moved)out.push({...out[out.length-1],x:moved[0],z:moved[1]});
  }
  return out;
}
export function treeSightConflict(list:TreeSight[],x:number,z:number,margin=0){
  for(const s of list){
    const dx=x-s.x,dz=z-s.z;
    if(Math.abs(dx)>20||Math.abs(dz)>20)continue;
    if(dx*dx+dz*dz<((s.plate?1.5:1.05)+margin)**2)return s;
    const along=dx*s.fx+dz*s.fz;
    if(along>0&&along<s.reach&&Math.abs(dx*s.fz-dz*s.fx)<.73+along*.035+margin)return s;
  }
}

// ── GLB 표준 모델 로더 + PBR 실사 재질
interface ModelPart { geo: THREE.BufferGeometry; mat: THREE.Material; slot: string }
const gltfLoader = new GLTFLoader();
const modelCache = new Map<string, Promise<ModelPart[]>>();
let sharedMats: Record<string, THREE.Material> | null = null;

// ── 실시간 한국형 4현시 신호등 주기 애니메이션 (남북 A축 ↔ 동서 B축 상호 교차 연동: 직진·보행녹색/점멸 → 황색 → 적색+녹색좌회전 화살표 ← → 황색)
type SigAxis = 'A' | 'B';
type SigSlot = 'lensR' | 'lensY' | 'lensGa' | 'lensG' | 'pedR' | 'pedG';
const SIG_SLOTS = new Set<string>(['lensR', 'lensY', 'lensGa', 'lensG', 'pedR', 'pedG']);

function lensOpticalTex(colorHex: string, arrow = false): THREE.CanvasTexture {
  const c=document.createElement('canvas');
  c.width=c.height=384;
  const g=c.getContext('2d')!;
  g.fillStyle='#232629';g.fillRect(0,0,384,384);
  g.translate(192,192);
  // Radial grooves and individual encapsulated diodes, viewed through a 300 mm lens.
  for(let i=8;i<=186;i+=5){
    g.strokeStyle='rgba(130,139,145,.18)';
    g.beginPath();g.arc(0,0,i,0,Math.PI*2);g.stroke();
  }
  g.save();
  if(arrow){
    g.beginPath();g.moveTo(-139,0);g.lineTo(-18,-113);g.lineTo(-18,-44);g.lineTo(130,-44);
    g.lineTo(130,44);g.lineTo(-18,44);g.lineTo(-18,113);g.closePath();g.clip();
  }
  g.globalAlpha=.47;g.fillStyle=colorHex;
  g.beginPath();g.arc(0,0,178,0,Math.PI*2);g.fill();g.globalAlpha=1;
  for(let i=-11;i<=11;i++)for(let j=-11;j<=11;j++){
    const x=(i+(j&1)*.5)*18,y=j*15.59;
    if(x*x+y*y>171*171)continue;
    const d=g.createRadialGradient(x-1,y-1,0,x,y,9.6);
    d.addColorStop(0,'#fff4de');d.addColorStop(.26,colorHex);d.addColorStop(.73,colorHex);
    d.addColorStop(1,'rgba(46,50,53,.2)');g.fillStyle=d;
    g.beginPath();g.arc(x,y,9.6,0,Math.PI*2);g.fill();
  }
  g.restore();
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t;
}

function pedLensTex(isRed: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 384;
  const g = c.getContext('2d')!;
  g.scale(3,3);
  g.fillStyle = isRed ? '#1b0908' : '#081a10';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#33363a';
  g.lineWidth = 6;
  g.strokeRect(3, 3, 122, 122);
  if (isRed) {
    g.fillStyle = '#ff3d2e'; g.strokeStyle = '#ff3d2e'; g.lineCap = 'round';
    g.beginPath(); g.arc(64, 28, 10, 0, Math.PI * 2); g.fill();
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(64, 42); g.lineTo(64, 76);
    g.moveTo(46, 52); g.lineTo(64, 46); g.lineTo(82, 52);
    g.moveTo(46, 52); g.lineTo(44, 74);
    g.moveTo(82, 52); g.lineTo(84, 74);
    g.moveTo(57, 76); g.lineTo(57, 108);
    g.moveTo(71, 76); g.lineTo(71, 108);
    g.stroke();
  } else {
    g.fillStyle = '#25f582'; g.strokeStyle = '#25f582'; g.lineCap = 'round';
    g.beginPath(); g.arc(66, 28, 10, 0, Math.PI * 2); g.fill();
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(64, 42); g.lineTo(60, 74);
    g.moveTo(42, 62); g.lineTo(63, 48); g.lineTo(86, 64);
    g.moveTo(60, 74); g.lineTo(44, 108);
    g.moveTo(60, 74); g.lineTo(82, 108);
    g.stroke();
  }
  g.fillStyle='rgba(22,26,28,.42)';
  for(let i=0;i<128;i+=3.2){
    g.fillRect(i,0,.52,128);g.fillRect(0,i,128,.52);
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy=4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let sigMats: Record<SigAxis, Record<SigSlot, THREE.MeshStandardMaterial>> | null = null;
export function getSigMats(): Record<SigAxis, Record<SigSlot, THREE.MeshStandardMaterial>> {
  if (sigMats) return sigMats;
  const texR = lensOpticalTex('#ff3426');
  const texY = lensOpticalTex('#ffba1a');
  const texGa = lensOpticalTex('#22f584', true);
  const texG = lensOpticalTex('#22f584');
  const texPR = pedLensTex(true);
  const texPG = pedLensTex(false);
  const mk = (tex: THREE.CanvasTexture, emCol: string) => {
    const m = new THREE.MeshStandardMaterial({
      map: tex, emissiveMap: tex, color: '#26282a', emissive: emCol, emissiveIntensity: 0, roughness: 0.28, metalness: 0.08,
    });
    m.userData.shared = true;
    trafficSurface(m, 'lensCover');
    return m;
  };
  const makeAxis = (): Record<SigSlot, THREE.MeshStandardMaterial> => ({
    lensR: mk(texR, '#ff3426'),
    lensY: mk(texY, '#ffba1a'),
    lensGa: mk(texGa, '#20f584'),
    lensG: mk(texG, '#20f584'),
    pedR: mk(texPR, '#ff3b2e'),
    pedG: mk(texPG, '#22f582'),
  });
  sigMats = { A: makeAxis(), B: makeAxis() };
  updateTrafficSignals(0);
  return sigMats;
}

/** 비-fac 외곽 타일(furniture.ts) 신호등도 서울 전역 48초 4현시 주기와 실시간 동기화하기 위한 공유 머티리얼 */
export function getSignalAnimMats() {
  const sm = getSigMats();
  return { green: sm.A.lensG, red: sm.A.lensR, amber: sm.A.lensY, pedG: sm.A.pedG, pedR: sm.A.pedR };
}

let sigTimeOverride: number | null = null;
let lastSigKey = '';
if (typeof window !== 'undefined') {
  (window as unknown as { __setSignalTime?: (sec: number | null) => void }).__setSignalTime = (sec) => {
    sigTimeOverride = sec;
    lastSigKey = '';
    if (sec !== null) updateTrafficSignals(sec);
  };
}

/**
 * 서울 전역 신호등 실시간 주기 업데이트 (48초 한국형 4현시 교차 주기)
 *  0..14s : A축 직진 녹색 + 보행 A 초록(10..14s 2Hz 점멸) | B축 적색 + 보행 B 빨강
 * 14..16.5s: A축 황색 | B축 적색
 * 16.5..22.5s: A축 적색 + 녹색 좌회전 화살표(←) | B축 적색
 * 22.5..24s: A축 황색 | B축 적색
 * 24..38s : B축 직진 녹색 + 보행 B 초록(34..38s 2Hz 점멸) | A축 적색 + 보행 A 빨강
 * 38..40.5s: B축 황색 | A축 적색
 * 40.5..46.5s: B축 적색 + 녹색 좌회전 화살표(←) | A축 적색
 * 46.5..48s: B축 황색 | A축 적색
 */
export function updateTrafficSignals(nowSec?: number) {
  if (!sigMats) return;
  const sec = nowSec ?? sigTimeOverride ?? performance.now() / 1000;
  const t = ((sec % 48) + 48) % 48;
  const blink = Math.floor(t * 4) % 2 === 0;

  let aR = false, aY = false, aGa = false, aG = false, aPR = true, aPG = false;
  let bR = false, bY = false, bGa = false, bG = false, bPR = true, bPG = false;

  if (t < 14) {
    aG = true; aPR = false; aPG = t < 10 ? true : blink;
    bR = true;
  } else if (t < 16.5) {
    aY = true; bR = true;
  } else if (t < 22.5) {
    aR = true; aGa = true; bR = true;
  } else if (t < 24) {
    aY = true; bR = true;
  } else if (t < 38) {
    bG = true; bPR = false; bPG = t < 34 ? true : blink;
    aR = true;
  } else if (t < 40.5) {
    bY = true; aR = true;
  } else if (t < 46.5) {
    bR = true; bGa = true; aR = true;
  } else {
    bY = true; aR = true;
  }

  const key = `${+aR}${+aY}${+aGa}${+aG}${+aPR}${+aPG}|${+bR}${+bY}${+bGa}${+bG}${+bPR}${+bPG}`;
  if (key === lastSigKey) return;
  lastSigKey = key;

  const setL = (m: THREE.MeshStandardMaterial, on: boolean, onI = 2.05, offCol = '#303337') => {
    m.emissiveIntensity = on ? onI : 0.0;
    m.color.set(on ? '#eaeaea' : offCol);
  };
  const A = sigMats.A, B = sigMats.B;
  setL(A.lensR, aR, 2.1); setL(A.lensY, aY, 2.0); setL(A.lensGa, aGa, 2.2); setL(A.lensG, aG, 2.05);
  setL(A.pedR, aPR, 1.75, '#151719'); setL(A.pedG, aPG, 1.85, '#151719');
  setL(B.lensR, bR, 2.1); setL(B.lensY, bY, 2.0); setL(B.lensGa, bGa, 2.2); setL(B.lensG, bG, 2.05);
  setL(B.pedR, bPR, 1.75, '#151719'); setL(B.pedG, bPG, 1.85, '#151719');
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('seoul-signal-change'));
}

function makePlateTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, emissive = false): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.MeshStandardMaterial({
    map: t, roughness: 0.42,
    ...(emissive ? { emissiveMap: t, emissive: '#a8d6ff', emissiveIntensity: 0.55 } : {}),
  });
}

function getMats(): Record<string, THREE.Material> {
  if (sharedMats) return sharedMats;
  const metal = (c: string, r: number) => {
    const m = realSurface(c, 'metal') as THREE.MeshStandardMaterial;
    m.roughness = r;
    return m;
  };
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#c8dfe3', roughness: 0.06, metalness: 0.05, clearcoat: 0.8,
    transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide,
  });
  // 폭염저감 그늘막 캔버스 (아이보리 천막 + 외곽 진녹색 테두리 밸런스 + 8각 살대 봉제선)
  const canopy = (lilac:boolean) => makePlateTex(256, 256, (g) => {
    g.fillStyle = lilac?'#925597':'#efeae0'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = lilac?'#783e79':'#1d5d3d'; g.fillRect(0, 212, 256, 44);
    g.fillStyle = lilac?'#c59ac0':'#d9d3c5'; g.fillRect(0, 206, 256, 6);
    g.strokeStyle = 'rgba(0,0,0,0.11)'; g.lineWidth = 2;
    for (let x = 0; x < 256; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke(); }
  });
  const canvasMat=canopy(false),canvasLilac=canopy(true);
  for(const m of [canvasMat,canvasLilac]){m.roughness=.88;m.side=THREE.DoubleSide;}

  // 1) 서울시 표준 BIT 버스도착안내 전광판 (256×512 고해상도: 노선색 원형배지 + 도착예정 + 저상/혼잡도 + TOPIS 하단띠)
  const plateInfo = makePlateTex(256, 512, (g) => {
    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    };
    g.fillStyle = '#0d141d'; g.fillRect(0, 0, 256, 512);
    // 상단 서울 블루 헤더
    g.fillStyle = '#0052a5'; g.fillRect(0, 0, 256, 62);
    g.fillStyle = '#ffffff';
    // 미니 버스 픽토그램
    rr(14, 15, 28, 28, 5); g.fill();
    g.fillStyle = '#0052a5'; g.fillRect(18, 19, 20, 12);
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(21, 38, 3, 0, Math.PI * 2); g.arc(35, 38, 3, 0, Math.PI * 2); g.fill();
    g.textAlign = 'left'; g.textBaseline = 'middle';
    g.font = 'bold 21px "Malgun Gothic", sans-serif'; g.fillText('버스도착정보', 50, 25);
    g.font = '600 12px "Malgun Gothic", sans-serif'; g.fillStyle = '#b9dcff'; g.fillText('서울시 시내버스 정류소', 50, 47);
    g.textAlign = 'right'; g.fillStyle = '#ffffff'; g.font = 'bold 16px Arial, sans-serif'; g.fillText('14:05', 244, 26);

    // 4개 실시간 도착 노선 행
    const rows: [string, string, string, string, string, string, boolean][] = [
      ['#2858a8', '402',  '2분 후',  '1번째 전', '여유', '#2ec46a', true],
      ['#2858a8', '143',  '5분 후',  '3번째 전', '보통', '#f0b429', true],
      ['#3da043', '3412', '곧 도착', '전 정류소', '여유', '#2ec46a', false],
      ['#d93829', '9401', '8분 후',  '5번째 전', '보통', '#f0b429', false],
    ];
    rows.forEach(([col, num, eta, stops, crowd, crowdCol, lowFloor], idx) => {
      const y = 74 + idx * 82;
      g.fillStyle = idx % 2 === 0 ? '#152030' : '#111a26';
      rr(10, y, 236, 74, 8); g.fill();
      g.strokeStyle = '#243448'; g.lineWidth = 1.5; g.stroke();
      // 노선색 배지
      g.fillStyle = col; rr(18, y + 12, 82, 34, 8); g.fill();
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.font = 'bold 23px Arial, sans-serif';
      g.fillText(num, 59, y + 30);
      // 저상버스 태그
      if (lowFloor) {
        g.fillStyle = '#1e3a5f'; rr(18, y + 51, 38, 16, 4); g.fill();
        g.fillStyle = '#8fd0ff'; g.font = 'bold 10px "Malgun Gothic", sans-serif'; g.fillText('저상', 37, y + 59);
      }
      // 혼잡도 배지
      g.fillStyle = crowdCol; rr(60, y + 51, 40, 16, 4); g.fill();
      g.fillStyle = '#0e1318'; g.font = 'bold 10px "Malgun Gothic", sans-serif'; g.fillText(crowd, 80, y + 59);
      // 도착예정 시간
      g.textAlign = 'right';
      g.fillStyle = eta === '곧 도착' ? '#ff6a5b' : '#ffe066';
      g.font = 'bold 24px "Malgun Gothic", sans-serif'; g.fillText(eta, 236, y + 29);
      g.fillStyle = '#a8bdd4'; g.font = '600 13px "Malgun Gothic", sans-serif'; g.fillText(`[${stops}]`, 236, y + 56);
    });

    // 하단 공지 및 TOPIS 배너
    g.fillStyle = '#172536'; rr(10, 408, 236, 56, 8); g.fill();
    g.fillStyle = '#9ec7f0'; g.textAlign = 'center'; g.font = 'bold 14px "Malgun Gothic", sans-serif';
    g.fillText('승·하차 시 교통카드를 태그해 주세요', 128, 428);
    g.fillStyle = '#7395b8'; g.font = '600 12px "Malgun Gothic", sans-serif';
    g.fillText('맑음 18°C · 미세먼지 좋음', 128, 449);
    g.fillStyle = '#003876'; g.fillRect(0, 474, 256, 38);
    g.fillStyle = '#ffffff'; g.font = 'bold 13px "Malgun Gothic", sans-serif';
    g.fillText('서울특별시 교통정보시스템 TOPIS', 128, 493);
  }, true);

  // 2) 서울시 따릉이 대여소 키오스크 화면 (256×384 화이트+연두 공식 안내 UI + 자전거 픽토그램 + QR)
  const screenMat = makePlateTex(256, 384, (g) => {
    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    };
    g.fillStyle = '#f6faf7'; g.fillRect(0, 0, 256, 384);
    g.fillStyle = '#22b15c'; g.fillRect(0, 0, 256, 84);
    // 자전거 픽토그램
    g.strokeStyle = '#ffffff'; g.lineWidth = 4;
    g.beginPath(); g.arc(42, 48, 13, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(82, 48, 13, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(42, 48); g.lineTo(58, 30); g.lineTo(75, 30); g.lineTo(82, 48); g.moveTo(58, 30); g.lineTo(62, 48); g.lineTo(42, 48); g.stroke();
    g.fillStyle = '#ffffff'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.font = 'bold 26px "Malgun Gothic", sans-serif'; g.fillText('따릉이', 108, 34);
    g.font = '600 13px "Malgun Gothic", sans-serif'; g.fillText('서울자전거 SEOUL BIKE', 108, 62);
    // QR 대여 안내 카드
    g.fillStyle = '#ffffff'; rr(18, 100, 220, 178, 12); g.fill();
    g.strokeStyle = '#cbe7d4'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#145a32'; g.textAlign = 'center'; g.font = 'bold 17px "Malgun Gothic", sans-serif';
    g.fillText('QR 코드 간편 대여 안내', 128, 124);
    // 간이 QR 코드 그래픽
    g.fillStyle = '#18221c'; g.fillRect(88, 142, 80, 80);
    g.fillStyle = '#ffffff'; g.fillRect(94, 148, 22, 22); g.fillRect(140, 148, 22, 22); g.fillRect(94, 194, 22, 22);
    g.fillStyle = '#18221c'; g.fillRect(99, 153, 12, 12); g.fillRect(145, 153, 12, 12); g.fillRect(99, 199, 12, 12);
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) if ((i * 7 + j * 13) % 3 === 0) g.fillRect(120 + i * 7, 174 + j * 7, 5, 5);
    g.fillStyle = '#2d3b32'; g.font = '600 13px "Malgun Gothic", sans-serif';
    g.fillText('앱 실행 → QR 스캔 → 바로 대여', 128, 250);
    // 하단 버튼 2개
    g.fillStyle = '#22b15c'; rr(18, 294, 104, 44, 8); g.fill();
    g.fillStyle = '#146b3a'; rr(134, 294, 104, 44, 8); g.fill();
    g.fillStyle = '#ffffff'; g.font = 'bold 17px "Malgun Gothic", sans-serif';
    g.fillText('대여하기', 70, 316); g.fillText('반납안내', 186, 316);
    g.fillStyle = '#566b5e'; g.font = '600 12px "Malgun Gothic", sans-serif';
    g.fillText('서울특별시 공공자전거 · ☎ 1599-0120', 128, 362);
  }, true);

  // 3) 서울시 표준 버스정류소 표지판 (256×448: 다크그레이 스탠드형 + 버스 픽토그램 + 5자리 정류소번호 + 노선색별 목록)
  const plateBus = makePlateTex(256, 448, (g) => {
    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    };
    g.fillStyle = '#2b3138'; g.fillRect(0, 0, 256, 448);
    // 상단 블루-차콜 헤더 + 버스 픽토그램 원형 배지
    g.fillStyle = '#0052a5'; g.fillRect(10, 10, 236, 92);
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(54, 56, 30, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0052a5'; rr(37, 37, 34, 34, 5); g.fill();
    g.fillStyle = '#ffffff'; g.fillRect(41, 42, 26, 14);
    g.beginPath(); g.arc(44, 65, 3.2, 0, Math.PI * 2); g.arc(64, 65, 3.2, 0, Math.PI * 2); g.fill();
    g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillStyle = '#ffffff'; g.font = 'bold 26px "Malgun Gothic", sans-serif'; g.fillText('시내버스', 96, 42);
    g.font = 'bold 15px Arial, sans-serif'; g.fillStyle = '#cfe5ff'; g.fillText('SEOUL BUS STOP', 96, 68);
    g.fillStyle = '#ffe066'; g.font = 'bold 14px Arial, sans-serif'; g.fillText('정류소 번호  24-135', 96, 89);

    // 중앙 흰색 노선 목록 카드
    g.fillStyle = '#f8f9fa'; g.fillRect(10, 110, 236, 286);
    g.fillStyle = '#1b222c'; g.textAlign = 'center'; g.font = 'bold 18px "Malgun Gothic", sans-serif';
    g.fillText('정차 노선 안내', 128, 134);
    g.strokeStyle = '#d3d9e0'; g.lineWidth = 2; g.beginPath(); g.moveTo(22, 150); g.lineTo(234, 150); g.stroke();

    const groups: [string, string, string[]][] = [
      ['간선', '#2858a8', ['140', '302', '340', '470']],
      ['지선', '#3da043', ['3217', '3313', '3412']],
      ['광역', '#d93829', ['9401', 'M5333']],
      ['공항', '#d99812', ['6006', '6705']],
    ];
    groups.forEach(([label, col, nums], gi) => {
      const y = 164 + gi * 54;
      g.fillStyle = col; rr(20, y, 48, 36, 6); g.fill();
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.font = 'bold 16px "Malgun Gothic", sans-serif';
      g.fillText(label, 44, y + 18);
      g.fillStyle = '#1b222c'; g.textAlign = 'left'; g.font = 'bold 17px Arial, sans-serif';
      g.fillText(nums.join('  '), 76, y + 18);
      if (gi < groups.length - 1) {
        g.strokeStyle = '#e5e9ee'; g.lineWidth = 1; g.beginPath(); g.moveTo(20, y + 46); g.lineTo(236, y + 46); g.stroke();
      }
    });
    // 하단 서울시 푸터
    g.fillStyle = '#1f242a'; g.fillRect(10, 404, 236, 34);
    g.fillStyle = '#dce4ec'; g.textAlign = 'center'; g.font = 'bold 13px "Malgun Gothic", sans-serif';
    g.fillText('서울특별시 · 교통불편신고 ☎ 120', 128, 421);
  });

  // 4) 서울시 표준 택시승차대 표지판 (256×352: 택시 픽토그램 + 다크그레이/옐로우 투톤 + 120 신고안내)
  const plateTaxi = makePlateTex(256, 352, (g) => {
    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    };
    g.fillStyle = '#252a30'; g.fillRect(0, 0, 256, 352);
    g.fillStyle = '#f2b705'; rr(12, 12, 232, 220, 12); g.fill();
    // 원형 다크 배지 + 택시 실루엣 픽토그램
    g.fillStyle = '#1f242a'; g.beginPath(); g.arc(128, 86, 48, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f2b705';
    rr(112, 54, 32, 10, 3); g.fill(); // 택시 상단등
    g.beginPath(); g.moveTo(98, 84); g.lineTo(106, 67); g.lineTo(150, 67); g.lineTo(158, 84); g.closePath(); g.fill();
    rr(90, 82, 76, 22, 5); g.fill();
    g.fillStyle = '#1f242a'; g.fillRect(108, 70, 40, 11);
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(103, 93, 4.5, 0, Math.PI * 2); g.arc(153, 93, 4.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#14171a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 42px Arial, sans-serif'; g.fillText('TAXI', 128, 166);
    g.font = 'bold 24px "Malgun Gothic", sans-serif'; g.fillText('택시 승차대', 128, 206);
    g.fillStyle = '#ffffff'; g.font = 'bold 17px "Malgun Gothic", sans-serif'; g.fillText('차례대로 승차해 주세요', 128, 270);
    g.fillStyle = '#f2b705'; g.font = 'bold 15px "Malgun Gothic", sans-serif'; g.fillText('승차거부 신고 ☎ 120', 128, 304);
    g.fillStyle = '#9aa6b2'; g.font = '600 12px "Malgun Gothic", sans-serif'; g.fillText('서울특별시 · SEOUL', 128, 332);
  });

  // 6) 서울시 안심귀갓길 112 비상벨 안내판 (256×384: 경광등 픽토그램 + 112 원형배지 + 경찰/서울시 고지)
  const plateSafe = makePlateTex(256, 384, (g) => {
    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    };
    g.fillStyle = '#f5ce1c'; g.fillRect(0, 0, 256, 384);
    g.strokeStyle = '#0f2447'; g.lineWidth = 8; g.strokeRect(4, 4, 248, 376);
    g.fillStyle = '#0f2447'; g.fillRect(8, 8, 240, 66);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 23px "Malgun Gothic", sans-serif'; g.fillText('안심귀갓길', 128, 32);
    g.fillStyle = '#f5ce1c'; g.font = 'bold 12px Arial, sans-serif'; g.fillText('SAFE RETURN HOME ZONE', 128, 56);
    // 중앙 112 적색 원형 배지 + 경광등 광선
    g.fillStyle = '#d11e27'; g.beginPath(); g.arc(128, 152, 58, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.beginPath(); g.arc(128, 152, 52, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#ffffff'; g.font = 'bold 48px Arial, sans-serif'; g.fillText('112', 128, 146);
    g.font = 'bold 14px "Malgun Gothic", sans-serif'; g.fillText('긴급신고', 128, 182);
    // 비상벨 안내
    g.fillStyle = '#0f2447'; rr(22, 228, 212, 42, 8); g.fill();
    g.fillStyle = '#ffffff'; g.font = 'bold 21px "Malgun Gothic", sans-serif'; g.fillText('비상벨 · CCTV 작동중', 128, 249);
    g.fillStyle = '#14171a'; g.font = 'bold 15px "Malgun Gothic", sans-serif';
    g.fillText('위급 시 비상벨을 누르면', 128, 296);
    g.fillText('112 종합상황실과 연결됩니다', 128, 318);
    g.fillStyle = '#0f2447'; g.fillRect(8, 342, 240, 34);
    g.fillStyle = '#ffffff'; g.font = 'bold 14px "Malgun Gothic", sans-serif';
    g.fillText('서울경찰청 · 서울특별시', 128, 359);
  });

  const sm = getSigMats().A;
  const lensCover=glass.clone();lensCover.color.setHex(0x354454);lensCover.opacity=.58;lensCover.roughness=.079;lensCover.clearcoat=.96;
  sharedMats = {
    galv: metal('#a7acb1', 0.41),
    greyPaint: metal('#868c91', 0.52),
    darkPaint: metal('#33373a', 0.53),
    white: metal('#ecece8', 0.48),
    red: metal('#c5262b', 0.45),
    green: metal('#29944c', 0.46),
    yellow: metal('#e5b017', 0.46),
    signBack: metal('#9aa0a5', 0.58),
    castIron: metal('#3a3c3e', 0.78),
    steelDoor: metal('#b6bcc0', 0.34),
    roof: metal('#5a6068', 0.55),
    concrete: new THREE.MeshStandardMaterial({color:'#a8a59e',roughness:.82}),
    concreteWall: new THREE.MeshStandardMaterial({color:'#c8c4ba',roughness:.82}),
    glass, lensCover,
    canvas: canvasMat,
    canvasLilac,
    led: new THREE.MeshStandardMaterial({ color: '#f0e7cd', emissive: '#fff6e4', emissiveIntensity: 0.1, roughness: 0.24 }),
    screen: screenMat,
    plateBus,
    plateTaxi,
    plateSafe,
    plateInfo,
    lensR: sm.lensR,
    lensY: sm.lensY,
    lensGa: sm.lensGa,
    lensG: sm.lensG,
    pedR: sm.pedR,
    pedG: sm.pedG,
  };
  for (const m of Object.values(sharedMats)) m.userData.shared = true;
  return sharedMats;
}

function loadModel(name: string): Promise<ModelPart[]> {
  let p = modelCache.get(name);
  if (!p) {
    const made=hardware(name,getMats());
    if(made){p=Promise.resolve(made);modelCache.set(name,p);return p}
    p = gltfLoader.loadAsync(`${STREET_BASE}/models/${name}.glb`).then((g) => {
      const out: ModelPart[] = [];
      const M = getMats();
      g.scene.updateMatrixWorld(true);
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const geo = m.geometry.clone();
        geo.applyMatrix4(m.matrixWorld);
        const slot = (m.material as THREE.Material).name;
        // UV가 없는 원형 렌즈·표지판·BIT·따릉이 화면·그늘막 원뿔에 정밀 UV 자동 생성 (박스 뒷면 좌우반전 방지 포함)
        if (!geo.getAttribute('uv') && (slot.startsWith('lens') || slot.startsWith('plate') || slot === 'screen' || slot === 'canvas')) {
          geo.computeBoundingBox();
          if (!geo.getAttribute('normal')) geo.computeVertexNormals();
          const bb = geo.boundingBox!;
          const pos = geo.getAttribute('position');
          const nor = geo.getAttribute('normal');
          const dx = Math.max(bb.max.x - bb.min.x, 1e-4);
          const dy = Math.max(bb.max.y - bb.min.y, 1e-4);
          const uvs = new Float32Array(pos.count * 2);
          if (slot === 'canvas') {
            const cx = (bb.min.x + bb.max.x) * 0.5;
            const cz = (bb.min.z + bb.max.z) * 0.5;
            for (let i = 0; i < pos.count; i++) {
              const ang = Math.atan2(pos.getZ(i) - cz, pos.getX(i) - cx);
              uvs[2 * i] = (ang / (Math.PI * 2) + 1) % 1;
              uvs[2 * i + 1] = (pos.getY(i) - bb.min.y) / dy;
            }
          } else if (slot.startsWith('plate') || slot === 'screen') {
            for (let i = 0; i < pos.count; i++) {
              const nz = nor ? nor.getZ(i) : 1;
              if (Math.abs(nz) < 0.4) {
                // 얇은 측면 테두리는 어두운 테두리 영역 고정 (글자 늘어짐 방지)
                uvs[2 * i] = 0.01;
                uvs[2 * i + 1] = 0.01;
              } else {
                const ux = (pos.getX(i) - bb.min.x) / dx;
                uvs[2 * i] = nz >= 0 ? ux : 1 - ux;
                uvs[2 * i + 1] = (pos.getY(i) - bb.min.y) / dy;
              }
            }
          } else {
            for (let i = 0; i < pos.count; i++) {
              uvs[2 * i] = (pos.getX(i) - bb.min.x) / dx;
              uvs[2 * i + 1] = (pos.getY(i) - bb.min.y) / dy;
            }
          }
          geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        }
        geo.userData.shared = true;
        out.push({ geo, mat: streetPart(geo,M[slot] ?? M.greyPaint,slot,name), slot });
      });
      return out;
    }).catch((e) => { console.warn('Seoul traffic model',name,e);return [] as ModelPart[] });
    modelCache.set(name, p);
  }
  return p;
}

// ── 공유 프로시저럴 기하/재질 (볼라드 · 신호제어함 · 과속방지턱 · 우수받이 배수구 · 주철 맨홀)
let extras: {
  bollardGeo: THREE.BufferGeometry;
  bollardMats: THREE.Material[];
  cabinetGeo: THREE.BufferGeometry;
  cabinetMats: THREE.Material[];
  bumpMat: THREE.Material;
  drainMat: THREE.Material;
  manholeMat: THREE.Material;
} | null = null;

function getExtras() {
  if (extras) return extras;
  // 한국 표준 보행자 보호 볼라드 (탄성/스테인리스 Ø16 cm, 높이 82 cm, 상단 반사띠 2줄)
  const bBody = new THREE.CylinderGeometry(0.075, 0.085, 0.74, 12); bBody.translate(0, 0.37, 0);
  const bCap = new THREE.SphereGeometry(0.075, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); bCap.translate(0, 0.74, 0);
  const bBase = new THREE.CylinderGeometry(0.115, 0.12, 0.04, 12); bBase.translate(0, 0.02, 0);
  const bBand1 = new THREE.CylinderGeometry(0.079, 0.080, 0.055, 12); bBand1.translate(0, 0.64, 0);
  const bBand2 = new THREE.CylinderGeometry(0.081, 0.082, 0.045, 12); bBand2.translate(0, 0.54, 0);
  const bollardGeo = mergeGeometries([
    mergeGeometries([bBody.toNonIndexed(), bCap.toNonIndexed(), bBase.toNonIndexed()])!,
    mergeGeometries([bBand1.toNonIndexed(), bBand2.toNonIndexed()])!,
  ], true)!;
  bollardGeo.userData.shared = true;
  const bSteel = new THREE.MeshStandardMaterial({ color: '#474c52', metalness: 0.55, roughness: 0.38 });
  const bRefl = new THREE.MeshStandardMaterial({ color: '#f0df78', emissive: '#6e6022', emissiveIntensity: 0.25, roughness: 0.28, metalness: 0.1 });
  bSteel.userData.shared = true; bRefl.userData.shared = true;

  // 교통신호제어함 (회색 분체도장 강판 함체 + 콘크리트 기초대 + 상단 경사 지붕 + 환기구)
  const cBase = new THREE.BoxGeometry(0.60, 0.14, 0.44); cBase.translate(0, 0.07, 0);
  const cBox = new THREE.BoxGeometry(0.54, 1.06, 0.38); cBox.translate(0, 0.67, 0);
  const cRoof = new THREE.BoxGeometry(0.58, 0.05, 0.42); cRoof.translate(0, 1.22, 0);
  const cDoor = new THREE.BoxGeometry(0.46, 0.88, 0.02); cDoor.translate(0, 0.68, 0.195);
  const cabinetGeo = mergeGeometries([
    cBase.toNonIndexed(),
    mergeGeometries([cBox.toNonIndexed(), cRoof.toNonIndexed()])!,
    cDoor.toNonIndexed(),
  ], true)!;
  cabinetGeo.userData.shared = true;
  const cPlinth = new THREE.MeshStandardMaterial({ color: '#8f8d88', roughness: 0.9 });
  const cBodyMat = realSurface('#aeb2b5', 'metal') as THREE.MeshStandardMaterial; cBodyMat.roughness = 0.52;
  const cDoorMat = realSurface('#9ba0a4', 'metal') as THREE.MeshStandardMaterial; cDoorMat.roughness = 0.48;
  cPlinth.userData.shared = true; cBodyMat.userData.shared = true; cDoorMat.userData.shared = true;

  // 한국 표준 과속방지턱 노랑-흰색 사선 반사 도색 텍스처
  const bc = document.createElement('canvas'); bc.width = 256; bc.height = 256;
  const bg = bc.getContext('2d')!;
  bg.fillStyle = '#e5b22c'; bg.fillRect(0, 0, 256, 256);
  bg.fillStyle = '#ecece6';
  // Offset by two whole periods. The diagonal meets its continuation at the wrap.
  for (let i = -256; i < 512; i += 64) {
    bg.beginPath();
    bg.moveTo(i, 0); bg.lineTo(i + 32, 0); bg.lineTo(i - 96, 256); bg.lineTo(i - 128, 256);
    bg.closePath(); bg.fill();
  }
  const bTex = new THREE.CanvasTexture(bc);
  bTex.colorSpace = THREE.SRGBColorSpace;
  bTex.wrapS = bTex.wrapT = THREE.RepeatWrapping;
  bTex.anisotropy = 16;
  const bumpMat = applyCut(new THREE.MeshStandardMaterial({
    map: bTex, roughness: 0.78, metalness: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
  bumpMat.userData.shared = true;

  // 우수받이 배수구 격자 (주철 그레이팅)
  const dc = document.createElement('canvas'); dc.width = 128; dc.height = 96;
  const dg = dc.getContext('2d')!;
  dg.fillStyle = '#4e5154'; dg.fillRect(0, 0, 128, 96);
  dg.fillStyle = '#181a1c'; dg.fillRect(8, 8, 112, 80);
  dg.fillStyle = '#5a5d60';
  for (let x = 14; x < 114; x += 12) dg.fillRect(x, 8, 5, 80);
  dg.fillRect(8, 44, 112, 8);
  const detail=infrastructureOn();
  const dTex = new THREE.CanvasTexture(detail?surround(dc):dc); dTex.colorSpace = THREE.SRGBColorSpace; dTex.anisotropy = 4;
  const drainMat = applyCut(new THREE.MeshStandardMaterial({
    transparent:detail,depthWrite:!detail,
    map: dTex, roughness: 0.65, metalness: 0.55, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
  drainMat.userData.shared = true;

  // 주철 원형 맨홀 뚜껑 (서울시 상하수도 문양)
  const mc = document.createElement('canvas'); mc.width = mc.height = 128;
  const mg = mc.getContext('2d')!;
  mg.clearRect(0, 0, 128, 128);
  mg.fillStyle = '#383b3e'; mg.beginPath(); mg.arc(64, 64, 60, 0, Math.PI * 2); mg.fill();
  mg.strokeStyle = '#575b5f'; mg.lineWidth = 6; mg.beginPath(); mg.arc(64, 64, 54, 0, Math.PI * 2); mg.stroke();
  mg.strokeStyle = '#4a4e52'; mg.lineWidth = 3;
  mg.beginPath(); mg.arc(64, 64, 34, 0, Math.PI * 2); mg.stroke();
  mg.beginPath(); mg.arc(64, 64, 14, 0, Math.PI * 2); mg.stroke();
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    mg.beginPath(); mg.moveTo(64 + Math.cos(a) * 16, 64 + Math.sin(a) * 16); mg.lineTo(64 + Math.cos(a) * 51, 64 + Math.sin(a) * 51); mg.stroke();
  }
  const mTex = new THREE.CanvasTexture(detail?surround(mc):mc); mTex.colorSpace = THREE.SRGBColorSpace; mTex.anisotropy = 4;
  const manholeMat = applyCut(new THREE.MeshStandardMaterial({
    transparent:detail,depthWrite:!detail,
    map: mTex, alphaTest: detail?.008:.5, roughness: 0.62, metalness: 0.55, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
  manholeMat.userData.shared = true;

  trafficPart(bollardGeo,bSteel,'steel');
  trafficPart(bollardGeo,bRefl,'reflector');
  trafficPart(cabinetGeo,cPlinth,'concrete');
  trafficPart(cabinetGeo,cBodyMat,'greyPaint');
  trafficPart(cabinetGeo,cDoorMat,'steelDoor');
  extras = {
    bollardGeo,
    bollardMats: [bSteel, bRefl],
    cabinetGeo,
    cabinetMats: [cPlinth, cBodyMat, cDoorMat],
    bumpMat,
    drainMat,
    manholeMat,
  };
  return extras;
}

// ── 거리 LOD 관리
const liveFacLod = new Set<THREE.Object3D>();
const FAR_DIST: Record<string, number> = { big: 520, mid: 340, small: 190 };
const MODEL_SIZE: Record<string, keyof typeof FAR_DIST> = {
  pole267:'big', flange267:'big', armUnit:'big', armClamp:'big', auxHanger:'big',
  shoe:'big',saddle:'big',foot76:'mid',plate:'mid',
  head_h3: 'big', head_h4: 'big', head_h2: 'big', head_v3: 'big', head_v4: 'big', head_v2: 'big', head_var: 'big',
  head_ped: 'mid', pole76: 'mid', acoustic: 'small',
  plate_circle: 'mid', plate_tri: 'mid', plate_invtri: 'mid', plate_pent: 'mid', plate_square: 'mid', plate_rect_v: 'mid',
  plate_oct: 'mid', plate_aux: 'mid', plate_aux_med: 'mid', plate_aux_sq: 'mid',
  brtShelter: 'big', busShelter: 'big', smartPole: 'big', lamp: 'big',
  busPole: 'mid', taxiShelter: 'mid', taxiPole: 'mid', shadeOpen: 'mid', cctv: 'mid', secLamp: 'mid',
  elevator: 'mid', lift: 'mid', toilet: 'mid', guardrail: 'mid', medianFence: 'mid', cushion: 'mid',
  bikeKiosk: 'small', bikeDock: 'small', hydrant: 'small', hydrantLid: 'small', safePlate: 'small',
};

export function hdFacilitiesLod(cam: THREE.Vector3) {
  for (const o of liveFacLod) {
    if (!o.parent?.parent) { liveFacLod.delete(o); continue; }
    const c = o.userData.facC as THREE.Vector3 | undefined;
    const far = (o.userData.facFar as number | undefined) ?? 340;
    if (c) o.visible = Math.hypot(cam.x - c.x, cam.z - c.z) - 142 < far;
  }
}

// ── 기하 도우미
function inRings(rs: Float32Array[], x: number, z: number): boolean {
  let c = false;
  for (const r of rs) {
    const n = r.length / 2;
    for (let a = 0, b = n - 1; a < n; b = a++) {
      const xa = r[2 * a], za = r[2 * a + 1], xb = r[2 * b], zb = r[2 * b + 1];
      if ((za > z) !== (zb > z) && x < ((xb - xa) * (z - za)) / (zb - za + 1e-12) + xa) c = !c;
    }
  }
  return c;
}

interface BBoxRings { x0: number; z0: number; x1: number; z1: number; rings: Float32Array[] }
function makePolyIndex(tiles: FacTileSource[], cls: number, x0: number, z0: number, x1: number, z1: number): BBoxRings[] {
  const out: BBoxRings[] = [];
  for (const t of tiles) {
    for (const pg of t.polys) {
      if (pg.cls !== cls) continue;
      const r = pg.rings[0];
      let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity;
      for (let k = 0; k < r.length; k += 2) {
        const x = r[k], z = r[k + 1];
        if (x < ax) ax = x; if (x > bx) bx = x; if (z < az) az = z; if (z > bz) bz = z;
      }
      if (bx < x0 || ax > x1 || bz < z0 || az > z1) continue;
      out.push({ x0: ax, z0: az, x1: bx, z1: bz, rings: pg.rings });
    }
  }
  return out;
}
function hitPolys(list: BBoxRings[], x: number, z: number): boolean {
  for (const p of list) if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1 && inRings(p.rings, x, z)) return true;
  return false;
}

// ── HD 횡단보도 스트라이프 군집화 → (중심, 도로축 u, 횡단축 v, 폭 L, 시작/끝 sMin/sMax)
interface CrosswalkCluster {
  cx: number; cz: number;
  ux: number; uz: number;   // 줄 길이 방향 (차로 진행축)
  vx: number; vz: number;   // 보행자 횡단 방향 (줄에 수직)
  len: number;              // 횡단보도 폭 (줄 길이, m)
  sMin: number; sMax: number; // 횡단 방향 끝점 오프셋 (cx,cz 기준)
  count: number;
}
function clusterCrosswalks(tiles: FacTileSource[], x0: number, z0: number, size: number): CrosswalkCluster[] {
  const stripes: { x: number; z: number; a: number; L: number; W: number }[] = [];
  const pad = 25;
  const corrected=naruteoCell(x0-pad,z0-pad,size+2*pad)&&infrastructureOn();
  for (const t of tiles) {
    for (const s of t.stripes) {
      if(corrected&&formerNaruteoZebra(s.x,s.z))continue;
      // 정차금지지대 빗금(W <= 0.32) 제외, 실제 횡단보도 흰 줄(W ~ 0.45~0.55, L >= 2.2)만 군집화
      if (s.W < 0.34 || s.L < 2.2) continue;
      if (s.x < x0 - pad || s.x > x0 + size + pad || s.z < z0 - pad || s.z > z0 + size + pad) continue;
      stripes.push(s);
    }
  }
  const n = stripes.length;
  if (!n) return [];
  const parent = new Int32Array(n).map((_, i) => i);
  const find = (a: number): number => (parent[a] === a ? a : (parent[a] = find(parent[a])));
  const unite = (a: number, b: number) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };

  for (let i = 0; i < n; i++) {
    const a = stripes[i];
    const ca = Math.cos(a.a), sa = Math.sin(a.a);
    for (let j = i + 1; j < n; j++) {
      const b = stripes[j];
      const dx = b.x - a.x, dz = b.z - a.z;
      if (dx * dx + dz * dz > 16) continue;   // 4 m 이내 이웃 줄만
      const dot = Math.abs(ca * Math.cos(b.a) + sa * Math.sin(b.a));
      if (dot < 0.94) continue;               // 각도차 < ~20°
      const along = Math.abs(dx * ca + dz * sa);
      const across = Math.abs(-dx * sa + dz * ca);
      if (along < Math.max(a.L, b.L) * 0.45 && across < 2.4) unite(i, j);
    }
  }

  const groups = new Map<number, typeof stripes>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    let g = groups.get(r);
    if (!g) groups.set(r, (g = []));
    g.push(stripes[i]);
  }

  const out: CrosswalkCluster[] = [];
  for (const g of groups.values()) {
    if (g.length < 3) continue;
    let cx = 0, cz = 0, lenSum = 0;
    const ux = Math.cos(g[0].a), uz = Math.sin(g[0].a);
    const vx = -uz, vz = ux;
    for (const s of g) { cx += s.x; cz += s.z; lenSum += s.L; }
    cx /= g.length; cz /= g.length;
    let sMin = Infinity, sMax = -Infinity;
    for (const s of g) {
      const proj = (s.x - cx) * vx + (s.z - cz) * vz;
      sMin = Math.min(sMin, proj - s.W * 0.5);
      sMax = Math.max(sMax, proj + s.W * 0.5);
    }
    if (sMax - sMin < 3.2) continue;
    out.push({ cx, cz, ux, uz, vx, vz, len: Math.min(lenSum / g.length, 8.5), sMin, sMax, count: g.length });
  }
  return out;
}

// Local supplementary plate between the paired heads at Bonseobu. The type,
// letter spacing and narrow black keyline follow the archived installation
// view 7a53c2e5d7c25b72db. Draw fresh glyphs and keep the survey pixels out.
const sequenceKey='eungamSequence';
export function cornerBollard(){
  const {bollardGeo,bollardMats}=getExtras();
  return new THREE.Mesh(bollardGeo,bollardMats);
}
let pairedHeadPlate:ModelPart[]|undefined;
function eungamSequencePlate(){
  if(pairedHeadPlate)return pairedHeadPlate;
  const w=1.14,h=.445;
  const canvas=document.createElement('canvas');canvas.width=768;canvas.height=300;
  const c=canvas.getContext('2d')!;
  c.fillStyle='#eeeeed';c.fillRect(0,0,768,300);
  c.strokeStyle='#242625';c.lineWidth=6;c.strokeRect(12,12,744,276);
  c.fillStyle='#222523';c.textAlign='center';c.textBaseline='middle';
  c.font='bold 176px "Malgun Gothic",sans-serif';
  for(const [i,char] of [...'직진후좌회전'].entries())c.fillText(char,89+i*118,151,102);
  const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=8;
  const face=new THREE.MeshStandardMaterial({map:tex,roughness:.46});
  face.userData.shared=true;
  const back=getMats().signBack;
  pairedHeadPlate=[
    {geo:new THREE.PlaneGeometry(w,h).translate(0,0,.012),mat:face,slot:'signFace'},
    {geo:new THREE.BoxGeometry(w,h,.02),mat:back,slot:'signBack'},
  ];
  for(const p of pairedHeadPlate){p.geo.userData.shared=true;trafficPart(p.geo,p.mat,p.slot)}
  return pairedHeadPlate;
}

// ── C1 신호등 유형 → 표준 GLB 이름
const C1_HEAD: Record<string, string> = {
  '1': 'head_h3', '2': 'head_h4', '3': 'head_h4', '4': 'head_h4', '5': 'head_h2',
  '6': 'head_v3', '7': 'head_v4', '8': 'head_v2', '9': 'head_h3', '10': 'head_var',
  '11': 'head_ped', '12': 'head_h2', '13': 'head_h2', '14': 'head_h3', '15': 'head_h3', '99': 'head_h3',
};

/**
 * 한 200 m 칸의 정밀 시설물(fac/*.json C6·C1·B1·C4) + HD 횡단보도(점자블록·볼라드) + 우수받이/맨홀 메시 묶음 생성
 */
export async function hdFacilitiesCell(opts: FacCellOpts): Promise<THREE.Group | null> {
  const { x0, z0, size, tileSize: T, facSet, tiles, H, deckY, core } = opts;
  const pad = 20;
  const facPs: Promise<FacTile | null>[] = [];
  const openPs: Promise<OpenFacRows | null>[] = [];
  for (let i = Math.floor((x0 - pad) / T); i <= Math.floor((x0 + size + pad) / T); i++) {
    for (let j = Math.floor((z0 - pad) / T); j <= Math.floor((z0 + size + pad) / T); j++) {
      facPs.push(facTileAt(facSet, i, j));
      openPs.push(openFacTileAt(i, j));
    }
  }
  const [facTiles, openTiles, survey, obstacles] = await Promise.all([
    Promise.all(facPs), Promise.all(openPs), trafficArea(opts.trafficBase,x0,z0),
    openFacBlockersIn(x0-pad,z0-pad,x0+size+pad,z0+size+pad)
  ]);
  const stats:Record<string,number>={registered:Number(!!survey)};
  const inCell = (x: number, z: number) => x >= x0 && x < x0 + size && z >= z0 && z < z0 + size;
  const skipCore = (x: number, z: number) => !!core && core(x, z);

  // 바닥 폴리곤 색인 (보도 · 지상차도 · 교량)
  const walks = makePolyIndex(tiles, 2, x0 - pad, z0 - pad, x0 + size + pad, z0 + size + pad);
  const carrs = makePolyIndex(tiles, 0, x0 - pad, z0 - pad, x0 + size + pad, z0 + size + pad);
  const inWalk = (x: number, z: number) => hitPolys(walks, x, z);
  const inCarr = (x: number, z: number) => hitPolys(carrs, x, z);

  // HD 횡단보도 군집
  const xwalks = clusterCrosswalks(tiles, x0, z0, size);

  // 가장 가까운 HD 차선 접선 방향 (hdg 누락 보완용)
  const nearLaneDir = (x: number, z: number, maxR = 25): [number, number] | null => {
    let bestD2 = maxR * maxR, bx = 0, bz = 0, found = false;
    for (const t of tiles) {
      for (const r of t.runs) {
        const n = r.x.length;
        for (let k = 0; k + 1 < n; k++) {
          const ax = r.x[k], az = r.z[k], cx = r.x[k + 1], cz = r.z[k + 1];
          const vx = cx - ax, vz = cz - az, L2 = vx * vx + vz * vz;
          if (L2 < 1e-4) continue;
          const u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
          const dx = x - (ax + vx * u), dz = z - (az + vz * u);
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            const L = Math.sqrt(L2);
            bx = vx / L; bz = vz / L; found = true;
          }
        }
      }
    }
    return found ? [bx, bz] : null;
  };

  // 지주·시설물 바닥 높이 결정 (지하터널 항목은 null 반환하여 제외)
  const baseSurfY = (x: number, z: number, itemY: number | null, onRoad = false): number | null => {
    const h = H(x, z);
    if (itemY !== null && Number.isFinite(itemY)) {
      if (itemY - h < -3.0) return null;   // 지하차도·지하주차장 내부 시설 제외
      if (deckY && itemY - h > 1.8) {
        const dy = deckY(x, z);
        if (dy !== null && Math.abs(itemY - dy) < 8.5) return dy;
      }
    }
    if (onRoad) return h + ROAD;
    if (inWalk(x, z)) return h + WALK;
    if (inCarr(x, z)) return h + ROAD;
    return h + WALK;   // 연석 바로 바깥 보도 가장자리 지주
  };

  // 인스턴스 수집기
  const put = new Map<string, THREE.Matrix4[]>();
  const add = (key: string, m: THREE.Matrix4) => {
    let list = put.get(key);
    if (!list) put.set(key, (list = []));
    list.push(m);
    if(key==='pole76'||key==='pole267'){
      const flag=key==='pole76'?'foot76':'shoe';
      let feet=put.get(flag);if(!feet)put.set(flag,feet=[]);
      feet.push(new THREE.Matrix4().makeTranslation(m.elements[12],m.elements[13],m.elements[14]));
    }
  };
  const Q = new THREE.Quaternion(), P = new THREE.Vector3(), Sc = new THREE.Vector3();
  const matTRS = (x: number, y: number, z: number, yawRad: number, sx = 1, sy = 1, sz = 1) => {
    Q.setFromAxisAngle(UP, yawRad);
    return new THREE.Matrix4().compose(P.set(x, y, z), Q, Sc.set(sx, sy, sz));
  };
  // A connected bracket joins the exact 3D centres, even on a skewed or shared arm.
  const join=(ax:number,ay:number,az:number,bx:number,by:number,bz:number,wide=1)=>{
    const delta=new THREE.Vector3(bx-ax,by-ay,bz-az),L=delta.length();
    if(L<.002)return;
    Q.setFromUnitVectors(UP,delta.normalize());
    add('saddle',new THREE.Matrix4().compose(P.set(ax,ay,az),Q,Sc.set(wide,L,1)));
  };
  const signAt=(code:string,x:number,y:number,z:number,yaw:number,scale=1)=>{
    add('plate|'+code,matTRS(x,y,z,yaw,scale,scale,1));
    stats.faces=(stats.faces||0)+1;
  };
  // hdg (진행방향 북=0 시계방향 도) → 오는 차를 마주보는 Three.js +Z 회전각(rad)
  const yawFromHdg = (hdg: number) => (-hdg * Math.PI) / 180;

  const cabinets: THREE.Matrix4[] = [];
  const bumpGeos: THREE.BufferGeometry[] = [];

  // ── 1. fac/*.json (C6 지주 · C1 신호등 · B1 표지판 · C4 과속방지턱) 조립
  const allItems: FacItem[] = [];
  const seenId = new Set<string>();
  for (const ft of facTiles) {
    if (!ft) continue;
    for (const it of ft.items) {
      if (it.x < x0 - pad || it.x > x0 + size + pad || it.z < z0 - pad || it.z > z0 + size + pad) continue;
      if (it.id && seenId.has(it.id)) continue;
      if (it.id) seenId.add(it.id);
      allItems.push(it);
    }
  }

  const c6ById = new Map<string, FacItem>();
  const c1ByPost = new Map<string, FacItem[]>();
  const b1ByPost = new Map<string, FacItem[]>();
  const looseC1: FacItem[] = [];
  const looseB1: FacItem[] = [];
  const c4List: FacItem[] = [];

  for (const it of allItems) {
    if (it.t === 'C6') c6ById.set(it.id, it);
    else if (it.t === 'C4') c4List.push(it);
  }
  for (const it of allItems) {
    if (it.t === 'C1') {
      if (it.post && c6ById.has(it.post)) {
        let l = c1ByPost.get(it.post); if (!l) c1ByPost.set(it.post, (l = [])); l.push(it);
      } else looseC1.push(it);
    } else if (it.t === 'B1' && survey?.sign(it)) {
      if (it.post && c6ById.has(it.post)) {
        let l = b1ByPost.get(it.post); if (!l) b1ByPost.set(it.post, (l = [])); l.push(it);
      } else looseB1.push(it);
    }
  }

  // 보행자 신호등(C1 type 11) 방향 계산: 가장 가까운 HD 횡단보도 중심을 향하게
  const pedYawOf = (hx: number, hz: number, fallbackHdg: number | null): number => {
    let bestD = 24, bx = 0, bz = 0, hit = false;
    for (const xw of xwalks) {
      const d = Math.hypot(xw.cx - hx, xw.cz - hz);
      if (d < bestD && d > 1.2) { bestD = d; bx = xw.cx - hx; bz = xw.cz - hz; hit = true; }
    }
    if (hit) return Math.atan2(bx, bz);
    const ld = nearLaneDir(hx, hz, 20);
    if (ld) return Math.atan2(-ld[1], ld[0]);
    return fallbackHdg != null ? yawFromHdg(fallbackHdg) : 0;
  };

  // 차량 신호·표지판 방향 계산 (hdg 우선 → 같은 지주 형제 → 차선 접선)
  const facingYawOf = (it: FacItem, siblingHdg: number | null, px?: number, pz?: number): number => {
    if (it.hdg != null && Number.isFinite(it.hdg)) return yawFromHdg(it.hdg);
    if (siblingHdg != null && Number.isFinite(siblingHdg)) return yawFromHdg(siblingHdg);
    const ld = nearLaneDir(it.x, it.z, 22);
    if (ld) return Math.atan2(-ld[0], -ld[1]);
    if (px !== undefined && pz !== undefined) {
      const dx = it.x - px, dz = it.z - pz;
      if (dx * dx + dz * dz > 1.0) return Math.atan2(-dz, dx);
    }
    return 0;
  };

  // 도로 차선·횡단보도 안으로 오차가 들어간 가로변 시설·지주를 인접 보도(cls 2) 또는 차도 밖 길어깨로 정밀 스냅
  const snapToWalk = (x: number, z: number, yawRad: number, allowShoulder = false, maxR = 7.5): [number, number] | null => {
    if (!inCarr(x, z)) return [x, z];
    const bx = -Math.sin(yawRad), bz = -Math.cos(yawRad);
    // 1단계: 실제 보도(cls 2) 우선 탐색 (뒤쪽 -front → 양옆·앞쪽)
    for (let d = 0.6; d <= maxR; d += 0.55) {
      const nx = x + bx * d, nz = z + bz * d;
      if (inWalk(nx, nz) && !inCarr(nx, nz)) return [nx, nz];
    }
    for (let d = 0.6; d <= Math.min(maxR, 6.0); d += 0.6) {
      for (const [ox, oz] of [[bz, -bx], [-bz, bx], [-bx, -bz]]) {
        const nx = x + ox * d, nz = z + oz * d;
        if (inWalk(nx, nz) && !inCarr(nx, nz)) return [nx, nz];
      }
    }
    if (!allowShoulder) return null;
    // 2단계: 보도 폴리곤이 미구축된 이면도로·광장 변은 차도 바깥 가장자리(!inCarr + 0.45 m 여유)로 안전 스냅 (CCTV 44% 소실 방지)
    for (let d = 0.6; d <= maxR; d += 0.55) {
      const nx = x + bx * d, nz = z + bz * d;
      if (!inCarr(nx, nz) && !inCarr(nx + bx * 0.45, nz + bz * 0.45)) return [nx, nz];
    }
    for (let d = 0.6; d <= Math.min(maxR, 6.0); d += 0.6) {
      for (const [ox, oz] of [[bz, -bx], [-bz, bx], [-bx, -bz]]) {
        const nx = x + ox * d, nz = z + oz * d;
        if (!inCarr(nx, nz) && !inCarr(nx + ox * 0.45, nz + oz * 0.45)) return [nx, nz];
      }
    }
    return null;
  };

  // 점이 HD 횡단보도 줄 영역 안에 드는지 검사 (C3 중앙울타리 횡단보도 관통 차단 & 중앙 신호지주 회피)
  const inXwalk = (x: number, z: number, padU = 1.0, padV = 0.7): boolean => {
    for (const xw of xwalks) {
      const dx = x - xw.cx, dz = z - xw.cz;
      if (dx * dx + dz * dz > 625) continue;
      const u = Math.abs(dx * xw.ux + dz * xw.uz);
      const s = dx * xw.vx + dz * xw.vz;
      if (u <= xw.len * 0.5 + padU && s >= xw.sMin - padV && s <= xw.sMax + padV) return true;
    }
    return false;
  };

  // 대각선(~45°) 교차로 신호 축 충돌 방지: 반경 45 m 교차로 군집별 주 도로각(mod 90°) 기준 직교 프레임 정렬
  const sigPoleCoords: { pid: string; x: number; z: number; yawSumC: number; yawSumS: number }[] = [];
  for (const [pid, pole] of c6ById) {
    const hs = c1ByPost.get(pid);
    if (!hs || !hs.length) continue;
    let sc = 0, ss = 0;
    for (const h of hs) {
      if (h.type === '11') continue;
      const yw = facingYawOf(h, null, pole.x, pole.z);
      sc += Math.cos(4 * yw);
      ss += Math.sin(4 * yw);
    }
    sigPoleCoords.push({ pid, x: pole.x, z: pole.z, yawSumC: sc, yawSumS: ss });
  }
  const np = sigPoleCoords.length;
  const par = new Int32Array(np).map((_, i) => i);
  const fnd = (a: number): number => (par[a] === a ? a : (par[a] = fnd(par[a])));
  for (let i = 0; i < np; i++) {
    for (let j = i + 1; j < np; j++) {
      if (Math.hypot(sigPoleCoords[i].x - sigPoleCoords[j].x, sigPoleCoords[i].z - sigPoleCoords[j].z) < 48.0) {
        const ra = fnd(i), rb = fnd(j);
        if (ra !== rb) par[ra] = rb;
      }
    }
  }
  const grpCS = new Map<number, [number, number]>();
  for (let i = 0; i < np; i++) {
    const r = fnd(i);
    const cur = grpCS.get(r) ?? [0, 0];
    cur[0] += sigPoleCoords[i].yawSumC;
    cur[1] += sigPoleCoords[i].yawSumS;
    grpCS.set(r, cur);
  }
  const poleFrameYaw = new Map<string, number>();
  const framePts: { x: number; z: number; th: number }[] = [];
  for (let i = 0; i < np; i++) {
    const [sc, ss] = grpCS.get(fnd(i))!;
    const th = sc * sc + ss * ss > 1e-6 ? Math.atan2(ss, sc) * 0.25 : 0;
    poleFrameYaw.set(sigPoleCoords[i].pid, th);
    framePts.push({ x: sigPoleCoords[i].x, z: sigPoleCoords[i].z, th });
  }
  const sigAxisAt = (yw: number, frameTh: number): SigAxis => {
    const rel = yw - frameTh;
    return Math.abs(Math.cos(rel)) >= Math.abs(Math.sin(rel)) ? 'A' : 'B';
  };
  const nearFrameYaw = (x: number, z: number): number => {
    let bestD = 50, th = 0;
    for (const fp of framePts) {
      const d = Math.hypot(fp.x - x, fp.z - z);
      if (d < bestD) { bestD = d; th = fp.th; }
    }
    return th;
  };

  // 지주(C6) 단위 조립 (지주가 현재 칸 안에 있을 때 그 지주의 팔·신호등·표지판 전체 소유)
  for (const [pid, pole] of c6ById) {
    if (!inCell(pole.x, pole.z) || skipCore(pole.x, pole.z)) continue;
    const hs = c1ByPost.get(pid) ?? [];
    const ss = b1ByPost.get(pid) ?? [];
    const isSignalPole = pole.type === '1' || hs.length > 0;
    if (!isSignalPole && ss.length === 0) continue;   // 표지판 없는 빈 지주는 건너뜀

    let px = pole.x, pz = pole.z;
    const siblingHdg = hs.find((h) => h.type !== '11' && h.hdg != null)?.hdg ?? ss.find((s) => s.hdg != null)?.hdg ?? null;
    if (inCarr(px, pz)) {
      const yw0 = hs[0] ? facingYawOf(hs[0], siblingHdg) : ss[0] ? facingYawOf(ss[0], siblingHdg) : 0;
      if (!isSignalPole) {
        // 단독 표지판 지주(C6 type 2): 인접 보도로 스냅(교차로 한가운데면 건너뜀)
        const sn = snapToWalk(px, pz, yw0, false, 5.5);
        if (!sn) continue;
        [px, pz] = sn;
      } else {
        // 대형 신호기 지주(C6 type 1, 2,690건): 반경 5.5 m 이내 실제 보도로 스냅(차량 신호등은 원래 차로 위 유지·가로팔 자동 연장)
        const sn = snapToWalk(px, pz, yw0, false, 5.5);
        if (sn) {
          [px, pz] = sn;
        } else if (inXwalk(px, pz, 0.8, 0.6)) {
          // 횡단보도 흰 줄 한가운데 서 있는 경우 차로 진행방향으로 2.4 m 후퇴시켜 횡단보도 침범 차단
          const ux = Math.sin(yw0), uz = Math.cos(yw0);
          if (!inXwalk(px - ux * 2.4, pz - uz * 2.4, 0.4, 0.4)) { px -= ux * 2.4; pz -= uz * 2.4; }
          else if (!inXwalk(px + ux * 2.4, pz + uz * 2.4, 0.4, 0.4)) { px += ux * 2.4; pz += uz * 2.4; }
        }
      }
    }

    const py = baseSurfY(px, pz, pole.y, false);
    if (py === null) continue;   // 지하터널 지주 제외

    const poleRefY = pole.y ?? (py - WALK);
    const frameTh = poleFrameYaw.get(pid) ?? nearFrameYaw(px, pz);

    let top = isSignalPole ? 3.2 : 2.6;
    const arms: { yaw: number; len: number; h: number }[] = [];
    let hasPed = false;
    let pedYaw = 0;
    let vehHeadCount = 0;
    const poleVehAxes: { yw: number; ax: SigAxis }[] = [];
    const vehHeadPos: { x:number;z:number;hy:number;yw:number;modelName:string;ax:SigAxis }[] = [];
    const audio=survey?.sound(pole.x,pole.z,pid);

    for (const h of hs) {
      if (h.y !== null && h.y - H(h.x, h.z) < -3.0) continue;
      const dxy = Math.hypot(h.x - px, h.z - pz);
      if (dxy > 17.5) continue;   // 원천 오연결 방어 (보도 스냅 연장 여유 포함)
      const rawDy = h.y !== null ? h.y - poleRefY : (h.type === '11' ? 2.65 : 5.5);

      if (h.type === '11') {
        const hy = Math.min(Math.max(rawDy, 2.35), 3.45);
        const yw = pedYawOf(h.x, h.z, h.hdg);
        const ax: SigAxis = sigAxisAt(yw, frameTh);
        if (dxy <= 1.2) {
          add(`head_ped@${ax}`, matTRS(px + Math.sin(yw) * 0.322, py + hy + 0.36, pz + Math.cos(yw) * 0.322, yw));
          top = Math.max(top, hy + 0.78);
          hasPed = true;
          pedYaw = yw;
        } else {
          // 지주와 1.2 m 이상 떨어진 보행신호등은 전용 Ø76.3 보조 지주를 함께 세워 공중 부유 방지
          const sn = snapToWalk(h.x, h.z, yw, true, 6.0);
          if (sn && !skipCore(sn[0],sn[1])) {
            const [hx_, hz_] = sn;
            const hpy = H(hx_, hz_) + WALK;
            add('pole76', matTRS(hx_, hpy, hz_, 0, 1, hy + 0.55, 1));
            add(`head_ped@${ax}`, matTRS(hx_ + Math.sin(yw) * .228, hpy + hy + .36, hz_ + Math.cos(yw) * .228, yw));
          }
        }
      } else {
        vehHeadCount++;
        const hy = Math.min(Math.max(rawDy, 4.75), 7.2);
        const yw = facingYawOf(h, siblingHdg, px, pz);
        // 같은 지주 위 30° 이내 동일/반대 진행방향 차량신호등은 무조건 동일 축으로 강제 일치 (적·녹 동시점등 0건 보장)
        let ax: SigAxis = sigAxisAt(yw, frameTh);
        for (const prev of poleVehAxes) {
          const c = Math.abs(Math.cos(yw - prev.yw));
          if (c > 0.866) { ax = prev.ax; break; }   // cos(30°) = 0.866
        }
        poleVehAxes.push({ yw, ax });
        const modelName = C1_HEAD[h.type] ?? 'head_h3';
        vehHeadPos.push({ x:h.x,z:h.z,hy,yw,modelName,ax });
        if (dxy > 0.7) {
          arms.push({ yaw: Math.atan2(h.x - px, h.z - pz), len: dxy, h: hy });
          top = Math.max(top, hy + 0.35);
        } else {
          top = Math.max(top, hy + 0.55);
        }
      }
    }

    // Attach the acoustic button only if matched to a visible A073 installation.
    if (hasPed && audio) {
      add('acoustic', matTRS(px + Math.sin(pedYaw) * 0.16, py + 1.38, pz + Math.cos(pedYaw) * 0.16, pedYaw));
    }

    const poleSigns: { it:FacItem;hy:number;code:string;yaw:number;onArm:boolean;dxy:number;isAux:boolean }[]=[];
    for (const s of ss) {
      if (s.y !== null && s.y - H(s.x, s.z) < -3.0) continue;
      const dxy = Math.hypot(s.x - px, s.z - pz);
      if (dxy > 14.0) continue;
      const rawDy = s.y !== null ? s.y - poleRefY : (isSignalPole ? 4.8 : 2.35);
      // 신호기 지주 위 가로팔(onArm) 또는 대형 문형/편지식 지주(dxy 1..10m, 높이 4.4..7.2m)만 팔로 연결
      const onArm = dxy > 0.85 && dxy < 11.0 && rawDy > 4.2 && rawDy < 8.5;
      let hy = onArm
        ? Math.min(Math.max(rawDy, 4.5), 7.0)
        : Math.min(Math.max(rawDy, 1.9), isSignalPole ? 4.4 : 3.5);
      const code=survey!.sign(s)!;
      const isAux=code.startsWith('4');
      // 가로팔 위 차량신호등과 겹치면 표지판을 신호등 위로 올려 렌즈·표지 간섭 원천 제거
      if (onArm && !isAux) {
        for (const vh of vehHeadPos) {
          if (Math.hypot(s.x - vh.x, s.z - vh.z) < 1.15 && Math.abs(hy - vh.hy) < 0.62) {
            hy = Math.max(hy, vh.hy + 0.64);
          }
        }
      }
      const yaw = facingYawOf(s, siblingHdg, px, pz);
      poleSigns.push({it:s,hy,code,yaw,onArm,dxy,isAux});
    }
    // Pack only coplanar panels. Opposing plates on the same support keep their survey height.
    const onPost=poleSigns.filter(s=>!s.onArm).sort((a,b)=>a.hy-b.hy);
    for(let i=0;i<onPost.length;i++){
      const a=onPost[i];
      for(const b of onPost.slice(0,i))if(Math.cos(a.yaw-b.yaw)>-.35)
        a.hy=Math.max(a.hy,b.hy+(signHeight(a.code)+signHeight(b.code))*.5+.046);
    }
    for(const s of poleSigns)if(s.onArm)
      arms.push({yaw:Math.atan2(s.it.x-px,s.it.z-pz),len:s.dxy,h:s.hy+(s.isAux?.41:0)});
    const mergedArms:typeof arms=[];
    // One actual arm with a saddle for each head. Never discard a remote skew arm.
    for(const a of arms.sort((a,b)=>b.len-a.len)){
      if(mergedArms.some(t=>Math.cos(t.yaw-a.yaw)>.96 && Math.abs(Math.sin(t.yaw-a.yaw)*a.len)<.36 && Math.abs(t.h-a.h)<1.05))continue;
      mergedArms.push(a);
    }
    const station=(x:number,z:number,h:number)=>{
      let X=px,Z=pz,Y=py+h,best=Infinity;
      if(Math.hypot(x-px,z-pz)>.70)for(const a of mergedArms){
        const dx=Math.sin(a.yaw),dz=Math.cos(a.yaw),l=THREE.MathUtils.clamp((x-px)*dx+(z-pz)*dz,0,a.len);
        const ax=px+dx*l,az=pz+dz*l,d=Math.hypot(x-ax,z-az,(h-a.h)*.38);
        if(d<best){best=d;X=ax;Z=az;Y=py+a.h+.39}
      }
      return [X,Y,Z] as const;
    }
    for(const {x,z,hy,yw,ax,modelName} of vehHeadPos){
      const [cx,cy,cz]=station(x,z,hy),nx=Math.sin(yw),nz=Math.cos(yw);
      const offset=Math.hypot(cx-px,cz-pz)<.5?.35:.31;
      add(`${modelName}@${ax}`,matTRS(cx+nx*offset,py+hy,cz+nz*offset,yw));
      join(cx,cy,cz,cx,py+hy,cz);
      join(cx,py+hy,cz,cx+nx*(offset-.15),py+hy,cz+nz*(offset-.15),1.32);
    }
    if(pid==='C623AD060123' && vehHeadPos.length===2 && !poleSigns.some(s=>s.onArm)){
      const [a,b]=vehHeadPos;
      if(a.modelName==='head_h4'&&b.modelName==='head_h4'&&Math.hypot(a.x-b.x,a.z-b.z)>3
        &&Math.cos(a.yw-b.yw)>.998&&Math.abs(a.hy-b.hy)<.15){
        const hy=(a.hy+b.hy)*.5;
        const [x,y,z]=station((a.x+b.x)*.5,(a.z+b.z)*.5,hy);
        const bx=x+.21*Math.sin(a.yw),bz=z+.21*Math.cos(a.yw);
        join(x,y,z,x,py+hy,z);
        join(x,py+hy,z,bx,py+hy,bz,2.15);
        add(sequenceKey,matTRS(bx,py+hy,bz,a.yw));
        stats.eungamSequence=1;
      }
    }
    const big=isSignalPole||mergedArms.length>0;
    const mounted:{x:number;z:number;h:number;half:number;yaw:number}[]=[];
    for(const ps of poleSigns.sort((a,b)=>Number(a.isAux)-Number(b.isAux)||b.hy-a.hy)){
      const sc=ps.onArm?1.3:1,half=.5*signHeight(ps.code)*sc;
      const [cx,cy,cz]=ps.onArm?station(ps.it.x,ps.it.z,ps.hy):[px,py+ps.hy,pz];
      const off=ps.onArm?.146:big?.171:.068;
      const nx=Math.sin(ps.yaw),nz=Math.cos(ps.yaw),sx=cx+nx*off,sz=cz+nz*off;
      if(ps.onArm){
        for(const other of mounted){
          if(Math.hypot(other.x-sx,other.z-sz)>.7||Math.cos(other.yaw-ps.yaw)<.36)continue;
          const sep=half+other.half+.04;
          if(Math.abs(ps.hy-other.h)<sep)ps.hy=other.h+(ps.isAux?-sep:sep);
        }
        mounted.push({x:sx,z:sz,h:ps.hy,half,yaw:ps.yaw});
        join(cx,cy,cz,cx,py+ps.hy,cz);
      }
      signAt(ps.code,sx,py+ps.hy,sz,ps.yaw,sc);
      join(cx,py+ps.hy,cz,sx,py+ps.hy,sz,Math.min(2.75,signWidth(ps.code)*4));
      top=Math.max(top,ps.hy+Math.min(.175,half));
    }
    if(big){
      for(const a of mergedArms){
        const armY=py+a.h+.39;
        add('armUnit',matTRS(px,armY,pz,a.yaw,1,1,a.len+.25));
        add('armClamp',matTRS(px,armY,pz,a.yaw));
        top=Math.max(top,a.h+.58);
      }
      const poleH = Math.min(Math.max(top, 3.2), 8.8);
      add('pole267', matTRS(px, py, pz, 0, 1, poleH, 1));
      add('flange267', matTRS(px, py, pz, mergedArms[0]?.yaw ?? 0));

      // 주요 교차로 신호기(차량 신호등 2개 이상 & 보도 위) 옆 신호제어함 1대 자동 배치
      if (vehHeadCount >= 2 && inWalk(px, pz)) {
        const ay = mergedArms[0]?.yaw ?? 0;
        const cx = px - Math.sin(ay) * 0.95, cz = pz - Math.cos(ay) * 0.95;
        if (inWalk(cx, cz) && !inCarr(cx, cz)) {
          cabinets.push(matTRS(cx, H(cx, cz) + WALK, cz, ay));
        }
      }
    } else {
      const poleH=Math.max(top,2.5);
      add('pole76', matTRS(px, py, pz, 0, 1, poleH, 1));
    }
  }

  // 지주 연결 없는 단독 신호등(C1) 및 단독 표지판(B1)
  for (const h of looseC1) {
    if (!inCell(h.x, h.z) || skipCore(h.x, h.z)) continue;
    if (h.type === '11') {
      const yw = pedYawOf(h.x, h.z, h.hdg);
      const sn = snapToWalk(h.x, h.z, yw);
      if (!sn) continue;
      const [hx_, hz_] = sn;
      const py = baseSurfY(hx_, hz_, h.y, false);
      if (py === null) continue;
      const ax: SigAxis = sigAxisAt(yw, nearFrameYaw(hx_, hz_));
      add('pole76', matTRS(hx_, py, hz_, 0, 1, 3.2, 1));
      add(`head_ped@${ax}`, matTRS(hx_ + Math.sin(yw) * .228, py + 2.95, hz_ + Math.cos(yw) * .228, yw));
    } else {
      const yw = facingYawOf(h, null);
      const sn = snapToWalk(h.x, h.z, yw, true, 6.0);
      if (!sn) continue;
      const [hx_, hz_] = sn;
      const py = baseSurfY(hx_, hz_, h.y, false);
      if (py === null) continue;
      const ax: SigAxis = sigAxisAt(yw, nearFrameYaw(hx_, hz_));
      add('pole267', matTRS(hx_, py, hz_, 0, 1, 5.8, 1));
      add(`${C1_HEAD[h.type] ?? 'head_h3'}@${ax}`,matTRS(hx_+Math.sin(yw)*.32,py+5.4,hz_+Math.cos(yw)*.32,yw));
    }
  }
  for (const s of looseB1) {
    if (!inCell(s.x, s.z) || skipCore(s.x, s.z)) continue;
    const yw = facingYawOf(s, null);
    const sn = portalSign(s.x,s.z) ?? snapToWalk(s.x, s.z, yw);
    if (!sn) continue;
    const [sx_, sz_] = sn;
    const py = baseSurfY(sx_, sz_, s.y, false);
    if (py === null) continue;
    const code=survey!.sign(s)!;
    add('pole76',matTRS(sx_,py,sz_,0,1,2.52,1));
    const x=sx_+Math.sin(yw)*.068,z=sz_+Math.cos(yw)*.068;
    signAt(code,x,py+2.35,z,yw);
    join(sx_,py+2.35,sz_,x,py+2.35,z,2);
  }

  // ── 2. C4 과속방지턱 (실측 2D 폴리곤 → 원호형 3D 아치 + 노랑·흰 사선 도색)
  for (const c4 of c4List) {
    if (!inCell(c4.x, c4.z) || skipCore(c4.x, c4.z) || !c4.poly || c4.poly.length < 3) continue;
    const by = baseSurfY(c4.x, c4.z, c4.y, true);
    if (by === null) continue;
    const surface = opts.cushionSurface;
    const shape = cushionMesh(c4.poly,c4.hdg,surface?.step ?? 5,(x,z) => {
      const ground = (surface?.at ?? H)(x,z);
      if (deckY && c4.y != null && c4.y-ground>1.8) {
        const top=deckY(x,z);
        if (top!=null && Math.abs(top-c4.y)<8.5) return top;
      }
      return ground+ROAD;
    });
    if (!shape) continue;
    const {pos,uvs}=shape;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    bumpGeos.push(geo);
  }

  // ── 3. HD 횡단보도 양 끝 점자블록 + 스테인리스 볼라드 자동 배치 (중복 제거 · 곡선 연석 침범 방지)
  const tactilePos: number[] = [], tactileUv: number[] = [];
  const detail=infrastructureOn();
  const barPos:number[]=[],barUv:number[]=[];
  const bollards: THREE.Matrix4[] = [];
  const placedTactile: [number, number][] = [];
  const poleXYs: [number, number][] = [...c6ById.values()].map((p) => [p.x, p.z]);
  const pushRect = (outP: number[], outU: number[], cx: number, cz: number, ax: number, az: number, ha: number, bx: number, bz: number, hb: number, lift: number, uvScale = 0.3) => {
    const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
      const wx = cx + ax * ha * i + bx * hb * j, wz = cz + az * ha * i + bz * hb * j;
      return [wx, H(wx, wz) + lift, wz, (i * 0.5 + 0.5) * (uvScale ? ha * 2 / uvScale : 1), (j * 0.5 + 0.5) * (uvScale ? hb * 2 / uvScale : 1)];
    });
    const cr = (cs[1][0] - cs[0][0]) * (cs[2][2] - cs[0][2]) - (cs[1][2] - cs[0][2]) * (cs[2][0] - cs[0][0]);
    const ord = cr < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const idx of ord) { outP.push(cs[idx][0], cs[idx][1], cs[idx][2]); outU.push(cs[idx][3], cs[idx][4]); }
  };

  for (const xw of xwalks) {
    if (!inCell(xw.cx, xw.cz) && Math.hypot(xw.cx - (x0 + size * 0.5), xw.cz - (z0 + size * 0.5)) > size * 0.72) continue;
    for (const dir of [-1, 1]) {
      const sEdge = dir < 0 ? xw.sMin : xw.sMax;
      const ox = xw.vx * dir, oz = xw.vz * dir;
      // 횡단보도 끝에서 바깥으로 최대 4.5 m 탐색 → 실제 보도(cls 2) 연석 위치 포착
      let curbDist: number | null = null;
      for (let d = 0.2; d <= 4.5; d += 0.25) {
        const px = xw.cx + xw.vx * sEdge + ox * d;
        const pz = xw.cz + xw.vz * sEdge + oz * d;
        if (inWalk(px, pz) && !inCarr(px, pz)) { curbDist = d; break; }
      }
      if (curbDist === null) continue;
      const tx = xw.cx + xw.vx * sEdge + ox * (curbDist + 0.82);
      const tz = xw.cz + xw.vz * sEdge + oz * (curbDist + 0.82);
      if (!inCell(tx, tz) || skipCore(tx, tz)) continue;
      if (!inWalk(tx, tz) || inCarr(tx, tz)) continue;
      // 병렬 횡단보도·자전거횡단도 겹침 중복 방지 (3.8 m 이내 기배치 건너뜀)
      if (placedTactile.some(([px_, pz_]) => Math.hypot(px_ - tx, pz_ - tz) < 3.8)) continue;

      // 곡선 연석 모퉁이에서 점자블록 네 귀퉁이가 모두 보도 안쪽에 들도록 폭 자동 조정
      let hw = Math.min(xw.len * 0.48, 3.4);
      const fitsAllCorners = (wTest: number) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([si, sj]) => {
        const qx = tx + ox * 0.42 * si + xw.ux * wTest * sj;
        const qz = tz + oz * 0.42 * si + xw.uz * wTest * sj;
        return inWalk(qx, qz) && !inCarr(qx, qz);
      });
      while (hw >= 1.1 && !fitsAllCorners(hw)) hw -= 0.35;
      if (hw < 1.1) continue;
      placedTactile.push([tx, tz]);

      // 노란 점자블록 (연석 뒤 0.4~1.25 m, 깊이 0.86 m)
      pushRect(tactilePos, tactileUv, tx, tz, ox, oz, 0.43, xw.ux, xw.uz, hw, WALK + 0.013, 0.3);
      // Extend a strip of directional blocks only while both edges stay on the sidewalk.
      if(detail){
        let run=0;
        for(let k=1;k<=10;k++){
          const d=.43+.3*k;
          if(![-.16,.16].every(u=>{
            const x=tx+d*ox+u*xw.ux,z=tz+d*oz+u*xw.uz;
            return inWalk(x,z)&&!inCarr(x,z)&&!skipCore(x,z)&&
              !poleXYs.some(([a,b])=>Math.hypot(a-x,b-z)<.37);
          }))break;
          run+=.3;
        }
        if(run>=.6)pushRect(barPos,barUv,tx+ox*(.43+run/2),tz+oz*(.43+run/2),
          ox,oz,run/2,xw.ux,xw.uz,.15,WALK+.014,.3);
      }

      // 보행자 보호 볼라드 (연석 뒤 0.42 m, 보도 안쪽·신호지주 0.75 m 회피)
      const nBol = hw >= 2.5 ? 4 : hw >= 1.6 ? 3 : 2;
      for (let k = 0; k < nBol; k++) {
        const al = -hw * 0.82 + (hw * 1.64) * (k / (nBol - 1));
        const bx = xw.cx + xw.vx * sEdge + ox * (curbDist + 0.44) + xw.ux * al;
        const bz = xw.cz + xw.vz * sEdge + oz * (curbDist + 0.44) + xw.uz * al;
        if (!inCell(bx, bz) || skipCore(bx, bz)) continue;
        if (!inWalk(bx, bz) || inCarr(bx, bz) || inCarr(bx - ox * 0.22, bz - oz * 0.22)) continue;
        if (poleXYs.some(([px_, pz_]) => Math.hypot(px_ - bx, pz_ - bz) < 0.75)) continue;
        bollards.push(new THREE.Matrix4().makeTranslation(bx, H(bx, bz) + WALK, bz));
      }
    }
  }

  // ── 4. 차도-보도 연석 우수받이 배수구(storm drain) + 주철 맨홀 뚜껑
  const drainPos: number[] = [], drainUv: number[] = [];
  const mhPos: number[] = [], mhUv: number[] = [];
  const nearXwalk = (x: number, z: number) => xwalks.some((xw) => Math.hypot(xw.cx - x, xw.cz - z) < xw.len + 4.5);
  let accDrain = 0, drainIdx = 0;
  for (const cp of carrs) {
    for (const r of cp.rings) {
      const n = r.length / 2;
      for (let k = 0; k < n; k++) {
        const k2 = (k + 1) % n;
        const ax = r[2 * k], az = r[2 * k + 1], bx = r[2 * k2], bz = r[2 * k2 + 1];
        const segL = Math.hypot(bx - ax, bz - az);
        if (segL < 1.0) continue;
        const ux = (bx - ax) / segL, uz = (bz - az) / segL;
        accDrain += segL;
        if (accDrain < 30.0) continue;
        accDrain = 0;
        const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
        if (!inCell(mx, mz) || skipCore(mx, mz) || nearXwalk(mx, mz)) continue;
        let nx = -uz, nz = ux;
        if (inCarr(mx + nx * 0.4, mz + nz * 0.4)) { nx = -nx; nz = -nz; }
        if (!inWalk(mx + nx * 0.55, mz + nz * 0.55)) continue;   // 보도 접한 연석에만 우수받이 배치
        // 도로 안쪽 0.24 m 지점에 0.52 × 0.34 m 우수받이
        const gx = mx - nx * 0.24, gz = mz - nz * 0.24;
        if (inCarr(gx, gz)) {
          pushRect(drainPos, drainUv, gx, gz, ux, uz, detail?.26*184/128:.26, nx, nz, detail?.17*152/96:.17, ROAD + 0.012, detail?0:1);
          // 우수받이 2개마다 1개꼴로 차로 내 주철 원형 맨홀(Ø0.64 m) 배치
          if ((++drainIdx % 2) === 0) {
            const hx = mx - nx * 1.9, hz = mz - nz * 1.9;
            if (inCell(hx, hz) && !skipCore(hx, hz) && inCarr(hx, hz)) {
              const radius=detail?.32*184/128:.32;
              pushRect(mhPos, mhUv, hx, hz, ux, uz, radius, nx, nz, radius, ROAD + 0.012, 0);
            }
          }
        }
      }
    }
  }

  // ── 4b. 서울시 열린데이터 627타일 길거리 시설물 (BRT/일반 버스승차대·따릉이·소화전·CCTV·그늘막·스마트폴·택시·지하철승강기·중앙방호울타리)
  // 경사로에서 긴 승차대(4~25 m)가 공중 부유하거나 연석에 파묻히지 않도록 지형 기울기 맞춤 행렬
  const matShelterSlope = (x: number, y: number, z: number, yawRad: number, halfL: number): THREE.Matrix4 => {
    const ax = Math.cos(yawRad), az = -Math.sin(yawRad);
    const yA = H(x - ax * halfL, z - az * halfL);
    const yB = H(x + ax * halfL, z + az * halfL);
    const slope = (yB - yA) / Math.max(halfL * 2, 1);
    const roll = Math.max(-0.12, Math.min(0.12, Math.atan(slope)));   // 최대 ±7° 경사 순응
    const sink = Math.min(0.18, Math.abs(slope) * 0.9);
    const qYaw = new THREE.Quaternion().setFromAxisAngle(UP, yawRad);
    const qRoll = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll);
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y - sink, z), qYaw.multiply(qRoll), new THREE.Vector3(1, 1, 1));
  };
  const openSurfY = (x: number, z: number, onWalk = true): number => {
    const h = H(x, z);
    if (deckY) {
      const dy = deckY(x, z);
      // 낮은 교량/성토(<= 2.2 m) 위의 시설물은 상판 높이에 안착, 높은 고가 하부(>= 4.0 m)는 지상 유지
      if (dy !== null && dy - h > 0.3 && dy - h < 2.2) return dy + (onWalk ? 0.14 : 0.01);
    }
    return h + (onWalk ? WALK : ROAD);
  };
  const occupied:[number,number][]=[];
  for(const k of ['pole267','pole76'])for(const m of put.get(k)??[])occupied.push([m.elements[12],m.elements[14]]);
  const clear=(x:number,z:number,d=.48)=>!hitOpenBlocker(obstacles,x,z,.27)&&!inXwalk(x,z,.28,.22)&&
    !occupied.some(([a,b])=>(x-a)**2+(z-b)**2<d*d);
  const foot=(x:number,z:number)=>openSurfY(x,z,inWalk(x,z));
  for (const ot of openTiles) {
    if (!ot) continue;
    for (const [kind, rows] of Object.entries(ot)) {
      for (const r of rows) {
        const [rx, rz, yawDeg] = r;
        if (!inCell(rx, rz) || skipCore(rx, rz)) continue;
        let yawRad = (yawDeg * Math.PI) / 180;
        if (kind === 'brtShelter') {
          const byaw = yawRad - Math.PI / 2;
          const y = openSurfY(rx, rz, true);
          add('brtShelter', matShelterSlope(rx, y, rz, byaw, 11.5));
        } else if (kind==='shade' && lagShades.some(([x,z])=>x===rx && z===rz)) {
          // Surveyed on the widened pavement. Do not snap to the old footpath.
          add('shadeOpen|imun',matTRS(rx,openSurfY(rx,rz,true),rz,yawRad,.79,.84,.79));
        } else if (kind === 'hydrantLid') {
          const y = openSurfY(rx, rz, inWalk(rx, rz)) + 0.004;
          add('hydrantLid', matTRS(rx, y, rz, 0));
        } else if (kind === 'fence') {
          const step = r[3] ?? 2.0, c3t = r[4] ?? 5;
          if (c3t===7 && infrastructureOn() && oldOnbitCushion(rx,rz)) continue;
          // HD 횡단보도 흰 줄을 가로막는 C3 방호울타리 681개 패널 자동 컷아웃
          const fx = Math.sin(yawRad), fz = Math.cos(yawRad);
          if (inXwalk(rx, rz, 1.0, 0.7) || inXwalk(rx - fx * step * 0.5, rz - fz * step * 0.5, 0.8, 0.5)) continue;
          const mName = c3t === 5 ? 'medianFence' : c3t === 2 ? 'guardrail' : 'cushion';
          const y = openSurfY(rx, rz, inWalk(rx, rz));
          const fm = matTRS(rx, y, rz, yawRad, 1, 1, step).multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.5));
          add(mName, fm);
        } else {
          // 가로변 보행 시설물: 차도 침범 시 인접 보도 우선 → 보도 미구축 구역은 차도 밖 길어깨로 안전 스냅 (CCTV 44% 소실 방지)
          const allowShoulder = kind !== 'elevator' && kind !== 'lift';
          const sn = snapToWalk(rx, rz, yawRad, allowShoulder, 8.0);
          if (!sn) continue;
          const [sx, sz] = sn;
          // A moved base still belongs to the source cell, including across a 200 m edge.
          if (skipCore(sx, sz)) continue;
          const y = openSurfY(sx, sz, true);
          if(kind==='lamp'||kind==='smartPole'||kind==='secLamp'||kind==='cctv'){
            if(!clear(sx,sz))continue;
            const mode=kind==='smartPole'?survey?.smart(rx,rz):undefined;
            const model=kind==='cctv'&&survey?.security(rx,rz)?'securityDome':mode==='C'?'smartC':mode?.includes('S')?'secLamp':kind;
            // Only a measured low bridge with a surface below the foot may carry the mast.
            const by=foot(sx,sz);
            add(model,matTRS(sx,by,sz,yawRad));
            if(mode?.includes('C'))add('smartCamera',matTRS(sx,by,sz,yawRad));
            occupied.push([sx,sz]);
            continue;
          }
          if (kind === 'bikeDock') {
            const byaw = yawRad - Math.PI / 2;
            add('bikeKiosk', matTRS(sx, y, sz, byaw));
            const nDocks = Math.min(r[3] ?? 8, 10);
            const ax = Math.cos(byaw), az = -Math.sin(byaw);
            for (let d = 1; d <= nDocks; d++) {
              const dx = sx + ax * 0.82 * d, dz = sz + az * 0.82 * d;
              if (inCarr(dx, dz) || !inCell(dx, dz)) break;
              add('bikeDock', matTRS(dx, openSurfY(dx, dz, true), dz, byaw));
            }
          } else if (kind === 'busShelter' || kind === 'taxiShelter') {
            // 180° 역방향(유리 뒷벽이 차도를 막고 정면이 건물을 보는 181건) 자동 정면 반전 보정
            let fx = Math.sin(yawRad), fz = Math.cos(yawRad);
            const frontRoad = inCarr(sx + fx * 2.2, sz + fz * 2.2) || inCarr(sx + fx * 3.8, sz + fz * 3.8);
            const backRoad = inCarr(sx - fx * 2.2, sz - fz * 2.2) || inCarr(sx - fx * 3.8, sz - fz * 3.8);
            if (!frontRoad && backRoad) {
              yawRad += Math.PI;
              fx = -fx; fz = -fz;
            }
            // 승차대 앞쪽(+0.85 m)이 차도를 침범하지 않도록 보도 안쪽으로 후퇴, 보도 폭이 좁으면 표지판(Pole)으로 안전 대체
            let px = sx, pz = sz;
            if (inCarr(px + fx * 0.85, pz + fz * 0.85)) { px -= fx * 0.85; pz -= fz * 0.85; }
            if (inCarr(px + fx * 0.65, pz + fz * 0.65)) {
              add(kind === 'busShelter' ? 'busPole' : 'taxiPole', matTRS(sx, y, sz, yawRad));
            } else {
              const halfL = kind === 'busShelter' ? 3.8 : 1.9;
              add(kind, matShelterSlope(px, openSurfY(px, pz, true), pz, yawRad, halfL));
            }
          } else if (kind === 'shade') {
            add('shadeOpen', matTRS(sx, y, sz, yawRad));
          } else if (kind === 'elevator') {
            add('elevator', matTRS(sx, y, sz, yawRad - Math.PI / 2));
          } else {
            add(kind, matTRS(sx, y, sz, yawRad));
          }
        }
      }
    }
  }

  for(const [x,z,angle,len,kind]of survey?.cameras??[]){
    if(!inCell(x,z)||skipCore(x,z)||!inWalk(x,z)||inCarr(x,z)||!clear(x,z,.82))continue;
    const y=foot(x,z),yaw=angle*Math.PI/180,dist=len>.03?len:1.02;
    const dx=Math.sin(yaw),dz=Math.cos(yaw);
    const hw=kind==='local'?'trafficDome':kind==='section'?'trafficSection':'trafficFixed';
    add('trafficPole',matTRS(x,y,z,yaw));
    add('trafficBeam',matTRS(x,y+5.8,z,yaw,1,1,dist+.095));
    add(hw,matTRS(x+dist*dx,y+5.8,z+dist*dz,kind==='local'?yaw:yaw+Math.PI/2));
    occupied.push([x,z]);
  }
  // Additional free-standing A064 plates must agree with the inbound lane as well
  // as their actual mapped sidewalk. Do not rotate a conflicting sign into place.
  for(const [x,z,heading,code]of survey?.posts??[]){
    if(!inCell(x,z)||skipCore(x,z)||!inWalk(x,z)||inCarr(x,z)||!clear(x,z,1.2))continue;
    const dir=nearLaneDir(x,z,9),yaw=yawFromHdg(heading);
    const dx=Math.sin(yaw),dz=Math.cos(yaw);
    if(!dir||dx*dir[0]+dz*dir[1]>-.95)continue;
    const y=foot(x,z),px=x+.068*dx,pz=z+.068*dz;
    add('pole76',matTRS(x,y,z,0,1,2.52,1));
    signAt(code,px,y+2.35,pz,yaw);
    join(x,y+2.35,z,px,y+2.35,pz,2);
    occupied.push([x,z]);stats.surveyPost=(stats.surveyPost||0)+1;
  }
  // ── 5. Assemble shared parts. Retain count by instrument for fixed-view QA.
  const g = new THREE.Group();
  g.name = 'hd-facilities';
  g.userData.traffic=stats;
  const cellCenter = new THREE.Vector3(x0 + size * 0.5, 0, z0 + size * 0.5);
  const ex = getExtras();

  // GLB 인스턴스 배치 (병렬 모델 로딩; @A/@B 신호등 축 태그 및 |표지판 도안 태그 분리)
  const entries = [...put.entries()];
  const baseModelOf = (k: string) => k.split('|')[0].split('@')[0];
  const modelNames = [...new Set(entries.map(([k]) => baseModelOf(k)).filter(k=>k!=='plate'&&k!==sequenceKey))];
  const loaded = new Map<string, ModelPart[]>();
  await Promise.all(modelNames.map(async (nm) => { loaded.set(nm, await loadModel(nm)); }));
  const smAll = getSigMats();

  for (const [key, list] of entries) {
    const bar = key.indexOf('|');
    const headTag = bar >= 0 ? key.slice(0, bar) : key;
    const at = headTag.indexOf('@');
    const modelName = at >= 0 ? headTag.slice(0, at) : headTag;
    const sigAxis = (at >= 0 ? headTag.slice(at + 1) : null) as SigAxis | null;
    const faceSpec = bar >= 0 ? key.slice(bar + 1) : '';
    const parts=modelName===sequenceKey?eungamSequencePlate():modelName==='plate'?plateFittings(faceSpec,getMats()):loaded.get(modelName)??[];
    if(!parts.length)stats.missing=(stats.missing||0)+list.length;
    else if(/^(?:lamp|secLamp|smart|traffic|cctv|securityDome|acoustic|head_|plate)/.test(modelName))
      stats[modelName]=(stats[modelName]||0)+list.length;
    const sz = MODEL_SIZE[modelName] ?? 'mid';
    const far = FAR_DIST[sz];
    for (const part of parts) {
      let mat = part.mat;
      if (modelName==='shadeOpen' && faceSpec==='imun' && part.slot==='canvas') {
        mat=getMats().canvasLilac;
        trafficPart(part.geo,mat,'canvasLilac');
      } else if (sigAxis && SIG_SLOTS.has(part.slot)) {
        mat = smAll[sigAxis][part.slot as SigSlot];
      }
      const im = new THREE.InstancedMesh(part.geo, mat, list.length);
      for (let i = 0; i < list.length; i++) im.setMatrixAt(i, list[i]);
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = sz === 'big' || sz === 'mid';
      im.receiveShadow = true;
      im.name=modelName+' / '+part.slot;
      im.userData.facC = cellCenter;
      im.userData.facFar = far;
      liveFacLod.add(im);
      g.add(im);
    }
  }

  if (bollards.length) {
    const im = new THREE.InstancedMesh(ex.bollardGeo, ex.bollardMats, bollards.length);
    for (let i = 0; i < bollards.length; i++) im.setMatrixAt(i, bollards[i]);
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = true;
    im.receiveShadow = true;
    im.userData.facC = cellCenter;
    im.userData.facFar = FAR_DIST.small;
    liveFacLod.add(im);
    g.add(im);
  }
  if (cabinets.length) {
    const im = new THREE.InstancedMesh(ex.cabinetGeo, ex.cabinetMats, cabinets.length);
    for (let i = 0; i < cabinets.length; i++) im.setMatrixAt(i, cabinets[i]);
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = true;
    im.receiveShadow = true;
    im.userData.facC = cellCenter;
    im.userData.facFar = FAR_DIST.mid;
    liveFacLod.add(im);
    g.add(im);
  }
  if (tactilePos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(tactilePos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(tactilePos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(tactileUv, 2));
    const m = new THREE.Mesh(geo, detail?paving(false):tactileMaterial());
    trafficPart(geo,m.material,'tactile');
    m.name = 'hd-tactile';
    m.receiveShadow = true;
    g.add(m);
  }
  if(barPos.length){
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(barPos,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(barUv,2));
    geo.computeVertexNormals();
    const m=new THREE.Mesh(geo,paving(true));
    trafficPart(geo,m.material,'tactile');
    m.name='hd-tactile-guidance';m.receiveShadow=true;g.add(m);
  }
  if (bumpGeos.length) {
    const merged = mergeGeometries(bumpGeos);
    for (const bg of bumpGeos) bg.dispose();
    if (merged) {
      const m = new THREE.Mesh(merged, ex.bumpMat);
      trafficPart(merged,ex.bumpMat,'bump');
      m.name = 'hd-speedbumps';
      m.receiveShadow = true;
      m.castShadow = true;
      g.add(m);
    }
  }
  if (drainPos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(drainPos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(drainPos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(drainUv, 2));
    const m = new THREE.Mesh(geo, ex.drainMat);
    trafficPart(geo,ex.drainMat,'drain');
    m.name = 'hd-drains';
    m.receiveShadow = true;
    m.userData.facC = cellCenter;
    m.userData.facFar = FAR_DIST.small;
    liveFacLod.add(m);
    g.add(m);
  }
  if (mhPos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(mhPos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(mhPos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(mhUv, 2));
    const m = new THREE.Mesh(geo, ex.manholeMat);
    trafficPart(geo,ex.manholeMat,'manhole');
    m.name = 'hd-manholes';
    m.receiveShadow = true;
    m.userData.facC = cellCenter;
    m.userData.facFar = FAR_DIST.small;
    liveFacLod.add(m);
    g.add(m);
  }

  return g.children.length ? g : null;
}
