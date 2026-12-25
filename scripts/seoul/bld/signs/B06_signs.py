"""B06 동성빌딩 — parody signs (sources: bld/B06 shots vJV0_s2y F1-049-*, WoI3K7zZ; upper positions from the posed B06 work)"""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
V = 'bld/B06/vJV0_s2yNWABLTD2QOMBYg/'
G = V + 'F1-049-s1-ground.jpg@'
W = 'bld/B06/WoI3K7zZj0sQKX048_9ngA/'
S = []
# ── ground floor (arcade: shopfronts recessed 2.0 m behind the column line → inset 2)
S.append(sign('B06-01', G + '780,252,868,300', 'channel', '인터니헤어 (fascia letters + stepped logo)', '인터나헤어',
    lambda w, h: {'bg': None, 'items': [Poly([[0.08 * h, 0.8 * h], [0.08 * h, 0.45 * h], [0.2 * h, 0.45 * h], [0.2 * h, 0.2 * h], [0.32 * h, 0.2 * h], [0.32 * h, 0.8 * h]], '#2c3036'),
                                               T('인터나헤어', 0.42 * h, 0.18 * h, w - 0.5 * h, 0.64 * h, '#2c3036', 400, font='dohyeon')]}, conf='med', sides='#c4c8cc', note='channel letters only: charcoal faces, light/silver returns; the light blue-grey fascia band is facade cladding (building model), not part of the sign'))
S.append(sign('B06-02', G + '564,296,652,392', 'panel', '인터니헤어# price board (white, logo + list)', '인터나헤어#',
    lambda w, h: {'bg': '#f4f4f2', 'items': [Poly([[0.06 * w, 0.2 * h], [0.06 * w, 0.1 * h], [0.1 * w, 0.1 * h], [0.1 * w, 0.2 * h]], '#2c3036'), T('인터나헤어#', 0.13 * w, 0.06 * h, 0.8 * w, 0.16 * h, '#2c3036', 700, align='l')]
                  + lines(0.1 * w, 0.3 * h, 0.75 * w, 0.62 * h, 7, '#3a3a3a')}, inset=2.0, conf='med', note='price list unreadable → hair-menu parody lines at the real layout'))
S.append(sign('B06-03', G + '416,390,564,432', 'box', 'EDIYA COFFEE (navy box, white caps, round emblem)', 'EDIA COFFEE',
    lambda w, h: {'bg': '#1c2858', 'items': [Circ(0.5 * h, 0.5 * h, 0.32 * h, '#ffffff', ring=0.05 * h), Circ(0.5 * h, 0.5 * h, 0.14 * h, '#ffffff'),
                                              T('EDIA COFFEE', 0.95 * h, 0.2 * h, w - 1.1 * h, 0.6 * h, '#ffffff', 800, font='sans', track=0.02)]}, inset=2.0, lit='internal', d=0.15))
S.append(sign('B06-04', G + '564,456,650,560', 'panel', 'U+ (white panel, magenta U+)', 'V+',
    lambda w, h: {'bg': '#ffffff', 'items': [T('V+', 0.08 * w, 0.12 * h, 0.6 * w, 0.42 * h, '#e5007d', 800, align='l')] + lines(0.08 * w, 0.62 * h, 0.5 * w, 0.12 * h, 1, '#c8c8c8')}, inset=2.0, conf='med', note='window/column poster panel'))
S.append(sign('B06-05', G + '308,376,412,432', 'box', 'orange/yellow box "..OKU" partly hidden by bus shelter', '', None, inset=2.0, conf='low', fix={'skip': True}, occl='bus shelter roof + column; text unreadable', note='HELD: unreadable'))
S.append(sign('B06-06', G + '212,388,264,432', 'panel', '양재 (small white plate on column)', '양지',
    lambda w, h: {'bg': '#f6f6f4', 'border': {'w': 0.02, 'c': '#cfcfcf'}, 'items': [T('양 지', 0.1 * w, 0.15 * h, 0.8 * w, 0.7 * h, '#1a1a1a', 700, font='gothic-xb')]}, conf='med'))
