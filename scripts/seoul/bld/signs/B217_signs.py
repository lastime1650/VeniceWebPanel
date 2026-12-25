"""B217 (86 m glass tower, 남부순환로 face 167–169° podium). Pano n9dbmh3I stands 2.44 m above the footprint pool →
signs use its ground (49.77). Tower faces carry no signage; F0 views are blocked by buses (temporary).
The 앙재옥 facade at the left of the Starbucks shot is the neighbour."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
A = 'F5-ground-0-n9dbmh3I.jpg@'
B = 'F5-ground-1-n9dbmh3I.jpg@'
G = lambda y, **k: dict({'y': round(y - 2.44, 2), 'ground': 49.77}, **k)
S = []
S.append(sign('B217-01', A + '622,150,708,235', 'channel', 'round green coffee-chain emblem (white rim, crowned siren) on the dark slatted entrance tower', 'green star roundel',
    lambda w, h: {'bg': None, 'items': [Circ(0.5 * w, 0.5 * h, 0.49 * min(w, h), '#f4f4f4'), Circ(0.5 * w, 0.5 * h, 0.44 * min(w, h), '#00704a'), Circ(0.5 * w, 0.5 * h, 0.24 * min(w, h), '#f4f4f4'),
        Poly([(0.5 * w, 0.32 * h), (0.55 * w, 0.46 * h), (0.68 * w, 0.46 * h), (0.58 * w, 0.55 * h), (0.62 * w, 0.68 * h), (0.5 * w, 0.6 * h), (0.38 * w, 0.68 * h), (0.42 * w, 0.55 * h), (0.32 * w, 0.46 * h), (0.45 * w, 0.46 * h)], '#00704a')]},
    lit='internal', conf='high', fix=G(7.91), note='brand emblem replaced by a generic star roundel in the same colours'))
S.append(sign('B217-02', A + '475,545,530,615', 'window', 'gold star over a line and "R" (reserve mark) on the glass left of the door', 'gold star R mark',
    lambda w, h: {'bg': None, 'items': [Poly([(0.5 * w, 0.0), (0.6 * w, 0.25 * h), (0.85 * w, 0.25 * h), (0.65 * w, 0.4 * h), (0.72 * w, 0.62 * h), (0.5 * w, 0.48 * h), (0.28 * w, 0.62 * h), (0.35 * w, 0.4 * h), (0.15 * w, 0.25 * h), (0.4 * w, 0.25 * h)], '#c8a850'),
        Rect(0.1 * w, 0.66 * h, 0.8 * w, 0.03 * h, '#c8a850'), T('R', 0.3 * w, 0.72 * h, 0.4 * w, 0.28 * h, '#c8a850', 600)]}, conf='med', fix=G(4.07)))
S.append(sign('B217-03', A + '752,530,772,605', 'panel', 'narrow gold star / R plate on the door frame', 'gold star R plate',
    lambda w, h: {'bg': '#1a1a1a', 'items': [Circ(0.5 * w, 0.25 * h, 0.35 * w, '#c8a850'), T('R', 0.15 * w, 0.6 * h, 0.7 * w, 0.3 * h, '#c8a850', 600)]}, conf='med', fix=G(4.2)))
S.append(sign('B217-04', B + '1045,400,1270,435', 'channel', 'D&O GANGNAM (white caps on the black entrance canopy fascia)', 'D&Q GANGNAM',
    lambda w, h: {'bg': None, 'items': [T('D&Q', 0.0, 0.05 * h, 0.3 * w, 0.9 * h, '#f4f4f4', 900), T('GANGNAM', 0.34 * w, 0.12 * h, 0.66 * w, 0.76 * h, '#f4f4f4', 600)]}, lit='internal', conf='med', fix=G(5.92), occl='right end behind a sign pole'))
write('B217', S)
