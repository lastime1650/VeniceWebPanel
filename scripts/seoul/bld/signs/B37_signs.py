"""B37 (granite-base office building with arched entrance, 강남대로 × 남부순환로351길) — parody signs.
Face 249° 강남대로: Tim Hortons-style cafe. Face 337°: 양재봄약국 band, arched entrance canopy with gold letters, realty panel."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
import math as _m
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
A = 'F4-ground-0-BdQw-rSD.jpg@'
B = 'F5-ground-0-8xOz1GGX.jpg@'
C = 'F1-ground-0-3x1w6DbQ.jpg@'
S = []
S.append(sign('B37-01', A + '152,321,500,403', 'channel', 'Tim Hortons (red script letters on the red-brick band)', 'Tom Hortens',
    lambda w, h: {'bg': None, 'items': [T('Tom Hortens', 0, 0.05 * h, w, 0.9 * h, '#c8102e', 700, font='script')]}, lit='internal', conf='high'))
S.append(sign('B37-02', A + '409,439,667,461', 'channel', 'CANADIAN COFFEE HOUSE (small white caps under the script)', 'CANADIEN COFFEE HOUSE',
    lambda w, h: {'bg': None, 'items': [T('CANADIEN COFFEE HOUSE', 0, 0.05 * h, w, 0.9 * h, '#f2f2f2', 700, track=0.1)]}, conf='med', note='generic words kept'))
S.append(sign('B37-03', B + '152,318,606,439', 'channel', '양재봄약국 (white letters, green cross, green 봄) on the dark band of face 337', '양재봄빛약국',
    lambda w, h: {'bg': None, 'items': [Rect(0.02 * w, 0.3 * h, 0.1 * w, 0.4 * h, '#2a9a4a'), Rect(0.05 * w, 0.12 * h, 0.04 * w, 0.76 * h, '#2a9a4a'), T('양재', 0.15 * w, 0.05 * h, 0.3 * w, 0.9 * h, '#f2f2f2', 800),
        T('봄빛', 0.45 * w, 0.05 * h, 0.27 * w, 0.9 * h, '#4ab85a', 800), T('약국', 0.72 * w, 0.05 * h, 0.27 * w, 0.9 * h, '#f2f2f2', 800)]}, lit='internal', conf='high', note='oblique 58°'))
S.append(sign('B37-04', B + '303,468,515,500', 'channel', 'YANGJAE BOM PHARMACY (small white caps under the band)', 'YANGJAE BOMBIT PHARMACY',
    lambda w, h: {'bg': None, 'items': [T('YANGJAE BOMBIT PHARMACY', 0, 0.05 * h, w, 0.9 * h, '#e8e8e8', 600)]}, conf='med'))
ARC = dict(R=1.3, cx=0.5, top=0.02, ang=[-42, -14, 14, 42])   # glyph centres on an arc (sign-local metres; cx as share of w)


def arch(w, h, a=ARC):
    it = []
    for t, th in zip('다솔빌딩', a['ang']):
        r = _m.radians(th); gx = a['cx'] * w + a['R'] * _m.sin(r); gy = a['top'] + a['R'] * (1 - _m.cos(r)) + 0.14
        it.append(T(t, gx - 0.14, gy - 0.14, 0.28, 0.28, '#c8a850', 400, font='gothic-xb', rot=th))
    return {'bg': None, 'items': it}


S.append(sign('B37-05', C + '333,48,1000,260', 'channel', '…림빌딩 (gold 3D letters standing on the dark semicircular entrance arch, one per segment)', '다솔빌딩', arch,
    conf='med', note='letters stand on the arch top, each turned to the arc normal; first glyph partly cut (name replaced, not read); name altered', sides='#8a7030',
    form={'shape': 'letters-on-arch', 'material': 'gold-finished metal glyphs, ~6 cm deep', 'path': {'type': 'arc', 'radiusM': ARC['R'], 'centreM': 'x = 0.5 w, y = 0.13 + R below the sign top',
          'glyphs': [{'ch': c, 'angleDeg': a} for c, a in zip('다솔빌딩', ARC['ang'])], 'note': 'each glyph upright on the arch, rotated to the radius; art shows the same layout'}}))
S.append(sign('B37-06', C + '1197,563,1379,790', 'panel', '신성부동산 지하1층 02.3473.9292 / 010.5353.9292 (orange panel, white/dark text)', '신성공인부동산',
    lambda w, h: {'bg': '#f08a2a', 'items': [T('신성공인부동산', 0.05 * w, 0.06 * h, 0.9 * w, 0.24 * h, '#ffffff', 800), T('지하1층', 0.3 * w, 0.34 * h, 0.4 * w, 0.14 * h, '#ffffff', 600),
        T('02.3473.92OO', 0.05 * w, 0.54 * h, 0.9 * w, 0.17 * h, '#2a2a2a', 700), T('010.5353.92OO', 0.05 * w, 0.76 * h, 0.9 * w, 0.17 * h, '#2a2a2a', 700)]}, conf='high'))
write('B37', S)
