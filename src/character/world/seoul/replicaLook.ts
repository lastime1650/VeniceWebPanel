// 복제 구역(양재)의 "보이는 모습" — 빛 묶음·날씨 프리셋·하늘 HDRI·먼 산 배경
//  맵 실험실(maplab/main.ts)과 영상통화 무대(vrmStage 'seoul')가 같은 것을 쓴다 (값이 둘로 갈라지지 않게).
//  원래 maplab/main.ts 안에 있던 코드를 그대로 옮김 (2026-12-11) — 값·동작 같음.
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { REPLICA_LIGHT } from '../street';
import { setReplicaGlassEnv } from './replicaBuildings';
import { toLocal } from './seoulWorld';
import { ground3d, groundOn, groundIndex } from './ground';

// ── 빛 묶음: 복제 구역 '사진처럼' — 거리뷰(2026-06~07 여름 낮)의 옅은 연무 하늘
//  배경 하늘 Poly Haven kloofendal_38d_partly_cloudy_puresky, 환경광 kloofendal_28d_misty_puresky (CC0), 해는 사진 찍은 시각 자리(rv-align 이 __lab.light.setSun), 먼 곳 연무 + 노출·채도
// 값은 지점 1·2·7·8·12 사진과 하늘·밝기 분위(5~95%)·채도를 맞춰 고름 (2026-12-09)
//  AgX 톤 매핑 = 밝은 벽이 하얗게 날아가지 않고 창 격자가 남음 (사진처럼), 하늘 사진은 살짝 흐려 구름 결을 누그러뜨림
export const LIGHT = { exposure: 1.0, bg: 1.4, env: 1.2, saturate: 1.2, contrast: 1.25, tone: 'agx' as 'neutral' | 'agx' | 'aces', bgBlur: 0.12, ground: 0.3, glass: 0.35, glassBaked: 1.3, bgSky: 'kloofendal_38d_partly_cloudy_puresky', envSky: 'kloofendal_28d_misty_puresky', envSunCap: 0, ...REPLICA_LIGHT };
/** 사진 맞춤 기본값: 도구(rv-align·pr-align)가 setSky·setSun 을 부르면 여기서 시작 → 관문 렌더는 날씨 프리셋에 안 바뀜 */
export const LIGHT_PHOTO = { ...LIGHT };

/** 날씨 — 자유 이동의 기본은 흐림 (사용자 2026-12-10: "이 맵 기준은 흐림 기준으로 볼것임 … 좀 더 어두운 필터").
 *  빛·하늘·안개·노출만 (재질 albedo 그대로, 사진 화소 없음). ?weather=photo 면 예전 사진 맞춤 기본값.
 *  하늘: Poly Haven overcast_soil_puresky (CC0) — 구름 결이 보이는 고른 흐린 하늘, 해 원반 없음 */
export type Weather = 'overcast' | 'photo' | 'clear' | 'sunset' | 'night';
/** 날씨 프리셋 (2026-12-11 렌더 V1, 사용자: 맑음·흐림(기본)·노을·저녁) — ?weather=clear|overcast|sunset|night. 하늘 HDRI 는 Poly Haven CC0.
 *  해 : 하늘 비는 HDRI 를 재서 (위 반구 수평 조도; 실사 길의 하늘 = HDRI × env × envGain 1.3, 해 = 방향광):
 *  - 맑음: 배경·환경광 모두 구름 없는 kloofendal_43d_clear. 환경광 사본은 해 원반을 잘라냄(envSunCap 50: 하늘만 E_h 1.29, 해 E_h 4.18 at 43°).
 *          해 = 그 HDRI 의 해 직달 (4.18/sin43° = 6.1, 고도 60° 대기 질량 1.15 로 ≈ 6.8) × env 0.86 × 1.3 = 7.7 → 수평 해 : 하늘 ≈ 4.8 : 1 (맑은 날 실측 4~6).
 *          전체 수평 조도는 예전 판(≈ 8.3)과 같게 env 를 고름 → 자동 노출 그대로, 그늘만 깊어짐. 해 고도 60° 방위 115° (7/1 10:30 무렵)
 *          (2026-12-11 V1 검사: 예전 판은 해 원반 든 28d misty 환경광 6.0 : 해 2.1 = 거꾸로 → 맑음이 흐림처럼, 그림자 거의 안 보임)
 *  - 노을: belfast_sunset (해 원반 없음, 하늘 E_h 3.40 × 0.32 × 1.3 = 1.41), 해 고도 6° 방위 296°, 3000 K 남짓.
 *          해 직달 4.5 ≈ 하늘 수평 조도의 3.2 배 (고도 6°, 대기 질량 ≈ 9 의 맑은 저녁 실측 3~5) — 긴 그림자·해 받는 면만 주황
 *  - 저녁(밤): 해 끔, qwantani_night 하늘. 밤 카메라 노출 ×1500 (가로등 직접 빛과 같은 배율, Photoreal.nightLamp) 에서
 *          도시 밤하늘 ≈ 0.05 lx → 환경 0.0003 (E_h 2.02 × 0.0003 × 1.3 × 10⁵ / 1500 ≈ 0.05 lx). 빛은 있는 등만 (가로등·터널등·신호등·실내·간판 — 새 광원 없음) */
