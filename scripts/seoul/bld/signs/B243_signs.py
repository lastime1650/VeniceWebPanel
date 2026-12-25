"""B243 석암生소금구이 / 世光 양대창 (corner restaurant building, 남부순환로350길) — parody signs. base = street at the corner (capture
pano 3ZZX0Aqo ground 52.8; footprint pool 50.14 is lower down the lane). Face 323° (terrace front) measured at 20–29°; face 49° only
seen at 74° → its blades and the vinyl fascia band are HELD for a frontal view."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
A = 'F2-ground-1-3ZZX0Aqo.jpg@'
OBL = 'HELD: on face 49° seen at 74° only — needs a frontal view'
S = []
S.append(sign('B243-01', A + '1045,305,1260,350', 'channel', '世光 양대창 (dark grey letters on the green-gold terrace canopy fascia)', '世明 앙대창',
    lambda w, h: {'bg': None, 'items': [T('世明', 0.0, 0.05 * h, 0.25 * w, 0.9 * h, '#3a3c40', 800, font='serif'), T('앙대창', 0.3 * w, 0.05 * h, 0.7 * w, 0.9 * h, '#3a3c40', 800)]},
    conf='med', note='on the canopy fascia (canopy ~1.5 m deep over the raised terrace)'))
S.append(sign('B243-02', A + '1178,373,1268,415', 'panel', '世光 소갈비 small white plate (red letters) under the canopy', '世明 소갈비',
    lambda w, h: {'bg': '#f2f0ec', 'items': [T('世明', 0.05 * w, 0.2 * h, 0.25 * w, 0.6 * h, '#c8202a', 700, font='serif'), T('소갈비', 0.33 * w, 0.12 * h, 0.62 * w, 0.76 * h, '#c8202a', 800)]}, conf='med'))
S.append(sign('B243-03', A + '765,100,890,245', 'panel', '石岩 석암 grey wall panel (big black calligraphy + small vertical text)', '石岩 석안',
    lambda w, h: {'bg': '#b8b8b4', 'items': [T('石', 0.05 * w, 0.02 * h, 0.55 * w, 0.46 * h, '#1a1a1a', 900, font='serif'), T('岩', 0.05 * w, 0.5 * h, 0.55 * w, 0.46 * h, '#1a1a1a', 900, font='serif'),
        T('석', 0.66 * w, 0.1 * h, 0.14 * w, 0.14 * h, '#1a1a1a', 600), T('안', 0.66 * w, 0.8 * h, 0.14 * w, 0.14 * h, '#1a1a1a', 600)] + lines(0.84 * w, 0.1 * h, 0.12 * w, 0.8 * h, 1, '#3a3a3a')}, conf='med', note='at the face corner (s ≈ 0)'))
S.append(sign('B243-04', A + '1105,140,1143,245', 'panel', '별관 소금구이 vertical wood plate (dark letters)', '별관 소금구이',
    lambda w, h: {'bg': '#8a5a3a', 'items': [T(c, 0.15 * w, i * h / 6 + 0.02 * h, 0.7 * w, h / 6 - 0.03 * h, '#2a1a10', 800) for i, c in enumerate('별관소금구이')]}, conf='med'))
S.append(sign('B243-05', A + '578,185,665,510', 'blade', '世光 양대창 곱창전골 / 世光 소갈비 입구→ (white vertical light box, red letters, blue 곱창전골 strip)', '世明 앙대창 / 소갈비',
    lambda w, h: {'bg': '#f4f2ee', 'border': {'w': 0.04, 'c': '#c8202a'}, 'items': [T('世明', 0.2 * w, 0.02 * h, 0.6 * w, 0.06 * h, '#c8202a', 700), T('앙', 0.15 * w, 0.09 * h, 0.7 * w, 0.1 * h, '#c8202a', 900), T('대', 0.15 * w, 0.2 * h, 0.7 * w, 0.1 * h, '#c8202a', 900),
        T('창', 0.15 * w, 0.31 * h, 0.7 * w, 0.1 * h, '#c8202a', 900), Rect(0.08 * w, 0.43 * h, 0.84 * w, 0.06 * h, '#2a4ab0'), T('곱창전골', 0.12 * w, 0.435 * h, 0.76 * w, 0.05 * h, '#ffffff', 700),
        T('소', 0.15 * w, 0.55 * h, 0.7 * w, 0.1 * h, '#c8202a', 900), T('갈', 0.15 * w, 0.66 * h, 0.7 * w, 0.1 * h, '#c8202a', 900), T('비', 0.15 * w, 0.77 * h, 0.7 * w, 0.1 * h, '#c8202a', 900), T('입구→', 0.15 * w, 0.9 * h, 0.7 * w, 0.07 * h, '#c8202a', 700)]},
    lit='internal', conf='med', fix={'skip': True}, note=OBL + '; projecting, double-sided'))
S.append(sign('B243-06', A + '568,530,657,685', 'blade', '싱싱 노래방 (red vertical light box, yellow 싱싱 + white 노래방)', '씽씽 노래방',
    lambda w, h: {'bg': '#c8202a', 'items': [T('씽씽', 0.1 * w, 0.03 * h, 0.8 * w, 0.18 * h, '#f0d020', 800), T('노', 0.15 * w, 0.25 * h, 0.7 * w, 0.22 * h, '#ffffff', 900), T('래', 0.15 * w, 0.5 * h, 0.7 * w, 0.22 * h, '#ffffff', 900), T('방', 0.15 * w, 0.75 * h, 0.7 * w, 0.22 * h, '#ffffff', 900)]},
    lit='internal', conf='med', fix={'skip': True}, note=OBL + '; projecting, double-sided (same 싱싱노래방 seen from B08 shots)'))
S.append(sign('B243-07', A + '450,0,730,270', 'banner', '석암生소금구이 printed vinyl fascia band (white, ink-brush black letters, red 生) wrapping both upper faces', '석안生소금구이',
    lambda w, h: {'bg': '#eceef2', 'items': [T('석안', 0.05 * w, 0.15 * h, 0.35 * w, 0.7 * h, '#1a1a1a', 900, font='serif'), T('生', 0.42 * w, 0.1 * h, 0.15 * w, 0.8 * h, '#c8202a', 900, font='serif'), T('소금구이', 0.6 * w, 0.2 * h, 0.38 * w, 0.6 * h, '#1a1a1a', 900, font='serif')]},
    conf='low', fix={'skip': True}, note=OBL + '; large vinyl band, front part on face 323 cut by the frame'))
write('B243', S)
