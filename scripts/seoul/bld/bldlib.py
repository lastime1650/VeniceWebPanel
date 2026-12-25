"""Shared library: build a replica building from its spec.json in headless Blender and export glTF (LOD0 / LOD1).

Run (per building script calls build()):
  "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup -P scripts/seoul/bld/build.py -- refs/roadview/yangjae/bld/B06/spec.json

Coordinates
  spec: local map metres, x east, z south, y up (same frame as public/replica/*.json).
  Blender: X = x - key.x, Y = -(z - key.z), Z = y - base   → glTF (Y-up) = (x - key.x, y - base, z - key.z): three.js places the model
  at (key.x, ground, key.z) with no rotation.

Materials
  One Blender material per slot; slot names are the keys replicaBuildings.ts maps onto its existing material path
  (Poly Haven walls, glass with probes, interior, sign canvases). No images are embedded. UVs are in metres
  (u along the facade run, v = height; roofs: plan x/y), so the loader's texture tiling applies unchanged.
  Slot name forms:  wall:<mat>|<tint>   glass:<hex>   frame:<hex>   interior   sign:<index>   dark:<hex>

Spec (spec.json, all lengths in metres; every value should carry its evidence in spec.md):
  { id, key:[x,z], base:0,
    footprint: [[x,z]...],                         # ground ring (plan authority: aerial + OSM/vworld)
    volumes: [ { ring: "footprint" | [[x,z]...], from, to,
                 wall: {mat, tint},                # default cladding slot
                 runs: [ { path: [i0, i1] (ring vertex indices, inclusive, wraps) ,
                           zones: [ {type, u:[a,b] | s:[a,b], y:[a,b], ...params} ] } ],
                 parapet: {h, t, cap}, roof: {mat, tint, items:[{t:'box', x, z, w, d, h, ry, slot}]} } ],
    signs: [ {run:[vol, run], u, y, w, h, out, slot} ] }
  zone types: clad (other wall slot), windows (punched), ribbon, curtain, shopfront, opening, band (proud strip)
"""
import bpy, bmesh, math, json, os, sys
from mathutils import Vector

# ───────────────────────── geometry accumulator (one mesh per material slot)
class Acc:
    def __init__(self):
        self.m = {}          # slot -> {v:[], f:[], uv:[], smooth:[]}
    def _g(self, slot):
        return self.m.setdefault(slot, {'v': [], 'f': [], 'uv': [], 'sm': [], 'uv1': [], 'uv2': []})
    def poly(self, slot, pts, uvs, smooth=False, uv1=None, uv2=None):
        g = self._g(slot); n = len(g['v'])
        if '|r90' in slot: uvs = [(q[1], q[0]) for q in uvs]      # panel courses run horizontally (texture authored portrait)
        g['v'].extend(pts); g['uv'].extend(uvs); g['f'].append(list(range(n, n + len(pts)))); g['sm'].append(smooth)
        g['uv1'].extend(uv1 or [(0, 0)] * len(pts)); g['uv2'].extend(uv2 or [(0, 0)] * len(pts))
    def fpoly(self, F, slot, pts, uvs, smooth=False, uv1=None, uv2=None):
        """Facade polygon given in (u up, outward-facing when F is not mirrored) order; reversed when the map→Blender mirror flips handedness."""
        if F.flip: pts, uvs = pts[::-1], uvs[::-1]; uv1 = uv1[::-1] if uv1 else None; uv2 = uv2[::-1] if uv2 else None
        self.poly(slot, pts, uvs, smooth, uv1, uv2)
    def tris(self):
        return sum(sum(len(f) - 2 for f in g['f']) for g in self.m.values())

# ───────────────────────── helpers
def ring_pts(spec, ring):
    return [tuple(p) for p in (spec['footprint'] if ring == 'footprint' else ring)]

def run_path(pts, path):
    i0, i1 = path; n = len(pts); out = [pts[i0 % n]]; i = i0
    while i % n != i1 % n or len(out) == 1:
        i += 1; out.append(pts[i % n])
        if len(out) > n + 1: break
    return out

def signed_area(pts):
    return sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts))) / 2

class Frame:
    """Straight facade segment: u along, v up, w outward (map frame x,z)."""
    def __init__(self, a, b, outward_sign, u0, key, base):
        self.a, self.b, self.u0 = a, b, u0
        dx, dz = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dz); self.L = L
        self.t = (dx / L, dz / L)
        # outward normal in map frame: for a ring with signed_area s (x east, z south), rotate tangent
        self.n = (self.t[1] * outward_sign, -self.t[0] * outward_sign)
        self.key, self.base = key, base
        # Blender frame is (x, -z, y): mirrored. A quad (u0v0,u1v0,u1v1,u0v1) faces right-of-tangent in Blender; flip when that is not outward
        tbx, tby = self.t[0], -self.t[1]; rx, ry = tby, -tbx; ox, oy = self.n[0], -self.n[1]
        self.flip = (rx * ox + ry * oy) < 0
    def P(self, u, v, w=0.0):
        """u = run coordinate (metres from run start), v = height above base, w = outward offset → Blender XYZ."""
        s = u - self.u0
        x = self.a[0] + self.t[0] * s + self.n[0] * w; z = self.a[1] + self.t[1] * s + self.n[1] * w
        return (x - self.key[0], -(z - self.key[1]), v)

def quad(acc, slot, F, u0, u1, v0, v1, w=0.0, smooth=False):
    """Facade-parallel rectangle facing outward."""
    acc.fpoly(F, slot, [F.P(u0, v0, w), F.P(u1, v0, w), F.P(u1, v1, w), F.P(u0, v1, w)], [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], smooth)

SEED = [0.0]
KIND = {'none': 0, 'retail': 1, 'food': 2, 'clinic': 3, 'plant': 4, 'office': 5}
def shop_kind(z, u):
    """Interior kind (interior.ts) at u: zone 'shops' [[u0, u1, kind], ...] (kind from the sign / POI / road view) else zone 'kind', else none."""
    for a, b, k in z.get('shops', []):
        if a <= u <= b: return KIND.get(k, 0)
    return KIND.get(z.get('kind', 'none'), 0)

def interior_quad(acc, F, u0, u1, v0, v1, w, depth, kind=0):
    """One quad just behind the glass; the loader turns TEXCOORD_1 (w,h) + TEXCOORD_2 (depth, seed) into aBay/aSeed for the
    shared interior-mapping material (same as the other replica shops: back wall, side walls, floor, ceiling, light; no objects)."""
    SEED[0] = (SEED[0] + 0.6180339887) % 1.0
    b = [(u1 - u0, v1 - v0)] * 4; c = [(depth, kind + min(SEED[0], 0.999))] * 4      # seed = kind + fract (interior.ts)
    acc.fpoly(F, 'interior', [F.P(u0, v0, w), F.P(u1, v0, w), F.P(u1, v1, w), F.P(u0, v1, w)], [(0, 0), (1, 0), (1, 1), (0, 1)], False, b, c)

def reveal(acc, slot, F, u0, u1, v0, v1, d, w0=0.0):
    """Four inner sides of a rectangular opening from wall plane (w0) back to depth d (w0-d)."""
    a, b = w0, w0 - d
    acc.fpoly(F, slot, [F.P(u0, v0, a), F.P(u0, v0, b), F.P(u1, v0, b), F.P(u1, v0, a)], [(u0, 0), (u0, d), (u1, d), (u1, 0)])      # sill (faces up)
    acc.fpoly(F, slot, [F.P(u1, v1, a), F.P(u1, v1, b), F.P(u0, v1, b), F.P(u0, v1, a)], [(u1, 0), (u1, d), (u0, d), (u0, 0)])      # head
    acc.fpoly(F, slot, [F.P(u0, v1, a), F.P(u0, v1, b), F.P(u0, v0, b), F.P(u0, v0, a)], [(v1, 0), (v1, d), (v0, d), (v0, 0)])      # left jamb
    acc.fpoly(F, slot, [F.P(u1, v0, a), F.P(u1, v0, b), F.P(u1, v1, b), F.P(u1, v1, a)], [(v0, 0), (v0, d), (v1, d), (v1, 0)])      # right jamb

def fbox(acc, slot, F, u0, u1, v0, v1, w0, w1, sides=True):
    """Box on the facade frame between w0 (back) and w1 (front)."""
    quad(acc, slot, F, u0, u1, v0, v1, w1)
    if sides:
        reveal(acc, slot, F, u0, u1, v0, v1, w1 - w0, w1)
        # reveal() draws the faces of an opening (inward); flip to make them face outward for a solid box
        g = acc.m[slot]
        for k in range(1, 5): g['f'][-k] = g['f'][-k][::-1]

