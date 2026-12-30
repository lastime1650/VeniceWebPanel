// 절차적 행동 엔진 — "가만히 서 있는 마네킹"이 아니라 살아있는 사람처럼 보이게 하는 층들.
//  · 항상: 호흡, 체중 이동(짝다리), 머리 미세 흔들림, 단속성 안구 운동 + 머리가 시선을 늦게 따라감, 불규칙한 눈 깜빡임
//  · 쉬는 자세: 팔 내림 / 손 앞으로 모음 / 뒷짐 — 가끔 바꿈
//  · 혼자 있을 때의 행동: 딴 데 보기, 턱 괴기, 머리 긁적, 목 스트레칭, 한숨, 수줍게 웃기, 하품(밤)…
//  · 상태별: 듣기(앞으로 기울고 고개 갸웃, 말 끊김마다 끄덕임) / 생각(시선 위·옆, 턱 괴기) / 말하기(음절 강세에 맞춘 고개·손 비트)
//  · 이벤트: 감정 표정(사람처럼 조금 늦게, 서서히), 제스처
// 모든 관절 값은 마지막에 임계 감쇠 스프링으로 걸러 낸다 → 상태가 갑자기 바뀌어도 툭 끊기지 않고 사람처럼 가속·감속.
// 각도 단위는 도(deg). VRM 정규화 본(normalized bone)에 매 프레임 덮어쓴다.
import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';
import type { LipSync } from './lipSync';
import { loadClip, type MotionClip, type WalkStyle, type GaitClip } from './motion';
import { sampleLib, type LibClip } from './actionLib';
import { FaceSplit } from './faceSplit';
import type { IdleMocap } from './idleMocap';

/** 상체만 하는 동작(걸으면서 손 흔들기 등)에서 그대로 두는 뼈 */
const LOWER_BODY = ['hips', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot'];

export type CharState = 'idle' | 'listening' | 'thinking' | 'speaking';
export type Emotion = 'happy' | 'sad' | 'angry' | 'surprised' | 'relaxed' | 'neutral';
export type Gesture =
  | 'nod' | 'smallNod' | 'ack' | 'tilt' | 'shake' | 'wave' | 'shrug' | 'think' | 'beatL' | 'beatR' | 'beatBoth'
  | 'selfPoint' | 'offer' | 'openBoth' | 'chin' | 'headScratch' | 'mouthCover' | 'clap' | 'laugh' | 'shy'
  | 'leanIn' | 'sigh' | 'glance' | 'surprise' | 'yawn' | 'stretchNeck' | 'wink' | 'peace' | 'jump'
  // 반사 동작 (몸이 먼저 반응): 움찔 피하기, 부딪혀 튕겨 나감
  | 'flinch' | 'hit';
/** 몸 전체 자세 (서기 외): 벤치에 앉기, 쪼그려 앉기, 무릎 꿇기, 바닥에 앉기, 눕기(등·배·옆) */
export type Posture = 'stand' | 'sit' | 'squat' | 'kneel' | 'sitGround' | 'lieBack' | 'lieFront' | 'lieLeft' | 'lieRight';
export const ALL_GESTURES: Gesture[] = [
  'nod', 'smallNod', 'ack', 'tilt', 'shake', 'wave', 'shrug', 'think', 'beatL', 'beatR', 'beatBoth',
  'selfPoint', 'offer', 'openBoth', 'chin', 'headScratch', 'mouthCover', 'clap', 'laugh', 'shy',
  'leanIn', 'sigh', 'glance', 'surprise', 'yawn', 'stretchNeck', 'wink', 'peace', 'jump',
];

type Deg3 = [number, number, number];
type Pose = Record<string, Deg3>;
type ExprMap = Partial<Record<string, number>>;
type RestKind = 'down' | 'clasp' | 'behindBack';
/** 손에 무언가를 들고 있는 자세 (제스처보다 우선) */
export type HoldKind = 'phoneFront' | 'phoneRear' | 'umbrella' | 'fan';

const D2R = Math.PI / 180;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
const ease = (x: number) => { const c = clamp01(x); return c * c * (3 - 2 * c); };
/** 0→1→0 종 모양 (p가 [a,b] 구간일 때) */
const bump = (p: number, a: number, b: number) => (p <= a || p >= b ? 0 : Math.sin(((p - a) / (b - a)) * Math.PI));
/** 부드럽게 들어오고(inT) 유지하다 부드럽게 나가는(outT) 포락선 */
const envelope = (p: number, inT: number, outT: number) => Math.min(ease(p / inT), ease((1 - p) / outT));

/** 임계 감쇠 스프링 (Unity SmoothDamp). dt가 커도 발산하지 않는다 */
function smoothDamp(cur: number, target: number, vel: { v: number }, smoothTime: number, dt: number) {
  const omega = 2 / Math.max(1e-4, smoothTime);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel.v + omega * change) * dt;
  vel.v = (vel.v - omega * temp) * exp;
  return target + (change + temp) * exp;
}

class Noise {
  private ph: number[];
  constructor(private fr: number[]) {
    this.ph = fr.map(() => Math.random() * Math.PI * 2);
  }
  at(t: number) {
    let s = 0;
    for (let i = 0; i < this.fr.length; i++) s += Math.sin(t * Math.PI * 2 * this.fr[i] + this.ph[i]);
    return s / this.fr.length;
  }
}

function fingersRelaxed(): Pose {
  const o: Pose = {};
  for (const side of ['left', 'right'] as const) {
    const s = side === 'left' ? -1 : 1;
    for (const f of ['Index', 'Middle', 'Ring', 'Little']) {
      const spread = f === 'Index' ? 1.0 : f === 'Middle' ? 1.1 : f === 'Ring' ? 1.25 : 1.4;
      o[`${side}${f}Proximal`] = [0, 0, s * 10 * spread];
      o[`${side}${f}Intermediate`] = [0, 0, s * 16 * spread];
      o[`${side}${f}Distal`] = [0, 0, s * 9 * spread];
    }
    o[`${side}ThumbProximal`] = [0, s * -8, s * 6];
  }
  return o;
}

// ── 팔 자세 (오른팔 기준 절대 각도). 손 위치는 실제 모델 골격에서 목표 지점에 손목·손바닥이 오도록 탐색해 구했다.
interface ArmPose { ua: Deg3; la: Deg3; hand: Deg3 }
const ARM: Record<string, ArmPose> = {
  down:        { ua: [0, 0, 71],     la: [0, 14, 0],   hand: [0, 0, 4] },
  clasp:       { ua: [5, 72, 68],    la: [2, 36, 0],   hand: [0, 0, 0] },    // 배 앞에서 두 손 모음
  behindBack:  { ua: [70, 75, 37],   la: [5, 36, 0],   hand: [0, 33, 3] },   // 뒷짐
  chin:        { ua: [-31, 34, 84],  la: [8, 145, 0],  hand: [0, 0, 0] },    // 손으로 턱 괴기
  headScratch: { ua: [-87, 10, 65],  la: [1, 150, 0],  hand: [0, -35, 0] },  // 뒷머리 긁적
  mouthCover:  { ua: [-52, 34, 79],  la: [2, 134, 0],  hand: [0, -1, -1] },  // 입 가리기
  clap:        { ua: [5, 68, 57],    la: [-36, 78, 0], hand: [0, 35, -1] },  // 가슴 앞에서 두 손 모음
  selfPoint:   { ua: [10, 45, 55],   la: [0, 120, 0],  hand: [0, 0, 0] },    // 손을 자기 가슴께로
  offer:       { ua: [-45, -10, 80], la: [0, 30, 0],   hand: [-70, 0, 0] },  // 손바닥 위로 내밀기
  phoneFront:  { ua: [-52, 32, 62],  la: [-7, 85, 0],  hand: [0, 0, 0] },    // 셀카: 폰은 눈 아래 33cm 앞, 팔꿈치는 아래·바깥쪽
  phoneRear:   { ua: [-52, 38, 84],  la: [0, 55, 0],   hand: [0, 0, 0] },    // 후면 카메라로 앞을 비춤
  umbrella:    { ua: [12, -29, 75],  la: [0, 143, 0],  hand: [0, 28, 0] },   // 어깨 옆에서 우산대 잡기 (우산대가 얼굴 옆으로 올라감)
  fan:         { ua: [-41, 10, 41],  la: [-3, 132, 0], hand: [0, -11, 0] },  // 얼굴 옆 손부채
};
const HOLD_SIDE: Record<HoldKind, 'left' | 'right'> = { phoneFront: 'right', phoneRear: 'right', umbrella: 'left', fan: 'left' };

// ── 몸 전체 자세. 다리 각도: 넓적다리 x−=앞으로 들기, 정강이 x+=무릎 굽힘, 발은 바닥과 평행하게 보정 (z+=왼쪽으로 벌림)
type Leg3 = [Deg3, Deg3, Deg3];
const mirrorLeg = (l: Leg3): Leg3 => l.map((v) => [v[0], -v[1], -v[2]]) as Leg3;
const LEGS = (l: Leg3, r: Leg3 = mirrorLeg(l)): Pose => ({
  leftUpperLeg: l[0], leftLowerLeg: l[1], leftFoot: l[2], rightUpperLeg: r[0], rightLowerLeg: r[1], rightFoot: r[2],
});
/**
 * anchor: 자세를 바꿀 때 땅에 붙어 있는 곳 (발 → 엉덩이가 뒤로 빠지며 앉음 / 무릎 / 없음=넘어진 자리 그대로)
 * 높이는 따로 정하지 않고, 몸에서 가장 낮은 곳(발·무릎·엉덩이·머리…)이 땅(또는 의자)에 닿도록 매 프레임 계산한다.
 */
const POSTURES: Record<Exclude<Posture, 'stand'>, { pose: Pose; anchor: 'feet' | 'knees' | 'none' }> = {
  sit: { pose: { ...LEGS([[-86, 0, 6], [84, 0, 0], [2, 0, -6]]), spine: [4, 0, 0], chest: [2, 0, 0] }, anchor: 'feet' },
  squat: { pose: { ...LEGS([[-112, 0, 14], [148, 0, 0], [-36, 0, -14]]), spine: [24, 0, 0], chest: [10, 0, 0], neck: [-6, 0, 0], head: [-14, 0, 0] }, anchor: 'feet' },
  kneel: { pose: { ...LEGS([[-4, 0, 3], [100, 0, 0], [12, 0, -3]]), spine: [2, 0, 0] }, anchor: 'knees' },
  sitGround: { pose: { ...LEGS([[-132, 0, 14], [90, 0, 0], [42, 0, -14]]), spine: [14, 0, 0], chest: [6, 0, 0], head: [-10, 0, 0] }, anchor: 'feet' },
  lieBack: { pose: { hips: [-82, 0, 0], ...LEGS([[-32, 0, 4], [52, 0, 0], [10, 0, 0]], [[-6, 0, -6], [10, 0, 0], [20, 0, 0]]), spine: [4, 0, 0], chest: [4, 0, 0], neck: [6, 0, 0], head: [10, 18, 0] }, anchor: 'none' },
  lieFront: { pose: { hips: [84, 0, 0], ...LEGS([[6, 0, 6], [20, 0, 0], [30, 0, 0]], [[-20, 0, -4], [40, 0, 0], [30, 0, 0]]), head: [-30, 70, 0] }, anchor: 'none' },
  lieRight: { pose: { hips: [0, 0, 84], ...LEGS([[-40, 0, 0], [60, 0, 0], [0, 0, 0]], [[-55, 0, 0], [75, 0, 0], [0, 0, 0]]), head: [0, 0, -20] }, anchor: 'none' },
  lieLeft: { pose: { hips: [0, 0, -84], ...LEGS([[-55, 0, 0], [75, 0, 0], [0, 0, 0]], [[-40, 0, 0], [60, 0, 0], [0, 0, 0]]), head: [0, 0, 20] }, anchor: 'none' },
};
export const LYING = new Set<Posture>(['lieBack', 'lieFront', 'lieLeft', 'lieRight']);
/** 땅에 닿을 수 있는 몸의 점들과 그 두께 (m) — 발·발끝은 처음 서 있을 때 높이를 재서 씀 */
const CONTACTS: [string, number][] = [
  ['hips', 0.1], ['spine', 0.1], ['chest', 0.11], ['head', 0.1], ['leftUpperArm', 0.06], ['rightUpperArm', 0.06],
  ['leftLowerArm', 0.04], ['rightLowerArm', 0.04], ['leftHand', 0.03], ['rightHand', 0.03],
  ['leftLowerLeg', 0.055], ['rightLowerLeg', 0.055], ['leftFoot', -1], ['rightFoot', -1], ['leftToes', -2], ['rightToes', -2],
];
/** 옆걸음: 한 주기(두 걸음) 시간과 그 동안 옮겨 가는 거리 */
const SIDE_T = 0.9, SIDE_S = 0.36;
function armBones(side: 'left' | 'right', a: ArmPose): Pose {
  const s = side === 'right' ? 1 : -1;
  return {
    [`${side}UpperArm`]: [a.ua[0], s * a.ua[1], s * a.ua[2]],
    [`${side}LowerArm`]: [a.la[0], s * a.la[1], s * a.la[2]],
    [`${side}Hand`]: [a.hand[0], s * a.hand[1], s * a.hand[2]],
  };
}
const REST: Record<RestKind, Pose> = {
  down: { ...armBones('left', ARM.down), ...armBones('right', ARM.down) },
  clasp: { ...armBones('left', ARM.clasp), ...armBones('right', ARM.clasp) },
  behindBack: { ...armBones('left', ARM.behindBack), ...armBones('right', ARM.behindBack) },
};
const FINGERS = fingersRelaxed();

