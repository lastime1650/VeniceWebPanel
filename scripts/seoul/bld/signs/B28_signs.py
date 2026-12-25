"""B28 (하늘빌딩 앞 상가, 강남대로42길 side) — parody signs, face 350° from -fk9bmaR."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
F = 'F3-ground-0--fk9bmaR.jpg@'
S = []
S.append(sign('B28-01', F + '848,166,1272,295', 'channel', '다이쇼 B1↘ (raised gold brush letters on a corrugated metal fascia, red B1 + arrow)', '다이소오 B1',
    lambda w, h: {'bg': None, 'items': [T('다이소오', 0.0, 0.1 * h, 0.66 * w, 0.85 * h, '#c9a24a', 800, font='serif', stroke={'w': 0.012, 'c': '#6a5020'}), T('B1', 0.72 * w, 0.15 * h, 0.16 * w, 0.5 * h, '#d8202a', 900),
                                        Poly([[0.89 * w, 0.2 * h], [0.98 * w, 0.2 * h], [0.98 * w, 0.62 * h], [0.95 * w, 0.62 * h], [0.95 * w, 0.32 * h], [0.89 * w, 0.32 * h]], '#d8202a')]}, conf='med',
    model3d=True, note='letters stand ~5 cm off the fascia → Blender 3D candidate; a corner of STAY77 grazes the ray (ambiguous building, height fits B28)'))
S.append(sign('B28-02', F + '725,203,848,273', 'panel', 'small white plate: 야키토리 brush text + red 大 square', '야키도리 大',
    lambda w, h: {'bg': '#f4f2ee', 'items': [T('야키도리', 0.06 * w, 0.2 * h, 0.66 * w, 0.6 * h, '#2a2a2a', 600, font='serif'), Rect(0.78 * w, 0.18 * h, 0.16 * w, 0.5 * h, '#d8202a'), T('大', 0.79 * w, 0.2 * h, 0.14 * w, 0.46 * h, '#ffffff', 800)]}, conf='med'))
S.append(sign('B28-03', F + '713,0,946,104', 'window', '2인실 (blue film letters on the 2F glass, top cut)', '2인실', lambda w, h: {'bg': None, 'items': [T('2인실', 0.05 * w, 0.2 * h, 0.9 * w, 0.7 * h, '#2a5ad0', 800)]}, conf='med', occl='top cut'))
S.append(sign('B28-04', F + '344,98,621,270', 'window', '신축원룸텔 451-4421 (blue film letters, 2F)', '신축원룸텔 451-44OO',
    lambda w, h: {'bg': None, 'items': [T('신축원룸텔', 0.0, 0.45 * h, 0.55 * w, 0.4 * h, '#2a5ad0', 800), T('451-44OO', 0.58 * w, 0.1 * h, 0.42 * w, 0.4 * h, '#2a5ad0', 800)]}, conf='med', note='oblique (inc 58°)'))
S.append(sign('B28-05', F + '332,369,486,406', 'channel', 'NANJIDANG (dark letters on the wooden slat front)', 'NANJIDAM', lambda w, h: {'bg': None, 'items': [T('NANJIDAM', 0, 0.15 * h, w, 0.7 * h, '#3a3530', 500, track=0.1)]}, conf='med', note='oblique'))
S.append(sign('B28-06', F + '424,492,516,535', 'panel', 'NANJIDANG 난지당 (small dark fascia over the door, white letters)', '난지담',
    lambda w, h: {'bg': '#2a2826', 'items': [T('NANJIDAM', 0.1 * w, 0.08 * h, 0.8 * w, 0.4 * h, '#e8e8e8', 500), T('난지담', 0.3 * w, 0.55 * h, 0.4 * w, 0.38 * h, '#e8e8e8', 600)]}, conf='med'))
write('B28', S)
