// VRM 리깅 스튜디오 — three.js + @pixiv/three-vrm
// 휴머노이드 전 관절 / 표정 / 원시 모프 / 보조 본 / 시선을 미세 조정하고 키프레임 애니메이션으로 만든다.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { VRMAnimationLoaderPlugin, VRMLookAtQuaternionProxy, createVRMAnimationClip } from '@pixiv/three-vrm-animation';

const MODEL_URL = 'https://pixiv.github.io/three-vrm/packages/three-vrm/examples/models/VRM1_Constraint_Twist_Sample.vrm';
const SAMPLE_VRMA_URL = 'https://pixiv.github.io/three-vrm/packages/three-vrm-animation/examples/models/test.vrma';

const $ = (id) => document.getElementById(id);
const D2R = THREE.MathUtils.DEG2RAD;
const R2D = THREE.MathUtils.RAD2DEG;
const AX = ['x', 'y', 'z'];

// ───────────────────────── 본 목록 / 한글 이름 ─────────────────────────
function fingers(s) {
  const r = [s + 'ThumbMetacarpal', s + 'ThumbProximal', s + 'ThumbDistal'];
  for (const f of ['Index', 'Middle', 'Ring', 'Little']) for (const p of ['Proximal', 'Intermediate', 'Distal']) r.push(s + f + p);
  return r;
}
const BONE_GROUPS = [
  ['몸통', ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head']],
  ['얼굴', ['leftEye', 'rightEye', 'jaw']],
  ['왼팔', ['leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand']],
  ['오른팔', ['rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand']],
  ['왼다리', ['leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes']],
  ['오른다리', ['rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes']],
  ['왼손가락', fingers('left')],
  ['오른손가락', fingers('right')],
];
const ALL_BONES = BONE_GROUPS.flatMap(([, l]) => l);
const KO = {
  hips: '골반', spine: '척추', chest: '가슴', upperChest: '윗가슴', neck: '목', head: '머리', jaw: '턱',
  Shoulder: '어깨', UpperArm: '위팔', LowerArm: '아래팔', Hand: '손', UpperLeg: '허벅지', LowerLeg: '종아리',
  Foot: '발', Toes: '발가락', Eye: '눈', Thumb: '엄지', Index: '검지', Middle: '중지', Ring: '약지', Little: '새끼',
  Metacarpal: ' 손허리', Proximal: ' 첫마디', Intermediate: ' 중간마디', Distal: ' 끝마디',
};
function koName(n) {
  if (KO[n]) return KO[n];
  const m = n.match(/^(left|right)(.+)$/);
  if (!m) return n;
  let rest = m[2];
  let out = m[1] === 'left' ? '왼' : '오른';
  for (const k of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) if (rest.startsWith(k)) { out += KO[k]; rest = rest.slice(k.length); }
  out += KO[rest] ?? rest;
  return out;
}
const EXPR_KO = {
  neutral: '중립', happy: '기쁨', angry: '화남', sad: '슬픔', relaxed: '편안', surprised: '놀람',
  aa: '입 아', ih: '입 이', ou: '입 우', ee: '입 에', oh: '입 오',
  blink: '눈 감기', blinkLeft: '왼눈 감기', blinkRight: '오른눈 감기',
  lookUp: '시선 위', lookDown: '시선 아래', lookLeft: '시선 왼', lookRight: '시선 오른',
};

// ───────────────────────── 렌더러 / 씬 ─────────────────────────
const vp = $('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
vp.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2533);
const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 50);
camera.position.set(0, 1.3, 3.2);
scene.add(camera);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1, 0);
controls.enableDamping = true;
controls.update();

scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a99, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 1.8);
sun.position.set(1, 2.5, 2);
scene.add(sun);
scene.add(new THREE.GridHelper(4, 40, 0x5a5070, 0x3a3448));

