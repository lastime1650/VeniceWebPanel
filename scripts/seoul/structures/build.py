# 서울 구조물 생성기 (교량·고가 상판 아래 구조, 방호벽·난간, 육교, 옹벽, 하천 수면·호안)
#  python -I build.py <out_dir> <window name|x0,z0,x1,z1> [...]
#  원천: 정밀도로지도 (sub_<창>.pkl 또는 elements.pkl), NGII 1:5,000 (c5k), 서울시 육교 CSV, 공용 땅 H (public/seoul-ground)
#  규칙: 자료에 있는 구조물만. 형식·부재 치수는 국내 표준형, 자료로 정하지 못한 것은 feats[].inferred 에 적음.
import sys, os, json, math, pickle, csv, gzip, struct, time, re
from collections import defaultdict, Counter
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from groundh import H, DATUM
from c5kread import read as c5k
from geom import Store, sweep, wall, slab, box, densify, frames, tkey, TILE, CELL
import shapely
from shapely.geometry import Polygon, LineString, Point, MultiPolygon, box as sbox
from shapely.ops import unary_union, linemerge
from shapely.strtree import STRtree
from scipy.interpolate import LinearNDInterpolator, NearestNDInterpolator
from scipy.spatial import cKDTree
from scipy.ndimage import uniform_filter1d

WORK = 'C:/VeniceWeb/data/seoul/structures-work'
WIN = {'yangjae': (-7880, 1500, -6380, 3300), 'hannam': (-9400, -3200, -8600, -2200),
       'yjtun': (-6200, 950, -5600, 1550), 'yjunder': (-6650, 3800, -6050, 4400)}
REPLICAS = []   # (name, cx, cz, r)
C5POLY = {}     # 1:5,000 교량 이름 → 면들
FAIL = Counter()
DEFER = {}      # 박스교 이름 → 묶음들 (교각 줄을 한 번에)
PIER_SETS = {}  # 다리 이름 → 먼저 세운 교각 가운데들 (상·하행 묶음이 같은 교각 줄을 씀)

# ── 표준형 치수 (국내 표준; 근거는 design 노트 2 절)
STD = dict(
    slab_th=0.25,          # 바닥판
    psci_depth=2.0, psci_span=30.0, psci_flange=0.8, psci_web=0.2,
    box_depth=3.0, box_span=50.0,
    rc_slab_th=0.7,        # 짧은 슬래브교
    col_r=0.9, col_r_big=1.1, coping_h=1.6, coping_w=2.2,
    wall_pier_t=2.4,
    bearing=0.15,
    barrier_h=1.1,         # 콘크리트 방호벽 (F형)
    rail_h=1.1, ped_rail_h=1.2, post_gap=2.0,
    walk_up=json.load(open('C:/VeniceWeb/scripts/seoul/hdroads/dims.json', encoding='utf8'))['heights']['kerb']['h'],   # 교량 보도 단차 = 연석 높이 (hd-roads dims.json 하나로, 지금 0.16)
    fb_depth=1.0, fb_clear=4.7, fb_w=3.0,
    step_h=0.15, step_d=0.30,
)
F_PROF = [(-0.27, 0.0), (0.27, 0.0), (0.27, 0.08), (0.18, 0.33), (0.10, STD['barrier_h']), (-0.10, STD['barrier_h']), (-0.18, 0.33), (-0.27, 0.08)]


def load_replicas():
    import glob
    from pyproj import Transformer  # noqa
    KX = 111320 * math.cos(37.5025 * math.pi / 180); KZ = 110574
    for f in glob.glob('C:/VeniceWeb/public/replica/*.json'):
        try: d = json.load(open(f, encoding='utf8'))
        except Exception: continue
        c = d.get('center')
        if not c: continue
        REPLICAS.append((os.path.basename(f)[:-5], (c['lon'] - 127.115) * KX, -(c['lat'] - 37.5025) * KZ, float(d.get('dropRadius', d.get('radius', 120)))))


def rep_of(geom):
    for nm, cx, cz, r in REPLICAS:
        if geom.distance(Point(cx, cz)) < r: return nm
    return None


def clip_els(els, win):
    x0, z0, x1, z1 = win
    out = []
    for e in els:
        P = np.vstack(e['parts'])
        if P[:, 0].max() < x0 - 100 or P[:, 0].min() > x1 + 100 or P[:, 2].max() < z0 - 100 or P[:, 2].min() > z1 + 100: continue
        out.append(e)
    return out


def poly_of(e):
    try:
        p = Polygon(e['parts'][0][:, [0, 2]], [q[:, [0, 2]] for q in e['parts'][1:]]).buffer(0)
        return p if not p.is_empty else None
    except Exception: return None


class Feat:
    def __init__(self, kind, name, geom, **kw):
        self.d = dict(kind=kind, name=name, bbox=[round(v, 1) for v in geom.bounds], inferred=[], **kw)
    def inf(self, *what):
        for w in what:
            if w not in self.d['inferred']: self.d['inferred'].append(w)


