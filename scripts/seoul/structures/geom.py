# 구조물 기하 도우미: 타일별 메시 모음 (재질·LOD·250 m 칸), 스윕, 판 돌출, 상자, 인스턴스
#  좌표: 지도 (x 동, y 위 = 고도 − datum, z 남). 출력은 타일 원점 기준 float32.
import math, numpy as np
from collections import defaultdict
from shapely.geometry import Polygon, MultiPolygon
import shapely

TILE = 1000
CELL = 250


def tkey(x, z):
    return (math.floor(x / TILE), math.floor(z / TILE))


class Store:
    """(tile) → {(mat, lod, cell): [pos list, idx list]}, 인스턴스, 물, 땅 열기, 기능 목록"""

    def __init__(self):
        self.mesh = defaultdict(lambda: defaultdict(lambda: [[], [], 0]))   # [정점들, 삼각형들, 수, (정점 값들)]
        self.inst = defaultdict(lambda: defaultdict(list))
        self.feats = []
        self.cuts = defaultdict(list)

    def cut(self, ring):
        """땅 열기 고리 [(x, z)…] → 무게중심 타일 (절대 좌표, cm 반올림)"""
        R = np.asarray(ring, float); c = R.mean(0)
        self.cuts[tkey(c[0], c[1])].append([[round(float(x), 2), round(float(z), 2)] for x, z in R])

    def _slot(self, mat, lod, cx, cz):
        t = tkey(cx, cz)
        c = (math.floor((cx - t[0] * TILE) / CELL), math.floor((cz - t[1] * TILE) / CELL))
        return t, self.mesh[t][(mat, lod, c[0] * 4 + c[1])]

    def tris(self, mat, lod, V, I, A=None):
        """V (n,3) 정점, I (m,3) 삼각형 → 무게중심 칸. A (n,) 0..1 정점 값 (물: 물가에서 깊은 쪽) — 있으면 같은 칸 메시 전체가 가짐"""
        V = np.asarray(V, float); I = np.asarray(I, int)
        if len(I) == 0: return
        c = V.mean(0)
        t, s = self._slot(mat, lod, c[0], c[2])
        s[0].append(V - [t[0] * TILE, 0, t[1] * TILE]); s[1].append(I + s[2]); s[2] += len(V)
        if A is not None:
            while len(s) < 4: s.append([])
            s[3].append(np.asarray(A, float))

    def quad(self, mat, lod, a, b, c, d):
        """a b c d 반시계 (바깥에서 볼 때)"""
        self.tris(mat, lod, [a, b, c, d], [[0, 1, 2], [0, 2, 3]])

    def instance(self, proto, mat, lod, x, y, z, yaw=0.0, sx=1.0, sy=1.0, sz=1.0):
        t = tkey(x, z)
        self.inst[t][(proto, mat, lod)].append((x - t[0] * TILE, y, z - t[1] * TILE, yaw, sx, sy, sz, 0.0))


def frames(P):
    """꺾은선 (n,3) → 점마다 수평 옆 방향 (n,2) (진행 방향의 왼쪽 = +u)"""
    P = np.asarray(P, float)
    d = np.zeros((len(P), 2))
    t = np.diff(P[:, [0, 2]], axis=0)
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
    d[:-1] += t; d[1:] += t
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    # 왼쪽: (dx, dz) → (dz, -dx) 는 y 위에서 볼 때 ... x 동 z 남 좌표에서 진행 방향 왼쪽 = (dz, -dx)
    return np.c_[d[:, 1], -d[:, 0]]


def densify(P, step):
    P = np.asarray(P, float)
    out = [P[0]]
    for a, b in zip(P[:-1], P[1:]):
        L = np.linalg.norm((b - a)[[0, 2]] if len(a) == 3 else (b - a))
        n = max(1, int(math.ceil(L / step)))
        for k in range(1, n + 1): out.append(a + (b - a) * k / n)
    return np.array(out)


def _orient(V, I, out):
    """삼각형마다 법선이 out (3,) 쪽을 보게 뒤집기"""
    V = np.asarray(V, float); I = np.asarray(I, int)
    n = np.cross(V[I[:, 1]] - V[I[:, 0]], V[I[:, 2]] - V[I[:, 0]])
    bad = (n @ np.asarray(out, float)) < 0
    I[bad] = I[bad][:, [0, 2, 1]]
    return I


