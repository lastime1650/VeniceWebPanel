# Standard street-furniture models, headless Blender → one GLB per model.
#  RENDER_LANE=blender node scripts/render/render-lock.mjs run -- "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup -P scripts/seoul/street/models.py -- <outdir>
# Units m. Blender Z up; the model's FRONT faces Blender -Y (→ three.js +Z after glTF export). Origin = ground at the foot.
# Materials are named slots only (galv, darkPaint, greyPaint, lensR/lensY/lensG, pedR/pedG, glass, red, canvas, signFace,
# signBack, led, roof, plate*, green, white, concrete); streetFurniture.ts swaps them for the project's CC0 PBR materials.
# Dimensions (standard forms; sources in scripts/seoul/street/MODELS.md):
#  signal pole Ø267 (경찰청 교통신호기 설치·관리 매뉴얼: 강관 Ø216–267), arm Ø165→114, heads 300 mm lenses
#  (횡형 3색 1,150 × 380, 4색 1,500 × 380, 종형 380 × 1,150; 보행등 2색 종형 360 × 760),
#  sign post Ø76.3 (도로안전시설 설치 및 관리지침 표지 지주), plates 600/900 mm (도로교통법 시행규칙 별표6 크기 기준 중 시가지),
#  street lamp 10 m single arm (서울시 가로등 표준), hydrant 지상식 H 900, shelter 서울시 표준형 승차대 (길이 ~8 m, 깊이 1.6 m, 높이 2.6 m).
import bpy, bmesh, math, sys, os
from mathutils import Matrix, Vector

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'C:/VeniceWeb/data/seoul/street-work/models'
os.makedirs(OUT, exist_ok=True)
MATS = {}
def mat(name):
    if name not in MATS:
        m = bpy.data.materials.new(name); m.use_nodes = True; MATS[name] = m
    return MATS[name]

def clear():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)

def obj_from_bm(bm, name, material):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(mat(material)); return o

def cyl(r1, r2, h, seg=16, at=(0, 0, 0), material='galv', rot=None, caps=True, name='c'):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, segments=seg, radius1=r1, radius2=r2, depth=h)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, h / 2))
    if rot is not None: bmesh.ops.transform(bm, matrix=rot, verts=bm.verts)
    bmesh.ops.translate(bm, verts=bm.verts, vec=at)
    return obj_from_bm(bm, name, material)

def box(sx, sy, sz, at=(0, 0, 0), material='greyPaint', name='b'):
    """box centred on at (x, y) with its bottom at at.z"""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(at[0], at[1], at[2] + sz / 2))
    return obj_from_bm(bm, name, material)

def disc(r, seg, at, material, normal='-Y', name='d', depth=0.004):
    """flat plate facing -Y (front)"""
    bm = bmesh.new(); bmesh.ops.create_circle(bm, cap_ends=True, segments=seg, radius=r)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    bmesh.ops.translate(bm, verts=bm.verts, vec=at)
    return obj_from_bm(bm, name, material)

def poly_plate(pts, at, material, name='p', thick=0.006, uv_box=None):
    """polygon in the XZ plane (pts in plate coords, metres) with front face at -Y; UV = plate bbox → 0..1"""
    bm = bmesh.new()
    vs = [bm.verts.new((at[0] + x, at[1] - thick / 2, at[2] + z)) for x, z in pts]
    f = bm.faces.new(vs)
    bm.normal_update()
    if f.normal.y > 0: f.normal_flip()
    ex = bmesh.ops.extrude_face_region(bm, geom=[f])
    nv = [v for v in ex['geom'] if isinstance(v, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=nv, vec=(0, thick, 0))
    uv = bm.loops.layers.uv.new()
    xs = [p[0] for p in pts]; zs = [p[1] for p in pts]
    x0, x1, z0, z1 = uv_box or (min(xs), max(xs), min(zs), max(zs))
    for fc in bm.faces:
        for l in fc.loops:
            l[uv].uv = ((l.vert.co.x - at[0] - x0) / (x1 - x0), (l.vert.co.z - at[2] - z0) / (z1 - z0))
    o = obj_from_bm(bm, name, material)
    # back faces (normal +Y) and the rim get signBack
    o.data.materials.append(mat('signBack'))
    for p in o.data.polygons:
        if p.normal.y > -0.5: p.material_index = 1
    return o

def ring(n, r, rot0=0.0): return [(r * math.cos(rot0 + 2 * math.pi * k / n), r * math.sin(rot0 + 2 * math.pi * k / n)) for k in range(n)]

def export(name):
    bpy.ops.object.select_all(action='SELECT')
    bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
    bpy.ops.object.join()
    o = bpy.context.active_object; o.name = name
    bpy.ops.object.shade_flat()
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', export_format='GLB', use_selection=True, export_apply=True,
                              export_yup=True, export_materials='EXPORT', export_image_format='NONE')
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    print('MODEL', name, tris, 'tris'); clear()

