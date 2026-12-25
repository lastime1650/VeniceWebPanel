// 맵 실험실 (VRM Full-Duplex) — 실제 서울(송파) 맵을 캐릭터 테스터와 따로 three.js로 먼저 보고 고르는 곳
//  · 보는 방식 A/B/C, 화풍(애니/실사), 위성 고도, 카메라(따라가기/자유/위에서)
//  · 걷는 사람(대역): 장소 이름으로 실제 길을 따라 걸어가기, 땅 탭으로 걸어가기, WASD
//  · 성능 표시: fps·그리기 호출·삼각형·칸 수 (폰 예산 확인)
//  맵 코드는 캐릭터 앱과 같은 src/character/world/seoul/seoulWorld.ts를 씀 (여기서 고른 뒤에 앱에 붙임)
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { SeoulWorld, toLocal, setReplicaGround, terrainAttr } from '../src/character/world/seoul/seoulWorld';
import { groundOn } from '../src/character/world/seoul/ground';
import { PanoShell, renderEquirect } from '../src/character/world/seoul/panoShell';
import { RealSky, setRenderStyleValue } from '../src/character/render/realism';
import type { Point } from '../src/character/world/map';
import { headingOf } from '../src/character/world/map';
import { LIGHT, LIGHT_PHOTO, WEATHER_SET, WEATHER_OVERCAST, GRADE, ReplicaSky, Backdrop, parseWeather, setBakedGlass, type Weather } from '../src/character/world/seoul/replicaLook';
import { REPLICA_LIGHT, type LightPreset } from '../src/character/world/street';
import { setReplicaGlassEnv } from '../src/character/world/seoul/replicaBuildings';
// 실사 파이프라인 (렌더 세션): 기본 꺼짐 — __lab.photoreal.enabled = true 또는 ?photoreal=1 로 켬. 꺼져 있으면 예전 길 그대로
import type { Photoreal } from '../src/character/render/photoreal';
let photoreal: Photoreal | null = null, photorealOn = new URLSearchParams(location.search).get('photoreal') === '1', photorealLoading = false;
// 폰 단계 시험 HUD (?photoreal=1, 렌더 세션 2026-12-10): 자동 고른 단계·상태·실제로 그린 fps·DPR·GPU. '다시 측정' = 저장된 단계 지우고 벤치 다시
let hudEl: HTMLDivElement | null = null, hudAt = 0, hudDraws = 0, hudT = 0;
let hudGpuS = '';
const hudGpu = () => hudGpuS ||= (() => { try { const gl = renderer.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info'); return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); } catch { return ''; } })();
function prHud(now: number) {
  hudAt = now;
  if (!hudEl) {
    hudEl = document.createElement('div');
    hudEl.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:50;max-width:min(92vw,420px);padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.72);color:#bfe3ff;font:12px/1.45 ui-monospace,Consolas,monospace;white-space:pre-wrap;pointer-events:auto';
    const txt = document.createElement('div'); const btn = document.createElement('button');
    btn.textContent = '다시 측정'; btn.style.cssText = 'margin-top:6px;font:inherit;color:#fff;background:#d6457c;border:0;border-radius:8px;padding:4px 10px';
    btn.onclick = () => { (photoreal as any)?.gov?.rebench(); hudDraws = 0; hudT = 0; };
    // 렌즈 효과 켜고 끄기 (기능 3): 기억함 (localStorage 'rt.pr.flare')
    const fb = document.createElement('button'); fb.style.cssText = btn.style.cssText + ';margin-left:6px;background:#3d6fd6';
    const fl = () => { const pr = photoreal as any; fb.textContent = `렌즈 효과 ${pr && pr.flare > 0 ? '켬' : '끔'}`; };
    fb.onclick = () => { const pr = photoreal as any; if (!pr) return; pr.flare = pr.flare > 0 ? 0 : 0.25; localStorage.setItem('rt.pr.flare', pr.flare > 0 ? '1' : '0'); pr.key = ''; fl(); };
    fl(); hudEl.append(txt, btn, fb); document.body.appendChild(hudEl);
  }
  const g = (photoreal as any)?.gov;
  const lines: string[] = [];
  if (!photoreal) lines.push('실사 파이프라인 읽는 중…');
  else if (!g) lines.push('단계 자동 고르기: 꺼짐 (pr= 지정됨)');
  else {
    const dt = hudT ? (now - hudT) / 1000 : 0, fpsDrawn = dt > 0 ? (g.draws - hudDraws) / dt : 0; hudDraws = g.draws; hudT = now;
    const st = g.state === 'bench' ? (g.born && now - g.born < 4000 ? '측정 기다림 (불러오기)' : `측정 중 (L${g.level} 시험)`) : '고정 (30 fps 잠금)';
    lines.push(`단계 L${g.level} (L0 최고 ~ L9 최저)  ·  ${st}`);
    lines.push(`그린 fps ${fpsDrawn.toFixed(1)}  ·  DPR ${renderer.getPixelRatio().toFixed(2)}  ·  화면 ${innerWidth}×${innerHeight}`);
    lines.push(`그린 fps ${g.drawnFps.toFixed(1)} (30 잠금)  ·  그리기 비용 평균 ${g.costMean.toFixed(1)} / p90 ${g.costP90.toFixed(1)} ms  ·  GPU ${g.gpuMs >= 0 ? g.gpuMs.toFixed(1) + ' ms' : '질의 없음'}`);
  }
  lines.push(`GPU ${hudGpu() || '?'}`);
  (hudEl.firstChild as HTMLDivElement).textContent = lines.join(String.fromCharCode(10));
}
async function ensurePhotoreal() {
  if (photoreal || photorealLoading) return; photorealLoading = true;
  const mod = await import('../src/character/render/photoreal');
  photoreal = new mod.Photoreal(renderer); photoreal.setSize(innerWidth, innerHeight); await photoreal.loadArea('yangjae'); photorealLoading = false;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);
// 실사 길: PBR 텍스처를 처음부터 KTX2 'mix' 로 (세계를 짓기 전에 켜야 JPG 를 따로 안 받음 — 렌더 세션 2026-12-10, Photoreal.ktx 와 같은 판)
if (photorealOn) void import('../src/character/render/realism').then((m) => m.setPbrKtx2('mix', renderer));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.2, 3000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;
let realSky: RealSky | null = null;

// ── 빛 묶음: ?light=replica (또는 localStorage rt.lab.light) = 복제 구역 '사진처럼' — 거리뷰(2026-06~07 여름 낮)의 옅은 연무 하늘
//  배경 하늘 Poly Haven kloofendal_38d_partly_cloudy_puresky, 환경광 kloofendal_28d_misty_puresky (CC0), 해는 사진 찍은 시각 자리(rv-align 이 __lab.light.setSun), 먼 곳 연무 + 노출·채도
let lightPreset: LightPreset = ((new URLSearchParams(location.search).get('light') ?? localStorage.getItem('rt.lab.light')) === 'replica' ? 'replica' : 'default');
// 빛 묶음 값(LIGHT)·날씨 프리셋·하늘(ReplicaSky)·먼 산(Backdrop)은 src/character/world/seoul/replicaLook.ts — 영상통화 무대와 같은 것 (2026-12-11 옮김)
let backdrop: Backdrop | null = null;
let replicaSky: ReplicaSky | null = null;
let flareSet = false;
let weather: Weather = parseWeather(new URLSearchParams(location.search).get('weather'));
if (weather === 'overcast') {
  Object.assign(LIGHT, WEATHER_OVERCAST);
  Object.assign(REPLICA_LIGHT, { sun: LIGHT.sun, hemi: LIGHT.hemi, hemiSky: LIGHT.hemiSky, hemiGround: LIGHT.hemiGround, fogColor: LIGHT.fogColor, fogNear: LIGHT.fogNear, fogFar: LIGHT.fogFar });
} else if (weather !== 'photo') {
  Object.assign(LIGHT, WEATHER_SET[weather].light);
  Object.assign(REPLICA_LIGHT, { sun: LIGHT.sun, sunColor: LIGHT.sunColor, hemi: LIGHT.hemi, hemiSky: LIGHT.hemiSky, hemiGround: LIGHT.hemiGround, fogColor: LIGHT.fogColor, fogNear: LIGHT.fogNear, fogFar: LIGHT.fogFar });
}
/** 도구가 빛을 사진에 맞출 때: 날씨 프리셋을 걷고 사진 맞춤 기본값에서 시작 */
function photoWeather() { if (weather !== 'photo') { weather = 'photo'; Object.assign(LIGHT, LIGHT_PHOTO); } }
let cubeRT: THREE.WebGLCubeRenderTarget | null = null, cubeCam: THREE.CubeCamera | null = null, cubePm: THREE.PMREMGenerator | null = null;
function bakeReflections(x: number, y: number, z: number) {
  cubeRT ??= new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
  cubeCam ??= new THREE.CubeCamera(0.5, 3000, cubeRT);
  cubePm ??= new THREE.PMREMGenerator(renderer);
  cubeCam.position.set(x, y, z); scene.add(cubeCam);
  const env = scene.environment; setReplicaGlassEnv(env, 0, 0); // 큐브 안의 유리는 하늘빛만
  cubeCam.update(renderer, scene); scene.remove(cubeCam);
  setBakedGlass(cubePm.fromCubemap(cubeRT.texture).texture);
}
let sunSet: [number, number] | null = weather === 'clear' || weather === 'sunset' ? WEATHER_SET[weather].sun : null;
function applyLightPreset() {
  if (world) world.lightPreset = lightPreset;
  if (lightPreset === 'replica' && !replicaSky) replicaSky = new ReplicaSky(renderer);
  if (sunSet && world) world.setSunAngles(...sunSet);
  renderer.toneMappingExposure = lightPreset === 'replica' ? LIGHT.exposure : 1;
  if ($<HTMLSelectElement>('style').value === 'real') renderer.toneMapping = lightPreset === 'replica' ? { neutral: THREE.NeutralToneMapping, agx: THREE.AgXToneMapping, aces: THREE.ACESFilmicToneMapping }[LIGHT.tone] : THREE.NeutralToneMapping;
  if (lightPreset !== 'replica') { scene.backgroundBlurriness = 0; setReplicaGlassEnv(null); }
  renderer.domElement.style.filter = lightPreset === 'replica' ? `saturate(${LIGHT.saturate}) contrast(${LIGHT.contrast})` : '';
}
// 실사 파노라마 껍데기 (public/panos — Mapillary·사용자 360 사진): 그 자리 가까이 가면 사진으로 칠함
const pano = new PanoShell(renderer);
pano.load(toLocal);

// ── 걷는 사람 (대역: 키 1.6m 원기둥 + 머리, 앞을 보는 쪽 표시)
const walker = new THREE.Group();
{
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.0, 4, 12), new THREE.MeshStandardMaterial({ color: '#ff6fa4', roughness: 0.6 }));
  body.position.y = 0.72;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshStandardMaterial({ color: '#ffd9c2', roughness: 0.7 }));
  head.position.y = 1.5;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 8), new THREE.MeshStandardMaterial({ color: '#333' }));
  nose.rotation.z = -Math.PI / 2;
  nose.position.set(0.2, 1.5, 0);
  for (const m of [body, head, nose]) { m.castShadow = true; walker.add(m); }
}
scene.add(walker);
let heading = 0; // 0 = 동쪽
let path: Point[] = [];
let pathLabel = '';
let stuckT = 0, skipped = 0;
const stuckAt = new THREE.Vector3();
const keys = new Set<string>();

