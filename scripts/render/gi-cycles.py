# B3 물리 참조 (SPEC §14.2): 내보낸 GLB(sceneExport.ts) 를 Blender Cycles 로 흙빛(clay) 경로 추적.
#  RENDER_LANE=blender node scripts/render/render-lock.mjs run -- "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup --python scripts/render/gi-cycles.py -- --glb X.glb --meta X.json --out DIR [--sky overcast|clear-sky|clear-sun|uniform] [--bounces 0|4] [--samples 256] [--res 640x380] [--albedo 0.8]
#
#  정규화 (엔진 쪽 GI 시험과 같은 단위 — log-gi.md "참조 단위"):
#   · overcast : CIE 표준 흐린 하늘 L(θ) = Lz (1 + 2 cosθ) / 3, 수평 조도 E_h = π  (→ Lz = 9/7). 지평선 아래는 흰 땅 반사 albedo·E_h/π
#   · clear-sky: Nishita 하늘 (해 원반 끔), 수평 조도 E_h = π 가 되게 배율 (적분해서 맞춤)
#   · clear-sun: 해만 (겉보기 반지름 0.0047 rad), 법선 조도 π
#   · uniform  : 균일 하늘 1 (흰 화로)
#   → 흙빛 알베도 a 인 탁 트인 수평면의 휘도 = a (overcast·clear-sky·uniform), 해 정면 면 = a
#  bounces: 0 = 하늘·해에서 곧장 오는 빛만 (SVF·해 가림 층 검증, P3), 4 = 여러 번 되튐 (P4 DDGI 검증)
#  출력: <out>/<view>-<sky>-b<bounces>.exr (선형), .npy (float32 H×W×3), .png (미리보기, sRGB 클램프), .json (설정·시간)
import bpy, sys, os, json, math, time
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(k, d=None):
  return argv[argv.index(k) + 1] if k in argv else d
GLB, META, OUT = os.path.abspath(arg('--glb')), os.path.abspath(arg('--meta')), os.path.abspath(arg('--out'))
SKY = arg('--sky', 'overcast'); BOUNCES = int(arg('--bounces', '4')); SAMPLES = int(arg('--samples', '256'))
RES = [int(v) for v in arg('--res', '640x380').split('x')]; ALBEDO = float(arg('--albedo', '0.8'))
# --gloss-ground R (P4 반사 시험, gi-harness ':refl' 과 같은 꼴): 바닥(높이 폭 < 0.2 m, 아래 0.5 m 안) = 금속 GGX 거칠기 R, 색 ALBEDO. 거울 되튐 1 회
GLOSS = arg('--gloss-ground')
meta = json.load(open(META, encoding='utf-8'))
tag = f"{meta['view']}-{SKY}-b{BOUNCES}" + ('-gloss' if GLOSS else '')
os.makedirs(OUT, exist_ok=True)
t0 = time.time()

# three(Y 위, z 남) → Blender(Z 위): (x, y, z) → (x, -z, y)  — glTF 가져오기와 같음
def tb(v): return (v[0], -v[2], v[1])

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=GLB)

# 재질: 흙빛 (순수 확산, 알베도 ALBEDO). 잎은 색 텍스처 알파로 오림
def clay(mat):
  nt = mat.node_tree
  tex = next((n for n in nt.nodes if n.type == 'TEX_IMAGE'), None)
  for n in list(nt.nodes):
    if n is not tex: nt.nodes.remove(n)
  out = nt.nodes.new('ShaderNodeOutputMaterial')
  dif = nt.nodes.new('ShaderNodeBsdfDiffuse'); dif.inputs['Color'].default_value = (ALBEDO, ALBEDO, ALBEDO, 1)
  if tex is not None:
    tr = nt.nodes.new('ShaderNodeBsdfTransparent'); mix = nt.nodes.new('ShaderNodeMixShader')
    gt = nt.nodes.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = 0.5
    nt.links.new(tex.outputs['Alpha'], gt.inputs[0]); nt.links.new(gt.outputs[0], mix.inputs['Fac'])
    nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(dif.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], out.inputs['Surface'])
  else:
    nt.links.new(dif.outputs[0], out.inputs['Surface'])
for m in bpy.data.materials:
  if m.node_tree: clay(m)