ROT_Y = Matrix.Rotation(math.pi / 2, 4, 'X')   # cylinder along -Y (front) when combined below

# ── poles and arms (unit length; scaled by the loader along the axis)
clear(); cyl(0.1335, 0.1335, 1.0, 20, material='galv'); export('pole267')
clear(); cyl(0.0382, 0.0382, 1.0, 12, material='galv'); cyl(0.042, 0.042, 0.04, 12, at=(0, 0, 0.96), material='galv'); export('pole76')
clear(); box(0.5, 0.5, 0.025, material='galv'); cyl(0.17, 0.15, 0.35, 20, at=(0, 0, 0.025), material='galv')
for sx in (-1, 1):
    for sy in (-1, 1): cyl(0.018, 0.018, 0.06, 6, at=(sx * 0.19, sy * 0.19, 0.025), material='galv')
export('flange267')
# arm: along -Y from the pole axis, unit length (loader scales Y); tube Ø140 + gusset at the pole
clear(); cyl(0.07, 0.07, 1.0, 12, material='galv', rot=Matrix.Rotation(math.pi / 2, 4, 'X')); export('armUnit')
clear(); box(0.30, 0.22, 0.55, at=(0, -0.05, -0.30), material='galv'); cyl(0.145, 0.145, 0.6, 20, at=(0, 0, -0.32), material='galv'); export('armClamp')

# ── signal heads (centred on their mounting point; lenses face -Y). Housing dark grey, visors, 300 mm lenses.
def head(name, n, vertical, cols, lens=0.15, pitch=0.38):
    clear()
    L = n * pitch + 0.02
    sx, sz = (0.38, L) if vertical else (L, 0.38)
    box(sx, 0.26, sz, at=(0, 0.04, -sz / 2), material='darkPaint')
    box(sx + 0.12, 0.02, sz + 0.12, at=(0, 0.18, -sz / 2 - 0.06), material='darkPaint')   # backplate
    for k in range(n):
        off = -L / 2 + pitch * (k + 0.5)
        cx, cz = (0, -off) if vertical else (off, 0)
        disc(lens, 20, (cx, -0.091, cz), cols[k], name='lens')
        # visor (half tube above the lens)
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=False, segments=16, radius1=lens + 0.02, radius2=lens + 0.02, depth=0.22)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < -0.01], context='VERTS')
        bmesh.ops.transform(bm, matrix=Matrix.Rotation(-math.pi / 2, 4, 'X'), verts=bm.verts)
        bmesh.ops.translate(bm, verts=bm.verts, vec=(cx, -0.2, cz)); obj_from_bm(bm, 'visor', 'darkPaint')
    export(name)