/**
 * amp: 이번 한 번의 크기 (기분·우연에 따라 — 사람은 같은 끄덕임도 매번 크기·빠르기가 다르다)
 * jit: 이번 한 번의 고개 각도 버릇 (조금씩 다른 방향으로 기울어짐)
 */
interface ActiveGesture { g: Gesture; t: number; dur: number; side: number; arm: 'left' | 'right'; amp: number; jit: Deg3 }
/** 반사 동작 (크기를 바꾸지 않음 — 몸 전체·바닥과 맞물림) */
const REFLEX = new Set<Gesture>(['jump', 'flinch', 'hit']);
/** 방금 한 몸짓을 또 하게 되면 비슷한 다른 몸짓으로 (같은 동작만 반복하는 기계 느낌 방지) — 머리·얼굴만 쓰는 것끼리 */
const KIN: Partial<Record<Gesture, Gesture[]>> = {
  nod: ['smallNod', 'ack'], smallNod: ['nod', 'ack'], ack: ['smallNod', 'nod'],
  tilt: ['think', 'leanIn'], think: ['tilt'], leanIn: ['tilt'],
  laugh: ['shy'], shy: ['laugh'], surprise: ['leanIn'],
};
/** 기분에 따른 몸짓의 활기 (크기·빠르기) */
const LIVELY: Partial<Record<Emotion, number>> = { happy: 1.15, surprised: 1.12, angry: 1.08, sad: 0.72, relaxed: 0.88 };

const GESTURE_DUR: Record<Gesture, number> = {
  nod: 1.0, smallNod: 0.65, ack: 0.8, tilt: 1.9, shake: 1.2, wave: 2.4, shrug: 1.5, think: 2.6,
  beatL: 0.75, beatR: 0.75, beatBoth: 0.8, selfPoint: 1.6, offer: 1.7, openBoth: 1.8,
  chin: 3.4, headScratch: 2.6, mouthCover: 2.0, clap: 1.3, laugh: 1.8, shy: 2.4, leanIn: 2.6,
  sigh: 2.4, glance: 2.0, surprise: 1.3, yawn: 3.2, stretchNeck: 3.4, wink: 1.0, peace: 2.8, jump: 1.25,
  flinch: 1.1, hit: 0.9,
};
/** 팔을 쓰는 제스처 (동시에 하나만) */
const ARM_GESTURES = new Set<Gesture>(['wave', 'selfPoint', 'offer', 'openBoth', 'chin', 'headScratch', 'mouthCover', 'clap', 'yawn', 'peace']);

interface Ctx {
  add: (bone: string, x: number, y: number, z: number) => void;
  blend: (target: Pose, e: number) => void;
  expr: ExprMap;
  gaze: (x: number, y: number, w: number) => void;
  /** 엉덩이 위아래 이동 (m) — 점프 등 */
  hips: (dy: number) => void;
}

function gesturePose(a: ActiveGesture, c: Ctx) {
  const p = a.t / a.dur;
  const { add, blend, expr } = c;
  const ex = (k: string, v: number) => { expr[k] = (expr[k] || 0) + v; };
  switch (a.g) {
    case 'nod': {
      const x = 12 * bump(p, 0, 0.5) + 6 * bump(p, 0.42, 0.95);
      add('head', x, 0, 0); add('neck', x * 0.35, 0, 0);
      break;
    }
    case 'smallNod': { const e = bump(p, 0, 1); add('head', 6.5 * e, 0, 0); add('neck', 2 * e, 0, 0); break; }
    case 'ack': {
      const e = bump(p, 0, 1);
      add('head', 8 * e, 0, 3 * a.side * e); add('neck', 3 * e, 0, 0);
      ex('relaxed', 0.25 * e);
      break;
    }
    case 'tilt': { const e = envelope(p, 0.25, 0.35); add('head', 2 * e, 0, 10 * a.side * e); add('neck', 0, 0, 3 * a.side * e); break; }
    case 'shake': { const e = (1 - ease(p)) * ease(p * 5); add('head', 0, 12 * Math.sin(p * Math.PI * 5) * e, 0); add('neck', 0, 3 * Math.sin(p * Math.PI * 5 - 0.6) * e, 0); break; }
    case 'wave': {
      const e = envelope(p, 0.2, 0.22);
      const w = Math.sin(p * Math.PI * 2 * 3) * e;
      blend(armBones(a.arm, { ua: [0, 18, -11], la: [0, 24, -72 + 20 * w], hand: [0, 0, 8 * w] }), e);
      add('head', 0, 0, -5 * e);
      ex('happy', 0.55 * e);
      break;
    }
    case 'shrug': {
      const e = envelope(p, 0.25, 0.35);
      add('leftShoulder', 0, 0, 9 * e); add('rightShoulder', 0, 0, -9 * e);
      blend({ ...armBones('left', { ua: [0, 0, 59], la: [0, 59, 0], hand: [-30, 0, 0] }), ...armBones('right', { ua: [0, 0, 59], la: [0, 59, 0], hand: [-30, 0, 0] }) }, e);
      add('head', 0, 0, 6 * a.side * e);
      ex('relaxed', 0.2 * e);
      break;
    }
    case 'think': {
      const e = envelope(p, 0.2, 0.25);
      add('head', -6 * e, 8 * a.side * e, 4 * a.side * e); add('neck', -2 * e, 3 * a.side * e, 0);
      c.gaze(0.3 * a.side, 0.2, e);
      break;
    }
    case 'chin': {
      // 턱 괴고 생각
      const e = envelope(p, 0.18, 0.2);
      blend(armBones(a.arm, ARM.chin), e);
      add('head', 4 * e, 5 * a.side * e, 6 * a.side * e); add('spine', 2 * e, 0, 0);
      c.gaze(0.25 * a.side, 0.15, e * 0.8);
      break;
    }
    case 'headScratch': {
      // 멋쩍을 때 뒷머리 긁적
      const e = envelope(p, 0.22, 0.25);
      const s = a.arm === 'right' ? 1 : -1;
      const wig = Math.sin(p * Math.PI * 2 * 3.5) * e;
      blend(armBones(a.arm, { ...ARM.headScratch, hand: [8 * wig, -35, 0] }), e);
      add('head', 7 * e, -3 * s * e, -7 * s * e);
      ex('happy', 0.45 * e);
      c.gaze(0.15 * -s, -0.12, e);
      break;
    }
    case 'mouthCover': {
      // 입 가리고 웃기
      const e = envelope(p, 0.2, 0.3);
      blend(armBones(a.arm, ARM.mouthCover), e);
      const bounce = Math.abs(Math.sin(p * Math.PI * 7)) * e;
      add('head', 6 * e - 2 * bounce, 0, 4 * a.side * e); add('chest', 2 * bounce, 0, 0); add('spine', 2 * e, 0, 0);
      ex('happy', 0.85 * e);
      ex('laughMouth', 0.3 * bounce);
      break;
    }
    case 'clap': {
      const e = envelope(p, 0.2, 0.3);
      const tap = Math.max(0, Math.sin(p * Math.PI * 2 * 2.5)) * e;
      blend({ ...armBones('left', { ...ARM.clap, ua: [5, 68 - 10 * tap, 57] }), ...armBones('right', { ...ARM.clap, ua: [5, 68 - 10 * tap, 57] }) }, e);
      add('head', -3 * e, 0, 0);
      ex('happy', 0.75 * e);
      break;
    }
    case 'selfPoint': {
      const e = envelope(p, 0.28, 0.32);
      blend(armBones(a.arm, ARM.selfPoint), e);
      add('head', 3 * e, 0, 0); add('chest', 0, -4 * (a.arm === 'right' ? 1 : -1) * e, 0);
      break;
    }
    case 'offer': {
      const e = envelope(p, 0.25, 0.3);
      blend(armBones(a.arm, ARM.offer), e);
      add('head', -2 * e, 0, -3 * e); add('spine', 2 * e, -3 * (a.arm === 'right' ? 1 : -1) * e, 0);
      break;
    }
    case 'openBoth': {
      // 양손 펼치기 ("그러니까~", "모르겠어")
      const e = envelope(p, 0.25, 0.3);
      const pose: ArmPose = { ua: [-35, -12, 74], la: [0, 32, 0], hand: [-65, 0, 0] };
      blend({ ...armBones('left', pose), ...armBones('right', pose) }, e);
      add('head', -2 * e, 0, 4 * a.side * e); add('leftShoulder', 0, 0, 3 * e); add('rightShoulder', 0, 0, -3 * e);
      break;
    }
    case 'beatL': case 'beatR': case 'beatBoth': {
      const e = bump(p, 0, 1);
      const sides: ('left' | 'right')[] = a.g === 'beatBoth' ? ['left', 'right'] : [a.g === 'beatL' ? 'left' : 'right'];
      for (const side of sides) {
        const s = side === 'left' ? -1 : 1;
        add(`${side}UpperArm`, -6 * e, 8 * s * e, -8 * s * e);
        add(`${side}LowerArm`, 0, 34 * s * e, 0);
        add(`${side}Hand`, -14 * e, 0, 0);
      }
      break;
    }
    case 'laugh': {
      // 웃음 터짐: 어깨·가슴이 들썩이고 고개가 살짝 젖혀짐
      const e = envelope(p, 0.12, 0.4);
      const b = Math.abs(Math.sin(p * Math.PI * 9)) * e;
      add('chest', -2 * e + 2.5 * b, 0, 0); add('spine', 1.5 * b, 0, 0);
      add('leftShoulder', 0, 0, 2.5 * b); add('rightShoulder', 0, 0, -2.5 * b);
      add('head', -6 * e + 2 * b, 0, 4 * a.side * e);
      ex('happy', 0.95 * e);
      // "하·하·하": 들썩임마다 입이 벌어졌다 덜 닫힘 (초당 5번, 끝으로 갈수록 잦아듦)
      const ha = Math.pow(Math.abs(Math.sin(p * Math.PI * 9 + 0.35)), 0.7);
      ex('laughMouth', e * (0.18 + 0.6 * ha) * (1 - 0.4 * p));
      break;
    }
    case 'shy': {
      // 수줍게 고개 숙이고 시선 피하며 웃기
      const e = envelope(p, 0.25, 0.3);
      add('head', 9 * e, -6 * a.side * e, 7 * a.side * e); add('neck', 3 * e, 0, 0);
      add('leftShoulder', 0, 0, 2 * e); add('rightShoulder', 0, 0, -2 * e);
      ex('happy', 0.5 * e);
      c.gaze(-0.25 * a.side, -0.18, e);
      break;
    }
    case 'leanIn': {
      // 관심 있어서 화면 쪽으로 다가감
      const e = envelope(p, 0.3, 0.35);
      add('spine', 5 * e, 0, 0); add('chest', 3 * e, 0, 0); add('neck', 3 * e, 0, 0); add('head', -2 * e, 0, 5 * a.side * e);
      ex('surprised', 0.15 * e);
      break;
    }
    case 'sigh': {
      // 크게 들이쉬었다 내쉬기
      const inh = bump(p, 0, 0.45), exh = bump(p, 0.4, 1);
      add('chest', -4 * inh + 2.5 * exh, 0, 0); add('spine', -1.5 * inh + 2 * exh, 0, 0);
      add('leftShoulder', 0, 0, 4 * inh); add('rightShoulder', 0, 0, -4 * inh);
      add('head', -3 * inh + 4 * exh, 0, 0);
      ex('relaxed', 0.3 * exh);
      break;
    }
    case 'glance': {
      // 딴 데 잠깐 보기 (머리는 시선을 늦게 따라감)
      const e = envelope(p, 0.12, 0.2);
      c.gaze(0.45 * a.side, rand(-0.02, 0.02) + (a.dur > 2 ? 0.1 : -0.05), e);
      break;
    }
    case 'surprise': {
      const e = envelope(p, 0.08, 0.5);
      add('head', -6 * e, 0, 0); add('neck', -2 * e, 0, 0); add('chest', -2 * e, 0, 0);
      add('leftShoulder', 0, 0, 4 * e); add('rightShoulder', 0, 0, -4 * e);
      ex('surprised', 0.7 * e);
      break;
    }
    case 'yawn': {
      // 밤늦게: 입 가리고 하품
      const e = envelope(p, 0.25, 0.3);
      blend(armBones(a.arm, ARM.mouthCover), e);
      add('head', -10 * e, 0, 3 * a.side * e); add('chest', -3 * e, 0, 0);
      ex('aa', 0.7 * bump(p, 0.1, 0.8)); ex('blink', 0.75 * e); ex('relaxed', 0.3 * e);
      break;
    }
    case 'wink': {
      // 한쪽 눈 찡긋 + 고개 살짝 갸웃
      const e = envelope(p, 0.15, 0.35);
      ex(a.side > 0 ? 'blinkLeft' : 'blinkRight', e);
      ex('happy', 0.5 * e);
      add('head', 0, 0, 6 * a.side * e);
      break;
    }
    case 'peace': {
      // 얼굴 옆에서 브이: 검지·중지 펴고 나머지는 접음
      const e = envelope(p, 0.18, 0.22);
      const side = a.arm, s = side === 'left' ? -1 : 1;
      blend(armBones(side, ARM.fan), e);
      blend({
        [`${side}IndexProximal`]: [0, -s * 6, 0], [`${side}IndexIntermediate`]: [0, 0, 0], [`${side}IndexDistal`]: [0, 0, 0],
        [`${side}MiddleProximal`]: [0, s * 6, 0], [`${side}MiddleIntermediate`]: [0, 0, 0], [`${side}MiddleDistal`]: [0, 0, 0],
        [`${side}RingProximal`]: [0, 0, s * 80], [`${side}RingIntermediate`]: [0, 0, s * 95], [`${side}RingDistal`]: [0, 0, s * 60],
        [`${side}LittleProximal`]: [0, 0, s * 80], [`${side}LittleIntermediate`]: [0, 0, s * 95], [`${side}LittleDistal`]: [0, 0, s * 60],
        [`${side}ThumbProximal`]: [0, s * -35, s * 35], [`${side}ThumbIntermediate`]: [0, s * -25, 0],
      }, e);
      add('head', 3 * e, 0, (side === 'left' ? 7 : -7) * e);
      ex('happy', 0.7 * e);
      break;
    }
    case 'jump': {
      // 쪼그렸다가(0~0.22) 폴짝 뛰고(0.22~0.6) 착지(0.6~0.85)
      const crouch = bump(p, 0, 0.26) + 0.8 * bump(p, 0.58, 0.88);
      const air = p > 0.22 && p < 0.62 ? Math.sin(((p - 0.22) / 0.4) * Math.PI) : 0;
      c.hips(-0.08 * crouch + 0.17 * air);
      for (const side of ['left', 'right']) {
        add(`${side}UpperLeg`, -38 * crouch - 12 * air, 0, 0);
        add(`${side}LowerLeg`, 70 * crouch + 25 * air, 0, 0);
        add(`${side}Foot`, -30 * crouch + 15 * air, 0, 0);
      }
      add('spine', 10 * crouch, 0, 0); add('head', -6 * air, 0, 0);
      add('leftUpperArm', -25 * air, 0, 15 * air); add('rightUpperArm', -25 * air, 0, -15 * air);
      ex('happy', 0.8 * envelope(p, 0.1, 0.3));
      break;
    }
    case 'flinch': {
      // 깜짝 움찔: 어깨 움츠리고 팔을 가슴께로, 눈 질끈, 상체를 뒤로
      const e = envelope(p, 0.07, 0.5);
      add('chest', -8 * e, 0, 0); add('spine', -5 * e, 0, 0); add('head', 8 * e, 12 * a.side * e, 0); add('neck', 4 * e, 0, 0);
      add('leftShoulder', 0, 0, 10 * e); add('rightShoulder', 0, 0, -10 * e);
      add('leftUpperArm', -30 * e, 0, -25 * e); add('rightUpperArm', -30 * e, 0, 25 * e);
      add('leftLowerArm', 0, -60 * e, 0); add('rightLowerArm', 0, 60 * e, 0);
      ex('surprised', 0.6 * e); ex('blink', 0.85 * bump(p, 0.02, 0.55));
      break;
    }
    case 'hit': {
      // 부딪혀 튕겨 나갈 때: 팔이 허공으로 휘둘리고 고개가 젖혀짐 (몸 전체는 눕는 자세로 넘어가는 중)
      const e = envelope(p, 0.05, 0.45);
      add('leftUpperArm', -70 * e, 0, -40 * e); add('rightUpperArm', -60 * e, 0, 45 * e);
      add('leftLowerArm', 0, -30 * e, 0); add('rightLowerArm', 0, 40 * e, 0);
      add('head', -18 * e, 15 * a.side * e, 10 * a.side * e); add('neck', -8 * e, 0, 0);
      ex('surprised', 0.9 * e); ex('blink', 0.5 * bump(p, 0.3, 1));
      break;
    }
    case 'stretchNeck': {
      // 목 스트레칭: 한쪽으로 천천히 기울였다가 반대쪽
      const l = bump(p, 0.05, 0.5), r = bump(p, 0.45, 0.95);
      add('head', 3 * (l + r), 0, 14 * a.side * l - 14 * a.side * r); add('neck', 0, 0, 5 * a.side * l - 5 * a.side * r);
      ex('blink', 0.6 * (l + r) * 0.8);
      break;
    }
  }
}

