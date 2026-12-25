/**
 * 서울 수관. WRI & Meta CHM (CC BY 4.0, Maxar)에서 얻은 꼭짓점과 연결된 수관의
 * 대표점이다. 도로 가로수 조사점이나 개별 수종을 뜻하지 않는다. 임상도는 임분 단위.
 * 자료 생성과 검증은 scripts/seoul/city-review/canopy*.py 참고.
 */
import type { Group, Mesh } from 'three';
import { formAsset, treeField, type FieldTree } from './treeModels';

export interface Crown {
  x: number; z: number;
  h: number; r: number;   // CHM 꼭대기 높이, 연속 수관에서 추정한 반경 (m)
  form: number; stand: number; // 0 미분류·혼효, 1 상록침엽, 2 낙엽침엽, 3 활엽 / 임분고 (m, 0 = 없음)
  low?: boolean;
  shoulder: boolean;     // 연속 수관의 대표점. false = 평활한 CHM의 국소 최댓값
}
const BASE = '/seoul-canopy/';
const cells = 5, chunk = 200, tile = cells * chunk;
type Index = { key: string; names: Set<string> };
let index: Promise<Index> | undefined;
const cache = new Map<string, Promise<Crown[][]>>();
let loaded = 0, errors = 0;

async function manifest(): Promise<Index> {
  const res = await fetch(BASE + 'index.json');
  if (!res.ok) throw new Error('canopy index ' + res.status);
  const m = await res.json();
  if (m.version !== 1 || m.tile !== tile || !/^[0-9a-f]{12}$/.test(m.key) || !Array.isArray(m.tiles)) throw new Error('canopy index format');
  return { key: m.key, names: new Set<string>(m.tiles) };
}

/** SCV1. 1km 한 파일을 200m 청크 25개로 나눈다. 음수 경계도 한 청크에만 귀속. */
export function decodeCrowns(data: ArrayBuffer, i: number, j: number): Crown[][] {
  const dv = new DataView(data);
  if (dv.byteLength < 16 || dv.getUint32(0) !== 0x53435631 ||
    dv.getInt32(4, true) !== i || dv.getInt32(8, true) !== j ||
    dv.getUint32(12, true) * 8 + 16 !== dv.byteLength) throw new Error('SCV1 header');
  const buckets: Crown[][] = Array.from({ length: cells * cells }, () => []);
  for (let k = 16; k < dv.byteLength; k += 8) {
    const dx = dv.getUint16(k, true), dz = dv.getUint16(k + 2, true);
    const h = dv.getUint8(k + 4), r = dv.getUint8(k + 5) / 10, flags = dv.getUint8(k + 6);
    const form = flags & 127, stand = dv.getUint8(k + 7);
    if (dx >= tile || dz >= tile || h < 3 || h > 40 || r < 1 || r > 5.5 || form > 3) throw new Error('SCV1 record');
    buckets[Math.floor(dx / chunk) + cells * Math.floor(dz / chunk)].push({
      x: i * tile + dx + .5, z: j * tile + dz + .5, h, r, form, stand, shoulder: (flags & 128) !== 0
    });
  }
  return buckets;
}

