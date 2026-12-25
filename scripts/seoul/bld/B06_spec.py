"""B06 동성빌딩 (양재역환승주차장) — measured constants → refs/roadview/yangjae/bld/B06/spec.json (bldlib schema).
Every number carries its source in EVID (also written to spec.json "evidence"); `inferred` marks what no source shows.
  python scripts/seoul/bld/B06_spec.py
Frame: map metres, x east, z south. Faces (OSM ring order): F1 v0→v1 (강남대로, NE), F2 v1→v2 (SE), F3 v2→v3 (SW back),
F4 v3→v4 (NW short), CYL v4…v16 (arc), F5 v16→v17, F6 v17→v18, F7 v18→v0 (notch around the white tower)."""
import json, math, os
OUT = 'refs/roadview/yangjae/bld/B06/spec.json'
# ── plan: OSM ring (vworld 양재역환승주차장 ring agrees within ~1–1.5 m; aerial roof edges consistent after lean/trees) — kept as is (no sub-metre fitting)
V = [(-7103.6, 2088.2), (-7068.6, 2128.2), (-7115.5, 2167.7), (-7155.2, 2120.2), (-7143.9, 2110.5), (-7146.2, 2107.3), (-7147, 2103.2),
     (-7146.5, 2100), (-7145.3, 2096.9), (-7143.5, 2094.2), (-7140.8, 2092.2), (-7138, 2091), (-7134.4, 2090.1), (-7131.4, 2090),
     (-7128.5, 2090.7), (-7125.7, 2092.1), (-7123.3, 2094), (-7116.2, 2087.7), (-7110.7, 2094.1)]
L1 = math.dist(V[0], V[1])                       # F1 length 53.15
# cylinder: least-squares circle through OSM arc vertices 4..16 (rms 0.72 m) — sampled every ~1.5 m so the wall reads round
CYL_C, CYL_R = (-7134.55, 2101.25), 11.84
def arc_pts(a, b, n):
    a0 = math.atan2(a[1] - CYL_C[1], a[0] - CYL_C[0]); a1 = math.atan2(b[1] - CYL_C[1], b[0] - CYL_C[0])
    if a1 < a0: a1 += 2 * math.pi     # the arc bulges NW, outside the main block: OSM vertices 5–15 sit at 171°…252° (checked against the ring)
    return [(CYL_C[0] + CYL_R * math.cos(a0 + (a1 - a0) * k / n), CYL_C[1] + CYL_R * math.sin(a0 + (a1 - a0) * k / n)) for k in range(n + 1)]