export interface UserProsody { voiced: boolean; pitch: number; energy: number; meanPitch: number }
export interface UserFace { present: boolean; smile: number; surprise: number; frown: number }

export interface BehaviorInputs {
  speech: LipSync | null;   // 캐릭터 음성 (말하는 중)
  userLevel: number;        // 마이크 RMS
  userActive: boolean;      // 사용자가 말하는 중
  userProsody?: UserProsody | null; // 사용자 목소리 운율 (핸즈프리)
  userFace?: UserFace | null;       // 웹캠 표정 (선택)
}

export class Behavior {
  state: CharState = 'idle';
  /** 지금 하고 있는 행동 이름 (디버그 표시용) */
  lastAction = '';
  private vrm: VRM;
  private camera: THREE.Camera;
  private t = 0;
  private w = { listening: 0, thinking: 0, speaking: 0 };
  private wv = { listening: { v: 0 }, thinking: { v: 0 }, speaking: { v: 0 } };
  private pendingState: { s: CharState; at: number } | null = null;
  private noises = {
    sway: new Noise([0.07, 0.11, 0.023]), swayY: new Noise([0.05, 0.09]),
    hx: new Noise([0.13, 0.29, 0.07]), hy: new Noise([0.09, 0.21, 0.05]), hz: new Noise([0.11, 0.17]),
    arm: new Noise([0.19, 0.31]), breath: new Noise([0.05, 0.08]), smile: new Noise([0.03, 0.07]),
    brow: new Noise([0.04, 0.09, 0.17]),
  };
  // 호흡 위상은 적분해서 쌓는다 (sin(t·rate)로 쓰면 rate가 변할 때 시간이 갈수록 떨림이 빨라지는 버그가 생김)
  private breathPhase = 0;
  private gestures: ActiveGesture[] = [];
  private emotion: { name: Emotion; intensity: number; hold: number } = { name: 'neutral', intensity: 0, hold: 0 };
  private pendingEmotion: { name: Emotion; intensity: number; hold: number; at: number }[] = [];
  private mood: { name: Emotion; level: number } = { name: 'neutral', level: 0 };
  private exprCur: Record<string, number> = {};
  private exprVel: Record<string, { v: number }> = {};
  private listenSide = Math.random() < 0.5 ? -1 : 1;
  private thinkSide = 1;
  // 자세: 쉬는 팔 자세와 짝다리
  private rest: RestKind = 'down';
  private restFrom: RestKind = 'down';
  private restBlend = 1;
  private nextRest = rand(12, 25);
  private stance = 0;
  private stanceGoal = Math.random() < 0.5 ? -1 : 1;
  private stanceVel = { v: 0 };
  private nextIdle = rand(3, 6);
  // 손에 든 것 (양손 각각) — 무게는 서서히
  private holds: Record<'left' | 'right', { kind: HoldKind | null; w: number; vel: { v: number }; last: HoldKind | null }> = {
    left: { kind: null, w: 0, vel: { v: 0 }, last: null }, right: { kind: null, w: 0, vel: { v: 0 }, last: null },
  };
  // 걷기 (모션캡처)
  private walkClip: MotionClip | null = null;
  private walkPrev: { clip: MotionClip; phase: number } | null = null;
  private walkFade = 1;
  private walkPhase = 0;
  private walkRate = 1;
  private walkOn = false;
  private walkW = 0;
  private walkVel = { v: 0 };
  private walkStyle: GaitClip | null = null;
  private walkFailed = { name: '', until: 0 };
  private stopping = false;
  // 옆걸음 (절차적: 발이 땅에 붙은 동안은 몸이 옮겨 가는 만큼 발이 반대로 → 미끄러지지 않음)
  private sideGoal = 0;
  private sideDir = 1;
  private sideW = 0;
  private sideVelW = { v: 0 };
  private sidePhase = 0;
  // 몸 전체 자세
  private postureGoal: Posture = 'stand';
  private postureW: Partial<Record<Posture, number>> = {};
  private postureVel: Partial<Record<Posture, { v: number }>> = {};
  private postureSpeed = 0.38;
  private seatY: number | null = null;
  private contactRest: Record<string, number> = {};
  private groundShift = new THREE.Vector3();
  private mocap = new Map<string, THREE.Quaternion>();
  private mocapPrev = new Map<string, THREE.Quaternion>();
  private hipsOff = new THREE.Vector3();
  private hipsOffPrev = new THREE.Vector3();
  private hipsRest: THREE.Vector3 | null = null;
  private extraHipsY = 0;
  // 모션 라이브러리 동작 재생 (인사·마시기·춤 …): 관절 회전을 쿼터니언으로 직접 덮어씀
  private act: {
    clip: LibClip; t: number; rate: number; mirror: boolean; mask: Set<string>; loop: boolean; w: number; vel: { v: number }; ending: boolean;
    /** 한 번 재생 구간 [from, segEnd), 반복이면 전체 시간 limit(초, 0 = 멈출 때까지) */
    from: number; segEnd: number; limit: number; elapsed: number; repeats: number; cycle: number;
    /** amp: 크기 (1 미만이면 살짝, 1 넘으면 높이·이동을 키움) · upper: 상체만 (걸으면서) */
    amp: number; upper: boolean;
    r0: { x: number; z: number; yaw: number }; base: { x: number; z: number; yaw: number };
    /** 다시 처음부터 할 때 이전 자세에서 0.2초 동안 이어 줌 */
    fadeQ: Map<string, THREE.Quaternion> | null; fadeT: number;
    onDone?: () => void;
  } | null = null;
  private actQ = new Map<string, THREE.Quaternion>();
  /** 지금 동작의 루트 이동 (동작 시작 기준, 몸 기준 x=왼쪽·z=앞, yaw=왼쪽으로 돈 각도) — 장면이 읽어 캐릭터를 옮김 */
  actionRoot: { x: number; z: number; yaw: number } | null = null;
  /** 손 위치 목표 (폰을 든 손 등) — 팔 두 관절 IK로 정확히 그 위치에 */
  private armTarget: Record<'left' | 'right', { t: THREE.Vector3; pole: THREE.Vector3; on: boolean } | null> = { left: null, right: null };
  private legScale = 1;
  /** 이 모델이 서 있을 때 엉덩이 높이 (m) — 모션 배우와의 키 비율 */
  private modelHipY = 0.9;
  // 최종 관절 필터
  private filt: Record<string, { v: Deg3; vel: [{ v: number }, { v: number }, { v: number }] }> = {};
  // 시선
  readonly gazeTarget = new THREE.Object3D();
  private gazeCur = new THREE.Vector2();
  private gazeGoal = new THREE.Vector2();
  private headGaze = new THREE.Vector2();
  private headGazeVel = [{ v: 0 }, { v: 0 }];
  private gazeOverride = { x: 0, y: 0, w: 0 };
  private nextSaccade = 0.5;
  private avert = 0;               // 말 시작할 때 잠깐 시선 피하기 (초)
  // 깜빡임
  private nextBlink = 2;
  private blinkT = -1;
  private doubleBlink = false;
  private blinkPause = 0;
  // 말하기
  private headImpulse = 0;
  private headImpulseV = 0;
  // 듣기 맞장구
  private userTalk = 0;
  private userQuiet = 0;
  private nodCooldown = 0;
  private pitchTrail: number[] = [];
  private userExcite = 0;
  private faceHist: { t: number; smile: number; surprise: number; frown: number }[] = [];

  /** 숨찬 정도 0~1 (장면이 정함: 뛰면 올라가고 쉬면 내려감) — 호흡이 빠르고 깊어짐 */
  exertion = 0;
  /** 실제 사람의 가만히 서 있는 움직임 (모션캡처) — 있으면 손으로 만든 흔들림을 줄이고 이걸 더함 */
  idleLayer: IdleMocap | null = null;
  /** 최근에 한 몸짓 (같은 몸짓 반복을 피하려고) */
  private recentGestures: { g: Gesture; t: number }[] = [];
  /** 필터에 매 프레임 넣는 관절 목록 (눈·턱 제외 — 시선이 따로 움직임) */
  private allBones: string[] | null = null;
  /**
   * 팔 IK를 장면이 직접 돌림 (true): 폰 카메라 위치를 이번 프레임에 정한 '다음' 손이 거기로 가야 손과 폰이 어긋나지 않는다.
   * 한 프레임 전 카메라를 쓰면 몸이 움직이는 만큼 목표가 프레임 간격에 따라 들쭉날쭉해져 팔이 떨린다.
   */
  externalArmIK = false;
  /** 팔 IK 섞임 (목표를 놓으면 바로 끊지 않고 서서히 풀림) */
  private ikW = { left: 0, right: 0 };
  private ikVel = { left: { v: 0 }, right: { v: 0 } };
  private lastDt = 1 / 60;
  /** 표정을 눈·입으로 나눠 웃으며 말해도 입모양이 묻히지 않게 */
  private faceSplit: FaceSplit;
  /** 0~1 지금 말소리를 내는 정도 (음절 사이 짧은 틈에는 유지) */
  private talkW = 0;
  private talkHold = 0;
  /** 눈썹 들썩임 (강세·질문): 경과 초, 세기, 길이 */
  private browT = -1;
  private browAmp = 0;
  private browDur = 0.4;
  /** 안쓰러움 (듣는 얘기가 슬프거나 걱정될 때 눈썹이 살짝 모임) 목표·현재 */
  private concern = 0;
  private concernCur = 0;
  /** 말하기 직전 숨 들이쉬기 (경과 초, -1이면 없음) */
  private inhaleT = -1;
  private inhaleAmp = 0;
  private inhaleMouth = 0;
  /** 상대를 똑바로 보는 시간 (말을 넘겨줄 때·상대가 말을 맺을 때) — 이 동안엔 시선을 돌리지 않음 */
  private mutualHold = 0;
  /** 시선 계산용 벡터 (매 프레임 새로 만들지 않음) */
  private gzv = { headPos: new THREE.Vector3(), camPos: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3() };
  /** 실제 눈썹 높이 (들썩임이 다시 시작돼도 튀지 않게 부드럽게 따라감) */
  private browCur = 0;
  private tmpEuler = new THREE.Euler();

