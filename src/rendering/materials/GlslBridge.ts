// GLSL 주입 → TSL 다리 (SPEC §10.3 이식의 일반 길): onBeforeCompile 로 GLSL 을 끼워 넣던 MeshStandardMaterial 을
//  그 GLSL 그대로 TSL 로 옮겨 WebGPU 에서 같은 그림을 냄. 손으로 옮긴 TSL 사본은 원본(Codex·월드 세션이 계속 고치는 GLSL)과 어긋나므로,
//  큰 모듈(외관·주거·단지 등)은 이 다리가 '지금 GLSL' 을 읽어 TSL 로 바꿈 — 원본이 바뀌면 다음 읽기 때 자동으로 따라감.
//  방법:
//   1) 재질의 onBeforeCompile 을 '합성 셰이더' (three 표준 재질의 조명 전 단계만 흉내 낸 GLSL, 같은 #include 표지) 에 돌림
//   2) 남은 #include 를 다리 판 GLSL 로 채움 (map·color·roughness·metalness·normal·emissive·ao)
//   3) three 공식 GLSL→TSL 변환기(examples/jsm/transpiler)로 TSL 코드를 만들고 평가
//   4) 결과(색·거칠기·금속도·법선·발광·AO·버림)를 노드 재질의 colorNode 등에 연결. 조명·그림자·안개는 three TSL 이 맡음
//  한계: 조명 뒤 단계(outgoingLight·gl_FragColor 직접 쓰기)는 옮기지 않음 → 그런 재질은 손 이식 (water 등). INV-4: 변환은 재질을 처음 만들 때 한 번.
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import Transpiler from 'three/examples/jsm/transpiler/Transpiler.js';
import GLSLDecoder from 'three/examples/jsm/transpiler/GLSLDecoder.js';
import TSLEncoder from 'three/examples/jsm/transpiler/TSLEncoder.js';
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
import { copyLegacy } from './copyLegacy';

type N = Node;
type AnyRec = Record<string, unknown>;

// ── 합성 셰이더 (three 표준 재질 GLSL 의 표지 순서를 그대로)
export const BRIDGE_VERT = `#include <common>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
void main() {
#include <uv_vertex>
#include <color_vertex>
#include <beginnormal_vertex>
#include <defaultnormal_vertex>
#include <normal_vertex>
#include <begin_vertex>
#include <project_vertex>
#include <worldpos_vertex>
#include <shadowmap_vertex>
#include <fog_vertex>
bridgeTransformed = transformed;
}`;
export const BRIDGE_FRAG = `#include <common>
#include <uv_pars_fragment>
#include <color_pars_fragment>
#include <map_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <shadowmap_pars_fragment>
#include <lights_pars_begin>
void main() {
vec4 diffuseColor = vec4( diffuse, opacity );
vec3 totalEmissiveRadiance = emissive;
#include <map_fragment>
#include <color_fragment>
#include <alphamap_fragment>
#include <alphatest_fragment>
#include <roughnessmap_fragment>
#include <metalnessmap_fragment>
#include <normal_fragment_begin>
#include <normal_fragment_maps>
#include <emissivemap_fragment>
#include <aomap_fragment>
#include <lights_fragment_begin>
#include <lights_fragment_end>
#include <opaque_fragment>
#include <dithering_fragment>
bridgeColor = diffuseColor; bridgeRough = roughnessFactor; bridgeMetal = metalnessFactor; bridgeNormal = normal; bridgeEmissive = totalEmissiveRadiance; bridgeAO = ambientOcclusion;
}`;

