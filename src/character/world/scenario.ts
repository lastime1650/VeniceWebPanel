// 상황: "오전 10시, 차도 옆 동네 길에서 산책하며 영상통화"
//  · 화면 = 캐릭터가 손에 든 폰의 카메라. 손·몸이 흔들리면 화면도 흔들린다
//  · 전면(셀카) ↔ 후면(주변 보여주기) 전환: 아이폰처럼 흐려지며 뒤집히는 전환
//  · 몸: 어디로든 걸어가기·뛰어가기·뒤로 걷기·옆걸음·돌기, 앉기·쪼그리기·무릎 꿇기·눕기, 폰 든 손 바꾸기
//    → 맵이 알려 주는 장소·바닥·장애물(WorldMap)만 쓰므로 다른 맵에서도 그대로 동작
//  · 차도에 들어가면 실제로 차가 온다: 운전자가 (반응 시간 뒤에) 브레이크·경적, 못 멈추면 부딪혀 넘어지고 폰이 날아감
//  · 시야 정보: 지금 보이는 것·들리는 것·폰 화면에 잡히는 것을 숫자에서 계산해 캐릭터 LLM에 전달,
//    위험·사고 같은 돌발 상황은 그 순간의 변수로 묘사해서 바로 반응하게 함
// 나중에 상황 연출 LLM은 injector(세상 바꾸기)만 쓸 수 있다 — 캐릭터의 몸·행동은 전부 여기(캐릭터 쪽)서 정한다.
import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';
import type { Behavior, Posture } from '../behavior';
import { LYING } from '../behavior';
import { loadClip, type WalkStyle, type GaitClip } from '../motion';
import { StreetWorld, CURB_H, WALK_Z, type WorldEvent, type CarRef } from './street';
import { Umbrella } from './props';
import { makeInjector, type EventInjector } from './injector';
import type { Point, Place, WorldMap } from './map';
import { headingOf, wrapAngle } from './map';
import { surroundings, screenView, threats, canSee, canHear, rel, meters, type Self } from './perception';
import { loadCatalog, loadLibClip, findAction, type Catalog, type ActionEntry } from '../actionLib';

export type CamMode = 'front' | 'rear';
/** 서울 무대처럼 더 많은 걸 알려 주는 맵 (seoulWorld.ts) */
type ExtraWorld = StreetWorld & {
  searchPlace?: (q: string, from: Point) => Promise<Place | null>;
  placesNear?: (p: Point, word: (x: number, z: number) => string) => string;
  facingText?: (p: Point, fwd: { x: number; z: number }) => string;
};
/** 캐릭터 LLM이 괄호 지문으로 쓸 수 있는 행동 → 서버 GESTURE_MAP 이름 */
export const WORLD_ACTIONS = new Set([
  'camRear', 'camFront', 'umbrellaOpen', 'umbrellaClose', 'stop', 'walk', 'fan',
  'camUp', 'camDown', 'camCloser', 'camFarther', 'camLeft', 'camRight', 'camReset',
  'showSky', 'showFeet', 'showGround', 'showShop', 'showRoad', 'showAhead', 'spin', 'turnAround',
]);

/** 그 자리의 상황 설명에 붙이는 행동 안내 */
export const STREET_ACTION_GUIDE =
  '폰 각도: (폰을 위로 들어 올리며)=위에서 내려다보는 셀카, (폰을 아래로 내리며), (폰을 가까이 당기며), (팔을 쭉 뻗어 멀리 들며), (폰을 왼쪽으로 옮기며), (폰을 오른쪽으로 옮기며), (원래대로 들며). ' +
  '보여주기: (카메라를 돌려 보여주며)=후면 카메라로 길 건너편, (하늘을 비추며), (발을 비추며), (바닥을 비추며), (가게를 비추며), (차도를 비추며), (앞쪽을 비추며), (다시 셀카로 돌리며). ' +
  '몸짓: (한 바퀴 돌며), (뒤돌아서며), (멈춰 서서), (다시 걸으며), (우산을 펼치며), (우산을 접으며), (부채질하며), (두리번거리며), (손을 흔들며), (브이 하며), (윙크하며), (점프하며).\n' +
  '[몸 움직이기 — 그 순간에 [[ ]]를 넣는다. 소리 내 읽히지 않는다] ' +
  '[[go 장소]] 걸어가기, [[run 장소]] 뛰어가기 — 장소: 차도, 2차로, 1차로, 중앙선, 건너편 인도, 인도, 연석, 횡단보도, 횡단보도 건너, 벤치, 가로수, 가로등, 가게 이름, 또는 "앞 5"(m) · ' +
  '[[back 2]] 뒤로 걷기(m), [[side 왼쪽 1]] 옆걸음(m), [[turn 왼쪽|오른쪽|뒤]], [[face 차도]] 그쪽 보기, ' +
  '[[sit]] 앉기(가까운 벤치), [[squat]] 쪼그려 앉기, [[kneel]] 무릎 꿇기, [[sitground]] 바닥에 앉기, [[lie]] 눕기, [[stand]] 일어서기, ' +
  '[[hand 왼손|오른손]] 폰 든 손 바꾸기, [[stop]] 그 자리에 멈춤, [[stroll]] 다시 산책하듯 걷기.\n' +
  '[[do 동작 이름]] — 모션캡처 동작 수천 가지 중 가장 비슷한 것을 찾아 실제로 한다. 예: [[do 물 마시기]], [[do 기지개 켜며 하품하기]], [[do 꾸벅 인사]], [[do 양손 흔들며 작별 인사]], [[do 만세]], [[do 크게 웃기]], [[do 울기]], [[do 주먹 지르기]], [[do 전화 받기]], [[do 머리 빗기]], [[do 공 던지기]], [[do 살사 춤]], [[do 마카레나]], [[do 문워크]], [[do 요가]], [[do 팔벌려뛰기]], [[do 스트레칭]], [[do 고양이 흉내]], [[do 좀비 흉내]], [[do 바나나 껍질 밟고 미끄러지기]], [[do 옆돌기]]. 목록에 딱 맞는 이름이 없어도 비슷한 말로 쓰면 찾는다. 어떻게 할지는 네가 그때그때 정해 이름 뒤에 붙인다: 횟수(세 번), 크기(크게·살짝), 빠르기(빠르게·천천히), 길이(잠깐·오래), 손(왼손으로), 걸으면서, 폰 들고 / 폰 세우고 — 예: [[do 점프 두 번 크게]], [[do 손 흔들기 걸으면서]], [[do 하품 살짝]], [[do 춤 폰 세우고]]. 영상통화 중이니 기본은 폰을 손에 든 채로 한다(화면이 같이 흔들리는 게 자연스럽다). 폰을 내려놓는 건 상대가 전신을 보고 싶어 하거나, 두 손·온몸이 꼭 필요하다고 네가 판단할 때만 — 상대가 "폰 들고"라고 하면 절대 내려놓지 않는다. 같은 부탁이라도 기분·상황에 따라 다르게 한다. 상대가 말한 방식(걸어서/뛰어서, 몇 번, 어느 손, 천천히/빨리)은 그대로 따른다. 한 단계는 한 번만 쓴다 — 같은 움직임을 괄호 지문과 [[ ]]로 겹쳐 쓰지 않고, 이미 그 상태면(이미 앉아 있으면 [[sit]]) 다시 쓰지 않는다. 앉아 있을 때 하는 동작은 앉은 채로 한다(일어나야 하면 먼저 [[stand]]). [손]을 보고 현실적으로 판단한다: 폰이 늘 한 손을 차지하고, 우산을 펴면 다른 손도 찬다. 부탁을 다 하면 손이 모자라거나 무리면(우산 쓰고 폰 들고 손 흔들기, 양손으로 박수 등) 네가 고른다 — 하나만 하자고 하거나, 하나씩 차례로 하거나, 잠깐 우산을 접거나 폰을 세우거나, 웃으며 못 하겠다고 해도 된다. 예) 폰을 든 채 "우산 펴고 손 흔들어줘" → "에이, 우산 펴면 손이 없잖아~ 우산 먼저 펼게!" 하고 우산만 펴거나, "그럼 우산은 잠깐 접고!" 하고 손만 흔들거나, 우산 든 손으로 살짝 흔든다. 실제로 하지 않은 걸 했다고 말하지 않고, 아직 하지 않은 일(가는 중인 곳에 도착한 뒤의 일)을 이미 한 것처럼 말하지 않는다 — 그 말은 그 [[ ]] 바로 뒤에 둔다. ' +
  '[[style 걸음걸이]] — 걷는 모양 바꾸기 (좀비처럼, 까치발로, 신나서, 우울하게, 펭귄처럼, 행진하듯, 술 취한 듯, 뒷짐 지고, 주머니에 손 넣고, 로봇처럼, 노인처럼 …), [[style 보통]]으로 되돌림. [[phone 세우기]] 폰을 바닥에 세워 전신 보여 주기(필요할 때만), [[phone 들기]] 다시 들기.\n' +
  '상대가 동작·이동을 부탁하면("위로 올려봐", "차도로 가봐", "앉아", "뒤로 걸어", "왼손으로 들어") 말로만 하지 말고 반드시 해당 괄호나 [[ ]]를 넣어 실제로 한다. 목록에 없으면 가장 비슷한 것으로. ' +
  '차도처럼 위험한 곳도 갈 수는 있다 — 가면 진짜로 차가 오니, 위 [보이고 들리는 것]을 보고 스스로 판단한다. ' +
  '셀카↔후면 전환은 한 번 대답에 많아야 한 번. 이미 셀카일 땐 (다시 셀카로 돌리며)를 쓰지 않는다.';

/** 셀카 폰 위치 (눈 기준, m): 앞으로 fwd, 위로 up, 폰 든 손 쪽으로 side (오른손 기준) */
interface Shot { fwd: number; up: number; side: number }
const SHOTS: Record<string, Shot> = {
  normal: { fwd: 0.34, up: -0.01, side: 0.07 },
  high: { fwd: 0.27, up: 0.2, side: 0.05 },
  low: { fwd: 0.27, up: -0.3, side: 0.07 },
  close: { fwd: 0.24, up: 0, side: 0.05 },
  far: { fwd: 0.47, up: -0.03, side: 0.09 },
  left: { fwd: 0.32, up: 0, side: -0.1 },
  right: { fwd: 0.3, up: 0, side: 0.2 },
};
type RearAim = 'road' | 'sky' | 'ground' | 'feet' | 'shop' | 'ahead';
type Hand = 'left' | 'right';
type Gait = 'walk' | 'run' | 'back' | 'side';
interface Nav { pts: Point[]; gait: Gait; face?: number; then?: Posture; seatY?: number; label: string; pickup?: boolean; onArrive?: () => void }
/** 떨어진 폰 (공중에서 돌며 날아가다 바닥에 떨어짐) */
interface PhoneBody { pos: THREE.Vector3; vel: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; resting: boolean; faceUp: boolean; restQ: THREE.Quaternion | null; propped?: boolean }
const armBones = (side: 'left' | 'right') => [`${side}Shoulder`, `${side}UpperArm`, `${side}LowerArm`, `${side}Hand`];
/** 캐릭터가 직접 느낀 일 (숫자에서 만든 묘사) — 화면 쪽이 캐릭터 LLM에게 전달 */
export interface PerceptEvent { kind: 'percept'; key: string; marker: string; felt: string; urgent: boolean }
export type ScenarioEvent = WorldEvent | PerceptEvent;

const POSTURE_TEXT: Record<Posture, string> = {
  stand: '서 있음', sit: '벤치에 앉아 있음', squat: '쪼그려 앉아 있음', kneel: '무릎을 꿇고 있음', sitGround: '바닥에 주저앉아 있음',
  lieBack: '바닥에 등을 대고 쓰러져 누워 있음', lieFront: '바닥에 엎어져 있음', lieLeft: '바닥에 옆으로 쓰러져 있음', lieRight: '바닥에 옆으로 쓰러져 있음',
};