  constructor(vrm: VRM, camera: THREE.Camera) {
    this.vrm = vrm;
    this.camera = camera;
    this.faceSplit = new FaceSplit(vrm);
    // 선 자세 엉덩이 높이 (처음 불러온 쉬는 자세 그대로일 때 잼)
    vrm.scene.updateMatrixWorld(true);
    const rawHips = vrm.humanoid.getRawBoneNode('hips');
    if (rawHips) this.modelHipY = Math.max(0.3, rawHips.getWorldPosition(new THREE.Vector3()).y - vrm.scene.getWorldPosition(new THREE.Vector3()).y);
    if (vrm.lookAt) vrm.lookAt.target = this.gazeTarget;
  }

  /** 상태 변경. 사람은 상대가 말을 시작해도 0.2초쯤 지나서야 듣는 자세로 바뀐다 */
  setState(s: CharState) {
    if (s === this.state) { this.pendingState = null; return; }
    if (this.pendingState?.s === s) return;
    const lag = s === 'listening' ? rand(0.18, 0.35) : s === 'idle' ? rand(0.3, 0.6) : 0;
    this.pendingState = { s, at: this.t + lag };
  }

  private applyState(s: CharState) {
    const prev = this.state;
    this.state = s;
    // 상대를 똑바로 봐야 하는 순간(lookAtUser)엔 생각·말 시작의 시선 돌리기를 미룸
    const held = this.mutualHold > 0;
    if (s === 'thinking') {
      this.thinkSide = Math.random() < 0.5 ? -1 : 1;
      if (!held) this.gazeGoal.set(0.3 * this.thinkSide, 0.2);
      // 생각할 때 가끔 턱을 괴거나 고개를 갸웃
      if (Math.random() < 0.3) this.gesture('chin'); else if (Math.random() < 0.3) this.gesture('think');
    }
    if (s === 'speaking' && prev !== 'speaking' && !held && Math.random() < 0.65) {
      this.avert = rand(0.5, 1.0);
      this.gazeGoal.set(rand(0.12, 0.26) * (Math.random() < 0.5 ? -1 : 1), rand(-0.08, 0.05));
    }
    if (s === 'listening') this.listenSide = Math.random() < 0.5 ? -1 : 1;
  }

  /**
   * 말하기 직전 숨 들이쉬기 — 사람에게 가장 강한 "이제 내가 말할게" 신호.
   * 가슴·어깨가 살짝 올라가고 턱이 들리고 입이 조금 벌어진다. 말이 시작되면 자연히 풀림.
   */
  inhale(amp = 1) {
    if (this.inhaleT >= 0 && this.inhaleT < 0.3) return;
    this.inhaleT = 0;
    this.inhaleAmp = Math.max(0.3, Math.min(1.4, amp));
  }

  /**
   * 눈썹을 잠깐 올림 — 말의 강세("진짜", "완전")·질문 끝·반가움에서 사람 눈썹은 0.3~0.5초 들썩인다 (얼굴의 운율)
   */
  browFlash(amp = 0.45, dur = 0.4) {
    if (this.browT >= 0 && this.browT < this.browDur * 0.6 && amp <= this.browAmp) return;
    // 다시 시작해도 실제 높이(browCur)가 부드럽게 따라가므로 툭 떨어지지 않음
    this.browT = 0;
    this.browAmp = Math.min(1, amp);
    this.browDur = dur;
  }

  /** 듣는 얘기에 안쓰러운 정도 0~1 (눈썹이 살짝 모임 — 슬픈 표정보다 약하게 오래) */
  setConcern(level: number) {
    this.concern = Math.max(0, Math.min(1, level));
  }

  /** 말 단락이 끝날 때의 눈깜빡임 (말하는 사람·듣는 사람 모두 구 끝에서 자주 깜빡인다) */
  phraseBlink(p = 0.55) {
    if (Math.random() < p) {
      this.startBlink();
      this.nextBlink = Math.max(this.nextBlink, rand(1.5, 3)); // 방금 깜빡였으니 바로 또 깜빡이지 않게
    }
  }

  /**
   * 상대를 똑바로 봄 — 말을 넘겨줄 때(내 말 끝), 상대가 말을 맺을 때(듣는 사람의 확인 시선)
   * hold초 동안은 딴 데로 시선을 돌리지 않는다
   */
  lookAtUser(hold = 1) {
    this.mutualHold = Math.max(this.mutualHold, hold);
    this.avert = 0;
    this.gazeGoal.set(rand(-0.02, 0.02), rand(-0.01, 0.02));
    this.nextSaccade = Math.min(this.nextSaccade, 0.05);
  }

  /** 감정 표정. delay(초)만큼 늦게 시작 — 사람은 상대 말을 이해한 뒤에 표정이 따라온다 */
  setEmotion(name: Emotion, intensity = 0.65, hold = 3.5, delay = 0) {
    const e = { name, intensity: name === 'neutral' ? 0 : intensity, hold };
    if (delay > 0) { this.pendingEmotion.push({ ...e, at: this.t + delay }); return; }
    this.emotion = e;
  }

  /** 대화 전반의 기분 (속마음에서 옴) — 표정의 바탕색처럼 옅게 깔림 */
  setMood(name: Emotion, level = 0.18) {
    this.mood = { name, level: name === 'neutral' ? 0 : Math.min(0.3, level) };
  }

  gesture(g: Gesture, opts: { side?: number; arm?: 'left' | 'right' } = {}) {
    // 방금(6초 안) 한 몸짓이면 비슷한 다른 몸짓으로 바꿔서 (매번 똑같은 끄덕임은 기계 같음)
    const kin = KIN[g];
    if (kin && this.recentGestures.some((r) => r.g === g && this.t - r.t < 6) && Math.random() < 0.65) g = kin[Math.floor(Math.random() * kin.length)];
    if (this.gestures.some((a) => a.g === g)) return;
    if ((g === 'beatL' && this.holds.left.kind) || (g === 'beatR' && this.holds.right.kind)) return;
    // 팔 제스처는 동시에 하나만 (먼저 하던 걸 빨리 끝냄)
    if (ARM_GESTURES.has(g)) for (const a of this.gestures) if (ARM_GESTURES.has(a.g)) a.t = Math.max(a.t, a.dur * 0.75);
    // 손에 든 게 있으면 빈손으로 (양손 다 쓰고 있으면 팔 제스처는 머리·표정 제스처로 대신)
    const free = (['right', 'left'] as const).filter((s) => !this.holds[s].kind);
    if (ARM_GESTURES.has(g) || g === 'beatBoth' || g === 'shrug') {
      if (!free.length) { if (g === 'clap' || g === 'mouthCover') g = 'laugh'; else if (g === 'wave' || g === 'offer') g = 'tilt'; else return; }
      else if (free.length === 1) {
        if (g === 'clap') g = 'laugh';
        else if (g === 'openBoth') g = 'offer';
        else if (g === 'beatBoth') g = free[0] === 'left' ? 'beatL' : 'beatR';
      }
      if (this.gestures.some((a) => a.g === g)) return;
    }
    const prefer = opts.arm && free.includes(opts.arm) ? opts.arm : free.length === 1 ? free[0] : (Math.random() < 0.75 ? 'right' : 'left');
    const arm = prefer;
    // 이번 한 번의 크기·빠르기·고개 버릇: 기분(지금 감정이 뚜렷하면 그것, 아니면 바탕 기분)과 우연
    const emo = this.emotion.intensity > 0.2 ? this.emotion.name : this.mood.name;
    const lively = (LIVELY[emo] ?? 1) * (1 - 0.3 * this.exertion); // 숨이 차면 몸짓도 작아짐
    const reflex = REFLEX.has(g);
    const amp = reflex ? 1 : lively * rand(0.8, 1.18);
    const tempo = reflex ? 1 : (lively > 1.05 ? 1.08 : lively < 0.9 ? 0.82 : 1) * rand(0.9, 1.12);
    const dur = GESTURE_DUR[g] / tempo;
    const jit: Deg3 = reflex ? [0, 0, 0] : [rand(-2.5, 2.5), rand(-4, 4), rand(-3.5, 3.5)];
    this.gestures.push({ g, t: 0, dur, side: opts.side ?? (Math.random() < 0.5 ? -1 : 1), arm, amp, jit });
    this.recentGestures.push({ g, t: this.t });
    if (this.recentGestures.length > 8) this.recentGestures.shift();
    this.lastAction = g;
  }

  /** 시선 기준 카메라 (길거리에서는 손에 든 폰 카메라) */
  setCamera(cam: THREE.Camera) { this.camera = cam; }

  /** 손에 들기 / 내려놓기 */
  setHold(side: 'left' | 'right', kind: HoldKind | null) {
    const h = this.holds[side];
    h.kind = kind;
    if (kind) h.last = kind;
  }
  holdOf(side: 'left' | 'right') { return this.holds[side].kind; }
  /** 손목이 가야 할 월드 위치와 팔꿈치 방향 힌트(pole). null이면 IK 해제 */
  setArmTarget(side: 'left' | 'right', target: THREE.Vector3 | null, pole?: THREE.Vector3) {
    const cur = this.armTarget[side];
    // 놓을 때: 마지막 목표를 잡은 채 0.2초쯤에 걸쳐 IK가 풀림 (팔이 한 번에 툭 떨어지지 않게)
    if (!target) { if (cur) cur.on = false; return; }
    if (cur) { cur.t.copy(target); if (pole) cur.pole.copy(pole); cur.on = true; }
    else this.armTarget[side] = { t: target.clone(), pole: (pole ?? target.clone().add(new THREE.Vector3(0, -1, 0))).clone(), on: true };
  }
  /** 손 위치 목표로 팔 IK (externalArmIK면 장면이 카메라를 정한 뒤 부름) */
  solveArms() {
    for (const side of ['left', 'right'] as const) {
      const tg = this.armTarget[side];
      this.ikW[side] = clamp01(smoothDamp(this.ikW[side], tg?.on ? 1 : 0, this.ikVel[side], tg?.on ? 0.1 : 0.12, this.lastDt));
      if (tg && !tg.on && this.ikW[side] < 0.005) { this.armTarget[side] = null; continue; }
      this.applyArmIK(side, ease(this.holds[side].w) * this.ikW[side]);
    }
  }

