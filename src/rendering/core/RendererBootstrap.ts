// 렌더러 만들기 (SPEC §4 core/RendererBootstrap): ?renderer=webgpu|webgl 스위치, WebGPURenderer 생성·DPR 상한·크기 변경,
//  device.lost 한 번 복구 → 두 번째면 WebGL 경로(?renderer=webgl)로 다시 엶. P6 합격 전까지 기본은 webgl (INV-6).
import * as THREE from 'three/webgpu';

export type RendererKind = 'webgl' | 'webgpu';

/** 주소 스위치: ?renderer=webgpu 일 때만 새 경로. 없거나 다른 값이면 지금 WebGL 경로 */
export function rendererKindFromUrl(search = typeof location !== 'undefined' ? location.search : ''): RendererKind {
  return new URLSearchParams(search).get('renderer') === 'webgpu' ? 'webgpu' : 'webgl';
}

export interface BootstrapOptions {
  /** DPR 상한 (칸 사다리가 정함, L0 = 2) */
  maxDpr?: number;
  /** timestamp-query 로 패스별 GPU ms (GpuTimestampProfiler). 기능이 없으면 three 가 조용히 끔 */
  timestamps?: boolean;
  /** 장치를 다시 만든 뒤 부름: 새 렌더러로 파이프라인 그래프를 다시 짓게 */
  onRecovered?: (r: THREE.WebGPURenderer) => void;
}

/** WebGPURenderer: MSAA 끔(TRAA 가 맡음, SPEC §5), 출력 HalfFloat, 그림자 켬. 백엔드가 WebGPU 가 아니면(WebGL2 대체) backend 표시만 다름 */
export function makeWebGPURenderer(canvas: HTMLCanvasElement | undefined, opt: BootstrapOptions = {}) {
  const r = new THREE.WebGPURenderer({ canvas, antialias: false, samples: 0, trackTimestamp: !!opt.timestamps, outputBufferType: THREE.HalfFloatType, powerPreference: 'high-performance' } as ConstructorParameters<typeof THREE.WebGPURenderer>[0]);
  r.setPixelRatio(Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, opt.maxDpr ?? 2));
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap; // r187: PCFSoft 제거됨. RenderCore 가 실사 길에서 Basic+PCSS filterNode 로 바꿈
  return r;
}

/**
 * 렌더러 수명: 만들기 → init() → 잃으면 한 번 다시 만듦. 다시 잃으면 WebGL 경로로 페이지를 다시 엶.
 * 장면의 GPU 자원은 렌더러마다 따로 올라가므로(three 가 WeakMap 으로 관리) 새 렌더러는 다음 그리기에서 다시 올림.
 */
export class RendererBootstrap {
  renderer: THREE.WebGPURenderer;
  readonly kind: RendererKind = 'webgpu';
  /** 'webgpu' | 'webgl2' (WebGPU 가 없어 three 가 WebGL2 백엔드로 대체한 경우) */
  backend: 'webgpu' | 'webgl2' | 'pending' = 'pending';
  ready: Promise<void>;
  private lost = 0;
  private canvas: HTMLCanvasElement;

  constructor(private opt: BootstrapOptions = {}) {
    this.renderer = makeWebGPURenderer(undefined, opt);
    this.canvas = this.renderer.domElement;
    this.ready = this.init(this.renderer);
  }

  private async init(r: THREE.WebGPURenderer) {
    await r.init();
    const be = (r as unknown as { backend: { isWebGPUBackend?: boolean } }).backend;
    this.backend = be?.isWebGPUBackend ? 'webgpu' : 'webgl2';
    r.onDeviceLost = (info: { api: string; message: string; reason: string | null }) => this.onLost(info);
  }

  private onLost(info: { api: string; message: string; reason: string | null }) {
    this.lost++;
    console.warn(`[render-core] device lost #${this.lost}: ${info.api} ${info.reason ?? ''} ${info.message}`);
    if (info.reason === 'destroyed') return;   // 우리가 dispose 한 것
    if (this.lost >= 2) { this.fallbackToWebGL(); return; }
    // 한 번 복구: 같은 캔버스에 새 렌더러 (크기·DPR 그대로)
    const old = this.renderer, w = old.domElement.clientWidth || innerWidth, h = old.domElement.clientHeight || innerHeight;
    try { old.dispose(); } catch { /* 이미 잃은 장치 */ }
    const r = makeWebGPURenderer(this.canvas, this.opt); r.setSize(w, h, false);
    this.renderer = r;
    this.ready = this.init(r).then(() => this.opt.onRecovered?.(r)).catch((e) => { console.warn('[render-core] recovery failed', e); this.fallbackToWebGL(); });
  }

  fallbackToWebGL() {
    if (typeof location === 'undefined') return;
    const u = new URL(location.href); u.searchParams.set('renderer', 'webgl');
    console.warn('[render-core] WebGPU 장치를 두 번 잃음 → WebGL 경로로 다시 엶');
    location.replace(u.toString());
  }

  /** 시험용: 장치 잃음 흉내 (WebGPU 백엔드에서만) */
  simulateLoss() {
    const dev = (this.renderer as unknown as { backend: { device?: any /* GPUDevice */ } }).backend?.device;
    dev?.destroy();
  }
}
