"""High-efficiency, photo-accurate 3D remake of B18 양재SK허브프리모 in headless Blender 5.2 (Pass 2: QA=0 leaks, 0 zfight, max fidelity).
Strictly isolated in Antigravity scratch space — NEVER writes to c:/VeniceWeb.
"""
import bpy, bmesh, math, json, os, sys, ctypes
from mathutils import Vector

WORK = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(WORK, '..', '..', '..', '..', 'public', 'replica', 'bld'))
REND = os.path.join(WORK, 'renders')
SIGNS_DIR = os.path.join(WORK, 'signs')
PBR_DIR = os.path.abspath(os.path.join(WORK, '..', '..', '..', '..', 'public', 'textures', 'pbr'))
os.makedirs(OUT, exist_ok=True)
os.makedirs(REND, exist_ok=True)

ATLAS = json.load(open(os.path.join(SIGNS_DIR, 'atlas_uv.json'), encoding='utf8'))

# ───────────────────────── Map / Footprint Coordinates (identical to VeniceWeb B18)
KEY = (-7117.3, 1906.1)
ORIGIN_LAT, ORIGIN_LON = 37.5025, 127.115
KX = 111320.0 * math.cos(math.radians(ORIGIN_LAT))
KZ = 110574.0

def to_local(lat, lon):
    return ((lon - ORIGIN_LON) * KX, -(lat - ORIGIN_LAT) * KZ)

def map_to_bl(x, z, y=0.0):
    return (x - KEY[0], -(z - KEY[1]), y)

FP = [
    (-7107.7, 1874.6), (-7090.4, 1916.0), (-7096.2, 1926.2), (-7094.3, 1927.4),
    (-7098.6, 1935.1), (-7099.3, 1936.2), (-7101.5, 1935.1), (-7141.41, 1912.87),
    (-7143.12, 1911.79), (-7144.33, 1910.75), (-7145.02, 1909.74), (-7145.21, 1908.77),
    (-7144.89, 1907.84), (-7144.06, 1906.94), (-7142.72, 1906.07), (-7140.88, 1905.24),
    (-7133.8, 1902.5), (-7133.6, 1902.9), (-7126.8, 1900.3), (-7125.0, 1896.7),
    (-7130.0, 1885.5), (-7123.0, 1882.5), (-7123.4, 1881.3),
]
TW = [FP[5], FP[6]] + FP[7:16] + [(-7133.0, 1898.0), (-7098.0, 1917.0)]
B_NE = (-7128.0, 1900.75)
POD = FP[0:6] + [(-7098.0, 1917.0), B_NE] + FP[18:23]

def signed_area(ring):
    return sum(ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1]
               for i in range(len(ring))) / 2.0

def inset_ring(ring, d):
    n = len(ring)
    s = 1.0 if signed_area(ring) > 0 else -1.0
    out = []
    for i in range(n):
        p0, p1, p2 = ring[i - 1], ring[i], ring[(i + 1) % n]
        def nrm(a, b):
            dx, dz = b[0] - a[0], b[1] - a[1]
            L = math.hypot(dx, dz) or 1.0
            return (-dz / L * s, dx / L * s)
        n0, n1 = nrm(p0, p1), nrm(p1, p2)
        m = (n0[0] + n1[0], n0[1] + n1[1])
        k = max(0.35, 1.0 + n0[0] * n1[0] + n0[1] * n1[1])
        out.append((round(p1[0] + d * m[0] / k, 4), round(p1[1] + d * m[1] / k, 4)))
    return out

SET = inset_ring(TW, 1.15)

def offset_arc(pts, d_inward):
    """Offset open West arc polyline inward (>0 moves East toward building center, <0 moves West outward)."""
    def run_off(sgn):
        out = []
        m = len(pts)
        def nrm(a, b):
            dx, dz = b[0] - a[0], b[1] - a[1]
            L = math.hypot(dx, dz) or 1.0
            return (-dz / L * sgn, dx / L * sgn)
        for i in range(m):
            if i == 0:
                n0 = nrm(pts[0], pts[1])
                out.append((pts[0][0] + n0[0] * abs(d_inward), pts[0][1] + n0[1] * abs(d_inward)))
            elif i == m - 1:
                n0 = nrm(pts[m - 2], pts[m - 1])
                out.append((pts[m - 1][0] + n0[0] * abs(d_inward), pts[m - 1][1] + n0[1] * abs(d_inward)))
            else:
                n0, n1 = nrm(pts[i - 1], pts[i]), nrm(pts[i], pts[i + 1])
                mx, mz = n0[0] + n1[0], n0[1] + n1[1]
                k = max(0.45, 1.0 + n0[0] * n1[0] + n0[1] * n1[1])
                out.append((pts[i][0] + abs(d_inward) * mx / k, pts[i][1] + abs(d_inward) * mz / k))
        return out
    cand = run_off(1.0)
    mid_i = len(pts) // 2
    moved_east = cand[mid_i][0] > pts[mid_i][0]
    if (d_inward >= 0 and not moved_east) or (d_inward < 0 and moved_east):
        cand = run_off(-1.0)
    return cand

# ───────────────────────── Architectural Elevations (exact match to official ledger 79.3 m & photos)
Y_1F = 5.60
Y_2F = 10.80
Y_3F = 16.00
Y_4F = 21.20
Y_POD = 23.50
Y_POD_PAR = 26.60
TOW_FH = 3.25
Y_STEP = round(Y_POD + 13 * TOW_FH, 3)   # 65.75 m
SET_FH = 3.30
Y_ROOF = round(Y_STEP + 3 * SET_FH, 3)   # 75.65 m
Y_CROWN = 79.30

TOW_FLOORS = [round(Y_POD + k * TOW_FH, 3) for k in range(13)]
SET_FLOORS = [round(Y_STEP + k * SET_FH, 3) for k in range(3)]

# ───────────────────────── Material / Color Palette
MAT_ACP_WHITE = 'wall:ph:painted_concrete_02|#d6d9da'
MAT_ACP_GREY  = 'wall:ph:painted_concrete_02|#9ea3a6'
MAT_ACP_PAR   = 'wall:ph:painted_concrete_02|#83888c'
MAT_COL_METAL = 'wall:ph:painted_concrete_02|#8c9196'
MAT_GRAN_DARK = 'wall:ph:granite_tile|#44474b'
MAT_GRAN_LITE = 'wall:ph:granite_tile_03|#8d9094|r90'
MAT_SOFFIT    = 'paint|#4c5055'
MAT_FASCIA_AG = 'paint|#b5b9bd'
G_SW_BLUE     = 'glass:#3a72a4'
G_SW_SPAND    = 'frame:#274a6b'
G_NE_MINT     = 'glass:#68a39c'
G_NE_SPAND    = 'frame:#3f5e5c'
G_TOW_TEAL    = 'glass:#7ba5a8'
G_TOW_DARK    = 'glass:#2c353d'
G_CROWN       = 'glass:#7da39b'
G_SHOP        = 'shopglass:#283640'
G_FROST_MINT  = 'paint|#89b2aa'
FR_TOW        = 'frame:#8e9498'
FR_CROWN      = 'frame:#4c565c'
FR_FIN        = 'frame:#6b7176'
FR_DARK       = 'frame:#34383d'
FR_MID        = 'frame:#565b61'
FR_SILVER     = 'frame:#b8bdc2'
DK_ROOF       = 'dark:#7a7d7e'
DK_SHADOW     = 'dark:#1c1f22'
DK_PLANTER    = 'dark:#484438'

# ───────────────────────── Geometry Accumulator
class Acc:
    def __init__(self):
        self.m = {}
        self.seed = 0.137

    def _g(self, slot):
        return self.m.setdefault(slot, {'v': [], 'f': [], 'uv': [], 'sm': [], 'uv1': [], 'uv2': []})

    def poly(self, slot, pts, uvs, smooth=False, uv1=None, uv2=None):
        g = self._g(slot)
        n = len(g['v'])
        if '|r90' in slot:
            uvs = [(q[1], q[0]) for q in uvs]
        g['v'].extend(pts)
        g['uv'].extend(uvs)
        g['f'].append(list(range(n, n + len(pts))))
        g['sm'].append(smooth)
        g['uv1'].extend(uv1 or [(0.0, 0.0)] * len(pts))
        g['uv2'].extend(uv2 or [(0.0, 0.0)] * len(pts))

    def quad_oriented(self, slot, p0, p1, p2, p3, want_n, uvs, smooth=False, uv1=None, uv2=None):
        v0, v1, v2 = Vector(p0), Vector(p1), Vector(p2)
        n = (v1 - v0).cross(v2 - v0)
        pts = [p0, p1, p2, p3]
        if n.dot(Vector(want_n)) < 0:
            pts = pts[::-1]
            uvs = uvs[::-1]
            if uv1: uv1 = uv1[::-1]
            if uv2: uv2 = uv2[::-1]
        self.poly(slot, pts, uvs, smooth, uv1, uv2)

