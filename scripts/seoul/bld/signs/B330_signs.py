"""B330 갈비세상 (2F hanok-style restaurant, 강남대로/남부순환로350길 corner, face 230°). Main sign = the long white
board across the top of the facade (bottom 6.3 m above the entrance-side ground, measured from ayZYy7bN at 7.6 m;
width from the 36 m frontal view 8Bw44f7b). Not recorded: menu-photo banners on the shed, standing posters/pylons
(노래방, 왕대창 — street objects of the neighbours), the 석암生 소금구이 board (B339)."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
A = 'F11-ground-0-8Bw44f7b.jpg@'
B = 'F11-ground-1-ayZYy7bN.jpg@'
GB = lambda y, **k: dict({'y': y, 'ground': 51.94}, **k)
S = []
S.append(sign('B330-01', [A + '130,255,735,355', 'F11-upper-0-ayZYy7bN.jpg@690,400,1110,760'], 'panel', '참숯불구이 갈비세상 / 장어랑 고기랑 long white board (black + red brush letters, roof-line drawing) + 풍천장어·생등심·소돼지갈비·영양돌솥밥 + TEL.02)571-3690', '참숯불구이 갈비천하',
    lambda w, h: {'bg': '#eeeef2', 'items': [Poly([(0.06 * w, 0.32 * h), (0.11 * w, 0.18 * h), (0.16 * w, 0.32 * h)], '#3a3a3a'), T('참숯불구이', 0.04 * w, 0.42 * h, 0.2 * w, 0.3 * h, '#2a2a2a', 700, font='serif'),
        T('갈비', 0.3 * w, 0.04 * h, 0.22 * w, 0.7 * h, '#d02a3a', 400, font='brush', stroke={'w': 0.02 * h, 'c': '#d02a3a'}), T('천하', 0.52 * w, 0.04 * h, 0.22 * w, 0.7 * h, '#1a1a1a', 400, font='brush', stroke={'w': 0.02 * h, 'c': '#1a1a1a'}), T('장어랑 한우랑', 0.58 * w, 0.72 * h, 0.2 * w, 0.22 * h, '#2a2a2a', 600, font='serif'),
        T('풍천장어 | 소·돼지갈비', 0.8 * w, 0.12 * h, 0.18 * w, 0.16 * h, '#3a3a3a', 500), T('생 등 심 | 영양돌솥밥', 0.8 * w, 0.34 * h, 0.18 * w, 0.16 * h, '#3a3a3a', 500), T('TEL.02) 571-36OO', 0.8 * w, 0.62 * h, 0.18 * w, 0.2 * h, '#3a3a3a', 600)]},
    lit='external', conf='med', fix=GB(6.26, s=0.5, w=11.8, h=2.0, faceI=12, face=230), note='board top stands ~0.3 m above the eaves; width from the far frontal view (±0.6 m)'))
S.append(sign('B330-02', B + '1135,485,1235,535', 'panel', '갈비세상 carved wooden plaque under the tiled entrance roof (irregular cut board, dark brush letters carved into brown wood)', '갈비천하',
    lambda w, h: {'bg': None, 'items': [Poly([(0.02 * w, 0.42 * h), (0.08 * w, 0.2 * h), (0.3 * w, 0.14 * h), (0.36 * w, 0.0), (0.44 * w, 0.12 * h), (0.78 * w, 0.1 * h), (0.86 * w, 0.0), (0.98 * w, 0.14 * h),
        (0.94 * w, 0.5 * h), (1.0 * w, 0.72 * h), (0.9 * w, 0.92 * h), (0.6 * w, 0.88 * h), (0.5 * w, 1.0 * h), (0.36 * w, 0.9 * h), (0.1 * w, 0.94 * h), (0.0, 0.72 * h)], '#b07a46'),
        {'t': 'line', 'pts': [[0.1 * w, 0.3 * h], [0.5 * w, 0.26 * h], [0.9 * w, 0.3 * h]], 'w': 0.02 * h, 'c': '#9a6a3a'}, {'t': 'line', 'pts': [[0.08 * w, 0.8 * h], [0.5 * w, 0.76 * h], [0.92 * w, 0.82 * h]], 'w': 0.02 * h, 'c': '#9a6a3a'},
        T('갈비천하', 0.1 * w, 0.2 * h, 0.8 * w, 0.62 * h, '#3a2412', 400, font='brush', stroke={'w': 0.015 * h, 'c': '#3a2412'})]}, conf='high', fix=GB(2.62),
    form={'shape': 'wood-plaque', 'outline': 'art alpha (irregular cut board, wavy edges)', 'material': 'oiled wood, warm mid-brown, visible grain', 'letters': 'carved ~5 mm into the board, dark brown brush lettering'}))
S.append(sign('B330-03', B + '485,395,660,475', 'panel', 'menu plates on the white wall: red 풍천장어 header + black vertical 소금구이 / 양념구이 / 포장판매 plates', '풍천장어 menu plates',
    lambda w, h: {'bg': None, 'items': [Rect(0.08 * w, 0.0, 0.42 * w, 0.2 * h, '#c82a2a'), T('풍천장어', 0.1 * w, 0.02 * h, 0.38 * w, 0.16 * h, '#ffffff', 700)] +
        sum([[Rect(0.05 * w + i * 0.32 * w, 0.28 * h, 0.22 * w, 0.72 * h, '#1a1a1a')] + [T(c, 0.08 * w + i * 0.32 * w, 0.32 * h + j * 0.16 * h, 0.16 * w, 0.14 * h, '#f2f2f2', 700) for j, c in enumerate(t)] for i, t in enumerate(['소금구이', '양념구이', '포장판매'])], [])},
    conf='high', fix=GB(3.08), note='generic menu words'))
S.append(sign('B330-04', B + '775,395,860,475', 'panel', 'menu plates: red 고기류 header + black vertical 돼지갈비 / 생등심 / 소갈비 plates', '고기류 menu plates',
    lambda w, h: {'bg': None, 'items': [Rect(0.15 * w, 0.0, 0.7 * w, 0.2 * h, '#1a1a1a'), T('고기류', 0.2 * w, 0.02 * h, 0.6 * w, 0.16 * h, '#e04040', 700)] +
        sum([[Rect(0.02 * w + i * 0.34 * w, 0.28 * h, 0.28 * w, 0.72 * h, '#1a1a1a')] + [T(c, 0.05 * w + i * 0.34 * w, 0.32 * h + j * 0.17 * h, 0.22 * w, 0.15 * h, '#f2f2f2', 700) for j, c in enumerate(t)] for i, t in enumerate(['돼지갈비', '생등심', '소갈비'])], [])},
    conf='high', fix=GB(3.12), note='generic menu words'))
S.append(sign('B330-05', B + '405,0,440,550', 'blade', 'tall red vertical blade on the left corner (white letters: 장어랑 고기랑 / phone)', '장어랑 한우랑',
    lambda w, h: {'bg': '#c82a2a', 'items': [T(c, 0.15 * w, 0.04 * h + i * 0.13 * h, 0.7 * w, 0.11 * h, '#ffffff', 800) for i, c in enumerate('장어랑한우랑')] + [T('571-36OO', 0.1 * w, 0.84 * h, 0.8 * w, 0.1 * h, '#ffffff', 600)]},
    lit='internal', conf='med', fix=GB(2.52, out=0.3), occl='top cut by the frame; text read from the far views'))
write('B330', S)
