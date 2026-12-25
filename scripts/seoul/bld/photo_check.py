"""Self-check before submit (orchestrator 2026-12-11): render the built model from the photo cameras that see each face and put it next
to the photo — one row per cut: photo | model (Workbench) | 50 % overlay. Runs in the Blender lane, no maplab, no render lock.
  RENDER_LANE=blender node scripts/render/render-lock.mjs run -- <blender> -b --factory-startup -P scripts/seoul/bld/photo_check.py -- <area> <id> [per_face=2] [maxdist=30]
  then: python scripts/seoul/bld/photo_check.py <area> <id> --sheet   → bld/<id>/work/photocheck.jpg"""
import sys, os, json, math
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
A, BID = argv[0], argv[1]
R = f'C:/VeniceWeb/refs/roadview/{A}/bld/{BID}'; W_ = f'{R}/work'; OUT = f'{W_}/photocheck'
cov = json.load(open(f'{W_}/coverage.json', encoding='utf8'))
PER = int(argv[2]) if len(argv) > 2 and argv[2][0].isdigit() else 2; MAXD = float(argv[3]) if len(argv) > 3 and argv[3][0].isdigit() else 30
picks = []; seen = set()
for face, v in cov.items():
    k = 0
    for q in v['best']:
        if q['dist'] > MAXD or q['shot'] in seen or 'cam' not in q: continue
        picks.append(dict(q, face=face)); seen.add(q['shot']); k += 1
        if k >= PER: break
FORCE = f'{OUT}/force.json'
if os.path.exists(FORCE) and '--force' in argv: picks = json.load(open(FORCE, encoding='utf8'))      # explicit cuts to check (review requests)
if '--sheet' not in argv:
    import bpy
    spec = json.load(open(f'{R}/spec.json', encoding='utf8')); key = spec['key']
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=f'{R}/out/{BID}.glb')
    sc = bpy.context.scene
    try: sc.render.engine = 'BLENDER_WORKBENCH'
    except TypeError as e: print('engine', e)
    sh = sc.display.shading; sh.light = 'STUDIO'; sh.color_type = 'VERTEX'; sh.show_cavity = True
    os.makedirs(OUT, exist_ok=True)
    for i, q in enumerate(picks):
        x, z, rig, hd, pd, fov, Wd, Hd = q['cam']
        cam = bpy.data.objects.new(f'c{i}', bpy.data.cameras.new(f'c{i}')); sc.collection.objects.link(cam); sc.camera = cam
        cam.data.sensor_fit = 'VERTICAL'; cam.data.angle = math.radians(fov); cam.data.clip_end = 500
        cam.location = (x - key[0], -(z - key[1]), rig); cam.rotation_euler = (math.radians(90 + pd), 0, -math.radians(hd))
        sc.render.resolution_x, sc.render.resolution_y = Wd // 2, Hd // 2; sc.render.film_transparent = True
        p = os.path.abspath(f"{OUT}/{i:02d}.png").replace('\\', '/'); sc.render.filepath = p
        sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
        bpy.ops.render.render(write_still=True)
        if not os.path.exists(p): bpy.data.images['Render Result'].save_render(filepath=p)
    json.dump(picks, open(f'{OUT}/picks.json', 'w', encoding='utf8'), ensure_ascii=False)
    print('PHOTOCHECK', len(picks))
else:
    from PIL import Image, ImageDraw
    picks = json.load(open(f'{OUT}/picks.json', encoding='utf8')); rows = []
    for i, q in enumerate(picks):
        ph = Image.open(q['file']).convert('RGB').resize((700, 430)); m = Image.open(f'{OUT}/{i:02d}.png').convert('RGBA').resize((700, 430))
        mo = Image.new('RGB', (700, 430), (40, 40, 40)); mo.paste(m, (0, 0), m)
        ov = ph.copy(); ov.paste(Image.blend(ph, mo, 0.55), (0, 0), m)
        r = Image.new('RGB', (2100, 430)); r.paste(ph, (0, 0)); r.paste(mo, (700, 0)); r.paste(ov, (1400, 0))
        d = ImageDraw.Draw(r); d.rectangle([0, 0, 460, 16], fill=(0, 0, 0)); d.text((3, 2), f"{BID} {q['face']} ← {q['shot']} {q['dist']} m {q['ang']}°", fill=(255, 255, 0)); rows.append(r)
    s = Image.new('RGB', (2100, 430 * len(rows)))
    for i, r in enumerate(rows): s.paste(r, (0, 430 * i))
    s.save(f'{W_}/photocheck.jpg', quality=84); print('SHEET', f'{W_}/photocheck.jpg', s.size)
