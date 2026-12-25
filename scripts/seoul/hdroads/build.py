# 정밀도로지도 → 서울 HD 도로 타일 (public/seoul-hdroads 형식, 1 km)
#  1) 세트 겹침 정리 (요소 단위, 새 갱신일이 이김)  2) 노면선 레코드를 run 으로 잇기 (점선 위상 연속)
#  3) 높이: 공용 땅 H 위 (구조물 = A3 구조 구간 또는 |HD Z − datum − H| > 0.8 m 만 HD Z)
#  4) 차도 바닥 = 차로 링크 × 좌우 선 폭 띠 합 + 닫기 − 섬  5) B3: 횡단보도 줄, 화살표 글리프  6) 타일 쓰기
# 사용: python -I build.py <elements.pkl> <out dir> [--bbox x0,z0,x1,z1] [--circle cx,cz,r] [--jobs N]
import sys, os, pickle, math, json, gzip, struct, time, collections, argparse
import numpy as np
from scipy.spatial import cKDTree
import shapely
import shapely.ops
from shapely.geometry import Polygon, LineString, box
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from common import WORK, GROUND, style_of, style_key, cumlen, resample

TILE = 1000
GRP_PRIO = {'gu': 2, 'road': 2, 'special': 1}
DECK_E = 0.85     # A3 교량·고가 안에서 이만큼 넘게 땅보다 높으면 다리 노면 (클라이언트 deckLift 가 e 0.85..1.85 에서 부드럽게 올림)
STRUCT_DY = 2.5   # A3 구조 구간 밖에서 HD 노면이 땅에서 이만큼 넘게 벗어나면 구조물 (복제 핵심 잇는 띠의 1–2 m 차는 땅을 따름)


def is_sky_outlier(rt, rr, ex, ib):
    """NGII HD Z 이상치(일반 지면 도로가 공중 +45 m 등으로 기록된 오류) 판정.
    실제 심층 지하터널(e < 0)과 실제 고가·한강교량(A3 안 ≤ 42 m, RoadType 3/5 ≤ 45 m)은 보존."""
    ex = np.asarray(ex, float)
    ib = np.asarray(ib, bool)
    if rt in ('3', '5'):
        return ex > 45.0
    if rr == '9':
        return (~ib) & (ex > 6.0)
    return np.where(ib, ex > 42.0, ex > 14.0)


# ───────────────────────── 땅 높이 (public/seoul-ground 형식 읽기)
class Ground:
    def __init__(self, d=GROUND):
        self.d = d
        ix = json.load(open(f'{d}/index.json', encoding='utf8'))
        self.datum = ix['datum']
        self.cache = collections.OrderedDict()
        self.cache_max = 64        # 5 m 타일 1 장 ≈ 160 KB — 넘으면 오래된 것부터 버림

    def tile(self, i, j):
        k = (i, j)
        if k in self.cache:
            self.cache.move_to_end(k)
        else:
            while len(self.cache) >= self.cache_max:
                self.cache.popitem(last=False)
            p = f'{self.d}/{i}_{j}.bin'
            if not os.path.exists(p):
                self.cache[k] = None
            else:
                raw = gzip.decompress(open(p, 'rb').read())
                _, _, n, step, ox, oz, base, q, _ = struct.unpack_from('<IHHfiiffI', raw, 0)
                dd = np.frombuffer(raw, '<i2', n * n, 32).reshape(n, n).astype(np.int64)
                v = np.cumsum(np.c_[np.cumsum(dd[:, 0])[:, None], dd[:, 1:]], axis=1)
                self.cache[k] = (ox, oz, n, step, (base + v * q).astype(np.float32))
        return self.cache[k]

    def H(self, x, z):
        x = np.asarray(x, float); z = np.asarray(z, float)
        out = np.full(x.shape, np.nan)
        ti = np.floor(x / TILE).astype(int); tj = np.floor(z / TILE).astype(int)
        for (i, j) in set(zip(ti.ravel().tolist(), tj.ravel().tolist())):
            t = self.tile(i, j)
            m = (ti == i) & (tj == j)
            if t is None:
                continue
            ox, oz, n, st, h = t
            fx = np.clip((x[m] - ox) / st, 0, n - 1.0001); fz = np.clip((z[m] - oz) / st, 0, n - 1.0001)
            a = fx.astype(int); b = fz.astype(int); u = fx - a; v = fz - b
            out[m] = (h[b, a] * (1 - u) + h[b, a + 1] * u) * (1 - v) + (h[b + 1, a] * (1 - u) + h[b + 1, a + 1] * u) * v
        return out


# ───────────────────────── 요소 정리
def owner(e):
    return e['set'] + '/' + e['sec']


def rank(e):
    return (e['date'], GRP_PRIO.get(e['grp'], 0), owner(e))


def split_parts(E):
    out = []
    for e in E:
        if len(e['parts']) == 1:
            out.append(e)
        else:
            for k, p in enumerate(e['parts']):
                d = dict(e); d['parts'] = [p]; d['id'] = f"{e['id']}#{k}"; out.append(d)
    return out


def sample_lines(L, step=1.0):
    S, I, T = [], [], []
    for i, e in enumerate(L):
        xy = e['parts'][0][:, [0, 2]]
        s, t = resample(xy, step)
        S.append(s); I.append(np.full(len(s), i)); T.append(t)
    return np.vstack(S), np.concatenate(I), np.concatenate(T)


def dedupe_lines(L, cls, tol=0.3, frac=0.7, minpiece=1.0, rank_fn=None, any_owner=False, dbl_tol=None, no_trim=None, kind_fn=None):
    """다른 주인(세트/구간)의 같은 종류 선과 tol 안에서 겹치면 새 것이 이김. 덜 겹치면 겹친 구간만 잘라 냄
    any_owner: 같은 주인끼리도 (한 자리에 두 Kind 로 겹쳐 그린 같은 색 선 — 실선이 점선을, 긴 것이 짧은 것을 이김)"""
    rank_fn = rank_fn or rank
    if not L:
        return L, dict(drop=0, trim=0)
    S, I, T = sample_lines(L)
    C = np.array([str(cls(e)) for e in L]); R = [rank_fn(e) for e in L]; O = np.array([owner(e) for e in L])
    order = sorted(range(len(L)), key=lambda k: R[k]); RK = np.empty(len(L), np.int64); RK[order] = np.arange(len(L))
    # 표본(1 m) ↔ 다른 선의 촘촘한 표본(0.2 m): 점-점 1 m 표본끼리는 선을 따라 0.5 m 어긋나면 0.18 m 떨어진 겹친 기록도 놓침 (2026-12-12 양재 중복 41)
    D, DI, _ = sample_lines(L, 0.2)
    cov = np.zeros(len(S), bool)
    # dbl_tol: 두 기록이 모두 겹선(Type x2x)이면 이 거리까지 같은 선 — HD 가 한 겹선을 두 '겹선' 기록으로 0.27 m 떨어뜨려 넣은 곳 (버스 504, 양재 2026-12-12)
    DB = np.array([e['attr'].get('Type', '   ')[1:2] == '2' for e in L])
    cov_same = np.zeros(len(S), bool); KD = np.array([kind_fn(e) for e in L]) if kind_fn else None
    nb = cKDTree(D).query_ball_point(S, max(tol, dbl_tol or 0), return_sorted=False)
    for k, lst in enumerate(nb):
        ea = I[k]
        for m in lst:
            eb = DI[m]
            if eb != ea and RK[eb] > RK[ea] and C[eb] == C[ea] and (any_owner or O[eb] != O[ea]):
                if dbl_tol and not (DB[ea] and DB[eb]) and np.hypot(*(D[m] - S[k])) > tol:
                    continue
                cov[k] = True
                if KD is None or KD[eb] == KD[ea]:
                    cov_same[k] = True
                    break
    out = []; nd = nt = 0
    starts = np.r_[0, np.flatnonzero(np.diff(I)) + 1]
    ends = np.r_[starts[1:], len(I)]
    for i, e in enumerate(L):
        s0, s1 = starts[i], ends[i]
        c = cov[s0:s1].copy()
        # 3 m 보다 짧게 덮인 곳은 이음매(앞뒤 레코드가 끝에서 살짝 겹침) — 무시
        k = 0
        while k < len(c):
            if c[k]:
                m = k
                while m + 1 < len(c) and c[m + 1]:
                    m += 1
                # 기록 끝에 닿은 1 표본 = 이음매 (무시), 가운데는 2 표본까지 = 얕게 엇갈리는 선 (무시). 그보다 길면 겹침 → 잘라 냄 (예전 4 표본: 3–4 m 겹침이 남았음)
                if m - k + 1 < (2 if (k == 0 or m == len(c) - 1) else 3):
                    c[k:m + 1] = False
                k = m + 1
            else:
                k += 1
        if not c.any():
            out.append(e); continue
        if c.mean() >= frac:
            nd += 1; continue
        if no_trim is not None and no_trim(e):   # 교차로 유도선(525)은 서로 얕게 엇갈림 — 거의 다 덮일 때만 버리고 자르지는 않음
            out.append(e); continue
        if KD is not None:   # 자르기는 같은 Kind 끼리만: 다른 Kind 같은 색 선(섬 531 과 중앙선 501 등)은 거의 다 덮일 때 버리기만 (잘라 낸 틈, 감사 TOPO −8133,2179)
            c = c & cov_same[s0:s1]
            if not c.any():
                out.append(e); continue
        # 덮이지 않은 구간만 남김 (표본 사이 경계는 반 칸)
        t = T[s0:s1]; P = e['parts'][0]; d = cumlen(P[:, [0, 2]])
        keep = ~c; k = 0; n = len(c); pieces = []
        while k < n:
            if not keep[k]:
                k += 1; continue
            m = k
            while m + 1 < n and keep[m + 1]:
                m += 1
            ta = t[k] if k == 0 else (t[k - 1] + t[k]) / 2
            tb = t[m] if m == n - 1 else (t[m] + t[m + 1]) / 2
            if k == 0: ta = 0.0
            if m == n - 1: tb = d[-1]
            if tb - ta >= minpiece:
                pieces.append(cut_line(P, d, ta, tb))
            k = m + 1
        nt += 1
        for q, pp in enumerate(pieces):
            ne = dict(e); ne['parts'] = [pp]; ne['id'] = f"{e['id']}~{q}"; ne['trim'] = True; out.append(ne)
    return out, dict(drop=nd, trim=nt)


