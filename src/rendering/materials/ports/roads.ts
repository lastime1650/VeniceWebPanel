// 이식 1단계 (SPEC §10.3-1): roads.ts — 차도(roadMaterial: 띠·채움·교차로 지도·노후화), 보도(sidewalkMaterial), 보도블록(walk), 연석(curb), 다리 포장(deck), HD 도색(paint).
//  GLSL 원본을 같은 식으로 옮김 (map_fragment 뒤 diffuseColor 바꾸기 → colorNode, roughnessmap_fragment 뒤 → roughnessNode, aomap 세기 → aoNode).
//  월드 파일은 재질에 이름표만 닮: m.userData.port = { kind: 'road' | 'sidewalk' | 'walk' | 'curb' | 'deck' | 'paint', args }.
import * as THREE from 'three/webgpu';
import * as TSLMod from 'three/tsl';
// TSL 은 any 로: r187 TSL 타입이 연산 사슬(.y·.mul·overload)을 못 따라감 — r180·r187 두 타입 모두 초록 (2026-12-14 관문 1차 tsc 34건)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const {
  Fn, vec2, vec3, vec4, float, int, attribute, positionWorld, texture, uniform, mix, dot, abs, max, min, clamp, step, smoothstep, fract, floor, mod, exp, fwidth, select,
  Discard, If, Loop, Break, materialColor, materialReference, mat2, normalize, varying, modelWorldMatrix, normalGeometry, distance, vertexColor,
} = TSLMod as any;
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
import { registerPort, linkUniform, type PortInfo } from '../MaterialRegistry';
import { pbrNodeMaterial, copyLegacy, type PbrArgs } from './pbr';
import { hash127, noise127, band } from './tslCommon';

type N = Node;
// streetField.ts 상수 (LO·HI 는 모듈 안 상수라 여기 같은 값으로; 바뀌면 같이 바꿈)
const SF_N = 201, SF_SIZE = 200, LO = -6, HI = 10, W_LO = -4, W_HI = 4, SW = 3.4, WIDE = 9.5;

/** fieldD / fieldDW: 칸 거리 지도 읽기 */
function fieldUv(wxz: N, o: N) { return wxz.sub(o).div(SF_SIZE).mul(SF_N - 1).add(0.5).div(SF_N); }
function fieldD(tex: THREE.Texture, o: N, wxz: N) { return texture(tex, fieldUv(wxz, o)).r.mul(HI - LO).add(LO); }
function fieldDW(tex: THREE.Texture, o: N, wxz: N) { const t = texture(tex, fieldUv(wxz, o)); return vec2(t.r.mul(HI - LO).add(LO), t.g.mul(W_HI - W_LO).add(W_LO)); }

const wxzV = () => varying(positionWorld.xz, 'vWXZ') as unknown as N;
const pbrArgsOf = (legacy: THREE.Material): PbrArgs => (legacy.userData.pbrArgs as PbrArgs) ?? { tile: 1 };
const ROAD: PortInfo = { id: 'road', gi: 'static' };