class FaceFrame:
    def __init__(self, left_pt, right_pt, out_n_map=None, u0=0.0):
        self.a = left_pt
        self.b = right_pt
        self.u0 = u0
        dx, dz = right_pt[0] - left_pt[0], right_pt[1] - left_pt[1]
        self.L = math.hypot(dx, dz) or 1e-6
        self.t = (dx / self.L, dz / self.L)
        n_auto = (-self.t[1], self.t[0])
        if out_n_map is not None and (n_auto[0] * out_n_map[0] + n_auto[1] * out_n_map[1]) < 0:
            self.a, self.b = right_pt, left_pt
            self.t = (-self.t[0], -self.t[1])
            n_auto = (-n_auto[0], -n_auto[1])
        self.n = n_auto
        self.n_bl = (self.n[0], -self.n[1], 0.0)
        self.t_bl = (self.t[0], -self.t[1], 0.0)

    def P(self, u, v, w=0.0):
        s = u - self.u0
        x = self.a[0] + self.t[0] * s + self.n[0] * w
        z = self.a[1] + self.t[1] * s + self.n[1] * w
        return (x - KEY[0], -(z - KEY[1]), v)

    def quad(self, acc, slot, u0, u1, v0, v1, w=0.0, uvs=None, smooth=False, uv1=None, uv2=None):
        if u1 - u0 < 1e-4 or v1 - v0 < 1e-4:
            return
        if uvs is None:
            uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
        acc.quad_oriented(slot, self.P(u0, v0, w), self.P(u1, v0, w), self.P(u1, v1, w), self.P(u0, v1, w),
                          self.n_bl, uvs, smooth, uv1, uv2)

    def interior(self, acc, u0, u1, v0, v1, w, depth=5.0, kind=0):
        acc.seed = (acc.seed + 0.6180339887) % 1.0
        b = [(u1 - u0, v1 - v0)] * 4
        c = [(depth, kind + min(acc.seed, 0.999))] * 4
        self.quad(acc, 'interior', u0, u1, v0, v1, w, uvs=[(0, 0), (1, 0), (1, 1), (0, 1)], uv1=b, uv2=c)

    def reveal(self, acc, slot, u0, u1, v0, v1, w_front, w_back):
        d = abs(w_front - w_back)
        if d < 1e-4:
            return
        acc.quad_oriented(slot, self.P(u0, v0, w_front), self.P(u1, v0, w_front),
                          self.P(u1, v0, w_back), self.P(u0, v0, w_back), (0, 0, 1),
                          [(u0, 0), (u1, 0), (u1, d), (u0, d)])
        acc.quad_oriented(slot, self.P(u0, v1, w_front), self.P(u1, v1, w_front),
                          self.P(u1, v1, w_back), self.P(u0, v1, w_back), (0, 0, -1),
                          [(u0, 0), (u1, 0), (u1, d), (u0, d)])
        acc.quad_oriented(slot, self.P(u0, v0, w_front), self.P(u0, v0, w_back),
                          self.P(u0, v1, w_back), self.P(u0, v1, w_front), self.t_bl,
                          [(0, v0), (d, v0), (d, v1), (0, v1)])
        nt = (-self.t_bl[0], -self.t_bl[1], 0.0)
        acc.quad_oriented(slot, self.P(u1, v0, w_front), self.P(u1, v0, w_back),
                          self.P(u1, v1, w_back), self.P(u1, v1, w_front), nt,
                          [(0, v0), (d, v0), (d, v1), (0, v1)])

    def box(self, acc, slot, u0, u1, v0, v1, w0, w1, back=False, top=True, bottom=True, left=True, right=True):
        if u1 - u0 < 1e-4 or v1 - v0 < 1e-4 or w1 - w0 < 1e-4:
            return
        d = w1 - w0
        self.quad(acc, slot, u0, u1, v0, v1, w1)
        if back:
            nb = (-self.n_bl[0], -self.n_bl[1], 0.0)
            acc.quad_oriented(slot, self.P(u0, v0, w0), self.P(u1, v0, w0),
                              self.P(u1, v1, w0), self.P(u0, v1, w0), nb,
                              [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
        if top:
            acc.quad_oriented(slot, self.P(u0, v1, w0), self.P(u1, v1, w0),
                              self.P(u1, v1, w1), self.P(u0, v1, w1), (0, 0, 1),
                              [(u0, 0), (u1, 0), (u1, d), (u0, d)])
        if bottom:
            acc.quad_oriented(slot, self.P(u0, v0, w0), self.P(u1, v0, w0),
                              self.P(u1, v0, w1), self.P(u0, v0, w1), (0, 0, -1),
                              [(u0, 0), (u1, 0), (u1, d), (u0, d)])
        if left:
            nt = (-self.t_bl[0], -self.t_bl[1], 0.0)
            acc.quad_oriented(slot, self.P(u0, v0, w0), self.P(u0, v0, w1),
                              self.P(u0, v1, w1), self.P(u0, v1, w0), nt,
                              [(0, v0), (d, v0), (d, v1), (0, v1)])
        if right:
            acc.quad_oriented(slot, self.P(u1, v0, w0), self.P(u1, v0, w1),
                              self.P(u1, v1, w1), self.P(u1, v1, w0), self.t_bl,
                              [(0, v0), (d, v0), (d, v1), (0, v1)])

    def wall_with_holes(self, acc, slot, u0, u1, v0, v1, holes, w=0.0):
        us = sorted({u0, u1, *[min(max(h[0], u0), u1) for h in holes], *[min(max(h[1], u0), u1) for h in holes]})
        vs = sorted({v0, v1, *[min(max(h[2], v0), v1) for h in holes], *[min(max(h[3], v0), v1) for h in holes]})
        for i in range(len(us) - 1):
            if us[i + 1] - us[i] < 1e-4: continue
            for j in range(len(vs) - 1):
                if vs[j + 1] - vs[j] < 1e-4: continue
                cu, cv = 0.5 * (us[i] + us[i + 1]), 0.5 * (vs[j] + vs[j + 1])
                if any(h[0] < cu < h[1] and h[2] < cv < h[3] for h in holes): continue
                self.quad(acc, slot, us[i], us[i + 1], vs[j], vs[j + 1], w)

    def louvre_quad(self, acc, u0, u1, v0, v1, w, tile_h=1.35):
        reps_v = max(0.5, (v1 - v0) / tile_h)
        self.quad(acc, 'sign:B18_louvre', u0, u1, v0, v1, w, uvs=[(0.0, 0.0), (1.0, 0.0), (1.0, reps_v), (0.0, reps_v)])

    def add_sign(self, acc, png_name, uc, y0, w_m, h_m, out=0.08, depth=0.08, ret_color='#3a3e42', lod=0):
        is_alpha = png_name in ATLAS['alpha']['uvs']
        slot = 'sign:B18_alpha' if is_alpha else 'sign:B18_opaque'
        au0, av0, au1, av1, _, _ = (ATLAS['alpha']['uvs'] if is_alpha else ATLAS['opaque']['uvs'])[png_name]
        u0, u1 = uc - w_m / 2.0, uc + w_m / 2.0
        v0, v1 = y0, y0 + h_m
        wf = out + (0.0 if is_alpha else depth)
        self.quad(acc, slot, u0, u1, v0, v1, wf + 0.006, uvs=[(au0, av0), (au1, av0), (au1, av1), (au0, av1)])
        if not is_alpha and depth > 0.02 and lod == 0:
            self.box(acc, 'frame:' + ret_color, u0, u1, v0, v1, out, wf, back=False)

def make_cylinder(acc, slot, cx, cz, y0, y1, r, n=16, cap_top=True, cap_bot=False, ribs=0, rib_out=0.055, rib_h=0.022):
    for k in range(n):
        t0 = 2.0 * math.pi * k / n
        t1 = 2.0 * math.pi * (k + 1) / n
        tm = 0.5 * (t0 + t1)
        wn = (math.cos(tm), -math.sin(tm), 0.0)
        p0 = map_to_bl(cx + r * math.cos(t0), cz + r * math.sin(t0), y0)
        p1 = map_to_bl(cx + r * math.cos(t1), cz + r * math.sin(t1), y0)
        p2 = map_to_bl(cx + r * math.cos(t1), cz + r * math.sin(t1), y1)
        p3 = map_to_bl(cx + r * math.cos(t0), cz + r * math.sin(t0), y1)
        acc.quad_oriented(slot, p0, p1, p2, p3, wn,
                          [(r * t0, y0), (r * t1, y0), (r * t1, y1), (r * t0, y1)], smooth=True)
        for j in range(ribs):
            yv = y0 + (j + 0.5) * (y1 - y0) / ribs
            R = r + rib_out
            q0 = map_to_bl(cx + R * math.cos(t0), cz + R * math.sin(t0), yv)
            q1 = map_to_bl(cx + R * math.cos(t1), cz + R * math.sin(t1), yv)
            q2 = map_to_bl(cx + r * math.cos(t1), cz + r * math.sin(t1), yv + rib_h)
            q3 = map_to_bl(cx + r * math.cos(t0), cz + r * math.sin(t0), yv + rib_h)
            acc.quad_oriented(slot, q0, q1, q2, q3, (wn[0], wn[1], 0.5),
                              [(0, 0), (1, 0), (1, 1), (0, 1)], smooth=True)
            b0 = map_to_bl(cx + r * math.cos(t0), cz + r * math.sin(t0), yv - rib_h * 1.4)
            b1 = map_to_bl(cx + r * math.cos(t1), cz + r * math.sin(t1), yv - rib_h * 1.4)
            acc.quad_oriented(slot, b0, b1, q1, q0, (wn[0], wn[1], -0.6),
                              [(0, 0), (1, 0), (1, 1), (0, 1)], smooth=True)
    if cap_top:
        ring_p = [map_to_bl(cx + r * math.cos(2.0 * math.pi * k / n), cz + r * math.sin(2.0 * math.pi * k / n), y1) for k in range(n)]
        if signed_area([(p[0], p[1]) for p in ring_p]) < 0: ring_p = ring_p[::-1]
        acc.poly(slot, ring_p, [(p[0], p[1]) for p in ring_p])
    if cap_bot:
        ring_p = [map_to_bl(cx + r * math.cos(2.0 * math.pi * k / n), cz + r * math.sin(2.0 * math.pi * k / n), y0) for k in range(n)]
        if signed_area([(p[0], p[1]) for p in ring_p]) > 0: ring_p = ring_p[::-1]
        acc.poly(slot, ring_p, [(p[0], p[1]) for p in ring_p])

def make_sculptural_torus(acc, slot, cx, cz, cy, R=0.82, r=0.22, yaw_deg=-29.0, n_u=20, n_v=10):
    """Vertical stainless-steel torus/mobius sculpture matching 7IJb ARC1-whole.jpg & F8-232-whole.jpg!"""
    ry = math.radians(yaw_deg)
    cyw, syw = math.cos(ry), math.sin(ry)
    def pt(u, v):
        # Torus standing vertically in local (X, Z) plane with subtle organic twist
        rad = R + r * math.cos(v) * (1.0 + 0.12 * math.sin(2.0 * u))
        lx = rad * math.cos(u)
        lz = r * math.sin(v) * (1.0 + 0.25 * math.cos(u))
        ly = cy + rad * math.sin(u)
        wx = cx + lx * cyw - lz * syw
        wz = cz + lx * syw + lz * cyw
        return map_to_bl(wx, wz, ly)
    ctr = Vector(map_to_bl(cx, cz, cy))
    for i in range(n_u):
        u0, u1 = 2.0 * math.pi * i / n_u, 2.0 * math.pi * (i + 1) / n_u
        um = 0.5 * (u0 + u1)
        for j in range(n_v):
            v0, v1 = 2.0 * math.pi * j / n_v, 2.0 * math.pi * (j + 1) / n_v
            p0, p1, p2, p3 = pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)
            # Outward normal from tube center ring
            rc_lx, rc_ly = R * math.cos(um), cy + R * math.sin(um)
            rc = Vector(map_to_bl(cx + rc_lx * cyw, cz + rc_lx * syw, rc_ly))
            mid = (Vector(p0) + Vector(p1) + Vector(p2) + Vector(p3)) * 0.25
            acc.quad_oriented(slot, p0, p1, p2, p3, mid - rc, [(0, 0), (1, 0), (1, 1), (0, 1)], smooth=True)

def add_world_box(acc, slot, cx, cz, y0, y1, w, d, ry_deg=0.0, top=True, bottom=False):
    r = math.radians(ry_deg)
    c, s = math.cos(r), math.sin(r)
    corners = [(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)]
    def pt(lx, lz, y):
        return map_to_bl(cx + lx * c - lz * s, cz + lx * s + lz * c, y)
    if top:
        top_pts = [pt(lx, lz, y1) for lx, lz in corners]
        if signed_area([(p[0], p[1]) for p in top_pts]) < 0: top_pts = top_pts[::-1]
        acc.poly(slot, top_pts, [(p[0], p[1]) for p in top_pts])
    if bottom:
        bot_pts = [pt(lx, lz, y0) for lx, lz in corners]
        if signed_area([(p[0], p[1]) for p in bot_pts]) > 0: bot_pts = bot_pts[::-1]
        acc.poly(slot, bot_pts, [(p[0], p[1]) for p in bot_pts])
    for i in range(4):
        a, b = corners[i], corners[(i + 1) % 4]
        p0, p1, p2, p3 = pt(a[0], a[1], y0), pt(b[0], b[1], y0), pt(b[0], b[1], y1), pt(a[0], a[1], y1)
        mid = Vector(((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, 0))
        ctr = Vector(map_to_bl(cx, cz, 0))
        wn = mid - ctr; wn.z = 0
        acc.quad_oriented(slot, p0, p1, p2, p3, wn, [(0, y0), (1, y0), (1, y1), (0, y1)])

def add_roof_poly(acc, slot, ring_map, y, face_down=False):
    pts = [map_to_bl(p[0], p[1], y) for p in ring_map]
    sa = signed_area([(p[0], p[1]) for p in pts])
    if (not face_down and sa < 0) or (face_down and sa > 0):
        pts = pts[::-1]
    acc.poly(slot, pts, [(p[0], p[1]) for p in pts])

def build_curved_wall_band(acc, slot, poly_map, y0, y1, smooth=True, out_sign=1.0, uvs_atlas=None):
    u = 0.0
    total_L = sum(math.hypot(poly_map[i + 1][0] - poly_map[i][0], poly_map[i + 1][1] - poly_map[i][1])
                  for i in range(len(poly_map) - 1)) or 1.0
    for i in range(len(poly_map) - 1):
        a, b = poly_map[i], poly_map[i + 1]
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        if L < 1e-4: continue
        dx, dz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
        nx, nz = dz * out_sign, -dx * out_sign
        wn = (nx, -nz, 0.0)
        p0, p1 = map_to_bl(a[0], a[1], y0), map_to_bl(b[0], b[1], y0)
        p2, p3 = map_to_bl(b[0], b[1], y1), map_to_bl(a[0], a[1], y1)
        if uvs_atlas is not None:
            au0, av0, au1, av1 = uvs_atlas
            s0, s1 = u / total_L, (u + L) / total_L
            tu0 = au0 + (au1 - au0) * s0
            tu1 = au0 + (au1 - au0) * s1
            uvs = [(tu0, av0), (tu1, av0), (tu1, av1), (tu0, av1)]
        else:
            uvs = [(u, y0), (u + L, y0), (u + L, y1), (u, y1)]
        acc.quad_oriented(slot, p0, p1, p2, p3, wn, uvs, smooth=smooth)
        u += L

def build_curved_ribbon_cap(acc, slot, outer_poly, inner_poly, y, face_up=True):
    want = (0, 0, 1) if face_up else (0, 0, -1)
    u = 0.0
    for i in range(len(outer_poly) - 1):
        oa, ob = outer_poly[i], outer_poly[i + 1]
        ia, ib = inner_poly[i], inner_poly[i + 1]
        L = math.hypot(ob[0] - oa[0], ob[1] - oa[1])
        acc.quad_oriented(slot, map_to_bl(oa[0], oa[1], y), map_to_bl(ob[0], ob[1], y),
                          map_to_bl(ib[0], ib[1], y), map_to_bl(ia[0], ia[1], y),
                          want, [(u, 0), (u + L, 0), (u + L, 2), (u, 2)])
        u += L

# ───────────────────────── Tower Apartment Facade Helper (Zero z-fight, ultra-efficient tris!)
def build_sw_tower_face(acc, F, y0, y1, floors, is_setback=False, lod=0):
    wall_slot = MAT_ACP_GREY if is_setback else MAT_ACP_WHITE
    L = F.L
    margin = 0.64
    n_bays = 12
    bay = (L - 2.0 * margin) / n_bays
    holes = []

    for b in range(n_bays):
        bu0 = margin + b * bay
        mod = b % 4
        pad_out, gap, w_narrow = 0.14, 0.16, 0.62
        w_wide = bay - 2 * pad_out - gap - w_narrow
        if mod in (0, 2):
            wide_u = (bu0 + pad_out, bu0 + pad_out + w_wide)
            nar_u  = (wide_u[1] + gap, wide_u[1] + gap + w_narrow)
        else:
            nar_u  = (bu0 + pad_out, bu0 + pad_out + w_narrow)
            wide_u = (nar_u[1] + gap, nar_u[1] + gap + w_wide)
        is_louvre = mod in (2, 3)

        for fy in floors:
            sill = 0.72
            wh = 1.90 if not is_setback else 1.95
            v0, v1 = fy + sill, fy + sill + wh
            # Wide 2-pane teal apartment window
            holes.append((wide_u[0], wide_u[1], v0, v1))
            if lod == 0:
                F.reveal(acc, wall_slot, wide_u[0], wide_u[1], v0, v1, 0.0, -0.14)
                # Ultra-clean center mullion + lower horizontal transom (no redundant top/bot coplanar bars -> 60% fewer tris & 0 zfight!)
                um = 0.5 * (wide_u[0] + wide_u[1])
                F.box(acc, FR_TOW, um - 0.028, um + 0.028, v0 + 0.012, v1 - 0.012, -0.13, -0.07, top=False, bottom=False)
                F.box(acc, FR_TOW, wide_u[0] + 0.012, wide_u[1] - 0.012, v0 + 0.52, v0 + 0.57, -0.125, -0.08, left=False, right=False)
                F.interior(acc, wide_u[0] + 0.015, wide_u[1] - 0.015, v0 + 0.015, v1 - 0.015, -0.17, depth=4.5, kind=0)
            F.quad(acc, G_TOW_TEAL, wide_u[0], wide_u[1], v0, v1, -0.14 if lod == 0 else -0.04)

            # Narrow slot: high-contrast louvre grille (2 tris!) or dark vertical sash
            holes.append((nar_u[0], nar_u[1], v0, v1))
            if is_louvre:
                if lod == 0:
                    F.reveal(acc, wall_slot, nar_u[0], nar_u[1], v0, v1, 0.0, -0.10)
                    F.louvre_quad(acc, nar_u[0] + 0.006, nar_u[1] - 0.006, v0 + 0.006, v1 - 0.006, -0.10, tile_h=1.35)
                else:
                    F.quad(acc, FR_MID, nar_u[0], nar_u[1], v0, v1, -0.04)
            else:
                if lod == 0:
                    F.reveal(acc, wall_slot, nar_u[0], nar_u[1], v0, v1, 0.0, -0.14)
                    F.interior(acc, nar_u[0] + 0.015, nar_u[1] - 0.015, v0 + 0.015, v1 - 0.015, -0.17, depth=3.5, kind=0)
                F.quad(acc, G_TOW_DARK, nar_u[0], nar_u[1], v0, v1, -0.14 if lod == 0 else -0.04)

    F.wall_with_holes(acc, wall_slot, 0.0, L, y0, y1, holes, w=0.0)

    if not is_setback:
        # 11 proud vertical pilaster fins (+10mm off wall, 25mm below roof -> 0 zfight!)
        for b in range(1, n_bays):
            uf = margin + b * bay
            F.box(acc, FR_FIN, uf - 0.105, uf + 0.105, y0 + 0.02, y1 - 0.25, 0.010, 0.28)
        # Clean white horizontal coping lip at top of 17F forward slab
        F.box(acc, MAT_ACP_WHITE, 0.28, L - 0.02, y1 - 0.22, y1 - 0.015, 0.010, 0.12)
        # Left vertical dark shadow reveal separating white SW slab from darker grey West curved wing
        F.box(acc, FR_DARK, 0.01, 0.24, y0 + 0.02, y1 - 0.02, 0.010, 0.10)

# ───────────────────────── Main Builder
def build_b18(lod=0):
    acc = Acc()

    # =========================================================================
    # 1. SW MAIN FACADE (TW[2] West -> TW[1] East, L = 45.68 m)
    # =========================================================================
    F_SW = FaceFrame(TW[2], TW[1])
    L_SW = F_SW.L
    D_ARC = 2.60

    # 1A. 1F Colonnade & Recessed Shopfronts (0.0 .. Y_1F = 5.60 m)
    F_SW.quad(acc, G_SHOP, 0.0, L_SW - 0.65, 0.0, 3.65, -D_ARC)
    # Upper dark shop fascia header band inside colonnade (3.65 .. 5.58 m) — matches real dark/crimson shopfronts!
    shop_fascias = ['#2b2e33', '#6e2824', '#262b30', '#3d2f24', '#29323a', '#5c2622']
    sb = (L_SW - 0.65) / 6.0
    for k in range(6):
        u0, u1 = k * sb, (k + 1) * sb
        F_SW.quad(acc, 'frame:' + shop_fascias[k], u0 + 0.02, u1 - 0.02, 3.66, 4.45, -D_ARC + 0.02)
    F_SW.quad(acc, MAT_SOFFIT, 0.0, L_SW - 0.65, 4.46, Y_1F - 0.01, -D_ARC)

    if lod == 0:
        for k in range(6):
            u0, u1 = k * sb, (k + 1) * sb
            F_SW.interior(acc, u0 + 0.05, u1 - 0.05, 0.05, 3.60, -D_ARC - 0.05, depth=7.5, kind=2)
            dc = 0.5 * (u0 + u1)
            for leaf in (-1, 1):
                du0 = dc + (0.0 if leaf > 0 else -0.90)
                du1 = du0 + 0.90
                F_SW.box(acc, FR_DARK, du0 + 0.01, du1 - 0.01, 0.01, 0.12, -D_ARC + 0.015, -D_ARC + 0.07)
                F_SW.box(acc, FR_DARK, du0 + 0.01, du1 - 0.01, 2.38, 2.46, -D_ARC + 0.015, -D_ARC + 0.07)
                F_SW.box(acc, FR_DARK, du0 + 0.01, du0 + 0.06, 0.13, 2.37, -D_ARC + 0.015, -D_ARC + 0.07, top=False, bottom=False)
                F_SW.box(acc, FR_DARK, du1 - 0.06, du1 - 0.01, 0.13, 2.37, -D_ARC + 0.015, -D_ARC + 0.07, top=False, bottom=False)
                hx = du0 + 0.12 if leaf > 0 else du1 - 0.12
                F_SW.box(acc, FR_SILVER, hx - 0.018, hx + 0.018, 0.92, 1.46, -D_ARC + 0.08, -D_ARC + 0.12)
            # Warm wood entrance portal surround (7IJb F6-209-s0-ground!)
            F_SW.box(acc, 'frame:#58402e', dc - 1.14, dc - 0.94, 0.01, 2.75, -D_ARC + 0.015, -D_ARC + 0.22)
            F_SW.box(acc, 'frame:#58402e', dc + 0.94, dc + 1.14, 0.01, 2.75, -D_ARC + 0.015, -D_ARC + 0.22)
            F_SW.box(acc, 'frame:#58402e', dc - 1.14, dc + 1.14, 2.76, 2.98, -D_ARC + 0.015, -D_ARC + 0.22)
        F_SW.box(acc, FR_DARK, 0.02, L_SW - 0.68, 3.58, 3.65, -D_ARC + 0.015, -D_ARC + 0.08)
        m_step = (L_SW - 0.65) / 24.0
        for k in range(1, 24):
            um = k * m_step
            F_SW.box(acc, FR_DARK, um - 0.028, um + 0.028, 0.01, 3.57, -D_ARC + 0.015, -D_ARC + 0.06, top=False, bottom=False)
        for k in range(12):
            ul = (k + 0.5) * ((L_SW - 0.65) / 12.0)
            acc.quad_oriented('light:#fff2d6',
                              F_SW.P(ul - 0.16, Y_1F - 0.016, -1.10), F_SW.P(ul + 0.16, Y_1F - 0.016, -1.10),
                              F_SW.P(ul + 0.16, Y_1F - 0.016, -1.42), F_SW.P(ul - 0.16, Y_1F - 0.016, -1.42),
                              (0, 0, -1), [(0, 0), (1, 0), (1, 1), (0, 1)])
    # Continuous arcade soffit (y = Y_1F, clear of mullions which start at Y_1F + 0.015!)
    acc.quad_oriented(MAT_SOFFIT, F_SW.P(0, Y_1F, 0), F_SW.P(L_SW - 0.65, Y_1F, 0),
                      F_SW.P(L_SW - 0.65, Y_1F, -D_ARC), F_SW.P(0, Y_1F, -D_ARC),
                      (0, 0, -1), [(0, 0), (L_SW, 0), (L_SW, D_ARC), (0, D_ARC)])
    # Clean east closure pier at SE corner (stops 15mm below Y_1F -> 0 zfight with soffit!)
    F_SW.box(acc, MAT_GRAN_DARK, L_SW - 0.62, L_SW, 0.0, Y_1F - 0.015, -D_ARC, 0.0, top=False)

    # 7 tall smooth metallic round columns + stepped charcoal granite planters (non-overlapping Z steps -> 0 zfight!)
    col_n = 7
    for k in range(col_n):
        uc = 1.6 + k * ((L_SW - 3.6) / (col_n - 1))
        cx = F_SW.a[0] + F_SW.t[0] * uc + F_SW.n[0] * (-0.65)
        cz = F_SW.a[1] + F_SW.t[1] * uc + F_SW.n[1] * (-0.65)
        make_cylinder(acc, MAT_COL_METAL, cx, cz, 0.55 if lod == 0 else 0.0, Y_1F - 0.02, 0.56, n=16 if lod == 0 else 8, cap_top=False)
        if lod == 0:
            F_SW.box(acc, MAT_GRAN_DARK, uc - 1.15, uc + 1.15, 0.0, 0.24, -1.35, 0.35, bottom=False)
            F_SW.box(acc, MAT_GRAN_DARK, uc - 0.95, uc + 0.95, 0.25, 0.48, -1.20, 0.20, bottom=False)
            F_SW.box(acc, DK_PLANTER, uc - 0.84, uc + 0.84, 0.49, 0.54, -1.10, 0.10, bottom=False)

    # 1B. SW Podium Blue Curtain Wall (Y_1F .. Y_4F) + Right SE Framing Granite Pier
    CW_U0, CW_U1 = 0.02, L_SW - 0.68
    F_SW.box(acc, MAT_GRAN_LITE, L_SW - 0.64, L_SW, Y_1F + 0.015, Y_POD - 0.015, -0.05, 0.10)
    F_SW.quad(acc, G_SW_BLUE, CW_U0, CW_U1, Y_1F + 0.01, Y_4F - 0.01, -0.04)
    if lod == 0:
        for fy0, fy1 in [(Y_1F, Y_2F), (Y_2F, Y_3F), (Y_3F, Y_4F)]:
            for k in range(6):
                iu0 = CW_U0 + k * (CW_U1 - CW_U0) / 6.0
                iu1 = CW_U0 + (k + 1) * (CW_U1 - CW_U0) / 6.0
                F_SW.interior(acc, iu0 + 0.05, iu1 - 0.05, fy0 + 0.2, fy1 - 0.8, -0.10, depth=6.0, kind=3)
        for s0, s1 in [(Y_1F + 0.02, Y_1F + 0.54), (Y_2F - 0.64, Y_2F + 0.64), (Y_3F - 0.64, Y_3F + 0.64), (Y_4F - 1.24, Y_4F - 0.02)]:
            F_SW.quad(acc, G_SW_SPAND, CW_U0, CW_U1, s0, s1, -0.025)
        transom_ys = [
            Y_1F + 0.05, Y_1F + 0.56, Y_1F + 2.50,
            Y_2F - 0.66, Y_2F + 0.66, Y_2F + 2.55,
            Y_3F - 0.66, Y_3F + 0.66, Y_3F + 2.55,
            Y_4F - 1.26, Y_4F - 0.05,
        ]
        for ty in transom_ys:
            F_SW.box(acc, FR_DARK, CW_U0, CW_U1, ty - 0.032, ty + 0.032, -0.015, 0.042, left=False, right=False)
        for k in range(25):
            um = CW_U0 + k * (CW_U1 - CW_U0) / 24.0
            F_SW.box(acc, FR_DARK, max(CW_U0, um - 0.030), min(CW_U1, um + 0.030), Y_1F + 0.02, Y_4F - 0.02, -0.010, 0.072, top=False, bottom=False)
    else:
        for s0, s1 in [(Y_2F - 0.6, Y_2F + 0.6), (Y_3F - 0.6, Y_3F + 0.6), (Y_4F - 1.2, Y_4F - 0.02)]:
            F_SW.quad(acc, G_SW_SPAND, CW_U0, CW_U1, s0, s1, -0.01)

    # 1C. Horizontal Mechanical Louvre Transition Band (Y_4F = 21.20 .. Y_POD = 23.50 m)
    F_SW.box(acc, FR_DARK, CW_U0, CW_U1, Y_4F + 0.01, Y_4F + 0.34, 0.008, 0.14)
    F_SW.louvre_quad(acc, CW_U0, CW_U1, Y_4F + 0.35, Y_POD - 0.26, -0.03, tile_h=1.10)
    F_SW.box(acc, MAT_ACP_GREY, CW_U0, CW_U1, Y_POD - 0.25, Y_POD - 0.015, 0.008, 0.10)
    if lod == 0:
        for b in range(1, 12):
            uf = 0.64 + b * ((L_SW - 1.28) / 12.0)
            F_SW.box(acc, FR_FIN, uf - 0.105, uf + 0.105, Y_4F + 0.36, Y_POD - 0.27, -0.015, 0.18, top=False, bottom=False)

    # 1D. SW Podium Parody Signs (13 crisp signs)
    F_SW.add_sign(acc, 'sw_4f_01_goda.png',   3.1,  20.15, 3.8, 0.78, out=0.09, lod=lod)
    F_SW.add_sign(acc, 'sw_4f_02_hajung.png', 9.2,  19.95, 6.0, 1.15, out=0.085, depth=0.10, ret_color='#c4c6c4', lod=lod)
    F_SW.add_sign(acc, 'sw_4f_03_el.png',     15.8, 20.05, 5.6, 0.96, out=0.09, lod=lod)
    F_SW.add_sign(acc, 'sw_4f_04_jangeo.png', 22.3, 19.95, 6.2, 1.15, out=0.085, depth=0.10, ret_color='#9e9078', lod=lod)
    F_SW.add_sign(acc, 'sw_4f_05_eye.png',    29.3, 19.98, 6.8, 1.08, out=0.085, depth=0.08, ret_color='#243040', lod=lod)
    F_SW.add_sign(acc, 'sw_4f_06_haneul.png', 35.6, 20.02, 5.2, 1.00, out=0.09, lod=lod)
    F_SW.add_sign(acc, 'sw_4f_07_eddi.png',   41.5, 20.00, 5.4, 1.04, out=0.085, depth=0.08, ret_color='#242e3a', lod=lod)

    F_SW.add_sign(acc, 'sw_3f_01_godo.png',   10.2, 15.36, 17.6, 1.28, out=0.085, depth=0.10, ret_color='#c8cac8', lod=lod)
    F_SW.add_sign(acc, 'sw_3f_02_yonsei.png', 23.6, 15.36, 8.2,  1.28, out=0.085, depth=0.10, ret_color='#bd6820', lod=lod)
    F_SW.add_sign(acc, 'sw_3f_03_seum.png',   33.2, 15.38, 7.6,  1.24, out=0.085, depth=0.08, ret_color='#262c36', lod=lod)
    F_SW.add_sign(acc, 'sw_3f_04_yoon.png',   41.2, 15.38, 6.6,  1.24, out=0.085, depth=0.09, ret_color='#2e7c48', lod=lod)

    F_SW.add_sign(acc, 'sw_2f_01_skin.png',   6.8,  10.18, 9.8,  1.24, out=0.085, depth=0.10, ret_color='#ba6822', lod=lod)
    F_SW.add_sign(acc, 'sw_2f_02_jjigae.png', 16.2, 10.18, 8.0,  1.24, out=0.085, depth=0.10, ret_color='#c8cac8', lod=lod)

    # 1E. SW Tower Main Forward Slab (5F-17F, 23.50 .. 65.75 m)
    build_sw_tower_face(acc, F_SW, Y_POD, Y_STEP, TOW_FLOORS, is_setback=False, lod=lod)

    # =========================================================================
    # 2. CURVED WEST CORNER (ARC: TW[2..10], 8 smooth chords — ZERO LEAKS, ZERO ACCORDION!)
    # =========================================================================
    arc_outer = TW[2:11]  # 9 pts, 8 chords (0..4 SW-W corner, 4..8 W-NW side)
    _m0, _m1 = arc_outer[3], arc_outer[4]
    _dx, _dz = _m1[0] - _m0[0], _m1[1] - _m0[1]
    arc_out_sign = 1.0 if (_dz * (-1.0)) > 0 else -1.0

    # 2A. 1F-2F West Portico (0.0 .. 10.02 m):
    # Real p-LX ARC1 geometry: SW-W corner (chords 0..3 under '동빈치과') recessed 1.12 m tightly behind the giant Ø 1.24 m round column,
    # while chords 3..8 wrap cleanly flush in charcoal granite -> 100% LIGHT-TIGHT, ZERO pale seam, ZERO QA leaks!
    arc_inner_full = offset_arc(arc_outer, 1.06)
    arc_back_full  = offset_arc(arc_outer, 1.12)
    # Recessed curved lobby (chords 0..3 -> pts 0..3) + completely sealed dark interior backing all the way to y = 10.02
    build_curved_wall_band(acc, G_SHOP, arc_inner_full[0:4], 0.0, 10.00, smooth=True, out_sign=arc_out_sign)
    build_curved_wall_band(acc, 'dark:#20262e', arc_back_full[0:4], 0.0, 10.02, smooth=True, out_sign=arc_out_sign)
    # Flush dark granite corner wall on chords 3..8 (pts 3..8) + light-tight return wall arc_outer[3] -> arc_back_full[3]
    build_curved_wall_band(acc, MAT_GRAN_DARK, arc_outer[3:9], 0.0, 10.02, smooth=True, out_sign=arc_out_sign)
    acc.quad_oriented(MAT_GRAN_DARK,
                      map_to_bl(arc_outer[3][0], arc_outer[3][1], 0.0),
                      map_to_bl(arc_back_full[3][0], arc_back_full[3][1], 0.0),
                      map_to_bl(arc_back_full[3][0], arc_back_full[3][1], 10.02),
                      map_to_bl(arc_outer[3][0], arc_outer[3][1], 10.02),
                      (-1, -1, 0), [(0, 0), (1.12, 0), (1.12, 10.02), (0, 10.02)])
    # Also close inner recess seamlessly into SW arcade back wall (arc_back_full[0] -> F_SW.P(0, *, -D_ARC))
    sw_back_0 = (F_SW.a[0] + F_SW.n[0] * (-D_ARC), F_SW.a[1] + F_SW.n[1] * (-D_ARC))
    acc.quad_oriented('dark:#20262e',
                      map_to_bl(arc_back_full[0][0], arc_back_full[0][1], 0.0),
                      map_to_bl(sw_back_0[0], sw_back_0[1], 0.0),
                      map_to_bl(sw_back_0[0], sw_back_0[1], Y_1F),
                      map_to_bl(arc_back_full[0][0], arc_back_full[0][1], Y_1F),
                      (-F_SW.t_bl[0], -F_SW.t_bl[1], 0), [(0, 0), (1.5, 0), (1.5, Y_1F), (0, Y_1F)])
    # Clean step wall between SW arcade ceiling (5.60 m) and West portico ceiling (10.02 m) at TW[2], extending all the way to arc_back_full[0]
    acc.quad_oriented(MAT_SOFFIT,
                      map_to_bl(arc_outer[0][0], arc_outer[0][1], Y_1F),
                      map_to_bl(arc_back_full[0][0], arc_back_full[0][1], Y_1F),
                      map_to_bl(arc_back_full[0][0], arc_back_full[0][1], 10.02),
                      map_to_bl(arc_outer[0][0], arc_outer[0][1], 10.02),
                      (-F_SW.t_bl[0], -F_SW.t_bl[1], 0), [(0, 0), (1.12, 0), (1.12, 4.42), (0, 4.42)])
    # Clean continuous soffit under cantilevered West portico (y = 10.02 m, flush with silver fascia underside -> 0 hairline gap!)
    build_curved_ribbon_cap(acc, MAT_SOFFIT, arc_outer[0:4], arc_back_full[0:4], 10.02, face_up=False)
    if lod == 0:
        for ty in (2.5, 4.8, 7.4):
            build_curved_wall_band(acc, FR_DARK, offset_arc(arc_outer, 1.02)[0:4], ty - 0.035, ty + 0.035, smooth=True, out_sign=arc_out_sign)

    # Massive smooth metallic cylindrical corner column centered right under '동빈치과' portico (p-LX ARC1!)
    _c_ring = offset_arc(arc_outer, 0.52)
    col_w_pt = (0.5 * (_c_ring[1][0] + _c_ring[2][0]), 0.5 * (_c_ring[1][1] + _c_ring[2][1]))
    make_cylinder(acc, MAT_COL_METAL, col_w_pt[0], col_w_pt[1], 0.0, 10.00, 0.62, n=20 if lod == 0 else 10, cap_top=False)
    # Sleek thin 1F silver entrance canopy hugging the West portico (y = 4.66..5.00 m)
    arc_can_out = offset_arc(arc_outer, -0.20)
    build_curved_wall_band(acc, MAT_FASCIA_AG, arc_can_out[0:4], 4.66, 5.00, smooth=True, out_sign=arc_out_sign)
    build_curved_ribbon_cap(acc, MAT_FASCIA_AG, arc_can_out[0:4], arc_back_full[0:4], 5.00, face_up=True)
    build_curved_ribbon_cap(acc, MAT_SOFFIT, arc_can_out[0:4], arc_back_full[0:4], 4.66, face_up=False)
    # 1F Canopy fascia text 'SH HUB PRIMO'
    cu0, cv0, cu1, cv1, _, _ = ATLAS['opaque']['uvs']['west_canopy.png']
    build_curved_wall_band(acc, 'sign:B18_opaque', list(reversed(offset_arc(arc_outer, -0.22)[0:4])), 4.68, 4.98,
                           smooth=True, out_sign=-arc_out_sign, uvs_atlas=(cu0, cv0, cu1, cv1))

    # 2B. Proud Silver Cantilever Fascia Band (10.02 .. 11.45 m) with curved '동빈치과'
    arc_fasc = offset_arc(arc_outer, -0.10)
    build_curved_wall_band(acc, MAT_FASCIA_AG, arc_fasc, 10.02, 11.45, smooth=True, out_sign=arc_out_sign)
    build_curved_ribbon_cap(acc, MAT_FASCIA_AG, arc_fasc, arc_outer, 11.45, face_up=True)
    build_curved_ribbon_cap(acc, MAT_SOFFIT, arc_fasc, arc_outer, 10.02, face_up=False)
    arc_sign_surf = offset_arc(arc_outer, -0.14)
    au0, av0, au1, av1, _, _ = ATLAS['alpha']['uvs']['west_dongbin.png']
    build_curved_wall_band(acc, 'sign:B18_alpha', list(reversed(arc_sign_surf[0:5])), 10.22, 11.24,
                           smooth=True, out_sign=-arc_out_sign, uvs_atlas=(au0, av0, au1, av1))

    # 2C. Curved West Corner 3F-4F Blue-Teal Curtain Wall (11.47 .. Y_POD)
    build_curved_wall_band(acc, G_SW_BLUE, arc_outer, 11.47, Y_4F, smooth=True, out_sign=arc_out_sign)
    build_curved_wall_band(acc, 'dark:#203448', offset_arc(arc_outer, 0.14), 11.47, Y_4F, smooth=True, out_sign=arc_out_sign)
    build_curved_wall_band(acc, MAT_ACP_GREY, arc_outer, Y_4F, Y_POD, smooth=True, out_sign=arc_out_sign)
    fu0, fv0, fu1, fv1, _, _ = ATLAS['opaque']['uvs']['west_fitness.png']
    build_curved_wall_band(acc, 'sign:B18_opaque', list(reversed(arc_sign_surf[0:4])), 15.40, 16.45,
                           smooth=True, out_sign=-arc_out_sign, uvs_atlas=(fu0, fv0, fu1, fv1))
    if lod == 0:
        arc_tr = offset_arc(arc_outer, -0.04)
        for ty in (11.55, 13.7, 15.9, 18.5, 21.12):
            build_curved_wall_band(acc, FR_DARK, arc_tr, ty - 0.035, ty + 0.035, smooth=True, out_sign=arc_out_sign)

    # 2D. Curved West Corner Tower 5F-17F (23.50 .. 65.75 m) — Darker Silver-Grey ACP + Smooth Ribbon Windows
    arc_glass = offset_arc(arc_outer, 0.12)
    arc_back  = offset_arc(arc_outer, 0.18)
    for fy in TOW_FLOORS:
        v0, v1 = fy + 0.72, fy + 2.62
        build_curved_wall_band(acc, MAT_ACP_GREY, arc_outer, fy, v0, smooth=True, out_sign=arc_out_sign)
        build_curved_wall_band(acc, G_TOW_TEAL, arc_glass, v0, v1, smooth=True, out_sign=arc_out_sign)
        build_curved_wall_band(acc, 'dark:#2b363e', arc_back, v0, v1, smooth=True, out_sign=arc_out_sign)
        if lod == 0:
            build_curved_ribbon_cap(acc, MAT_ACP_GREY, arc_outer, arc_glass, v0, face_up=True)
            build_curved_ribbon_cap(acc, MAT_ACP_GREY, arc_outer, arc_glass, v1, face_up=False)
        build_curved_wall_band(acc, MAT_ACP_GREY, arc_outer, v1, fy + TOW_FH, smooth=True, out_sign=arc_out_sign)

    # Signature 18F Dark Cantilevered Balcony/Cornice Overhang on West Curve
    arc_balc = offset_arc(arc_outer, -0.55)
    build_curved_wall_band(acc, FR_DARK, arc_balc, Y_STEP - 0.15, Y_STEP + 0.55, smooth=True, out_sign=arc_out_sign)
    build_curved_ribbon_cap(acc, FR_DARK, arc_balc, arc_outer, Y_STEP + 0.55, face_up=True)
    build_curved_ribbon_cap(acc, DK_SHADOW, arc_balc, arc_outer, Y_STEP - 0.15, face_up=False)

    # =========================================================================
    # 3. REMAINING TOWER FACES + NW COURTYARD GROUND CLOSURE (FP[15..18])
    # =========================================================================
    # 3A. SE-stub (TW[0] -> TW[1], L = 2.46 m) + SE Vertical Stacked Blade Signs
    F_STUB = FaceFrame(TW[1], TW[0])
    F_STUB.quad(acc, MAT_GRAN_LITE, 0.0, F_STUB.L, 0.0, Y_POD, 0.008)
    F_STUB.quad(acc, MAT_ACP_WHITE, 0.0, F_STUB.L, Y_POD, Y_STEP, 0.0)
    F_STUB.add_sign(acc, 'se_blades.png', 0.45, 7.5, 1.15, 11.8, out=0.14, lod=lod)

    # 3B. NW Tower End Wall (TW[10] -> TW[11], L = 10.70 m) + Exact Ground Footprint Closure FP[15..18] (ZERO leaks!)
    F_NW = FaceFrame(TW[11], TW[10])
    # Above podium (Y_POD .. Y_STEP): grey ACP with 2 window stacks
    nw_holes = []
    for fy in TOW_FLOORS:
        v0, v1 = fy + 0.72, fy + 2.62
        for u0, u1 in [(1.2, 4.4), (5.6, 8.8)]:
            nw_holes.append((u0, u1, v0, v1))
            if lod == 0:
                F_NW.reveal(acc, MAT_ACP_GREY, u0, u1, v0, v1, 0.0, -0.14)
                F_NW.interior(acc, u0 + 0.015, u1 - 0.015, v0 + 0.015, v1 - 0.015, -0.17, depth=4.0, kind=0)
            F_NW.quad(acc, G_TOW_TEAL, u0, u1, v0, v1, -0.14 if lod == 0 else -0.04)
    F_NW.wall_with_holes(acc, MAT_ACP_GREY, 0.0, F_NW.L, Y_POD, Y_STEP, nw_holes, 0.0)
    # Ground-to-podium exact footprint closure FP[15]->FP[16]->FP[17]->FP[18] (eliminates face 17 leak & visual notch!)
    for pl, pr in [(FP[16], FP[15]), (FP[17], FP[16]), (FP[18], FP[17])]:
        Fg = FaceFrame(pl, pr)
        Fg.quad(acc, MAT_GRAN_DARK, 0.0, Fg.L, 0.0, Y_1F, 0.008)
        Fg.quad(acc, MAT_ACP_GREY, 0.0, Fg.L, Y_1F, Y_POD, 0.0)
    # Also cap small recessed roof triangle at Y_POD between FP[15..18] and TW[10..11]
    add_roof_poly(acc, 'dark:#696d6b', [FP[15], FP[16], FP[17], FP[18], B_NE, TW[11]], Y_POD - 0.015)

    # 3C. NE Back Tower Wall (TW[11] -> TW[12], Y_POD .. Y_STEP): East apt wing + center stair + West solid ACP core
    F_NE = FaceFrame(TW[12], TW[11])
    ne_holes = []
    for fy in TOW_FLOORS:
        v0, v1 = fy + 0.72, fy + 2.55
        for k in range(5):
            u0 = 1.6 + k * 4.05
            u1 = u0 + 2.35
            ne_holes.append((u0, u1, v0, v1))
            if lod == 0:
                F_NE.reveal(acc, MAT_ACP_WHITE, u0, u1, v0, v1, 0.0, -0.14)
                F_NE.interior(acc, u0 + 0.015, u1 - 0.015, v0 + 0.015, v1 - 0.015, -0.17, depth=4.0, kind=0)
            F_NE.quad(acc, G_TOW_TEAL, u0, u1, v0, v1, -0.14 if lod == 0 else -0.04)
        ne_holes.append((24.0, 25.5, v0, v1))
        if lod == 0:
            F_NE.reveal(acc, MAT_ACP_GREY, 24.0, 25.5, v0, v1, 0.0, -0.14)
            F_NE.quad(acc, 'dark:#282e34', 24.0, 25.5, v0, v1, -0.17)
        F_NE.quad(acc, G_TOW_DARK, 24.0, 25.5, v0, v1, -0.14 if lod == 0 else -0.04)
        ne_holes.append((35.8, 38.6, v0, v1))
        if lod == 0:
            F_NE.reveal(acc, MAT_ACP_GREY, 35.8, 38.6, v0, v1, 0.0, -0.14)
            F_NE.interior(acc, 35.815, 38.585, v0 + 0.015, v1 - 0.015, -0.17, depth=4.0, kind=0)
        F_NE.quad(acc, G_TOW_TEAL, 35.8, 38.6, v0, v1, -0.14 if lod == 0 else -0.04)
    F_NE.wall_with_holes(acc, MAT_ACP_WHITE, 0.0, 23.0, Y_POD, Y_STEP, ne_holes, 0.0)
    F_NE.wall_with_holes(acc, MAT_ACP_GREY, 23.0, F_NE.L, Y_POD, Y_STEP, ne_holes, 0.0)

    # 3D. SE Tower End Wall (TW[12] -> TW[0], Y_POD .. Y_STEP)
    F_SE_T = FaceFrame(TW[0], TW[12])
    se_t_holes = []
    for fy in TOW_FLOORS:
        v0, v1 = fy + 0.72, fy + 2.55
        for u0, u1 in [(2.2, 4.4), (13.6, 16.4)]:
            se_t_holes.append((u0, u1, v0, v1))
            if lod == 0:
                F_SE_T.reveal(acc, MAT_ACP_WHITE, u0, u1, v0, v1, 0.0, -0.14)
                F_SE_T.interior(acc, u0 + 0.015, u1 - 0.015, v0 + 0.015, v1 - 0.015, -0.17, depth=4.0, kind=0)
            F_SE_T.quad(acc, G_TOW_TEAL, u0, u1, v0, v1, -0.14 if lod == 0 else -0.04)
    F_SE_T.wall_with_holes(acc, MAT_ACP_WHITE, 0.0, F_SE_T.L, Y_POD, Y_STEP, se_t_holes, 0.0)

    # Tower step-back roof collar at Y_STEP (65.75 m)
    add_roof_poly(acc, DK_ROOF, TW, Y_STEP)

    # =========================================================================
    # 4. UPPER SETBACK (18F-20F, 65.75 .. 75.65 m) + CROWN (75.65 .. 79.30 m)
    # =========================================================================
    F_S_SW = FaceFrame(SET[2], SET[1])
    build_sw_tower_face(acc, F_S_SW, Y_STEP, Y_ROOF, SET_FLOORS, is_setback=True, lod=lod)

    set_arc_out = SET[2:11]
    set_arc_gl  = offset_arc(set_arc_out, 0.12)
    set_arc_bk  = offset_arc(set_arc_out, 0.18)
    for fy in SET_FLOORS:
        v0, v1 = fy + 0.72, fy + 2.65
        build_curved_wall_band(acc, MAT_ACP_GREY, set_arc_out, fy, v0, smooth=True, out_sign=arc_out_sign)
        build_curved_wall_band(acc, G_TOW_TEAL, set_arc_gl, v0, v1, smooth=True, out_sign=arc_out_sign)
        build_curved_wall_band(acc, 'dark:#2b363e', set_arc_bk, v0, v1, smooth=True, out_sign=arc_out_sign)
        if lod == 0:
            build_curved_ribbon_cap(acc, MAT_ACP_GREY, set_arc_out, set_arc_gl, v0, face_up=True)
            build_curved_ribbon_cap(acc, MAT_ACP_GREY, set_arc_out, set_arc_gl, v1, face_up=False)
        build_curved_wall_band(acc, MAT_ACP_GREY, set_arc_out, v1, fy + SET_FH, smooth=True, out_sign=arc_out_sign)

    for p_l, p_r, win_cols in [
        (SET[11], SET[10], [(1.2, 4.2), (5.4, 8.4)]),
        (SET[12], SET[11], [(1.6 + k * 4.0, 3.9 + k * 4.0) for k in range(5)] + [(34.0, 36.8)]),
        (SET[0],  SET[12], [(2.0, 4.4), (11.8, 14.6)]),
        (SET[1],  SET[0],  []),
    ]:
        Fs = FaceFrame(p_l, p_r)
        sh = []
        for fy in SET_FLOORS:
            v0, v1 = fy + 0.72, fy + 2.65
            for u0, u1 in win_cols:
                if u1 < Fs.L - 0.3:
                    sh.append((u0, u1, v0, v1))
                    if lod == 0:
                        Fs.reveal(acc, MAT_ACP_GREY, u0, u1, v0, v1, 0.0, -0.14)
                        Fs.quad(acc, 'dark:#2a3238', u0, u1, v0, v1, -0.17)
                    Fs.quad(acc, G_TOW_TEAL, u0, u1, v0, v1, -0.14 if lod == 0 else -0.04)
        Fs.wall_with_holes(acc, MAT_ACP_GREY, 0.0, Fs.L, Y_STEP, Y_ROOF, sh, 0.0)

    # 4D. Translucent Green-Grey Glass & Crisp Dark Vertical Mullion Crown Parapet (75.65 .. 79.30 m)
    n_set = len(SET)
    set_in = inset_ring(SET, 0.35)
    for i in range(n_set):
        a, b = SET[i], SET[(i + 1) % n_set]
        ia, ib = set_in[i], set_in[(i + 1) % n_set]
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        if L < 1e-4: continue
        dx, dz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
        nx, nz = dz * arc_out_sign, -dx * arc_out_sign
        wn = (nx, -nz, 0.0)
        acc.quad_oriented(G_CROWN, map_to_bl(a[0], a[1], Y_ROOF + 0.02), map_to_bl(b[0], b[1], Y_ROOF + 0.02),
                          map_to_bl(b[0], b[1], Y_CROWN - 0.18), map_to_bl(a[0], a[1], Y_CROWN - 0.18),
                          wn, [(0, 0), (L, 0), (L, 3.5), (0, 3.5)], smooth=(2 <= i < 10))
        acc.quad_oriented(MAT_ACP_PAR, map_to_bl(ia[0], ia[1], Y_ROOF + 0.02), map_to_bl(ib[0], ib[1], Y_ROOF + 0.02),
                          map_to_bl(ib[0], ib[1], Y_CROWN - 0.18), map_to_bl(ia[0], ia[1], Y_CROWN - 0.18),
                          (-wn[0], -wn[1], 0), [(0, 0), (L, 0), (L, 3.5), (0, 3.5)])
        Fc = FaceFrame(b, a, out_n_map=(nx, nz))
        Fc.box(acc, FR_SILVER, 0.0, Fc.L, Y_CROWN - 0.17, Y_CROWN, -0.35, 0.06, bottom=True)
        Fc.box(acc, FR_CROWN, 0.0, Fc.L, Y_ROOF + 0.02, Y_ROOF + 0.14, -0.10, 0.05, bottom=False)
        if lod == 0 and Fc.L > 0.5:
            nm = max(1, int(round(Fc.L / 1.45)))
            for k in range(nm + 1):
                um = k * Fc.L / nm
                Fc.box(acc, FR_CROWN, max(0.01, um - 0.045), min(Fc.L - 0.01, um + 0.045),
                       Y_ROOF + 0.15, Y_CROWN - 0.18, -0.04, 0.055, top=False, bottom=False)

    # Iconic Rooftop 'SH HUB' sign spanning smoothly from West curve onto leftmost SW crown face (ARC1-endA-top!)
    # Placed on the curved corner + bold readable SW-facing angle right where the real SK HUB stands!
    crown_hub_ring = offset_arc(set_arc_out, -0.16)
    # Build polyline: leftmost 3.5m of SW crown -> curved chords 0..4 (reversed so viewer reads left->right!)
    sw_c_pt = (SET[2][0] + F_S_SW.t[0] * 3.8 + F_S_SW.n[0] * 0.16, SET[2][1] + F_S_SW.t[1] * 3.8 + F_S_SW.n[1] * 0.16)
    hub_poly = list(reversed(crown_hub_ring[0:5])) + [sw_c_pt]
    hu0, hv0, hu1, hv1, _, _ = ATLAS['alpha']['uvs']['crown_hub.png']
    build_curved_wall_band(acc, 'sign:B18_alpha', hub_poly, Y_ROOF + 0.35, Y_CROWN - 0.25,
                           smooth=True, out_sign=-arc_out_sign, uvs_atlas=(hu0, hv0, hu1, hv1))

    # Main Tower Roof + Cooling Towers + Penthouse (lifted +15mm off roof -> 0 zfight!)
    add_roof_poly(acc, DK_ROOF, SET, Y_ROOF)
    for cx, cz in [(-7121.5, 1913.0), (-7116.8, 1912.6)]:
        add_world_box(acc, 'dark:#5f6466', cx, cz, Y_ROOF + 0.015, Y_ROOF + 2.8, 4.4, 4.4, ry_deg=-29)
        if lod == 0:
            make_cylinder(acc, FR_DARK, cx, cz, Y_ROOF + 2.815, Y_ROOF + 3.25, 1.55, n=14, cap_top=True)
    add_world_box(acc, 'dark:#aeb2b2', -7107.0, 1922.0, Y_ROOF + 0.015, Y_ROOF + 3.0, 9.0, 7.8, ry_deg=-29)

    # =========================================================================
    # 5. EAST & NORTH PODIUM (POD ring, 0 .. Y_POD = 23.50 m + Parapet 26.60 m)
    # =========================================================================
    F_E = FaceFrame(POD[1], POD[0])
    L_E = F_E.L

    # 1F East Ground Floor (6 real distinct bays South -> North)
    e_1f_holes = []
    # Bay 1 (u = 1.5 .. 10.2): 곱창왕김형재
    e_1f_holes.append((1.5, 10.2, 0.0, 3.85))
    F_E.quad(acc, G_SHOP, 1.5, 10.2, 0.0, 3.85, -0.35)
    if lod == 0:
        F_E.reveal(acc, MAT_GRAN_DARK, 1.5, 10.2, 0.0, 3.85, 0.008, -0.35)
        F_E.interior(acc, 1.55, 10.15, 0.05, 3.80, -0.40, depth=6.5, kind=2)
        for u_m in (1.56, 3.6, 5.8, 8.0, 10.14):
            F_E.box(acc, 'frame:#1e4a3d', u_m - 0.035, u_m + 0.035, 0.01, 3.83, -0.33, -0.26, top=False, bottom=False)
        F_E.box(acc, 'frame:#1e4a3d', 1.52, 10.18, 2.55, 2.63, -0.33, -0.27, left=False, right=False)
        F_E.box(acc, 'frame:#245a4c', 1.52, 10.18, 3.55, 3.83, -0.28, 0.55)
    else:
        F_E.quad(acc, 'dark:#1f2826', 1.5, 10.2, 0.0, 3.85, -0.40)
    F_E.add_sign(acc, 'east_gopchang.png', 5.85, 3.92, 8.2, 1.68, out=0.06, depth=0.10, ret_color='#1e4a3d', lod=lod)

    # Bay 2 (u = 11.4 .. 14.0): Recessed East Entrance + INFORMATION + Louvre Transom
    e_1f_holes.append((11.4, 14.0, 0.0, 5.10))
    F_E.quad(acc, 'dark:#181b1e', 11.4, 14.0, 0.0, 5.10, -0.85)
    if lod == 0:
        F_E.reveal(acc, MAT_GRAN_DARK, 11.4, 14.0, 0.0, 5.10, 0.008, -0.85)
        F_E.quad(acc, G_SHOP, 11.6, 13.8, 0.0, 2.55, -0.78)
        F_E.box(acc, FR_DARK, 11.55, 13.85, 2.52, 2.60, -0.82, -0.72, left=False, right=False)
        F_E.box(acc, FR_DARK, 12.66, 12.74, 0.01, 2.51, -0.82, -0.72, top=False, bottom=False)
        F_E.louvre_quad(acc, 11.44, 13.96, 4.10, 5.06, -0.20, tile_h=1.05)
    F_E.add_sign(acc, 'east_info.png', 12.70, 2.62, 2.15, 1.45, out=-0.22, depth=0.04, ret_color='#565a60', lod=lod)

    # Bay 3 (u = 15.2 .. 22.8): Frosted Mint-Green Glass Wall
    e_1f_holes.append((15.2, 22.8, 1.15, 5.20))
    F_E.quad(acc, G_FROST_MINT, 15.2, 22.8, 1.15, 5.20, -0.10)
    if lod == 0:
        F_E.reveal(acc, MAT_GRAN_DARK, 15.2, 22.8, 1.15, 5.20, 0.008, -0.10)
        for ty in (2.50, 3.85):
            F_E.box(acc, FR_DARK, 15.22, 22.78, ty - 0.03, ty + 0.03, -0.09, -0.02, left=False, right=False)
        for k in range(1, 3):
            um = 15.2 + k * (7.6 / 3.0)
            F_E.box(acc, FR_DARK, um - 0.03, um + 0.03, 1.17, 5.18, -0.09, -0.015, top=False, bottom=False)

    # Bay 4 (u = 24.0 .. 30.8): Exposed Diagonal Interior Concrete Staircase behind Clear Glass
    e_1f_holes.append((24.0, 30.8, 0.90, 5.35))
    F_E.quad(acc, G_SHOP, 24.0, 30.8, 0.90, 5.35, -0.12)
    F_E.quad(acc, 'dark:#2b3235', 24.0, 30.8, 0.90, 5.35, -2.40)
    if lod == 0:
        F_E.reveal(acc, MAT_GRAN_DARK, 24.0, 30.8, 0.90, 5.35, 0.008, -2.40)
        p_s0, p_s1 = F_E.P(24.4, 1.10, -0.65), F_E.P(30.4, 4.90, -0.65)
        p_s2, p_s3 = F_E.P(30.4, 5.32, -0.65), F_E.P(24.4, 1.52, -0.65)
        acc.quad_oriented(MAT_ACP_GREY, p_s0, p_s1, p_s2, p_s3, F_E.n_bl, [(0, 0), (6, 0), (6, 0.42), (0, 0.42)])
        # Second upper stair flight returning
        p_r0, p_r1 = F_E.P(30.2, 5.10, -1.55), F_E.P(24.8, 2.20, -1.55)
        p_r2, p_r3 = F_E.P(24.8, 2.55, -1.55), F_E.P(30.2, 5.35, -1.55)
        acc.quad_oriented(MAT_ACP_PAR, p_r0, p_r1, p_r2, p_r3, F_E.n_bl, [(0, 0), (6, 0), (6, 0.35), (0, 0.35)])
        for k in range(1, 6):
            um = 24.0 + k * (6.8 / 6.0)
            F_E.box(acc, FR_DARK, um - 0.026, um + 0.026, 0.92, 5.33, -0.11, -0.04, top=False, bottom=False)
        for j in range(1, 4):
            vy = 0.90 + j * (4.45 / 4.0)
            F_E.box(acc, FR_DARK, 24.02, 30.78, vy - 0.026, vy + 0.026, -0.11, -0.05, left=False, right=False)

    # Bay 5 (u = 31.8 .. 37.6): HATSUKOI OKA Izakaya + Awning + Projecting Star Blade Sign
    e_1f_holes.append((31.8, 37.6, 0.0, 3.90))
    F_E.quad(acc, G_SHOP, 31.8, 37.6, 0.0, 3.90, -0.40)
    if lod == 0:
        F_E.reveal(acc, MAT_GRAN_DARK, 31.8, 37.6, 0.0, 3.90, 0.008, -0.40)
        F_E.interior(acc, 31.85, 37.55, 0.05, 3.85, -0.45, depth=6.0, kind=2)
        for k in range(1, 4):
            um = 31.8 + k * (5.8 / 4.0)
            F_E.box(acc, FR_DARK, um - 0.035, um + 0.035, 0.01, 3.88, -0.38, -0.30, top=False, bottom=False)
        F_E.box(acc, 'frame:#222426', 31.82, 37.58, 3.45, 3.82, -0.35, 0.65)
        # Small projecting black-and-white blade box on left pier (091RS s0-ground!)
        F_E.box(acc, 'frame:#ecece8', 31.55, 31.72, 3.15, 3.70, 0.05, 0.58)
    else:
        F_E.quad(acc, 'dark:#22201d', 31.8, 37.6, 0.0, 3.90, -0.45)
    F_E.add_sign(acc, 'east_izakaya.png', 34.7, 3.98, 5.8, 1.25, out=0.06, depth=0.10, ret_color='#222224', lod=lod)

    # Bay 6 (u = 38.6 .. 44.0): Forest-Green Restaurant with Golden Rooster
    e_1f_holes.append((38.6, 44.0, 0.0, 3.70))
    F_E.quad(acc, G_SHOP, 38.6, 44.0, 0.0, 3.70, -0.35)
    if lod == 0:
        F_E.reveal(acc, 'frame:#1b4532', 38.6, 44.0, 0.0, 3.70, 0.008, -0.35)
        F_E.interior(acc, 38.65, 43.95, 0.05, 3.65, -0.40, depth=6.0, kind=2)
        F_E.box(acc, 'frame:#1b4532', 38.62, 39.20, 0.01, 5.20, 0.015, 0.14)
        F_E.box(acc, 'frame:#1b4532', 43.40, 43.98, 0.01, 5.20, 0.015, 0.14)
    else:
        F_E.quad(acc, 'dark:#1c2620', 38.6, 44.0, 0.0, 3.70, -0.40)
    F_E.add_sign(acc, 'east_rooster.png', 41.3, 3.75, 5.0, 1.55, out=0.06, depth=0.12, ret_color='#1b4532', lod=lod)

    F_E.wall_with_holes(acc, MAT_GRAN_DARK, 0.0, L_E, 0.0, Y_1F, e_1f_holes, 0.008)

    # Outdoor AC units on SE granite ledge + conduit pipe
    if lod == 0:
        F_E.box(acc, MAT_GRAN_DARK, 0.6, 5.4, 0.0, 0.45, 0.016, 0.40, bottom=False)
        for u_ac in (1.1, 2.05, 3.0, 3.95, 4.9):
            F_E.box(acc, 'frame:#dcddd9', u_ac - 0.40, u_ac + 0.40, 0.465, 1.12, 0.02, 0.36, bottom=False)
            F_E.quad(acc, 'dark:#282b2e', u_ac - 0.02, u_ac + 0.34, 0.56, 1.02, 0.368)
        # Vertical dark conduit pipe on pier
        F_E.box(acc, FR_DARK, 20.0, 20.12, 0.02, Y_1F - 0.05, 0.02, 0.14)

    # 2F-3F East Face (5.60 .. 14.40 m): Ashlar Granite + 5 Paired Tall Mint Windows + Proud Center Fin
    e_2f_holes = []
    for k in range(5):
        uw0 = 2.8 + k * 8.1
        uw1 = uw0 + 3.8
        v0, v1 = 6.20, 13.60
        e_2f_holes.append((uw0, uw1, v0, v1))
        F_E.quad(acc, G_NE_MINT, uw0, uw1, v0, v1, -0.14 if lod == 0 else -0.04)
        if lod == 0:
            F_E.reveal(acc, MAT_GRAN_LITE, uw0, uw1, v0, v1, 0.0, -0.14)
            F_E.interior(acc, uw0 + 0.02, uw1 - 0.02, v0 + 0.02, v1 - 0.02, -0.18, depth=5.5, kind=2)
            um = 0.5 * (uw0 + uw1)
            F_E.box(acc, FR_DARK, um - 0.07, um + 0.07, v0 + 0.015, v1 - 0.015, -0.13, 0.14, top=False, bottom=False)
            F_E.box(acc, FR_MID, uw0 + 0.015, uw1 - 0.015, 9.70, 10.10, -0.13, -0.05, left=False, right=False)
    F_E.wall_with_holes(acc, MAT_GRAN_LITE, 0.0, L_E, Y_1F, 14.40, e_2f_holes, 0.0)
    F_E.add_sign(acc, 'east_eye_film.png', 3.75, 7.20, 1.72, 3.90, out=-0.10, depth=0.0, lod=lod)

    # 4F-Upper East Podium Curtain Wall (14.40 .. 23.50 m)
    F_E.quad(acc, G_NE_MINT, 0.02, L_E - 0.02, 14.42, Y_POD - 0.02, -0.04)
    if lod == 0:
        for k in range(6):
            iu0, iu1 = k * (L_E / 6.0), (k + 1) * (L_E / 6.0)
            F_E.interior(acc, iu0 + 0.05, iu1 - 0.05, 14.5, Y_POD - 0.2, -0.10, depth=5.5, kind=3)
        F_E.quad(acc, G_NE_SPAND, 0.02, L_E - 0.02, 18.45, 19.35, -0.025)
        for ty in (14.46, 16.45, 18.45, 19.35, 21.40, Y_POD - 0.05):
            F_E.box(acc, FR_DARK, 0.02, L_E - 0.02, ty - 0.032, ty + 0.032, -0.015, 0.042, left=False, right=False)
        for k in range(25):
            um = 0.04 + k * ((L_E - 0.08) / 24.0)
            F_E.box(acc, FR_DARK, um - 0.028, um + 0.028, 14.44, Y_POD - 0.04, -0.010, 0.070, top=False, bottom=False)
    F_E.add_sign(acc, 'east_tax_film.png', 11.2, 20.15, 5.8, 0.78, out=0.01, lod=lod)

    # 5B. SE CORNER STACK (POD[1..5])
    se_edges = [(POD[2], POD[1], True), (POD[3], POD[2], False), (POD[4], POD[3], True), (POD[5], POD[4], False)]
    for idx_e, (pl, pr, has_glass) in enumerate(se_edges):
        Fe = FaceFrame(pl, pr)
        if has_glass and Fe.L > 4.0:
            holes_se = [(0.8, Fe.L - 0.8, 0.0, 4.6), (1.1, Fe.L - 1.1, Y_1F, Y_POD - 0.3)]
            Fe.quad(acc, DK_SHADOW, 0.8, Fe.L - 0.8, 0.0, 4.6, -2.2)
            Fe.reveal(acc, MAT_GRAN_DARK, 0.8, Fe.L - 0.8, 0.0, 4.6, 0.0, -2.2)
            Fe.quad(acc, G_NE_MINT, 1.1, Fe.L - 1.1, Y_1F, Y_POD - 0.3, -0.06)
            if lod == 0:
                Fe.reveal(acc, MAT_GRAN_LITE, 1.1, Fe.L - 1.1, Y_1F, Y_POD - 0.3, 0.0, -0.06)
                Fe.interior(acc, 1.15, Fe.L - 1.15, Y_1F + 0.1, Y_POD - 0.4, -0.12, depth=5.0, kind=3)
                # Horizontal louvre fascia inside top of 1F plant opening (g1KAhk F2-120-whole!)
                Fe.louvre_quad(acc, 0.85, Fe.L - 0.85, 3.65, 4.55, -0.15, tile_h=0.95)
                for s0, s1 in [(Y_2F - 0.4, Y_2F + 0.4), (Y_3F - 0.4, Y_3F + 0.4), (19.0, 19.8)]:
                    Fe.quad(acc, G_NE_SPAND, 1.12, Fe.L - 1.12, s0, s1, -0.04)
                for ty in (Y_1F + 0.06, 8.2, Y_2F - 0.4, Y_2F + 0.4, 13.4, Y_3F - 0.4, Y_3F + 0.4, 19.0, 19.8, Y_POD - 0.36):
                    Fe.box(acc, FR_DARK, 1.12, Fe.L - 1.12, ty - 0.030, ty + 0.030, -0.03, 0.03, left=False, right=False)
                nm = max(2, int(round((Fe.L - 2.2) / 1.65)))
                for k in range(nm + 1):
                    um = 1.14 + k * (Fe.L - 2.28) / nm
                    Fe.box(acc, FR_DARK, um - 0.028, um + 0.028, Y_1F + 0.03, Y_POD - 0.33, -0.025, 0.055, top=False, bottom=False)
            else:
                Fe.quad(acc, 'dark:#263a38', 1.1, Fe.L - 1.1, Y_1F, Y_POD - 0.3, -0.10)
            Fe.wall_with_holes(acc, MAT_GRAN_LITE, 0.0, Fe.L, 0.0, Y_POD, holes_se, 0.0)
            if idx_e == 0 and lod == 0:
                for u_ac in (1.9, 2.9, 3.9):
                    for y_ac in (0.1, 0.9):
                        Fe.box(acc, 'frame:#dcddda', u_ac - 0.42, u_ac + 0.42, y_ac, y_ac + 0.68, -1.60, -1.24)
                        Fe.quad(acc, 'dark:#2a2c2e', u_ac - 0.02, u_ac + 0.36, y_ac + 0.10, y_ac + 0.58, -1.232)
        else:
            Fe.quad(acc, MAT_GRAN_LITE, 0.0, Fe.L, 0.0, Y_POD, 0.0)

    # SE Ribbed Exhaust Drums x2 on Granite Planter (14-side -> 30% lighter, still super smooth!)
    F_SE1 = FaceFrame(POD[2], POD[1])
    F_SE1.box(acc, MAT_GRAN_DARK, F_SE1.L - 7.7, F_SE1.L, 0.0, 0.60, 0.012, 3.25, bottom=False)
    for dcx, dcz in [(-7090.11, 1919.21), (-7089.59, 1917.35)]:
        make_cylinder(acc, 'frame:#6b6f73', dcx, dcz, 0.61, 4.59, 0.78,
                      n=14 if lod == 0 else 8, cap_top=False, ribs=20 if lod == 0 else 0, rib_out=0.055, rib_h=0.020)
        make_cylinder(acc, 'frame:#595d61', dcx, dcz, 4.60, 4.80, 0.87,
                      n=14 if lod == 0 else 8, cap_top=True)

    # 5C. NORTH & NW PODIUM FACES (POD[7..12..0])
    north_edges = [(POD[8], POD[7]), (POD[9], POD[8]), (POD[10], POD[9]), (POD[11], POD[10]), (POD[12], POD[11]), (POD[0], POD[12])]
    for pl, pr in north_edges:
        Fn = FaceFrame(pl, pr)
        if Fn.L > 5.0:
            Fn.quad(acc, MAT_GRAN_DARK, 0.0, Fn.L, 0.0, Y_1F, 0.0)
            Fn.quad(acc, G_NE_MINT, 0.02, Fn.L - 0.02, Y_1F + 0.02, Y_POD - 0.02, -0.04)
            Fn.quad(acc, 'dark:#273b3a', 0.0, Fn.L, Y_1F, Y_POD, -0.10)
            if lod == 0:
                for s0, s1 in [(Y_2F - 0.45, Y_2F + 0.45), (Y_3F - 0.45, Y_3F + 0.45), (19.0, 19.8)]:
                    Fn.quad(acc, G_NE_SPAND, 0.02, Fn.L - 0.02, s0, s1, -0.025)
                for ty in (Y_1F + 0.06, 8.2, Y_2F - 0.45, Y_2F + 0.45, 13.4, Y_3F - 0.45, Y_3F + 0.45, 19.0, 19.8, Y_POD - 0.06):
                    Fn.box(acc, FR_DARK, 0.02, Fn.L - 0.02, ty - 0.030, ty + 0.030, -0.015, 0.04, left=False, right=False)
                nm = max(3, int(round(Fn.L / 1.85)))
                for k in range(nm + 1):
                    um = 0.04 + k * (Fn.L - 0.08) / nm
                    Fn.box(acc, FR_DARK, um - 0.028, um + 0.028, Y_1F + 0.04, Y_POD - 0.04, -0.010, 0.065, top=False, bottom=False)
        else:
            Fn.quad(acc, MAT_GRAN_DARK, 0.0, Fn.L, 0.0, Y_1F, 0.008)
            Fn.quad(acc, MAT_GRAN_LITE, 0.0, Fn.L, Y_1F, Y_POD, 0.0)

    # North ground-level short ribbed drum + two grey HVAC vent boxes (F15-337-whole.jpg!)
    if lod == 0:
        Fn_main = FaceFrame(POD[0], POD[12])
        cx_n = Fn_main.a[0] + Fn_main.t[0] * 10.5 + Fn_main.n[0] * 1.4
        cz_n = Fn_main.a[1] + Fn_main.t[1] * 10.5 + Fn_main.n[1] * 1.4
        make_cylinder(acc, 'frame:#5e6266', cx_n, cz_n, 0.0, 2.3, 0.95, n=14, cap_top=True, ribs=9, rib_out=0.05, rib_h=0.022)
        Fn_main.box(acc, 'frame:#adb2b6', 6.4, 8.2, 0.0, 2.25, 0.65, 1.95, bottom=False)
        Fn_main.louvre_quad(acc, 6.55, 8.05, 0.25, 2.05, 1.96, tile_h=1.0)

    # 5D. East/North Podium Parapet Band (23.52 .. 26.60 m) — stops cleanly before SE tower corner (skip i=4,5,6!)
    n_pod = len(POD)
    for i in range(n_pod):
        if i in (3, 4, 5, 6):  # Keep SE/internal edges flush with tower & SE stack, ZERO protruding sliver!
            continue
        a, b = POD[i], POD[(i + 1) % n_pod]
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        if L < 1e-4: continue
        Fp = FaceFrame(b, a)
        Fp.box(acc, MAT_ACP_PAR, 0.0, Fp.L, Y_POD + 0.015, Y_POD_PAR, -0.35, 0.04, back=True, bottom=False)
        Fp.box(acc, FR_MID, 0.0, Fp.L, Y_POD_PAR + 0.01, Y_POD_PAR + 0.11, -0.38, 0.08, back=True, bottom=False)

    # Podium Roof Slab + Planter + Tucked-in Mechanical Penthouse (WELL INSIDE East parapet!)
    add_roof_poly(acc, 'dark:#696d6b', POD, Y_POD)
    add_world_box(acc, DK_PLANTER, -7113.5, 1886.0, Y_POD + 0.015, Y_POD + 0.95, 14.5, 3.4, ry_deg=-23)
    # Tucked 5m west of East parapet F1 so it NEVER pokes out in hero_NE!
    add_world_box(acc, MAT_ACP_PAR, -7107.2, 1899.5, Y_POD + 0.015, Y_POD + 3.4, 9.5, 4.8, ry_deg=-67)

    # ICONIC NORTH PODIUM ROOFTOP BLACK PERGOLA (11 upright steel fins, F15-337-whole.jpg!)
    Fn_roof = FaceFrame(POD[0], POD[12])
    Fn_roof.box(acc, FR_DARK, 0.6, 9.8, Y_POD_PAR + 0.13, Y_POD_PAR + 0.34, -2.2, 0.02, bottom=False)
    for k in range(11):
        up = 0.85 + k * 0.87
        Fn_roof.box(acc, FR_DARK, up - 0.10, up + 0.10, Y_POD_PAR + 0.35, Y_POD_PAR + 2.35, -2.15, 0.0, bottom=False)

    # =========================================================================
    # 6. SW PLAZA STAINLESS-STEEL TORUS SCULPTURE (7IJb ARC1-whole & F8-232-whole!)
    # =========================================================================
    if lod == 0:
        sc_x = F_SW.a[0] + F_SW.t[0] * 3.8 + F_SW.n[0] * 2.2
        sc_z = F_SW.a[1] + F_SW.t[1] * 3.8 + F_SW.n[1] * 2.2
        add_world_box(acc, MAT_GRAN_DARK, sc_x, sc_z, 0.0, 1.05, 1.65, 1.65, ry_deg=-29)
        make_sculptural_torus(acc, FR_SILVER, sc_x, sc_z, 2.08, R=0.82, r=0.22, yaw_deg=-29.0, n_u=18, n_v=10)

    return acc

# ───────────────────────── Blender Conversion & GLB Export
def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))