def merge_double_pairs(E, lo=0.18, hi=0.36, frac=0.7):
    """HD 가 한 겹선을 '겹선' 기록 둘로 0.27 m 떨어뜨려 넣은 곳 (양재 버스 504): 같은 Type 겹선 두 기록이 서로 표본 frac 넘게 lo–hi 거리에
    나란하면 한 기록으로 (가운데 선). 고르는 쪽이 구간마다 바뀌어 사슬이 0.25 m 씩 옆으로 뛰던 것을 없앰. 반환 (새 목록, 합친 수)"""
    D = [i for i, e in enumerate(E) if e['attr'].get('Type', '   ')[1:2] == '2' and len(e['parts']) == 1 and len(e['parts'][0]) >= 2]
    if len(D) < 2:
        return E, 0
    samp = {i: resample(E[i]['parts'][0][:, [0, 2]], 1.0)[0] for i in D}
    S = np.vstack([samp[i] for i in D]); SI = np.concatenate([np.full(len(samp[i]), i) for i in D])
    T = cKDTree(S)
    used = set(); out = []; merged = 0
    for i in D:
        if i in used:
            continue
        s = samp[i]; cnt = collections.Counter()
        for k, lst in enumerate(T.query_ball_point(s, hi)):
            for m in lst:
                j = SI[m]
                if j != i and j not in used and E[j]['attr'].get('Type') == E[i]['attr'].get('Type') and np.hypot(*(S[m] - s[k])) >= lo:
                    cnt[j] += 1
        best = next(((j, c) for j, c in cnt.most_common(1)), None)
        if not best or best[1] < frac * len(s) or best[1] < frac * len(samp[best[0]]):
            continue
        j = best[0]
        Pi = E[i]['parts'][0]; Pj = E[j]['parts'][0]
        _, nn = cKDTree(Pj[:, [0, 2]]).query(Pi[:, [0, 2]])
        # 가운데: i 의 꼭짓점마다 j 선 위 가장 가까운 점과의 가운데 (j 를 촘촘히)
        dj = resample(Pj[:, [0, 2]], 0.1)[0]; _, q = cKDTree(dj).query(Pi[:, [0, 2]])
        mid = Pi.copy(); mid[:, 0] = (Pi[:, 0] + dj[q, 0]) / 2; mid[:, 2] = (Pi[:, 2] + dj[q, 1]) / 2
        ne = dict(E[i]); ne['parts'] = [mid]; ne['id'] = E[i]['id']; ne['merged_with'] = E[j]['id']
        out.append(ne); used.add(i); used.add(j); merged += 1
    keep = [e for k, e in enumerate(E) if k not in used]
    return keep + out, merged


def cut_line(P, d, ta, tb):
    inside = (d > ta) & (d < tb)
    def at(t):
        return np.array([np.interp(t, d, P[:, c]) for c in range(3)])
    return np.vstack([at(ta), P[inside], at(tb)])


def dedupe_points(E, cls, tol):
    if not E:
        return E, 0
    X = np.array([e['parts'][0].mean(axis=0)[[0, 2]] for e in E])
    C = [cls(e) for e in E]; R = [rank(e) for e in E]; O = [owner(e) for e in E]
    drop = set()
    for a, b in cKDTree(X).query_pairs(tol):
        if O[a] == O[b] or C[a] != C[b]:
            continue
        drop.add(a if R[b] > R[a] else b)
    return [e for i, e in enumerate(E) if i not in drop], len(drop)


# ───────────────────────── run 잇기
def chain_runs(L, speed_of):
    """같은 모양(스타일)·같은 Kind 레코드 끝이 0.25 m 안에서 방향이 이어지면 한 run"""
    groups = collections.defaultdict(list)
    for e in L:
        a = e['attr']; sp = speed_of(e)
        st = style_of(a.get('Type', ''), a.get('Kind', ''), sp, e.get('side'))
        if st is None:
            continue
        P = e['parts'][0]
        if len(P) < 2 or cumlen(P[:, [0, 2]])[-1] < 0.05:
            continue
        groups[(style_key(st), a.get('Kind'))].append((e, st))
    # 다른 모양 같은 색 선 표본 — 틈(0.25–3 m) 을 잇기 전에 그 틈을 다른 선이 채우는지 봄 (실선-점선 토막-실선: 차량 출입구 등, 양재 515 7 곳)
    allS, allK = [], []
    for gk, its in groups.items():
        for e_, st_ in its:
            q = resample(e_['parts'][0][:, [0, 2]], 1.0)[0]; allS.append(q); allK.extend([(gk, st_['c'])] * len(q))
    KS_all = cKDTree(np.vstack(allS)) if allS else None
    runs = []
    for key, items in groups.items():
        P = [it[0]['parts'][0] for it in items]
        n = len(P)
        oneway_dir = items[0][1]['d1'] != items[0][1]['d2']
        ends = np.array([[p[0, 0], p[0, 2]] for p in P] + [[p[-1, 0], p[-1, 2]] for p in P])
        def tan(p, at_end):
            xy = p[:, [0, 2]]
            v = xy[-1] - xy[-2] if at_end else xy[1] - xy[0]
            return v / (np.linalg.norm(v) + 1e-9)
        # 끝점 짝: (i 끝, j 시작) 이어짐 — 방향이 반대로 그려진 레코드는 뒤집어 맞춤
        cand = []
        for a, b in cKDTree(ends).query_pairs(3.0):
            ia, sa = a % n, a >= n   # sa True = 끝점
            ib, sb = b % n, b >= n
            if ia == ib:
                continue
            if oneway_dir and sa == sb:      # 실선+점선 겹선: 방향이 맞춰져 있으니 끝→시작만 (뒤집으면 실선 쪽이 바뀜)
                continue
            ta = tan(P[ia], sa) * (1 if sa else -1)    # a 에서 밖으로 나가는 방향
            tb = tan(P[ib], sb) * (1 if sb else -1)
            c = -float(ta @ tb)                         # 이어지면 서로 반대 방향
            dd = float(np.linalg.norm(ends[a] - ends[b]))
            if dd <= 0.25:
                if c > 0.8:
                    cand.append((dd, -c, a, b))
            elif c > 0.98:
                # 0.25–3 m 틈: 구간·세트 이음매 — 앞 선의 연장 위(옆 어긋남 < 0.15 m)에서 곧게 이어질 때만 잇는다
                v = ends[b] - ends[a]
                lat = abs(float(v[0] * ta[1] - v[1] * ta[0]))
                mid = (ends[a] + ends[b]) / 2; col = items[0][1]['c']
                filled = KS_all is not None and any(allK[k][0] != key and allK[k][1] == col for k in KS_all.query_ball_point(mid, 0.2))
                # 다른 세트(기록 id 앞 5 자) 끼리는 측량이 0.2–0.3 m 어긋남 → 0.35 m 까지 이음 (틈보다 작은 꺾임이 나음, 양재 515 2026-12-12)
                lat_max = 0.35 if items[ia][0]['id'][:5] != items[ib][0]['id'][:5] else 0.15
                if lat < lat_max and not filled:
                    cand.append((dd, -c, a, b))   # 앞으로 틈(v·ta > 0) 또는 겹침(< 0: 세트 이음매에서 두 기록이 1–3 m 겹침 → 잇고 겹친 머리를 잘라 냄)
        cand.sort()
        link = {}
        for _, _, a, b in cand:
            if a in link or b in link:
                continue
            link[a] = b; link[b] = a
        seen = [False] * n
        for s in range(n):
            if seen[s]:
                continue
            # 사슬 처음 찾기: s 에서 시작 쪽으로 거슬러 감
            cur, cur_start = s, True          # cur 의 '시작' 끝에서 바깥으로
            guard = 0
            while guard < n:
                ep = cur + (0 if cur_start else n)
                if ep not in link:
                    break
                o = link[ep]; oi, oend = o % n, o >= n
                if oi == s:
                    break
                # oi 에 o 로 들어감 → 계속 거슬러 나갈 곳은 oi 의 다른 끝: o 가 끝점이면 시작 (2026-12-12 고침: 예전 'not oend' 는
                #  앞 레코드가 번호가 뒤일 때 가운데 레코드를 통째로 빠뜨렸음 — 양재 점선 503 52 곳)
                cur, cur_start = oi, oend
                guard += 1
            # 앞으로 걸으며 모음 (cur 를 cur_start 반대쪽으로 지남)
            seq = []; i, fwd = cur, cur_start
            while not seen[i]:
                seen[i] = True
                seq.append((i, fwd))
                ep = i + (n if fwd else 0)
                if ep not in link:
                    break
                o = link[ep]; i, fwd = o % n, not (o >= n)
            pts = []; ids = []; idr = []; slen = 0.0
            for i, f in seq:
                p = P[i] if f else P[i][::-1]
                if pts:
                    q = pts[-1]
                    tv = q[-1, [0, 2]] - q[-2, [0, 2]] if len(q) >= 2 else p[-1, [0, 2]] - p[0, [0, 2]]
                    tv = tv / (np.linalg.norm(tv) + 1e-9)
                    ov = -float((p[0, [0, 2]] - q[-1, [0, 2]]) @ tv)      # > 0: 새 기록 머리가 앞 기록 끝보다 뒤 (겹침)
                    if ov > 0.25:
                        dp = cumlen(p[:, [0, 2]])
                        if dp[-1] > ov + 0.3:
                            p = cut_line(p, dp, ov, dp[-1])
                    gap = float(np.hypot(*(q[-1][[0, 2]] - p[0][[0, 2]])))
                    if gap < 0.25:
                        p = p[1:]          # 맞닿은 끝: 겹친 꼭짓점 하나 뺌 (틈을 이은 곳은 그대로 둠)
                    else:
                        slen += gap
                L_ = float(cumlen(np.vstack([pts[-1][-1:], p])[:, [0, 2]])[-1]) if pts else float(cumlen(p[:, [0, 2]])[-1])
                idr.append((items[i][0]['id'], round(slen, 2), round(slen + L_, 2), items[i][0].get('basis', '')))   # 이 기록이 run 안에서 차지하는 s 구간 + 판정 근거 (감사 hide ids 용)
                slen += L_
                pts.append(p)
                ids.append(items[i][0]['id'])
            e0, st0 = items[seq[0][0]]
            runs.append(dict(pts=np.vstack(pts), st=st0, kind=key[1], ids=ids, idr=idr, closed=False,
                             date=max(items[i][0]['date'] for i, _ in seq), grp=e0['grp']))
    return runs