// ── 차도 (roadMaterial)
registerPort('road', (legacy, a) => {
  const fill = a.fill as { tex: THREE.Texture; x0: number; z0: number } | undefined;
  const jmask = a.jmask as { tex: { value: THREE.Texture }; x0: number; z0: number; size: number } | undefined;
  const aging = !!a.aging;
  const m = pbrNodeMaterial(legacy, pbrArgsOf(legacy));
  const map = (legacy as THREE.MeshStandardMaterial).map;
  const fieldO = fill ? uniform(new THREE.Vector2(fill.x0, fill.z0)) : null;
  const jO = jmask ? uniform(new THREE.Vector3(jmask.x0, jmask.z0, jmask.size)) : null;
  // 교차로 지도는 칸이 다시 지어지면 바뀔 수 있음 → 그리기마다 값만 따라감 (재컴파일 없음)
  const jNode = jmask ? texture(jmask.tex.value) as unknown as N & { value: THREE.Texture; sample(uv: N): N; onRenderUpdate(f: () => void): void } : null;
  if (jNode && jmask) jNode.onRenderUpdate(() => { jNode.value = jmask.tex.value; });
  m.colorNode = Fn(() => {
    const dc = vec4(materialColor).toVar();
    const wxz = wxzV();
    const asphaltD = fill ? fieldD(fill.tex, fieldO!, wxz).negate() : float(0);
    if (fill) Discard(asphaltD.lessThan(-0.02));
    const rd = attribute('aRd', 'vec4'), rf = attribute('aRf', 'float');
    const u = rd.x, v = rd.y, w = rd.z;
    const oneway = mod(rf, 2.0).greaterThan(0.5);
    const hw = w.mul(0.5), au = abs(u);
    const base = mix(dc.rgb, vec3(dot(dc.rgb, vec3(0.333))), 0.5).toVar();
    base.assign(mix(base, vec3(0.105, 0.107, 0.112), 0.65));
    const patchN = noise127(wxz.mul(0.08));
    base.mulAssign(mix(0.9, 1.05, patchN));
    base.mulAssign(float(1).sub(smoothstep(0.62, 0.7, noise127(wxz.mul(vec2(0.05, 0.35)).add(7.0))).mul(0.08)));
    const rin = float(1);
    const gL = dot(dc.rgb, vec3(0.333)).toVar();
    if (map) {
      const gL2 = dot(texture(map, (mat2 as N)(0.8, -0.6, 0.6, 0.8).mul(wxz).mul(1 / 8.3).add(0.37)).rgb, vec3(0.333));
      gL.assign(mix(gL, gL2, float(0.3).add(noise127(wxz.mul(0.13).add(11.0)).mul(0.4))));
    }
    const rb = vec3(max(0.0, gL.div(0.062).sub(1.0).mul(2.8).add(1.0)).mul(0.095)).mul(vec3(1.025, 1.0, 0.975)).toVar();
    rb.mulAssign(mix(0.92, 1.05, patchN).mul(float(1).sub(noise127(wxz.mul(0.55).add(3.0)).mul(0.05))));
    {
      const fq = 55.0, fw = fwidth(wxz.x.mul(fq)).add(fwidth(wxz.y.mul(fq)));
      const sp = hash127(floor(wxz.mul(fq))).mul(0.65).add(hash127(floor(wxz.mul(fq * 0.47).add(13.0))).mul(0.35));
      rb.mulAssign(float(1).add(sp.sub(0.5).mul(0.22).mul(float(1).sub(smoothstep(0.35, 1.1, fw)))));
    }
    if (!fill) {
      If(w.greaterThanEqual(5.0), () => {
        const sideT = select(oneway, w.sub(1.0), hw.sub(0.5));
        const lwT = sideT.div(max(1.0, floor(sideT.div(3.2).add(0.35))));
        const pT = fract(select(oneway, hw.sub(0.5).sub(u), au.sub(0.25)).div(lwT));
        const rut = vec2(pT, pT).sub(vec2(0.27, 0.73)).div(0.07);
        const trk = dot(exp(rut.mul(rut).negate()), vec2(1.0));
        rb.mulAssign(float(1).sub(trk.mul(0.07).mul(float(0.6).add(noise127(vec2(v.mul(0.15), pT.mul(4.0))).mul(0.4)))));
      });
    }
    base.assign(mix(base, rb, rin));
    const ends = jNode ? float(1).sub(jNode.sample(wxz.sub(jO!.xy).div(jO!.z)).r) : float(1);
    const wear = float(0.72).add(noise127(vec2(u.mul(3.0), v.mul(0.7))).mul(0.28)).toVar();
    if (aging) {
      const lateral = float(0).toVar(), spacing = float(3.22).toVar(), fade = float(1).toVar();
      if (fill) { lateral.assign(asphaltD.sub(0.33)); fade.assign(float(1).sub(smoothstep(5.35, 5.98, asphaltD))); }
      else {
        const roadway = select(oneway, w.sub(1.0), hw.sub(0.5));
        spacing.assign(clamp(roadway.div(max(1.0, floor(roadway.div(3.2).add(0.35)))), 2.55, 4.1));
        lateral.assign(select(oneway, hw.sub(0.5).sub(u), au.sub(0.25)));
        fade.assign(ends.mul(smoothstep(3.5, 5.0, w)));
      }
      const drift = noise127(wxz.mul(0.19)).sub(0.5).mul(0.16);
      const lane = abs(mod(lateral.add(drift), spacing).sub(spacing.mul(0.5)));
      const wheel = float(1).sub(smoothstep(0.065, 0.285, abs(lane.sub(0.776))));
      const grit = noise127(wxz.mul(2.63));
      base.mulAssign(float(1).sub(wheel.mul(0.154).mul(fade).mul(float(0.34).add(patchN.mul(0.44)).add(grit.mul(0.35))).mul(float(1).sub(rin.mul(0.8)))));
      wear.mulAssign(float(1).sub(smoothstep(0.57, 0.83, grit).mul(0.32).mul(smoothstep(0.08, 0.51, patchN))));
    }
    const yel = float(0).toVar(), wht = float(0).toVar();
    If(w.greaterThanEqual(5.0), () => {
      If(oneway.not(), () => {
        If(w.greaterThanEqual(9.0), () => { yel.addAssign(band(au, 0.08, 0.23)); })
          .ElseIf(w.greaterThanEqual(6.5), () => { yel.addAssign(band(au, 0.0, 0.075)); })
          .Else(() => { yel.addAssign(band(au, 0.0, 0.07).mul(step(fract(v.div(6.0)), 0.5))); });
      }).ElseIf(w.greaterThanEqual(7.0), () => { yel.addAssign(band(u.negate(), hw.sub(0.3), hw.sub(0.15))); });
      const sideW = select(oneway, w.sub(1.0), hw.sub(0.5));
      const nl = max(1.0, floor(sideW.div(3.2).add(0.35)));
      const lw = sideW.div(nl);
      const dash = step(fract(v.div(8.0)), 0.375);
      Loop({ start: int(1), end: int(6), type: 'int', condition: '<' }, ({ i }: { i: N }) => {
        const k = float(i);
        If(k.greaterThanEqual(nl), () => { Break(); });
        const c1 = hw.sub(0.5).sub(k.mul(lw)), c2 = k.mul(lw).add(0.25);
        wht.addAssign(select(oneway, band(u, c1.sub(0.075), c1.add(0.075)), band(au, c2.sub(0.075), c2.add(0.075))).mul(dash));
      });
      If(w.greaterThanEqual(11.0), () => { wht.addAssign(select(oneway, band(u, hw.sub(0.6), hw.sub(0.45)), band(au, hw.sub(0.6), hw.sub(0.45)))); });
    });
    const yy = clamp(yel, 0.0, 1.0).mul(ends).mul(wear), ww = clamp(wht, 0.0, 1.0).mul(ends).mul(wear);
    const col = mix(base, vec3(0.76, 0.44, 0.025), yy).toVar();
    col.assign(mix(col, vec3(0.68, 0.68, 0.66), ww));
    If(w.greaterThanEqual(5.0), () => { col.mulAssign(float(1).sub(band(au, hw.sub(0.7), hw.add(0.3)).mul(0.14))); });
    return vec4(col, dc.a);
  })() as never;
  // roughnessmap_fragment 뒤: clamp(r*0.95, .55, 1), max(.85) (repIn = 1)
  m.roughnessNode = Fn(() => { const r = clamp(roughnessBase(legacy).mul(0.95), 0.55, 1.0); return max(r, 0.85); })() as never;
  m.aoNode = aoScaled(legacy, 0.5) as never;
  return { material: m, info: { ...ROAD } };
});

