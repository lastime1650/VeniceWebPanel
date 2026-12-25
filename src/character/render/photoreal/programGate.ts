// 셰이더 미리 컴파일 문 (render-core 2026-12-14, 오케스트레이터 배정: 순간이동 뒤 수십 초 멈춤).
//  원인: 새 칸·세부가 장면에 붙은 뒤 첫 그리기에서 재질 변형이 동기로 컴파일·링크됨 (WebGLProgram onFirstUse → getProgramInfoLog,
//  롯데 프로파일 112.6 s 중 77.4 s). ANGLE(D3D11)은 HLSL 컴파일이 느림.
//  이 문: 장면(과 그 밑 묶음)의 add 를 감싸, 새로 붙는 묶음에 아직 프로그램이 없는 재질이 있으면 그 묶음을 잠깐 숨기고
//  renderer.compile(묶음) 으로 프로그램을 만든 뒤(KHR_parallel_shader_compile: 일꾼 스레드에서 컴파일) 다 준비되면(isReady) 다시 보이게 함.
//  → 주 스레드는 기다리지 않음. 숨긴 동안 그 묶음은 그림자에도 안 들어감. 묶음이 먼저 버려지면 조용히 끝남.
//  three 의 compileAsync 대신 직접 기다림: compileAsync 는 기다리는 동안 재질이 버려지면 currentProgram 이 없어 예외를 냄.
//  자료·충돌·높이·스트리밍 논리는 그대로 (붙이는 순서·부모 관계 그대로, 보이기만 늦춤) — INV-6.
import * as THREE from 'three';

type GateObj = THREE.Object3D & { __gateAdd?: boolean };

export class ProgramGate {
  /** 컴파일을 기다리는 묶음 → 숨기기 전 visible 값 (기다리는 동안 다른 코드가 바꾼 값도 여기에) */
  readonly pending = new Map<THREE.Object3D, { want: boolean; t0: number }>();
  readonly stats = { gated: 0, released: 0, dropped: 0, skipped: 0, timeouts: 0, maxWaitMs: 0, lastWaitMs: 0, programs: 0 };
  /** 안전장치 (오케스트레이터): 완료 신호가 없어도 이 시간 뒤엔 보이게 (영원히 숨는 칸 없음). 걸린 횟수는 stats.timeouts */
  timeoutMs = 3000;
  /** 안전장치에 걸린 묶음: 그때 시각과 아직 안 끝난 GL 프로그램 (측정 도구가 '보인 뒤 몇 초 더 걸렸나'를 셈, 오케스트레이터 2026-12-14). 최근 50개 */
  readonly timeoutLog: { t: number; programs: WebGLProgram[] }[] = [];
  private props: { get(o: object): { currentProgram?: { isReady(): boolean; program?: WebGLProgram } } };
  private parallel: boolean;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private waiting = new Map<THREE.Object3D, Set<THREE.Material>>();

  /** target: 장면을 실제로 그리는 렌더 대상 (실사 길 = composer 읽기 버퍼). three 는 대상이 화면이냐 RT 냐에 따라 톤 매핑·출력 색공간이
   *  다른 프로그램을 만듦 → 화면(null)으로 미리 컴파일하면 쓰이지 않는 변형만 생기고 그릴 때 또 컴파일함 (2026-12-14 측정: 176 → 295 프로그램, 롯데 35 s).
   *  대상이 아직 없으면(null 반환) 문을 열지 않고 그대로 둠 */
  constructor(private r: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: () => THREE.Camera, private target: () => THREE.WebGLRenderTarget | null | undefined = () => null) {
    this.props = (r as unknown as { properties: ProgramGate['props'] }).properties;
    this.parallel = !!r.extensions.get('KHR_parallel_shader_compile');
    // 준비 신호 (촬영 도구가 기다림: scripts/render/lab-load.mjs waitProgramGate)
    if (typeof window !== 'undefined') {
      const g = this; (window as unknown as { __programGate: unknown }).__programGate = {
        get pending() { return g.pending.size; }, get timeouts() { return g.stats.timeouts; }, get stats() { return g.stats; }, get timeoutLog() { return g.timeoutLog; }, get parallel() { return g.parallel; },
      };
    }
  }

  /** root 와 그 밑의 묶음(자식이 있는 것)의 add 를 감쌈. 이미 붙어 있는 것은 그대로 (처음 그리기에서 컴파일) */
  watch(root: THREE.Object3D) {
    root.traverse((o) => { if (o === root || o.children.length || (o as THREE.Group).isGroup || o.type === 'Object3D') this.patch(o as GateObj); });
  }