S.append(sign('B06-07', G + '68,352,154,424', 'box', '양재 남성헤어커트 (white/mint box)', '양지 남성헤어컷',
    lambda w, h: {'bg': '#eef4f0', 'items': [T('양 지', 0.2 * w, 0.06 * h, 0.6 * w, 0.42 * h, '#1a1a1a', 400, font='heavy'), T('남성헤어컷', 0.06 * w, 0.55 * h, 0.88 * w, 0.32 * h, '#2a2a2a', 400, font='heavy')]}, inset=2.0, lit='internal', d=0.12))
S.append(sign('B06-08', G + '0,248,136,336', 'window', '남성커트 12,000 (white tiles, black letters, in glazing)', '남성커트',
    lambda w, h: {'bg': None, 'items': [Rect(0.02 * w, 0.05 * h, 0.27 * w, 0.55 * h, '#f2f2f2'), Rect(0.36 * w, 0.05 * h, 0.27 * w, 0.55 * h, '#f2f2f2'), Rect(0.7 * w, 0.05 * h, 0.27 * w, 0.55 * h, '#f2f2f2'),
                                          T('성', 0.04 * w, 0.1 * h, 0.23 * w, 0.45 * h, '#151515', 400, font='heavy'), T('커', 0.38 * w, 0.1 * h, 0.23 * w, 0.45 * h, '#151515', 400, font='heavy'), T('트', 0.72 * w, 0.1 * h, 0.23 * w, 0.45 * h, '#151515', 400, font='heavy'),
                                          Rect(0.02 * w, 0.68 * h, 0.27 * w, 0.25 * h, '#f2f2f2'), T('12,000', 0.03 * w, 0.7 * h, 0.25 * w, 0.2 * h, '#151515', 700)]}, inset=2.0, conf='med', note='first tile (남) cut by frame edge; drawn as seen'))
S.append(sign('B06-09', G + '160,248,214,284', 'window', 'FUN TO T.. HEALTHY (white window letters)', '', None, inset=2.0, conf='low', fix={'skip': True}, occl='partly hidden; wording incomplete', note='HELD: unreadable'))
S.append(sign('B06-10', G + '0,352,68,420', 'panel', '..RiS (cream panel, script) cut at frame edge', '', None, inset=2.0, conf='low', fix={'skip': True}, occl='frame edge', note='HELD: unreadable'))
S.append(sign('B06-11', G + '708,372,868,424', 'panel', 'LG U+ dark fascia with small logo', 'V+',
    lambda w, h: {'bg': '#2a2b2e', 'items': [Circ(0.12 * w, 0.5 * h, 0.2 * h, '#e5007d'), Circ(0.12 * w - 0.07 * h, 0.44 * h, 0.035 * h, '#ffffff'), Rect(0.12 * w + 0.02 * h, 0.36 * h, 0.04 * h, 0.2 * h, '#ffffff'), T('V+', 0.12 * w + 0.2 * h, 0.32 * h, 0.12 * w, 0.36 * h, '#ffffff', 700, align='l')]}, conf='med', note='outer fascia over the corner shop'))
