"""B18 양재SK허브프리모 — measured constants → refs/roadview/yangjae/bld/B18/spec.json (bldlib schema).
  python scripts/seoul/bld/B18_spec.py
Frame: map metres, x east, z south, heights above the 남부순환로 (SW) sidewalk (pano altitude 57.4–58.1).
Every number carries its source in EVID; `inferred` marks what no shot shows (built from the building's own visible design)."""
import json, math, os
OUT = 'refs/roadview/yangjae/bld/B18/spec.json'

# ── plan (aerial + OSM; spec footprint with the rounded W corner from the aerial roof edge, previous session)
FP = [(-7107.7, 1874.6), (-7090.4, 1916.0), (-7096.2, 1926.2), (-7094.3, 1927.4), (-7098.6, 1935.1), (-7099.3, 1936.2), (-7101.5, 1935.1),
      (-7141.41, 1912.87), (-7143.12, 1911.79), (-7144.33, 1910.75), (-7145.02, 1909.74), (-7145.21, 1908.77), (-7144.89, 1907.84), (-7144.06, 1906.94),
      (-7142.72, 1906.07), (-7140.88, 1905.24), (-7133.8, 1902.5), (-7133.6, 1902.9), (-7126.8, 1900.3), (-7125.0, 1896.7), (-7130.0, 1885.5),
      (-7123.0, 1882.5), (-7123.4, 1881.3)]
# tower slab (aerial roof + ray (-7141.4, 1907.3), previous session): SW face = footprint SW edge, depth 17.3
TW = [FP[5], FP[6]] + FP[7:16] + [(-7133.0, 1898.0), (-7098.0, 1917.0)]
B_NE = (-7128.0, 1900.75)      # tower NE line ∩ footprint edge 17→18 (computed)
POD = FP[0:6] + [(-7098.0, 1917.0), B_NE] + FP[18:23]

def inset(ring, d):
    """Polygon offset inward by d (miter), ring CCW/CW agnostic."""
    n = len(ring); sa = sum(ring[i][0] * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * ring[i][1] for i in range(n))
    s = 1 if sa > 0 else -1; out = []
    for i in range(n):
        p0, p1, p2 = ring[i - 1], ring[i], ring[(i + 1) % n]
        def nrm(a, b):
            dx, dz = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dz); return (-dz / L * s, dx / L * s)
        n0, n1 = nrm(p0, p1), nrm(p1, p2); m = (n0[0] + n1[0], n0[1] + n1[1]); k = 1 + n0[0] * n1[0] + n0[1] * n1[1]
        out.append((round(p1[0] + d * m[0] / max(k, 0.3), 3), round(p1[1] + d * m[1] / max(k, 0.3), 3)))
    return out
SET = inset(TW, 1.2)

# ── levels (m above base)
POD_TOP = 23.5; TF = 3.1; STEP = round(POD_TOP + 13 * TF, 2); ROOF = round(STEP + 3 * TF, 2); CROWN = 3.1   # 63.8 / 73.1
FL1 = 5.4; FLP = round((POD_TOP - FL1) / 3, 2)   # podium 1F–4F (건축물대장 + p-LX '4F' sign row): 1F 5.4, 2F–4F 6.03
PODF = [round(FL1 + FLP * k, 2) for k in range(3)]          # 2F..4F slabs
# tower: 5F–17F (13) + 18F–20F set back (ledger: 5–17F 833.36 m², 18–20F 793.55 m²)
TOWF = [round(POD_TOP + TF * k, 2) for k in range(13)]
SETF = [STEP, round(STEP + TF, 2), round(STEP + 2 * TF, 2)]
LEV = {'1F': 0.0, **{f'{k + 2}F': v for k, v in enumerate(PODF)}, **{f'{k + 5}F': v for k, v in enumerate(TOWF)}, '18F': SETF[0], '19F': SETF[1], '20F': SETF[2], 'RF': ROOF}

