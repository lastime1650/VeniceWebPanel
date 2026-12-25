// 길거리 맵 (애니메이션 풍): 4차선 도로, 보도, 가로수, 가로등, 전봇대와 전선, 가게가 있는 건물, 오가는 차, 하늘·구름, 날씨
// 도로는 x축 방향으로 끝없이 이어진다 (캐릭터 주변 구간만 만들고 지나간 구간은 재활용).
// 좌표: 도로 중심 z=0, 동쪽(+x)으로 걷는 캐릭터의 오른쪽(+z)이 가게 쪽 보도.
import * as THREE from 'three';
import { leafClusterTexture } from './toon';
import { toon, roadTexture, paverTexture, tactileTexture, windowTexture, signTexture, storefrontTexture, cloudTexture, setWetness, registerWet, windowTextureReal, windowRoughness, storefrontTextureReal, roadMarkingsTexture, type WorldMat } from './toon';
import { isReal, pbrMaterial, realSurface } from '../render/realism';
import { makeCar, type CarKind } from './props';
import type { WorldMap, Zone, Point, Place, Obstacle, Landmark as MapLandmark, Mover } from './map';
import { headingOf } from './map';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const WIRE_MAT = new THREE.LineBasicMaterial({ color: '#3a3a40' });

export const ROAD_HALF = 6.4;          // 4차선
export const SIDEWALK_W = 3.8;
export const CURB_H = 0.15;
export const WALK_Z = ROAD_HALF + 1.7;  // 캐릭터가 걷는 선
export const BUILD_Z = ROAD_HALF + SIDEWALK_W + 0.4;
const BENCH_Z = ROAD_HALF + SIDEWALK_W - 0.6;
const SEAT_Y = CURB_H + 0.49;
const CAR_NAME: Record<CarKind, string> = { sedan: '승용차', taxi: '택시', suv: 'SUV', bus: '버스', truck: '트럭' };
/** 가게 이름의 다른 말 */
const SHOP_ALIAS: [RegExp, string][] = [
  [/빵집|빵가게|제과/, '베이커리'], [/커피|카페/, '카페 하루'], [/꽃가게|꽃 가게/, '꽃집'], [/편의|마트/, '편의점'],
  [/김밥/, '김밥천국'], [/아이스크림|아이스/, '아이스크림'], [/책방|서점/, '서점'], [/안경/, '안경점'],
];
const CHUNK = 24;

function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

const SHOPS: [string, string, string][] = [
  ['카페 하루', '#6b4a3a', '#fff3e0'], ['편의점', '#1f8f5a', '#ffffff'], ['꽃집', '#f39ab8', '#ffffff'], ['베이커리', '#c98a4b', '#fffaf0'],
  ['약국', '#2f7fd6', '#ffffff'], ['분식', '#e5533d', '#fff8e1'], ['서점', '#3b4a7a', '#f5f0e0'], ['안경점', '#4b5563', '#ffffff'],
  ['세탁소', '#5bb0d9', '#ffffff'], ['치킨', '#f2a32b', '#3a1f00'], ['네일샵', '#c17ad6', '#ffffff'], ['문구점', '#7cc36b', '#ffffff'],
  ['떡볶이', '#d93d5f', '#fff1f1'], ['아이스크림', '#7fd3e8', '#ffffff'], ['김밥천국', '#f3d34a', '#3a2a00'], ['노래방', '#5a3fa0', '#ffe14d'],
];
const WALL = ['#f6e8d8', '#f4d6d9', '#d8eadf', '#d9e5f3', '#efe3c6', '#e6e1ea', '#f7dcc7', '#cfe0e8', '#f2efe6', '#e8d5c4'];

export interface Landmark { x: number; side: 1 | -1; name: string }
export type Weather = 'clear' | 'rain';
/** 빛 묶음: default = 평소(맑은 날 게임 빛), replica = 복제 구역 '사진처럼' (거리뷰 2026-06~07 여름 낮의 옅은 연무 하늘) */
export type LightPreset = 'default' | 'replica';
/** replica 빛 값 — 사진·지도 색 통계를 맞춰 고른 값 (맵 실험실에서 __lab.light.params 로 바로 바꿔 볼 수 있음) */
export const REPLICA_LIGHT = {
  sun: 1.5, sunColor: '#fff4e6',
  hemi: 0.3, hemiSky: '#e4e8ec', hemiGround: '#8c877e',
  fogColor: '#d9e0e8', fogNear: 300, fogFar: 3500,
};
/** 차 하나를 사람 말로 (예: "흰 택시") */
export interface CarRef { id: number; name: string; dir: 1 | -1 }
export type WorldEvent =
  | { kind: 'rain_start' } | { kind: 'rain_stop' } | { kind: 'heat'; temp: number } | { kind: 'cool'; temp: number }
  | { kind: 'horn' } | { kind: 'car_pass'; near: boolean }
  // 사람이 차도에 있을 때 차들이 하는 일 (운전자의 반응 시간·제동 거리에 따라 그때그때 다르게 일어남)
  | { kind: 'honk_at'; car: CarRef; impatient: boolean }
  | { kind: 'screech'; car: CarRef }
  | { kind: 'car_stopped'; car: CarRef }
  | { kind: 'impact'; car: CarRef; speed: number; vx: number };

/** 차들이 피하거나 부딪힐 수 있는 사람 (캐릭터가 매 프레임 알려 줌) */
export interface Pedestrian { x: number; z: number; vx: number; vz: number; down: boolean }

interface Chunk { i: number; group: THREE.Group; shops: Landmark[]; marks: MapLandmark[]; obstacles: Obstacle[]; crosswalks: number[] }
interface Car {
  id: number; group: THREE.Group; length: number; width: number; lane: number; dir: 1 | -1; kind: CarKind; colorName: string; tail: WorldMat;
  /** 지금 속도·원하는 속도 (m/s), 가속도 (m/s², 브레이크 반응을 부드럽게) */
  v: number; cruise: number; acc: number; passed: boolean;
  hazardAt: number; noticeAt: number; honked: boolean; screeched: boolean; stopNoted: boolean;
  stoppedSince: number; nextHonk: number; honks: number; holdUntil: number; hitAt: number;
}

export class StreetWorld implements WorldMap {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private clouds: THREE.Sprite[] = [];
  private chunks = new Map<number, Chunk>();
  private strips: THREE.Mesh[] = [];
  private cars: Car[] = [];
  private rain!: THREE.LineSegments;
  private rainPos!: Float32Array;
  private rainN = 3500;
  protected fog!: THREE.Fog;
  // 상태
  weather: Weather = 'clear';
  /** 흐린 하늘 (서울 무대의 흐림 빛 묶음) — 비가 아닐 때 '흐림'으로 말함 (화면 하늘과 캐릭터가 아는 날씨가 같게) */
  overcast = false;
  /** 빛 묶음 (replica = 사진처럼; 비·날씨는 그대로 섞임) */
  lightPreset: LightPreset = 'default';
  private wideShadow = false;
  rainAmount = 0;             // 0~1 (서서히)
  temperature = 22;
  private tempShown = 22;
  /** 맵 안의 시각 (분, 자정 기준). 오전 10:00 시작, 실제 시간과 같은 속도로 흐름 */
  clockMin = 10 * 60;
  onEvent?: (e: WorldEvent) => void;
  /** 우산 안쪽에는 빗줄기를 그리지 않기 위한 정보 */
  umbrellaShelter: { center: THREE.Vector3; radius: number; open: boolean } | null = null;
  private focusX = 0;
  private hornCooldown = 0;
  private t = 0;
  /** 캐릭터 (차들이 보고 멈추거나 부딪힘) */
  ped: Pedestrian | null = null;