/** 표준 재질 거칠기 (roughness × roughnessMap.g), 월드 UV 는 재질 문맥이 줌 */
function roughnessBase(legacy: THREE.Material): N {
  const lm = legacy as THREE.MeshStandardMaterial;
  const r = materialReference('roughness', 'float') as unknown as N;
  return lm.roughnessMap ? r.mul(texture(lm.roughnessMap).g) : r;
}
/** aomap_fragment 의 세기를 k 배로: ao = (tex.r − 1) × intensity × k + 1. aoMap 이 없으면 null (three 기본) */
function aoScaled(legacy: THREE.Material, k: number): N | null {
  const lm = legacy as THREE.MeshStandardMaterial;
  if (!lm.aoMap) return null;
  return texture(lm.aoMap).r.sub(1.0).mul(materialReference('aoMapIntensity', 'float')).mul(k).add(1.0) as unknown as N;
}

// ── 다리·접속로·터널 포장 (deckAsphalt)
registerPort('deck', (legacy) => {
  const m = pbrNodeMaterial(legacy, pbrArgsOf(legacy));
  const map = (legacy as THREE.MeshStandardMaterial).map;
  m.colorNode = Fn(() => {
    const dc = vec4(materialColor);
    const wxz = varying(positionWorld.xz, 'vDWXZ') as unknown as N;
    const patchN = noise127(wxz.mul(0.08));
    const gL = dot(dc.rgb, vec3(0.333)).toVar();
    if (map) { const gL2 = dot(texture(map, (mat2 as N)(0.8, -0.6, 0.6, 0.8).mul(wxz).mul(1 / 8.3).add(0.37)).rgb, vec3(0.333)); gL.assign(mix(gL, gL2, float(0.3).add(noise127(wxz.mul(0.13).add(11.0)).mul(0.4)))); }
    const rb = vec3(max(0.0, gL.div(0.062).sub(1.0).mul(2.8).add(1.0)).mul(0.095)).mul(vec3(1.025, 1.0, 0.975)).toVar();
    rb.mulAssign(mix(0.92, 1.05, patchN).mul(float(1).sub(noise127(wxz.mul(0.55).add(3.0)).mul(0.05))));
    const fq = 55.0, fw = fwidth(wxz.x.mul(fq)).add(fwidth(wxz.y.mul(fq)));
    const sp = hash127(floor(wxz.mul(fq))).mul(0.65).add(hash127(floor(wxz.mul(fq * 0.47).add(13.0))).mul(0.35));
    rb.mulAssign(float(1).add(sp.sub(0.5).mul(0.22).mul(float(1).sub(smoothstep(0.35, 1.1, fw)))));
    return vec4(rb, dc.a);
  })() as never;
  m.roughnessNode = max(roughnessBase(legacy).mul(0.95), 0.85) as never;
  m.aoNode = aoScaled(legacy, 0.5) as never;
  return { material: m, info: { ...ROAD } };
});

