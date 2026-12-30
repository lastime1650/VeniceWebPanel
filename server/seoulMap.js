// 실제 서울 맵 (VRM Full-Duplex) — OpenStreetMap 원자료 → 200m 칸(청크)으로 나눈 가벼운 데이터
//  캐릭터가 실제 송파구 길을 걷는다. 화면(폰)은 캐릭터 주변 몇 칸만 받아서 그리고, 지나간 칸은 버린다.
//  · 좌표: 원점(송파 가운데) 기준 미터. x = 동쪽, z = 남쪽 (three.js에서 −z가 북쪽), y = 위
//  · 원자료: data/seoul/osm-songpa.json (scripts/seoul/fetch-osm.mjs), 지형: data/seoul/terrain (fetch-terrain.mjs)
//  · 출처: © OpenStreetMap contributors (ODbL), 지형 AWS Terrain Tiles — 화면에 표시
//
//   GET  /api/seoul/meta                       원점·칸 크기·범위·출처·키 등록 여부
//   GET  /api/seoul/chunk?cx=&cz=              한 칸 (건물·길·면·선·장소·나무)
//   GET  /api/seoul/terrain/:z/:x/:y.png       지형 높이 타일 (terrarium)
//   GET  /api/seoul/search?q=&x=&z=            장소 이름 찾기 (가까운 순 가산)
//   GET  /api/seoul/route?fx=&fz=&tx=&tz=      걸어서 가는 길 (길 그래프 A*)
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { DATA_DIR } from './config.js';

const DIR = path.join(DATA_DIR, 'seoul');
const SRC = path.join(DIR, 'osm-songpa.json');
export const ORIGIN = { lat: 37.5025, lon: 127.115 };
export const CHUNK = 200;
const KX = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
const KZ = 110574;
const proj = (lat, lon) => [(lon - ORIGIN.lon) * KX, -(lat - ORIGIN.lat) * KZ];
const r1 = (v) => Math.round(v * 10) / 10;

// ── 길 폭 (m): 차로 수가 있으면 그걸로
const ROAD_W = {
  motorway: 22, trunk: 20, primary: 18, secondary: 14, tertiary: 10, unclassified: 7, residential: 6.5, living_street: 5,
  service: 4.5, motorway_link: 7, trunk_link: 7, primary_link: 7, secondary_link: 6, tertiary_link: 6,
  pedestrian: 6, footway: 2.4, path: 2, cycleway: 2.2, steps: 2.4, track: 3, corridor: 2,
};
const CAR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
// 걷는 길 그래프의 비용 배율 (차만 다니는 길은 제외, 큰길은 인도로 걷지만 약간 덜 선호)
const WALK_COST = { motorway: 0, motorway_link: 0, trunk: 2.5, trunk_link: 2.5, primary: 1.3, secondary: 1.15, tertiary: 1.05, footway: 0.9, pedestrian: 0.9, path: 0.95, steps: 1.4, cycleway: 1.1, corridor: 1 };

function areaKind(t) {
  if (t.natural === 'water' || t.waterway === 'riverbank' || t.water || t.landuse === 'reservoir' || t.landuse === 'basin') return 'water';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'forest';
  if (t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'grass' || t.landuse === 'recreation_ground' || t.natural === 'grassland' || t.landuse === 'meadow' || t.leisure === 'golf_course') return 'park';
  if (t.leisure === 'pitch' || t.leisure === 'track' || t.leisure === 'stadium' && !t.building) return 'pitch';
  if (t.leisure === 'playground') return 'playground';
  if (t.amenity === 'parking' && !t.building) return 'parking';
  if (t.natural === 'sand' || t.natural === 'beach') return 'sand';
  if (t.highway === 'pedestrian' || t.place === 'square' || t.amenity === 'marketplace') return 'plaza';
  if (t.landuse === 'cemetery') return 'park';
  if (t.amenity === 'school' || t.amenity === 'university' || t.amenity === 'kindergarten' || t.amenity === 'college') return 'school';
  if (t.landuse === 'residential' || t.landuse === 'apartments') return 'residential';
  if (t.landuse === 'commercial' || t.landuse === 'retail') return 'commercial';
  if (t.landuse === 'construction' || t.landuse === 'brownfield') return 'construction';
  return null;
}
// 면 그리는 순서 (뒤에 오는 게 위)
const AREA_ORDER = ['residential', 'commercial', 'school', 'construction', 'parking', 'plaza', 'park', 'forest', 'pitch', 'playground', 'sand', 'water'];