// ── 맵 (보는 방식·화풍을 바꾸면 새로 만듦)
let world: SeoulWorld | null = null;
let stationView = false;
let worldFog: THREE.Fog | THREE.FogExp2 | null = null;
/** 시작 자리: ?at=위도,경도 가 있으면 거기, 아니면 복제 조명(?light=replica)·실사(?photoreal=1)일 때 양재역 사거리 (public/replica/yangjae.json center) */
const START: Point | null = (() => {
  const q = new URLSearchParams(location.search).get('at');
  const m = q?.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (m) return toLocal(+m[1], +m[2]);
  return photorealOn || lightPreset === 'replica' ? toLocal(37.4842, 127.0345) : null;
})();
function makeWorld() {
  const at = world ? { x: walker.position.x, z: walker.position.z } : null;
  world?.dispose();
  scene.remove(...scene.children.filter((o) => o.name === 'seoulTiles'));
  const style = $<HTMLSelectElement>('style').value as 'anime' | 'real';
  setRenderStyleValue(style);
  localStorage.setItem('rt.seoul.variant', $<HTMLSelectElement>('variant').value);
  if (new URLSearchParams(location.search).get('terrain') == null) localStorage.setItem('rt.seoul.ground', $<HTMLInputElement>('terrain').checked ? '1' : '0');   // 땅 높이 (예전 열쇠 rt.seoul.terrain 은 옛 기본 '0' 이 남아 있어 안 씀)
  renderer.toneMapping = style === 'real' ? THREE.NeutralToneMapping : THREE.NoToneMapping;
  if (style === 'real' && !realSky) realSky = new RealSky(renderer);
  if (style !== 'real') { realSky?.detach(scene); scene.environment = null; scene.background = null; }
  setReplicaGround(style === 'real' ? ['yangjae'] : null); // 실사 화풍만: 복제 구역 둘레 실제 땅 높이
  world = new SeoulWorld(scene);
  world.attachRenderer(renderer);
  worldFog = scene.fog;
  applyLightPreset();
  const w = world;
  if (!at && START) { (w as any).spawn = { ...START }; (w as any).loadPlaces?.(START.x, START.z); } // 복제 구역 시험: 양재역 사거리에서 시작
  const p = at ?? w.spawn;
  walker.position.set(p.x, w.groundAt(p.x, p.z), p.z);
  w.onRelocate = (q) => { if (!at) walker.position.set(q.x, w.groundAt(q.x, q.z), q.z); };
  path = [];
  $('credit').textContent = w.info.attribution;
}

