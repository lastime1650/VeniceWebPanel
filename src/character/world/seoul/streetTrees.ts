import { inCut } from './cuts';
import { replicaList, replicasReady } from './replica';
// 실제 가로수 (서울시 가로수 위치정보, 서울 열린데이터광장 OA-23040 2026 → scripts/seoul/trees-tiles.mjs → public/seoul-trees)
//  · 서울 안 칸은 이 자료의 나무만 (규칙으로 10m 마다 심던 가로수 대신) — 자리·수종 그대로
//  · 자료 조각이 없는 곳(서울 밖)은 null → 호출하는 쪽이 정함
export interface DataTree { x: number; z: number; sp: string }
interface Index { tile: number; species: string[]; tiles: string[] }
let index: Promise<{ idx: Index; set: Set<string> } | null> | null = null;
const tileCache = new Map<string, Promise<number[] | null>>();

function loadIndex() {
  index ??= fetch('/seoul-trees/index.json').then((r) => (r.ok ? r.json() : null)).then((idx: Index | null) => (idx ? { idx, set: new Set(idx.tiles) } : null)).catch(() => null);
  return index;
}
function tile(key: string) {
  let p = tileCache.get(key);
  if (!p) { p = fetch(`/seoul-trees/${key}.json`).then((r) => (r.ok ? r.json() : null)).then((j) => j?.t ?? null).catch(() => null); tileCache.set(key, p); }
  return p;
}
/** 사각형 안 가로수 (자료가 닿지 않는 곳이면 null) */
export async function treesIn(x0: number, z0: number, x1: number, z1: number): Promise<DataTree[] | null> {
  const ix = await loadIndex();
  if (!ix) return null;
  const T = ix.idx.tile, keys: string[] = [];
  for (let i = Math.floor(x0 / T); i <= Math.floor(x1 / T); i++) for (let j = Math.floor(z0 / T); j <= Math.floor(z1 / T); j++) keys.push(`${i}_${j}`);
  if (!keys.some((k) => ix.set.has(k))) return null;      // 서울 밖
  // 복제 구역에서 사진으로 잰 나무(objects kind 'tree', replaces)가 있는 자리의 자료 나무는 뺌 (그 나무를 잰 크기로 대신 세움)
  await replicasReady();
  const own: number[][] = [];
  for (const a of replicaList()) for (const o of a.objects) if ((o.kind === 'tree' && o.replaces) || o.kind === 'treeGone') own.push([o.x, o.z]);   // treeGone: 자료엔 있으나 사진엔 없는 나무
  const replaced = (x: number, z: number) => own.some(([ox, oz]) => Math.hypot(x - ox, z - oz) < 1.5);
  const out: DataTree[] = [];
  for (const k of keys) {
    if (!ix.set.has(k)) continue;
    const t = await tile(k);
    if (!t) continue;
    for (let n = 0; n < t.length; n += 3) {
      const x = t[n], z = t[n + 1];
      if (x >= x0 && x < x1 && z >= z0 && z < z1 && !inCut(x, z) && !replaced(x, z)) out.push({ x, z, sp: ix.idx.species[t[n + 2]] });
    }
  }
  return out;
}

/**
 * 수종 → 나무 모양 (trees.ts KINDS): 0 느티나무형(넓게 퍼짐), 1 은행나무형(위로 길쭉), 2 버즘나무형(크고 둥긂),
 * 3 작은 나무(옥상), 7 꽃나무형(벚·이팝·단풍 …), 4 소나무, 5 메타세쿼이아(아주 길쭉), 6 칠엽수형(둥글고 빽빽)
 */
export function treeKindOf(sp: string): number {
  if (/은행/.test(sp)) return 1;
  if (/버즘|플라타너스/.test(sp)) return 2;
  if (/메타세쿼이아|낙우송|측백|향나무|주목/.test(sp)) return 5;
  if (/소나무|반송|잣나무|곰솔|스트로브/.test(sp)) return 4;
  if (/칠엽수|마로니에/.test(sp)) return 6;
  if (/벚|이팝|단풍|복자기|산딸|배롱|라일락|무궁화|산수유|매실|꽃사과|살구|모감주|자귀|목련|산사|노각/.test(sp)) return 7;
  return 0;   // 느티나무·회화나무·팽나무·대왕참나무·튤립나무·공분·기타
}
