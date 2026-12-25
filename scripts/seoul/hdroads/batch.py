# 서울 HD 도로·보도 일괄 (블록 단계, 메모리 한정)
#  python -I batch.py lines  <blocks dir>                 블록마다 B2 세트 겹침 정리 → <b>/B2d.pkl
#  python -I batch.py chain  <blocks dir>                 전역: run 잇기 (점선 위상 이어짐) → runs.pkl, styles.json
#  python -I batch.py tiles  <blocks dir> <out dir> [--circle cx,cz,r] [--jobs N]   블록마다 타일 (노면선·바닥·좁은 길·보도·표시·시설 자료)
#  python -I batch.py index  <blocks dir> <out dir> [--circle …]                    index.json
#  python -I batch.py all    <blocks dir> <out dir> [--circle …] [--jobs N]
import sys, os, glob, pickle, math, json, time, argparse, collections
import numpy as np
from scipy.spatial import cKDTree
import shapely
from shapely.geometry import Polygon, LineString, box
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from common import style_of, style_key, cumlen, resample
import build as B
from build import TILE

SW_TOP = 0.26     # 보도 윗면 = H + 0.26 (지금 지도 보도판), 찻길 = H + 0.10 → 연석 0.16 m (표준 15–25 cm)


def load(bdir, lay):
    out = []
    p = f'{bdir}/{lay}.pkl'
    if not os.path.exists(p):
        return out
    with open(p, 'rb') as fh:
        while True:
            try:
                chunk = pickle.load(fh)
                # 중복 원천 세트(서울특별시도_31호선(1)) 제외
                out.extend(e for e in chunk if e.get('set') != '서울특별시도_31호선(1)')
            except EOFError:
                break
    return out


def blocks(root):
    return sorted(d for d in os.listdir(root) if os.path.isdir(f'{root}/{d}') and '_' in d and d.replace('_', '').replace('-', '').isdigit())


def block_box(name, meta):
    bi, bj = map(int, name.split('_')); S = meta['block']
    return bi * S, bj * S, (bi + 1) * S, (bj + 1) * S


def centroid_xz(e):
    P = np.vstack(e['parts']); return P[:, 0].mean(), P[:, -1].mean()