def wall_cells(acc, slot, F, u0, u1, v0, v1, holes, w=0.0, smooth=False):
    """Wall rectangle minus holes [(a,b,c,d)], as grid cells cut at every hole edge."""
    us = sorted({u0, u1, *[min(max(h[0], u0), u1) for h in holes], *[min(max(h[1], u0), u1) for h in holes]})
    vs = sorted({v0, v1, *[min(max(h[2], v0), v1) for h in holes], *[min(max(h[3], v0), v1) for h in holes]})
    for i in range(len(us) - 1):
        for j in range(len(vs) - 1):
            cu, cv = (us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2
            if us[i + 1] - us[i] < 1e-4 or vs[j + 1] - vs[j] < 1e-4: continue
            if any(h[0] < cu < h[1] and h[2] < cv < h[3] for h in holes): continue
            quad(acc, slot, F, us[i], us[i + 1], vs[j], vs[j + 1], w, smooth)

# ───────────────────────── zone builders: each returns holes (u0,u1,v0,v1) on this segment and emits infill
def clip(a, b, F):
    return max(a, F.u0), min(b, F.u0 + F.L)

def floors_in(z):
    """Floor sill levels for windows: explicit 'floors' list or from y range + floorH."""
    if 'floors' in z: return z['floors']
    y0, y1 = z['y']; fh = z.get('floorH', 3.5); out = []; y = y0
    while y + 1e-6 < y1: out.append(y); y += fh
    return out

def z_windows(acc, F, z, slots, lod):
    holes = []; w, h, sill = z['win']; bay = z['bay']; d = z.get('depth', 0.15)
    a, b = z['u']; first = z.get('first', a + (bay - w) / 2)
    for fy in floors_in(z):
        u = first
        while u + w <= b + 1e-6:
            cu0, cu1 = clip(u, u + w, F)
            if cu1 - cu0 > 0.05:
                v0, v1 = fy + sill, fy + sill + h
                holes.append((cu0, cu1, v0, v1)); window_infill(acc, F, cu0, cu1, v0, v1, d, z, slots, lod)
            u += bay
    return holes

def window_infill(acc, F, u0, u1, v0, v1, d, z, slots, lod):
    if lod == 0:
        reveal(acc, slots['wall'], F, u0, u1, v0, v1, d)
        ft = z.get('frame', 0.05)
        fd = z.get('frameDepth', 0.06)
        # frame ring around the glass + optional vertical mullions
        for (a, b, c, e) in [(u0, u1, v0, v0 + ft), (u0, u1, v1 - ft, v1), (u0, u0 + ft, v0 + ft, v1 - ft), (u1 - ft, u1, v0 + ft, v1 - ft)]:
            fbox(acc, slots['frame'], F, a, b, c, e, -d, -d + fd)
        n = z.get('mullions', 0)
        for k in range(1, n + 1):
            m = u0 + (u1 - u0) * k / (n + 1)
            fbox(acc, slots['frame'], F, m - ft / 2, m + ft / 2, v0 + ft, v1 - ft, -d, -d + fd)
        tr = z.get('transom')
        if tr: fbox(acc, slots['frame'], F, u0 + ft, u1 - ft, v0 + tr - ft / 2, v0 + tr + ft / 2, -d, -d + fd)
        rl = z.get('rail')            # sliding-sash meeting rail, its own colour (gold on B06)
        if rl: fbox(acc, 'frame:' + rl[1], F, u0 + ft, u1 - ft, v0 + rl[0] * (v1 - v0) - 0.03, v0 + rl[0] * (v1 - v0) + 0.03, -d, -d + fd + 0.01)
    quad(acc, slots['glass'], F, u0, u1, v0, v1, -d if lod == 0 else -0.05)
    if z.get('interior', True) and lod == 0:
        interior_quad(acc, F, u0, u1, v0, v1, -d - 0.02, z.get('roomDepth', 4.0), shop_kind(z, (u0 + u1) / 2))

def z_ribbon(acc, F, z, slots, lod):
    holes = []; d = z.get('depth', 0.12); h = z['win'][1]; sill = z['win'][2] if len(z['win']) > 2 else 0.9
    a, b = clip(*z['u'], F)
    if b - a < 0.05: return holes
    for fy in floors_in(z):
        v0, v1 = fy + sill, fy + sill + h
        holes.append((a, b, v0, v1))
        zz = dict(z); m = z.get('mullionStep', 1.5)
        # mullions in run coordinates so they line up across segments
        if lod == 0:
            reveal(acc, slots['wall'], F, a, b, v0, v1, d)
            ft = z.get('frame', 0.05); fd = z.get('frameDepth', 0.06)
            fbox(acc, slots['frame'], F, a, b, v0, v0 + ft, -d, -d + fd); fbox(acc, slots['frame'], F, a, b, v1 - ft, v1, -d, -d + fd)
            k0 = math.ceil((a - z['u'][0]) / m + 1e-6); k1 = math.floor((b - z['u'][0]) / m - 1e-6)
            for k in range(k0, k1 + 1):
                u = z['u'][0] + k * m; fbox(acc, slots['frame'], F, u - ft / 2, u + ft / 2, v0 + ft, v1 - ft, -d, -d + fd)
        quad(acc, slots.get('shopGlass', slots['glass']) if lod == 0 else slots['glass'], F, a, b, v0, v1, -d if lod == 0 else -0.05)      # shopGlass (LOD0 only, rooms behind): clear, B19 2F review 2026-12-12
        if lod == 0:
            m = z.get('roomBay', 6.0); k = a
            while k < b - 0.05: interior_quad(acc, F, k, min(b, k + m), v0, v1, -d - 0.02, z.get('roomDepth', 4.0), shop_kind(z, k + m / 2)); k += m
    return holes

def z_curtain(acc, F, z, slots, lod):
    a, b = clip(*z['u'], F); v0, v1 = z['y']
    if b - a < 0.05: return []
    out = z.get('out', 0.0); gw = out - z.get('glassBack', 0.08)
    quad(acc, slots['glass'], F, a, b, v0, v1, gw)
    if out > 0: fbox(acc, slots['frame'], F, a, b, v0, v1, 0, out - 0.001, sides=True) if False else None
    if lod == 0:
        mt = z.get('mullion', 0.06); md = z.get('mullionDepth', 0.12); step = z['bay']
        k0 = math.ceil((a - z['u'][0]) / step - 1e-6); k1 = math.floor((b - z['u'][0]) / step + 1e-6)
        for k in range(k0, k1 + 1):
            u = z['u'][0] + k * step; uu0, uu1 = max(a, u - mt / 2), min(b, u + mt / 2)
            if uu1 > uu0: fbox(acc, slots['frame'], F, uu0, uu1, v0, v1, gw, gw + md)
        for t in z.get('transoms', []):
            fbox(acc, slots['frame'], F, a, b, t - mt / 2, t + mt / 2, gw, gw + md)
        for (s0, s1) in z.get('spandrels', []):      # opaque bands inside the grid (slab edges)
            quad(acc, slots.get('spandrel', slots['frame']), F, a, b, s0, s1, gw + 0.005)
        if z.get('interior', True):
            m = z.get('roomBay', 4 * step); k = a
            while k < b - 0.05: interior_quad(acc, F, k, min(b, k + m), v0, v1, gw - 0.03, z.get('roomDepth', 5.0), shop_kind(z, k + m / 2)); k += m
        # side closures where the curtain sits proud of the wall
        if out > 0.01:
            for (s, e) in [(a, a), (b, b)]:
                pass
    return [(a, b, v0, v1)]

def z_shopfront(acc, F, z, slots, lod):
    """Ground floor: columns (proud boxes) at listed run positions, recessed glazing between with frame and transom."""
    a, b = clip(*z['u'], F); v0, v1 = z['y']
    if b - a < 0.05: return []
    cw = z.get('colW', 0.8); co = z.get('colOut', 0.1); d = z.get('depth', 0.3)
    cols = z.get('cols', [])
    holes = [(a, b, v0, v1)]
    edges = [a] + [c for c in cols if a < c < b] + [b]
    # glazing back plane
    gslot = slots.get('shopGlass', slots['glass'])
    for c in cols:
        c0, c1 = max(a, c - cw / 2), min(b, c + cw / 2)
        if c1 <= c0: continue
        if z.get('round'):
            # round column standing in the arcade: centre on the facade line minus its radius (front flush with the upper wall)
            r = cw / 2; n = 16 if lod == 0 else 8; cslot = slots.get('column', slots['wall'])
            for k in range(n):
                t0, t1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
                pts = [F.P(c + r * math.cos(t0), v0, -r + r * math.sin(t0) + co), F.P(c + r * math.cos(t1), v0, -r + r * math.sin(t1) + co),
                       F.P(c + r * math.cos(t1), v1, -r + r * math.sin(t1) + co), F.P(c + r * math.cos(t0), v1, -r + r * math.sin(t0) + co)]
                acc.fpoly(F, cslot, pts[::-1], [(r * t0, v0), (r * t1, v0), (r * t1, v1), (r * t0, v1)][::-1], smooth=True)
        else:
            fbox(acc, slots.get('column', slots['wall']), F, c0, c1, v0, v1, -d, co)
    # glass between columns
    segs = []; cur = a
    for c in (sorted(cols) if not z.get('round') else []):
        c0 = c - cw / 2
        if c0 > cur and c0 <= b: segs.append((cur, min(c0, b)))
        cur = max(cur, c + cw / 2)
    if cur < b: segs.append((cur, b))
    hg = z.get('glassH', v1 - v0)
    for (s0, s1) in segs:
        if s1 - s0 < 0.05: continue
        quad(acc, gslot, F, s0, s1, v0, v0 + hg, -d)
        if lod == 0:
            ft = z.get('frame', 0.06)
            for (p, q, r, t) in [(s0, s1, v0 + hg - ft, v0 + hg), (s0, s1, v0, v0 + 0.1)]:
                fbox(acc, slots['frame'], F, p, q, r, t, -d, -d + 0.05)
            for m in z.get('mullions', []):
                if s0 < m < s1: fbox(acc, slots['frame'], F, m - ft / 2, m + ft / 2, v0, v0 + hg, -d, -d + 0.05)
            tr = z.get('transom')
            if tr: fbox(acc, slots['frame'], F, s0, s1, v0 + tr - ft / 2, v0 + tr + ft / 2, -d, -d + 0.05)
            cuts = [s0] + [c for c in sorted(z.get('cols', [])) if s0 + 0.5 < c < s1 - 0.5] + [s1]
            fr = z.get('frostedU')                # [u0,u1] run range of frosted panes (CU windows with film, B10 review 2026-12-12)
            for i in range(len(cuts) - 1):
                if 'frosted' in slots and (not fr or (fr[0] <= (cuts[i] + cuts[i + 1]) / 2 <= fr[1])):
                    quad(acc, slots['frosted'], F, cuts[i], cuts[i + 1], v0 + 0.05, v0 + hg - 0.06, -d - 0.03); continue
                interior_quad(acc, F, cuts[i], cuts[i + 1], v0 + 0.05, v0 + hg - 0.06, -d - 0.02, z.get('roomDepth', 6.0), shop_kind(z, (cuts[i] + cuts[i + 1]) / 2))
                if cuts[i] > s0: fbox(acc, slots['frame'], F, cuts[i] - 0.04, cuts[i] + 0.04, v0, v0 + hg, -d, -d + 0.05)
        if hg < v1 - v0:      # fascia above the glazing, recessed to the glass line
            quad(acc, slots.get('fascia', slots['wall']), F, s0, s1, v0 + hg, v1, -d)
    if lod == 0:
        # soffit/ceiling of the recess and the reveal ends
        sof = slots.get('soffit', slots.get('fascia', slots['wall']))
        acc.fpoly(F, sof, [F.P(a, v1, 0), F.P(b, v1, 0), F.P(b, v1, -d), F.P(a, v1, -d)], [(a, 0), (b, 0), (b, d), (a, d)])
        ls = z.get('downlights')        # recessed soffit lights (vJV0 s2-ground): spacing along the arcade
        if ls:
            k = a + ls / 2
            while k < b:
                acc.fpoly(F, 'light:#fff4e0', [F.P(k - 0.15, v1 - 0.01, -d / 2 + 0.15), F.P(k + 0.15, v1 - 0.01, -d / 2 + 0.15), F.P(k + 0.15, v1 - 0.01, -d / 2 - 0.15), F.P(k - 0.15, v1 - 0.01, -d / 2 - 0.15)], [(0, 0), (1, 0), (1, 1), (0, 1)])
                k += ls
    if d > 0.05:         # end walls of the recess (otherwise the hollow building shows through at an angle) — every LOD
        sw = slots.get('fascia', slots['wall'])
        for uu, sg in ((a, 1), (b, -1)):
            q = [F.P(uu, v0, 0.0), F.P(uu, v0, -d), F.P(uu, v1, -d), F.P(uu, v1, 0.0)]
            want = [(F.P(uu + sg, v0, 0.0)[i] - F.P(uu, v0, 0.0)[i]) for i in range(3)]
            put_facing(acc, sw, q, want)
    return holes

def put_facing(acc, slot, q, want, uvs=((0, 0), (1, 0), (1, 1), (0, 1))):
    """Add quad q with its normal turned towards the direction `want`."""
    a, b, c = q[0], q[1], q[2]
    e1 = [b[i] - a[i] for i in range(3)]; e2 = [c[i] - a[i] for i in range(3)]
    n = (e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0])
    if sum(n[i] * want[i] for i in range(3)) < 0: q = q[::-1]
    acc.poly(slot, list(q), list(uvs))