# ───────────────────────── 높이
def heights(G, xyz, struct_polys):
    """꼭짓점마다 (y 지도, 구조물?) — 구조물이 아니면 런타임 H 를 씀"""
    x, Y, z = xyz[:, 0], xyz[:, 1], xyz[:, 2]
    h = G.H(x, z)
    yd = Y - G.datum
    s = np.abs(yd - h) > STRUCT_DY
    return yd, s


def _mask_ribbons(left, right, mask):
    """연속된 True 칸 구간마다 2 m 사각형 수십 개 대신 단일 리본 다각형 1 개 생성 (30–40× 적은 다각형, 동일 형상)"""
    idx = np.flatnonzero(mask)
    if not len(idx):
        return []
    out = []
    k0 = 0; n = len(idx)
    while k0 < n:
        k1 = k0
        while k1 + 1 < n and idx[k1 + 1] == idx[k1] + 1:
            k1 += 1
        a, b = int(idx[k0]), int(idx[k1]) + 1
        ring = np.vstack([left[a:b + 1], right[a:b + 1][::-1], left[a:a + 1]])
        p = Polygon(ring)
        out.append(p if p.is_valid else shapely.make_valid(p))
        k0 = k1 + 1
    return out


# ───────────────────────── 차도 바닥
def lane_strips(A2, lines_xy, G, ramp=None, bridge=None):
    """차로 링크 2 m 마다 좌·우 가장 가까운 노면선 거리 → 연속 리본 다각형을 높이 층별로:
    땅, 다리·고가 바닥(2.5D 층 분리용 deck_chunks 포함), 지하(버림), 램프. deck_pts = (x, z, Z−datum)"""
    S = np.vstack([r for r in lines_xy]) if lines_xy else np.zeros((0, 2))
    T = cKDTree(S) if len(S) else None
    ground = []; deck = []; deck_chunks = []; widths = []; dpts = []; under = []; rampq = []; rpts = []
    for e in A2:
        P3 = e['parts'][0]
        xy = P3[:, [0, 2]]
        dl = cumlen(xy)
        if dl[-1] < 0.5:
            continue
        p, tt = resample(xy, 2.0)
        if len(p) < 2:
            continue
        Zs = np.interp(tt, dl, P3[:, 1]) - G.datum
        H_p = G.H(p[:, 0], p[:, 1])
        ex = Zs - H_p
        tv = np.gradient(p, axis=0); tv /= np.linalg.norm(tv, axis=1)[:, None] + 1e-9
        nv = np.c_[tv[:, 1], -tv[:, 0]]   # 진행 방향 왼쪽 (x 동, z 남)
        L = np.full(len(p), np.nan); Rr = np.full(len(p), np.nan)
        if T is not None:
            nb = T.query_ball_point(p, 2.7)
            for k, idx in enumerate(nb):
                if not idx:
                    continue
                q = S[idx] - p[k]
                lat = q @ nv[k]; al = q @ tv[k]
                m = np.abs(al) < 1.2
                lp = lat[m & (lat > 0.6)]; rp = -lat[m & (lat < -0.6)]
                if len(lp): L[k] = lp.min()
                if len(rp): Rr[k] = rp.min()
        attr = e['attr']
        rt = attr.get('RoadType', ''); rr = attr.get('RoadRank', '')
        dflt = 1.5
        L = np.where(np.isnan(L), np.where(np.isnan(Rr), dflt, Rr), L)
        Rr = np.where(np.isnan(Rr), L, Rr)
        L = np.clip(L, 0.9, 2.6); Rr = np.clip(Rr, 0.9, 2.6)
        left = p + nv * L[:, None]; right = p - nv * Rr[:, None]
        widths.append(float(np.median(L + Rr)))
        em = np.nan_to_num((ex[:-1] + ex[1:]) / 2, nan=0.0)
        zm = (Zs[:-1] + Zs[1:]) / 2
        mid_ = (p[:-1] + p[1:]) / 2
        ib = shapely.contains_xy(bridge, mid_[:, 0], mid_[:, 1]) if bridge is not None else np.zeros(len(em), bool)
        it = shapely.contains_xy(ramp, mid_[:, 0], mid_[:, 1]) if ramp is not None else np.zeros(len(em), bool)
        # 하늘 도로 Z 이상치 제거: 이상치 칸은 지면(em=0)으로 내려 공중 다리 생성을 막음
        sky_bad = is_sky_outlier(rt, rr, em, ib)
        if sky_bad.any():
            em = np.where(sky_bad, 0.0, em)
        # 연속된 A3 지하차도(4)·터널(2) 구간마다 독립 판정: 실제로 -1.8 m 아래로 내려가는 지하 차로만 램프/지하로 분류.
        #  지하차도 지붕 위를 지나는 지면 교차로(예: 잠실역 사거리, DEM 미세 오차 -0.3 m)가 램프로 오인돼 지면 노면에 구멍이 뚫리던 버그 원천 차단
        rm = np.zeros(len(em), bool)
        if ramp is not None and it.any():
            k = 0; nq = len(em)
            while k < nq:
                if it[k]:
                    m = k
                    while m + 1 < nq and it[m + 1]:
                        m += 1
                    if (em[k:m + 1] < -1.8).any():
                        rm[k:m + 1] = (em[k:m + 1] < -0.6) & (em[k:m + 1] > -4.5) & ~sky_bad[k:m + 1]
                    k = m + 1
                else:
                    k += 1
            if rm.any():
                rampq.extend(_mask_ribbons(left, right, rm))
                for k in np.flatnonzero(rm):
                    rpts.append((p[k, 0], p[k, 1], Zs[k])); rpts.append((p[k + 1, 0], p[k + 1, 1], Zs[k + 1]))
        # 연속된 A3 교량 구간(ib)마다 독립적으로 다리 차로 판정
        blane_mask = np.zeros(len(em), bool)
        if ib.any():
            k = 0; nq = len(em)
            while k < nq:
                if ib[k]:
                    m = k
                    while m + 1 < nq and ib[m + 1]:
                        m += 1
                    if (em[k:m + 1] > DECK_E).any():
                        blane_mask[k:m + 1] = (em[k:m + 1] > -0.5) & ~sky_bad[k:m + 1]
                    k = m + 1
                else:
                    k += 1
        d_ = (blane_mask | ((em > 4.0) & ~sky_bad)) & ~rm
        # A3 경계에 걸친 칸만 개별 사각형으로 잘라 안 = 상판, 밖 = 땅 (칸 2 m 계단 없이 A3 선 그대로)
        cut_in, cut_out, cut_pts, cut_z = [], [], [], []
        if blane_mask.any() and bridge is not None:
            adj_bl = blane_mask.copy()
            adj_bl[:-1] |= blane_mask[1:]
            adj_bl[1:] |= blane_mask[:-1]
            cand_x = np.flatnonzero(adj_bl & ~rm & ~(em > 4.0) & ~sky_bad & (em > -0.5))
            rm_x = np.zeros(len(em), bool)
            if len(cand_x):
                cquads = shapely.polygons(np.stack([left[cand_x], left[cand_x + 1], right[cand_x + 1], right[cand_x]], axis=1))
                hit = shapely.intersects(cquads, bridge.boundary)
                for q_i, k in enumerate(cand_x[hit]):
                    qd = cquads[np.flatnonzero(hit)[q_i]]
                    qi = shapely.intersection(qd, bridge); qo = shapely.difference(qd, bridge)
                    if not qi.is_empty:
                        cut_in.append(qi)
                        cut_z.append(float(zm[k]))
                        cut_pts.append([(p[k, 0], p[k, 1], Zs[k]), (p[k + 1, 0], p[k + 1, 1], Zs[k + 1])])
                    if not qo.is_empty:
                        cut_out.append(qo)
                    dpts.append((p[k, 0], p[k, 1], Zs[k])); dpts.append((p[k + 1, 0], p[k + 1, 1], Zs[k + 1]))
                    rm_x[k] = True
                d_ = d_ & ~rm_x
        else:
            rm_x = np.zeros(len(em), bool)
        deck.extend(cut_in); ground.extend(cut_out)
        for qi, zc, pts_c in zip(cut_in, cut_z, cut_pts):
            deck_chunks.append((qi, zc, np.array(pts_c, float)))
        # 땅 차로 리본 (−4.5 m 까지)
        g_ = ~d_ & ~rm & ~rm_x & ~((it & (em < -2.5)) | (em < -4.5))
        if g_.any(): ground.extend(_mask_ribbons(left, right, g_))
        u_ = ((it & (em < -2.5)) | (em < -4.5)) & ~rm & ~rm_x
        if u_.any(): under.extend(_mask_ribbons(left, right, u_))
        if d_.any():
            idx_d = np.flatnonzero(d_)
            # 2.5D 층 분리용 ~10 m(5칸) 연속 리본 청크로 묶어 (면, 대표 Z, Z 점군) 저장
            k0 = 0
            while k0 < len(idx_d):
                k1 = k0 + 1
                while k1 < len(idx_d) and idx_d[k1] == idx_d[k1 - 1] + 1 and (k1 - k0) < 5:
                    k1 += 1
                sub = idx_d[k0:k1]
                a_i, b_i = int(sub[0]), int(sub[-1]) + 1
                ring = np.vstack([left[a_i:b_i + 1], right[a_i:b_i + 1][::-1], left[a_i:a_i + 1]])
                pc = Polygon(ring)
                if not pc.is_valid:
                    pc = shapely.make_valid(pc)
                pts_c = np.column_stack([p[a_i:b_i + 1, 0], p[a_i:b_i + 1, 1], Zs[a_i:b_i + 1]])
                dpts.extend(pts_c.tolist())
                if not pc.is_empty:
                    deck.append(pc)
                    deck_chunks.append((pc, float(np.median(zm[sub])), pts_c))
                k0 = k1
    lane_strips.deck_chunks = deck_chunks
    return ground, deck, widths, dpts, under, rampq, rpts


