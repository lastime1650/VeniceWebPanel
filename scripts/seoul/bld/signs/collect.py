"""Collect per-building sign records into the inventory.
  python scripts/seoul/bld/signs/collect.py [B ...]
Reads refs/roadview/yangjae/signs/<B>/signs.json:
  {"base": optional altitude override, "signs": [ { "id": "B18-01", "src": ["<capture>.jpg@x0,y0,x1,y1", ...],
     "kind": "panel|box|channel|blade|window|banner|canopy|pylon|directory|screen", "lit": "none|internal|halo|front",
     "real": "text as seen (local only)", "parodyText": "...", "conf": "high|med|low", "occl": "...",
     "fix": {"s":..,"y":..,"w":..,"h":..,"face":..,"mass":..}   (manual overrides after review)
     "design": {...draw.py design, coordinates in metres of the sign...} } ] }
Geometry comes from the first src measured with measure.py (others are printed as cross-checks, spread in s/y noted).
Writes refs/roadview/yangjae/signs/inventory.json (all buildings) and inventory.md (table)."""
import json, os, sys, glob


RESC = []
import re as _re
_PH = _re.compile(r'(?<![\dO])((?:0\d{1,2}|1\d{3})?[\s\-\.\)]*[\dO]{3,4}[\s\-\.]*)([\dO]{4})(?![\dO])')
PHX = []


def phone_parody(dz, sid):
    """no real number on a sign: personal 010 numbers become greeked strokes in the same box;
    other numbers keep their shape with the last four digits replaced (OOOO)"""
    out = []
    for it in dz.get('items', []):
        if it.get('t') == 'text' and _PH.search(it.get('s', '')):
            if _re.search(r'(?<!\d)010[\s\-\.]?', it['s']):
                PHX.append((sid, it['s'], 'greek'))
                out.append({'t': 'greek', 'x': it['x'], 'y': it['y'], 'w': it['w'], 'h': it['h'], 'c': it.get('c', '#888888'), 'seed': len(PHX), 'align': it.get('align', 'c')}); continue
            n = _PH.sub(lambda m: m.group(1) + 'OOOO', it['s'])
            if n != it['s']: PHX.append((sid, it['s'], n)); it = dict(it, s=n)
        out.append(it)
    dz['items'] = out


def rescale(dz, sx, sy):
    """art laid out at one size, sign finally measured at another (multi-view loc / fix): stretch the layout to the final canvas"""
    sm = min(sx, sy)
    for it in dz.get('items', []):
        for k in ('x', 'w', 'cx'):
            if k in it and not (k == 'w' and it['t'] == 'line'): it[k] *= sx
        for k in ('y', 'h', 'cy'):
            if k in it: it[k] *= sy
        for k in ('r', 's', 'ring'):
            if k in it and isinstance(it[k], (int, float)): it[k] *= sm
        if 'pts' in it: it['pts'] = [[px * sx, py * sy] for px, py in it['pts']]
        if it['t'] == 'line': it['w'] = it['w'] * sm
        if isinstance(it.get('stroke'), dict): it['stroke']['w'] *= sm
    if 'radius' in dz: dz['radius'] *= sm