def inward_box(acc, slot, F, u0, u1, v0, v1, w0, w1):
    """Closed recess as ONE concave box: back, floor, ceiling and both sides, every face pointing into the recess (pipeline v2:
    openings are a single inward box, never separate wall pieces). w0 = mouth (facade side), w1 = back (deeper, more negative)."""
    def put(q, want):
        a, b, c = q[0], q[1], q[2]
        e1 = [b[i] - a[i] for i in range(3)]; e2 = [c[i] - a[i] for i in range(3)]
        n = (e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0])
        if sum(n[i] * want[i] for i in range(3)) < 0: q = q[::-1]
        acc.poly(slot, q, [(0, 0), (1, 0), (1, 1), (0, 1)])
    P = F.P; sub = lambda p, q: [p[i] - q[i] for i in range(3)]
    du = sub(P(u1, v0, w0), P(u0, v0, w0)); dv = sub(P(u0, v1, w0), P(u0, v0, w0)); dw = sub(P(u0, v0, w0), P(u0, v0, w1))   # +u, +v, towards the mouth
    put([P(u0, v0, w1), P(u1, v0, w1), P(u1, v1, w1), P(u0, v1, w1)], dw)                       # back → faces the mouth
    put([P(u0, v0, w0), P(u1, v0, w0), P(u1, v0, w1), P(u0, v0, w1)], dv)                       # floor → up
    put([P(u0, v1, w0), P(u1, v1, w0), P(u1, v1, w1), P(u0, v1, w1)], [-x for x in dv])         # ceiling → down
    put([P(u0, v0, w0), P(u0, v1, w0), P(u0, v1, w1), P(u0, v0, w1)], du)                       # side at u0 → +u
    put([P(u1, v0, w0), P(u1, v1, w0), P(u1, v1, w1), P(u1, v0, w1)], [-x for x in du])         # side at u1 → −u

def z_opening(acc, F, z, slots, lod):
    """Open bays (car park): reveal + dark interior plane, no glass. Repeats like windows if bay given, else one opening
    per floor across the zone (u range). Optional 'rail': colour of a guard rail (tube) 1.0 m above the opening sill."""
    holes = []; d = z.get('depth', 0.3)
    if 'bay' not in z:
        a, b = clip(*z['u'], F); w, h, sill = z['win']
        if b - a < 0.05: return holes
        for fy in floors_in(z):
            v0, v1 = fy + sill, fy + sill + h
            holes.append((a, b, v0, v1)); reveal(acc, slots['wall'], F, a, b, v0, v1, d)
            R = z.get('roomDepth', 8.0); fl = fy; ce = z.get('ceil', fy + z.get('floorH', 3.56) - 0.3)
            dk = 'dark:' + z.get('dark', '#1d1f21'); cs = slots.get('deck', dk)
            # the deck: ONE inward-facing closed box (back, floor, ceiling, both sides) at every LOD — no see-through at any angle
            inward_box(acc, cs, F, a, b, fl, ce, -d, -d - R)
            if lod == 0:
                acc.fpoly(F, cs, [F.P(a, ce, -d), F.P(b, ce, -d), F.P(b, v1, -d), F.P(a, v1, -d)], [(a, ce), (b, ce), (b, v1), (a, v1)]) if v1 > ce + 0.01 else None
                # columns behind the opening (inferred grid: same as the deck bay)
                cstep = z.get('colStep', 8.4); k = a + cstep / 2
                while k < b - 0.3:
                    fbox(acc, cs, F, k - 0.35, k + 0.35, fl, ce, -d - 2.0, -d - 1.3); k += cstep
                # ceiling lights (LKqT3MGC: pendant lamps along the deck)
                k = a + cstep / 4
                while k < b:
                    acc.poly('light:#fff1d8', [F.P(k - 0.3, ce - 0.02, -d - 2.2), F.P(k - 0.3, ce - 0.02, -d - 2.5), F.P(k + 0.3, ce - 0.02, -d - 2.5), F.P(k + 0.3, ce - 0.02, -d - 2.2)][::(-1 if F.flip else 1)], [(0, 0), (0, 1), (1, 1), (1, 0)]); k += cstep / 2
            if z.get('rail') and lod == 0:
                for hh in z.get('railH', [0.55]):
                    fbox(acc, 'frame:' + z['rail'], F, a, b, v0 + hh - 0.04, v0 + hh + 0.04, -d - 0.2, -d - 0.12)
                k = a + 1.5
                while k < b: fbox(acc, 'frame:' + z['rail'], F, k - 0.03, k + 0.03, v0, v0 + max(z.get('railH', [0.55])), -d - 0.2, -d - 0.14); k += 1.5
        return holes
    if 'bay' in z:
        zz = dict(z); zz['interior'] = False
        w, h, sill = z['win']; a, b = z['u']; u = z.get('first', a + (z['bay'] - w) / 2)
        for fy in floors_in(z):
            u = z.get('first', a + (z['bay'] - w) / 2)
            while u + w <= b + 1e-6:
                c0, c1 = clip(u, u + w, F)
                if c1 - c0 > 0.05:
                    holes.append((c0, c1, fy + sill, fy + sill + h)); reveal(acc, slots['wall'], F, c0, c1, fy + sill, fy + sill + h, d)
                    quad(acc, 'dark:' + z.get('dark', '#1d1f21'), F, c0, c1, fy + sill, fy + sill + h, -d - z.get('roomDepth', 6.0))
                u += z['bay']
    return holes

