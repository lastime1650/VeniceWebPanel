// 서울 + 근교 맵의 공통 설정: 범위, 원점(송파 가운데 — 기존 좌표 그대로), 큰 조각(타일) 나누기
//  큰 조각: 4km × 4km. 조각마다 따로 만들고(메모리 절약), 결과 칸(200m)만 모아 한 파일에 담는다.
//  조각 경계에 걸친 건물·길은 여유(MARGIN) 안쪽의 모든 조각에 넣고, 실제로 내보내는 건 자기 조각 안의 칸만.
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', '..');
export const OUT_DIR = path.join(ROOT, 'data', 'seoul', 'region');
// 서울 전체 + 붙어 있는 근교 (고양·의정부·구리·남양주 서쪽·하남·성남·과천·안양·광명·부천·김포 일부)
export const BBOX = { S: 37.33, W: 126.76, N: 37.77, E: 127.25 };
export const ORIGIN = { lat: 37.5025, lon: 127.115 };
export const CHUNK = 200;
export const TILE = 4000;
export const MARGIN = 150;
const KX = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
const KZ = 110574;
export const proj = (lat, lon) => [(lon - ORIGIN.lon) * KX, -(lat - ORIGIN.lat) * KZ];
export const inBBox = (lat, lon, m = 0) => lat >= BBOX.S - m && lat <= BBOX.N + m && lon >= BBOX.W - m && lon <= BBOX.E + m;
export const tileKey = (tx, tz) => `${tx}_${tz}`;
/** 미터 상자 [x0,z0,x1,z1]에 (여유 포함) 닿는 조각들 */
export function tilesFor(x0, z0, x1, z1, margin = MARGIN) {
  const out = [];
  for (let i = Math.floor((x0 - margin) / TILE); i <= Math.floor((x1 + margin) / TILE); i++) {
    for (let j = Math.floor((z0 - margin) / TILE); j <= Math.floor((z1 + margin) / TILE); j++) out.push(tileKey(i, j));
  }
  return out;
}