if GLOSS:
  gm = bpy.data.materials.new('gloss'); gm.use_nodes = True; gnt = gm.node_tree; gnt.nodes.clear()
  gout = gnt.nodes.new('ShaderNodeOutputMaterial'); pb = gnt.nodes.new('ShaderNodeBsdfPrincipled')
  try: pb.distribution = 'GGX'
  except Exception: pass
  pb.inputs['Base Color'].default_value = (ALBEDO, ALBEDO, ALBEDO, 1); pb.inputs['Metallic'].default_value = 1.0; pb.inputs['Roughness'].default_value = float(GLOSS)
  gnt.links.new(pb.outputs[0], gout.inputs['Surface'])
  import mathutils as _mu
  for o in bpy.data.objects:
    if o.type != 'MESH': continue
    zs = [(o.matrix_world @ _mu.Vector(c)).z for c in o.bound_box]
    if max(zs) - min(zs) < 0.2 and min(zs) < 0.5:
      o.data.materials.clear(); o.data.materials.append(gm)

# 카메라
cam_d = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam
cam_d.sensor_fit = 'VERTICAL'; cam_d.angle = math.radians(meta['camera']['fov']); cam_d.clip_start = 0.05; cam_d.clip_end = 5000
import mathutils
p = mathutils.Vector(tb(meta['camera']['pos'])); t = mathutils.Vector(tb(meta['camera']['target']))
cam.location = p
cam.rotation_euler = (t - p).to_track_quat('-Z', 'Y').to_euler()
sc.render.resolution_x, sc.render.resolution_y = RES; sc.render.resolution_percentage = 100

# 하늘
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
nt = world.node_tree; nt.nodes.clear()
wout = nt.nodes.new('ShaderNodeOutputWorld'); bg = nt.nodes.new('ShaderNodeBackground')
nt.links.new(bg.outputs[0], wout.inputs['Surface'])
sun_obj = None
if SKY == 'uniform':
  bg.inputs['Color'].default_value = (1, 1, 1, 1); bg.inputs['Strength'].default_value = 1.0
elif SKY == 'overcast':
  Lz = 9.0 / 7.0
  tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Generated'], sep.inputs[0])
  mx = nt.nodes.new('ShaderNodeMath'); mx.operation = 'MAXIMUM'; mx.inputs[1].default_value = 0.0; nt.links.new(sep.outputs['Z'], mx.inputs[0])
  ma = nt.nodes.new('ShaderNodeMath'); ma.operation = 'MULTIPLY_ADD'; ma.inputs[1].default_value = 2 * Lz / 3; ma.inputs[2].default_value = Lz / 3
  nt.links.new(mx.outputs[0], ma.inputs[0])
  # 지평선 아래: 흰 땅 반사 (albedo · E_h / π = albedo)
  lt = nt.nodes.new('ShaderNodeMath'); lt.operation = 'LESS_THAN'; lt.inputs[1].default_value = 0.0; nt.links.new(sep.outputs['Z'], lt.inputs[0])
  mixv = nt.nodes.new('ShaderNodeMix'); mixv.data_type = 'FLOAT'
  nt.links.new(lt.outputs[0], mixv.inputs['Factor']); nt.links.new(ma.outputs[0], mixv.inputs['A']); mixv.inputs['B'].default_value = ALBEDO
  nt.links.new(mixv.outputs['Result'], bg.inputs['Strength']); bg.inputs['Color'].default_value = (1, 1, 1, 1)
elif SKY in ('clear-sky', 'clear-sun'):
  sd = meta.get('sun') and meta['sun']['dir'] or [0.35, 0.82, -0.45]
  d = mathutils.Vector(tb(sd)).normalized()
  if SKY == 'clear-sun':
    bg.inputs['Strength'].default_value = 0.0
    ld = bpy.data.lights.new('sun', 'SUN'); ld.energy = math.pi; ld.angle = 2 * 0.0047
    sun_obj = bpy.data.objects.new('sun', ld); sc.collection.objects.link(sun_obj)
    sun_obj.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
  else:
    sky = nt.nodes.new('ShaderNodeTexSky')
    types = [i.identifier for i in bpy.types.ShaderNodeTexSky.bl_rna.properties['sky_type'].enum_items]
    sky.sky_type = 'NISHITA' if 'NISHITA' in types else types[0]
    elev = math.asin(max(-1, min(1, d.z))); az = math.atan2(d.x, d.y)
    for k, v in (('sun_elevation', elev), ('sun_rotation', (math.pi / 2 - az) % (2 * math.pi)), ('sun_disc', False), ('altitude', 30.0), ('air_density', 1.0), ('dust_density', 1.0)):
      if hasattr(sky, k): setattr(sky, k, v)
    nt.links.new(sky.outputs['Color'], bg.inputs['Color'])
    # 수평 조도 E_h = ∫ L cosθ dω 를 몬테카를로로 재서 π 로 맞춤 (Blender 하늘 단위에 기대지 않게) — 아래 굽기에서 함
    bg.inputs['Strength'].default_value = 1.0

sc.render.engine = 'CYCLES'
cy = sc.cycles
try:
  prefs = bpy.context.preferences.addons['cycles'].preferences
  cy.device = 'CPU'
