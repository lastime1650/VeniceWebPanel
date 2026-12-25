// 공개 베타 스냅샷 — 빌드 결과(dist/)에서 공개해도 되는 것만 골라 release/beta-<날짜시각>/ 로 (하드링크, 바뀌지 않음)
//
//   npm run build   (잠금 안에서: node scripts/render/render-lock.mjs run -- npm run build)
//   node scripts/beta/make-snapshot.mjs [--activate]
//
//  --activate : data/beta/current.json 을 새 스냅샷으로 바꿈 (베타 서버가 10초 안에 그것을 내보냄)
//  결과: <스냅샷>/manifest.json (파일·크기·sha256·뺀 것과 이유), <스냅샷>/credits.json (출처 표시)
//  빼는 규칙과 이유는 아래 EXCLUDE — 라이선스·상표·개인 작업 자료. 새 자료를 public/ 에 넣으면 여기도 확인할 것.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const EXCLUDE = [
  [/^index\.html$/, '본 앱(에이전트 스튜디오) 화면 — 공개하지 않음'],
  // 개인용 (사용자 2026-12-11: "내 개인용, 공개·판매 안 함") — 가로수 데이터·브랜드 로고는 넣는다.
  //  남에게 공개하게 되면 다시 뺄 것: /^seoul-trees\// (공공누리 4유형 표시), /^brand-logos(-atlas)?\// (실제 상표)
  [/^bake\/yangjae-v\d+\./, '빛 굽기 실험 버전 — 지금 쓰는 yangjae.vol 만 남김'],
  [/^replica\/signs\//, '예전 간판 작업물 — 실서비스에 쓰지 않음 (Blender 건물 모델에 들어갈 예정)'],
  [/^replica\/yangjae\.signs\.json$/, '예전 간판 작업물'],
  [/^panos\//, '거리뷰 셸 목록 — 네이버 사진은 배포하지 않음'],
  [/\.map$/, '소스맵'],
];
const CREDITS = [
  { what: '지도 자료 (도로·건물 윤곽·횡단보도 등)', who: '© OpenStreetMap contributors', license: 'ODbL 1.0', url: 'https://www.openstreetmap.org/copyright' },
  { what: '건물 층수·용도', who: '브이월드 GIS건물통합정보 (국토교통부)', license: 'CC BY', url: 'https://www.vworld.kr' },
  { what: '지형 (넓은 범위)', who: 'Copernicus DEM GLO-30 — © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA', license: 'Copernicus DEM licence', url: 'https://spacedata.copernicus.eu/collections/copernicus-digital-elevation-model' },
  { what: '지형 타일', who: 'AWS Terrain Tiles (Mapzen 외)', license: '각 원자료 표시 조건', url: 'https://registry.opendata.aws/terrain-tiles/' },
  { what: '재질·하늘(HDRI)', who: 'Poly Haven', license: 'CC0 1.0', url: 'https://polyhaven.com' },
  { what: '식물 잎·풀 재질', who: 'ambientCG', license: 'CC0 1.0', url: 'https://ambientcg.com' },
  { what: '나무 모양 생성', who: 'ez-tree (Daniel Greenheck)', license: 'MIT', url: 'https://github.com/dgreenheck/ez-tree' },
  { what: '걷기·동작 모션', who: 'Bandai Namco Research Motion Dataset', license: 'CC BY-NC 4.0 (비상업 이용만, 변경함)', url: 'https://github.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset' },
  { what: '동작 모션', who: 'CMU Graphics Lab Motion Capture Database (NSF EIA-0196217)', license: '무료 이용 (자료 재판매 금지)', url: 'http://mocap.cs.cmu.edu' },
  { what: '동작 모션', who: '100STYLE — Ian Mason, Sebastian Starke, Taku Komura', license: 'CC BY 4.0 (변경함)', url: 'https://www.ianxmason.com/100style/' },
  { what: '동작 모션', who: 'Quaternius Universal Animation Library', license: 'CC0 1.0', url: 'https://quaternius.com' },
  { what: '목소리 감정 인식 모델', who: 'FunASR (Alibaba Group)', license: 'FunASR Model License 1.1', url: 'https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE' },
  { what: '말 끝 감지', who: 'Silero VAD', license: 'MIT', url: 'https://github.com/snakers4/silero-vad' },
  { what: '차례 감지', who: 'Smart Turn v3 (pipecat-ai)', license: 'BSD-2-Clause', url: 'https://github.com/pipecat-ai/smart-turn' },
  { what: '얼굴 추적', who: 'MediaPipe (Google)', license: 'Apache-2.0', url: 'https://github.com/google-ai-edge/mediapipe' },
  { what: '음성인식 (서버)', who: 'k2-fsa sherpa-onnx · icefall Korean streaming zipformer', license: 'Apache-2.0', url: 'https://github.com/k2-fsa/sherpa-onnx' },
  { what: '3D 엔진', who: 'three.js · @pixiv/three-vrm', license: 'MIT', url: 'https://threejs.org' },
  { what: '대화·음성 AI', who: 'Venice AI · xAI (서버에서 호출)', license: '각 서비스 약관', url: 'https://venice.ai' },
];

if (!fs.existsSync(path.join(DIST, 'maplab', 'index.html'))) { console.error('dist/ 에 빌드가 없음 — 먼저 빌드할 것'); process.exit(1); }
const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).replace(/[-: ]/g, '').slice(0, 12);
const name = `beta-${stamp.slice(0, 8)}-${stamp.slice(8)}`;
const OUT = path.join(ROOT, 'release', name);
if (fs.existsSync(OUT)) { console.error(`이미 있음: ${OUT}`); process.exit(1); }

const files = [], excluded = new Map();
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    const rel = path.relative(DIST, abs).replace(/\\/g, '/');
    if (e.isDirectory()) { walk(abs); continue; }
    const hit = EXCLUDE.find(([re]) => re.test(rel));
    if (hit) { const k = hit[1]; excluded.set(k, (excluded.get(k) || 0) + 1); continue; }
    files.push(rel);
  }
})(DIST);

let bytes = 0;
const list = [];
for (const rel of files) {
  const src = path.join(DIST, rel), dst = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  try { fs.linkSync(src, dst); } catch { fs.copyFileSync(src, dst); }
  const buf = fs.readFileSync(src);
  bytes += buf.length;
  list.push({ f: rel, n: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') });
}
const bundle = fs.readFileSync(path.join(DIST, 'maplab', 'index.html'), 'utf8').match(/maplab-[\w-]+\.js/)?.[0] ?? null;
const manifest = {
  name, createdAt: new Date().toISOString(), maplabBundle: bundle, hasBeta: fs.existsSync(path.join(OUT, 'beta', 'index.html')),
  files: list.length, bytes, excluded: [...excluded].map(([why, count]) => ({ why, count })), list,
};
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
fs.writeFileSync(path.join(OUT, 'credits.json'), JSON.stringify({ note: '이 베타는 비상업 시험 서비스입니다. 아래 자료를 바꾸거나 그대로 써서 만들었습니다.', credits: CREDITS }, null, 1));
console.log(`${name}: ${list.length} files, ${(bytes / 1048576).toFixed(1)} MB, bundle ${bundle}`);
for (const [why, count] of excluded) console.log(`  뺌 ${count}: ${why}`);

if (process.argv.includes('--activate')) {
  fs.mkdirSync(path.join(ROOT, 'data', 'beta'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data', 'beta', 'current.json'), JSON.stringify({ dir: path.join('release', name).replace(/\\/g, '/'), at: new Date().toISOString() }, null, 1));
  console.log(`활성화: data/beta/current.json → release/${name}`);
}