// ── HD 노면 도색 (streetPaint): 정점색 재질 + 골재 결·마모 (+ 노후화 칩)
registerPort('paint', (legacy, a) => {
  const aging = !!a.aging;
  const m = copyLegacy(new THREE.MeshStandardNodeMaterial(), legacy);
  // color_fragment 뒤 (정점색까지 곱한 뒤) 이므로 colorNode 로는 순서가 다름 → 정점색을 직접 곱하고 vertexColors 를 끔
  m.vertexColors = false;
  m.colorNode = Fn(() => {
    const dc = vec4(materialColor).mul(vec4(vertexColor())).toVar();
    const wxz = varying(positionWorld.xz, 'vPWXZ') as unknown as N;
    const wear = float(0.88).add(noise127(wxz.mul(0.45).add(5.1)).mul(0.14));
    const fq = 45.0, fw = fwidth(wxz.x.mul(fq)).add(fwidth(wxz.y.mul(fq)));
    const grit = hash127(floor(wxz.mul(fq)));
    const micro = float(1).add(grit.sub(0.5).mul(0.12).mul(float(1).sub(smoothstep(0.35, 1.1, fw))));
    const c = dc.rgb.mul(wear).mul(micro).toVar();
    if (aging) {
      const coarse = noise127(wxz.mul(1.78)), chipped = noise127(wxz.mul(10.3));
      const chips = smoothstep(0.575, 0.805, coarse.mul(0.37).add(chipped.mul(0.42)).add(grit.mul(0.21)));
      const nearRoad = float(1).sub(smoothstep(0.05, 0.23, fwidth(wxz.x).add(fwidth(wxz.y))));
      c.assign(mix(c, vec3(0.102, 0.103, 0.105), nearRoad.mul(chips.mul(0.78).add(smoothstep(0.35, 0.81, coarse).mul(0.12)))));
    }
    return vec4(c, dc.a);
  })() as never;
  return { material: m, info: { ...ROAD } };
});