def z_band(acc, F, z, slots, lod):
    """Horizontal band (proud strip). 'floors': repeat it at every listed floor (same offset as y[0] from the first floor);
    'color': paint colour (frame slot) instead of the wall material."""
    a, b = clip(*z['u'], F); v0, v1 = z['y']
    if b - a <= 0.01: return []
    sl = ('frame:' + z['color']) if z.get('color') else slots.get('band', slots['wall'])
    fl = z.get('floors'); offs = [f - fl[0] for f in fl] if fl else [0.0]
    for o in offs: fbox(acc, sl, F, a, b, v0 + o, v1 + o, 0, z.get('out', 0.05))
    return []

def z_fins(acc, F, z, slots, lod):
    """Vertical proud fins / pilasters every `step` along the run (run coordinates, so they line up across segments)."""
    a, b = clip(*z['u'], F); v0, v1 = z['y']; s = z['step']; w = z.get('w', 0.25); o = z.get('out', 0.25)
    k = math.ceil((a - z.get('first', z['u'][0])) / s - 1e-6)
    while True:
        u = z.get('first', z['u'][0]) + k * s
        if u - w / 2 > b: break
        u0, u1 = max(a, u - w / 2), min(b, u + w / 2)
        if u1 - u0 > 0.01: fbox(acc, slots.get('band', slots['frame']), F, u0, u1, v0, v1, 0.0, o)
        k += 1
    return []

def z_lines(acc, F, z, slots, lod):
    """Proud strips along arbitrary facade segments (patterned brickwork joints, 꽃담 lattices and frets): 'segs' [[u0, v0, u1, v1], ...]
    in run coordinates, strip width 'w', proud by 'out'. LOD0 only (at LOD1 distance the brick material carries it)."""
    if lod: return []
    w = z.get('w', 0.04) / 2; o = z.get('out', 0.02); sl = slots.get('band', slots['frame'])
    for u0, v0, u1, v1 in z['segs']:
        if not (F.u0 - 1e-6 <= (u0 + u1) / 2 <= F.u0 + F.L + 1e-6): continue
        du, dv = u1 - u0, v1 - v0; L = math.hypot(du, dv)
        if L < 1e-4: continue
        pu, pv = -dv / L * w, du / L * w; eu, ev = du / L * w, dv / L * w           # half-width normal + end overhang (joints meet cleanly)
        c = [(u0 - eu + pu, v0 - ev + pv), (u0 - eu - pu, v0 - ev - pv), (u1 + eu - pu, v1 + ev - pv), (u1 + eu + pu, v1 + ev + pv)]
        if (c[1][0] - c[0][0]) * (c[2][1] - c[0][1]) - (c[1][1] - c[0][1]) * (c[2][0] - c[0][0]) < 0: c = c[::-1]   # counter-clockwise in (u, v) = outward
        acc.fpoly(F, sl, [F.P(u, v, o) for u, v in c], c)
        for i in range(4):
            (ua, va), (ub, vb) = c[i], c[(i + 1) % 4]
            acc.fpoly(F, sl, [F.P(ua, va, 0.0), F.P(ub, vb, 0.0), F.P(ub, vb, o), F.P(ua, va, o)], [(0, 0), (1, 0), (1, 1), (0, 1)])
    return []

def z_louvre(acc, F, z, slots, lod):
    """Louvred opening (plant room / car-park vent): dark recess with horizontal blades every `pitch`."""
    a, b = clip(*z['u'], F); v0, v1 = z['y']
    if b - a < 0.05: return []
    d = z.get('depth', 0.15)
    if lod == 0: reveal(acc, slots['wall'], F, a, b, v0, v1, d)
    quad(acc, 'dark:#1c1e20', F, a, b, v0, v1, -d - 0.3)
    p = z.get('pitch', 0.12); v = v0 + p / 2
    if lod == 0:
        while v < v1:
            fbox(acc, slots['frame'], F, a, b, v - 0.02, v + 0.02, -d, -d + 0.08); v += p
    else:
        quad(acc, slots['frame'], F, a, b, v0, v1, -d + 0.04)
    return [(a, b, v0, v1)]

ZONES = {'lines': z_lines, 'fins': z_fins,'louvre': z_louvre, 'windows': z_windows, 'ribbon': z_ribbon, 'curtain': z_curtain, 'shopfront': z_shopfront, 'opening': z_opening, 'band': z_band}

# ───────────────────────── slot naming
def wall_slot(w):
    return f"wall:{w['mat']}|{w.get('tint', '#ffffff')}"

def zone_slots(vol, z):
    s = {'wall': wall_slot(z.get('wall', vol['wall'])), 'glass': 'glass:' + z.get('glass', vol.get('glass', '#5f7078')),
         'frame': 'frame:' + z.get('frameColor', vol.get('frameColor', '#4d5357'))}
    for k in ('column', 'fascia', 'band', 'spandrel', 'soffit', 'deck'):
        if k in z: s[k] = wall_slot(z[k]) if isinstance(z[k], dict) else 'frame:' + z[k]
    if 'shopGlass' in z: s['shopGlass'] = 'shopglass:' + z['shopGlass']      # clear shop glass (loader: see-through to the interior)
    if 'frosted' in z: s['frosted'] = wall_slot({'mat': 'paint', 'tint': z['frosted']})                  # frosted / filmed shop glass: opaque pale pane, no interior
    return s

# ───────────────────────── volume builder
def build_volume(acc, spec, vol, lod):
    key, base = spec['key'], spec.get('base', 0.0)
    pts = ring_pts(spec, vol.get('ring', 'footprint'))
    sa = signed_area(pts); osign = 1 if sa > 0 else -1    # x east / z south (checked 2026-12-10: interior planes must land inside the footprint)
    y0, y1 = vol['from'] - base, vol['to'] - base
    covered = set()
    for run in vol.get('runs', []):
        path = run_path(pts, run['path']); u = 0.0
        segs = []
        for i in range(len(path) - 1):
            F = Frame(path[i], path[i + 1], osign, u, key, base); segs.append(F); u += F.L
        Lrun = u
        zones = []
        for z in run.get('zones', []):
            z = dict(z)
            if 's' in z: z['u'] = [z['s'][0] * Lrun, z['s'][1] * Lrun]
            z.setdefault('u', [0, Lrun]); z.setdefault('y', [y0, y1]); zones.append(z)
        smooth = run.get('smooth', False)
        for F in segs:
            holes = []; clad = []
            for z in zones:
                if z['u'][1] <= F.u0 or z['u'][0] >= F.u0 + F.L: continue
                if z['type'] == 'clad':
                    a, b = clip(*z['u'], F); clad.append((a, b, z['y'][0], z['y'][1], wall_slot(z['wall'])))
                    continue
                holes += ZONES[z['type']](acc, F, z, zone_slots(vol, z), lod)
            # base wall minus clad rects and holes; clad rects minus holes
            ua, ub = F.u0, F.u0 + F.L
            wall_cells(acc, wall_slot(vol['wall']), F, ua, ub, y0, y1, holes + [c[:4] for c in clad], 0.0, smooth)
            for c in clad: wall_cells(acc, c[4], F, c[0], c[1], c[2], c[3], holes, 0.0, smooth)
        for it in run.get('items', []):
            run_item(acc, spec, segs, it, lod)
        for i in range(run['path'][0], run['path'][0] + len(path) - 1): covered.add(i % len(pts))
    # plain walls for edges no run covers
    n = len(pts)
    for i in range(n):
        if i in covered: continue
        F = Frame(pts[i], pts[(i + 1) % n], osign, 0.0, key, base)
        wall_cells(acc, wall_slot(vol['wall']), F, 0, F.L, y0, y1, [])
    # parapet (inner face + cap) and roof
    par = vol.get('parapet')
    rt = y1
    if par:
        ph, pt_ = par['h'], par.get('t', 0.25); pw = wall_slot(par.get('wall', vol['wall']))
        for i in range(n):
            F = Frame(pts[i], pts[(i + 1) % n], osign, 0.0, key, base)
            quad(acc, pw, F, 0, F.L, y1, y1 + ph, 0.0)                                   # outer face continues
            acc.fpoly(F, pw, [F.P(F.L, y1, -pt_), F.P(0, y1, -pt_), F.P(0, y1 + ph, -pt_), F.P(F.L, y1 + ph, -pt_)],
                     [(F.L, y1), (0, y1), (0, y1 + ph), (F.L, y1 + ph)])                                          # inner face (faces inward)
            acc.fpoly(F, par.get('capSlot', wall_slot(vol['wall'])), [F.P(0, y1 + ph, 0), F.P(F.L, y1 + ph, 0), F.P(F.L, y1 + ph, -pt_), F.P(0, y1 + ph, -pt_)],
                     [(0, 0), (F.L, 0), (F.L, pt_), (0, pt_)])                                                  # cap
    cp = vol.get('coping')
    if cp and lod == 0:
        for i in range(n):
            F = Frame(pts[i], pts[(i + 1) % n], osign, 0.0, key, base)
            fbox(acc, 'frame:' + cp.get('color', '#7f8b87'), F, -cp.get('out', 0.05), F.L + cp.get('out', 0.05), rt - cp['h'], rt + 0.02, -0.3, cp.get('out', 0.05))
    cr = vol.get('crown')     # roof-edge screen of vertical slats (louvre crown) standing on the parapet line
    if cr:
        for i in range(n):
            F = Frame(pts[i], pts[(i + 1) % n], osign, 0.0, key, base); s = cr['step']; k = s / 2
            while k < F.L:
                if lod == 0 or int(k / s) % 3 == 0:
                    fbox(acc, 'frame:' + cr.get('color', '#9aa3a2'), F, k - cr.get('t', 0.08) / 2, k + cr.get('t', 0.08) / 2, rt, rt + cr['h'], -cr.get('d', 0.4), 0.0)
                k += s
            fbox(acc, 'frame:' + cr.get('color', '#9aa3a2'), F, 0, F.L, rt + cr['h'] - 0.12, rt + cr['h'], -cr.get('d', 0.4), 0.02)
    rf = vol.get('roof', {})
    if rf.get('vault'):
        vault_roof(acc, key, pts, rt, rf['vault'], lod)
    else:
        roof_slot = wall_slot(rf) if 'mat' in rf else 'dark:' + rf.get('color', '#8a8c8c')
        P = [(p[0] - key[0], -(p[1] - key[1]), rt) for p in pts]
        if signed_area([(q[0], q[1]) for q in P]) < 0: P = P[::-1]      # CCW in Blender XY → faces +Z (up)
        acc.poly(roof_slot, P, [(p[0], p[1]) for p in P])
        if rf.get('hip'): hip_roof(acc, P, rt, rf['hip'])
        if rf.get('mansard'): mansard_roof(acc, pts, rt, rf['mansard'], osign, key, base, lod)
    us = vol.get('underside')      # overhang soffit of a volume that starts above ground (B19 podium over the 1F set back behind the beds)
    if us:
        us_slot = wall_slot(us) if isinstance(us, dict) and 'mat' in us else 'wall:paint|' + (us.get('color', '#d6d4ce') if isinstance(us, dict) else '#d6d4ce')
        Q = [(p[0] - key[0], -(p[1] - key[1]), y0) for p in pts]
        if signed_area([(q[0], q[1]) for q in Q]) > 0: Q = Q[::-1]      # CW in Blender XY → faces -Z (down)
        acc.poly(us_slot, Q, [(q[0], q[1]) for q in Q])
    for it in rf.get('items', []):
        roof_box(acc, spec, it, rt)
    if rf.get('rail') and lod == 0:
        for i in range(n):
            F = Frame(pts[i], pts[(i + 1) % n], osign, 0.0, key, base)
            fbox(acc, 'frame:#c8cacb', F, 0.1, F.L - 0.1, rt + rf['rail'] - 0.05, rt + rf['rail'], -0.35, -0.3)
            k = 0.0
            while k <= F.L:
                fbox(acc, 'frame:#c8cacb', F, max(0, k - 0.025), min(F.L, k + 0.025), rt, rt + rf['rail'], -0.35, -0.3); k += 1.5

