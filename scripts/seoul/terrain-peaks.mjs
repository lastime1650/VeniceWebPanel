// 검증용: 지도 범위 안 OSM 봉우리(natural=peak)·표고점의 ele 태그 → data/seoul/ground/peaks.json
//  node scripts/seoul/terrain-peaks.mjs   (PBF 를 점 부분만 훑음, 1~2분)
import fs from 'node:fs';
import path from 'node:path';
import { createOSMStream } from 'osm-pbf-parser-node';
const KX = 111320 * Math.cos((37.5025 * Math.PI) / 180), KZ = 110574;
const box = [37.33, 126.76, 37.77, 127.25];
const out = [];
let done = false;
const handle = (e) => {
  if (!e || e.type == null) return;
  if (e.type !== 'node') { done = true; return; }
  const t = e.tags; if (!t || !t.ele) return;
  if (t.natural !== 'peak' && t.natural !== 'hill' && t.man_made !== 'survey_point') return;
  if (e.lat < box[0] || e.lat > box[2] || e.lon < box[1] || e.lon > box[3]) return;
  const ele = parseFloat(String(t.ele).replace(',', '.'));
  if (!Number.isFinite(ele)) return;
  out.push({ id: e.id, name: t.name || null, kind: t.natural || t.man_made, ele, x: +((e.lon - 127.115) * KX).toFixed(1), z: +(-(e.lat - 37.5025) * KZ).toFixed(1) });
};
for await (const item of createOSMStream(path.join('data', 'seoul', 'src', 'south-korea-latest.osm.pbf'), { withInfo: false })) {
  if (Array.isArray(item)) item.forEach(handle); else handle(item);
  if (done) break;
}
fs.mkdirSync('data/seoul/ground', { recursive: true });
fs.writeFileSync('data/seoul/ground/peaks.json', JSON.stringify(out));
console.log(out.length, 'peaks');