# ════════════════════════════════════════ 교량·고가 (정밀도로지도 A3 RoadType 3/5)
def bridges(st, els, c5_br, water_u, win, feats, log):
    a3 = [e for e in els if e['lay'] == 'A3' and e['attr'].get('RoadType') in ('3', '5')]
    secs = []
    for e in a3:
        p = poly_of(e)
        if p is None or p.area < 1: continue
        P = np.vstack(e['parts'])
        secs.append(dict(e=e, p=p, P=P, type=e['attr']['RoadType'], z=float(np.median(P[:, 1]))))
    if not secs: return
    # 이웃 구간 묶기: 닿고 (0.5 m) 맞닿은 곳의 높이 차 < 1.5 m
    n = len(secs); par = list(range(n))
    def f(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    tree = STRtree([s['p'] for s in secs])
    for i, s in enumerate(secs):
        for j in tree.query(s['p'].buffer(0.5)):
            if j <= i: continue
            inter = s['p'].buffer(0.5).intersection(secs[j]['p'].buffer(0.5))
            if inter.is_empty: continue
            c = inter.representative_point()
            zi = zs_at(s, c.x, c.y); zj = zs_at(secs[j], c.x, c.y)
            if abs(zi - zj) < 1.5: par[f(i)] = f(j)
    groups = defaultdict(list)
    for i in range(n): groups[f(i)].append(secs[i])
    a2 = [e for e in els if e['lay'] == 'A2']
    c3 = [e for e in els if e['lay'] == 'C3' and e['attr'].get('Type') in ('2', '3', '02', '03')]
    ground_links = []   # 땅 위 차로 (교각 피하기)
    for e in a2:
        for P in e['parts']:
            r = P[:, 1] - DATUM - H(P[:, 0], P[:, 2])
            if np.median(np.abs(r)) < 2.0: ground_links.append(LineString(P[:, [0, 2]]))
    gl_tree = STRtree(ground_links) if ground_links else None
    c5_tree = STRtree([b[0] for b in c5_br]) if c5_br else None
    used_c5 = set()
    for gi, G in enumerate(groups.values()):
        U = unary_union([s['p'] for s in G])
        if not sbox(*win).contains(U.centroid): continue   # 블록 소유: 중심점
        if U.area < 20: continue
        rep = rep_of(U)
        # 높이: 구간 꼭짓점 + 안의 차로 링크 꼭짓점 (구간 높이와 2 m 안)
        pts = [s['P'] for s in G]
        for e in a2:
            for P in e['parts']:
                inside = shapely.contains_xy(U.buffer(0.3), P[:, 0], P[:, 2])
                if inside.sum() >= 2:
                    Q = P[inside]
                    ok = np.array([abs(Q[k, 1] - zs_near(G, Q[k, 0], Q[k, 2])) < 2.0 for k in range(len(Q))])
                    if ok.any(): pts.append(Q[ok])
        Pz = np.vstack(pts)
        Pz = Pz[np.unique(np.round(Pz[:, [0, 2]], 1), axis=0, return_index=True)[1]]
        lin = LinearNDInterpolator(Pz[:, [0, 2]], Pz[:, 1] - DATUM)
        near = NearestNDInterpolator(Pz[:, [0, 2]], Pz[:, 1] - DATUM)
        def yfun(x, z, lin=lin, near=near):
            x = np.atleast_1d(x); z = np.atleast_1d(z)
            v = lin(x, z); m = np.isnan(v)
            if m.any(): v[m] = near(x[m], z[m])
            return hd_lift(H(x, z), v)
        # 1:5,000 교량 면 (보도 포함) 더하기
        names, c5k_attr = [], []
        foot = U
        if c5_tree is not None:
            for k in c5_tree.query(U.buffer(1)):
                bp, ba = c5_br[k]
                if ba['KIND'] == 'BRK003': continue   # 철도교 제외
                ov = bp.intersection(U.buffer(2)).area
                if ov < 0.25 * min(bp.area, U.area) and ov < 200: continue
                # 겹치는 다른 높이 묶음과 나눔: 이 묶음과 닿는 부분만 (U 에서 15 m 안)
                part = bp.intersection(U.buffer(15))
                foot = foot.union(part); used_c5.add(k)
                if ba['NAME'].strip():
                    names.append((bp.intersection(U.buffer(2)).area, ba['NAME'].strip()))
                    C5POLY.setdefault(ba['NAME'].strip(), []).append(bp)
                c5k_attr.append(ba)
        # 방호벽 선 (이 상판 높이와 1.2 m 안)
        bar_lines = []
        for e in c3:
            for P in e['parts']:
                if len(P) < 2: continue
                m = shapely.contains_xy(foot.buffer(1.0), P[:, 0], P[:, 2])
                if m.sum() < 2: continue
                y = P[:, 1] - DATUM
                ok = m & (np.abs(y - yfun(P[:, 0], P[:, 2])) < 1.2)
                # 연속 구간별
                runs = np.split(np.arange(len(P)), np.where(np.diff(ok.astype(int)) != 0)[0] + 1)
                for r in runs:
                    if ok[r[0]] and len(r) >= 2: bar_lines.append((e['attr']['Type'].lstrip('0'), P[r]))
        for t, P in bar_lines: foot = foot.union(LineString(P[:, [0, 2]]).buffer(0.3, cap_style=2))
        foot = foot.buffer(0.05).buffer(-0.05)
        if foot.geom_type == 'MultiPolygon':
            foot = MultiPolygon([g for g in foot.geoms if g.area > 2])
        name = max(names)[1] if names else ''   # 가장 많이 겹치는 1:5,000 교량 이름
        typ = 'overpass' if Counter(s['type'] for s in G).most_common(1)[0][0] == '5' else 'bridge'
        # 축(spine): 가장 긴 차로 링크부터, 이미 덮인 링크는 건너뜀
        links = []
        for e in a2:
            for P in e['parts']:
                inside = shapely.contains_xy(U.buffer(0.5), P[:, 0], P[:, 2])
                if inside.sum() >= 2:
                    Q = P[inside]
                    if abs(np.median(Q[:, 1]) - DATUM - np.median(yfun(Q[:, 0], Q[:, 2]))) < 1.5:
                        links.append(LineString(Q[:, [0, 2]]))
        links.sort(key=lambda l: -l.length)
        spines = []
        for l in links:
            if l.length < 15: continue
            cov = sum(1 for p in np.asarray(l.coords) if any(s.distance(Point(p)) < 9 for s in spines))
            if cov < 0.6 * len(l.coords): spines.append(l)
        length = max([s.length for s in spines] + [math.sqrt(U.area)])
        over_water = water_u is not None and foot.intersects(water_u) and foot.intersection(water_u).area > 0.15 * foot.area
        han = any('한강' == a['RVNM'].strip() for a in c5k_attr) or (over_water and length > 400)
        F = Feat(typ, name, foot, id=f'B{gi}', length=round(length, 1), han=han, rep=rep)
        if rep: F.d['skipped'] = 'replica'; feats.append(F.d); continue
        # 형식
        if length < 15: form = 'rcslab'
        elif han or length > 400: form = 'box'
        else: form = 'psci'
        F.d['form'] = form; F.inf('form', 'piers', 'girders')
        lod_far = 1
        # 상판 슬래브: 윗면 = HD Z − 0.03 (노면·보도는 hd-roads 가 그 위에 깖, 메인 결정 2026-12-11) — 두께·옆면·밑면만 여기
        carriage = U.buffer(0.6)
        walk = foot.difference(carriage).buffer(-0.5).buffer(0.5)
        walk = MultiPolygon([g for g in getattr(walk, 'geoms', [walk]) if g.area > 15]) if not walk.is_empty else walk
        # 보도는 보행 근거가 있는 조각만 (메인 2026-12-12): 도보 네트워크 교량·고가도로 링크가 조각 안을 10 m 넘게 지남.
        #  근거 없는 차도 밖 = 길어깨·방호벽 (보도 안 깖; 방호벽은 HD C3 선)
        if not walk.is_empty:
            keep = []
            for g in getattr(walk, 'geoms', [walk]):
                ev = sum(l.intersection(g.buffer(1.0)).length for l in WALKNET_TREE_Q(g))
                r_ = np.asarray(g.minimum_rotated_rectangle.exterior.coords)
                long_ = max(np.linalg.norm(r_[1] - r_[0]), np.linalg.norm(r_[2] - r_[1]))
                if ev >= max(10, 0.5 * long_): keep.append(g)   # 조각을 따라 걷는 링크 (가로지르는 것 제외)
            F.d['walkEvidence'] = 'walknet' if keep else None
            F.d['walkPieces'] = [len(keep), len(getattr(walk, 'geoms', [walk]))]
            walk = MultiPolygon(keep) if keep else Polygon()
        th = STD['rc_slab_th'] if form == 'rcslab' else STD['slab_th']
        # 교량 위 보도는 hd-roads 가 깔지 않음 (hd-roads 2026-12-12) → 1:5,000 교량 면 중 차도 밖은 여기서 +0.18 m 보도판
        road = foot.difference(walk) if not walk.is_empty else foot
        slab(st, 'asph', 'conc', 'concU', 1, road, yfun, th, top_off=-0.03)
        if not walk.is_empty:
            slab(st, 'walk', 'conc', 'concU', 1, walk, yfun, th + STD['walk_up'], top_off=STD['walk_up'] - 0.03)
            F.inf('sidewalk-level')
        # 거더층 (가장자리 0.8 m 안쪽, 판 아래)
        env = foot.buffer(-0.8, join_style=2)
        env = MultiPolygon([g for g in getattr(env, 'geoms', [env]) if g.area > 5]) if not env.is_empty else env
        gd = STD['box_depth'] if form == 'box' else STD['psci_depth']
        if form != 'rcslab' and not env.is_empty:
            if form == 'box':
                # 박스 거더: 판 아래 덩어리 (아래 폭은 1 m 씩 좁힘 — 경사 복부는 L0 에서)
                benv = env.buffer(-1.0, join_style=2)
                if not benv.is_empty:
                    slab(st, None, 'concU', 'concU', 1, benv, yfun, gd, top_off=-0.03 - th)
            else:
                # PSC-I: 차로 링크 + 가장자리 안쪽 0.8 m 를 따라 거더 (간격 ≈ 2.4–3.2 m)
                glines = []
                for l in links:
                    gl = l.intersection(env)
                    for g in getattr(gl, 'geoms', [gl]):
                        if g.geom_type == 'LineString' and g.length > 5: glines.append(g)
                for ring in [g.exterior for g in getattr(env, 'geoms', [env])]:
                    pass
                prof = I_PROF(gd)
                for gl in glines:
                    C = densify(np.asarray(gl.coords), 5.0)
                    y = yfun(C[:, 0], C[:, 1]) - 0.03 - th
                    sweep(st, 'concU', 0, np.c_[C[:, 0], y, C[:, 1]], prof, closed=True)
                # L1: 거더층을 얇은 판 하나로 (먼 거리)
                slab(st, None, 'concU', 'concU', 2, env, yfun, gd, top_off=-0.03 - th, sides=False)
        # 교각·교대
        fixed = None; exact = None
        key_ = name or f'_g{gi}'
        if form == 'box' and over_water and spines:
            try:
                from joints import joints
                J = joints(spines[0], 4.0)[0]
                hmax = max([h_ for _, h_ in J] + [0])
                fixed = [s_ for s_, h_ in J if h_ >= max(50, 0.6 * hmax)]
                F.d['joints'] = [round(v, 1) for v in fixed]
                if fixed: F.d['inferred'] = [w for w in F.d['inferred'] if w != 'piers'] + ['piers-between-joints']
            except Exception as ex:
                log.append(f'joints failed {ex}')
        named_share = (max(names)[0] / max(U.area, 1)) if names else 0
        F.d['nameShare'] = round(named_share, 2)
        if form == 'box' and name and spines and named_share > 0.5:   # 이름 교량 면이 이 묶음의 절반 넘게 덮을 때만 (아니면 다른 다리 이름이 붙은 고가)
            # 박스(한강) 교: 같은 이름 묶음 (상·하행, 앞·뒤 구간) 을 모두 모은 뒤 다리 하나에 교각 줄 하나 (아래 DEFER)
            jp = [spines[0].interpolate(v).coords[0] for v in (fixed or [])]
            DEFER.setdefault(name, []).append(dict(F=F, foot=foot, env=env, spine=spines[0], yfun=yfun, th=th, gd=gd, joints=jp))
        else:
            piers(st, F, form, foot, env, spines, yfun, th, gd, water_u, gl_tree, ground_links, log, fixed, None, None, PIER_SETS.setdefault(key_, []))
        # 신축이음 덮개 (항공에서 찾은 이음): 차도 폭 가로 강재 띠 0.5 m, 노면 + 1 cm
        for s_ in (fixed or []):
            cs_ = cross_seg(spines[0], s_, foot)
            if cs_ is None: continue
            (x0, z0), (x1, z1) = cs_
            C = densify(np.array([[x0, z0], [x1, z1]]), 3.0)
            yy = yfun(C[:, 0], C[:, 1]) + 0.01
            sweep(st, 'joint', 1, np.c_[C[:, 0], yy, C[:, 1]], [(-0.25, -0.02), (0.25, -0.02), (0.25, 0.0), (-0.25, 0.0)])
            F.d['jointCovers'] = F.d.get('jointCovers', 0) + 1
        # 방호벽·난간
        for t, P in bar_lines:
            # 곧은 곳은 줄이고 (0.03 m), 12 m 마다는 남김 — 높이는 원래 선 Z 를 거리로 보간 후 hdLift (노면과 같은 규칙)
            d0 = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P[:, [0, 2]], axis=0), axis=1))]
            C = densify(np.asarray(LineString(P[:, [0, 2]]).simplify(0.03).coords), 12.0)
            dc = np.array([LineString(P[:, [0, 2]]).project(Point(c)) for c in C])
            y = hd_lift(H(C[:, 0], C[:, 1]), np.interp(dc, d0, P[:, 1] - DATUM))
            Q = np.c_[C[:, 0], y, C[:, 1]]
            if t == '3': sweep(st, 'conc', 1, Q, F_PROF)
            else: rail(st, Q, STD['rail_h'])
        # 보도 바깥 가장자리 난간 (방호벽 선이 0.8 m 안에 없을 때) — 표준형, inferred
        if not walk.is_empty:
            bl = unary_union([LineString(P[:, [0, 2]]) for _, P in bar_lines]) if bar_lines else None
            for g in getattr(foot, 'geoms', [foot]):
                ring = np.asarray(g.exterior.coords)
                R = densify(ring, 2.0)
                inw = shapely.contains_xy(walk.buffer(0.6), R[:, 0], R[:, 1])
                if bl is not None: inw &= np.array([bl.distance(Point(p)) > 0.8 for p in R])
                for r in np.split(np.arange(len(R)), np.where(np.diff(inw.astype(int)) != 0)[0] + 1):
                    if inw[r[0]] and len(r) >= 3:
                        C = R[r]; y = yfun(C[:, 0], C[:, 1]) + STD['walk_up'] - 0.03
                        rail(st, np.c_[C[:, 0], y, C[:, 1]], STD['ped_rail_h'], ped=True)
                        F.inf('ped-railing')
        feats.append(F.d)
        log.append(f"bridge {F.d['id']} {name or '-'} {typ} {form} L={length:.0f} piers={F.d.get('piers', 0)} walk={0 if walk.is_empty else round(walk.area)}m2")
    # 박스교 이름별 교각 줄 (한 번): 가장 긴 축 = 다리 주축, 가로선은 모든 묶음 거더층을 합친 면을 덮음
    for nm_, L_ in DEFER.items():
        main = max((d['spine'] for d in L_), key=lambda l: l.length)
        envU = unary_union([d['env'] if not d['env'].is_empty else d['foot'] for d in L_])
        footU = unary_union([d['foot'] for d in L_])
        # 이 이름의 1:5,000 교량 면 전체도 (HD 묶음이 다리 끝을 다른 이름 묶음에 붙여 놓았을 때 그 구간도 교각 줄에 들어오게)
        cp = None
        if nm_ in C5POLY:
            near_ = [q for q in C5POLY[nm_] if q.intersects(footU.buffer(20))]
            if near_:
                cp = unary_union(near_)
                footU = footU.union(cp); envU = envU.union(cp.buffer(-0.8, join_style=2))
        # 묶음들이 앞·뒤로 나뉘면 가장 긴 축이 다리 일부만 덮음 → 상판 전체의 긴 축 (최소 회전 사각형 가운데선, 곧은 한강 다리)
        axisP = cp if cp is not None else footU   # 축·곧음은 교량 면 (나들목 램프 빼고)
        r_ = np.asarray(axisP.minimum_rotated_rectangle.exterior.coords)[:4]
        e1, e2 = r_[1] - r_[0], r_[2] - r_[1]
        if np.linalg.norm(e1) >= np.linalg.norm(e2): cl = LineString([(r_[0] + r_[3]) / 2, (r_[1] + r_[2]) / 2])
        else: cl = LineString([(r_[0] + r_[1]) / 2, (r_[3] + r_[2]) / 2])
        straight = axisP.area / max(axisP.minimum_rotated_rectangle.area, 1)
        log.append(f'  pierline {nm_}: longest spine {main.length:.0f} m, deck axis {cl.length:.0f} m, straight {straight:.2f}')
        if straight < 0.45:
            # 곧지 않은 긴 고가 (강변 고가 등): 묶음마다 자기 축으로, 교각 줄은 서로 공유 (몰림 없음)
            for d in L_:
                piers(st, d['F'], 'box', d['foot'], d['env'], [d['spine']], d['yfun'], d['th'], d['gd'], water_u, gl_tree, ground_links, log, None, None, None, PIER_SETS.setdefault(nm_, []))
            continue
        if main.length < 0.95 * cl.length: main = densify_line(cl, 10.0)
        joints_ = sorted(main.project(Point(p_)) for d in L_ for p_ in d['joints'])
        js = []
        for v in joints_:
            if not js or v - js[-1] > 15: js.append(v)   # 상·하행 이음이 몇 m 엇갈려도 한 줄
        def yfun_m(x, z, L_=L_):
            x = np.atleast_1d(x); z = np.atleast_1d(z); out = np.empty(len(x))
            for k in range(len(x)):
                p_ = Point(x[k], z[k])
                d = min(L_, key=lambda d: d['foot'].distance(p_))
                out[k] = d['yfun'](np.array([x[k]]), np.array([z[k]]))[0]
            return out
        F0 = L_[0]['F']
        piers(st, F0, 'box', footU, envU, [main], yfun_m, L_[0]['th'], L_[0]['gd'], water_u, gl_tree, ground_links, log, js or None, None, None, PIER_SETS.setdefault(nm_, []))
        F0.d['pierLine'] = dict(bridge=nm_, groups=len(L_), joints=[round(v, 1) for v in js], mainLength=round(main.length, 1))
        log.append(f"  fail {dict(FAIL)} a..b stations"); FAIL.clear()
        log.append(f"piers {nm_}: groups {len(L_)} joints {len(js)} piers {F0.d.get('piers')}")
    DEFER.clear()