export const WEATHER_SET: Record<'clear' | 'sunset' | 'night', { light: Partial<typeof LIGHT>; sun: [number, number] | null; flare: number; night?: boolean }> = {
  clear: { light: { bgSky: 'kloofendal_43d_clear_puresky', envSky: 'kloofendal_43d_clear_puresky', envSunCap: 50, bg: 1.25, bgBlur: 0.05, env: 0.86, exposure: 1.05, sun: 7.7, hemi: 0.1, fogNear: 400, fogFar: 4000 }, sun: [60, 115], flare: 0.25 },
  sunset: { light: { bgSky: 'belfast_sunset_puresky', envSky: 'belfast_sunset_puresky', bg: 0.13, bgBlur: 0.05, env: 0.32, exposure: 1.05, sun: 4.5, sunColor: '#ffb06a', hemi: 0.03, fogColor: '#b8a594', fogNear: 250, fogFar: 3000 }, sun: [6, 296], flare: 0.25 },
  night: { light: { bgSky: 'qwantani_night_puresky', envSky: 'qwantani_night_puresky', bg: 0.0027, bgBlur: 0, env: 0.0003, exposure: 1.05, sun: 0, hemi: 0.00003, fogColor: '#121418', fogNear: 200, fogFar: 2500 }, sun: null, flare: 0.25, night: true },
};
export const WEATHER_OVERCAST: Partial<typeof LIGHT> = {
  bgSky: 'overcast_soil_puresky', envSky: 'overcast_soil_puresky',
  // 하늘 배경 = 빛을 주는 하늘과 같은 세기 (배경 bg × 실사 skyGain 1.35 ≈ 환경 env × 실사 흐림 envGain 2.2) — 흐린 날 하늘은 어느 면보다 밝음
  //  노출 0.45: 자동 노출이 바꾼 몫의 31% 를 되찾음 → 순 ≈ 0.8 배 (사용자 "좀 더 어두운 필터") — 렌더 세션 A/B refs/render/overcast/ 2026-12-10
  bg: 1.63, bgBlur: 0.0, env: 1.0, sun: 0.35, hemi: 0.22, exposure: 0.45,
  hemiSky: '#dfe2e5', hemiGround: '#7d7a74', fogColor: '#a9aeb3', fogNear: 90, fogFar: 1900,
};
/** 날씨 그레이드 (실사 카메라 판, 화면 공간): 흐림 = 조금 어둡고 덜 채도, 대비는 가림(AO·볼륨)에서 */
export const GRADE = { neutral: { gamma: 1, sat: 1, contrast: 1, pivot: 0.45 }, overcast: { gamma: 1.15, sat: 0.85, contrast: 1.1, pivot: 0.42 } };
export const parseWeather = (w: string | null | undefined): Weather => ((['overcast', 'photo', 'clear', 'sunset', 'night'] as string[]).includes(w ?? '') ? (w as Weather) : 'overcast');