function resize() {
  const w = vp.clientWidth, h = vp.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / Math.max(h, 1);
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(vp);
resize();

// 회전 기즈모
const gizmo = new TransformControls(camera, renderer.domElement);
gizmo.setMode('rotate');
gizmo.setSpace('local');
gizmo.setSize(0.7);
scene.add(gizmo.getHelper());
gizmo.addEventListener('dragging-changed', (e) => { controls.enabled = !e.value; if (e.value) pauseAnim(); });
gizmo.addEventListener('objectChange', () => refreshVisible(true));

// 관절 점
const jointGroup = new THREE.Group();
scene.add(jointGroup);
const jointGeo = new THREE.SphereGeometry(1, 12, 8);
const matJoint = new THREE.MeshBasicMaterial({ color: 0x7fd4ff, depthTest: false, transparent: true, opacity: 0.85 });
const matSel = new THREE.MeshBasicMaterial({ color: 0xff7fb0, depthTest: false });
const extraMarker = new THREE.Mesh(jointGeo, new THREE.MeshBasicMaterial({ color: 0xffd36b, depthTest: false }));
extraMarker.scale.setScalar(0.012);
extraMarker.renderOrder = 1000;
extraMarker.visible = false;
scene.add(extraMarker);

// 마우스 시선 타깃
const mouseTarget = new THREE.Object3D();
camera.add(mouseTarget);
const mouseNdc = new THREE.Vector2();

// ───────────────────────── 상태 ─────────────────────────
const loader = new GLTFLoader();
loader.register((p) => new VRMLoaderPlugin(p));
loader.register((p) => new VRMAnimationLoaderPlugin(p));

let vrm = null;
let savedLookAt = null, savedSpring = null;
let humanBones = [];          // {name, node(정규화), raw}
let hipsNode = null;
const hipsRest = new THREE.Vector3();
let exprNames = [];
let morphTargets = {};        // 모프 이름 → [{mesh, index}]
let morphNames = [];
let morphMeshes = [];
let extraBones = [];          // {key, bone, rest, driven}
const extraTouched = new Set();
let markers = [];             // {mesh, name, raw, finger}

const state = {
  expr: {}, morph: {}, extra: {}, look: [0, 0],
  autoBlink: true, gazeMode: 'mouse', physics: true,
  showJoints: true, showFingers: true, showGizmo: true,
};
let selected = null;          // {kind:'human'|'extra', name}
let lastVrma = null, mixer = null, vrmaAction = null;

const anim = { duration: 3, time: 0, playing: false, loop: true, ease: 'smooth', keys: [], sel: -1 };

// ───────────────────────── 유틸 / 슬라이더 ─────────────────────────
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const decimalsOf = (step) => Math.max(0, Math.ceil(-Math.log10(step)));
const rows = { bones: [], expr: [], morph: [], extra: [], gaze: [] };

function sliderRow(label, min, max, step, get, set, title) {
  const row = el('div', 'srow');
  const sp = el('span', null, label);
  sp.title = title || label;
  const r = el('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step;
  const n = el('input'); n.type = 'number'; n.min = min; n.max = max; n.step = step;
  const dec = decimalsOf(step);
  const show = (v) => { r.value = v; n.value = (+v).toFixed(dec); row.classList.toggle('nz', Math.abs(v) > 1e-6); };
  r.addEventListener('input', () => { pauseAnim(); set(+r.value); show(+r.value); });
  r.addEventListener('change', () => r.blur());
  n.addEventListener('change', () => { pauseAnim(); const v = THREE.MathUtils.clamp(+n.value || 0, min, max); set(v); show(v); });
  row.append(sp, r, n);
  row.refresh = () => { if (document.activeElement === r || document.activeElement === n) return; show(get()); };
  row.refresh();
  return row;
}

// 오일러 캐시: 슬라이더 조정 중 각도 표현이 뒤집히지 않도록 유지
const eulerCache = new WeakMap();
function boneEuler(node) {
  let c = eulerCache.get(node);
  if (!c || c.q.angleTo(node.quaternion) > 1e-6) {
    c = { e: new THREE.Euler().setFromQuaternion(node.quaternion, 'XYZ'), q: node.quaternion.clone() };
    eulerCache.set(node, c);
  }
  return c;
}
function setBoneAxis(node, i, deg) {
  const c = boneEuler(node);
  c.e[AX[i]] = deg * D2R;
  node.quaternion.setFromEuler(c.e);
  c.q.copy(node.quaternion);
}

// ───────────────────────── 모델 로드 ─────────────────────────
const statusEl = $('status');
function setStatus(t) { statusEl.style.display = t ? 'grid' : 'none'; statusEl.textContent = t || ''; }

function loadModel(url, done) {
  setStatus('모델 불러오는 중… 0%');
  loader.load(url, (gltf) => {
    const next = gltf.userData.vrm;
    if (!next) { setStatus('VRM 파일이 아니에요'); return; }
    onModel(gltf, next);
    setStatus('');
    done && done();
  }, (p) => { if (p.total) setStatus(`모델 불러오는 중… ${Math.round(p.loaded / p.total * 100)}%`); },
  (e) => { console.error(e); setStatus('불러오기 실패: ' + e.message); });
}

function onModel(gltf, next) {
  stopVrma();
  gizmo.detach();
  if (vrm) { scene.remove(vrm.scene); VRMUtils.deepDispose(vrm.scene); }
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(next);
  vrm = next;
  scene.add(vrm.scene);
  vrm.scene.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });

  savedLookAt = vrm.lookAt;
  savedSpring = vrm.springBoneManager;
  if (savedLookAt) {
    const proxy = new VRMLookAtQuaternionProxy(savedLookAt);
    proxy.name = 'lookAtQuaternionProxy';
    vrm.scene.add(proxy);
  }

  humanBones = ALL_BONES
    .map((name) => ({ name, node: vrm.humanoid.getNormalizedBoneNode(name), raw: vrm.humanoid.getRawBoneNode(name) }))
    .filter((b) => b.node && b.raw);
  hipsNode = vrm.humanoid.getNormalizedBoneNode('hips');
  hipsRest.copy(hipsNode.position);

  exprNames = vrm.expressionManager ? vrm.expressionManager.expressions.map((e) => e.expressionName) : [];
  state.expr = Object.fromEntries(exprNames.map((n) => [n, 0]));

  // 원시 모프 타깃 수집
  morphTargets = {}; morphMeshes = [];
  vrm.scene.traverse((o) => {
    if (!o.isMesh || !o.morphTargetDictionary) return;
    morphMeshes.push(o);
    for (const [name, index] of Object.entries(o.morphTargetDictionary)) (morphTargets[name] ||= []).push({ mesh: o, index });
  });
  morphNames = Object.keys(morphTargets);
  state.morph = {};

  // 휴머노이드 외 본 수집 (머리카락·치마·장신구·트위스트 본 등)
  const rawSet = new Set(humanBones.map((b) => b.raw));
  const driven = new Set();
  savedSpring?.joints.forEach((j) => driven.add(j.bone));
  vrm.nodeConstraintManager?.constraints.forEach((c) => driven.add(c.destination));
  extraBones = [];
  const seen = {};
  vrm.scene.traverse((o) => {
    if (!o.isBone || rawSet.has(o)) return;
    let key = o.name || 'bone';
    if (seen[key] != null) key += '#' + (++seen[key]); else seen[key] = 0;
    extraBones.push({ key, bone: o, rest: o.quaternion.clone(), driven: driven.has(o) });
  });
  state.extra = {};
  extraTouched.clear();

  buildMarkers();
  buildBoneList();
  buildExprList();
  buildMorphList();
  buildExtraList();
  buildGazeEditor();
  applyGazeMode();
  applyPhysics();

  const m = vrm.meta || {};
  $('modelInfo').textContent =
    `모델: ${m.name || m.title || '(이름 없음)'} · VRM ${m.metaVersion || '0.x'}\n` +
    `휴머노이드 관절 ${humanBones.length}개 · 표정 ${exprNames.length}개 · 모프 ${morphNames.length}개 · 보조 본 ${extraBones.length}개`;

  fitCamera('body');
  if (anim.keys.length) evaluate(anim.time); else loadPreset('idle');
  select('human', 'rightUpperArm');
}