ROAD_LIFT = 0.10   # hdRoads.ts ROAD

_WN = {}
def WALKNET_TREE_Q(g):
    """도보 네트워크 교량·고가 보행 링크 중 g 와 닿는 것 (walknet.py 결과)"""
    if not _WN:
        L = [LineString(o['xz']) for o in pickle.load(open(WORK + '/walk_bridge.pkl', 'rb')) if len(o['xz']) >= 2]
        _WN['L'] = L; _WN['T'] = STRtree(L)
    return [_WN['L'][i] for i in _WN['T'].query(g.buffer(1.0))]


def hd_lift(h, yd):
    """hd-roads 의 hdLift (src/character/world/seoul/hdRoads.ts) 와 같은 규칙: 땅↔구조물 사이 노면 높이 (이음 0)"""
    h = np.asarray(h, float); yd = np.asarray(yd, float)
    e = yd - h
    t = np.clip((e - 1) / 2, 0, 1); sm = t * t * (3 - 2 * t)
    out = h + ROAD_LIFT + (yd - h - ROAD_LIFT) * sm
    out = np.where(e >= 3, yd, out)
    return np.where(np.isfinite(yd), out, h + ROAD_LIFT)


def densify_line(l, step):
    return LineString(densify(np.asarray(l.coords), step))


def zs_at(s, x, z):
    P = s['P']; d = (P[:, 0] - x) ** 2 + (P[:, 2] - z) ** 2
    return float(P[np.argmin(d), 1])


def zs_near(G, x, z):
    best, bz = 1e18, 0
    for s in G:
        P = s['P']; d = (P[:, 0] - x) ** 2 + (P[:, 2] - z) ** 2; k = np.argmin(d)
        if d[k] < best: best, bz = d[k], P[k, 1]
    return bz


def I_PROF(d):
    """PSC-I 거더 단면 (u 가로, v 위; 윗날개 위 = 0)"""
    tf, bf, w = 0.6, 0.35, STD['psci_web'] / 2
    return [(-tf, 0), (-tf, -0.15), (-w, -0.35), (-w, -d + 0.45), (-bf, -d + 0.25), (-bf, -d), (bf, -d), (bf, -d + 0.25), (w, -d + 0.45), (w, -0.35), (tf, -0.15), (tf, 0)]


