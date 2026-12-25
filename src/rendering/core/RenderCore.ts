// 새 렌더 경로의 입구 (maplab ?renderer=webgpu): RendererBootstrap + RenderPipelineGraph + 노출 + 계측 + 디버그.
//  지금 WebGL Photoreal 이 maplab 에서 맡는 일(30 fps 고정 그리기, 노출, 카메라 모델, 흐림 날씨 보정)을 같은 이름표로 받음.
//  칸 사다리(ScalabilityLadder)는 P5. 지금은 level 손잡이와 30 fps 잠금만 (60 fps 는 목표 아님).
import * as THREE from 'three/webgpu';
import { RendererBootstrap } from './RendererBootstrap';
import { RenderPipelineGraph } from './RenderPipelineGraph';
import { registry } from './ResourceRegistry';
import { GpuTimestampProfiler } from '../debug/GpuTimestampProfiler';
import { debugViewFromUrl, type DebugView } from '../debug/DebugViews';
import { loadLut3D } from '../post/CameraModel';
import { LegacyLightCompat } from '../lighting/LegacyLightCompat';
import { PcssFilter } from '../lighting/PcssFilter';

export interface RenderCoreHooks {
  /** 매 프레임 노출 기준 (maplab LIGHT.exposure): 자동 노출 배율이 여기에 곱해짐 */
  baseExposure: () => number;
}

export class RenderCore {
  readonly boot: RendererBootstrap;
  get renderer() { return this.boot.renderer; }
  graph: RenderPipelineGraph | null = null;
  readonly profiler: GpuTimestampProfiler;
  readonly debug: DebugView = debugViewFromUrl();
  readonly legacy = new LegacyLightCompat();
  /** 해 그림자 PCSS (WebGL inject.ts 와 같은 셈) — 그림자 형식 Basic (깊이를 그대로 읽음) */
  readonly pcss = new PcssFilter();
  /** Photoreal 과 같은 손잡이 (maplab 이 씀) */
  lens = { blur: 0.6, sharpen: 0.5, sharpRadius: 1.0, ca: 0.0006, vignette: 0, noise: 0.01, lutMix: 1 };
  grade = { gamma: 1, sat: 1, contrast: 1, pivot: 0.45 };
  lensOn = true;
  night = false;
  flare = 0;
  get ocForce() { return this.legacy.ocForce; }
  set ocForce(v: boolean | null) { this.legacy.ocForce = v; }
  /** 칸 (P5 사다리 전: 기록만) */
  level = 0;
  /** 측정 도구: true 면 30 fps 잠금 없이 매 rAF 그림 */
  uncapped = false;
  /** 고정 노출 배율 (A/B·측정): null = 자동 노출 */
  fixedExposure: number | null = null;
  /** 그린 프레임 수 */
  draws = 0;
  lastCpuMs = -1;
  get lastGpuMs() { return this.profiler.last.gpu; }
  private next = 0; private lut: THREE.Data3DTexture | null = null; private lutWanted = '';
  private scene: THREE.Scene | null = null; private camera: THREE.Camera | null = null;
  private size = new THREE.Vector2(1, 1);
  private hud: HTMLDivElement | null = null; private hudAt = 0;
  private savedEnv = -1; private savedLights: [THREE.Light, number][] = [];

  constructor(private hooks: RenderCoreHooks) {
    this.boot = new RendererBootstrap({ maxDpr: 2, timestamps: true, onRecovered: () => this.rebuild() });
    this.profiler = new GpuTimestampProfiler(this.boot.renderer);
    void this.boot.ready.then(() => this.profiler.probe());
    if (typeof window !== 'undefined') (window as unknown as { __renderCore: RenderCore }).__renderCore = this;
  }

  get ready() { return this.boot.ready; }
  get lutLoaded() { return !!this.lut; }

  async loadArea(area: string) {
    if (this.lutWanted === area) return; this.lutWanted = area;
    const t = await loadLut3D(`/bake/lut/${area}.lut.bin`);
    if (!t) return;
    this.lut = t;
    if (this.graph) this.graph.camModel.setLut(t);
  }

  setSize(w: number, h: number) { this.size.set(w, h); this.renderer.setSize(w, h); }
  setLevel(l: number) { this.level = l; }

  private rebuild() { this.graph?.dispose(); this.graph = null; this.profiler.probe(); }

  private ensureGraph(scene: THREE.Scene, camera: THREE.Camera) {
    if (this.graph && this.scene === scene && this.camera === camera) return this.graph;
    this.graph?.dispose();
    this.scene = scene; this.camera = camera;
    this.graph = new RenderPipelineGraph(this.renderer, scene, camera, { debug: this.debug, lut: this.lut, indirect: this.legacy.uEnvGain as never });
    return this.graph;
  }

