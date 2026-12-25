# Scratch (street session 2026-12-10): write refs/roadview/yangjae/bld/B06/coverage.md from the captured shots.
# face x floor band -> shots (pano/file, heading/pitch/fov, distance, incidence), plus an image check of the frame centre:
# foliage share (tree occlusion) and sky share (aim above the roof). Local reference only.
import json, os, glob, math
import numpy as np
from PIL import Image
import os
BID=os.environ['BID'];OUT = f'refs/roadview/yangjae/bld/{BID}'
los = json.load(open(f'{OUT}/los.json')); plan = json.load(open(f'{OUT}/plan.json'))
faces = [f['name'] for f in los.faces] if hasattr(los, 'faces') else [f['name'] for f in los['faces']]
flen = {f['name']: f['len'] for f in los['faces']}
desc = {} if BID!='B06' else {'F1-049': '강남대로 face (NE), green curtain wall middle', 'F2-140': 'SE face (side street)', 'F3-230': 'SW face (back)', 'F4-319': 'NW short face',
        'F5-318': 'N notch W', 'F6-049': 'N notch middle', 'F7-320': 'N notch E (by 26.5 m step)', 'CYL': 'round cylinder (NW, 남부순환로 side)'}
def centre_stats(path):
    a = np.asarray(Image.open(path).convert('RGB')).astype(int); h, w = a.shape[:2]
    c = a[int(h * 0.25):int(h * 0.75), int(w * 0.25):int(w * 0.75)]
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    fol = ((g > r + 8) & (g > b + 8)).mean(); sky = ((b > r + 15) & (b > 150)).mean() + ((r > 225) & (g > 225) & (b > 225)).mean()
    return round(float(fol), 2), round(float(sky), 2)
rows = []
for d in sorted(glob.glob(f'{OUT}/*/meta.json')):
    m = json.load(open(d, encoding='utf-8')); pid = m['id']; fi = {f['face']: f for f in m['faces']}
    for s in m['shots']:
        t = s['target'] or ''
        if t == '360 set': continue
        face = t.split(' ')[0] if t.split(' ')[0] in flen else None
        band = next((k for k in ['ground','podium','band','low','mid','high'] if f', {k} (' in t), 'top' if ('top' in t or 'parapet' in t) else 'ground' if 'ground' in t else 'whole')
        if t.startswith('26.5'): band = 'step 26.5'
        fol, sky = centre_stats(os.path.join(os.path.dirname(d), s['file']))
        f = fi.get(face, {})
        rows.append(dict(face=face, band=band, pano=pid, file=s['file'], heading=round(s['heading'], 1), pitch=round(s['pitch'], 1), fov=s['fov'], d=f.get('d'), inc=f.get('inc'), date=(m.get('photodate') or '')[:10], fol=fol, sky=sky, roles=[r[1] for r in m['roles'] if r[0] == face]))
L = [f'# {BID} {os.environ.get("BNAME","")} — road-view coverage (local reference only: never committed, distributed or used as textures)', '',
     'Generated 2026-12-10 by the street-objects session (scratch b06-plan.py / b06-select.py / b06-capture.mjs / b06-coverage.py).',
     f'Footprint: OSM building polygon containing the spec key; height {os.environ["HT"]} m (buildings spec). Faces are footprint edges named F<n>-<outward bearing>; ARC<n> = runs of short edges (rounded corners).',
     f'Panos: {len(json.load(open(OUT+"/panos-known.json")))} discovered via Naver metadata within ~150 m; 269 at ground level within 120 m; line of sight is 2.5D (OSM heights) at 3 m, 0.5·H and 0.9·H; plan chose per face the lowest-incidence view and one oblique per side.',
     'Shots: `<pano>/<name>.jpg` + `<name>.json` (pano, lat/lon, photodate, heading, pitch (+ = up), vertical fov, 1400x860). Naver UI covers the bottom-left map card and the right toolbar.',
     'Occluders: `tree%` = foliage share in the frame centre (25–75 %), `sky%` = sky share there (aim above the roof). Buses/cars are not auto-detected; see notes.', '']
L += ['## Faces', '', '| face | what | length m | panos seeing it (LOS) | planned views |', '|---|---|---|---|---|']
for fn in flen:
    nseen = len({r['id'] for r in los['rows'] if r['face'] == fn})
    pv = ', '.join(f"{k} {r['id'][:8]} (d {r['d']} m, inc {r['inc']}°)" for k, r in plan['select'].get(fn, []))
    L.append(f'| {fn} | {desc.get(fn, "")} | {flen[fn]} | {nseen} | {pv} |')
L += ['', '## Face × band → shots', '']
for fn in list(flen) + [None]:
    R = [r for r in rows if r['face'] == fn]
    if not R: continue
    L += [f'### {fn or "other"} — {desc.get(fn, "")}', '', '| band | pano | file | role | d m | inc ° | heading / pitch / fov | date | tree% | sky% |', '|---|---|---|---|---|---|---|---|---|---|']
    order = {'whole': 0, 'ground': 1, 'podium': 2, 'band': 2, 'low': 3, 'mid': 4, 'high': 5, 'top': 6}
    for r in sorted(R, key=lambda r: (order.get(r['band'], 9), r['pano'], r['file'])):
        L.append(f"| {r['band']} | {r['pano'][:10]} | {r['file']} | {'/'.join(r['roles']) or '-'} | {r['d']} | {r['inc']} | {r['heading']} / {r['pitch']} / {r['fov']} | {r['date']} | {int(r['fol']*100)} | {int(r['sky']*100)} |")
    # summary: per band, clear shots (tree < 30 %, sky < 60 %)
    summ = []
    for band in ['ground', 'podium', 'band', 'low', 'mid', 'high', 'top']:
        ok = [r for r in R if r['band'] == band and r['fol'] < 0.3 and r['sky'] < 0.6]
        summ.append(f"{band}: {len(ok)} clear / {len([r for r in R if r['band'] == band])}")
    L += ['', '**Clear shots:** ' + '; '.join(summ), '']
open(f'{OUT}/coverage.md', 'w', encoding='utf-8').write('\n'.join(L) + '\n')
print('rows', len(rows))