def rail(st, Q, h, ped=False):
    """강재 난간: 지주 2 m 간격 (인스턴스) + 레일 (스윕)"""
    C = Q
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(C[:, [0, 2]], axis=0), axis=1))]
    if s[-1] < 1: return
    for d in np.arange(0.5, s[-1], STD['post_gap']):
        x = np.interp(d, s, C[:, 0]); y = np.interp(d, s, C[:, 1]); z = np.interp(d, s, C[:, 2])
        st.instance('post', 'steel', 0, x, y, z, 0.0, 0.1, h, 0.1)
    # 윗 난간대는 L1 (멀리서도 선으로 보임), 나머지 레일은 L0. 불투명 판은 쓰지 않음 (멀리서 벽처럼 보였음)
    sweep(st, 'steel', 1, C + [0, h - 0.05, 0], [(-0.05, -0.05), (0.05, -0.05), (0.05, 0.05), (-0.05, 0.05)])
    for v in ((0.15, h * 0.5) if ped else (h * 0.55,)):
        sweep(st, 'steel', 0, C + [0, v, 0], [(-0.03, -0.04), (0.03, -0.04), (0.03, 0.04), (-0.03, 0.04)])


def piers(st, F, form, foot, env, spines, yfun, th, gd, water_u, gl_tree, ground_links, log, fixed=None, exact=None, centers=None, shared=None):
    """경간 표준값으로 나눈 자리에 교각 (아래 땅 위 차로는 피함), 양 끝 땅에 닿는 곳에 교대"""
    span = STD['box_span'] if form == 'box' else STD['psci_span']
    npier = 0; dropped = 0; copings = shared if shared is not None else []; mine = []
    envu = env if not env.is_empty else foot
    for sp in (spines[:1] if form == 'box' else spines):   # 박스(한강) 교: 교각 줄은 주축 하나로 (가로선이 전폭을 덮음 — 축마다 세우면 몰림)
        L = sp.length
        C = np.asarray(sp.coords)
        if form == 'rcslab' or L < 12: continue
        # 아래 여유(상판 아래 − 땅) 를 1 m 마다
        ss = np.arange(0, L, 1.0)
        pts = np.array([sp.interpolate(s).coords[0] for s in ss])
        under = yfun(pts[:, 0], pts[:, 1]) - 0.03 - th - gd
        clr = under - H(pts[:, 0], pts[:, 1])
        high = clr > 1.0
        if not high.any(): continue
        a, b = ss[np.argmax(high)], ss[len(high) - 1 - np.argmax(high[::-1])]
        # 교대 (끝이 땅에 닿는 곳만)
        for s0, sg in ((a, 1), (b, -1)):
            if s0 <= 1 or s0 >= L - 1:
                if clr[min(len(clr) - 1, int(s0))] > 3: continue   # 축 끝이 공중 = 다른 구간으로 이어짐
            cross = cross_seg(sp, s0, foot)
            if cross is None: continue
            (x0, z0), (x1, z1) = cross
            cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
            w = math.hypot(x1 - x0, z1 - z0)
            yt = float(yfun(np.array([cx]), np.array([cz]))[0]) - 0.03 - th
            yb = float(H(cx, cz)[0]) - 1.0
            if yt - yb < 0.5: continue
            yaw = math.atan2(z1 - z0, x1 - x0)
            box(st, 'conc', 1, [cx, (yt + yb) / 2, cz], [w, yt - yb, 1.2], yaw)
            F.inf('abutment')
        if exact is not None and sp is spines[0]:
            # 같은 다리의 다른 묶음 (상·하행) 이 이미 세운 교각 줄을 이 축에 비춤 → 같은 자리 (몰림 없음)
            st_list = sorted(v for v in exact if a + 3 < v < b - 3)
            shifts = (0,)
        elif fixed and sp is spines[0]:
            # 항공 신축이음 = 교각 (자료), 이음 사이는 표준 경간 40 m 로 나눔 (inferred)
            js = sorted(v for v in fixed if a + 5 < v < b - 5)
            marks = [a] + js + [b]
            st_list = []
            for u, v in zip(marks[:-1], marks[1:]):
                n2 = max(1, int(round((v - u) / 40.0)))
                st_list += [u + (v - u) * q / n2 for q in range(1, n2)]
            st_list += js
            shifts = (0,)
        else:
            n = max(1, int(round((b - a) / span)))
            st_list = [a + k * (b - a) / n for k in range(1, n)]
            shifts = (0, 2, -2, 4, -4, 6, -6, 8, -8, 10, -10)
        for s0 in sorted(st_list):
            placed = False
            for sh in shifts:
                s = s0 + sh
                cross = cross_seg(sp, s, envu)
                if cross is None: FAIL['nocross'] += 1; continue
                (x0, z0), (x1, z1) = cross
                cl_ = LineString([(x0, z0), (x1, z1)])
                if any(c_.distance(cl_) < 8 for c_ in mine): FAIL['mine'] += 1; placed = True; break
                near_ = [c_ for c_ in copings if c_.distance(cl_) < 12]
                if near_ and sh == shifts[0]:
                    # 같은 다리 다른 묶음의 교각 줄에 맞춤: 그 가로선 가운데를 이 축에 비춘 자리로
                    s = sp.project(near_[0].centroid)
                    cross = cross_seg(sp, s, envu)
                    if cross is None: placed = True; break
                    (x0, z0), (x1, z1) = cross
                    cl_ = LineString([(x0, z0), (x1, z1)])
                    if any(c_.distance(cl_) < 8 for c_ in mine): placed = True; break
                w = math.hypot(x1 - x0, z1 - z0)
                ncol = 1 if w < 13 else max(2, int(math.ceil(w / 11)))
                cols = []
                for c in range(ncol):
                    t = 0.5 if ncol == 1 else 0.12 + 0.76 * c / (ncol - 1)
                    cols.append((x0 + (x1 - x0) * t, z0 + (z1 - z0) * t))
                inwater = water_u is not None and any(water_u.contains(Point(c)) for c in cols)
                if not inwater and gl_tree is not None:
                    bad = False
                    for c in cols:
                        for j in gl_tree.query(Point(c).buffer(2.2)):
                            if ground_links[j].distance(Point(c)) < 2.2: bad = True
                    if bad: continue
                cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
                ytop = float(yfun(np.array([cx]), np.array([cz]))[0]) - 0.03 - th - gd
                yaw = math.atan2(z1 - z0, x1 - x0)
                gnd = float(H(cx, cz)[0])
                if ytop - gnd < 2.0: FAIL['low'] += 1; break
                ch = STD['coping_h']
                # 받침 (L0)
                box(st, 'steel', 0, [cx, ytop - STD['bearing'] / 2, cz], [w * 0.85, STD['bearing'], 0.6], yaw)
                box(st, 'conc', 1, [cx, ytop - ch / 2 - STD['bearing'], cz], [w * 0.92, ch, STD['coping_w']], yaw)
                # 기둥: 물속은 굵은 원기둥 (Ø2.8 m, 9 m 간격, 물 밑 3 m 까지), 땅은 표준 기둥 — 형식 inferred
                if inwater:
                    ncw = max(2, int(math.ceil(w / 9)))
                    cols = [(x0 + (x1 - x0) * (0.08 + 0.84 * c / (ncw - 1)), z0 + (z1 - z0) * (0.08 + 0.84 * c / (ncw - 1))) for c in range(ncw)]
                r = 1.4 if inwater else (STD['col_r'] if ncol > 1 or w < 9 else STD['col_r_big'])
                for (px, pz) in cols:
                    g = float(H(px, pz)[0])
                    y0 = (min(g, ytop - 30) - 3.0) if inwater else g - 2.0
                    y1 = ytop - ch - STD['bearing']
                    if y1 - y0 < 1: continue
                    st.instance('col', 'conc', 1, px, y0, pz, yaw, r, y1 - y0, r)
                npier += 1; placed = True; copings.append(cl_); mine.append(cl_)
                if centers is not None: centers.append((cx, cz))
                break
            if not placed: dropped += 1
    F.d['piers'] = npier
    if dropped: F.d['piersDropped'] = dropped


def cross_seg(sp, s, poly):
    """축 위 s 자리의 가로선이 poly 와 만나는 (축 점을 지나는) 선분"""
    s = max(0.5, min(sp.length - 0.5, s))
    p = np.array(sp.interpolate(s).coords[0]); q = np.array(sp.interpolate(min(sp.length, s + 1)).coords[0]); o = np.array(sp.interpolate(max(0, s - 1)).coords[0])
    t = q - o; t /= np.linalg.norm(t) or 1
    nrm = np.array([t[1], -t[0]])
    L = LineString([p - nrm * 80, p + nrm * 80]).intersection(poly)
    best = None; pieces = []
    for g in getattr(L, 'geoms', [L]):
        if g.geom_type != 'LineString' or g.length < 1: continue
        pieces.append(g)
        if g.distance(Point(p)) < 0.5: best = g
    if best is None:
        # 축이 두 상판 사이 틈에 있으면: 축에서 30 m 안 조각들을 끝에서 끝까지 (코핑이 양쪽 상판을 함께 받침)
        near = [g for g in pieces if g.distance(Point(p)) < 60]
        if not near: return None
        pts = np.vstack([np.asarray(g.coords) for g in near])
        u = (pts - p) @ nrm
        return pts[np.argmin(u)], pts[np.argmax(u)]
    c = np.asarray(best.coords)
    return c[0], c[-1]