function buildingHeight(t) {
  const num = (v) => { const n = parseFloat(String(v || '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
  const h = num(t.height) ?? num(t['building:height']);
  const lv = num(t['building:levels']);
  const roofLv = num(t['roof:levels']) || 0;
  const minH = num(t.min_height) ?? (num(t['building:min_level']) != null ? num(t['building:min_level']) * 3.1 : 0);
  if (h != null) return { h: Math.max(2.5, h), minH, levels: lv, guessed: false };
  if (lv != null) return { h: Math.max(2.5, (lv + roofLv) * 3.1 + 0.6), minH, levels: lv, guessed: false };
  const b = t.building;
  const d = b === 'apartments' ? 45 : b === 'house' || b === 'detached' || b === 'hut' || b === 'shed' || b === 'garage' || b === 'garages' ? 6 : b === 'school' || b === 'university' ? 16 : b === 'commercial' || b === 'retail' || b === 'office' ? 14 : b === 'church' ? 14 : b === 'roof' ? 4 : b === 'kiosk' ? 3 : 10;
  return { h: d, minH, levels: null, guessed: true };
}

/** 여러 길(way)을 이어 닫힌 고리들로 (멀티폴리곤 관계) */
function joinRings(parts) {
  const rings = [];
  const left = parts.map((p) => p.slice()).filter((p) => p.length >= 2);
  const same = (a, b) => Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05;
  while (left.length) {
    let cur = left.shift();
    let guard = 0;
    while (!same(cur[0], cur[cur.length - 1]) && guard++ < 500) {
      const end = cur[cur.length - 1];
      const i = left.findIndex((p) => same(p[0], end) || same(p[p.length - 1], end));
      if (i < 0) break;
      const p = left.splice(i, 1)[0];
      cur = cur.concat(same(p[0], end) ? p.slice(1) : p.reverse().slice(1));
    }
    if (cur.length >= 4) rings.push(cur);
  }
  return rings;
}

/** 고리를 사각형(칸)에 맞춰 자름 (Sutherland–Hodgman) */
function clipRing(ring, x0, z0, x1, z1) {
  let out = ring;
  const edges = [
    [(p) => p[0] >= x0, (a, b) => { const t = (x0 - a[0]) / (b[0] - a[0]); return [x0, a[1] + t * (b[1] - a[1])]; }],
    [(p) => p[0] <= x1, (a, b) => { const t = (x1 - a[0]) / (b[0] - a[0]); return [x1, a[1] + t * (b[1] - a[1])]; }],
    [(p) => p[1] >= z0, (a, b) => { const t = (z0 - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), z0]; }],
    [(p) => p[1] <= z1, (a, b) => { const t = (z1 - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), z1]; }],
  ];
  for (const [inside, cut] of edges) {
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i], b = src[(i + 1) % src.length];
      const ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) out.push(cut(a, b));
    }
    if (out.length < 3) return null;
  }
  return out;
}

