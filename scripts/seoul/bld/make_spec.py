"""Pipeline v2 step [2]→[3]: spec.prior.json ← spec.override.json (deep merge) → spec.json in the bldlib schema. Data only, no per-building code.
  python scripts/seoul/bld/make_spec.py <area> <id>
Override (only what differs from the prior; every entry may carry 'src': capture id + sheet coordinates):
  {"levels": {"floors": [...], "roof": .., "parapet": .., "fl1": ..},          # replaces the prior levels
   "wall": {"mat": "ph:…", "tint": "#…"},                                       # default wall of the building
   "faces": {"f3": {"zones": {"g": {...partial zone…}, "new": {...}}, "items": [...], "wall": {...}}},   # by face id / zone id; zone null = delete
   "footprint": [[x,z],…], "volumes": [...], "artSigns": {"B12-03": {"u": 4.2}} , "extra": {...}}
Zones keep the bldlib grammar (windows, ribbon, curtain, shopfront, opening, band, fins, louvre, clad)."""
import sys, json, os, math, copy
A, BID = sys.argv[1], sys.argv[2]
R = f'C:/VeniceWeb/refs/roadview/{A}/bld/{BID}'
prior = json.load(open(f'{R}/spec.prior.json', encoding='utf8'))
ov = json.load(open(f'{R}/spec.override.json', encoding='utf8')) if os.path.exists(f'{R}/spec.override.json') else {}

def merge(a, b):
    if isinstance(a, dict) and isinstance(b, dict):
        out = dict(a)
        for k, v in b.items():
            if v is None: out.pop(k, None)
            elif k in out: out[k] = merge(out[k], v)
            else: out[k] = copy.deepcopy(v)
        return out
    return copy.deepcopy(b)

S = copy.deepcopy(prior)
if ov.get('allFaces'):      # zones for every prior face (≥ 2 m) before per-face overrides; a changed type replaces the prior zone
    for fid, f in S['faces'].items():
        if f.get('L', 0) < 2.0: continue
        for zid, z in ov['allFaces'].get('zones', {}).items():
            pz = f['zones'].get(zid)
            f['zones'][zid] = copy.deepcopy(z) if (z is None or not pz or z.get('type') != pz.get('type')) else merge(pz, z)
            if f['zones'][zid] is None: f['zones'].pop(zid)
            elif 'u' in z and z['u'] == 'full': f['zones'][zid]['u'] = [0, f['L']]
            elif 'u' in z and z['u'] == 'inner': f['zones'][zid]['u'] = [0.3, max(0.31, f['L'] - 0.3)]
        f['prior'] = 'allFaces'
for k, v in ov.items():
    if k == 'allFaces': continue
    if k == 'artSigns':
        by = {s['id']: s for s in S['artSigns']}
        for sid, patch in v.items():
            if patch is None: by.pop(sid, None)
            elif sid in by: by[sid] = merge(by[sid], patch)
            elif patch.get('art') and patch.get('a'): by[sid] = dict(patch, id=sid)      # a new sign drawn for this override (parody art)
        S['artSigns'] = list(by.values())
    elif k in ('levels', 'footprint', 'volumes'): S[k] = copy.deepcopy(v) if k != 'levels' else merge(S[k], v)
    else: S[k] = merge(S.get(k), v) if isinstance(v, dict) else copy.deepcopy(v)

# a zone whose type the override changes is REPLACED, not merged (no leftover parameters of the prior part)
for fid, fo in ((k, v) for k, v in (ov.get("faces") or {}).items() if v):
    for zid, zo in (fo.get('zones') or {}).items():
        pz = prior.get('faces', {}).get(fid, {}).get('zones', {}).get(zid)
        if zo and pz and zo.get('type') and zo['type'] != pz.get('type'): S['faces'][fid]['zones'][zid] = copy.deepcopy(zo)

# u keywords on per-face zones too ('full' / 'inner')
for fid, f in S['faces'].items():
    for zid, z in (f.get('zones') or {}).items():
        if z and z.get('u') == 'full': z['u'] = [0, f['L']]
        elif z and z.get('u') == 'inner': z['u'] = [0.3, max(0.31, f['L'] - 0.3)]

