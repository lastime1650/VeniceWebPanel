"""B27 (신사골감자탕 building, 강남대로 corner south of B18) — parody signs. Front face 249° (강남대로) from rQ75seHQ,
side face 159° from 6TwrBbPk. 2F window graphics (정형외과) on both faces."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
F0 = 'F0-ground-0-rQ75seHQ.jpg@'
F1 = 'F0-ground-1-rQ75seHQ.jpg@'
SD = 'F7-ground-1-6TwrBbPk.jpg@'
S = []


def gamja(w, h, phone=True):
    it = [Circ(0.09 * w, 0.42 * h, 0.3 * h, '#d8202a', ring=0.05 * h), T('24시', 0.09 * w - 0.22 * h, 0.27 * h, 0.44 * h, 0.3 * h, '#d8202a', 800),
          T('신사곡감자탕', 0.2 * w, 0.1 * h, 0.76 * w, 0.66 * h, '#1a1a1a', 400, font='brush', stroke={'w': 0.02 * h, 'c': '#1a1a1a'})]
    if phone: it += [T('양재역직영점  T.573-28OO', 0.55 * w, 0.78 * h, 0.42 * w, 0.16 * h, '#d8202a', 600, align='r')]
    return {'bg': {'grad': ['#f6eef6', '#e8dcea']}, 'items': it}


S.append(sign('B27-01', F0 + '264,187,1112,379', 'box', '24시 신사골감자탕 (pale pink lightbox, red 24시 ring, black brush letters, 양재역직영점 T.573-2882 red)', '24시 신사곡감자탕', gamja, lit='internal', d=0.25,
              note='brush-style letters drawn with Noto Serif heavy (closest open font)'))
S.append(sign('B27-02', SD + '730,140,1228,320', 'box', '24시 신사골감자탕 side lightbox (same design, no phone line)', '24시 신사곡감자탕', lambda w, h: gamja(w, h, False), lit='internal', d=0.25,
              fix={'h': 1.8, 'y': 5.6}, note='box h 2.49 is perspective; front sign height used'))
S.append(sign('B27-03', SD + '585,120,730,272', 'box', '100% 국내산 生등뼈 (red corner panel, white letters)', '100% 국내산 생등뼈',
    lambda w, h: {'bg': '#e0202a', 'items': [T('100%', 0.15 * w, 0.08 * h, 0.7 * w, 0.22 * h, '#ffffff', 800), T('국내산', 0.12 * w, 0.37 * h, 0.76 * w, 0.24 * h, '#ffffff', 800), T('生등뼈', 0.12 * w, 0.68 * h, 0.76 * w, 0.24 * h, '#ffffff', 800)]}, lit='internal', d=0.25))
S.append(sign('B27-04', F0 + '424,0,983,129', 'window', '2F window graphic: huge navy 정형외과 on white panels (front)', '정형외과',
    lambda w, h: {'bg': '#eef0f6', 'items': [T('정형외과', 0.02 * w, 0.05 * h, 0.96 * w, 0.9 * h, '#1d2a6a', 800, track=0.4)]}, conf='med', occl='top cut by the frame'))
S.append(sign('B27-05', F0 + '369,133,983,187', 'window', '2F window strip: 척추·관절·통증·도수·운동 (white letters on navy)', '척추·관절·통증·도수·운동',
    lambda w, h: {'bg': '#1d2a6a', 'items': [T('척추 · 관절 · 통증 · 도수 · 운동', 0.02 * w, 0.12 * h, 0.96 * w, 0.76 * h, '#ffffff', 700)]}))
S.append(sign('B27-06', SD + '595,0,975,75', 'window', '2F window graphic side: 정형외과 + crest (navy on white)', '정형외과',
    lambda w, h: {'bg': '#eef0f6', 'items': [T('정형외과', 0.1 * w, 0.05 * h, 0.85 * w, 0.9 * h, '#1d2a6a', 800, track=0.6)]}, conf='med', occl='top cut'))
S.append(sign('B27-07', SD + '595,75,980,170', 'window', '2F window strip side: 양재본정형외과 (white on navy)', '양재봄정형외과',
    lambda w, h: {'bg': '#1d2a6a', 'items': [T('양재봄정형외과', 0.08 * w, 0.12 * h, 0.84 * w, 0.76 * h, '#ffffff', 800, track=0.3)]}))
S.append(sign('B27-08', F1 + '752,172,1112,334', 'box', '메디피아 약국 (pink lightbox, white letters, bigger 약국)', '메디피나 약국',
    lambda w, h: {'bg': '#e0457a', 'items': [T('메디피나', 0.04 * w, 0.42 * h, 0.44 * w, 0.42 * h, '#ffffff', 700), T('약국', 0.52 * w, 0.18 * h, 0.4 * w, 0.66 * h, '#ffffff', 900)]}, lit='internal', d=0.2))
S.append(sign('B27-09', F1 + '826,489,1039,553', 'window', 'two pink 약 discs on the pharmacy glass', '약 약',
    lambda w, h: {'bg': None, 'items': [Circ(0.15 * w, 0.5 * h, 0.45 * h, '#e0457a'), T('약', 0.15 * w - 0.3 * h, 0.2 * h, 0.6 * h, 0.6 * h, '#ffffff', 900),
                                        Circ(0.85 * w, 0.5 * h, 0.45 * h, '#e0457a'), T('약', 0.85 * w - 0.3 * h, 0.2 * h, 0.6 * h, 0.6 * h, '#ffffff', 900)]}))
S.append(sign('B27-10', F1 + '486,206,752,313', 'box', '양재본정형외과의원 2F (black lightbox, gold border, white/yellow letters, TANGJAE BONE ORTHOPEDICS CLINIC)', '양재봄정형외과',
    lambda w, h: {'bg': '#1a1a1a', 'border': {'w': 0.05, 'c': '#e5c21e'}, 'items': [Rect(0.04 * w, 0.18 * h, 0.08 * w, 0.42 * h, '#ffffff', 0.02),
        T('양재봄', 0.14 * w, 0.14 * h, 0.3 * w, 0.5 * h, '#ffffff', 800), T('정형외과', 0.44 * w, 0.14 * h, 0.42 * w, 0.5 * h, '#f5c400', 800), T('의원', 0.88 * w, 0.14 * h, 0.08 * w, 0.4 * h, '#ffffff', 600, vertical=True),
        T('YANGJAE BOM ORTHOPEDICS CLINIC', 0.06 * w, 0.7 * h, 0.7 * w, 0.14 * h, '#d8d8d8', 600), T('2F', 0.84 * w, 0.62 * h, 0.12 * w, 0.3 * h, '#ffffff', 800)]}, lit='internal', d=0.15))
S.append(sign('B27-11', F1 + '488,313,756,449', 'box', '강남샘치과의원 + 야간진료 bar 02.3473.8030 5F (white/blue lightbox, crest)', '강남솜치과의원',
    lambda w, h: {'bg': '#f4f6fa', 'items': [Shield(0.1 * w - 0.13 * h, 0.15 * h, 0.26 * h, 0.32 * h, '#2a5ab0'), Rect(0.1 * w - 0.08 * h, 0.22 * h, 0.16 * h, 0.03 * h, '#f2f2f2'), T('강남', 0.18 * w, 0.14 * h, 0.2 * w, 0.32 * h, '#2a5ab0', 800), T('솜치과의원', 0.38 * w, 0.14 * h, 0.56 * w, 0.32 * h, '#2a5ab0', 800),
        Rect(0, 0.6 * h, w, 0.4 * h, '#2a6ad0'), T('야간', 0.02 * w, 0.62 * h, 0.12 * w, 0.17 * h, '#ffffff', 700), T('진료', 0.02 * w, 0.8 * h, 0.12 * w, 0.17 * h, '#ffffff', 700),
        T('02.3473.80OO | 5F', 0.45 * w, 0.7 * h, 0.52 * w, 0.22 * h, '#ffffff', 700)]}, lit='internal', d=0.15, note='name kept close (샘 is generic); phone altered'))
S.append(sign('B27-12', F1 + '486,0,756,227', 'directory', 'tenant strips 6F/5F/4F/6F/3F (grey frame; 마이디피부과 red/white, 미즈월산부인과 green/red, others unreadable)', '층별 안내',
    lambda w, h: {'bg': '#b8babe', 'items': sum([[Rect(0.0, i * 0.2 * h + 0.01 * h, 0.14 * w, 0.18 * h, '#e8e8ea'), T(f, 0.01 * w, i * 0.2 * h + 0.04 * h, 0.12 * w, 0.12 * h, '#3a3a3a', 700),
        Rect(0.16 * w, i * 0.2 * h + 0.01 * h, 0.82 * w, 0.18 * h, '#d8dade')] for i, f in enumerate(['6F', '5F', '4F', '6F', '3F'])], [])
        + [T('마이디피부과', 0.3 * w, 0.43 * h, 0.5 * w, 0.12 * h, '#d8202a', 800), T('미즈웰산부인과', 0.3 * w, 0.83 * h, 0.55 * w, 0.12 * h, '#2a8a4a', 800)]}, conf='med', occl='top strip cut; three strips unreadable'))
# multi-view corrections (locate.py, 2026-12-11; panos rQ75seHQ, pMuVrTGj, xW1yJHV8 front / 6TwrBbPk, RbGVDqZn, d2BUUAQE side; 2–3 views, ray residuals ≤0.33 m)
MV = {
    'B27-01': {'s': 0.7571, 'w': 7.18},   # left end u 7.60 (3 views); right end wraps the corner (located on the side face u 0.56) → ends at the corner
    'B27-02': {'s': 0.5245, 'w': 9.18},   # from the red panel's right edge (u 3.76) to the located right end u 12.94 (single view said 14.14)
    'B27-03': {'s': 0.1683, 'w': 2.16},   # red panel left edge located at u 1.60 (3 views)
    'B27-08': {'s': 0.3581}, 'B27-09': {'s': 0.3599},   # pharmacy left edge located 0.41 m further left
    'B27-10': {'s': 0.0949}, 'B27-11': {'s': 0.0974}, 'B27-12': {'s': 0.0955},   # 양재본 box left edge located at the footprint corner (1.34 m left of the single view)
}
for s_ in S:
    if s_['id'] in MV: s_['fix'] = dict(s_.get('fix') or {}, **MV[s_['id']]); s_['posConf'] = 'multi-view'; s_['views'] = [{'src': 'locate', 'panos': ['rQ75seHQ', 'pMuVrTGj', 'xW1yJHV8'] if s_['id'] not in ('B27-02', 'B27-03') else ['6TwrBbPk', 'RbGVDqZn', 'd2BUUAQE']}]
write('B27', S)