  /** 이동 시작/멈춤: 걷기 스타일 또는 모션 이름(달리기·뒤로 걷기), null이면 멈춤. rate: 재생 속도 배율 */
  setLocomotion(gait: WalkStyle | GaitClip | null, rate = 1) {
    this.walkRate = rate;
    if (!gait) { this.walkOn = false; return; }
    const name = (gait.includes('_') ? gait : `walk_${gait}`) as GaitClip;
    this.walkOn = true;
    if (name === this.walkStyle || (name === this.walkFailed.name && performance.now() < this.walkFailed.until)) return;
    this.walkStyle = name;
    loadClip(name).then((clip) => {
      if (this.walkStyle !== name) return;
      if (this.walkClip && this.walkW > 0.05) { this.walkPrev = { clip: this.walkClip, phase: this.walkPhase }; this.walkFade = 0; }
      this.walkClip = clip;
    }).catch(() => {
      if (this.walkStyle !== name) return;
      this.walkStyle = null; // 못 받음 → 잠시 뒤 다시 시도
      this.walkFailed = { name, until: performance.now() + 5000 };
    });
  }
  /** 걸음 모션이 있어 실제로 나아갈 수 있나 */
  get canWalk() { return !!this.walkClip; }
  /** 지금 발걸음에 맞는 앞(+)/뒤(−) 이동 속도 (m/s) — 발이 미끄러지지 않게 */
  get walkSpeed() {
    if (!this.walkClip) return 0;
    let sp = this.walkClip.forward;
    // 걸음걸이를 바꾸는 0.6초 동안 속도도 같이 섞음 (갑자기 빨라지거나 느려지지 않게)
    if (this.walkPrev && this.walkFade < 1) { const f = ease(this.walkFade); sp = this.walkPrev.clip.forward * (1 - f) + sp * f; }
    return sp * this.legScale * this.walkRate * this.walkW;
  }
  /** 옆걸음 속도 (m/s, 왼쪽 +) */
  get sideSpeed() {
    let clipSide = 0;
    if (this.walkClip) {
      clipSide = this.walkClip.side;
      if (this.walkPrev && this.walkFade < 1) { const f = ease(this.walkFade); clipSide = this.walkPrev.clip.side * (1 - f) + clipSide * f; }
    }
    return this.sideDir * (SIDE_S / SIDE_T) * this.legScale * this.sideW + clipSide * this.legScale * this.walkRate * this.walkW;
  }
  /** 옆걸음: +1 왼쪽, −1 오른쪽, 0 멈춤 */
  setSidestep(dir: number) {
    const d = Math.sign(dir);
    if (d && d !== this.sideDir && this.sideW > 0.05) return void (this.sideGoal = 0); // 방향을 바꾸려면 먼저 섬
    this.sideGoal = d;
    if (d) { if (this.sideW < 0.02) this.sidePhase = 0; this.sideDir = d; }
  }
  get sidestepping() { return this.sideW > 0.05; }
  /**
   * 동작 재생. mask: 건드리지 않을 뼈(폰·우산 든 팔), mirror: 좌우 반전, loop: 반복(for초 동안, 0이면 멈출 때까지)
   */
  /**
   * from: 클립 중간(초)부터 · for: 한 번에 그만큼만 (반복 동작이면 전체 시간) · repeat: 한 번짜리를 몇 번 (2 = 두 번)
   * amp: 크기 · upper: 상체만 — 다리·엉덩이는 지금 하던 것(걷기 등) 그대로, 몸을 옮기지 않음
   */
  playAction(clip: LibClip, opts: { mirror?: boolean; mask?: Iterable<string>; loop?: boolean; rate?: number; for?: number; from?: number; repeat?: number; amp?: number; upper?: boolean; onDone?: () => void } = {}) {
    const prev = this.act;
    if (prev?.onDone && prev !== null) { const d = prev.onDone; prev.onDone = undefined; d(); }
    const from = Math.max(0, Math.min(opts.from ?? 0, clip.dur - 0.5));
    const loop = !!(opts.loop ?? clip.h.loop);
    const mask = new Set(opts.mask ?? []);
    if (opts.upper) for (const b of LOWER_BODY) mask.add(b);
    // 루트 이동은 시작한 곳 기준 (중간부터 재생해도 몸이 튀지 않게)
    const r0 = sampleLib(clip, from, !!opts.mirror, new Map());
    const segEnd = loop ? Infinity : Math.min(clip.dur - 0.3, opts.for ? from + opts.for : Infinity);
    this.act = {
      clip, t: from, rate: opts.rate ?? 1, mirror: !!opts.mirror, mask, loop,
      w: prev ? prev.w : 0, vel: { v: 0 }, ending: false,
      from, segEnd: Math.max(from + 0.5, segEnd), limit: loop ? (opts.for ?? 0) : 0, elapsed: 0, repeats: Math.max(0, Math.round((opts.repeat ?? 1) - 1)), cycle: Math.floor(from / clip.dur),
      amp: opts.amp ?? 1, upper: !!opts.upper,
      r0: { x: r0.x, z: r0.z, yaw: r0.yaw }, base: { x: 0, z: 0, yaw: 0 },
      fadeQ: prev && prev.w > 0.05 ? new Map([...this.actQ].map(([k, q]) => [k, q.clone()])) : null, fadeT: 0,
      onDone: opts.onDone,
    };
    this.actionRoot = opts.upper ? null : { x: 0, z: 0, yaw: 0 };
    this.gestures = this.gestures.filter((g) => !ARM_GESTURES.has(g.g));
  }
  /**
   * 동작 도중에 폰을 다른 손으로 옮겼을 때: 폰 든 팔(가릴 뼈)을 바꾸고, 한 손 동작이면 좌우를 뒤집어 비게 된 손으로 이어서
   * (앞 자세에서 0.2초 동안 이어 줌)
   */
  swapActionArm(fromBones: string[], toBones: string[], flip: boolean) {
    const A = this.act;
    if (!A) return;
    for (const b of fromBones) A.mask.delete(b);
    for (const b of toBones) A.mask.add(b);
    if (flip) {
      A.fadeQ = new Map([...this.actQ].map(([k, q]) => [k, q.clone()])); A.fadeT = 0;
      if (this.actionRoot) A.base = { ...this.actionRoot };
      A.mirror = !A.mirror;
      const r0 = sampleLib(A.clip, A.t, A.mirror, new Map());
      A.r0 = { x: r0.x, z: r0.z, yaw: r0.yaw };
    }
  }
  /** 동작 멈춤 (부드럽게 빠짐) */
  stopAction() { if (this.act) this.act.ending = true; }
  get actionActive() { return !!this.act && !this.act.ending; }
  get actionWeight() { return this.act?.w ?? 0; }
  /** 온몸을 쓰는 동작의 섞임 정도 (상체만 하는 동작은 0) — 손에 든 폰이 몸을 따라 출렁이는 정도 */
  get actionBodyWeight() { return this.act && !this.act.upper ? this.act.w : 0; }
  get actionClip() { return this.act?.clip ?? null; }
  get walking() { return this.walkW > 0.05; }
  /** 걷기 섞임 0~1 (카메라 흔들림처럼 걸음에 따라 연속으로 변해야 하는 것에) */
  get walkWeight() { return this.walkW; }
  /**
   * 몸 전체 자세 바꾸기. seatY: 벤치 등 앉을 곳의 높이(월드 y). fast: 넘어질 때처럼 순식간에
   */
  setPosture(p: Posture, opts: { seatY?: number; fast?: boolean } = {}) {
    this.postureGoal = p;
    this.seatY = opts.seatY ?? null;
    this.postureSpeed = opts.fast ? 0.12 : p === 'stand' ? 0.42 : 0.38;
  }
  get posture() { return this.postureGoal; }
  /** 지금 자세에 얼마나 들어갔는지 (0~1) */
  postureWeight(p: Posture) { return p === 'stand' ? 1 - this.offStand : this.postureW[p] ?? 0; }
  private get offStand() { let s = 0; for (const [k, w] of Object.entries(this.postureW)) if (k !== 'stand') s += w ?? 0; return Math.min(1, s); }
  /** 누워 있는 정도 (0~1) */
  get lying() { let s = 0; for (const p of LYING) s += this.postureW[p] ?? 0; return Math.min(1, s); }
  /** 걸음 위상 (0~1, 카메라 흔들림 동기화용) */
  get stepPhase() { return this.walkPhase; }

  /** 혼자 있을 때 가끔 하는 행동 */
  private idleAction() {
    const h = new Date().getHours();
    const late = h >= 23 || h < 5;
    const listening = this.state === 'listening';
    const held = !!(this.holds.left.kind || this.holds.right.kind);
    // 기분이 하는 일을 정한다 (처지면 한숨·멍하니 생각, 기분 좋으면 미소·수줍음, 궁금하면 두리번) + 방금 한 건 덜
    const mood = this.emotion.intensity > 0.25 ? this.emotion.name : this.mood.level > 0.05 ? this.mood.name : 'neutral';
    const MOOD_W: Partial<Record<Emotion, Record<string, number>>> = {
      sad: { sigh: 3, think: 1.6, glance: 1.2, smile: 0.15, shy: 0.3, yawn: 0.5 },
      happy: { smile: 2.2, shy: 1.6, tilt: 1.3, sigh: 0.25, scratch: 0.7 },
      surprised: { glance: 1.8, lean: 1.6, tilt: 1.3, sigh: 0.4 },
      relaxed: { stretch: 1.6, rest: 1.4, yawn: 1.3, glance: 1.1 },
      angry: { sigh: 1.8, shift: 1.6, smile: 0.1, shy: 0.2 },
    };
    const choose = (o: [string, () => void, number][]) => {
      const mw = MOOD_W[mood] ?? {};
      const ws = o.map(([k, , w]) => w * (mw[k] ?? 1) * (k === this.lastIdle ? 0.25 : 1) * (k === 'yawn' && this.exertion > 0.3 ? 0 : 1) * (k === 'sigh' ? 1 + this.exertion : 1));
      let r = Math.random() * ws.reduce((a, x) => a + x, 0);
      for (let i = 0; i < o.length; i++) { r -= ws[i]; if (r <= 0) { this.lastIdle = o[i][0]; o[i][1](); return; } }
    };
    const glance = () => this.gesture('glance', { side: Math.random() < 0.5 ? -1 : 1 });
    const smile = () => this.setEmotion('happy', rand(0.22, 0.4), rand(0.8, 1.8), 0);
    const shift = () => { this.stanceGoal = -this.stanceGoal; this.lastAction = 'weightShift'; };
    if (this.walkW > 0.3 || held) {
      // 걷거나 폰을 든 채: 주변 구경, 미소, 하늘 보기 같은 머리·얼굴 위주 행동
      choose([
        ['glance', glance, 3], ['smile', smile, 1.5], ['shy', () => this.gesture('shy'), 0.5], ['think', () => this.gesture('think'), 0.6],
        ['sigh', () => this.gesture('sigh'), 0.4], ['tilt', () => this.gesture('tilt'), 0.8],
        ['scratch', () => this.gesture('headScratch'), this.holds.left.kind ? 0 : 0.4],
        ['yawn', () => this.gesture('yawn'), late && !this.holds.left.kind ? 0.6 : 0],
      ]);
      return;
    }
    choose(listening
      ? [['shift', shift, 3], ['lean', () => this.gesture('leanIn'), 1.5], ['tilt', () => this.gesture('tilt'), 1]]
      : [
          ['shift', shift, 3], ['glance', glance, 3], ['chin', () => this.gesture('chin'), 1.2], ['scratch', () => this.gesture('headScratch'), 0.6],
          ['stretch', () => this.gesture('stretchNeck'), 0.7], ['sigh', () => this.gesture('sigh'), 0.8], ['shy', () => this.gesture('shy'), 0.6],
          ['think', () => this.gesture('think'), 1], ['smile', smile, 1.2], ['rest', () => this.changeRest(), 1.2],
          ['yawn', () => this.gesture('yawn'), late ? 0.8 : 0.05],
        ]);
  }
  private lastIdle = '';

  private changeRest(to?: RestKind) {
    const next = to ?? pick((['down', 'clasp', 'behindBack', 'down', 'clasp'] as RestKind[]).filter((k) => k !== this.rest));
    this.restFrom = this.rest;
    this.rest = next;
    this.restBlend = 0;
    this.lastAction = `rest:${next}`;
  }