// ── 올린 인도 판 (sidewalkMaterial)
registerPort('sidewalk', (legacy, a) => {
  const fld = a.fld as { tex: THREE.Texture; x0: number; z0: number };
  const area = a.area as { x: number; z: number; r: number; inside: boolean } | undefined;
  const grey = !!area?.inside, hasW = (fld.tex as THREE.DataTexture).format === THREE.RGFormat;
  const m = pbrNodeMaterial(legacy, pbrArgsOf(legacy));
  const fO = uniform(new THREE.Vector2(fld.x0, fld.z0));
  const uArea = uniform(new THREE.Vector4(area?.x ?? 0, area?.z ?? 0, area?.r ?? -1, area?.inside ? 1 : 0));
  const lim = grey ? WIDE : SW;
  m.colorNode = Fn(() => {
    const dc = vec4(materialColor);
    const wxz = wxzV();
    const d = float(0).toVar();
    if (hasW) { const dw = fieldDW(fld.tex, fO, wxz); d.assign(dw.x); Discard(dw.y.lessThan(-0.05)); }
    else d.assign(fieldD(fld.tex, fO, wxz));
    Discard(d.lessThan(-0.02).or(d.greaterThan(lim)));
    If(uArea.z.greaterThan(0.0), () => { const inA = distance(wxz, uArea.xy).lessThan(uArea.z); Discard(inA.notEqual(uArea.w.greaterThan(0.5))); });
    const c = dc.rgb.toVar();
    if (grey) {
      const hb = hash127(floor(wxz.div(0.3).add(0.5)));
      c.mulAssign(float(0.94).add(hb.mul(0.1)).mul(1.1));
      c.mulAssign(select(hb.greaterThan(0.95), float(0.45), float(1)));
    } else {
      const hb = hash127(floor(wxz.div(0.3).add(0.5)));
      c.mulAssign(float(0.91).add(hb.mul(0.14)).mul(1.03));
      c.mulAssign(select(hb.greaterThan(0.945), float(0.56), float(1)));
      const uv3 = fract(wxz.div(0.3).add(0.5));
      const fw3 = fwidth(wxz.x.div(0.3)).add(fwidth(wxz.y.div(0.3)));
      const seam = float(1).sub(smoothstep(0.0, 0.035, min(min(uv3.x, float(1).sub(uv3.x)), min(uv3.y, float(1).sub(uv3.y)))));
      c.mulAssign(float(1).sub(seam.mul(0.18).mul(float(1).sub(smoothstep(0.25, 0.85, fw3)))));
    }
    const fw = fwidth(d).add(1e-3);
    const curbTop = float(1).sub(smoothstep(fw.negate().add(0.25), fw.add(0.25), d));
    const e0 = lim - 0.18;
    const edge = smoothstep(fw.negate().add(e0), fw.add(e0), d);
    const granite = vec3(0.43, 0.425, 0.405).mul(float(0.91).add(hash127(floor(wxz.mul(1.5))).mul(0.17)));
    c.assign(mix(c, granite, max(curbTop, edge.mul(0.8))));
    c.mulAssign(float(1).sub(smoothstep(fw.negate().add(0.25), 0.25, d).sub(smoothstep(0.25, fw.mul(2.0).add(0.25), d)).mul(0.35)));
    return vec4(c, dc.a);
  })() as never;
  return { material: m, info: { id: 'road', gi: 'static' } };
});

// ── 보도블록 (walkMaterial): 채도 낮추고 0.82 배 (정점색은 three 가 뒤에 곱함 — 원본도 map_fragment 뒤·color_fragment 앞)
registerPort('walk', (legacy) => {
  const m = pbrNodeMaterial(legacy, pbrArgsOf(legacy));
  m.colorNode = Fn(() => { const dc = vec4(materialColor); return vec4(mix(dc.rgb, vec3(dot(dc.rgb, vec3(0.333))), 0.75).mul(0.82), dc.a); })() as never;
  return { material: m, info: { id: 'road', gi: 'static' } };
});

// ── 연석 (curbMaterial): 이음매·돌마다 색·밑동/윗모서리 때
registerPort('curb', (legacy) => {
  const args = pbrArgsOf(legacy);
  const m = pbrNodeMaterial(legacy, args);
  const gray = args.gray ?? 0, flat = args.flat ?? 0;
  m.colorNode = Fn(() => {
    const dc0 = vec4(materialColor);
    // pbrMaterial gray·flat (원본은 이 고리 앞에 돎)
    const g0 = mix(dc0.rgb, vec3(dot(dc0.rgb, vec3(0.333))), gray);
    const c = mix(g0, materialReference('color', 'color').mul(0.62), flat).toVar();
    const cw = varying(positionWorld, 'vCW') as unknown as N;
    const cn = varying(normalize(modelWorldMatrix.mul(vec4(normalGeometry, 0)).xyz), 'vCN') as unknown as N;
    const cv = attribute('aCurbV', 'float');
    const t = normalize(vec2(cn.z.negate(), cn.x).add(1e-5));
    const s = dot(cw.xz, t), side = float(1).sub(step(0.7, abs(cn.y)));
    const seg = floor(s);
    const fj = fwidth(s).add(1e-3), j = fract(s);
    const joint = side.mul(float(1).sub(smoothstep(0.006, fj.add(0.006), min(j, float(1).sub(j)))));
    c.mulAssign(float(0.9).add(hash127(vec2(seg, floor(cw.y.mul(0.1)))).mul(0.18)));
    const h01 = select(cv.greaterThan(0.5), cv.sub(1.0), clamp(cw.y.sub(0.1).div(0.16), 0.0, 1.0));
    const base = side.mul(float(1).sub(smoothstep(0.0, 0.375, h01)));
    const top = side.mul(smoothstep(0.84, 1.01, h01));
    c.mulAssign(float(1).sub(base.mul(0.38)).sub(top.mul(0.3)).sub(joint.mul(0.55)));
    c.assign(mix(c, c.mul(vec3(0.92, 0.97, 0.8)), top.mul(0.6)));
    return vec4(c, dc0.a);
  })() as never;
  return { material: m, info: { id: 'opaque', gi: 'static' } };
});
