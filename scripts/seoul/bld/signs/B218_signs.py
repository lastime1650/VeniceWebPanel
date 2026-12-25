"""B218 (tall mixed-use tower, retail podium on 강남대로42길 face 350°, 남부순환로 faces 170°/172°, 355길 face 80°) — parody signs
for the podium shops. GRxY6fVJ shots: pano 2.1 m above the footprint pool → those signs carry their own ground 52.05.
Temporary items (sale banners, 주년행사 vinyls, poster ads in windows, inflatable tubes) are not recorded."""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
N = 'F1-ground-1-5T3vGQYI.jpg@'
N2 = 'F1-ground-2-qRZpRq85.jpg@'
P = 'F5-ground-1-GRxY6fVJ.jpg@'
P0 = 'F5-ground-0-GRxY6fVJ.jpg@'
G = 'F7-ground-0-lwBmueFI.jpg@'
G1 = 'F7-ground-1-lwBmueFI.jpg@'
O = 'F3-ground-1-KUe5tLat.jpg@'
E = 'F2-ground-1-mtzT4nt_.jpg@'
E1 = 'F2-ground-1-IcR8-WtX.jpg@'
FG = lambda y, **k: dict({'y': round(y - 2.14, 2), 'ground': 52.05}, **k)
OBL = 'HELD: face 80° only seen at 59–73° — needs a frontal view'
S = []
# --- face 350° (강남대로42길) ---
S.append(sign('B218-01', N + '310,270,660,335', 'channel', '양재부동산 (orange letters on the dark fascia)', '양재복덕방',
    lambda w, h: {'bg': None, 'items': [T('양재복덕방', 0, 0.05 * h, w, 0.9 * h, '#f2702c', 900, font='round', track=0.04)]}, lit='internal', conf='high'))
S.append(sign('B218-02', N + '370,348,580,385', 'channel', 'small line under it: 양재공인중개사사무소 / 대표 / 02-577-6647 / 등록번호', '양재솔공인중개사 02-577-66OO',
    lambda w, h: {'bg': None, 'items': lines(0, 0.05 * h, w, 0.9 * h, 2, '#d87040', readable=True, words=['양재솔공인중개사사무소 / 대표 이OO / 02) 577-66OO', '등록번호 11680-2022-00OO'])}, conf='med'))
S.append(sign('B218-03', N + '820,230,1065,330', 'box', '죽이야기 (black box, white brush letters, green leaf) + red sub-line', '죽이야그',
    lambda w, h: {'bg': '#141414', 'items': [T('죽이야그', 0.1 * w, 0.04 * h, 0.72 * w, 0.6 * h, '#dcdfcc', 400, font='brush', stroke={'w': 0.01 * h, 'c': '#dcdfcc'}),
        Poly([(0.4 * w, 0.24 * h), (0.5 * w, 0.1 * h), (0.64 * w, 0.03 * h), (0.78 * w, 0.06 * h), (0.86 * w, 0.14 * h), (0.76 * w, 0.1 * h), (0.62 * w, 0.1 * h), (0.5 * w, 0.16 * h)], '#5aa84a'),
        Rect(0.84 * w, 0.4 * h, 0.06 * w, 0.14 * h, '#c8303a'), Rect(0.0, 0.66 * h, w, 0.34 * h, '#1e1414')] + lines(0.1 * w, 0.72 * h, 0.8 * w, 0.2 * h, 1, '#c8303a', align='c')},
    lit='internal', conf='med', note='brush lettering + green swoosh; red sub-line unreadable → parody line'))
S.append(sign('B218-04', N + '855,400,1005,430', 'channel', 'STARCLASS 상가 (silver serif letters over the arcade entrance)', 'STARKLASS 상가',
    lambda w, h: {'bg': None, 'items': [T('STARKLASS', 0, 0.02 * h, 0.74 * w, 0.8 * h, '#d8d2c0', 500, font='didone'), T('상가', 0.76 * w, 0.12 * h, 0.24 * w, 0.66 * h, '#d8d2c0', 600, font='myeongjo'),
        {'t': 'line', 'pts': [[0.22 * w, 0.92 * h], [0.34 * w, 0.82 * h], [0.46 * w, 0.92 * h]], 'w': 0.05 * h, 'c': '#d8d2c0'}, Icon('star', 0.3 * w, 0.0, min(0.12 * w, 0.5 * h), '#d8d2c0')]}, conf='med'))