function buildMarkers() {
  jointGroup.clear();
  markers = humanBones.map((b) => {
    const finger = /Thumb|Index|Middle|Ring|Little/.test(b.name);
    const mesh = new THREE.Mesh(jointGeo, matJoint);
    const base = finger ? 0.006 : /Eye/.test(b.name) ? 0.008 : 0.014;
    mesh.renderOrder = 999;
    jointGroup.add(mesh);
    return { mesh, name: b.name, raw: b.raw, finger, base };
  });
}

function fitCamera(which) {
  if (!vrm) return;
  const box = new THREE.Box3().setFromObject(vrm.scene);
  const h = box.max.y - box.min.y;
  const p = new THREE.Vector3();
  if (which === 'face') {
    vrm.humanoid.getRawBoneNode('head').getWorldPosition(p);
    p.y += h * 0.04;
    controls.target.copy(p);
    camera.position.set(p.x, p.y + 0.02, p.z + 0.6);
  } else if (which === 'hand') {
    vrm.humanoid.getRawBoneNode('rightHand').getWorldPosition(p);
    controls.target.copy(p);
    camera.position.set(p.x - 0.1, p.y + 0.15, p.z + 0.45);
  } else {
    controls.target.set(0, box.min.y + h * 0.52, 0);
    camera.position.set(0, box.min.y + h * 0.6, h * 1.75);
  }
  controls.update();
}

// ───────────────────────── 선택 / 관절 편집기 ─────────────────────────
let boneStep = 0.1;

function select(kind, name) {
  selected = { kind, name };
  if (kind === 'human') {
    const b = humanBones.find((x) => x.name === name);
    if (b && state.showGizmo) gizmo.attach(b.node); else gizmo.detach();
    gizmo.setMode('rotate');
    buildBoneEditor();
  } else {
    gizmo.detach();
    buildExtraEditor();
  }
  for (const m of markers) m.mesh.material = (kind === 'human' && m.name === name) ? matSel : matJoint;
  document.querySelectorAll('#boneList button').forEach((b) => b.classList.toggle('on', kind === 'human' && b.dataset.bone === name));
  document.querySelectorAll('#extraList button').forEach((b) => b.classList.toggle('on', kind === 'extra' && b.dataset.key === name));
}

function buildBoneEditor() {
  const ed = $('boneEditor');
  ed.innerHTML = '';
  rows.bones = [];
  if (!selected || selected.kind !== 'human') return;
  const b = humanBones.find((x) => x.name === selected.name);
  if (!b) return;

  const h = el('h3');
  h.append(el('span', null, `${koName(b.name)}  (${b.name})`));
  const right = el('span');
  const stepSel = el('select');
  for (const s of [1, 0.1, 0.01]) { const o = el('option', null, s + '°'); o.value = s; if (s === boneStep) o.selected = true; stepSel.append(o); }
  stepSel.onchange = () => { boneStep = +stepSel.value; buildBoneEditor(); };
  const reset = el('button', null, '초기화');
  reset.onclick = () => {
    pauseAnim();
    b.node.quaternion.identity();
    if (b.name === 'hips') hipsNode.position.copy(hipsRest);
    refreshVisible(true);
  };
  right.append(stepSel, ' ', reset);
  h.append(right);
  ed.append(h);

  ['X (앞뒤 숙임)', 'Y (비틀기)', 'Z (좌우 기울임)'].forEach((label, i) => {
    const r = sliderRow('회전 ' + label.slice(0, 1), -180, 180, boneStep,
      () => boneEuler(b.node).e[AX[i]] * R2D,
      (v) => setBoneAxis(b.node, i, v), label);
    rows.bones.push(r); ed.append(r);
  });
  if (b.name === 'hips') {
    ['X', 'Y', 'Z'].forEach((label, i) => {
      const r = sliderRow('위치 ' + label, -1, 1, 0.001,
        () => hipsNode.position[AX[i]] - hipsRest[AX[i]],
        (v) => { hipsNode.position[AX[i]] = hipsRest[AX[i]] + v; });
      rows.bones.push(r); ed.append(r);
    });
    const t = el('div', 'tools');
    const rot = el('button', null, '기즈모: 회전'), mov = el('button', null, '기즈모: 이동');
    rot.onclick = () => gizmo.setMode('rotate');
    mov.onclick = () => gizmo.setMode('translate');
    t.append(rot, mov);
    ed.append(t);
  }
  if (/Eye/.test(b.name) && state.gazeMode !== 'off') {
    ed.append(el('div', 'warn', '※ 시선 기능이 눈 관절을 덮어씁니다. 시선 탭에서 "끄기"를 고르면 직접 조정이 적용돼요.'));
  }
}

