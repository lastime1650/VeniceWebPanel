# WebGL 실사 길 r187 맞춤: 그림자 지도 = 깊이 텍스처. PCSS 는 BasicShadowMap(sampler2D 깊이)에서만, 원래 BASIC getShadow 를 prGetShadowOrig 로
import sys, os
root = sys.argv[1]
pcss = open(sys.argv[2], encoding='utf8').read()
p = os.path.join(root, 'src/character/render/photoreal/inject.ts')
s = open(p, encoding='utf8').read()
nl = '\r\n' if '\r\n' in s else '\n'
s = s.replace('\r\n', '\n')
i0 = s.index('const PCSS = `'); i1 = s.index('#endif`;', i0) + len('#endif`;')
s = s[:i0] + pcss.strip() + s[i1:]
old = "  const spf = THREE.ShaderChunk.shadowmap_pars_fragment.replace('float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity', 'float prGetShadowOrig( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity') + PCSS;"
assert s.count(old) == 1
s = s.replace(old, "  const spf = shadowParsR187() + PCSS;")
# helper: BASIC 갈래의 getShadow(sampler2D) 만 이름 바꿈 (PCF 갈래 sampler2DShadow 는 그대로 → PCF 형식이면 PCSS 블록이 빠지고 three 기본)
helper = r"""
/** r187 shadowmap_pars_fragment: BASIC 갈래(#else // SHADOWMAP_TYPE_BASIC)의 getShadow(sampler2D …) 만 prGetShadowOrig 로 — PCSS 가 그 자리를 맡음 */
let spfCache = '';
function shadowParsR187() {
  if (spfCache) return spfCache;
  // 빌드본(three.module)은 GLSL 주석을 지움 → '#else // SHADOWMAP_TYPE_BASIC' 표지가 없음 (관문 4차: 이름을 못 바꿔 getShadow 가 두 번 → 실사 재질 컴파일 실패).
  //  BASIC 갈래 = '#else' 바로 뒤의 getShadow( sampler2D … (VSM 갈래는 '#elif defined( SHADOWMAP_TYPE_VSM )' 뒤). 주석이 있어도 없어도 맞음
  const src = THREE.ShaderChunk.shadowmap_pars_fragment;
  const m = /#else[ \t]*(?:\/\/[^\n]*)?\s*float getShadow\( sampler2D shadowMap/.exec(src);
  if (!m) { console.error('[photoreal] r187 shadow chunk: BASIC getShadow not found — PCSS would duplicate getShadow'); return (spfCache = src); }
  const j = m.index + m[0].indexOf('getShadow');
  return (spfCache = src.slice(0, j) + 'prGetShadowOrig' + src.slice(j + 'getShadow'.length));
}
"""
k = s.index('function patch(')
s = s[:k] + helper.lstrip('\n') + s[k:]
open(p, 'w', encoding='utf8', newline='').write(s.replace('\n', nl))
print('inject ok')

p = os.path.join(root, 'src/character/render/photoreal/index.ts')
s = open(p, encoding='utf8').read()
nl = '\r\n' if '\r\n' in s else '\n'
s = s.replace('\r\n', '\n')
old = """  constructor(private renderer: THREE.WebGLRenderer) {
    install();"""
assert s.count(old) == 1
s = s.replace(old, """  constructor(private renderer: THREE.WebGLRenderer) {
    install();
    // r187: 그림자 지도가 깊이 텍스처로 바뀜. PCF 형식은 비교 표본기(sampler2DShadow)라 PCSS 가 깊이를 못 읽음 → 실사 길은 Basic(깊이 sampler2D) + inject.ts PCSS·9칸 PCF
    this.smType0 = renderer.shadowMap.type; renderer.shadowMap.type = THREE.BasicShadowMap;""")
old2 = """  suspend() {
    this.uncullCasters();"""
assert s.count(old2) == 1
s = s.replace(old2, """  private smType0: THREE.ShadowMapType = THREE.PCFShadowMap;
  suspend() {
    this.renderer.shadowMap.type = this.smType0;   // 기본 길 그림자 형식으로 (r187)
    this.uncullCasters();""")
old3 = """  private drawFrame(scene: THREE.Scene, camera: THREE.Camera, t: number) {
    PR_volumeSync(this);"""
assert s.count(old3) == 1
s = s.replace(old3, """  private drawFrame(scene: THREE.Scene, camera: THREE.Camera, t: number) {
    if (this.renderer.shadowMap.type !== THREE.BasicShadowMap) this.renderer.shadowMap.type = THREE.BasicShadowMap;   // suspend() 뒤 다시 켤 때 (r187)
    PR_volumeSync(this);""")
open(p, 'w', encoding='utf8', newline='').write(s.replace('\n', nl))
print('index ok')