# one scale for 1F and storeys (orchestrator 2026-12-11): the sheet gives the RATIO, the reference height gives the SIZE.
#   levels.read = {fl1, typ} in sheet units → k = (H − parapet) / (fl1 + (F − 1)·typ); 1F = k·fl1, typical = k·typ
lvr = (S.get('levels') or {}).get('read')
if lvr:
    Hh = ov.get('heightRef') or S.get('heightRef'); par_ = S['levels']['parapet']; Fn = int(lvr.get('floors') or len(S['levels']['floors']))
    k = (Hh - par_) / (lvr['fl1'] + (Fn - 1) * lvr['typ'])
    f1, ty = round(k * lvr['fl1'], 2), round(k * lvr['typ'], 3)
    S['levels'].update({'fl1': f1, 'typ': round(ty, 2), 'floors': [0.0] + [round(f1 + ty * j, 2) for j in range(Fn - 1)], 'roof': round(f1 + ty * (Fn - 1), 2), 'k': round(k, 4)})
    # zone heights written with the old levels (floor lines, roof) move to the rescaled ones
    old = list((ov.get('levels') or {}).get('floors') or [])[1:] + [(ov.get('levels') or {}).get('roof')]
    new = S['levels']['floors'][1:] + [S['levels']['roof']]
    def rm(v):
        for o, n_ in zip(old, new):
            if o is not None and isinstance(v, (int, float)) and abs(v - o) < 0.006: return n_
        return v
    for vol in S['volumes']:
        for zz in (vol.get('zones') or {}).values(): pass
    for f in S['faces'].values():
        for z in (f.get('zones') or {}).values():
            if not z: continue
            for key_ in ('y', 'floors', 'transoms'):
                if isinstance(z.get(key_), list): z[key_] = [rm(v) for v in z[key_]]
    S['evidence'] = dict(S.get('evidence') or {}, levelsScale=f"one scale k = {k:.4f}: sheet 1F {lvr['fl1']} : storey {lvr['typ']} → 1F {f1}, typical {ty:.2f}, roof {S['levels']['roof']} + parapet {par_} = {Hh}")

# when the override replaces the levels, keep the zone y ranges / floors consistent unless the override sets them
lv = S['levels']; fl1, roof = lv['fl1'], lv['roof']; floors = lv['floors']
FP = S['footprint']; n = len(FP)
ringof = {}
def runs_for(prefix):
    runs = []
    for fid, f in sorted(S['faces'].items(), key=lambda kv: kv[1]['edge']):
        if not (fid.startswith(prefix) and fid[len(prefix):].isdigit()): continue
        i = f['edge']; zones = []
        for zid, z in f.get('zones', {}).items():
            if z is None: continue
            z = dict(z); z['id'] = zid
            # main-ring faces only: set-back volume faces (prefix t…) keep their own y / floors (review 2026-12-11: towers lost every window)
            if not f.get('ring') and z['type'] in ('windows', 'ribbon', 'curtain') and 'y' not in (ov.get('faces', {}).get(fid, {}).get('zones', {}).get(zid) or {}):
                z.setdefault('y', [fl1, roof])
                if z['type'] in ('windows', 'ribbon') and zid == 'up': z['y'] = [fl1, roof]; z['floors'] = floors[1:]
            if zid == 'g' and z['type'] == 'shopfront': z['y'] = [0, fl1]; z['glassH'] = z.get('glassH', fl1 - 0.4)
            zones.append(z)
        nring = len(ringof.get(prefix, FP))
        run = {'face': fid, 'path': [i, (i + 1) % nring], 'zones': zones, 'items': f.get('items', []), 'street': f.get('street'), 'prior': f.get('prior', True)}
        if f.get('wall'): run['wall'] = f['wall']
        runs.append(run)
    return runs

def area_of(P): return abs(sum(P[i][0] * P[(i + 1) % len(P)][1] - P[(i + 1) % len(P)][0] * P[i][1] for i in range(len(P)))) / 2
def simplify(P, tol):
    P = [tuple(p) for p in P]; ch = True
    while ch and len(P) > 4:
        ch = False
        for i in range(len(P)):
            a_, b_, c_ = P[i - 1], P[i], P[(i + 1) % len(P)]; L = math.dist(a_, c_)
            if L > 1e-6 and abs((c_[0] - a_[0]) * (a_[1] - b_[1]) - (a_[0] - b_[0]) * (c_[1] - a_[1])) / L < tol: P.pop(i); ch = True; break
    return P
