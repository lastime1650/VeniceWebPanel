// 이식 1단계: 땅 구멍 덧붙임 — cuts.ts applyCut (진입로·계단 거리 지도), groundOpenings.ts openingShader (16 m 칸 표 + 회전 사각형), structures.ts applyStructCut.
//  셋 다 '그 자리면 버림' 이므로 maskNode 에 '남길 조건' 을 AND.
//  공용 uniform 객체({ value }) 를 그대로 받아 그리기마다 값만 따라감 (구멍 지도가 나중에 정해져도 재컴파일 없음).
import * as THREE from 'three/webgpu';
import * as TSLMod from 'three/tsl';
// TSL 은 any 로: r187 TSL 타입이 연산 사슬(.y·.mul·overload)을 못 따라감 — r180·r187 두 타입 모두 초록 (2026-12-14 관문 1차 tsc 34건)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Fn, vec2, vec3, ivec2, int, float, texture, textureLoad, positionWorld, varying, floor, abs, dot, uniform, If, Loop, Break, bool, select } = TSLMod as any;
// TSL 노드 값은 any: TSL 타입 정의가 연산 사슬(.mul().add()…)을 따라가지 못함
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
import { registerMod, addMask, linkUniform } from '../MaterialRegistry';

type N = Node;
type TexNode = N & { value: THREE.Texture; sample(uv: N): N; onRenderUpdate(f: () => void): void };
/** { value: Texture } 를 따라가는 텍스처 노드 */
function linkTexture(src: { value: THREE.Texture }): TexNode {
  const t = texture(src.value) as unknown as TexNode;
  t.onRenderUpdate(() => { if (t.value !== src.value) t.value = src.value; });
  return t;
}

/** 칸 거리 지도 구멍 (cuts.ts RES 0.4, structures.ts CUT_RES): box = (x0, z0, nx, nz), z = 0 이면 없음 */
function sdfCut(tex: { value: THREE.Texture }, box: { value: THREE.Vector4 }, res: number, name: string) {
  const t = linkTexture(tex), b = linkUniform(box) as unknown as N;
  return Fn(() => {
    const xz = varying(positionWorld.xz, name) as unknown as N;
    const keep = (bool as N)(true).toVar();
    If(b.z.greaterThan(0.0), () => {
      const cuv = xz.sub(b.xy).div(res).add(0.5).div(b.zw);
      const inside = cuv.x.greaterThan(0.0).and(cuv.y.greaterThan(0.0)).and(cuv.x.lessThan(1.0)).and(cuv.y.lessThan(1.0));
      If(inside.and(t.sample(cuv).r.greaterThan(0.5)), () => { keep.assign(false); });
    });
    return keep;
  })() as unknown as N;
}

registerMod('cut', (m, _legacy, a) => a.tex && a.box && addMask(m, sdfCut(a.tex as { value: THREE.Texture }, a.box as { value: THREE.Vector4 }, (a.res as number) ?? 0.4, 'vCutXZ')));
registerMod('structCut', (m, _legacy, a) => a.tex && a.box && addMask(m, sdfCut(a.tex as { value: THREE.Texture }, a.box as { value: THREE.Vector4 }, a.res as number, 'vSCutXZ')));

/** groundOpenings.openingShader: 16 m 칸마다 [시작, 개수], 기록 2 텍셀 (x, z, cos, sin) / (반길이, 반폭, 천장) — 천장 아래면 버림 */
registerMod('opening', (m, _legacy, a) => {
  if (!a.tex || !a.origin) return;
  const tex = a.tex as THREE.DataTexture, origin = a.origin as THREE.Vector3;
  const o = uniform(origin) as unknown as N;
  const rec = (address: N) => textureLoad(tex, ivec2(address.mod(128), address.div(128))) as unknown as N;
  const keep = Fn(() => {
    const p = varying(positionWorld.xz, 'vOpenXZ') as unknown as N;
    const y = varying(positionWorld.y, 'vCutHeight') as unknown as N;
    const open = (bool as N)(false).toVar();
    If(o.z.greaterThanEqual(0.5), () => {
      const cell = ivec2(floor(p.sub(o.xy).div(16.0)));
      If(cell.x.greaterThanEqual(0).and(cell.y.greaterThanEqual(0)).and(cell.x.lessThan(128)).and(cell.y.lessThan(128)), () => {
        const range = (textureLoad(tex, cell) as unknown as N).xy;
        const n = int(range.y), start = int(range.x);
        Loop({ start: int(0), end: n, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
          const index = start.add(int(i).mul(2));
          const r0 = rec(index);
          const d = p.sub(r0.xy);
          const uv = vec2(dot(d, r0.zw), dot(d, vec2(r0.w.negate(), r0.z)));
          const bounds = rec(index.add(1)).xyz;
          If(y.lessThan(bounds.z).and(abs(uv.x).lessThan(bounds.x)).and(abs(uv.y).lessThan(bounds.y)), () => { open.assign(true); Break(); });
        });
      });
    });
    return open.not();
  })() as unknown as N;
  addMask(m, keep);
});

export const _v = [vec3, float, select];