/** 빛 값(LIGHT)을 길(REPLICA_LIGHT)에 넘김 — 해·하늘빛·안개 */
export function pushReplicaLight() {
  Object.assign(REPLICA_LIGHT, { sun: LIGHT.sun, sunColor: LIGHT.sunColor, hemi: LIGHT.hemi, hemiSky: LIGHT.hemiSky, hemiGround: LIGHT.hemiGround, fogColor: LIGHT.fogColor, fogNear: LIGHT.fogNear, fogFar: LIGHT.fogFar });
}
/** 날씨 프리셋을 빛 값에 적용 (사진 맞춤 기본값에서 시작). 맑음·노을이면 해 자리(고도°, 방위°)를 돌려줌 */
export function applyWeather(w: Weather): [number, number] | null {
  Object.assign(LIGHT, LIGHT_PHOTO, w === 'overcast' ? WEATHER_OVERCAST : w === 'photo' ? {} : WEATHER_SET[w].light);
  pushReplicaLight();
  return w === 'clear' || w === 'sunset' ? WEATHER_SET[w].sun : null;
}
export const toneMappingOf = (t: typeof LIGHT.tone) => ({ neutral: THREE.NeutralToneMapping, agx: THREE.AgXToneMapping, aces: THREE.ACESFilmicToneMapping }[t]);

/** 유리 반사 = 그 자리에서 찍은 주변 (큐브 카메라): 하늘 + 맞은편 건물·나무 — 실제 유리처럼 (rv-align 이 지점마다 bake). 없으면 하늘만 */
let bakedGlass: THREE.Texture | null = null;
export const getBakedGlass = () => bakedGlass;
export function setBakedGlass(t: THREE.Texture | null) { bakedGlass?.dispose(); bakedGlass = t; }

export class ReplicaSky {
  /** 배경 하늘 / 환경광 하늘 (따로 고를 수 있음 — 배경은 사진의 옅은 푸른 하늘, 환경광은 연무 낀 중립 하늘) */
  private cache = new Map<string, { tex: THREE.DataTexture; env: THREE.Texture; azimuth: number } | 'loading'>();
  private pm: THREE.PMREMGenerator | null;
  // 새 렌더 경로(?renderer=webgpu): WebGL PMREMGenerator 를 못 씀 → 환경은 등장방형 그대로 (WebGPURenderer 가 PMREM 을 만듦)
  constructor(r: THREE.WebGLRenderer) { this.pm = (r as unknown as { isWebGPURenderer?: boolean }).isWebGPURenderer ? null : new THREE.PMREMGenerator(r); }
  /** 그 하늘이 읽혔나 (없으면 읽기 시작) */
  ready(name: string) { return !!this.get(name); }
  private get(name: string) {
    // envSunCap (맑음 프리셋): 환경광 사본에서 해 원반을 잘라냄 — 해는 방향광이 줌 (두 번 세지 않게). 값이 다르면 따로 캐시
    const cap = LIGHT.envSunCap, key = cap > 0 ? `${name}@${cap}` : name;
    const c = this.cache.get(key);
    if (c === 'loading') return null;
    if (c) return c;
    this.cache.set(key, 'loading');
    const url = name === 'overcast_soil_puresky' ? `/hdri/${name}_1k.hdr` : `/hdri/${name.startsWith('kloofendal_48d') ? '' : 'replica/'}${name}_2k.hdr`;
    new HDRLoader().setDataType(THREE.HalfFloatType).load(url, (t) => {
      t.mapping = THREE.EquirectangularReflectionMapping;
      const g = groundedCopy(t, cap);
      this.cache.set(key, { tex: t, env: this.pm ? this.pm.fromEquirectangular(g).texture : g, azimuth: brightestAzimuth(t) });
    });
    return null;
  }
  apply(scene: THREE.Scene, sunDir: THREE.Vector3) {
    const bg = this.get(LIGHT.bgSky), env = this.get(LIGHT.envSky);
    if (!bg || !env) return;
    const want = Math.atan2(sunDir.z, sunDir.x);
    scene.background = bg.tex; scene.environment = env.env;
    scene.backgroundRotation.set(0, want - bg.azimuth, 0); scene.environmentRotation.set(0, want - env.azimuth, 0);
    scene.backgroundIntensity = LIGHT.bg; scene.environmentIntensity = LIGHT.env;
    if (bakedGlass) setReplicaGlassEnv(bakedGlass, 0, LIGHT.env * LIGHT.glassBaked);
    else setReplicaGlassEnv(env.env, want - env.azimuth, LIGHT.env * LIGHT.glass);
    scene.backgroundBlurriness = LIGHT.bgBlur; // 사진의 하늘은 부드러운 연무 — 구름 결을 흐림
  }
  /** 읽은 하늘 목록 (시험용) */
  states() { return [...this.cache.entries()].map(([k, v]) => `${k}:${v === 'loading' ? 'loading' : 'ok'}`); }
}

