"""Install built replica buildings into the map: copy <id>.glb / <id>.lod1.glb to public/replica/bld and set each building's
`model` + sign/stain masses (one per spec volume, facade solid) in public/replica/<area>.buildings.json.
Writes are ATOMIC (scripts/render/atomic_write.py) — models first, buildings.json last — so a render that fetches at that moment
sees the old or the new set, never half. Run in the public-writes lane (no render lock needed, renders block HMR):
  RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -X utf8 scripts/seoul/bld/install.py yangjae B18 [B19 …]
Masses keep the spec volume rings and heights so sign faces and collisions match the model; signs[] is left as it is."""
import json, os, sys
sys.path.insert(0, 'C:/VeniceWeb/scripts/render')
from atomic_write import atomic_copy, atomic_write_text
area, ids = sys.argv[1], sys.argv[2:]
specs = {}
for bid in ids:            # 1) the files others point to
    SRC = f'refs/roadview/{area}/bld/{bid}'
    specs[bid] = json.load(open(f'{SRC}/spec.json', encoding='utf8'))
    for f in (f'{bid}.glb', f'{bid}.lod1.glb'):
        atomic_copy(f'{SRC}/out/{f}', f'public/replica/bld/{f}')      # atomic even while vite holds the file (atomic_write moves the held file aside)
P = f'public/replica/{area}.buildings.json'
d = json.load(open(P, encoding='utf8'))
for bid, spec in specs.items():
    b = next(x for x in d['buildings'] if x['id'] == bid)
    masses = []
    for v in spec['volumes']:
        m = {'from': v['from'], 'to': v['to'], 'facade': {'type': 'solid'}, 'note': f"model: {v['name']} faces for signs"}
        if v.get('ring', 'footprint') != 'footprint': m['ring'] = v['ring']
        if m['from'] == 0: del m['from']
        masses.append(m)
    b['masses'] = masses
    b['footprint'] = spec['footprint']
    b['model'] = {'url': f'/replica/bld/{bid}.glb', 'lod1': f'/replica/bld/{bid}.lod1.glb', 'lodDist': 180}
    b['inferred'] = spec.get('inferred', [])
    if spec.get('artSigns'):      # the model carries the parody signs with their art: the old painted signs[] would double them
        b['signsReplacedBy'] = f"model art signs ({len(spec['artSigns'])}) — old painted signs removed {len(b.get('signs', []))}"
        b['signs'] = []
    b['note'] = (b.get('note', '').split(' | model:')[0] + f" | model: Blender {bid}.glb from refs/roadview/{area}/bld/{bid}/spec.json (masses = sign faces only)")
    print('installed', bid, [f"{m.get('from', 0)}-{m['to']}" for m in masses])
atomic_write_text(P, json.dumps(d, ensure_ascii=False, indent=1))     # 2) the index last