S.append(sign('B218-05', N + '1090,195,1400,295', 'channel', 'ありのまま (green script) + 아리노마마 (white) on the dark fascia, orange flower', 'あるのまま 아루노마마',
    lambda w, h: {'bg': None, 'items': [T('あるのまま', 0.36 * w, 0.34 * h, 0.64 * w, 0.46 * h, '#3ec88e', 400, font='jp-brush', stroke={'w': 0.012 * h, 'c': '#3ec88e'}),
        Rect(0.05 * w, 0.38 * h, 0.08 * w, 0.16 * h, '#f2f2f2', r=0.02 * h), Rect(0.22 * w, 0.38 * h, 0.08 * w, 0.16 * h, '#f2f2f2', r=0.02 * h)] +
        [Poly([(0.79 * w + 0.27 * h * math.cos(a + d), 0.3 * h + 0.27 * h * math.sin(a + d) * 0.9) for d in (-0.32, 0.0, 0.32)] + [(0.79 * w + 0.035 * h * math.cos(a), 0.3 * h + 0.035 * h * math.sin(a))], '#f06a2a') for a in [-1.5708 + i * 1.2566 for i in range(5)]] +
        [Poly([(0.79 * w + 0.27 * h * math.cos(a), 0.3 * h + 0.27 * h * math.sin(a) * 0.9), (0.79 * w + 0.19 * h * math.cos(a + 0.4), 0.3 * h + 0.19 * h * math.sin(a + 0.4)), (0.79 * w, 0.3 * h), (0.79 * w + 0.19 * h * math.cos(a - 0.4), 0.3 * h + 0.19 * h * math.sin(a - 0.4))], '#f06a2a') for a in [-1.5708 + i * 1.2566 for i in range(5)]] + [Circ(0.79 * w, 0.3 * h, 0.05 * h, '#f2a030'),
        T('아루노마마', 0.0, 0.78 * h, 0.36 * w, 0.2 * h, '#f2f2f2', 500, font='batang', track=0.3)]}, lit='internal', conf='med', occl='right end out of frame'))
S.append(sign('B218-06', N2 + '510,260,1085,345', 'panel', '양재역 조개맛집 white panel (black brush letters, red 맛) + menu column 조개전골/키조개삼합/계절별미 T.569.6098', '양재역 조개맛골',
    lambda w, h: {'bg': '#f4f4f2', 'items': [T('양재역', 0.03 * w, 0.3 * h, 0.14 * w, 0.4 * h, '#1a1a1a', 500, font='myeongjo'), T('조개', 0.2 * w, 0.06 * h, 0.26 * w, 0.88 * h, '#1a1a1a', 400, font='brush', track=0.3, stroke={'w': 0.035 * h, 'c': '#1a1a1a'}), T('맛', 0.47 * w, 0.0, 0.13 * w, h, '#a01a1a', 400, font='brush', stroke={'w': 0.035 * h, 'c': '#a01a1a'}),
        T('골', 0.6 * w, 0.06 * h, 0.13 * w, 0.88 * h, '#1a1a1a', 400, font='brush', stroke={'w': 0.035 * h, 'c': '#1a1a1a'})] + lines(0.76 * w, 0.06 * h, 0.22 * w, 0.88 * h, 4, '#1a1a1a', readable=True, words=['조개전골', '키조개삼합', '계절별미', 'T.569.60OO'])}, conf='high'))
S.append(sign('B218-07', N2 + '0,315,450,360', 'channel', '…숯불… orange letters + 강남양재역점 576-5454 (left shop, oblique, behind a tree)', '숯불구이 강남양재역점',
    lambda w, h: {'bg': None, 'items': [T('숯불구이', 0.0, 0.05 * h, 0.6 * w, 0.9 * h, '#f08a2a', 800), T('강남양재역점 576-54OO', 0.64 * w, 0.3 * h, 0.36 * w, 0.4 * h, '#e0a060', 600)]}, conf='low', fix={'skip': True}, occl='mostly behind a tree, 42°', note='HELD: name unreadable (only …숯불… visible) — recapture from a straighter pano'))