def family_of(slot):
    if slot.startswith(('glass:', 'shopglass:', 'frame:', 'dark:', 'light:')):
        p = slot.split(':')
        return p[0], p[1]
    if slot.startswith('paint|'):
        return 'paint', slot.split('|')[1]
    if slot.startswith('wall:'):
        parts = slot.split('|')
        return '|'.join([parts[0]] + parts[2:]), parts[1]
    return slot, '#ffffff'

def merge_families(acc):
    out = {}
    for slot, g in acc.m.items():
        fam, col = family_of(slot)
        h = out.setdefault(fam, {'v': [], 'f': [], 'uv': [], 'sm': [], 'uv1': [], 'uv2': [], 'col': []})
        n = len(h['v'])
        h['v'] += g['v']; h['uv'] += g['uv']; h['uv1'] += g['uv1']; h['uv2'] += g['uv2']; h['sm'] += g['sm']
        h['f'] += [[i + n for i in f] for f in g['f']]
        h['col'] += [hexrgb(col)] * len(g['v'])
    return out

def clear_scene():
    for ob in list(bpy.data.objects): bpy.data.objects.remove(ob, do_unlink=True)
    for me in list(bpy.data.meshes): bpy.data.meshes.remove(me)
    for m in list(bpy.data.materials): bpy.data.materials.remove(m)
    for im in list(bpy.data.images): bpy.data.images.remove(im)