// ── 화면 조작
$('fold').onclick = () => { $('panel').classList.toggle('min'); $('fold').textContent = $('panel').classList.contains('min') ? '펼치기' : '접기'; };
for (const id of ['variant', 'style', 'terrain']) $(id).addEventListener('change', makeWorld);
$<HTMLSelectElement>('variant').value = localStorage.getItem('rt.seoul.variant') || 'osm';
$<HTMLInputElement>('terrain').checked = groundOn();   // 땅 높이(서울 전역 맨땅)는 기본 켬 (?terrain=0 / rt.seoul.ground=0 으로 끔)
if (photorealOn) $<HTMLSelectElement>('style').value = 'real';   // ?photoreal=1 은 실사 그림체로 바로 (폰 단계 시험: 고를 것 없이 열면 측정 시작)
$('go').onclick = () => goTo($<HTMLInputElement>('q').value);
$<HTMLInputElement>('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') goTo($<HTMLInputElement>('q').value); });
$('stop').onclick = () => { path = []; pathLabel = ''; };
$('home').onclick = () => { if (!world) return; path = []; const s = world.clampWalkable(world.spawn); walker.position.set(s.x, world.groundAt(s.x, s.z), s.z); };
addEventListener('keydown', (e) => { if ((e.target as HTMLElement).tagName !== 'INPUT') keys.add(e.key.toLowerCase()); });
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); photoreal?.setSize(innerWidth, innerHeight); });

