"""B114 CONEST (tall residential tower, podium on 강남대로37길 face 350° and 남부순환로 face 170°) — parody signs.
Temporary items (sale/lunch banners, SEASON OFF film, A-boards) not recorded."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
A = 'F0-ground-1-yXW7rkBi.jpg@'
B = 'F0-ground-2-3q6D-fdo.jpg@'
C = 'F4-ground-1-vC00bemt.jpg@'
D = 'F4-ground-2-vC00bemt.jpg@'
S = []
S.append(sign('B114-01', A + '500,290,940,360', 'channel', 'Poke all day (white letters + green bowl / orange dot logo) on a black band', 'Poké every day',
    lambda w, h: {'bg': None, 'items': [Ell(0.06 * w, 0.45 * h, 0.05 * w, 0.42 * h, '#3ab050', a0=0, a1=180), Ell(0.07 * w, 0.28 * h, 0.022 * w, 0.17 * h, '#f0a020'), T('Poké every day', 0.13 * w, 0.08 * h, 0.87 * w, 0.84 * h, '#f4f4f4', 800)]}, lit='internal', conf='high'))
S.append(sign('B114-02', A + '988,368,1112,393', 'panel', 'Poke&Salad green plate', 'Poké&Salad', lambda w, h: {'bg': '#3ab050', 'items': [T('Poké&Salad', 0.06 * w, 0.12 * h, 0.88 * w, 0.76 * h, '#ffffff', 800)]}, conf='high'))
S.append(sign('B114-03', A + '950,30,1400,300', 'window', '2F fitness glass graphic: white outline OPEN + red brush "24 Hours" (with 휘트니스 양재호점 line above)', '24 Hours OPEN',
    lambda w, h: {'bg': None, 'items': [T('OPEN', 0.1 * w, 0.12 * h, 0.8 * w, 0.4 * h, '#e8e8e8', 900), T('24 Hours', 0.0, 0.42 * h, w, 0.55 * h, '#d8202a', 900, font='serif', italic=0.2), T('휘트니스 양재점', 0.15 * w, 0.0, 0.7 * w, 0.1 * h, '#d8d8d8', 600)]},
    conf='med', occl='right end out of frame'))
S.append(sign('B114-04', A + '230,0,680,50', 'window', 'DESIGN YOUR LIFE FITNESS (white caps along the top of the 2F glass)', 'DESIGN YOUR LIFE FITNESS',
    lambda w, h: {'bg': None, 'items': [T('DESIGN YOUR LIFE FITNESS', 0, 0.05 * h, w, 0.9 * h, '#f0f0f0', 700)]}, conf='med', occl='top cut by the frame', note='generic slogan kept'))
S.append(sign('B114-05', B + '305,270,685,355', 'channel', '우원돈까스 (white letters with dark outline + chef mascot) on the green-wall fascia', '우왕돈까스',
    lambda w, h: {'bg': None, 'items': [Rect(0.12 * w - 0.22 * h, 0.06 * h, 0.44 * h, 0.22 * h, '#f4f4f4', 0.1 * h), Circ(0.12 * w - 0.14 * h, 0.11 * h, 0.1 * h, '#f4f4f4'), Circ(0.12 * w + 0.14 * h, 0.11 * h, 0.1 * h, '#f4f4f4')] + Face(0.12 * w, 0.48 * h, 0.2 * h, '#f4e0c8', '#f4f4f4') + [Ell(0.12 * w, 0.86 * h, 0.32 * h, 0.14 * h, '#f4f4f4'), T('우왕돈까스', 0.27 * w, 0.1 * h, 0.73 * w, 0.8 * h, '#f4f4f4', 900)]}, lit='internal', conf='high'))
S.append(sign('B114-06', B + '710,325,835,340', 'channel', '양재역점 02)532-2350 (small white letters)', '양재역점 02)532-23OO', lambda w, h: {'bg': None, 'items': [T('양재역점 02)532-23OO', 0, 0.05 * h, w, 0.9 * h, '#e8e8e8', 600)]}, conf='med'))
S.append(sign('B114-07', B + '100,270,290,335', 'panel', '바삭하고 담백한 / 우리가 원하던 바로 그 맛 (white light panel, blue handwriting)', '바삭하고 담백한',
    lambda w, h: {'bg': '#f4f6fa', 'items': [T('바삭하고 담백한', 0.05 * w, 0.1 * h, 0.6 * w, 0.36 * h, '#2a3a6a', 600), T('우리가 찾던 바로 그 맛', 0.15 * w, 0.55 * h, 0.8 * w, 0.36 * h, '#2a3a6a', 600)]}, lit='internal', conf='high'))
S.append(sign('B114-08', B + '912,25,945,220', 'channel', 'GOLF | HEALTH | PT (vertical white letters on the black pier)', 'GOLF | HEALTH | PT',
    lambda w, h: {'bg': None, 'items': [T(c, 0.1 * w, i * h / 15, 0.8 * w, h / 15 - 0.005 * h, '#f0f0f0', 700) for i, c in enumerate('GOLF|HEALTH|PT')]}, conf='med', note='generic words'))
S.append(sign('B114-09', 'F1-ground-0--1HaUh90.jpg@295,330,670,400', 'channel', 'CONEST (P) IN (▽) parking entrance letters (white caps, red ring P and arrow)', 'CONNEST P IN',
    lambda w, h: {'bg': None, 'items': [T('CONNEST', 0.0, 0.1 * h, 0.48 * w, 0.8 * h, '#f2f2f2', 800), Circ(0.58 * w, 0.5 * h, 0.42 * h, '#d8202a'), T('P', 0.55 * w, 0.15 * h, 0.07 * w, 0.7 * h, '#f2f2f2', 900),
        T('IN', 0.68 * w, 0.1 * h, 0.14 * w, 0.8 * h, '#f2f2f2', 800), Circ(0.94 * w, 0.5 * h, 0.42 * h, '#d8202a', ring=0.07 * h), Poly([(0.94 * w - 0.2 * h, 0.36 * h), (0.94 * w + 0.2 * h, 0.36 * h), (0.94 * w, 0.68 * h)], '#d8202a')]}, conf='med', note='45° view'))
S.append(sign('B114-10', C + '485,345,560,425', 'channel', 'black brush-stroke circle logo on the white wall (eel restaurant)', 'brush circle logo',
    lambda w, h: {'bg': None, 'items': [Arc(0.5 * w, 0.5 * h, 0.46 * min(w, h), 0.12 * min(w, h), 200, 500, '#1a1a1a'), Arc(0.5 * w, 0.5 * h, 0.46 * min(w, h), 0.05 * min(w, h), 150, 200, '#1a1a1a')]}, conf='high', note='ring: Blender should cut the inner disc (art alpha)'))
S.append(sign('B114-11', C + '625,515,665,595', 'channel', '양산도 / 민물장어덮밥 (small vertical black letters)', '양산당 민물장어덮밥',
    lambda w, h: {'bg': None, 'items': [T(c, 0.55 * w, i * h / 4, 0.4 * w, h / 4 - 0.02 * h, '#1a1a1a', 700) for i, c in enumerate('양산당')] + [T(c, 0.0, i * h / 7, 0.35 * w, h / 7 - 0.01 * h, '#3a3a3a', 500) for i, c in enumerate('민물장어덮밥')]}, conf='med'))
S.append(sign('B114-12', C + '720,463,935,615', 'panel', 'framed food photo panel (black frame, eel rice bowls on a tray)', 'food photo panel',
    lambda w, h: {'bg': '#1a1a1a', 'items': [Rect(0.04 * w, 0.05 * h, 0.92 * w, 0.9 * h, '#c8703a'), Circ(0.35 * w, 0.55 * h, 0.16 * h, '#3a2a1a'), Circ(0.55 * w, 0.6 * h, 0.18 * h, '#6a4a2a'), Circ(0.75 * w, 0.5 * h, 0.14 * h, '#d8b080')]},
    conf='med', note='photo replaced by a simple drawn tray (no photo pixels)'))
S.append(sign('B114-13', D + '415,243,664,322', 'channel', 'SISTINA (white serif caps on the dark grey band)', 'SISTEENA',
    lambda w, h: {'bg': None, 'items': [T('SISTEENA', 0, 0.05 * h, w, 0.9 * h, '#f4f4f4', 500, font='serif', track=0.15)]}, lit='internal', conf='high'))
S.append(sign('B114-14', D + '461,322,621,348', 'channel', 'CHIC & AFFORDABLE (small white caps)', 'CHIC & AFFORDABLE', lambda w, h: {'bg': None, 'items': [T('CHIC & AFFORDABLE', 0, 0.05 * h, w, 0.9 * h, '#e8e8e8', 600)]}, conf='high', note='generic words'))
S.append(sign('B114-15', C + '1035,362,1135,377', 'channel', '시스티나 양재직영점 (small white letters on the dark wall)', '시스티나 양재직영점'.replace('티','테'), lambda w, h: {'bg': None, 'items': [T('시스테나 양재직영점', 0, 0.05 * h, w, 0.9 * h, '#e8e8e8', 600)]}, conf='med'))
write('B114', S)