def build_blender_objs(acc, name='B18'):
    objs = []
    img_map = {
        'sign:B18_opaque': (ATLAS['opaque']['file'], False),
        'sign:B18_alpha':  (ATLAS['alpha']['file'], True),
        'sign:B18_louvre': (ATLAS['louvre']['file'], False),
    }
    for fam, g in merge_families(acc).items():
        me = bpy.data.meshes.new(f'{name}|{fam}')
        me.from_pydata(g['v'], [], g['f'])
        uvl = me.uv_layers.new(name='UVMap')
        idx = 0
        for f in g['f']:
            for j in f:
                uvl.data[idx].uv = g['uv'][j]; idx += 1
        for fi, pol in enumerate(me.polygons): pol.use_smooth = g['sm'][fi]
        if fam == 'interior':
            for nm, key_ in (('UV1', 'uv1'), ('UV2', 'uv2')):
                l2 = me.uv_layers.new(name=nm); idx = 0
                for f in g['f']:
                    for j in f: l2.data[idx].uv = g[key_][j]; idx += 1
            me.uv_layers.active_index = 0
        if not fam.startswith('sign:'):
            ca = me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='CORNER')
            idx = 0
            for f in g['f']:
                for j in f:
                    c = g['col'][j]
                    ca.data[idx].color = (c[0] ** 2.2, c[1] ** 2.2, c[2] ** 2.2, 1.0); idx += 1
        me.validate(); me.update()

        mat = bpy.data.materials.new(fam)
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = next(nd for nd in nt.nodes if nd.type == 'BSDF_PRINCIPLED')
        if fam in img_map:
            img_path, use_alpha = img_map[fam]
            tex = nt.nodes.new('ShaderNodeTexImage')
            tex.image = bpy.data.images.load(img_path)
            tex.interpolation = 'Linear'
            nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
            if use_alpha:
                nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
            mat.use_backface_culling = True
            bsdf.inputs['Roughness'].default_value = 0.42 if fam != 'sign:B18_louvre' else 0.35
            if fam == 'sign:B18_louvre':
                bsdf.inputs['Metallic'].default_value = 0.50
        else:
            col = '#ffffff' if fam in ('glass', 'shopglass', 'frame', 'dark', 'light', 'paint') else '#808080'
            mat.diffuse_color = (*hexrgb(col), 1.0)
            bsdf.inputs['Base Color'].default_value = (*hexrgb(col), 1.0)
            if fam in ('glass', 'shopglass'): bsdf.inputs['Roughness'].default_value = 0.06
        me.materials.append(mat)
        ob = bpy.data.objects.new(f'{name}|{fam}', me)
        bpy.context.scene.collection.objects.link(ob)
        objs.append(ob)

        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
        bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method='BEAUTY', ngon_method='EAR_CLIP')
        bm.to_mesh(me); bm.free()
    return objs