# ════════════════════════════════════════ 지하차도·터널 (정밀도로지도 A3 RoadType 4/2): U형 옹벽 램프 + 덮인 구간 박스 + 입구 머리벽
def portals(st, els, c5_tn, win, feats, log):
    a3 = [e for e in els if e['lay'] == 'A3' and e['attr'].get('RoadType') in ('2', '4')]
    secs = []
    for e in a3:
        p = poly_of(e)
        if p is None or p.area < 1: continue
        secs.append(dict(e=e, p=p, P=np.vstack(e['parts']), type=e['attr']['RoadType']))
    if not secs: return
    n = len(secs); par = list(range(n))
    def f(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    tree = STRtree([s_['p'] for s_ in secs])
    for i, s_ in enumerate(secs):
        for j in tree.query(s_['p'].buffer(0.5)):
            if j > i:
                c = s_['p'].buffer(0.5).intersection(secs[j]['p'].buffer(0.5))
                if c.is_empty: continue
                c = c.representative_point()
                if abs(zs_at(s_, c.x, c.y) - zs_at(secs[j], c.x, c.y)) < 1.5: par[f(i)] = f(j)
    groups = defaultdict(list)
    for i in range(n): groups[f(i)].append(secs[i])
    a2 = [e for e in els if e['lay'] == 'A2']
    c3 = [e for e in els if e['lay'] == 'C3']
    for gi, G in enumerate(groups.values()):
        U = unary_union([s_['p'] for s_ in G])
        if not sbox(*win).contains(U.centroid) or U.area < 30: continue
        typ = 'tunnel' if Counter(s_['type'] for s_ in G).most_common(1)[0][0] == '2' else 'underpass'
        rep = rep_of(U)
        pts = [s_['P'] for s_ in G]
        for e in a2:
            for P in e['parts']:
                ins = shapely.contains_xy(U.buffer(0.3), P[:, 0], P[:, 2])
                if ins.sum() >= 2:
                    Q = P[ins]; ok = np.array([abs(Q[k, 1] - zs_near(G, Q[k, 0], Q[k, 2])) < 2.0 for k in range(len(Q))])
                    if ok.any(): pts.append(Q[ok])
        Pz = np.vstack(pts)
        lin = LinearNDInterpolator(Pz[:, [0, 2]], Pz[:, 1] - DATUM); near = NearestNDInterpolator(Pz[:, [0, 2]], Pz[:, 1] - DATUM)
        def yfun(x, z, lin=lin, near=near):
            x = np.atleast_1d(x); z = np.atleast_1d(z); v = lin(x, z); m = np.isnan(v)
            if m.any(): v[m] = near(x[m], z[m])
            return v
        # 측벽선 (C3 Type 8) 과 방호벽 (3) 으로 바깥 넓힘
        foot = U
        for e in c3:
            if e['attr'].get('Type', '').lstrip('0') not in ('8', '3'): continue
            for P in e['parts']:
                if len(P) < 2: continue
                m = shapely.contains_xy(U.buffer(1.5), P[:, 0], P[:, 2]) & (np.abs(P[:, 1] - DATUM - yfun(P[:, 0], P[:, 2])) < 1.5)
                if m.sum() >= 2: foot = foot.union(LineString(P[m][:, [0, 2]]).buffer(0.25, cap_style=2))
        foot = foot.buffer(1.0, join_style=2).buffer(-1.0, join_style=2).simplify(0.3)   # 측벽선 덧붙임의 톱니를 펴고 줄임
        # 1:5,000 터널 높이·폭
        clear, nm = None, ''
        for tp, ta in c5_tn:
            if tp.intersects(foot):
                h_ = float(ta.get('HEIG') or 0)
                if 3.5 < h_ < 9: clear = h_
                nm = ta.get('NAME', '').strip() or nm
        F = Feat(typ, nm, foot, id=f'P{gi}', rep=rep)
        if rep: F.d['skipped'] = 'replica'; feats.append(F.d); continue
        if clear is None: clear = 6.0 if typ == 'tunnel' else 4.8; F.inf('clearance')
        F.d['clearance'] = clear
        slab_t = 0.8 if typ == 'underpass' else 1.0
        cover = clear + slab_t + 0.3       # 덮개 위 흙 0.3 m 이상이면 덮인 구간
        # 5 m 격자로 깊이 → 덮인 / 열린 면
        bx0, bz0, bx1, bz1 = foot.bounds
        gx, gz = np.meshgrid(np.arange(bx0, bx1 + 2.5, 2.5), np.arange(bz0, bz1 + 2.5, 2.5))
        gx, gz = gx.ravel(), gz.ravel()
        ins = shapely.contains_xy(foot, gx, gz)
        dep = H(gx, gz) - yfun(gx, gz)
        cov_pts = [Point(x_, z_).buffer(1.8, cap_style=3) for x_, z_, d_, i_ in zip(gx, gz, dep, ins) if i_ and d_ > cover]
        covered = unary_union(cov_pts).buffer(1.0).buffer(-1.5).intersection(foot) if cov_pts else Polygon()
        covered = MultiPolygon([g for g in getattr(covered, 'geoms', [covered]) if g.geom_type == 'Polygon' and g.area > 30]) if not covered.is_empty else covered
        opened = foot.difference(covered) if not covered.is_empty else foot
        # 노면 밑 판 (hd-roads 노면 아래, 열린 곳 램프 바닥이 땅보다 낮아 보이게)
        slab(st, 'asph', None, None, 1, foot, yfun, 0.0, top_off=-0.03, sides=False)
        # 측벽: 바깥 둘레를 따라 (열린 곳 = 땅 + 1.0 m 난간벽까지, 덮인 곳 = 천장까지)
        for g in getattr(foot, 'geoms', [foot]):
            R = densify(np.asarray(g.exterior.coords), 3.0)
            yr = yfun(R[:, 0], R[:, 1]); hr = H(R[:, 0], R[:, 1])
            incov = shapely.contains_xy(covered.buffer(0.5), R[:, 0], R[:, 1]) if not covered.is_empty else np.zeros(len(R), bool)
            # 덮인 곳 벽 윗끝은 땅 − 0.3 m 를 넘지 않게 (얕은 덮개에서 언덕 위로 튀어나오지 않음, 단 천장 밑면까지는 늘 닿음)
            top = np.where(incov, np.minimum(yr + clear + slab_t, np.maximum(hr - 0.3, yr + clear)), np.maximum(hr, yr) + 1.0)
            need = (hr - yr > 0.3) | incov
            for r in np.split(np.arange(len(R)), np.where(np.diff(need.astype(int)) != 0)[0] + 1):
                if need[r[0]] and len(r) >= 2:
                    # 고리가 반시계면 바깥 = 진행 오른쪽 → face −1 (frames 는 왼쪽)
                    wall(st, 'tunnel', 1, R[r], top[r], yr[r] - 0.3, 0.5, face=-1 if g.exterior.is_ccw else 1)
        if not covered.is_empty:
            # 천장 (덮인 구간): 밑면 = 노면 + clear
            slab(st, 'tunnel', 'tunnel', 'tunnel', 1, covered, yfun, slab_t, top_off=clear + slab_t)
            # 입구 머리벽: 덮인 면과 열린 면의 경계 — 천장 위에서 땅 + 1 m 까지
            edge = covered.boundary.intersection(opened.buffer(0.6))
            for ln in getattr(edge, 'geoms', [edge]):
                if ln.geom_type != 'LineString' or ln.length < 2: continue
                C = densify(np.asarray(ln.coords), 1.0)
                yb = yfun(C[:, 0], C[:, 1]) + clear + slab_t
                yt = np.maximum(H(C[:, 0], C[:, 1]) + 1.0, yb + 0.5)
                wall(st, 'tunnel', 1, C, yt, yb - slab_t, 0.6, face=1)
            F.d['portals'] = 1
        # 땅 열기: 열린 램프 중 땅이 노면보다 0.3 m 넘게 높은 곳 + 벽 두께 (지형 셰이더가 버림)
        if not opened.is_empty:
            ncut = 0
            for g in getattr(opened.buffer(0.8, join_style=2), 'geoms', [opened.buffer(0.8, join_style=2)]):
                if g.area < 10: continue
                st.cut(np.asarray(shapely.simplify(g, 0.2).exterior.coords)[:-1]); ncut += 1
            F.d['cuts'] = ncut
        F.d['openArea'] = round(opened.area); F.d['coveredArea'] = round(covered.area) if not covered.is_empty else 0
        F.inf('wall-height', 'parapet-1.0m')
        feats.append(F.d)
        log.append(f"{typ} {F.d['id']} {nm or '-'} open={F.d['openArea']} covered={F.d['coveredArea']} clear={clear}")


# ════════════════════════════════════════ 보행 육교 (서울시 육교 CSV + 1:5,000 A006)
def footbridges(st, win, c5_fb, els, feats, log):
    rows = list(csv.reader(open('C:/VeniceWeb/data/seoul/src/seoul-open/서울시 육교 공간정보.csv', encoding='cp949')))[1:]
    KX = 111320 * math.cos(37.5025 * math.pi / 180); KZ = 110574
    def ll(s):
        v = np.array([[float(a) for a in p.split()] for p in re.findall(r'[-\d.]+ [-\d.]+', s)])
        return np.c_[(v[:, 0] - 127.115) * KX, -(v[:, 1] - 37.5025) * KZ]
    links = [ll(r[4]) for r in rows if r[0] == 'LINK' and r[4]]
    x0, z0, x1, z1 = win
    links = [L for L in links if L[:, 0].max() > x0 - 50 and L[:, 0].min() < x1 + 50 and L[:, 1].max() > z0 - 50 and L[:, 1].min() < z1 + 50]
    if not links: return
    # 차도 높이 (HD 차로 링크) — 육교 밑 형하고 기준
    a2 = np.vstack([P for e in els if e['lay'] == 'A2' for P in e['parts']])
    kd = cKDTree(a2[:, [0, 2]])
    used = set()
    for fi, (fp, fa) in enumerate(c5_fb):
        if not sbox(*win).contains(fp.centroid): continue
        deck_lines = []
        for k, L in enumerate(links):
            ls = LineString(L)
            if ls.intersects(fp.buffer(1.5)): deck_lines.append(k)
        rep = rep_of(fp)
        F = Feat('footbridge', fa.get('NAME', '').strip(), fp, id=f'FB{fi}', rep=rep)
        if rep: F.d['skipped'] = 'replica'; feats.append(F.d); continue
        heig = float(fa.get('HEIG') or 0) or None
        widt = float(fa.get('WIDT') or 0) or None
        clear = heig if heig and 3.5 < heig < 7 else STD['fb_clear']
        if not heig: F.inf('clearance')
        # 상판 높이: 면 안 차로 높이 최대 (없으면 땅) + 형하고 + 거더 깊이
        R = densify(np.asarray(fp.exterior.coords), 2.0)
        inner = np.array([p for p in np.asarray(shapely.segmentize(fp, 2).exterior.coords)])
        dd, ii = kd.query(inner, distance_upper_bound=6)
        road = [a2[i, 1] - DATUM for d, i in zip(dd, ii) if np.isfinite(d)]
        g = H(inner[:, 0], inner[:, 1])
        base = max(max(road) if road else -1e9, float(np.nanmax(g)))
        ytop = base + clear + STD['fb_depth']
        F.d['deckY'] = round(ytop, 2)
        # 상판 = 1:5,000 면 그대로 (폭 = 자료)
        slab(st, 'walk', 'steelU', 'steelU', 1, fp, lambda x, z: np.full(np.shape(x), ytop), STD['fb_depth'], top_off=0.0)
        # 난간 (긴 두 변) — 면 둘레 전체에 (계단 이음 자리는 아래에서 뺌)
        ring = densify(np.asarray(fp.exterior.coords), 2.0)
        # 계단: CSV 링크 중 면 밖으로 나가는 부분 = 계단·경사로 (끝 노드 = 땅)
        stairs = 0; gaps = []
        for k in deck_lines:
            ls = LineString(links[k])
            out = ls.difference(fp.buffer(0.3))
            for g2 in getattr(out, 'geoms', [out]):
                if g2.is_empty or g2.length < 3: continue
                C = np.asarray(g2.coords)
                # 면에 닿은 끝이 위
                if Point(C[-1]).distance(fp) < Point(C[0]).distance(fp): C = C[::-1]
                gaps.append(Point(C[0]))
                stair(st, C, ytop, widt)
                stairs += 1
        F.d['stairs'] = stairs
        if stairs == 0: F.inf('no-stairs-in-data')
        F.inf('form', 'stair-geometry')
        inn = np.array([min((gp.distance(Point(p)) for gp in gaps), default=99) > 2.0 for p in ring])
        for r in np.split(np.arange(len(ring)), np.where(np.diff(inn.astype(int)) != 0)[0] + 1):
            if inn[r[0]] and len(r) >= 2:
                C = ring[r]; rail(st, np.c_[C[:, 0], np.full(len(C), ytop), C[:, 1]], STD['ped_rail_h'], ped=True)
        # 기둥: 면 긴 축 양 끝 안쪽 2 m 와 30 m 마다
        mrr = fp.minimum_rotated_rectangle
        c = np.asarray(mrr.exterior.coords)[:4]
        e1, e2 = c[1] - c[0], c[2] - c[1]
        ax, w = (e1, np.linalg.norm(e2)) if np.linalg.norm(e1) > np.linalg.norm(e2) else (e2, np.linalg.norm(e1))
        Lx = np.linalg.norm(ax); ad = ax / Lx; cen = c.mean(0)
        nspan = max(1, int(math.ceil((Lx - 4) / 30)))
        for k in range(nspan + 1):
            p = cen + ad * (-(Lx / 2 - 2) + (Lx - 4) * k / nspan)
            # 차로 위면 2 m 씩 옆으로
            gy = float(H(p[0], p[1])[0])
            d, _ = kd.query(p)
            if d < 2.0 and 0 < k < nspan: continue
            st.instance('col', 'steelU', 1, p[0], gy - 1.0, p[1], 0, 0.35, ytop - STD['fb_depth'] - gy + 1.0, 0.35)
        F.inf('columns')
        feats.append(F.d)
        log.append(f"footbridge {F.d['id']} {F.d['name'] or '-'} y={ytop:.1f} clear={clear} stairs={stairs}")


def stair(st, C, ytop, widt):
    """계단: C 위끝(상판)→아래끝(땅) 선. 단 0.15/0.30 m, 3 m 마다 참 (표준). 길이가 모자라면 단을 가파르게 (inferred)"""
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))]
    L = s[-1]
    yb = float(H(C[-1, 0], C[-1, 1])[0])
    rise = ytop - yb
    if rise < 0.3: return
    nst = int(round(rise / STD['step_h']))
    w = 2.4
    d = min(STD['step_d'], L / max(nst, 1))
    for k in range(nst):
        t0 = k * d; t1 = t0 + d
        if t1 > L: break
        xm = np.interp((t0 + t1) / 2, s, C[:, 0]); zm = np.interp((t0 + t1) / 2, s, C[:, 1])
        dx = np.interp(t1, s, C[:, 0]) - np.interp(t0, s, C[:, 0]); dz = np.interp(t1, s, C[:, 1]) - np.interp(t0, s, C[:, 1])
        yaw = math.atan2(dz, dx)
        y = ytop - (k + 1) * rise / nst
        box(st, 'conc', 0 if k % 4 else 1, [xm, y - 0.2 + rise / nst / 2, zm], [d, 0.4 + 0.0, w], yaw)
    # 계단 옆 난간
    for sg in (1, -1):
        N = frames(np.c_[C[:, 0], np.zeros(len(C)), C[:, 1]])
        D = densify(np.c_[C[:, 0] + N[:, 0] * sg * w / 2, C[:, 1] + N[:, 1] * sg * w / 2], 1.0)
        sd = np.r_[0, np.cumsum(np.linalg.norm(np.diff(D, axis=0), axis=1))]
        y = ytop - np.clip(sd / max(nst * d, 0.1), 0, 1) * rise
        rail(st, np.c_[D[:, 0], y, D[:, 1]], STD['ped_rail_h'], ped=True)


