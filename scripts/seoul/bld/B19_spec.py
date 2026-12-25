"""B19 도곡동 STAY77 (남부순환로351길 4) — sources → refs/roadview/yangjae/bld/B19/spec.json (bldlib schema).
  python scripts/seoul/bld/B19_spec.py
Plan: NGII 1:5,000 ring 892415 (508.6 m²) = 건축물대장 건축면적 517.72 (ledger.json, completed 2020-03-02, 34.9 m, 10F/B4).
  vworld (1991, 4F) and the rapid/OSM shapes are out of date; rapid -8_1#899 (removed by B19-dup) was the west part of this plan.
Photos: refs/roadview/yangjae/signs/B19/cap (44 shots: MV1/MV3, F0/F1/F3/F4/F6 ground+upper), compare p22.
Frame: map metres (x east, z south), heights above the 351길 sidewalk (base alt 57.4 as B10/B18)."""
import json, math, os
OUT = 'refs/roadview/yangjae/bld/B19/spec.json'
BASE_ALT = 57.4

FP = [(-7059.66, 1911.21), (-7057.32, 1924.53), (-7054.78, 1924.06), (-7054.33, 1926.98), (-7070.07, 1929.83), (-7070.92, 1925.0),
      (-7074.48, 1925.59), (-7076.37, 1914.81), (-7078.89, 1915.17), (-7080.69, 1905.78), (-7054.99, 1901.16), (-7053.42, 1910.05)]
#  edges: 0→1 E-inner, 1→2, 2→3, 3→4 S, 4→5, 5→6, 6→7 W2 (351길), 7→8 step, 8→9 W1 (351길), 9→10 N (강남대로42길), 10→11 E, 11→0
def L(a, b): return math.dist(a, b)
def area(P): return abs(sum(P[i][0] * P[(i + 1) % len(P)][1] - P[(i + 1) % len(P)][0] * P[i][1] for i in range(len(P)))) / 2

def inset(ring, d):
    n = len(ring); sa = sum(ring[i][0] * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * ring[i][1] for i in range(n)); s = 1 if sa > 0 else -1; out = []
    for i in range(n):
        p0, p1, p2 = ring[i - 1], ring[i], ring[(i + 1) % n]
        def nrm(a, b):
            dx, dz = b[0] - a[0], b[1] - a[1]; l = math.hypot(dx, dz); return (-dz / l * s, dx / l * s)
        n0, n1 = nrm(p0, p1), nrm(p1, p2); m = (n0[0] + n1[0], n0[1] + n1[1]); k = 1 + n0[0] * n1[0] + n0[1] * n1[1]
        out.append((round(p1[0] + d * m[0] / max(k, 0.3), 3), round(p1[1] + d * m[1] / max(k, 0.3), 3)))
    return out
# tower 4F–10F: ledger 392.1 m² per floor inside the 508 m² podium; the west setback (white rail line at 4F, g1KA F3-upper) is the only one seen →
#   uniform inset chosen to give the ledger area (inferred where not seen)
for d in [x / 100 for x in range(60, 260, 5)]:
    TW = inset(FP, d)
    if area(TW) <= 392.1: break
TOWER_INSET = d

# ── levels (ledger 34.9 m, 10 floors): 1F clinic glass is tall (MV3, F3-ground), 2F–3F podium band (g1KA F3-upper), 4F–10F residential
FL1 = 4.0; FLP = 3.8; POD_TOP = round(FL1 + 2 * FLP, 2)          # 11.6 (1F soffit 4.0: channel letters 3.9–4.8 sit on the overhang band, p22/F3-ground)
TF = 3.1; ROOF = round(POD_TOP + 7 * TF, 2)                       # 33.3
ARC = 2.0   # 1F glass recess under the 2F–3F overhang on the south 351길 run only (olul MV3/F3-upper: white round column under the SW corner; depth inferred.
            #   The sign-pass faces are the old OSM ring, ≈3.5 m east of NGII — an OSM offset, not a measured glass line)