def run_item(acc, spec, segs, it, lod):
    """Small things on a facade run, only what a photo shows: 'ac' outdoor AC unit standing in a deck opening, 'louvre' panel,
    'bay' projecting window box (front windows per floor)."""
    lv = spec.get('levels', {})
    uc = it.get('u', (it.get('u0', 0) + it.get('u1', 0)) / 2)
    F = next((f for f in segs if f.u0 - 1e-6 <= uc <= f.u0 + f.L + 1e-6), segs[-1])
    if it['t'] in ('ac', 'louvre'):
        if lod: return
        fy = lv.get(it.get('floor'), 0.0); h = 0.8 if it['t'] == 'ac' else 1.6; v0 = fy + (1.15 if it['t'] == 'ac' else 0.0)
        u0, u1 = uc - it['w'] / 2, uc + it['w'] / 2
        fbox(acc, 'frame:' + it.get('color', '#d9dad5'), F, u0, u1, v0, v0 + h, -0.3 - 0.4, -0.32)
        if it['t'] == 'ac':      # fan grille (dark disc area as a dark square on the front)
            quad(acc, 'dark:#2a2c2e', F, u0 + it['w'] * 0.45, u1 - 0.06, v0 + 0.12, v0 + h - 0.12, -0.319)
    elif it['t'] == 'box':
        # generic small box on the facade: meter cabinet, mailbox, louvre panel, AC unit on the ground (y0 absolute), w0..w1 outward
        if lod and it.get('small', True): return
        u0, u1 = uc - it['w'] / 2, uc + it['w'] / 2; y0 = it.get('y0', 0.0); y1 = y0 + it['h']
        w0, w1 = it.get('w0', 0.0), it.get('w0', 0.0) + it['d']
        slot = it.get('slot', 'frame:' + it.get('color', '#9a9c9e'))
        fbox(acc, slot, F, u0, u1, y0, y1, w0, w1)
        acc.fpoly(F, slot, [F.P(u0, y1, w0), F.P(u1, y1, w0), F.P(u1, y1, w1), F.P(u0, y1, w1)], [(u0, 0), (u1, 0), (u1, 1), (u0, 1)])   # top
        if it.get('face'):          # front detail: dark grille/slot (AC fan, mail slot, louvre gaps)
            fu0, fu1, fv0, fv1 = it['face']
            quad(acc, 'dark:' + it.get('faceColor', '#2a2c2e'), F, u0 + fu0 * it['w'], u0 + fu1 * it['w'], y0 + fv0 * it['h'], y0 + fv1 * it['h'], w1 + 0.002)
        for (fu, fv) in it.get('knobs', []):      # handles / latches as small proud blocks
            fbox(acc, 'frame:' + it.get('knobColor', '#c8c9c6'), F, u0 + fu * it['w'] - 0.015, u0 + fu * it['w'] + 0.015, y0 + fv * it['h'] - 0.06, y0 + fv * it['h'] + 0.06, w1, w1 + 0.03)
        for k in range(it.get('slats', 0)):        # horizontal louvre slats across the front
            v = y0 + (k + 0.5) * it['h'] / it['slats']
            fbox(acc, slot, F, u0 + 0.02, u1 - 0.02, v - 0.012, v + 0.012, w1, w1 + 0.025)
    elif it['t'] == 'cyl':
        # vertical cylinder standing in front of the facade (exhaust stack, round column): centre at (u, w = out), radius r, y0..y1
        n = 20 if lod == 0 else 8; r = it['r']; o = it.get('out', r); y0 = it.get('y0', 0.0); y1 = it['y1']
        slot = it.get('slot', 'frame:' + it.get('color', '#3a3c3e'))
        rings = it.get('ribs', 0) if lod == 0 else 0
        for k in range(n):
            t0, t1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
            pts = [F.P(uc + r * math.cos(t0), y0, o + r * math.sin(t0)), F.P(uc + r * math.cos(t1), y0, o + r * math.sin(t1)),
                   F.P(uc + r * math.cos(t1), y1, o + r * math.sin(t1)), F.P(uc + r * math.cos(t0), y1, o + r * math.sin(t0))]
            acc.fpoly(F, slot, pts[::-1], [(r * t0, y0), (r * t1, y0), (r * t1, y1), (r * t0, y1)][::-1], smooth=True)
            ro, rh = it.get('ribOut', 0.03), it.get('ribH', 0.03)
            for j in range(rings):                # ribs: proud rings (ribbed / louvred steel stack); a sloped lower lip reads as a louvre blade
                yv = y0 + (j + 0.5) * (y1 - y0) / rings; R = r + ro
                q = [F.P(uc + R * math.cos(t0), yv - rh, o + R * math.sin(t0)), F.P(uc + R * math.cos(t1), yv - rh, o + R * math.sin(t1)),
                     F.P(uc + R * math.cos(t1), yv + rh, o + R * math.sin(t1)), F.P(uc + R * math.cos(t0), yv + rh, o + R * math.sin(t0))]
                acc.fpoly(F, slot, q[::-1], [(0, 0), (1, 0), (1, 1), (0, 1)], smooth=True)
                if ro > 0.035:                    # blade underside sloping back to the drum (shadow line under each louvre)
                    q2 = [F.P(uc + r * math.cos(t0), yv - rh - ro, o + r * math.sin(t0)), F.P(uc + r * math.cos(t1), yv - rh - ro, o + r * math.sin(t1)),
                          F.P(uc + R * math.cos(t1), yv - rh, o + R * math.sin(t1)), F.P(uc + R * math.cos(t0), yv - rh, o + R * math.sin(t0))]
                    acc.fpoly(F, slot, q2[::-1], [(0, 0), (1, 0), (1, 1), (0, 1)], smooth=True)
                    q3 = [F.P(uc + R * math.cos(t0), yv + rh, o + R * math.sin(t0)), F.P(uc + R * math.cos(t1), yv + rh, o + R * math.sin(t1)),
                          F.P(uc + r * math.cos(t1), yv + rh, o + r * math.sin(t1)), F.P(uc + r * math.cos(t0), yv + rh, o + r * math.sin(t0))]
                    acc.fpoly(F, slot, q3[::-1], [(0, 0), (1, 0), (1, 1), (0, 1)], smooth=True)
        cap = [F.P(uc + r * math.cos(2 * math.pi * k / n), y1, o + r * math.sin(2 * math.pi * k / n)) for k in range(n)]
        acc.fpoly(F, it.get('capSlot', 'dark:#2b2d2f'), cap, [(0, 0)] * n)
    elif it['t'] == 'pipe':
        # vertical downpipe / conduit on the wall: square section s, from y0 to y1, brackets every 1.5 m
        if lod: return
        s = it.get('s', 0.1); y0, y1 = it.get('y0', 0.0), it['y1']; slot = 'frame:' + it.get('color', '#8e9193')
        fbox(acc, slot, F, uc - s / 2, uc + s / 2, y0, y1, 0.03, 0.03 + s)
        y = y0 + 0.8
        while y < y1: fbox(acc, slot, F, uc - s / 2 - 0.02, uc + s / 2 + 0.02, y - 0.02, y + 0.02, 0.0, 0.04 + s); y += 1.5
    elif it['t'] == 'door':
        # glazed door set in a shopfront/entrance: leaves (each lw wide), frame, push bars / pull handles, threshold
        if lod: return
        n = it.get('leaves', 2); lw = it.get('lw', 0.9); h = it.get('h', 2.4); d = it.get('depth', 0.0); y0 = it.get('y0', 0.0)
        u0 = uc - n * lw / 2; fr = 'frame:' + it.get('frameColor', '#3b3e41')
        for k in range(n):
            a = u0 + k * lw
            quad(acc, 'shopglass:' + it.get('glass', '#2c3a40'), F, a + 0.05, a + lw - 0.05, y0 + 0.12, y0 + h - 0.05, -d + 0.01)
            for (p, q, r, t) in [(a, a + lw, y0, y0 + 0.12), (a, a + lw, y0 + h - 0.05, y0 + h), (a, a + 0.05, y0, y0 + h), (a + lw - 0.05, a + lw, y0, y0 + h)]:
                fbox(acc, fr, F, p, q, r, t, -d, -d + 0.05)
            hx = a + lw - 0.12 if k % 2 == 0 else a + 0.12        # pull handle near the meeting stile
            fbox(acc, 'frame:' + it.get('handle', '#c9cacb'), F, hx - 0.015, hx + 0.015, y0 + 0.85, y0 + 1.45, -d + 0.05, -d + 0.09)
        fbox(acc, 'frame:#6d6f71', F, u0 - 0.05, u0 + n * lw + 0.05, y0 - 0.01, y0 + 0.02, -d - 0.2, 0.05)   # threshold
    elif it['t'] == 'bay':
        u0, u1, y0, y1, o = it['u0'], it['u1'], it['y0'], it['y1'], it['out']
        ws = wall_slot(spec['volumes'][0]['wall'])
        fbox(acc, ws, F, u0, u1, y0, y1, 0.0, o)
        acc.fpoly(F, ws, [F.P(u0, y0, 0), F.P(u1, y0, 0), F.P(u1, y0, o), F.P(u0, y0, o)][::-1], [(u0, 0), (u1, 0), (u1, o), (u0, o)][::-1])   # soffit
        for fy in [lv[k] for k in ('2F', '3F', '4F', '5F') if k in lv]:
            a, b, v0, v1 = u0 + 0.5, u1 - 0.5, fy + 1.0, fy + 2.4
            if v1 > y1: continue
            quad(acc, 'glass:#617880', F, a, b, v0, v1, o + 0.001 - 0.08)
            if lod == 0:
                reveal(acc, ws, F, a, b, v0, v1, 0.08, o + 0.001)
                fbox(acc, 'frame:#b8973a', F, a, b, v0 + 0.55 * (v1 - v0) - 0.03, v0 + 0.55 * (v1 - v0) + 0.03, o - 0.08, o - 0.02)
                interior_quad(acc, F, a, b, v0, v1, o - 0.1, 3.0)