function goTo(q: string) {
  if (!world || !q.trim()) return;
  const from = { x: walker.position.x, z: walker.position.z, heading };
  const pl = world.resolvePlace(q, from);
  if (!pl) { pathLabel = `"${q}"을(를) 못 찾음`; path = []; return; }
  const dest = world.clampWalkable(pl);
  path = [dest];
  pathLabel = `${pl.label}(으)로 (길 찾는 중…)`;
  pl.routeTo?.then((pts) => {
    if (!pts || path[path.length - 1] !== dest) { pathLabel = `${pl.label}(으)로 (곧장)`; return; }
    path = pts.slice(1).map((p) => world!.clampWalkable(p));
    pathLabel = `${pl.label}(으)로 · 길 ${Math.round(pathLength(pts))}m`;
  });
  if (!pl.routeTo) pathLabel = `${pl.label}(으)로`;
}
/** 순간이동: 서버 장소 찾기(서울+근교 전체)로 그 자리에 바로 섬 — 실험실 전용 (멀리 떨어진 동네 확인용) */
async function jumpTo(q: string) {
  if (!world || !q.trim()) return;
  const d = await fetch(`/api/seoul/search?q=${encodeURIComponent(q.trim())}&x=${walker.position.x.toFixed(0)}&z=${walker.position.z.toFixed(0)}`).then((r) => r.json()).catch(() => null);
  const hit = d?.results?.[0];
  if (!hit) { pathLabel = `"${q}"을(를) 못 찾음`; return; }
  path = [];
  const p = world.clampWalkable({ x: hit.x, z: hit.z });
  walker.position.set(p.x, world.groundAt(p.x, p.z), p.z);
  camera.position.set(p.x - 5, 3, p.z);
  pathLabel = `${hit.name}(으)로 순간이동`;
}
$('jump').onclick = () => jumpTo($<HTMLInputElement>('q').value);
const pathLength = (pts: Point[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.z - pts[i].z), 0);