PAR = round(34.9 - ROOF, 2)                                         # 1.7 → ledger height 34.9
PODF = [FL1, round(FL1 + FLP, 2)]
TOWF = [round(POD_TOP + TF * k, 2) for k in range(7)]
LEV = {'1F': 0.0, '2F': PODF[0], '3F': PODF[1], **{f'{k + 4}F': v for k, v in enumerate(TOWF)}, 'RF': ROOF, 'parapet': 34.9}

# ── materials (Poly Haven CC0)
STONE_W = {'mat': 'ph:granite_tile_03', 'tint': '#cfd0ce|r90'}     # tower: light grey stone panels with joints (F3-upper, F0-upper, MV3)
PANEL_D = {'mat': 'ph:exterior_wall_cladding', 'tint': '#2a2c2e'}  # podium band 2F–3F: matte charcoal panels with joints (g1KA F3-upper)
STONE_P = {'mat': 'ph:painted_concrete_02', 'tint': '#e4e4e0'}     # 1F piers: white panels (pharmacy corner MV1, parking wall F0-ground)
G_RIB, G_TW, G_SHOP = '#3c474b', '#5d7477', '#262c30'
FR_D, FR_T = '#232527', '#5a5e61'

EVID = {
  'plan': 'NGII 892415 (508.6 m², NMLY 5 = survey of the pre-2020 building; STAY77 사용승인 2020-03-02 is later) re-checked: ledger 3F 508.64 m² and 건축면적 517.72 match, aerial roof outline fits → kept. Ring = 건축면적 517.72 (ledger); OSM/rapid shapes split it in two (rapid #1023 + #899)',
  'height': 'ledger 34.9 m (건축법 height, 10F/B4) chosen over the earlier sign-pass estimate of 44 m (a guess from one upward shot; at 80° elevation a 1 m range error moves it by >5 m). Model: roof slab 33.3, parapet top 34.9 = ledger; rooftop stair/lift house (ledger 옥탑 36.77 m² < 1/8 of a floor, excluded from the legal height) top 36.3. Split: 1F 4.0 + 2F–3F 3.8 (podium 11.6) + 4F–10F 3.1, inferred from photo proportions. Storey count (KDcp F1-upper): 7 tower window rows above 3 podium storeys = 10F ✓ (44 m would need ≈13)',
  'tower': 'ledger 4F–10F 392.1 m² (podium 1F 419.7 / 2F 482.5 / 3F 508.6) → tower = podium inset %.2f m (west setback seen; other sides inferred)',
  'podium': 'g1KA F3-upper: charcoal metal panel band with a green ribbon window per storey on 2F–3F, sconces on the band; 1F dark-framed full glass (라이프의원, MV3/F3-ground)',
  'tower face': 'g1KA F3-upper, ciAa F0-upper: light grey stone panels, deep punched windows ≈1.3 × 1.5 in pairs, bay ≈2.4',
  'corners': 'MV1: pharmacy at the NW corner (white pier, 약 door); olul MV3/F3-upper: white round column under the SW podium corner',
  'north ground': 'F0-ground ciAa: white wall with the P STAY77 car-park entrance, DOSI.MOOM dine & bar sign, building entrance',
  'kinds': 'ledger: 1F 의원 (+ pharmacy), 2F 의원, 3F 사무소, B1 휴게음식점 (bar entrance only at grade)',
}

def GLASS_SHAFT(u0, u1, y0, y1):
    """full-height glazed lift/stair shaft: clear glass, silver mullion grid ≈1.2 m, a transom per storey (p22:104, p165:000)"""
    lv = [f for f in [y0] + PODF + TOWF if y0 <= f < y1]
    return {'type': 'curtain', 'u': [round(u0, 2), round(u1, 2)], 'y': [y0, y1], 'bay': 1.2, 'transoms': lv + [round(f + 1.2, 2) for f in lv if f + 1.2 < y1],
            'glass': '#8ea4aa', 'frameColor': '#b9bdbe', 'kind': 'office', 'src': 'glass lift/stair shaft'}