# ── upper floors: channel letters on the dark sloped ledges (positions from the posed B06 work: vJV0 F1-whole, fixed)
def ledge(txt, col, logo=None, sub=None, font='sans', wt=800, stroke=None):
    def f(w, h):
        it = []
        x0 = 0.0
        if logo == 'apple': it += [Circ(0.5 * h, 0.5 * h, 0.42 * h, '#f3f3f0'), Circ(0.5 * h, 0.55 * h, 0.25 * h, '#c8322a', ring=0.06 * h), Icon('leaf', 0.45 * h, 0.12 * h, 0.2 * h, '#3c9a3c'), T('C', 0.36 * h, 0.36 * h, 0.28 * h, 0.36 * h, '#3c9a3c', 800)]; x0 = 1.05 * h
        if logo == 'pharm': it += [Circ(0.5 * h, 0.5 * h, 0.42 * h, '#d8322a'), Circ(0.5 * h, 0.5 * h, 0.3 * h, '#f3f3f0'), Icon('cross', 0.3 * h, 0.3 * h, 0.4 * h, '#2a63c4')]; x0 = 1.05 * h
        if logo == 'fish': it += [Circ(0.5 * h, 0.5 * h, 0.42 * h, '#3a7ad0'), Poly([[0.2 * h, 0.5 * h], [0.5 * h, 0.32 * h], [0.75 * h, 0.5 * h], [0.5 * h, 0.66 * h]], '#f3f3f0'), Poly([[0.72 * h, 0.5 * h], [0.86 * h, 0.36 * h], [0.86 * h, 0.64 * h]], '#f3f3f0')]; x0 = 1.05 * h
        if logo == 'house': it += [Circ(0.5 * h, 0.5 * h, 0.42 * h, '#2e7d4f'), Poly([[0.25 * h, 0.55 * h], [0.5 * h, 0.28 * h], [0.75 * h, 0.55 * h], [0.68 * h, 0.75 * h], [0.32 * h, 0.75 * h]], '#f3f3f0')]; x0 = 1.05 * h
        if isinstance(col, list):   # two-colour words
            n = sum(len(t) for t, _ in col); x = x0
            for t, c in col:
                ww = (w - x0) * len(t) / n; it.append(T(t, x, 0.08 * h, ww, 0.7 * h if sub else 0.84 * h, c, wt, font=font, **({'stroke': {'w': stroke[0] * h, 'c': stroke[1]}} if stroke else {}))); x += ww
        else: it.append(T(txt, x0, 0.08 * h, w - x0, 0.7 * h if sub else 0.84 * h, col, wt, font=font, **({'stroke': {'w': stroke[0] * h, 'c': stroke[1]}} if stroke else {})))
        if sub: it += lines(x0 + 0.1 * (w - x0), 0.82 * h, 0.5 * (w - x0), 0.14 * h, 1, '#d0d0d0')
        return {'bg': None, 'items': it}
    return f
S.append(sign('B06-12', [], 'channel', '초이스치과 (red 초이스 + blue 치과, apple logo, blue floor tag)', '쵸이스치과', ledge('', [('쵸이스', '#c8322a'), ('치과', '#2a63c4')], 'apple', font='round', wt=400, stroke=(0.05, '#f4f4f4')),
    fix={'face': 49, 's': 0.4205, 'y': 10.0, 'w': 3.3, 'h': 0.7}, ref=V + 'F1-049-s1-mid.jpg@90,240,330,390'))
S.append(sign('B06-13', [], 'channel', '..철 변호사 법률사무소 (gold letters, 이혼/가사전문, 536-5821 3F)', '이인창 변호사 법률사무소', ledge('이인창 변호사 법률사무소', '#d8b04a', font='gothic-xb', wt=400, stroke=(0.04, '#3a3020')),
    fix={'face': 49, 's': 0.4288, 'y': 13.9, 'w': 4.9, 'h': 0.7}, ref=V + 'F1-049-s1-mid.jpg@120,0,370,170'))
S.append(sign('B06-14', [], 'channel', '중앙한의원-like (green letters, green round house logo)', '(…한의원)', ledge('OO한의원', '#2e7d4f', 'house', font='myeongjo-xb', wt=400),
    fix={'face': 49, 's': 0.5103, 'y': 14.0, 'w': 4.8, 'h': 0.7, 'skip': True}, note='HELD: clinic name unreadable at 50° (only …한의원) — recapture straighter', ref=V + 'F1-049-s1-mid.jpg@400,150,560,260'))