head('head_h3', 3, False, ['lensR', 'lensY', 'lensG'])
head('head_h4', 4, False, ['lensR', 'lensY', 'lensGa', 'lensG'])
head('head_h2', 2, False, ['lensR', 'lensG'])
head('head_v3', 3, True, ['lensR', 'lensY', 'lensG'])
head('head_v4', 4, True, ['lensR', 'lensY', 'lensGa', 'lensG'])
head('head_v2', 2, True, ['lensR', 'lensG'])
head('head_aux2', 2, True, ['lensR', 'lensG'], lens=0.1, pitch=0.26)
head('head_aux3', 3, True, ['lensR', 'lensY', 'lensG'], lens=0.1, pitch=0.26)
head('head_var', 3, False, ['lensR', 'lensY', 'lensG'])
# pedestrian 2-colour (종형 360 × 760, square lenses with figures on the face texture)
clear(); box(0.36, 0.24, 0.80, at=(0, 0.04, -0.40), material='darkPaint')
poly_plate([(-0.15, -0.15), (0.15, -0.15), (0.15, 0.15), (-0.15, 0.15)], (0, -0.085, 0.19 - 0.40 + 0.0), 'pedR', name='pr')
poly_plate([(-0.15, -0.15), (0.15, -0.15), (0.15, 0.15), (-0.15, 0.15)], (0, -0.085, -0.19 - 0.40 + 0.0), 'pedG', name='pg')
box(0.40, 0.02, 0.86, at=(0, 0.17, -0.83), material='darkPaint')
export('head_ped')

# ── sign plates (front -Y, centred at origin); UV square over the plate bbox; 'signFace' gets the drawing
S = 0.6
plates = {
    'plate_circle': ring(32, S / 2, math.pi / 2),
    'plate_tri': [(-0.45, -0.26), (0.45, -0.26), (0, 0.52)],
    'plate_invtri': [(-0.45, 0.26), (0, -0.52), (0.45, 0.26)],
    'plate_pent': [(-0.33, -0.377), (0.33, -0.377), (0.33, -0.166), (0.0, 0.377), (-0.33, -0.166)],  # 별표6 321·322·324 오각형 (ar=0.875)
    'plate_square': [(-S / 2, -S / 2), (S / 2, -S / 2), (S / 2, S / 2), (-S / 2, S / 2)],
    'plate_rect_v': [(-0.29, -0.36), (0.29, -0.36), (0.29, 0.36), (-0.29, 0.36)],                    # 별표6 331 세로직사각 (전용차로)
    'plate_oct': ring(8, 0.4, math.pi / 8),
    'plate_aux': [(-0.3, -0.125), (0.3, -0.125), (0.3, 0.125), (-0.3, 0.125)],                       # 별표6 띠형 보조표지 (2.4:1)
    'plate_aux_med': [(-0.30, -0.18), (0.30, -0.18), (0.30, 0.18), (-0.30, 0.18)],                   # 별표6 중형 보조표지 (406·411, 1.67:1)
    'plate_aux_sq': [(-0.28, -0.28), (0.28, -0.28), (0.28, 0.28), (-0.28, 0.28)],                    # 별표6 정사각 보조표지 (409·417·418·419·422·427·428, 1:1)
}
for nm, pts in plates.items():
    clear(); poly_plate(pts, (0, 0, 0), 'signFace', name=nm)
    h_clamp = 0.18 if nm == 'plate_aux' else 0.30
    box(0.08, 0.05, h_clamp, at=(0, 0.032, -h_clamp / 2), material='galv')   # 후면 지주/가로팔 고정 클램프
    export(nm)
# 가로팔 하단 보조표지용 수직 연결 브래킷 (단위 높이 1 m → 로더가 보조표지~가로팔/본표지 거리에 맞춰 Y 스케일)
clear()
for sx in (-0.15, 0.15):
    box(0.032, 0.022, 1.0, at=(sx, 0.028, 0.0), material='galv')
export('auxHanger')

# ── street lamp (서울 표준 단주 단등 10 m): tapered pole, one arm 1.8 m toward the front, flat LED head
clear(); box(0.36, 0.36, 0.02, material='galv'); cyl(0.11, 0.065, 9.6, 16, at=(0, 0, 0.02), material='greyPaint')
box(0.14, 0.02, 0.35, at=(0, -0.1, 0.6), material='greyPaint')
pts = [Vector((0, -0.05 - 1.8 * math.sin(t * math.pi / 2), 9.0 + 0.55 * math.sin(t * math.pi))) for t in [k / 8 for k in range(9)]]
for a, b in zip(pts[:-1], pts[1:]):
    d = b - a; L = d.length; rot = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    cyl(0.04, 0.04, L, 10, at=a, rot=rot, material='greyPaint')
