// 재질 이식 이름표 (월드 파일이 부르는 아주 작은 고리). three/webgpu 를 읽지 않음 → WebGL 기본 경로 번들에 영향 없음.
//  userData 에는 JSON 으로 복사되는 이름만 (Material.clone 이 userData 를 JSON 으로 복사함 — 텍스처를 넣으면 깨짐),
//  인자(텍스처·uniform 객체)는 WeakMap 에. 복제된 재질은 이름만 갖고 인자는 없음 → 팩토리가 인자 없으면 기본 변환으로 물러남.
type Mat = { userData: Record<string, unknown> };
const args = new WeakMap<object, Record<string, unknown>>();
const modArgs = new WeakMap<object, Record<string, Record<string, unknown>>>();

/** 이 재질은 kind 팩토리로 (TSL) 그림 */
export function tagPort<T extends Mat>(m: T, kind: string, a?: Record<string, unknown>): T {
  m.userData.port = kind;
  if (a) args.set(m, a); else args.delete(m);
  return m;
}
/** 덧붙임 (구멍·잘라내기 등): 순서대로 적용 */
export function tagMod<T extends Mat>(m: T, kind: string, a?: Record<string, unknown>): T {
  const list = ((m.userData.portMods as string[] | undefined) ?? []).filter((k) => k !== kind);
  list.push(kind); m.userData.portMods = list;
  if (a) { const t = modArgs.get(m) ?? {}; t[kind] = a; modArgs.set(m, t); }
  return m;
}
export function portOf(m: Mat): { kind: string; args: Record<string, unknown> } | null {
  const k = m.userData?.port;
  if (typeof k === 'string') return { kind: k, args: args.get(m) ?? {} };
  if (k && typeof k === 'object' && typeof (k as { kind?: unknown }).kind === 'string') return { kind: (k as { kind: string }).kind, args: args.get(m) ?? {} };
  return null;
}
export function modsOf(m: Mat): { kind: string; args: Record<string, unknown> }[] {
  const list = (m.userData?.portMods as string[] | undefined) ?? [];
  const t = modArgs.get(m) ?? {};
  return list.map((kind) => ({ kind, args: t[kind] ?? {} }));
}
