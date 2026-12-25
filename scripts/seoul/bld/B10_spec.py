"""B10 송암5빌딩 — measured constants → refs/roadview/yangjae/bld/B10/spec.json (bldlib schema).
  python scripts/seoul/bld/B10_spec.py
Frame: map metres, x east, z south; heights above the sidewalk at the building (base alt 57.4, as B18's 남부순환로 sidewalk).
Captures: refs/roadview/yangjae/bld/B10/<pano>/ (14 panos, 467 shots, coverage.md). Every number carries its source in EVID."""
import json, math, os
OUT = 'refs/roadview/yangjae/bld/B10/spec.json'
BASE_ALT = 57.4

# ── plan (2026-12-11): NGII 1:5,000 연속수치지도 surveyed ring 892377 '송암빌딩' (190.7 m², NMLY 16) with sub-metre jogs merged —
#    = 건축물대장 건축면적 191.56 ✓; same shape as the OSM ring (187.3 m²) shifted ≈1.4 m east. The interim 8.5 m slab (169 m²) was wrong:
#    it came from an OSM-area estimate (≈240) that was never computed
FP = [(-7093.24, 1929.95), (-7084.61, 1928.09), (-7075.79, 1948.3), (-7077.94, 1948.9), (-7091.54, 1941.38), (-7091.83, 1938.72), (-7090.38, 1938.07), (-7092.97, 1932.29)]
#      0 NW               1 NE               2 SE (E face end)  3 S-E              4 SW               5                  6 notch            7
def L(a, b): return math.dist(a, b)

# ── levels (heights above base; picks from 3qWU (alt 56.95, −0.45 to base))
FL1 = 5.0; FP_ = 3.59; NF = 15
FLOORS = [round(FL1 + FP_ * k, 2) for k in range(NF - 1)]       # 2F..15F slabs
ROOF = round(FL1 + FP_ * (NF - 1), 2)                            # 55.26
SCREEN = 59.0; CORE = 61.6
LEV = {'1F': 0.0, **{f'{k + 2}F': v for k, v in enumerate(FLOORS)}, 'RF': ROOF, 'screen': SCREEN, 'core': CORE}

# ── materials (Poly Haven CC0; tint ≈ albedo read off the shots, PH_MEAN normalises texture brightness in the loader)
STONE_D = {'mat': 'ph:granite_tile', 'tint': '#56595c'}             # dark grey stone piers / west faces (3qWU s0-mid, WWin F7)
STONE_L = {'mat': 'ph:granite_tile_03', 'tint': '#a3a5a6|r90'}      # light grey granite, physical albedo (a darker tint to offset map light was reverted 2026-12-12)       # east face: light grey granite 1.2 × 0.6 (HZV s1-podium, p7JN whole)
G_CW, SP_CW = '#8fa7a4', '#b4bcbb'                                     # south curtain: pale grey-green glass, light floor bands (3qWU s0-mid/top)
G_RIB = '#5d7a86'                                                      # review 2026-12-12: glass reads blue-grey (169:194), not green                                                      # east ribbon windows: green glass (HZV s1-podium)
G_SLIT = '#3f6b5c'                                                     # narrow vertical green slit in the west pier (3qWU s0-podium/mid)
FRAME_CW, FRAME_R = '#c3c8c7', '#7d8384'

EVID = {
  'floors': '3qWU F5-210 s0-mid/top (65.6 m, inc 1°, perp): floor sign rows 7F 25.2, 11F 40.2, 14F 50.5, top floor seam 55.8, curtain top 59.5, core 62.0 above cam (alt 56.95) → 1F 5.0, 3.59 × 14, roof 55.3, glass screen 59.0, core 61.6 (spec 60.9 ✓), 15 floors ✓ (vworld)',
  'south face': '3qWU s0-podium/mid/top + whole: pale grey-green curtain wall over the whole face (u 0–14.1 from the SE corner), mullions ≈0.95, a transom at every slab and one at sill height, lighter floor bands; dark grey stone pier at the W end (u 14.1–15.5) with a narrow green slit; the curtain rises past the roof as a screen to 59.0',
  'east face': 'p7JN F3-067-whole, HZV s0–s3 (8 m), 4I-r whole: light grey granite cladding, one green ribbon window per floor (≈1.3 m, sill 0.9, mullions ≈1.0) over most of the face, CCTV domes; ground floor shops (CU purple fascia + frosted glass, pharmacy, eye clinic entrance board)',
  'SE corner': '4I-r whole, HZV s3: the south curtain wraps round the 2.2 m SE return',
  'west faces': 'WWin F7-246 whole (48 m perp), 3qWU: dark grey stone with the narrow green slit window column; ground behind the cooling-tower yard and trees (open parking per the street-session note "1층 열린 주차")',
  'north face': 'hjXm F1-337 whole (23.8 m, inc 33°), KDcp: light granite as the east face, small windows; ground floor shop (pharmacy) — window count inferred',
  'plan': 'NGII 892377 ring (190.7 m²) = ledger 191.56 = OSM shape (187.3) shifted ≈1.4 m E; 3qWU south glass 15.5 m = south edge 15.5 m ✓',
  'roof': 'aerial 0.25 m (work/aerial-lean.jpg, roof ring shifted 1.8 m SW for lean): dark roof slab along the east side, a green roof garden with trees on the west part behind the glass screen (photos: trees not seen over the screen from the street); core rises above the screen at the W end (3qWU top)',
}