box(0.34, 0.72, 0.09, at=(0, -1.95, 8.95), material='greyPaint'); box(0.28, 0.6, 0.01, at=(0, -1.95, 8.94), material='led')
export('lamp')
# security lamp (안심귀갓길 보안등): 6 m pole + 0.8 m arm + small head
clear(); cyl(0.07, 0.05, 6.0, 12, material='greyPaint'); cyl(0.03, 0.03, 0.8, 8, at=(0, 0, 5.8), rot=Matrix.Rotation(math.pi / 2, 4, 'X'), material='greyPaint')
box(0.22, 0.4, 0.07, at=(0, -0.9, 5.72), material='greyPaint'); box(0.18, 0.32, 0.008, at=(0, -0.9, 5.715), material='led')
export('secLamp')

# ── bus
def shelter(name, length, depth=1.6, h=2.6, glass_back=True, bench=True):
    clear()
    for x in [-length / 2 + 0.05, length / 2 - 0.05]:
        for y in (0.65, -0.55): box(0.1, 0.1, h, at=(x, y, 0), material='greyPaint')
    box(length + 0.3, depth + 0.3, 0.12, at=(0, 0.05, h), material='roof')
    box(length + 0.3, depth + 0.3, 0.02, at=(0, 0.05, h - 0.02), material='greyPaint')
    if glass_back:
        box(length - 0.2, 0.02, h - 0.25, at=(0, 0.72, 0.15), material='glass')
        for x in (-length / 2 + 0.05, length / 2 - 0.05): box(0.02, 1.2, h - 0.35, at=(x, 0.1, 0.2), material='glass')
    if bench:
        box(min(length - 1.2, 3.6), 0.4, 0.05, at=(-0.4, 0.4, 0.45), material='greyPaint'); box(min(length - 1.2, 3.6), 0.05, 0.4, at=(-0.4, 0.2, 0.05), material='greyPaint')
    # 서울시 표준 다크그레이 독립 세로형 BIT(버스도착안내단말기) 함체 + 전면 LCD 디스플레이
    bx = length / 2 - 0.52
    box(0.74, 0.20, 2.24, at=(bx, 0.22, 0.0), material='darkPaint')
    box(0.78, 0.24, 0.06, at=(bx, 0.22, 2.24), material='greyPaint')
    box(0.64, 0.03, 1.38, at=(bx, 0.105, 0.72), material='plateInfo')
    export(name)
shelter('busShelter', 8.0)
shelter('taxiShelter', 4.0, bench=True)
shelter('brtShelter', 25.0, depth=3.0, h=3.2, glass_back=False)
# 서울시 표준 버스정류소 표지판 (서울기와진회색 슬림 스탠드형: 하부 지주 + 상단 독립 사인보드 함체, 지주 관통 0%)
clear()
box(0.32, 0.26, 0.05, at=(0, 0, 0), material='darkPaint')
box(0.11, 0.075, 1.67, at=(0, 0, 0.05), material='darkPaint')
box(0.50, 0.065, 0.88, at=(0, 0, 1.72), material='darkPaint')
box(0.46, 0.072, 0.82, at=(0, 0, 1.75), material='plateBus')
export('busPole')
# 서울시 표준 택시승차대 표지 (다크그레이 지주 + 외곽 프레임 + 양면 표지판)
clear()
box(0.26, 0.26, 0.04, at=(0, 0, 0), material='darkPaint')
cyl(0.042, 0.042, 2.95, 12, material='darkPaint')
box(0.54, 0.045, 0.72, at=(0, -0.055, 2.16), material='darkPaint')
box(0.50, 0.052, 0.68, at=(0, -0.055, 2.18), material='plateTaxi')
export('taxiPole')