def _batch_line_buffers(items, default_r=0.45):
    """같은 반폭 선을 MultiLineString 으로 묶어 한 번에 buffer (개별 buffer 대비 5–10× 빠름)"""
    by_r = collections.defaultdict(list)
    for it_ in items:
        if isinstance(it_, tuple):
            xy, r_ = it_[0], it_[1]
        else:
            xy, r_ = it_, default_r
        if len(xy) >= 2:
            by_r[round(float(r_), 3)].append(xy)
    out = []
    for r_, lines in by_r.items():
        if lines:
            out.append(shapely.MultiLineString(lines).buffer(r_, cap_style='flat', quad_segs=2))
    return out


def cluster_deck_levels(deck_chunks, deck_lines, clip, GS=0.005):
    """2.5D 다층 교량·고가 분리: 평면이 겹치면서 높이 차 ≥ 2.2 m 인 상판 청크끼리 절대 같은 층으로 합치지 않음.
    충돌 없는 타일(~90%)은 단일 층 고속 경로. 반환: [(dk_poly, dpts_Nx3, lvl_deck_lines), ...]"""
    valid = []
    for poly, zc, pts in deck_chunks:
        p = P_(poly)
        if not p.is_empty and len(pts):
            valid.append((p, float(zc), pts))
    if not valid:
        return []
    n = len(valid)
    polys = [v[0] for v in valid]
    zs = np.array([v[1] for v in valid], float)
    bufs = [p.buffer(0.6, quad_segs=2) for p in polys]
    tree = shapely.STRtree(bufs)
    # 1) 충돌 검사: XY 0.6 m 이내 겹침 & |ΔZ| >= 2.2 m
    conflicts = []
    for i in range(n):
        for j in tree.query(bufs[i], predicate='intersects'):
            if j > i and abs(zs[i] - zs[j]) >= 2.2:
                conflicts.append((i, j))
    if not conflicts:
        # 단일 층 고속 경로
        dl_bufs = _batch_line_buffers(deck_lines, 0.35) if deck_lines else []
        dk = P_(P_(shapely.union_all(polys_only(polys + dl_bufs), grid_size=GS)).buffer(0.5, quad_segs=2).buffer(-0.5, quad_segs=2).intersection(clip, grid_size=GS))
        dk = shapely.simplify(dk, 0.03, preserve_topology=True)
        dpts = np.vstack([v[2] for v in valid])
        return [(dk, dpts, list(deck_lines))] if not dk.is_empty else []

    # 2) 다층 교차 타일: 높이 폭 ≤ 3.0 m 인 준평탄 패치로 먼저 묶음 (연속 램프가 8 m 높이 차를 전이적으로 잇지 않도록)
    par = list(range(n))
    zmin = zs.copy(); zmax = zs.copy()
    def find(a):
        while par[a] != a:
            par[a] = par[par[a]]; a = par[a]
        return a
    adj_pairs = []
    for i in range(n):
        for j in tree.query(bufs[i], predicate='intersects'):
            if j > i and abs(zs[i] - zs[j]) < 1.5:
                adj_pairs.append((abs(zs[i] - zs[j]), i, j))
    adj_pairs.sort()
    for _, i, j in adj_pairs:
        ri, rj = find(i), find(j)
        if ri == rj:
            continue
        nmin = min(zmin[ri], zmin[rj]); nmax = max(zmax[ri], zmax[rj])
        if nmax - nmin <= 3.0:
            par[rj] = ri; zmin[ri] = nmin; zmax[ri] = nmax
    groups = collections.defaultdict(list)
    for i in range(n):
        groups[find(i)].append(i)
    gids = list(groups.keys())
    g_map = {g: idx for idx, g in enumerate(gids)}
    m = len(gids)
    g_z = [float(np.mean(zs[groups[g]])) for g in gids]
    g_conf = [set() for _ in range(m)]
    for i, j in conflicts:
        gi, gj = g_map[find(i)], g_map[find(j)]
        if gi != gj:
            g_conf[gi].add(gj); g_conf[gj].add(gi)
    # 낮은 층부터 탐욕 그래프 색칠 (충돌 패치끼리 다른 층 배정)
    order = sorted(range(m), key=lambda k: g_z[k])
    g_layer = [-1] * m
    for gi in order:
        used = {g_layer[nb] for nb in g_conf[gi] if g_layer[nb] >= 0}
        lv = 0
        while lv in used:
            lv += 1
        g_layer[gi] = lv
    nlayers = max(g_layer) + 1
    layer_chunks = [[] for _ in range(nlayers)]
    for gi, lv in enumerate(g_layer):
        layer_chunks[lv].extend(groups[gids[gi]])
    layer_dpts = [np.vstack([valid[i][2] for i in idxs]) for idxs in layer_chunks]
    layer_trees = [cKDTree(pts[:, :2]) for pts in layer_dpts]
    layer_dlines = [[] for _ in range(nlayers)]
    for it_ in deck_lines:
        xy = it_[0]
        if len(xy) < 2:
            continue
        mid_xy = xy[len(xy) // 2]
        z_line = it_[2] if (isinstance(it_, tuple) and len(it_) >= 3 and it_[2] is not None and np.isfinite(it_[2])) else None
        best_lv = 0; best_score = 1e18
        for lv in range(nlayers):
            dd, kk = layer_trees[lv].query(mid_xy)
            dz = abs(layer_dpts[lv][kk, 2] - z_line) if z_line is not None else 0.0
            score = dd + dz * 4.0
            if score < best_score:
                best_score = score; best_lv = lv
        layer_dlines[best_lv].append(it_)
    levels = []
    for lv in range(nlayers):
        lpolys = [valid[i][0] for i in layer_chunks[lv]]
        dl_bufs = _batch_line_buffers(layer_dlines[lv], 0.35) if layer_dlines[lv] else []
        dk_l = P_(P_(shapely.union_all(polys_only(lpolys + dl_bufs), grid_size=GS)).buffer(0.5, quad_segs=2).buffer(-0.5, quad_segs=2).intersection(clip, grid_size=GS))
        dk_l = shapely.simplify(dk_l, 0.03, preserve_topology=True)
        if not dk_l.is_empty:
            levels.append((dk_l, layer_dpts[lv], layer_dlines[lv]))
    return levels


def polys_only(gs):
    """고친 기하 중 면만 (퇴화한 사각형이 선·점이 되면 GEOS 가 '섞인 차원' 으로 거부)"""
    out = []
    for g in gs:
        if g is None or g.is_empty:
            continue
        stack = [shapely.make_valid(g)]
        while stack:
            q = stack.pop()
            if q.geom_type == 'Polygon':
                if not q.is_empty: out.append(q)
            elif q.geom_type in ('MultiPolygon', 'GeometryCollection'):
                stack.extend(shapely.get_parts(q))
    return out


def P_(g):
    """겹침 결과에서 면만 남김 (snap rounding 으로 납작해진 조각은 선이 됨)"""
    ps = polys_only([g])
    return shapely.union_all(ps) if ps else shapely.Polygon()


def surface(A2, B2pts, B3polys, edge_lines, kerbs, clip, G, ramp=None, bridge=None, deck_lines=()):
    """edge_lines / deck_lines: xy 또는 (xy, 반폭[, z]) — 땅 / 다리 노면에 선 둘레를 더함"""
    polys, deckq, widths, dpts, underq, rampq, rpts = lane_strips(A2, B2pts, G, ramp, bridge)
    extra = list(B3polys) + _batch_line_buffers(edge_lines, 0.45)
    GS = 0.005   # 겹침 연산 격자 (snap rounding) — 1:5,000·HD 의 자잘한 위상 오류에도 GEOS 가 멈추지 않게
    g = P_(shapely.union_all(polys_only(polys + extra), grid_size=GS))
    g = g.buffer(3.0, join_style='round', quad_segs=4).buffer(-3.0, join_style='round', quad_segs=4)   # 상자·작은 틈 닫기
    # 섬: 닫힌 연석 고리(C3 Type 4) 중 차로 링크가 지나지 않는 것
    if kerbs:
        rings = shapely.polygonize([shapely.set_precision(LineString(k), GS) for k in kerbs if len(k) >= 2])
        lk = shapely.union_all([LineString(e['parts'][0][:, [0, 2]]) for e in A2]) if A2 else None
        holes = []
        for r in shapely.get_parts(rings):
            if r.area < 4 or r.area > 20000:
                continue
            if lk is not None and r.buffer(-0.3).intersects(lk):
                continue
            holes.append(r)
        if holes:
            g = P_(g.difference(shapely.union_all(polys_only(holes), grid_size=GS), grid_size=GS))
    g = P_(P_(g).intersection(clip, grid_size=GS))
    g = shapely.simplify(g, 0.03, preserve_topology=True)
    # 2.5D 다층 교량 분리
    deck_levels = cluster_deck_levels(getattr(lane_strips, 'deck_chunks', []), deck_lines, clip, GS=GS)
    surface.deck_levels = deck_levels
    dk = P_(shapely.union_all([lv[0] for lv in deck_levels], grid_size=GS)) if deck_levels else shapely.Polygon()
    ug = P_(P_(shapely.union_all(polys_only(underq), grid_size=GS)).buffer(1.0, quad_segs=2).intersection(clip, grid_size=GS)) if underq else shapely.Polygon()   # 지하차도·터널 차로 (+1 m): 그 위는 보도·좁은 길로 덮지 않음
    surface.under = ug
    surface.ramp = P_(P_(shapely.union_all(polys_only(rampq), grid_size=GS)).buffer(0.3, quad_segs=2).buffer(-0.3, quad_segs=2).intersection(clip, grid_size=GS)) if rampq else shapely.Polygon()
    surface.ramp_pts = np.array(rpts) if rpts else np.zeros((0, 3))
    return g, widths, dk, np.array(dpts) if dpts else np.zeros((0, 3))


def smooth_poly(geom, sigma=1.2, step=0.5):
    """다각형 가장자리를 매끈하게 (고리를 step 마다 다시 뽑고 고리를 따라 가우스 σ m 평균). 차로 띠(2 m 칸) 폭이 칸마다 달라
    연석이 지그재그로 출렁이던 것을 없앰 (메인 심사 2026-12-12). 곧은 변은 그대로, 모서리는 σ 정도 둥글어짐. 둘레가 짧은 고리는 그대로"""
    if geom is None or geom.is_empty:
        return geom
    n = max(1, int(round(3 * sigma / step)))
    w = np.exp(-0.5 * (np.arange(-n, n + 1) * step / sigma) ** 2); w /= w.sum()

    def ring(coords):
        xy = np.asarray(coords)[:, :2]
        if len(xy) < 4:
            return xy
        r, _ = resample(xy, step)
        if len(r) < 2 * n + 4:
            return xy
        r = r[:-1] if np.allclose(r[0], r[-1]) else r
        ext = np.vstack([r[-n:], r, r[:n]])
        sm = np.c_[np.convolve(ext[:, 0], w, 'valid'), np.convolve(ext[:, 1], w, 'valid')]
        return np.vstack([sm, sm[:1]])
    out = []
    for pg in shapely.get_parts(geom):
        if pg.geom_type != 'Polygon' or pg.is_empty:
            continue
        sh = ring(pg.exterior.coords)
        holes = [ring(h.coords) for h in pg.interiors]
        try:
            q = shapely.make_valid(Polygon(sh, [h for h in holes if len(h) >= 4]))
        except Exception:
            q = pg
        out.append(q)
    return P_(shapely.union_all(polys_only(out), grid_size=0.005)) if out else geom


def triangulate(g):
    if g.is_empty:
        return np.zeros((0, 2)), np.zeros((0, 3), int)
    tris = shapely.get_parts(shapely.constrained_delaunay_triangles(g))
    co = shapely.get_coordinates(tris).reshape(-1, 4, 2)[:, :3]
    flat = np.round(co.reshape(-1, 2) / 0.02).astype(np.int64)
    u, inv = np.unique(flat, axis=0, return_inverse=True)
    idx = inv.reshape(-1, 3)
    # 반시계(위에서 볼 때, x 동 z 남 → y 위 법선이 되도록) 정렬
    V = u * 0.02
    a, b, c = V[idx[:, 0]], V[idx[:, 1]], V[idx[:, 2]]
    cr = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    flip = cr > 0
    idx[flip] = idx[flip][:, [0, 2, 1]]
    return V, idx


# ───────────────────────── B3 노면표시
ARROW_KINDS = {'5371', '5372', '5373', '5374', '5379', '5381', '5382', '5383', '5391', '5392', '5431', '5432', '534', '544'}   # 534 자전거횡단도·544 오르막경사면: 감사 판정 2026-12-12
CROSS_KINDS = {'5321', '533'}   # 533 = 고원식 횡단보도 (감사 세션: 2012 매뉴얼 6장) — 줄은 532 와 같음, 턱 높이는 아직 안 함


def mark_frame(poly_xy, dir_hint):
    """둘레 상자 → (중심, 긴 축 단위 벡터, 길이, 폭); dir_hint 가 있으면 긴 축 방향을 진행 방향에 맞춤"""
    pg = Polygon(poly_xy)
    rr = shapely.minimum_rotated_rectangle(pg)
    c = np.asarray(shapely.get_coordinates(rr))[:4]
    e1 = c[1] - c[0]; e2 = c[2] - c[1]
    l1, l2 = np.linalg.norm(e1), np.linalg.norm(e2)
    if l1 >= l2:
        ax, L, W = e1 / (l1 + 1e-9), l1, l2
    else:
        ax, L, W = e2 / (l2 + 1e-9), l2, l1
    ctr = c.mean(axis=0)
    if dir_hint is not None and float(ax @ dir_hint) < 0:
        ax = -ax
    return ctr, ax, L, W


def link_dir_at(links, lid, p):
    e = links.get(lid)
    if e is None:
        return None
    xy = e['parts'][0][:, [0, 2]]
    k = int(np.argmin(np.hypot(*(xy - p).T)))
    k = min(k, len(xy) - 2)
    v = xy[k + 1] - xy[k]
    return v / (np.linalg.norm(v) + 1e-9)


def box_junction_stripes(xy):
    """정차금지지대(B3 Kind 524): 흰 테두리(폭 0.30 m) + 안쪽 45° 사선 빗금(폭 0.30 m, 간격 1.80 m)"""
    pg = shapely.make_valid(Polygon(xy))
    if pg.is_empty or pg.area < 4.0:
        return []
    out = []
    # 외곽 테두리 변 (단순화해 4~8개 깔끔한 선분)
    sp = shapely.simplify(pg, 0.15, preserve_topology=True)
    for part in shapely.get_parts(sp):
        if part.geom_type != 'Polygon':
            continue
        co = np.asarray(part.exterior.coords)
        for k in range(len(co) - 1):
            v = co[k + 1] - co[k]; L = float(np.linalg.norm(v))
            if L < 0.8:
                continue
            mid = (co[k] + co[k + 1]) / 2
            out.append(dict(x=float(mid[0]), z=float(mid[1]), a=math.atan2(v[1], v[0]), L=L, W=0.30, c=0))
    # 안쪽 45° 대각선 빗금
    inner = pg.buffer(-0.22)
    if not inner.is_empty:
        c, ax, _, _ = mark_frame(xy, None)
        cs = math.sqrt(0.5)
        diag = np.array([ax[0] * cs - ax[1] * cs, ax[0] * cs + ax[1] * cs])
        perp = np.array([-diag[1], diag[0]])
        proj = (xy - c) @ perp
        u0, u1 = float(proj.min()), float(proj.max())
        pitch = 1.80; sw = 0.30
        n = max(1, int(math.floor((u1 - u0) / pitch)))
        start = (u0 + u1) / 2 - (n - 1) / 2 * pitch
        for q in range(n):
            p0 = c + perp * (start + q * pitch)
            seg = inner.intersection(LineString([p0 - diag * 80, p0 + diag * 80]))
            if seg.is_empty:
                continue
            for ln in shapely.get_parts(seg):
                if ln.geom_type == 'LineString' and ln.length >= 0.6:
                    cc = np.asarray(ln.centroid.coords[0])
                    out.append(dict(x=float(cc[0]), z=float(cc[1]), a=math.atan2(diag[1], diag[0]), L=float(ln.length), W=sw, c=0))
    return out


# ───────────────────────── 타일 쓰기
MAGIC = 0x44524448   # 'HDRD'
VERSION = 2
XOFF = -150.0        # 타일 원점에서 −150 m 부터 2 cm (0..1310 m)
Q = 0.02
YNONE = -32768       # 높이 없음 = 런타임 땅 H


def qxz(v, o):
    return np.clip(np.round((v - o - XOFF) / Q), 0, 65535).astype('<u2')


def qy(yd, s=None):
    """HD 정표고 − datum (cm). 없으면 YNONE. (런타임: y = H + f(Z − H) — 땅에서 1 m 넘게 뜬 곳만 HD 높이로)"""
    yd = np.asarray(yd, float)
    out = np.where(np.isfinite(yd), np.clip(np.round(np.nan_to_num(yd) * 100), -32767, 32767), YNONE)
    return out.astype('<i2')


def write_tile(path, i, j, styles, pieces, V, Vy, Vs, idx, glyphs, stripes, ndeck=0):
    ox, oz = i * TILE, j * TILE
    b = bytearray()
    nV = sum(len(p['x']) for p in pieces)
    head = struct.pack('<IHHiiIIIIIII', MAGIC, VERSION, 0, i, j, len(pieces), nV, len(V), len(idx), len(glyphs), len(stripes), ndeck)   # 삼각형 끝 ndeck 개 = 다리·고가 바닥판
    b += head + b'\0' * (48 - len(head))
    def pad():
        while len(b) % 4:
            b.append(0)
    # runs: style u8, flags u8, n u16, phase f32
    for p in pieces:
        b += struct.pack('<BBHf', p['style'], p['flags'], len(p['x']), p['s0'])
    for p in pieces:
        b += qxz(p['x'], ox).tobytes() + qxz(p['z'], oz).tobytes() + qy(p['yd'], p['s']).tobytes()
    pad()
    if len(V):
        b += qxz(V[:, 0], ox).tobytes() + qxz(V[:, 1], oz).tobytes() + qy(Vy, Vs).tobytes()
        pad()
        b += idx.astype('<u4').tobytes()
    # glyphs: kind u16, x u16, z u16, ang u16, len u16 cm, wid u16 cm, y i16, pad
    for g in glyphs:
        b += struct.pack('<HHHHHHhH', g['k'], int(qxz(g['x'], ox)), int(qxz(g['z'], oz)), int(round((g['a'] % (2 * math.pi)) / (2 * math.pi) * 65535)),
                         int(min(65535, round(g['L'] * 100))), int(min(65535, round(g['W'] * 100))), int(qy(np.array([g['yd']]), np.array([g['s']]))[0]), 0)
    # stripes (횡단보도 줄 등 단색 사각형): x, z, ang, len cm, wid cm, y, color
    for s in stripes:
        b += struct.pack('<HHHHHhH', int(qxz(s['x'], ox)), int(qxz(s['z'], oz)), int(round((s['a'] % (2 * math.pi)) / (2 * math.pi) * 65535)),
                         int(round(s['L'] * 100)), int(round(s['W'] * 100)), int(qy(np.array([s['yd']]), np.array([s['s']]))[0]), s['c'])
    raw = bytes(b)
    gz = gzip.compress(raw, 9, mtime=0)
    tmp = path + '.tmp'
    open(tmp, 'wb').write(gz)
    os.replace(tmp, path)
    return len(gz)


def clip_run_to_tiles(P, s0=0.0):
    """run 꼭짓점 (n,3: x, y, z) → 타일별 조각 [(i, j, pts, s시작)] — 경계에서 끊고 위상 이어감"""
    out = []
    xy = P[:, [0, 2]]
    pts = [P[0]]
    for k in range(1, len(P)):
        a, bb = P[k - 1], P[k]
        ts = []
        for ax in (0, 2):
            lo, hi = sorted((a[ax], bb[ax]))
            for m in range(math.floor(lo / TILE) + 1, math.floor(hi / TILE) + 1):
                if hi - lo > 1e-9:
                    ts.append((m * TILE - a[ax]) / (bb[ax] - a[ax]))
        for t in sorted(ts):
            if 1e-9 < t < 1 - 1e-9:
                pts.append(a + (bb - a) * t)
        pts.append(bb)
    pts = np.array(pts)
    d = cumlen(pts[:, [0, 2]]) + s0
    mid = (pts[1:] + pts[:-1]) / 2
    ti = np.floor(mid[:, 0] / TILE).astype(int); tj = np.floor(mid[:, 2] / TILE).astype(int)
    k = 0
    while k < len(mid):
        m = k
        while m + 1 < len(mid) and ti[m + 1] == ti[k] and tj[m + 1] == tj[k]:
            m += 1
        out.append((int(ti[k]), int(tj[k]), pts[k:m + 2], float(d[k])))
        k = m + 1
    return out


# ───────────────────────── 한 번에
def below_normal():
    """Windows: 이 과정을 BELOW_NORMAL 우선순위로 (서울 전체 일괄은 백그라운드)"""
    try:
        import ctypes
        ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x4000)
    except Exception:
        pass