function buildBoneList() {
  const box = $('boneList');
  box.innerHTML = '';
  const present = new Set(humanBones.map((b) => b.name));
  for (const [group, list] of BONE_GROUPS) {
    const d = el('details');
    d.open = !/손가락|얼굴/.test(group);
    d.append(el('summary', null, `${group} (${list.filter((n) => present.has(n)).length})`));
    const wrap = el('div', 'blist');
    for (const n of list) {
      const btn = el('button', present.has(n) ? '' : 'missing', koName(n));
      btn.title = n;
      btn.dataset.bone = n;
      btn.onclick = () => select('human', n);
      wrap.append(btn);
    }
    d.append(wrap);
    box.append(d);
  }
}

function mirror(from, to) {
  pauseAnim();
  for (const b of humanBones) {
    if (!b.name.startsWith(from)) continue;
    const other = humanBones.find((x) => x.name === to + b.name.slice(from.length));
    if (!other) continue;
    // YZ 평면 대칭: x 성분 유지, y·z 부호 반전
    const q = b.node.quaternion;
    other.node.quaternion.set(q.x, -q.y, -q.z, q.w);
  }
  refreshVisible(true);
}

// ───────────────────────── 표정 / 모프 / 보조 본 / 시선 UI ─────────────────────────
function buildExprList() {
  const box = $('exprList');
  box.innerHTML = '';
  rows.expr = exprNames.map((n) => {
    const r = sliderRow(EXPR_KO[n] ? `${EXPR_KO[n]} (${n})` : n, 0, 1, 0.001, () => state.expr[n] || 0, (v) => { state.expr[n] = v; });
    box.append(r);
    return r;
  });
  if (!exprNames.length) box.append(el('p', 'note', '이 모델에는 표정 정의가 없어요.'));
}

function buildMorphList() {
  const box = $('morphList');
  box.innerHTML = '';
  rows.morph = morphNames.map((n) => {
    const r = sliderRow(n.replace(/^.*\./, ''), 0, 1, 0.001, () => state.morph[n] || 0, (v) => { state.morph[n] = v; }, `${n} · 메시 ${morphTargets[n].length}개`);
    r.dataset.name = n.toLowerCase();
    box.append(r);
    return r;
  });
  if (!morphNames.length) box.append(el('p', 'note', '이 모델에는 모프 타깃이 없어요.'));
  filterList($('morphSearch'), rows.morph);
}

function buildExtraList() {
  const box = $('extraList');
  box.innerHTML = '';
  const wrap = el('div', 'blist');
  for (const e of extraBones) {
    const btn = el('button', null, e.key + (e.driven ? ' ⚙' : ''));
    btn.title = e.driven ? '물리/컨스트레인트로 움직이는 본' : '정적 본';
    btn.dataset.key = e.key;
    btn.dataset.name = e.key.toLowerCase();
    btn.onclick = () => select('extra', e.key);
    wrap.append(btn);
  }
  box.append(wrap);
  if (!extraBones.length) box.append(el('p', 'note', '휴머노이드 외 본이 없어요.'));
  $('extraEditor').innerHTML = '';
}

function buildExtraEditor() {
  const ed = $('extraEditor');
  ed.innerHTML = '';
  rows.extra = [];
  const e = extraBones.find((x) => x.key === selected?.name);
  if (!e) return;
  const h = el('h3');
  h.append(el('span', null, e.key + (e.driven ? '  ⚙ 물리' : '')));
  const reset = el('button', null, '초기화');
  reset.onclick = () => { delete state.extra[e.key]; refreshVisible(true); };
  h.append(reset);
  ed.append(h);
  for (let i = 0; i < 3; i++) {
    const r = sliderRow('오프셋 ' + 'XYZ'[i], -180, 180, 0.1,
      () => state.extra[e.key]?.[i] || 0,
      (v) => { extraTouched.add(e); (state.extra[e.key] ||= [0, 0, 0])[i] = v; });
    rows.extra.push(r); ed.append(r);
  }
}

function buildGazeEditor() {
  const ed = $('gazeEditor');
  ed.innerHTML = '';
  ed.append(el('h3', null, '수동 시선 각도'));
  rows.gaze = [
    sliderRow('좌우 (yaw)', -60, 60, 0.1, () => state.look[0], (v) => { state.look[0] = v; }),
    sliderRow('상하 (pitch)', -40, 40, 0.1, () => state.look[1], (v) => { state.look[1] = v; }),
  ];
  ed.append(...rows.gaze, el('p', 'note', '"수동" 모드에서 적용되고 키프레임에도 저장됩니다.'));
  if (!savedLookAt) ed.append(el('div', 'warn', '이 모델에는 시선(lookAt) 설정이 없어요.'));
}

function filterList(input, list) {
  const q = input.value.trim().toLowerCase();
  for (const r of list) r.style.display = !q || r.dataset.name.includes(q) ? '' : 'none';
}

function applyGazeMode() {
  if (!vrm || !savedLookAt) return;
  const m = state.gazeMode;
  vrm.lookAt = m === 'off' ? null : savedLookAt;
  savedLookAt.autoUpdate = m === 'mouse' || m === 'camera';
  savedLookAt.target = m === 'mouse' ? mouseTarget : m === 'camera' ? camera : null;
  if (m === 'off') { savedLookAt.yaw = 0; savedLookAt.pitch = 0; }
  if (selected?.kind === 'human') buildBoneEditor();
}

function applyPhysics() {
  if (!vrm) return;
  vrm.springBoneManager = state.physics ? savedSpring : null;
  if (!state.physics) savedSpring?.reset();
}