# --- faces 170° / 172° (남부순환로) ---
S.append(sign('B218-08', P + '548,360,878,440', 'box', '빽다방 (navy box, white letters, owner-caricature roundel, PAIK\'S COFFEE)', '빡다방',
    lambda w, h: {'bg': '#1e2a8a', 'items': [Circ(0.13 * w, 0.48 * h, 0.4 * h, '#f2d020'), Circ(0.13 * w, 0.48 * h, 0.33 * h, '#f4f4f0'), Circ(0.13 * w, 0.5 * h, 0.22 * h, '#f0c8a0'),
        Poly([(0.13 * w - 0.24 * h, 0.44 * h), (0.13 * w - 0.18 * h, 0.24 * h), (0.13 * w + 0.18 * h, 0.24 * h), (0.13 * w + 0.24 * h, 0.44 * h), (0.13 * w + 0.14 * h, 0.36 * h), (0.13 * w - 0.14 * h, 0.36 * h)], '#1a1a1a'),
        Circ(0.13 * w - 0.08 * h, 0.5 * h, 0.06 * h, '#1a1a1a', ring=0.015 * h), Circ(0.13 * w + 0.08 * h, 0.5 * h, 0.06 * h, '#1a1a1a', ring=0.015 * h), Rect(0.13 * w - 0.1 * h, 0.72 * h, 0.2 * h, 0.08 * h, '#2a8a3a'),
        T('빡다방', 0.27 * w, 0.06 * h, 0.64 * w, 0.62 * h, '#ffffff', 400, font='heavy', track=0.06), T('- PAEK\'S COFFEE -', 0.33 * w, 0.74 * h, 0.5 * w, 0.18 * h, '#ffffff', 700, font='condensed', track=0.1)]},
    lit='internal', conf='high', fix=FG(5.53)))
S.append(sign('B218-09', P + '625,455,878,495', 'panel', 'PAIK\'S COFFEE (white caps on a navy band over the yellow shopfront)', 'PAEK\'S COFFEE',
    lambda w, h: {'bg': '#1e2a6a', 'items': [T('PAEK\'S COFFEE', 0.08 * w, 0.15 * h, 0.84 * w, 0.7 * h, '#ffffff', 700, font='condensed', track=0.08)]}, conf='high', fix=FG(5.02)))
S.append(sign('B218-10', P + '882,362,1072,440', 'panel', 'fitness nine 피트니스나인 white panel (dark letters, green edge) + 헬스|골프|PT…', '피트니스나잇',
    lambda w, h: {'bg': '#f4f4f4', 'items': [Rect(0.94 * w, 0.0, 0.06 * w, h, '#3ab050'), T('fitness nite', 0.02 * w, 0.04 * h, 0.3 * w, 0.2 * h, '#5a5a5a', 500, font='serif'), T('피트니스나잇', 0.02 * w, 0.28 * h, 0.9 * w, 0.42 * h, '#1a1a1a', 800),
        T('헬스 | 골프 | PT | 요가 | 필라테스', 0.02 * w, 0.76 * h, 0.9 * w, 0.18 * h, '#3a3a3a', 500)]}, conf='high', fix=FG(5.54)))
S.append(sign('B218-11', P0 + '25,420,345,480', 'box', 'SK 본사 직영 매장 (white box, dark blue letters, red T-logo plate above)', 'SKY 본사 직영 매장',
    lambda w, h: {'bg': '#f4f4f6', 'items': [T('SKY 본사 직영 매장', 0.04 * w, 0.12 * h, 0.92 * w, 0.76 * h, '#1e2a6a', 800)]}, lit='internal', conf='med', fix=FG(5.06), occl='right end behind a tree'))
S.append(sign('B218-12', G + '378,330,1045,470', 'box', '그랑프리안경·콘택트 (red box, white letters with cartoon rabbits) + 도곡점 T.3462-2254', '그랑플리안경·콘택트',
    lambda w, h: {'bg': '#c8302a', 'items': [Circ(0.055 * w, 0.46 * h, 0.13 * h, '#f4f4f4'), Poly([(0.035 * w, 0.36 * h), (0.03 * w, 0.06 * h), (0.05 * w, 0.34 * h)], '#f4f4f4'), Poly([(0.06 * w, 0.34 * h), (0.075 * w, 0.06 * h), (0.08 * w, 0.36 * h)], '#f4f4f4'),
        Circ(0.11 * w, 0.48 * h, 0.12 * h, '#f4f4f4'), Poly([(0.095 * w, 0.38 * h), (0.095 * w, 0.1 * h), (0.11 * w, 0.37 * h)], '#f4f4f4'), Poly([(0.115 * w, 0.37 * h), (0.13 * w, 0.1 * h), (0.13 * w, 0.4 * h)], '#f4f4f4'),
        T('그랑플리안경', 0.16 * w, 0.08 * h, 0.44 * w, 0.54 * h, '#ffffff', 400, font='round', stroke={'w': 0.025 * h, 'c': '#7a1a14'}), Circ(0.63 * w, 0.36 * h, 0.035 * h, '#ffffff'), T('콘 택 트', 0.67 * w, 0.08 * h, 0.29 * w, 0.54 * h, '#ffffff', 400, font='round', stroke={'w': 0.025 * h, 'c': '#7a1a14'}), Poly([(0.33 * w, 0.62 * h), (0.43 * w, 0.62 * h), (0.41 * w, 0.7 * h), (0.35 * w, 0.7 * h)], '#3a8ad8'),
        T('도곡점 T.3462-22OO', 0.62 * w, 0.72 * h, 0.34 * w, 0.18 * h, '#ffffff', 600)]},
    lit='internal', conf='high', note='rounded outlined letters, two rabbit mascots (simplified), blue lens shape'))