function smoothDamp(cur: number, target: number, vel: { v: number }, st: number, dt: number) {
  const omega = 2 / st, x = omega * dt, exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target, temp = (vel.v + omega * change) * dt;
  vel.v = (vel.v - omega * temp) * exp;
  return target + (change + temp) * exp;
}
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class StreetScenario {
  readonly world: StreetWorld;
  readonly camera = new THREE.PerspectiveCamera(84, 9 / 16, 0.03, 600);
  readonly umbrella = new Umbrella();
  camMode: CamMode = 'front';
  /** 산책 중인지 (멈춰 있으라고 하면 false). 잠깐 멈춤은 pauseUntil */
  walkWanted = true;
  private pauseUntil = 0;
  private t = 0;
  private nextStroll = 40 + Math.random() * 40;
  private strollDir = 1;
  private aim = new THREE.Vector3();
  private aimVel = [{ v: 0 }, { v: 0 }, { v: 0 }];
  /** 셀카 기울기 방향 (+1 오른손, −1 왼손) — 손을 바꿀 때 부드럽게 */
  private rollSign = 1;
  private rollVel = { v: 0 };
  private aimInit = false;
  // 폰 위치 (눈 기준 셀카 오프셋, 부드럽게 옮겨 감 → 팔이 IK로 따라감)
  private shotGoal: Shot = { ...SHOTS.normal };
  private shot: Shot = { ...SHOTS.normal };
  private shotVel = { fwd: { v: 0 }, up: { v: 0 }, side: { v: 0 } };
  private shotName = 'normal';
  private shotSince = 0;
  private rearAim: RearAim = 'road';
  private rearUntil = 0;
  private camPos = new THREE.Vector3();
  private camPosVel = [{ v: 0 }, { v: 0 }, { v: 0 }];
  /** 손에 든 폰의 출렁임 (스프링 속도) */
  private camSpringV = new THREE.Vector3();
  /** 평소 가슴 → 렌즈 (몸 기준: 앞·위·오른쪽) — 몸을 크게 쓰는 동안 폰은 얼굴이 아니라 팔이 붙은 가슴을 따라감 */
  private lensFromChest: [number, number, number] | null = null;
  // 방향: heading(몸이 향한 방향) + 한 바퀴 돌기
  private heading = 0;
  private headingGoal = 0;
  private headingVel = { v: 0 };
  private turnTime = 0.35;
  private spinT = -1;
  private flipping = false;
  private flipState: { to: CamMode; at: number; end: number; switched: boolean } | null = null;
  private flipAnims: Animation[] = [];
  private lastFlip = -99;
  private umbrellaHoldUntil = 0;
  private umbrellaOpenAt = -1;
  private fanUntil = 0;
  private nextFan = 0;
  // 몸: 이동 목표, 폰 든 손, 넘어짐, 날아간 폰
  private nav: Nav | null = null;
  // 한 대답 안에서 이어서 한 명령("꽃집까지 뛰어가서 … 멈춰", "벤치로 가서 앉아")은 앞 이동이 끝난 뒤에 차례로
  private replyId = 0;
  /** 지금 하는 일(이동·폰 세우기·동작·폰 줍기)을 시작한 대답 번호 — 같은 대답의 다음 명령은 이게 끝난 뒤로 */
  private busyReply = -1;
  private propping = false;
  /** 폰을 세우고 뒤로 물러나는 이동 — 이게 다른 일로 취소되면 propping도 풀어야 함 */
  private propNav: Nav | null = null;
  private pickRetry = 0;
  /** 동작 클립을 받는 중 (아직 재생 전) */
  private actLoading = false;
  /** 상대가 방금 한 말 — 걸어서/뛰어서처럼 말한 방식을 지키는 데 씀 */
  userSaid = '';
  /** 이번 대답에서 바로 앞 명령의 요지 (지문과 [[ ]]로 같은 단계를 두 번 쓴 것을 한 번만) */
  private lastReplyKey = '';
  /** 동작마다 지난번에 쓴 테이크 (같은 걸 또 하면 다른 테이크로) */
  private lastClip = new Map<string, string>();
  private queue: string[] = [];
  /** 쓰러져 있는 동안 받은 이동 명령 (일어나서 폰을 주운 뒤에) */
  private afterUp: string | null = null;
  // 모션 라이브러리 동작·걸음걸이
  private catalog: Catalog | null = null;
  private actStart: { pos: THREE.Vector3; heading: number } | null = null;
  private actName: string | null = null;
  private actToken: object | null = null;
  private gaitStyle: { name: string; gaits?: Record<string, string>; bandai?: string; until: number } | null = null;
  private sideClip: { file: string; velSign: number } | null = null;
  private proppedIdle = 0;
  phoneHand: Hand = 'right';
  private knockV = new THREE.Vector3();
  private air = false;
  private vy = 0;
  private rootYVel = { v: 0 };
  private down: { phase: 'lie' | 'up1' | 'up2' | 'up3'; next: number; lie: Posture } | null = null;
  private hurtUntil = 0;
  /** 숨찬 정도 0~1: 뛰면 오르고(약 15초면 숨이 턱까지), 걷거나 서 있으면 천천히 가라앉음 */
  exertion = 0;
  /** 비에 젖은 정도 0~1 (우산 없이 비를 맞으면 오르고, 그치면 천천히 마름) */
  private wet = 0;
  private phone: PhoneBody | null = null;
  private pickupAt = -1;
  private lensCover: THREE.Mesh;
  private faceSign = 1;
  // 시야·돌발 상황
  private dangerCar = -1;
  private quietCarsUntil = 0;
  private dangerMin = Infinity;
  private dangerSince = 0;
  private lastFlinch = -9;
  private recentHonk = -9;
  private pending: { felt: string[]; marker: string; key: string; urgent: boolean; at: number } | null = null;
  private lastSelf: Self = { x: 0, z: 0, heading: 0, look: 0, vx: 0, vz: 0 };
  /** 캐릭터의 기분 → 걸음걸이 */
  mood: 'neutral' | 'happy' | 'sad' = 'neutral';
  onEvent?: (e: ScenarioEvent) => void;
  private baseYaw: number;
  /** 상황 연출 LLM에게 줄 창구 — 세상만 바꿀 수 있음 (캐릭터 행동은 불가) */
  readonly injector: EventInjector;
  private timers: { at: number; fn: () => void }[] = [];

  /** 활동 범위 (원): 이 밖으로는 못 나감, 가장자리 가까이에서 산책하던 방향이 밖이면 돌아섬 (서울 무대 = 복제 구역 안) */
  private bounds: { x: number; z: number; r: number } | null;
  /** opts.world: 다른 맵 (서울 복제 구역 등 — StreetWorld 를 이은 것). 그 맵에 spawn 이 있으면 거기서 시작. opts.bounds: 활동 범위 */
  constructor(private scene: THREE.Scene, private vrm: VRM, private behavior: Behavior, private canvas: HTMLCanvasElement, opts: { world?: (scene: THREE.Scene) => StreetWorld; heading?: number; bounds?: { x: number; z: number; r: number } } = {}) {
    this.world = opts.world ? opts.world(scene) : new StreetWorld(scene);
    this.bounds = opts.bounds ?? null;
    this.injector = makeInjector(this.world);
    // 세상에서 일어난 일 → 캐릭터 몸의 반사 반응(여기) + 말로 하는 반응(onEvent → 캐릭터 LLM)
    this.world.onEvent = (e) => this.onWorld(e);
    scene.add(this.umbrella.group);
    const spawn = (this.world as { spawn?: Point }).spawn;
    if (spawn) {
      // 실제 맵: 그 맵이 정한 자리(인도)에서. 칸 자료가 와서 그 자리가 건물 안이면 맵이 옮겨 달라고 알림
      vrm.scene.position.set(spawn.x, this.world.groundAt(spawn.x, spawn.z), spawn.z);
      (this.world as { onRelocate?: (p: Point) => void }).onRelocate = (q) => { if (!this.nav) vrm.scene.position.set(q.x, this.world.groundAt(q.x, q.z), q.z); };
    } else vrm.scene.position.set(0, CURB_H, WALK_Z);
    this.baseYaw = vrm.scene.rotation.y; // VRM0 모델은 이미 180° 돌려져 있음
    this.heading = this.headingGoal = opts.heading ?? 0;
    vrm.scene.rotation.y = this.baseYaw + Math.PI / 2 + this.heading; // heading 0 = 동쪽(+x)을 보고 걸음
    // 캐릭터는 레이어 1: 전면 카메라·그림자에는 보이고, 후면 카메라에는 안 보임 (폰 뒤에서 자기 손가락이 화면을 가리지 않게)
    vrm.scene.traverse((o) => { o.layers.set(1); if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.camera.layers.enable(1);
    this.world.sun.shadow.camera.layers.enable(1);
    // 폰 화면이 바닥에 엎어지면 렌즈가 가려져 깜깜
    this.lensCover = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#070708', depthTest: false, fog: false }));
    this.lensCover.position.z = -0.04;
    this.lensCover.renderOrder = 999;
    this.lensCover.visible = false;
    this.lensCover.layers.set(2);
    this.camera.layers.enable(2);
    this.camera.add(this.lensCover);
    scene.add(this.camera);
    behavior.setCamera(this.camera);
    behavior.setHold('right', 'phoneFront');
    // 폰 든 팔 IK는 이번 프레임 카메라를 정한 뒤 여기(postUpdate)서 — 한 프레임 늦은 카메라를 쫓으면 팔이 떨림
    behavior.externalArmIK = true;
    // 이동 모션 미리 받아 두기 (뛰라고 했는데 파일을 받는 동안 걷는 일이 없게)
    for (const c of ['walk_feminine', 'walk_happy', 'walk_normal', 'walk_tired', 'run_feminine', 'back_feminine'] as GaitClip[]) loadClip(c).catch(() => {});
    // 동작 목록 + 기본 옆걸음(100STYLE 보통 걸음의 옆걸음) 미리
    loadCatalog().then((c) => {
      this.catalog = c;
      const neutral = c.entries.find((e) => e.style === 's100:Neutral');
      const sw = neutral?.gaits?.side;
      if (sw) loadLibClip(sw).then((clip) => { this.sideClip = { file: sw, velSign: Math.sign(clip.h.vel?.[0] ?? 1) || 1 }; }).catch(() => {});
    }).catch(() => {});
  }

  dispose() {
    this.world.dispose();
    this.scene.remove(this.umbrella.group);
    this.scene.remove(this.camera);
    this.vrm.scene.traverse((o) => o.layers.set(0));
    this.vrm.scene.position.set(0, 0, 0);
    this.vrm.scene.rotation.y = this.baseYaw;
    this.behavior.setHold('right', null);
    this.behavior.setHold('left', null);
    this.behavior.setArmTarget('right', null);
    this.behavior.setArmTarget('left', null);
    this.behavior.externalArmIK = false;
    this.behavior.setLocomotion(null);
    this.behavior.setSidestep(0);
    this.behavior.setPosture('stand', { fast: true });
  }

  get position() { return this.vrm.scene.position; }
  get walking() { return this.behavior.walking; }
  private get otherHand(): Hand { return this.phoneHand === 'right' ? 'left' : 'right'; }
  private get handSign() { return this.phoneHand === 'right' ? 1 : -1; }
  private get isDown() { return !!this.down; }
  private later(sec: number, fn: () => void) { this.timers.push({ at: this.t + sec, fn }); }

  // ── 행동 (LLM 괄호 지문·버튼)
  act(name: string) {
    switch (name) {
      case 'camRear': this.flip('rear'); break;
      case 'camFront': this.flip('front'); break;
      case 'umbrellaOpen': this.openUmbrella(); break;
      case 'umbrellaClose': this.closeUmbrella(); break;
      case 'stop': this.command('stop'); break;
      case 'walk': if (!this.nav) this.command('stroll'); break;
      case 'fan': this.fanUntil = this.t + 3.5; break;
      case 'camUp': if (this.camMode === 'rear') this.showRear(this.rearAim === 'ground' || this.rearAim === 'feet' ? 'road' : 'sky'); else this.setShot(this.shotName === 'low' ? 'normal' : 'high'); break;
      case 'camDown': if (this.camMode === 'rear') this.showRear(this.rearAim === 'sky' ? 'road' : 'ground'); else this.setShot(this.shotName === 'high' ? 'normal' : 'low'); break;
      case 'camCloser': this.setShot(this.shotName === 'far' ? 'normal' : 'close'); break;
      case 'camFarther': this.setShot(this.shotName === 'close' ? 'normal' : 'far'); break;
      case 'camLeft': this.setShot('left'); break;
      case 'camRight': this.setShot('right'); break;
      case 'camReset': if (this.camMode === 'rear') this.flip('front', true); this.setShot('normal'); break;
      case 'showSky': this.showRear('sky'); break;
      case 'showFeet': this.showRear('feet'); break;
      case 'showGround': this.showRear('ground'); break;
      case 'showShop': this.showRear('shop'); break;
      case 'showRoad': this.showRear('road'); break;
      case 'showAhead': this.showRear('ahead'); break;
      case 'spin': if (this.spinT < 0 && !this.isDown && this.behavior.posture === 'stand') { this.spinT = 0; this.pause(2.6); } break;
      case 'turnAround': this.command('turn 뒤'); break;
    }
  }

  /**
   * 몸 움직이기 명령 ([[go 꽃집]] 등, 또는 괄호 지문을 해석한 것). 처리했으면 true
   *  go|run|walk 장소·"앞 5" / back 2 / side 왼쪽 1 / turn 왼쪽|오른쪽|뒤|각도 / face 장소
   *  sit [벤치] / squat / kneel / sitground / lie / stand / hand 왼손|오른손 / stop / stroll
   */
  /** 캐릭터의 새 대답이 시작됨 (이전 대답에서 미뤄 둔 명령은 버림) */
  newReply() { this.replyId++; this.queue = []; this.lastReplyKey = ''; this.queueOut = this.queueIn; }
  /** 줄 선 명령 수 / 줄에서 나와 시작된 수 (말이 자기 명령이 시작될 때까지 기다리는 데 씀) */
  queueIn = 0;
  queueOut = 0;

  /** fromQueue: 줄 서 있던 명령을 지금 실행 (대답에서 처음 받을 때 한 검사는 다시 하지 않음) */
  /** 명령 차례 번호 (멀리 있는 곳을 찾는 동안 다른 명령이 왔는지 보는 데) */
  private cmdSeq = 0;
  command(raw: string, fromReply = false, fromQueue = false): boolean {
    this.cmdSeq++;
    const s = raw.trim().replace(/\s+/g, ' ');
    const [verb0, ...rest] = s.split(' ');
    const verb = verb0.toLowerCase();
    const arg = rest.join(' ');
    const b = this.behavior;
    if (fromReply && !fromQueue) {
      // 상대가 말한 방식대로: "걸어가서"라고 했으면 뛰지 않고, "뛰어가"라고 했으면 걷지 않음
      const said = this.userSaid;
      const saidWalk = /걸어|걸으|걷/.test(said), saidRun = /뛰어|뛰어가|달려|빨리 가/.test(said);
      if (/^(run|뛰기)$/.test(verb) && saidWalk && !saidRun) return this.command(`go ${arg}`, true);
      if (/^(go|walk|가기|걷기)$/.test(verb) && saidRun && !saidWalk) return this.command(`run ${arg}`, true);
      // 같은 단계를 지문과 [[ ]]로 잇달아 두 번 쓴 것("(벤치에 앉으며) [[sit 벤치]]")은 한 번만
      let key = replyKey(verb, arg);
      if (/^(do|act|동작|cue)$/.test(verb) && this.catalog) {
        const hit = findAction(this.catalog, parseHow(arg).name || arg, { kinds: ['action'], min: 2.4 });
        if (hit) key = `act:${hit.e.ko}`;
      }
      if (key && key === this.lastReplyKey) return true;
      if (key) this.lastReplyKey = key;
    }
    // 같은 대답 안에서 앞 일(이동·폰 세우기·동작·폰 줍기)이 진행 중일 때 나온 다음 명령은 끝난 뒤로 미룸
    // ("다 왔다! [[stop]]"처럼 미리 말한 멈춤은 무시)
    if (fromReply && this.replyBusy() && /^(go|walk|run|back|side|turn|face|sit|squat|kneel|sitground|lie|stand|stop|stroll|do|act|cue|style|phone|가기|걷기|뛰기|동작|폰)$/.test(verb)) {
      if (verb !== 'stop') { this.queue.push(s); this.queueIn++; }
      return true;
    }
    // 쓰러져 있으면 '일어나기' 말고는 못 함 (일어나는 중이면 빨리)
    if (this.down && verb !== 'stand') {
      if (/^(go|walk|run|back|side|sit|squat|kneel|sitground|stroll|가기|걷기|뛰기)$/.test(verb)) { this.afterUp = s; return true; }
      return verb === 'stop';
    }
    if (this.down && verb === 'stand') { if (this.down.phase === 'lie') this.down.next = Math.min(this.down.next, this.t + 0.4); return true; }
    // 폰을 세워 둔 채 다른 데로 가라고 하면: 하던 동작을 멈추고 먼저 폰을 들고
    // (떨어뜨린 폰도 마찬가지 — 이미 주우러 가는 중이면 그대로 두고 그 뒤에)
    if (this.phone?.resting && /^(go|walk|run|back|side|stroll|sit|가기|걷기|뛰기)$/.test(verb)) { this.behavior.stopAction(); this.afterUp = s; if (!this.nav?.pickup && this.pickupAt < 0) this.goPickPhone(); return true; }
    // 몸을 움직이는 명령이 오면 하던 동작은 멈춤
    if (this.behavior.actionActive && /^(go|walk|run|back|side|turn|face|sit|squat|kneel|sitground|lie|stand|stop|stroll|가기|걷기|뛰기)$/.test(verb)) this.behavior.stopAction();
    const num = (() => { const m = arg.match(/(\d+(?:\.\d+)?)\s*(m|미터|걸음|발짝|발자국|보)?/); if (!m) return null; const n = parseFloat(m[1]); return /걸음|발짝|발자국|보/.test(m[2] ?? '') ? n * 0.6 : n; })();
    const fwd = this.bodyFwd(), left = new THREE.Vector3(fwd.z, 0, -fwd.x);
    const p = this.position;
    const from = { x: p.x, z: p.z, heading: this.heading };
    const go = (gait: Gait, place: Place) => {
      const c = this.world.clampWalkable(place);
      this.nav = { pts: [...(place.via ?? []), { x: c.x, z: c.z }], gait, face: place.face, then: place.then, seatY: place.seatY, label: place.label };
      // 먼 곳: 걷는 길이 오면 그 길로 바꿈 (그사이 다른 데로 가라고 했으면 무시)
      if (place.routeTo) {
        const nav = this.nav;
        place.routeTo.then((pts) => {
          if (this.nav !== nav || !pts || pts.length < 2) return;
          const here = this.position;
          // 이미 지나온 앞쪽 점은 건너뜀
          let k = 0, bd = Infinity;
          pts.forEach((q, i) => { const d = Math.hypot(q.x - here.x, q.z - here.z); if (d < bd) { bd = d; k = i; } });
          nav.pts = pts.slice(Math.min(k + 1, pts.length - 1)).map((q) => this.world.clampWalkable(q));
        });
      }
      this.busyReply = fromReply ? this.replyId : -1;
      this.spinT = -1;
      return true;
    };
    const relPoint = (dirWord: string, d: number): Place | null => {
      if (/뒤/.test(dirWord)) return { x: p.x - fwd.x * d, z: p.z - fwd.z * d, label: `뒤로 ${meters(d)}` };
      if (/왼/.test(dirWord)) return { x: p.x + left.x * d, z: p.z + left.z * d, label: `왼쪽으로 ${meters(d)}` };
      if (/오른/.test(dirWord)) return { x: p.x - left.x * d, z: p.z - left.z * d, label: `오른쪽으로 ${meters(d)}` };
      if (/앞|직진|forward/.test(dirWord) || d) return { x: p.x + fwd.x * d, z: p.z + fwd.z * d, label: `앞으로 ${meters(d)}` };
      return null;
    };
    switch (verb) {
      case 'go': case 'walk': case 'run': case '가기': case '걷기': case '뛰기': {
        const gait: Gait = verb === 'run' || verb === '뛰기' ? 'run' : 'walk';
        if (!arg) { if (gait === 'run') return go('run', relPoint('앞', 10)!); return this.command('stroll'); }
        const place = this.world.resolvePlace(arg, from) ?? (num != null || /앞|뒤|왼|오른/.test(arg) ? relPoint(arg, num ?? (gait === 'run' ? 8 : 3)) : null);
        if (!place) {
          // 가까운 목록에 없는 이름 (서울 무대: "양재시민의숲", "강남역"): 서버에서 찾아 그 길로 걸어감 — 그사이 다른 명령이 오면 버림
          const far = (this.world as ExtraWorld).searchPlace;
          if (!far) return false;
          const tok = this.cmdSeq;
          far.call(this.world, arg, from).then((pl) => {
            if (!pl || tok !== this.cmdSeq || this.nav) { if (!pl && tok === this.cmdSeq) this.percept('notFound', `'${arg}'은(는) 걸어서 갈 만한 곳에서 찾지 못했다.`, false); return; }
            go(gait, pl);
          });
          return true;
        }
        // "뒤로 2m"는 뒤로 걷기, "왼쪽으로 1m"는 옆걸음
        if (!this.world.resolvePlace(arg, from) && /뒤/.test(arg) && (num ?? 2) <= 4) return go('back', place);
        if (!this.world.resolvePlace(arg, from) && /왼|오른/.test(arg) && (num ?? 1) <= 2.5 && gait === 'walk') return go('side', place);
        return go(gait, place);
      }
      case 'back': return go('back', relPoint('뒤', num ?? 2)!);
      case 'side': {
        const d = num ?? 1;
        const pl = relPoint(/오른|right/.test(arg) ? '오른' : '왼', d)!;
        return go(d <= 2.5 ? 'side' : 'walk', pl);
      }
      case 'turn': {
        if (!b.posture || b.posture !== 'stand') b.setPosture('stand');
        this.nav = null;
        let a = 0;
        if (/뒤|back|반대/.test(arg)) a = Math.PI;
        else if (/왼|left/.test(arg)) a = Math.PI / 2;
        else if (/오른|right/.test(arg)) a = -Math.PI / 2;
        else if (num != null) a = (num * Math.PI) / 180 * (/오른|right/.test(arg) ? -1 : 1);
        else return false;
        this.headingGoal += a;
        this.turnTime = 0.35;
        if (Math.abs(a) > 2) this.strollDir = -this.strollDir;
        this.pause(1.6);
        return true;
      }
      case 'face': {
        const place = this.world.resolvePlace(arg, from);
        if (!place) return false;
        const h = place.face ?? headingOf(place.x - p.x, place.z - p.z);
        this.headingGoal = this.heading + wrapAngle(h - this.heading);
        this.pause(1.5);
        return true;
      }
      case 'sit': {
        if (b.posture === 'sit') return true; // 이미 앉아 있음
        // 앉을 곳(벤치)이 가까우면 거기로 가서 앉고, 없으면 그 자리에 쪼그려 앉음
        const bench = this.world.resolvePlace('벤치에 앉기', from);
        if (bench && (Math.hypot(bench.x - p.x, bench.z - p.z) < 30 || /벤치|의자/.test(arg))) return go('walk', bench);
        this.nav = null;
        b.setPosture('squat');
        return true;
      }
      case 'squat': case 'kneel': case 'sitground': case 'lie': {
        this.nav = null;
        b.setLocomotion(null); b.setSidestep(0);
        b.setPosture(verb === 'sitground' ? 'sitGround' : verb === 'lie' ? 'lieBack' : verb);
        this.walkWanted = false;
        return true;
      }
      case 'stand': b.setPosture('stand'); return true;
      case 'hand': {
        const h: Hand = /왼|left/.test(arg) ? 'left' : /오른|right/.test(arg) ? 'right' : this.otherHand;
        this.setPhoneHand(h);
        return true;
      }
      case 'stop': this.nav = null; this.walkWanted = false; b.setSidestep(0); b.stopAction(); return true;
      case 'do': case 'act': case '동작': {
        if (/우산/.test(arg) && /(펴|펼|쓰)/.test(arg)) { this.act('umbrellaOpen'); return true; }
        if (/우산/.test(arg) && /(접|닫|내리)/.test(arg)) { this.act('umbrellaClose'); return true; }
        // "[[do 걷기]]"·"[[do 뛰기]]"는 동작이 아니라 이동: 이미 가는 중이면 그대로, 아니면 걷기/뛰기
        { const nm = parseHow(arg).name;
          if (/^(걷기|걸어가기|걸어|걷다|산책|산책하기|걸으면서)$/.test(nm)) return this.nav || this.walkWanted ? true : this.command('stroll', fromReply, true);
          if (/^(뛰기|달리기|뛰어가기|뛰어|달려)$/.test(nm)) return this.nav ? true : this.command('run 앞 8', fromReply, true); }
        const ok = this.startAction(arg);
        if (ok) this.busyReply = fromReply ? this.replyId : -1;
        return ok;
      }
      // 괄호 지문에서 온 동작 (이름이 분명할 때만)
      case 'cue': { const ok = this.startAction(arg, undefined, 4.5); if (ok) this.busyReply = fromReply ? this.replyId : -1; return ok; }
      case 'style': case '걸음': case '걸음걸이': return this.setGaitStyle(arg);
      case 'phone': case '폰': {
        if (/들|줍|잡|가져|pick|up/.test(arg)) { if (this.phone?.resting && !this.nav?.pickup && this.pickupAt < 0) { b.stopAction(); this.goPickPhone(); this.busyReply = fromReply ? this.replyId : -1; } return true; }
        if (this.phone) return true;
        this.propPhone(() => {});
        this.busyReply = fromReply ? this.replyId : -1;
        return true;
      }
      case 'stroll': {
        // "[[stroll 벤치]]"처럼 갈 곳을 붙였으면 거기로 걸어감
        if (arg) { const pl = this.world.resolvePlace(arg, from); if (pl) return go('walk', pl); }
        if (b.posture !== 'stand') b.setPosture('stand');
        this.nav = null;
        this.walkWanted = true;
        this.strollDir = Math.cos(this.heading) >= 0 ? 1 : -1;
        this.pauseUntil = Math.min(this.pauseUntil, this.t + 0.6);
        return true;
      }
    }
    // 모르는 명령([[jump]], [[점프]], [[박수 치기]] 등)은 통째로 동작 이름으로 찾아 봄 — 엉뚱한 동작이 되지 않게 조금 엄격히
    if (fromReply || verb.length > 1) {
      const ok = this.startAction(s, undefined, 3.5);
      if (ok) this.busyReply = fromReply ? this.replyId : -1;
      return ok;
    }
    return false;
  }

  /** 괄호 지문 속 몸 움직임("차도로 걸어가며", "뒤로 두 걸음 물러나며", "왼손으로 폰을 바꿔 들며") → 명령 */
  interpretCue(cue: string): string | null {
    const c = cue.trim();
    const n = c.match(/(\d+(?:\.\d+)?)\s*(m|미터|걸음|발짝)/)?.[0] ?? (/한 ?걸음/.test(c) ? '1걸음' : /두 ?걸음/.test(c) ? '2걸음' : /세 ?걸음/.test(c) ? '3걸음' : /몇 ?걸음/.test(c) ? '3걸음' : '');
    if (/(왼손|오른손)(으로|에)?.{0,10}(바꿔|옮겨|들|쥐)/.test(c)) return `hand ${/왼손/.test(c) ? '왼손' : '오른손'}`;
    if (/폰|카메라|핸드폰|휴대폰|화면|셀카/.test(c)) return null; // 카메라 움직임은 몸 이동이 아님
    if (/일어(나|서|선)/.test(c)) return 'stand';
    if (/쪼그려|쭈그려|쭈그리/.test(c)) return 'squat';
    if (/무릎(을)? ?꿇/.test(c)) return 'kneel';
    if (/(바닥|땅|길바닥|아스팔트)에? ?(철퍼덕|털썩)? ?앉|주저앉|털썩 앉/.test(c)) return 'sitground';
    if (/눕|누워|드러누/.test(c)) return 'lie';
    if (/앉(아|으|는|았)/.test(c)) return /벤치|의자/.test(c) ? 'sit 벤치' : 'sit';
    if (/뒷걸음|뒤로 ?(걸|물러|가|한 ?걸음|두 ?걸음|몇 ?걸음|빠지)/.test(c)) return `back ${n || '2'}`;
    if (/(옆걸음|게걸음)|(왼|오른)쪽으로 ?(비켜|옮|이동|걸|한 ?걸음|두 ?걸음|움직|살짝)/.test(c)) return `side ${/오른/.test(c) ? '오른쪽' : '왼쪽'} ${n || '1'}`;
    if (/(왼|오른)쪽으로 (돌|몸을 돌|틀)/.test(c)) return `turn ${/오른/.test(c) ? '오른쪽' : '왼쪽'}`;
    const run = /(뛰어|달려)(가|서|간|갈|오|나가)|뛰어가|달려가|전력 ?질주/.test(c);
    const move = run || /(으로|로|까지|쪽으로|에) ?(걸어|가|내려|나가|들어|건너|향해|이동|다가)|건너(가|며|서|는)|내려(가|서|서며)/.test(c);
    if (move) {
      const from = { x: this.position.x, z: this.position.z, heading: this.heading };
      if (this.world.resolvePlace(c, from)) return `${run ? 'run' : 'go'} ${c}`;
      if (n || /앞/.test(c)) return `${run ? 'run' : 'go'} 앞 ${n || (run ? '8' : '3')}`;
    }
    return null;
  }

  /** 다른 것으로 못 알아들은 괄호 지문("(물을 마시며)")을 동작 목록에서 찾아 봄 — 꽤 비슷할 때만 */
  /** 괄호 지문("(물을 마시며)")으로 하는 동작 — 곁들이는 연출이라 하던 동작·줄 선 명령을 끊지 않고, 폰·카메라 다루기는 몸 동작이 아님 */
  tryCueAction(cue: string) {
    if (/폰|핸드폰|휴대폰|카메라|화면|셀카|렌즈/.test(cue)) return false;
    // 이번 대답의 앞 일(우산 펴기·이동 등)이 아직이면 지문도 그 뒤 차례로 ("우산 펴고 걸으면서 손 흔들기")
    if (this.replyBusy() || this.queue.length) {
      const hit = findAction(this.catalog ?? { entries: [], clips: {} }, parseHow(cue).name || cue, { kinds: ['action'], min: 4.5 });
      if (!hit) return false;
      if (`act:${hit.e.ko}` === this.lastReplyKey) return true; // 바로 앞에 [[do]]로 같은 동작을 시킴
      this.lastReplyKey = `act:${hit.e.ko}`;
      this.queue.push(`cue ${cue}`); this.queueIn++;
      return true;
    }
    if (this.behavior.actionActive || this.actLoading || this.propping || this.nav) return false;
    return this.startAction(cue, undefined, 4.5);
  }

  /** 폰 든 손 바꾸기 (다른 손에 든 우산·부채는 반대 손으로) */
  setPhoneHand(h: Hand) {
    if (h === this.phoneHand || this.phone) return;
    const old = this.phoneHand;
    const kind = this.behavior.holdOf(old) ?? 'phoneFront';
    const otherKind = this.behavior.holdOf(h);
    this.behavior.setArmTarget(old, null);
    this.behavior.setHold(old, otherKind === 'umbrella' || otherKind === 'fan' ? otherKind : null);
    this.behavior.setHold(h, kind);
    this.phoneHand = h;
    this.setShot(this.shotName, false);
    // 하던 동작이 있으면: 이제 폰을 든 팔은 그대로 두고, 한 손 동작은 비게 된 손으로 이어서
    if (this.behavior.actionActive) {
      const hands = this.behavior.actionClip?.h.hands;
      this.behavior.swapActionArm(armBones(old), armBones(h), hands === 'left' || hands === 'right');
    }
  }

  /** 셀카 각도 바꾸기 (전면이 아니면 먼저 셀카로) */
  private setShot(name: string, flip = true) {
    if (flip && this.camMode === 'rear') this.flip('front', true);
    this.shotName = name;
    // 왼손으로 들면 좌우가 뒤집힘 (단, '왼쪽으로·오른쪽으로'는 실제 방향 그대로)
    const mirror = this.phoneHand === 'left';
    const src = mirror ? SHOTS[name === 'left' ? 'right' : name === 'right' ? 'left' : name] ?? SHOTS.normal : SHOTS[name] ?? SHOTS.normal;
    this.shotGoal = { ...src, side: mirror ? -src.side : src.side };
    if (flip) this.shotSince = this.t;
  }

  /** 후면 카메라로 특정 방향 보여주기 */
  private showRear(aim: RearAim) {
    this.rearAim = aim;
    this.rearUntil = this.t + 15;
    if (this.camMode === 'front') this.flip('rear', true);
    this.pause(8);
  }

  /** 잠깐 멈춤 (초) — 산책만 멈춤 (가라고 한 곳으로 가는 중이면 계속 감) */
  pause(sec: number) { this.pauseUntil = Math.max(this.pauseUntil, this.t + sec); }

  // ── 세상에서 일어난 일 → 몸의 반사 반응 + 직접 느낀 것으로 전달
  private onWorld(e: WorldEvent) {
    this.reflex(e);
    if (e.kind === 'honk_at' || e.kind === 'screech' || e.kind === 'impact') this.onEvent?.(e); // 소리는 화면 쪽에서
    const me = this.lastSelf;
    const carAt = (c: CarRef) => this.world.movers().find((m) => m.id === c.id);
    const where = (c: CarRef) => { const m = carAt(c); if (!m) return ''; const r = rel(me, m.x, m.z); return `${r.word} ${meters(Math.max(0, r.dist - m.halfL))}`; };
    if ((e.kind === 'honk_at' || e.kind === 'screech' || e.kind === 'car_stopped') && this.t < this.quietCarsUntil) return;
    switch (e.kind) {
      case 'honk_at':
        this.recentHonk = this.t;
        this.percept(`honk${e.car.id}`, e.impatient
          ? `${where(e.car)}에 멈춰 선 ${e.car.name}가 너한테 빵빵 경적을 울린다. 차 앞을 막고 있어서다.`
          : `${where(e.car)}에서 오던 ${e.car.name}가 너를 보고 경적을 길게 울린다.`, !e.impatient);
        break;
      case 'screech': this.percept(`screech${e.car.id}`, `끼이익— ${e.car.name}가 급브레이크를 밟아 타이어 끌리는 소리가 크게 난다 (${where(e.car)}).`, true); break;
      case 'car_stopped': {
        const m = carAt(e.car);
        const d = m ? Math.max(0, rel(me, m.x, m.z).dist - m.halfL) : 9;
        if (d < 3 && this.t - this.lastFlinch > 1.5) { this.lastFlinch = this.t; this.behavior.gesture('flinch', { side: 1 }); }
        this.percept(`stop${e.car.id}`, `${e.car.name}가 너를 보고 멈춰 섰다 — 네 ${where(e.car)} 거리${d < 2 ? ', 범퍼가 거의 닿을 만큼 가깝다' : ''}. 운전석에서 사람이 너를 보고 있다.`, d < 4);
        break;
      }
      case 'impact': this.onImpact(e.car, e.speed, e.vx); break;
      default: this.onEvent?.(e);
    }
  }

  /**
   * 캐릭터 자신의 반사 반응 (몸이 먼저 반응하는 것들). 이벤트를 넣은 쪽이 시키는 게 아니라 캐릭터가 느껴서 하는 것.
   *  비 → 깜짝 놀라 하늘 보기, 한참 비를 맞으면 결국 우산 / 그치면 접음 / 경적 → 움찔 / 폭염 → 지친 표정
   */
  private reflex(e: WorldEvent) {
    const b = this.behavior;
    if (e.kind === 'horn' || (e.kind === 'honk_at' && this.t - this.lastFlinch > 2)) {
      this.lastFlinch = this.t;
      this.later(0.25, () => b.gesture(e.kind === 'honk_at' && !e.impatient ? 'flinch' : 'surprise', { side: 1 }));
    }
    if (e.kind === 'rain_start') {
      this.later(0.9, () => { b.gesture('surprise'); b.gesture('glance', { side: 1 }); });
      this.later(4.5, () => { if (this.world.weather === 'rain' && !this.umbrella.isOpen && !this.down) this.openUmbrella(); });
    }
    if (e.kind === 'rain_stop') this.later(6, () => { if (this.world.weather !== 'rain' && this.umbrella.isOpen) this.closeUmbrella(); });
    if (e.kind === 'heat') this.later(0.6, () => b.setEmotion('sad', 0.3, 3));
  }

  /** 느낀 것을 모아 한 번에 (경적·급브레이크·멈춤이 1초 안에 연달아 일어나면 한 번의 반응으로) */
  private percept(key: string, felt: string, urgent: boolean) {
    if (this.pending) {
      if (!this.pending.felt.includes(felt)) this.pending.felt.push(felt);
      this.pending.urgent ||= urgent;
      return;
    }
    this.pending = { key, felt: [felt], marker: '', urgent, at: this.t + (urgent ? 0.45 : 0.8) };
  }
  private flushNow() { if (this.pending) { this.pending.at = this.t; this.flushPercept(); } }
  private flushPercept() {
    const p = this.pending;
    if (!p || this.t < p.at) return;
    this.pending = null;
    const felt = p.felt.join(' ');
    this.onEvent?.({ kind: 'percept', key: p.key, urgent: p.urgent, felt, marker: `(상황: ${felt.length > 70 ? felt.slice(0, 68) + '…' : felt})` });
  }

  /** 차에 부딪힘: 속도에 따라 휘청 / 넘어짐 / 튕겨 나감. 폰이 손에서 날아갈 수 있음 */
  private onImpact(car: CarRef, speed: number, vx: number) {
    const b = this.behavior;
    const dirX = Math.sign(vx) || 1;
    this.nav = null; this.walkWanted = false;
    b.setLocomotion(null); b.setSidestep(0);
    const startX = this.position.x, startZ = this.position.z;
    if (speed < 1.4) {
      // 살짝 받힘: 휘청하며 밀려남
      this.knockV.set(dirX * (0.6 + speed * 0.7), 0, (Math.random() - 0.5) * 0.4);
      b.gesture('flinch', { side: dirX });
      b.setEmotion('surprised', 0.8, 1.5);
      this.lastFlinch = this.t;
      this.percept('impact', `${car.name}가 아주 천천히 오다가 네 몸에 툭 부딪혔다 (시속 ${Math.round(speed * 3.6)}km). 휘청하며 밀려났지만 넘어지진 않았다.`, true);
      return;
    }
    const thrown = speed >= 4;
    // 부딪힌 순간: 지금까지 모아 둔 느낌(경적·급브레이크)은 버리고 바로 이것부터
    this.pending = null;
    this.quietCarsUntil = this.t + 8;
    this.percept('impact', thrown
      ? `쾅! 달려오던 ${car.name}에 세게 부딪혀 몸이 붕 떠서 날아갔다 (차는 시속 ${Math.round(speed * 3.6)}km쯤).`
      : `쿵! ${car.name}에 부딪혀 그대로 넘어졌다 (시속 ${Math.round(speed * 3.6)}km쯤).`, true);
    this.flushNow();
    const tv = thrown ? speed * rand(0.6, 0.78) : 0.8 + speed * 0.6;
    this.knockV.set(dirX * tv, 0, rand(-0.5, 0.5));
    if (thrown) { this.air = true; this.vy = 1.0 + Math.min(3, speed * 0.17); }
    // 밀린 방향(몸 기준)으로 쓰러짐: 앞으로 밀리면 엎어지고, 뒤로 밀리면 등으로, 옆이면 옆으로
    const fwd = this.bodyFwd(), left = new THREE.Vector3(fwd.z, 0, -fwd.x);
    const pf = dirX * fwd.x, pl = dirX * left.x;
    const lie: Posture = Math.abs(pf) >= Math.abs(pl) ? (pf > 0 ? 'lieFront' : 'lieBack') : pl > 0 ? 'lieLeft' : 'lieRight';
    if (thrown) { this.headingGoal += rand(-0.9, 0.9); this.turnTime = 0.25; }
    b.gesture('hit', { side: pl > 0 ? 1 : -1 });
    b.setPosture(lie, { fast: true });
    b.setEmotion('surprised', 0.95, 1.0);
    this.later(0.9, () => b.setEmotion('sad', 0.8, 7));
    const lieTime = thrown ? rand(4.5, 7) : rand(2.5, 4.2);
    this.down = { phase: 'lie', next: this.t + lieTime, lie };
    if (this.umbrella.isOpen) { this.umbrella.setOpen(false); this.umbrellaHoldUntil = 0; }
    const drop = !this.phone && (thrown || Math.random() < 0.65);
    if (drop) this.dropPhone();
    this.actStart = null; b.stopAction();
    // 날아가 멈춘 뒤에 몸 상태로 묘사 (얼마나 날아갔는지·어떻게 쓰러졌는지·폰은 어디 있는지)
    const check = () => {
      if (this.air || this.knockV.lengthSq() > 0.04) { this.later(0.25, check); return; }
      const flew = Math.hypot(this.position.x - startX, this.position.z - startZ);
      const ph = this.phone;
      const zone = this.world.zoneAt(this.position.x, this.position.z);
      const phoneTxt = ph
        ? ph.resting
          ? ` 손에 들고 있던 폰이 날아가 ${rel(this.selfState(), ph.pos.x, ph.pos.z).word} ${meters(Math.hypot(ph.pos.x - this.position.x, ph.pos.z - this.position.z))} 떨어진 바닥에 떨어졌다 — ${(this.camMode === 'front') === ph.faceUp ? '통화 화면에는 하늘만 보인다' : '화면이 가려져 상대에겐 깜깜하게 보인다'}.`
          : ' 폰이 손에서 날아갔다.'
        : ' 폰은 손에 꼭 쥐고 있다.';
      const hurt = speed > 8 ? '온몸이 욱신거리고 한동안 숨이 턱 막힌다' : speed > 4 ? '여기저기 아프고 머리가 멍하다' : '넘어지면서 팔꿈치와 무릎이 쓸려 따끔하다';
      const land = lie === 'lieBack' ? '등을 대고 쓰러졌다' : lie === 'lieFront' ? '엎어졌다' : '옆으로 쓰러졌다';
      this.percept('impact_after', `부딪힌 뒤 몸이 ${meters(flew)} ${thrown ? '날아가' : '밀려나'} ${zone.name} 바닥에 ${land}. ${hurt}. ${car.name}는 뒤에 멈춰 서 있다.${phoneTxt}`, false);
    };
    this.later(0.5, check);
  }

  /** 폰이 손에서 날아감 → 화면(카메라)은 그 폰 그대로 (돌며 날아가다 바닥에 떨어짐) */
  private dropPhone() {
    const cam = this.camera;
    const kv = this.knockV;
    this.phone = {
      pos: cam.position.clone(), q: cam.quaternion.clone(),
      vel: new THREE.Vector3(kv.x * rand(0.8, 1.3), rand(1.8, 3.4), kv.z + rand(-1.5, 1.5)),
      w: new THREE.Vector3(rand(-14, 14), rand(-10, 10), rand(-14, 14)),
      resting: false, faceUp: Math.random() < 0.6, restQ: null,
    };
    this.behavior.setHold(this.phoneHand, null);
    this.behavior.setArmTarget(this.phoneHand, null);
    this.pickupAt = -1;
  }

  private stepPhone(dt: number) {
    const ph = this.phone;
    if (!ph) return;
    if (!ph.resting) {
      ph.vel.y -= 9.8 * dt;
      ph.pos.addScaledVector(ph.vel, dt);
      const dq = new THREE.Quaternion().setFromEuler(new THREE.Euler(ph.w.x * dt, ph.w.y * dt, ph.w.z * dt));
      ph.q.multiply(dq);
      const g = this.world.groundAt(ph.pos.x, ph.pos.z) + 0.006;
      if (ph.pos.y <= g) {
        ph.pos.y = g;
        if (Math.abs(ph.vel.y) > 1.3) {
          ph.vel.y = -ph.vel.y * 0.28; ph.vel.x *= 0.55; ph.vel.z *= 0.55; ph.w.multiplyScalar(0.45);
        } else {
          ph.resting = true;
          ph.vel.set(0, 0, 0);
          // 바닥에 납작하게: 전면 카메라가 위(하늘)나 아래(바닥)를 봄
          const look = new THREE.Vector3(0, ph.faceUp === (this.camMode === 'front') ? 1 : -1, 0);
          const yawDir = new THREE.Vector3(Math.cos(rand(0, 6.28)), 0, Math.sin(rand(0, 6.28)));
          const m = new THREE.Matrix4().lookAt(ph.pos, ph.pos.clone().add(look), yawDir);
          ph.restQ = new THREE.Quaternion().setFromRotationMatrix(m);
        }
      }
    }
    if (ph.resting && ph.restQ) ph.q.slerp(ph.restQ, Math.min(1, dt * 12));
  }

  /** 쓰러진 뒤 일어나기: 누움 → (바닥에 앉기·무릎) → 쪼그림 → 서기 → 폰 줍기 */
  private stepDown() {
    const d = this.down;
    if (!d || this.t < d.next || this.air) return;
    const b = this.behavior;
    switch (d.phase) {
      case 'lie': b.setPosture(d.lie === 'lieBack' ? 'sitGround' : 'kneel'); d.phase = 'up1'; d.next = this.t + rand(1.3, 2.0); break;
      case 'up1': b.setPosture('squat'); d.phase = 'up2'; d.next = this.t + rand(0.9, 1.4); break;
      case 'up2': b.setPosture('stand'); d.phase = 'up3'; d.next = this.t + 0.9; break;
      case 'up3':
        this.down = null;
        this.hurtUntil = this.t + 60;
        this.walkWanted = false;
        if (this.phone) this.goPickPhone();
        else this.runAfterUp();
        break;
    }
  }

  private runAfterUp() {
    const c = this.afterUp;
    this.afterUp = null;
    if (c) this.later(0.5, () => { if (!this.down) this.command(c); });
  }

  /** 떨어진 폰을 주우러 감 (누구나 저절로 하는 것) */
  private goPickPhone() {
    const ph = this.phone;
    if (!ph) return;
    const p = this.position;
    const dx = ph.pos.x - p.x, dz = ph.pos.z - p.z, d = Math.hypot(dx, dz);
    const stop = Math.max(0, d - 0.32);
    const tgt = d > 0.4 ? { x: p.x + (dx / d) * stop, z: p.z + (dz / d) * stop } : { x: p.x, z: p.z };
    this.nav = { pts: [tgt], gait: 'walk', label: '떨어진 폰', face: headingOf(dx, dz), pickup: true };
    this.pickRetry = this.t + 2.5;
  }

  // ── 모션 라이브러리
  /** 걸음 종류별로 지금 걸음걸이에 맞는 모션 */
  private gaitFor(kind: 'walk' | 'run' | 'back'): WalkStyle | GaitClip {
    const st = this.gaitStyle;
    if (st && this.t < st.until) {
      if (st.gaits) { const f = st.gaits[kind]; if (f) return `lib:${f}` as GaitClip; }
      if (st.bandai && this.catalog) {
        const type = kind === 'walk' ? 'walk' : kind === 'run' ? 'run' : 'walk-back';
        const e = this.catalog.entries.find((x) => x.style === `bandai:${type}:${st.bandai}`);
        if (e?.clips[0]) return `lib:${e.clips[0]}` as GaitClip;
      }
    }
    return kind === 'run' ? 'run_feminine' : kind === 'back' ? 'back_feminine' : this.style();
  }
  private sideGaitFile() {
    const st = this.gaitStyle;
    if (st?.gaits?.side && this.t < st.until) return { file: st.gaits.side, velSign: this.sideClip?.velSign ?? 1 };
    return this.sideClip;
  }
  /** [[style 좀비처럼]]: 걸음걸이 바꾸기 (보통이면 원래대로) */
  private setGaitStyle(arg: string) {
    if (/보통|평소|원래|기본|normal/.test(arg) || !arg) { this.gaitStyle = null; return true; }
    if (!this.catalog) return false;
    const hit = findAction(this.catalog, arg, { kinds: ['gait'], min: 2.2 });
    if (!hit) return false;
    const e = hit.e;
    const until = this.t + 90;
    if (e.style?.startsWith('s100:')) this.gaitStyle = { name: e.ko, gaits: e.gaits, until };
    else if (e.style?.startsWith('bandai:')) this.gaitStyle = { name: e.ko, bandai: e.style.split(':')[2], until };
    if (this.gaitStyle?.gaits?.side) loadLibClip(this.gaitStyle.gaits.side).catch(() => {});
    // 서 있었으면 그 걸음으로 걸어 보임
    if (!this.nav && !this.behavior.walking && !this.down) this.command('stroll');
    return true;
  }
  /** [[do 물 마시기]]: 가장 비슷한 동작을 찾아서 실제로 (온몸 동작이면 폰을 세워 두고) */
  /**
   * [[do 이름 + 방법]] — 정해진 순서가 아니라 그때그때 방법대로:
   *  · 폰은 기본으로 손에 든 채 (영상통화 중인 사람처럼 화면이 같이 흔들림). "폰 세우고"·"전신 보이게"일 때만 세움
   *  · "세 번"·"크게/살짝"·"빠르게/천천히"·"잠깐/오래"·"왼손으로"·"걸으면서"
   *  · 걷는 중에 다리를 크게 쓰지 않는 동작(손 흔들기·물 마시기 등)은 멈추지 않고 걸으면서 상체로
   *  · 같은 동작을 또 하면 다른 테이크, 빠르기·좌우도 조금씩 달리
   */
  startAction(query: string, entry?: ActionEntry, min = 2.4): boolean {
    if (this.down || !this.catalog) return false;
    const how = parseHow(query);
    const b0 = this.behavior;
    const seated = b0.posture !== 'stand';
    let hit = entry ? { e: entry, part: undefined, name: entry.ko } : findAction(this.catalog, how.name || query, { kinds: ['action'], min, vary: true });
    // 앉아 있으면: '앉아서 …' 동작이 따로 있으면 그것으로 ("앉아서 스트레칭하기")
    if (seated && !entry && !how.standUp && how.name && !/^앉/.test(how.name)) {
      const sh = findAction(this.catalog, `앉아서 ${how.name}`, { kinds: ['action'], min: 6 });
      if (sh) hit = sh;
    }
    const e = hit?.e;
    if (!hit || !e || !e.clips.length) return false;
    const last = this.lastClip.get(e.ko);
    const pool = e.clips.length > 1 ? e.clips.filter((c) => c !== last) : e.clips;
    const id = pool[Math.floor(Math.random() * pool.length)];
    this.lastClip.set(e.ko, id);
    const meta = this.catalog.clips[id] ?? [3, 0, 'n', 0, 1];
    const [dur0, loop, hands, travel, low] = meta;
    // 여러 동작을 이어 찍은 촬영의 한 부분: 앞부분만 (최소 2.5초)
    const seg = hit.part ? { from: dur0 * hit.part[0] / hit.part[1], len: Math.max(2.5, dur0 / hit.part[1]) } : null;
    const b = this.behavior;
    const walkingNow = (!!this.nav && this.nav.gait !== 'side') || this.walkWanted;
    const legsFree = low > 0.93 && travel < 0.5 && !e.full;
    // 앉거나 쪼그리거나 누운 채: 다리를 크게 쓰는 동작(점프·춤·달리기)만 일어나서 하고, 나머지는 그 자세 그대로 상체로
    //  (앉아서 찍은 동작도 다리는 지금 자세를 따름)
    const legHeavy = !!e.full || travel > 0.5;
    const stayDown = seated && !this.down && !how.standUp && !legHeavy;
    const upper = stayDown || (!how.stop && (how.walking || (walkingNow && legsFree)));
    if (!upper) {
      this.nav = null; this.walkWanted = false; this.spinT = -1;
      b.setLocomotion(null); b.setSidestep(0);
      if (b.posture !== 'stand') b.setPosture('stand');
    }
    const prop = how.prop && !how.hold;
    const rate = how.rate * (0.93 + Math.random() * 0.14);
    const amp = how.amp < 1 || how.amp > 1 ? how.amp : 0.9 + Math.random() * 0.1;
    const play = () => {
      this.actLoading = true;
      loadLibClip(id).then((clip) => {
        this.actLoading = false;
        if (this.down) return;
        // 좌우: 손을 콕 집었으면 그 손으로, 폰 든 손으로 하는 한 손 동작은 반대 손으로, 아니면 가끔 좌우를 바꿔 다르게
        let mirror = false;
        const mask: string[] = [];
        const actHand = hands === 'l' ? 'left' : hands === 'r' ? 'right' : null;
        const freeHand = this.phone ? null : this.otherHand;
        const want = how.hand ?? freeHand;
        if (actHand && want) mirror = actHand !== want;
        else if (!actHand) mirror = Math.random() < 0.35;
        if (!this.phone) mask.push(...armBones(this.phoneHand)); // 폰 든 팔은 계속 폰을 들고 있음
        const umbrellaHand = (['left', 'right'] as const).find((hh) => b.holdOf(hh) === 'umbrella' && !(this.phone == null && hh === this.phoneHand));
        if (umbrellaHand) {
          const active = actHand ? (mirror ? (actHand === 'left' ? 'right' : 'left') : actHand) : null;
          const usesIt = hands === 'b' || active === umbrellaHand;
          if (!usesIt) mask.push(...armBones(umbrellaHand)); // 손을 안 쓰면 우산은 그대로 받쳐 듦 (쓰면 우산 든 채 그 손으로)
        }
        // 먼저 재생을 시작하고(앞 동작의 끝 처리가 여기서 불림) 그다음 이번 동작의 시작점을 기록
        const token = {};
        const once = seg ? seg.len : loop ? 0 : clip.dur - 0.3;
        const forT = how.dur ?? (loop ? 6 : Math.min(once, 14));
        b.playAction(clip, {
          mirror, mask, loop: !!loop && !seg, rate, amp, upper, repeat: loop ? 1 : how.count,
          from: seg ? Math.min(seg.from, Math.max(0, clip.dur - 2.5)) : 0, for: loop ? forT * Math.max(1, how.count) : Math.min(forT, once || forT),
          onDone: () => { if (this.actToken === token) { this.actStart = null; this.actName = null; this.runQueued(0.3); } this.proppedIdle = this.t; },
        });
        this.actToken = token;
        this.actStart = upper ? null : { pos: this.position.clone(), heading: this.heading };
        this.actName = hit.name + (how.count > 1 ? ` ${how.count}번` : '') + (stayDown ? ' (앉은 채)' : upper ? ' (걸으면서)' : '');
      }).catch(() => { this.actLoading = false; this.runQueued(0.3); });
    };
    if (prop && !this.phone) this.propPhone(play); else play();
    return true;
  }
  /** 폰을 앞 바닥에 세워 두고 뒤로 물러나 전신이 보이게 → then() */
  private propPhone(then: () => void) {
    const b = this.behavior;
    if (this.phone) { then(); return; }
    if (this.camMode === 'rear') this.flip('front', true);
    this.nav = null; this.walkWanted = false;
    this.propping = true;
    b.setPosture('squat');
    this.later(0.9, () => {
      if (this.down || this.phone) { this.propping = false; return; }
      const fwd = this.bodyFwd(), p = this.position;
      const g = this.world.groundAt(p.x + fwd.x * 0.45, p.z + fwd.z * 0.45);
      const spot = new THREE.Vector3(p.x + fwd.x * 0.45, g + 0.1, p.z + fwd.z * 0.45);
      const back = 1.3 + Math.random() * 0.6;
      const stand = this.world.clampWalkable({ x: p.x - fwd.x * back, z: p.z - fwd.z * back });
      const look = new THREE.Vector3(stand.x, this.world.groundAt(stand.x, stand.z) + 0.95, stand.z);
      const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(spot, look, new THREE.Vector3(0, 1, 0)));
      this.phone = { pos: spot, vel: new THREE.Vector3(), q: q.clone(), w: new THREE.Vector3(), resting: true, faceUp: true, restQ: q, propped: true };
      b.setHold(this.phoneHand, null);
      b.setArmTarget(this.phoneHand, null);
      b.setPosture('stand');
      this.proppedIdle = this.t;
      this.later(0.8, () => {
        if (this.down) { this.propping = false; return; }
        this.nav = this.propNav = { pts: [stand], gait: 'back', face: headingOf(spot.x - stand.x, spot.z - stand.z), label: '세워 둔 폰 앞', onArrive: () => { this.proppedIdle = this.t; this.propping = false; then(); this.runQueued(0.3); } };
      });
    });
  }

  /** 아이폰처럼: 화면이 흐려지며 세로축으로 뒤집히고, 반대쪽 카메라 화면이 나타남 */
  flip(mode?: CamMode, force = false) {
    const to = mode ?? (this.camMode === 'front' ? 'rear' : 'front');
    // 연달아 뒤집지 않음 (한 대답 안에서 왔다 갔다 하는 것 방지) — 사용자가 콕 집어 부탁한 경우(force)는 예외
    if (to === this.camMode || this.flipping || this.phone || (!force && this.t - this.lastFlip < 5)) return;
    if (to === 'rear' && this.rearUntil < this.t + 1) { this.rearAim = 'road'; this.rearUntil = this.t + 15; }
    if (to === 'front') this.setShot(this.shotName, false);
    this.flipping = true;
    this.lastFlip = this.t;
    // 팔을 먼저 움직이기 시작
    this.behavior.setHold(this.phoneHand, to === 'rear' ? 'phoneRear' : 'phoneFront');
    if (to === 'rear') this.pause(9); // 보여줄 땐 멈춰 서서
    // 화면 효과(CSS)는 보이기만 하는 것, 실제 카메라 전환은 장면 시계로 (탭이 백그라운드여도 멈춰 버리지 않게)
    this.flipState = { to, at: this.t + 0.23, end: this.t + 0.23 + 0.62, switched: false };
    for (const a of this.flipAnims) a.cancel();
    this.flipAnims = [this.canvas.animate(
      [{ transform: 'perspective(1200px) rotateY(0deg) scale(1)', filter: 'blur(0px)' }, { transform: 'perspective(1200px) rotateY(90deg) scale(0.94)', filter: 'blur(14px)' }],
      { duration: 230, easing: 'ease-in', fill: 'forwards' },
    )];
  }

  /** 전환 진행 (preUpdate에서 매 프레임) */
  private stepFlip() {
    const f = this.flipState;
    if (!f) return;
    if (!f.switched && this.t >= f.at) {
      f.switched = true;
      this.camMode = f.to;
      this.aimInit = false;
      this.syncLayers();
      // 뒤집힌 뒤에도 팔이 새 자세에 거의 닿을 때까지 흐린 채로 두었다가 선명해짐 (아이폰도 전환 중엔 흐린 화면)
      for (const a of this.flipAnims) a.cancel();
      this.flipAnims = [this.canvas.animate(
        [
          { transform: 'perspective(1200px) rotateY(-90deg) scale(0.94)', filter: 'blur(14px)', offset: 0 },
          { transform: 'perspective(1200px) rotateY(0deg) scale(1)', filter: 'blur(14px)', offset: 0.4 },
          { transform: 'perspective(1200px) rotateY(0deg) scale(1)', filter: 'blur(0px)', offset: 1 },
        ],
        { duration: 620, easing: 'ease-out', fill: 'forwards' },
      )];
    }
    if (this.t >= f.end) {
      this.flipState = null;
      this.flipping = false;
      for (const a of this.flipAnims) a.cancel();
      this.flipAnims = [];
    }
  }

  /** 후면 카메라에는 캐릭터를 안 보이게 (손가락이 렌즈를 가리지 않게) — 단, 발을 비출 때·폰이 떨어져 있을 땐 보이게 */
  private syncLayers() {
    if (this.camMode === 'front' || this.rearAim === 'feet' || this.phone) this.camera.layers.enable(1);
    else this.camera.layers.disable(1);
  }

  openUmbrella() {
    if (this.umbrella.isOpen || this.umbrellaOpenAt >= 0 || this.down) return;
    this.pause(2.2);
    this.behavior.setHold(this.otherHand, 'umbrella');
    this.umbrellaHoldUntil = 0;
    this.umbrellaOpenAt = this.t + 0.45; // 손이 우산대를 잡은 뒤에 펼침 (장면 시계 기준)
  }
  closeUmbrella() {
    if (!this.umbrella.isOpen) return;
    this.umbrella.setOpen(false);
    this.umbrellaHoldUntil = this.t + 1.6; // 다 접고 나서 손 내림
  }

  /** 몸이 실제로 보는 방향 (VRM 회전에서) */
  private bodyFwd() {
    const yaw = this.vrm.scene.rotation.y - this.baseYaw - Math.PI / 2;
    return new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  }

  /** 지금 나 (시야 계산용): 위치·몸 방향·머리 방향·속도 */
  private selfState(): Self { return this.lastSelf; }
  private updateSelf(vx: number, vz: number) {
    const head = this.vrm.humanoid.getNormalizedBoneNode('head');
    let look = this.heading;
    if (head) {
      const f = new THREE.Vector3(0, 0, this.faceSign).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()));
      if (Math.hypot(f.x, f.z) > 0.2) look = headingOf(f.x, f.z);
    }
    const yaw = this.vrm.scene.rotation.y - this.baseYaw - Math.PI / 2;
    this.lastSelf = { x: this.position.x, z: this.position.z, heading: yaw, look, vx, vz };
  }

  /** 폰을 든 손 IK 목표: 손목은 렌즈보다 11cm 아래, 화면 반대쪽으로 2cm. 팔꿈치는 아래·바깥쪽 */
  private updateArmTarget() {
    const hand = this.phoneHand;
    if (this.phone) {
      // 폰 줍는 중: 손을 폰으로
      if (this.pickupAt >= 0) {
        const shoulder = this.vrm.humanoid.getRawBoneNode(`${hand}UpperArm` as any)?.getWorldPosition(new THREE.Vector3());
        if (shoulder) this.behavior.setArmTarget(hand, this.phone.pos.clone().add(new THREE.Vector3(0, 0.05, 0)), shoulder.clone().add(new THREE.Vector3(0, 0.2, 0)));
      }
      return;
    }
    if (!this.aimInit) { this.behavior.setArmTarget(hand, null); return; }
    const cam = this.camera;
    const view = cam.getWorldDirection(new THREE.Vector3());
    const fwd = this.bodyFwd();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    // 폰의 '아래' 방향 = 세상 아래를 화면 평면에 투영 (폰을 아래로 겨누면 몸 쪽) → 손목이 렌즈 앞(화면 안)에 오지 않음
    const phoneDown = new THREE.Vector3(0, -1, 0).addScaledVector(view, view.y);
    if (phoneDown.lengthSq() < 0.09) phoneDown.copy(fwd).negate().addScaledVector(view, -view.dot(fwd.clone().negate()));
    phoneDown.normalize();
    const wrist = cam.position.clone().addScaledVector(phoneDown, 0.115).addScaledVector(view, this.camMode === 'front' ? -0.025 : -0.03);
    const shoulder = this.vrm.humanoid.getRawBoneNode(`${hand}UpperArm` as any)?.getWorldPosition(new THREE.Vector3()) ?? wrist;
    const pole = shoulder.clone().add(new THREE.Vector3(0, -0.3, 0)).addScaledVector(right, 0.25 * this.handSign).addScaledVector(fwd, -0.05);
    this.behavior.setArmTarget(hand, wrist, pole);
  }

  private style(): WalkStyle {
    if (this.t < this.hurtUntil) return 'tired';
    const hot = this.world.temperature >= 33;
    return hot ? 'tired' : this.mood === 'happy' ? 'happy' : this.mood === 'sad' ? 'normal' : 'feminine';
  }

  /** 앞길의 장애물(나무·가로등·벤치)을 살짝 돌아가도록 방향 보정 (라디안) */
  private steer(dir: THREE.Vector3, goal: Point | null) {
    const p = this.position;
    let s = 0;
    for (const o of this.world.obstaclesNear(p, 2.6)) {
      if (goal && Math.hypot(o.x - goal.x, o.z - goal.z) < o.r + 0.5) continue; // 목적지 바로 옆이면 피하지 않음
      const dx = o.x - p.x, dz = o.z - p.z;
      const ahead = dx * dir.x + dz * dir.z;
      if (ahead < 0.1 || ahead > 2.4) continue;
      const lat = dx * dir.z - dz * dir.x; // + = 장애물이 오른쪽
      const clear = o.r + 0.3;
      if (Math.abs(lat) < clear) s += (lat >= 0 ? 1 : -1) * (clear - Math.abs(lat)) / clear * 0.7 * (1 - ahead / 2.6);
    }
    s = THREE.MathUtils.clamp(s, -0.8, 0.8);
    // 건물 벽 가까이에서 벽 쪽으로 비켜 가면 벽에 막힘 → 그럴 땐 길 쪽으로 돌아감
    if (s !== 0) {
      const lim = this.world.clampWalkable({ x: 0, z: 1e3 }).z; // 걸을 수 있는 가장 바깥 줄
      const h = headingOf(dir.x, dir.z) + s;
      const nz = -Math.sin(h);
      if (Math.abs(p.z) > lim - 1.0 && Math.sign(nz) === Math.sign(p.z) && Math.abs(nz) > 0.15) s = -s;
    }
    return s;
  }

  /** 행동 엔진 갱신 전: 이동·자세·들고 있는 것 결정 */
  preUpdate(dt: number) {
    this.t += dt;
    const b = this.behavior;
    this.stepFlip();
    if (this.timers.length) {
      const due = this.timers.filter((x) => x.at <= this.t);
      this.timers = this.timers.filter((x) => x.at > this.t);
      for (const x of due) x.fn();
    }
    this.flushPercept();
    this.stepDown();
    // 후면으로 한참 보여줬으면 다시 셀카로, 독특한 셀카 각도도 한참 지나면 원래대로 (사람도 그렇게 함)
    if (this.camMode === 'rear' && this.t > this.rearUntil && !this.flipping && !this.phone) this.flip('front', true);
    if (this.shotName !== 'normal' && this.t - this.shotSince > 14) this.setShot('normal', false);

    // ── 어디로 움직일지
    const p = this.position;
    const style = this.style();
    let gait: WalkStyle | GaitClip | null = null;
    let side = 0;
    const standing = b.posture === 'stand' && b.postureWeight('stand') > 0.9 && !this.down && this.spinT < 0;
    const fwdNow = this.bodyFwd();
    const nav = this.nav;
    if (nav && !this.down) {
      if (b.posture !== 'stand') b.setPosture('stand');
      if (standing) {
        const tgt = nav.pts[0];
        const dx = tgt.x - p.x, dz = tgt.z - p.z, dist = Math.hypot(dx, dz);
        const last = nav.pts.length === 1;
        const speedNow = Math.abs(b.walkSpeed) + Math.abs(b.sideSpeed);
        const arriveR = last ? Math.max(0.14, speedNow * (nav.gait === 'run' ? 0.45 : 0.3)) : 0.55;
        let arrived = dist < arriveR;
        if (nav.gait === 'side') {
          const left = new THREE.Vector3(fwdNow.z, 0, -fwdNow.x);
          const sc = dx * left.x + dz * left.z;
          if (Math.abs(sc) < 0.1 || dist < 0.12) arrived = true;
          else {
            side = Math.sign(sc);
            // 모션캡처 옆걸음이 있으면 그걸로 (방향이 반대면 좌우 반전)
            const sc2 = this.sideGaitFile();
            if (sc2) { gait = `lib:${sc2.file}${sc2.velSign === side ? '' : '|m'}` as GaitClip; side = 0; }
          }
        } else if (!arrived) {
          const back = nav.gait === 'back';
          const mv = new THREE.Vector3(dx, 0, dz).normalize();
          const want = headingOf(back ? -dx : dx, back ? -dz : dz) + (back ? 0 : this.steer(mv, last ? tgt : null));
          const diff = wrapAngle(want - this.heading);
          this.headingGoal = this.heading + diff;
          this.turnTime = b.walking ? 0.45 : 0.3;
          // 가만히 있다가 크게 돌아야 하면 먼저 제자리에서 돌고 출발
          if ((b.walking && Math.abs(diff) < 1.2) || Math.abs(diff) < 0.6) { // 크게 돌아야 하면(70° 넘게) 걷던 중이어도 서서 돌고 출발 (돌면서 걷다 벽·장애물에 부딪히지 않게)
            gait = nav.gait === 'run' && (dist > 2.2 || !last) ? this.gaitFor('run') : back ? this.gaitFor('back') : this.gaitFor('walk');
          }
        }
        if (arrived) {
          nav.pts.shift();
          if (!nav.pts.length) this.arrive(nav);
        }
      }
    } else if (this.walkWanted && this.t >= this.pauseUntil && standing) {
      // 산책: 지금 있는 줄을 따라 길 방향으로 (차도에 있으면 차도를 따라)
      const sa = (this.world as WorldMap).strollAxis?.(p, this.heading);
      let axis = sa ? sa.axis : this.strollDir > 0 ? 0 : Math.PI;
      // 활동 범위 가장자리(8 m 안)에서 밖을 향해 걷고 있으면 길을 따라 되돌아섬
      const bd = this.bounds;
      const dh = bd ? Math.hypot(p.x - bd.x, p.z - bd.z) : 0;
      if (bd && dh > bd.r - 8 && dh < bd.r + 40 && Math.cos(axis) * (p.x - bd.x) - Math.sin(axis) * (p.z - bd.z) > 0) axis += Math.PI;
      const dir = new THREE.Vector3(Math.cos(axis), 0, -Math.sin(axis));
      const want = axis + this.steer(dir, null) + (sa ? sa.correction : this.keepOff());
      const diff = wrapAngle(want - this.heading);
      this.headingGoal = this.heading + diff;
      this.turnTime = 0.6;
      // 건물 벽 바로 앞에서 벽 쪽을 보고 있으면 걷지 말고 먼저 길 방향으로 돌아섬 (벽에 대고 걷지 않게)
      const lim = this.world.clampWalkable({ x: 0, z: 1e3 }).z;
      const intoWall = !sa && Math.abs(p.z) > lim - 0.5 && Math.sign(fwdNow.z) === Math.sign(p.z) && Math.abs(fwdNow.z) > 0.35;
      if (!intoWall && ((b.walking && Math.abs(diff) < 1.2) || Math.abs(diff) < 0.6)) gait = this.gaitFor('walk');
      // 가끔 저절로 멈춰서 구경 (가게 앞 등)
      this.nextStroll -= dt;
      if (this.nextStroll <= 0) {
        // 걷다가 멈춰서 구경: 그냥 서 있지 않고 가게 쪽(가까운 건물 쪽)으로 몸을 돌려 들여다봄 → 다시 걸을 땐 길 방향으로 돌아섬
        const dur = 5 + Math.random() * 7;
        this.pause(dur);
        const toShops = headingOf(0, Math.sign(p.z) || 1);
        this.headingGoal = this.heading + wrapAngle(toShops - this.heading) * (0.55 + Math.random() * 0.25);
        this.turnTime = 0.9;
        this.later(0.6 + Math.random() * 0.8, () => b.gesture(Math.random() < 0.5 ? 'leanIn' : 'tilt'));
        this.nextStroll = 45 + Math.random() * 50;
      }
    }
    const rate = gait === style ? (style === 'happy' ? 0.8 : style === 'normal' ? 0.85 : style === 'tired' && this.t < this.hurtUntil ? 0.85 : 1) : 1;
    b.setLocomotion(gait, rate);
    b.setSidestep(side);

    // 동작의 루트 이동: 동작이 몸을 옮기고 돌리는 만큼 캐릭터 위치·방향을 그대로 (발이 미끄러지지 않게)
    const ar = b.actionRoot;
    if (this.actStart && ar) {
      const h0 = this.actStart.heading;
      const f0 = new THREE.Vector3(Math.cos(h0), 0, -Math.sin(h0)), l0 = new THREE.Vector3(f0.z, 0, -f0.x);
      p.x = this.actStart.pos.x + l0.x * ar.x + f0.x * ar.z;
      p.z = this.actStart.pos.z + l0.z * ar.x + f0.z * ar.z;
      this.heading = this.headingGoal = h0 + ar.yaw;
      this.headingVel.v = 0;
    }
    // 폰을 세우고 물러나던 이동이 취소됨 (멈춤·다른 데로 감·차를 피함) → 세우기는 거기서 끝
    if (this.propNav && this.nav !== this.propNav) { this.propNav = null; this.propping = false; this.proppedIdle = this.t; this.runQueued(0.3); }
    // 떨어뜨린 폰: 주우러 가던 길이 끊겼으면(차를 피함·다른 명령) 잠시 뒤 다시 주우러 감
    if (this.nav?.pickup) this.pickRetry = this.t + 2.5;
    else if (this.phone?.resting && !this.phone.propped && !this.nav && !this.down && !b.actionActive && this.pickupAt < 0 && this.t > this.pickRetry) this.goPickPhone();
    // 세워 둔 폰: 한동안 아무것도 안 하면 다시 집어 듦
    if (this.phone?.propped && !b.actionClip && !this.nav && !this.propping && !this.queue.length && this.pickupAt < 0 && !this.down && this.t - this.proppedIdle > 4.5) this.goPickPhone();
    // 방향: 돌기는 turnTime에 걸쳐, 한 바퀴는 2.2초
    this.heading = smoothDamp(this.heading, this.headingGoal, this.headingVel, this.turnTime, dt);
    let spinYaw = 0;
    if (this.spinT >= 0) {
      this.spinT += dt / 2.2;
      const e = Math.min(1, this.spinT);
      spinYaw = Math.PI * 2 * (e * e * (3 - 2 * e));
      if (this.spinT >= 1) this.spinT = -1;
    }
    this.vrm.scene.rotation.y = this.baseYaw + Math.PI / 2 + this.heading + spinYaw;

    if (this.umbrellaOpenAt >= 0 && this.t >= this.umbrellaOpenAt) { this.umbrellaOpenAt = -1; this.umbrella.setOpen(true); }
    // 폰 안 든 손: 우산 > 손부채 > 빈손
    const hot = this.world.temperature >= 33;
    if (!this.down) {
      if (this.umbrella.isOpen || this.umbrellaOpenAt >= 0 || this.t < this.umbrellaHoldUntil) b.setHold(this.otherHand, 'umbrella');
      else {
        if (hot && this.t > this.nextFan && b.posture === 'stand') { this.fanUntil = this.t + 3 + Math.random() * 2; this.nextFan = this.t + 12 + Math.random() * 10; }
        b.setHold(this.otherHand, this.t < this.fanUntil ? 'fan' : null);
      }
    } else b.setHold(this.otherHand, null);

    // ── 몸 옮기기: 발걸음 속도(앞뒤·옆) + 밀려남(부딪힘·피하기)
    const fwd = this.bodyFwd(), left = new THREE.Vector3(fwd.z, 0, -fwd.x);
    const vx = fwd.x * b.walkSpeed + left.x * b.sideSpeed + this.knockV.x;
    const vz = fwd.z * b.walkSpeed + left.z * b.sideSpeed + this.knockV.z;
    p.x += vx * dt;
    p.z += vz * dt;
    if (!this.air) {
      const kl = this.knockV.length();
      const fr = (this.down ? 6.5 : 6) * dt;
      if (kl <= fr) this.knockV.set(0, 0, 0); else this.knockV.multiplyScalar((kl - fr) / kl);
    }
    // 장애물에 파고들지 않게, 건물 안으로 못 들어가게
    for (const o of this.world.obstaclesNear(p, 0.6)) {
      if (this.nav?.then === 'sit' && o.name === '벤치') continue;
      if (b.posture === 'sit') continue;
      const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), min = o.r + 0.18;
      if (d < min && d > 1e-4) { p.x = o.x + (dx / d) * min; p.z = o.z + (dz / d) * min; }
    }
    const cl = this.world.clampWalkable(p);
    p.x = cl.x; p.z = cl.z;
    // 활동 범위(bounds)는 벽이 아님: 정한 곳으로는 어디든 걸어감 (2026-12-11 '도보로만 이동') — 그냥 산책할 때만 가장자리에서 되돌아섬 (위 산책)
    // 높이: 연석을 오르내릴 땐 살짝 부드럽게, 튕겨 나가면 포물선
    const ground = this.world.groundAt(p.x, p.z);
    if (this.air) {
      this.vy -= 9.8 * dt;
      p.y += this.vy * dt;
      if (p.y <= ground) { p.y = ground; this.air = false; this.vy = 0; }
    } else p.y = smoothDamp(p.y, ground, this.rootYVel, 0.07, dt);
    this.world.ped = { x: p.x, z: p.z, vx, vz, down: b.lying > 0.5 || !!this.down };
    this.updateSelf(vx, vz);
    this.watchProgress(dt);
    // 몸 상태: 뛰면 숨이 차고(호흡·목소리에 드러남), 우산 없이 비를 맞으면 젖음
    const speed = Math.hypot(vx, vz);
    this.exertion = THREE.MathUtils.clamp(this.exertion + dt * (speed > 2 ? 1 / 15 : speed > 0.5 ? -1 / 60 : -1 / 30), 0, 1);
    b.exertion = this.exertion;
    const rain = this.world.rainAmount;
    this.wet = THREE.MathUtils.clamp(this.wet + dt * (rain > 0.15 && !this.umbrella.isOpen ? rain / 40 : -1 / 300), 0, 1);

    // 폰 줍기: 도착해서 쪼그려 앉아 손을 뻗고, 쥐면 다시 손에
    if (this.phone && this.pickupAt >= 0 && this.t >= this.pickupAt) this.attachPhone();
    this.stepPhone(dt);
    this.updateArmTarget();
  }

  /**
   * 걷는데 몸이 나아가지 않음(벤치·나무·건물에 막힘)을 알아채고 사람처럼 대처:
   *  거의 다 왔으면 거기서 멈춤 / 장애물이면 옆으로 돌아감 / 여러 번 막히거나 건물 벽이면 포기하고 "막혔다"고 느낌.
   *  (안 그러면 제자리걸음을 계속하고, 이번 대답의 다음 명령들이 그 뒤에 줄 서서 몸이 굳은 것처럼 보임)
   */
  private prog = { t: 0, x: 0, z: 0, stuck: 0, tries: 0, noGait: 0, nav: null as Nav | null };
  private watchProgress(dt: number) {
    const b = this.behavior, p = this.position, nav = this.nav, pr = this.prog;
    if (nav !== pr.nav) { pr.nav = nav; pr.tries = 0; pr.stuck = 0; pr.noGait = 0; }
    // 걸음 모션을 못 받아 한 발도 못 떼면 계속 기다리지 않고 그만둠 (안 그러면 뒤의 명령과 말이 모두 그 뒤에 묶임)
    if (nav && !b.canWalk && !b.sidestepping && !this.down) {
      pr.noGait += dt;
      if (pr.noGait > 4) {
        this.percept('blocked', `${nav.label}(으)로 가려 했는데 지금은 걸을 수가 없어서 그 자리에 있다.`, false);
        this.nav = null;
        this.arrive(nav);
        return;
      }
    } else pr.noGait = 0;
    pr.t += dt;
    if (pr.t < 0.5) return;
    const moved = Math.hypot(p.x - pr.x, p.z - pr.z) / pr.t;
    pr.x = p.x; pr.z = p.z; pr.t = 0;
    const moving = (b.walkWeight > 0.5 || b.sidestepping) && !this.down && !b.actionActive;
    const expect = Math.abs(b.walkSpeed) + Math.abs(b.sideSpeed);
    if (!moving || expect < 0.2 || moved > expect * 0.35) { pr.stuck = 0; return; }
    pr.stuck += 0.5;
    if (pr.stuck >= 1) { pr.stuck = 0; this.unstick(); }
  }
  private unstick() {
    const p = this.position, nav = this.nav, pr = this.prog;
    if (!nav) {
      // 산책 중 막힘: 반대쪽으로 돌아서 걸음
      if (this.walkWanted) { this.strollDir = -this.strollDir; this.pause(0.8); }
      return;
    }
    const end = nav.pts[nav.pts.length - 1];
    const distEnd = Math.hypot(end.x - p.x, end.z - p.z);
    const next = nav.pts[0];
    const dir = new THREE.Vector3(next.x - p.x, 0, next.z - p.z);
    const block = dir.lengthSq() > 1e-6 ? this.world.obstaclesNear(p, 1.2)
      .filter((o) => { const dx = o.x - p.x, dz = o.z - p.z; return dx * dir.x + dz * dir.z > 0; })
      .sort((a, c) => Math.hypot(a.x - p.x, a.z - p.z) - a.r - (Math.hypot(c.x - p.x, c.z - p.z) - c.r))[0] : undefined;
    // 장애물을 돌아갈 수 있으면 옆으로 비켜 가는 경유점 (목표에 더 가까운 쪽, 걸을 수 있는 곳)
    if (block && distEnd >= 1.2 && nav.gait !== 'side' && nav.gait !== 'back' && pr.tries < 3) {
      pr.tries++;
      dir.normalize();
      const perp = new THREE.Vector3(-dir.z, 0, dir.x);
      const off = block.r + 0.65;
      const cands = [1, -1].map((s) => this.world.clampWalkable({ x: block.x + perp.x * off * s + dir.x * 0.3, z: block.z + perp.z * off * s + dir.z * 0.3 }));
      cands.sort((a, c) => Math.hypot(a.x - end.x, a.z - end.z) - Math.hypot(c.x - end.x, c.z - end.z));
      nav.pts.unshift(cands[0]);
      return;
    }
    // 거의 다 왔거나(1.2m 안) 옆·뒤로 몇 걸음 가던 중이거나 여러 번 막힘 → 여기서 멈춤
    if (distEnd >= 1.2) this.percept('blocked', `${nav.label}(으)로 가려 했는데 ${block ? `${block.name}에 막혀` : '앞이 막혀'} 더 갈 수 없어서 멈춰 섰다.`, false);
    nav.pts = [end];
    this.nav = null;
    this.arrive(nav);
  }

  /** 차도 한가운데로 산책하지 않게: 인도에서 산책 중이면 인도 안쪽 줄을 유지 */
  private keepOff() {
    const z = this.position.z;
    const zone = this.world.zoneAt(this.position.x, z);
    if (zone.kind !== 'walk') return 0;
    const side = Math.sign(z) || 1;
    const lineZ = side * WALK_Z;
    const err = z - lineZ; // 길 방향으로 걸을 때 z 오차를 조금씩 줄임
    return THREE.MathUtils.clamp(err * 0.25, -0.25, 0.25) * (this.strollDir > 0 ? 1 : -1);
  }

  private arrive(nav: Nav) {
    this.nav = null;
    if (nav === this.propNav) this.propNav = null;
    this.walkWanted = false;
    if (nav.face != null) { this.headingGoal = this.heading + wrapAngle(nav.face - this.heading); this.turnTime = 0.4; }
    if (nav.onArrive) { const fn = nav.onArrive; this.later(0.5, () => { if (!this.down) fn(); else this.propping = false; }); }
    if (nav.pickup) {
      this.later(0.4, () => {
        if (!this.phone) return;
        this.behavior.setPosture('squat');
        this.behavior.setHold(this.phoneHand, 'phoneFront');
        this.pickupAt = this.t + 1.0;
      });
      return;
    }
    if (nav.then) {
      const then = nav.then, seatY = nav.seatY;
      this.later(0.6, () => { if (!this.nav && !this.down) this.behavior.setPosture(then, { seatY }); });
    }
    // 같은 대답에서 이어서 하라고 한 것 (폰 세우러 뒤로 걷는 중이면 세우기가 끝난 뒤에)
    if (!nav.onArrive) this.runQueued(nav.then ? 1.4 : 0.35);
  }
  /** 이번 대답이 시작한 일이 아직 진행 중인가 */
  /** 이번 대답이 시작한 일(이동·동작 등)이 아직 진행 중인가 — 화면 쪽에서 말을 맞출 때 */
  get replyInProgress() { return this.replyBusy(); }
  /** 뛰어가는 중 (목소리를 숨차게) */
  get running() { return this.nav?.gait === 'run' || this.exertion > 0.45; }
  private replyBusy() {
    if (this.busyReply !== this.replyId) return false;
    return !!this.nav || this.propping || this.actLoading || this.behavior.actionActive || this.pickupAt >= 0;
  }
  /** 줄 세워 둔 다음 명령 실행 (끝난 일 뒤에 잠깐 쉬고) */
  private runQueued(delay: number) {
    if (!this.queue.length) return;
    const rid = this.replyId;
    this.later(delay, () => {
      if (rid !== this.replyId || this.down || !this.queue.length) return;
      if (this.replyBusy()) { this.runQueued(0.3); return; } // 아직 하는 중이면 조금 뒤 다시
      const next = this.queue.shift()!;
      this.queueOut++;
      this.busyReply = -1;
      this.command(next, true, true);
      // 산책 시작·일어서기·손 바꾸기처럼 바로 끝나는 명령이었으면 이어서 다음 것
      if (!this.replyBusy()) this.runQueued(0.35);
    });
  }

  private attachPhone() {
    const ph = this.phone!;
    this.phone = null;
    this.pickupAt = -1;
    // 화면은 바닥에 있던 폰 위치·방향에서 부드럽게 원래 셀카 위치로
    this.camPos.copy(ph.pos);
    for (const v of this.camPosVel) v.v = 0;
    this.camSpringV.set(0, 0, 0);
    const head = this.vrm.humanoid.getRawBoneNode('head')?.getWorldPosition(new THREE.Vector3()) ?? ph.pos;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(ph.q);
    this.aim.copy(ph.pos.clone().addScaledVector(dir, 1).sub(this.camMode === 'front' ? head : new THREE.Vector3()));
    this.aimInit = true;
    this.lensCover.visible = false;
    this.setShot('normal', false);
    this.later(0.7, () => { if (!this.down) this.behavior.setPosture('stand'); });
    this.later(1.4, () => this.runAfterUp());
    if (!ph.propped) this.percept('phone', '떨어뜨렸던 폰을 주워 다시 손에 들었다. 화면에 다시 상대가 보인다.', false);
  }

  /** 위험 감지: 차가 나를 향해 오고 있고(부딪히기까지 3초 안쪽) 내가 그걸 보거나 들으면 → 반사적으로 피하거나 얼어붙음 */
  private watchDanger() {
    if (this.down) { this.dangerCar = -1; return; }
    const self = this.lastSelf;
    const ts = threats(this.world, self);
    const top = ts.find((t) => t.inPath || t.ttc < 3);
    if (this.dangerCar >= 0) {
      // 위험했던 차가 지나갔거나 멈췄으면 결과를 묘사
      const t = ts.find((x) => x.car.id === this.dangerCar);
      // 차가 내 옆을 지나는 순간의 간격 (몸 두께 빼고)
      if (t && Math.abs(t.car.x - self.x) < t.car.halfL + 0.5) {
        const lateral = Math.max(0.05, Math.abs(t.car.z - self.z) - t.car.halfW - 0.2);
        this.dangerMin = Math.min(this.dangerMin, lateral);
      }
      const passed = !t || (!t.closing && !t.car.stopped);
      if (passed || (t && t.car.stopped)) {
        if (passed && this.t - this.dangerSince < 12 && this.dangerMin < 1.2) {
          this.percept(`pass${this.dangerCar}`, `${t?.car.name ?? '차'}가 네 몸에서 겨우 ${meters(this.dangerMin)} 옆을 쌩 하고 스쳐 지나갔다. 바람이 확 느껴졌다.`, true);
        }
        this.dangerCar = -1;
        this.dangerMin = Infinity;
      }
      return;
    }
    if (!top || top.ttc > 3.0 || top.car.stopped) return;
    const sees = canSee(self, top.car.x, top.car.z);
    const hears = canHear(self, top.car) || this.t - this.recentHonk < 1.5;
    if (!sees && !hears) return;
    this.dangerCar = top.car.id;
    this.dangerMin = Infinity;
    this.dangerSince = this.t;
    const kmh = Math.round(Math.hypot(top.car.vx, top.car.vz) * 3.6);
    this.percept('danger', sees
      ? `${top.car.name}가 ${top.word}에서 시속 ${kmh}km로 너를 향해 달려온다! ${meters(top.dist)} 거리, ${top.ttc.toFixed(1)}초면 닿는다.${top.car.braking ? ' 차가 브레이크를 밟는 중이다.' : ''}`
      : `${top.word}에서 차 소리가 빠르게 커지며 바로 등 뒤까지 다가왔다! (${meters(top.dist)}쯤, 보이지는 않는다)`, true);
    // 반사: 0.2~0.5초 뒤 (사람마다 다르게) 펄쩍 물러나 피하거나, 얼어붙음
    const react = rand(0.2, 0.5);
    const freeze = Math.random() < 0.22;
    const carId = top.car.id;
    this.later(react, () => {
      if (this.down) return;
      const car = this.world.movers().find((m) => m.id === carId);
      this.behavior.gesture('flinch', { side: 1 });
      this.lastFlinch = this.t;
      this.nav = null; this.walkWanted = false;
      if (freeze || !car) return;
      // 차선에서 가장 빨리 빠져나갈 수 있는 쪽으로 (차가 오는 방향과 수직)
      const band = car.halfW + 0.4;
      const up = car.z + band - this.position.z, dn = this.position.z - (car.z - band);
      const dir = up < dn ? 1 : -1;
      this.knockV.z += dir * rand(3.0, 4.2);
    });
  }

  /** VRM 갱신 후: 우산·카메라 위치, 세상 갱신 */
  postUpdate(dt: number) {
    const h = this.vrm.humanoid;
    const W = (n: string) => h.getRawBoneNode(n as any)?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();
    const head = W('head');
    const fwd = this.bodyFwd(); // 몸이 보는 방향 (한 바퀴 돌 땐 폰도 같이 돎)
    const left = new THREE.Vector3(fwd.z, 0, -fwd.x); // 캐릭터 왼쪽
    // 처음 한 번: 머리 앞 방향 부호 (모델마다 다름)
    if (this.t < 0.2) {
      const hq = h.getNormalizedBoneNode('head')?.getWorldQuaternion(new THREE.Quaternion());
      if (hq) this.faceSign = new THREE.Vector3(0, 0, 1).applyQuaternion(hq).dot(fwd) >= 0 ? 1 : -1;
    }

    // 우산: 폰 안 든 손에서 머리 위로
    this.umbrella.update(dt);
    if (this.umbrella.group.visible) {
      const hand = W(`${this.otherHand}MiddleProximal`);
      const canopy = head.clone().add(new THREE.Vector3(0, 0.66, 0)).addScaledVector(fwd, -0.14);
      const dir = canopy.clone().sub(hand).normalize();
      this.umbrella.group.position.copy(hand);
      this.umbrella.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      this.world.umbrellaShelter = { center: hand.clone().addScaledVector(dir, this.umbrella.length), radius: 0.56 * this.umbrella.open, open: this.umbrella.open > 0.6 };
    } else this.world.umbrellaShelter = null;

    const cam = this.camera;
    if (this.phone) {
      // 떨어진 폰: 화면 = 그 폰의 카메라 그대로
      const ph = this.phone;
      cam.position.copy(ph.pos);
      cam.quaternion.copy(ph.q);
      cam.updateMatrixWorld();
      const facingDown = cam.getWorldDirection(new THREE.Vector3()).y < -0.85 && ph.resting;
      this.lensCover.visible = facingDown;
      this.syncLayers();
    } else {
      this.lensCover.visible = false;
      this.aimPhone(dt, head, fwd, left);
    }
    // 폰 든 손: 방금 정한 카메라(렌즈) 위치로 팔을 뻗고, 바뀐 팔을 실제 모델 뼈·비틀림 보정에 반영
    this.updateArmTarget();
    this.behavior.solveArms();
    this.vrm.humanoid.update();
    this.vrm.nodeConstraintManager?.update();

    this.world.update(dt, this.vrm.scene.position, cam);
    this.watchDanger();
  }

  /** 손에 든 폰 카메라: 원하는 촬영 위치(눈 기준 오프셋)에 렌즈를 두고, 팔은 IK로 그 폰을 잡으러 간다 */
  private aimPhone(dt: number, head: THREE.Vector3, bodyF: THREE.Vector3, bodyL: THREE.Vector3) {
    const cam = this.camera;
    const tt = this.t;
    // 걸음 흔들림은 걷기 섞임만큼 (켜고 끄면 걷기 시작·멈출 때 화면이 툭 기울어짐)
    const walkAmt = this.behavior.walkWeight;
    const step = this.behavior.stepPhase * Math.PI * 4; // 한 주기에 두 걸음
    for (const k of ['fwd', 'up', 'side'] as const) this.shot[k] = smoothDamp(this.shot[k], this.shotGoal[k], this.shotVel[k], 0.32, dt);
    // 누워 있으면 몸 방향 대신 얼굴 방향 기준 (폰이 얼굴 위에)
    let fwd = bodyF, up = new THREE.Vector3(0, 1, 0);
    const lieW = this.behavior.lying;
    if (lieW > 0.05) {
      const hq = this.vrm.humanoid.getNormalizedBoneNode('head')?.getWorldQuaternion(new THREE.Quaternion());
      if (hq) {
        const ff = new THREE.Vector3(0, 0, this.faceSign).applyQuaternion(hq);
        const fu = new THREE.Vector3(0, 1, 0).applyQuaternion(hq);
        fwd = bodyF.clone().lerp(ff, lieW).normalize();
        up = up.clone().lerp(fu, lieW).normalize();
      }
    }
    const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
    void bodyL;
    const eye = head.clone().addScaledVector(up, 0.055);
    let desired: THREE.Vector3;
    let target: THREE.Vector3;
    let base: THREE.Vector3;
    const hs = this.handSign;
    if (this.camMode === 'front') {
      desired = eye.clone().addScaledVector(fwd, this.shot.fwd).addScaledVector(up, this.shot.up).addScaledVector(right, this.shot.side);
      target = eye.clone().addScaledVector(fwd, 0.04).addScaledVector(up, -0.08);
      base = head;
    } else {
      const feet = this.rearAim === 'feet';
      const leftV = right.clone().negate();
      desired = eye.clone().addScaledVector(fwd, feet ? 0.3 : 0.32).addScaledVector(up, feet ? -0.3 : -0.22).addScaledVector(right, 0.08 * hs);
      const pan = Math.sin(tt * 0.35) * 0.35;
      // 차도 쪽이 왼쪽인지 오른쪽인지 (지금 위치에서)
      const roadSide = Math.sign(-this.position.z * leftV.z + 1e-6) || 1;
      const across = fwd.clone().multiplyScalar(Math.cos(1.25 + pan)).addScaledVector(leftV, roadSide * Math.sin(1.25 + pan)).normalize();
      const ahead = fwd.clone().multiplyScalar(Math.cos(0.25 + pan * 0.5)).addScaledVector(leftV, roadSide * Math.sin(0.25 + pan * 0.5)).normalize();
      const pos = desired;
      switch (this.rearAim) {
        case 'sky': target = pos.clone().addScaledVector(across.clone().lerp(fwd, 0.4).normalize(), 6).add(new THREE.Vector3(0, 9, 0)); break;
        case 'ground': target = pos.clone().addScaledVector(fwd, 1.6).addScaledVector(leftV, 0.4 + pan * 0.3).add(new THREE.Vector3(0, -1.5, 0)); break;
        case 'feet': target = this.vrm.scene.position.clone().addScaledVector(fwd, 0.12).add(new THREE.Vector3(0, 0.05, 0)); break;
        case 'shop': {
          const shop = this.world.landmarksNear(this.position, 30).filter((m) => m.kind === 'shop' && Math.sign(m.z) === Math.sign(this.position.z || 1))
            .sort((a, b) => Math.abs(a.x - this.position.x) - Math.abs(b.x - this.position.x))[0];
          target = shop ? new THREE.Vector3(shop.x, 2.2, shop.z) : pos.clone().addScaledVector(across, -6);
          break;
        }
        case 'ahead': target = pos.clone().addScaledVector(ahead, 12).add(new THREE.Vector3(0, -1.0, 0)); break;
        default: target = pos.clone().addScaledVector(across, 10).add(new THREE.Vector3(0, -1.2, 0));
      }
      base = new THREE.Vector3();
      this.syncLayers();
    }
    // 몸을 크게 쓰는 동안(점프·춤·인사…): 폰은 팔이 붙은 가슴을 따라감 → 얼굴이 화면 안에서 움직이고, 몸을 숙이면 폰도 같이 내려감
    const k = this.behavior.actionBodyWeight;
    const chestNode = this.vrm.humanoid.getRawBoneNode('upperChest' as any) ?? this.vrm.humanoid.getRawBoneNode('chest' as any);
    if (chestNode) {
      const chest = chestNode.getWorldPosition(new THREE.Vector3());
      if (k < 0.05 || !this.lensFromChest) {
        const r = desired.clone().sub(chest);
        const now: [number, number, number] = [r.dot(fwd), r.dot(up), r.dot(right)];
        this.lensFromChest = this.lensFromChest ? this.lensFromChest.map((v, i) => v + (now[i] - v) * Math.min(1, dt * 4)) as [number, number, number] : now;
      }
      if (k > 0.001) {
        const [lf, lu, lr] = this.lensFromChest;
        const fromChest = chest.clone().addScaledVector(fwd, lf).addScaledVector(up, lu).addScaledVector(right, lr);
        desired = desired.clone().lerp(fromChest, 0.85 * k);
      }
    }
    // 렌즈 위치: 손에 든 폰처럼 스프링으로 따라감 — 평소엔 거의 바로(살짝 늦게), 몸을 크게 쓰면 늦게 따라오고 착지에 출렁
    if (!this.aimInit) { this.camPos.copy(desired); this.camSpringV.set(0, 0, 0); }
    const lag = this.camMode === 'front' ? 0.06 : 0.12;
    const om = (2 / lag) * (1 - 0.55 * k), ze = 1 - 0.45 * k;
    let left = Math.min(dt, 0.1);
    while (left > 1e-5) {
      const h = Math.min(left, 1 / 120);
      const acc = desired.clone().sub(this.camPos).multiplyScalar(om * om).addScaledVector(this.camSpringV, -2 * ze * om);
      this.camSpringV.addScaledVector(acc, h);
      this.camPos.addScaledVector(this.camSpringV, h);
      left -= h;
    }
    // 셀카: 렌즈는 늘 얼굴 앞 한 뼘 이상 (몸을 숙이거나 웅크려도 폰이 머리 속으로 들어가지 않게 — 사람은 팔을 뻗어 거리를 유지함)
    if (this.camMode === 'front') {
      const hq = this.vrm.humanoid.getNormalizedBoneNode('head')?.getWorldQuaternion(new THREE.Quaternion());
      const faceF = hq ? new THREE.Vector3(0, 0, this.faceSign).applyQuaternion(hq).lerp(fwd, 0.4).normalize() : fwd;
      const rel = this.camPos.clone().sub(eye);
      const minAhead = 0.22, minDist = 0.25;
      const ahead = rel.dot(faceF);
      if (ahead < minAhead) {
        this.camPos.addScaledVector(faceF, minAhead - ahead);
        const vIn = this.camSpringV.dot(faceF);
        if (vIn < 0) this.camSpringV.addScaledVector(faceF, -vIn);
      }
      const d2 = this.camPos.clone().sub(eye);
      if (d2.length() < minDist) this.camPos.copy(eye).addScaledVector(d2.normalize(), minDist);
    }
    const n = (f: number, o: number) => Math.sin(tt * f + o) * 0.6 + Math.sin(tt * f * 2.3 + o * 1.7) * 0.4;
    cam.position.copy(this.camPos).add(new THREE.Vector3(n(1.1, 2) * 0.003, n(0.9, 5) * 0.003, n(1.3, 8) * 0.003));
    // 겨누기: 셀카는 머리 기준으로(걸음마다 머리가 출렁여도 얼굴 고정), 후면은 세상 기준으로 천천히
    const want = target.clone().sub(base);
    if (!this.aimInit) { this.aim.copy(want); this.aimInit = true; }
    const st = this.camMode === 'front' ? 0.12 + 0.14 * k : 0.35; // 몸을 크게 쓰면 얼굴을 늦게 다시 맞춤
    this.aim.set(
      smoothDamp(this.aim.x, want.x, this.aimVel[0], st, dt),
      smoothDamp(this.aim.y, want.y, this.aimVel[1], st, dt),
      smoothDamp(this.aim.z, want.z, this.aimVel[2], st, dt),
    );
    cam.up.copy(up);
    cam.lookAt(this.aim.clone().add(base));
    // 손목 흔들림: 걸음마다 부드럽게 출렁 + 느린 손 떨림, 셀카는 살짝 기울어짐 (모서리 없는 사인파만 → 덜컥거림 없음)
    const D = Math.PI / 180;
    const rear = this.camMode === 'rear' ? 1.6 : 1; // 남에게 보여줄 땐 손이 더 흔들림
    // 뛸수록 더 흔들림 (속도에 따라 연속으로 — 1.6m/s에서 두 배로 툭 바뀌지 않게)
    const sp = Math.abs(this.behavior.walkSpeed), ru = THREE.MathUtils.clamp((sp - 1.2) / 0.8, 0, 1);
    const run = 1 + 1.2 * ru * ru * (3 - 2 * ru);
    // 셀카 기울기는 폰 든 손 쪽으로 — 손을 바꾸면 반대로 천천히 넘어감
    this.rollSign = smoothDamp(this.rollSign, this.camMode === 'front' ? hs : 0, this.rollVel, 0.35, dt);
    cam.rotateZ(-2.5 * this.rollSign * D + n(0.7, 1) * 0.8 * rear * D + walkAmt * Math.sin(step / 2) * 0.5 * run * D);
    cam.rotateX(n(0.9, 4) * 0.45 * rear * D + walkAmt * Math.sin(step) * 0.35 * run * D);
    cam.rotateY(n(0.6, 9) * 0.45 * rear * D);
    // 폰이 위아래·옆으로 휙 움직이는 만큼 손목이 꺾임 (점프·착지 때 화면이 기울며 흔들림)
    if (k > 0.001) {
      const sv = this.camSpringV;
      cam.rotateX(THREE.MathUtils.clamp(-sv.y * 0.09, -0.25, 0.25) * k);
      cam.rotateZ(THREE.MathUtils.clamp(sv.dot(right) * 0.07, -0.2, 0.2) * k);
    }
    cam.updateMatrixWorld();
  }

  /** [[go 장소]]로 갈 수 있는 곳들 (지금 맵에 실제로 있는 것만) */
  private placesText() {
    const self = this.lastSelf;
    const marks = this.world.landmarksNear(self, 90);
    const near = (kind: string) => marks.filter((m) => m.kind === kind).sort((a, b) => Math.hypot(a.x - self.x, a.z - self.z) - Math.hypot(b.x - self.x, b.z - self.z))[0];
    const out: string[] = [];
    const side = Math.sign(self.z) || 1;
    for (const [kind, name] of [['bench', '벤치'], ['crosswalk', '횡단보도']] as const) {
      const m = near(kind);
      const r = m && rel(self, m.x, m.z);
      out.push(r ? `${name} ${r.word} ${meters(r.dist)}` : `${name} 없음(근처에 안 보임)`);
    }
    const shops = marks.filter((m) => m.kind === 'shop').sort((a, b) => Math.hypot(a.x - self.x, a.z - self.z) - Math.hypot(b.x - self.x, b.z - self.z));
    const seen = new Set<string>();
    for (const m of shops) {
      if (seen.has(m.name) || seen.size >= 7) continue;
      seen.add(m.name);
      const r = rel(self, m.x, m.z);
      out.push(`${m.name}${Math.sign(m.z) !== side ? '(길 건너)' : ''} ${r.word} ${meters(r.dist)}`);
    }
    out.push('차도·중앙선·건너편 인도·연석은 바로 옆');
    return out.join(', ');
  }

  /** 캐릭터 LLM용 지금 상황: 세상 + 내 몸 + 보이고 들리는 것 + 폰 화면 + 할 수 있는 행동 */
  describe() {
    const b = this.behavior;
    const p = this.position;
    const self = this.lastSelf;
    const zone = this.world.zoneAt(p.x, p.z);
    const fwd = this.bodyFwd();
    // 몸이 향한 쪽을 말로
    const toRoad = -(Math.sign(p.z) || 1);
    const fr = fwd.z * toRoad;
    const xw = this.world as ExtraWorld;
    const facing = xw.facingText ? xw.facingText(p, fwd) : zone.kind === 'road'
      ? (Math.abs(fwd.x) > 0.7 ? (fwd.x * (zone.traffic ?? 1) > 0 ? '차들이 가는 쪽' : '차들이 마주 오는 쪽') : '길을 가로지르는 쪽')
      : fr > 0.6 ? '차도 쪽' : fr < -0.6 ? '가게(건물) 쪽' : '길 방향';
    // 가장 가까운 차선의 차들이 오는 방향 (몸 기준)
    const near = Math.sign(p.z) || 1;
    const comeFrom = rel(self, p.x - near * 30, near * 4.8).word; // +z 쪽 차선은 −x에서 옴
    const posture = this.down ? POSTURE_TEXT[b.posture] + (this.down.phase !== 'lie' ? ' (일어나는 중)' : '') : b.walking || b.sidestepping || this.nav ? '' : POSTURE_TEXT[b.posture];
    const moving = this.nav
      ? `${this.nav.label}(으)로 ${this.nav.gait === 'run' ? '뛰어가는' : this.nav.gait === 'back' ? '뒤로 걸어가는' : this.nav.gait === 'side' ? '옆걸음으로 가는' : '걸어가는'} 중 (남은 거리 ${meters(Math.hypot(this.nav.pts[this.nav.pts.length - 1].x - p.x, this.nav.pts[this.nav.pts.length - 1].z - p.z))})`
      : b.walking ? (this.walkWanted ? '산책하듯 걷는 중' : '걸음을 멈추는 중') : b.posture === 'stand' ? '가만히 서 있음' : '';
    const doing = [this.actName ? `'${this.actName}' 동작을 하는 중` : '', posture, moving, this.gaitStyle && this.t < this.gaitStyle.until ? `걸음걸이: ${this.gaitStyle.name}` : ''].filter((x, i, a) => x && a.indexOf(x) === i && !(x === '서 있음' && (moving || this.actName))).join(', ');
    const hand = this.phoneHand === 'right' ? '오른손' : '왼손';
    const ph = this.phone;
    const phoneTxt = ph?.propped
      ? `폰을 ${rel(self, ph.pos.x, ph.pos.z).word} ${meters(Math.hypot(ph.pos.x - p.x, ph.pos.z - p.z))} 바닥에 세워 두었다 — 상대에게 네 전신이 보인다 (오래 아무것도 안 하면 다시 집어 든다)`
      : ph
      ? `폰을 떨어뜨렸다: ${rel(self, ph.pos.x, ph.pos.z).word} ${meters(Math.hypot(ph.pos.x - p.x, ph.pos.z - p.z))} 바닥에 있음 (${this.lensCover.visible ? '화면이 가려져 상대에겐 깜깜함' : '화면엔 하늘이 보임'}), 통화 소리는 들린다`
      : `${hand}에 폰을 들고 영상통화 중, ${this.camMode === 'front' ? '전면(셀카) 카메라' : `후면 카메라로 상대에게 주변을 보여 주는 중 (네 얼굴은 안 보임)`}`;
    const hurt = this.t < this.hurtUntil ? ' 아까 차에 부딪혀 몸이 아프다.' : '';
    const sur = surroundings(this.world, self);
    const screen = ph?.propped ? `바닥에 세워 둔 폰으로 네 전신, 뒤로 ${screenView(this.world, this.camera, false)}` : ph ? (this.lensCover.visible ? '깜깜한 화면' : '하늘') : screenView(this.world, this.camera, this.camMode === 'front' || this.rearAim === 'feet');
    // 몸이 느끼는 것: 빠르기, 숨, 젖음, 더위, 눈길
    const kmh = Math.round(Math.hypot(self.vx, self.vz) * 3.6 * 10) / 10;
    const speedTxt = kmh >= 0.5 ? `지금 빠르기 시속 약 ${kmh}km${kmh >= 7 ? ' (뛰는 빠르기)' : kmh < 2.5 ? ' (천천히)' : ''}.` : '';
    const breathTxt = this.exertion > 0.7 ? '뛰어서 숨이 턱까지 찬다 (말이 끊기고 헐떡임).' : this.exertion > 0.35 ? '조금 숨이 차다.' : '';
    const wetTxt = this.wet > 0.6 ? '비에 흠뻑 젖었다.' : this.wet > 0.2 ? '비를 맞아 머리와 옷이 젖어 간다.' : '';
    const look = wrapAngle(self.look - self.heading);
    const gazeTxt = ph ? '' : this.camMode === 'front'
      ? `눈길: 주로 폰 화면 속 상대를 본다${Math.abs(look) > 0.5 ? ` (고개는 ${look > 0 ? '왼쪽' : '오른쪽'}으로 돌아가 있음)` : ''}.`
      : '눈길: 폰 화면과 비추는 곳을 번갈아 본다.';
    const extra = [speedTxt, breathTxt, wetTxt, this.umbrella.isOpen ? '우산을 쓰고 있다.' : '가방에 접이식 우산이 있다.', this.world.temperature >= 33 ? '땀이 날 만큼 덥다.' : this.world.temperature <= 5 ? '손이 시릴 만큼 춥다.' : '', gazeTxt].filter(Boolean).join(' ');
    // 손: 지금 각 손에 든 것 (부탁을 할 수 있는지 스스로 판단하게)
    const handTxt = (hh: Hand) => {
      if (!this.phone && hh === this.phoneHand) return '폰 (영상통화 중)';
      const k = this.behavior.holdOf(hh);
      return k === 'umbrella' ? '펼친 우산' : k === 'fan' ? '손부채질 중' : `비어 있음${this.umbrella.isOpen ? '' : ' (우산을 펴면 이 손이 찬다)'}`;
    };
    const full = !handTxt('right').startsWith('비어') && !handTxt('left').startsWith('비어');
    const handsLine = `[손] 오른손: ${handTxt('right')} · 왼손: ${handTxt('left')}${full ? ' — 양손이 다 찼다' : ''}`;
    return [
      this.world.describe(p.x, p.z),
      `[너의 몸] 위치: ${zone.name}${zone.kind === 'road' ? ' — 차가 다니는 곳이다' : ''}. ${doing}. 몸은 ${facing}을 향함.${this.world.movers().length ? ` 가까운 차선의 차들은 네 ${comeFrom}에서 온다.` : ''} ${phoneTxt}.${hurt} ${extra}`,
      handsLine,
      `[보이고 들리는 것]\n${sur.text || '특별한 것 없음'}`,
      `[폰 화면에 잡히는 것 (상대가 보는 것)] ${screen}`,
      `[갈 수 있는 곳 (가까운 순)] ${xw.placesNear ? xw.placesNear(p, (x, z) => rel(self, x, z).word) : this.placesText()}`,
      `[네가 할 수 있는 행동 — 말 속 그 단어 앞에 괄호로]\n${this.world.movers().length ? STREET_ACTION_GUIDE : STREET_ACTION_GUIDE.replace(/ 가면 진짜로 차가 오니[^.]*\./, ' 지금은 오가는 차가 없지만 차도는 차도다.')}`,
    ].join('\n');
  }
}