// 땅을 탭/클릭 → 그곳으로 (드래그는 카메라 회전이므로 짧은 탭만)
let downAt: { x: number; y: number; t: number } | null = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || !world) return;
  const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
  const quick = performance.now() - downAt.t < 350;
  downAt = null;
  if (moved > 6 || !quick) return;
  const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObject(world.group, true).find((h) => h.object.type === 'Mesh' || h.object.type === 'InstancedMesh');
  const p = hit?.point ?? ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -walker.position.y), new THREE.Vector3());
  if (!p) return;
  path = [world.clampWalkable({ x: p.x, z: p.z })];
  pathLabel = `탭한 곳으로 · ${world.zoneAt(p.x, p.z).name}`;
});

// ── 지도 자료 상태 (받는 중이면 일부만 있음)
async function refreshMeta() {
  const m = await fetch('/api/seoul/meta').then((r) => r.json()).catch(() => null);
  if (m) { partial = !!m.partial; if (m.attribution) $('credit').textContent = terrainAttr(m.attribution); }
}
let partial = false;

// ── 매 프레임
const clock = new THREE.Clock();
let fps = 60, statAt = 0, sayAt = 0;
const camOffset = new THREE.Vector3();
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, clock.getDelta());
  fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
  const w = world;
  if (!w) return;
  // 걷기
  const speed = keys.has('shift') ? 3.2 : 1.4;
  let mx = 0, mz = 0;
  if (keys.has('w') || keys.has('arrowup')) { mx += Math.cos(heading); mz -= Math.sin(heading); }
  if (keys.has('s') || keys.has('arrowdown')) { mx -= Math.cos(heading); mz += Math.sin(heading); }
  if (keys.has('a') || keys.has('arrowleft')) heading += dt * 2;
  if (keys.has('d') || keys.has('arrowright')) heading -= dt * 2;
  if (mx || mz) path = [];
  else if (path.length) {
    const t = path[0];
    const dx = t.x - walker.position.x, dz = t.z - walker.position.z, d = Math.hypot(dx, dz);
    if (d < 0.6) { path.shift(); if (!path.length) pathLabel = pathLabel.replace(/(으)?로.*$/, ' 도착'); }
    else { mx = dx / d; mz = dz / d; heading = headingOf(dx, dz); }
  }
  if (mx || mz) {
    // 벽 따라 돌아가기: 곧장 못 가면 ±35°, ±70°, ±105° 방향 중 가장 많이 나아가는 쪽 (작은 건물·역 출입구를 돌아감)
    const step = speed * dt;
    let best = { x: walker.position.x, z: walker.position.z, gain: -1 };
    for (const a of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) {
      const c = Math.cos(a), s2 = Math.sin(a);
      const dx = mx * c - mz * s2, dz = mx * s2 + mz * c;
      const n = w.clampWalkable({ x: walker.position.x + dx * step, z: walker.position.z + dz * step });
      const gain = ((n.x - walker.position.x) * mx + (n.z - walker.position.z) * mz) / step;
      if (gain > best.gain + 0.05) best = { x: n.x, z: n.z, gain };
      if (gain > 0.8) break;
    }
    if (best.gain > -0.2) { walker.position.x = best.x; walker.position.z = best.z; }
  }
  // 길 점이 건물 안(지붕 덮인 통로 등)이라 벽에 막히면: 3초 동안 거의 못 가면 그 점은 건너뜀
  if (path.length) {
    stuckT += dt;
    if (stuckT > 3) {
      if (Math.hypot(walker.position.x - stuckAt.x, walker.position.z - stuckAt.z) < 0.4) { path.shift(); skipped++; }
      stuckT = 0;
      stuckAt.copy(walker.position);
    }
  }
  walker.position.y = w.groundAt(walker.position.x, walker.position.z);
  walker.rotation.y = heading;
  // 카메라
  const mode = $<HTMLSelectElement>('cam').value;
  if (stationView && (mode !== 'orbit' || mx || mz || path.length)) {
    stationView = false;
    walker.visible = true;
    controls.maxPolarAngle = Math.PI * .495;
    camera.fov = 55;
    camera.updateProjectionMatrix();
  }
  controls.enabled = mode === 'orbit';
  // 거리 안개는 사람 눈높이용 — 위에서·자유 카메라로 멀리서 볼 땐 끔
  scene.fog = mode === 'follow' || lightPreset === 'replica' ? worldFog : null; // replica: 사진의 먼 연무는 어느 카메라든
  if (mode === 'follow') {
    camOffset.set(-Math.cos(heading) * 4.5, 2.2, Math.sin(heading) * 4.5);
    camera.position.lerp(walker.position.clone().add(camOffset), Math.min(1, dt * 4));
    camera.lookAt(walker.position.x, walker.position.y + 1.4, walker.position.z);
  } else if (mode === 'top') {
    camera.position.set(walker.position.x, walker.position.y + 260, walker.position.z + 140);
    camera.lookAt(walker.position);
  } else {
    if (!stationView && !(window as any).__labHold) controls.target.lerp(walker.position, Math.min(1, dt * 5));
    controls.update();
  }
  w.update(dt, walker.position, camera);
  const style = $<HTMLSelectElement>('style').value;
  if (realSky && style === 'real') realSky.apply(scene, w.sunDir, w.rainAmount);
  if (replicaSky && style === 'real' && lightPreset === 'replica' && w.rainAmount < 0.45) replicaSky.apply(scene, w.sunDir);
  backdrop ??= new Backdrop(scene, 'yangjae', (x, z) => w.groundAt(x, z));
  backdrop.update(camera, style === 'real');
  const now0 = performance.now();
  // 실사 파이프라인: 켜져 있고 사진 껍질(pano)이 꺼져 있을 때만 — 같은 프레임 안에서 동기로 그림 (스크린숏에 전체가 들어감)
  if (photorealOn && style === 'real' && !photoreal) ensurePhotoreal();
  const prNow = photorealOn && style === 'real' && !!photoreal;   // 실사 파이프라인을 켜면 사진 껍데기(PanoShell) 대신 그림 (예전엔 pano.enabled 가 기본 true 라 실사 길이 안 돌았음)
  if (prNow) renderer.domElement.style.filter = photoreal!.lutActive ? '' : renderer.domElement.style.filter;
  if (prNow) {
    photoreal!.grade = weather === 'overcast' && lightPreset === 'replica' ? GRADE.overcast : GRADE.neutral;
    const ws = weather === 'clear' || weather === 'sunset' || weather === 'night' ? WEATHER_SET[weather] : null;
    photoreal!.night = !!ws?.night && lightPreset === 'replica';
    photoreal!.ocForce = weather === 'overcast' ? true : ws ? false : null;
    if (ws && !flareSet) { flareSet = true; if (photoreal!.flare > 0) photoreal!.flare = ws.flare; }   // 렌즈 효과를 끈 사람은 그대로 끔
  }
  const panoOn = prNow ? (photoreal!.render(scene, camera, now0 / 1000), null) : style === 'real' ? pano.render(scene, camera, (x, z) => w.groundAt(x, z)) : (renderer.render(scene, camera), null);
  // 상태
  const now = performance.now();
  if (photorealOn && now - hudAt > 1000) prHud(now);   // 폰 단계 시험 화면 (?photoreal=1)
  if (now - statAt > 500) {
    statAt = now;
    const ri = renderer.info;
    const zone = w.zoneAt(walker.position.x, walker.position.z);
    $('stat').textContent = [
      `fps ${fps.toFixed(0)} · 그리기 ${ri.render.calls} · 삼각형 ${(ri.render.triangles / 1000).toFixed(0)}k · 기하 ${ri.memory.geometries} · 텍스처 ${ri.memory.textures}`,
      `칸 ${w.info.chunks}개 (반경 ${(w as any).radius})${partial ? ' · 지도 자료 받는 중(일부만 있음)' : ''}`,
      `위치 x ${walker.position.x.toFixed(0)} z ${walker.position.z.toFixed(0)} · ${zone.name}`,
      panoOn ? `실사 파노라마: ${panoOn.id}${panoOn.date ? ' (' + panoOn.date + ')' : ''} · ${panoOn.credit ?? ''}` : '',
      pathLabel ? `→ ${pathLabel}${path.length ? ` (남은 점 ${path.length})` : ''}${skipped ? ` · 막혀서 건너뛴 점 ${skipped}` : ''}` : '',
    ].filter(Boolean).join('\n');
  }
  if (now - sayAt > 3000) { sayAt = now; $('say').textContent = w.describe(walker.position.x, walker.position.z); }
}

