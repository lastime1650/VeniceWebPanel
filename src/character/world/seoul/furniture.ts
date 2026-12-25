/**
 * 길거리 시설물 (실사): 가로등, 신호등(기둥 + 가로 팔 + 가로형 3구 신호), 횡단보도 흰 줄, 초록 도로 표지판
 *  · 표지판 글자: 지도에 있는 실제 근처 지명(역·동)을 진행 방향 기준 왼쪽/앞/오른쪽으로 나눠 씀
 *  모두 칸(200m)마다 인스턴싱/합친 메시 → 그리기 호출 몇 개
 */
import { dropsAt, replicaAt, signFixOf } from './replica';
import * as THREE from 'three';
import { trafficMesh, trafficSurface } from './trafficSurfaces';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { intersectsLeg, type RoadBox } from './pavementGeometry';
import { guideSignTexture, plateTexture, crossRoadOf, type GuideSign, type SignRoutes } from './guideSigns';
import type { RouteTag } from './routes';
import { fixture, streetLightKit } from './hdFacilities';
import { guideSpan, guideFitting, hospitalGuide, reviewedApproach } from './guidePlacement';
import { districtUtilityConflict } from './districtUtility';

type Flat = number[];
type Road = [string, number, Flat, number, string?];
type Place = [string, string, number, number];
const BIG = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'trunk_link', 'primary_link']);
const CAR = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential']);