# ════════════════════════════════════════ 옹벽 (1:5,000 F003)
def retaining(st, c5_rw, win, feats, log):
    n = 0; km = 0
    for k, (L, a) in enumerate(c5_rw):
        if not sbox(*win).contains(L.interpolate(0.5, normalized=True)): continue
        C = densify(np.asarray(L.coords), 4.0)
        if len(C) < 2: continue
        N = frames(np.c_[C[:, 0], np.zeros(len(C)), C[:, 1]])
        hl = H(C[:, 0] + N[:, 0] * 3, C[:, 1] + N[:, 1] * 3)
        hr = H(C[:, 0] - N[:, 0] * 3, C[:, 1] - N[:, 1] * 3)
        diff = uniform_filter1d(hl - hr, 5, mode='nearest')
        face = 1 if np.median(diff) < 0 else -1   # 낮은 쪽이 앞
        hi = np.maximum(hl, hr); lo = np.minimum(hl, hr)
        h = np.clip(hi - lo, 1.0, 15.0)
        top = uniform_filter1d(lo + h + 0.1, 5, mode='nearest'); bot = lo - 0.5
        rep = rep_of(L)
        if rep: continue
        mat = 'stone' if a['DIVI'] == 'SJD002' else 'conc'
        wall(st, mat, 1, C, top, bot, 0.4, face=face)
        n += 1; km += L.length
    feats.append(dict(kind='retaining', count=n, km=round(km / 1000, 2), inferred=['height-from-dtm', 'material-code']))
    log.append(f'retaining walls {n} ({km / 1000:.2f} km)')