S.append(sign('B218-13', G + '545,60,1090,140', 'window', '약 약 약 (three pink window letters on the 2F glass)', '약 약 약',
    lambda w, h: {'bg': None, 'items': [T('약', i * 0.43 * w, 0.0, 0.14 * w, h, '#f070b0', 900) for i in range(3)]}, conf='high', note='pharmacy window letters, generic'))
S.append(sign('B218-14', G1 + '820,275,1215,375', 'box', 'MEGA MGC COFFEE (grey box, white caps, yellow cup logo)', 'MEGO MGC COFFEE',
    lambda w, h: {'bg': '#c8ccd2', 'items': [T('MEGO', 0.02 * w, 0.2 * h, 0.36 * w, 0.6 * h, '#f4f4f4', 700, font='condensed', track=0.06), Poly([(0.4 * w, 0.08 * h), (0.54 * w, 0.0), (0.52 * w, 0.95 * h), (0.42 * w, 0.95 * h)], '#f2c020'), T('MGC', 0.42 * w, 0.4 * h, 0.1 * w, 0.3 * h, '#3a3a3a', 900, font='condensed'), T('COFFEE', 0.56 * w, 0.2 * h, 0.42 * w, 0.6 * h, '#f4f4f4', 700, font='condensed', track=0.06)]},
    lit='internal', conf='high'))
S.append(sign('B218-15', G1 + '280,265,755,350', 'box', '153 포구국수 / 153우동 (white box, red letters, bowl icon)', '135 포구국시',
    lambda w, h: {'bg': '#f6f2ea', 'items': [T('135', 0.02 * w, 0.15 * h, 0.2 * w, 0.7 * h, '#e8b020', 900), T('포구국시', 0.25 * w, 0.08 * h, 0.5 * w, 0.8 * h, '#c8202a', 400, font='brush', stroke={'w': 0.03 * h, 'c': '#c8202a'}), T('135우동', 0.78 * w, 0.6 * h, 0.2 * w, 0.3 * h, '#c8202a', 700)]},
    lit='internal', conf='med', occl='middle behind a tree trunk'))
S.append(sign('B218-16', O + '1110,150,1400,225', 'channel', 'OLIVE YOUNG (white caps + green O emblem) on the dark granite fascia', 'OLIVE YUNG',
    lambda w, h: {'bg': None, 'items': [T('OLIVE', 0.0, 0.1 * h, 0.42 * w, 0.8 * h, '#f2f2f2', 800), Circ(0.5 * w, 0.5 * h, 0.44 * h, '#f4f4f0'), Circ(0.5 * w, 0.5 * h, 0.44 * h, '#9ac82a', ring=0.13 * h), Circ(0.52 * w, 0.32 * h, 0.07 * h, '#e04a4a'), T('YUNG', 0.58 * w, 0.1 * h, 0.42 * w, 0.8 * h, '#f2f2f2', 800)]},
    lit='internal', conf='med', occl='right end out of frame', note='beauty-store brand altered'))
S.append(sign('B218-17', O + '640,435,870,480', 'panel', 'OLIVE YOUNG over the door (grey panel, white caps, green O)', 'OLIVE YUNG',
    lambda w, h: {'bg': '#8a8e94', 'items': [T('OLIVE', 0.02 * w, 0.15 * h, 0.4 * w, 0.7 * h, '#ffffff', 800), Circ(0.5 * w, 0.5 * h, 0.4 * h, '#f4f4f0'), Circ(0.5 * w, 0.5 * h, 0.4 * h, '#9ac82a', ring=0.12 * h), Circ(0.52 * w, 0.33 * h, 0.065 * h, '#e04a4a'), T('YUNG', 0.58 * w, 0.15 * h, 0.4 * w, 0.7 * h, '#ffffff', 800)]}, conf='high'))