sys.path.insert(0, os.path.dirname(__file__))
from measure import measure, R
INV = R + 'signs/inventory.json'
inv = json.load(open(INV, encoding='utf8')) if os.path.exists(INV) else {'bases': {}, 'models': {}, 'signs': []}
bids = sys.argv[1:] or sorted(os.path.basename(os.path.dirname(f)) for f in glob.glob(R + 'signs/B*/signs.json'))
for bid in bids:
    src = json.load(open(R + f'signs/{bid}/signs.json', encoding='utf8'))
    if src.get('base') is not None: inv['bases'][bid] = src['base']
    inv['signs'] = [s for s in inv['signs'] if s['b'] != bid]
    for sg in src['signs']:
        rec = dict(sg); rec['b'] = bid
        geo = []
        for s in sg.get('src', []):
            f, bb = s.split('@')
            res, info = measure(bid, (R + f) if '/' in f else R + f'signs/{bid}/cap/{f}', [bb], sg.get('inset', 0.0))
            if 'err' not in res[0]: res[0]['ground'] = info['base']; res[0]['pano'] = info['pano']; geo.append(res[0])
        if geo:
            g = geo[0]
            for k in ('mass', 'faceI', 'face', 's', 'y', 'w', 'h'): rec.setdefault(k, g[k])
            rec['dist'] = g['dist']; rec['inc'] = g['inc']; rec['ground'] = g['ground']; rec['pano'] = g['pano']
            if sg.get('inset'): rec.setdefault('out', -sg['inset'])
            if len(geo) > 1:
                rec['views'] = [{k: q[k] for k in ('face', 's', 'y', 'w', 'h', 'dist', 'src')} for q in geo]
        if sg.get('loc'):   # multi-view: {'l': [obs..], 'r': [obs..]} = sign's left / right end seen from ≥2 panos (locate.py)
            from locate import locate
            ends = {k: locate(bid, v, mass=(sg.get('fix') or {}).get('mass', rec.get('mass', 0))) for k, v in sg['loc'].items()}
            if all(ends.values()) and len({e['face']['faceI'] for e in ends.values()}) == 1:
                ul, ur = ends['l']['face']['u'], ends['r']['face']['u']; L = ends['l']['face']['L']
                rec['s'] = round((ul + ur) / 2 / L, 4); rec['w'] = round(abs(ur - ul), 2)
                rec['located'] = {k: {'x': e['x'], 'z': e['z'], 'out': e['face']['out'], 'yAbs': e.get('yAbs'), 'views': [(v['pano'], v['dist'], v['off']) for v in e['views']]} for k, e in ends.items()}
                rec['views'] = [{'src': 'locate', 'panos': sorted({v['pano'] for e in ends.values() for v in e['views']})}]
                rec['posConf'] = 'multi-view'
            else: print(bid, sg['id'], 'LOCATE FAILED / ends on different faces', {k: (e or {}).get('face') for k, e in ends.items()})
        else: rec.setdefault('posConf', 'single-view, no posefix' if not rec.get('views') else 'multi-view')
        if sg.get('views') and 'panos' in sg['views'][0]: rec['views'] = sg['views']
        for k, v in (sg.get('fix') or {}).items(): rec[k] = v
        rec.pop('fix', None); rec.pop('loc', None)
        dz = rec.get('design')
        if dz: phone_parody(dz, rec['id'])
        if dz and dz.get('_wh'):
            dw, dh = dz.pop('_wh'); sx, sy = rec['w'] / dw, rec['h'] / dh
            if abs(sx - 1) > 0.02 or abs(sy - 1) > 0.02: rescale(dz, sx, sy); RESC.append((rec['id'], round(sx, 2), round(sy, 2)))
        if 'face' not in rec: rec['skip'] = True; print(bid, sg['id'], 'NOT MEASURED')
        inv['signs'].append(rec)
    n = [s for s in inv['signs'] if s['b'] == bid]
    print(bid, len(n), 'signs;', sum(1 for s in n if s.get('design')), 'designed;', sum(1 for s in n if s.get('views')), 'multi-view')
inv['signs'].sort(key=lambda s: (s['b'], s['id']))
json.dump(inv, open(INV, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print('phone numbers altered:', len(PHX), sum(1 for x in PHX if x[2] == 'greek'), 'greeked (010)')
print('rescaled to final size:', len(RESC), RESC)
# markdown table (local)
L = ['# 양재 replica — sign inventory (local reference; road-view shots never leave this PC)', '',
     'Columns: id · building face (bearing°) · s (0 left→1 right seen from outside) · y/w/h (m above base) · kind · lit · real text (as seen) · parody · conf · views · notes', '']
by = {}
for s in inv['signs']: by.setdefault(s['b'], []).append(s)
L.append('| building | signs | designed | multi-view | low conf / occluded |'); L.append('|---|---|---|---|---|')
for b, ss in sorted(by.items()): L.append(f"| {b} | {len(ss)} | {sum(1 for s in ss if s.get('design'))} | {sum(1 for s in ss if s.get('views'))} | {sum(1 for s in ss if s.get('conf') == 'low' or s.get('occl'))} |")
for b, ss in sorted(by.items()):
    L += ['', f'## {b}', '', '| id | face | s | y | w×h | kind | lit | real | parody | conf | views | notes |', '|---|---|---|---|---|---|---|---|---|---|---|---|']
    for s in ss:
        L.append(f"| {s['id']} | {s.get('mass',0)}:{s.get('face','?')} | {s.get('s','?')} | {s.get('y','?')} | {s.get('w','?')}×{s.get('h','?')} | {s.get('kind','')} | {s.get('lit','')} | {s.get('real','')} | {s.get('parodyText','')} | {s.get('conf','')} | {len(s['views'][0]['panos']) if s.get('views') and 'panos' in s['views'][0] else (len(s.get('views') or []) or (1 if s.get('src') else 0))} | {s.get('occl','')} {s.get('note','')} |")
ISS = R + 'signs/issues.json'   # building-side problems seen in sign checks (not sign errors)
if os.path.exists(ISS):
    L += ['', '## Building / pose issues found in sign checks', '']
    for b, xs in sorted(json.load(open(ISS, encoding='utf8')).items()): L += [f'- **{b}**: {x}' for x in xs]
open(R + 'signs/inventory.md', 'w', encoding='utf8').write('\n'.join(L) + '\n')