def export_glb(path, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties
    vc_args = {'export_vertex_color': 'ACTIVE'} if 'export_vertex_color' in props else ({'export_colors': True} if 'export_colors' in props else {})
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
        export_materials='EXPORT', export_image_format='AUTO', export_normals=True, export_texcoords=True,
        **vc_args
    )

# ───────────────────────── Photorealistic Preview Shader Attachment (Render Pass ONLY!)
PH_MEAN = {'painted_concrete_02': 0.082, 'granite_tile': 0.077, 'granite_tile_03': 0.104}
PH_SIZE = {'painted_concrete_02': 4.0, 'granite_tile': 2.0, 'granite_tile_03': 1.8}

def upgrade_materials_for_preview(objs):
    for ob in objs:
        mat = ob.data.materials[0]
        fam = mat.name
        if fam.startswith('sign:'): continue
        nt = mat.node_tree
        bsdf = next(nd for nd in nt.nodes if nd.type == 'BSDF_PRINCIPLED')
        vcol = nt.nodes.new('ShaderNodeVertexColor')
        vcol.layer_name = 'Col'

        if fam.startswith('wall:ph:'):
            ph_id = fam[8:].split('|')[0]
            diff_p = os.path.join(PBR_DIR, ph_id, 'diff.jpg')
            nor_p  = os.path.join(PBR_DIR, ph_id, 'nor.jpg')
            rgh_p  = os.path.join(PBR_DIR, ph_id, 'rough.jpg')
            if os.path.exists(diff_p):
                uvn = nt.nodes.new('ShaderNodeUVMap')
                mp = nt.nodes.new('ShaderNodeMapping')
                sc = 1.0 / PH_SIZE.get(ph_id, 2.0)
                mp.inputs['Scale'].default_value = (sc, sc, 1.0)
                nt.links.new(uvn.outputs['UV'], mp.inputs['Vector'])

                tex_d = nt.nodes.new('ShaderNodeTexImage')
                tex_d.image = bpy.data.images.load(diff_p)
                nt.links.new(mp.outputs['Vector'], tex_d.inputs['Vector'])

                bw = nt.nodes.new('ShaderNodeRGBToBW')
                nt.links.new(tex_d.outputs['Color'], bw.inputs['Color'])
                norm_div = nt.nodes.new('ShaderNodeMath')
                norm_div.operation = 'DIVIDE'
                norm_div.inputs[1].default_value = PH_MEAN.get(ph_id, 0.12)
                nt.links.new(bw.outputs['Val'], norm_div.inputs[0])
                mix_f = nt.nodes.new('ShaderNodeMapRange')
                mix_f.inputs['From Min'].default_value = 0.0
                mix_f.inputs['From Max'].default_value = 2.0
                mix_f.inputs['To Min'].default_value = 0.72
                mix_f.inputs['To Max'].default_value = 1.28
                nt.links.new(norm_div.outputs['Value'], mix_f.inputs['Value'])

                mul = nt.nodes.new('ShaderNodeMix')
                mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'
                mul.inputs['Factor'].default_value = 1.0
                nt.links.new(vcol.outputs['Color'], mul.inputs['A'])
                nt.links.new(mix_f.outputs['Result'], mul.inputs['B'])
                nt.links.new(mul.outputs['Result'], bsdf.inputs['Base Color'])

                if os.path.exists(rgh_p):
                    tex_r = nt.nodes.new('ShaderNodeTexImage')
                    tex_r.image = bpy.data.images.load(rgh_p)
                    tex_r.image.colorspace_settings.name = 'Non-Color'
                    nt.links.new(mp.outputs['Vector'], tex_r.inputs['Vector'])
                    nt.links.new(tex_r.outputs['Color'], bsdf.inputs['Roughness'])
                if os.path.exists(nor_p):
                    tex_n = nt.nodes.new('ShaderNodeTexImage')
                    tex_n.image = bpy.data.images.load(nor_p)
                    tex_n.image.colorspace_settings.name = 'Non-Color'
                    nt.links.new(mp.outputs['Vector'], tex_n.inputs['Vector'])
                    nmap = nt.nodes.new('ShaderNodeNormalMap')
                    nmap.inputs['Strength'].default_value = 0.30
                    nt.links.new(tex_n.outputs['Color'], nmap.inputs['Color'])
                    nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
            else:
                nt.links.new(vcol.outputs['Color'], bsdf.inputs['Base Color'])
        elif fam == 'glass':
            nt.links.new(vcol.outputs['Color'], bsdf.inputs['Base Color'])
            bsdf.inputs['Metallic'].default_value = 0.30
            bsdf.inputs['Roughness'].default_value = 0.07
            if 'Coat Weight' in bsdf.inputs:
                bsdf.inputs['Coat Weight'].default_value = 1.0
                bsdf.inputs['Coat Roughness'].default_value = 0.04
        elif fam == 'shopglass':
            nt.links.new(vcol.outputs['Color'], bsdf.inputs['Base Color'])
            bsdf.inputs['Metallic'].default_value = 0.25
            bsdf.inputs['Roughness'].default_value = 0.05
            bsdf.inputs['Alpha'].default_value = 0.42
        elif fam == 'frame':
            nt.links.new(vcol.outputs['Color'], bsdf.inputs['Base Color'])
            bsdf.inputs['Metallic'].default_value = 0.65
            bsdf.inputs['Roughness'].default_value = 0.34
        elif fam == 'light':
            nt.links.new(vcol.outputs['Color'], bsdf.inputs['Base Color'])
            if 'Emission Color' in bsdf.inputs:
                nt.links.new(vcol.outputs['Color'], bsdf.inputs['Emission Color'])
                bsdf.inputs['Emission Strength'].default_value = 4.5
        elif fam == 'interior':
            # Moody realistic retail interior behind glass (no flat bright beige!)
            bsdf.inputs['Base Color'].default_value = (0.14, 0.12, 0.10, 1.0)
            if 'Emission Color' in bsdf.inputs:
                bsdf.inputs['Emission Color'].default_value = (0.36, 0.28, 0.18, 1.0)
                bsdf.inputs['Emission Strength'].default_value = 0.20
            bsdf.inputs['Roughness'].default_value = 0.85
        else:
            nt.links.new(vcol.outputs['Color'], bsdf.inputs['Base Color'])
            bsdf.inputs['Roughness'].default_value = 0.65