ARC = arc_pts(V[4], V[16], 48)   # 3.5° per segment + welded smooth normals on the cladding (orchestrator: no visible facets)
TOWER_IN = (-7114.0, 2101.0)   # inner closure of the white tower (aerial roof tone; not visible from the street)
# ── levels (m above the 강남대로 sidewalk; the core terrain is flat at 0 for now)
FL = {'2F': 7.10, '3F': 10.65, '4F': 14.20, '5F': 17.75, 'RF': 21.30}   # QXnqpzXl, mean of the two pose fits (pitch weakly fixed: ±0.5 common shift)
TOP_MAIN, TOP_TOWER, TOP_CYL = 24.4, 26.2, 21.6   # CYL: two posed views (WoI3K7zZ 21.8–22.4, B2CA001N 21.0–21.4)
# cladding = light speckled granite panels, horizontal courses ≈0.6 m, panels ≈0.9 m wide, thin dark joints, matte, no sheen
# (vJV0 s3-mid, 4eIV70Zc F2-whole close-up at 2 m) → Poly Haven granite_tile_03 (0.6 × 0.9 panels) turned 90°, desaturated to the measured tint
WALL = {'mat': 'ph:granite_tile_03', 'tint': '#b3b4b1|r90'}   # measured wall colour (1: 194° photo); loader scales the texture to this mean albedo
# band between the arcade soffit and the 2F windows = the same light granite (far views QXnqpzXl, WoI3K7zZ show it light);
# the dark strip seen in close ground shots is the arcade CEILING (dark grey, vJV0 s1/s2-ground), not a fascia
BAND = WALL
CEIL = {'mat': 'paint', 'tint': '#45484b'}
STONE = {'mat': 'ph:granite_tile_03', 'tint': '#8f9193|r90'}       # darker grey stone corner pier (banapresso) (vJV0 s3-ground)
WHITE = {'mat': 'paint', 'tint': '#e4e4e0'}         # arcade columns + soffit: smooth white paint, no base or capital (vJV0 s1/s2-ground)
DECK = {'mat': 'ph:concrete_wall_008', 'tint': '#8e8e8a'}   # car-park deck slabs/columns seen through the F2 openings (LKqT3MGC, QE0F6_XX)
GLASS_WIN, GLASS_CW, FRAME = '#617880', '#5d7a78', '#4e5a5c'
WIN_FRAME, GOLD, CW_FRAME, COPING = '#9aa0a3', '#b8973a', '#c3c8ca', '#7d8b86'
EVID = {
  'footprint': 'OSM 동성빌딩 ring; vworld GIS건물통합정보 양재역환승주차장 (5F/B4, RC, 1995-12-07) ring within ~1–1.5 m; aerial 0.25 m roof consistent (bld-aerial crop with both rings)',
  'TOP_MAIN 24.4': 'QXnqpzXl F1-whole (59 m, inc 13°, pose fit: corners on footprint ends, level parapet) 24.1–24.9 at three columns; earlier p1 elevation 24 m; ±0.7',
  'TOP_TOWER 26.2': 'WoI3K7zZ step265-top on the F6 plane 25.6–26.5; earlier p1 249° comparison 26.5; ±0.7. Roof rail +1.0 (same shot)',
  'TOP_CYL 21.6': 'posed WoI3K7zZ + B2CA001N CYL-whole, ray ∩ fitted circle: rim 21.8–22.4 / 21.0–21.4 → 21.6 ±0.5; 4F ribbon band 16.0–18.9 / 16.3–18.0 → 16.2–18.5; lower bands behind pines (inferred, same pitch)',
  'roof box CYL': 'dark louvred cooling-tower box: aerial 0.25 m shows it on the cylinder roof ≈6.0 × 5.5 m at (-7130.0, 2095.3) on the roof image; lean at roof height ≈1.9 m NE removed → (-7131.5, 2096.8); WoI3K7zZ × B2CA001N bearing intersection (-7136.2, 2096.8) agrees within its along-ray error (rays 10° apart); top from both views 26.7–27.1 → height 5.3 above the 21.6 roof; apparent width 5.8–6.7',
  'F2 E part': 'QE0F6_XX F2-140-s1-band/endA-top: the first ≈20.6 m of F2 from the E corner is punched-window wall (4 rows, 2F–5F) ending at a white pier with drain pipes; decks only from there to the S end (bay 4.0 assumed = F1, window 1.6 × 1.6 ±0.3, one view)',
  'F2 AC units': 'QE0F6_XX F2-140-s1-band (raw pose, 9–14 m, ±2 m along the face): four outdoor AC units standing in the 3F deck opening at u 28.66/27.50/24.34/22.87 (from the E corner), widths 0.55/1.1/1.26/1.33; a vertical louvre panel at 26.25 (0.36 wide); only what is visible',
  'floors': 'QXnqpzXl, continuous pose fit (yaw/pitch/x/z; constraints: both corners on the footprint ends, level parapet, equal window spacing on row 3, equal row spacing; yaw profile ±15° has its minimum inside at −5.9° ±1°). Window rows: bottoms 7.93/11.50/15.07/18.64 (fit) vs 8.44/12.03/15.61/19.19 (grid fit at dpitch 0): pitch is weakly fixed → ±0.5 common shift. Taken: pitch 3.55, 2F floor 7.10 (sill 1.14 above floor), band top = 2F floor',
  'yaw refit': 'positions along F1 move ≤0.05 m between the bound fit (−6°) and the free fit (−5.92°): curtain steps 20.40/24.50/28.53/32.43, window starts 4.65/8.73/12.67/16.70',
  'depth': 'vJV0 s3-mid (≈70° obliquity): window jamb strip ≈5 px against 205 px glass → reveal ≈0.05–0.10 → 0.08; no projecting sills or heads (flush stone); frames thin silver aluminium ≈0.05 with a gold meeting rail at ≈0.55 of the height; wide windows 2 mullions. Coping: green-grey metal cap ≈0.15 high, ≈0.05 proud (vJV0 s3-mid top, WoI step265). Curtain wall: light grey caps ≈0.06 wide, ≈0.10 proud (QXnqpzXl, B2CA001N s0-mid). Fascia band flush with the wall (vJV0 ground shots, no shadow line). Columns plain cylinders, no base/cap; soffit white with recessed downlights (vJV0 s1/s2-ground).',
  'material': 'speckled light granite panels, matte, thin dark joints (4eIV70Zc F2-whole close, vJV0 s3-mid) → granite, not metal panel nor painted concrete',
  'F2 S end': '4eIV70Zc F3-230-whole/endB-top (19 m, F2 nearly face-on): the last ≈4 m of F2 at the S corner is white wall with stacked windows (gold rails) per floor, a projecting window box and a dark void at ground; aerial shows a small white roof box at the corner. Box projection NOT measurable (grazing, ±1.5 m) → modelled as plain wall + windows; box = open item',
  'F1 windows': 'QXnqpzXl row 3 edges (pose fitted): windows 3.17 wide on a 4.00 bay (piers 0.84), first full window 4.67 m from the S corner; two narrow corner windows 0.14–1.27 and 2.17–3.91; sill 1.14 above floor, height 1.80',
  'F1 curtain': 'QXnqpzXl: fine grid 0.66 (mullions) × 0.80 (transoms), stepped left edge one bay per floor: 5F from 20.44, 4F 24.55, 3F 28.58, 2F 32.48 m (from S corner); top 20.9; wraps the N corner onto F7 (WoI3K7zZ, B2CA001N)',
  'F1 ground': 'vJV0_s2y s2-ground (13–17 m): round white columns Ø≈1.0, two measured 8.7 apart (14.4, 23.1 m from S corner) → 8.7 rhythm assumed along the face (inferred beyond the two); fascia/soffit band 6.0–7.3 (QXnqpzXl); shopfront glass recessed (depth inferred 2.0 from soffit perspective); shop sign boards 4.0–6.0',
  'F2': 'LKqT3MGC / QE0F6_XX F2-whole (6.7–6.9 m, pitch 45°, steep): open car-park decks with yellow rails on two levels, ribbon windows (~1.2 tall, mullions ~1.5) on the two levels above, panel joints; absolute heights NOT measurable from these (GPS scale ±30% at 7 m) → levels taken from F1 (same slabs); opening/floor ratio 0.51 (raw) → opening 1.8',
  'F5/F6 tower': 'B2CA001N CYL-whole + yHVtfvj3 F6-whole: white panel tower, one punched window per floor per face (4 rows, 2F–5F); window ~2.4 × 1.2 (one view, ±0.3)',
  'CYL': 'B2CA001N / WoI3K7zZ CYL-whole: ribbon windows (one band per floor seen on 4F; lower floors behind pines), top sign band 17.4–21.1 with red letters; dark rooftop plant box',
  'roof': 'aerial 0.25 m: flat roof, glass skylight grid ≈12 × 9 m near (-7112, 2124) rotated with the building; plant box on the cylinder roof (existing spec, B2CA001N shows it)',
  'F3 F4 inferred': 'F3 (SW back): seen only at grazing (4eIV70Zc F3-230, 79°): white panel face with one horizontal opening line per floor; type (deck or ribbon) not resolvable; pines/hedge, 2025-01 winter panos 8G4FWzT2/Q2ZSB4DL only show the upper strip → generated from the building\'s own design: F2 rhythm (decks 2F–3F, ribbon windows 4F–5F). F4 (NW short): winter view shows two ribbon window rows on the upper floors → same.',
  'ground N/F7': 'north ground floor hidden by the 신분당선 exit canopy and buses in every view → inferred: F1 arcade continues (columns + recessed glass)',
}
def ribbon(floors, sill, h, u=None, step=1.5):
    z = {'type': 'ribbon', 'floors': floors, 'win': [0, h, sill], 'mullionStep': step, 'depth': 0.12}
    if u: z['u'] = u
    return z