  /** 30 fps 잠금 (누산기, Governor 와 같은 방식): 그릴 차례면 true */
  private due(now: number) {
    if (this.uncapped) return true;
    if (!this.next || now - this.next > 100) this.next = now;
    if (now + 8 < this.next) return false;
    this.next += 1000 / 30;
    return true;
  }

  /** maplab 의 매 프레임 (t = 초). 그리지 않은 rAF 는 앞 그림 그대로 */
  render(scene: THREE.Scene, camera: THREE.Camera, t: number) {
    const r = this.renderer;
    if (!(r as unknown as { _initialized: boolean })._initialized) return;
    const now = performance.now();
    if (!this.due(now)) return;
    const c0 = now;
    const g = this.ensureGraph(scene, camera);
    this.legacy.begin(scene);
    if (r.shadowMap.type !== THREE.BasicShadowMap) r.shadowMap.type = THREE.BasicShadowMap;
    const sun = this.legacy.sunLight;
    if (sun) { const sh = sun.shadow as THREE.LightShadow & { filterNode?: unknown }; if (sh.filterNode !== this.pcss.node) sh.filterNode = this.pcss.node; this.pcss.sync(sun); }
    this.debugLights(scene, true);
    const ex = this.hooks.baseExposure();
    g.exposure.fixed = this.fixedExposure;
    const gain = g.exposure.update(r, camera, t, ex);
    r.toneMappingExposure = ex * gain; g.uExposure.value = r.toneMappingExposure;
    g.camModel.set(this.lens, this.grade, r.getPixelRatio(), this.lensOn);
    g.camModel.uTime.value = t % 100;
    r.getDrawingBufferSize(g.camModel.uRes.value);
    try { g.render(); } finally { this.legacy.end(); this.debugLights(scene, false); }
    this.draws++;
    this.lastCpuMs = performance.now() - c0;
    this.profiler.endFrame(this.lastCpuMs);
    if (this.debug === 'gpuTimings' && now - this.hudAt > 500) this.drawHud(now);
  }

  /** directOnly: 환경광 0 / indirectOnly: 직접광 0 — uniform 값만 바꿈 (재컴파일 없음), 그리기 뒤 되돌림 */
  private debugLights(scene: THREE.Scene, on: boolean) {
    if (this.debug !== 'directOnly' && this.debug !== 'indirectOnly') return;
    if (on) {
      if (this.debug === 'directOnly') { this.savedEnv = scene.environmentIntensity; scene.environmentIntensity = 0; scene.traverse((o) => { const l = o as THREE.Light; if ((l as THREE.HemisphereLight).isHemisphereLight || (l as THREE.AmbientLight).isAmbientLight) { this.savedLights.push([l, l.intensity]); l.intensity = 0; } }); }
      else scene.traverse((o) => { const l = o as THREE.Light; if ((l as THREE.DirectionalLight).isDirectionalLight || (l as THREE.PointLight).isPointLight || (l as THREE.SpotLight).isSpotLight) { this.savedLights.push([l, l.intensity]); l.intensity = 0; } });
    } else {
      if (this.savedEnv >= 0) { scene.environmentIntensity = this.savedEnv; this.savedEnv = -1; }
      for (const [l, i] of this.savedLights) l.intensity = i; this.savedLights.length = 0;
    }
  }

  private drawHud(now: number) {
    this.hudAt = now;
    if (!this.hud) { this.hud = document.createElement('div'); this.hud.style.cssText = 'position:fixed;left:8px;top:8px;z-index:60;padding:6px 9px;border-radius:8px;background:rgba(0,0,0,.72);color:#b6ffcf;font:12px/1.4 ui-monospace,Consolas,monospace;white-space:pre;pointer-events:none'; document.body.appendChild(this.hud); }
    const s = this.profiler.stats(), ri = this.renderer.info.render as unknown as { drawCalls?: number; calls?: number; triangles?: number };
    this.hud.textContent = [
      `render-core ${this.boot.backend}  L${this.level}  draws ${this.draws}`,
      `GPU ${s.gpu ? `${s.gpu.p50} / p95 ${s.gpu.p95} ms` : (s.supported ? '…' : 'timestamp-query 없음')}   compute ${s.compute ? s.compute.p50 + ' ms' : '-'}`,
      `CPU ${s.cpu ? `${s.cpu.p50} / p95 ${s.cpu.p95} ms` : '-'}   calls ${ri.drawCalls ?? ri.calls ?? '?'}   tris ${((ri.triangles ?? 0) / 1000).toFixed(0)}k`,
      `res ${JSON.stringify(registry.counts().byKind)}`,
    ].join('\n');
  }

  /** 측정 도구용 요약 */
  stats() { return { backend: this.boot.backend, level: this.level, draws: this.draws, profiler: this.profiler.stats(), resources: registry.counts(), info: { render: { ...this.renderer.info.render }, memory: { ...this.renderer.info.memory } } }; }

  dispose() { this.graph?.dispose(); this.graph = null; this.lut?.dispose(); this.hud?.remove(); this.renderer.dispose(); }
}