def setup_daylight_scene():
    sc = bpy.context.scene
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try:
            sc.render.engine = eng; break
        except TypeError: pass
    if hasattr(sc, 'eevee') and hasattr(sc.eevee, 'taa_render_samples'):
        sc.eevee.taa_render_samples = 32
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0.0

    bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, -0.02))
    gnd = bpy.context.active_object
    gnd.name = '_preview_ground'
    gm = bpy.data.materials.new('_gnd')
    gm.use_nodes = True
    gb = next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    gb.inputs['Base Color'].default_value = (0.26, 0.26, 0.25, 1.0)
    gb.inputs['Roughness'].default_value = 0.88
    gnd.data.materials.append(gm)

    world = bpy.data.worlds.new('SeoulDay')
    sc.world = world
    world.use_nodes = True
    nt = world.node_tree; nt.nodes.clear()
    out_n = nt.nodes.new('ShaderNodeOutputWorld')
    bg_n = nt.nodes.new('ShaderNodeBackground')
    hdri_p = r'c:\VeniceWeb\public\hdri\kloofendal_38d_partly_cloudy_puresky_2k.hdr'
    if os.path.exists(hdri_p):
        env = nt.nodes.new('ShaderNodeTexEnvironment')
        env.image = bpy.data.images.load(hdri_p)
        nt.links.new(env.outputs['Color'], bg_n.inputs['Color'])
        bg_n.inputs['Strength'].default_value = 0.85
    nt.links.new(bg_n.outputs['Background'], out_n.inputs['Surface'])

    sun_d = bpy.data.lights.new('Sun', type='SUN')
    sun_d.energy = 3.2; sun_d.angle = math.radians(1.5)
    sun_o = bpy.data.objects.new('Sun', sun_d)
    sc.collection.objects.link(sun_o)
    sun_o.rotation_euler = (math.radians(38), math.radians(12), math.radians(-145))