def podium(Lf, ground='shop', shops=None, inferred=False, kind1='clinic', arc=0.25, cols=None):
    zs = [{'type': 'clad', 'y': [0 if ground == 'shop' else FL1, POD_TOP], 'wall': PANEL_D}]   # on wall-type 1F the white panels own 0–FL1 (overlapping clads: first one wins)
    if ground == 'shop':
        mul = [round(1.35 * k, 2) for k in range(1, int(Lf / 1.35))]
        zs.append({'type': 'shopfront', 'u': [0.0, Lf], 'y': [0, FL1], 'cols': cols or [], 'colW': 0.9, 'round': bool(cols), 'colOut': 0.0, 'depth': arc,
        # 'glass' = tinted glass slot: the clinic glazing is filmed/curtained (MV3, p22), not clear shop glass
                   'glassH': FL1 - 0.3, 'transom': 3.0, 'fascia': PANEL_D, 'column': STONE_P, 'soffit': {'mat': 'ph:painted_plaster_wall', 'tint': '#d8d8d4'},
                   'downlights': 3.0 if arc > 1 else None, 'glass': G_SHOP, 'frameColor': FR_D,
                   'roomDepth': 8.0, 'mullions': mul, 'kind': kind1, 'shops': shops or []})
    elif ground == 'wall':
        zs.append({'type': 'clad', 'y': [0, FL1], 'wall': STONE_P})
    # review 2026-12-12 (169:000/060): 2F–3F glass is clear — ceiling light rows inside are visible; taller panes (≈2.4 m) over a low sill
    zs.append({'type': 'ribbon', 'u': [0.4, Lf - 0.4], 'y': [FL1, POD_TOP], 'floors': PODF, 'win': [0, 2.4, 0.7], 'glass': '#2c373c', 'frameColor': FR_D,
               'mullionStep': 1.35, 'depth': 0.15, 'roomBay': 4.0, 'roomDepth': 6.0, 'kind': 'clinic'})
    if inferred:
        for z in zs: z['inferred'] = True
    return zs