S.append(sign('B06-15', [], 'channel', '약사랑약국 (red letters)', '약사람약국', ledge('약사람약국', '#c0392b', 'pharm', font='gothic-xb', wt=400), fix={'face': 49, 's': 0.2689, 'y': 13.6, 'w': 3.4, 'h': 0.7}, conf='med', ref=V + 'F1-049-whole.jpg@60,10,290,140'))
S.append(sign('B06-16', [], 'channel', '청정바다참치 (blue letters)', '청청바다참치', ledge('청청바다참치', '#2b5fb0', 'fish', font='gothic-xb', wt=400), fix={'face': 49, 's': 0.3383, 'y': 10.9, 'w': 3.6, 'h': 0.7}, conf='med', ref=V + 'F1-049-whole.jpg@270,255,470,350', note='name altered one syllable'))
S.append(sign('B06-17', [], 'channel', '용짜장 (red letters)', '(…ㅇ 짜장)', ledge('OO짜장', '#c0392b', font='gothic-xb', wt=400), fix={'face': 49, 's': 0.2796, 'y': 6.8, 'w': 2.0, 'h': 0.7, 'skip': True}, conf='low', ref=V + 'F1-049-whole.jpg@0,390,160,490', note='HELD: first character cut by the frame edge — recapture'))
S.append(sign('B06-18', [], 'channel', '공영 PUBLIC PARKING 주차장 (F7 top band; red 공영, black rest)', '공영 PUBLIC PARKING 주차장',
    lambda w, h: {'bg': None, 'items': [T('공영', 0, 0.1 * h, 0.16 * w, 0.8 * h, '#c8282d', 800), T('PUBLIC PARKING', 0.2 * w, 0.18 * h, 0.55 * w, 0.64 * h, '#2a2a2a', 700), T('주차장', 0.8 * w, 0.1 * h, 0.2 * w, 0.8 * h, '#2a2a2a', 800)]},
    fix={'face': 320, 's': 0.45, 'y': 21.8, 'w': 6.5, 'h': 1.0}, conf='med', note='public facility sign: wording kept (not a brand)'))
for i, (face, txt) in enumerate([(21, '국회의원'), (8, '국회의원')]):
    S.append(sign(f'B06-{19 + i}', [], 'channel', '국회의원 (red, on the cylinder)', '국회의원', ledge('국회의원', '#c8282d', font='heavy', wt=400), fix={'face': face, 'mass': 2, 's': 0.5, 'y': 20.25, 'w': 2.6, 'h': 0.55}, conf='med'))
for i, (face, ch) in enumerate([(355, '한'), (347, '재'), (339, '문')]):
    S.append(sign(f'B06-{21 + i}', [], 'channel', 'politician name, one big red letter per cylinder facet', ch, ledge(ch, '#c8282d', font='heavy', wt=400), fix={'face': face, 'mass': 2, 's': 0.5, 'y': 19.95, 'w': 1.4, 'h': 1.05}, conf='med', note='parody name 한재문 (fictional, replaces the person)'))
S.append(sign('B06-24', [], 'panel', 'FUTORY (yellow panel, red letters) at the parking entrance', 'FUTOLY',
    lambda w, h: {'bg': '#ffd21a', 'items': [T('FUTOLY', 0.08 * w, 0.15 * h, 0.84 * w, 0.7 * h, '#d42a1f', 900)]}, fix={'face': 49, 's': 0.46, 'y': 3.0, 'w': 3.2, 'h': 0.9}, conf='med'))
S.append(sign('B06-25', [], 'panel', 'P 공영주차장 / Yangjae Public Parking Lot (black panel)', 'P 공영주차장',
    lambda w, h: {'bg': '#1b1b1d', 'items': [Icon('P', 0.05 * h, 0.12 * h, 0.76 * h, '#1f5fbf'), T('공영주차장', 1.0 * h, 0.1 * h, 0.55 * w, 0.55 * h, '#ffffff', 800, align='l'), T('Yangjae Public Parking Lot', 1.0 * h, 0.68 * h, 0.55 * w, 0.22 * h, '#d0d0d0', 500, align='l')]},
    fix={'face': 49, 's': 0.72, 'y': 4.0, 'w': 7.0, 'h': 1.1}, conf='med'))
write('B06', S)