def inset(ring, d):
    m = len(ring); sa = sum(ring[i][0] * ring[(i + 1) % m][1] - ring[(i + 1) % m][0] * ring[i][1] for i in range(m)); sg = 1 if sa > 0 else -1; out = []
    for i in range(m):
        p0, p1, p2 = ring[i - 1], ring[i], ring[(i + 1) % m]
        def nr(a_, b_):
            dx, dz = b_[0] - a_[0], b_[1] - a_[1]; l = math.hypot(dx, dz); return (-dz / l * sg, dx / l * sg)
        n0, n1 = nr(p0, p1), nr(p1, p2); mm = (n0[0] + n1[0], n0[1] + n1[1]); k = 1 + n0[0] * n1[0] + n0[1] * n1[1]
        out.append([round(p1[0] + d * mm[0] / max(k, 0.3), 3), round(p1[1] + d * mm[1] / max(k, 0.3), 3)])
    return out
inh_items = {}
# set-back volumes: {"name": "tower", "from": .., "to": .., "inset": d | "areaTarget": m2, "simplify": 1.0, "faces": "t", "zones": {...}, "faceZones": {"t3": {...}}}
for v in S['volumes']:
    if 'inset' in v or 'areaTarget' in v or 'ring' in v:      # 'ring': an annex with its own surveyed ring (e.g. NGII 1F structure on the same lot)
        if 'ring' not in v:
            base_ring = simplify(next((w['ring'] for w in S['volumes'] if w.get('name') == v['base'] and w.get('ring')), FP) if v.get('base') else FP, v.get('simplify', 1.0)); d = v.get('inset')
            if d is None:
                d = 0.0
                while area_of(inset(base_ring, d)) > v['areaTarget'] and d < 10: d += 0.05
            v['ring'] = inset(base_ring, d); v['insetUsed'] = round(d, 2)
        pre = v.get('faces', 't'); R_ = v['ring']
        for i in range(len(R_)):
            L = math.dist(R_[i], R_[(i + 1) % len(R_)])
            if L < 1.5: continue
            zs = copy.deepcopy(v.get('zones', {}))
            for z in zs.values(): z.setdefault('u', [0, L])
            fz = copy.deepcopy((v.get('faceZones') or {}).get(f'{pre}{i}', {}))
            if v.get('inheritFaces') and not fz:      # explicit ring re-using the main faces: an edge on a main face line takes that face's merged zones / items
                a_, b_ = R_[i], R_[(i + 1) % len(R_)]; m_ = ((a_[0] + b_[0]) / 2, (a_[1] + b_[1]) / 2)
                for fid0, f0 in list(S['faces'].items()):
                    if not (fid0.startswith('f') and fid0[1:].isdigit()): continue
                    e = f0['edge']; p_, q_ = FP[e], FP[(e + 1) % len(FP)]; dx, dz = q_[0] - p_[0], q_[1] - p_[1]; LL = math.hypot(dx, dz)
                    if LL < 0.5: continue
                    t_ = ((m_[0] - p_[0]) * dx + (m_[1] - p_[1]) * dz) / LL ** 2; d_ = abs((m_[0] - p_[0]) * dz - (m_[1] - p_[1]) * dx) / LL
                    par = abs(((b_[0] - a_[0]) * dx + (b_[1] - a_[1]) * dz) / (L * LL))
                    if -0.05 <= t_ <= 1.05 and d_ < 0.3 and par > 0.98:
                        fz = {k: dict(z, u=None) if z else z for k, z in copy.deepcopy(f0.get('zones', {})).items()}
                        for z in fz.values():
                            if z:
                                z.pop('u', None)
                                # zone u ranges were measured from the old face start: shift by the new edge's offset along it (same direction only)
                        v.setdefault('_inherit', {})[f'{pre}{i}'] = fid0
                        same = ((b_[0] - a_[0]) * dx + (b_[1] - a_[1]) * dz) > 0
                        off = math.dist(p_, a_) if same else math.dist(q_, a_)
                        its = []
                        for it in copy.deepcopy(f0.get('items', [])):
                            if 'u' in it: it['u'] = round((it['u'] - off) if same else (LL - it['u'] - off), 2)
                            if 0 <= it.get('u', 0) <= L: its.append(it)
                        inh_items[f'{pre}{i}'] = its
                        break
            S['faces'][f'{pre}{i}'] = {'edge': i, 'L': round(L, 2), 'street': None, 'zones': merge(zs, fz) if fz else zs, 'items': inh_items.get(f'{pre}{i}', []), 'prior': False, 'ring': pre}

