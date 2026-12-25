"""B09 (white building with green stripes: 남부순환로 face 351° = 남서울농협 / NH; 350길 face 170° = 필라테스, 당구, 라인댄스)."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
A = 'F1-ground-0-vrd8sIua.jpg@'
N1 = 'F7-ground-1-EazK09oK.jpg@'
N0 = 'F7-ground-0-EazK09oK.jpg@'
S = []
S.append(sign('B09-01', A + '694,358,1155,602', 'panel', '숨in숲 필라테스 & PT (white panel, green/olive letters, slogan line, small list of 4 items)', '숨in숨 필라테스 & PT',
    lambda w, h: {'bg': '#f4f4ee', 'items': [T('숲속에서 아로마와 함께 호흡하는', 0.15 * w, 0.04 * h, 0.7 * w, 0.1 * h, '#2e7d4f', 600), T('숨in숨', 0.3 * w, 0.16 * h, 0.4 * w, 0.22 * h, '#2e7d4f', 900),
        T('필라테스 & PT', 0.05 * w, 0.4 * h, 0.9 * w, 0.26 * h, '#5a6a2a', 900)] + lines(0.08 * w, 0.72 * h, 0.84 * w, 0.24 * h, 2, '#3a3a3a', readable=True, words=['· 실력파 강사진   · 피트니스 공간   · 유산소 존', '· 다채로운 그룹 레슨   · 고급 시설   · 주말 레슨'])}, conf='high'))
S.append(sign('B09-02', A + '886,230,1321,358', 'panel', '장교 B1 billiards (yellow panel, grey crest shield, red 장교 B1, white/red/green billiard balls)', '장고 B1',
    lambda w, h: {'bg': '#f5d21e', 'items': [Poly([[0.06 * w, 0.08 * h], [0.18 * w, 0.08 * h], [0.18 * w, 0.4 * h], [0.12 * w, 0.52 * h], [0.06 * w, 0.4 * h]], '#8a8a8a'), T('K', 0.08 * w, 0.12 * h, 0.08 * w, 0.26 * h, '#ffffff', 900),
        T('장고 B1', 0.03 * w, 0.58 * h, 0.2 * w, 0.24 * h, '#c8202a', 900), T('국제식대대 · 중대', 0.03 * w, 0.84 * h, 0.2 * w, 0.1 * h, '#2a2a2a', 600),
        Circ(0.38 * w, 0.5 * h, 0.4 * h, '#e8e8e8'), Circ(0.62 * w, 0.5 * h, 0.4 * h, '#d8202a'), Circ(0.86 * w, 0.5 * h, 0.4 * h, '#1e9a3a')]}, conf='high'))
S.append(sign('B09-03', A + '681,243,873,320', 'panel', '라인댄스퀸 (white panel, black letters, small phone + B1)', '라인댄스퀸즈',
    lambda w, h: {'bg': '#f4f4f4', 'items': [T('라인댄스퀸즈', 0.05 * w, 0.1 * h, 0.9 * w, 0.55 * h, '#1a1a1a', 800)] + lines(0.2 * w, 0.72 * h, 0.6 * w, 0.2 * h, 1, '#3a3a3a')}, conf='med'))
S.append(sign('B09-04', A + '502,154,643,358', 'panel', 'PT / 필라테스 vertical dark-green plates (white letters) hung at the corner', 'PT 필라테스',
    lambda w, h: {'bg': '#2e4a3a', 'items': [T('PT', 0.15 * w, 0.04 * h, 0.7 * w, 0.25 * h, '#ffffff', 900), T('필라테스', 0.2 * w, 0.34 * h, 0.6 * w, 0.62 * h, '#ffffff', 800, vertical=True)]}, conf='med',
    note='may be a projecting board on the corner pole; one view'))
S.append(sign('B09-05', A + '1155,358,1398,602', 'panel', '이안약국 2F → (white panel, black 이안 + red 약국, red 2F arrow) — right part cut', '이한약국 2F',
    lambda w, h: {'bg': '#f6f6f6', 'items': [T('이한', 0.05 * w, 0.08 * h, 0.4 * w, 0.4 * h, '#1a1a1a', 900), T('약국', 0.45 * w, 0.08 * h, 0.5 * w, 0.4 * h, '#d8202a', 900),
        T('2F', 0.08 * w, 0.55 * h, 0.3 * w, 0.38 * h, '#d8202a', 900), Poly([[0.45 * w, 0.66 * h], [0.8 * w, 0.66 * h], [0.8 * w, 0.58 * h], [0.95 * w, 0.74 * h], [0.8 * w, 0.9 * h], [0.8 * w, 0.82 * h], [0.45 * w, 0.82 * h]], '#d8202a')]},
    conf='med', fix={'faceI': 1, 'face': 170, 's': 0.954, 'w': 1.3}, occl='right part out of frame; ray grazes the side face (73°) → placed right of B09-01 on the same face, width from the visible part'))
S.append(sign('B09-06', N1 + '0,82,647,172', 'panel', '남서울농협 (green band, white letters, round NH-style emblem)', '남서을농협',
    lambda w, h: {'bg': '#1f7a4a', 'items': [Poly([(0.02 * w, 0.2 * h), (0.05 * w, 0.62 * h), (0.08 * w, 0.2 * h), (0.065 * w, 0.2 * h), (0.05 * w, 0.42 * h), (0.035 * w, 0.2 * h)], '#f5c81e'), Ell(0.05 * w, 0.72 * h, 0.03 * w, 0.1 * h, '#f2f2f2'), T('남서을농협', 0.12 * w, 0.12 * h, 0.6 * w, 0.76 * h, '#ffffff', 800)]}, conf='med', occl='left end cut, guardrail in front'))
S.append(sign('B09-07', N1 + '543,172,696,223', 'panel', '365 AutoBank (small white text on the green band)', '365 AutoBenk', lambda w, h: {'bg': '#1f7a4a', 'items': [T('365 AutoBenk', 0.05 * w, 0.15 * h, 0.9 * w, 0.7 * h, '#ffffff', 700)]}, conf='med'))
S.append(sign('B09-08', N0 + '1047,110,1380,225', 'box', 'NH logo box (navy, white NH caps with the leaf mark)', 'NJ',
    lambda w, h: {'bg': '#1e3c8c', 'items': [T('NJ', 0.1 * w, 0.12 * h, 0.5 * w, 0.76 * h, '#ffffff', 900), Poly([[0.66 * w, 0.75 * h], [0.86 * w, 0.2 * h], [0.92 * w, 0.75 * h]], '#3ab0e0')]}, lit='internal', conf='med',
    note='bank logo altered (NH→NJ, leaf mark simplified)'))
write('B09', S)
