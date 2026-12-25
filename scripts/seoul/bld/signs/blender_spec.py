"""Blender-ready sign specs per building (2026-12-11, user: signs are built into each building's Blender model, not the live build).
  python blender_spec.py [B …]          (default: every building in inventory.json)
→ refs/roadview/yangjae/signs/<B>/blender-spec.json + art/<sign id>[-back].png

Frame (all metres):
  face   = one facade face of the building mass (same faces as replicaBuildings/measure: mass, faceI, bearing = outward normal).
           corner 'a' = the face's LEFT end seen from outside, 'b' = right end. Both given in the map frame (x east, z south)
           and in the building glTF frame (x − key.x, z − key.z), so the Blender script can work in either.
  u      = along the face from corner a to the sign's LEFT edge (seen from outside).
  v      = from the face's ground line (local sidewalk in front: 'groundAlt', Naver altitude of the measuring pano) to the sign's BOTTOM.
  out    = offset of the sign's back plane from the wall plane, + outward (recessed arcade signs are negative).
  w, h   = sign outline size; for 'projecting' w = how far the board sticks out from the wall (bracket included).
Types: flat (plate on the wall), box (lightbox with returns), channel (individual letters extruded from the art alpha),
       film (window graphic on the glass, no depth), banner, canopy (tilted awning face), projecting (double-sided blade,
       perpendicular to the wall), directory (floor-guide board).
Art: RGBA PNG at 'pxPerM' px per metre (200 = 5 mm), top row = top of the sign as seen from outside. Channel art has alpha:
     opaque pixels = letter faces. Parody only — no road-view pixels are in any art file.
Positions carry 'posConf' (multi-view / range-corrected / single-view, no posefix) and the source shots, so a later
better pose can re-solve them."""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(__file__))
import measure as M
import draw as D

R = M.R
SIG = R + 'signs/'
PXM_ART = 200

TYPE = {'panel': 'flat', 'box': 'box', 'channel': 'channel', 'window': 'film', 'banner': 'banner', 'canopy': 'canopy', 'blade': 'projecting', 'directory': 'directory'}
DEPTH = {'flat': 0.04, 'box': 0.15, 'channel': 0.08, 'film': 0.0, 'banner': 0.005, 'canopy': 0.6, 'projecting': 0.2, 'directory': 0.05}


def darker(hexc, k=0.55):
    h = hexc.lstrip('#'); r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
    return '#%02x%02x%02x' % (int(r * k), int(g * k), int(b * k))


def main_colour(design):
    """face colour for materials: the background, else the first text colour (channel letters)"""
    bg = design.get('bg')
    if isinstance(bg, str): return bg
    if isinstance(bg, dict) and bg.get('grad'): return bg['grad'][0]
    for it in design.get('items', []):
        if it.get('t') == 'text': return it['c']
    return '#d8d8d8'