vols = []
for v in S['volumes']:
    to_ = roof if ('volumes' not in ov and v['name'] == 'main') else v.get('to', roof)       # override levels move the main volume's top
    ringof[v.get('faces', 'f')] = v.get('ring', FP)
    vv = {'name': v['name'], 'ring': v.get('ring', FP), 'from': v.get('from', 0), 'to': to_, 'wall': v.get('wall', S['wall']),
          'runs': runs_for(v.get('faces', 'f')), 'parapet': {'h': lv['parapet'], 't': 0.25, 'capSlot': v.get('capSlot', 'frame:#c9cacb'), 'wall': v.get('wall', S['wall'])} if v.get('parapet', True) else None,
          'roof': v.get('roof', {'color': '#8a8c8c'})}
    if not vv['parapet']: vv.pop('parapet')
    vols.append(vv)
out = {k: S[k] for k in ('id', 'name', 'key', 'base', 'footprint', 'areaRef', 'artSigns', 'evidence', 'inferred') if k in S}
out.update({'volumes': vols, 'signs': [], 'levels': {'1F': 0.0, '2F': fl1, 'roof': roof, 'parapet': round(roof + lv['parapet'], 2)},
            'heightRef': S.get('heightRef', round(roof + lv['parapet'], 2)), 'flags': S.get('flags', []), 'override': bool(ov)})
for sg in out['artSigns']:      # films on 1F glass sit on the glass line of a recessed shopfront; others on the wall face
    if sg['type'] == 'film' and (sg['y0'] + sg['h'] if sg.get('y0') is not None else sg['y'] + sg['h'] / 2) <= fl1 - 0.3: sg['out'] = -0.3
# floor-line check from the rectified sheet (pipeline v2): measured 1F : storey ratio, fitted to the reference height
AUTO = f'{R}/work/facade_auto.json'
if os.path.exists(AUTO):
    au = json.load(open(AUTO, encoding='utf8')); fl1m = None
    if 'volumes' not in ov and lv.get('typ') and len(floors) > 2:
        import numpy as np
        best = None
        for fid_, f in au['faces'].items():
            if f.get('coverage', 0) < 0.5 or not f.get('rowProfile'): continue
            if 'inferred' in str((ov.get('faces') or {}).get(fid_, {}).get('src', 'inferred')): continue      # only faces the override reads from photos (not neighbours seen through a face)
            pr = np.array(f['rowProfile']); okr = np.array(f['rowValid']).astype(bool); pxm = f['pxPerM']
            if okr.sum() < 5 * pxm: continue
            z = np.where(okr, pr - pr[okr].mean(), 0.0); ac = np.correlate(z, z, 'full')[len(z) - 1:]; ac = ac / max(ac[0], 1e-9)
            lo, hi = int(lv['typ'] * 0.75 * pxm), min(len(ac) - 2, int(lv['typ'] * 1.25 * pxm))
            if hi <= lo + 2: continue
            k = lo + int(np.argmax(ac[lo:hi])); conf = float(ac[k]); pm_ = k / pxm
            if k <= lo + 1 or k >= hi - 2 or not (ac[k] >= ac[k - 1] and ac[k] >= ac[k + 1]): continue      # no real peak inside the window
            ph, phs = None, -1e9
            for c in np.arange(fl1 * 0.7, fl1 * 1.3, 0.02):
                idx = [int((c + j * pm_) * pxm) for j in range(len(floors) - 1) if (c + j * pm_) * pxm < len(pr) - 1 and okr[int((c + j * pm_) * pxm)]]
                if len(idx) < 3: continue
                sc = float(np.mean(pr[idx]))
                if sc > phs: phs, ph = sc, float(c)
            if ph and (best is None or conf * f['coverage'] > best[0]): best = (conf * f['coverage'], pm_, ph, fid_, conf)
        if best and best[4] > 0.1:
            _, pm, fl1m, fid_, conf = best
            F = len(floors); H = out['heightRef']; par = lv['parapet']; r_m = fl1m / pm
            t = (H - par) / (r_m + F - 1); fl1s = round(r_m * t, 2)
            out['levelsFromSheet'] = {'fl1': fl1s, 'typ': round(t, 2), 'measured': {'fl1': round(fl1m, 2), 'pitch': round(pm, 2), 'face': fid_, 'conf': round(conf, 2)},
                                      'ratio': round(r_m, 3), 'ratioUsed': round(fl1 / lv['typ'], 3)}
            if abs(r_m / (fl1 / lv['typ']) - 1) > 0.05:
                out['flags'] = out['flags'] + [f"sheet 1F:storey ratio {r_m:.2f} differs from the levels used ({fl1 / lv['typ']:.2f}) by > 5 %: sheet suggests 1F {fl1s}, typical {t:.2f}"]