// ── 공유 모양·재질
let shared: {
  signal: THREE.BufferGeometry; pole: THREE.BufferGeometry;
  metal: THREE.Material; dark: THREE.Material; zebra: THREE.Material;
  tactile: THREE.Material; bollard: THREE.BufferGeometry; reflect: THREE.Material; ped: THREE.BufferGeometry;
  signBack: THREE.Material;
  fence: THREE.BufferGeometry; fenceMat: THREE.Material;
} | null = null;
function S() {
  if (shared) return shared;
  const metal = new THREE.MeshStandardMaterial({ color: '#8d9196', metalness: 0.6, roughness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: '#1b1c1e', metalness: 0.3, roughness: 0.6 });
  const zebra = new THREE.MeshStandardMaterial({ color: '#d9d9d6', roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
  // Posts only. Use the same synchronised lenses and casings as surveyed heads.
  const sp=new THREE.CylinderGeometry(.11,.14,6.47,16).translate(0,2.965,0);
  const sa=new THREE.CylinderGeometry(.06,.08,6.5,12).rotateZ(Math.PI/2).translate(-3.25,5.9,0);
  const link=new THREE.CylinderGeometry(.042,.042,.29,10).translate(-5.6,5.772,0);
  const signal=mergeGeometries([sp,sa,link])!;
  const p2=new THREE.CylinderGeometry(.11,.15,7.2,12).translate(0,3.6,0);
  // 점자블록 (노란 바탕에 둥근 돌기)
  const tc = document.createElement('canvas'); tc.width = tc.height = 128;
  const tg = tc.getContext('2d')!;
  tg.fillStyle = '#d9b21c'; tg.fillRect(0, 0, 128, 128);
  tg.strokeStyle = 'rgba(80,60,0,0.5)'; tg.lineWidth = 2; tg.strokeRect(1, 1, 126, 126);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    const x = 12 + i * 20.8, y = 12 + j * 20.8;
    const gr = tg.createRadialGradient(x - 2, y - 2, 1, x, y, 7); gr.addColorStop(0, '#ffe27a'); gr.addColorStop(1, '#9c7d0c');
    tg.fillStyle = gr; tg.beginPath(); tg.arc(x, y, 6.5, 0, Math.PI * 2); tg.fill();
  }
  const tt = new THREE.CanvasTexture(tc); tt.colorSpace = THREE.SRGBColorSpace; tt.wrapS = tt.wrapT = THREE.RepeatWrapping; tt.anisotropy = 4;
  const tactile = new THREE.MeshStandardMaterial({ map: tt, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  // 볼라드 (높이 0.8m, 반사띠), 보행 신호등 (기둥 2.6m + 상자: 위 빨강 아래 초록 사람)
  const bb = new THREE.CylinderGeometry(0.09, 0.11, 0.8, 10); bb.translate(0, 0.4, 0);
  const bt = new THREE.SphereGeometry(0.09, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2); bt.translate(0, 0.8, 0);
  const band = new THREE.CylinderGeometry(0.1, 0.1, 0.07, 10); band.translate(0, 0.66, 0);
  const bollard = mergeGeometries([mergeGeometries([bb.toNonIndexed(), bt.toNonIndexed()])!, band.toNonIndexed()], true)!;
  const reflect = new THREE.MeshStandardMaterial({ color: '#e8e2c0', emissive: '#665f3a', roughness: 0.3 });
  const pp=new THREE.CylinderGeometry(.06,.07,2.87,14).translate(0,1.165,0);
  const bracket=new THREE.CylinderGeometry(.035,.035,.18,12).rotateX(Math.PI/2).translate(0,2.35,.09);
  const ped=mergeGeometries([pp,bracket])!;
  const signBack = new THREE.MeshStandardMaterial({ color: '#9a9ea3', metalness: 0.5, roughness: 0.5 });
  // 방호울타리 판 (2m): 기둥 2 + 위·아래 가로대 + 세로 살 12
  const fparts: THREE.BufferGeometry[] = [];
  for (const x of [-1, 1]) { const p = new THREE.BoxGeometry(0.07, 1.0, 0.07); p.translate(x, 0.5, 0); fparts.push(p.toNonIndexed()); }
  for (const y of [0.18, 0.92]) { const r2 = new THREE.BoxGeometry(2.0, 0.05, 0.04); r2.translate(0, y, 0); fparts.push(r2.toNonIndexed()); }
  // 세로 살: 투명 그림 한 장 (삼각형 수 줄이기)
  const bars = new THREE.PlaneGeometry(1.94, 0.74); bars.translate(0, 0.55, 0);
  const fenceFrame = mergeGeometries(fparts)!;
  const fence = mergeGeometries([fenceFrame, bars.toNonIndexed()], true)!;
  const bc = document.createElement('canvas'); bc.width = 256; bc.height = 64;
  const bg2 = bc.getContext('2d')!;
  for (let i = 0; i < 12; i++) { bg2.fillStyle = '#ffffff'; bg2.fillRect(4 + i * 21.2, 0, 5, 64); }
  const bt2 = new THREE.CanvasTexture(bc); bt2.colorSpace = THREE.SRGBColorSpace;
  const fenceMetal = new THREE.MeshStandardMaterial({ color: '#e9ebec', metalness: 0.35, roughness: 0.4 });
  const fenceBars = new THREE.MeshStandardMaterial({ color: '#e9ebec', metalness: 0.35, roughness: 0.4, map: bt2, alphaTest: 0.5, side: THREE.DoubleSide });
  const fenceMat = [fenceMetal, fenceBars] as unknown as THREE.Material;
  for(const gg of [signal,p2,bollard,ped,fence])gg.userData.shared=true;
  trafficSurface(tactile,'tactile');
  trafficSurface(reflect,'reflector');
  trafficSurface(metal,'steel');
  trafficSurface(signBack,'signBack');
  shared={signal,pole:p2,metal,dark,zebra,tactile,bollard,reflect,ped,signBack,fence,fenceMat};
  return shared;
}

/** 점자블록 재질 (복제 구역 교통섬 보행로에도 같은 것) — uv 는 세계 xz / 0.3 */
export const tactileMaterial = () => S().tactile;

export interface FurnitureOut { objs: THREE.Object3D[]; mats: THREE.Material[]; tex: THREE.Texture[] }

export function buildFurniture(roads: Road[], pts: Place[], H: (x: number, z: number) => number, cut: (self: number) => (x: number, z: number) => boolean,
  places: Place[], seed: number, fieldD?: (x: number, z: number) => number, crossWays: { sig: boolean; pts: number[] }[] = [], box?: number[],
  opts?: { postY?: (x:number,z:number)=>number; surveyedLamps?: number[][]; streetData?: boolean; hdFac?: boolean; hdCross?: boolean; noPaint?: (x: number, z: number) => boolean; noFence?: (x: number, z: number) => boolean; inWater?: (x: number, z: number) => boolean }): FurnitureOut {
  const s = S();
  // street=data (streetFurniture.ts): 규칙 시설 전체 끔.
  // Road safety signs require a source record. A road width never supplies a speed.
  // hdCross: HD 횡단보도 양 끝 점자블록·볼라드를 hdFacilities.ts 가 정확한 HD 연석에 배치하므로 규칙 점자블록·볼라드 중복 억제
  const sd = !!opts?.streetData;
  const noSigSign = sd || !!opts?.hdFac;
  const noCrossFurn = sd || !!opts?.hdCross;
  const postY=opts?.postY??((x:number,z:number)=>H(x,z)+.26);
  const out: FurnitureOut = { objs: [], mats: [], tex: [] };
  const up = new THREE.Vector3(0, 1, 0);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(1, 1, 1), pv = new THREE.Vector3();
  // 길 조각마다 도는 함수: 일정 간격 점 (위치, 방향, 거리)
  const walk = (p: Flat, step: number, f: (x: number, z: number, dx: number, dz: number, d: number, total: number) => void) => {
    let total = 0;
    for (let i = 0; i + 3 < p.length; i += 2) total += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    let d = 0, next = step * 0.5;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); if (L < 1e-3) continue;
      const dx = (p[i + 2] - p[i]) / L, dz = (p[i + 3] - p[i + 1]) / L;
      while (next <= d + L) { const t = next - d; f(p[i] + dx * t, p[i + 1] + dz * t, dx, dz, next, total); next += step; }
      d += L;
    }
  };
  // ── 가로등 (폭 9m 이상 찻길 양쪽, 30m마다; 교량·터널 flags&1 제외 → 한강 교량 강바닥 가로등 침수 차단)
  const lamps: THREE.Matrix4[] = [];
  roads.forEach(([kind, w, p, flags], ri) => {
    if (sd || (flags & 1)) return;
    if (!CAR.has(kind) && !BIG.has(kind)) return;
    if (w < 9) return;
    const c = cut(ri);
    walk(p, 30, (x, z, dx, dz, d, total) => {
      if (d < 8 || d > total - 8) return;
      for (const sg of [1, -1]) {
        let off = w / 2 + 0.55;
        const nx = -dz * sg, nz = dx * sg;
        // HD 거리장이 있으면 실제 보도 연석 뒤(+0.45 m)에 맞춰 가로등 정렬 (넓어진 HD 차도 안 침범 방지)
        if (fieldD) {
          let found = false;
          for (let k = 0; k < 28; k++) {
            const d0 = fieldD(x + nx * off, z + nz * off);
            if (d0 >= 0.35 && d0 <= 2.6) { found = true; break; }
            if (d0 > 2.6) break;
            off += 0.25;
          }
          if (!found) continue;
        }
        const lx = x + nx * off, lz = z + nz * off;
        if (c(lx,lz)||dropsAt('lamps',lx,lz)||districtUtilityConflict(lx,lz,.55)||opts?.inWater?.(lx,lz)) continue;
        if(opts?.surveyedLamps?.some(([x,z])=>(x-lx)**2+(z-lz)**2<=22**2))continue;
        // Shared +Z lamp fixture. Keep existing coverage where no measured post is available.
        q.setFromAxisAngle(up,Math.atan2(dz*sg,-dx*sg));
        lamps.push(new THREE.Matrix4().compose(pv.set(lx,postY(lx,lz),lz),q,sv.set(1,1,1)));
      }
    });
  });
  if(lamps.length)for(const part of streetLightKit()){
    const im=new THREE.InstancedMesh(part.geo,part.mat,lamps.length);
    lamps.forEach((m,i)=>im.setMatrixAt(i,m));
    im.name='street-lamp / '+part.slot;
    im.receiveShadow=true;im.castShadow=part.slot==='greyPaint';
    out.objs.push(im);
  }
  // 가장 가까운 찻길 조각 (점 → 길 방향·폭)
  const nearestRoad = (x: number, z: number, maxD: number) => {
    type NR = { d: number; dx: number; dz: number; w: number; cx: number; cz: number; ri: number; oneway: boolean };
    let best = null as NR | null;
    roads.forEach(([kind, w, p, flags], ri) => {
      if (!CAR.has(kind) && !BIG.has(kind)) return;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3], vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz; if (L2 < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2));
        const cx = ax + vx * t, cz = az + vz * t, d = Math.hypot(x - cx, z - cz);
        if (d < maxD && (!best || d < best.d)) { const L = Math.sqrt(L2); best = { d, dx: vx / L, dz: vz / L, w, cx, cz, ri, oneway: (flags & 2) !== 0 }; }
      }
    });
    return best as NR | null;
  };
  // ── 횡단보도·정지선·점자블록·볼라드·보행 신호 (서울 기준)
  //  · 횡단보도 줄: 폭 0.5 간격 0.5, 길 방향으로 길이 4m (큰길 6m), 찻길 폭 전체
  //  · 정지선: 횡단보도 2.5m 앞, 진행 방향 오른쪽 절반(일방이면 전체), 폭 0.45
  //  · 양 끝 인도: 노란 점자블록 (연석 뒤 0.3~1.2m), 볼라드 3개, 신호 있는 곳은 보행 신호등
  // 신호점만으로 횡단보도 도색을 추정하지 않는다. 신호 시설물은 유지한다.
  const zebra: THREE.BufferGeometry[] = [], tactile: THREE.BufferGeometry[] = [];
  const signals: THREE.Matrix4[] = [], bollards: THREE.Matrix4[] = [], peds: THREE.Matrix4[] = [];
  const sigPts = pts.filter((p) => p[1] === 'traffic_signals');
  const crossPts = pts.filter((p) => p[1] === 'crossing');
  const flat = (geoPts: number[]) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(geoPts, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(geoPts.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const uvs: number[] = []; for (let i = 0; i < geoPts.length / 3; i++) uvs.push(geoPts[i * 3] / 0.3, geoPts[i * 3 + 2] / 0.3); // 점자블록 한 장 30cm
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    return geo;
  };
  // 사각형 (가운데 cx,cz, 축 a(ax,az) 반폭 ha, 축 b 반폭 hb) — 위를 보게
  const rect = (out: number[], cx: number, cz: number, ax: number, az: number, ha: number, bx: number, bz: number, hb: number, lift: number) => {
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const x = cx + ax * ha * i + bx * hb * j, z = cz + az * ha * i + bz * hb * j; return [x, H(x, z) + lift, z]; });
    const cr = (c[1][0] - c[0][0]) * (c[2][2] - c[0][2]) - (c[1][2] - c[0][2]) * (c[2][0] - c[0][0]);
    const tri = cr < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const k of tri) out.push(...c[k]);
  };
  const ink: RoadBox[] = [];
  const stops: RoadBox[] = [];
  const xings: { x: number; z: number; sig: boolean; signalOnly?: boolean }[] = [];
  for (const [, , x, z] of crossPts) xings.push({ x, z, sig: sigPts.some((p) => Math.hypot(p[2] - x, p[3] - z) < 30) });
  for (const [, , x, z] of sigPts) if (!crossPts.some((p) => Math.hypot(p[2] - x, p[3] - z) < 15)) xings.push({ x, z, sig: true, signalOnly: true });
  // 실제 횡단보도 길(OSM footway=crossing): 찻길 가운데선과 만나는 점마다 (이 칸 안 점만, 점 횡단보도와 6m 안이면 겹침으로 봄)
  for (const cw of crossWays) {
    const q = cw.pts;
    for (let k = 0; k + 3 < q.length; k += 2) {
      const ax = q[k], az = q[k + 1], bx = q[k + 2], bz = q[k + 3];
      roads.forEach(([kind, w, p]) => {
        if (!CAR.has(kind) && !BIG.has(kind) || w < 6) return;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const cx = p[i], cz = p[i + 1], dx = p[i + 2] - cx, dz = p[i + 3] - cz;
          const ex = bx - ax, ez = bz - az, den = ex * dz - ez * dx;
          if (Math.abs(den) < 1e-6) continue;
          const t = ((cx - ax) * dz - (cz - az) * dx) / den, u = ((cx - ax) * ez - (cz - az) * ex) / den;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          const x = ax + ex * t, z = az + ez * t;
          if (box && (x < box[0] || x >= box[2] || z < box[1] || z >= box[3])) continue;
          if (xings.some((g) => !g.signalOnly && Math.hypot(g.x - x, g.z - z) < 6)) continue;
          xings.push({ x, z, sig: cw.sig || sigPts.some((s) => Math.hypot(s[2] - x, s[3] - z) < 30) });
        }
      });
    }
  }
  const zp: number[] = [], tp: number[] = [];
  const xwalks: { x: number; z: number; dx: number; dz: number; w: number; L: number; oneway: boolean; sig: boolean; ri: number; o: number[] }[] = [];
  for (const xg of xings) {
    const n = nearestRoad(xg.x, xg.z, 9);
    if (!n || n.w < 6) continue;
    const xw = { x: n.cx, z: n.cz, dx: n.dx, dz: n.dz, w: n.w, L: n.w >= 14 ? 6 : 4, oneway: n.oneway, sig: xg.sig, ri: n.ri, o: [] as number[] };
    xwalks.push(xw);
    const nx = -n.dz, nz = n.dx, hw = n.w / 2, L = n.w >= 14 ? 6 : 4;
    // 복제 구역 안: 횡단보도 줄·정지선은 거리뷰에서 옮긴 것만 (replicaMarks.ts) — 여기서는 안 그림
    // The centre alone can be outside HD while a long end overlaps a surveyed leg.
    const covered = (x:number,z:number) => replicaAt(x,z) || opts?.noPaint?.(x,z);
    let paint = !xg.signalOnly && !covered(n.cx,n.cz) && !ink.some(b => intersectsLeg(b,xw));
    if (paint) {
      for (let offset=-hw+.5;offset<hw;offset+=1) {
        const x=n.cx+nx*offset,z=n.cz+nz*offset;
        if (covered(x,z) || covered(x+n.dx*L*.45,z+n.dz*L*.45) || covered(x-n.dx*L*.45,z-n.dz*L*.45)) {
          paint=false; break;
        }
      }
    }
    if (paint) ink.push(xw);
    // 줄 (길 방향과 나란한 막대)
    if (paint) for (let o = -hw + 0.35; o + 0.5 <= hw - 0.3; o += 1.0) rect(zp, n.cx + nx * (o + 0.25), n.cz + nz * (o + 0.25), nx, nz, 0.25, n.dx, n.dz, L / 2, 0.125);
    // 정지선 (+ 신호등)
    for (const dir of n.oneway ? [1] : [1, -1]) {
      const fx = n.dx * dir, fz = n.dz * dir, rx = -fz, rz = fx;
      const back = L / 2 + 2.5;
      const a0 = n.oneway ? -hw + 0.3 : 0.15, a1 = hw - 0.3;
      const mid = (a0 + a1) / 2;
      if (paint) stops.push({x:n.cx-fx*back+rx*mid,z:n.cz-fz*back+rz*mid,dx:rx,dz:rz,L:a1-a0,w:.45});
      if (xg.sig) {
        const off = hw + 0.6;
        const px = n.cx + rx * off - fx * back, pz = n.cz + rz * off - fz * back;
        const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(rx, 0, rz), up, new THREE.Vector3(-fx, 0, -fz));
        m.setPosition(px,postY(px,pz),pz);
        if (!noSigSign && !dropsAt('signals', px, pz)) signals.push(m);   // 복제 구역·HD fac 구역: 실측 신호 기둥만
      }
    }
    // 양 끝: 점자블록·볼라드·보행 신호
    for (const sg of [1, -1]) {
      // 연석 자리 찾기 (가운데에서 바깥으로 거리 지도 d > 0.3 인 곳)
      let o = hw, curb = !fieldD;
      if (fieldD) { for (let k = 0; k < 40; k++) { const px = n.cx + nx * o * sg, pz = n.cz + nz * o * sg; if (fieldD(px, pz) > 0.3) { curb = true; break; } o += 0.15; } }
      else o = hw + 0.3;
      xw.o.push(o * sg);
      // 연석이 없으면(마주 보는 차로와 바로 붙은 쪽 = 가운데선) 점자블록·볼라드·보행 신호를 두지 않음
      if (!curb) continue;
      const ox = nx * sg, oz = nz * sg;
      // 점자블록 (깊이 0.9m, 폭 = 횡단보도 길이)
      if (!noCrossFurn && !dropsAt('tactile', n.cx + ox * (o + 0.75), n.cz + oz * (o + 0.75))) rect(tp, n.cx + ox * (o + 0.75), n.cz + oz * (o + 0.75), ox, oz, 0.45, n.dx, n.dz, L / 2, 0.272);   // 복제 구역·HD 횡단보도 구역: HD 층이 정확히 배치
      // 볼라드 3개 (연석 뒤 0.5m)
      for (let k = 0; !noCrossFurn && k < 3; k++) {
        const al = -L / 2 + L * (k + 0.5) / 3;
        const px = n.cx + ox * (o + 0.45) + n.dx * al, pz = n.cz + oz * (o + 0.45) + n.dz * al;
        if (dropsAt('bollards', px, pz)) continue;
        bollards.push(new THREE.Matrix4().makeTranslation(px, H(px, pz) + 0.26, pz));
      }
      if (xg.sig && !noSigSign) {
        // 보행 신호등: 건너편을 보게 (앞 +z = -법선 쪽)
        const px = n.cx + ox * (o + 0.7) + n.dx * (L / 2 + 0.6), pz = n.cz + oz * (o + 0.7) + n.dz * (L / 2 + 0.6);
        const zx = -ox, zz = -oz, xx = -zz, xz = zx; // x = up × z 가 되게: (zz, 0, -zx)
        const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(zz, 0, -zx), up, new THREE.Vector3(zx, 0, zz));
        void xx; void xz;
        m.setPosition(px,postY(px,pz),pz);
        if (!dropsAt('signals', px, pz)) peds.push(m);
      }
    }
  }
  // Test stop bars after all real legs have been selected, regardless of input order.
  for (const b of stops) {
    if (ink.some(a=>intersectsLeg(a,b)) || opts?.noPaint?.(b.x,b.z) || replicaAt(b.x,b.z)) continue;
    rect(zp,b.x,b.z,b.dx,b.dz,b.L*.5,b.dz,-b.dx,.225,.125);
    ink.push(b);
  }
  if (zp.length) zebra.push(flat(zp));
  if (tp.length) tactile.push(flat(tp));
  if (tactile.length) { const m = new THREE.Mesh(mergeGeometries(tactile)!, s.tactile); m.receiveShadow = true; out.objs.push(m); }
  if (bollards.length) { const im = new THREE.InstancedMesh(s.bollard, [s.dark, s.reflect], bollards.length); bollards.forEach((m, k) => im.setMatrixAt(k, m)); im.castShadow = true; out.objs.push(im); }
  if (zebra.length) { const m = new THREE.Mesh(mergeGeometries(zebra)!, s.zebra); m.receiveShadow = true; out.objs.push(m); }
  function fitHeads(list:THREE.Matrix4[],pole:THREE.BufferGeometry,kind:string,x:number,y:number,z:number){
    if(!list.length)return;
    const shaft=new THREE.InstancedMesh(pole,s.metal,list.length);
    list.forEach((m,i)=>shaft.setMatrixAt(i,m));shaft.castShadow=true;out.objs.push(shaft);
    const shift=new THREE.Matrix4().makeTranslation(x,y,z);
    for(const axis of [0,Math.PI/2]){
      const poses=list.filter(m=>(Math.abs(m.elements[10])>=Math.SQRT1_2)===(axis===0)).map(m=>m.clone().multiply(shift));
      if(!poses.length)continue;
      for(const part of fixture(kind,axis)){
        const im=new THREE.InstancedMesh(part.geo,part.mat,poses.length);
        poses.forEach((m,i)=>im.setMatrixAt(i,m));im.castShadow=true;out.objs.push(im);
      }
    }
  }
  fitHeads(peds,s.ped,'head_ped',0,2.75,.255);
  fitHeads(signals,s.signal,'head_h3',-5.6,5.55,0);
  // A road centreline and its one-way flag cannot establish an address plate's
  // location, arrow or number range. Keep only plates in the survey layer.
  // ── 보행자 방호울타리 (큰길 연석 뒤 0.4m, 2m 판): 교량(flags&1)·횡단보도 앞뒤 8m·버스승차대/따릉이 전면·교차로는 비움
  const fences: THREE.Matrix4[] = [];
  roads.forEach(([kind, w, p, flags], ri) => {
    if (sd || (flags & 1)) return;
    if (!BIG.has(kind) || w < 12) return;
    const c = cut(ri);
    walk(p, 2.05, (x, z, dx, dz, d, total) => {
      if (d < 12 || d > total - 12) return;
      for (const sg of [1, -1]) {
        const nx = -dz * sg, nz = dx * sg;
        let o = w / 2 + 0.25;
        if (fieldD) { for (let k = 0; k < 20; k++) { if (fieldD(x + nx * o, z + nz * o) > 0.2) break; o += 0.15; } }
        o += 0.4;
        const px = x + nx * o, pz = z + nz * o;
        if (c(px, pz) || dropsAt('fences', px, pz) || opts?.noFence?.(px, pz) || opts?.inWater?.(px, pz)) continue;
        if (fieldD && (fieldD(px, pz) < 0.15 || fieldD(px, pz) > 1.5)) continue;
        if (xwalks.some((xw) => Math.hypot(xw.x - px, xw.z - pz) < xw.w / 2 + 8)) continue;
        const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(dx, 0, dz), up, new THREE.Vector3(-dz, 0, dx));
        m.setPosition(px, H(px, pz) + 0.26, pz);
        fences.push(m);
      }
    });
  });
  if (fences.length) { const im = new THREE.InstancedMesh(s.fence, s.fenceMat, fences.length); fences.forEach((m, k) => im.setMatrixAt(k, m)); im.castShadow = true; out.objs.push(im); }
  for(const o of out.objs)if((o as THREE.Mesh).material!==s.zebra)trafficMesh(o);
  return out;
}