// ───────────────────────── 키프레임 애니메이션 ─────────────────────────
function snapshot() {
  const bones = {};
  for (const b of humanBones) {
    const q = b.node.quaternion;
    if (1 - Math.abs(q.w) > 1e-7) bones[b.name] = q.toArray().map((v) => +v.toFixed(6));
  }
  const nz = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => Math.abs(v) > 1e-6));
  const extra = Object.fromEntries(Object.entries(state.extra).filter(([, v]) => v.some((x) => Math.abs(x) > 1e-6)).map(([k, v]) => [k, [...v]]));
  return {
    bones,
    hips: hipsNode ? hipsNode.position.clone().sub(hipsRest).toArray() : [0, 0, 0],
    expr: nz(state.expr), morph: nz(state.morph), extra, look: [...state.look],
  };
}

const qA = new THREE.Quaternion(), qB = new THREE.Quaternion();
function applyPose(a, b, k) {
  for (const h of humanBones) {
    a.bones[h.name] ? qA.fromArray(a.bones[h.name]) : qA.identity();
    b.bones[h.name] ? qB.fromArray(b.bones[h.name]) : qB.identity();
    h.node.quaternion.slerpQuaternions(qA, qB, k);
  }
  if (hipsNode) {
    const ha = a.hips || [0, 0, 0], hb = b.hips || [0, 0, 0];
    for (let i = 0; i < 3; i++) hipsNode.position[AX[i]] = hipsRest[AX[i]] + THREE.MathUtils.lerp(ha[i], hb[i], k);
  }
  const lerpMap = (ma = {}, mb = {}, names) => {
    const out = {};
    for (const n of names) { const v = THREE.MathUtils.lerp(ma[n] || 0, mb[n] || 0, k); if (v) out[n] = v; }
    return out;
  };
  state.expr = { ...Object.fromEntries(exprNames.map((n) => [n, 0])), ...lerpMap(a.expr, b.expr, exprNames) };
  state.morph = lerpMap(a.morph, b.morph, morphNames);
  const extraKeys = new Set([...Object.keys(a.extra || {}), ...Object.keys(b.extra || {})]);
  state.extra = {};
  for (const key of extraKeys) {
    const ea = a.extra?.[key] || [0, 0, 0], eb = b.extra?.[key] || [0, 0, 0];
    state.extra[key] = ea.map((v, i) => THREE.MathUtils.lerp(v, eb[i], k));
    const e = extraBones.find((x) => x.key === key);
    if (e) extraTouched.add(e);
  }
  const la = a.look || [0, 0], lb = b.look || [0, 0];
  state.look = [THREE.MathUtils.lerp(la[0], lb[0], k), THREE.MathUtils.lerp(la[1], lb[1], k)];
}

function evaluate(t) {
  const ks = anim.keys;
  if (!ks.length || !vrm) return;
  if (t <= ks[0].t) return applyPose(ks[0].pose, ks[0].pose, 0);
  const last = ks[ks.length - 1];
  if (t >= last.t) return applyPose(last.pose, last.pose, 0);
  let i = 0;
  while (ks[i + 1].t <= t) i++;
  let k = (t - ks[i].t) / (ks[i + 1].t - ks[i].t);
  if (anim.ease === 'smooth') k = k * k * (3 - 2 * k);
  else if (anim.ease === 'step') k = 0;
  applyPose(ks[i].pose, ks[i + 1].pose, k);
}

function addKey() {
  if (!vrm) return;
  const t = +anim.time.toFixed(3);
  const pose = snapshot();
  const idx = anim.keys.findIndex((k) => Math.abs(k.t - t) < 0.02);
  if (idx >= 0) { anim.keys[idx].pose = pose; anim.sel = idx; }
  else {
    anim.keys.push({ t, pose });
    anim.keys.sort((a, b) => a.t - b.t);
    anim.sel = anim.keys.findIndex((k) => k.t === t);
  }
  renderKeys();
}

function deleteKey() {
  let idx = anim.sel;
  if (idx < 0) idx = anim.keys.findIndex((k) => Math.abs(k.t - anim.time) < 0.02);
  if (idx < 0) return;
  anim.keys.splice(idx, 1);
  anim.sel = -1;
  renderKeys();
}

function jumpKey(dir) {
  const ks = anim.keys;
  if (!ks.length) return;
  const cand = dir > 0 ? ks.findIndex((k) => k.t > anim.time + 1e-3) : ks.map((k) => k.t < anim.time - 1e-3).lastIndexOf(true);
  if (cand >= 0) gotoKey(cand);
}

function gotoKey(i) {
  pauseAnim();
  anim.sel = i;
  setTime(anim.keys[i].t);
  renderKeys();
}

function setTime(t) {
  anim.time = THREE.MathUtils.clamp(t, 0, anim.duration);
  evaluate(anim.time);
  updateTimeUI();
  refreshVisible(true);
}

function renderKeys() {
  const box = $('keys');
  box.innerHTML = '';
  anim.keys.forEach((k, i) => {
    const d = el('i', i === anim.sel ? 'sel' : '');
    d.style.left = `${(k.t / anim.duration) * 100}%`;
    d.title = `${k.t.toFixed(2)}s`;
    d.onclick = () => gotoKey(i);
    box.append(d);
  });
}

function updateTimeUI() {
  $('timeLabel').textContent = `${anim.time.toFixed(2)} / ${anim.duration.toFixed(2)}s`;
  $('scrub').max = anim.duration;
  if (document.activeElement !== $('scrub')) $('scrub').value = anim.time;
  $('play').textContent = anim.playing ? '❚❚' : '▶';
}

function pauseAnim() {
  if (!anim.playing) return;
  anim.playing = false;
  updateTimeUI();
}

