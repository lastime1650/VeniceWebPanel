// Poly Haven(CC0) 재질 받기: node scripts/seoul/ph-fetch.mjs <res 1k|2k> id [id …]
//  → public/textures/pbr/<id>/{diff,nor,rough,ao}.jpg (+ LICENSE.txt 에 한 줄)
import fs from 'node:fs';
import path from 'node:path';
const [res, ...ids] = process.argv.slice(2);
const LIC = 'public/textures/LICENSE.txt';
for (const id of ids) {
  const dir = path.join('public/textures/pbr', id);
  fs.mkdirSync(dir, { recursive: true });
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json();
  const pick = (k) => files[k]?.[res]?.jpg?.url ?? files[k]?.[res]?.png?.url;
  const want = { diff: pick('Diffuse'), nor: pick('nor_gl'), rough: pick('Rough') ?? pick('arm'), ao: pick('AO') };
  for (const [name, url] of Object.entries(want)) {
    if (!url) { console.log(id, 'no', name); continue; }
    const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
    fs.writeFileSync(path.join(dir, name + '.jpg'), buf);
  }
  const line = `textures/pbr/${id}`.padEnd(34) + ` https://polyhaven.com/a/${id} (${res}: diff · nor_gl · rough · ao) — 양재 건물 외벽 (빛 세션)`;
  if (!fs.readFileSync(LIC, 'utf8').includes(`pbr/${id} `)) fs.appendFileSync(LIC, '\n' + line);
  console.log('ok', id, fs.readdirSync(dir).join(','));
}