def sweep(st, mat, lod, P, prof, closed=True, cap=False):
    """P (n,3) 길 꺾은선, prof [(u, v)] 단면 (u 왼쪽 +, v 위 +) → 구간마다 사각형, 법선은 단면 중심 바깥"""
    P = np.asarray(P, float)
    if len(P) < 2: return
    N = frames(P)
    prof = np.asarray(prof, float)
    m = len(prof); cen = prof.mean(0)
    ring = [(prof[k], prof[(k + 1) % m]) for k in range(m if closed else m - 1)]
    # 50 m 조각마다 면 띠 (조각 안에서는 길 방향 정점 공유 — 단면 가장자리마다 따로라 모서리는 각짐)
    seg = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P[:, [0, 2]], axis=0), axis=1))]
    cuts = [0]
    for i in range(1, len(P)):
        if seg[i] - seg[cuts[-1]] >= 50 and i < len(P) - 1: cuts.append(i)
    cuts.append(len(P) - 1)
    for c0, c1 in zip(cuts[:-1], cuts[1:]):
        idx = np.arange(c0, c1 + 1); k = len(idx)
        V, I = [], []
        for (u0, v0), (u1, v1) in ring:
            A = P[idx] + np.c_[N[idx, 0] * u0, np.full(k, v0), N[idx, 1] * u0]
            B = P[idx] + np.c_[N[idx, 0] * u1, np.full(k, v1), N[idx, 1] * u1]
            eu, ev = v1 - v0, -(u1 - u0)
            mu, mv = (u0 + u1) / 2 - cen[0], (v0 + v1) / 2 - cen[1]
            if eu * mu + ev * mv < 0: eu, ev = -eu, -ev
            base = len(V)
            V += list(A) + list(B)
            for i in range(k - 1):
                a, b, c, d = base + i, base + k + i, base + k + i + 1, base + i + 1
                nm = (N[idx[i]] + N[idx[i + 1]]) / 2
                out = [nm[0] * eu, ev, nm[1] * eu]
                I += list(_orient(np.array(V), [[a, b, c], [a, c, d]], out))
        st.tris(mat, lod, V, I)
    if cap:
        for i, s in ((0, -1), (len(P) - 1, 1)):
            pts = [P[i] + [N[i][0] * u, v, N[i][1] * u] for u, v in prof]
            t = P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]
            I = _orient(pts, [[0, k, k + 1] for k in range(1, m - 1)], t * s)
            st.tris(mat, lod, pts, I)


def wall(st, mat, lod, P, top, bot, th, face=1):
    """세로 벽: P (n,2) 선, top/bot (n,) 높이, 두께 th (선에서 face 쪽으로 — face 쪽 면이 앞면). 50 m 조각마다 앞·뒤·윗면 띠 (정점 공유)"""
    P = np.asarray(P, float); top = np.asarray(top, float); bot = np.asarray(bot, float)
    if len(P) < 2: return
    N = frames(np.c_[P[:, 0], np.zeros(len(P)), P[:, 1]]) * face
    O = P + N * th
    seg = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    cuts = [0]
    for i in range(1, len(P)):
        if seg[i] - seg[cuts[-1]] >= 50 and i < len(P) - 1: cuts.append(i)
    cuts.append(len(P) - 1)
    for c0, c1 in zip(cuts[:-1], cuts[1:]):
        ix = np.arange(c0, c1 + 1); k = len(ix)
        V, I = [], []
        def strip(A, B, outf):
            base = len(V); V.extend(list(A) + list(B))
            for i in range(k - 1):
                a, b, c, d = base + i, base + i + 1, base + k + i + 1, base + k + i
                n2 = (N[ix[i]] + N[ix[i + 1]]) / 2
                I.extend(list(_orient(np.array(V), [[a, b, c], [a, c, d]], outf(n2))))
        strip(np.c_[O[ix, 0], bot[ix], O[ix, 1]], np.c_[O[ix, 0], top[ix], O[ix, 1]], lambda n2: [n2[0], 0, n2[1]])
        strip(np.c_[P[ix, 0], bot[ix], P[ix, 1]], np.c_[P[ix, 0], top[ix], P[ix, 1]], lambda n2: [-n2[0], 0, -n2[1]])
        strip(np.c_[P[ix, 0], top[ix], P[ix, 1]], np.c_[O[ix, 0], top[ix], O[ix, 1]], lambda n2: [0, 1, 0])
        st.tris(mat, lod, V, I)


def _fix_winding(V, I, up):
    """삼각형 법선이 up(+1 위 / −1 아래)을 보게"""
    V = np.asarray(V); I = np.asarray(I)
    n = np.cross(V[I[:, 1]] - V[I[:, 0]], V[I[:, 2]] - V[I[:, 0]])[:, 1]
    bad = (n * up) < 0
    I[bad] = I[bad][:, [0, 2, 1]]
    return I


def tri_poly(poly, step=4.0):
    """shapely 다각형 → (V2 (n,2), I (m,3)) 제약 들로네 (가장자리 step m 로 쪼갬)"""
    poly = shapely.segmentize(poly, step)
    T = shapely.constrained_delaunay_triangles(poly)
    V, I, idx = [], [], {}
    for t in T.geoms:
        c = list(t.exterior.coords)[:3]
        f = []
        for p in c:
            k = (round(p[0], 3), round(p[1], 3))
            if k not in idx: idx[k] = len(V); V.append(k)
            f.append(idx[k])
        I.append(f)
    return np.array(V, float), np.array(I, int)


