"""B328 (narrow 5F building on 남부순환로350길 / 강남대로 corner, face 228°). Two views (3ZZX0Aqo near, tiCnXhE3 far)
agree on absolute heights within 0.1 m → all signs use ground 52.8 (near pano). Signs right of the face end
(갈비세상, 2nd 소부신곱창 box, 사진관 vertical, 미가참치 posters) belong to the neighbour building.
Not recorded: the 소부신곱창 floor-standing vertical pylon (street object), menu posters."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
A = 'F1-ground-0-3ZZX0Aqo.jpg@'
B = 'F1-ground-0-tiCnXhE3.jpg@'
G = lambda y, **k: dict({'y': y, 'ground': 52.8}, **k)
V2 = lambda s: [{'src': 'second view (abs height agrees ±0.1 m)', 'panos': ['3ZZX0Aqo', 'tiCnXhE3'], 's2': s}]
S = []
S.append(sign('B328-01', A + '520,60,900,210', 'box', '味家 미가참치 (black slatted box, blue/red letters, red 味家 tile) + 572-0997 (2F/3F band)', '味家 미가참어',
    lambda w, h: {'bg': '#1e1e22', 'items': [Rect(0.06 * w, 0.12 * h, 0.16 * w, 0.42 * h, '#e03a3a'), T('味家', 0.08 * w, 0.18 * h, 0.12 * w, 0.3 * h, '#ffffff', 700, font='serif'),
        T('미가', 0.26 * w, 0.16 * h, 0.28 * w, 0.48 * h, '#3a8ae0', 900), T('참어', 0.55 * w, 0.16 * h, 0.3 * w, 0.48 * h, '#e04a6a', 900), T('572-09OO', 0.68 * w, 0.74 * h, 0.28 * w, 0.18 * h, '#f2c020', 700)]},
    lit='internal', conf='high', fix=G(5.59), note='box tilts forward slightly in the photo'))
S.append(sign('B328-02', A + '400,385,815,520', 'box', '한우 소부신곱창 (blue box, white/yellow letters, red bull head) + SINCE 2003 yellow strip + 577-3092', '한우 소부성곱창',
    lambda w, h: {'bg': '#2a2a9a', 'items': [Ell(0.07 * w, 0.46 * h, 0.13 * h, 0.17 * h, '#d8202a'), Poly([(0.07 * w - 0.12 * h, 0.36 * h), (0.07 * w - 0.26 * h, 0.2 * h), (0.07 * w - 0.08 * h, 0.3 * h)], '#f2f2f2'), Poly([(0.07 * w + 0.12 * h, 0.36 * h), (0.07 * w + 0.26 * h, 0.2 * h), (0.07 * w + 0.08 * h, 0.3 * h)], '#f2f2f2'), T('한우', 0.02 * w, 0.06 * h, 0.1 * w, 0.2 * h, '#f2c020', 800), T('소부', 0.16 * w, 0.12 * h, 0.28 * w, 0.5 * h, '#ffffff', 900),
        T('성', 0.45 * w, 0.1 * h, 0.12 * w, 0.52 * h, '#f2e020', 900), T('곱창', 0.58 * w, 0.12 * h, 0.3 * w, 0.5 * h, '#ffffff', 900), Rect(0.0, 0.72 * h, 0.38 * w, 0.2 * h, '#f2d020'),
        T('SINCE 2003', 0.02 * w, 0.73 * h, 0.34 * w, 0.18 * h, '#2a2a6a', 800, font='serif'), T('577-30OO', 0.66 * w, 0.72 * h, 0.3 * w, 0.2 * h, '#ffffff', 700)]},
    lit='internal', conf='high', fix=G(2.69), views=V2(0.381)))
S.append(sign('B328-03', A + '815,410,978,520', 'box', '사진관 (black box, white letters) + 빛담 양재점 + phone', '사진관',
    lambda w, h: {'bg': '#1a1a1a', 'items': [T('사진관', 0.06 * w, 0.08 * h, 0.88 * w, 0.58 * h, '#f4f4f4', 900), T('빛담', 0.04 * w, 0.74 * h, 0.16 * w, 0.2 * h, '#f2c020', 700),
        T('양재점  02 577-58OO', 0.3 * w, 0.78 * h, 0.66 * w, 0.14 * h, '#d0d0d0', 500)]}, lit='internal', conf='high', fix=G(2.7), views=V2(0.83), note='generic word kept'))
S.append(sign('B328-04', A + '365,70,415,320', 'blade', '미가참치 vertical blade (white with red letters) on the left edge', '미가참어',
    lambda w, h: {'bg': '#f4f4f4', 'items': [Rect(0, 0, w, 0.06 * h, '#d8202a')] + [T(c, 0.15 * w, 0.12 * h + i * 0.18 * h, 0.7 * w, 0.16 * h, '#d8202a', 900) for i, c in enumerate('미가참어')] + [T('572-09OO', 0.1 * w, 0.88 * h, 0.8 * w, 0.08 * h, '#d8202a', 600)]},
    lit='internal', conf='med', fix=G(4.18, out=0.3), note='projecting, double-sided, perpendicular to the face'))
S.append(sign('B328-05', A + '230,345,400,465', 'blade', '味家 미가참치 grey projecting box (green 味家 tile, green brush letters) + 572-0997', '味家 미가참어',
    lambda w, h: {'bg': '#b8bcc0', 'items': [Rect(0.4 * w, 0.04 * h, 0.2 * w, 0.26 * h, '#2a8a7a'), T('味家', 0.42 * w, 0.08 * h, 0.16 * w, 0.18 * h, '#ffffff', 700, font='serif'),
        T('미가참어', 0.1 * w, 0.38 * h, 0.8 * w, 0.32 * h, '#2a8a6a', 800, font='serif'), T('572-09OO', 0.3 * w, 0.78 * h, 0.4 * w, 0.14 * h, '#2a2a2a', 600)]},
    lit='internal', conf='med', fix=G(3.07, out=0.6), note='projecting box at the left corner, double-sided'))
S.append(sign('B328-06', B + '715,20,810,110', 'channel', 'scales-of-justice emblem (white flower-shaped disc, navy scales) on the 4F glass — 법무사/세무 office', 'scales emblem',
    lambda w, h: {'bg': None, 'items': [*Petals(0.5 * w, 0.5 * h, 0.5 * min(w, h), 5, '#e8ecf4', rot=-90, width=1.0), Circ(0.5 * w, 0.5 * h, 0.36 * min(w, h), '#e8ecf4'), Circ(0.5 * w, 0.5 * h, 0.3 * min(w, h), '#3a4a8a', ring=0.025 * min(w, h)), Rect(0.49 * w, 0.32 * h, 0.02 * w, 0.36 * h, '#3a4a8a'), Rect(0.32 * w, 0.36 * h, 0.36 * w, 0.025 * h, '#3a4a8a'), Ell(0.36 * w, 0.52 * h, 0.07 * w, 0.06 * h, '#3a4a8a', a0=0, a1=180), Ell(0.64 * w, 0.52 * h, 0.07 * w, 0.06 * h, '#3a4a8a', a0=0, a1=180), Rect(0.42 * w, 0.66 * h, 0.16 * w, 0.03 * h, '#3a4a8a')]},
    conf='med', fix=G(7.45), note='generic professional emblem (abs height 60.25 from the far view)'))
write('B328', S)