def vault_roof(acc, key, pts, y0, vz, lod):
    """Barrel-vault glass roof over a ring (B02 annex, 2026-12-12): axis along the longest edge, half-ellipse across the ring's width,
    rise vz['rise'], glass slot vz['glass'], metal ribs every vz['rib'] m (LOD0). Ends left open (canopy), as photographed."""
    import math as _m
    L_ = [(_m.dist(pts[i], pts[(i + 1) % len(pts)]), i) for i in range(len(pts))]; _, i0 = max(L_)
    a_, b_ = pts[i0], pts[(i0 + 1) % len(pts)]; ln = _m.dist(a_, b_); t = ((b_[0] - a_[0]) / ln, (b_[1] - a_[1]) / ln); nv = (-t[1], t[0])
    ts = [(p[0] * t[0] + p[1] * t[1]) for p in pts]; ns = [(p[0] * nv[0] + p[1] * nv[1]) for p in pts]
    t0, t1, n0, n1 = min(ts), max(ts), min(ns), max(ns); nc, hw, r = (n0 + n1) / 2, (n1 - n0) / 2, vz.get('rise', 1.8)
    K = 12 if lod == 0 else 6
    def W(tt, th, off=0.0):
        nn = nc + (hw + off) * _m.cos(th); yy = y0 + (r + off) * _m.sin(th)
        x = tt * t[0] + nn * nv[0]; z = tt * t[1] + nn * nv[1]; return (x - key[0], -(z - key[1]), yy)
    def put(slot, q, outward):
        e1 = [q[1][j] - q[0][j] for j in range(3)]; e2 = [q[3][j] - q[0][j] for j in range(3)]
        cr = (e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0])
        if sum(cr[j] * outward[j] for j in range(3)) < 0: q = q[::-1]
        acc.poly(slot, q, [(0, 0), (1, 0), (1, 1), (0, 1)])
    g = 'glass:' + vz.get('glass', '#6fa59c'); fr = 'frame:' + vz.get('frame', '#d6d9d9')
    for k in range(K):
        th0, th1 = _m.pi * k / K, _m.pi * (k + 1) / K; thm = (th0 + th1) / 2
        c0 = W(t0, thm); c1 = W(t0, thm, 1.0); outward = (c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2])
        q = [W(t0, th0), W(t1, th0), W(t1, th1), W(t0, th1)]
        put(g, q, outward); put(g, [W(t0, th0, -0.02), W(t1, th0, -0.02), W(t1, th1, -0.02), W(t0, th1, -0.02)], tuple(-o for o in outward))   # seen from below too
    if lod == 0:
        tt = t0; step = vz.get('rib', 1.5)
        while tt <= t1 + 1e-6:
            for k in range(K):
                th0, th1 = _m.pi * k / K, _m.pi * (k + 1) / K; thm = (th0 + th1) / 2
                c0 = W(tt, thm); c1 = W(tt, thm, 1.0); outward = (c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2])
                put(fr, [W(tt - 0.04, th0, 0.02), W(tt + 0.04, th0, 0.02), W(tt + 0.04, th1, 0.02), W(tt - 0.04, th1, 0.02)], outward)
                put(fr, [W(tt - 0.04, th0, -0.04), W(tt + 0.04, th0, -0.04), W(tt + 0.04, th1, -0.04), W(tt - 0.04, th1, -0.04)], tuple(-o for o in outward))
            tt += step

