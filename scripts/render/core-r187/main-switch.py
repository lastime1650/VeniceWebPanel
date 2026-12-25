# maplab/main.ts: 렌더러 스위치 (?renderer=webgpu) + r187 폐기 API (PCFSoftShadowMap, Clock)
import sys
p = sys.argv[1]
s = open(p, encoding='utf8').read()
nl = '\r\n' if '\r\n' in s else '\n'
s = s.replace('\r\n', '\n')
def rep(a, b):
    global s
    if s.count(a) != 1: raise SystemExit(f'anchor x{s.count(a)}: {a[:70]}')
    s = s.replace(a, b)

rep("import { setReplicaGlassEnv } from '../src/character/world/seoul/replicaBuildings';\n",
    "import { setReplicaGlassEnv } from '../src/character/world/seoul/replicaBuildings';\n"
    "// 새 렌더 경로 (render-core, docs/rendering/SPEC.md §4): ?renderer=webgpu 일 때만. 기본은 지금 WebGL 경로 (P6 합격 전까지, INV-6)\n"
    "import { rendererKindFromUrl } from '../src/rendering/core/RendererBootstrap';\n"
    "import { RenderCore } from '../src/rendering/core/RenderCore';\n"
    "import { installMaterialRegistry, registryStats } from '../src/rendering/materials/MaterialRegistry';\n"
    "import '../src/rendering/materials/ports';\n")
rep("  if (photoreal || photorealLoading) return; photorealLoading = true;",
    "  if (core || photoreal || photorealLoading) return; photorealLoading = true;   // 새 경로는 RenderCore 가 맡음")
rep("""const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
""", """// 렌더러 스위치: webgpu = WebGPURenderer + RenderPipeline (src/rendering/core), 그 밖 = WebGLRenderer (지금 기본)
const RKIND = rendererKindFromUrl();
const core: RenderCore | null = RKIND === 'webgpu' ? new RenderCore({ baseExposure: () => (lightPreset === 'replica' ? LIGHT.exposure : 1) }) : null;
if (core) { installMaterialRegistry(core.renderer); void core.loadArea('yangjae'); }   // 카메라 모델 LUT: 양재 맞춤으로 시작 (SPEC §9)
const renderer = (core ? core.renderer : new THREE.WebGLRenderer({ antialias: true })) as unknown as THREE.WebGLRenderer;
if (!core) renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;   // r187: PCFSoftShadowMap 없어짐 → PCF. WebGL 실사 길은 Photoreal 이 Basic + PCSS 로 바꿈
""")
rep("if (photorealOn) void import('../src/character/render/realism').then((m) => m.setPbrKtx2('mix', renderer));",
    "if (photorealOn) void (core ? core.ready : Promise.resolve()).then(() => import('../src/character/render/realism')).then((m) => m.setPbrKtx2('mix', renderer));   // WebGPU: 장치가 준비된 뒤 (KTX2 지원 검사)")
rep("const clock = new THREE.Clock();", "const clock = new THREE.Timer();   // r183: Clock 폐기 → Timer")
rep("  const dt = Math.min(0.05, clock.getDelta());", "  clock.update(); const dt = Math.min(0.05, clock.getDelta());")
rep("""  const panoOn = prNow ? (photoreal!.render(scene, camera, now0 / 1000), null)""", """  if (core && style === 'real') {   // 새 경로: Photoreal 과 같은 날씨 손잡이, 화면 CSS 필터 없음 (INV-1: 카메라 모델만)
    renderer.domElement.style.filter = '';
    core.grade = weather === 'overcast' && lightPreset === 'replica' ? GRADE.overcast : GRADE.neutral;
    const ws = weather === 'clear' || weather === 'sunset' || weather === 'night' ? WEATHER_SET[weather] : null;
    core.night = !!ws?.night && lightPreset === 'replica';
    core.ocForce = weather === 'overcast' ? true : ws ? false : null;
  }
  const panoOn = core ? (core.render(scene, camera, now0 / 1000), null) : prNow ? (photoreal!.render(scene, camera, now0 / 1000), null)""")
rep("  if (photorealOn && now - hudAt > 1000) prHud(now);", "  if (photorealOn && !core && now - hudAt > 1000) prHud(now);")
rep("(window as any).__lab = { get world() { return world; }, walker, camera, renderer, scene, goTo, controls, THREE, pano, renderEquirect, toLocal,",
    "(window as any).__lab = { get world() { return world; }, walker, camera, renderer, scene, goTo, controls, THREE, pano, renderEquirect, toLocal,\n  /** 새 렌더 경로 (?renderer=webgpu): RenderCore, 재질 이식 현황 */\n  rendererKind: RKIND, renderCore: core, materialPorts: registryStats,")
if 'loadArea' in s:
    pass
open(p, 'w', encoding='utf8', newline='').write(s.replace('\n', nl))
print('ok')