S.append(sign('B218-18', O + '350,460,450,565', 'window', 'round O emblem window graphic (white disc, green ring, red dot)', 'O emblem',
    lambda w, h: {'bg': None, 'items': [Circ(0.5 * w, 0.5 * h, 0.5 * min(w, h), '#f4f4f4'), Circ(0.5 * w, 0.5 * h, 0.34 * min(w, h), '#9ac82a'), Circ(0.5 * w, 0.5 * h, 0.22 * min(w, h), '#f4f4f4'), Circ(0.55 * w, 0.4 * h, 0.05 * min(w, h), '#e03a3a')]}, conf='high'))
# --- face 80° (남부순환로355길) ---
S.append(sign('B218-19', E + '890,145,1355,360', 'box', '명품 백암왕순대 (white box, black brush letters) + 양재역점 02.577-4888', '명품 백양왕순대',
    lambda w, h: {'bg': '#f4f4f2', 'items': [T('명품', 0.03 * w, 0.4 * h, 0.1 * w, 0.3 * h, '#1a1a1a', 700), T('백양 왕순대', 0.15 * w, 0.1 * h, 0.6 * w, 0.74 * h, '#1a1a1a', 400, font='brush', stroke={'w': 0.012 * h, 'c': '#1a1a1a'}), T('양재역점 02.577-48OO', 0.76 * w, 0.55 * h, 0.22 * w, 0.18 * h, '#3a3a3a', 500)]},
    lit='internal', conf='med', views=[{'src': 'two views agree (s ±0.002)', 'panos': ['mtzT4nt_', 'IcR8-WtX']}]))
S.append(sign('B218-20', E1 + '485,160,600,365', 'channel', 'black metal rooster relief on the corrugated rusted facade (양계옥 front)', 'rooster relief',
    lambda w, h: {'bg': None, 'items': [Poly([(u * w, v * h) for u, v in [(0.62, 0.02), (0.72, 0.06), (0.7, 0.12), (0.8, 0.16), (0.72, 0.2), (0.74, 0.32), (0.66, 0.42), (0.7, 0.55), (0.62, 0.7), (0.48, 0.74),
        (0.52, 0.9), (0.6, 0.96), (0.42, 0.96), (0.44, 0.76), (0.3, 0.72), (0.14, 0.62), (0.04, 0.44), (0.0, 0.2), (0.12, 0.34), (0.1, 0.12), (0.22, 0.32), (0.26, 0.14), (0.32, 0.4), (0.46, 0.46), (0.54, 0.3), (0.52, 0.14)]], '#1a1a1a')]},
    conf='med', note='3D relief (cut steel, ~5 cm) — model as a channel shape'))
S.append(sign('B218-21', E + '560,90,800,200', 'channel', '양 계 옥 (big black letters on the corrugated facade, above the rooster)', '양 개 옥',
    lambda w, h: {'bg': None, 'items': [T(c, i * w / 3 + 0.03 * w, 0.05 * h, w / 3 - 0.06 * w, 0.9 * h, '#2a2a2a', 900) for i, c in enumerate('양개옥')]}, conf='low', fix={'skip': True}, note=OBL))
S.append(sign('B218-22', E + '832,455,910,530', 'blade', '백암 왕순대 round projecting sign (white disc, black letters)', '백양 왕순대',
    lambda w, h: {'bg': '#f4f4f2', 'radius': 0.5 * w, 'items': [T('백양', 0.2 * w, 0.2 * h, 0.6 * w, 0.28 * h, '#1a1a1a', 900), T('왕순대', 0.15 * w, 0.52 * h, 0.7 * w, 0.28 * h, '#1a1a1a', 900)]}, conf='med', fix={'skip': True}, note=OBL + '; projecting, double-sided'))
S.append(sign('B218-23', E + '410,170,540,250', 'channel', 'OLIVE YOUNG (side face of the corner, white caps + green O)', 'OLIVE YUNG',
    lambda w, h: {'bg': None, 'items': [T('OLIVE', 0.0, 0.1 * h, 0.42 * w, 0.8 * h, '#f2f2f2', 800), Circ(0.5 * w, 0.5 * h, 0.44 * h, '#f4f4f0'), Circ(0.5 * w, 0.5 * h, 0.44 * h, '#9ac82a', ring=0.13 * h), Circ(0.52 * w, 0.32 * h, 0.07 * h, '#e04a4a'), T('YUNG', 0.58 * w, 0.1 * h, 0.42 * w, 0.8 * h, '#f2f2f2', 800)]}, conf='low', fix={'skip': True}, note=OBL))
write('B218', S)
