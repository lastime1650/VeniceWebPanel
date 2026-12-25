import * as THREE from 'three';
import { streetPart } from './trafficSurfaces';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { realSurface } from '../../render/realism';
import { replicaAt } from './replica';
import { fixture, standardPlate } from './hdFacilities';
import { knownPlate, readyPlates } from './trafficPlates';
// 자료 길가 시설 (세로로 서는 거리 물건) — scripts/seoul/street/build.py → public/seoul-street/
//  · 스위치 street=data (URL ?street=data, 또는 localStorage rt.seoul.street = 'data'). 켜면 furniture.ts 의 규칙 시설(가로등 30 m 간격·신호·볼라드·
//    보행신호·교통표지·도로명판·방호울타리)을 끄고 이 자료 시설을 세움. 기본은 끔 (메인 승인 뒤 켬)
//  · 자리 = 자료 좌표 그대로 (정밀도로지도 C1·C6·B1·C5, 서울 열린데이터 15 종, OSM 가로등). 방향·높이만 계산 (build.py)
//  · 모양 = 표준형 (scripts/seoul/street/models.py, 헤드리스 Blender) — 재질 칸 이름을 여기서 실사 재질로 바꿈
//  · 1 km 타일, 칸(200 m)마다 종류별 InstancedMesh, 거리 LOD (streetLod)
//  · 양재 복제 구역(dropRadius) 안은 build.py 에서 이미 뺌 (replicaStreet.ts 가 이김) — 여기서도 한 번 더 거름

export function streetDataOn(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('street');
    if (q != null) return q === 'data';
    return localStorage.getItem('rt.seoul.street') === 'data';
  } catch { return false; }
}

const BASE = '/seoul-street';
interface Index { v: number; tile: number; tiles: string[]; fixTiles?: string[]; heads: string[]; faces: string[]; fields: Record<string, string> }
/** 거리뷰 근거 고침 (fix/<타일>.json): 같은 꼴의 행 + drop: [종류, x, z, 반경] (자료 물건을 사진이 이기는 곳에서 뺌) */
type Fix = Rows & { drop?: [string, number, number, number][] };
type Rows = Record<string, number[][]>;
let index: Promise<{ idx: Index; set: Set<string> } | null> | null = null;
const tileCache = new Map<string, Promise<Rows | null>>();
const fixCache = new Map<string, Promise<Fix | null>>();
function fixTile(key: string) {
  let p = fixCache.get(key);
  if (!p) { p = fetch(`${BASE}/fix/${key}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null); fixCache.set(key, p); }
  return p;
}
function loadIndex() {
  index ??= fetch(`${BASE}/index.json`).then((r) => (r.ok ? r.json() : null)).then((idx: Index | null) => (idx ? { idx, set: new Set(idx.tiles) } : null)).catch(() => null);
  return index;
}
function tile(key: string) {
  let p = tileCache.get(key);
  if (!p) { p = fetch(`${BASE}/tiles/${key}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null); tileCache.set(key, p); }
  return p;
}