# ───────────────────────── 1) 블록마다 B2 정리
def stage_lines(root, name):
    meta = pickle.load(open(f'{root}/meta.pkl', 'rb'))
    x0, z0, x1, z1 = block_box(name, meta)
    d = f'{root}/{name}'
    E = B.split_parts([e for e in load(d, 'B2') if e['kind'] == 'line'])
    A2 = {e['id']: e for e in load(d, 'A2')}
    # 제한속도 표지 (B1 SubType 224, Remark = 값) 가 붙은 링크
    sign_sp = {}
    for e in load(d, 'FAC'):
        a = e['attr']
        if e['lay'] == 'B1' and a.get('SubType') == '224' and a.get('LinkID'):
            try:
                sign_sp[a['LinkID']] = float(''.join(ch for ch in a.get('Remark', '') if ch.isdigit() or ch == '.') or 0) or None
            except ValueError:
                pass
    SPP, SPV = [], []
    for e in A2.values():
        try:
            v = float(e['attr'].get('MaxSpeed') or 0)
        except ValueError:
            v = 0
        q = resample(e['parts'][0][:, [0, 2]], 2.0)[0]
        if len(q) >= 2:
            tv = np.gradient(q, axis=0)
            tv /= np.linalg.norm(tv, axis=1)[:, None] + 1e-9
        else:
            tv = np.zeros((len(q), 2))
        SPP.append(q)
        rr = e['attr'].get('RoadRank')
        for k_ in range(len(q)):
            SPV.append((v, rr, float(tv[k_, 0]), float(tv[k_, 1])))
    K_sp = cKDTree(np.vstack(SPP)) if SPP else None
    cls = lambda e: (e['attr'].get('Type', ' ')[:1], e['attr'].get('Kind') == '530')
    E, s0 = B.merge_double_pairs(E)
    L, s1 = B.dedupe_lines(E, cls)
    def solid_len(e):
        t = e['attr'].get('Type', '   ')
        return (t[2:3] == '1', t[1:2] == '2', float(cumlen(e['parts'][0][:, [0, 2]])[-1]), e['date'], e['id'])
    L, s2 = B.dedupe_lines(L, cls, tol=0.25, rank_fn=solid_len, any_owner=True, dbl_tol=0.32, kind_fn=lambda e: e['attr'].get('Kind', ''))
    out = []; nsp = collections.Counter(); spd_inf = []; unres = []
    for e in L:
        cx, cz = centroid_xz(e)
        if not (x0 <= cx < x1 and z0 <= cz < z1):
            continue
        sp = None; how = 'none'; rank = None
        for k in ('L_LinkID', 'R_LinkID'):
            lid = e['attr'].get(k, ''); l = A2.get(lid)
            if l:
                rank = rank or l['attr'].get('RoadRank')
                try:
                    sp = float(l['attr'].get('MaxSpeed') or 0) or None
                except ValueError:
                    sp = None
                if sp:
                    how = 'link'; break
            if lid in sign_sp and sign_sp[lid]:
                sp = sign_sp[lid]; how = 'sign'; break
        if not sp and K_sp is not None:      # 레코드의 좌·우 링크 ID 가 없거나 다른 세트: 3 m 안 가장 가까운 차로 링크의 제한속도·등급
            P_ = e['parts'][0][:, [0, 2]]
            dd, kk = K_sp.query(P_[len(P_) // 2])
            if dd < 3.0:
                v_, r_, _, _ = SPV[kk]
                if v_ > 0:
                    sp = v_; how = 'near link'
                rank = rank or r_
        if not sp and rank:
            # 도로 등급: 1 고속국도·2 도시고속도로 → 60 초과(표준표), 나머지 서울 시가지 도로 → 60 이하 (안전속도 5030)
            sp = 80.0 if rank in ('1', '2') else 50.0; how = 'rank'
        a = e['attr']
        P_ = e['parts'][0]; mid = P_[len(P_) // 2]
        basis = []
        if a.get('Type', '')[2:3] in ('2', '3', '4'):
            nsp['dashed_speed_' + how] += 1
            basis.append('speed:' + ('inferred-rank' if how == 'rank' else how))
            if how in ('rank', 'none'):
                spd_inf.append([e['id'], round(float(mid[0]), 1), round(float(mid[2]), 1), rank or '', a.get('Type', ''), a.get('Kind', '')])
        # 겹선 실선+점선 (Type x24): 버스전용(LinkType 4) → 버스 LaneNo → 분기/본선(LinkType) → 진행 방향 기준 실선/점선 판정
        side = None
        if a.get('Type', '')[2:3] == '4':
            ll = A2.get(a.get('L_LinkID', ''))
            rl = A2.get(a.get('R_LinkID', ''))
            lt = {'L_LinkID': (ll or {}).get('attr', {}).get('LinkType'), 'R_LinkID': (rl or {}).get('attr', {}).get('LinkType')}
            kind_b2 = a.get('Kind', '')
            if lt['L_LinkID'] == '4' and lt['R_LinkID'] != '4':
                side = 'L'; basis.append('solid:L bus-lane (LinkType 4)')
            elif lt['R_LinkID'] == '4' and lt['L_LinkID'] != '4':
                side = 'R'; basis.append('solid:R bus-lane (LinkType 4)')
            elif kind_b2 == '504':
                try:
                    ln_l = int((ll or {}).get('attr', {}).get('LaneNo') or 0)
                    ln_r = int((rl or {}).get('attr', {}).get('LaneNo') or 0)
                except ValueError:
                    ln_l = ln_r = 0
                if ln_l == 1 and ln_r > 1:
                    side = 'L'; basis.append('solid:L bus-lane (LaneNo 1)')
                elif ln_r > ln_l and ln_r >= 3:
                    side = 'R'; basis.append('solid:R curb-bus (LaneNo)')
                else:
                    side = 'L'; basis.append('solid:L bus-default')
            elif lt['L_LinkID'] == '6' and lt['R_LinkID'] in ('1', '2', '3', '14'):
                side = 'L'; basis.append('solid:L main-vs-ramp')
            elif lt['R_LinkID'] == '6' and lt['L_LinkID'] in ('1', '2', '3', '14'):
                side = 'R'; basis.append('solid:R main-vs-ramp')
            else:
                # 진행 방향 기준 정렬 (가장 가까운 A2 차로 진행 방향과 선 방향 내적)
                dot_align = 1.0
                if K_sp is not None and len(P_) >= 2:
                    m_i = len(P_) // 2
                    p_a = P_[max(0, m_i - 1), [0, 2]]; p_b = P_[min(len(P_) - 1, m_i + 1), [0, 2]]
                    lv = p_b - p_a; ll_ = float(np.linalg.norm(lv))
                    if ll_ > 1e-6:
                        dd, kk = K_sp.query(P_[m_i, [0, 2]])
                        if dd < 6.0:
                            _, _, tx, tz = SPV[kk]
                            dot_align = float((lv[0] * tx + lv[1] * tz) / ll_)
                side = 'L' if dot_align >= 0 else 'R'
                basis.append(f'solid:{side} flow-aligned')
            nsp['double_side_' + (side or 'unresolved')] += 1
        out.append(dict(pts=P_.astype(np.float64), attr=dict(Type=a.get('Type', ''), Kind=a.get('Kind', '')), speed=sp, side=side, basis=';'.join(basis), id=e['id'], date=e['date'], grp=e['grp']))
    pickle.dump(out, open(f'{d}/B2d.pkl', 'wb'), protocol=5)
    return dict(block=name, n=len(out), double_pairs_merged=s0, dedupe=s1, samecolour=s2, speed=dict(nsp), speed_inferred=spd_inf, unresolved_side=unres)


# ───────────────────────── 2) 전역 run 잇기
def stage_chain(root):
    L = []
    meta = pickle.load(open(f'{root}/meta.pkl', 'rb'))
    for name in blocks(root):
        p = f'{root}/{name}/B2d.pkl'
        if os.path.exists(p):
            bx0, bz0, bx1, bz1 = block_box(name, meta)
            for e in pickle.load(open(p, 'rb')):
                # 블록 여유(200 m)에 든 기록은 이웃 블록에도 있음 → 가운데가 이 블록 상자 안인 것만 (2026-12-12: 블록 경계 띠에서 같은 선 두 번 = 중복 19)
                c = e['pts'][:, [0, 2]].mean(axis=0)
                if not (bx0 <= c[0] < bx1 and bz0 <= c[1] < bz1):
                    continue
                e['parts'] = [e.pop('pts')]
                L.append(e)
    runs = B.chain_runs(L, lambda e: e['speed'])
    skeys, sidx = [], {}
    out = []
    for r in runs:
        k = style_key(r['st'])
        if k not in sidx:
            sidx[k] = len(skeys); skeys.append(r['st'])
        P = r['pts']
        out.append((P.astype(np.float64), sidx[k], r['kind'], (P[:, 0].min(), P[:, 2].min(), P[:, 0].max(), P[:, 2].max()), r['idr']))
    pickle.dump(dict(runs=out, styles=[dict(c=s['c'], dbl=s['dbl'], w=s['w'], d1=s['d1'], d2=s['d2'], gap=s.get('gap', 0.15)) for s in skeys]), open(f'{root}/runs.pkl', 'wb'), protocol=5)
    km = sum(float(cumlen(r[0][:, [0, 2]])[-1]) for r in out) / 1000
    return dict(runs=len(out), km=round(km, 1), styles=len(skeys))


def base_hash(root):
    """기본 층 판 (fix 의 base): 치수표 + 생성기 코드 + 원천 요소 수 — 다시 생성해도 이것이 같으면 id 가 같음"""
    import hashlib
    h = hashlib.sha1()
    for f in ('dims.json', 'common.py', 'build.py', 'batch.py', 'prep.py'):
        h.update(open(os.path.join(HERE, f), 'rb').read())
    h.update(json.dumps(pickle.load(open(f'{root}/meta.pkl', 'rb')).get('counts', {}), sort_keys=True).encode())
    return time.strftime('%Y%m%d') + '-' + h.hexdigest()[:8]


# ───────────────────────── 3) 블록마다 타일
def fix(g):
    """겹침 연산 전: 5 mm 격자에 맞추고 고침 (1:5,000 면의 자잘한 위상 오류로 GEOS 가 멈추지 않게)"""
    if g is None or g.is_empty:
        return g
    try:
        g = shapely.make_valid(shapely.set_precision(shapely.make_valid(g), 0.005))
    except shapely.errors.GEOSException:
        try:
            g = shapely.make_valid(g).buffer(0)
        except shapely.errors.GEOSException:
            return shapely.Polygon()
    polys = [q for q in shapely.get_parts(g) if q.geom_type in ('Polygon', 'MultiPolygon')]
    if not polys:
        for q in shapely.get_parts(g):
            if q.geom_type == 'GeometryCollection':
                polys += [r for r in shapely.get_parts(q) if r.geom_type == 'Polygon']
    return shapely.union_all(polys) if polys else shapely.Polygon()


def poly_of(parts):
    """1:5,000 면 (껍질 + 구멍) → shapely (고장 난 면은 고침)"""
    shell = parts[0]
    holes = [p for p in parts[1:] if len(p) >= 4]
    if len(shell) < 4:
        return None
    return fix(Polygon(shell, holes))


def reconstruct_sw_polys(sw_recs, rb_polys):
    """1:5,000 인도 선(N3L_A0033320, 열린 변 + 2점 마감선)을 노드 결합 후 polygonize 로 실제 인도 다각형 재구성.
    기존 Polygon(shell) 직선 현(건물 관통 가짜 보도 16.87 km²)을 완전히 제거하고, STRtree(RB)로 대지 안쪽 빈칸(블록 중정) 제외."""
    lines = []
    for e in sw_recs:
        for p in e['parts']:
            if len(p) >= 2:
                lines.append(shapely.set_precision(LineString(p), 0.01))
    if not lines:
        return []
    try:
        noded = shapely.union_all(lines)
        cand = list(shapely.get_parts(shapely.polygonize([noded])))
    except Exception:
        return []
    rb_tree = shapely.STRtree(rb_polys) if rb_polys else None
    out = []
    for p in cand:
        if p.geom_type != 'Polygon' or p.is_empty or p.area < 2.0 or p.area > 50000:
            continue
        w_est = 2.0 * p.area / (p.length + 1e-6)
        if rb_tree is not None:
            hits = rb_tree.query(p, predicate='intersects')
            if len(hits):
                local_rb = shapely.union_all([rb_polys[h] for h in hits])
                in_rb = p.intersection(local_rb).area / p.area
                if in_rb >= 0.45 or (w_est <= 8.0 and p.area < 4000):
                    fp = fix(p)
                    if fp is not None and not fp.is_empty:
                        out.append(fp)
            elif w_est <= 8.0 and p.area < 4000:
                if len(rb_tree.query(p.buffer(1.5), predicate='intersects')):
                    fp = fix(p)
                    if fp is not None and not fp.is_empty:
                        out.append(fp)
        else:
            if w_est <= 10.0 and p.area < 4000:
                fp = fix(p)
                if fp is not None and not fp.is_empty:
                    out.append(fp)
    return out


def crosswalk_stripes(xy, dh=None):
    """횡단보도 면 → 줄 (0.45 m, 주기 1.15 m: j1 항공 맞춤) — 줄은 면의 옆변(차 진행) 방향"""
    pg = shapely.make_valid(Polygon(xy))
    if pg.is_empty or pg.area < 1:
        return []
    c, ax, L, W = B.mark_frame(xy, None)
    ed = np.diff(np.vstack([xy, xy[:1]]), axis=0); el = np.linalg.norm(ed, axis=1)
    side = np.zeros(2)
    for v, l in zip(ed, el):
        if l < 0.3:
            continue
        u = v / l
        if abs(float(u @ ax)) < math.cos(math.radians(30)):
            if side @ u < 0:
                u = -u
            side += u * l
    along = side / np.linalg.norm(side) if np.linalg.norm(side) > 0.5 else np.array([-ax[1], ax[0]])
    across = np.array([-along[1], along[0]])
    proj = (xy - c) @ across
    u0, u1 = proj.min(), proj.max()
    P_, SWD = 1.15, 0.45
    n = max(1, int(math.floor((u1 - u0 - SWD) / P_)) + 1)
    start = (u0 + u1) / 2 - (n - 1) / 2 * P_
    out = []
    for q in range(n):
        p0 = c + across * (start + q * P_)
        seg = pg.intersection(LineString([p0 - along * 60, p0 + along * 60]))
        if seg.is_empty or seg.length < 0.5:
            continue
        cc = np.asarray(seg.centroid.coords[0])
        out.append(dict(x=cc[0], z=cc[1], a=math.atan2(along[1], along[0]), L=seg.length, W=SWD, c=0))
    return out


def stage_tiles(root, name, out, circle=None):
    t0 = time.time()
    meta = pickle.load(open(f'{root}/meta.pkl', 'rb'))
    bx0, bz0, bx1, bz1 = block_box(name, meta)
    d = f'{root}/{name}'
    region = None
    if circle:
        cx, cz, r = map(float, circle.split(',')); region = shapely.Point(cx, cz).buffer(r, quad_segs=32)
    G = B.Ground()
    G.cache_max = 48
    st = collections.Counter()
    R = pickle.load(open(f'{root}/runs.pkl', 'rb'))
    styles = R['styles']
    M = 80
    runs = [r for r in R['runs'] if not (r[3][2] < bx0 - M or r[3][0] > bx1 + M or r[3][3] < bz0 - M or r[3][1] > bz1 + M)]
    runs, st['snap_ends'] = B.snap_ends(runs, styles)   # v21: 실선 끝을 같은 색 선에 잇기 (TOPO 2)
    base = base_hash(root)
    del R
    A2, _ = B.dedupe_lines(B.split_parts([e for e in load(d, 'A2') if e['kind'] == 'line']), lambda e: 'a', tol=0.5)
    C3, _ = B.dedupe_lines(B.split_parts([e for e in load(d, 'C3') if e['kind'] == 'line']), lambda e: e['attr'].get('Type'))
    B3, _ = B.dedupe_points([e for e in load(d, 'B3') if e['kind'] == 'poly'], lambda e: e['attr'].get('Kind'), 1.0)
    links_all = {e['id']: e for e in load(d, 'A2')}
    RB = [p for p in (poly_of(e['parts']) for e in load(d, 'RB')) if p is not None and not p.is_empty]
    SWp = reconstruct_sw_polys(load(d, 'SW'), RB)
    st['sw_reconstructed'] = len(SWp)
    WN = [e['parts'][0] for e in load(d, 'WN') if e.get('parts') and len(e['parts'][0]) >= 2]
    XW = [e['parts'][0] for e in load(d, 'XW')]
    FACs = load(d, 'FAC')
    A3r = [fix(Polygon(e['parts'][0][:, [0, 2]])) for e in load(d, 'A3') if e['kind'] == 'poly' and e['attr'].get('Kind') == '1' and e['attr'].get('RoadType') in ('2', '4') and len(e['parts'][0]) >= 4]
    ramp_u = shapely.union_all(A3r) if A3r else None
    A3b = [fix(Polygon(e['parts'][0][:, [0, 2]])) for e in load(d, 'A3') if e['kind'] == 'poly' and e['attr'].get('Kind') == '1' and e['attr'].get('RoadType') in ('3', '5') and len(e['parts'][0]) >= 4]
    # 다리 판정은 A3 교량·고가 + 둘레 80 m (접속부): A3 경계 바로 밖은 땅을 따르고 안은 HD 높이라 그 자리에 벽처럼 턱이 생겼음 (주행 R08 2026-12-12).
    #  접속부에서도 e > 1 이면 HD 높이 → 클라이언트 hdLift 가 e 1..3 에서 부드럽게 이음. 복제 핵심부(땅을 평평하게 이은 띠)와는 370 m 넘게 떨어짐
    # v21: 다리 판정 = A3 교량·고가 면 그대로 (둘레 80 m 접속부 없음). 상판은 A3 시작선에서 곧게 시작하고 (build.lane_strips 다리 차로),
    #  접속 높이는 클라이언트가 이음에서 거리로 맞춤 (hdRoads 이음 테이퍼). 80 m 접속부는 차로마다 e > 1 칸에서 상판이 시작해 톱니 턱이 됐음 (R08 f033)
    bridge_u = shapely.union_all(A3b) if A3b else None
    # v22: 성토 접속부 = A3 밖이라도 e > 1 로 이어지는 곳까지, 끝은 곧은 선 하나 (build.bridge_approach). A3 면에서 바로 자르면 접속 높이가 땅으로 떨어져 턱 (v21 주행)
    bridge_u, cuts_ = B.bridge_approach(bridge_u, A2, G); st['approach_cuts'] = len(cuts_)
    if cuts_: print('approach cuts', name, cuts_, flush=True)
    if ramp_u is not None: shapely.prepare(ramp_u)
    if bridge_u is not None: shapely.prepare(bridge_u)

    def keep_y(x, z, yd):
        """꼭짓점 높이를 남길지: 다리·고가(A3 3·5 안 e > DECK_E, 또는 e > 4, 단 하늘 이상치 제외) · 지하차도·터널(A3 2·4 안, 또는 e < −4). 나머지는 NaN = 런타임 땅을 따름"""
        x = np.atleast_1d(x); z = np.atleast_1d(z); yd = np.atleast_1d(yd)
        e = yd - G.H(x, z)
        ib = shapely.contains_xy(bridge_u, x, z) if bridge_u is not None else np.zeros(len(x), bool)
        it = shapely.contains_xy(ramp_u, x, z) if ramp_u is not None else np.zeros(len(x), bool)
        sky_bad = np.where(ib, e > 42.0, e > 14.0)
        k = (((ib & (e > B.DECK_E)) | (e > 4.0)) & ~sky_bad) | (it & (e < -1.5)) | (e < -4.0)
        return np.where(k, yd, np.nan)
    tiles = collections.defaultdict(lambda: dict(pieces=[], glyphs=[], stripes=[], fac=[]))
    in_block = lambda x, z: bx0 <= x < bx1 and bz0 <= z < bz1

    # 노면선 조각 (블록 안 타일만), 높이
    for P, si, kind, bb, idr in runs:
        for (i, j, pts, s0) in B.clip_run_to_tiles(P):
            if not in_block((i + 0.5) * TILE, (j + 0.5) * TILE):
                continue
            yd = keep_y(pts[:, 0], pts[:, 2], pts[:, 1] - G.datum)
            s = np.isfinite(yd)
            fl = (1 if s.any() else 0) | (2 if styles[si]['d1'] != styles[si]['d2'] else 0)
            s1_ = s0 + float(cumlen(pts[:, [0, 2]])[-1])
            ids = [[rid, round(max(a_, s0), 2), round(min(b_, s1_), 2)] + ([bs] if bs else []) for rid, a_, b_, bs in idr if b_ > s0 and a_ < s1_]
            tiles[(i, j)]['pieces'].append(dict(style=si, flags=fl, x=pts[:, 0], z=pts[:, 2], yd=yd, s=s, s0=s0, ids=ids))
            st['pieces'] += 1

    # B3: 화살표·HD 횡단보도
    gkinds = sorted(B.ARROW_KINDS)
    hd_xw = []
    xwc = np.array([e['parts'][0][:, [0, 2]].mean(axis=0) for e in B3 if e['attr'].get('Kind', '') in B.CROSS_KINDS and len(e['parts'][0]) >= 4])
    Kxw = cKDTree(xwc) if len(xwc) else None
    for e in B3:
        k = e['attr'].get('Kind', ''); P = e['parts'][0]; xy = P[:, [0, 2]]
        cx, cz = xy.mean(axis=0)
        if k in B.CROSS_KINDS:
            hd_xw.append(shapely.make_valid(Polygon(xy)) if len(xy) >= 4 else None)
        if not in_block(cx, cz) or len(xy) < 4:
            continue
        if region is not None and not region.contains(shapely.Point(cx, cz)):
            continue
        yd = float(keep_y(cx, cz, P[:, 1].mean() - G.datum)[0])
        ti, tj = math.floor(cx / TILE), math.floor(cz / TILE)
        if k in B.ARROW_KINDS:
            dh = B.link_dir_at(links_all, e['attr'].get('LinkID', ''), np.array([cx, cz]))
            c, ax, L, W = B.mark_frame(xy, dh)
            if k == '544' and Kxw is not None:   # 꼭짓점 = 턱 쪽: 가장 가까운 횡단보도(고원식) 쪽으로 (링크 방향은 그 차로 진행이라 반대일 수 있음, 글리프 렌더 2026-12-12)
                _, qi = Kxw.query([cx, cz]); tw = xwc[qi] - np.array([cx, cz])
                if dh is None or float(tw @ dh) < 0:
                    dh = (tw / (np.linalg.norm(tw) + 1e-9)) if dh is None else -dh
            if k == '544' and dh is not None:   # 경사면 삼각형: 축 = 진행 방향 (L = 진행 방향 길이, W = 가로 폭), 꼭짓점이 턱(앞) 쪽
                u = xy @ dh; v = xy @ np.array([-dh[1], dh[0]])
                L, W = float(u.max() - u.min()), float(v.max() - v.min()); ax = dh
                c = dh * (u.max() + u.min()) / 2 + np.array([-dh[1], dh[0]]) * (v.max() + v.min()) / 2
            tiles[(ti, tj)]['glyphs'].append(dict(k=gkinds.index(k), x=c[0], z=c[1], a=math.atan2(ax[1], ax[0]), L=L, W=W, yd=yd, s=False, id=e['id']))
            st['arrows'] += 1
        elif k in B.CROSS_KINDS:
            for q_, s_ in enumerate(crosswalk_stripes(xy)):
                s_['yd'] = yd; s_['s'] = False; s_['id'] = f"{e['id']}/s{q_}"
                tiles[(ti, tj)]['stripes'].append(s_)
            st['crosswalks_hd'] += 1
        elif k == '524':
            for q_, s_ in enumerate(B.box_junction_stripes(xy)):
                s_['yd'] = yd; s_['s'] = False; s_['id'] = f"{e['id']}/b{q_}"
                tiles[(ti, tj)]['stripes'].append(s_)
            st['box_junctions'] += 1
        else:
            st['b3_skip_' + k] += 1
    hd_xw = [p for p in hd_xw if p is not None and not p.is_empty]
    hdx_u = shapely.union_all(hd_xw).buffer(2.0) if hd_xw else shapely.Polygon()
    shapely.prepare(hdx_u)

    # 좁은 길 횡단보도 (서울 교통안전시설물): HD 횡단보도 2 m 안이면 HD 가 이김
    for xy in XW:
        if len(xy) < 4:
            continue
        cx, cz = xy.mean(axis=0)
        if not in_block(cx, cz) or (region is not None and not region.contains(shapely.Point(cx, cz))):
            continue
        if hdx_u.intersects(shapely.Point(cx, cz)):
            st['crosswalks_city_dup'] += 1
            continue
        ti, tj = math.floor(cx / TILE), math.floor(cz / TILE)
        xid = f'XW:{cx:.1f}_{cz:.1f}'     # 서울 시설물 횡단보도: 면 중심 (다시 생성해도 같음)
        for q_, s_ in enumerate(crosswalk_stripes(xy)):
            s_['yd'] = float('nan'); s_['s'] = False; s_['id'] = f'{xid}/s{q_}'
            tiles[(ti, tj)]['stripes'].append(s_)
        st['crosswalks_city'] += 1

    # 시설 자료 (그리지 않음: 길가 시설 세션이 씀)
    for e in FACs:
        P = e['parts'][0]; x, z = float(P[:, 0].mean()), float(P[:, -1].mean())
        if not in_block(x, z) or (region is not None and not region.contains(shapely.Point(x, z))):
            continue
        a = e['attr']
        hdg = None
        dh = B.link_dir_at(links_all, a.get('LinkID', ''), np.array([x, z]))
        if dh is not None:
            hdg = round((math.degrees(math.atan2(dh[0], -dh[1])) + 360) % 360, 1)
        item = dict(t=e['lay'], type=a.get('Type', ''), x=round(x, 2), z=round(z, 2), y=round(float(np.nanmean(P[:, 1])) - G.datum, 2) if P.shape[1] == 3 else None,
                    hdg=hdg, id=e['id'], date=e['date'], schema=e.get('schema', 'old'))
        for k_, v_ in (('SubType', 'sub'), ('PostID', 'post'), ('Ref_Lane', 'lane'), ('Remark', 'rem'), ('LinkID', 'link')):
            if a.get(k_):
                item[v_] = a[k_]
        if e['lay'] == 'C4':
            item['poly'] = [[round(float(p[0]), 2), round(float(p[-1]), 2)] for p in P]
        tiles[(math.floor(x / TILE), math.floor(z / TILE))]['fac'].append(item)
        st['fac_' + e['lay']] += 1

    # 바닥 (타일마다): HD 찻길 / 다리·고가 노면 / 좁은 길 찻길 / 보도
    def bb_(xy): return (xy[:, 0].min(), xy[:, 1].min(), xy[:, 0].max(), xy[:, 1].max())
    A2b = [(bb_(e['parts'][0][:, [0, 2]]), e) for e in A2]
    lines_xy = [(bb_(P[:, [0, 2]]), resample(P[:, [0, 2]], 0.5)[0]) for P, si, kind, bb, _ in runs if kind not in ('530', '525')]
    # 그린 노면선은 모두 자기 층 바닥 안에 있어야 함 (메인 심사 2026-12-12: 차도 밖 선 378 = HD 선이 차로 띠·다리 띠 밖) — 선 둘레를 그 층 바닥에 더함
    #  층 = 차로 띠와 같은 판정: 다리(A3 3·5 안 e > 1 또는 e > 4) · 램프·지하(A3 2·4 안 e < 0, 또는 e < −4: 안 더함) · 나머지 땅
    edges = []; deck_lines = []
    for P, si, kind, bb, _ in runs:
        xy = P[:, [0, 2]]
        if len(xy) < 2:
            continue
        yd_ = P[:, 1] - G.datum
        e_ = yd_ - G.H(xy[:, 0], xy[:, 1])
        ib = shapely.contains_xy(bridge_u, xy[:, 0], xy[:, 1]) if bridge_u is not None else np.zeros(len(xy), bool)
        it = shapely.contains_xy(ramp_u, xy[:, 0], xy[:, 1]) if ramp_u is not None else np.zeros(len(xy), bool)
        sky_bad = np.where(ib, e_ > 42.0, e_ > 14.0)
        lev = np.where(((ib & (e_ > B.DECK_E)) | (e_ > 4.0)) & ~sky_bad, 1, np.where((it & (e_ < -1.8)) | (e_ < -4.5), -1, 0))
        r_ = 0.45 if kind in ('505', '515', '530') else 0.3
        k = 0
        while k < len(xy):
            m = k
            while m + 1 < len(xy) and lev[m + 1] == lev[k]:
                m += 1
            q = xy[max(0, k - 1) if lev[k] == 0 else k:m + 1]
            if len(q) >= 2 and lev[k] >= 0:
                if lev[k] == 0:
                    edges.append((bb_(q), (q, r_)))
                else:
                    z_med = float(np.median(yd_[k:m + 1]))
                    deck_lines.append((bb_(q), (q, r_, z_med)))
            k = m + 1
    # 지면 연석(C3 Type 4)만 포함: 지하터널 연석(e < -2.5 m, 예: 잠실 지하차도 -9 m)이나 고가 연석(e > 2.5 m)이 지면 교차로에 가짜 섬을 뚫지 않게 차단
    kerbs = []
    for e in C3:
        if e['attr'].get('Type') != '4':
            continue
        P_c = e['parts'][0]; xy_c = P_c[:, [0, 2]]
        if len(xy_c) < 2:
            continue
        ex_c = float(np.nanmean(P_c[:, 1] - G.datum - G.H(xy_c[:, 0], xy_c[:, 1])))
        if -2.5 <= ex_c <= 2.5:
            kerbs.append((bb_(xy_c), xy_c))
    xwb = [(p.bounds, p) for p in hd_xw]
    rbb = [(p.bounds, p) for p in RB]; swb = [(p.bounds, p) for p in SWp]
    wnb = [(bb_(xy), xy) for xy in WN]
    tile_keys = set()
    for i in range(math.floor(bx0 / TILE), math.floor((bx1 - 1) / TILE) + 1):
        for j in range(math.floor(bz0 / TILE), math.floor((bz1 - 1) / TILE) + 1):
            tile_keys.add((i, j))
    for (i, j) in sorted(tile_keys):
        x0, z0, x1, z1 = i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE
        clip = box(x0, z0, x1, z1)
        if region is not None:
            clip = clip.intersection(region)
        if clip.is_empty:
            continue
        sel = lambda L, m=60: [v for (b_, v) in L if not (b_[2] < x0 - m or b_[0] > x1 + m or b_[3] < z0 - m or b_[1] > z1 + m)]
        work = box(x0 - 40, z0 - 40, x1 + 40, z1 + 40)
        if region is not None:
            work = work.intersection(region.buffer(40))
        a2 = sel(A2b)
        try:
            g, _, dk, dpts = B.surface(a2, sel(lines_xy), sel(xwb), sel(edges), sel(kerbs), work, G, ramp_u, bridge_u, sel(deck_lines)) if a2 else (shapely.Polygon(), None, shapely.Polygon(), np.zeros((0, 3)))
            deck_levels = getattr(B.surface, 'deck_levels', []) if a2 else []
        except Exception as ex:   # 고치지 못한 HD 기하: 이 타일 바닥은 비우고 기록 (선·표시는 그대로)
            st['tile_errors_surface'] += 1
            import traceback; print('tile', i, j, 'surface skipped:', str(ex)[:120], [l for l in traceback.format_exc().splitlines() if 'line ' in l][-3:], flush=True)
            g, dk, dpts = shapely.Polygon(), shapely.Polygon(), np.zeros((0, 3)); B.surface.under = shapely.Polygon(); B.surface.ramp = shapely.Polygon(); B.surface.ramp_pts = np.zeros((0, 3)); B.surface.deck_levels = []; deck_levels = []
        # 열린 램프 구덩이(rp 중 위에 지면 찻길 g가 없는 곳)만 보도·좁은 길 금지 구역(ug)으로 사용 — 깊은 지하터널 지붕 위 지면 교차로·보도 보존
        rp, rpts = (fix(getattr(B.surface, 'ramp', shapely.Polygon())), getattr(B.surface, 'ramp_pts', np.zeros((0, 3)))) if a2 else (shapely.Polygon(), np.zeros((0, 3)))
        g = fix(g); dk = fix(dk)
        ug = fix(rp.difference(g.buffer(0.3, quad_segs=1)).buffer(0.5, quad_segs=1)) if (not rp.is_empty and not g.is_empty) else (fix(rp.buffer(0.5, quad_segs=1)) if not rp.is_empty else shapely.Polygon())
        # 연석 = 매끈한 찻길 가장자리 + 2.5D 층별 다리 노면 매끈화
        if not g.is_empty or deck_levels:
            try:
                gs = B.smooth_poly(g) if not g.is_empty else g
                new_levels = []
                for dk_l, dpts_l, dlines_l in deck_levels:
                    ds_l = B.smooth_poly(dk_l) if not dk_l.is_empty else dk_l
                    if not ds_l.is_empty and dlines_l:
                        dl_by_r = collections.defaultdict(list)
                        for it_ in dlines_l:
                            if len(it_[0]) >= 2:
                                dl_by_r[round(float(it_[1]), 3)].append(it_[0])
                        dl_bufs = [shapely.MultiLineString(ls).buffer(rv, cap_style='round', quad_segs=3) for rv, ls in dl_by_r.items()]
                        if dl_bufs:
                            ds_l = fix(shapely.union_all([ds_l] + dl_bufs).intersection(work))
                    if not ds_l.is_empty:
                        new_levels.append((fix(ds_l), dpts_l, dlines_l))
                deck_levels = new_levels
                ds = fix(shapely.union_all([lv[0] for lv in deck_levels])) if deck_levels else shapely.Polygon()
                rp0 = fix(getattr(B.surface, 'ramp', shapely.Polygon())) if a2 else shapely.Polygon()
                other = shapely.union_all([q for q in (dk, rp0) if not q.is_empty]) if not (dk.is_empty and rp0.is_empty) else None
                if not g.is_empty and other is not None:
                    seam = shapely.union_all([g, other]).intersection(g.buffer(2.0)).intersection(other.buffer(2.0))
                    seam = seam.difference(shapely.union_all([q for q in (gs, ds, rp0) if not q.is_empty]))
                    if not seam.is_empty:
                        gs = shapely.union_all([gs, seam])
                if not g.is_empty:
                    eb_by_r = collections.defaultdict(list)
                    for q, r_ in sel(edges):
                        if len(q) >= 2:
                            eb_by_r[round(float(r_), 3)].append(q)
                    lb = [shapely.MultiLineString(ls).buffer(rv, cap_style='round', quad_segs=3) for rv, ls in eb_by_r.items()]
                    if lb:
                        gs = fix(shapely.union_all([gs] + lb).intersection(work))
                g = fix(gs); dk = ds
            except Exception as ex:
                st['tile_errors_smooth'] += 1
                print('tile', i, j, 'smooth skipped:', str(ex)[:120], flush=True)
        rbs = sel(rbb, 40); sws = sel(swb, 40); wns = sel(wnb, 40); sep_parts = []
        try:
            sw_u = shapely.union_all(sws) if sws else shapely.Polygon()
            # 대형 교차로(잠실·강남·시청 등) 한가운데 A2 차로 띠 사이에 남는 <350 m² 내부 빈구멍을 아스팔트로 채움
            #  (실제 교통섬은 1:5,000 인도 sw_u 또는 C3 연석 고리가 있으므로 겹치는 구멍은 보존)
            if not g.is_empty:
                kerb_tile = [LineString(k_) for k_ in sel(kerbs) if len(k_) >= 2]
                kerb_u = shapely.union_all(kerb_tile) if kerb_tile else None
                filled_g = []
                for pg_ in shapely.get_parts(g):
                    if pg_.geom_type != 'Polygon' or not pg_.interiors:
                        filled_g.append(pg_); continue
                    kept_holes = []
                    for h_ in pg_.interiors:
                        hp = Polygon(h_)
                        if hp.area < 600.0:
                            has_sw = (not sw_u.is_empty) and hp.intersects(sw_u) and (hp.intersection(sw_u).area / max(1.0, hp.area) > 0.15)
                            has_kb = (kerb_u is not None) and hp.buffer(-0.2).intersects(kerb_u)
                            if not has_sw and not has_kb:
                                st['junction_voids_filled'] += 1
                                continue
                        kept_holes.append(h_)
                    filled_g.append(Polygon(pg_.exterior, kept_holes))
                g = fix(shapely.union_all(filled_g))
            wn_u = fix(shapely.MultiLineString(wns).buffer(1.35, cap_style='round', join_style='round', quad_segs=3)) if wns else shapely.Polygon()
            gk = shapely.union_all([q for q in (g, dk) if not q.is_empty]).buffer(0.3) if not (g.is_empty and dk.is_empty) else g
            if not gk.is_empty:
                shapely.prepare(gk)
            narrow, walk_hd = [], []
            for p in rbs:
                if p.area < 1:
                    continue
                f = p.intersection(gk).area / p.area if (not gk.is_empty and gk.intersects(p)) else 0.0
                if f >= 0.15:
                    walk_hd.append(p)
                else:
                    narrow.append(p)
            nar_raw = fix(shapely.union_all(narrow)) if narrow else shapely.Polygon()
            nar = nar_raw.difference(sw_u) if narrow else shapely.Polygon()
            if not nar.is_empty:
                nar = shapely.simplify(nar, 0.04, preserve_topology=True)
                nar = nar.buffer(0.3, quad_segs=1).buffer(-0.3, quad_segs=1)  # 1:5,000 면 사이 틈 닫기
            # HD 찻길 바로 옆(0.4 m) 미세 틈만 보도로 흡수하고, 폭 >= 1.8 m 이면도로·골목 입구는 열린 채로 유지 (169건 막힌 골목 해소)
            near_g = g.buffer(0.4, quad_segs=1) if not g.is_empty else shapely.Polygon()
            walk_mouth = shapely.Polygon()
            if not nar.is_empty and not near_g.is_empty:
                walk_mouth = nar_raw.intersection(near_g).difference(g)
                nar = nar.difference(near_g)
            if not nar.is_empty:
                nar = shapely.simplify(nar, 0.04, preserve_topology=True)
                nar = nar.buffer(-0.9, quad_segs=1).buffer(0.9, quad_segs=1)
            if not dk.is_empty:
                nar = nar.difference(dk.buffer(0.5, quad_segs=1))          # 다리 상판 아래 강바닥 등 방지하되 주변 도로 3 m 침식 제거
            if not ug.is_empty:
                nar = nar.difference(ug)
            nar = shapely.unary_union([q for q in shapely.get_parts(nar) if q.area >= 6])
            # 골목 입구 셈 (메인 보고용): HD 찻길에 맞닿음(< 0.5 m) = 열림 / 0.5–12 m 떨어짐 = 보도로 덮임
            if not nar.is_empty and not g.is_empty:
                for comp in shapely.get_parts(nar):
                    dd = comp.distance(g)
                    if dd < 0.5: st['alley_open'] += 1
                    elif dd < 12: st['alley_covered'] += 1
            # 횡단보도(HD·서울 시설물)가 있는 곳: 좁은 길 찻길을 큰길 찻길까지 잇는다
            xws = [fix(Polygon(q)) for q in XW if len(q) >= 4 and not (q[:, 0].max() < x0 - 40 or q[:, 0].min() > x1 + 40 or q[:, 1].max() < z0 - 40 or q[:, 1].min() > z1 + 40)]
            xws += [p_ for p_ in sel(xwb, 40)]
            if xws and not nar.is_empty:
                xu = shapely.union_all(xws); Rg = xu.buffer(5.0)
                local = shapely.union_all([shapely.union_all([g, nar]).intersection(Rg), xu]).buffer(3.0, quad_segs=4).buffer(-3.0, quad_segs=4).intersection(Rg)
                if not ug.is_empty:
                    local = local.difference(ug)
                nar = fix(shapely.union_all([nar, local.difference(g)]))
                st['xw_links_m2'] += local.difference(g).area
            carr = shapely.union_all([g, nar]) if not nar.is_empty else g
            walk_srcs = list(walk_hd)
            if not sw_u.is_empty: walk_srcs.append(sw_u)
            if not wn_u.is_empty: walk_srcs.append(wn_u)
            if not walk_mouth.is_empty: walk_srcs.append(walk_mouth)
            walk = shapely.union_all(walk_srcs) if walk_srcs else shapely.Polygon()
            if not walk.is_empty:
                walk = fix(walk).difference(carr)
                if not dk.is_empty:
                    walk = walk.difference(dk.buffer(0.25))         # 교대 직전까지 보도 연속 유지 (기존 3.0 m 제거 → R08-f045 보도 소실 해소)
                if not ug.is_empty:
                    walk = walk.difference(ug)                      # 지하차도 구덩이 위를 보도로 덮지 않음
                if not walk.is_empty:
                    w_pre = shapely.simplify(walk, 0.04, preserve_topology=True)
                    walk = fix(w_pre.buffer(-0.6, quad_segs=1).buffer(0.6, quad_segs=1).intersection(w_pre))
                    cb = carr.boundary.buffer(0.25, quad_segs=1) if not carr.is_empty else shapely.Polygon()
                    for q in shapely.get_parts(w_pre.difference(walk.buffer(0.02, quad_segs=1))):
                        if q.geom_type != 'Polygon' or q.area < 1.0:
                            continue
                        st['walk_sliver_n'] += 1; st['walk_sliver_m2'] += q.area
                        if not cb.is_empty and q.exterior.intersection(cb).length >= 0.8 * q.exterior.length:
                            sep_parts.append(q); st['sep_strip_n'] += 1; st['sep_strip_m2'] += q.area
                walk = shapely.unary_union([q for q in shapely.get_parts(walk.buffer(-0.05, quad_segs=1).buffer(0.05, quad_segs=1)) if q.area >= 2])
        except Exception as ex:   # 고치지 못한 1:5,000 면: 이 타일은 HD 찻길만 (기록)
            st['tile_errors'] += 1
            print('tile', i, j, 'narrow/walk skipped:', str(ex)[:120], flush=True)
            nar = shapely.Polygon(); walk = shapely.Polygon(); carr = g; sep_parts = []
        try:
            g = fix(g.intersection(clip)); nar = fix(nar.intersection(clip)); dk = fix(dk.intersection(clip)); walk = fix(walk.intersection(clip)) if not walk.is_empty else walk
            carr = fix(carr)
        except Exception as ex:   # GEOS 메모리·위상 실패: 좁은 길·보도 없이 HD 만 (기록)
            st['tile_errors_clip'] += 1
            print('tile', i, j, 'clip fallback:', str(ex)[:120], flush=True)
            nar = shapely.Polygon(); walk = shapely.Polygon()
            try:
                g = fix(g.intersection(clip)); dk = fix(dk.intersection(clip))
            except Exception:
                g = shapely.Polygon(); dk = shapely.Polygon()
            carr = g
        st['surface_m2'] += g.area; st['deck_m2'] += dk.area; st['narrow_m2'] += nar.area; st['walk_m2'] += walk.area
        # 보도 바깥 가장자리 (찻길과 맞닿지 않는 쪽) — 거리장에서 보도 폭을 0..3.4 로 눌러 담을 때 씀
        outer = []
        if not walk.is_empty:
            try:
                ob = walk.boundary.difference(carr.buffer(0.1)) if not carr.is_empty else walk.boundary
                ob = ob.difference(box(x0, z0, x1, z1).exterior.buffer(0.05))   # 타일 경계에서 잘린 변은 보도 바깥 가장자리가 아님
                for ln in shapely.get_parts(shapely.line_merge(ob) if ob.geom_type != 'LineString' else ob):
                    c_ = np.asarray(ln.coords)
                    if len(c_) >= 2 and ln.length >= 0.3:
                        outer.append(np.asarray(shapely.simplify(ln, 0.05).coords))
            except Exception as ex:
                st['tile_errors_edges'] += 1
                print('tile', i, j, 'edges skipped:', str(ex)[:120], flush=True)
        groundc = fix(shapely.simplify(shapely.union_all([g, nar]), 0.03, preserve_topology=True)) if not nar.is_empty else g
        polys = []
        for r in rings_of(groundc):
            polys.append((0, r, [np.full(len(q), np.nan) for q in r]))
        if deck_levels:
            if len(deck_levels) > 1:
                st['deck_multilevel_tiles'] += 1
            for dk_l, dpts_l, _ in deck_levels:
                dk_lc = fix(dk_l.intersection(clip)) if not dk_l.is_empty else shapely.Polygon()
                if not dk_lc.is_empty and len(dpts_l):
                    Kd = cKDTree(dpts_l[:, :2])
                    # 꼭짓점 3.0 m 이하: 곡선 교량·고가 종단 처짐 및 차선 매몰 방지
                    for r in rings_of(shapely.segmentize(fix(shapely.simplify(dk_lc, 0.03, preserve_topology=True)), 3.0)):
                        polys.append((1, r, [dpts_l[Kd.query(q)[1], 2] for q in r]))
        elif not dk.is_empty and len(dpts):
            Kd = cKDTree(dpts[:, :2])
            for r in rings_of(shapely.segmentize(fix(shapely.simplify(dk, 0.03, preserve_topology=True)), 3.0)):
                polys.append((1, r, [dpts[Kd.query(q)[1], 2] for q in r]))
        if not walk.is_empty:
            for r in rings_of(fix(shapely.simplify(walk, 0.05, preserve_topology=True))):
                polys.append((2, r, [np.full(len(q), np.nan) for q in r]))
        if sep_parts:
            sep = fix(shapely.union_all(sep_parts).intersection(clip))
            for r in rings_of(fix(shapely.simplify(sep, 0.03, preserve_topology=True))):   # 4 = 두 찻길 사이 좁은 분리대 (높은 띠 메시)
                polys.append((4, r, [np.full(len(q), np.nan) for q in r]))
        rp = fix(rp.intersection(clip)) if not rp.is_empty else rp
        if not rp.is_empty and len(rpts):
            Kr = cKDTree(rpts[:, :2]); st['ramp_m2'] += rp.area
            for r in rings_of(shapely.segmentize(fix(shapely.simplify(rp, 0.03, preserve_topology=True)), 5.0)):   # 3 = 지하차도·터널 램프 (HD Z 그대로, 구조물 세션 U 형 벽 사이)
                polys.append((3, r, [rpts[Kr.query(q)[1], 2] for q in r]))
        tiles[(i, j)]['polys'] = polys
        tiles[(i, j)]['edges'] = outer

    # 쓰기
    os.makedirs(out, exist_ok=True); os.makedirs(f'{out}/fac', exist_ok=True)
    ent = {}
    for (i, j), t in sorted(tiles.items()):
        if not in_block((i + 0.5) * TILE, (j + 0.5) * TILE):
            continue
        polys = t.get('polys', [])
        if t['fac']:
            tmp = f'{out}/fac/{i}_{j}.json.tmp'
            json.dump(dict(v=1, tile=f'{i}_{j}', items=t['fac']), open(tmp, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
            os.replace(tmp, f'{out}/fac/{i}_{j}.json')
        if not (t['pieces'] or polys or t['glyphs'] or t['stripes']):
            continue
        n = write_tile4(f'{out}/{i}_{j}.bin', i, j, t['pieces'], polys, t['glyphs'], t['stripes'], t.get('edges', []))
        os.makedirs(f'{out}/ids', exist_ok=True)
        tmp = f'{out}/ids/{i}_{j}.json.tmp'
        json.dump(dict(base=base, tile=f'{i}_{j}', runs=[p['ids'] for p in t['pieces']], stripes=[s_['id'] for s_ in t['stripes']], glyphs=[g_['id'] for g_ in t['glyphs']]),
                  open(tmp, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
        os.replace(tmp, f'{out}/ids/{i}_{j}.json')
        ent[f'{i}_{j}'] = n
    st['bytes'] = sum(ent.values()); st['tiles'] = len(ent); st['sec'] = round(time.time() - t0, 1)
    json.dump(dict(block=name, tiles=ent, stats={k: (round(v, 1) if isinstance(v, float) else v) for k, v in st.items()}), open(f'{root}/{name}/tiles.json', 'w'))
    return name, dict(st)


VERSION = 4


def _q(v, o):
    return np.clip(np.round((np.asarray(v, float) - o - B.XOFF) / B.Q), 0, 65535).astype(np.int64)


def _pack_lines(arrs, ox, oz, with_y=None):
    """꺾은선·고리 목록 → (첫 점 u16 x·z, 나머지 차분 i16 x·z, y i16) — gzip 이 잘 줄게 차분"""
    first = bytearray(); dx = bytearray(); dz = bytearray(); ys = bytearray()
    for k, A in enumerate(arrs):
        X = _q(A[:, 0], ox); Z = _q(A[:, 1], oz)
        first += np.array([X[0], Z[0]], '<u2').tobytes()
        dx += np.clip(np.diff(X), -32767, 32767).astype('<i2').tobytes()
        dz += np.clip(np.diff(Z), -32767, 32767).astype('<i2').tobytes()
        if with_y is not None:
            ys += B.qy(with_y[k]).tobytes()
    return bytes(first), bytes(dx), bytes(dz), bytes(ys)


def rings_of(g):
    """다각형 → [[껍질, 구멍…]] (반시계·시계 상관없이, 클라이언트가 earcut 으로 삼각형)"""
    out = []
    for p in shapely.get_parts(g):
        if p.geom_type != 'Polygon' or p.is_empty or p.area < 0.5:
            continue
        rs = [np.asarray(p.exterior.coords)[:-1]] + [np.asarray(h.coords)[:-1] for h in p.interiors if len(h.coords) >= 4]
        if len(rs[0]) >= 3:
            out.append(rs)
    return out


def write_tile4(path, i, j, pieces, polys, glyphs, stripes, edges):
    """v4 (머리 64 B): run 머리 16 B [style u8, flags u8, n u16, s0 f32, x0 u16, z0 u16, pad u32] · run 차분 x·z i16 · run y i16
    · 다각형 머리 4 B [종류 u8 (0 땅 찻길 · 1 다리·고가 노면 · 2 보도), pad u8, 고리 수 u16] · 고리 길이 u16 · 고리 첫 점 u16 x·z · 차분 x·z i16 · y i16 (다리만 값, 나머지 없음)
    · 화살표 16 B · 줄 14 B · 보도 바깥 가장자리 (길이 u16, 첫 점, 차분)"""
    import struct, gzip
    ox, oz = i * TILE, j * TILE
    b = bytearray()
    def pad():
        while len(b) % 4:
            b.append(0)
    rings = [(cls, rs, ys) for cls, rs, ys in polys]
    nRing = sum(len(rs) for _, rs, _ in rings); nPV = sum(len(r) for _, rs, _ in rings for r in rs)
    nRV = sum(len(p['x']) for p in pieces); nEV = sum(len(e) for e in edges)
    head = struct.pack('<IHHiiIIIIIIIIII', B.MAGIC, VERSION, 0, i, j, len(pieces), nRV, len(rings), nRing, nPV, len(glyphs), len(stripes), len(edges), nEV, 0)
    b += head + b'\0' * (64 - len(head))
    arrs = [np.c_[p['x'], p['z']] for p in pieces]
    first, dx, dz, ys = _pack_lines(arrs, ox, oz, [p['yd'] for p in pieces])
    for k, p in enumerate(pieces):
        x0, z0 = struct.unpack_from('<HH', first, 4 * k)
        b += struct.pack('<BBHfHHI', p['style'], p['flags'], len(p['x']), p['s0'], x0, z0, 0)
    b += dx + dz + ys
    pad()
    for cls, rs, _ in rings:
        b += struct.pack('<BBH', cls, 0, len(rs))
    for _, rs, _ in rings:
        for r in rs:
            b += struct.pack('<H', len(r))
    pad()
    allr = [r for _, rs, _ in rings for r in rs]
    ally = [y for _, rs, yy in rings for y in yy]
    first, dx, dz, ys = _pack_lines(allr, ox, oz, ally)
    b += first + dx + dz + ys
    pad()
    for g in glyphs:
        b += struct.pack('<HHHHHHhH', g['k'], int(B.qxz(g['x'], ox)), int(B.qxz(g['z'], oz)), int(round((g['a'] % (2 * math.pi)) / (2 * math.pi) * 65535)),
                         int(min(65535, round(g['L'] * 100))), int(min(65535, round(g['W'] * 100))), int(B.qy(np.array([g['yd']]))[0]), 0)
    for s_ in stripes:
        b += struct.pack('<HHHHHhH', int(B.qxz(s_['x'], ox)), int(B.qxz(s_['z'], oz)), int(round((s_['a'] % (2 * math.pi)) / (2 * math.pi) * 65535)),
                         int(min(65535, round(s_['L'] * 100))), int(round(s_['W'] * 100)), int(B.qy(np.array([s_['yd']]))[0]), s_['c'])
    pad()
    for e in edges:
        b += struct.pack('<H', len(e))
    pad()
    first, dx, dz, _ = _pack_lines(edges, ox, oz)
    b += first + dx + dz
    gz = gzip.compress(bytes(b), 9, mtime=0)
    tmp = path + '.tmp'
    open(tmp, 'wb').write(gz); os.replace(tmp, path)
    return len(gz)


def stage_index(root, out, circle=None):
    meta = pickle.load(open(f'{root}/meta.pkl', 'rb'))
    R = pickle.load(open(f'{root}/runs.pkl', 'rb'))
    ent = {}; stats = collections.Counter(); speed = collections.Counter()
    for name in blocks(root):
        p = f'{root}/{name}/tiles.json'
        if os.path.exists(p):
            t = json.load(open(p)); ent.update(t['tiles'])
            for k, v in t['stats'].items():
                if isinstance(v, (int, float)):
                    stats[k] += v
        p = f'{root}/{name}/lines.json'
        if os.path.exists(p):
            for k, v in json.load(open(p)).get('speed', {}).items():
                speed[k] += v
    G = B.Ground()
    fac = sorted(os.path.basename(f)[:-5] for f in glob.glob(f'{out}/fac/*.json'))
    dims = json.load(open(os.path.join(HERE, 'dims.json'), encoding='utf8'))
    sp_inf, unres = [], []
    for name in blocks(root):
        p = f'{root}/{name}/lines.json'
        if os.path.exists(p):
            jj = json.load(open(p)); sp_inf += jj.get('speed_inferred', []); unres += jj.get('unresolved_side', [])
    os.makedirs(f'{root}/audit', exist_ok=True)
    json.dump(dict(about='제한속도를 도로 등급으로 정한 점선 기록 (inferred) — 감사 세션 거리뷰 확인 우선순위 (등급 1·2 = 60 초과 가정 먼저)', cols=['id', 'x', 'z', 'rank', 'type', 'kind'],
                   items=sorted(sp_inf, key=lambda r: (r[3] not in ('1', '2'), r[0]))), open(f'{root}/audit/speed-inferred.json', 'w', encoding='utf8'), ensure_ascii=False)
    json.dump(dict(about='실선+점선 겹선(Type x24) 중 실선 쪽을 HD 속성으로 못 정한 것 — 두 선 다 실선으로 그림, 거리뷰 확인 대상', cols=['id', 'x', 'z', 'type', 'kind', 'L_LinkType', 'R_LinkType'],
                   items=unres), open(f'{root}/audit/double-side-unresolved.json', 'w', encoding='utf8'), ensure_ascii=False)
    index = dict(version=VERSION, base=base_hash(root), builtAt=time.strftime('%Y-%m-%dT%H:%M:%S'), tile=TILE, q=B.Q, xoff=B.XOFF, datum=G.datum,
                 styles=R['styles'], glyphs=sorted(B.ARROW_KINDS), tiles=ent, fac=fac, region=circle,
                 heights=dict(road=dims['heights']['road']['h'], kerb=dims['heights']['kerb']['h'], walk=dims['heights']['walk']['h'], rule='y = H + road (찻길), H + walk (보도); 다리·고가 = HD Z (hdLift); 지하차도·터널 램프(cls 3) = HD Z', dims='scripts/seoul/hdroads/dims.json'),
                 src='국토지리정보원 정밀도로지도 (서울 25 구·시도 노선·C-ITS·시범운행지구) · 1:5,000 연속수치지도 도로경계면·인도 · 서울시 교통안전시설물 횡단보도 — 가공 기하만',
                 stats={k: (round(v, 1) if isinstance(v, float) else v) for k, v in stats.items()}, speed=dict(speed))
    tmp = f'{out}/index.json.tmp'
    json.dump(index, open(tmp, 'w', encoding='utf8'), ensure_ascii=False)
    os.replace(tmp, f'{out}/index.json')
    return dict(tiles=len(ent), bytes=sum(ent.values()), fac=len(fac), stats=index['stats'], speed=dict(speed))


MIN_FREE_GB = float(os.environ.get('HD_MIN_FREE_GB', '2.5'))


def free_gb():
    """빈 실메모리 (GB, Windows)"""
    try:
        import ctypes
        class MS(ctypes.Structure):
            _fields_ = [('dwLength', ctypes.c_ulong), ('dwMemoryLoad', ctypes.c_ulong), ('ullTotalPhys', ctypes.c_ulonglong), ('ullAvailPhys', ctypes.c_ulonglong),
                        ('ullTotalPageFile', ctypes.c_ulonglong), ('ullAvailPageFile', ctypes.c_ulonglong), ('ullTotalVirtual', ctypes.c_ulonglong),
                        ('ullAvailVirtual', ctypes.c_ulonglong), ('ullAvailExtendedVirtual', ctypes.c_ulonglong)]
        m = MS(); m.dwLength = ctypes.sizeof(MS)
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
        return m.ullAvailPhys / 2 ** 30
    except Exception:
        return 99.0


def _lines(args):
    root, name = args
    r = stage_lines(root, name)
    json.dump(r, open(f'{root}/{name}/lines.json', 'w'))
    return r


def _tiles(args):
    root, name, out, circle = args
    B.below_normal()
    return stage_tiles(root, name, out, circle)


def main():
    try:
        sys.stdout.reconfigure(encoding='utf-8'); sys.stderr.reconfigure(encoding='utf-8')   # python -I 는 PYTHONIOENCODING 을 무시 (cp949 콘솔)
    except Exception:
        pass
    ap = argparse.ArgumentParser(); ap.add_argument('stage'); ap.add_argument('root'); ap.add_argument('out', nargs='?')
    ap.add_argument('--circle'); ap.add_argument('--jobs', type=int, default=2); ap.add_argument('--only')
    a = ap.parse_args()
    B.below_normal()
    t0 = time.time()
    names = blocks(a.root)
    if a.only:
        names = [n for n in names if n in a.only.split(',')]
    from multiprocessing import Pool
    if a.stage in ('lines', 'all'):
        with Pool(a.jobs) as pool:
            for r in pool.imap_unordered(_lines, [(a.root, n) for n in names]):
                print('lines', r['block'], r['n'], r['speed'], round(time.time() - t0, 1), flush=True)
    if a.stage in ('chain', 'all'):
        print('chain', stage_chain(a.root), round(time.time() - t0, 1), flush=True)
    if a.stage in ('tiles', 'all', 'resume'):
        todo = [n for n in names if not (a.stage == 'resume' and os.path.exists(f'{a.root}/{n}/tiles.json'))]
        # 블록마다 새 작업자(maxtasksperchild=1)로 메모리를 OS에 돌려주며 --jobs N(최대 4) 병렬 실행 + 배치 사이 RAM 감시
        low = False
        workers = max(1, min(a.jobs, 4))
        i_blk = 0
        while i_blk < len(todo):
            if free_gb() < MIN_FREE_GB:
                print(f'RAM low ({free_gb():.1f} GB < {MIN_FREE_GB}) - stopping at block boundary before {todo[i_blk]}; resume later', flush=True)
                low = True
                break
            batch_names = todo[i_blk:i_blk + workers]
            if len(batch_names) == 1:
                with Pool(1, maxtasksperchild=1) as pool:
                    name, st = pool.apply(_tiles, ((a.root, batch_names[0], a.out, a.circle),))
                print('tiles', name, st, round(time.time() - t0, 1), flush=True)
            else:
                with Pool(len(batch_names), maxtasksperchild=1) as pool:
                    for name, st in pool.imap_unordered(_tiles, [(a.root, n, a.out, a.circle) for n in batch_names]):
                        print('tiles', name, st, round(time.time() - t0, 1), flush=True)
            i_blk += len(batch_names)
        if low:
            stage_index(a.root, a.out, a.circle)
            sys.exit(3)
    if a.stage in ('index', 'all', 'tiles', 'resume'):
        print('index', json.dumps(stage_index(a.root, a.out, a.circle), ensure_ascii=False), round(time.time() - t0, 1))


if __name__ == '__main__':
    main()
