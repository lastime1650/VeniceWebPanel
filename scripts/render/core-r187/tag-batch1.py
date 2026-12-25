# P1-4 묶음 1 이름표 (월드 파일 고리 최소 변경): roads.ts, cuts.ts, groundOpenings.ts, structures.ts, seoulWorld.ts
import sys, os
root = sys.argv[1]
IMP = "import { tagPort, tagMod } from '../../../rendering/materials/portTags';\n"
def edit(rel, pairs, imp=True):
    p = os.path.join(root, rel)
    s = open(p, encoding='utf8').read()
    nl = '\r\n' if '\r\n' in s else '\n'
    s = s.replace('\r\n', '\n')
    if imp and 'rendering/materials/portTags' not in s:
        i = s.index("import * as THREE from 'three';") + len("import * as THREE from 'three';\n")
        s = s[:i] + IMP + s[i:]
    for a, b in pairs:
        if b in s: continue   # 이미 적용됨 (되돌릴 때 이름표 파일은 남기므로 두 번째 적용은 건너뜀)
        if s.count(a) != 1: raise SystemExit(f'{rel}: anchor count {s.count(a)}: {a[:60]}')
        s = s.replace(a, b)
    open(p, 'w', encoding='utf8', newline='').write(s.replace('\n', nl))
    print('ok', rel)

edit('src/character/world/seoul/roads.ts', [
  ("  m.customProgramCacheKey = () => 'seoulHdDeck3';\n  return m;", "  m.customProgramCacheKey = () => 'seoulHdDeck3';\n  tagPort(m, 'deck');\n  return m;"),
  ("  m.customProgramCacheKey = () => aging?'seoulHdPaint3':'seoulHdPaint2';\n  return m;", "  m.customProgramCacheKey = () => aging?'seoulHdPaint3':'seoulHdPaint2';\n  tagPort(m, 'paint', { aging });\n  return m;"),
  ("  m.customProgramCacheKey = () => (fill ? 'seoulRoadFill12' : jmask ? 'seoulRoad12j' : 'seoulRoad12')+(aging?'a':'');\n  return m;", "  m.customProgramCacheKey = () => (fill ? 'seoulRoadFill12' : jmask ? 'seoulRoad12j' : 'seoulRoad12')+(aging?'a':'');\n  tagPort(m, 'road', { fill, jmask, aging });\n  return m;"),
  ("  m.customProgramCacheKey = () => `seoulSidewalk4${grey ? 'g' : ''}${hasW ? 'w' : ''}`;   // RG 판은 다른 프로그램\n  return m;", "  m.customProgramCacheKey = () => `seoulSidewalk4${grey ? 'g' : ''}${hasW ? 'w' : ''}`;   // RG 판은 다른 프로그램\n  tagPort(m, 'sidewalk', { fld, area });\n  return m;"),
  ("  m.customProgramCacheKey = () => 'seoulWalk1';\n  return m;", "  m.customProgramCacheKey = () => 'seoulWalk1';\n  tagPort(m, 'walk');\n  return m;"),
  ("  m.customProgramCacheKey = () => `${key.call(m)}|curb2`;\n  return (CURB = m);", "  m.customProgramCacheKey = () => `${key.call(m)}|curb2`;\n  tagPort(m, 'curb');\n  return (CURB = m);"),
])
edit('src/character/world/seoul/groundOpenings.ts', [
  ("const origin=new THREE.Vector3(0,0,0);\n", "const origin=new THREE.Vector3(0,0,0);\n/** 새 렌더 경로(WebGPU) 이식용: 같은 표·원점 객체 (src/rendering/materials/ports/cuts.ts) */\nexport const openingUniforms=()=>({tex,origin});\n"),
], imp=False)
edit('src/character/world/seoul/cuts.ts', [
  ("import { openingShader } from './groundOpenings';", "import { openingShader, openingUniforms } from './groundOpenings';"),
  ("  m.customProgramCacheKey = () => `${key.call(m)}|cut|open4`;\n  return m;", "  m.customProgramCacheKey = () => `${key.call(m)}|cut|open4`;\n  tagMod(m, 'cut', { tex: U.uCutTex, box: U.uCutBox, res: RES }); tagMod(m, 'opening', openingUniforms());\n  return m;"),
])
edit('src/character/world/seoul/structures.ts', [
  ("  m.customProgramCacheKey = () => `${key.call(m)}|scut`;\n  return m;", "  m.customProgramCacheKey = () => `${key.call(m)}|scut`;\n  tagMod(m, 'structCut', { tex: CU.uSCutTex, box: CU.uSCutBox, res: CUT_RES });\n  return m;"),
])
# seoulWorld.ts 지붕 이름표는 render-gi 가 그 파일을 잡고 있어 보류 (지붕은 'pbr' 기본으로 그려짐)
# 2단계: landscapeMaterials.ts
p = os.path.join(root, 'src/character/world/seoul/landscapeMaterials.ts')
s = open(p, encoding='utf8').read(); nl = '\r\n' if '\r\n' in s else '\n'; s = s.replace('\r\n', '\n')
def r(a, b):
    global s
    if b in s: return
    if s.count(a) != 1: raise SystemExit(f'landscape anchor x{s.count(a)}: {a[:60]}')
    s = s.replace(a, b)