// ── 모델 (GLB) → 재질 칸마다 (geometry, 실사 재질)
interface Part { geo: THREE.BufferGeometry; mat: THREE.Material; slot: string }
const loader = new GLTFLoader();
const models = new Map<string, Promise<Part[]>>();
let MAT: Record<string, THREE.Material> | null = null;
function mats() {
  if (MAT) return MAT;
  const metal = (c: string, r: number) => { const m = realSurface(c, 'metal') as THREE.MeshStandardMaterial; m.roughness = r; return m; };
  const lit = (c: string, i: number) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i, roughness: 0.3 });
  const off = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.1 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#cfe3e6', roughness: 0.05, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
  const plate = (bg: string, fg: string, draw: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas'); c.width = 128; c.height = 192; const g = c.getContext('2d')!;
    g.fillStyle = bg; g.fillRect(0, 0, 128, 192); g.fillStyle = fg; g.strokeStyle = fg; draw(g);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 });
  };
  MAT = {
    galv: metal('#a7abad', 0.5), greyPaint: metal('#8c9196', 0.55), darkPaint: metal('#2b2e31', 0.6), white: metal('#e9eae6', 0.5),
    red: metal('#c3262b', 0.45), green: metal('#2f8a4a', 0.5), castIron: metal('#3b3a37', 0.8), steelDoor: metal('#b8bcbf', 0.35),
    roof: metal('#6d7176', 0.6), concrete: new THREE.MeshStandardMaterial({color:'#a9a7a1',roughness:.82}), concreteWall: new THREE.MeshStandardMaterial({color:'#c9c4b8',roughness:.82}),
    canvas: new THREE.MeshStandardMaterial({ color: '#f0efe9', roughness: 0.9, side: THREE.DoubleSide }),
    glass, led: new THREE.MeshStandardMaterial({ color: '#eef0f2', emissive: '#fff6e8', emissiveIntensity: 0.15, roughness: 0.4 }),
    screen: new THREE.MeshStandardMaterial({ color: '#1c2a33', roughness: 0.15, metalness: 0.2 }),
    // 신호: 정적 장면 — 차량 녹색, 보행 적색 켬 (둘 다 한 주기 안 같은 때의 상태), 나머지 꺼짐
    lensR: off('#3a1614'), lensY: off('#3a2f12'), lensGa: off('#12301c'), lensG: lit('#35e08a', 1.6), pedR: lit('#ff3b2f', 1.4), pedG: off('#12301c'),
    signBack: metal('#9ea3a6', 0.6), yellow: metal('#e7b416', 0.5),
    plateBus: plate('#1f4fa3', '#ffffff', (g) => { g.font = 'bold 40px sans-serif'; g.textAlign = 'center'; g.fillText('BUS', 64, 70); g.fillRect(16, 100, 96, 6); }),
    plateTaxi: plate('#f2c230', '#1d1d1d', (g) => { g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.fillText('TAXI', 64, 80); }),
    plateCctv: plate('#f4f4f0', '#1a3d8f', (g) => { g.fillRect(0, 0, 128, 40); g.fillStyle = '#ffffff'; g.font = 'bold 26px sans-serif'; g.textAlign = 'center'; g.fillText('CCTV', 64, 30); }),
    plateSafe: plate('#f6d22c', '#1d1d1d', (g) => { g.fillRect(14, 20, 100, 6); g.fillRect(14, 160, 100, 6); }),
    plateInfo: metal('#3c4247', 0.5),
  };
  for (const m of Object.values(MAT)) m.userData.shared = true;
  return MAT;
}
function model(name: string): Promise<Part[]> {
  let p = models.get(name);
  if (!p) {
    p = loader.loadAsync(`${BASE}/models/${name}.glb`).then((g) => {
      const out: Part[] = []; const M = mats();
      g.scene.updateMatrixWorld(true);
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh) return;
        const geo = m.geometry.clone(); geo.applyMatrix4(m.matrixWorld); geo.userData.shared = true;   // 칸을 버릴 때 지우지 않음 (모든 칸이 같이 씀)
        const slot = (m.material as THREE.Material).name;
        out.push({ geo, mat: streetPart(geo,M[slot] ?? M.greyPaint,slot,name), slot });
      });
      return out;
    }).catch(() => [] as Part[]);
    models.set(name, p);
  }
  return p;
}

// Number-less survey rows (flag 2) cannot be resolved from a broad category.
// Variable text and dimensions are valid only with their recorded value.
function surveyCode(face:string,flags:number){
  if(!face||(flags&2))return '';
  const [number,value='']=face.split(':');
  const code=/^(224|220-[1346])$/.test(number)&&/^\d+$/.test(value)?'224-'+value:number;
  if(/^(220|221|222|223|224|225|315)$/.test(code))return '';
  if(number.startsWith('4')){
    const text:Record<string,string>={'401':'100m앞부터','402':'여기부터500m','403':'시내전역','407':'적신호시',
      '415':'속도를줄이시오','417':'구간시작200m','418':'구간내400m','419':'구간끝600m'};
    if(text[code]?value.replace(/\s/g,'')!==text[code]:!['420','421','427','428'].includes(code))return '';
  }
  return knownPlate(code)?code:'';
}