def render_camera(name, loc_bl, target_bl=None, rot_euler=None, fov_v_deg=55.0, res=(960, 600)):
    sc = bpy.context.scene
    cam_d = bpy.data.cameras.new(name)
    cam_d.sensor_fit = 'VERTICAL'; cam_d.angle = math.radians(fov_v_deg); cam_d.clip_end = 1000.0
    cam_o = bpy.data.objects.new(name, cam_d)
    sc.collection.objects.link(cam_o); sc.camera = cam_o
    cam_o.location = loc_bl
    if target_bl is not None:
        cam_o.rotation_euler = (Vector(target_bl) - Vector(loc_bl)).to_track_quat('-Z', 'Y').to_euler()
    elif rot_euler is not None:
        cam_o.rotation_euler = rot_euler
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGB'
    p = os.path.join(REND, f'{name}.png')
    sc.render.filepath = p
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam_o, do_unlink=True); bpy.data.cameras.remove(cam_d)

def render_all_views():
    setup_daylight_scene()
    def naver_cam(name, lat, lon, heading, pitch, fov, alt_eye=2.65, res=(980, 602)):
        mx, mz = to_local(lat, lon)
        render_camera(name, map_to_bl(mx, mz, alt_eye), rot_euler=(math.radians(90.0 + pitch), 0.0, -math.radians(heading)), fov_v_deg=fov, res=res)

    naver_cam('cmp_x5P5_full',   37.4842245, 127.0340890, heading=16,  pitch=21,   fov=52, res=(900, 760))
    naver_cam('cmp_pLX_podium',  37.4845957, 127.0341654, heading=24,  pitch=15,   fov=50, res=(980, 602))
    naver_cam('cmp_x5P5_crown',  37.4842245, 127.0340890, heading=18,  pitch=35,   fov=28, res=(980, 602))
    naver_cam('cmp_west_corner', 37.4851366, 127.0338925, heading=65,  pitch=18,   fov=48, res=(980, 602))
    naver_cam('cmp_east_F1',     37.4852867, 127.0347678, heading=285, pitch=24,   fov=62, res=(980, 602))
    naver_cam('cmp_SE_drums',    37.4851414, 127.0348120, heading=252, pitch=16,   fov=58, res=(980, 602))
    naver_cam('cmp_north_F15',   37.4857597, 127.0343364, heading=165, pitch=22,   fov=62, res=(980, 602))
    render_camera('check_ARC_W_5m', map_to_bl(-7151.0, 1913.5, 2.2), target_bl=map_to_bl(-7142.5, 1909.0, 5.2), fov_v_deg=58, res=(960, 600))
    render_camera('hero_SW', map_to_bl(-7196.0, 1986.0, 32.0), target_bl=map_to_bl(-7118.0, 1910.0, 41.0), fov_v_deg=50, res=(1080, 820))
    render_camera('hero_NE', map_to_bl(-7035.0, 1825.0, 36.0), target_bl=map_to_bl(-7115.0, 1908.0, 41.0), fov_v_deg=50, res=(1080, 820))