/** [[do …]] 안의 '방법' 낱말을 떼어 읽음 → 남은 말이 동작 이름 */
const HOW_NUM: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6 };
export function parseHow(q: string) {
  let s = ` ${q} `;
  const how = { name: '', count: 1, rate: 1, amp: 1, dur: undefined as number | undefined, prop: false, hold: false, walking: false, stop: false, standUp: false, hand: undefined as 'left' | 'right' | undefined };
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => void) => { const m = s.match(re); if (m) { fn(m); s = s.replace(re, ' '); } };
  take(/(\d+|한|두|세|네|다섯|여섯)\s*(번|회|차례)/, (m) => { how.count = Math.max(1, Math.min(6, +m[1] || HOW_NUM[m[1]] || 1)); });
  take(/(폰|핸드폰|휴대폰|카메라)(을|은|는)?\s*(든\s*채로?|들고서?|쥐고|손에\s*들고)/, () => { how.hold = true; });
  take(/(폰|핸드폰|휴대폰)(을|은|는)?\s*(바닥에\s*)?(세워\s*두고|세우고|세워서|내려놓고|두고|놓고)/, () => { how.prop = true; });
  take(/전신(이|을)?\s*(보이게|나오게|다\s*보이게)?/, () => { how.prop = true; });
  take(/(걸으면서|걸어가면서|걸으며|가면서|걷다가|걸어가며)/, () => { how.walking = true; });
  take(/(멈춰\s*서서|제자리에서)/, () => { how.stop = true; });
  take(/(일어나서|일어서서)/, () => { how.standUp = true; });
  take(/(아주\s*)?(빠르게|빨리|재빨리|신나게)/, (m) => { how.rate = m[1] ? 1.4 : 1.25; });
  take(/(아주\s*)?(천천히|느리게|느릿느릿|살살)/, (m) => { how.rate = m[1] ? 0.6 : 0.75; });
  take(/(아주\s*)?(크게|힘껏|높이|세게|과장되게|격하게)/, (m) => { how.amp = m[1] ? 1.5 : 1.3; });
  take(/(아주\s*)?(작게|살짝|가볍게|조금|소심하게)/, (m) => { how.amp = m[1] ? 0.4 : 0.6; });
  take(/(잠깐|짧게|잠시)/, () => { how.dur = 3; });
  take(/(오래|계속|한참)/, () => { how.dur = 12; });
  take(/(왼손|왼쪽\s*손|왼팔)(으로)?/, () => { how.hand = 'left'; });
  take(/(오른손|오른쪽\s*손|오른팔)(으로)?/, () => { how.hand = 'right'; });
  how.name = s.replace(/\s+/g, ' ').trim();
  return how;
}

/** 대답 안 명령의 요지: 이동은 목적지, 동작은 이름 전체 — 잇달아 같은 요지면 같은 단계를 두 번 쓴 것 */
function replyKey(verb: string, arg: string) {
  if (verb === 'stop') return '';
  if (/^(do|act|동작)$/.test(verb)) return `do:${arg.replace(/\s+/g, '')}`;
  if (/^(sit|squat|kneel|sitground|lie|stand)$/.test(verb)) return verb; // 자세는 어디서든 같은 단계
  const cls = /^(go|walk|run|가기|걷기|뛰기)$/.test(verb) ? 'move' : verb;
  const w = arg.split(/\s+/).filter(Boolean)[0] ?? '';
  return `${cls}:${w.replace(/(으로|에서|에게|까지|로|에|을|를|은|는|이|가)$/, '')}`;
}