// 다리 판 표준 조각 (three ShaderChunk 의 같은 이름 조각과 같은 셈, 조명 전 단계만)
const CHUNK: Record<string, string> = {
  common: `float saturate1( float a ) { return clamp( a, 0.0, 1.0 ); }
vec3 inverseTransformDirection( in vec3 dir, in mat4 matrix ) { return normalize( ( vec4( dir, 0.0 ) * matrix ).xyz ); }
vec3 transformDirection( in vec3 dir, in mat4 matrix ) { return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz ); }
float pow2( const in float x ) { return x * x; }
float max3( const in vec3 v ) { return max( max( v.x, v.y ), v.z ); }
float luminance( const in vec3 rgb ) { return dot( rgb, vec3( 0.2126, 0.7152, 0.0722 ) ); }
vec3 bridgeTransformed; vec4 gl_Position; vec4 bridgeColor; float bridgeRough; float bridgeMetal; vec3 bridgeNormal; vec3 bridgeEmissive; float bridgeAO;`,
  uv_pars_vertex: '', uv_pars_fragment: '', color_pars_vertex: '', color_pars_fragment: '', fog_pars_vertex: '', shadowmap_pars_vertex: '',
  map_pars_fragment: '', bumpmap_pars_fragment: '', normalmap_pars_fragment: '', shadowmap_pars_fragment: '', lights_pars_begin: '',
  // 정점: UV 는 표준 채널 (텍스처 변환 행렬은 다리에서 1 로 — 월드 UV 고리는 바로 vMapUv 등을 씀)
  uv_vertex: `#ifdef USE_MAP
vMapUv = uv;
#endif
#ifdef USE_NORMALMAP
vNormalMapUv = uv;
#endif
#ifdef USE_ROUGHNESSMAP
vRoughnessMapUv = uv;
#endif
#ifdef USE_METALNESSMAP
vMetalnessMapUv = uv;
#endif
#ifdef USE_AOMAP
vAoMapUv = uv;
#endif
#ifdef USE_EMISSIVEMAP
vEmissiveMapUv = uv;
#endif`,
  color_vertex: `#ifdef USE_COLOR
vColor = color;
#endif`,
  beginnormal_vertex: 'vec3 objectNormal = vec3( normal );',
  defaultnormal_vertex: 'vec3 transformedNormal = normalMatrix * objectNormal;',
  normal_vertex: 'vNormal = normalize( transformedNormal );',
  begin_vertex: 'vec3 transformed = vec3( position );',
  project_vertex: 'vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 ); gl_Position = projectionMatrix * mvPosition;',
  worldpos_vertex: 'vec4 worldPosition = modelMatrix * vec4( transformed, 1.0 );',
  shadowmap_vertex: '', fog_vertex: '',
  map_fragment: `#ifdef USE_MAP
diffuseColor *= texture2D( map, vMapUv );
#endif`,
  color_fragment: `#ifdef USE_COLOR
diffuseColor.rgb *= vColor;
#endif`,
  alphamap_fragment: '', alphatest_fragment: '',
  roughnessmap_fragment: `float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
roughnessFactor *= texture2D( roughnessMap, vRoughnessMapUv ).g;
#endif`,
  metalnessmap_fragment: `float metalnessFactor = metalness;
#ifdef USE_METALNESSMAP
metalnessFactor *= texture2D( metalnessMap, vMetalnessMapUv ).b;
#endif`,
  normal_fragment_begin: `vec3 normal = normalize( vNormal ) * faceDirection;
vec3 nonPerturbedNormal = normal;`,
  // 법선 지도: three 와 같은 미분 기반 접공간 (perturbNormal2Arb)
  normal_fragment_maps: `#ifdef USE_NORMALMAP
vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
mapN.xy *= normalScale;
vec3 bq0 = dFdx( -vViewPosition ); vec3 bq1 = dFdy( -vViewPosition );
vec2 bst0 = dFdx( vNormalMapUv ); vec2 bst1 = dFdy( vNormalMapUv );
vec3 bN = normal;
vec3 bq1perp = cross( bq1, bN ); vec3 bq0perp = cross( bN, bq0 );
vec3 bT = bq1perp * bst0.x + bq0perp * bst1.x; vec3 bB = bq1perp * bst0.y + bq0perp * bst1.y;
float bdet = max( dot( bT, bT ), dot( bB, bB ) );
float bscale = ( bdet == 0.0 ) ? 0.0 : inversesqrt( bdet );
mat3 tbn = mat3( bT * bscale, bB * bscale, bN );
normal = normalize( tbn * mapN );
#endif`,
  emissivemap_fragment: `#ifdef USE_EMISSIVEMAP
totalEmissiveRadiance *= texture2D( emissiveMap, vEmissiveMapUv ).rgb;
#endif`,
  aomap_fragment: `float ambientOcclusion = 1.0;
#ifdef USE_AOMAP
ambientOcclusion = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
#endif`,
  lights_fragment_begin: '', lights_fragment_end: '', opaque_fragment: '', dithering_fragment: '',
};
const STD_VARYINGS = `varying vec2 vMapUv; varying vec2 vNormalMapUv; varying vec2 vRoughnessMapUv; varying vec2 vMetalnessMapUv; varying vec2 vAoMapUv; varying vec2 vEmissiveMapUv; varying vec3 vColor; varying vec3 vNormal; varying vec3 vViewPosition;`;
// 조명 뒤를 건드리는 표지: 이 표지 뒤에 코드가 붙어 있으면 다리로 옮길 수 없음 (손 이식)
const POST_LIGHT = ['lights_fragment_begin', 'lights_fragment_end', 'opaque_fragment', 'dithering_fragment'];