function setTimeline(data) {
  anim.duration = data.duration;
  anim.keys = data.keys.slice().sort((a, b) => a.t - b.t);
  if (data.ease) { anim.ease = data.ease; $('ease').value = data.ease; }
  anim.sel = -1;
  anim.time = 0;
  $('duration').value = anim.duration;
  renderKeys();
  evaluate(0);
  updateTimeUI();
  refreshVisible(true);
}

// ───────────────────────── 프리셋 ─────────────────────────
function P(bones = {}, expr = {}) {
  const out = {};
  for (const [n, e] of Object.entries(bones)) {
    out[n] = new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0] * D2R, e[1] * D2R, e[2] * D2R)).toArray();
  }
  return { bones: out, hips: [0, 0, 0], expr, morph: {}, extra: {}, look: [0, 0] };
}
function relaxedFingers() {
  const o = {};
  for (const s of ['left', 'right']) {
    const sign = s === 'left' ? -1 : 1;
    for (const f of ['Index', 'Middle', 'Ring', 'Little']) {
      o[`${s}${f}Proximal`] = [0, 0, sign * 12];
      o[`${s}${f}Intermediate`] = [0, 0, sign * 15];
      o[`${s}${f}Distal`] = [0, 0, sign * 8];
    }
  }
  return o;
}
const BASE = () => ({
  ...relaxedFingers(),
  leftUpperArm: [0, 0, -70], rightUpperArm: [0, 0, 70],
  leftLowerArm: [0, -15, 0], rightLowerArm: [0, 15, 0],
});
const PRESETS = {
  idle: () => ({ duration: 3, keys: [
    { t: 0, pose: P(BASE()) },
    { t: 1.5, pose: P({ ...BASE(), chest: [-2, 0, 0], spine: [1, 0, 1], head: [3, 0, 2],
      leftUpperArm: [0, 0, -67], rightUpperArm: [0, 0, 67] }) },
    { t: 3, pose: P(BASE()) },
  ] }),
  wave: () => {
    const up = (lower) => ({ ...BASE(), rightUpperArm: [0, 15, -10], rightLowerArm: [0, 0, lower], rightHand: [0, 0, 0], head: [0, 0, -6] });
    const ex = { happy: 0.85 };
    return { duration: 2, keys: [
      { t: 0, pose: P(BASE()) },
      { t: 0.4, pose: P(up(-70), ex) }, { t: 0.7, pose: P(up(-105), ex) }, { t: 1.0, pose: P(up(-70), ex) },
      { t: 1.3, pose: P(up(-105), ex) }, { t: 1.6, pose: P(up(-80), ex) },
      { t: 2, pose: P(BASE()) },
    ] };
  },
  nod: () => ({ duration: 1.6, keys: [
    { t: 0, pose: P(BASE(), { relaxed: 0.3 }) },
    { t: 0.4, pose: P({ ...BASE(), neck: [6, 0, 0], head: [16, 0, 0] }, { happy: 0.5 }) },
    { t: 0.8, pose: P(BASE(), { happy: 0.5 }) },
    { t: 1.2, pose: P({ ...BASE(), neck: [4, 0, 0], head: [12, 0, 0] }, { happy: 0.5 }) },
    { t: 1.6, pose: P(BASE(), { relaxed: 0.3 }) },
  ] }),
  wink: () => {
    const w = { ...BASE(), head: [0, 0, 8], neck: [0, 0, 3] };
    return { duration: 2, keys: [
      { t: 0, pose: P(BASE()) },
      { t: 0.3, pose: P(w, { blinkLeft: 1, happy: 0.6 }) },
      { t: 1.2, pose: P(w, { blinkLeft: 1, happy: 0.6 }) },
      { t: 1.6, pose: P(BASE()) },
      { t: 2, pose: P(BASE()) },
    ] };
  },
  talk: () => {
    const seq = ['aa', 'ih', 'ou', 'ee', 'oh', 'aa', 'ee', ''];
    return { duration: 2, keys: seq.map((v, i) => ({
      t: +(i * (2 / (seq.length - 1))).toFixed(3),
      pose: P({ ...BASE(), head: [0, (i % 2 ? 3 : -3), 0] }, v ? { [v]: 0.8, relaxed: 0.3 } : { relaxed: 0.3 }),
    })) };
  },
};
function loadPreset(name) {
  if (!PRESETS[name]) return;
  stopVrma();
  setTimeline(PRESETS[name]());
  anim.playing = true;
  updateTimeUI();
}

// ───────────────────────── VRMA 모션 ─────────────────────────
function playVrma(vrmAnimation) {
  if (!vrm) return;
  stopVrma();
  pauseAnim();
  lastVrma = vrmAnimation;
  mixer = new THREE.AnimationMixer(vrm.scene);
  vrmaAction = mixer.clipAction(createVRMAnimationClip(vrmAnimation, vrm));
  vrmaAction.play();
}
function stopVrma() {
  if (mixer && vrm) { mixer.stopAllAction(); mixer.uncacheRoot(vrm.scene); }
  mixer = null; vrmaAction = null;
}
function loadVrma(url) {
  setStatus('VRMA 모션 불러오는 중…');
  loader.load(url, (gltf) => {
    setStatus('');
    const a = gltf.userData.vrmAnimations?.[0];
    if (!a) { setStatus('VRMA 애니메이션을 찾지 못했어요'); return; }
    playVrma(a);
  }, undefined, (e) => setStatus('VRMA 불러오기 실패: ' + e.message));
}
// VRMA를 10fps 키프레임으로 변환해서 프레임별로 미세 수정 가능하게
function bakeVrma() {
  if (!lastVrma || !vrm) { alert('먼저 VRMA 모션을 불러오세요.'); return; }
  stopVrma();
  const clip = createVRMAnimationClip(lastVrma, vrm);
  const m = new THREE.AnimationMixer(vrm.scene);
  m.clipAction(clip).play();
  const fps = 10, keys = [];
  const n = Math.max(1, Math.round(clip.duration * fps));
  for (let i = 0; i <= n; i++) {
    const t = Math.min(i / fps, clip.duration - 1e-4);
    m.setTime(t);
    for (const e of exprNames) state.expr[e] = vrm.expressionManager.getValue(e) || 0;
    keys.push({ t: +(i / fps).toFixed(3), pose: snapshot() });
  }
  m.stopAllAction();
  m.uncacheRoot(vrm.scene);
  setTimeline({ duration: +(n / fps).toFixed(3), keys, ease: 'linear' });
  anim.playing = true;
  updateTimeUI();
}