def curtain(Lf, u0=0.0, u1=None, inferred=False):   # floors 2F–15F: clinics (floor signs on the south curtain, 3qWU s0-mid) → kind clinic
    u1 = Lf if u1 is None else u1
    z = {'type': 'curtain', 'u': [u0, u1], 'y': [FL1, SCREEN], 'bay': 0.95,
         'transoms': [round(f + t, 2) for f in FLOORS for t in (0.0, 0.9)] + [ROOF, SCREEN - 0.05],
         'spandrels': [(round(f - 0.35, 2), round(f + 0.25, 2)) for f in FLOORS] + [(ROOF - 0.35, ROOF + 0.25)],
         'out': 0.08, 'glass': G_CW, 'frameColor': FRAME_CW, 'spandrel': SP_CW, 'mullion': 0.07, 'mullionDepth': 0.16, 'roomBay': 3.8, 'roomDepth': 6.0, 'kind': 'clinic'}
    if inferred: z['inferred'] = True
    return z

def ribbons(Lf, u0, u1, inferred=False):
    z = {'type': 'ribbon', 'u': [u0, u1], 'y': [FL1, ROOF], 'floors': FLOORS, 'win': [0, 1.3, 0.9], 'glass': G_RIB, 'frameColor': FRAME_R,
         'mullionStep': 1.0, 'depth': 0.12, 'roomBay': 4.0, 'roomDepth': 5.0}
    if inferred: z['inferred'] = True
    return z

def shop_ground(Lf, u0, u1, inferred=False, depth=0.3, kind='none', shops=None):
    mul = [round(u0 + 1.25 * k, 2) for k in range(1, int((u1 - u0) / 1.25))]
    z = {'type': 'shopfront', 'u': [u0, u1], 'y': [0, FL1], 'cols': [], 'depth': depth, 'glassH': 3.3, 'transom': 2.6, 'fascia': STONE_L,
         'shopGlass': '#cfd8d6', 'frameColor': '#3a3d40', 'roomDepth': 7.0, 'mullions': mul, 'kind': kind, 'shops': shops or []}
    if inferred: z['inferred'] = True
    return z

L_N, L_E, L_SE, L_S = L(FP[0], FP[1]), L(FP[1], FP[2]), L(FP[2], FP[3]), L(FP[3], FP[4])
L_W = L(FP[4], FP[5]) + L(FP[5], FP[6]) + L(FP[6], FP[7]) + L(FP[7], FP[0])