except Exception: pass
cy.samples = SAMPLES; cy.use_denoising = True
cy.max_bounces = max(1, BOUNCES + 1) + (1 if GLOSS else 0); cy.diffuse_bounces = BOUNCES; cy.glossy_bounces = 1 if GLOSS else 0; cy.transmission_bounces = 0
cy.transparent_max_bounces = 16; cy.volume_bounces = 0; cy.caustics_reflective = False; cy.caustics_refractive = False
cy.sample_clamp_indirect = 0; cy.sample_clamp_direct = 0
sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
sc.render.film_transparent = True   # 알파 = 물체 덮임 (하늘 화소를 비교에서 뺌)

def render_to(path):
  sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32'
  sc.render.filepath = path
  bpy.ops.render.render(write_still=True)
  img = bpy.data.images.load(path)
  a = np.array(img.pixels[:], dtype=np.float32).reshape(img.size[1], img.size[0], 4)[::-1]
  bpy.data.images.remove(img)
  return a

scale = 1.0
if SKY == 'clear-sky':
  # 하늘 수평 조도 재기: 빈 장면에서 위를 보는 반구 — 땅 없는 작은 평면의 휘도 (알베도 1) = E_h/π
  probe = bpy.data.meshes.new('probe'); probe.from_pydata([(-0.5, -0.5, 0), (0.5, -0.5, 0), (0.5, 0.5, 0), (-0.5, 0.5, 0)], [], [(0, 1, 2, 3)])
  po = bpy.data.objects.new('probe', probe); sc.collection.objects.link(po)
  pm = bpy.data.materials.new('pm'); pm.use_nodes = True; clay(pm); pm.node_tree.nodes['Diffuse BSDF'].inputs['Color'].default_value = (1, 1, 1, 1)
  probe.materials.append(pm)
  hide = [o for o in sc.objects if o.type == 'MESH' and o is not po]
  for o in hide: o.hide_render = True
  pc = bpy.data.cameras.new('pc'); pco = bpy.data.objects.new('pc', pc); sc.collection.objects.link(pco); pc.type = 'ORTHO'; pc.ortho_scale = 0.5
  pco.location = (0, 0, 10); pco.rotation_euler = (0, 0, 0); sc.camera = pco
  rx, ry, ss = sc.render.resolution_x, sc.render.resolution_y, cy.samples
  sc.render.resolution_x = sc.render.resolution_y = 16; cy.samples = 512
  a = render_to(os.path.join(OUT, f'_{tag}-probe.exr'))
  L = float(a[..., :3].mean())   # = E_h / π (알베도 1)
  scale = 1.0 / max(L, 1e-9)
  bg.inputs['Strength'].default_value = scale
  for o in hide: o.hide_render = False
  bpy.data.objects.remove(po); bpy.data.objects.remove(pco)
  sc.render.resolution_x, sc.render.resolution_y, cy.samples = rx, ry, ss
  sc.camera = cam
  os.remove(os.path.join(OUT, f'_{tag}-probe.exr'))

a4 = render_to(os.path.join(OUT, f'{tag}.exr'))
a = a4[..., :3]
np.save(os.path.join(OUT, f'{tag}.npy'), a.astype(np.float32))
np.save(os.path.join(OUT, f'{tag}.mask.npy'), (a4[..., 3] > 0.5).astype(np.uint8))
# 미리보기: 선형 → sRGB (클램프)
pv = np.clip(a, 0, 1); pv = np.where(pv <= 0.0031308, pv * 12.92, 1.055 * pv ** (1 / 2.4) - 0.055)
im = bpy.data.images.new('pv', a.shape[1], a.shape[0], alpha=False)
im.pixels[:] = np.concatenate([pv[::-1], np.ones(pv.shape[:2] + (1,), np.float32)], axis=2).ravel()
im.filepath_raw = os.path.join(OUT, f'{tag}.png'); im.file_format = 'PNG'; im.save()
tris = sum(len(o.data.polygons) for o in sc.objects if o.type == 'MESH')
json.dump({ 'view': meta['view'], 'sky': SKY, 'bounces': BOUNCES, 'samples': SAMPLES, 'res': RES, 'albedo': ALBEDO, 'gloss': GLOSS, 'skyScale': scale, 'tris': tris,
  'seconds': round(time.time() - t0, 1), 'mean': float(a.mean()), 'blender': bpy.app.version_string, 'export': {k: meta.get(k) for k in ('tris', 'skipped', 'cutTris', 'treeInstances', 'radius', 'ground')} },
  open(os.path.join(OUT, f'{tag}.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('GI-CYCLES DONE', tag, round(time.time() - t0, 1), 's')