def spec_for(bid, inv):
    sp = M.specs[bid]; key = sp['key']
    faces_all, ring, masses = M.mass_faces(bid)
    out = {'building': bid, 'version': 1, 'units': 'm', 'key': key,
           'note': 'Parody signs for the Blender building model. See scripts/seoul/bld/signs/blender_spec.py for the frame. Local reference (refs/), not distributed.',
           'faces': {}, 'signs': [], 'held': []}
    bases = inv.get('bases', {})
    for sg in [s for s in inv['signs'] if s['b'] == bid]:
        if not sg.get('design') or sg.get('skip') or 'face' not in sg:
            out['held'].append({'id': sg['id'], 'real': sg.get('real'), 'parody': sg.get('parodyText'), 'why': sg.get('holdWhy') or sg.get('note') or sg.get('occl') or 'no face', 'art': f'art/{sg["id"]}.png' if sg.get('design') else None}); continue
        mi = sg.get('mass', 0); fs = faces_all[mi] if mi < len(faces_all) else faces_all[0]
        fi = sg.get('faceI')
        if fi is None or fi >= len(fs) or M_angdiff(fs[fi]['bearing'], sg['face']) > 20:
            fi = min(range(len(fs)), key=lambda i: M_angdiff(fs[i]['bearing'], sg['face']) - fs[i]['L'] * 0.02)
        f = fs[fi]; fk = f'{mi}:{fi}'
        if fk not in out['faces']:
            out['faces'][fk] = {'mass': mi, 'faceI': fi, 'bearing': round(f['bearing'], 1), 'L': round(f['L'], 3),
                                'a': [round(v, 3) for v in f['a']], 'b': [round(v, 3) for v in f['b']],
                                'aLocal': [round(f['a'][0] - key[0], 3), round(f['a'][1] - key[1], 3)], 'bLocal': [round(f['b'][0] - key[0], 3), round(f['b'][1] - key[1], 3)],
                                'massFrom': masses[mi].get('from', 0) if mi < len(masses) else 0, 'massTo': masses[mi].get('to') if mi < len(masses) else None}
        typ = TYPE.get(sg.get('kind', 'panel'), 'flat')
        col = main_colour(sg['design']); sides = sg.get('sides') or (darker(col) if typ == 'channel' else col)
        lit = sg.get('lit', 'none')
        rec = {'id': sg['id'], 'face': fk, 'type': typ,
               'u': round(sg['s'] * f['L'] - (0 if typ == 'projecting' else sg['w'] / 2), 3), 'v': sg['y'], 'out': sg.get('out', 0.0),
               'w': sg['w'], 'h': sg['h'], 'depth': sg.get('d', DEPTH[typ]),
               'groundAlt': sg.get('ground', bases.get(bid)), 'tilt': sg.get('tilt'),
               'materials': {'face': 'art', 'return': sides, 'back': '#3a3a3a' if typ in ('box', 'projecting', 'directory') else 'wall',
                             'note': 'face = art image (alpha = cut-out for channel letters); return = sides/edges; back against the wall'},
               'emissive': {'lit': lit, 'what': {'internal': 'face glows (lightbox / face-lit letters)', 'halo': 'back-lit halo on the wall', 'none': 'unlit'}.get(lit, lit),
                            'colour': 'art' if lit == 'internal' else (col if lit == 'halo' else None)},
               'art': {'front': f'art/{sg["id"]}.png', 'pxPerM': PXM_ART,
                       'fonts': sorted({it.get('font', 'sans') for it in (sg.get('design') or {}).get('items', []) if it.get('t') == 'text'}), 'fontSources': 'refs/roadview/yangjae/signs/fonts/SOURCES.md'},
               'real': sg.get('real'), 'parody': sg.get('parodyText'), 'conf': sg.get('conf'), 'posConf': sg.get('posConf', 'single-view, no posefix'),
               'src': sg.get('src'), 'views': sg.get('views'), 'note': ' '.join(x for x in (sg.get('occl'), sg.get('note')) if x)}
        if typ == 'projecting':
            rec['bracket'] = {'offset': sg.get('out', 0.25), 'note': 'board starts this far from the wall; u = mount point along the face; double-sided (back art = front)'}
            rec['art']['back'] = f'art/{sg["id"]}.png'
        if typ == 'channel':
            rec['letters'] = {'extrude': rec['depth'], 'from': 'art alpha', 'standoff': 0.03, 'returns': sides}
        if sg.get('form'): rec['form'] = sg['form']   # shape / material / letter path read off the photo
        if sg.get('model3d'): rec['note'] = (rec['note'] + ' 3D candidate (raised letters).').strip()
        out['signs'].append(rec)
        os.makedirs(SIG + bid + '/art', exist_ok=True)
        D.render(sg, PXM_ART, 4096).save(SIG + bid + f'/art/{sg["id"]}.png')
    out['signs'].sort(key=lambda r: r['id'])
    json.dump(out, open(SIG + bid + '/blender-spec.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    return out


def M_angdiff(a, b): return abs((a - b + 540) % 360 - 180)


if __name__ == '__main__':
    inv = json.load(open(SIG + 'inventory.json', encoding='utf8'))
    bids = sys.argv[1:] or sorted({s['b'] for s in inv['signs']})
    for b in bids:
        o = spec_for(b, inv)
        print(b, len(o['signs']), 'signs', len(o['held']), 'held', len(o['faces']), 'faces')