// ───────────────────────── 프레임 루프 ─────────────────────────
const clock = new THREE.Clock();
let blinkNext = 2, blinkT = -1, lastRefresh = 0;
const tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpV = new THREE.Vector3();

function blinkValue(dt) {
  if (!state.autoBlink) return 0;
  blinkNext -= dt;
  if (blinkNext <= 0 && blinkT < 0) { blinkT = 0; blinkNext = 2 + Math.random() * 3; }
  if (blinkT < 0) return 0;
  blinkT += dt;
  const k = blinkT / 0.12;
  if (k >= 2) { blinkT = -1; return 0; }
  return k < 1 ? k : 2 - k;
}

function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = performance.now();

  if (vrm) {
    if (vrmaAction) mixer.update(dt);
    else if (anim.playing && anim.keys.length) {
      anim.time += dt;
      if (anim.time > anim.duration) {
        if (anim.loop) anim.time %= anim.duration;
        else { anim.time = anim.duration; anim.playing = false; }
      }
      evaluate(anim.time);
    }

    // 시선
    mouseTarget.position.set(mouseNdc.x * 1.2, mouseNdc.y * 0.8, -2);
    if (state.gazeMode === 'manual' && savedLookAt) { savedLookAt.yaw = state.look[0]; savedLookAt.pitch = state.look[1]; }

    // 표정
    const em = vrm.expressionManager;
    const blink = blinkValue(dt);
    if (em && !vrmaAction) {
      for (const n of exprNames) em.setValue(n, state.expr[n] || 0);
      if (blink && exprNames.includes('blink')) em.setValue('blink', Math.min(1, (state.expr.blink || 0) + blink));
    }

    // 모프는 매 프레임 0에서 시작 → 표정 적용 → 수동 모프 가산
    for (const m of morphMeshes) m.morphTargetInfluences.fill(0);
    for (const e of extraTouched) e.bone.quaternion.copy(e.rest);

    vrm.update(dt);

    for (const [n, v] of Object.entries(state.morph)) {
      if (!v) continue;
      for (const { mesh, index } of morphTargets[n]) mesh.morphTargetInfluences[index] = Math.min(1, mesh.morphTargetInfluences[index] + v);
    }
    for (const e of extraTouched) {
      const off = state.extra[e.key];
      if (!off) continue;
      tmpE.set(off[0] * D2R, off[1] * D2R, off[2] * D2R);
      e.bone.quaternion.multiply(tmpQ.setFromEuler(tmpE));
    }

    // 관절 점 위치 (카메라와 가까우면 점을 작게 해서 얼굴·손가락을 가리지 않게)
    for (const m of markers) {
      m.mesh.visible = state.showJoints && (!m.finger || state.showFingers);
      if (!m.mesh.visible) continue;
      m.raw.getWorldPosition(m.mesh.position);
      m.mesh.scale.setScalar(Math.min(m.base, m.mesh.position.distanceTo(camera.position) * m.base * 0.35));
    }
    const se = selected?.kind === 'extra' && extraBones.find((x) => x.key === selected.name);
    extraMarker.visible = !!se;
    if (se) se.bone.getWorldPosition(extraMarker.position);

    if ((anim.playing || vrmaAction) && now - lastRefresh > 100) { lastRefresh = now; refreshVisible(); updateTimeUI(); }
  }

  controls.update();
  renderer.render(scene, camera);
}

function refreshVisible(all) {
  const tab = document.querySelector('#tabs .on')?.dataset.tab;
  const list = all ? Object.values(rows).flat() : rows[tab === 'expr' ? 'expr' : tab === 'morph' ? 'morph' : tab === 'extra' ? 'extra' : tab === 'gaze' ? 'gaze' : 'bones'];
  for (const r of list) r.refresh();
  if (all || tab === 'bones') {
    const posed = new Set(humanBones.filter((b) => 1 - Math.abs(b.node.quaternion.w) > 1e-6).map((b) => b.name));
    document.querySelectorAll('#boneList button').forEach((b) => b.classList.toggle('posed', posed.has(b.dataset.bone)));
  }
}

// ───────────────────────── 이벤트 ─────────────────────────
$('tabs').addEventListener('click', (e) => {
  const t = e.target.dataset.tab;
  if (!t) return;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  document.querySelectorAll('.tab').forEach((s) => s.classList.toggle('on', s.id === 'tab-' + t));
  refreshVisible(true);
});