  update(dt: number, inp: BehaviorInputs) {
    this.t += dt;
    const t = this.t;
    if (this.pendingState && t >= this.pendingState.at) { this.applyState(this.pendingState.s); this.pendingState = null; }
    for (const pe of this.pendingEmotion) if (t >= pe.at) this.emotion = { name: pe.name, intensity: pe.name === 'neutral' ? 0 : pe.intensity, hold: pe.hold };
    this.pendingEmotion = this.pendingEmotion.filter((pe) => t < pe.at);

    // 상태 가중치: 임계 감쇠 스프링으로 천천히 가속·감속 (사람의 자세 전환은 0.5~1초)
    for (const k of ['listening', 'thinking', 'speaking'] as const) {
      this.w[k] = smoothDamp(this.w[k], this.state === k ? 1 : 0, this.wv[k], k === 'speaking' ? 0.35 : 0.5, dt);
    }
    const { listening: wl, thinking: wt, speaking: ws } = this.w;

    // ── 쉬는 자세 바꾸기 / 혼자 있을 때 행동
    const quietMoment = this.state === 'idle' || (this.state === 'listening' && !inp.userActive);
    this.nextRest -= dt;
    if (this.nextRest <= 0) {
      if (this.state !== 'speaking' && !this.holds.left.kind && !this.holds.right.kind && this.walkW < 0.1) this.changeRest();
      this.nextRest = rand(18, 40);
    }
    this.nextIdle -= dt;
    if (this.nextIdle <= 0) {
      const busy = this.gestures.some((a) => ARM_GESTURES.has(a.g) || a.g === 'glance');
      // 상대가 한창 말하는 중엔 혼자 하는 행동(머리 긁기·딴 데 보기 등)을 하지 않음 — 사람은 듣는 동안 상대에게 집중한다
      if (!busy && quietMoment && this.lying < 0.1 && !this.act) this.idleAction();
      this.nextIdle = this.state === 'idle' ? rand(3.5, 8) : rand(6, 12);
    }
    this.restBlend = Math.min(1, this.restBlend + dt / 1.6);
    this.stance = smoothDamp(this.stance, this.stanceGoal, this.stanceVel, 0.9, dt);

    const pose: Pose = {};
    // 모든 관절을 매 프레임 필터에 넣음: 어떤 동작이 잠깐 쓰고 빠진 관절(걷다 멈춘 발, 동작 뒤 발가락 등)이
    // 마지막 각도에 굳어 있다가 다음에 쓰일 때 한 번에 튀는 일이 없게 — 안 쓰면 쉬는 자세(0)로 부드럽게 돌아감
    if (!this.allBones) {
      const hb = this.vrm.humanoid;
      this.allBones = Object.keys(hb.humanBones).filter((b) => !/Eye$|^jaw$/.test(b) && hb.getNormalizedBoneNode(b as any));
    }
    for (const b of this.allBones) pose[b] = [0, 0, 0];
    const add = (bone: string, x: number, y: number, z: number) => {
      const v = pose[bone] || (pose[bone] = [0, 0, 0]);
      v[0] += x; v[1] += y; v[2] += z;
    };
    const blend = (target: Pose, e: number) => {
      if (e <= 0) return;
      for (const [b, tv] of Object.entries(target)) {
        const v = pose[b] || (pose[b] = [0, 0, 0]);
        v[0] += (tv[0] - v[0]) * e; v[1] += (tv[1] - v[1]) * e; v[2] += (tv[2] - v[2]) * e;
      }
    };
    for (const [b, v] of Object.entries(FINGERS)) add(b, v[0], v[1], v[2]);
    // 쉬는 팔 자세 (이전 자세에서 1.6초 동안 부드럽게)
    const rb = ease(this.restBlend);
    for (const [b, v] of Object.entries(REST[this.restFrom])) add(b, v[0], v[1], v[2]);
    blend(REST[this.rest], rb);
    // 말할 때는 손이 자유로워야 하므로 뒷짐은 풀린다
    if (this.rest === 'behindBack') blend(REST.clasp, ws * 0.6 * rb);

    // ── 걷기 (모션캡처): 몸통·다리·팔 흔들기를 걷기 무게만큼 덮어씀
    // 출발: 왼발 디딘 자세(위상 0)에서 오른발부터 / 멈춤: 한 발이 몸 아래 디딜 때까지 걷다가 다음 발을 옆에 놓으며 섬
    let walkTarget = this.walkOn && this.walkClip ? 1 : 0;
    if (this.walkOn) this.stopping = false;
    else if (this.walkClip && this.walkW > 0.3 && !this.stopping) {
      const ph = this.walkPhase;
      const justPlanted = this.walkClip.stance.some((s) => (((ph - s) % 1) + 1) % 1 < 0.07);
      if (justPlanted) this.stopping = true; else walkTarget = 1;
    }
    if (this.walkOn && this.walkW < 0.02) this.walkPhase = 0;
    this.walkW = smoothDamp(this.walkW, walkTarget, this.walkVel, this.stopping ? 0.26 : walkTarget ? 0.4 : 0.45, dt);
    const ww = this.walkW;
    if (this.walkClip && ww > 0.001) {
      const h = this.vrm.humanoid;
      if (!this.hipsRest) {
        const hips = h.getNormalizedBoneNode('hips');
        this.hipsRest = hips ? hips.position.clone() : new THREE.Vector3();
      }
      // 모델 다리 길이 / 배우 다리 길이 (보폭·출렁임 비율) — 지금 걸음 클립마다 (바꾸는 중엔 섞어서), 안 맞으면 발이 미끄러짐
      let clipHip = this.walkClip.hipHeight;
      if (this.walkPrev && this.walkFade < 1) { const f = ease(this.walkFade); clipHip = this.walkPrev.clip.hipHeight * (1 - f) + clipHip * f; }
      this.legScale = THREE.MathUtils.clamp(this.modelHipY / clipHip, 0.6, 1.4);
      this.walkPhase = (this.walkPhase + (dt * this.walkRate) / this.walkClip.duration) % 1;
      this.walkClip.sample(this.walkPhase, this.mocap, this.hipsOff);
      if (this.walkPrev && this.walkFade < 1) {
        this.walkFade = Math.min(1, this.walkFade + dt / 0.6);
        this.walkPrev.phase = this.walkPhase; // 모든 걷기 동작이 같은 위상으로 맞춰져 있어 같은 순간끼리 섞임
        this.walkPrev.clip.sample(this.walkPrev.phase, this.mocapPrev, this.hipsOffPrev);
        const f = ease(this.walkFade);
        for (const [b, q] of this.mocap) { const qp = this.mocapPrev.get(b); if (qp) q.slerp(qp, 1 - f); }
        this.hipsOff.lerp(this.hipsOffPrev, 1 - f);
        if (this.walkFade >= 1) this.walkPrev = null;
      }
      const eu = this.tmpEuler;
      for (const [b, q] of this.mocap) {
        eu.setFromQuaternion(q, 'XYZ');
        // 머리·목은 반만 (시선·대화 제스처가 주도). 셀카 폰을 들고 걸을 땐 사람도 몸통을 덜 비틀어 화면을 지킴
        const phone = this.holds.right.kind === 'phoneFront' || this.holds.right.kind === 'phoneRear';
        const torso = b === 'hips' || b === 'spine' || b === 'chest';
        const k = (b === 'head' || b === 'neck' ? 0.5 : torso && phone ? 0.5 : 1) * ww;
        const tv: Deg3 = [eu.x / D2R, eu.y / D2R, eu.z / D2R];
        const v = pose[b] || (pose[b] = [0, 0, 0]);
        v[0] += (tv[0] - v[0]) * k; v[1] += (tv[1] - v[1]) * k; v[2] += (tv[2] - v[2]) * k;
      }
    }

    // ── 옆걸음 (절차적)
    this.sideW = smoothDamp(this.sideW, Math.abs(this.sideGoal), this.sideVelW, 0.3, dt);
    const sw = this.sideW;
    if (sw > 0.002) {
      this.sidePhase = (this.sidePhase + dt / SIDE_T) % 1;
      const a = 0.35 * SIDE_S * sw, bias = 0.04 * sw, L = 0.78;
      const footD = (ph: number) => {
        const q = ((ph % 1) + 1) % 1;
        if (q < 0.3) { const u = q / 0.3; return { d: -a + 2 * a * ease(u), lift: Math.sin(Math.PI * u) }; }
        return { d: a - 2 * a * ((q - 0.3) / 0.7), lift: 0 };
      };
      const s = this.sideDir; // +1 왼쪽으로 (왼발이 먼저)
      const lead = s > 0 ? 'left' : 'right', trail = s > 0 ? 'right' : 'left';
      for (const [leg, ph, b] of [[lead, this.sidePhase, bias], [trail, this.sidePhase + 0.5, -bias]] as const) {
        const f = footD(ph);
        const ox = s * (f.d + b); // 발이 엉덩이 기준 옆(+x=왼쪽)으로 벗어난 거리
        const ang = Math.atan2(ox, L) / D2R;
        const lift = f.lift * sw;
        add(`${leg}UpperLeg`, -18 * lift, 0, ang); add(`${leg}LowerLeg`, 36 * lift, 0, 0); add(`${leg}Foot`, -18 * lift, 0, -ang);
      }
      add('hips', 0, 0, -2.5 * s * sw * Math.sin(this.sidePhase * Math.PI * 2)); add('spine', 0, 0, 1.5 * s * sw * Math.sin(this.sidePhase * Math.PI * 2));
    }

    // ── 호흡: 말할 때는 더 빠르고 얕게
    // 숨찬 정도(뛴 뒤)만큼 호흡이 빠르고 깊어짐 (어깨가 들썩임) — 서서히 가라앉음
    const exh = this.exertion;
    const breathRate = 0.26 + ws * 0.08 + exh * 0.45 + this.noises.breath.at(t) * 0.03;
    this.breathPhase = (this.breathPhase + dt * breathRate) % 1;
    const br = Math.sin(this.breathPhase * Math.PI * 2) * (1 + exh * 1.6);
    add('chest', -1.3 * br, 0, 0); add('spine', -0.5 * br, 0, 0);
    add('leftShoulder', 0, 0, 0.9 * br); add('rightShoulder', 0, 0, -0.9 * br);
    add('leftUpperArm', 0, 0, 0.6 * br); add('rightUpperArm', 0, 0, -0.6 * br);
    // 말하기 직전 들숨: 0.35초에 걸쳐 들이쉬고, 말이 시작되면(또는 1초 뒤) 0.3초에 걸쳐 풀림
    this.inhaleMouth = 0;
    if (this.inhaleT >= 0) {
      this.inhaleT += dt;
      const it = this.inhaleT, rise = ease(Math.min(1, it / 0.35));
      if (this.talkW > 0.5 && it > 0.15 && it < 0.9) this.inhaleT = Math.max(it, 0.9); // 말이 시작됨 → 풀기 시작
      const fall = it < 0.9 ? 1 : 1 - ease(Math.min(1, (it - 0.9) / 0.3));
      const e = rise * fall * this.inhaleAmp;
      add('chest', -3.2 * e, 0, 0); add('spine', -1.2 * e, 0, 0); add('neck', -1 * e, 0, 0); add('head', -1.8 * e, 0, 0);
      add('leftShoulder', 0, 0, 2.6 * e); add('rightShoulder', 0, 0, -2.6 * e);
      this.inhaleMouth = 0.13 * e * (1 - this.talkW);
      if (it > 1.2) this.inhaleT = -1;
    }

    // ── 체중 이동 (짝다리) + 몸 흔들림
    // 자세 가중치 (서기 ↔ 앉기·눕기 …)
    if (!(this.postureGoal in this.postureW)) this.postureW[this.postureGoal] = 0; // 목표 자세도 가중치 목록에 (매 프레임 Set을 만들지 않게)
    for (const k of Object.keys(this.postureW) as Posture[]) {
      if (k === 'stand') continue;
      const vel = this.postureVel[k] ?? (this.postureVel[k] = { v: 0 });
      this.postureW[k] = clamp01(smoothDamp(this.postureW[k] ?? 0, this.postureGoal === k ? 1 : 0, vel, this.postureSpeed, dt));
    }
    const off = this.offStand;
    const aw = this.act && !this.act.upper ? this.act.w : 0;
    const still = (1 - ww) * (1 - sw) * (1 - off) * (1 - aw); // 걷거나 앉아 있을 때·동작 중에는 제자리 흔들림·짝다리 없음
    const st = this.stance * still;
    // 실제 사람 모션캡처의 미세 움직임이 있으면 손으로 만든 흔들림은 절반으로 (겹치면 과해짐)
    const mocap = this.idleLayer?.ready ? 1 : 0;
    this.idleLayer?.apply(dt, still * (0.75 - 0.15 * ws), add);
    const sway = this.noises.sway.at(t) * still * (1 - 0.5 * mocap), swayY = this.noises.swayY.at(t) * still * (1 - 0.5 * mocap);
    add('hips', 0, 2.2 * swayY + 3 * st, 1.4 * sway + 2.6 * st);
    add('spine', 0, -1 * swayY - 1.2 * st, -0.9 * sway - 2.2 * st);
    add('chest', 0, -0.6 * swayY, -0.4 * sway - 0.8 * st);
    add('head', 0, 0, 0.8 * st);
    add('leftUpperLeg', 0, 0, -1.2 * sway - 2.4 * st); add('rightUpperLeg', 0, 0, -1.2 * sway - 2.4 * st);
    if (still > 0.01) add(st > 0 ? 'rightLowerLeg' : 'leftLowerLeg', 5 * Math.abs(st), 0, 0); // 쉬는 다리 무릎 살짝 굽힘
    const arm = this.noises.arm.at(t);
    add('leftLowerArm', 0, -2 * arm, 0); add('rightLowerArm', 0, 2 * this.noises.arm.at(t + 7), 0);

    // ── 몸 전체 자세: 다리·몸통을 그 자세로 (팔은 쉬는 자세 그대로 → 제스처·손에 든 것이 위에 덮음)
    for (const [k, wgt] of Object.entries(this.postureW) as [Posture, number][]) {
      if (k !== 'stand' && wgt > 0.001) blend(POSTURES[k as Exclude<Posture, 'stand'>].pose, wgt);
    }

    // ── 머리 미세 움직임 (말할 때 더 큼)
    const hAmp = 1 + ws * 1.3;
    add('head', 1.5 * this.noises.hx.at(t) * hAmp, 2.6 * this.noises.hy.at(t) * hAmp, 1.5 * this.noises.hz.at(t) * hAmp);
    add('neck', 0.6 * this.noises.hx.at(t + 3), 1 * this.noises.hy.at(t + 3), 0);

    // ── 상태별 자세
    add('spine', 2.5 * wl, 0, 0); add('neck', 2.5 * wl, 0, 0); add('head', 2 * wl, 0, 4.5 * this.listenSide * wl);
    add('head', -4 * wt, 5 * this.thinkSide * wt, 3 * this.thinkSide * wt); add('neck', -1.5 * wt, 2 * this.thinkSide * wt, 0);

    // ── 말하기: 음절 강세마다 고개 끄덕임 충격 + 가끔 손 비트 제스처
    const sp = inp.speech;
    if (sp && ws > 0.05) {
      if (sp.onset) {
        this.headImpulseV += rand(14, 28) * sp.energy;
        if (Math.random() < 0.1 && !this.gestures.some((a) => ARM_GESTURES.has(a.g))) this.gesture(pick(['beatL', 'beatR', 'beatR', 'beatBoth'] as Gesture[]));
      }
      add('head', 2.8 * sp.energy * ws, 0, 0);
    }
    // 스프링으로 충격을 부드럽게 (반암시적 오일러, 안정)
    this.headImpulseV += (-this.headImpulse * 90 - this.headImpulseV * 14) * dt;
    this.headImpulse += this.headImpulseV * dt;
    add('head', this.headImpulse, 0, 0); add('neck', this.headImpulse * 0.3, 0, 0);

    // ── 듣기 반응: 사용자 말의 구(句) 경계마다 운율을 보고 반응
    this.nodCooldown -= dt;
    if (inp.userActive) {
      const pr = inp.userProsody;
      const talking = pr ? pr.voiced : inp.userLevel > 0.018;
      if (talking) {
        this.userTalk += dt;
        this.userQuiet = 0;
        if (pr?.pitch) { this.pitchTrail.push(pr.pitch); if (this.pitchTrail.length > 40) this.pitchTrail.shift(); }
        this.userExcite += ((pr && pr.meanPitch && pr.pitch > pr.meanPitch * 1.18 && pr.energy > 0.45 ? 1 : 0) - this.userExcite) * Math.min(1, dt * 1.5);
      } else {
        this.userQuiet += dt;
        if (this.userTalk > 0.7 && this.userQuiet > 0.2 && this.userQuiet < 0.5 && this.nodCooldown <= 0) {
          const trail = this.pitchTrail;
          const tail = trail.slice(-6), head = trail.slice(0, Math.max(1, trail.length - 6));
          const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
          const rising = tail.length >= 3 && avg(tail) > avg(head) * 1.12;
          if (rising) { if (Math.random() < 0.55) this.gesture('tilt'); }
          else if (Math.random() < 0.6) this.gesture(Math.random() < 0.75 ? 'smallNod' : 'nod');
          if (Math.random() < 0.35) this.startBlink();
          this.nodCooldown = rand(1.2, 2.4);
          this.userTalk = 0;
          this.pitchTrail = [];
        }
      }
    } else { this.userTalk = 0; this.userQuiet = 0; this.pitchTrail = []; this.userExcite *= Math.exp(-dt); }

    // ── 웹캠 표정 미러링 기록 (0.6초 늦게 따라 함: 사람의 무의식적 모방 지연)
    const face = inp.userFace;
    this.faceHist.push({ t, smile: face?.present ? face.smile : 0, surprise: face?.present ? face.surprise : 0, frown: face?.present ? face.frown : 0 });
    while (this.faceHist.length && this.faceHist[0].t < t - 0.6) this.faceHist.shift();

    // ── 제스처
    const expr: ExprMap = {};
    const ex = (k: string, v: number) => { expr[k] = (expr[k] || 0) + v; };
    let gz = { x: 0, y: 0, w: 0 };
    let hipsDy = 0;
    const ctx: Ctx = { add, blend, expr, gaze: (x, y, w) => { if (w > gz.w) gz = { x, y, w }; }, hips: (dy) => { hipsDy += dy; } };
    for (const a of this.gestures) {
      a.t += dt;
      // 이번 한 번의 크기: 관절 각도는 그만큼, 팔 자세는 작게 할 때만 덜 섞음 (정해진 자세를 넘어 꺾지 않게)
      const k = a.amp;
      gesturePose(a, k === 1 ? ctx : { ...ctx, add: (bn, x, y, z) => add(bn, x * k, y * k, z * k), blend: (tg, e) => blend(tg, e * Math.min(1, k)) });
      const e = envelope(Math.min(1, a.t / a.dur), 0.25, 0.3);
      if (e > 0) add('head', a.jit[0] * e, a.jit[1] * e, a.jit[2] * e);
    }
    this.gestures = this.gestures.filter((a) => a.t < a.dur);
    this.gazeOverride = gz;

    // ── 손에 든 것: 제스처·걷기 팔 흔들림보다 우선 (0.5초에 걸쳐 들어 올리고 내림)
    for (const side of ['left', 'right'] as const) {
      const hd = this.holds[side];
      hd.w = smoothDamp(hd.w, hd.kind ? 1 : 0, hd.vel, 0.28, dt);
      const kind = hd.kind ?? hd.last;
      if (!kind || hd.w < 0.002) continue;
      let ap = ARM[kind];
      if (kind === 'fan') {
        const f = Math.sin(t * Math.PI * 2 * 3.2);
        ap = { ...ap, hand: [ap.hand[0] + 6 * f, ap.hand[1] + 22 * f, ap.hand[2]] };
        ex('relaxed', 0);
      }
      blend(armBones(HOLD_SIDE[kind] === side ? side : side, ap), ease(hd.w));
      // 폰 든 손의 미세한 떨림 (화면이 같이 흔들림)
      if (kind === 'phoneFront' || kind === 'phoneRear') {
        const n1 = this.noises.hx.at(t * 3.1 + 11), n2 = this.noises.hy.at(t * 2.7 + 5);
        add(`${side}UpperArm`, 0.9 * n1 * hd.w, 0.7 * n2 * hd.w, 0);
        add(`${side}Hand`, 1.6 * n2 * hd.w, 0, 1.2 * n1 * hd.w);
      }
      // 후면 카메라로 보여줄 때는 폰 화면을 내려다봄
      if (kind === 'phoneRear') { add('head', 16 * hd.w, -6 * hd.w, 0); add('neck', 6 * hd.w, 0, 0); }
    }

    // ── 시선 (머리가 눈을 늦게 따라감)
    this.updateGaze(dt);
    add('head', -this.headGaze.y * 22, this.headGaze.x * 30, 0);
    add('neck', -this.headGaze.y * 8, this.headGaze.x * 10, 0);

    // ── 최종 필터 후 적용: 모든 관절이 임계 감쇠 스프링을 거쳐 부드럽게 따라간다
    const h = this.vrm.humanoid;
    for (const [bone, v] of Object.entries(pose)) {
      let f = this.filt[bone];
      if (!f) f = this.filt[bone] = { v: [v[0], v[1], v[2]], vel: [{ v: 0 }, { v: 0 }, { v: 0 }] };
      const legLike = bone === 'hips' || bone === 'spine' || bone === 'chest' || bone.includes('Leg') || bone.includes('Foot') || bone.includes('Arm');
      const base = bone === 'head' || bone === 'neck' ? 0.07 : bone.includes('Hand') || bone.includes('Lower') ? 0.08 : 0.1;
      const st2 = legLike ? base + (0.025 - base) * Math.max(ww, aw) : base; // 걸을 땐 모션캡처를 거의 그대로
      for (let i = 0; i < 3; i++) f.v[i] = smoothDamp(f.v[i], v[i], f.vel[i], st2, dt);
      const node = h.getNormalizedBoneNode(bone as any);
      if (node) node.rotation.set(f.v[0] * D2R, f.v[1] * D2R, f.v[2] * D2R);
    }
    // ── 동작 재생: 필터를 거친 자세 위에 쿼터니언으로 섞음 (구르기·옆돌기처럼 크게 도는 동작도 깨지지 않게)
    let actHipsY = 0;
    const A = this.act;
    if (A) {
      A.t += dt * A.rate;
      A.elapsed += dt * A.rate;
      const dur = A.clip.dur;
      // 지금까지 몸이 옮겨 간 만큼을 기준으로 삼고, 새 구간의 시작점에서 다시 잼 (반복해도 제자리로 튀지 않게)
      const rebase = (t0: number) => {
        if (this.actionRoot) A.base = { ...this.actionRoot };
        const r0 = sampleLib(A.clip, t0, A.mirror, new Map());
        A.r0 = { x: r0.x, z: r0.z, yaw: r0.yaw };
      };
      const snapshot = () => { A.fadeQ = new Map([...this.actQ].map(([k, q]) => [k, q.clone()])); A.fadeT = 0; };
      if (!A.ending) {
        if (A.loop) {
          // 반복 동작이 한 바퀴 돌 때
          const ci = Math.floor(A.t / dur);
          if (ci !== A.cycle) { A.cycle = ci; rebase(ci * dur); }
          if (A.limit > 0 && A.elapsed >= A.limit) A.ending = true;
        } else if (A.t >= A.segEnd) {
          // 한 번짜리: 남은 횟수만큼 다시 (앞 자세에서 이어서), 다 했으면 끝
          if (A.repeats > 0) { A.repeats--; snapshot(); A.t = A.from; rebase(A.from); } else A.ending = true;
        }
      }
      A.w = clamp01(smoothDamp(A.w, A.ending ? 0 : 1, A.vel, A.ending ? 0.22 : 0.18, dt));
      const r = sampleLib(A.clip, A.t, A.mirror, this.actQ);
      if (!A.upper) {
        const { x: x0, z: z0, yaw: y0 } = A.r0, dx = r.x - x0, dz = r.z - z0, c = Math.cos(y0), s = Math.sin(y0);
        const k = Math.max(1, A.amp);
        const lx = (dx * c - dz * s) * k, lz = (dx * s + dz * c) * k;
        const bb = A.base, cb = Math.cos(bb.yaw), sb = Math.sin(bb.yaw);
        this.actionRoot = { x: bb.x + lx * cb + lz * sb, z: bb.z - lx * sb + lz * cb, yaw: bb.yaw + (r.yaw - y0) };
      }
      // 크기: 살짝이면 덜 섞고, 크게면 높이·이동만 키움 (관절을 과하게 꺾지 않게)
      const w = ease(A.w) * Math.min(1, A.amp);
      if (A.fadeQ) { A.fadeT += dt; if (A.fadeT >= 0.2) A.fadeQ = null; }
      const fq = A.fadeQ, fk = fq ? ease(Math.min(1, A.fadeT / 0.2)) : 1;
      for (const [bone, q] of this.actQ) {
        if (A.mask.has(bone)) continue;
        const node = h.getNormalizedBoneNode(bone as any);
        if (!node) continue;
        const from = fq?.get(bone);
        const target = from ? from.clone().slerp(q, fk) : q;
        node.quaternion.slerp(target, bone === 'head' || bone === 'neck' ? w * 0.9 : w);
      }
      if (this.hipsRest && !A.upper) actHipsY = (r.h - A.clip.h.hipH) * THREE.MathUtils.clamp(this.modelHipY / A.clip.h.hipH, 0.6, 1.4) * ease(A.w) * A.amp;
      if (A.ending && A.w < 0.01) { const done = A.onDone; this.act = null; this.actionRoot = null; done?.(); }
    }
    // 걸을 때 엉덩이 출렁임 (위아래·좌우) + 점프 등 제스처의 위아래 이동
    const hipsNode = h.getNormalizedBoneNode('hips');
    if (hipsNode && !this.hipsRest) this.hipsRest = hipsNode.position.clone();
    this.extraHipsY = hipsDy + actHipsY;
    if (this.hipsRest && hipsNode) hipsNode.position.copy(this.hipsRest).addScaledVector(this.hipsOff, ww * this.legScale).setY(hipsNode.position.y + this.extraHipsY);
    if (hipsNode) this.solveGround(hipsNode, off);
    // 손 위치 목표가 있으면 팔을 IK로 (폰을 위로·아래로·가까이 등) — 장면이 맡았으면 거기서
    this.lastDt = dt;
    if (!this.externalArmIK) this.solveArms();

    this.updateFace(dt, inp, expr, wl, wt);
  }