r("import { applyCut } from './cuts';\n", "import { applyCut } from './cuts';\nimport { tagPort, tagMod, portOf } from '../../../rendering/materials/portTags';\n")
r("  m.customProgramCacheKey=()=> 'landRiver3';\n  return m;", "  m.customProgramCacheKey=()=> 'landRiver3';\n  tagPort(m,'river',{time});\n  return m;")
r("  cycle.customProgramCacheKey=()=> 'landCycle3';\n", "  cycle.customProgramCacheKey=()=> 'landCycle3';\n  tagPort(cycle,'cycle');\n  tagPort(earth,'earth',{soil:soil.map,rock,concrete:bank.map,paving:paver.map,pavingNormal:paver.normalMap});\n")
r("  m.customProgramCacheKey=()=>key+'|landPaver3';\n  return m;", "  m.customProgramCacheKey=()=>key+'|landPaver3';\n  tagMod(m,'varyPavers');\n  return m;")
r("  m.customProgramCacheKey=()=> survey ? 'cityCover3' : 'landMask5';\n", "  m.customProgramCacheKey=()=> survey ? 'cityCover3' : 'landMask5';\n  tagPort(m,'earth',{...(portOf(template)?.args??{}),cover:tex,origin:[originX,originZ],survey});\n")
open(p, 'w', encoding='utf8', newline='').write(s.replace('\n', nl)); print('ok landscapeMaterials')
edit('src/character/world/seoul/coverMaterial.ts', [
  ("  m.customProgramCacheKey = () => 'cover-iron';\n", "  m.customProgramCacheKey = () => 'cover-iron';\n  tagPort(m, 'cover');\n"),
])
p = os.path.join(root, 'src/character/world/seoul/seoulLandscape.ts')
s = open(p, encoding='utf8').read(); nl = '\r\n' if '\r\n' in s else '\n'; s = s.replace('\r\n', '\n')
for a, b in [("import { openingShader } from './groundOpenings';\n", "import { openingShader, openingUniforms } from './groundOpenings';\nimport { tagPort, tagMod } from '../../../rendering/materials/portTags';\n"),
             ("    material.customProgramCacheKey=()=> 'seoulRelief4';\n", "    material.customProgramCacheKey=()=> 'seoulRelief4';\n    tagPort(material,'relief');tagMod(material,'opening',openingUniforms());\n")]:
    if b in s: continue
    if s.count(a) != 1: raise SystemExit('seoulLandscape anchor ' + a[:50])
    s = s.replace(a, b)
open(p, 'w', encoding='utf8', newline='').write(s.replace('\n', nl)); print('ok seoulLandscape')
# replicaLook.ts ReplicaSky: WebGPU 경로면 PMREM 없이 등장방형 그대로 (WebGPURenderer 가 스스로 PMREM)
edit('src/character/world/seoul/replicaLook.ts', [
  ("  private pm: THREE.PMREMGenerator;\n  constructor(r: THREE.WebGLRenderer) { this.pm = new THREE.PMREMGenerator(r); }",
   "  private pm: THREE.PMREMGenerator | null;\n  // 새 렌더 경로(?renderer=webgpu): WebGL PMREMGenerator 를 못 씀 → 환경은 등장방형 그대로 (WebGPURenderer 가 PMREM 을 만듦)\n  constructor(r: THREE.WebGLRenderer) { this.pm = (r as unknown as { isWebGPURenderer?: boolean }).isWebGPURenderer ? null : new THREE.PMREMGenerator(r); }"),
  ("      this.cache.set(key, { tex: t, env: this.pm.fromEquirectangular(groundedCopy(t, cap)).texture, azimuth: brightestAzimuth(t) });",
   "      const g = groundedCopy(t, cap);\n      this.cache.set(key, { tex: t, env: this.pm ? this.pm.fromEquirectangular(g).texture : g, azimuth: brightestAzimuth(t) });"),
], imp=False)