// 뷰포트에서 관절 점 클릭으로 선택
let downPos = null, downOnGizmo = false;
renderer.domElement.addEventListener('pointerdown', (e) => { downPos = [e.clientX, e.clientY]; downOnGizmo = gizmo.dragging; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downPos || downOnGizmo || Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) > 4) return;
  const rect = renderer.domElement.getBoundingClientRect();
  let best = null, bestD = 14;
  for (const m of markers) {
    if (!m.mesh.visible) continue;
    tmpV.copy(m.mesh.position).project(camera);
    const sx = (tmpV.x + 1) / 2 * rect.width, sy = (1 - tmpV.y) / 2 * rect.height;
    const d = Math.hypot(sx - (e.clientX - rect.left), sy - (e.clientY - rect.top));
    if (d < bestD) { bestD = d; best = m; }
  }
  if (best) {
    select('human', best.name);
    $('tabs').querySelector('[data-tab=bones]').click();
  }
});
addEventListener('pointermove', (e) => {
  const r = renderer.domElement.getBoundingClientRect();
  mouseNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
});

$('mirrorLR').onclick = () => mirror('left', 'right');
$('mirrorRL').onclick = () => mirror('right', 'left');
$('resetPose').onclick = () => {
  pauseAnim();
  for (const b of humanBones) b.node.quaternion.identity();
  if (hipsNode) hipsNode.position.copy(hipsRest);
  refreshVisible(true);
};
$('armsDown').onclick = () => { pauseAnim(); stopVrma(); const p = P(BASE()); applyPose(p, p, 0); refreshVisible(true); };
$('autoBlink').onchange = (e) => { state.autoBlink = e.target.checked; };
$('resetExpr').onclick = () => { for (const n of exprNames) state.expr[n] = 0; refreshVisible(true); };
$('resetMorph').onclick = () => { state.morph = {}; refreshVisible(true); };
$('morphSearch').oninput = (e) => filterList(e.target, rows.morph);
$('extraSearch').oninput = (e) => {
  const q = e.target.value.trim().toLowerCase();
  document.querySelectorAll('#extraList button').forEach((b) => { b.style.display = !q || b.dataset.name.includes(q) ? '' : 'none'; });
};
$('physics').onchange = (e) => { state.physics = e.target.checked; applyPhysics(); };
$('gazeMode').onchange = (e) => { state.gazeMode = e.target.value; applyGazeMode(); };
$('showJoints').onchange = (e) => { state.showJoints = e.target.checked; };
$('showFingers').onchange = (e) => { state.showFingers = e.target.checked; };
$('showGizmo').onchange = (e) => { state.showGizmo = e.target.checked; if (selected) select(selected.kind, selected.name); };
$('gizmoWorld').onchange = (e) => gizmo.setSpace(e.target.checked ? 'world' : 'local');
$('camFace').onclick = () => fitCamera('face');
$('camBody').onclick = () => fitCamera('body');
$('camHand').onclick = () => fitCamera('hand');
$('loadSampleVrma').onclick = () => loadVrma(SAMPLE_VRMA_URL);
$('stopVrma').onclick = () => { stopVrma(); evaluate(anim.time); };
$('bakeVrma').onclick = bakeVrma;

$('play').onclick = () => {
  if (vrmaAction) { stopVrma(); }
  if (!anim.keys.length) return;
  anim.playing = !anim.playing;
  if (anim.playing && anim.time >= anim.duration) anim.time = 0;
  updateTimeUI();
};
$('addKey').onclick = addKey;
$('delKey').onclick = deleteKey;
$('prevKey').onclick = () => jumpKey(-1);
$('nextKey').onclick = () => jumpKey(1);
$('clearKeys').onclick = () => { if (confirm('키프레임을 모두 지울까요?')) { anim.keys = []; anim.sel = -1; pauseAnim(); renderKeys(); } };
$('duration').onchange = (e) => {
  anim.duration = Math.max(0.1, +e.target.value || 1);
  anim.keys = anim.keys.filter((k) => k.t <= anim.duration + 1e-6);
  renderKeys(); setTime(anim.time);
};
$('loop').onchange = (e) => { anim.loop = e.target.checked; };
$('ease').onchange = (e) => { anim.ease = e.target.value; evaluate(anim.time); };
$('preset').onchange = (e) => { loadPreset(e.target.value); e.target.value = ''; };
$('scrub').addEventListener('input', (e) => { pauseAnim(); stopVrma(); anim.sel = -1; setTime(+e.target.value); renderKeys(); });
$('exportJson').onclick = () => {
  const blob = new Blob([JSON.stringify({ format: 'vrm-studio-timeline', duration: anim.duration, ease: anim.ease, keys: anim.keys }, null, 1)], { type: 'application/json' });
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'vrm-animation.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

addEventListener('keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range') return;
  if (e.code === 'Space') { e.preventDefault(); $('play').click(); }
  else if (e.key === 'k' || e.key === 'K') addKey();
  else if (e.key === 'Delete') deleteKey();
});

// 파일 드래그 앤 드롭
const dropEl = $('drop');
addEventListener('dragover', (e) => { e.preventDefault(); dropEl.style.display = 'grid'; });
addEventListener('dragleave', (e) => { if (e.target === dropEl) dropEl.style.display = 'none'; });
addEventListener('drop', async (e) => {
  e.preventDefault();
  dropEl.style.display = 'none';
  const file = e.dataTransfer.files[0];
  if (!file) return;
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'json') {
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.keys)) throw new Error('keys 배열이 없어요');
      stopVrma();
      setTimeline(data);
    } catch (err) { alert('JSON을 읽지 못했어요: ' + err.message); }
    return;
  }
  const url = URL.createObjectURL(file);
  if (ext === 'vrma') loadVrma(url);
  else loadModel(url, () => URL.revokeObjectURL(url));
});

updateTimeUI();
tick();
loadModel(MODEL_URL);