/**
 * 실제 도로안내표지 세우기 (국토교통부 전국도로안내표지표준데이터) — 지어낸 표지는 세우지 않음
 *  표지 좌표(주소)는 길가 건물 자리 → (길 조각, 진행 방향) 후보마다 점수:
 *   · 표지가 진행 방향 오른쪽 길가에 있는가 (우측 통행: 오른쪽 보도에 기둥)
 *   · 왼쪽·앞·오른쪽 지명이 실제 지도에서 그쪽에 있는가
 *   · 같은 주소의 상행·하행 짝은 서로 반대 방향 (중앙분리 큰길은 서로 다른 일방 차로)
 *   · 같은 이름의 길이면 가산 (단, 판에 적힌 교차 도로 이름과 같으면 그 길은 '건너는 길'이라 감산)
 *  자료 좌표 자리(그 길 위로 내린 곳)의 오른쪽 연석 뒤에 기둥 + 찻길 위로 팔 (편지식) — 다른 자리로 옮기지 않음
 */
export function buildGuideSigns(guides: GuideSign[], roads: Road[], places: Place[], H: (x: number, z: number) => number,
  fieldD?: (x: number, z: number) => number, routesOf?: RouteTag[][], chunkBox?: [number, number, number, number],
  postY?: (x:number,z:number)=>number): FurnitureOut {
  const s = S();
  const out: FurnitureOut = { objs: [], mats: [], tex: [] };
  const up = new THREE.Vector3(0, 1, 0);
  // 실제 둥근 모서리 3D 알루미늄 표지판 생성기 (회색 사각 귀퉁이·분할틈 막힘 100% 제거)
  const makeRoundedShape = (w: number, h: number, r: number) => {
    const hw = w / 2, hh = h / 2, rr = Math.min(r, hw * 0.45, hh * 0.45);
    const sh = new THREE.Shape();
    sh.moveTo(-hw + rr, -hh);
    sh.lineTo(hw - rr, -hh); sh.quadraticCurveTo(hw, -hh, hw, -hh + rr);
    sh.lineTo(hw, hh - rr); sh.quadraticCurveTo(hw, hh, hw - rr, hh);
    sh.lineTo(-hw + rr, hh); sh.quadraticCurveTo(-hw, hh, -hw, hh - rr);
    sh.lineTo(-hw, -hh + rr); sh.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
    return sh;
  };
  const makeRoundedPanel = (w: number, h: number, r: number, depth: number, frontMat: THREE.Material, u0 = 0, u1 = 1) => {
    const gPanel = new THREE.Group();
    const sh = makeRoundedShape(w, h, r);
    // 1) 알루미늄 측면·테두리 몸체 (ExtrudeGeometry)
    const rim = new THREE.ExtrudeGeometry(sh, { depth: depth - 0.004, bevelEnabled: false, curveSegments: 6 });
    rim.translate(0, 0, -(depth - 0.004) / 2);
    gPanel.add(new THREE.Mesh(rim, s.metal));
    // 2) 앞면 (+Z, [u0..u1, 0..1] 정밀 UV 매핑 → 둥근 모서리 100% 실루엣 일치)
    const frontGeo = new THREE.ShapeGeometry(sh, 6);
    const fPos = frontGeo.getAttribute('position');
    const fUv = new Float32Array(fPos.count * 2);
    for (let i = 0; i < fPos.count; i++) {
      fUv[2 * i] = u0 + ((fPos.getX(i) + w / 2) / w) * (u1 - u0);
      fUv[2 * i + 1] = (fPos.getY(i) + h / 2) / h;
    }
    frontGeo.setAttribute('uv', new THREE.BufferAttribute(fUv, 2));
    const frontMesh = new THREE.Mesh(frontGeo, frontMat);
    frontMesh.position.z = depth / 2;
    gPanel.add(frontMesh);
    // 3) 뒷면 (-Z, 무광 알루미늄 뒷판)
    const backGeo = new THREE.ShapeGeometry(sh, 6);
    backGeo.rotateY(Math.PI);
    const backMesh = new THREE.Mesh(backGeo, s.signBack);
    backMesh.position.z = -depth / 2;
    gPanel.add(backMesh);
    return gPanel;
  };
  // 지명 찾기: 정류장 이름 "도곡역.대청중학교", "도곡역3번출구" 처럼 붙은 것도 조각마다 (역은 정류장 이름으로만 있는 경우가 많음)
  const placeByName = new Map<string, Place>();
  for (const pl of places) {
    const parts = [pl[0], ...pl[0].split(/[.·,()\s]+/)].map((t) => t.replace(/\s+/g, '').replace(/\d+번출구$/, '').replace(/(앞|입구)$/, (m0) => m0)).filter((t) => t.length >= 2);
    for (const k of parts) if (!placeByName.has(k)) placeByName.set(k, pl);
  }
  const findPlace = (n: string) => {
    if (!n) return null;
    const k = n.replace(/\s+/g, '');
    return placeByName.get(k) ?? placeByName.get(k.replace(/역$/, '')) ?? placeByName.get(k + '역') ?? null;
  };
  const polyLen = (p: Flat) => { let t = 0; for (let i = 0; i + 3 < p.length; i += 2) t += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); return t; };
  const polyAt = (p: Flat, s0: number) => {
    let acc = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]); if (L < 1e-6) continue;
      if (acc + L >= s0 || i + 4 >= p.length) { const t = Math.max(0, Math.min(1, (s0 - acc) / L)); const dx = (p[i + 2] - p[i]) / L, dz = (p[i + 3] - p[i + 1]) / L; return { x: p[i] + (p[i + 2] - p[i]) * t, z: p[i + 1] + (p[i + 3] - p[i + 1]) * t, dx, dz }; }
      acc += L;
    }
    return { x: p[0], z: p[1], dx: 1, dz: 0 };
  };
  /** 길 방향을 ±15m 로 고르게 (교차로에서 OSM 선이 꺾인 곳 때문에 방향이 틀어지지 않게) */
  const polyDir = (p: Flat, s0: number, total: number) => {
    const a = polyAt(p, Math.max(0, s0 - 15)), b = polyAt(p, Math.min(total, s0 + 15));
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
    const c = polyAt(p, s0);
    return L > 1 ? { x: c.x, z: c.z, dx: dx / L, dz: dz / L } : c;
  };
  const placed: { x: number; z: number; fx: number; fz: number; drc: string; road: string; sx: number; sz: number; px: number; pz: number }[] = [];
  // A direction sign needs its own MOLIT record, including every printed destination.
  for (const gs of guides) {
    if(!gs.d.length||gs.d.some(d=>![1,2,3].includes(d[0])||!d.slice(1).some(Boolean)))continue;
    const dataCross = crossRoadOf(gs);
    // 1·2) (길 조각, 방향) 후보 점수
    let best: { ri: number; s: number; dir: number; sc: number } | null = null;
    roads.forEach(([kind, w, p, flags, name], ri) => {
      if ((!CAR.has(kind) && !BIG.has(kind)) || w < 6) return;
      const same = !!name && name === gs.road;
      const crossing = !!name && !!dataCross && name === dataCross && dataCross === gs.road;
      let acc = 0, bd = 1e9, bs = 0;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i], az = p[i + 1], vx = p[i + 2] - ax, vz = p[i + 3] - az, L2 = vx * vx + vz * vz, L = Math.sqrt(L2);
        if (L < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((gs.x - ax) * vx + (gs.z - az) * vz) / L2));
        const d = Math.hypot(gs.x - ax - vx * t, gs.z - az - vz * t);
        if (d < bd) { bd = d; bs = acc + t * L; }
        acc += L;
      }
      if (bd > (same ? 90 : 40)) return;
      const at0 = polyDir(p, bs, polyLen(p));
      for (const dir of (flags & 2) ? [1] : [1, -1]) {
        const fx = at0.dx * dir, fz = at0.dz * dir, rx = -fz, rz = fx;
        // 큰길(간선) 우선: 같은 이름의 골목(옆 이면도로)이 더 가까워도 간선 차로를 고름
        const big = BIG.has(kind) && w >= 10;
        let sc = -bd * 0.04 + (same && !crossing ? (big ? 3 : 0.8) : 0) + (crossing ? -3 : 0) + (big ? 1.2 : BIG.has(kind) ? 0.4 : 0) + (/_link$/.test(kind) ? -1 : 0);
        const side = (gs.x - at0.x) * rx + (gs.z - at0.z) * rz;
        if (Math.abs(side) > 1.5) sc += side > 0 ? 1.2 : -1.2;
        for (const d of gs.d) for (const n of [d[1], d[2], d[3]]) {
          const pl = findPlace(n); if (!pl) continue;
          const vx = pl[2] - at0.x, vz = pl[3] - at0.z, dl = Math.hypot(vx, vz); if (dl < 30 || dl > 8000) continue;
          const lat = (vx * rx + vz * rz) / dl, fwd = (vx * fx + vz * fz) / dl;
          if (d[0] === 3) sc += lat < -0.2 ? 2 : lat > 0.2 ? -2 : 0;
          else if (d[0] === 2) sc += lat > 0.2 ? 2 : lat < -0.2 ? -2 : 0;
          else sc += fwd > 0.3 ? 2 : fwd < -0.3 ? -2 : 0;
        }
        // 같은 주소(30m)·같은 길의 상·하행 짝: 반대 방향이어야 함 / 같은 방향 표지와 겹치지 않게
        for (const u of placed) {
          if (u.road !== gs.road || Math.hypot(u.sx - gs.x, u.sz - gs.z) > 30) continue;
          const same2 = u.fx * fx + u.fz * fz > 0.5;
          if (u.drc && gs.drc && u.drc !== gs.drc) sc += same2 ? -6 : 3;
        }
        if (!best || sc > best.sc) best = { ri, s: bs, dir, sc };
      }
    });
    if (!best) continue;
    const { ri, s: s0, dir } = best as { ri: number; s: number; dir: number; sc: number };
    const [, w, p] = roads[ri];
    const total = polyLen(p);
    // 3) 이 표지가 안내하는 교차로 J: 진행선(직선으로 늘린 것) 위 앞 170m · 뒤 150m 안에서 다른 찻길과 만나는 곳
    //    큰길과 만나는 곳을 먼저, 그다음 가까운 곳 (주소 좌표는 교차로를 지난 모퉁이 건물인 경우가 많음)
    const a0 = polyDir(p, s0, total);
    let fx = a0.dx * dir, fz = a0.dz * dir, rx = -fz, rz = fx;
    let jK = 1e9, jCost = 1e9, cross: string | null = null;
    for (let k = -200; k <= 170; k += 5) {
      const qx = a0.x + fx * k, qz = a0.z + fz * k;
      for (const [k2, w2, p2, , n2] of roads) {
        if (p2 === p || w2 < 6 || (!CAR.has(k2) && !BIG.has(k2)) || (n2 && n2 === roads[ri][4])) continue;
        let hit = false;
        for (let i = 0; i + 3 < p2.length && !hit; i += 2) {
          const ax = p2[i], az = p2[i + 1], vx = p2[i + 2] - ax, vz = p2[i + 3] - az, L2 = vx * vx + vz * vz; if (L2 < 1e-6) continue;
          // 진행선과 거의 나란한 길(같은 길의 다른 차로·옆길)은 교차로가 아님
          if (Math.abs((vx * fx + vz * fz) / Math.sqrt(L2)) > 0.8) continue;
          const t = Math.max(0, Math.min(1, ((qx - ax) * vx + (qz - az) * vz) / L2));
          hit = Math.hypot(qx - ax - vx * t, qz - az - vz * t) < w2 / 2 + 2;
        }
        if (!hit) continue;
        const bigX = k2 === 'trunk' || k2 === 'primary' || (BIG.has(k2) && w2 >= 12);
        // 큰길 연결로(primary_link 등): 큰길이 지하차도로 지나가는 교차로(양재역 등)는 지상에 연결로만 남음 → 큰 교차로로 침
        const bigLink = /^(trunk|primary)_link$/.test(k2);
        const cost = Math.abs(k) * (k < 0 ? 1.4 : 1) - (bigX ? 220 : bigLink ? 150 : w2 >= 9 ? 60 : 0) - (n2 ? 20 : 0);
        if (cost < jCost) { jCost = cost; jK = k; cross = n2 ?? null; }
      }
    }
    // 표지 자리: 자료의 좌표 그대로 (그 길 위로 내린 자리) — 예전처럼 '교차로 25m 앞'으로 옮기지 않음 (복제 원칙: 규칙 배치 금지)
    //  거리뷰 확인: 양재역 강남대로 표지는 자료 좌표 둘레(10번 104·149°)에 실제로 서 있음. 교차로 J 는 노선번호를 고르는 데만 씀
    const kSign = 0;
    void jK;
    // 직선으로 옮긴 자리를 같은 길(같은 이름, 같은 방향 차로)의 실제 선 위로 다시 붙임 (길이 굽은 곳에서 길 밖으로 나가지 않게)
    const at = { x: a0.x + fx * kSign, z: a0.z + fz * kSign };
    let wAt = w;
    {
      const nm = roads[ri][4], ox = at.x, oz = at.z;
      let bd = 40;
      for (const [k2, w2, p2, fl2, n2] of roads) {
        if (p2 !== p && (!nm || n2 !== nm)) continue;
        if (!CAR.has(k2) && !BIG.has(k2)) continue;
        for (let i = 0; i + 3 < p2.length; i += 2) {
          const ax = p2[i], az = p2[i + 1], vx = p2[i + 2] - ax, vz = p2[i + 3] - az, L2 = vx * vx + vz * vz; if (L2 < 1e-6) continue;
          const L = Math.sqrt(L2), cs = (vx * fx + vz * fz) / L;
          if ((fl2 & 2) ? cs < 0.8 : Math.abs(cs) < 0.8) continue;      // 일방이면 같은 방향 차로만
          const t = Math.max(0, Math.min(1, ((ox - ax) * vx + (oz - az) * vz) / L2));
          const qx = ax + vx * t, qz = az + vz * t, d = Math.hypot(ox - qx, oz - qz);
          if (d < bd) { bd = d; at.x = qx; at.z = qz; wAt = w2; }
        }
      }
    }
    // 같은 주소 상/하행 표지가 한 자리에 중첩되지 않도록 12 m 후퇴 분리 (구천면로 등 상/하 겹침 해소)
    const clash = placed.find((u) => Math.hypot(u.x - at.x, u.z - at.z) < 10);
    if (clash) {
      const sameDir = clash.fx * fx + clash.fz * fz > 0.5;
      if (sameDir && !signFixOf(gs.id)) continue;
      if (!sameDir && !signFixOf(gs.id)) {
        at.x -= fx * 12; at.z -= fz * 12;
      }
    }
    // 4) 기둥: 오른쪽 연석 뒤 — 거리뷰로 잰 기둥·면 방향(signFix.pole, faceBearing)이 있으면 그대로 (규칙 배치 안 함)
    let off = wAt / 2 + 0.3;
    if (fieldD) { for (let k = 0; k < 30; k++) { if (fieldD(at.x + rx * off, at.z + rz * off) > 0.25) break; off += 0.2; } off += 0.6; } else off += 0.9;
    let px = at.x + rx * off, pz = at.z + rz * off;
    const fixP = signFixOf(gs.id);
    const reviewed=fixP?undefined:reviewedApproach(gs.id,gs.x,gs.z);
    if(reviewed){
      ({px,pz,fx,fz}=reviewed);
      rx=-fz; rz=fx;
      off=reviewed.limit; wAt=reviewed.width;
    }
    let side = 1, fixArm = 0;
    if (fixP?.pole && fixP.faceBearing != null) {
      const fb = (fixP.faceBearing * Math.PI) / 180;
      fx = -Math.sin(fb); fz = Math.cos(fb); rx = -fz; rz = fx;            // 판 앞면(-f)이 faceBearing 을 봄
      px = fixP.pole[0]; pz = fixP.pole[1];
      const ux = fixP.x - px, uz = fixP.z - pz;
      side = ux * -rx + uz * -rz >= 0 ? 1 : -1;                              // 팔이 판 가운데 쪽으로
      fixArm = Math.hypot(ux, uz);
    }
    if (!fixP && placed.some((u) => Math.hypot(u.px - px, u.pz - pz) < 4.5)) continue;
    placed.push({ x: at.x, z: at.z, fx, fz, drc: gs.drc, road: gs.road, sx: gs.x, sz: gs.z, px, pz });
    const gy=postY?.(px,pz)??H(px,pz)+.26;
    const crossRoad=crossRoadOf(gs);
    // A matching route nearby is insufficient evidence for a printed shield.
    const rt:SignRoutes={on:routesOf?.[ri]??[],left:[],straight:[],right:[]};
    const st=guideSignTexture(gs,crossRoad);
    const mat = new THREE.MeshStandardMaterial({ map: st.tex, roughness: 0.44, metalness: 0.0, emissive: '#ffffff', emissiveMap: st.tex, emissiveIntensity: 0.08 });
    out.tex.push(st.tex); out.mats.push(mat);
    const PW = st.w, PH = st.h;
    const span=guideSpan(gs.id,PW,off,wAt,!reviewed&&!!(roads[ri][3]&2),px,pz,fx,fz,fixArm);
    const installed=gs.id===hospitalGuide, fitting=guideFitting(gs.id);
    const isTruss = !fitting && !gs.singleArm && PW > 3.5;
    const armY = 5.45 + PH + 0.15;                 // 판 아래 끝 5.45 m (4.8~5.3 m 차량신호등 가림 방지 + 4.5 m 차량통과 여유)
    const armLen=span.arm;
    // When the original board is wider than the lane group, the pole sits
    // behind the board. Carry the near hanger on a short reverse extension.
    const back=Math.max(0,PW*.32-span.centre+.13);
    const panelZ=span.toe<.26?.33:fitting?.twin?.20:.16;
    const grp = new THREE.Group();
    // 주 지주 + 하단 기초 볼트 플랜지 + 거셋 칼라
    const poleH = armY + (isTruss ? 0.55 : 0.40);
    grp.add(new THREE.Mesh(new THREE.CylinderGeometry(.18,.22,poleH+.4,18).translate(0,poleH/2-.2,0),s.metal));
    grp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.37, 0.05, 16).translate(0, 0.025, 0), s.metal));
    grp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.34, 14).translate(0, 0.22, 0), s.metal));
    // 가로팔: 광폭(PW > 3.5 m)은 한국 표준 2단 트러스 팔(상·하 현 + 대각 사재), 일반폭은 단관 팔
    if (isTruss) {
      const yTop = armY + 0.24, yBot = armY - 0.34;
      grp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.10, armLen, 10).rotateZ(Math.PI / 2).translate((-armLen / 2) * side, yTop, 0), s.metal));
      grp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.10, armLen, 10).rotateZ(Math.PI / 2).translate((-armLen / 2) * side, yBot, 0), s.metal));
      const bays = Math.max(3, Math.round(armLen / 1.35));
      const bw = armLen / bays, bh = yTop - yBot;
      const diagLen = Math.hypot(bw, bh), diagAng = Math.atan2(bh, bw);
      for (let b = 0; b < bays; b++) {
        const bx0 = -(b + 0.5) * bw * side;
        const dirD = (b % 2 === 0 ? 1 : -1) * side;
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, diagLen, 6), s.metal);
        strut.position.set(bx0, (yTop + yBot) * 0.5, 0);
        strut.rotation.z = dirD * (Math.PI / 2 - diagAng);
        grp.add(strut);
      }
      // 지주 접합 클램프 칼라
      grp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, bh + 0.28, 12).translate(0, (yTop + yBot) * 0.5, 0), s.metal));
    } else if(fitting?.twin){
      const mid=armY-.15-PH*.5;
      for(const y of [mid-PH*.28,mid+PH*.28]){
        grp.add(new THREE.Mesh(new THREE.CylinderGeometry(.09,.12,armLen,14)
          .rotateZ(Math.PI/2).translate(-armLen/2,y,0),s.metal));
        grp.add(new THREE.Mesh(new THREE.CylinderGeometry(.23,.23,.28,16).translate(0,y,0),s.metal));
      }
      if(span.toe>.45)grp.add(new THREE.Mesh(new THREE.CylinderGeometry(.043,.043,PH*.56,10)
        .translate(-span.toe*.6,mid,0),s.metal));
    } else {
      grp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.12, armLen, 10).rotateZ(Math.PI / 2).translate((-armLen / 2) * side, armY, 0), s.metal));
      grp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.36, 12).translate(0, armY, 0), s.metal));
    }
    if(back>0){
      for(const y of (isTruss?[armY+.24,armY-.34]:[armY])){
        const r=isTruss?.10:.12;
        grp.add(new THREE.Mesh(new THREE.CylinderGeometry(r,r,back,12)
          .rotateZ(Math.PI/2).translate(back*.5*side,y,0),s.metal));
      }
    }
    const cx = -span.centre*side;
    const panelY = armY - 0.15 - PH / 2;
    // A형 분할판: 실제 3D 개별 둥근 판 + 공기 틈 + 후면 알루미늄 보강 C채널 2줄 / B형: 단일 둥근 3D 판
    const panelHolder = new THREE.Group();
    panelHolder.position.set(cx, panelY, panelZ);
    panelHolder.userData.guidePanel = { width: PW, height: PH };
    if (st.splits && st.splits.length > 1) {
      for (const sp of st.splits) {
        const sw = sp.x1 - sp.x0;
        const sxLocal = (sp.x0 + sp.x1) * 0.5 - PW * 0.5;
        const piece = makeRoundedPanel(sw, PH, st.radius, 0.055, mat, sp.u0, sp.u1);
        piece.position.set(sxLocal, 0, 0);
        panelHolder.add(piece);
      }
      // 후면 수평 보강 레일 2줄 (분할판 사이 틈 뒤로 실제 알루미늄 채널이 보임)
      for (const ry of [-PH * 0.26, PH * 0.26]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(PW - 0.24, 0.055, 0.045), s.metal);
        rail.position.set(0, ry, -0.052);
        panelHolder.add(rail);
      }
    } else {
      panelHolder.add(makeRoundedPanel(PW, PH, st.radius, 0.055, mat, 0, 1));
      for (const ry of [-PH * 0.26, PH * 0.26]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(PW - 0.24, 0.05, 0.04), s.metal);
        rail.position.set(0, ry, -0.048);
        panelHolder.add(rail);
      }
    }
    grp.add(panelHolder);
    if(installed) {
      // The tube, diagonal knee, bolted connection and eight circular straps
      // are legible in both references. One merged galvanised-steel mesh.
      const parts:THREE.BufferGeometry[]=[];
      const band=(x:number,r:number,w:number)=>{
        parts.push(new THREE.CylinderGeometry(r,r,w,18).rotateZ(Math.PI/2).translate(x,armY,0));
      };
      const box=(x:number,y:number,z:number,w:number,h:number,d:number)=>{
        parts.push(new THREE.BoxGeometry(w,h,d).translate(x,y,z));
      };
      band(-armLen+.052,.123,.097);
      for(let i=0;i<8;i++){
        const x=cx+PW*(i-3.5)*.123;
        band(x,.123-i*.0025,.042);
        box(x,armY-.143,.047,.052,.147,.136);
        box(x,armY-.153,.112,.096,.026,.047);
      }
      const knee=Math.min(1.03,Math.max(.34,span.toe-.2));
      parts.push(new THREE.CylinderGeometry(.062,.075,knee*Math.SQRT2,14)
        .rotateZ(Math.PI/4).translate(-.1-knee/2,armY-knee/2,0));
      band(-.343,.172,.055);
      for(const y of [-.143,.143]){
        box(-.25,armY+y,0,.29,.025,.38);
        for(const z of [-.146,.146])box(-.365,armY+y,z,.047,.058,.044);
      }
      const detail=new THREE.Mesh(mergeGeometries(parts)!,s.metal);
      detail.name='district-guide/eungam-25';
      grp.add(detail);
      for(const part of parts)part.dispose();
    } else if(fitting?.twin){
      for(const side of [-1,1])grp.add(new THREE.Mesh(new THREE.BoxGeometry(.07,PH*.64,.065)
        .translate(cx+side*PW*.32,panelY,panelZ-.079),s.metal));
    } else for (const bx of [cx - PW * 0.32, cx + PW * 0.32]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(.06,isTruss?.65:.32,panelZ-.02),s.metal);
      b.position.set(bx,armY-.12,(panelZ-.02)*.5);
      grp.add(b);
    }
    // A cap needs legible wording in that installation's record.
    const legend=gs.place??fitting?.cap;
    if(legend){
      const pt=plateTexture(legend),x=cx+(fitting?.right?1:-1)*PW*(installed?.31:.307);
      const pm=new THREE.MeshStandardMaterial({map:pt.tex,roughness:.44});
      out.tex.push(pt.tex);out.mats.push(pm);
      const cap=makeRoundedPanel(pt.w,pt.h,pt.radius,.045,pm,0,1);
      if(installed)cap.scale.set(PW*.335/pt.w,.55/pt.h,1);
      else if(fitting?.cap)cap.scale.set(PW*.256/pt.w,.51/pt.h,1);
      cap.position.set(x,armY+.16+pt.h*cap.scale.y/2,panelZ);
      grp.add(cap);
      for(const side of [-1,1])grp.add(new THREE.Mesh(new THREE.BoxGeometry(.049,.246,panelZ-.02)
        .translate(x+side*pt.w*cap.scale.x*.28,armY+.098,(panelZ-.02)*.5),s.metal));
    }
    grp.userData.guide = { legend, span, jK: jK < 1e8 ? jK : null, kSign, routes: rt, layout: gs.layout, id: gs.id, road: gs.road, cross, crossRoad, score: +(best as { sc: number }).sc.toFixed(1), pw: PW, ph: PH };
    grp.matrixAutoUpdate = false;
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(rx, 0, rz), up, new THREE.Vector3(-fx, 0, -fz));
    m.setPosition(px, gy, pz);
    grp.matrix.copy(m);
    grp.traverse((o) => { o.castShadow = true; trafficMesh(o); });
    out.objs.push(grp);
  }
  return out;
}