# 1F interior kind from the ledger's 1F use (largest area) on shopfronts the photos don't show; a photo-read face keeps its own kind
def ledger_kind():
    lp = f'{R}/ledger.json'
    if not os.path.exists(lp): return None
    fl = [f for f in json.load(open(lp, encoding='utf8')).get('floors', []) if f.get('flrGbCdNm') == '지상' and str(f.get('flrNoNm', '')).startswith('1층')]
    if not fl: return None
    u = max(fl, key=lambda f: float(f.get('area') or 0)); t = (u.get('mainPurpsCdNm') or '') + (u.get('etcPurps') or '')
    for keys, k in ((('음식',), 'food'), (('의원', '병원', '치과', '약국'), 'clinic'), (('금융', '은행', '사무', '업무', '오피스텔'), 'office'), (('소매', '판매', '상점'), 'retail')):
        if any(x in t for x in keys): return k
    return 'retail'
LK = ledger_kind()
if LK:
    for v in out['volumes']:
        for run in v['runs']:
            if ((ov.get('faces') or {}).get(run['face']) or {}).get('src'): continue
            for z in run['zones']:
                if z['type'] == 'shopfront' and z.get('y', [0])[0] < 0.5: z['kind'] = LK; z['kindSrc'] = 'ledger 1F use (face not photo-read)'

# coverage gate (orchestrator 2026-12-11): a face seen by a usable cut (≤ 40 m, ≤ 70°) must be READ — the override names its photo source.
#   Inferred is allowed only with 0 usable cuts. The capture ids go into the spec (evidence.coverage). Blocks with exit 4 unless --allow-unread.
COV = f'{R}/work/coverage.json'
if os.path.exists(COV):
    cov = json.load(open(COV, encoding='utf8')); unread = []; ecov = {}
    vo = {fid for v in (ov.get('volumes') or []) for fid in (v.get('faceZones') or {})}
    inh = {k: f0 for v in S['volumes'] for k, f0 in (v.get('_inherit') or {}).items()}      # explicit-ring faces that took a main face's reading
    for fid, c in cov.items():
        ecov[fid] = {'usable': c.get('usable', 0), 'cuts': c['usableCuts'] if 'usableCuts' in c else [], 'nearest': c.get('nearest')}
        fo = (ov.get('faces') or {}).get(inh.get(fid, fid)) or (ov.get('faces') or {}).get(fid) or {}
        # tower faces (t…) are read through the volume's zones when the volume names its source
        vread = fid[0] != 'f' and any(v.get('faces', 't') == fid.rstrip('0123456789') and 'src' in json.dumps(v.get('zones', {})) for v in (ov.get('volumes') or []))
        zread = any(isinstance(z, dict) and z.get('src') and 'inferred' not in z['src'] for z in (fo.get('zones') or {}).values()) or \
                any(isinstance(it, dict) and it.get('src') and 'inferred' not in it['src'] for it in (fo.get('items') or []))
        fread = (fo.get('src') and 'inferred' not in fo['src']) or zread or bool(fo.get('hidden'))     # 'hidden': photo evidence that the usable cuts show something else in front
        if c.get('usable', 0) > 0 and not fread and fid not in vo and not vread:
            unread.append(f"{fid} ({c['usable']} usable, nearest {c['nearest']['shot']} {c['nearest']['dist']} m {c['nearest']['ang']}°)")
    out['evidence'] = dict(out.get('evidence') or {}, coverage=ecov)
    if unread:
        out['flags'] = out['flags'] + ['보이는 면 미판독 (visible face not read): ' + '; '.join(unread)]
        print('UNREAD', BID, unread)
        if '--allow-unread' not in sys.argv:
            json.dump(out, open(f'{R}/spec.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1); sys.exit(4)
if (out.get('evidence') or {}).get('levelsDecision'): out['flags'] = out['flags'] + ['decision: ' + out['evidence']['levelsDecision']]
json.dump(out, open(f'{R}/spec.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print('SPEC', BID, 'faces', sum(len(v['runs']) for v in vols), 'zones', sum(len(r['zones']) for v in vols for r in v['runs']), 'signs', len(out['artSigns']), 'override', bool(ov))
