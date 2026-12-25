"""B08 (grey-brick building, 남부순환로351길 corner, face 50°) — parody signs: cafe KONA band and window logo, and the 뮌헨호프
box shopfront (a dark timber box built out in front of the ground floor: its signs are measured on the facade plane, so sizes are
~10 % large and they sit on the box front, not the wall). HOWSOL / BEER FACTORY in shots F3/F5 belong to B05 (recorded there);
the 싱싱 노래방 blade belongs to the red-brick neighbour."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
A = 'F2-ground-0-3ZZX0Aqo.jpg@'
BOX = 'on the front of the 뮌헨호프 timber box (box is a building element, ~0.9 m out from the wall) — measured on the wall plane'
S = []
S.append(sign('B08-01', A + '290,288,534,343', 'channel', 'cafe KONA (orange letters on the dark fascia)', 'cafe KOMA',
    lambda w, h: {'bg': None, 'items': [T('cafe', 0, 0.3 * h, 0.3 * w, 0.65 * h, '#e8683a', 800), T('KOMA', 0.33 * w, 0.0, 0.67 * w, h, '#e8683a', 800)]}, lit='internal', conf='high'))
S.append(sign('B08-02', A + '561,271,695,338', 'box', 'Coffee oval (beige oval, brown script)', 'Coffee',
    lambda w, h: {'bg': None, 'items': [Circ(0.5 * w, 0.5 * h, 0.5 * h, '#e8dcc8'), Rect(0.25 * w, 0.0, 0.5 * w, h, '#e8dcc8'), Circ(0.25 * w, 0.5 * h, 0.5 * h, '#e8dcc8'), Circ(0.75 * w, 0.5 * h, 0.5 * h, '#e8dcc8'),
        T('Coffee', 0.1 * w, 0.15 * h, 0.8 * w, 0.7 * h, '#6a4a3a', 700, font='serif', italic=0.15)]}, lit='internal', conf='high', note='oval light box (ellipse shape: art alpha)'))
S.append(sign('B08-03', A + '833,326,954,341', 'channel', '카페 코나 양재점 (small white letters on the fascia edge)', '카페 코마 양재점',
    lambda w, h: {'bg': None, 'items': [T('카페 코마  양재점', 0, 0.05 * h, w, 0.9 * h, '#e8e8e8', 600)]}, conf='med'))
S.append(sign('B08-04', A + '1025,487,1162,565', 'window', 'window graphic: white coffee-bean heart + cafe KONA Coffee', 'cafe KOMA Coffee',
    lambda w, h: {'bg': None, 'items': [Circ(0.5 * w, 0.14 * h, 0.13 * h, '#f2f2f2'), T('cafe', 0.35 * w, 0.3 * h, 0.3 * w, 0.22 * h, '#f2f2f2', 700), T('KOMA', 0.0, 0.55 * h, 0.5 * w, 0.4 * h, '#f2f2f2', 800),
        Rect(0.52 * w, 0.55 * h, 0.48 * w, 0.4 * h, '#f2f2f2'), T('Coffee', 0.55 * w, 0.58 * h, 0.42 * w, 0.34 * h, '#3a3a3a', 700, font='serif')]}, conf='high'))
S.append(sign('B08-05', A + '648,510,715,538', 'panel', 'cafe KONA QUEENS small navy plate on the pier', 'cafe KOMA QUEENS',
    lambda w, h: {'bg': '#1e2a4e', 'items': [T('cafe', 0.35 * w, 0.05 * h, 0.3 * w, 0.3 * h, '#f2f2f2', 600), T('KOMA QUEENS', 0.05 * w, 0.4 * h, 0.9 * w, 0.4 * h, '#f2f2f2', 800)]}, conf='med'))
S.append(sign('B08-06', A + '373,408,589,467', 'channel', '뮌헨호프 (red 뮌헨 + yellow 호프 letters on the dark box front)', '뮌핸호프',
    lambda w, h: {'bg': None, 'items': [T('뮌핸', 0, 0.05 * h, 0.48 * w, 0.9 * h, '#e03a4a', 800), T('호프', 0.52 * w, 0.05 * h, 0.48 * w, 0.9 * h, '#f0c020', 800)]}, lit='internal', conf='med', note=BOX))
S.append(sign('B08-07', A + '463,487,585,514', 'channel', '3463_0606 (white digits on the box front)', '3463-06OO',
    lambda w, h: {'bg': None, 'items': [T('3463-06OO', 0, 0.05 * h, w, 0.9 * h, '#f2f2f2', 800)]}, conf='med', note=BOX))
S.append(sign('B08-08', A + '440,518,518,597', 'panel', 'round MÜNCHEN HOF·SOJU emblem (blue ring, red shield, gold lion)', 'MÜNHEN emblem',
    lambda w, h: {'bg': None, 'items': [Circ(0.5 * w, 0.5 * h, 0.5 * min(w, h), '#2a4ab0'), Circ(0.5 * w, 0.5 * h, 0.36 * min(w, h), '#d8303a'), T('MÜNHEN', 0.2 * w, 0.04 * h, 0.6 * w, 0.12 * h, '#ffffff', 700),
        Shield(0.33 * w, 0.27 * h, 0.34 * w, 0.46 * h, '#e8e0c8'), Poly([(0.4 * w, 0.62 * h), (0.42 * w, 0.4 * h), (0.5 * w, 0.33 * h), (0.58 * w, 0.38 * h), (0.55 * w, 0.48 * h), (0.6 * w, 0.62 * h)], '#d8a020')]}, conf='med', note=BOX))
S.append(sign('B08-09', A + '616,377,654,495', 'blade', '뮌헨호프 vertical (red 뮌헨 / yellow 호프) on the side face of the box', '뮌핸호프',
    lambda w, h: {'bg': '#1e1e20', 'items': [T('뮌', 0.1 * w, 0.02 * h, 0.8 * w, 0.22 * h, '#e03a4a', 800), T('핸', 0.1 * w, 0.26 * h, 0.8 * w, 0.22 * h, '#e03a4a', 800),
        T('호', 0.1 * w, 0.52 * h, 0.8 * w, 0.22 * h, '#f0c020', 800), T('프', 0.1 * w, 0.76 * h, 0.8 * w, 0.22 * h, '#f0c020', 800)]}, conf='med', fix={'skip': True},
    note='HELD: painted on the box side face (perpendicular to the wall) — place with the box model'))
write('B08', S)