def slab(st, mat_top, mat_side, mat_bot, lod, poly, yfun, th, top_off=0.0, step=4.0, sides=True, grid=None, afun=None):
    """다각형 판: 윗면 y = yfun(x,z) + top_off, 아랫면 − th, 옆면. grid (m): 큰 면은 격자 칸으로 잘라 삼각형 (가는 삼각형·칸 섞임 없음, 옆면 없는 판만)"""
    if grid and not sides:
        from shapely.geometry import box as _b
        x0, z0, x1, z1 = poly.bounds
        pieces = []
        for gx in np.arange(math.floor(x0 / grid) * grid, x1, grid):
            for gz in np.arange(math.floor(z0 / grid) * grid, z1, grid):
                q = poly.intersection(_b(gx, gz, gx + grid, gz + grid))
                for h in getattr(q, 'geoms', [q]):
                    if h.geom_type == 'Polygon' and h.area > 0.05: pieces.append(h)
        for h in pieces: slab(st, mat_top, mat_side, mat_bot, lod, h, yfun, th, top_off, step, False, None, afun)
        return
    for g in getattr(poly, 'geoms', [poly]):
        if g.is_empty or g.area < 0.5: continue
        V2, I = tri_poly(g, step)
        if len(I) == 0: continue
        y = yfun(V2[:, 0], V2[:, 1]) + top_off
        T = np.c_[V2[:, 0], y, V2[:, 1]]
        B = np.c_[V2[:, 0], y - th, V2[:, 1]]
        # 삼각형을 칸 크기로 묶어 넣기 (큰 판이 한 칸에 몰리지 않게)
        cen = T[I].mean(1)
        grp = np.floor(cen[:, 0] / CELL).astype(int) * 100003 + np.floor(cen[:, 2] / CELL).astype(int)
        for gk in np.unique(grp):
            sel = I[grp == gk]
            used = np.unique(sel); remap = -np.ones(len(V2), int); remap[used] = np.arange(len(used))
            if mat_top: st.tris(mat_top, lod, T[used], _fix_winding(T[used], remap[sel], 1), afun(T[used][:, 0], T[used][:, 2]) if afun else None)
            if mat_bot: st.tris(mat_bot, lod, B[used], _fix_winding(B[used], remap[sel], -1))
        if sides:
            for ri, ring in enumerate([g.exterior] + list(g.interiors)):
                R = densify(np.array(ring.coords)[:, :2], step)
                ccw = ring.is_ccw
                yr = yfun(R[:, 0], R[:, 1]) + top_off
                for i in range(len(R) - 1):
                    a, b = R[i], R[i + 1]
                    # 바깥 고리가 반시계(x 동, z 남 = 왼손)면 ... 법선은 _fix 대신 중심 반대쪽으로
                    V = [[a[0], yr[i], a[1]], [b[0], yr[i + 1], b[1]], [b[0], yr[i + 1] - th, b[1]], [a[0], yr[i] - th, a[1]]]
                    d = b - a; out = np.array([d[1], -d[0]]) * (1 if ccw else -1)
                    if ri: out = -out
                    I2 = _orient(V, [[0, 1, 2], [0, 2, 3]], [out[0], 0, out[1]])
                    st.tris(mat_side, lod, V, I2)


def box(st, mat, lod, c, size, yaw):
    """중심 c (x,y,z), size (가로 u, 높이, 세로 w), yaw (rad, x 축에서 z 쪽으로) — 면마다 따로 정점"""
    hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
    ca, sa = math.cos(yaw), math.sin(yaw)
    def P(u, v, w): return [c[0] + u * ca - w * sa, c[1] + v, c[2] + u * sa + w * ca]
    faces = [((1, 0, 0), [(hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz), (hx, -hy, hz)]),
             ((-1, 0, 0), [(-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz), (-hx, -hy, -hz)]),
             ((0, 1, 0), [(-hx, hy, -hz), (-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz)]),
             ((0, -1, 0), [(-hx, -hy, hz), (-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz)]),
             ((0, 0, 1), [(hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz), (-hx, -hy, hz)]),
             ((0, 0, -1), [(-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz), (hx, -hy, -hz)])]
    V, I = [], []
    for nrm, q in faces:
        k = len(V); pts = [P(*p) for p in q]
        Vv = np.array(pts); n = np.cross(Vv[1] - Vv[0], Vv[2] - Vv[0])
        wn = np.array([nrm[0] * ca - nrm[2] * sa, nrm[1], nrm[0] * sa + nrm[2] * ca])
        V += pts
        I += [[k, k + 1, k + 2], [k, k + 2, k + 3]] if n @ wn > 0 else [[k, k + 2, k + 1], [k, k + 3, k + 2]]
    st.tris(mat, lod, V, I)