# ── materials (Poly Haven CC0, tint = measured mean albedo)
PANEL = {'mat': 'ph:painted_concrete_02', 'tint': '#cfd1d0'}      # tower: light grey flat metal panels (x5P5 top 25° shots, 7IJb)
GRAN_D = {'mat': 'ph:granite_tile', 'tint': '#4a4c4f'}            # ground: polished charcoal granite (091RS s0–s3, h0gy s1/s2)
GRAN_L = {'mat': 'ph:granite_tile_03', 'tint': '#8b8d8f|r90'}      # 2F–3F east + SE stack piers: grey granite 1.2 × 0.6 (091RS whole, g1Kh F2)
PAR = {'mat': 'ph:painted_concrete_02', 'tint': '#8f9396'}         # podium parapet band: mid-grey metal panels (-fk9 F1, _u1i F15)
CEIL = {'mat': 'paint', 'tint': '#5a5d60'}
COLM = {'mat': 'ph:painted_concrete_02', 'tint': '#8e9194'}       # SW colonnade: light grey panelled round columns (7IJb s0/s1-ground; arcade-exposure.jpg: photo Y 0.071 in shade)
G_TOWER, G_NARROW = '#7fa3a6', '#2a3036'
G_SW, SP_SW = '#3c6e9a', '#2e4c66'        # SW podium: bright steel-blue glass, slab spandrels (7IJb ARC1, p-LX F6)
G_NE, SP_NE = '#5d8f8a', '#465a5a'        # east/north podium: teal-green glass (-fk9 F1, _u1i F15, 091RS)
FRAME_T, FRAME_P = '#8e9396', '#4c5156'

EVID = {
  'POD_TOP 23.5': 'p-LX F6-209-whole (58 m, inc 11°, perp): podium/tower change 22.4–24.2 at three columns; x5P5 pan-000 (97 m) 24.2 at the SE end (cam alt 56.3 vs base 57.4 → 23.0) → 23.5 ±0.8. The previous mass (0–14) was wrong: the blue glass rises 6 floors',
  'ledger (건축물대장 2026-12-11, ledger.json)': '20F/B7, height 79.3, 1–4F 근린 (1F 일반음식점 918 m², 소매점, 금융, 부동산; 2F 음식점·학원·미용원; 3F 의원·학원; 4F 의원·학원·사무소), 5–20F 아파트 (5–17F 833.36 m², 18–20F 793.55 m² = set back). Model now 4 podium + 13 + 3 set-back floors; tower floor 3.1 (p-LX F6 whole zoom: 33.5 px rows at 57 m = 3.0; 16 floors over 23.5–73.5 = 3.12)',
  'STEP / ROOF / crown (superseded)': 'x5P5 F6-209-endA-top (96 m, fov 25): setback line 67.5 (−1.2 alt) = 66.3; crown slats 74.5–76.6 base; 2 window rows between → 2 floors 3.57; top 76.6 ±0.8 (spec 79.9 not supported)',
  'tower floors': 'x5P5 pan-000 / endA-top: row pitch 19 px at 96 m (f 512) = 3.55; 12 rows from 23.5 to 66.3 → 3.57 ±0.05; vworld/OSM 20 floors = 6 podium + 12 + 2 ✓',
  'podium floors': '6 floors in 23.5: -fk9 F1 crop (46 m perp): shop 1F to 6.8 local (≈5.4 with the +1.5 local ground), granite 2-storey band to 13.6, glass 3 floors to 24.2, parapet to 26.9 → 1F 5.4, 2F–6F 3.62',
  'tower bays': 'spec measurement (7: 0°, 2: 329°): 3.55 bay, wide pale teal 1.6 + narrow dark 0.5 per bay, dark-grey pilaster fins at bay lines (x5P5 endA-top: proud fins on 7F–18F, none on the set-back 19F–20F)',
  'NE parapet 26.9': '-fk9 F1 crop: grey panel band above the glass 3.1 m; _u1i F15: grey band + trees behind. F15 pick 23.8 disagrees by 3 m (GPS altitude of the 44길 pano) → one value 26.9, open item',
  'SW ground': '7IJb s0/s1-ground + ARC1-whole: dark grey round columns Ø≈1.1 in front of recessed shopfronts, 1F ≈5.4; column rhythm not measurable through trees → 7.1 (two tower bays, inferred)',
  'east ground': '091RS F1 s0–s3, h0gy s0–s2: polished charcoal granite, shopfronts (wood/black frames), louvred plant-room openings, outdoor AC units on a granite ledge near the SE corner',
  'SE corner': 'Zc6F F2-120-whole, g1Kh F2-120-whole: grey granite piers + green glass stack 2F–6F, dark recessed plant area with stacked AC units at ground, big ribbed dark exhaust stacks Ø≈1.6 on a granite planter (g1Kh s0–s2). (RmIl ARC1 shows B10 송암5빌딩, not B18)',
  'setback 1.2': 'x5P5 endA-top: tower edge steps in ≈35 px at 96 m on an oblique end face → 1.2 ±0.5 (inferred depth)',
  'roof': 'aerial 0.25 m: two square cooling towers with round fans on the tower roof, ≈4.5 m each, near (-7121.5, 1913) and (-7116.8, 1912.6) (lean not removed, ±2 m); podium roof partly in shadow, trees on the north podium (photos)',
}