# east face run goes NE → SE (u 0 at the NE corner); the sign spec measures u from the SE corner: u_sign = L_E − u
runs = [
  {'face': 'N', 'path': [0, 1], 'src': 'p169:194/239/284 (7–10 m), hjXm / KDcp F1-337',
   'zones': [{'type': 'clad', 'y': [0, SCREEN], 'wall': STONE_L},
             {'type': 'opening', 'u': [0.3, L_N - 0.3], 'y': [0, 3.6], 'floors': [0.0], 'win': [0, 3.6, 0.0], 'depth': 0.3, 'dark': '#2a2c2e', 'floorH': 3.9,
              'roomDepth': 9.0, 'colStep': 30, 'deck': {'mat': 'ph:concrete_wall_008', 'tint': '#9a9893'},
              'src': 'covered parking under the building: cars, accessible bay, grey back wall, row of AC units (169:239/284)'},
             {'type': 'louvre', 'u': [L_N - 2.5, L_N - 0.3], 'y': [5.4, 12.0], 'pitch': 0.12, 'depth': 0.2,
              'src': 'large louvre grille at the NE corner, 2F–3F (169:194/239)'},
             {'type': 'windows', 'floors': FLOORS, 'win': [1.6, 1.3, 0.9], 'bay': 2.8, 'first': 1.0, 'u': [0, L_N - 2.8], 'y': [FL1, ROOF],
              'glass': G_RIB, 'frameColor': FRAME_R, 'depth': 0.12, 'mullions': 1, 'roomDepth': 4.0, 'src': 'windows west of the louvre (169:194 upper, rhythm approximate)'}]},
  {'face': 'E', 'path': [1, 2], 'src': 'p7JN / HZV / 4I-r F3-067',
   'zones': [{'type': 'clad', 'y': [0, SCREEN], 'wall': STONE_L}, dict(ribbons(L_E, 1.2, L_E - 2.4), kind='clinic'),
             dict(shop_ground(L_E, 0.6, L_E - 0.4, shops=[[L_E - 3.0, L_E, 'clinic'], [L_E - 8.4, L_E - 3.0, 'retail'], [L_E - 15.8, L_E - 8.4, 'clinic'], [0.0, L_E - 15.8, 'retail']]),
                  cols=[round(L_E - 8.4, 2), round(L_E - 3.0, 2)], frosted='#c8d4cf', frostedU=[round(L_E - 8.4, 2), round(L_E - 3.0, 2)],
                  frostedSrc='CU store: pale filmed glass with stickers (rv-compare 167:194/239)')],
   'items': [{'t': 'door', 'u': round(L_E - 1.6, 2), 'leaves': 2, 'lw': 0.85, 'h': 2.3, 'depth': 0.3, 'frameColor': '#3a3d40',
              'src': 'HZV F3-067 s3-ground: lobby entrance beside the tall eye-clinic board at the SE end (±1 m)'},
             {'t': 'door', 'u': round(L_E - 6.2, 2), 'leaves': 1, 'lw': 0.95, 'h': 2.3, 'depth': 0.3, 'frameColor': '#3a3d40',
              'src': 'HZV s1-ground: CU door (Happy to CU sticker panel)'},
             {'t': 'box', 'u': round(L_E - 3.0, 2), 'w': 0.5, 'h': 0.8, 'd': 0.18, 'y0': 1.0, 'color': '#b9bbbc', 'face': [0.1, 0.9, 0.55, 0.62], 'knobs': [[0.85, 0.5]],
              'inferred': 'mail/directory box beside the lobby door (typical; not readable in the shots)'},
             {'t': 'pipe', 'u': 0.4, 'y1': ROOF, 's': 0.1, 'color': '#8e9396', 'inferred': 'downpipe at the NE corner'}] +
            [{'t': 'cyl', 'u': u, 'r': 0.09, 'out': 0.1, 'y0': y, 'y1': y + 0.18, 'color': '#e8e8e6', 'src': 'p7JN whole: CCTV domes on the east face'}
             for (u, y) in ((8.0, 12.6), (14.0, 12.6))],
   'kindSrc': 'east ground floor from the signs: eye-clinic lobby (B10-03/06/07) at the SE end, CU (B10-08, retail), 양재미소약국 (B10-01, pharmacy → clinic-type waiting counter); north part retail per the 351길 shots (HZV s0)'},
  {'face': 'SE', 'path': [2, 3], 'src': '4I-r: curtain wraps the SE return', 'zones': [curtain(L_SE)]},
  {'face': 'S', 'path': [3, 4], 'src': '3qWU s0-podium/mid/top (perp 65.6 m)',
   'zones': [{'type': 'clad', 'y': [0, SCREEN], 'wall': STONE_D}, curtain(L_S, 0.0, 14.1),
             {'type': 'windows', 'floors': [FL1], 'win': [0.45, ROOF - FL1 - 0.6, 0.3], 'bay': 10, 'first': 14.6, 'u': [14.1, L_S], 'y': [FL1, ROOF],
              'glass': G_SLIT, 'frameColor': FRAME_R, 'depth': 0.1, 'interior': False, 'src': 'narrow green slit in the W pier'},
             shop_ground(L_S, 0.4, 13.8, inferred=True, depth=1.2)]},
  {'face': 'W', 'path': [4, 0], 'src': 'WWin F7-246 (48 m), 3qWU; ground inferred (open parking)',
   'zones': [{'type': 'clad', 'y': [0, SCREEN], 'wall': STONE_D},
             {'type': 'windows', 'floors': FLOORS, 'win': [0.6, 1.2, 1.0], 'bay': 3.4, 'first': 1.7, 'u': [0, L_W], 'y': [FL1, ROOF],
              'glass': G_SLIT, 'frameColor': FRAME_R, 'depth': 0.12, 'roomDepth': 3.0, 'inferred': True},
             {'type': 'opening', 'u': [3.0, L_W - 3.0], 'y': [0, FL1], 'floors': [0.0], 'win': [0, 3.2, 0.0], 'depth': 0.4, 'dark': '#202224',
              'floorH': FL1, 'roomDepth': 8.0, 'inferred': True, 'src': 'open ground-floor parking (street-session note)'}]},
]