# ── hydrant (지상식, H 900): body, bonnet, two side outlets, base
clear(); cyl(0.16, 0.16, 0.08, 16, material='red'); cyl(0.11, 0.11, 0.7, 16, at=(0, 0, 0.08), material='red')
cyl(0.13, 0.05, 0.14, 16, at=(0, 0, 0.78), material='red')
for s in (-1, 1): cyl(0.045, 0.045, 0.12, 10, at=(s * 0.1, 0, 0.55), rot=Matrix.Rotation(math.pi / 2, 4, 'Y'), material='red')
cyl(0.055, 0.055, 0.1, 10, at=(0, -0.1, 0.45), rot=Matrix.Rotation(math.pi / 2, 4, 'X'), material='red')
export('hydrant')
clear(); cyl(0.33, 0.33, 0.015, 24, material='castIron'); export('hydrantLid')

# ── CCTV pole (6 m) + 1 m arm + housing + framed notice plate with band clamps
clear(); cyl(0.08, 0.06, 6.0, 12, material='greyPaint'); cyl(0.03, 0.03, 1.0, 8, at=(0, 0, 5.8), rot=Matrix.Rotation(math.pi / 2, 4, 'X'), material='greyPaint')
box(0.16, 0.42, 0.16, at=(0, -1.0, 5.6), material='white'); cyl(0.09, 0.09, 0.18, 12, at=(0.0, -0.3, 5.45), material='white')
box(0.54, 0.04, 0.76, at=(0, -0.105, 2.52), material='darkPaint')
box(0.50, 0.046, 0.72, at=(0, -0.105, 2.54), material='plateCctv')
for cz in (2.68, 3.08): cyl(0.082, 0.082, 0.04, 12, at=(0, 0, cz), material='galv')
export('cctv')
# smart pole (통합 지주 10 m: 기본 가로등 머리 + 모듈 함)
clear(); box(0.4, 0.4, 0.02, material='galv'); cyl(0.13, 0.1, 10.0, 16, material='greyPaint')
for zz in (2.6, 4.4): box(0.3, 0.3, 0.6, at=(0, 0, zz), material='greyPaint')
cyl(0.04, 0.04, 1.6, 8, at=(0, 0, 9.6), rot=Matrix.Rotation(math.pi / 2, 4, 'X'), material='greyPaint')
box(0.34, 0.7, 0.09, at=(0, -1.6, 9.5), material='greyPaint'); box(0.28, 0.58, 0.01, at=(0, -1.6, 9.49), material='led')
export('smartPole')

# ── 그늘막 (open parasol Ø 5 m, mast 3.6 m) + folded variant
clear(); box(0.6, 0.6, 0.15, material='concrete'); cyl(0.06, 0.06, 3.6, 12, material='white')
bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=2.5, radius2=0.08, depth=0.7)
bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, 3.0 + 0.35)); obj_from_bm(bm, 'canopy', 'canvas'); export('shadeOpen')
clear(); box(0.6, 0.6, 0.15, material='concrete'); cyl(0.06, 0.06, 3.6, 12, material='white'); cyl(0.22, 0.08, 2.2, 8, at=(0, 0, 1.3), material='canvas'); export('shadeClosed')

# ── 따릉이: 서울시 화이트+연두 투톤 슬림 키오스크 + 거치대 (0.8 m pitch)
clear()
box(0.54, 0.36, 0.08, at=(0, 0, 0.0), material='darkPaint')
box(0.46, 0.26, 1.56, at=(0, 0, 0.08), material='white')
box(0.48, 0.28, 0.20, at=(0, 0, 1.64), material='green')
for sx in (-0.235, 0.235): box(0.02, 0.27, 1.56, at=(sx, 0, 0.08), material='green')
box(0.42, 0.025, 0.62, at=(0, -0.135, 0.96), material='screen')
export('bikeKiosk')
clear(); box(0.12, 0.25, 0.75, material='greyPaint'); box(0.1, 0.06, 0.06, at=(0, -0.15, 0.55), material='green'); box(0.12, 0.6, 0.06, at=(0, -0.3, 0.0), material='greyPaint'); export('bikeDock')