// ── 거리 LOD (m): [데스크톱, 휴대폰]
const FAR: Record<string, [number, number]> = { big: [600, 260], mid: [450, 220], small: [160, 90] };
const SIZE: Record<string, keyof typeof FAR> = {
  pole267: 'big', armUnit: 'big', guardrail: 'mid', lamp: 'big', smartPole: 'big', brtShelter: 'big', elevator: 'mid', toilet: 'mid', busShelter: 'mid', taxiShelter: 'mid', shadeOpen: 'mid', cctv: 'mid', secLamp: 'mid',
};
let phone = false;
/** 휴대폰 단계: LOD 거리를 줄임 (렌더 단계 고르는 쪽이 부름) */
export function setStreetPhone(on: boolean) { phone = on; }
const live = new Set<THREE.InstancedMesh>();
/** 매 프레임 (또는 몇 프레임마다): 칸 가운데와 카메라 거리로 종류별 보임 */
export function streetLod(cam: THREE.Vector3) {
  for (const m of live) {
    if (!m.parent?.parent) { live.delete(m); continue; }   // 칸이 버려짐
    const c = m.userData.c as THREE.Vector3, far = (m.userData.far as [number, number])[phone ? 1 : 0];
    m.visible = Math.hypot(cam.x - c.x, cam.z - c.z) - 141 < far;
  }
}

const up = new THREE.Vector3(0, 1, 0);
type Surf = (x: number, z: number) => number;
/**
 * 칸 [x0, z0, x0+size, z0+size] 의 자료 시설 — 자료가 닿지 않는 곳이면 null
 *  H: 지형 높이, surf: 서는 자리의 위면 높이 (보도면 보도 높이; 없으면 H + 0.15 = 표준 연석 높이)
 */