def curtain_rows(u_from_S, floor, top):
    # u in run coordinates (run F1 goes N → S, so u = L1 - distance from S corner)
    return {'type': 'curtain', 'u': [0.0, L1 - u_from_S], 'y': [floor, top], 'bay': 0.66, 'transoms': [round(floor + 0.8 * k, 3) for k in range(1, int((top - floor) / 0.8) + 1)],
            'out': 0.06, 'glass': GLASS_CW, 'frameColor': CW_FRAME, 'mullion': 0.06, 'mullionDepth': 0.10, 'roomBay': 5.28}
F1 = []
SOFFIT = 5.8; CW_TOP = 20.7
SHOP = {'type': 'shopfront', 'y': [0, SOFFIT], 'colW': 1.0, 'round': True, 'colOut': 0.0, 'depth': 2.0, 'glassH': 4.0, 'transom': 3.0,
        'fascia': BAND, 'column': WHITE, 'soffit': CEIL, 'downlights': 2.9, 'shopGlass': '#2f3a40', 'frameColor': '#55595c', 'roomDepth': 6.0}
F1 = []
F1.append(dict(SHOP, cols=[round(L1 - s, 2) for s in (5.7, 14.4, 23.1, 31.8, 40.5, 49.2)], u=[0, L1 - 3.5]))
F1.append({'type': 'clad', 'u': [L1 - 3.5, L1], 'y': [0, FL['2F']], 'wall': STONE})                  # banapresso corner pier
F1.append({'type': 'clad', 'u': [0, L1 - 3.5], 'y': [SOFFIT, FL['2F']], 'wall': BAND})
WIN = {'type': 'windows', 'win': [3.17, 1.80, 1.14], 'glass': GLASS_WIN, 'frameColor': WIN_FRAME, 'depth': 0.08, 'rail': [0.55, GOLD], 'roomDepth': 4.0}
for fl, edge in (('2F', 32.43), ('3F', 28.53), ('4F', 24.50), ('5F', 20.40)):
    top = FL[fl] + 3.55 if fl != '5F' else CW_TOP
    F1.append(curtain_rows(edge, FL[fl], round(top, 2)))
    k_max = int((edge - 4.65 - 3.17) // 4.0)      # full windows that fit before the step
    F1.append(dict(WIN, floors=[FL[fl]], bay=4.0, u=[round(L1 - (4.65 + 4.0 * k_max + 3.17), 2), round(L1 - 4.65, 2)], first=round(L1 - (4.65 + 4.0 * k_max + 3.17), 2), mullions=2))
    for (a, b) in ((0.13, 1.26), (2.16, 3.89)):
        F1.append(dict(WIN, floors=[FL[fl]], win=[round(b - a, 2), 1.80, 1.14], bay=99, u=[round(L1 - b, 2), round(L1 - a, 2)], first=round(L1 - b, 2)))
deck = lambda fl: {'type': 'opening', 'floors': [FL[fl]], 'win': [0, 1.8, 1.15], 'depth': 0.3, 'dark': '#1f2124', 'rail': '#c9a227', 'railH': [0.45, 1.0],
                   'deck': DECK, 'floorH': 3.55, 'colStep': 8.4, 'roomDepth': 9.0}   # yellow guard rail on the opening (LKqT3MGC), slab/ceiling/columns/lamps behind
def side_face(L, inferred=False, s_end=0.0, e_part=0.0):
    e = L - 1.0 - s_end; b0 = max(1.0, e_part + 0.8)
    zs = [{'type': 'opening', 'u': [b0, e], 'y': [0, 4.5], 'floors': [0.0], 'win': [0, 3.6, 0.0], 'depth': 0.4, 'dark': '#1f2124', 'deck': DECK, 'floorH': 4.4, 'colStep': 8.4, 'roomDepth': 9.0}]
    for fl in ('2F', '3F'):
        z = deck(fl); z['u'] = [b0, e]; zs.append(z)
    zs.append(dict(ribbon([FL['4F'], FL['5F']], 1.1, 1.2, [b0, e]), frameColor=WIN_FRAME, glass=GLASS_WIN))
    if e_part:
        zs.append(dict(WIN, win=[1.6, 1.6, 1.0], floors=[FL[f] for f in ('2F', '3F', '4F', '5F')], bay=4.0, u=[1.2, e_part - 0.4], first=1.6, src='QE0F6_XX (one view)'))
        zs.append({'type': 'clad', 'u': [e_part - 0.4, e_part + 0.8], 'y': [0, TOP_MAIN], 'wall': WALL, 'pier': 0.25})
    if s_end:
        zs.append(dict(WIN, win=[1.6, 1.4, 1.0], floors=[FL[f] for f in ('2F', '3F', '4F', '5F')], bay=99, u=[L - 3.6, L - 2.0], first=L - 3.6, src='4eIV70Zc (size ±0.4)'))
    if inferred:
        for z in zs: z['inferred'] = True
    return zs
spec = {
  'id': 'B06', 'name': '동성빌딩 (양재역환승주차장)', 'key': [-7128.4, 2101.3], 'base': 0.0, 'footprint': [list(p) for p in V],
  'volumes': [
    {'name': 'main', 'ring': [list(p) for p in V[:5]] + [list(V[16]), list(TOWER_IN), list(V[18])], 'from': 0, 'to': TOP_MAIN, 'wall': WALL,
     'runs': [
       {'face': 'F1', 'path': [0, 1], 'zones': F1, 'src': 'measured'},
       {'face': 'F2', 'path': [1, 2], 'zones': side_face(math.dist(V[1], V[2]), s_end=4.0, e_part=20.6), 'src': 'measured (levels from F1); E part QE0F6_XX; S end 4eIV70Zc',
        'items': [{'t': 'ac', 'u': u, 'w': w, 'floor': '3F', 'src': 'QE0F6_XX s1-band ±2 m'} for u, w in ((28.66, 0.55), (27.50, 1.1), (24.34, 1.26), (22.87, 1.33))] +
                 [{'t': 'louvre', 'u': 26.25, 'w': 0.36, 'floor': '3F', 'src': 'QE0F6_XX s1-band'},
                  {'t': 'bay', 'u0': 61.3 - 3.8, 'u1': 61.3 - 0.4, 'out': 0.6, 'y0': 5.6, 'y1': TOP_MAIN - 1.0, 'inferred': 'projection 0.6 (standard small bay; not measurable, grazing 4eIV70Zc)'}]},
       {'face': 'F3', 'path': [2, 3], 'zones': side_face(math.dist(V[2], V[3]), True), 'src': 'inferred'},
       {'face': 'F4', 'path': [3, 4], 'zones': [dict(ribbon([FL['3F'], FL['4F'], FL['5F']], 1.1, 1.2, [0.8, math.dist(V[3], V[4]) - 0.8]), inferred=True)], 'src': 'inferred (winter partial)'},
       {'face': 'F7', 'path': [7, 0], 'zones': [dict(SHOP, cols=[], inferred=True),
                                                {'type': 'clad', 'y': [SOFFIT, FL['2F']], 'wall': BAND}] + [dict(curtain_rows(0, FL[f], round(FL[f] + 3.55 if f != '5F' else CW_TOP, 2)), u=[0, math.dist(V[18], V[0])]) for f in ('2F', '3F', '4F', '5F')],
        'src': 'measured above 7.3 (WoI3K7zZ, B2CA001N), ground inferred'},
     ],
     'parapet': {'h': 0.0}, 'coping': {'h': 0.15, 'out': 0.05, 'color': COPING}, 'roof': {'color': '#8d8f8e', 'items': [{'t': 'box', 'x': -7112.0, 'z': 2124.3, 'w': 12.0, 'd': 9.0, 'h': 0.6, 'ry': 41, 'slot': 'glass:#55706c', 'src': 'aerial skylight'}]}},
    {'name': 'tower', 'ring': [list(V[16]), list(V[17]), list(V[18]), list(TOWER_IN)], 'from': 0, 'to': TOP_TOWER, 'wall': WALL,
     'runs': [{'face': 'F5', 'path': [0, 1], 'zones': [{'type': 'windows', 'floors': [FL[f] for f in ('2F', '3F', '4F', '5F')], 'win': [2.4, 1.2, 1.2], 'bay': 9.5, 'first': 3.55, 'glass': GLASS_WIN, 'frameColor': WIN_FRAME, 'mullions': 1, 'depth': 0.08, 'rail': [0.55, GOLD]}], 'src': 'measured (one view for window size)'},
              {'face': 'F6', 'path': [1, 2], 'zones': [{'type': 'windows', 'floors': [FL[f] for f in ('2F', '3F', '4F', '5F')], 'win': [2.4, 1.2, 1.2], 'bay': 8.4, 'first': 3.0, 'glass': GLASS_WIN, 'frameColor': WIN_FRAME, 'mullions': 1, 'depth': 0.08, 'rail': [0.55, GOLD]}], 'src': 'measured'}],
     'parapet': {'h': 0.0}, 'coping': {'h': 0.15, 'out': 0.05, 'color': COPING}, 'roof': {'color': '#8d8f8e', 'rail': 1.0}, 'src': 'ring: notch vertices 16–18 + inner closure (aerial roof tone); top measured'},
    {'name': 'cylinder', 'ring': [list(p) for p in ARC] , 'from': 0, 'to': TOP_CYL, 'wall': WALL,
     'runs': [{'face': 'CYL', 'path': [0, len(ARC) - 1], 'smooth': True, 'zones': [dict(ribbon([16.2 - 3.55 * k for k in (0, 1, 2)], 0.0, 2.3), frameColor=WIN_FRAME, glass=GLASS_WIN)], 'src': 'measured 4F band (two posed views); lower bands inferred (behind pines)'}],
     'parapet': {'h': 0.0}, 'coping': {'h': 0.15, 'out': 0.05, 'color': COPING}, 'roof': {'color': '#8d8f8e', 'items': [{'t': 'box', 'x': -7131.5, 'z': 2096.8, 'w': 6.0, 'd': 5.5, 'h': 5.3, 'ry': 41, 'color': '#3c3f42', 'src': 'aerial (lean-corrected) + WoI3K7zZ/B2CA001N heights'}]}},
  ],
  'signs': [],
  'evidence': EVID,
  'levels': FL, 'tops': {'main': TOP_MAIN, 'tower': TOP_TOWER, 'cylinder': TOP_CYL},
}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(spec, open(OUT, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print('wrote', OUT, 'zones', sum(len(r['zones']) for v in spec['volumes'] for r in v['runs']))