# ════════════════════════════════════════ 하천 (1:5,000 E001 실폭면, E002 중심선)
_HAN = {}
X_WEIR = -1780.0   # 잠실수중보 x (지도) — osm-weirs.json 의 '잠실수중보' 로 덮어씀 (아래 _weir)
def _weir():
    f = WORK + '/osm-weirs.json'
    if os.path.exists(f):
        # OSM 에 이름 붙은 잠실수중보가 없음: 잠실대교 (1:5,000) 500 m 안에서 한강을 가로지르는 waterway=weir 선 (2026-12-12 pbf, 이름 없음 1 개)
        jd = [Polygon(g[0], g[1:]).centroid for k, g, a in c5k('N3A_A0070000') if k == 'poly' and a['NAME'].strip() == '잠실대교']
        for w in json.load(open(f, encoding='utf8')):
            if not isinstance(w['xz'][0], list): continue
            c = np.mean(w['xz'], axis=0)
            if '잠실' in w.get('name', '') or (jd and Point(c).distance(jd[0]) < 500 and w['kind'] == 'weir'):
                return float(c[0])
    return X_WEIR


def han_level(x=None):
    """한강 수면 (y = EL − datum): 한강홍수통제소 실시간 해발수위 (han-levels.json) 를 관측소 다리 x 로 이어 씀.
       잠실수중보 아래 = 하류 관측소들 사이 선형, 위 = 광진교. 자료가 없으면 예전 추정 (면 안 땅 p10)."""
    if not _HAN:
        f = WORK + '/han-levels.json'
        xw = _weir(); _HAN['xw'] = xw
        if os.path.exists(f):
            J = json.load(open(f, encoding='utf8'))
            br = {a['NAME'].strip(): Polygon(g[0], g[1:]).centroid.x for k, g, a in c5k('N3A_A0070000') if k == 'poly' and a['NAME'].strip()}
            dn = sorted((br[s_.get('xz_from', s_['name'])], s_['el'] - DATUM) for s_ in J['stations'] if s_['pool'] == 'down' and s_.get('xz_from', s_['name']) in br)
            up = [(br[s_['name']], s_['el'] - DATUM) for s_ in J['stations'] if s_['pool'] == 'up' and s_['name'] in br]
            _HAN['dn'] = dn; _HAN['up'] = up
        else:
            _HAN['dn'] = [(0.0, -27.45)]; _HAN['up'] = [(0.0, -26.47)]
    xs = np.atleast_1d(np.asarray(x if x is not None else 0.0, float))
    dn, up, xw = _HAN['dn'], _HAN['up'], _HAN['xw']
    yd = np.interp(xs, [p[0] for p in dn], [p[1] for p in dn])
    yu = np.interp(xs, [p[0] for p in up], [p[1] for p in up]) if up else yd
    out = np.where(xs >= xw, yu, yd)
    return float(out[0]) if np.ndim(x) == 0 or x is None else out


_FZ = {}


def frozen_level():
    if 'z' not in _FZ:
        f = WORK + '/water_level.npz'
        _FZ['z'] = dict(np.load(f)) if os.path.exists(f) else None
    return _FZ['z']


def frozen_y(x, z, fallback):
    """고정 수면 격자 (지형 타일 마디, 5 m) 가까운 마디 값, 없으면 fallback"""
    Z = frozen_level(); x = np.atleast_1d(np.asarray(x, float)); z = np.atleast_1d(np.asarray(z, float))
    out = np.asarray(fallback(x, z), float).copy()
    tx = np.floor(x / 1000).astype(int); tz = np.floor(z / 1000).astype(int)
    for k in set(zip(tx.tolist(), tz.tolist())):
        T = Z.get(f'{k[0]}_{k[1]}')
        if T is None: continue
        m = (tx == k[0]) & (tz == k[1])
        i = np.clip(np.round((x[m] - k[0] * 1000) / 5).astype(int), 0, 200); j = np.clip(np.round((z[m] - k[1] * 1000) / 5).astype(int), 0, 200)
        v = T[j, i]
        # 마디가 물 밖(NaN)이면 둘레 3×3 에서
        bad = np.isnan(v)
        if bad.any():
            for di in (-1, 0, 1):
                for dj in (-1, 0, 1):
                    vv = T[np.clip(j + dj, 0, 200), np.clip(i + di, 0, 200)]
                    v = np.where(np.isnan(v), vv, v)
        o = out[m]; out[m] = np.where(np.isnan(v), o, v)
    return out


def rivers(st, water_u, c5_rc, win, feats, log):
    if water_u is None: return
    W = MultiPolygon([g for g in getattr(water_u, 'geoms', [water_u]) if g.intersects(sbox(*win))]) if water_u.geom_type == 'MultiPolygon' else (water_u if water_u.intersects(sbox(*win)) else Polygon())
    if W.is_empty: return
    # 한강은 하나의 높이, 나머지는 중심선을 따라 매끈하고 하류로 내려가는 수면
    out = []
    for g in getattr(W, 'geoms', [W]):
        if g.area < 30: continue
        inner = shapely.segmentize(g, 5) if g.area < 3e6 else g.intersection(sbox(*win).buffer(100))
        if inner.geom_type != 'Polygon': inner = max(getattr(inner, 'geoms', [inner]), key=lambda q: q.area)
        cs = np.asarray(inner.exterior.coords)
        # 하천 중심선 (실폭 중심선, 이 면 안)
        cl = [L for L, a in c5_rc if L.intersects(g)]
        is_han = any(a.get('NAME', '').strip() == '한강' for L, a in c5_rc if L.intersects(g))
        # 면 안 땅 (지형 세션의 물 높이 = GLO-30 수면) 을 5 m 격자로
        bx0, bz0, bx1, bz1 = (g if g.area < 3e6 else g.intersection(sbox(*win).buffer(100))).bounds
        gx, gz = np.meshgrid(np.arange(bx0, bx1, 5.0), np.arange(bz0, bz1, 5.0))
        gx, gz = gx.ravel(), gz.ravel()
        m = shapely.contains_xy(g.buffer(-2) if g.buffer(-2).area > 0 else g, gx, gz)
        gx, gz = gx[m], gz[m]
        if len(gx) < 3: gx, gz = cs[:, 0], cs[:, 1]
        gh = H(gx, gz)
        if is_han or g.area > 2e5:
            if is_han:
                yfun = lambda x, z: han_level(np.atleast_1d(np.asarray(x, float)))
            else:
                lvl = float(np.nanpercentile(gh, 50))
                yfun = lambda x, z, lvl=lvl: np.full(np.shape(x), lvl)
            nm = '한강' if is_han else ''
        else:
            ml = unary_union([L.intersection(g.buffer(5)) for L in cl]) if cl else None
            if ml is not None and ml.geom_type == 'MultiLineString': ml = linemerge(ml)
            if ml is None or ml.is_empty:
                lvl = float(np.nanpercentile(gh, 50))
                yfun = lambda x, z, lvl=lvl: np.full(np.shape(x), lvl)
            else:
                lines = [l for l in getattr(ml, 'geoms', [ml]) if l.geom_type == 'LineString']
                spine = max(lines, key=lambda l: l.length)
                ss = np.arange(0, spine.length + 5, 5.0)
                sp = np.array([spine.interpolate(s_).coords[0] for s_ in ss])
                kd = cKDTree(np.c_[gx, gz])
                prof = []
                for p_ in sp:
                    idx = kd.query_ball_point(p_, 25)
                    prof.append(np.nanpercentile(gh[idx], 50) if idx else np.nan)
                prof = np.array(prof)
                ok = ~np.isnan(prof)
                prof = np.interp(ss, ss[ok], prof[ok]) if ok.any() else np.zeros_like(ss)
                prof = uniform_filter1d(prof, 21, mode='nearest')
                if prof[0] < prof[-1]: prof = np.minimum.accumulate(prof[::-1])[::-1]
                else: prof = np.minimum.accumulate(prof)
                skd = cKDTree(sp)
                def yfun(x, z, skd=skd, prof=prof):
                    _, i = skd.query(np.c_[np.atleast_1d(x), np.atleast_1d(z)]); return prof[i]
            nm = Counter(a.get('NAME', '').strip() for L, a in c5_rc if L.intersects(g) and a.get('NAME', '').strip()).most_common(1)
            nm = nm[0][0] if nm else ''
        # 고정 수면 (waterlevel.py, 지형이 하천 바닥을 낮추기 전 높이) 이 있으면 그것 — 지형이 바뀌어도 수면은 그대로
        if frozen_level() is not None and not is_han:   # 한강은 관측소 수위 그대로 (지류 마디 값과 섞지 않음)
            yfun = lambda x, z, f0=yfun: frozen_y(x, z, f0)
        gw = g.intersection(sbox(*win))   # 블록 안만 (높이 함수는 면 전체로 정했으므로 블록 경계에 턱 없음)
        if gw.is_empty: continue
        # 물가 거리 → 0 (물가) .. 1 (깊은 곳): 한강 25 m, 하천 6 m 에서 다 짙어짐 (색은 렌더 수면 재질이 정함)
        bnd = g.boundary; dfull = 25.0 if is_han else 6.0
        afun = lambda x, z, bnd=bnd, dfull=dfull: np.clip(shapely.distance(shapely.points(np.c_[x, z]), bnd) / dfull, 0, 1)
        slab(st, 'water', None, None, 1, gw, yfun, 0.0, step=8.0, sides=False, grid=50.0, afun=afun)
        # 땅이 수면보다 높은 곳 (지형 세션에 보고)
        y = yfun(cs[:, 0], cs[:, 1])
        hy = gh - yfun(gx, gz)
        # 호안: 물가 바깥 1.6 m 띠 (석축 블록, 땅 위 2 cm) — 형식 inferred
        band = g.buffer(1.6, join_style=2).difference(water_u).intersection(sbox(*win))
        slab(st, 'stone', None, None, 1, band, lambda x, z: np.maximum(H(x, z), yfun(x, z) + 0.05) + 0.02, 0.0, step=3.0, sides=False)
        out.append(dict(kind='river', name=nm, area=round(g.area), level=[round(float(np.min(y)), 2), round(float(np.max(y)), 2)],
                        groundAboveWater_p90=round(float(np.nanpercentile(hy, 90)), 2), groundAbove_frac=round(float(np.mean(hy > 0.1)), 3),
                        inferred=['revetment-form'], bbox=[round(v, 1) for v in g.bounds]))
    feats.extend(out)
    for o in out: log.append(f"river {o['name'] or '-'} {o['area']} m2 level {o['level']} ground>water p90 {o['groundAboveWater_p90']} frac {o['groundAbove_frac']}")