def main():
    below_normal()
    ap = argparse.ArgumentParser()
    ap.add_argument('src'); ap.add_argument('out')
    ap.add_argument('--circle', default=None, help='cx,cz,r (시험판)')
    ap.add_argument('--bbox', default=None)
    a = ap.parse_args()
    t0 = time.time()
    E = pickle.load(open(a.src, 'rb'))
    region = None
    if a.circle:
        cx, cz, r = map(float, a.circle.split(',')); region = shapely.Point(cx, cz).buffer(r, quad_segs=32)
    elif a.bbox:
        region = box(*map(float, a.bbox.split(',')))
    if region is not None:
        shapely.prepare(region)
        E = [e for e in E if shapely.intersects_xy(region, *np.vstack(e['parts']).mean(axis=0)[[0, 2]])]
    E = split_parts(E)
    by = collections.defaultdict(list)
    for e in E:
        by[e['lay']].append(e)
    stats = collections.OrderedDict(); stats['elements'] = {k: len(v) for k, v in sorted(by.items())}
    print('load', len(E), round(time.time() - t0, 1), 's', flush=True)

    # 1) 세트 겹침
    B2, st = dedupe_lines([e for e in by['B2'] if e['kind'] == 'line'], lambda e: (e['attr'].get('Type', ' ')[:1], e['attr'].get('Kind') == '530'))
    stats['dedupe_B2'] = st
    def solid_len(e):
        t = e['attr'].get('Type', '   ')
        return (t[2:3] == '1', t[1:2] == '2', float(cumlen(e['parts'][0][:, [0, 2]])[-1]), e['date'], e['id'])
    B2, st = dedupe_lines(B2, lambda e: (e['attr'].get('Type', ' ')[:1], e['attr'].get('Kind') == '530'), tol=0.25, rank_fn=solid_len, any_owner=True)
    stats['dedupe_B2_samecolour'] = st
    A2, st = dedupe_lines([e for e in by['A2'] if e['kind'] == 'line'], lambda e: 'a', tol=0.5)
    stats['dedupe_A2'] = st
    C3, st = dedupe_lines([e for e in by['C3'] if e['kind'] == 'line'], lambda e: e['attr'].get('Type'))
    stats['dedupe_C3'] = st
    B3, nd = dedupe_points([e for e in by['B3'] if e['kind'] == 'poly'], lambda e: e['attr'].get('Kind'), 1.0)
    stats['dedupe_B3'] = nd
    print('dedupe', stats['dedupe_B2'], stats['dedupe_A2'], round(time.time() - t0, 1), flush=True)

    links = {e['id'].split('~')[0]: e for e in A2}
    links_all = {e['id']: e for e in by['A2']}
    def speed_of(e):
        for k in ('L_LinkID', 'R_LinkID'):
            l = links_all.get(e['attr'].get(k, ''))
            if l:
                try: return float(l['attr'].get('MaxSpeed') or 0) or None
                except ValueError: pass
        return None

    # 2) run
    runs = chain_runs(B2, speed_of)
    stats['runs'] = len(runs)
    print('runs', len(runs), round(time.time() - t0, 1), flush=True)

    # 3) 높이
    G = Ground()
    sp = [Polygon(e['parts'][0][:, [0, 2]]) for e in by['A3'] if e['kind'] == 'poly' and e['attr'].get('Kind') == '1' and e['attr'].get('RoadType') not in ('1', '')]
    struct_polys = shapely.union_all([shapely.make_valid(p) for p in sp]) if sp else None
    if struct_polys is not None:
        shapely.prepare(struct_polys)
    nstruct = 0
    for r in runs:
        r['yd'], r['s'] = heights(G, r['pts'], struct_polys)
        nstruct += int(r['s'].any())
    stats['runs_on_structure'] = nstruct

    # 스타일표
    skeys = []; sidx = {}
    for r in runs:
        k = style_key(r['st'])
        if k not in sidx:
            sidx[k] = len(skeys); skeys.append(r['st'])
        r['style'] = sidx[k]

    # 4) 타일로 자르기
    tiles = collections.defaultdict(lambda: dict(pieces=[], glyphs=[], stripes=[]))
    for r in runs:
        P = np.c_[r['pts'][:, 0], r['yd'], r['pts'][:, 2]]
        S = r['s'].astype(float)
        for (i, j, pts, s0) in clip_run_to_tiles(np.c_[r['pts'][:, 0], r['yd'], r['pts'][:, 2]]):
            # 잘린 꼭짓점의 구조물 여부: 가까운 원래 꼭짓점 따름
            kk = cKDTree(r['pts'][:, [0, 2]]).query(pts[:, [0, 2]])[1]
            fl = (1 if r['s'][kk].any() else 0) | (2 if r['st']['d1'] != r['st']['d2'] else 0)
            tiles[(i, j)]['pieces'].append(dict(style=r['style'], flags=fl, x=pts[:, 0], z=pts[:, 2], yd=pts[:, 1], s=r['s'][kk], s0=s0))

    # 5) B3
    gkinds = sorted(ARROW_KINDS)
    nskip = collections.Counter()
    for e in B3:
        k = e['attr'].get('Kind', ''); P = e['parts'][0]
        xy = P[:, [0, 2]]
        if len(xy) < 4:
            nskip['short'] += 1; continue
        lid = e['attr'].get('LinkID', '')
        dh = link_dir_at(links_all, lid, xy.mean(axis=0))
        yd, s = heights(G, P.mean(axis=0)[None, :], struct_polys)
        ti, tj = int(math.floor(xy[:, 0].mean() / TILE)), int(math.floor(xy[:, 1].mean() / TILE))
        if k in ARROW_KINDS:
            c, ax, L, W = mark_frame(xy, dh)
            tiles[(ti, tj)]['glyphs'].append(dict(k=gkinds.index(k), x=c[0], z=c[1], a=math.atan2(ax[1], ax[0]), L=L, W=W, yd=float(yd[0]), s=bool(s[0])))
        elif k in CROSS_KINDS:
            pg = shapely.make_valid(Polygon(xy))
            c, ax, L, W = mark_frame(xy, None)
            # 줄 방향 = 횡단보도 옆변(차 진행 방향) 방향: 상자 긴 축과 30° 넘게 벌어진 변들의 길이 가중 평균, 없으면 긴 축에 수직
            ed = np.diff(np.vstack([xy, xy[:1]]), axis=0); el = np.linalg.norm(ed, axis=1)
            side = np.zeros(2)
            for v, l in zip(ed, el):
                if l < 0.3: continue
                u = v / l
                if abs(float(u @ ax)) < math.cos(math.radians(30)):
                    if side @ u < 0: u = -u
                    side += u * l
            along = side / np.linalg.norm(side) if np.linalg.norm(side) > 0.5 else np.array([-ax[1], ax[0]])
            across = np.array([-along[1], along[0]])
            proj = (xy - c) @ across
            u0, u1 = proj.min(), proj.max()
            P_ = 1.15; SW = 0.45
            n = max(1, int(math.floor((u1 - u0 - SW) / P_)) + 1)
            start = (u0 + u1) / 2 - (n - 1) / 2 * P_
            ext = 40.0
            for q in range(n):
                u = start + q * P_
                p0 = c + across * u
                seg = pg.intersection(LineString([p0 - along * ext, p0 + along * ext]))
                if seg.is_empty or seg.length < 0.5:
                    continue
                cc = np.asarray(seg.centroid.coords[0]) if seg.geom_type == 'LineString' else np.asarray(seg.centroid.coords[0])
                tiles[(ti, tj)]['stripes'].append(dict(x=cc[0], z=cc[1], a=math.atan2(along[1], along[0]), L=seg.length, W=SW, yd=float(yd[0]), s=bool(s[0]), c=0))
        else:
            nskip[k] += 1
    stats['b3_skipped'] = dict(nskip)

    # 6) 바닥
    edge_kinds = {'505', '515'}
    b2xy = [resample(e['parts'][0][:, [0, 2]], 0.5)[0] for e in B2 if e['attr'].get('Kind') not in ('530', '525')]
    edges = [e['parts'][0][:, [0, 2]] for e in B2 if e['attr'].get('Kind') in edge_kinds]
    kerbs = [e['parts'][0][:, [0, 2]] for e in C3 if e['attr'].get('Type') == '4']
    xwalk = [shapely.make_valid(Polygon(e['parts'][0][:, [0, 2]])) for e in B3 if e['attr'].get('Kind') in CROSS_KINDS]
    stops = [e['parts'][0][:, [0, 2]] for e in B2 if e['attr'].get('Kind') == '530']
    def bb(xy): return (xy[:, 0].min(), xy[:, 1].min(), xy[:, 0].max(), xy[:, 1].max())
    def near(lst, x0, z0, x1, z1, m=60):
        return [v for v in lst if not (v[2] < x0 - m or v[0] > x1 + m or v[3] < z0 - m or v[1] > z1 + m)]
    A2b = [(bb(e['parts'][0][:, [0, 2]]), e) for e in A2]
    b2b = [(bb(v), v) for v in b2xy]; edb = [(bb(v), v) for v in edges + stops]; kb = [(bb(v), v) for v in kerbs]
    xb = [(p.bounds, p) for p in xwalk]
    # 타일 칸 색인 (60 m 여유): 칸마다 목록을 미리 나눠 둠
    buckets = {}
    def bucket_get(L, i, j):
        key = id(L)
        if key not in buckets:
            d = collections.defaultdict(list)
            for item in L:
                b_ = item[0]
                for ii in range(math.floor((b_[0] - 60) / TILE), math.floor((b_[2] + 60) / TILE) + 1):
                    for jj in range(math.floor((b_[1] - 60) / TILE), math.floor((b_[3] + 60) / TILE) + 1):
                        d[(ii, jj)].append(item)
            buckets[key] = d
        return buckets[key].get((i, j), [])
    allk = set(tiles.keys())
    if region is not None:
        x0, z0, x1, z1 = region.bounds
        for i in range(math.floor(x0 / TILE), math.floor(x1 / TILE) + 1):
            for j in range(math.floor(z0 / TILE), math.floor(z1 / TILE) + 1):
                allk.add((i, j))
    surf_area = 0.0; deck_area = 0.0
    for (i, j) in sorted(allk):
        x0, z0, x1, z1 = i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE
        sel = lambda L: [v for (b_, v) in bucket_get(L, i, j) if not (b_[2] < x0 - 60 or b_[0] > x1 + 60 or b_[3] < z0 - 60 or b_[1] > z1 + 60)]
        clip = box(x0, z0, x1, z1)
        if region is not None:
            clip = clip.intersection(region)
        if clip.is_empty:
            continue
        g, _, dk, dpts = surface(sel(A2b), sel(b2b), sel(xb), sel(edb), sel(kb), clip, G)
        surf_area += g.area; deck_area += dk.area
        V, idx = triangulate(g)
        Vd, idd = triangulate(dk)
        nd = len(idd)
        if len(Vd):
            idx = np.vstack([idx, idd + len(V)]) if len(idx) else idd
            V = np.vstack([V, Vd]) if len(V) else Vd
        if len(V):
            # 꼭짓점 높이 (HD 정표고 − datum): 땅 바닥 = 가까운 차로 링크, 바닥판 = 가까운 바닥판 링크 표본
            LP = np.vstack([e['parts'][0] for e in sel(A2b)]) if sel(A2b) else None
            yv = np.full(len(V), np.nan)
            if LP is not None:
                yv[:] = LP[cKDTree(LP[:, [0, 2]]).query(V)[1], 1] - G.datum
            if nd and len(dpts):
                k0 = len(V) - len(Vd)
                yv[k0:] = dpts[cKDTree(dpts[:, :2]).query(Vd)[1], 2]
            tiles[(i, j)]['V'] = (V, yv, np.ones(len(V), bool), idx, nd)
    stats['surface_km2'] = round(surf_area / 1e6, 3); stats['deck_km2'] = round(deck_area / 1e6, 3)
    print('surface', stats['surface_km2'], 'km2', round(time.time() - t0, 1), flush=True)

    # 7) 쓰기
    os.makedirs(a.out, exist_ok=True)
    ent = {}; total = 0
    for (i, j), t in sorted(tiles.items()):
        V, yv, Vs, idx, nd = t.get('V', (np.zeros((0, 2)), np.zeros(0), np.zeros(0, bool), np.zeros((0, 3), int), 0))
        if not (t['pieces'] or len(V) or t['glyphs'] or t['stripes']):
            continue
        n = write_tile(f'{a.out}/{i}_{j}.bin', i, j, skeys, t['pieces'], V, yv, Vs, idx, t['glyphs'], t['stripes'], nd)
        ent[f'{i}_{j}'] = n; total += n
    index = dict(version=VERSION, builtAt=time.strftime('%Y-%m-%dT%H:%M:%S'), tile=TILE, q=Q, xoff=XOFF, datum=G.datum,
                 styles=[dict(c=s['c'], dbl=s['dbl'], w=s['w'], d1=s['d1'], d2=s['d2']) for s in skeys], glyphs=gkinds,
                 tiles=ent, region=a.circle or a.bbox,
                 src='국토지리정보원 정밀도로지도 (서울 25 구·시도 노선·C-ITS·시범운행지구, 2017–2026) — 가공 기하만', stats=stats)
    tmp = f'{a.out}/index.json.tmp'
    json.dump(index, open(tmp, 'w', encoding='utf8'), ensure_ascii=False)
    os.replace(tmp, f'{a.out}/index.json')
    print('tiles', len(ent), 'bytes', total, round(time.time() - t0, 1), 's')
    print(json.dumps(stats, ensure_ascii=False))