def tower_face(L, y0, y1, floors, fins=True, inferred=False, start=None):
    """Apartment tower facade (3.1 m floors): per 3.55 bay a wide pale-teal window + a narrow slot that is an AC louvre in every
    second bay (p-LX F6-209-whole: striped grey grilles) and a dark sash in the others; pilaster fins at bay lines."""
    nb = int(L // 3.55); first = (L - nb * 3.55) / 2 if start is None else start
    zs = [{'type': 'windows', 'floors': floors, 'win': [1.6, 1.65, 0.6], 'bay': 3.55, 'first': round(first + 0.45, 3), 'u': [0, L],
           'glass': G_TOWER, 'frameColor': FRAME_T, 'depth': 0.12, 'mullions': 1, 'roomDepth': 4.5},
          {'type': 'windows', 'floors': floors, 'win': [0.5, 1.65, 0.6], 'bay': 7.1, 'first': round(first + 2.35 + 3.55, 3), 'u': [0, L],
           'glass': G_NARROW, 'frameColor': FRAME_T, 'depth': 0.12, 'interior': False}]
    for k in range(0, nb, 2):
        u = first + 2.35 + 3.55 * k
        if u + 0.55 > L: break
        for f in floors:
            zs.append({'type': 'louvre', 'u': [round(u - 0.05, 3), round(u + 0.55, 3)], 'y': [round(f + 0.6, 2), round(f + 2.25, 2)], 'pitch': 0.14, 'depth': 0.1})
    if fins:
        zs.append({'type': 'fins', 'u': [0, L], 'y': [y0, y1], 'first': round(first, 3), 'step': 3.55, 'w': 0.25, 'out': 0.25, 'band': '#8e9396'})
    for z in zs:
        z.setdefault('y', [y0, y1])
        if inferred: z['inferred'] = True
    return zs

def podium_sw(L, smooth=False):
    """SW podium: colonnade + recessed shopfronts (1F), bright blue curtain wall 2F–6F with slab spandrels."""
    cols = [round(1.8 + 7.1 * k, 2) for k in range(int((L - 1.0) // 7.1) + 1)]
    return [
      {'type': 'shopfront', 'y': [0, FL1], 'cols': cols, 'colW': 1.1, 'round': True, 'colOut': 0.0, 'depth': 2.6, 'glassH': 4.2, 'transom': 3.0,
       'fascia': CEIL, 'column': COLM, 'soffit': CEIL, 'downlights': 3.55, 'shopGlass': '#2b3740', 'frameColor': '#3e4246', 'roomDepth': 8.0,
       'mullions': [round(1.8 + 1.775 * k, 3) for k in range(int(L / 1.775))],
       'kind': 'food', 'kindSrc': 'red fast-food fascia + wood-framed doors (7IJb s0/s1-ground) and the 맥도날드 sign read by the earlier sign pass; trades of the other bays not readable through the trees (inferred)'},
      {'type': 'curtain', 'y': [FL1, POD_TOP], 'bay': 1.775, 'transoms': [round(f + t, 2) for f in [FL1] + PODF[:-1] for t in (0.0, 1.0, 3.2)] + [POD_TOP - 0.02],
       'spandrels': [(round(f - 0.45, 2), round(f + 0.95, 2)) for f in PODF], 'out': 0.06, 'glass': G_SW, 'frameColor': FRAME_P, 'spandrel': '#2e4c66',
       'mullion': 0.07, 'mullionDepth': 0.14, 'roomBay': 7.1, 'roomDepth': 6.0, 'kind': 'clinic'},   # 2F–4F SW: clinics/academies (sign rows, ledger)
    ]

def podium_ne(L, ground='shop', inferred=False):
    """East/north podium: charcoal granite 1F, grey granite 2F–3F with paired tall windows, teal curtain 4F–6F (glass to the slab under the parapet)."""
    zs = []
    if ground == 'shop':
        zs.append({'type': 'shopfront', 'y': [0, FL1], 'cols': [round(u, 2) for u in [k * 7.1 + 3.55 for k in range(int(L // 7.1))]], 'colW': 0.9, 'round': False,
                   'colOut': 0.05, 'depth': 0.35, 'glassH': 3.6, 'transom': 2.7, 'fascia': GRAN_D, 'column': GRAN_D, 'shopGlass': '#26323a',
                   'frameColor': '#232527', 'roomDepth': 7.0, 'mullions': [round(u, 2) for u in [k * 1.775 for k in range(1, int(L / 1.775))]],
                   'kind': 'food', 'kindSrc': '곱창왕김형제 fascia (B18-01) and the 장어 lightbox (B18-10) on the east ground floor'})
    zs.append({'type': 'clad', 'y': [0, FL1], 'wall': GRAN_D})
    zs.append({'type': 'clad', 'y': [FL1, PODF[1]], 'wall': GRAN_L})
    zs.append({'type': 'windows', 'y': [FL1, PODF[1]], 'floors': [FL1], 'win': [2.4, 5.4, 0.35], 'bay': 7.1, 'first': 2.35, 'u': [0, L], 'glass': G_NE,
               'frameColor': FRAME_P, 'depth': 0.15, 'mullions': 1, 'transom': 3.62, 'roomDepth': 6.0, 'kind': 'food'})   # 2F: ledger 일반음식점·학원·미용원
    zs.append({'type': 'curtain', 'y': [PODF[2], POD_TOP], 'bay': 1.775, 'transoms': [round(f + t, 2) for f in PODF[1:] for t in (0.0, 1.1, 3.4)] + [POD_TOP - 0.02],
               'spandrels': [(round(f - 0.4, 2), round(f + 0.6, 2)) for f in PODF[2:]], 'out': 0.05, 'glass': G_NE, 'frameColor': FRAME_P, 'spandrel': SP_NE,
               'mullion': 0.07, 'mullionDepth': 0.12, 'roomBay': 7.1, 'roomDepth': 6.0, 'kind': 'clinic'})   # 3F–4F: ledger 의원·학원·사무소 (강남성모안과 2F sign is on the SW/E glass)
    if inferred:
        for z in zs: z['inferred'] = True
    return zs

def L(a, b): return math.dist(a, b)
# tower ring edges: 0 = FP5→FP6 (SE stub), 1 = SW face, 2..9 arc, 10 = NW end, 11 = NE face, 12 = SE end
L_SW = L(TW[1], TW[2]); L_NW = L(TW[10], TW[11]); L_NE = L(TW[11], TW[12]); L_SE = L(TW[12], TW[0])
arc_len = sum(L(TW[i], TW[i + 1]) for i in range(2, 10))

tower_runs = [
  {'face': 'SW', 'path': [1, 2], 'src': 'measured (p-LX, x5P5, 7IJb)',
   'zones': podium_sw(L_SW) + tower_face(L_SW, POD_TOP, STEP, TOWF),
   'items': [{'t': 'door', 'u': round(1.8 + 3.55 + 7.1 * k, 2), 'leaves': 2, 'lw': 0.9, 'h': 2.4, 'depth': 2.6, 'frameColor': '#2f3235',
              'inferred': 'one glazed double door per colonnade bay (shops along the plaza; door positions not readable through the trees)'} for k in range(6)]},
  {'face': 'ARC', 'path': [2, 10], 'smooth': True, 'src': 'podium curtain + tower windows continue round the corner (7IJb ARC1, x5P5 endA-top shows the curved crown); window rhythm on the arc inferred',
   'zones': podium_sw(arc_len) + [dict(z, inferred=True) for z in tower_face(arc_len, POD_TOP, STEP, TOWF, fins=False)]},
  {'face': 'NW', 'path': [10, 11], 'src': 'inferred (seen only above the podium, _u1i F9/F13 far): same tower windows',
   'zones': tower_face(L_NW, POD_TOP, STEP, TOWF, inferred=True)},
  {'face': 'NE', 'path': [11, 12], 'src': 'measured rhythm (g1Kh F2 shows wide+narrow pairs on the E side); above the podium only',
   'zones': tower_face(L_NE, POD_TOP, STEP, TOWF)},
  {'face': 'SE', 'path': [12, 0], 'src': 'RmIl ARC1-whole, g1Kh F2: panels + windows on the end face (count inferred)',
   'zones': tower_face(L_SE, POD_TOP, STEP, TOWF, inferred=True)},
  {'face': 'SE-stub', 'path': [0, 1], 'zones': podium_sw(L(TW[0], TW[1])), 'src': 'SE corner stub'},
]
set_runs = [{'face': 'S' + str(i), 'path': [i, (i + 1) % len(SET)], 'smooth': 2 <= i < 10,
             'zones': tower_face(L(SET[i], SET[(i + 1) % len(SET)]), STEP, ROOF, SETF, fins=False, inferred=(i not in (1,)))}
            for i in range(len(SET)) if L(SET[i], SET[(i + 1) % len(SET)]) > 1.0]

# podium (east/north part) ring edges: 0 F1 (east, 남부순환로351길), 1 F2, 2 F3, 3 F4, 4 F5 stub, 5 internal (tower SE end), 6 internal (tower NE),
#   7 B→fp18, 8 fp18→fp19, 9 F12 (246), 10 F13 (337), 11 stub, 12 F15 (337, 강남대로44길)
pod_runs = [
  {'face': 'F1', 'path': [0, 1], 'src': '-fk9 F1 (perp 46 m), 091RS / h0gy (near)', 'zones': podium_ne(L(POD[0], POD[1])),
   'items': [{'t': 'door', 'u': 30.2, 'leaves': 2, 'lw': 0.95, 'h': 2.5, 'depth': 0.35, 'src': '091RS F1 s2-ground: entrance beside the convex mirror (±1 m)'},
             {'t': 'box', 'u': 27.6, 'w': 0.6, 'h': 0.9, 'd': 0.22, 'y0': 0.9, 'color': '#b9bbbc', 'face': [0.1, 0.9, 0.55, 0.62], 'knobs': [[0.85, 0.5]],
              'src': '091RS s2-ground: directory/mail cabinet left of the entrance'},
             {'t': 'pipe', 'u': 24.8, 'y1': FL1, 's': 0.12, 'color': '#3a3c3e', 'src': 'h0gy s2: dark conduit at the granite pier'}] +
            [{'t': 'box', 'u': u, 'w': 0.85, 'h': 0.65, 'd': 0.33, 'y0': 0.45, 'w0': 0.05, 'color': '#e3e4e1', 'face': [0.45, 0.92, 0.15, 0.85],
              'src': '091RS F1 s3-ground: row of outdoor AC units on the granite ledge near the SE corner (±1.5 m along)'} for u in (39.2, 40.2, 41.2, 42.2, 43.2)] +
            [{'t': 'box', 'u': 44.0, 'w': 0.6, 'h': 0.45, 'd': 0.4, 'y0': 0.0, 'w0': 0.0, 'slot': 'wall:ph:granite_tile|#4a4c4f', 'small': False, 'src': 'granite ledge'}]},
  {'face': 'F2-F5', 'path': [1, 5], 'src': 'SE corner stack (RmIl, Zc6F, g1Kh)', 'zones': [
     {'type': 'clad', 'y': [0, POD_TOP], 'wall': GRAN_L},
     {'type': 'curtain', 's': [0.18, 0.82], 'y': [FL1, POD_TOP], 'bay': 1.5, 'transoms': [round(f + t, 2) for f in PODF for t in (0.0, 1.1)],
      'spandrels': [(round(f - 0.4, 2), round(f + 0.6, 2)) for f in PODF[1:]], 'out': 0.04, 'glass': G_NE, 'frameColor': FRAME_P, 'spandrel': SP_NE,
      'mullion': 0.07, 'mullionDepth': 0.12, 'roomBay': 4.5, 'roomDepth': 5.0},
     {'type': 'opening', 's': [0.08, 0.92], 'y': [0, FL1], 'floors': [0.0], 'win': [0, 4.4, 0.0], 'depth': 0.4, 'dark': '#202224', 'floorH': 5.4,
      'colStep': 6.0, 'roomDepth': 3.0, 'src': 'Zc6F F2-120-whole / g1Kh s0–s2: dark recessed plant area at ground with stacked outdoor AC units'}],
   # review 2026-12-12 (audit lane/fix169/m169.jpg, 169:284, g1KAhk 284): mid-grey horizontal-louvre metal drums (shade ≈50, lit 90–100 sRGB), Ø1.6, top 4.6–4.8 with a cap
   # positions 2026-12-12: rv-locate from two directions — 22:284 x585/705 and 169:284 x785/873 → (−7090.11, 1919.21), (−7089.59, 1917.35),
   #   miss 0.00 m, 1.93 m apart (Ø1.6 drums nearly touching, as photographed). A one-photo foot ranging lands ≈5 m further on the same bearing:
   #   the drums stand on the 0.6 m planter, so a flat-ground range from the base over-reads by ≈2.65/2.05.
   'items': [{'t': 'cyl', 'u': u, 'r': 0.8, 'out': o, 'y0': 0.6, 'y1': 4.6, 'color': '#6d7073', 'ribs': 26, 'ribOut': 0.06, 'ribH': 0.02, 'capSlot': 'frame:#6d7073',
              'src': 'g1Kh F2 s0–s2, 169:284: louvred grey ventilation drums on the granite planter (rv-locate 22:284 + 169:284)'} for u, o in ((2.65, 1.84), (0.77, 1.37))] +
            [{'t': 'cyl', 'u': u, 'r': 0.88, 'out': o, 'y0': 4.6, 'y1': 4.78, 'color': '#5f6265', 'capSlot': 'frame:#5f6265', 'src': 'drum top cap with lip (169:284)'} for u, o in ((2.65, 1.84), (0.77, 1.37))] +
            [{'t': 'box', 'u': 3.9, 'w': 7.7, 'h': 0.6, 'd': 3.2, 'y0': 0.0, 'w0': 0.0, 'slot': 'wall:ph:granite_tile|#4a4c4f', 'small': False, 'src': 'granite planter base (g1Kh), extended under both drums'}] +
            [{'t': 'box', 'u': u, 'w': 0.85, 'h': 0.7, 'd': 0.33, 'y0': y, 'w0': -1.2, 'color': '#dcddda', 'face': [0.45, 0.92, 0.15, 0.85],
              'src': 'Zc6F F2-120-whole: outdoor AC units stacked in the recess (count/positions ±1 m)'} for u in (9.0, 10.0, 11.0) for y in (0.1, 0.9)]},
  {'face': 'N1', 'path': [7, 9], 'zones': podium_ne(L(POD[7], POD[8]) + L(POD[8], POD[9]), ground='wall', inferred=True), 'src': 'inferred (behind trees)'},
  {'face': 'F12', 'path': [9, 10], 'zones': podium_ne(L(POD[9], POD[10]), ground='wall', inferred=True), 'src': 'inferred below 12.6 (trees); glass seen from bj8O far'},
  {'face': 'F13-F15', 'path': [10, 0], 'zones': podium_ne(L(POD[10], POD[11]) + L(POD[11], POD[12]) + L(POD[12], POD[0]), ground='wall', inferred=True),
   'src': '_u1i F15/F13: teal curtain + grey parapet band measured; ground behind pines inferred'},
]

spec = {
  'id': 'B18', 'name': '양재SK허브프리모', 'key': [-7117.3, 1906.1], 'base': 0.0, 'footprint': [list(p) for p in FP],
  'volumes': [
    {'name': 'tower', 'ring': [list(p) for p in TW], 'from': 0, 'to': STEP, 'wall': PANEL, 'runs': tower_runs,
     'parapet': None, 'roof': {'color': '#8a8c8c'}},
    {'name': 'setback', 'ring': [list(p) for p in SET], 'from': STEP, 'to': ROOF, 'wall': PANEL, 'runs': set_runs,
     'crown': {'h': CROWN, 'step': 0.45, 't': 0.1, 'd': 0.5, 'color': '#a4adac'},
     'roof': {'color': '#7f8282', 'items': [
        {'t': 'box', 'x': -7121.5, 'z': 1913.0, 'w': 4.5, 'd': 4.5, 'h': 3.0, 'ry': -29, 'color': '#5f6466', 'src': 'aerial cooling tower (height inferred, hidden by the crown)'},
        {'t': 'box', 'x': -7116.8, 'z': 1912.6, 'w': 4.5, 'd': 4.5, 'h': 3.0, 'ry': -29, 'color': '#5f6466', 'src': 'aerial cooling tower'},
        {'t': 'box', 'x': -7107.0, 'z': 1922.0, 'w': 9.0, 'd': 8.0, 'h': 2.8, 'ry': -29, 'color': '#b9bbba',
         'src': 'aerial: light roof box (stair/lift penthouse) at the SE end; height inferred ≤ crown (not seen above it in x5P5 endA-top)'}]}},
    {'name': 'podium', 'ring': [list(p) for p in POD], 'from': 0, 'to': POD_TOP, 'wall': GRAN_L, 'runs': pod_runs,
     'parapet': {'h': 26.9 - POD_TOP, 't': 0.3, 'capSlot': 'frame:#7a7e81', 'wall': PAR},
     'roof': {'color': '#6f7270', 'items': [
        {'t': 'box', 'x': -7112.0, 'z': 1884.0, 'w': 14.0, 'd': 3.0, 'h': 0.9, 'ry': -23, 'color': '#4a4436', 'src': 'roof-garden planter (trees over the parapet in -fk9/_u1i; bed size inferred)'}]}},
  ],
  'signs': [], 'evidence': EVID, 'levels': LEV,
  'inferred': ['arc window rhythm', 'NW end windows', 'SE end window count', 'north podium ground floor', 'setback depth 1.2', 'colonnade rhythm 7.1',
               'roof-garden planter bed', 'cooling tower heights', 'shopfront recess depths'],
  'open': ['set-back line: ledger floor count puts 18F at 63.8, x5P5 pick said 66.3 (±0.8) — re-measure', 'height: ledger 79.3 vs crown top 76.6 measured', 'F15 parapet height (23.8 vs 26.9)', 'trees on the podium roof (tree layer)', 'signs: parody set refs/roadview/yangjae/signs/B18 to be placed on these faces'],
}
# ── parody signs (refs/roadview/yangjae/signs/B18/blender-spec.json, passed 2026-12-11): art embedded in the glb
BASE_ALT = 57.8      # pano altitude of the SW sidewalk (p-LX 57.44, 7IJb 58.1) = model base
def art_signs():
    from PIL import Image
    import numpy as np
    SD = 'C:/VeniceWeb/refs/roadview/yangjae/signs/B18/'
    sp = json.load(open(SD + 'blender-spec.json', encoding='utf8')); out = []
    for sg in sp['signs']:
        f = sp['faces'][sg['face']]; art = SD + sg['art']['front']
        alpha = bool((np.asarray(Image.open(art).convert('RGBA'))[..., 3] < 250).mean() > 0.01)
        out.append({'id': sg['id'], 'a': f['a'], 'b': f['b'], 'u': sg['u'], 'y': round(sg['v'] + sg['groundAlt'] - BASE_ALT, 2), 'w': sg['w'], 'h': sg['h'],
                    'out': sg.get('out', 0.0) or 0.0, 'depth': sg.get('depth', 0.04), 'type': sg['type'], 'art': art, 'alpha': alpha,
                    'ret': sg['materials']['return'], 'parody': sg['parody']})
    return out
spec['artSigns'] = art_signs()
import sys as _sys; _sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/bld'); import signfit
spec['artSigns'] = signfit.fit(spec['artSigns'], spec['footprint'])      # review 2026-12-11: signs only on faces they fit
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(spec, open(OUT, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print('wrote', OUT, 'zones', sum(len(r['zones']) for v in spec['volumes'] for r in v['runs']), 'set ring', len(SET))
