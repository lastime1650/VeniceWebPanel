// The 3D character of the hands-free talk. It stands with a clear background in a small window over the other apps;
// the voice page says what is going on and how the mouth moves, the app passes it on (Figure.java).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { Behavior, type BehaviorInputs, type CharState, type Emotion } from '../character/behavior';
import type { LipSync } from '../character/lipSync';

const KEYS = ['aa', 'ih', 'ou', 'ee', 'oh'] as const;
const FRAME = 1000 / 30; // smooth enough for a small figure, and half the heat

/** The mouth as it is told, with the same face as LipSync. */
const mouth = {
  v: { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 }, energy: 0, onset: false, textDriven: false,
  goal: [0, 0, 0, 0, 0, 0], at: 0, rest: 0,
  update(dt: number) {
    if (performance.now() - this.at > 220) this.goal = [0, 0, 0, 0, 0, 0]; // nothing new: closed
    KEYS.forEach((k, i) => { this.v[k] += (this.goal[i] - this.v[k]) * Math.min(1, dt * 24); });
    const before = this.energy;
    this.energy += (this.goal[5] - this.energy) * Math.min(1, dt * 14);
    this.rest -= dt;
    this.onset = this.rest <= 0 && this.energy - before > 0.04 && this.energy > 0.35;
    if (this.onset) this.rest = 0.28;
  },
};
const inputs: BehaviorInputs = { speech: mouth as unknown as LipSync, userLevel: 0, userActive: false };

const note = document.getElementById('note')!;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, 1, 0.05, 30);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
renderer.setClearColor(0, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
scene.add(new THREE.HemisphereLight(0xfff4f8, 0x3a3150, 1.25));
const key = new THREE.DirectionalLight(0xffffff, 1.7), rim = new THREE.DirectionalLight(0xc4b5fd, 1.1);
key.position.set(0.8, 1.8, 2.2);
rim.position.set(-1.5, 2, -1.8);
scene.add(key, rim);

let vrm: VRM | null = null, body: Behavior | null = null, last = performance.now(), drawn = 0;

function frame() {
  const w = innerWidth, h = innerHeight;
  if (!w || !h) return;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (!vrm) return;
  // From the hair to the hips, whatever the figure's height; the arms need the width
  const head = vrm.humanoid.getRawBoneNode('head')!.getWorldPosition(new THREE.Vector3());
  const tall = head.y * 0.62, dist = Math.max(tall, (head.y * 0.5) / camera.aspect) / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const middle = head.y + head.y * 0.17 - tall / 2;
  camera.position.set(head.x, middle + 0.05, head.z + dist);
  camera.lookAt(head.x, middle, head.z);
}
addEventListener('resize', frame);

function loop(now: number) {
  requestAnimationFrame(loop);
  if (now - drawn < FRAME - 4) return;
  drawn = now;
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (!vrm || !body) return;
  mouth.update(dt);
  body.update(dt, inputs);
  vrm.update(dt);
  renderer.render(scene, camera);
}

async function load() {
  try {
    const loader = new GLTFLoader();
    loader.register((p) => new VRMLoaderPlugin(p));
    const gltf = await loader.loadAsync('/api/mobile/character', (e) => { if (e.total) note.textContent = `캐릭터를 불러오는 중 ${Math.round((e.loaded / e.total) * 100)}%`; });
    const v = gltf.userData.vrm as VRM | undefined;
    if (!v) throw new Error('VRM 파일이 아니에요.');
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    VRMUtils.rotateVRM0(v);
    v.scene.traverse((o) => { o.frustumCulled = false; });
    scene.add(v.scene);
    v.scene.updateMatrixWorld(true);
    vrm = v;
    frame();
    body = new Behavior(v, camera);
    scene.add(body.gazeTarget);
    body.setMood('relaxed', 0.2);
    body.update(0.016, inputs); // no T-pose in the first picture
    v.update(0.016);
    note.textContent = '';
    body.gesture('wave');
  } catch (e: any) { note.textContent = `캐릭터를 불러오지 못했어요. ${e?.message || e}`.slice(0, 160); }
}

const STATES: Record<string, CharState> = { hearing: 'listening', thinking: 'thinking', working: 'thinking', speaking: 'speaking' };
/** A face that fits the words; most sentences keep the calm one. */
function feeling(text: string): Emotion | '' {
  if (/못했|오류|실패|안 돼요|죄송|미안|아쉽/.test(text)) return 'sad';
  if (/축하|좋아요|잘됐|재밌|재미있|예쁘|멋지|반가|다행/.test(text)) return 'happy';
  if (/놀랍|대단|우와|와,/.test(text)) return 'surprised';
  return '';
}
let words = '';
(window as any).character = {
  state(phase: string, text: string, level: number) {
    body?.setState(STATES[phase] || 'idle');
    inputs.userActive = phase === 'hearing';
    inputs.userLevel = phase === 'hearing' ? level / 9 : 0;
    if (phase !== 'speaking' || text === words) return;
    words = text;
    const f = feeling(text);
    if (f) body?.setEmotion(f, 0.55, 3);
  },
  mouth(v: number[]) { mouth.goal = v; mouth.at = performance.now(); },
};
frame();
requestAnimationFrame(loop);
void load();
