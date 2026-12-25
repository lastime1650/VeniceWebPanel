"""B24 IBK기업은행 양재역 building (beige panels, front on 강남대로 face 230°, rear on 남부순환로350길 face 50°) — parody signs.
The footprint pool base (49.89) is the rear lane; the 강남대로 front is 6.6 m higher (capture pano I6AcS6bP) → front signs carry
their own ground 56.49 and y re-referenced. Rear panels: two views (lltaU8zD, osid6ACP) agree within 0.3 m."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
F = 'F0-ground-0-I6AcS6bP.jpg@'
F2 = 'F0-ground-2-I6AcS6bP.jpg@'
R = 'F4-upper-0-lltaU8zD.jpg@'
R2 = 'F2-ground-2-osid6ACP.jpg@'
FG = lambda y: {'y': round(y - 6.6, 2), 'ground': 56.49}
ibk = lambda w, h, sub=True: {'bg': '#1e4ab0', 'items': [Rect(0.03 * w, 0.2 * h, 0.06 * w, 0.6 * h, '#cfe0ff'), T('IBK 기엄은행', 0.11 * w, 0.12 * h, 0.5 * w, 0.76 * h, '#ffffff', 800)]
    + ([T('Industrious Bank of Korea', 0.66 * w, 0.12 * h, 0.32 * w, 0.36 * h, '#ffffff', 500), T('양재역', 0.86 * w, 0.55 * h, 0.12 * w, 0.32 * h, '#ffffff', 600)] if sub else [T('양재역', 0.82 * w, 0.5 * h, 0.14 * w, 0.3 * h, '#ffffff', 600)])}
kw = lambda w, h: {'bg': '#e8ecf4', 'items': [T('Kwithus', 0.02 * w, 0.25 * h, 0.12 * w, 0.5 * h, '#9aa0b8', 500, font='serif'), T('케이위더즈(주)', 0.16 * w, 0.1 * h, 0.44 * w, 0.6 * h, '#4a5070', 800),
    T('평생교육원', 0.62 * w, 0.1 * h, 0.3 * w, 0.3 * h, '#4a5070', 700)] + lines(0.62 * w, 0.45 * h, 0.36 * w, 0.45 * h, 2, '#6a7090')}
dh = lambda w, h: {'bg': '#e8ecf4', 'items': [Circ(0.1 * w, 0.5 * h, 0.36 * h, '#2a6ab8')] + Petals(0.1 * w, 0.5 * h, 0.28 * h, 4, '#e8f0fa', rot=45, width=0.5) + [Rect(0, 0, 0, 0, '#00000000'), T('사단법인', 0.25 * w, 0.06 * h, 0.3 * w, 0.22 * h, '#2a4a8a', 600), T('대한생활체육진흥원', 0.22 * w, 0.32 * h, 0.76 * w, 0.4 * h, '#2a4a8a', 800),
    T('Korea Sports for All Assoc.', 0.25 * w, 0.76 * h, 0.7 * w, 0.18 * h, '#4a6aa8', 500)]}
S = []
S.append(sign('B24-01', F + '482,330,1340,435', 'box', 'IBK기업은행 / Industrial Bank of Korea 양재역 (navy blue light box, white letters, light-blue card logo)', 'IBK 기엄은행 Industrious Bank of Korea',
    ibk, lit='internal', conf='high', fix=FG(10.03), note='bank brand altered; front ground re-referenced (+6.6 m)'))
S.append(sign('B24-02', F + '450,435,1270,720', 'window', 'branch window graphics: light-blue / navy / white panels, red-blue "B" emblem, IBK chevron, Industrial Bank of Korea', 'IBK window graphics',
    lambda w, h: {'bg': '#f4f6f8', 'items': [Rect(0.0, 0.0, 0.17 * w, h, '#8ad0ee'), Rect(0.17 * w, 0.0, 0.07 * w, h, '#1e3a8a'), Rect(0.29 * w, 0.0, 0.18 * w, h, '#4ab0e8'), Circ(0.38 * w, 0.62 * h, 0.22 * h, '#f4f6f8'),
        Rect(0.29 * w, 0.0, 0.06 * w, 0.3 * h, '#e85a3a'), Poly([(0.6 * w, 0.0), (0.7 * w, 0.0), (0.62 * w, 0.5 * h), (0.7 * w, h), (0.6 * w, h), (0.52 * w, 0.5 * h)], '#2a5ad0'), Rect(0.7 * w, 0.0, 0.3 * w, h, '#2a4a9a'),
        T('Industrious Bank of Korea', 0.31 * w, 0.66 * h, 0.14 * w, 0.2 * h, '#3a3a5a', 500)]}, conf='med', fix=FG(7.23), note='film on the ground-floor glazing'))
S.append(sign('B24-03', F2 + '160,290,665,380', 'channel', 'Kwithus butterfly logo + 케이위더스 평생교육원 (white/silver letters on the beige fascia)', '케이위더즈 평생교육원',
    lambda w, h: {'bg': None, 'items': [T('Kwithus', 0.0, 0.1 * h, 0.2 * w, 0.6 * h, '#e8e8f0', 500, font='serif'), T('케이위더즈 평생교육원', 0.22 * w, 0.15 * h, 0.78 * w, 0.75 * h, '#e8e8f0', 800)]}, conf='med', fix=FG(10.48), occl='middle behind a tree'))
S.append(sign('B24-04', F2 + '720,310,1000,400', 'channel', '사단법인 대한생활체육진흥회 (blue emblem + silver-blue letters)', '대한생활체육진흥원',
    lambda w, h: {'bg': None, 'items': [Circ(max(0.08 * w, 0.42 * h), 0.55 * h, 0.4 * h, '#3a7ac8')] + Petals(max(0.08 * w, 0.42 * h), 0.55 * h, 0.3 * h, 4, '#e8f0fa', rot=45, width=0.5) + [Rect(0, 0, 0, 0, '#00000000'), T('사단법인', 0.25 * w, 0.0, 0.25 * w, 0.3 * h, '#c8d8f0', 600), T('대한생활체육진흥원', 0.18 * w, 0.35 * h, 0.82 * w, 0.6 * h, '#c8d8f0', 800)]}, conf='med', fix=FG(10.46)))
S.append(sign('B24-05', R + '458,150,640,205', 'channel', 'Hi-MO (blue italic letters on a silver rail, rear face)', 'Hy-MO', lambda w, h: {'bg': None, 'items': [T('Hy-MO', 0, 0.05 * h, w, 0.9 * h, '#3a6ac8', 900, italic=0.15)]}, conf='med'))
S.append(sign('B24-06', R + '705,185,935,245', 'channel', 'Hi-MO Lady (purple letters on the silver rail)', 'Hy-MO Lady', lambda w, h: {'bg': None, 'items': [T('Hy-MO Lady', 0, 0.05 * h, w, 0.9 * h, '#7a5aa8', 800, italic=0.1)]}, conf='med'))
S.append(sign('B24-07', R + '447,352,767,465', 'box', 'IBK기업은행 양재역 (blue box on the rear face)', 'IBK 기엄은행 양재역', lambda w, h: ibk(w, h, False), lit='internal', conf='high'))
S.append(sign('B24-08', R + '400,515,1090,535', 'window', 'IBK strip film along the 2F window sills (navy band, small white logos repeating)', 'IBK strip',
    lambda w, h: {'bg': '#1e3a9a', 'items': [T('IBK 기엄은행', i * w / 8 + 0.02 * w, 0.15 * h, 0.09 * w, 0.7 * h, '#ffffff', 600) for i in range(8)]}, conf='med'))
S.append(sign('B24-09', R2 + '452,202,838,268', 'panel', '케이위더스(주) 평생교육원 white panel (purple-grey letters, butterfly logo)', '케이위더즈(주) 평생교육원', kw, conf='high', views=[{'src': 'two views agree', 'panos': ['osid6ACP', 'lltaU8zD']}]))
S.append(sign('B24-10', R2 + '858,195,1078,258', 'panel', '사단법인 대한생활체육진흥회 white panel (blue emblem + letters)', '대한생활체육진흥원', dh, conf='high', views=[{'src': 'two views agree', 'panos': ['osid6ACP', 'lltaU8zD']}]))
write('B24', S)