def mansard_roof(acc, pts, rt, mz, osign, key, base, lod):
    """Mansard (B339, 2026-12-12): steep lower slope from the eave ring at rt, 'rise' high, 'inset' in plan (slope angle = atan(rise/inset)),
    then a low hip cap 'cap' high over the inset ring. Dormers stand in the lower slope: {'edge': i, 'u': centre on that ring edge, 'w', 'h', 'y0' above the eave}."""
    n = len(pts); sa = signed_area(pts); sg = 1 if sa > 0 else -1; d = mz['inset']
    def nr(a_, b_):
        dx, dz = b_[0] - a_[0], b_[1] - a_[1]; l = math.hypot(dx, dz); return (-dz / l * sg, dx / l * sg)     # inward normal
    Q = []
    for i in range(n):
        p0, p1, p2 = pts[i - 1], pts[i], pts[(i + 1) % n]; n0, n1 = nr(p0, p1), nr(p1, p2)
        mm = (n0[0] + n1[0], n0[1] + n1[1]); k = 1 + n0[0] * n1[0] + n0[1] * n1[1]
        Q.append((p1[0] + d * mm[0] / max(k, 0.3), p1[1] + d * mm[1] / max(k, 0.3)))
    B = lambda p, y: (p[0] - key[0], -(p[1] - key[1]), y)
    slot = mz.get('slot', 'dark:' + mz.get('color', '#3a3b3e')); y1 = rt + mz['rise']; sl = math.hypot(mz['rise'], d)
    for i in range(n):
        j = (i + 1) % n; L = math.dist(pts[i], pts[j])
        if L < 1e-3: continue
        f = [B(pts[i], rt), B(pts[j], rt), B(Q[j], y1), B(Q[i], y1)]
        nz = (f[1][0] - f[0][0]) * (f[3][1] - f[0][1]) - (f[1][1] - f[0][1]) * (f[3][0] - f[0][0])
        uv = [(0, 0), (L, 0), (L, sl), (0, sl)]
        if nz < 0: f, uv = f[::-1], uv[::-1]
        acc.poly(slot, f, uv)
    PQ = [B(q, y1) for q in Q]
    if signed_area([(q[0], q[1]) for q in PQ]) < 0: PQ = PQ[::-1]
    acc.poly(slot, PQ, [(q[0], q[1]) for q in PQ])
    if mz.get('cap'): hip_roof(acc, PQ, y1, {'rise': mz['cap'], 'over': 0.0, 'slot': slot})
    # eave: a thin dark fascia board along the eave line
    for i in range(n):
        F = Frame(pts[i], pts[(i + 1) % n], osign, 0.0, key, base)
        if F.L > 0.05: fbox(acc, 'frame:' + mz.get('eave', '#2e2f31'), F, 0, F.L, rt - 0.18, rt, -0.05, mz.get('over', 0.12))
    tan = mz['rise'] / d
    for dm in mz.get('dormers', []):
        i = dm['edge']; F = Frame(pts[i], pts[(i + 1) % n], osign, 0.0, key, base)
        u0, u1 = dm['u'] - dm['w'] / 2, dm['u'] + dm['w'] / 2; v0 = rt + dm.get('y0', 0.35); v1 = v0 + dm['h']
        wf = -(v0 - rt) / tan + 0.08           # front face just proud of the slope at the dormer sill
        wb = -(v1 - rt) / tan - 0.1           # back buried in the slope at the dormer head
        fbox(acc, 'frame:' + dm.get('cheek', '#3a3b3e'), F, u0, u1, v0, v1, wb, wf)
        fbox(acc, 'frame:' + dm.get('frame', '#e6e6e2'), F, u0 + 0.06, u1 - 0.06, v0 + 0.06, v1 - 0.1, wf, wf + 0.04)
        quad(acc, 'glass:' + dm.get('glass', '#3c464c'), F, u0 + 0.14, u1 - 0.14, v0 + 0.14, v1 - 0.18, wf + 0.045)
        if lod == 0: fbox(acc, 'frame:' + dm.get('frame', '#e6e6e2'), F, dm['u'] - 0.025, dm['u'] + 0.025, v0 + 0.14, v1 - 0.18, wf + 0.04, wf + 0.07)
        fbox(acc, slot, F, u0 - 0.05, u1 + 0.05, v1, v1 + 0.08, wb, wf + 0.1)        # dormer roof (flat, slate edge)

def hip_roof(acc, P, rt, hz):
    """Hipped roof over the minimum-area rectangle of the ring P (Blender XY): eaves at rt (overhang 'over'), ridge 'rise' above,
    along the long axis; hips at 45° in plan. Seen from below too (eave soffit)."""
    pts = [(p[0], p[1]) for p in P]; best = None
    for i in range(len(pts)):
        (x0, y0), (x1, y1) = pts[i], pts[(i + 1) % len(pts)]; L = math.hypot(x1 - x0, y1 - y0)
        if L < 1e-6: continue
        ux, uy = (x1 - x0) / L, (y1 - y0) / L
        a = [px * ux + py * uy for px, py in pts]; b = [-px * uy + py * ux for px, py in pts]
        ar = (max(a) - min(a)) * (max(b) - min(b))
        if best is None or ar < best[0]: best = (ar, ux, uy, min(a), max(a), min(b), max(b))
    _, ux, uy, a0, a1, b0, b1 = best; o = hz.get('over', 0.4); a0 -= o; a1 += o; b0 -= o; b1 += o
    if a1 - a0 < b1 - b0: ux, uy, a0, a1, b0, b1 = -uy, ux, b0, b1, -a1, -a0          # long axis first
    def W(a, b, z): return (a * ux - b * uy, a * uy + b * ux, z)
    hw = (b1 - b0) / 2; bm = (b0 + b1) / 2; zr = rt + hz['rise']
    r0, r1 = a0 + hw, a1 - hw
    if r1 < r0: r0 = r1 = (a0 + a1) / 2
    E = [W(a0, b0, rt), W(a1, b0, rt), W(a1, b1, rt), W(a0, b1, rt)]; R0, R1 = W(r0, bm, zr), W(r1, bm, zr)
    faces = [[E[0], E[1], R1, R0], [E[1], E[2], R1], [E[2], E[3], R0, R1], [E[3], E[0], R0]]
    slot = hz.get('slot', 'dark:' + hz.get('color', '#3a3c3e'))
    for f in faces:
        f = [q for i, q in enumerate(f) if q != f[i - 1]]
        n = ((f[1][0] - f[0][0]) * (f[2][1] - f[0][1]) - (f[1][1] - f[0][1]) * (f[2][0] - f[0][0]))
        if n < 0: f = f[::-1]
        acc.poly(slot, f, [(q[0], q[1]) for q in f]); acc.poly(slot, f[::-1], [(q[0], q[1]) for q in f[::-1]])

def roof_box(acc, spec, it, y):
    key = spec['key']; cx, cz = it['x'] - key[0], -(it['z'] - key[1]); w, d, h = it['w'], it['d'], it['h']
    y = y + it.get('y0', 0.0)          # raised item (billboard board on its steel frame)
    r = math.radians(it.get('ry', 0)); c, s = math.cos(r), math.sin(r)
    slot = it.get('slot', 'dark:' + it.get('color', '#4b4e51'))
    def p(dx, dy, z): return (cx + dx * c - dy * s, cy + dx * s + dy * c, z)
    cy = cz
    corners = [(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)]
    acc.poly(slot, [p(*q, y + h) for q in corners], [(q[0], q[1]) for q in corners])
    for i in range(4):
        a, b = corners[i], corners[(i + 1) % 4]
        acc.poly(slot, [p(*a, y), p(*b, y), p(*b, y + h), p(*a, y + h)], [(0, 0), (1, 0), (1, h), (0, h)])

def build_signs(acc, spec):
    """Sign panels: quads (UV 0..1) on a run, slot sign:<index> → loader draws the canvas with the existing sign painter."""
    key, base = spec['key'], spec.get('base', 0.0)
    for i, sg in enumerate(spec.get('signs', [])):
        vol = spec['volumes'][sg['run'][0]]; run = vol['runs'][sg['run'][1]]
        pts = ring_pts(spec, vol.get('ring', 'footprint')); osign = 1 if signed_area(pts) > 0 else -1
        path = run_path(pts, run['path']); u = 0.0
        for k in range(len(path) - 1):
            F = Frame(path[k], path[k + 1], osign, u, key, base)
            if u <= sg['u'] <= u + F.L:
                u0, u1, v0, v1, w = sg['u'] - sg['w'] / 2, sg['u'] + sg['w'] / 2, sg['y'] - base, sg['y'] - base + sg['h'], sg.get('out', 0.08)
                acc.fpoly(F, f'sign:{i}', [F.P(u0, v0, w), F.P(u1, v0, w), F.P(u1, v1, w), F.P(u0, v1, w)], [(0, 0), (1, 0), (1, 1), (0, 1)])
                if sg.get('depth', 0.1) > 0.02 and sg.get('style') != 'letters':
                    fbox(acc, 'frame:' + sg.get('edge', '#3a3c3e'), F, u0, u1, v0, v1, 0, w - 0.002)
                break
            u += F.L

# ───────────────────────── Blender output
def hexrgb(h):
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))

def family(slot):
    """Draw-call family: one mesh+material per family, the per-slot colour goes to vertex colour COLOR_0."""
    if slot.startswith(('glass:', 'shopglass:', 'frame:', 'dark:', 'light:')): return slot.split(':')[0], slot.split(':')[1]
    if slot.startswith('wall:paint|'): return 'paint', slot.split('|')[1]
    if slot.startswith('wall:'):           # same texture, different tints → one draw, tint in COLOR_0
        parts = slot.split('|'); return '|'.join([parts[0]] + parts[2:]), parts[1]
    return slot, '#ffffff'

def merge_families(acc):
    out = {}
    for slot, g in acc.m.items():
        fam, col = family(slot)
        h = out.setdefault(fam, {'v': [], 'f': [], 'uv': [], 'sm': [], 'uv1': [], 'uv2': [], 'col': []})
        n = len(h['v']); h['v'] += g['v']; h['uv'] += g['uv']; h['uv1'] += g['uv1']; h['uv2'] += g['uv2']; h['sm'] += g['sm']
        h['f'] += [[i + n for i in f] for f in g['f']]; h['col'] += [hexrgb(col)] * len(g['v'])
    return out

