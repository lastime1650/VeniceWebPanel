# HD 도로 타일 위상 검사 (CLAUDE.md 검사 3) — 구역(또는 구)별 수치
#  python -I check.py <tile dir> <elements.pkl> [--circle cx,cz,r] [--out report.json]
#  · 설명 없는 선 끝: run 끝이 정지선·횡단보도(1.5 m), 다른 선(0.5 m), 연석·차도 바닥 가장자리(1.0 m), 차로 노드(3 m), 자료 끝(앞 15 m 에 차로 링크 없음),
#    구역 경계 어디에도 닿지 않음
#  · 0.2 m 넘는 틈: 같은 모양 run 끝끼리 0.2–3 m, 방향 이어짐 (점선이면 점선 위상 끊김으로도 셈)
#  · 노란 중앙선 끊김: 501 run 의 설명 없는 끝
#  · 차도 밖 표시: 선 1 m 표본·횡단보도 줄·화살표 중심이 바닥 밖 0.1 m 넘게
#  · 중복: 다른 run 끼리 같은 색 0.25 m 안 나란히 3 m 이상
#  · HD 편차: 그린 꼭짓점 ↔ HD 원래 선 (양자화 2 cm)
import sys, os, json, glob, math, pickle, argparse, collections
import numpy as np
from scipy.spatial import cKDTree
import shapely
from shapely.geometry import Polygon, LineString
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from decode import read_tile
from common import cumlen, resample


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('tdir'); ap.add_argument('src'); ap.add_argument('--circle'); ap.add_argument('--out'); ap.add_argument('--core')
    a = ap.parse_args()
    core = json.load(open(a.core, encoding='utf8')) if a.core else None   # 복제 핵심부 {cx, cz, R}: 클라이언트가 R + 2 안의 HD 를 안 그림 → 셈에서 뺌
    incore = (lambda x, z: math.hypot(x - core['cx'], z - core['cz']) < core['R'] + 2) if core else (lambda x, z: False)
    ix = json.load(open(f'{a.tdir}/index.json', encoding='utf8'))
    region = None
    if a.circle:
        cx, cz, r = map(float, a.circle.split(',')); region = shapely.Point(cx, cz).buffer(r, quad_segs=32)
    T = [read_tile(f, ix) for f in sorted(glob.glob(f'{a.tdir}/*.bin'))]
    # run 다시 잇기 (타일 조각 → run: 같은 스타일, 끝 = 다음 시작, s0 이어짐)
    pieces = [r for t in T for r in t['runs']]
    starts = collections.defaultdict(list)
    for k, r in enumerate(pieces):
        starts[(r['style'], round(r['x'][0], 1), round(r['z'][0], 1))].append(k)
    nxt = {}
    for k, r in enumerate(pieces):
        L = cumlen(np.c_[r['x'], r['z']])[-1]
        for m in starts.get((r['style'], round(r['x'][-1], 1), round(r['z'][-1], 1)), []):
            if m != k and abs(pieces[m]['s0'] - (r['s0'] + L)) < 0.05:
                nxt[k] = m
    has_prev = set(nxt.values())
    runs = []
    for k in range(len(pieces)):
        if k in has_prev:
            continue
        seq = [k]
        while seq[-1] in nxt and len(seq) < 10000:
            seq.append(nxt[seq[-1]])
        xs = np.concatenate([pieces[q]['x'] if i == 0 else pieces[q]['x'][1:] for i, q in enumerate(seq)])
        zs = np.concatenate([pieces[q]['z'] if i == 0 else pieces[q]['z'][1:] for i, q in enumerate(seq)])
        ys = np.concatenate([pieces[q]['y'] if i == 0 else pieces[q]['y'][1:] for i, q in enumerate(seq)])
        runs.append(dict(style=pieces[k]['style'], xy=np.c_[xs, zs], y=ys))
    styles = ix['styles']
    # 원천
    if os.path.isdir(a.src):          # 블록 폴더 (prep.py): 모든 블록의 HD 층 (블록 여유로 겹친 것은 id 로 한 번만)
        from batch import load, blocks
        seen = set(); E = []
        for name in blocks(a.src):
            for lay in ('B2', 'B3', 'C3', 'A1', 'A2'):
                for e in load(f'{a.src}/{name}', lay):
                    k = (e['set'], e['id'], lay)
                    if k not in seen:
                        seen.add(k); E.append(e)
    else:
        E = pickle.load(open(a.src, 'rb'))
    if region is not None:
        shapely.prepare(region)
        if not os.path.isdir(a.src):
            E = [e for e in E if shapely.intersects_xy(region, *np.vstack(e['parts']).mean(axis=0)[[0, 2]])]
    B2 = [e for e in E if e['lay'] == 'B2' and e['kind'] == 'line']
    stop = [e['parts'][0][:, [0, 2]] for e in B2 if e['attr'].get('Kind') == '530']
    xw = [Polygon(e['parts'][0][:, [0, 2]]).buffer(0) for e in E if e['lay'] == 'B3' and e['attr'].get('Kind') == '5321']
    kerb = [e['parts'][0][:, [0, 2]] for e in E if e['lay'] == 'C3' and e['attr'].get('Type') == '4']
    A1 = np.array([e['parts'][0][0, [0, 2]] for e in E if e['lay'] == 'A1']) if any(e['lay'] == 'A1' for e in E) else np.zeros((0, 2))
    A2pts = np.vstack([resample(e['parts'][0][:, [0, 2]], 2.0)[0] for e in E if e['lay'] == 'A2'])
    # 바닥
    pgs = []
    for t in T:
        for pg in t['polys']:
            if pg['cls'] in (0, 1, 3):   # 3 = 지하차도·터널 램프 노면
                pgs.append(shapely.make_valid(Polygon(pg['rings'][0], pg['rings'][1:])))
    from batch import fix
    surf = fix(shapely.union_all([fix(p) for p in pgs])) if pgs else shapely.Polygon()
    inner = region.buffer(-15) if region is not None else None
    if inner is not None:
        shapely.prepare(inner)
    shapely.prepare(surf)
    surf_edge = surf.boundary

    def samples(lst, step=0.5):
        return np.vstack([resample(x, step)[0] for x in lst if len(x) >= 2]) if lst else np.zeros((0, 2))
    S_stop = samples(stop); S_kerb = samples(kerb)
    xw_u = shapely.union_all(xw) if xw else shapely.Polygon()
    b3o = [shapely.make_valid(Polygon(e['parts'][0][:, [0, 2]])) for e in E if e['lay'] == 'B3' and e['kind'] == 'poly' and e['attr'].get('Kind') not in ('5321',) and len(e['parts'][0]) >= 4]
    B3_u = shapely.union_all(b3o) if b3o else None
    RB_e = None
    if os.path.isdir(a.src):
        from batch import poly_of
        rbp = [p_ for n_ in blocks(a.src) for p_ in (poly_of(e['parts']) for e in load(f'{a.src}/{n_}', 'RB')) if p_ is not None and not p_.is_empty]
        if region is not None:
            rbp = [q for q in rbp if q.intersects(region)]
        RB_e = shapely.union_all([q.boundary for q in rbp]) if rbp else None
        if RB_e is not None: shapely.prepare(RB_e)
    shapely.prepare(xw_u)
    kd = lambda P: cKDTree(P) if len(P) else None
    K_stop, K_kerb, K_A1, K_A2 = kd(S_stop), kd(S_kerb), kd(A1), kd(A2pts)
    # 모든 run 표본 (다른 선에 닿음 판정)
    RS, RI = [], []
    for i, r in enumerate(runs):
        s = resample(r['xy'], 0.5)[0]; RS.append(s); RI.append(np.full(len(s), i))
    RS = np.vstack(RS); RI = np.concatenate(RI); K_R = cKDTree(RS)
    near = lambda K, p, d: K is not None and len(K.query_ball_point(p, d)) > 0

    ends = []   # (run, which, p, tangent-out)
    for i, r in enumerate(runs):
        xy = r['xy']
        if cumlen(xy)[-1] < 0.3:
            continue
        for w, p, q in ((0, xy[0], xy[min(1, len(xy) - 1)]), (1, xy[-1], xy[max(0, len(xy) - 2)])):
            v = p - q; v = v / (np.linalg.norm(v) + 1e-9)
            ends.append((i, w, p, v))
    K_E = cKDTree(np.array([e[2] for e in ends]))
    reason = collections.Counter(); unexpl = []
    for i, w, p, v in ends:
        st = styles[runs[i]['style']]
        why = None
        if region is not None and (region.exterior.distance(shapely.Point(p)) < 3 or not region.contains(shapely.Point(p))):   # 시험판 원 밖·경계 = 타일을 자른 곳
            why = 'region edge'
        elif near(K_stop, p, 3.0) or xw_u.distance(shapely.Point(p)) < 6.0:   # 선은 횡단보도 2–6 m 앞에서 끝남 (정지선 자리; 감사 TOPO: 횡단보도 가장자리 끝 3 곳이 3 m 밖)
            why = 'stop/crosswalk'
        elif any(j != k_ and ends[j][0] != i and runs[ends[j][0]]['style'] != runs[i]['style'] and float(ends[j][3] @ v) < -0.8
                 for j in K_E.query_ball_point(p, 5.0) for k_ in [None]):
            why = 'style change'   # 점선 → 실선(진로변경제한선) 등 같은 줄에서 모양이 바뀜 (5 m = 점선 한 주기 안)
        else:
            nb = [RI[k] for k in K_R.query_ball_point(p, 0.5)]
            if any(j != i for j in nb):
                why = 'other line'
            elif near(K_kerb, p, 2.0) or surf_edge.distance(shapely.Point(p)) < 2.0:
                why = 'kerb/edge'
            elif near(K_A1, p, 6.0):
                why = 'lane node'
            elif B3_u is not None and B3_u.distance(shapely.Point(p)) < 2.0:
                why = 'other marking'    # 빗금 섬·어린이보호구역 등 다른 HD 노면표시 (감사 TOPO)
            elif RB_e is not None and RB_e.distance(shapely.Point(p)) < 2.0:
                why = 'road boundary'    # 1:5,000 도로경계 (진입로·주차장 입구, 감사 TOPO)
            elif K_A2 is not None:
                # 앞 15 m 에 차로 링크가 없으면 자료 끝
                ahead = [p + v * d for d in (5, 10, 15)]
                if not any(near(K_A2, q, 4.0) for q in ahead):
                    why = 'data end'
        if why is None:
            unexpl.append(dict(x=round(float(p[0]), 2), z=round(float(p[1]), 2), style=runs[i]['style'], c=st['c'], vx=round(float(v[0]), 3), vz=round(float(v[1]), 3)))
        reason[why or 'UNEXPLAINED'] += 1
    # 틈 (같은 스타일 끝끼리 0.2–3 m, 이어지는 방향)
    EP = np.array([e[2] for e in ends]); gaps = 0; dash_breaks = 0; gap_list = []
    for a_, b_ in cKDTree(EP).query_pairs(3.0):
        ia, ib = ends[a_], ends[b_]
        if ia[0] == ib[0] or runs[ia[0]]['style'] != runs[ib[0]]['style']:
            continue
        d = float(np.linalg.norm(ia[2] - ib[2]))
        if d <= 0.2 or float(ia[3] @ ib[3]) > -0.8:
            continue
        # 한 선의 틈 = 두 끝이 같은 줄 위 (옆 어긋남 < 0.3 m). 정지선에 닿은 끝(모퉁이에서 만나는 중앙선 토막 등)은 틈이 아님 — 끝 판정과 같게
        vv = ib[2] - ia[2]
        if abs(float(vv[0] * ia[3][1] - vv[1] * ia[3][0])) > 0.3 or near(K_stop, ia[2], 0.5) or near(K_stop, ib[2], 0.5):
            continue
        # 다른 run 의 같은 색 선이 틈을 덮으면 눈에 보이는 틈이 아님
        mid = (ia[2] + ib[2]) / 2; cr = styles[runs[ia[0]]['style']]['c']
        if any(RI[k] not in (ia[0], ib[0]) and styles[runs[RI[k]]['style']]['c'] == cr for k in K_R.query_ball_point(mid, 0.15)):
            continue
        # 갈래(Y) = 한 끝이 상대 run 의 같은 색 선 위에 붙음 (≤ 0.15 m) → 이어진 분기선, 틈 아님 (snap_ends 가 붙인 갈래: (−8063, 2154), 2026-12-12)
        if any(RI[k] == o for e_, o in ((ia, ib[0]), (ib, ia[0])) for k in K_R.query_ball_point(e_[2], 0.15)):
            continue
        gaps += 1; gap_list.append([round(float(ia[2][0]), 2), round(float(ia[2][1]), 2), round(d, 2), round(float(ib[2][0]), 2), round(float(ib[2][1]), 2), runs[ia[0]]['style']])
        st = styles[runs[ia[0]]['style']]
        if st['d1'] or st['d2']:
            dash_breaks += 1
    # 노란 중앙선 끊김
    yellow_breaks = sum(1 for u in unexpl if u['c'] == 'y')
    # 차도 밖
    from build import Ground
    G = Ground()
    off_lines = 0; tot_lines = 0; off_list = []
    for i, r in enumerate(runs):
        s, tt = resample(r['xy'], 1.0)
        dl = cumlen(r['xy'])
        ys = np.interp(tt, dl, r['y']) if 'y' in r else np.zeros(len(s))
        under = (ys - G.H(s[:, 0], s[:, 1])) < -2.5          # 지하차도·터널 안 (그리지 않음)
        if region is not None:
            under |= ~shapely.contains_xy(inner, s[:, 0], s[:, 1])   # 시험판 원 가장자리 15 m 는 셈에서 뺌 (바닥을 원에서 잘라서)
        s = s[~under]
        tot_lines += len(s)
        if not len(s):
            continue
        inside = shapely.contains_xy(surf, s[:, 0], s[:, 1])
        if (~inside).any():
            out = s[~inside]
            dd = shapely.distance(surf, shapely.points(out))
            off_lines += int((dd > 0.1).sum())
            for q in out[dd > 0.1]:
                off_list.append([round(float(q[0]), 1), round(float(q[1]), 1), r['style']])
    marks = [(m['x'], m['z']) for t in T for m in t['stripes'] + t['glyphs'] if inner is None or inner.contains(shapely.Point(m['x'], m['z']))]
    off_marks = 0; off_mark_list = []
    if marks:
        M = np.array(marks); ins = shapely.contains_xy(surf, M[:, 0], M[:, 1])
        off_marks = 0
        if (~ins).any():
            dd = shapely.distance(surf, shapely.points(M[~ins])); off_marks = int((dd > 0.1).sum())
            off_mark_list = [[round(float(q[0]), 1), round(float(q[1]), 1)] for q in M[~ins][dd > 0.1]]
    # 중복: 다른 run, 같은 색, 0.25 m 안 표본 6 개(3 m) 이상
    col = np.array([styles[r['style']]['c'] for r in runs])
    pr = K_R.query_pairs(0.25, output_type='ndarray')
    dup = collections.Counter()
    for x, y in pr:
        i, j = RI[x], RI[y]
        if i != j and col[i] == col[j]:
            dup[(min(i, j), max(i, j))] += 1
    # 겹선을 홑선 두 기록으로 넣은 곳(0.15–0.4 m 나란히)은 한 선 — 중복 아님 (감사 TOPO −8191,1748)
    def double_pair(i, j):
        if styles[runs[i]['style']]['dbl'] or styles[runs[j]['style']]['dbl']:
            return False
        si_ = RS[RI == i]; sj_ = RS[RI == j]
        dd, _ = cKDTree(sj_).query(si_)
        close = dd[dd < 0.5]
        return len(close) >= 6 and float(np.median(close)) >= 0.2
    for key in [k_ for k_, v in dup.items() if v >= 6]:
        if double_pair(*key):
            del dup[key]
    dups = sum(1 for v in dup.values() if v >= 6)
    dup_list = []
    for (i, j), v in dup.items():
        if v >= 6:
            m = RS[RI == i]; dup_list.append([round(float(m[len(m) // 2][0]), 2), round(float(m[len(m) // 2][1]), 2), int(v), runs[i]['style'], runs[j]['style']])
    # HD 편차 (그린 꼭짓점 → 원래 B2 꼭짓점·선)
    tree = shapely.STRtree([LineString(q[:, [0, 2]]) for e in B2 for q in e['parts'] if len(q) >= 2])
    allv = np.vstack([r['xy'] for r in runs])
    _, dv = tree.query_nearest(shapely.points(allv), return_distance=True, all_matches=False)
    if region is not None:   # 원 밖(타일이 원을 넘어 나간 곳)의 틈·중복은 셈에서 뺌
        inr = lambda x, z: region.contains(shapely.Point(x, z))
        gap_list = [g for g in gap_list if inr(g[0], g[1])]; dup_list = [g for g in dup_list if inr(g[0], g[1])]
        gaps = len(gap_list); dash_breaks = sum(1 for g in gap_list if styles[g[5]]['d1'] or styles[g[5]]['d2']); dups = len(dup_list)
    if core:   # 핵심부 안 (복제가 그림, HD 숨김) 은 셈에서 뺌
        n0 = len(unexpl)
        unexpl = [u for u in unexpl if not incore(u['x'], u['z'])]
        reason['UNEXPLAINED'] -= n0 - len(unexpl); reason['in core'] = n0 - len(unexpl)
        gap_list = [g for g in gap_list if not incore(g[0], g[1])]
        dup_list = [g for g in dup_list if not incore(g[0], g[1])]
        off_list = [g for g in off_list if not incore(g[0], g[1])]
        off_mark_list = [g for g in off_mark_list if not incore(g[0], g[1])]
        gaps = len(gap_list); dash_breaks = sum(1 for g in gap_list if styles[g[5]]['d1'] or styles[g[5]]['d2'])
        yellow_breaks = sum(1 for u in unexpl if u['c'] == 'y'); dups = len(dup_list); off_lines = len(off_list); off_marks = len(off_mark_list)
    cls = classify(B2, E, unexpl, gap_list, dup_list, off_list, off_mark_list, styles, surf)
    # 추가 품질 검사: 교량 접합부 절벽(e>=2.0 m), 하늘 이상치 상판(e>42 m), 보도 면적·RB 외 비율
    deck_cliffs = 0; sky_decks = 0; walk_pgs = []; ground_pgs = []
    for t in T:
        for pg in t['polys']:
            c_ = pg['cls']
            if c_ == 0:
                ground_pgs.append(shapely.make_valid(Polygon(pg['rings'][0], pg['rings'][1:])))
            elif c_ == 2:
                walk_pgs.append(shapely.make_valid(Polygon(pg['rings'][0], pg['rings'][1:])))
    ground_u = fix(shapely.union_all([fix(p) for p in ground_pgs])) if ground_pgs else shapely.Polygon()
    if not ground_u.is_empty:
        shapely.prepare(ground_u)
    for t in T:
        for pg in t['polys']:
            if pg['cls'] != 1 or not pg.get('rings'):
                continue
            r0 = pg['rings'][0]; y0 = pg.get('y', [None])[0]
            if y0 is None or len(r0) < 3:
                continue
            ex = y0 - G.H(r0[:, 0], r0[:, 1])
            if np.isfinite(ex).any() and float(np.nanmax(ex)) > 42.0:
                sky_decks += 1
            if not ground_u.is_empty:
                m_high = np.isfinite(ex) & (ex >= 2.0)
                if m_high.any():
                    pts_h = r0[m_high]
                    # 지면 찻길 경계와 0.5 m 안에서 급낙차(>=2.0 m)하는 교대 절벽 수
                    if shapely.intersects_xy(ground_u.buffer(0.5), pts_h[:, 0], pts_h[:, 1]).any():
                        deck_cliffs += int(shapely.intersects_xy(ground_u.buffer(0.5), pts_h[:, 0], pts_h[:, 1]).sum())
    walk_u = fix(shapely.union_all([fix(p) for p in walk_pgs])) if walk_pgs else shapely.Polygon()
    walk_km2 = round(walk_u.area / 1e6, 3) if not walk_u.is_empty else 0.0
    rep = dict(region=a.circle, runs=len(runs), run_km=round(sum(cumlen(r['xy'])[-1] for r in runs) / 1000, 1),
               ends=len(ends), end_reasons=dict(reason), unexplained_ends=len(unexpl),
               gaps_over_0_2m=gaps, dash_phase_breaks=dash_breaks, yellow_centre_breaks=yellow_breaks,
               line_samples=tot_lines, line_samples_off_carriageway=off_lines, marks=len(marks), marks_off_carriageway=off_marks,
               duplicates=dups, hd_dev_m=dict(p50=round(float(np.median(dv)), 3), p99=round(float(np.percentile(dv, 99)), 3), max=round(float(dv.max()), 3)),
               surface_km2=round(surf.area / 1e6, 3), walk_km2=walk_km2, deck_abutment_cliffs_ge_2m=deck_cliffs, sky_outlier_decks_gt_42m=sky_decks,
               cause=cls['counts'], unexplained_list=unexpl[:2000], gap_list=gap_list[:2000], dup_list=dup_list[:2000], off_list=off_list[:3000], off_mark_list=off_mark_list[:3000])
    s = json.dumps({k: v for k, v in rep.items() if not k.endswith('_list')}, ensure_ascii=False)
    print(s)
    if a.out:
        rep['cause_items'] = cls['items']
        json.dump(rep, open(a.out, 'w', encoding='utf8'), ensure_ascii=False, indent=1)


def classify(B2, E, unexpl, gap_list, dup_list, off_list, off_mark_list, styles, surf):
    """결함마다 원인: 'hd' = HD 기록 자체가 그런 것 (원본 B2 도 거기서 끝남·끊김·차로 링크 없는 곳의 선), 'gen' = 생성기 (원본은 이어지는데 그린 것이 다름).
    원본 = 겹침 지우기·잇기 전 B2 전부 (그리는 모양만, 같은 색)"""
    from common import COLORS
    raw = collections.defaultdict(list)
    for e in B2:
        t = e['attr'].get('Type', ''); k = e['attr'].get('Kind', '')
        if not t or len(t) != 3 or t[0] not in COLORS or k in ('599', '999', ''):
            continue
        for q in e['parts']:
            if len(q) >= 2:
                raw[COLORS[t[0]]].append(resample(q[:, [0, 2]], 0.25)[0])
    RK = {c: cKDTree(np.vstack(v)) for c, v in raw.items()}
    allraw = cKDTree(np.vstack([np.vstack(v) for v in raw.values()]))
    A2 = [e['parts'][0][:, [0, 2]] for e in E if e['lay'] == 'A2']
    KA2 = cKDTree(np.vstack([resample(q, 1.0)[0] for q in A2])) if A2 else None
    has = lambda c, p, d: c in RK and len(RK[c].query_ball_point(p, d)) > 0
    items = collections.defaultdict(list); cnt = collections.defaultdict(collections.Counter)
    def put(kind, why, rec):
        cnt[kind][why] += 1; items[kind].append(dict(rec, why=why))
    for u in unexpl:
        p = np.array([u['x'], u['z']]); v = np.array([u['vx'], u['vz']])
        cont = has(u['c'], p + v * 0.75, 0.3) and has(u['c'], p + v * 1.5, 0.3)
        put('yellow_breaks' if u['c'] == 'y' else 'unexplained_ends', 'gen: raw continues' if cont else 'hd: raw ends', u)
    for g in gap_list:
        pa, pb = np.array(g[:2]), np.array(g[3:5]); c = styles[g[5]]['c']
        cov = all(has(c, pa + (pb - pa) * f, 0.2) for f in (0.25, 0.5, 0.75))
        why = 'gen: raw covers gap' if cov else 'hd: raw gap'
        put('dash_breaks' if (styles[g[5]]['d1'] or styles[g[5]]['d2']) else 'gaps', why, dict(x=g[0], z=g[1], d=g[2], style=g[5]))
    for d_ in dup_list:
        sa, sb = styles[d_[3]], styles[d_[4]]
        why = 'gen: same style twice' if d_[3] == d_[4] else 'gen: dbl+single' if sa['dbl'] != sb['dbl'] else 'gen: two styles'
        put('duplicates', why, dict(x=d_[0], z=d_[1], n=d_[2], a=d_[3], b=d_[4]))
    for o in off_list:
        p = np.array(o[:2])
        lk = KA2 is not None and len(KA2.query_ball_point(p, 5.0)) > 0
        put('off_lines', 'gen: lane link near, surface short' if lk else 'hd: no lane link (line outside lanes)', dict(x=o[0], z=o[1], style=o[2]))
    for o in off_mark_list:
        p = np.array(o[:2])
        lk = KA2 is not None and len(KA2.query_ball_point(p, 5.0)) > 0
        put('off_marks', 'gen: lane link near, surface short' if lk else 'hd: no lane link', dict(x=o[0], z=o[1]))
    return dict(counts={k: dict(v) for k, v in cnt.items()}, items={k: v for k, v in items.items()})


if __name__ == '__main__':
    main()