export async function streetFurnitureChunk(x0: number, z0: number, size: number, H: (x: number, z: number) => number, surf?: Surf): Promise<THREE.Group | null> {
  const ix = await loadIndex();
  if (!ix) return null;
  await readyPlates();
  const T = ix.idx.tile, keys: string[] = [];
  for (let i = Math.floor(x0 / T); i <= Math.floor((x0 + size - 0.01) / T); i++) for (let j = Math.floor(z0 / T); j <= Math.floor((z0 + size - 0.01) / T); j++) if (ix.set.has(`${i}_${j}`)) keys.push(`${i}_${j}`);
  if (!keys.length) return null;
  const S: Surf = surf ?? ((x, z) => H(x, z) + 0.15);
  const inside = (x: number, z: number) => x >= x0 && x < x0 + size && z >= z0 && z < z0 + size && !replicaAt(x, z);
  // 모델 이름 → 행렬 목록 (표지는 면마다 따로)
  const put = new Map<string, THREE.Matrix4[]>();
  const add = (name: string, m: THREE.Matrix4) => { let l = put.get(name); if (!l) put.set(name, (l = [])); l.push(m); };
  const q = new THREE.Quaternion(), P = new THREE.Vector3(), Sc = new THREE.Vector3();
  const M = (x: number, y: number, z: number, yawDeg: number, sx = 1, sy = 1, sz = 1) => {
    q.setFromAxisAngle(up, (yawDeg * Math.PI) / 180);
    return new THREE.Matrix4().compose(P.set(x, y, z), q, Sc.set(sx, sy, sz));
  };
  const heads = ix.idx.heads, faces = ix.idx.faces;
  const fixSet = new Set(ix.idx.fixTiles ?? []);
  for (const k of keys) {
    const base = await tile(k);
    if (!base) continue;
    // 거리뷰 고침: drop 은 자료 행을 지우고, 나머지 행은 더함 (사진이 이김)
    const fx = fixSet.has(k) ? await fixTile(k) : null;
    const drops = fx?.drop ?? [];
    const t: Rows = { ...base };
    if (fx) for (const [kind, rows] of Object.entries(fx)) if (kind !== 'drop') t[kind] = [...(t[kind] ?? []), ...(rows as number[][]).map((r) => [...r.slice(0, -1), r[r.length - 1] | 4])];
    for (const [kind, rows] of Object.entries(t)) {
      for (const r of rows) {
        const [x, z, yaw] = r;
        if (!inside(x, z)) continue;
        if (!(r[r.length - 1] & 4) && drops.some(([dk, dx, dz, dr]) => dk === kind && Math.hypot(x - dx, z - dz) < dr)) continue;
        const y = S(x, z);
        switch (kind) {
          case 'sigPole': add('pole267', M(x, y, z, 0, 1, r[3], 1)); add('flange267', M(x, y, z, yaw)); break;
          case 'signPost': add('pole76', M(x, y, z, 0, 1, r[3], 1)); break;
          case 'arm': add('armUnit', M(x, y + r[4], z, yaw, 1, 1, r[3])); add('armClamp', M(x, y + r[4], z, yaw)); break;
          case 'head': case 'ped': {
            const type=kind==='ped'?'ped':heads[r[4]],axis=Math.abs(Math.cos(yaw*Math.PI/180))>=Math.SQRT1_2?'A':'B';
            add(`head_${type}|${axis}`, M(x,y+r[3]+(kind==='ped'?.4:0),z,yaw));break;
          }
          case 'sign': {
            const code=surveyCode(faces[r[4]],r.at(-1)!);
            if(code)add('plate|'+code,M(x,y+r[3],z,yaw));
            break;
          }
          case 'brtShelter': case 'elevator': add(kind, M(x, y, z, yaw - 90)); break;
          case 'bikeDock': {
            add('bikeKiosk', M(x, y, z, yaw - 90));
            const a = ((yaw - 90) * Math.PI) / 180, ax = Math.cos(a), az = -Math.sin(a);
            for (let n = 0; n < r[3]; n++) add('bikeDock', M(x + ax * 0.8 * (n + 1), y, z + az * 0.8 * (n + 1), yaw - 90));
            break;
          }
          case 'fence': add(r[4] === 5 ? 'medianFence' : r[4] === 2 ? 'guardrail' : 'cushion', M(x, y, z, yaw, 1, 1, r[3]).multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.5))); break;
          case 'acoustic': if (r[3]) add('pole76', M(x, y, z, 0, 1, 1.6, 1)); add('acoustic', M(x, y + 1.45, z, yaw)); break;
          case 'shade': add(r[3] ? 'shadeOpen' : 'shadeClosed', M(x, y, z, yaw)); break;
          case 'hydrantLid': add('hydrantLid', M(x, y - 0.005, z, 0)); break;
          default: add(kind, M(x, y, z, yaw));
        }
      }
    }
  }
  if (!put.size) return null;
  const g = new THREE.Group(); g.name = 'streetData';
  const c = new THREE.Vector3(x0 + size / 2, 0, z0 + size / 2);
  for (const [key, list] of put) {
    const [name, face] = key.split('|');
    const kit=name==='plate'?standardPlate(face):fixture(name,face==='B'?Math.PI/2:0);
    const parts=kit.length?kit:await model(name);
    for (const p of parts) {
      const mat = p.mat;
      const im = new THREE.InstancedMesh(p.geo, mat, list.length);
      list.forEach((m, n) => im.setMatrixAt(n, m));
      im.computeBoundingSphere();
      im.castShadow = SIZE[name] === 'big' || SIZE[name] === 'mid'; im.receiveShadow = true;
      im.userData.c = c; im.userData.far = FAR[SIZE[name] ?? 'small'];
      live.add(im); g.add(im);
    }
  }
  return g;
}