def to_blender(acc, name):
    objs = []
    for slot, g in merge_families(acc).items():
        me = bpy.data.meshes.new(f'{name}|{slot}')
        me.from_pydata(g['v'], [], g['f'])
        uvl = me.uv_layers.new(name='UVMap'); k = 0
        for poly, uvs in zip(me.polygons, [None] * len(me.polygons)):
            pass
        idx = 0
        for fi, f in enumerate(g['f']):
            for j in range(len(f)):
                uvl.data[idx].uv = g['uv'][f[j]]; idx += 1
        for fi, pol in enumerate(me.polygons): pol.use_smooth = g['sm'][fi]
        if slot == 'interior':
            for nm, key_ in (('UV1', 'uv1'), ('UV2', 'uv2')):
                l2 = me.uv_layers.new(name=nm); idx = 0
                for f in g['f']:
                    for j in f: l2.data[idx].uv = g[key_][j]; idx += 1
            me.uv_layers.active_index = 0
        ca = me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='CORNER'); idx = 0
        for f in g['f']:
            for j in f: c = g['col'][j]; ca.data[idx].color = (c[0] ** 2.2, c[1] ** 2.2, c[2] ** 2.2, 1.0); idx += 1
        me.validate(); me.update()
        mat = bpy.data.materials.get(slot) or bpy.data.materials.new(slot)
        col = '#ffffff' if slot in ('glass', 'shopglass', 'frame', 'dark', 'light', 'paint') else '#808080'
        for part in slot.replace('|', ':').split(':'):
            if part.startswith('#'): col = part
        mat.diffuse_color = (*hexrgb(col), 1)
        mat.use_nodes = True
        bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        bsdf.inputs['Base Color'].default_value = (*hexrgb(col), 1)
        if slot.startswith(('glass', 'shopglass')): bsdf.inputs['Roughness'].default_value = 0.05
        me.materials.append(mat)
        ob = bpy.data.objects.new(f'{name}|{slot}', me); bpy.context.scene.collection.objects.link(ob); objs.append(ob)
        # triangulate ngons (roof) so the exporter output is deterministic
        bm = bmesh.new(); bm.from_mesh(me)
        # weld coincident vertices so smooth faces (curved cladding) share normals; flat faces keep face normals (use_smooth False)
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
        bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method='BEAUTY', ngon_method='EAR_CLIP'); bm.to_mesh(me); bm.free()
    return objs

def clear():
    for ob in list(bpy.data.objects): bpy.data.objects.remove(ob, do_unlink=True)
    for me in list(bpy.data.meshes): bpy.data.meshes.remove(me)
    for m in list(bpy.data.materials): bpy.data.materials.remove(m)

def _vc_args():
    props = bpy.ops.export_scene.gltf.get_rna_type().properties
    if 'export_vertex_color' in props: return {'export_vertex_color': 'ACTIVE'}
    if 'export_colors' in props: return {'export_colors': True}
    return {}
VC_ARGS = {}

def export(path, objs):
    global VC_ARGS
    VC_ARGS = VC_ARGS or _vc_args()
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    has_art = any(o.data.materials and o.data.materials[0].name.startswith('sign:') for o in objs)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
                              export_materials='EXPORT', export_image_format='AUTO' if has_art else 'NONE', export_normals=True, export_texcoords=True,
                              **VC_ARGS)

# ───────────────────────── parody signs with their art (refs/roadview/<area>/signs/<id>/art/*.png), embedded in the glb
def art_signs(spec, lod):
    """One object per sign: front quad with the art (alpha = cut-out for channel letters and films), sides/back in the return colour.
    spec['artSigns']: [{id, a:[x,z], b:[x,z], u (m from a), y0 (BOTTOM height, preferred) or y (CENTRE height), w, h, out, depth, type, art, ret, band: [measured bottom, top] for QA}]"""
    key, base = spec['key'], spec.get('base', 0.0); objs = []
    fp = spec['footprint']; cx = sum(p[0] for p in fp) / len(fp); cz = sum(p[1] for p in fp) / len(fp)
    for sg in spec.get('artSigns', []):
        a, b = sg['a'], sg['b']; dx, dz = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dz); t = (dx / L, dz / L)
        n = (t[1], -t[0]); mx, mz = a[0] + t[0] * sg['u'], a[1] + t[1] * sg['u']
        if (mx - cx) * n[0] + (mz - cz) * n[1] < 0: n = (-n[0], -n[1])       # outward = away from the footprint centre
        typ = sg.get('type', 'flat'); dep = 0.0 if typ == 'film' else max(0.02, sg.get('depth', 0.06))
        w0 = sg.get('out', 0.0) + (0.006 if typ == 'film' else 0.0); w1 = w0 + dep
        def P(u, v, w):
            x = a[0] + t[0] * u + n[0] * w; z = a[1] + t[1] * u + n[1] * w; return (x - key[0], -(z - key[1]), v - base)
        u0, u1 = sg['u'] - sg['w'] / 2, sg['u'] + sg['w'] / 2
        # height: 'y0' = BOTTOM edge when given (2026-12-12 audit: measured bottoms were entered as 'y', which is the CENTRE); else 'y' = centre
        v0 = sg['y0'] if sg.get('y0') is not None else sg['y'] - sg['h'] / 2; v1 = v0 + sg['h']
        verts = [P(u0, v0, w1), P(u1, v0, w1), P(u1, v1, w1), P(u0, v1, w1)]
        faces = [[0, 1, 2, 3]]; uvs = [(0, 0), (1, 0), (1, 1), (0, 1)]
        me = bpy.data.meshes.new(f"{spec['id']}|sign:{sg['id']}")
        # facing: Blender frame mirrors (x, -z): make the front face point along +n
        nb = (n[0], -n[1], 0.0); e1 = [verts[1][i] - verts[0][i] for i in range(3)]; e2 = [verts[3][i] - verts[0][i] for i in range(3)]
        cr = (e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0])
        if cr[0] * nb[0] + cr[1] * nb[1] < 0: verts = [verts[1], verts[0], verts[3], verts[2]]; uvs = [(1, 0), (0, 0), (0, 1), (1, 1)]
        me.from_pydata(verts, [], faces); uvl = me.uv_layers.new(name='UVMap')
        for i, uv in enumerate(uvs): uvl.data[i].uv = uv
        me.update()
        mat = bpy.data.materials.new(f"sign:{sg['id']}"); mat.use_nodes = True
        mat.use_backface_culling = True        # glTF doubleSided false: art only on the front (no mirrored text from behind)
        nt = mat.node_tree; bsdf = next(nd for nd in nt.nodes if nd.type == 'BSDF_PRINCIPLED')
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images.load(sg['art']); tex.interpolation = 'Linear'
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        if sg.get('alpha', True):
            nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
        bsdf.inputs['Roughness'].default_value = 0.45 if typ != 'film' else 0.2
        me.materials.append(mat)
        ob = bpy.data.objects.new(f"{spec['id']}|sign:{sg['id']}", me); bpy.context.scene.collection.objects.link(ob); objs.append(ob)
        if dep > 0.02 and typ in ('flat', 'box') and lod == 0:      # returns (sides) + back in the return colour
            acc = Acc()
            class _F: flip = False
            def Pb(u, v, w): return P(u, v, w)
            ret = 'frame:' + sg.get('ret', '#3a3c3e')
            for (pa, pb) in [((u0, v0), (u1, v0)), ((u1, v0), (u1, v1)), ((u1, v1), (u0, v1)), ((u0, v1), (u0, v0))]:
                q = [Pb(pa[0], pa[1], w0), Pb(pb[0], pb[1], w0), Pb(pb[0], pb[1], w1 - 0.001), Pb(pa[0], pa[1], w1 - 0.001)]
                acc.poly(ret, q, [(0, 0), (1, 0), (1, 1), (0, 1)]); acc.poly(ret, q[::-1], [(0, 0), (1, 0), (1, 1), (0, 1)])
            bk = [Pb(u0, v0, w0 + 0.002), Pb(u1, v0, w0 + 0.002), Pb(u1, v1, w0 + 0.002), Pb(u0, v1, w0 + 0.002)]      # back panel (both windings: seen where the sign runs past a corner)
            acc.poly(ret, bk, [(0, 0), (1, 0), (1, 1), (0, 1)]); acc.poly(ret, bk[::-1], [(0, 0), (1, 0), (1, 1), (0, 1)])
            objs += to_blender(acc, f"{spec['id']}|signret{sg['id']}")
    return objs

def build(spec_path, out_dir, after_lod0=None):
    spec = json.load(open(spec_path, encoding='utf8'))
    stats = {}
    for lod in (0, 1):
        clear(); acc = Acc()
        for vol in spec['volumes']: build_volume(acc, spec, vol, lod)
        build_signs(acc, spec)
        objs = to_blender(acc, spec['id']) + art_signs(spec, lod)
        tris = sum(len(o.data.polygons) for o in objs)
        out = os.path.join(out_dir, f"{spec['id']}{'' if lod == 0 else '.lod1'}.glb")
        export(out, objs)
        stats[f'lod{lod}'] = {'tris': tris, 'draws': len(objs), 'slots': sorted(acc.m.keys()), 'file': out, 'bytes': os.path.getsize(out)}
        if lod == 0 and after_lod0: after_lod0(spec, objs)
    json.dump(stats, open(os.path.join(out_dir, f"{spec['id']}.stats.json"), 'w'), indent=1)
    print('BUILD', json.dumps({k: {kk: v[kk] for kk in ('tris', 'draws', 'bytes')} for k, v in stats.items()}))
    return stats