  /**
   * 앉기·눕기 등: 몸에서 가장 낮은 곳이 땅(발밑 높이 = 캐릭터 루트 높이)에 닿도록 엉덩이를 내리고,
   * 발(또는 무릎)이 원래 서 있던 자리에 머물도록 엉덩이를 수평으로 옮긴다. 벤치에 앉을 땐 엉덩이가 앉는 면에.
   */
  private solveGround(hipsNode: THREE.Object3D, w: number) {
    const h = this.vrm.humanoid;
    const root = this.vrm.scene;
    const P = (b: string) => h.getNormalizedBoneNode(b as any)?.getWorldPosition(new THREE.Vector3()) ?? null;
    hipsNode.updateWorldMatrix(true, true);
    // 처음 한 번: 서 있을 때 발목·발끝 높이 (발 두께로 씀)
    if (!this.contactRest.leftFoot && w < 0.01) {
      for (const b of ['leftFoot', 'rightFoot', 'leftToes', 'rightToes']) { const p = P(b); if (p) this.contactRest[b] = Math.max(0.015, p.y - root.position.y); }
      if (!this.contactRest.leftToes) { this.contactRest.leftToes = this.contactRest.rightToes = 0.03; }
    }
    if (w < 0.002 || !this.contactRest.leftFoot) { this.groundShift.set(0, 0, 0); return; }
    const ground = root.position.y;
    // 가장 낮은 곳: 딱 min으로 고르면 닿는 곳이 바뀌는 순간(발끝 → 무릎 → 엉덩이) 몸이 꺾이듯 튐 → 낮은 곳들의 부드러운 최솟값
    const ys: number[] = [];
    for (const [b, r0] of CONTACTS) {
      const p = P(b);
      if (!p) continue;
      const r = r0 === -1 ? this.contactRest[b] ?? 0.08 : r0 === -2 ? this.contactRest[b] ?? 0.03 : r0;
      ys.push(p.y - r);
    }
    const m = Math.min(...ys), K = 0.012;
    let sw = 0, sy = 0;
    for (const y of ys) { const wgt = Math.exp(-(y - m) / K); sw += wgt; sy += y * wgt; }
    const low = sy / sw;
    const shift = new THREE.Vector3(0, ground - low, 0);
    // 벤치: 엉덩이를 앉는 면 위에 (발은 땅에서 뜨지 않을 만큼만)
    const sitW = this.postureW.sit ?? 0;
    if (this.seatY != null && sitW > 0.01) {
      const hp = P('hips')!;
      const onSeat = this.seatY + 0.1 - hp.y;
      shift.y = shift.y + (Math.max(onSeat, shift.y) - shift.y) * ease(sitW * 1.2);
    }
    // 수평: 발(무릎)이 루트 자리에 머물게
    let anchorW = 0;
    const anchor = new THREE.Vector3();
    for (const [k, wgt] of Object.entries(this.postureW) as [Posture, number][]) {
      if (k === 'stand' || wgt < 0.001) continue;
      const a = POSTURES[k as Exclude<Posture, 'stand'>].anchor;
      if (a === 'none') continue;
      const pts = a === 'feet' ? [P('leftFoot'), P('rightFoot')] : [P('leftLowerLeg'), P('rightLowerLeg')];
      if (!pts[0] || !pts[1]) continue;
      const c = pts[0].add(pts[1]).multiplyScalar(0.5);
      anchor.addScaledVector(c, wgt);
      anchorW += wgt;
    }
    if (anchorW > 0.001) {
      anchor.divideScalar(anchorW);
      const want = root.localToWorld(new THREE.Vector3(0, 0, 0));
      shift.x += (want.x - anchor.x) * ease(anchorW);
      shift.z += (want.z - anchor.z) * ease(anchorW);
    }
    // min(1, w·1.5)는 w=2/3에서 꺾여 일어설 때 엉덩이가 덜컥함 → 끝이 부드러운 곡선으로
    shift.multiplyScalar(ease(w * 1.5));
    this.groundShift.copy(shift);
    const parent = hipsNode.parent!;
    const wp = hipsNode.getWorldPosition(new THREE.Vector3()).add(shift);
    hipsNode.position.copy(parent.worldToLocal(wp));
    hipsNode.updateWorldMatrix(false, true);
  }