if __name__ == '__main__':
    main()

def bridge_approach(B3u, A2, G, reach=110.0, step=2.0):
    """다리 접속부: A3 교량·고가 면 밖이라도 HD 차로가 땅보다 DECK_E 넘게 뜬 채 이어지는 곳(성토 접속부)은 다리 판정에 넣음.
    XY <= 4.5 m & |ΔE| <= 1.2 m 로 높이별 분리 군집 → 90백분위+1.5 m 에서 절단하여 분기·경사 램프(R08 등)도 지면 가까이 내려온 뒤 마감."""
    if B3u is None or B3u.is_empty:
        return B3u, []
    near = B3u.buffer(reach)
    shapely.prepare(near); shapely.prepare(B3u)
    P, Tg, Ex = [], [], []
    for e in A2:
        P3 = e['parts'][0]
        xy = P3[:, [0, 2]]
        dl = cumlen(xy)
        if dl[-1] < 0.5:
            continue
        p, tt = resample(xy, step)
        if len(p) < 2:
            continue
        m = shapely.contains_xy(near, p[:, 0], p[:, 1]) & ~shapely.contains_xy(B3u, p[:, 0], p[:, 1])
        if not m.any():
            continue
        Zs = np.interp(tt, dl, P3[:, 1]) - G.datum
        ex = Zs - G.H(p[:, 0], p[:, 1])
        attr = e['attr']
        bad = is_sky_outlier(attr.get('RoadType', ''), attr.get('RoadRank', ''), ex, np.zeros(len(ex), bool))
        tv = np.gradient(p, axis=0); tv /= np.linalg.norm(tv, axis=1)[:, None] + 1e-9
        k = m & (ex > DECK_E) & ~bad
        if k.any():
            P.append(p[k]); Tg.append(tv[k]); Ex.append(ex[k])
    if not P:
        return B3u, []
    P = np.vstack(P); Tg = np.vstack(Tg); Ex = np.concatenate(Ex)
    if not len(P):
        return B3u, []
    # 이어진 무리: XY <= 4.5 m 이면서 높이 차 |ΔE| <= 1.2 m 인 것만 합침 (상·하부 층이 엉키지 않게)
    par = np.arange(len(P))
    def root(a):
        while par[a] != a:
            par[a] = par[par[a]]; a = par[a]
        return a
    for a, b in cKDTree(P).query_pairs(4.5):
        if abs(Ex[a] - Ex[b]) > 1.2:
            continue
        ra, rb = root(a), root(b)
        if ra != rb: par[ra] = rb
    R = np.array([root(a) for a in range(len(P))])
    dB = shapely.distance(B3u, shapely.points(P))
    rects, info = [], []
    for r in np.unique(R[dB < 2.6]):
        q = R == r
        if q.sum() < 4:
            continue
        Q = P[q]; c = Q.mean(axis=0)
        o = np.array(shapely.get_coordinates(shapely.ops.nearest_points(B3u, shapely.Point(*c))[0])[0])
        t = Tg[q].copy(); t[t @ (c - o) < 0] *= -1; t = t.mean(axis=0); t /= np.linalg.norm(t) + 1e-9
        nv = np.array([t[1], -t[0]])
        s = (Q - o) @ t; n = (Q - o) @ nv
        # 차로 띠(옆 1.5 m 칸)마다 가장 먼 뜬 자리 → 90백분위 + 1.5 m (모든 차로가 e ≈ DECK_E 아래로 내려간 뒤 절단)
        far = [s[np.floor(n / 1.5) == b].max() for b in np.unique(np.floor(n / 1.5)) if (np.floor(n / 1.5) == b).sum() >= 2]
        if not far:
            continue
        sc = float(min(np.percentile(far, 90) + 1.5, reach))
        if sc < 1.0:
            continue
        s0 = float(s.min()) - 3.0; n0 = float(n.min()) - 1.5; n1 = float(n.max()) + 1.5
        cn = [o + t * a + nv * b for a, b in ((s0, n0), (sc, n0), (sc, n1), (s0, n1))]
        rects.append(Polygon(cn))
        info.append((round(float(o[0] + t[0] * sc), 1), round(float(o[1] + t[1] * sc), 1), round(sc, 1), round(math.degrees(math.atan2(t[0], -t[1])) % 360, 1)))
    if not rects:
        return B3u, []
    return shapely.union_all([B3u] + rects), info