  private patch(o: GateObj) {
    if (o.__gateAdd) return;
    o.__gateAdd = true;
    const orig = o.add;
    o.add = ((...objs: THREE.Object3D[]) => {
      const res = orig.apply(o, objs);
      for (const c of objs) if (c && c !== o) this.gate(c);
      return res;
    }) as typeof o.add;
  }

  /** 새로 붙은 묶음: 밑의 묶음도 감싸고, 프로그램이 없는 재질이 있으면 숨겨 미리 컴파일 */
  private gate(c: THREE.Object3D) {
    c.traverse((n) => { if (n.children.length || (n as THREE.Group).isGroup || n.type === 'Object3D') this.patch(n as GateObj); });
    if (this.pending.has(c) || !this.isAttached(c)) return;
    const rt = this.target();
    if (rt === undefined) { this.stats.skipped++; return; }   // 그릴 대상이 아직 없음 (composer 짓기 전)
    if (!this.needsCompile(c)) { this.stats.skipped++; return; }
    // 숨김: 기다리는 동안 다른 코드가 visible 을 바꾸면 그 값을 기억했다가 풀 때 씀
    const st = { want: c.visible, t0: performance.now() };
    this.pending.set(c, st);
    Object.defineProperty(c, 'visible', { configurable: true, enumerable: true, get: () => false, set: (v: boolean) => { st.want = v; } });
    this.stats.gated++;
    let mats: Set<THREE.Material>;
    const prev = this.r.getRenderTarget();
    try { this.r.setRenderTarget(rt); mats = this.r.compile(c, this.camera(), this.scene) as unknown as Set<THREE.Material>; }
    catch (e) { console.warn('[programGate] compile', e); this.release(c); return; }
    finally { this.r.setRenderTarget(prev); }
    this.stats.programs = this.r.info.programs?.length ?? 0;
    this.waiting.set(c, mats);
    this.schedule();
  }

  private isAttached(o: THREE.Object3D) { let p: THREE.Object3D | null = o; while (p) { if (p === this.scene) return true; p = p.parent; } return false; }

  private needsCompile(o: THREE.Object3D) {
    let need = false;
    o.traverse((n) => {
      if (need) return;
      const m = (n as THREE.Mesh).material; if (!m || !((n as THREE.Mesh).isMesh || (n as THREE.Points).isPoints || (n as THREE.Line).isLine || (n as THREE.Sprite).isSprite)) return;
      for (const x of Array.isArray(m) ? m : [m]) if (!this.props.get(x).currentProgram) { need = true; return; }
    });
    return need;
  }

  private schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.poll(); }, this.parallel ? 16 : 50);
  }

  private poll() {
    for (const [c, mats] of this.waiting) {
      if (!this.isAttached(c)) { this.waiting.delete(c); this.release(c, true); continue; }   // 기다리는 동안 버려짐
      for (const m of mats) { const p = this.props.get(m).currentProgram; if (!p || !this.parallel || p.isReady()) mats.delete(m); }
      if (!mats.size) { this.waiting.delete(c); this.release(c); continue; }
      const st = this.pending.get(c);
      if (st && performance.now() - st.t0 > this.timeoutMs) {   // 늦어도 보이게
        const progs: WebGLProgram[] = []; for (const m of mats) { const gp = this.props.get(m).currentProgram?.program; if (gp) progs.push(gp); }
        this.timeoutLog.push({ t: performance.now(), programs: progs }); if (this.timeoutLog.length > 50) this.timeoutLog.shift();
        this.waiting.delete(c); this.stats.timeouts++; this.release(c);
      }
    }
    if (this.waiting.size) this.schedule();
  }

  private release(c: THREE.Object3D, dropped = false) {
    const st = this.pending.get(c); if (!st) return;
    this.pending.delete(c);
    Object.defineProperty(c, 'visible', { configurable: true, enumerable: true, writable: true, value: st.want });
    const w = performance.now() - st.t0;
    this.stats.lastWaitMs = Math.round(w); this.stats.maxWaitMs = Math.max(this.stats.maxWaitMs, Math.round(w));
    if (dropped) this.stats.dropped++; else this.stats.released++;
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer);
    for (const c of [...this.pending.keys()]) this.release(c, true);
    this.waiting.clear();
  }
}