spec = {
  'id': 'B10', 'name': '송암5빌딩', 'key': [-7087.4, 1936.2], 'base': 0.0, 'footprint': [list(p) for p in FP],
  'volumes': [
    {'name': 'tower', 'ring': [list(p) for p in FP], 'from': 0, 'to': SCREEN, 'wall': STONE_L, 'runs': runs, 'parapet': None,
     'roof': {'color': '#55604a', 'items': [
        {'t': 'box', 'x': -7089.6, 'z': 1936.8, 'w': 3.6, 'd': 7.5, 'h': CORE - SCREEN, 'y0': 0.0, 'ry': -23, 'slot': 'wall:ph:granite_tile|#56595c',
         'src': '3qWU top: dark stone core above the screen at the W end (footprint inferred)'},
        {'t': 'box', 'x': -7082.0, 'z': 1938.0, 'w': 5.5, 'd': 16.0, 'h': 0.6, 'ry': -23, 'color': '#6f7270',
         'src': 'aerial: dark roof slab along the east side (raised deck, height inferred)'}]}},
  ],
  'signs': [], 'evidence': EVID, 'levels': LEV,
  'inferred': ['north face window count', 'west faces window rhythm', 'ground-floor open parking on the west', 'south ground floor (behind the cooling-tower yard and trees)',
               'roof garden under the glass screen', 'core footprint', 'roof deck height', 'mail box', 'NE downpipe'],
  'open': ['roof: aerial shows a dark east strip + green west garden; exact levels behind the 3.7 m glass screen unknown (not visible from the street)'],
}

def art_signs():
    from PIL import Image
    import numpy as np
    SD = 'C:/VeniceWeb/refs/roadview/yangjae/signs/B10/'
    sp = json.load(open(SD + 'blender-spec.json', encoding='utf8')); out = []
    for sg in sp['signs']:
        f = dict(sp['faces'][sg['face']], a=list(FP[2]), b=list(FP[1]))      # east face moved onto the NGII line (u from the SE corner, as measured)
        art = SD + sg['art']['front']
        alpha = bool((np.asarray(Image.open(art).convert('RGBA'))[..., 3] < 250).mean() > 0.01)
        y = sg['v'] + sg['groundAlt'] - BASE_ALT
        if y - sg['h'] / 2 < 0.05: y = sg['h'] / 2 + 0.05          # standing boards: on the ground (B10-07 pick sits below the sidewalk)
        out.append({'id': sg['id'], 'a': f['a'], 'b': f['b'], 'u': sg['u'], 'y': round(y, 2), 'w': sg['w'], 'h': sg['h'],
                    'out': sg.get('out', 0.0) or 0.0, 'depth': sg.get('depth', 0.04), 'type': sg['type'],
                    'art': art, 'alpha': alpha, 'ret': sg['materials']['return'], 'parody': sg['parody']})
    return out
spec['artSigns'] = art_signs()
import sys as _sys; _sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/bld'); import signfit
# review 2026-12-12 (167:194/239): from the SE corner the order is 안과 board (B10-06, corner) | CU band (B10-08, u 3.2–8.2) | pharmacy (B10-01) — boards were overlapping the CU band
for a_ in spec['artSigns']:
    if a_['id'] == 'B10-06': a_['u'], a_['w'] = 1.55, 3.0
    if a_['id'] == 'B10-01': a_['u'], a_['w'] = 15.4, 6.0      # close 169:194: pharmacy board sits just south of the NE 안과 sign, not over the CU part
spec['artSigns'] = signfit.fit(spec['artSigns'], spec['footprint'])      # review 2026-12-11: signs only on faces they fit
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(spec, open(OUT, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print('wrote', OUT, 'zones', sum(len(r['zones']) for v in spec['volumes'] for r in v['runs']), 'signs', len(spec['artSigns']), 'L', [round(x, 1) for x in (L_N, L_E, L_SE, L_S, L_W)])