# ── 안심 시설 plate (서울시 안심귀갓길 112 비상벨 안내판): 3 m 다크그레이 지주 + 외곽 프레임 + 0.44 × 0.66 표지판
clear(); cyl(0.038, 0.038, 3.0, 10, material='darkPaint')
box(0.46, 0.038, 0.68, at=(0, -0.058, 1.58), material='darkPaint')
box(0.43, 0.044, 0.64, at=(0, -0.058, 1.60), material='plateSafe')
export('safePlate')

# ── standalone public toilet (6 × 3 × 3.2 m), lift and station elevator (glass boxes)
clear(); box(6.0, 3.0, 3.0, material='concreteWall'); box(6.4, 3.4, 0.2, at=(0, 0, 3.0), material='roof')
for x in (-1.6, 1.6): box(0.9, 0.05, 2.1, at=(x, -1.51, 0), material='darkPaint')
export('toilet')
def glassbox(name, w, d, h):
    clear(); box(w, d, 0.1, material='greyPaint')
    for x in (-w / 2 + 0.04, w / 2 - 0.04):
        for y in (-d / 2 + 0.04, d / 2 - 0.04): box(0.08, 0.08, h, at=(x, y, 0), material='greyPaint')
    box(w - 0.08, 0.02, h - 0.2, at=(0, d / 2 - 0.04, 0.1), material='glass'); box(0.02, d - 0.08, h - 0.2, at=(-w / 2 + 0.04, 0, 0.1), material='glass')
    box(0.02, d - 0.08, h - 0.2, at=(w / 2 - 0.04, 0, 0.1), material='glass'); box(w * 0.45, 0.02, h - 0.4, at=(w * 0.25, -d / 2 + 0.04, 0.1), material='glass')
    box(w * 0.5, 0.06, 2.1, at=(-w * 0.22, -d / 2 + 0.02, 0.1), material='steelDoor')
    box(w + 0.2, d + 0.2, 0.25, at=(0, 0, h), material='greyPaint')
    export(name)
glassbox('elevator', 2.4, 2.4, 3.4)
glassbox('lift', 1.6, 1.6, 2.6)

# ── line facilities (panel along -Y = three.js +Z, unit length 1 m scaled by the loader to the panel pitch)
# 무단횡단 방지 울타리 (양재 강남대로 실측: 검은 기둥 쌍, 노란 반사띠, 회색 가로대 2 단, 높이 ~0.9 m) — one post pair per panel
clear(); box(0.06, 0.06, 0.95, at=(0.0, -0.0, 0), material='darkPaint'); box(0.065, 0.02, 0.08, at=(0.0, -0.035, 0.8), material='yellow')
for zz in (0.35, 0.8): box(0.04, 1.0, 0.05, at=(0, -0.5, zz), material='greyPaint')
export('medianFence')
# W빔 가드레일 (도로안전시설 설치 및 관리지침: 레일 높이 0.6–0.8 m, 기둥 Ø139.8, 2 m 간격)
clear(); cyl(0.07, 0.07, 1.0, 10, material='galv'); box(0.1, 0.12, 0.2, at=(0.08, 0, 0.6), material='galv')
box(0.05, 1.0, 0.31, at=(0.15, -0.5, 0.55), material='galv'); export('guardrail')
# 충격흡수시설 (노란 쿠션 모듈 1 m)
clear(); box(0.7, 0.95, 0.85, at=(0, -0.5, 0), material='yellow'); box(0.72, 0.04, 0.12, at=(0, -0.95, 0.6), material='darkPaint'); export('cushion')
# 음향신호기 (보행 신호 지주에 다는 상자, 약 220 × 120 × 320, 앞 스피커 망 + 버튼)
clear(); box(0.22, 0.12, 0.32, at=(0, 0, -0.16), material='yellow'); box(0.16, 0.01, 0.12, at=(0, -0.065, 0.0), material='darkPaint'); cyl(0.03, 0.03, 0.02, 12, at=(0, -0.06, -0.1), rot=Matrix.Rotation(math.pi / 2, 4, 'X'), material='darkPaint'); export('acoustic')
print('DONE2')