const bboxOf = (pts) => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, z] of pts) { if (x < a) a = x; if (z < b) b = z; if (x > c) c = x; if (z > d) d = z; }
  return [a, b, c, d];
};
const centroid = (pts) => { let x = 0, z = 0; for (const p of pts) { x += p[0]; z += p[1]; } return [x / pts.length, z / pts.length]; };
const flat = (pts) => { const o = new Array(pts.length * 2); pts.forEach((p, i) => { o[i * 2] = r1(p[0]); o[i * 2 + 1] = r1(p[1]); }); return o; };
const ck = (x, z) => `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;

let state = null; // { chunks: Map, places: [], graph, bounds, counts, builtMs, osmTime }

// ── 브이월드 GIS건물통합정보 (건축물대장 층수·용도) — data/seoul/vworld-songpa.json (scripts/seoul/extract-vworld.mjs)
const VW_SRC = path.join(DIR, 'vworld-songpa.json');
// 주용도 → 지도 건물 종류 (벽 사진 고르기·높이 추정에 씀)
const VW_KIND = {
  공동주택: 'apartments', 단독주택: 'house', 제1종근린생활시설: 'retail', 제2종근린생활시설: 'retail', 근린생활시설: 'retail',
  업무시설: 'office', 판매시설: 'commercial', 교육연구시설: 'school', 종교시설: 'church', 공장: 'industrial', 창고시설: 'warehouse',
  숙박시설: 'hotel', 의료시설: 'hospital', 노유자시설: 'social', 문화및집회시설: 'civic', 운동시설: 'sports', 자동차관련시설: 'garage',
  '위험물저장및처리시설': 'industrial', 방송통신시설: 'office', 교정및군사시설: 'civic', 관광휴게시설: 'civic',
};
// 층 높이 (m): 아파트 2.9, 주택 3.0, 근생 3.5, 사무 3.9, 판매 4.5 …
const VW_FLOOR_H = { apartments: 2.9, villa: 2.9, house: 3.0, retail: 3.5, office: 3.9, commercial: 4.5, school: 3.8, hospital: 4, hotel: 3.4, industrial: 5, warehouse: 5.5 };
const vwKind = (b) => {
  const k = VW_KIND[b.use];
  if (k === 'apartments' && b.fl > 0 && b.fl <= 5) return 'villa'; // 다세대·연립 (빌라)
  return k || null;
};
const vwHeight = (kind, fl) => fl * (VW_FLOOR_H[kind] ?? 3.4) + (kind === 'apartments' ? 3 : 1); // + 옥탑·난간
const ringArea = (r) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return Math.abs(s / 2); };
const pipR = (r, x, z) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };

/**
 * 지도(OSM) 건물에 건축물대장 층수·용도를 붙이고, 지도에 없는 건물은 브이월드 외곽선으로 더한다.
 *  · 짝 찾기: 브이월드 건물의 중심이 지도 건물 안에 있거나, 지도 건물의 중심이 브이월드 건물 안에 있으면 같은 건물
 *    (여럿이면 층수 있는 것 중 가장 넓은 것)
 *  · 높이: 지도에 높이·층수가 적혀 있으면 그대로, 아니면 대장 층수 × 용도별 층 높이
 *  · 종류: 지도가 그냥 'yes'면 대장 용도로 (아파트·빌라·주택·근생·사무 …)
 *  · 2020년 이후 사용승인된 건물은 더하지 않음 (2010년대 서울)
 */
function mergeVworld(osmB, C, bRings, places, counts, vw, keep) {
  if (!vw?.length) return;
  const t0 = Date.now();
  const G = 50, grid = new Map();
  const list = [];
  for (const b of vw) {
    const flatR = b.r[0];
    if (!flatR || flatR.length < 8) continue;
    const pts = [];
    for (let i = 0; i < flatR.length; i += 2) pts.push(proj(flatR[i], flatR[i + 1]));
    if (pts.length > 3 && Math.abs(pts[0][0] - pts[pts.length - 1][0]) < 0.01 && Math.abs(pts[0][1] - pts[pts.length - 1][1]) < 0.01) pts.pop();
    const o = { b, pts, bb: bboxOf(pts), c: centroid(pts), area: ringArea(pts), used: false };
    list.push(o);
    const [a, bb, c, d] = o.bb;
    for (let i = Math.floor(a / G); i <= Math.floor(c / G); i++) for (let j = Math.floor(bb / G); j <= Math.floor(d / G); j++) {
      const k = i + ',' + j;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(o);
    }
  }
  const near = (bb) => {
    const out = new Set();
    for (let i = Math.floor(bb[0] / G); i <= Math.floor(bb[2] / G); i++) for (let j = Math.floor(bb[1] / G); j <= Math.floor(bb[3] / G); j++) for (const o of grid.get(i + ',' + j) || []) out.add(o);
    return out;
  };
  const inBB = (bb, x, z) => x > bb[0] && x < bb[2] && z > bb[1] && z < bb[3];
  let matched = 0, heightFromVw = 0, kindFromVw = 0;
  const named = new Set(places.map((p) => p.name));
  for (const ob of osmB) {
    const bb = bboxOf(ob.pts), oc = centroid(ob.pts);
    let best = null;
    for (const o of near(bb)) {
      const hit = (inBB(bb, o.c[0], o.c[1]) && pipR(ob.pts, o.c[0], o.c[1])) || (inBB(o.bb, oc[0], oc[1]) && pipR(o.pts, oc[0], oc[1]));
      if (!hit) continue;
      o.used = true;
      const score = (o.b.fl > 0 ? 1e7 : 0) + o.area;
      if (!best || score > best.score) best = { o, score };
    }
    if (!best) continue;
    matched++;
    const b = best.o.b, rec = ob.rec;
    const kind = vwKind(b);
    if (kind && (rec[3] === 'yes' || rec[3] === 'building')) { rec[3] = kind; kindFromVw++; }
    if (ob.guessed && b.fl > 0) {
      rec[1] = r1(Math.max(rec[2] + 2.5, vwHeight(kind ?? rec[3], b.fl)));
      rec[6] = b.fl;
      heightFromVw++;
      counts.guessedHeight--;
    }
    if (!rec[4] && b.nm) {
      rec[4] = b.dong && !b.nm.includes(b.dong) ? `${b.nm} ${b.dong}` : b.nm;
      if ((rec[3] === 'apartments' || b.fl >= 5) && !named.has(b.nm) && keep(oc[0], oc[1])) { named.add(b.nm); places.push({ name: b.nm, kind: `building:${rec[3]}`, x: r1(oc[0]), z: r1(oc[1]) }); }
    }
    rec[7] = +String(b.ymd).slice(0, 4) || null; // 사용승인 연도
    rec[8] = b.use || null; // 대장 주용도
  }
  // 지도에 없는 건물 더하기
  let added = 0, addedGuess = 0;
  for (const o of list) {
    if (o.used || o.area < 12) continue;
    const b = o.b;
    const year = +String(b.ymd).slice(0, 4) || null;
    if (year && year >= 2020) continue;
    const kind = vwKind(b);
    let h;
    if (b.fl > 0) h = vwHeight(kind, b.fl);
    else { h = o.area < 40 ? 3 : 7; addedGuess++; } // 대장 없는 작은 건물: 창고·주택 정도
    const name = b.nm ? (b.dong && !b.nm.includes(b.dong) ? `${b.nm} ${b.dong}` : b.nm) : null;
    C(ck(o.c[0], o.c[1])).b.push([flat(o.pts), r1(h), 0, kind || 'yes', name, null, b.fl || null, year, b.use || null]);
    bRings.push(o.pts);
    added++;
    // 이름 찾기: 단지·건물 이름은 한 번만 (동마다 넣으면 너무 많음)
    if (b.nm && (kind === 'apartments' || b.fl >= 5) && !named.has(b.nm) && keep(o.c[0], o.c[1])) { named.add(b.nm); places.push({ name: b.nm, kind: `building:${kind || 'yes'}`, x: r1(o.c[0]), z: r1(o.c[1]) }); }
  }
  counts.buildings += added;
  counts.guessedHeight += addedGuess;
  counts.vworld = { records: list.length, matched, heightFromVw, kindFromVw, added, ms: Date.now() - t0 };
}

/**
 * OSM 요소들 → 칸(200m) 자료 + 장소 + 걷는 길 그래프(노드 id 기준 Map)
 *  opts.rect [x0,z0,x1,z1]: 서울+근교처럼 큰 조각으로 나눠 만들 때 — 이 상자 안의 칸·장소·간선만 내보냄 (요소는 여유분까지 들어옴)
 *  opts.vw: 브이월드 건물 목록 (없으면 vworld-songpa.json)
 */
export function build(raw = loadRaw(), opts = {}) {
  const t0 = Date.now();
  const rect = opts.rect || null;
  const vw = opts.vw !== undefined ? opts.vw : fs.existsSync(VW_SRC) ? JSON.parse(fs.readFileSync(VW_SRC, 'utf8')).buildings : null;
  const keep = rect ? (x, z) => x >= rect[0] && x < rect[2] && z >= rect[1] && z < rect[3] : () => true;
  const [ci0, cj0, ci1, cj1] = rect ? [rect[0] / CHUNK, rect[1] / CHUNK, rect[2] / CHUNK, rect[3] / CHUNK] : [];
  const chunks = new Map();
  const C = (key) => {
    let c = chunks.get(key);
    if (!c) {
      c = { b: [], r: [], a: [], l: [], p: [], t: [] };
      if (rect) { const k = key.indexOf(','), i = +key.slice(0, k), j = +key.slice(k + 1); if (i < ci0 || i >= ci1 || j < cj0 || j >= cj1) return c; } // 상자 밖: 버리는 그릇
      chunks.set(key, c);
    }
    return c;
  };
  const places = [];
  if (rect) { const push = places.push.bind(places); places.push = (p) => (keep(p.x, p.z) ? push(p) : places.length); }
  const counts = { buildings: 0, guessedHeight: 0, roads: 0, areas: 0, pois: 0, trees: 0 };
  let bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const nodePos = new Map(); // 길 그래프용
  const adj = new Map();
  // 간선: [다음 노드, 비용, 인도까지 옆으로 옮길 거리(차도면 반폭+1.8m, 보행로면 0)]
  const link = (a, b, w, off) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push([b, w, off]); };
  const ptsOf = (geom) => (geom || []).filter(Boolean).map((g) => proj(g.lat, g.lon));
  const bRings = [];
  const osmB = []; // 지도 건물 (브이월드 층수·용도를 붙일 대상)

  const addArea = (kind, rings, name, tags) => {
    if (!rings.length) return;
    const outer = rings[0];
    const [a, b, c, d] = bboxOf(outer);
    counts.areas++;
    for (let i = Math.floor(a / CHUNK); i <= Math.floor(c / CHUNK); i++) {
      for (let j = Math.floor(b / CHUNK); j <= Math.floor(d / CHUNK); j++) {
        const x0 = i * CHUNK, z0 = j * CHUNK;
        const clipped = rings.map((r) => clipRing(r, x0, z0, x0 + CHUNK, z0 + CHUNK));
        if (!clipped[0]) continue;
        C(`${i},${j}`).a.push([kind, clipped.filter(Boolean).map(flat)]);
      }
    }
    if (name) {
      const [x, z] = centroid(outer);
      places.push({ name, kind: tags.leisure || tags.amenity || tags.landuse || tags.natural || kind, x: r1(x), z: r1(z), area: true });
    }
  };

  for (const e of raw.elements) {
    const t = e.tags || {};
    if (e.type === 'node') {
      const [x, z] = proj(e.lat, e.lon);
      if (t.natural === 'tree') { C(ck(x, z)).t.push(r1(x), r1(z)); counts.trees++; continue; }
      const kind = t.shop ? `shop:${t.shop}` : t.amenity ? t.amenity : t.highway === 'bus_stop' ? 'bus_stop' : t.highway || t.tourism || t.leisure || t.railway || t.public_transport || t.place || '';
      if (!kind && !t.name) continue;
      if (t.highway === 'crossing' || t.highway === 'traffic_signals') { C(ck(x, z)).p.push([null, t.highway, r1(x), r1(z)]); continue; }
      C(ck(x, z)).p.push([t.name || null, kind, r1(x), r1(z)]);
      if (t.name) { places.push({ name: t.name, kind, x: r1(x), z: r1(z) }); counts.pois++; }
      continue;
    }
    if (e.type === 'way') {
      const pts = ptsOf(e.geometry);
      if (pts.length < 2) continue;
      const closed = e.nodes && e.nodes[0] === e.nodes[e.nodes.length - 1] && pts.length >= 4;
      const bb = bboxOf(pts);
      bounds = [Math.min(bounds[0], bb[0]), Math.min(bounds[1], bb[1]), Math.max(bounds[2], bb[2]), Math.max(bounds[3], bb[3])];
      if ((t.building || t['building:part']) && closed) {
        const { h, minH, levels, guessed } = buildingHeight(t);
        const [x, z] = centroid(pts);
        const rec = [flat(pts), r1(h), r1(minH), t.building || 'part', t.name || null, t['building:colour'] || null, levels];
        C(ck(x, z)).b.push(rec);
        if (t.building && t.building !== 'roof') osmB.push({ rec, pts, t, guessed });
        counts.buildings++;
        if (guessed) counts.guessedHeight++;
        if (t.name) places.push({ name: t.name, kind: `building:${t.building || ''}`, x: r1(x), z: r1(z) });
        if (t.building && t.building !== 'roof') bRings.push(pts);
        continue;
      }
      const ak = closed ? areaKind(t) : null;
      if (ak && !(t.highway && t.area !== 'yes' && ak !== 'plaza')) { addArea(ak, [pts], t.name, t); continue; }
      if (t.highway && !['proposed', 'construction', 'platform', 'bus_stop', 'elevator', 'raceway'].includes(t.highway)) {
        if (t.tunnel === 'yes' || t.tunnel === 'building_passage' && false) continue;
        const kind = t.highway;
        const lanes = parseInt(t.lanes, 10);
        const w = CAR.has(kind) && lanes > 0 ? Math.max(ROAD_W[kind] * 0.5, lanes * 3.3 + 1) : ROAD_W[kind] || 4;
        const flags = (t.bridge && t.bridge !== 'no' ? 1 : 0) | (t.oneway === 'yes' ? 2 : 0) | (t.oneway === '-1' ? 4 : 0) | (t.sidewalk && t.sidewalk !== 'no' && t.sidewalk !== 'none' ? 8 : 0);
        // 칸마다 이어지는 조각으로 (조각 끝점은 다음 칸에도 넣어 이음매 없이)
        let piece = [pts[0]], key = null;
        for (let i = 1; i < pts.length; i++) {
          const m = [(pts[i - 1][0] + pts[i][0]) / 2, (pts[i - 1][1] + pts[i][1]) / 2];
          const k = ck(m[0], m[1]);
          if (key && k !== key) { C(key).r.push([kind, r1(w), flat(piece), flags, t.name || null]); piece = [pts[i - 1]]; }
          key = k;
          piece.push(pts[i]);
        }
        if (key && piece.length >= 2) C(key).r.push([kind, r1(w), flat(piece), flags, t.name || null]);
        counts.roads++;
        // 걷는 길 그래프
        const indoor = t.indoor && t.indoor !== 'no' || t.covered === 'yes' || (parseInt(t.layer, 10) || 0) < 0 || t.level != null && t.level !== '0';
        const cost = (WALK_COST[kind] ?? 1) * (indoor ? 25 : 1);
        if (cost > 0 && e.nodes) {
          for (let i = 0; i < e.nodes.length; i++) nodePos.set(e.nodes[i], pts[i]);
          for (let i = 1; i < e.nodes.length; i++) {
            const a = pts[i - 1], b = pts[i];
            if (rect && !keep((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) continue; // 간선은 가운데가 있는 조각 하나만
            const d = Math.hypot(b[0] - a[0], b[1] - a[1]) * cost;
            // 차도: 반폭+1.8m 옆 인도로 (골목·진입로는 길 가장자리로). 일방통행 차로(왕복 분리 도로의 한쪽)는 차가 가는 방향의 오른쪽이 바깥 인도
            //  → 거꾸로 걸으면 왼쪽으로 옮겨야 함 (음수)
            //  골목(주택가 길·이면도로)은 인도 없이 집이 길에 바로 붙음 → 길 가장자리 안쪽으로만 (밖으로 나가면 집 안)
            const alley = kind === 'service' || kind === 'living_street' || ((kind === 'residential' || kind === 'unclassified') && !(flags & 8));
            const off = !CAR.has(kind) ? 0 : alley ? Math.max(0, w / 2 - 1) : w / 2 + 1.8;
            const ow = t.oneway === 'yes' || t.oneway === '1' || t.oneway === '-1' || t.junction === 'roundabout';
            const rev = t.oneway === '-1' ? -1 : 1;
            link(e.nodes[i - 1], e.nodes[i], d, off * rev); link(e.nodes[i], e.nodes[i - 1], d, ow ? -off * rev : off);
          }
        }
        continue;
      }
      if (t.railway && ['rail', 'subway', 'light_rail', 'monorail'].includes(t.railway) && t.tunnel !== 'yes') {
        C(ck(...centroid(pts))).l.push(['rail', flat(pts)]);
        continue;
      }
      if (t.barrier && ['wall', 'fence', 'retaining_wall', 'hedge', 'guard_rail'].includes(t.barrier)) {
        C(ck(...centroid(pts))).l.push([t.barrier, flat(pts)]);
        continue;
      }
      if (t.waterway && ['stream', 'river', 'canal', 'ditch', 'drain'].includes(t.waterway) && t.tunnel !== 'culvert' && t.tunnel !== 'yes') {
        C(ck(...centroid(pts))).l.push(['waterway', flat(pts)]);
        continue;
      }
      if (t.name && closed) { const [x, z] = centroid(pts); places.push({ name: t.name, kind: t.amenity || t.leisure || t.landuse || 'area', x: r1(x), z: r1(z), area: true }); }
      continue;
    }
    if (e.type === 'relation' && e.members) {
      const outer = [], inner = [];
      for (const m of e.members) {
        if (m.type !== 'way' || !m.geometry) continue;
        (m.role === 'inner' ? inner : outer).push(ptsOf(m.geometry));
      }
      const oRings = joinRings(outer), iRings = joinRings(inner);
      if (!oRings.length) continue;
      if (t.building || t['building:part']) {
        const { h, minH, levels, guessed } = buildingHeight(t);
        for (const r of oRings) {
          const [x, z] = centroid(r);
          const rec = [flat(r), r1(h), r1(minH), t.building || 'part', t.name || null, t['building:colour'] || null, levels];
          C(ck(x, z)).b.push(rec);
          if (t.building && t.building !== 'roof') osmB.push({ rec, pts: r, t, guessed });
          counts.buildings++;
          if (guessed) counts.guessedHeight++;
          if (t.building && t.building !== 'roof') bRings.push(r);
        }
        if (t.name) { const [x, z] = centroid(oRings[0]); places.push({ name: t.name, kind: `building:${t.building || ''}`, x: r1(x), z: r1(z) }); }
        continue;
      }
      const ak = areaKind(t);
      if (ak) for (const r of oRings) addArea(ak, [r, ...iRings], t.name, t);
      else if (t.name) { const [x, z] = centroid(oRings[0]); places.push({ name: t.name, kind: t.amenity || t.leisure || t.landuse || 'area', x: r1(x), z: r1(z), area: true }); }
    }
  }
  mergeVworld(osmB, C, bRings, places, counts, vw, keep);
  for (const c of chunks.values()) c.a.sort((p, q) => AREA_ORDER.indexOf(p[0]) - AREA_ORDER.indexOf(q[0]));
  // 건물 안에 있는 길 노드: 50m 격자 색인으로 점-다각형 판정
  {
    const G = 50, grid = new Map();
    for (const r of bRings) {
      const [a, b, c, d] = bboxOf(r);
      for (let i = Math.floor(a / G); i <= Math.floor(c / G); i++) for (let j = Math.floor(b / G); j <= Math.floor(d / G); j++) {
        const k = i + ',' + j;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push({ r, bb: [a, b, c, d] });
      }
    }
    const pip = (r, x, z) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
    const insideAt = (x, z) => {
      for (const o of grid.get(Math.floor(x / G) + ',' + Math.floor(z / G)) || []) if (x > o.bb[0] && x < o.bb[2] && z > o.bb[1] && z < o.bb[3] && pip(o.r, x, z)) return true;
      return false;
    };
    const inside = new Set();
    for (const [id, [x, z]] of nodePos) if (insideAt(x, z)) inside.add(id);
    // 간선: 양 끝 노드가 건물 안이거나, 실제로 걷는 선(인도 쪽으로 옮긴 선)이 중간에 건물을 지나가면 비싸게
    let n = 0, nMid = 0;
    for (const [u, list] of adj) {
      const a = nodePos.get(u);
      for (const e of list) {
        if (inside.has(u) || inside.has(e[0])) { e[1] *= 25; n++; continue; }
        const b = nodePos.get(e[0]);
        let dx = b[0] - a[0], dz = b[1] - a[1];
        const L = Math.hypot(dx, dz);
        if (L < 1) continue;
        dx /= L; dz /= L;
        const steps = Math.min(12, Math.ceil(L / 6));
        const hits = (off) => { for (let k = 1; k < steps; k++) { const t = k / steps; if (insideAt(a[0] + dx * L * t - dz * off, a[1] + dz * L * t + dx * off)) return true; } return false; };
        if (!hits(e[2])) continue; // e[2]: 진행 방향 오른쪽으로 옮길 거리 (음수 = 왼쪽)
        // 인도 쪽 선이 건물에 걸림 → 반만, 그래도 걸리면 길 가운데로, 가운데도 막혔으면 비싸게
        if (e[2] && !hits(e[2] / 2)) { e[2] /= 2; nMid++; continue; }
        if (e[2] && !hits(0)) { e[2] = 0; nMid++; continue; }
        e[1] *= 25; n++; nMid++;
      }
    }
    counts.indoorMid = nMid;
    counts.indoorEdges = n;
  }
  const out = { chunks, places, graph: { nodePos, adj }, bounds: bounds.map(r1), counts, builtMs: Date.now() - t0, osmTime: raw.osm3s?.timestamp_osm_base || null };
  if (!rect) console.log(`[seoul] built ${chunks.size} chunks in ${out.builtMs}ms`, JSON.stringify(counts));
  return out;
}

const CELLS = path.join(DIR, 'osm-cells');
const cellFiles = () => { try { return fs.readdirSync(CELLS).filter((f) => f.endsWith('.json')); } catch { return []; } };
/** 원자료: 합친 파일이 있으면 그것, 아직 내려받는 중이면 받은 칸들만 */
function loadRaw() {
  if (fs.existsSync(SRC)) return JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const byKey = new Map();
  let ts = null;
  for (const f of cellFiles()) {
    const d = JSON.parse(fs.readFileSync(path.join(CELLS, f), 'utf8'));
    ts = d.timestamp || ts;
    for (const e of d.elements) byKey.set(e.type + e.id, e);
  }
  return { osm3s: { timestamp_osm_base: ts }, elements: [...byKey.values()] };
}
let builtFrom = '';

// ── 길 그래프: 배열(CSR)로 — 서울 전체(노드 수백만)도 가볍게
//  x,z: 노드 위치 / row[i]..row[i+1]: 노드 i에서 나가는 간선 / to·w·off: 다음 노드·비용·옆(인도 쪽)으로 옮길 거리
export function graphCsr(n, x, z, src, dst, w, off, nE) {
  const row = new Int32Array(n + 1);
  for (let k = 0; k < nE; k++) row[src[k] + 1]++;
  for (let i = 0; i < n; i++) row[i + 1] += row[i];
  const fill = row.slice(0, n);
  const to = new Int32Array(nE), W = new Float32Array(nE), O = new Float32Array(nE);
  for (let k = 0; k < nE; k++) { const p = fill[src[k]]++; to[p] = dst[k]; W[p] = w[k]; O[p] = off[k]; }
  return { n, x, z, row, to, w: W, off: O };
}
/** build()가 만든 Map 그래프 → 배열 그래프 */
export function graphFromMaps(nodePos, adj) {
  const idx = new Map(), x = [], z = [];
  const id2 = (id) => { let i = idx.get(id); if (i === undefined) { i = idx.size; idx.set(id, i); const p = nodePos.get(id); x.push(p[0]); z.push(p[1]); } return i; };
  const src = [], dst = [], w = [], off = [];
  for (const [u, list] of adj) { const a = id2(u); for (const e of list) { src.push(a); dst.push(id2(e[0])); w.push(e[1]); off.push(e[2]); } }
  return graphCsr(idx.size, Float32Array.from(x), Float32Array.from(z), src, dst, w, off, src.length);
}
/** 가까운 노드 찾기용 100m 격자 (나가는 간선이 있는 노드만) */
function withGrid(g) {
  const G = 100, m = new Map();
  for (let i = 0; i < g.n; i++) {
    if (g.row[i + 1] === g.row[i]) continue;
    const k = Math.floor(g.x[i] / G) + ',' + Math.floor(g.z[i] / G);
    let a = m.get(k);
    if (!a) m.set(k, (a = []));
    a.push(i);
  }
  g.grid = m;
  g.G = G;
  return g;
}
function nearestNode(g, x, z) {
  const G = g.G, ci = Math.floor(x / G), cj = Math.floor(z / G);
  let best = -1, bd = Infinity;
  for (let r = 0; r <= 40; r++) {
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
      if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
      for (const n of g.grid.get(i + ',' + j) || []) { const d = (g.x[n] - x) ** 2 + (g.z[n] - z) ** 2; if (d < bd) { bd = d; best = n; } }
    }
    if (best >= 0 && bd <= (r * G) ** 2) break; // 다음 고리는 이보다 멀다
  }
  return best;
}

// ── 서울 + 근교: scripts/seoul/build-region.mjs가 미리 만들어 둔 자료 (칸은 한 파일에 모아 두고 필요한 것만 읽음)
const REGION_DIR = path.join(DIR, 'region');
let region = null; // null = 아직 안 봄, false = 없음
function loadRegion() {
  const mf = path.join(REGION_DIR, 'meta.json');
  if (process.env.SEOUL_REGION === '0' || !fs.existsSync(mf)) return false;
  const t0 = Date.now();
  const meta = JSON.parse(fs.readFileSync(mf, 'utf8'));
  const index = new Map(Object.entries(JSON.parse(fs.readFileSync(path.join(REGION_DIR, 'chunks.idx.json'), 'utf8'))));
  const fd = fs.openSync(path.join(REGION_DIR, 'chunks.pack'), 'r');
  const places = JSON.parse(fs.readFileSync(path.join(REGION_DIR, 'places.json'), 'utf8')).map(([name, kind, x, z, area]) => (area ? { name, kind, x, z, area: true } : { name, kind, x, z }));
  const gm = meta.graph;
  const bin = fs.readFileSync(path.join(REGION_DIR, 'graph.bin'));
  const ab = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);
  let o = 0;
  const take = (T, n) => { const a = new T(ab, o, n); o += n * T.BYTES_PER_ELEMENT; return a; };
  const graph = withGrid({ n: gm.n, x: take(Float32Array, gm.n), z: take(Float32Array, gm.n), row: take(Int32Array, gm.n + 1), to: take(Int32Array, gm.e), w: take(Float32Array, gm.e), off: take(Float32Array, gm.e) });
  console.log(`[seoul] region loaded in ${Date.now() - t0}ms: ${index.size} chunks, ${places.length} places, graph ${gm.n} nodes / ${gm.e} edges`);
  return {
    kind: 'region', meta, places, graph, bounds: meta.bounds, counts: meta.counts, osmTime: meta.osmTime,
    chunkBuf(key) { const r = index.get(key); if (!r) return null; const b = Buffer.alloc(r[1]); fs.readSync(fd, b, 0, r[1], r[0]); return b; },
  };
}
function ready() {
  if (region === null) region = loadRegion();
  if (region) return region;
  const sig = fs.existsSync(SRC) ? 'full' : `cells:${cellFiles().length}`;
  if (state && builtFrom === sig) return state;
  if (sig === 'cells:0') return null;
  builtFrom = sig;
  state = build();
  state.graph = withGrid(graphFromMaps(state.graph.nodePos, state.graph.adj));
  return state;
}

/** 시험용: 만든 맵 자료 (칸·장소·길 그래프) */
export const seoulState = () => ready();

const norm = (s) => String(s || '').toLowerCase().replace(/[\s·.()\-_]/g, '');

/** 장소 이름 찾기: 정확히 같음 > 앞부분 같음 > 포함, 가까울수록 조금 더 */
export function searchPlaces(q, x = 0, z = 0, k = 8) {
  const s = ready();
  if (!s) return [];
  const nq = norm(q);
  if (!nq) return [];
  const out = [];
  for (const p of s.places) {
    const n = norm(p.name);
    let score = n === nq ? 3 : n.startsWith(nq) ? 2 : n.includes(nq) ? 1.2 : nq.includes(n) && n.length >= 2 ? 0.8 : 0;
    if (!score) continue;
    const d = Math.hypot(p.x - x, p.z - z);
    score += 1 / (1 + d / 800);
    out.push({ ...p, dist: Math.round(d), score });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, k);
}

const ROUTE_LIMIT = 1e6; // 원점에서 1000km. 무한대나 아주 큰 값은 nearestNode 의 i++ 가 값을 못 바꿔 끝나지 않음
const ROUTE_SLICE = 4000; // 이만큼 볼 때마다 서버의 다른 일(대화·음성)에 차례를 줌
/** 걸어서 가는 길 (A*). 결과: { path: [[x,z], ...], meters } 또는 null */
export async function walkRoute(fx, fz, tx, tz) {
  if (![fx, fz, tx, tz].every((v) => Number.isFinite(v) && Math.abs(v) <= ROUTE_LIMIT)) return null;
  const s = ready();
  if (!s) return null;
  const g = s.graph;
  const a = nearestNode(g, fx, fz), b = nearestNode(g, tx, tz);
  if (a < 0 || b < 0) return null;
  const gx = g.x[b], gz = g.z[b];
  const h = (i) => Math.hypot(g.x[i] - gx, g.z[i] - gz) * 0.9;
  // 이진 힙 ([추정 총비용, 노드])
  const heap = [[h(a), a]];
  const push = (v) => { heap.push(v); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const dist = new Map([[a, 0]]), prev = new Map();
  let n = 0;
  while (heap.length && n++ < 2000000) {
    if (n % ROUTE_SLICE === 0) await new Promise((r) => setImmediate(r));
    const [f, u] = pop();
    if (u === b) break;
    const gu = dist.get(u);
    if (f - h(u) > gu + 1e-3) continue; // 이미 더 싼 길로 본 노드
    for (let k = g.row[u]; k < g.row[u + 1]; k++) {
      const v = g.to[k], nv = gu + g.w[k];
      if (nv < (dist.get(v) ?? Infinity)) { dist.set(v, nv); prev.set(v, u); push([nv + h(v), v]); }
    }
  }
  if (!dist.has(b)) return null;
  const path = [];
  const ids = [];
  for (let u = b; u != null; u = prev.get(u)) { ids.push(u); if (u === a) break; }
  ids.reverse();
  // 각 점: 앞뒤 간선의 옆으로 옮길 거리 중 큰 것만큼, 진행 방향 오른쪽으로 (갈림길에서 인도 모퉁이를 돌게)
  const offOf = (u, v) => { for (let k = g.row[u]; k < g.row[u + 1]; k++) if (g.to[k] === v) return g.off[k]; return 0; };
  for (let i = 0; i < ids.length; i++) {
    const p = [g.x[ids[i]], g.z[ids[i]]];
    const ia = ids[Math.max(0, i - 1)], ib = ids[Math.min(ids.length - 1, i + 1)];
    let dx = g.x[ib] - g.x[ia], dz = g.z[ib] - g.z[ia];
    const L = Math.hypot(dx, dz) || 1;
    dx /= L; dz /= L;
    const o1 = i > 0 ? offOf(ids[i - 1], ids[i]) : 0, o2 = i < ids.length - 1 ? offOf(ids[i], ids[i + 1]) : 0;
    const off = Math.abs(o1) >= Math.abs(o2) ? o1 : o2; // 음수 = 진행 방향 왼쪽
    path.push([r1(p[0] - dz * off), r1(p[1] + dx * off)]);
  }
  return { path: [[r1(fx), r1(fz)], ...path, [r1(tx), r1(tz)]], meters: Math.round(dist.get(b)) };
}

const EMPTY_CHUNK = JSON.stringify({ b: [], r: [], a: [], l: [], p: [], t: [] });
const ATTR_OSM = '© OpenStreetMap contributors (ODbL)';
const ATTR_VW = '건물 층수·용도: 브이월드 GIS건물통합정보 (국토교통부, CC BY)';

export function registerSeoulRoutes(app) {
  app.get('/api/seoul/meta', (_req, res) => {
    const s = ready();
    const vw = s?.kind === 'region' ? !!s.meta.vworld : fs.existsSync(VW_SRC);
    res.json({
      ready: !!s, region: s?.kind === 'region', partial: s?.kind === 'region' ? false : builtFrom !== 'full', origin: ORIGIN, chunk: CHUNK,
      bounds: s?.bounds ?? null, counts: s?.counts ?? null, osmTime: s?.osmTime ?? null,
      attribution: ATTR_OSM + (vw ? ` · ${ATTR_VW}` : '') + ' · 지형: AWS Terrain Tiles',
    });
  });
  app.get('/api/seoul/chunk', (req, res) => {
    const s = ready();
    if (!s) return res.status(503).json({ error: 'osm data missing (run scripts/seoul/extract-pbf.mjs)' });
    const cx = parseInt(req.query.cx, 10), cz = parseInt(req.query.cz, 10);
    if (!Number.isFinite(cx) || !Number.isFinite(cz)) return res.status(400).json({ error: 'cx, cz required' });
    const key = `${cx},${cz}`;
    res.set('cache-control', 'public, max-age=3600');
    res.type('application/json');
    if (s.kind === 'region') return res.send(s.chunkBuf(key) ?? EMPTY_CHUNK);
    const c = s.chunks.get(key);
    res.send(c ? JSON.stringify(c) : EMPTY_CHUNK);
  });
  app.get('/api/seoul/terrain/:z/:x/:y.png', (req, res) => {
    const { z, x, y } = req.params;
    if (![z, x, y].every((v) => /^\d+$/.test(v))) return res.status(400).end();
    const f = path.join(DIR, 'terrain', z, x, `${y}.png`);
    if (!fs.existsSync(f)) return res.status(404).end();
    res.set('cache-control', 'public, max-age=86400');
    res.sendFile(f);
  });
  // 이름 있는 장소 ([이름, 종류, x, z]): x·z를 주면 그 주변 r(기본 5km)만 — 서울 전체는 수십만 개라 한꺼번에 보내지 않음
  app.get('/api/seoul/places', (req, res) => {
    const s = ready();
    if (!s) return res.json({ places: [] });
    const x = Number(req.query.x), z = Number(req.query.z), r = Math.min(20000, Number(req.query.r) || 5000);
    const near = Number.isFinite(x) && Number.isFinite(z) ? (p) => Math.abs(p.x - x) < r && Math.abs(p.z - z) < r : s.places.length > 60000 ? (p) => Math.abs(p.x) < 5000 && Math.abs(p.z) < 5000 : () => true;
    res.json({ places: s.places.filter(near).map((p) => [p.name, p.kind, p.x, p.z]) });
  });
  app.get('/api/seoul/search', (req, res) => {
    res.json({ results: searchPlaces(String(req.query.q || '').slice(0, 60), Number(req.query.x) || 0, Number(req.query.z) || 0) });
  });
  app.get('/api/seoul/route', async (req, res) => {
    const n = (k) => Number(req.query[k]);
    const at = ['fx', 'fz', 'tx', 'tz'].map(n);
    if (!at.every((v) => Math.abs(v) <= ROUTE_LIMIT)) return res.status(400).json({ error: 'fx, fz, tx, tz required (meters)' });
    const r = await walkRoute(...at);
    if (!r) return res.status(404).json({ error: 'no route' });
    res.json(r);
  });
}