  /** 두 관절 IK: 어깨-팔꿈치-손목. 팔꿈치는 pole 쪽으로 굽힘. w로 FK 자세와 섞음 */
  private applyArmIK(side: 'left' | 'right', w: number) {
    const tgt = this.armTarget[side];
    if (!tgt || w < 0.01) return;
    const h = this.vrm.humanoid;
    const ua = h.getNormalizedBoneNode(`${side}UpperArm` as any), la = h.getNormalizedBoneNode(`${side}LowerArm` as any), hd = h.getNormalizedBoneNode(`${side}Hand` as any);
    if (!ua || !la || !hd || !ua.parent) return;
    ua.updateWorldMatrix(true, true);
    const S = ua.getWorldPosition(new THREE.Vector3()), E = la.getWorldPosition(new THREE.Vector3()), W = hd.getWorldPosition(new THREE.Vector3());
    const a = S.distanceTo(E), b = E.distanceTo(W);
    const toT = tgt.t.clone().sub(S);
    // 팔 길이 끝(다 편 팔)에서는 거리가 조금만 변해도 팔꿈치 각도가 크게 변해 팔이 툭 튐 →
    // 90%를 넘으면 부드럽게 눌러 99.5%에 점점 가까워지게 (딱 자르지 않음)
    const L = a + b, k0 = 0.9 * L, kMax = 0.995 * L;
    const raw = toT.length();
    const d = raw <= k0 ? Math.max(raw, Math.abs(a - b) + 0.01) : k0 + (kMax - k0) * Math.tanh((raw - k0) / (kMax - k0));
    const u = toT.normalize();
    const T = S.clone().addScaledVector(u, d);
    const cosA = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
    const sinA = Math.sqrt(1 - cosA * cosA);
    const pv = tgt.pole.clone().sub(S);
    const perp = pv.sub(u.clone().multiplyScalar(pv.dot(u)));
    if (perp.lengthSq() < 1e-8) perp.set(0, -1, 0);
    perp.normalize();
    const Enew = S.clone().addScaledVector(u, a * cosA).addScaledVector(perp, a * sinA);
    const rotateTo = (node: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) => {
      const dq = new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
      const world = dq.multiply(node.getWorldQuaternion(new THREE.Quaternion()));
      const local = node.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world);
      node.quaternion.slerp(local, w);
      node.updateWorldMatrix(false, true);
    };
    rotateTo(ua, E.clone().sub(S), Enew.clone().sub(S));
    const E2 = la.getWorldPosition(new THREE.Vector3()), W2 = hd.getWorldPosition(new THREE.Vector3());
    rotateTo(la, W2.sub(E2), T.clone().sub(E2));
  }

  private updateGaze(dt: number) {
    this.avert -= dt;
    this.nextSaccade -= dt;
    this.mutualHold -= dt;
    if (this.nextSaccade <= 0) {
      const thinking = this.state === 'thinking' && this.mutualHold <= 0;
      if (thinking) this.gazeGoal.set(rand(0.22, 0.38) * this.thinkSide, rand(0.12, 0.28));
      else if (this.avert <= 0) {
        // 대부분은 상대 눈 근처를 보며 작게 움직이고, 가끔(말할 때 더 자주) 시선을 살짝 돌린다
        // 영상통화 통계: 듣는 사람은 상대 얼굴을 70~75% 보고, 말하는 사람은 생각을 꺼낼 때 시선을 더 자주 돌린다 (40~60%만 상대를 봄)
        //  상대를 똑바로 봐야 하는 순간(말을 넘겨줄 때·상대가 말을 맺을 때)엔 돌리지 않음
        const away = this.mutualHold <= 0 && Math.random() < (this.state === 'speaking' ? 0.3 : 0.07);
        this.gazeGoal.set(away ? rand(-0.28, 0.28) : rand(-0.04, 0.04), away ? rand(-0.12, 0.08) : rand(-0.03, 0.035));
        if (away) this.avert = rand(0.5, 1.1);
      }
      const jump = this.gazeGoal.distanceTo(this.gazeCur);
      if (jump > 0.15 && Math.random() < 0.5) this.startBlink();
      this.nextSaccade = thinking ? rand(0.7, 1.6) : rand(0.4, 2.4);
    }
    if (this.avert <= 0 && (this.state !== 'thinking' || this.mutualHold > 0) && this.gazeGoal.length() > 0.12) this.gazeGoal.multiplyScalar(0.2);
    // 제스처가 시선을 정하면 그쪽으로 (딴 데 보기, 수줍게 시선 피하기)
    const o = this.gazeOverride;
    const goalX = this.gazeGoal.x + (o.x - this.gazeGoal.x) * o.w;
    const goalY = this.gazeGoal.y + (o.y - this.gazeGoal.y) * o.w;
    // 눈: 단속 운동으로 빠르게
    const k = Math.min(1, dt * 20);
    this.gazeCur.x += (goalX - this.gazeCur.x) * k;
    this.gazeCur.y += (goalY - this.gazeCur.y) * k;
    // 머리: 시선 방향의 일부만, 0.3초 늦게 (큰 시선 이동일수록 머리가 더 따라감)
    const far = Math.min(1, Math.hypot(goalX, goalY) / 0.3);
    this.headGaze.x = smoothDamp(this.headGaze.x, goalX * (0.25 + 0.35 * far), this.headGazeVel[0], 0.32, dt);
    this.headGaze.y = smoothDamp(this.headGaze.y, goalY * (0.2 + 0.3 * far), this.headGazeVel[1], 0.32, dt);
    // 카메라 기준 평면에서 오프셋 → 월드 좌표 타깃
    const cam = this.camera;
    const head = this.vrm.humanoid.getRawBoneNode('head');
    const { headPos, camPos, right, up } = this.gzv;
    head?.getWorldPosition(headPos);
    camPos.setFromMatrixPosition(cam.matrixWorld);
    const dist = camPos.distanceTo(headPos);
    right.setFromMatrixColumn(cam.matrixWorld, 0);
    up.setFromMatrixColumn(cam.matrixWorld, 1);
    this.gazeTarget.position.copy(camPos)
      .addScaledVector(right, this.gazeCur.x * dist)
      .addScaledVector(up, this.gazeCur.y * dist);
    this.gazeTarget.updateMatrixWorld();
  }

  private startBlink() {
    if (this.blinkT >= 0 || this.blinkPause > 0) return;
    this.blinkT = 0;
    this.doubleBlink = Math.random() < 0.18;
  }

  private updateFace(dt: number, inp: BehaviorInputs, gestureExpr: ExprMap, wl: number, wt: number) {
    const em = this.vrm.expressionManager;
    if (!em) return;

    // 깜빡임
    this.nextBlink -= dt;
    if (this.nextBlink <= 0) { this.startBlink(); this.nextBlink = rand(2, 5.5) * (this.state === 'speaking' ? 0.8 : 1); }
    let blink = 0;
    if (this.blinkPause > 0) {
      this.blinkPause -= dt;
      if (this.blinkPause <= 0) this.blinkT = 0;
    } else if (this.blinkT >= 0) {
      this.blinkT += dt;
      const b = this.blinkT;
      blink = b < 0.06 ? b / 0.06 : b < 0.1 ? 1 : b < 0.22 ? 1 - (b - 0.1) / 0.12 : 0;
      if (b >= 0.22) {
        this.blinkT = -1;
        if (this.doubleBlink) { this.doubleBlink = false; this.blinkPause = 0.09; }
      }
    }

    // 감정: 유지 후 서서히 감소
    const e = this.emotion;
    if (e.hold > 0) e.hold -= dt; else e.intensity *= Math.exp(-dt / 2.5);
    const target: Record<string, number> = { happy: 0, sad: 0, angry: 0, surprised: 0, relaxed: 0 };
    if (e.name !== 'neutral') target[e.name] = e.intensity;
    // 바탕 기분 (속마음)
    if (this.mood.name !== 'neutral') target[this.mood.name] = Math.max(target[this.mood.name], this.mood.level);
    // 기본: 옅은 미소 + 미세한 변화, 들을 때 조금 더 따뜻하게
    target.relaxed = Math.max(target.relaxed, 0.1 + 0.05 * this.noises.smile.at(this.t) + 0.12 * wl);
    if (wt > 0.3) target.relaxed *= 0.6;
    const extra: Record<string, number> = {};
    for (const [k, v] of Object.entries(gestureExpr)) {
      if (k in target) target[k] = Math.min(1, (target[k] || 0) + (v || 0));
      else extra[k] = v || 0;
    }
    // 사용자 표정 미러링 (0.6초 전 표정을 절반 세기로)
    const past = this.faceHist[0];
    if (past) {
      target.happy = Math.max(target.happy, 0.55 * past.smile);
      target.surprised = Math.max(target.surprised, 0.35 * past.surprise);
      if (past.frown > 0.4 && this.state !== 'speaking') target.sad = Math.max(target.sad, 0.25 * past.frown);
    }
    target.happy = Math.max(target.happy, 0.3 * this.userExcite);
    const strongest = Math.max(target.happy, target.sad, target.angry, target.surprised);
    if (strongest > 0.2) target.relaxed *= 0.3;

    // 표정 전환: 올라올 때 0.25초, 풀릴 때 0.5초 정도의 부드러운 가감속 (사람 얼굴 근육 속도)
    for (const [k, v] of Object.entries(target)) {
      const cur = this.exprCur[k] ?? 0;
      const vel = this.exprVel[k] || (this.exprVel[k] = { v: 0 });
      const nv = smoothDamp(cur, v, vel, v > cur ? 0.22 : 0.45, dt);
      this.exprCur[k] = clamp01(nv);
    }
    // 말하는 정도: 소리가 나면 바로 1, 음절 사이 틈(0.35초)은 유지, 말이 끝나면 천천히 0
    const voiced = (inp.speech?.energy || 0) > 0.1;
    if (voiced) this.talkHold = 0.35; else this.talkHold -= dt;
    const talkGoal = this.talkHold > 0 ? 1 : 0;
    this.talkW += (talkGoal - this.talkW) * Math.min(1, dt * (talkGoal > this.talkW ? 14 : 4));
    this.faceSplit.apply(em, this.exprCur, this.talkW);
    // 얼굴의 운율: 감정과 따로 움직이는 눈썹 — 강세 들썩임 + 안쓰러움 + 아주 작은 흔들림 (얼굴이 굳어 보이지 않게)
    let browUp = 0;
    if (this.browT >= 0) {
      this.browT += dt;
      const p = this.browT / this.browDur;
      browUp = p >= 1 ? 0 : this.browAmp * Math.sin(Math.PI * Math.min(1, p * 1.25)) * (p > 0.8 ? (1 - p) / 0.2 : 1);
      if (p >= 1) this.browT = -1;
    }
    this.concernCur += (this.concern - this.concernCur) * Math.min(1, dt * (this.concern > this.concernCur ? 2.5 : 0.6));
    // 안쓰러움은 늘 서서히 풀림: 듣는 중엔 아주 천천히(반감 25초), 내가 말하면서 6초, 둘 다 조용하면 3초
    this.concern *= Math.pow(0.5, dt / (this.state === 'listening' ? 25 : this.state === 'speaking' ? 6 : 3));
    const drift = 0.05 * Math.max(0, this.noises.brow.at(this.t));
    this.browCur += (browUp - this.browCur) * Math.min(1, dt * 30);
    // 놀람·슬픔 표정에 이미 같은 눈썹 모프가 들어 있음 → 그만큼 빼서 두 번 더해지지 않게
    const up = Math.max(0, this.browCur + drift * (1 - this.concernCur) - (this.exprCur.surprised || 0));
    const worry = Math.max(0, this.concernCur * 0.55 - (this.exprCur.sad || 0));
    this.faceSplit.brow(em, up, worry);
    // 하품 등 제스처가 눈을 감기면 깜빡임과 합침
    const eyeClose = Math.max(blink, extra.blink || 0);
    em.setValue('blink', clamp01(eyeClose * (1 - 0.5 * (this.exprCur.happy || 0))));
    // 윙크 (한쪽 눈)
    for (const k of ['blinkLeft', 'blinkRight'] as const) if (em.getExpression(k)) em.setValue(k, clamp01(extra[k] || 0));

    // 입모양
    const v = inp.speech?.v;
    const mouthScale = this.faceSplit.mouthScale(this.exprCur.happy || 0);
    // 소리 없이 웃을 때(웃음 몸짓만) 입이 "하·하·하" 박자로 벌어짐 — 웃음소리가 나는 동안엔 실제 소리가 입을 움직임
    const laughMouth = (extra.laughMouth || 0) * (1 - this.talkW);
    em.setValue('aa', clamp01((v?.aa || 0) * mouthScale + (extra.aa || 0) + laughMouth + this.inhaleMouth));
    em.setValue('ih', clamp01((v?.ih || 0) * mouthScale));
    em.setValue('ou', clamp01((v?.ou || 0) * mouthScale));
    em.setValue('ee', clamp01((v?.ee || 0) * mouthScale));
    em.setValue('oh', clamp01((v?.oh || 0) * mouthScale));
  }
}