# ════════════════════════════════════════ 쓰기
MAGIC = b'SSTR'


def write_tiles(st, out):
    os.makedirs(out, exist_ok=True)
    import glob as _g
    for f_ in _g.glob(os.path.join(out, '*.bin')): os.remove(f_)   # 낡은 타일 지움 (index 에 없는 것)
    tiles = sorted(set(st.mesh) | set(st.inst) | set(st.cuts))
    idx = {}
    for t in tiles:
        meta = dict(v=2, q=0.02, t=list(t), meshes=[], inst=[])
        blobs = []; off = 0
        for (mat, lod, cell), rec in sorted(st.mesh[t].items()):
            P, I, n = rec[0], rec[1], rec[2]
            A = np.concatenate(rec[3]) if len(rec) > 3 and rec[3] else None
            Vf = np.vstack(P)
            # 2 cm 양자화: x, z = uint16 (타일 안 0..1000 m), y = int16 (±655 m)
            Q = np.c_[np.clip(np.round(Vf[:, 0] / 0.02), 0, 65535), np.round(Vf[:, 1] / 0.02), np.clip(np.round(Vf[:, 2] / 0.02), 0, 65535)]
            V = np.empty((len(Q), 3), '<u2'); V[:, 0] = Q[:, 0]; V[:, 2] = Q[:, 2]; V[:, 1] = Q[:, 1].astype('<i2').view('<u2')
            T = np.vstack(I).astype('<u2' if len(V) < 65536 else '<u4')
            Ab = (np.clip(np.round(A * 255), 0, 255).astype('u1').tobytes() if A is not None and len(A) == len(V) else b'')
            pad = (-(V.nbytes + T.nbytes + len(Ab))) % 4
            rec_ = dict(m=mat, l=lod, c=cell, n=len(V), t=len(T), o=off, i=T.itemsize)
            if Ab: rec_['a'] = 1   # 정점마다 uint8 하나 (삼각형 뒤)
            meta['meshes'].append(rec_)
            blobs += [V.tobytes(), T.tobytes(), Ab, b'\0' * pad]; off += V.nbytes + T.nbytes + len(Ab) + pad
        for (proto, mat, lod), rows in sorted(st.inst[t].items()):
            A = np.array(rows, '<f4')
            meta['inst'].append(dict(p=proto, m=mat, l=lod, n=len(A), o=off))
            blobs.append(A.tobytes()); off += A.nbytes
        if st.cuts.get(t): meta['cuts'] = st.cuts[t]
        j = json.dumps(meta, ensure_ascii=False, separators=(',', ':')).encode('utf8')
        j += b' ' * ((4 - (len(j) + 8) % 4) % 4)
        raw = MAGIC + struct.pack('<I', len(j)) + j + b''.join(blobs)
        gz = gzip.compress(raw, 9)
        key = f'{t[0]}_{t[1]}'
        open(os.path.join(out, key + '.bin'), 'wb').write(gz)
        idx[key] = [len(gz), sum(m['t'] for m in meta['meshes']), sum(m['n'] for m in meta['inst'])]
    return idx


def main():
    out = sys.argv[1]
    wins = []
    for w in sys.argv[2:]:
        wins.append((w, WIN[w]) if w in WIN else (w, tuple(map(float, w.split(',')))))
    load_replicas()
    t0 = time.time()
    c5_br = [(Polygon(g[0], g[1:]).buffer(0), a) for k, g, a in c5k('N3A_A0070000') if k == 'poly']
    c5_tn = [(Polygon(g[0], g[1:]).buffer(0), a) for k, g, a in c5k('N3A_A0110020') if k == 'poly']
    c5_fb = [(Polygon(g[0], g[1:]).buffer(0), a) for k, g, a in c5k('N3A_A0063321') if k == 'poly']
    c5_rw = [(LineString(P), a) for k, g, a in c5k('N3L_F0030000') for P in g if len(P) >= 2]
    c5_rc = [(LineString(P), a) for k, g, a in c5k('N3L_E0020000') for P in g if len(P) >= 2 and a['SCLS'] == 'E0022115']
    # 수면 = 젖은 물길 (실폭하천 ∩ 환경부 토지피복 711·712, wet.py) — 둔치·제방 비탈에는 물을 그리지 않음 (메인 2026-12-12)
    wpolys = [g for g, _ in pickle.load(open(WORK + '/wet_water.pkl', 'rb'))]
    st = Store(); feats = []; log = []
    for nm, win in wins:
        sub = f'{WORK}/sub_{nm}.pkl'
        els = pickle.load(open(sub, 'rb')) if os.path.exists(sub) else clip_els(pickle.load(open('C:/VeniceWeb/data/seoul/hdroads-work/elements.pkl', 'rb')), win)
        box_ = sbox(*win).buffer(300)
        wu = unary_union([p for p in wpolys if p.intersects(box_)])
        wu = None if wu.is_empty else wu
        bridges(st, els, [b for b in c5_br if b[0].intersects(box_)], wu, win, feats, log)
        portals(st, els, [t for t in c5_tn if t[0].intersects(box_)], win, feats, log)
        footbridges(st, win, [b for b in c5_fb if b[0].intersects(box_)], els, feats, log)
        retaining(st, [r for r in c5_rw if r[0].intersects(box_)], win, feats, log)
        rivers(st, wu, [r for r in c5_rc if r[0].intersects(box_)], win, feats, log)
    idx = write_tiles(st, out)
    index = dict(version=1, builtAt=time.strftime('%Y-%m-%dT%H:%M:%S'), datum=DATUM, tile=TILE, cell=CELL,
                 windows={nm: list(w) for nm, w in wins}, tiles=idx, feats=feats,
                 src='국토지리정보원 정밀도로지도 (노면 Z·구조물 구간·방호시설) · 1:5,000 연속수치지도 (교량·육교·옹벽·하천) · 서울시 육교 공간정보 (OA-21210) — 가공한 기하만, scripts/seoul/structures/build.py')
    json.dump(index, open(os.path.join(out, 'index.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=0)
    print('\n'.join(log))
    print(f'{len(idx)} tiles, {sum(v[0] for v in idx.values()) / 1e3:.0f} KB, {time.time() - t0:.0f} s')


if __name__ == '__main__':
    main()