/** 프로그램마다 한 번 변환 (같은 GLSL → 같은 TSL 함수 모음) */
const transpiled = new Map<string, (scope: AnyRec) => AnyRec>();
export const bridgeStats = { ok: 0, failed: 0, cached: 0, unsupported: 0, errors: [] as string[] };

/** 변환기 출력 손질: 모든 지역 변수 var (변환기가 변경을 놓치는 경우), main 은 펼침 (전역 property 접근), uniform·varying·attribute 는 다리가 줌 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
class BridgeEncoder extends (TSLEncoder as any) {
  constructor() { super(); (this as unknown as { iife: boolean }).iife = true; }
  emitUniform(node: { name: string; type: string }) { (this as unknown as { global: Set<string> }).global.add(node.name); return `const ${node.name} = __U( '${node.name}', '${node.type}' )`; }
  emitVarying(node: { name: string; type: string }) { return `const ${node.name} = __V( '${node.type}', '${node.name}' )`; }
  emitVariables(node: AnyRec, isRoot = true) {
    // 함수 안의 지역 선언은 언제나 var (전역 = property 는 그대로)
    if (isRoot && (node as { parent?: AnyRec }).parent && !(node as { parent: { isProgram?: boolean } }).parent.isProgram && (node as { value?: unknown }).value) (node as { needsToVar: boolean }).needsToVar = true;
    return (TSLEncoder.prototype as unknown as { emitVariables(n: AnyRec, r: boolean): string }).emitVariables.call(this, node, isRoot);
  }
  emitFunction(node: AnyRec & { name: string; layout?: boolean }) {
    if (node.name === 'main') node.layout = false;   // 펼친 main: 전역 property 가 같은 함수 안
    return (TSLEncoder.prototype as unknown as { emitFunction(n: AnyRec): string }).emitFunction.call(this, node);
  }
}

/** #include 표지 펼치기 + attribute 줄 걷어 내기 */
function expand(src: string, attrs: Map<string, string>) {
  let s = src.replace(/#include\s*<(\w+)>/g, (_, name: string) => CHUNK[name] ?? '');
  s = s.replace(/^\s*attribute\s+(\w+)\s+(\w+)\s*;/gm, (_m, type: string, name: string) => { attrs.set(name, type); return ''; });
  s = s.replace(/\b(highp|mediump|lowp)\s+/g, '');
  s = s.replace(/\bprecision\s+\w+\s+\w+\s*;/g, '');
  return s;
}

/** 표준 재질이 켜는 #define (three WebGLProgram 과 같은 이름) */
function featureDefines(m: THREE.MeshStandardMaterial, extra: AnyRec) {
  const d: string[] = [];
  const on = (k: string, v: unknown) => { if (v) d.push(`#define ${k}`); };
  on('USE_MAP', m.map); on('USE_NORMALMAP', m.normalMap); on('USE_NORMALMAP_TANGENTSPACE', m.normalMap); on('USE_ROUGHNESSMAP', m.roughnessMap);
  on('USE_METALNESSMAP', m.metalnessMap); on('USE_AOMAP', m.aoMap); on('USE_EMISSIVEMAP', m.emissiveMap); on('USE_COLOR', m.vertexColors);
  on('DOUBLE_SIDED', m.side === THREE.DoubleSide); on('FLIP_SIDED', m.side === THREE.BackSide); on('USE_SHADOWMAP', true); on('STANDARD', true);
  for (const [k, v] of Object.entries({ ...((m as unknown as { defines?: AnyRec }).defines ?? {}), ...extra })) d.push(v === '' || v === undefined ? `#define ${k}` : `#define ${k} ${v}`);
  return d.join('\n') + '\n';
}

/** 변환기로 GLSL → TSL 코드 → 평가 함수 */
function compile(glsl: string): (scope: AnyRec) => AnyRec {
  const hit = transpiled.get(glsl); if (hit) { bridgeStats.cached++; return hit; }
  const code = new (Transpiler as any)(new GLSLDecoder(), new BridgeEncoder()).parse(glsl)
    .replace(/^import .*$/gm, '').replace(/^\/\/ Three\.js Transpiler.*$/gm, '');
  const outs = ['main', 'bridgeColor', 'bridgeRough', 'bridgeMetal', 'bridgeNormal', 'bridgeEmissive', 'bridgeAO', 'bridgeTransformed'];
  const ret = `return { ${outs.map((o) => `${o}: typeof ${o} === 'undefined' ? undefined : ${o}`).join(', ')} };`;
  // eslint-disable-next-line no-new-func
  const f = new Function('__scope', `with (__scope) {\n${code}\n${ret}\n}`) as (scope: AnyRec) => AnyRec;
  transpiled.set(glsl, f);
  return f;
}

/** 평가 범위: TSL 함수 + GLSL 내장 이름(three 표준 uniform·attribute) + 다리 함수 */
function makeScope(legacy: THREE.MeshStandardMaterial, uniforms: AnyRec, attrs: Map<string, string>, varyings: Map<string, N>) {
  const T = TSL as unknown as AnyRec;
  const mref = (p: string, t: string) => T.materialReference && (T.materialReference as (p: string, t: string) => N)(p, t);
  const tex = (t: THREE.Texture | null | undefined) => (T.texture as (t: THREE.Texture) => N)(t ?? new THREE.Texture());
  const builtin: AnyRec = {
    position: T.positionGeometry, normal: T.normalGeometry, uv: (T.uv as () => N)(), color: (T.vertexColor as () => N)(),
    modelMatrix: T.modelWorldMatrix, viewMatrix: T.cameraViewMatrix, projectionMatrix: T.cameraProjectionMatrix, modelViewMatrix: T.modelViewMatrix,
    normalMatrix: T.modelNormalMatrix, cameraPosition: T.cameraPosition, isOrthographic: (T.bool as (b: boolean) => N)(false),
    instanceMatrix: instanceMatrixNode(), faceDirection: T.faceDirection, gl_FragCoord: T.screenCoordinate, gl_FrontFacing: T.frontFacing,
    diffuse: mref('color', 'color'), opacity: mref('opacity', 'float'), roughness: mref('roughness', 'float'), metalness: mref('metalness', 'float'),
    emissive: (mref('emissive', 'color') as unknown as { mul(n: N): N }).mul(mref('emissiveIntensity', 'float') as N), normalScale: mref('normalScale', 'vec2'), aoMapIntensity: mref('aoMapIntensity', 'float'),
    map: tex(legacy.map), normalMap: tex(legacy.normalMap), roughnessMap: tex(legacy.roughnessMap), metalnessMap: tex(legacy.metalnessMap), aoMap: tex(legacy.aoMap), emissiveMap: tex(legacy.emissiveMap),
    inversesqrt: T.inverseSqrt, atan: T.atan, saturate: T.saturate, texture2D: T.texture,
  };
  for (const [name, type] of attrs) builtin[name] = (T.attribute as (n: string, t: string) => N)(name, type);
  const U = (name: string, type: string) => {
    const u = uniforms[name] as { value: unknown } | undefined;
    if (!u) { const b = builtin[name]; if (b) return b; throw new Error(`bridge: uniform ${name} (${type}) 없음`); }
    const v = u.value;
    if (v && (v as THREE.Texture).isTexture) { const n = tex(v as THREE.Texture) as unknown as N & { value: THREE.Texture; onRenderUpdate(f: () => void): void }; n.onRenderUpdate(() => { if (n.value !== u.value) n.value = u.value as THREE.Texture; }); return n; }
    const n = (T.uniform as (v: unknown, t?: string) => N & { onRenderUpdate(f: () => unknown): void })(typeof v === 'number' || typeof v === 'boolean' ? Number(v) : v, type === 'bool' ? 'float' : undefined);
    n.onRenderUpdate(() => (typeof u.value === 'boolean' ? Number(u.value) : u.value));
    return n;
  };
  const V = (type: string, name: string) => { let v = varyings.get(name); if (!v) { v = (T.varyingProperty as (t: string, n: string) => N)(type, name); varyings.set(name, v); } return v; };
  // 변환기(iife)는 'const { uv, Fn, … } = TSL;' 로 이름을 꺼냄 → GLSL 내장 이름(uv·position·modelMatrix …)은 다리 노드로, 나머지는 TSL
  const tslView = new Proxy({}, { get: (_t, k) => (typeof k === 'string' ? (k in builtin ? builtin[k] : T[k]) : undefined) });
  const scope: AnyRec = { __U: U, __V: V, TSL: tslView };
  return new Proxy(scope, {
    has: (_t, k) => typeof k === 'string' && (k in scope || k in builtin || k in T),
    get: (_t, k) => { if (typeof k !== 'string') return undefined; if (k in scope) return scope[k]; if (k in builtin) return builtin[k]; return T[k]; },
  });
}

/** 인스턴스 행렬 (WebGL 고리가 #ifdef USE_INSTANCING 으로 쓰던 것): 인스턴스 메시면 그 속성, 아니면 단위 행렬 */
function instanceMatrixNode(): N {
  const T = TSL as unknown as AnyRec;
  const NodeCls = (THREE as unknown as { Node: new (t: string) => N & { setup?: unknown } }).Node;
  class InstanceMatrixNode extends NodeCls {
    constructor() { super('mat4'); }
    setup(builder: { object: THREE.InstancedMesh }) {
      const o = builder.object;
      if (o?.isInstancedMesh && o.instanceMatrix) return (T.instancedBufferAttribute as (a: THREE.InstancedBufferAttribute, t: string) => N)(o.instanceMatrix as unknown as THREE.InstancedBufferAttribute, 'mat4');
      return (T.mat4 as (...a: number[]) => N)(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
    }
  }
  return new InstanceMatrixNode();
}

/** 시험용: onBeforeCompile 를 거친 GLSL 두 개 → 변환된 TSL 코드 글자 (평가 안 함) */
export function bridgeTranspileText(vs: string, fs: string, defines = '') {
  const attrs = new Map<string, string>();
  const v = defines + '#define USE_INSTANCING\n' + STD_VARYINGS + '\n' + expand(vs, attrs);
  const f = defines + STD_VARYINGS + '\n' + expand(fs, attrs);
  const tr = (g: string) => new (Transpiler as any)(new GLSLDecoder(), new BridgeEncoder()).parse(g);
  return { vs: tr(v), fs: tr(f), attrs: [...attrs] };
}

/**
 * 다리: legacy(표준 재질 + onBeforeCompile) → MeshStandardNodeMaterial. 실패하면 null (호출 쪽이 기본 변환으로)
 */
export function bridgeMaterial(legacy: THREE.Material): THREE.NodeMaterial | null {
  const lm = legacy as THREE.MeshStandardMaterial;
  if (!lm.isMeshStandardMaterial || typeof lm.onBeforeCompile !== 'function') return null;
  try {
    const sh = { uniforms: {} as AnyRec, vertexShader: BRIDGE_VERT, fragmentShader: BRIDGE_FRAG, defines: {} as AnyRec, shaderType: lm.type, shaderName: lm.type };
    lm.onBeforeCompile(sh as never, {} as never);
    for (const mark of POST_LIGHT) {
      const re = new RegExp(`#include <${mark}>\\s*\\S`);
      if (re.test(sh.fragmentShader) && !new RegExp(`#include <${mark}>\\s*(#include|bridgeColor)`).test(sh.fragmentShader)) { bridgeStats.unsupported++; throw new Error(`post-lighting hook after ${mark}`); }
    }
    const defs = featureDefines(lm, sh.defines);
    const attrs = new Map<string, string>();
    const vs = defs + '#define USE_INSTANCING\n' + STD_VARYINGS + '\n' + expand(sh.vertexShader, attrs);
    const fs = defs + STD_VARYINGS + '\n' + expand(sh.fragmentShader, attrs);
    const varyings = new Map<string, N>();
    const vEval = compile(vs)(makeScope(lm, sh.uniforms, attrs, varyings));
    const fEval = compile(fs)(makeScope(lm, sh.uniforms, attrs, varyings));
    const m = copyLegacy(new THREE.MeshStandardNodeMaterial(), legacy);
    const T = TSL as unknown as AnyRec;
    const Fn = T.Fn as (f: () => unknown) => () => N;
    const moved = /\btransformed\s*(\.[xyzw]+)?\s*[-+*/]?=(?!=)/.test(sh.vertexShader.replace(/vec3 transformed = vec3\( position \);/, ''));
    // 정점: varying 계산 (+ transformed 를 바꾼 고리면 그 위치)
    const vmain = vEval.main as () => void;
    m.positionNode = Fn(() => {
      vmain();
      // vViewPosition (three 표준 varying): 법선 지도 미분에 씀
      (varyings.get('vViewPosition') as unknown as { assign?(n: N): void } | undefined)?.assign?.((T.positionView as unknown as { negate(): N }).negate());
      return moved ? ((instanceMatrixNode() as unknown as { mul(n: N): { xyz: N } }).mul((T.vec4 as (a: N, b: number) => N)(vEval.bridgeTransformed as N, 1)).xyz) : T.positionLocal;
    })() as never;
    // 조각: main 한 번 (색 노드 안에서) → 나머지 노드는 그 결과 property 를 읽음
    const fmain = fEval.main as () => void;
    m.colorNode = Fn(() => { fmain(); return fEval.bridgeColor; })() as never;
    m.vertexColors = false;   // 정점색은 다리 GLSL 안에서 이미 곱함
    m.opacityNode = (T.float as (n: number) => N)(1) as never;   // 불투명도도 다리 색의 알파에 들어 있음
    m.roughnessNode = fEval.bridgeRough as never;
    m.metalnessNode = fEval.bridgeMetal as never;
    m.normalNode = fEval.bridgeNormal as never;
    m.emissiveNode = fEval.bridgeEmissive as never;
    m.aoNode = fEval.bridgeAO as never;
    bridgeStats.ok++;
    return m;
  } catch (e) {
    bridgeStats.failed++;
    if (bridgeStats.errors.length < 30) bridgeStats.errors.push(`${legacy.name || legacy.type}: ${String((e as Error)?.message ?? e).slice(0, 300)}`);
    return null;
  }
}