async function readTile(i: number, j: number, url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('canopy tile ' + res.status);
  let data = await res.arrayBuffer();
  const b = new Uint8Array(data);
  if (b[0] === 31 && b[1] === 139) {
    data = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  const a = decodeCrowns(data, i, j);
  loaded++;
  return a;
}

export async function canopyIn(ci: number, cj: number): Promise<Crown[]> {
  const i = Math.floor(ci / cells), j = Math.floor(cj / cells);
  const name = i + '_' + j;
  try {
    const m = await (index ??= manifest().catch(e => { index = undefined; throw e; }));
    if (!m.names.has(name)) return [];
    let p = cache.get(name);
    if (p) cache.delete(name);
    else p = readTile(i, j, BASE + m.key + '/' + name + '.bin');
    cache.set(name, p);
    if (cache.size > 32) cache.delete(cache.keys().next().value!);
    return (await p)[ci - i * cells + (cj - j * cells) * cells];
  } catch (error) {
    cache.delete(name);
    if (++errors <= 3) console.warn('canopy', name, error);
    return []; // 자료 누락 시 그 자리를 임의로 채우지 않는다.
  }
}

let low:Promise<Record<string,number[]>>|undefined;
/** Separate short peaks on surveyed grass. They do not identify a species. */
export async function coverIn(i:number,j:number):Promise<Crown[]> {
  low??=fetch('/seoul-cover/low.json').then(async r=>{
    if(!r.ok)throw Error('low cover');
    return await r.json() as Record<string,number[]>;
  }).catch(()=>{errors++;return {};});
  const [main,patches]=await Promise.all([canopyIn(i,j),low]);
  const patch=patches[i+','+j];
  if(!patch)return main;
  const result=main.slice();
  for(let n=0;n<patch.length;n+=3)result.push({x:patch[n],z:patch[n+1],h:patch[n+2],
    r:1.12,form:0,stand:0,shoulder:false,low:true});
  return result;
}
export function canopyStatus() { return { loaded, errors, cached: cache.size }; }

/** 사면의 수간도 화면에 표시한 삼각망의 대각선을 따라 정확히 붙인다. */
function ground(g: Group, H: (x: number, z: number) => number) {
  const earth = g.children.find(o => o.name === 'land-earth') as Mesh | undefined;
  const p = earth?.geometry.getAttribute('position');
  if (!p || p.count !== 81 * 81) return H;
  const x0 = p.getX(0), z0 = p.getZ(0);
  return (x: number, z: number) => {
    const xi = (x - x0) / 2.5, zi = (z - z0) / 2.5;
    if (xi < 0 || zi < 0 || xi >= 80 || zi >= 80) return H(x,z);
    const i = Math.floor(xi), j = Math.floor(zi), q = j * 81 + i;
    const u = xi - i, v = zi - j;
    const A = p.getY(q), B = p.getY(q+1), C = p.getY(q+81), D = p.getY(q+82);
    return u + v <= 1 ? A + (B-A)*u + (C-A)*v : D + (C-D)*(1-u) + (B-D)*(1-v);
  };
}

/** 건물·교통·실측 가로수·복제 구역과 충돌하는 지점은 제외하고, 남은 점은 이동하지 않는다. */
export function canopyField(g: Group, crowns: Crown[], H: (x: number, z: number) => number,
  blocked: (x: number, z: number, radius: number) => boolean): number {
  const byForm: Record<string, FieldTree[]> = {};
  const y = ground(g, H);
  const counts = { candidates: crowns.length, rejected: 0, planted: 0, crests: 0, shoulders: 0, forest: 0, low: 0 };
  for (const t of crowns) {
    const { x, z, r } = t;
    if (blocked(x, z, r)) { counts.rejected++; continue; }
    // 숲 높이를 평활한 저해상도 수관에 맞춰 지나치게 깎지 않는다.
    // 임분고와 6m 넘게 어긋나거나 작은 임분에서는 원래 픽셀을 유지.
    const h = t.stand > t.h && t.stand <= t.h + 6 ? t.stand : t.h;
    const cw = Math.min(2 * r, (t.form === 1 ? .69 : t.form === 2 ? .46 : 1) * h);
    // 미분류에는 넓은 수관 형태만 빌린다. 조사된 수종을 덮어쓰지 않는다.
    const model = t.form === 1 ? 'pine' : t.form === 2 ? 'metasequoia' : 'zelkova';
    const asset = formAsset(model, x, z);
    const ry = Math.atan2(Math.sin(x * 31.761 + z * 7.207), Math.cos(z * 17.367 - x * 23.109));
    (byForm[asset] ??= []).push({ x, y: y(x, z) - .16, z, h: h + .16, cw, ry });
    counts.planted++;
    if (t.low) counts.low++; else if (t.shoulder) counts.shoulders++; else counts.crests++;
    if (t.stand) counts.forest++;
  }
  for (const [asset, list] of Object.entries(byForm)) {
    const grove = treeField(asset, list, { tiers: [{ lod: 1, r: 42, max: 12 }], shadow: false });
    grove.name = 'land-grove';
    g.add(grove);
  }
  g.userData.canopy = counts;
  return counts.planted;
}
