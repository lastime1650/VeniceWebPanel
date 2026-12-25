// 사용자가 찍은 360° 사진(등장방형 2:1)을 맵 파노라마로 추가
//  node scripts/seoul/add-pano.mjs <사진> --lat 37.48 --lon 127.03 [--heading 0] [--height 2.2] [--date 2026-12] [--credit 이름]
//  heading = 사진 가운데가 보는 방위 (0 북, 90 동). 높이 = 카메라 높이(m)
import fs from 'node:fs';
import path from 'node:path';
import { PANO_DIR, upsert, toEquirectJpeg } from './panoIndex.mjs';
const [src, ...rest] = process.argv.slice(2);
const arg = (k, d) => { const i = rest.indexOf('--' + k); return i >= 0 ? rest[i + 1] : d; };
if (!src || !fs.existsSync(src) || arg('lat') == null || arg('lon') == null) { console.log('usage: add-pano.mjs <image> --lat <lat> --lon <lon> [--heading deg] [--height m] [--date YYYY-MM] [--credit name]'); process.exit(1); }
const id = 'own-' + path.basename(src).replace(/\.[^.]+$/, '').replace(/[^\w-]/g, '_');
const out = path.join(PANO_DIR, id + '.jpg');
const r = await toEquirectJpeg(src, out);
if (Math.abs(r.w0 / r.h0 - 2) > 0.05) console.log(`warning: ${r.w0}x${r.h0} is not 2:1 — a 360° equirectangular photo is needed`);
const n = upsert({ id, lat: +arg('lat'), lon: +arg('lon'), heading: +arg('heading', 0), height: +arg('height', 2.2), date: arg('date', ''), src: `${id}.jpg`, credit: arg('credit', 'own photo') });
console.log(`added ${id} (${r.w}x${r.h}), ${n} panoramas`);