/** 환경광용 사본: puresky HDRI 의 아래 반구(지평선 아래)는 안개빛으로 밝아 유리가 하얗게 비침 →
 *  땅·건물이 있는 것처럼 어둡게 (지평선 아래 3% 에 걸쳐 LIGHT.ground 배로) */
function groundedCopy(tex: THREE.DataTexture, sunCap = 0) {
  const { data, width, height } = tex.image as { data: Uint16Array | Float32Array; width: number; height: number };
  const d = data.slice() as Uint16Array | Float32Array, half = d instanceof Uint16Array;
  const h0 = height / 2, blend = height * 0.03;
  for (let y = Math.floor(h0); y < height; y++) {
    const k = 1 + (LIGHT.ground - 1) * Math.min(1, (y - h0) / blend);
    for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) {
      const i = (y * width + x) * 4 + c;
      d[i] = half ? THREE.DataUtils.toHalfFloat(THREE.DataUtils.fromHalfFloat(d[i]) * k) : (d[i] as number) * k;
    }
  }
  if (sunCap > 0) for (let i = 0; i < d.length; i += 4) {   // 휘도 sunCap 넘는 화소(해 원반·둘레) = sunCap 으로 (색은 그대로)
    const g = (j: number) => half ? THREE.DataUtils.fromHalfFloat(d[j]) : (d[j] as number);
    const l = g(i) * 0.2126 + g(i + 1) * 0.7152 + g(i + 2) * 0.0722; if (l <= sunCap) continue;
    for (let c = 0; c < 3; c++) { const v = g(i + c) * (sunCap / l); d[i + c] = half ? THREE.DataUtils.toHalfFloat(v) : v; }
  }
  const t = new THREE.DataTexture(d, width, height, tex.format as THREE.PixelFormat, tex.type);
  t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = tex.colorSpace; t.flipY = tex.flipY; t.needsUpdate = true;
  return t;
}
/** 하늘 사진에서 가장 밝은 곳(해)의 방위 — realism.ts 의 sunAzimuth 와 같은 셈 */
function brightestAzimuth(tex: THREE.DataTexture) {
  const { data, width, height } = tex.image as { data: Uint16Array | Float32Array; width: number; height: number };
  const f = data instanceof Uint16Array ? (i: number) => THREE.DataUtils.fromHalfFloat(data[i]) : (i: number) => data[i];
  let best = -1, bi = 0;
  for (let y = 0; y < height / 2; y += 2) for (let x = 0; x < width; x += 2) {
    const i = (y * width + x) * 4, l = f(i) * 0.2126 + f(i + 1) * 0.7152 + f(i + 2) * 0.0722;
    if (l > best) { best = l; bi = x; }
  }
  return ((bi + 0.5) / width - 0.5) * Math.PI * 2;
}

/** 먼 산 배경 (복제 구역 둘레 2~16 km): Copernicus GLO-30 고도 (public/backdrop/<구역>.dem.png, scripts/seoul/dem-bake.py)
 *  사진의 지평선 산(우면산·청계산·관악산 쪽)처럼 — 거리만큼 연무에 묻힘. 카메라 먼 면(3 km) 안에 들도록 카메라 쪽으로 줄여 그리고,
 *  깊이 없이 하늘 바로 다음(도시보다 먼저)에 그려 도시가 늘 앞에 옴 */