makeWorld();
refreshMeta();
setInterval(refreshMeta, 30000);
camera.position.set(walker.position.x - 5, walker.position.y + 3, walker.position.z);
// Local survey links use a fixed vertical datum, independent of which DEM
// tiles have arrived on the first frame. Normal starts are unchanged.
function openStation() {
  const q = new URLSearchParams(location.search);
  const fields = q.get('view')?.split(',');
  if (!START || !q.has('at') || fields?.length !== 4 || fields.some(v => !v.trim())) return;
  const [pan, tilt, y, fov] = fields.map(Number);
  if (![pan,tilt,y,fov].every(Number.isFinite) || Math.abs(pan)>360 ||
      Math.abs(tilt)>89.99 || y < -100 || y > 1500 || fov<25 || fov>100) return;
  const a=THREE.MathUtils.degToRad(pan), b=THREE.MathUtils.degToRad(tilt);
  stationView=true;
  $<HTMLSelectElement>('cam').value='orbit';
  walker.visible=false;
  heading=Math.PI/2-a;
  controls.maxPolarAngle=Math.PI-.0001;
  camera.fov=fov;camera.updateProjectionMatrix();
  camera.position.set(START.x,y,START.z);
  controls.target.set(START.x+30*Math.sin(a)*Math.cos(b),y+30*Math.sin(b),START.z-30*Math.cos(a)*Math.cos(b));
  controls.update();
}
openStation();
frame();
(window as any).__lab = { get world() { return world; }, walker, camera, renderer, scene, goTo, controls, THREE, pano, renderEquirect, toLocal,
  /** 걷는 사람 방향 (라디안, 0 = 동쪽) — 시험 도구용 (scripts/render/gov-test.mjs) */
  get heading() { return heading; }, set heading(v: number) { heading = v; },
  /** 실사 파이프라인 토글 (기본 꺼짐). enabled 를 끄면 빛 프리셋(CSS 필터 포함)을 다시 적용 */
  photoreal: {
    get enabled() { return photorealOn; },
    set enabled(v: boolean) { photorealOn = v; if (!v) { photoreal?.suspend(); applyLightPreset(); } },
    get instance() { return photoreal; },
    ready: () => ensurePhotoreal().then(() => photoreal),
  },
  light: {
    params: LIGHT,
    get preset() { return lightPreset; },
    /** 'replica' | 'default' */
    set(p: LightPreset) { lightPreset = p; localStorage.setItem('rt.lab.light', p); applyLightPreset(); },
    /** 해 고도·방위(도, 북=0) — 사진 찍은 시각 */
    setSun(elev: number, az: number) { photoWeather(); this.refresh(); sunSet = [elev, az]; applyLightPreset(); },
    /** 날씨: 'overcast' (자유 이동 기본) | 'photo' (예전 사진 맞춤 기본값) */
    get weather() { return weather; },
    /** 지금 고른 배경·환경 하늘 HDRI 가 다 읽혔나 — 도구(pr-align·rv-align)는 setSky 뒤 이것을 기다렸다 찍음
     *  (2026-12-10: 흐림으로 연 페이지에서 사진 하늘로 바꾸면 2k HDRI 읽기에 6 초+ → 600 ms 뒤 찍은 관문 사진이 예전 하늘빛으로 밝게) */
    get skyReady() { return !!replicaSky && replicaSky.ready(LIGHT.bgSky) && replicaSky.ready(LIGHT.envSky); },
    /** 하늘 HDRI 읽기 상태 (시험용) */
    get skyState() { return replicaSky ? replicaSky.states() : null; },
    /** 날씨 그레이드 값 (흐림·중립) — 바꾸면 다음 프레임부터 */
    grade: GRADE,
    setWeather(w: Weather) { weather = w; Object.assign(LIGHT, LIGHT_PHOTO, w === 'overcast' ? WEATHER_OVERCAST : w === 'photo' ? {} : WEATHER_SET[w].light); if (w === 'clear' || w === 'sunset') sunSet = WEATHER_SET[w].sun; flareSet = false; this.refresh(); },
    /** 이 자리(보통 카메라 눈높이)에서 주변을 찍어 유리 반사로 — null 이면 하늘만 */
    get _cube() { return cubeRT; },
    bakeReflections(x?: number, y?: number, z?: number) { if (x == null) { setBakedGlass(null); return; } bakeReflections(x, y!, z!); },
    /** params 를 바꾼 뒤 부르면 노출·채도·빛 값이 바로 반영 */
    /** 사진 하늘 측정(rv-sky.py)으로 그날 하늘·해를 맞춤: deep(짙은 파랑 몫) 0.45↑ 맑음+뭉게구름(48d, 강한 해), 0.1↓ 연무(38d, 약한 해); blue 0.1↓ 흐림(misty) */
    setSky(blue: number, deep = blue * 0.5, msat = 0.15, gain = 1) {
      photoWeather();
      // 하늘 평균색 채도(msat): 0.2↑ 맑고 짙은 파랑(뭉게구름 또렷) / 0.06~0.2 연무 낀 파랑 / 0.06↓ 흐림 — blue 몫만으론 7/1 아침·6/30 오후 연무를 못 가름
      const clear = msat >= 0.2, hazy = !clear && msat >= 0.06 && blue >= 0.1;
      const t = Math.min(1, Math.max(0, (deep - 0.1) / 0.35)), mix = (a: number, b: number) => a + (b - a) * t;
      Object.assign(LIGHT, {
        // 하늘 종류는 파란 몫(blue)으로: 옅은 파랑 + 흰 구름(7/1 아침, blue≈0.5)도 뭉게구름 하늘, 해 세기만 deep 으로
        bgSky: blue < 0.1 || msat < 0.06 ? 'kloofendal_28d_misty_puresky' : clear ? 'kloofendal_48d_partly_cloudy_puresky' : 'kloofendal_38d_partly_cloudy_puresky',
        // 옅은 파랑 + 연무(blue≥0.4, deep<0.2: 7/1 10:27 의 1·2·10·32): 구름은 흐리게 번지고 하늘은 옅게
        bg: blue < 0.1 || msat < 0.06 ? 1.5 : hazy ? 1.6 : mix(1.4, 1.3), bgBlur: hazy ? 0.25 : mix(0.12, 0.05), exposure: mix(1.0, 1.05), env: mix(1.5, 1.1),
        // 연무 낀 날(1: 7/1 10:27)은 해가 가려 그림자가 흐릿 → 해 약하게, 하늘빛 많이
        sun: blue < 0.1 ? 1.0 : mix(0.8, 2.4), hemi: mix(0.4, 0.25), fogNear: mix(250, 400), fogFar: mix(3000, 4000), // 사진의 먼 숲·언덕은 옅은 연무만 (7/12: 194~239°)
      });
      if (blue < 0.1 || msat < 0.06) Object.assign(LIGHT, { sun: 0.4, env: 1.05, hemi: 0.3 });   // 흐린 날: 해 그림자 거의 없음, 사진은 밝은 하늘에 노출 → 면이 어두움 (노면 지도/사진 1.26~1.44 → ≈1)
      LIGHT.bg *= gain;   // 지점마다 하늘 밝기 한 값 (8방위 평균, rv-skygain.py)
      this.refresh();
    },
    refresh() { Object.assign(REPLICA_LIGHT, { sun: LIGHT.sun, sunColor: LIGHT.sunColor, hemi: LIGHT.hemi, hemiSky: LIGHT.hemiSky, hemiGround: LIGHT.hemiGround, fogColor: LIGHT.fogColor, fogNear: LIGHT.fogNear, fogFar: LIGHT.fogFar }); applyLightPreset(); },
  } };