def tower(Lf, inferred=False):
    nb = max(1, int((Lf - 0.8) // 2.4)); first = (Lf - nb * 2.4) / 2 + 0.55
    z = [{'type': 'windows', 'u': [0, Lf], 'y': [POD_TOP, ROOF], 'floors': TOWF, 'win': [1.3, 1.5, 0.85], 'bay': 2.4, 'first': round(first, 2),
          'glass': G_TW, 'frameColor': FR_T, 'depth': 0.28, 'mullions': 1, 'roomDepth': 4.0}]
    if inferred: z[0]['inferred'] = True
    return z

def run(i, j, ring):
    return sum(L(ring[k % len(ring)], ring[(k + 1) % len(ring)]) for k in range(i, j if j > i else j + len(ring)))
Lw2, Lst, Lw1, Ln = run(6, 7, FP), run(7, 8, FP), run(8, 9, FP), run(9, 10, FP)
pod_runs = [
  {'face': 'W2', 'path': [6, 7], 'src': 'g1KA (p22) F3, olul MV3', 'zones': podium(Lw2, arc=ARC, cols=[0.9]),   # white round column under the SW overhang corner (olul MV3/F3-upper, p22 149°)
   'items': [{'t': 'door', 'u': round(Lw2 - 3.0, 2), 'leaves': 2, 'lw': 0.9, 'h': 2.4, 'depth': ARC, 'frameColor': FR_D, 'src': 'clinic entrance (MV3, ±1 m)'}]},
  {'face': 'step', 'path': [7, 8], 'src': 'g1KA F3', 'zones': podium(Lst)},
  {'face': 'W1', 'path': [8, 9], 'src': 'MV1 hjXm, g1KA F3: pharmacy at the N end', 'zones': podium(Lw1),
   'items': [{'t': 'door', 'u': round(Lw1 - 1.6, 2), 'leaves': 1, 'lw': 1.0, 'h': 2.4, 'depth': 0.25, 'frameColor': FR_D, 'src': 'MV1: pharmacy glass door with the 약 roundel'}]},
  {'face': 'N', 'path': [9, 10], 'src': 'ciAa F0-ground/upper, AUEW MV1', 'zones': podium(Ln, ground='wall') + [
     {'type': 'shopfront', 'u': [0.3, 5.5], 'y': [0, FL1], 'cols': [], 'depth': 0.25, 'glassH': FL1 - 0.35, 'transom': 3.2, 'fascia': PANEL_D, 'glass': G_SHOP,
      'frameColor': FR_D, 'roomDepth': 7.0, 'mullions': [1.6, 2.9, 4.2], 'kind': 'clinic', 'src': 'pharmacy wraps the NW corner (MV1)'},
     {'type': 'opening', 'u': [12.0, 18.0], 'y': [0, FL1], 'floors': [0.0], 'win': [0, 3.4, 0.0], 'depth': 0.5, 'dark': '#1d1f21', 'floorH': FL1, 'roomDepth': 6.0, 'deck': {'mat': 'ph:concrete_wall_008', 'tint': '#6e6f6e'},   # car-lift bay: rough concrete (a smooth dark slot mirrors the street at grazing angles)
     
      'src': 'F0-ground: P STAY77 car-park entrance (position from the parking sign B19-08, ±1.5 m)'}],
   'items': [{'t': 'door', 'u': 21.0, 'leaves': 2, 'lw': 0.95, 'h': 2.5, 'depth': 0.25, 'frameColor': FR_D, 'inferred': 'lobby entrance beside the directory board (F0-ground)'},
             {'t': 'box', 'u': 22.6, 'w': 0.7, 'h': 1.6, 'd': 0.12, 'y0': 0.6, 'color': '#2b2d30', 'face': [0.08, 0.92, 0.08, 0.92], 'src': 'F0-ground: STAY77 tenant directory board'}]},
  {'face': 'E', 'path': [10, 0], 'src': 'inferred (neighbour side)', 'zones': podium(run(10, 0, FP), ground='wall', inferred=True)},
  {'face': 'E-inner', 'path': [0, 3], 'src': 'inferred', 'zones': podium(run(0, 3, FP), ground='wall', inferred=True)},
  # review 2026-12-11 (orchestrator): the S face is seen by 43 cuts (p167:060 14.5 m, p166, p165, p15) — read, not inferred.
  #   West end: full-height glass lift/stair shaft (silver mullion grid), its west face is the 4→5 edge (p22:104, p169:060, p165:000).
  #   Rest of S: white panel 1F with a door and the vertical tenant-sign column, charcoal ribbon band 2F–3F (p167:060).
  {'face': 'S', 'path': [3, 4], 'src': 'p167:060, p166:000, p165:000', 'zones': [GLASS_SHAFT(run(3, 4, FP) - 3.6, run(3, 4, FP), 0, POD_TOP)] + podium(run(3, 4, FP) - 3.6, ground='wall'),
   'items': [{'t': 'door', 'u': round(run(3, 4, FP) - 4.8, 2), 'leaves': 1, 'lw': 1.0, 'h': 2.4, 'depth': 0.2, 'frameColor': FR_D, 'src': 'side door below the sign column (p167:060)'},
             {'t': 'box', 'u': round(run(3, 4, FP) - 6.0, 2), 'w': 1.3, 'h': 9.0, 'd': 0.15, 'y0': 2.6, 'color': '#2a2c30', 'small': False, 'src': 'vertical tenant-sign column (p167:060); lettering not reproduced'}]},
  {'face': 'Sg', 'path': [4, 5], 'src': 'glass shaft west face (p22:104 6 m, p169:060)', 'zones': [GLASS_SHAFT(0, run(4, 5, FP), 0, POD_TOP)]},
  {'face': 'S2', 'path': [5, 6], 'src': 'south return above the W2 column end (p22:104 grazing)', 'zones': podium(run(5, 6, FP), ground='wall')},
]
def tower_zones(i):
    Li = L(TW[i], TW[(i + 1) % len(TW)])
    if i == 4: return [GLASS_SHAFT(0, Li, POD_TOP, ROOF)]                                       # shaft west face (glass to the top, p165:000)
    if i == 3: return [GLASS_SHAFT(Li - 3.6, Li, POD_TOP, ROOF)] + tower(Li - 3.6)              # shaft south face at the west end of S
    return tower(Li, inferred=not (3 <= i <= 9 or i == 11))      # T11 read: cap F0-upper-0-ciAa 18 m 43° (same stone + paired windows)
tower_runs = [{'face': f'T{i}', 'path': [i, (i + 1) % len(TW)], 'zones': tower_zones(i)}
              for i in range(len(TW)) if L(TW[i], TW[(i + 1) % len(TW)]) > 1.6]

spec = {
  'id': 'B19', 'name': '도곡동 STAY77', 'key': [-7063.9, 1914.5], 'base': 0.0, 'footprint': [list(p) for p in FP],
  'volumes': [
    {'name': 'podium', 'ring': [list(p) for p in FP], 'from': 0, 'to': POD_TOP, 'wall': PANEL_D, 'runs': pod_runs,
     'parapet': {'h': 1.1, 't': 0.25, 'capSlot': 'frame:#c9cacb', 'wall': STONE_P}, 'roof': {'color': '#6f7270'}},
    {'name': 'tower', 'ring': [list(p) for p in TW], 'from': POD_TOP, 'to': ROOF, 'wall': STONE_W, 'runs': tower_runs,
     'parapet': {'h': PAR, 't': 0.25, 'capSlot': 'frame:#c9cacb', 'wall': STONE_W},
     'roof': {'color': '#8a8c8c', 'items': [{'t': 'box', 'x': -7066.5, 'z': 1915.5, 'w': 6.0, 'd': 6.1, 'h': 3.0, 'ry': -10, 'slot': 'wall:ph:granite_tile_03|#cfd0ce|r90',
                                              'src': 'ledger 옥탑 36.77 m² (stair/lift); position inferred at the core'}]}},
  ],
  'signs': [], 'evidence': EVID, 'levels': LEV,
  'inferred': ['floor heights (ledger total 34.9 split by photo proportions)', 'tower setback on the E/S sides', 'east and south faces', 'rooftop penthouse position',
               'lobby door', 'clinic door positions'],
  'open': ['podium / tower floor heights not yet measured on a perpendicular shot', 'rapid -8_1#901 east neighbour: NGII shows it outside this ring (keep)'],
}
spec['evidence']['tower'] = spec['evidence']['tower'] % TOWER_INSET

def art_signs():
    """Parody signs measured on the old OSM faces: move each sign's world point onto the nearest NGII face (projection)."""
    from PIL import Image
    import numpy as np
    SD = 'C:/VeniceWeb/refs/roadview/yangjae/signs/B19/'
    sp = json.load(open(SD + 'blender-spec.json', encoding='utf8')); out = []
    edges = [(FP[i], FP[(i + 1) % len(FP)]) for i in range(len(FP))]
    for sg in sp['signs']:
        f = sp['faces'][sg['face']]; a, b = f['a'], f['b']; Lf = math.dist(a, b); t = ((b[0] - a[0]) / Lf, (b[1] - a[1]) / Lf)
        P = (a[0] + t[0] * sg['u'], a[1] + t[1] * sg['u'])
        best = None
        for (p, q) in edges:
            dx, dz = q[0] - p[0], q[1] - p[1]; ll = math.hypot(dx, dz); tt = ((P[0] - p[0]) * dx + (P[1] - p[1]) * dz) / ll ** 2
            if not -0.2 < tt < 1.2: continue
            tn = (dx / ll, dz / ll); dot = tn[0] * t[0] + tn[1] * t[1]
            if abs(dot) < 0.8: continue                               # parallel to the measured face only
            c = (p[0] + dx * tt, p[1] + dz * tt); dd = math.dist(c, P)
            if dot < 0: p, q, tt = q, p, 1 - tt                       # keep the measured face's direction (sign faces outward)
            if best is None or dd < best[0]: best = (dd, p, q, tt * ll)
        if best is None or best[0] > 5:      # short faces (the 2.5 m step): the parallel NGII edge whose middle is nearest, sign centred on it
            c = []
            for (p, q) in edges:
                dx, dz = q[0] - p[0], q[1] - p[1]; ll = math.hypot(dx, dz); dot = (dx * t[0] + dz * t[1]) / ll
                if abs(dot) < 0.8 or ll < sg['w']: continue
                if dot < 0: p, q = q, p
                c.append((math.dist(((p[0] + q[0]) / 2, (p[1] + q[1]) / 2), P), p, q, ll / 2))
            best = min(c)
        art = SD + sg['art']['front']
        alpha = bool((np.asarray(Image.open(art).convert('RGBA'))[..., 3] < 250).mean() > 0.01)
        # height above the sign's own sidewalk (v). Naver pano ground altitudes around this lot scatter by 4 m (55.3 N … 59.1 NW, GPS noise),
        #   so groundAlt − BASE_ALT would drop the north signs 2.4 m; the lot's sidewalks are treated as level with the model base (inferred)
        y = sg['v']
        if y - sg['h'] / 2 < 0.05: y = sg['h'] / 2 + 0.05
        rec = ARC if {tuple(best[1]), tuple(best[2])} == {FP[6], FP[7]} else 0.25
        if sg['type'] == 'film' and y + sg['h'] / 2 <= FL1 - 0.3: o = -rec   # film on the recessed 1F glass
        elif sg['type'] == 'film': o = 0.01                               # film above the 1F glass: on the band face
        else:
            o = sg.get('out', 0.0) or 0.0
            if y - sg['h'] / 2 < FL1 and y + sg['h'] / 2 > FL1 - 0.6: y = FL1 + sg['h'] / 2 + 0.02   # letters on the overhang band (bottom at the soffit)
        out.append({'id': sg['id'], 'a': list(best[1]), 'b': list(best[2]), 'u': round(best[3], 2), 'y': round(y, 2), 'w': sg['w'], 'h': sg['h'],
                    'out': o, 'depth': sg.get('depth', 0.04), 'type': sg['type'], 'art': art, 'alpha': alpha,
                    'ret': sg['materials']['return'], 'parody': sg['parody'], 'moved': round(best[0], 2)})
    return out
spec['artSigns'] = art_signs()
# review 2026-12-11: the clinic name and the department line run as ONE row on W2 ending ≈0.8 m before the round column
#   (p169:060 5.5 m, p22:104 6.3 m); the projected centres hung past the north end of the face (u from the north end, centre)
SIGN_FIX = {'B19-03': 2.53, 'B19-04': 6.77, 'B19-05': 4.2}
for sg in spec['artSigns']:
    if sg['id'] in SIGN_FIX: sg['u'] = SIGN_FIX[sg['id']]; sg['fix'] = 'photo p169:060 / p22:104 (one row, no overlap)'
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(spec, open(OUT, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print('wrote', OUT, 'podium', round(area(FP), 1), 'tower', round(area(TW), 1), 'inset', TOWER_INSET, 'levels', POD_TOP, ROOF,
      'signs', [(s['id'], s['moved']) for s in spec['artSigns']])