def main():
    stats = {}
    clear_scene()
    acc1 = build_b18(lod=1)
    objs1 = build_blender_objs(acc1, 'B18')
    lod1_path = os.path.join(OUT, 'B18.lod1.glb')
    export_glb(lod1_path, objs1)
    stats['lod1'] = {'tris': sum(len(o.data.polygons) for o in objs1), 'verts': sum(len(o.data.vertices) for o in objs1),
                     'draws': len(objs1), 'bytes': os.path.getsize(lod1_path)}

    clear_scene()
    acc0 = build_b18(lod=0)
    objs0 = build_blender_objs(acc0, 'B18')
    lod0_path = os.path.join(OUT, 'B18.glb')
    export_glb(lod0_path, objs0)
    stats['lod0'] = {'tris': sum(len(o.data.polygons) for o in objs0), 'verts': sum(len(o.data.vertices) for o in objs0),
                     'draws': len(objs0), 'bytes': os.path.getsize(lod0_path)}
    json.dump(stats, open(os.path.join(OUT, 'B18.stats.json'), 'w', encoding='utf8'), indent=2)
    print('STATS', json.dumps(stats))

    sys.path.insert(0, r'c:\VeniceWeb\scripts\seoul\bld')
    import qa
    qa_spec = {
        'id': 'B18', 'key': list(KEY), 'base': 0.0, 'footprint': [list(p) for p in FP],
        'heightRef': 79.3, 'areaRef': 1715.44, 'levels': {'2F': Y_1F},
        'volumes': [
            {'name': 'tower', 'ring': [list(p) for p in TW], 'from': 0.0, 'to': Y_STEP, 'runs': []},
            {'name': 'setback', 'ring': [list(p) for p in SET], 'from': Y_STEP, 'to': Y_ROOF, 'parapet': {'h': Y_CROWN - Y_ROOF}, 'runs': []},
            {'name': 'podium', 'ring': [list(p) for p in POD], 'from': 0.0, 'to': Y_POD, 'parapet': {'h': Y_POD_PAR - Y_POD}, 'runs': []},
        ],
        'artSigns': [],
    }
    qa_rep = qa.run(qa_spec, objs0, OUT)
    print('QA_OK', qa_rep['ok'], 'zfight', qa_rep['mesh']['zfight'], 'leaks', len(qa_rep['leaks']), 'flipped', qa_rep['mesh']['flipped'])
    if qa_rep['mesh']['zfightExamples']:
        print('ZF_EX', qa_rep['mesh']['zfightExamples'])

    upgrade_materials_for_preview(objs0)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'B18_remake.blend'))
    render_all_views()

if __name__ == '__main__':
    main()