  private mats: { road: WorldMat; paver: WorldMat; tactile: WorldMat } = {
    road: new THREE.MeshToonMaterial(), paver: new THREE.MeshToonMaterial(), tactile: new THREE.MeshToonMaterial(),
  };
  /** 실사: 하늘은 사진(HDRI)이 대신하므로 그라데이션 하늘·구름 스프라이트는 숨김 */
  readonly real = isReal();
  /** 해 방향 (오전 10시, 동남쪽 중간 높이) — 실사 하늘 사진도 이쪽에 해가 오게 돌림 */
  readonly sunDir = new THREE.Vector3(0.55, 0.62, -0.56).normalize();
  /** 해를 고도·방위(도, 북=0 시계방향)로 놓기 — 복제 구역 비교에서 사진 찍은 시각의 해 자리 */
  setSunAngles(elevDeg: number, azDeg: number) {
    const e = THREE.MathUtils.degToRad(elevDeg), a = THREE.MathUtils.degToRad(azDeg);
    this.sunDir.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
  }

  /** false면 이 길거리(도로·가게·차)는 만들지 않고 하늘·해·날씨·비만 (다른 맵이 이걸 이어받아 씀) */
  protected readonly streetOn: boolean;

  constructor(private scene: THREE.Scene, opts: { street?: boolean } = {}) {
    this.streetOn = opts.street !== false;
    // 빛: 오전 10시 해는 동남쪽 중간 높이
    this.hemi = new THREE.HemisphereLight(0xcfe6ff, 0x8f8574, 1.15);
    this.sun = new THREE.DirectionalLight(0xfff2dc, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 120;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.group.add(this.hemi, this.sun, this.sun.target);

    // 하늘 (그라데이션 구)
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color('#3f8fe6') }, horizon: { value: new THREE.Color('#d3ecff') }, gray: { value: 0 } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform float gray; varying vec3 vP;
        void main(){ float h = clamp(vP.y, 0.0, 1.0); vec3 c = mix(horizon, top, pow(h, 0.55));
        vec3 g = mix(vec3(0.70,0.73,0.77), vec3(0.47,0.51,0.57), h); gl_FragColor = vec4(mix(c, g, gray), 1.0);
        #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(450, 32, 16), this.skyMat);
    this.sky.renderOrder = -1;
    this.sky.visible = !this.real;
    this.group.add(this.sky);
    for (let i = 0; i < 16; i++) {
      const tex = cloudTexture(1000 + i * 77);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: false, depthWrite: false, transparent: true }));
      const s = 70 + (i % 4) * 25;
      sp.scale.set(s * 2, s, 1);
      sp.userData.offset = new THREE.Vector3((i / 16) * 700 - 350, 70 + ((i * 37) % 80), (i % 2 ? -1 : 1) * (200 + ((i * 53) % 120)));
      sp.visible = !this.real;
      this.clouds.push(sp);
      this.group.add(sp);
    }

    // 도로·보도 띠 (캐릭터를 따라 움직이는 긴 판, 텍스처 주기에 맞춰 위치를 끊어서 이음매 안 보이게)
    if (this.streetOn) this.buildStrips();

    // 비
    this.rainPos = new Float32Array(this.rainN * 6);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#c9d6ea', transparent: true, opacity: 0.55, fog: false }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.group.add(this.rain);
    for (let i = 0; i < this.rainN; i++) this.respawnDrop(i, new THREE.Vector3(), true);

    if (this.streetOn) this.buildCars();

    this.fog = new THREE.Fog('#d3ecff', 70, 330);
    scene.add(this.group);
    scene.fog = this.fog;
  }

  private buildStrips() {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(400, ROAD_HALF * 2), this.mats.road);
    road.rotation.x = -Math.PI / 2;
    road.receiveShadow = true;
    if (this.real) {
      // 실사: 아스팔트 사진(3.5m 반복) + 그 위에 닳은 차선 페인트를 따로 얹음
      this.mats.road = registerWet('road', pbrMaterial('asphalt', 3.5, { tint: '#a9a9a9' }));
      road.material = this.mats.road;
      const mk = roadMarkingsTexture(ROAD_HALF);
      mk.repeat.set(400 / 8, 1);
      const markMat = new THREE.MeshStandardMaterial({ map: mk, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
      registerWet('roadMarks', markMat);
      const marks = new THREE.Mesh(new THREE.PlaneGeometry(400, ROAD_HALF * 2), markMat);
      marks.rotation.x = -Math.PI / 2;
      marks.position.y = 0.004;
      marks.receiveShadow = true;
      this.strips.push(marks);
      this.mats.paver = registerWet('paver', pbrMaterial('paver', 1.6, { tint: '#d6cbbd' }));
    } else {
      const roadTex = roadTexture(ROAD_HALF);
      roadTex.repeat.set(400 / 8, 1);
      this.mats.road = toon('#ffffff', { map: roadTex, key: 'road' });
      road.material = this.mats.road;
      const pav = paverTexture();
      pav.repeat.set(400 / 2, SIDEWALK_W / 2);
      this.mats.paver = toon('#ffffff', { map: pav, key: 'paver' });
    }
    const tac = tactileTexture();
    tac.repeat.set(400 / 0.3, 1);
    this.mats.tactile = toon('#ffffff', { map: tac, key: 'tactile' });
    this.strips.push(road);
    for (const side of [1, -1]) {
      const curb = this.real ? registerWet('curb', pbrMaterial('concrete', 1.2, { tint: '#c9c9c6' })) : toon('#bfc3c9');
      const walk = new THREE.Mesh(new THREE.BoxGeometry(400, CURB_H, SIDEWALK_W), [curb, curb, this.mats.paver, curb, this.real ? curb : toon('#cfd2d6'), this.real ? curb : toon('#cfd2d6')]);
      walk.position.set(0, CURB_H / 2, side * (ROAD_HALF + SIDEWALK_W / 2));
      walk.receiveShadow = true;
      const tactile = new THREE.Mesh(new THREE.PlaneGeometry(400, 0.3), this.mats.tactile);
      tactile.rotation.x = -Math.PI / 2;
      tactile.position.set(0, CURB_H + 0.003, side * (ROAD_HALF + SIDEWALK_W * 0.62));
      tactile.receiveShadow = true;
      this.strips.push(walk, tactile);
    }
    // 건물 뒤쪽 땅
    const back = new THREE.Mesh(new THREE.PlaneGeometry(400, 200), this.real ? registerWet('back', pbrMaterial('concrete', 2.5, { tint: '#a8a29a' })) : toon('#b9b2a6'));
    back.rotation.x = -Math.PI / 2;
    back.position.y = -0.02;
    this.strips.push(back);
    for (const m of this.strips) this.group.add(m);
  }

  private buildCars() {
    const r = rng(42);
    const kinds: CarKind[] = ['sedan', 'sedan', 'suv', 'taxi', 'sedan', 'suv', 'bus', 'sedan', 'truck', 'taxi', 'sedan', 'suv', 'sedan', 'sedan'];
    kinds.forEach((kind, i) => {
      const { group, length, width, colorName, tail } = makeCar(kind, r);
      const lane = i % 4;
      const dir: 1 | -1 = lane < 2 ? 1 : -1; // 우측통행: 동쪽(+x)으로 가는 차는 +z 쪽 차선
      const z = dir === 1 ? (lane === 0 ? 1.6 : 4.8) : (lane === 2 ? -1.6 : -4.8);
      group.position.set(-150 + r() * 300, 0, z);
      group.rotation.y = dir === 1 ? 0 : Math.PI;
      const cruise = kind === 'bus' || kind === 'truck' ? 9 + r() * 2 : 10 + r() * 5;
      this.cars.push({
        id: i, group, length, width, lane, dir, kind, colorName, tail, v: cruise, cruise, acc: 0, passed: false,
        hazardAt: -1, noticeAt: Infinity, honked: false, screeched: false, stopNoted: false, stoppedSince: -1, nextHonk: 0, honks: 0, holdUntil: 0, hitAt: -99,
      });
      this.group.add(group);
    });
    // 같은 차선에서 겹쳐 시작하지 않게 간격 벌리기
    for (const c of this.cars) for (const o of this.cars) if (o !== c && o.lane === c.lane && Math.abs(o.group.position.x - c.group.position.x) < 14) o.group.position.x += 30;
  }

  dispose() {
    this.scene.remove(this.group);
    this.scene.fog = null;
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
    });
  }

  // ── 상태 바꾸기 (나중에 상황 연출 LLM이 호출)
  setRain(on: boolean) {
    if ((this.weather === 'rain') === on) return;
    this.weather = on ? 'rain' : 'clear';
    this.onEvent?.(on ? { kind: 'rain_start' } : { kind: 'rain_stop' });
  }
  setTemperature(c: number) {
    const prev = this.temperature;
    this.temperature = c;
    if (c >= 33 && prev < 33) this.onEvent?.({ kind: 'heat', temp: c });
    else if (c < 30 && prev >= 33) this.onEvent?.({ kind: 'cool', temp: c });
  }
  /** 옆 차도에서 차가 경적을 울리며 지나감 */
  honk() {
    // 캐릭터 뒤쪽에서 다가오는 가장 가까운 동쪽 방향 차를 바로 옆으로 끌어와 지나가게 한다
    const c = this.cars.filter((c) => c.dir === 1 && c.kind !== 'bus').sort((a, b) => Math.abs(a.group.position.x - (this.focusX - 25)) - Math.abs(b.group.position.x - (this.focusX - 25)))[0];
    if (c) { c.group.position.x = this.focusX - 28; c.v = c.cruise = 16; c.passed = false; }
    this.hornCooldown = 0;
    this.onEvent?.({ kind: 'horn' });
  }

  get timeText() {
    const h = Math.floor(this.clockMin / 60) % 24, m = Math.floor(this.clockMin % 60);
    return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(m).padStart(2, '0')}`;
  }
  get weatherText() {
    if (this.weather === 'rain') return '비';
    if (this.temperature >= 33) return '폭염';
    return this.overcast ? '흐림' : '맑음';
  }

  /** 지금 캐릭터 주변 가게 (앞뒤 25m) */
  nearbyShops(x: number) {
    const out: { name: string; dist: number; side: 1 | -1 }[] = [];
    for (const ch of this.chunks.values()) for (const s of ch.shops) {
      const d = s.x - x;
      if (Math.abs(d) < 25) out.push({ name: s.name, dist: d, side: s.side });
    }
    return out.sort((a, b) => Math.abs(a.dist) - Math.abs(b.dist)).slice(0, 4);
  }

  /** 캐릭터 LLM에게 줄 지금 상황 설명 */
  describe(x: number, _z = 0) {
    const shops = this.nearbyShops(x).map((s) => `${s.name}(${s.side === 1 ? '바로 옆' : '길 건너편'}${s.dist > 3 ? ' 조금 앞' : s.dist < -3 ? ' 지나온 뒤쪽' : ''})`);
    const w = this.weather === 'rain'
      ? '비가 내리고 있다'
      : this.temperature >= 33 ? `햇볕이 쨍쨍하고 엄청 덥다 (기온 ${Math.round(this.temperature)}도)` : `맑고 화창하다 (기온 ${Math.round(this.temperature)}도)`;
    return `지금 시각 ${this.timeText}, ${w}. 너는 4차선 차도(가운데 노란 중앙선, 양쪽에 인도와 가게들)가 있는 동네 길에 혼자 나와 있다(아침 산책). 차들이 오간다. 근처 가게: ${shops.join(', ') || '주택가'}.`;
  }

  update(dt: number, focus: THREE.Vector3, camera: THREE.Camera) {
    this.clockMin += dt / 60;
    this.focusX = focus.x;
    const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);

    // 구간 생성·재활용 (뒤쪽이 화면에 더 많이 보이므로 뒤로 더 길게)
    if (this.streetOn) {
      const ci = Math.floor(focus.x / CHUNK);
      const want = new Set<number>();
      for (let i = ci - 6; i <= ci + 4; i++) want.add(i);
      for (const [i, ch] of this.chunks) if (!want.has(i)) {
        this.group.remove(ch.group);
        ch.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); // 지나간 구간의 기하 해제 (재질·텍스처는 공유라 유지)
        this.chunks.delete(i);
      }
      for (const i of want) if (!this.chunks.has(i)) { const ch = this.buildChunk(i); this.chunks.set(i, ch); this.group.add(ch.group); }
      // 띠는 텍스처 주기(8m) 단위로만 옮김
      const snap = Math.round(focus.x / 8) * 8;
      for (const s of this.strips) s.position.x = snap;
    }
    this.sky.position.copy(camPos);
    for (const c of this.clouds) {
      const o = c.userData.offset as THREE.Vector3;
      o.x += dt * 1.2;
      if (o.x > 380) o.x -= 760;
      c.position.set(camPos.x + o.x, o.y, o.z);
    }
    // 그림자 카메라를 캐릭터 주변에
    const sunDir = this.sunDir;
    this.sun.target.position.copy(focus);
    // 사진처럼(복제) 화면: 남서쪽 탑들의 그림자가 가로수·숲에 닿도록 그림자 상자를 넓게 (±75 m, 해 쪽 200 m)
    const wide = this.lightPreset === 'replica' && this.real;
    if (wide !== this.wideShadow) {
      this.wideShadow = wide;
      const sc = this.sun.shadow.camera, e = wide ? 75 : 22;
      sc.left = -e; sc.right = e; sc.top = e; sc.bottom = -e; sc.far = wide ? 450 : 120; sc.updateProjectionMatrix();
      this.sun.shadow.mapSize.set(wide ? 4096 : 2048, wide ? 4096 : 2048);
      this.sun.shadow.map?.dispose(); this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    this.sun.position.copy(focus).addScaledVector(sunDir, wide ? 200 : 60);

    // 차
    this.hornCooldown += dt;
    this.t += dt;
    this.updateCars(dt, focus);

    // 날씨 전환 (비는 4초에 걸쳐 오고 그침)
    const rGoal = this.weather === 'rain' ? 1 : 0;
    this.rainAmount += Math.sign(rGoal - this.rainAmount) * Math.min(Math.abs(rGoal - this.rainAmount), dt / 4);
    this.tempShown += (this.temperature - this.tempShown) * Math.min(1, dt / 3);
    const ra = this.rainAmount;
    const heat = THREE.MathUtils.clamp((this.tempShown - 28) / 12, 0, 1);
    this.skyMat.uniforms.gray.value = ra * 0.9;
    (this.skyMat.uniforms.top.value as THREE.Color).set('#3f8fe6').lerp(new THREE.Color('#8fbfe8'), heat * 0.6);
    (this.skyMat.uniforms.horizon.value as THREE.Color).set('#d3ecff').lerp(new THREE.Color('#fff6e0'), heat * 0.7);
    this.sun.intensity = (2.6 + heat * 1.2) * (1 - ra * 0.75);
    this.sun.color.set('#fff2dc').lerp(new THREE.Color('#ffd9a8'), heat * 0.6);
    this.hemi.intensity = 1.15 + heat * 0.25 - ra * 0.3;
    this.fog.color.set('#d3ecff').lerp(new THREE.Color('#fff3df'), heat * 0.6).lerp(new THREE.Color('#9aa3ad'), ra);
    this.fog.near = 70 - ra * 50;
    this.fog.far = 330 - ra * 200;
    for (const c of this.clouds) (c.material as THREE.SpriteMaterial).color.setScalar(1 - ra * 0.45);
    if (this.real) {
      // 실사: 하늘 사진(HDRI)이 주변광을 주므로 반구광은 거의 끄고, 햇빛은 맑은 날답게 강하게, 비 오면 거의 없음
      this.sun.intensity = (2.7 + heat * 0.9) * (1 - ra * 0.88);
      this.hemi.intensity = 0.12 * (1 - ra);
      this.fog.color.set('#c6d2de').lerp(new THREE.Color('#e8e0d0'), heat * 0.5).lerp(new THREE.Color('#8d969e'), ra);
      this.fog.near = 60 - ra * 40;
      this.fog.far = 520 - ra * 330;
      if (this.lightPreset === 'replica') {
        // 사진처럼: 연무 낀 여름 낮 — 햇빛은 조금 약하고 흰빛, 그늘은 하늘 사진(HDRI)+옅은 회색 반구광 (파란 그늘 없음), 먼 곳은 옅은 회청색으로 흐려짐
        const R = REPLICA_LIGHT;
        this.sun.intensity = R.sun * (1 - ra * 0.88);
        this.sun.color.set(R.sunColor);
        this.hemi.intensity = R.hemi * (1 - ra * 0.5);
        this.hemi.color.set(R.hemiSky);
        this.hemi.groundColor.set(R.hemiGround);
        this.fog.color.set(R.fogColor).lerp(new THREE.Color('#8d969e'), ra);
        this.fog.near = R.fogNear * (1 - ra * 0.6);
        this.fog.far = R.fogFar * (1 - ra * 0.65);
      } else { this.hemi.color.set(0xcfe6ff); this.hemi.groundColor.set(0x8f8574); }
    }
    setWetness(ra);

    // 빗줄기
    this.rain.visible = ra > 0.01;
    if (this.rain.visible) {
      (this.rain.material as THREE.LineBasicMaterial).opacity = 0.55 * ra;
      const geo = this.rain.geometry;
      const n = Math.floor(this.rainN * ra);
      geo.setDrawRange(0, n * 2);
      const p = this.rainPos;
      const sh = this.umbrellaShelter;
      for (let i = 0; i < n; i++) {
        const k = i * 6;
        const fall = 13 * dt;
        p[k + 1] -= fall; p[k + 4] -= fall; p[k] += 1.2 * dt; p[k + 3] += 1.2 * dt;
        let respawn = p[k + 4] < 0 || Math.abs(p[k] - camPos.x) > 14 || Math.abs(p[k + 2] - camPos.z) > 14;
        if (!respawn && sh?.open) {
          const dx = p[k] - sh.center.x, dz = p[k + 2] - sh.center.z;
          if (dx * dx + dz * dz < sh.radius * sh.radius && p[k + 1] < sh.center.y) respawn = true;
        }
        if (respawn) this.respawnDrop(i, camPos, false);
      }
      geo.attributes.position.needsUpdate = true;
    }
  }

  private respawnDrop(i: number, c: THREE.Vector3, anyHeight: boolean) {
    const k = i * 6;
    const x = c.x + (Math.random() - 0.5) * 28, z = c.z + (Math.random() - 0.5) * 28;
    const y = anyHeight ? Math.random() * 14 : 10 + Math.random() * 4;
    const len = 0.35 + Math.random() * 0.25;
    this.rainPos[k] = x; this.rainPos[k + 1] = y + len; this.rainPos[k + 2] = z;
    this.rainPos[k + 3] = x + 0.03; this.rainPos[k + 4] = y; this.rainPos[k + 5] = z;
  }

  // ── 차: 앞차 따라가기(IDM) + 사람이 차선에 있으면 운전자가 (반응 시간 뒤에) 브레이크·경적, 못 멈추면 부딪힘
  private carRef(c: Car): CarRef { return { id: c.id, name: `${c.colorName ? c.colorName + ' ' : ''}${CAR_NAME[c.kind]}`, dir: c.dir }; }
  private updateCars(dt: number, focus: THREE.Vector3) {
    const t = this.t, ped = this.ped;
    for (const c of this.cars) {
      const x = c.group.position.x, z = c.group.position.z;
      const front = x + (c.dir * c.length) / 2;
      // 앞차
      let gap = Infinity, leadV = 0;
      for (const o of this.cars) {
        if (o === c || o.lane !== c.lane) continue;
        const d = c.dir * (o.group.position.x - x);
        if (d > 0) { const g = d - (o.length + c.length) / 2; if (g < gap) { gap = g; leadV = o.v; } }
      }
      const A = 2.0, B = 3.0;
      const v0 = t < c.holdUntil ? 0 : c.cruise;
      let acc = v0 <= 0 ? -B : A * (1 - Math.pow(c.v / v0, 4));
      if (gap < Infinity) {
        const sStar = 2 + c.v * 1.2 + (c.v * (c.v - leadV)) / (2 * Math.sqrt(A * B));
        acc -= A * Math.pow(Math.max(0, sStar) / Math.max(0.2, gap), 2);
      }
      // 사람
      if (ped) {
        const band = c.width / 2 + 0.35;
        const dzp = ped.z - z;
        const inBand = Math.abs(dzp) < band;
        const entering = !inBand && Math.abs(dzp) < band + 1.3 && dzp * ped.vz < 0 && Math.abs(ped.vz) > 0.25;
        const ahead = c.dir * (ped.x - front); // 앞범퍼에서 사람까지
        const relevant = (inBand || entering) && ahead > -0.3 && ahead < 70;
        if (relevant) {
          if (c.hazardAt < 0) {
            c.hazardAt = t;
            // 운전자 반응 시간: 사람마다·그때마다 다름 (누워 있는 사람·바로 앞은 더 늦게 알아챔)
            c.noticeAt = t + 0.55 + Math.random() * 0.8 + (ped.down ? 0.3 : 0);
          }
          if (t >= c.noticeAt) {
            const stopGap = Math.max(0.05, ahead - 1.6);
            const need = (c.v * c.v) / (2 * stopGap);
            // 멀리서 보이면 가속을 멈추고 기다리다가, 필요한 감속이 1.6m/s²를 넘을 때부터 딱 그만큼 (가까우면 급브레이크)
            if (c.v > 0.05 && (need > 1.6 || stopGap < 6)) acc = Math.min(acc, -Math.min(8.5, need * 1.08 + 0.15));
            else acc = Math.min(acc, c.v > 0.05 ? 0 : -1);
            const car = this.carRef(c);
            if (!c.honked && need > 2.5 && ahead < 45 && t - c.hitAt > 20) { c.honked = true; this.honkSound(); this.onEvent?.({ kind: 'honk_at', car, impatient: false }); }
            if (!c.screeched && c.acc < -5.5 && c.v > 5) { c.screeched = true; this.onEvent?.({ kind: 'screech', car }); }
            if (!c.stopNoted && c.v < 0.1 && ahead < 15) {
              c.stopNoted = true;
              c.stoppedSince = t;
              c.nextHonk = t + 2.5 + Math.random() * 3;
              this.onEvent?.({ kind: 'car_stopped', car });
            }
            // 멈춘 채 사람이 안 비키면 짧게 빵빵 (몇 번만, 부딪힌 뒤에는 안 함)
            if (c.stopNoted && inBand && t > c.nextHonk && c.honks < 3 && t - c.hitAt > 30) {
              c.honks++;
              c.nextHonk = t + 4 + Math.random() * 4;
              this.honkSound();
              this.onEvent?.({ kind: 'honk_at', car, impatient: true });
            }
          }
        } else if (c.hazardAt >= 0 && !inBand) {
          // 사람이 비켰으면 잠깐 있다가 출발 (부딪힌 뒤면 한참 서 있음)
          c.hazardAt = -1; c.noticeAt = Infinity; c.honked = false; c.screeched = false; c.stopNoted = false; c.honks = 0;
          c.holdUntil = Math.max(c.holdUntil, t + (t - c.hitAt < 30 ? 6 + Math.random() * 6 : 0.6 + Math.random() * 1.4));
        }
        // 부딪힘: 사람이 차 앞범퍼~차체 옆 범위 안에 있고 차가 움직이는 중
        if (inBand && ahead <= 0.12 && ahead > -c.length && c.v > 0.35 && t - c.hitAt > 3) {
          c.hitAt = t;
          c.noticeAt = t;
          c.hazardAt = t;
          c.holdUntil = t + 10;
          this.onEvent?.({ kind: 'impact', car: this.carRef(c), speed: c.v, vx: c.dir * c.v });
        }
      }
      // 브레이크는 0.15초에 걸쳐 걸림
      acc = THREE.MathUtils.clamp(acc, -8.5, 2.5);
      c.acc += (acc - c.acc) * Math.min(1, dt / 0.15);
      c.v = Math.max(0, c.v + c.acc * dt);
      c.group.position.x += c.dir * c.v * dt;
      c.tail.emissiveIntensity = c.acc < -0.6 || c.v < 0.05 ? 1.8 : 0.4;
      // 앞뒤 160m 밖으로 나가면 반대편에서 다시
      const rel = c.group.position.x - focus.x;
      const reset = () => {
        c.passed = false; c.cruise = c.kind === 'bus' || c.kind === 'truck' ? 9 + Math.random() * 2 : 10 + Math.random() * 5; c.v = c.cruise;
        c.hazardAt = -1; c.noticeAt = Infinity; c.honked = c.screeched = c.stopNoted = false; c.honks = 0; c.holdUntil = 0;
      };
      if (c.dir === 1 && rel > 160) { c.group.position.x = focus.x - 160 - Math.random() * 40; reset(); }
      if (c.dir === -1 && rel < -160) { c.group.position.x = focus.x + 160 + Math.random() * 40; reset(); }
      if (!c.passed && Math.sign(rel) === c.dir && Math.abs(rel) < 8 && c.v > 3) {
        c.passed = true;
        this.onEvent?.({ kind: 'car_pass', near: Math.abs(z - (ped?.z ?? WALK_Z)) < 4.5 });
      }
    }
  }
  /** 경적 소리만 (이벤트 소리는 화면 쪽에서 냄) — 소리 연결용 */
  onHonkSound?: () => void;
  private honkSound() { this.onHonkSound?.(); }

  // ── 맵 정보 (WorldMap): 캐릭터의 이동·자세·시야가 쓰는 창구
  groundAt(_x: number, z: number): number { return Math.abs(z) > ROAD_HALF ? CURB_H : 0; }
  zoneAt(_x: number, z: number): Zone {
    const az = Math.abs(z);
    const mine = z >= 0;
    if (az > BUILD_Z) return { id: 'building', name: '건물 안', kind: 'blocked' };
    if (az > ROAD_HALF + 0.35) return { id: mine ? 'walkN' : 'walkS', name: az > BUILD_Z - 1.2 ? '인도 (가게 바로 앞)' : '인도', kind: 'walk' };
    if (az > ROAD_HALF) return { id: mine ? 'curbN' : 'curbS', name: '인도 끝 연석 위 (바로 앞이 차도)', kind: 'walk' };
    const traffic: 1 | -1 = mine ? 1 : -1;
    if (az < 0.3) return { id: 'center', name: '차도 한가운데 노란 중앙선 위', kind: 'road', traffic };
    const lane = az < 3.2 ? '1차로(중앙선 쪽)' : '2차로(인도 쪽)';
    return { id: `lane${mine ? 'N' : 'S'}${az < 3.2 ? 1 : 2}`, name: `차도 ${lane}`, kind: 'road', traffic };
  }
  clampWalkable(p: Point): Point {
    const lim = BUILD_Z - 0.3;
    return { x: p.x, z: THREE.MathUtils.clamp(p.z, -lim, lim) };
  }
  obstaclesNear(p: Point, radius: number) {
    const out: Obstacle[] = [];
    for (const ch of this.chunks.values()) for (const o of ch.obstacles) if (Math.hypot(o.x - p.x, o.z - p.z) < radius + o.r) out.push(o);
    return out;
  }
  landmarksNear(p: Point, radius: number) {
    const out: MapLandmark[] = [];
    for (const ch of this.chunks.values()) {
      for (const m of ch.marks) if (Math.hypot(m.x - p.x, m.z - p.z) < radius) out.push(m);
      for (const s of ch.shops) {
        const m = { x: s.x, z: s.side * BUILD_Z, name: s.name, kind: 'shop' };
        if (Math.hypot(m.x - p.x, m.z - p.z) < radius) out.push(m);
      }
    }
    return out;
  }
  movers(): Mover[] {
    return this.cars.map((c) => ({
      id: c.id, name: this.carRef(c).name, kind: c.kind, x: c.group.position.x, z: c.group.position.z,
      vx: c.dir * c.v, vz: 0, halfL: c.length / 2, halfW: c.width / 2, braking: c.acc < -1.5, stopped: c.v < 0.1,
    }));
  }
  private nearest<T extends Point>(xs: T[], p: Point) { return xs.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0] ?? null; }
  private crosswalkXs() { return [...this.chunks.values()].flatMap((c) => c.crosswalks); }
  placeHint() {
    return '차도(2차로·1차로·중앙선), 건너편 인도, 인도, 연석, 횡단보도, 벤치, 가로수, 가로등, 근처 가게 이름';
  }
  resolvePlace(query: string, from: Point & { heading: number }): Place | null {
    const q = query.replace(/\s+/g, ' ').trim();
    const side = from.z >= 0 ? 1 : -1; // 지금 있는 쪽
    const other = /건너편|맞은편|반대편|반대쪽|길 ?건너|건너가/.test(q);
    const toward = (tx: number, tz: number) => headingOf(tx - from.x, tz - from.z);
    // 횡단보도
    if (/횡단보도|건널목/.test(q)) {
      const xs = this.crosswalkXs();
      if (!xs.length) return null;
      const cx = xs.sort((a, b) => Math.abs(a - from.x) - Math.abs(b - from.x))[0] + 2;
      const near = { x: cx, z: side * (ROAD_HALF + 0.45) };
      if (/건너|건넌|맞은편|건너편/.test(q)) return { x: cx, z: -side * (ROAD_HALF + 1.2), label: '횡단보도를 건너 건너편 인도', via: [near], face: toward(cx, -side * 10) };
      return { ...near, label: '횡단보도 앞 (인도 끝)', face: headingOf(0, -side) };
    }
    // 벤치
    if (/벤치|의자|앉을 ?(데|곳)/.test(q)) {
      const b = this.nearest(this.landmarksNear(from, 80).filter((m) => m.kind === 'bench'), from);
      if (!b) return null;
      return { x: b.x, z: b.z - Math.sign(b.z) * 0.55, label: '벤치', face: headingOf(0, -Math.sign(b.z)), then: /앉/.test(q) ? 'sit' : undefined, seatY: SEAT_Y };
    }
    // 가게
    let shopName: string | null = null;
    for (const [re, n] of SHOP_ALIAS) if (re.test(q)) { shopName = n; break; }
    if (!shopName) for (const [n] of SHOPS) if (q.includes(n)) { shopName = n; break; }
    if (shopName || /가게|상점/.test(q)) {
      const shops = this.landmarksNear(from, 120).filter((m) => m.kind === 'shop' && (!shopName || m.name === shopName) && (!other || Math.sign(m.z) !== side));
      const s = this.nearest(shops, from);
      if (!s) return null;
      const sz = Math.sign(s.z);
      const dest = { x: s.x, z: sz * (BUILD_Z - 0.6) };
      const place: Place = { ...dest, label: `${s.name} 앞`, face: headingOf(0, sz) };
      // 길 건너 가게면, 가까운 횡단보도가 있을 땐 그리로 건너감 (그냥 건너라고 했으면 바로)
      if (sz !== side && !/바로|그냥|무단|가로질러/.test(q)) {
        const xs = this.crosswalkXs().map((x) => x + 2).filter((x) => Math.abs(x - (from.x + s.x) / 2) < 50);
        const cx = xs.sort((a, b) => Math.abs(a - from.x) + Math.abs(a - s.x) - Math.abs(b - from.x) - Math.abs(b - s.x))[0];
        if (cx != null) place.via = [{ x: cx, z: side * (ROAD_HALF + 0.45) }, { x: cx, z: -side * (ROAD_HALF + 0.45) }];
      }
      return place;
    }
    // 차도 안 위치
    if (/중앙선|한가운데|도로 ?(가운데|중앙)|차도 ?(가운데|중앙)/.test(q)) return { x: from.x, z: side * 0.45, label: '차도 한가운데 (중앙선 앞)' };
    if (/1 ?차로|일 ?차로|안쪽 차선/.test(q)) { const s2 = other ? -side : side; return { x: from.x, z: s2 * 1.6, label: `${other ? '반대 방향 ' : ''}차도 1차로` }; }
    if (/2 ?차로|이 ?차로|바깥 ?차선/.test(q)) { const s2 = other ? -side : side; return { x: from.x, z: s2 * 4.8, label: `${other ? '반대 방향 ' : ''}차도 2차로` }; }
    if (other && /인도|보도|길|쪽|편/.test(q)) return { x: from.x + Math.cos(from.heading) * 1.5, z: -side * WALK_Z, label: '건너편 인도 (차도를 가로질러)' };
    if (/차도|도로|찻길|아스팔트|차선|차 다니는/.test(q)) return { x: from.x, z: side * 4.8, label: '차도 2차로' };
    if (/연석|인도 ?끝|길 ?가장자리/.test(q)) return { x: from.x, z: side * (ROAD_HALF + 0.25), label: '인도 끝 연석', face: headingOf(0, -side) };
    if (/인도|보도|길가/.test(q)) return { x: from.x, z: side * WALK_Z, label: '인도' };
    if (/나무|가로수/.test(q)) {
      const tr = this.nearest(this.landmarksNear(from, 40).filter((m) => m.kind === 'tree'), from);
      if (tr) return { x: tr.x, z: tr.z + Math.sign(tr.z) * 0.55, label: '가로수 옆', face: toward(tr.x, tr.z) };
    }
    if (/가로등/.test(q)) {
      const l = this.nearest(this.landmarksNear(from, 40).filter((m) => m.kind === 'lamp'), from);
      if (l) return { x: l.x, z: l.z + Math.sign(l.z) * 0.5, label: '가로등 옆', face: toward(l.x, l.z) };
    }
    if (/전봇대|전신주/.test(q)) {
      const l = this.nearest(this.landmarksNear(from, 60).filter((m) => m.kind === 'pole'), from);
      if (l) return { x: l.x, z: l.z + 0.5, label: '전봇대 옆', face: toward(l.x, l.z) };
    }
    return null;
  }

  // ── 구간 하나 만들기 (구간 번호로 결정되는 난수 → 다시 와도 같은 거리)
  // 성능: 구간 안의 물체를 재질별로 하나의 메시로 합침 (구간당 그리기 호출 ~100개 → ~30개),
  //        텍스처·재질은 색 조합별로 공유, 구간을 버릴 때 기하는 해제
  private buildChunk(i: number): Chunk {
    const g = new THREE.Group();
    const r = rng(i * 7919 + 13);
    const x0 = i * CHUNK;
    const shops: Landmark[] = [];
    const marks: MapLandmark[] = [];
    const obstacles: Obstacle[] = [];
    const crosswalks: number[] = [];
    const batch = new Map<string, { mat: THREE.Material; shadow: boolean; geos: THREE.BufferGeometry[] }>();
    const m4 = new THREE.Matrix4();
    const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, opts: { shadow?: boolean; rx?: number; ry?: number; rz?: number } = {}) => {
      const shadow = opts.shadow ?? true;
      m4.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0)), new THREE.Vector3(1, 1, 1));
      const ng = (geo.index ? geo.toNonIndexed() : geo).applyMatrix4(m4);
      if (geo.index) geo.dispose();
      const key = `${mat.uuid}|${shadow}`;
      let b = batch.get(key);
      if (!b) batch.set(key, (b = { mat, shadow, geos: [] }));
      b.geos.push(ng);
    };
    const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, shadow = true, rx = 0) =>
      put(new THREE.BoxGeometry(w, h, d), mat, x, y, z, { shadow, rx });

    // 건물 (양쪽)
    for (const side of [1, -1] as const) {
      let x = x0;
      while (x < x0 + CHUNK - 3) {
        const w = Math.min(x0 + CHUNK - x, 6 + r() * 6);
        const floors = 2 + Math.floor(r() * r() * 9);
        const h = floors * 3 + 0.6;
        const depth = 10 + r() * 4;
        const wall = WALL[Math.floor(r() * WALL.length)];
        const glassCol = r() < 0.5 ? '#7fb2d9' : '#8fc4cf';
        const brick = this.real && r() < 0.28;
        const winMat = this.real ? this.realWindow(wall, glassCol, brick) : toon('#ffffff', { map: windowTexture(wall, glassCol), key: `win|${wall}|${glassCol}` });
        const wallMat = this.real ? this.realWall(wall, brick) : toon(wall);
        const zc = side * (BUILD_Z + depth / 2);
        const front = side * BUILD_Z;
        const ry = side === 1 ? Math.PI : 0;
        // 위층 몸체 + 도로 쪽 창문 면 (창 개수·층수만큼 UV 반복)
        box(w - 0.2, h - 3.2, depth, wallMat, x + w / 2, 3.2 + (h - 3.2) / 2, zc);
        const win = new THREE.PlaneGeometry(w - 0.2, h - 3.2);
        const uv = win.attributes.uv as THREE.BufferAttribute;
        const cols = Math.max(1, Math.round(w / 2.5)), rows = floors - 1;
        for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * cols, uv.getY(k) * rows);
        put(win, winMat, x + w / 2, 3.2 + (h - 3.2) / 2, front - side * 0.01, { ry, shadow: false });
        // 지붕 장식
        box(w - 0.1, 0.35, depth + 0.1, toon('#9aa0a8', { kind: 'metal' }), x + w / 2, h + 0.17, zc);
        if (r() < 0.5) box(1.4, 1.0, 1.4, toon('#d7dbe0'), x + w * (0.3 + r() * 0.4), h + 0.85, zc);
        // 1층 가게: 벽, 쇼윈도, 간판, 차양
        const [name, signBg, signFg] = SHOPS[Math.floor(r() * SHOPS.length)];
        box(w - 0.2, 3.2, depth, wallMat, x + w / 2, 1.6, zc);
        const tint = r() < 0.5 ? '#9fd0ee' : '#b8e0d2';
        put(new THREE.PlaneGeometry(w - 1.2, 2.2), this.real ? this.realStorefront(tint) : toon('#ffffff', { map: storefrontTexture(tint), key: `shop|${tint}` }), x + w / 2, 1.25, front - side * 0.02, { ry, shadow: false });
        const sw = Math.min(w - 1, 5);
        box(sw, 0.8, 0.18, wallMat, x + w / 2, 2.75, front - side * 0.12, false);
        const signMat = toon('#ffffff', { map: signTexture(name, signBg, signFg), key: `sign|${name}` });
        signMat.userData.noWet = true;
        put(new THREE.PlaneGeometry(sw, 0.8), signMat, x + w / 2, 2.75, front - side * 0.215, { ry, shadow: false });
        if (r() < 0.6) box(w - 0.8, 0.08, 1.3, toon(signBg, { kind: 'fabric' }), x + w / 2, 2.35, front - side * 0.65, true, side * 0.22);
        shops.push({ x: x + w / 2, side, name });
        x += w;
      }
    }

    // 가로수 (도로 쪽 보도 가장자리)
    const trunk = this.real ? toon('#5a4636', { kind: 'wood' }) : toon('#8a6347');
    const leaves = this.real
      ? [toon('#3f6b2c', { kind: 'leaf' }), toon('#4a7a33', { kind: 'leaf' }), toon('#365f27', { kind: 'leaf' })]
      : [toon('#6fbf5a'), toon('#5aa94e'), toon('#82cf6a')];
    for (const side of [1, -1]) {
      for (let k = 0; k < 3; k++) {
        const tx = x0 + 4 + k * 8 + (r() - 0.5) * 1.2;
        const tz = side * (ROAD_HALF + 0.75);
        marks.push({ x: tx, z: tz, name: '가로수', kind: 'tree' });
        obstacles.push({ x: tx, z: tz, r: 0.32, name: '가로수' });
        put(new THREE.CylinderGeometry(0.1, 0.14, 3.2, 8), trunk, tx, CURB_H + 1.6, tz);
        if (this.real) {
          // 실사: 잎 덩어리 사진(투명) 판을 여러 각도로 엇갈려 붙여 윤곽·틈·얼룩진 그림자가 생기게
          for (let b = 0; b < 4; b++) {
            const cx = tx + (r() - 0.5) * 1.4, cy = CURB_H + 3.5 + r() * 1.3, cz = tz + (r() - 0.5) * 1.2;
            const sz = 2.0 + r() * 1.0;
            for (let k = 0; k < 5; k++) {
              put(new THREE.PlaneGeometry(sz, sz * 0.9), this.leafMat(b + k), cx + (r() - 0.5) * 0.4, cy + (r() - 0.5) * 0.3, cz + (r() - 0.5) * 0.4,
                { rx: (r() - 0.5) * 1.2, ry: (k / 5) * Math.PI + r() * 0.3, rz: (r() - 0.5) * 0.6 });
            }
          }
          // 가지
          for (let k = 0; k < 3; k++) put(new THREE.CylinderGeometry(0.03, 0.06, 1.4, 5), trunk, tx + (r() - 0.5) * 0.5, CURB_H + 3.4, tz + (r() - 0.5) * 0.5, { rx: (r() - 0.5) * 1.2, rz: (r() - 0.5) * 1.2 });
        } else {
          for (let b = 0; b < 4; b++) {
            const sz = 1.0 + r() * 0.6;
            put(new THREE.IcosahedronGeometry(sz, 1), leaves[b % 3], tx + (r() - 0.5) * 1.4, CURB_H + 3.4 + r() * 1.3, tz + (r() - 0.5) * 1.2);
          }
        }
        box(1.1, 0.04, 1.1, toon('#6b5a4a', { kind: 'metal' }), tx, CURB_H + 0.02, tz, false);
      }
    }

    // 가로등 (보도), 전봇대와 전선 (건너편)
    for (const side of [1, -1]) {
      const lx = x0 + 12 + side * 2;
      const lz = side * (ROAD_HALF + 0.5);
      marks.push({ x: lx, z: lz, name: '가로등', kind: 'lamp' });
      obstacles.push({ x: lx, z: lz, r: 0.2, name: '가로등' });
      box(0.12, 6, 0.12, toon('#5f6670', { kind: 'metal' }), lx, CURB_H + 3, lz);
      box(0.08, 0.08, 1.6, toon('#5f6670', { kind: 'metal' }), lx, CURB_H + 5.9, lz - side * 0.8, false);
      box(0.5, 0.15, 0.3, toon('#fffbe8', { emissive: 0.2, kind: 'light' }), lx, CURB_H + 5.8, lz - side * 1.5, false);
    }
    const poleZ = -(ROAD_HALF + SIDEWALK_W - 0.4);
    marks.push({ x: x0, z: poleZ, name: '전봇대', kind: 'pole' });
    obstacles.push({ x: x0, z: poleZ, r: 0.3, name: '전봇대' });
    box(0.28, 10, 0.28, toon('#a8a39a'), x0, 5, poleZ);
    box(1.8, 0.12, 0.12, toon('#7d776e'), x0, 9.2, poleZ, false);
    // 전선: 다음 구간의 전봇대까지 처지게
    const pts: number[] = [];
    for (const dz of [-0.8, -0.3, 0.3, 0.8]) {
      const seg = 12;
      for (let s = 0; s < seg; s++) {
        const a = s / seg, b = (s + 1) / seg;
        const sag = (t: number) => -0.6 * 4 * t * (1 - t);
        pts.push(x0 + a * CHUNK, 9.25 + sag(a), poleZ + dz, x0 + b * CHUNK, 9.25 + sag(b), poleZ + dz);
      }
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.add(new THREE.LineSegments(wg, WIRE_MAT));

    // 가끔 벤치·횡단보도
    if (r() < 0.35) {
      const bx = x0 + 8 + r() * 8, bz = BENCH_Z;
      marks.push({ x: bx, z: bz, name: '벤치', kind: 'bench' });
      for (const dx of [-0.55, 0, 0.55]) obstacles.push({ x: bx + dx, z: bz + 0.05, r: 0.3, name: '벤치' });
      box(1.6, 0.08, 0.45, toon('#b07a4f', { kind: 'wood' }), bx, CURB_H + 0.45, bz);
      box(1.6, 0.4, 0.06, toon('#b07a4f', { kind: 'wood' }), bx, CURB_H + 0.7, bz + 0.22);
      box(0.08, 0.45, 0.4, toon('#555', { kind: 'metal' }), bx - 0.7, CURB_H + 0.22, bz);
      box(0.08, 0.45, 0.4, toon('#555', { kind: 'metal' }), bx + 0.7, CURB_H + 0.22, bz);
    }
    if (r() < 0.25) {
      crosswalks.push(x0);
      marks.push({ x: x0 + 2, z: 0, name: '횡단보도', kind: 'crosswalk' });
      for (let k = 0; k < 8; k++) put(new THREE.PlaneGeometry(0.5, 4), this.real ? toon('#e4e4e2', { kind: 'light' }) : toon('#f2f2f2'), x0 + 2, 0.01, -ROAD_HALF + 0.8 + k * 1.5, { rx: -Math.PI / 2, rz: Math.PI / 2, shadow: false });
    }

    // 재질별로 합치기
    for (const { mat, shadow, geos } of batch.values()) {
      const merged = mergeGeometries(geos, false);
      for (const gg of geos) gg.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    return { i, group: g, shops, marks, obstacles, crosswalks };
  }

  // ── 실사 재질 (색 조합별로 공유)
  private realMats = new Map<string, WorldMat>();
  private realShared(key: string, make: () => WorldMat) {
    let m = this.realMats.get(key);
    if (!m) this.realMats.set(key, (m = registerWet(key, make())));
    return m;
  }
  /** 회벽 사진에 건물 색을 입힘 (사진이 베이지라 조금 밝혀서 곱함), 일부는 벽돌 */
  private realWall(wall: string, brick: boolean) {
    if (brick) return this.realShared('wall|brick', () => pbrMaterial('brick', 2.2, { tint: '#d8d0c8' }));
    return this.realShared(`wall|${wall}`, () => pbrMaterial('plaster', 2.5, { tint: new THREE.Color(wall).multiplyScalar(1.12) }));
  }
  /** 창문 면: 창 무늬(원래 UV, 층·칸마다 반복) + 유리만 매끈해서 하늘이 비침 + 벽 요철은 세계 좌표로 */
  private realWindow(wall: string, glass: string, brick: boolean) {
    return this.realShared(`win|${wall}|${glass}|${brick}`, () => {
      const m = pbrMaterial(brick ? 'brick' : 'plaster', brick ? 2.2 : 2.5, { mapFromUv: true, normalScale: 0.6 });
      m.map = windowTextureReal(brick ? '#9b6a55' : wall, glass);
      m.roughnessMap = windowRoughness();
      m.roughness = 1;
      m.metalness = 0;
      m.envMapIntensity = 1.3;
      return m;
    });
  }
  /** 나뭇잎 판 재질 (텍스처 3종을 돌려 씀): 투명한 곳은 잘라 내서 그림자도 잎 모양으로 */
  private leafMat(i: number) {
    const v = i % 3;
    return this.realShared(`leaf|${v}`, () => {
      const m = new THREE.MeshStandardMaterial({ map: leafClusterTexture(11 + v), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75, metalness: 0 });
      m.color.set(['#e8f0dc', '#f2f5e6', '#dde8d0'][v]);
      return m;
    });
  }
  private realStorefront(tint: string) {
    return this.realShared(`shop|${tint}`, () => {
      const m = realSurface('#ffffff', 'glass', { map: storefrontTextureReal(tint) });
      m.color.set('#ffffff');
      return m;
    });
  }
}