export class Backdrop {
  mesh: THREE.Mesh | null = null;
  private centre = new THREE.Vector3();
  private centerH = 0; private ref: number | null = null;
  constructor(private scene: THREE.Scene, area: string, groundAt: (x: number, z: number) => number) {
    Promise.all([(groundOn() && ground3d() ? groundIndex().then((ix) => { if (ix) this.ref = ix.datum; }) : fetch(`/backdrop/${area}.ground.json`).then((r) => r.json()).then((g) => { this.ref = g.ref; })).catch(() => {}), fetch(`/backdrop/${area}.dem.json`).then((r) => r.json()), new Promise<HTMLImageElement>((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = `/backdrop/${area}.dem.png`; })])
      .then(([, meta, im]) => this.build(meta, im, groundAt)).catch(() => {});
  }
  private build(meta: { lat: number; lon: number; half: number; step: number; n: number; centerH: number }, im: HTMLImageElement, _groundAt: (x: number, z: number) => number) {
    const n = meta.n, cv = document.createElement('canvas'); cv.width = n; cv.height = n;
    const g = cv.getContext('2d')!; g.drawImage(im, 0, 0); const px = g.getImageData(0, 0, n, n).data;
    const c = toLocal(meta.lat, meta.lon); this.centerH = meta.centerH;
    this.centre.set(c.x, 0, c.z);
    const KX = 111320 * Math.cos((meta.lat * Math.PI) / 180), KZ = 110574;
    const pos = new Float32Array(n * n * 3), h = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, x = -meta.half + i * meta.step, z = -meta.half + j * meta.step;
      const p = toLocal(meta.lat - z / KZ, meta.lon + x / KX);
      h[k] = (px[k * 4] * 256 + px[k * 4 + 1]) / 10;
      pos.set([p.x, h[k], p.z], k * 3);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    // 먼 삼각형부터 (깊이 없이 그리므로 화가 순서), 도심 700 m 안은 빼고 (도시가 늘 앞에 그려짐)
    const tris: [number, number, number, number][] = [];
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + 1, cc = a + n, d = cc + 1;
      const x = -meta.half + (i + 0.5) * meta.step, z = -meta.half + (j + 0.5) * meta.step, dist = Math.hypot(x, z);
      if (dist < 380 || dist > meta.half) continue;
      tris.push([dist, a, cc, b], [dist, b, cc, d]);
    }
    tris.sort((p, q) => q[0] - p[0]);
    geo.setIndex(tris.flatMap((t) => [t[1], t[2], t[3]]));
    geo.computeVertexNormals();
    // 색: 산은 숲 초록(비탈은 어둡게), 낮은 평지(도시)는 회갈색, 멀수록 연무색
    const nor = geo.getAttribute('normal') as THREE.BufferAttribute, col = new Float32Array(n * n * 3);
    const forest = new THREE.Color('#2f4a2c'), urban = new THREE.Color('#8d8a84'), haze = new THREE.Color('#8ba0b8') /* 사진의 먼 산 색 (7: 194° 126,139,150 / 2: 194° 112,138,161) — 대기 원근의 푸른 회색 */, tmp = new THREE.Color();
    const base = this.ref ?? meta.centerH;   // 지도 땅 높이 0 의 실제 고도
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, x = -meta.half + i * meta.step, z = -meta.half + j * meta.step, dist = Math.hypot(x, z);
      const shade = 0.55 + 0.45 * Math.max(0, nor.getX(k) * 0.45 + nor.getY(k) * 0.75 + nor.getZ(k) * 0.35);
      const hill = THREE.MathUtils.smoothstep(h[k] - base, 12, 45);   // 숲 덮인 언덕(말죽거리공원·우면산)은 초록
      tmp.copy(urban).lerp(forest, hill).multiplyScalar(shade);
      tmp.lerp(haze, Math.min(0.9, 0.3 + 0.7 * (1 - Math.exp(-Math.max(0, dist - 700) / 5000))));
      col.set([tmp.r, tmp.g, tmp.b], k * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthTest: false, depthWrite: false });
    this.mesh = new THREE.Mesh(geo, mat); this.mesh.renderOrder = -100; this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.scene.add(this.mesh);
  }
  /** 카메라 둘레로 줄여 (보이는 각도는 같음) 먼 면 안에 */
  update(cam: THREE.Camera, on: boolean) {
    if (!this.mesh) return;
    this.mesh.visible = on; if (!on) return;
    const s = 0.15;
    this.mesh.scale.setScalar(s);
    this.mesh.position.copy(cam.position).multiplyScalar(1 - s);
    // 고도 0 맞춤: 땅 굽기(ground-bake)의 기준 높이(ref) — 지도 땅과 같은 기준 (없으면 가운데 DEM). ?ground=3d: 서울 땅 index 의 datum (y = 고도 − datum)
    this.mesh.position.y += -(this.ref ?? this.centerH) * s;
  }
  dispose() { if (!this.mesh) return; this.scene.remove(this.mesh); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh = null; }
}