def snap_ends(runs, styles, tol=2.0, touch=0.15):
    """실선 끝을 같은 색 다른 선에 잇기 (감사 TOPO 2 '섬 연석 이음 틈', 2026-12-12).
    겹침 지우기가 좁은 각으로 만나는 갈래의 끝을 줄기와 나란한 구간에서 지워, HD 원본은 이어지는데 1–2 m 틈이 남았음 (−8133, 2179 황색 1.46 m).
    끝이 이미 같은 색 선에 닿아 있으면(touch) 그대로. 아니면 끝 방향으로 tol 안에서 같은 색 다른 선 토막과 만나는 점까지 늘임. 점선은 손대지 않음."""
    col = [st['c'] for st in styles]
    solid = [st['d1'] is None for st in styles]
    segs, sown, pts, pown = [], [], [], []
    for ri, r in enumerate(runs):
        P = r[0][:, [0, 2]]
        if len(P) < 2:
            continue
        q, _ = resample(P, 0.25)
        pts.append(q); pown.append(np.full(len(q), ri))
        segs.append(np.c_[q[:-1], q[1:]]); sown.append(np.full(len(q) - 1, ri))
    if not pts:
        return runs, 0
    Q = np.vstack(pts); QO = np.concatenate(pown); QC = np.array([col[runs[o][1]] for o in QO])
    S = np.vstack(segs); SO = np.concatenate(sown); SC = np.array([col[runs[o][1]] for o in SO])
    TQ = cKDTree(Q); TS = cKDTree((S[:, :2] + S[:, 2:]) / 2)
    out, n = [], 0
    for ri, r in enumerate(runs):
        P, si = r[0], r[1]
        if not solid[si] or len(P) < 2:
            out.append(r); continue
        P2 = P
        for end in (0, -1):
            e = P2[end, [0, 2]]; prev = P2[1 if end == 0 else -2, [0, 2]]
            d = e - prev; L = np.linalg.norm(d)
            if L < 1e-6:
                continue
            d = d / L
            near = [k for k in TQ.query_ball_point(e, touch) if QO[k] != ri and QC[k] == col[si]]
            if near:
                continue
            best = None
            for k in TS.query_ball_point(e, tol + 0.3):
                if SO[k] == ri or SC[k] != col[si]:
                    continue
                a = S[k, :2]; b = S[k, 2:]; w = b - a
                den = d[0] * (-w[1]) - d[1] * (-w[0])
                if abs(den) < 1e-9:
                    continue
                rhs = a - e
                t = (rhs[0] * (-w[1]) - rhs[1] * (-w[0])) / den
                u = (d[0] * rhs[1] - d[1] * rhs[0]) / den
                if 0.05 < t <= tol and -1e-6 <= u <= 1 + 1e-6 and (best is None or t < best):
                    best = t
            if best is not None:
                q = e + d * best
                np_ = np.array([[q[0], P2[end, 1], q[1]]])
                P2 = np.vstack([np_, P2]) if end == 0 else np.vstack([P2, np_])
                n += 1
        out.append((P2,) + tuple(r[1:]) if P2 is not P else r)
    # 둘째: 마주 보는 실선 끝끼리 (같은 모양, 2.6 m 안, 서로를 향함 < 20°) — 두 세트 기록이 한 점에서 갈린 뒤 이어지는 곳 (−8063, 2154 흰 실선 2.4 m).
    #  끝이 이미 다른 선에 닿아 있어도 함 (갈림점). 사이를 같은 색 선이 이미 덮으면 안 함
    import math
    ends = []
    for ri, r in enumerate(out):
        P = r[0]
        if not solid[r[1]] or len(P) < 2:
            continue
        for end in (0, -1):
            e = P[end, [0, 2]]; d = e - P[1 if end == 0 else -2, [0, 2]]; L = np.linalg.norm(d)
            if L > 1e-6:
                ends.append((ri, end, e, d / L, r[1]))
    if ends:
        TE = cKDTree(np.array([x[2] for x in ends])); ca = math.cos(math.radians(20)); used = set()
        for a_, (ri, end, e, d, si) in enumerate(ends):
            if (ri, end) in used:
                continue
            for b_ in TE.query_ball_point(e, 2.6):   # 횡단보도(폭 ≥ 4 m) 건너 잇지 않게
                rj, endj, f, dj, sj = ends[b_]
                if rj == ri or sj != si or (rj, endj) in used:
                    continue
                v = f - e; dv = np.linalg.norm(v)
                if dv < touch or (v @ d) / dv < ca or (-v @ dj) / dv < ca:
                    continue
                mid = (e + f) / 2
                fork = {QO[k] for k in TQ.query_ball_point(e, touch)} | {QO[k] for k in TQ.query_ball_point(f, touch)}   # 갈림점에서 시작하는 선은 덮음으로 안 셈
                if any(QO[k] not in fork and QC[k] == col[si] for k in TQ.query_ball_point(mid, touch)):
                    continue
                P = out[ri][0]
                np_ = np.array([[f[0], P[end, 1], f[1]]])
                out[ri] = ((np.vstack([np_, P]) if end == 0 else np.vstack([P, np_])),) + tuple(out[ri][1:])
                used.add((ri, end)); used.add((rj, endj)); n += 1
                break
    return out, n
