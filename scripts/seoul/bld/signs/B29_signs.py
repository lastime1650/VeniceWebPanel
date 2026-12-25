"""B29 (4F corner building, 남부순환로351길 face 156°, sloping street). From KDcp4FSq (best frontal view).
The 이가네 양꼬치 band and the 도곡와인구락부 band continue past the footprint's face end (rays miss the model) →
recorded only on face 156 up to its end; the rest + the X-pattern window film are held until the footprint is fixed.
i7fe8xga sees the band from below at a steep angle and disagrees by 2.8 m → not used for geometry."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
A = 'F0-ground-0-KDcp4FSq.jpg@'
CUT = 'band continues beyond the footprint face end (footprint short) — trimmed at the face end'
S = []
S.append(sign('B29-01', A + '548,585,1400,690', 'box', '양재역 이가네 양꼬치 (blue box, red brush letters, red lion-head roundel, 串 mark)', '양재역 이가내 양꼬치',
    lambda w, h: {'bg': '#2a3ab0', 'items': [T('양재역', 0.02 * w, 0.4 * h, 0.1 * w, 0.24 * h, '#f2f2f2', 600), Circ(0.2 * w, 0.48 * h, 0.36 * h, '#f2f2f2'), Circ(0.2 * w, 0.48 * h, 0.26 * h, '#d8202a')] + Petals(0.2 * w, 0.48 * h, 0.24 * h, 8, '#f2f2f2', width=0.35) + [Circ(0.2 * w, 0.48 * h, 0.12 * h, '#d8202a'),
        T('이가내', 0.28 * w, 0.1 * h, 0.3 * w, 0.8 * h, '#e8303a', 900, font='serif'), T('양꼬치', 0.64 * w, 0.06 * h, 0.32 * w, 0.84 * h, '#e8303a', 900, font='serif')]},
    lit='internal', conf='med', fix={'s': 0.68, 'w': 7.9}, note=CUT))
S.append(sign('B29-02', A + '590,265,1340,335', 'panel', '도곡와인구락부 (white panel band, dark letters, black X-flower logo) at the 2F/3F line', '도곡와인클럽',
    lambda w, h: {'bg': '#eeeef4', 'items': [*Petals(max(0.03 * w, 0.32 * h), 0.45 * h, 0.32 * h, 4, '#1a1a1a', rot=45, width=0.5), T('도곡와인클럽', 0.07 * w, 0.12 * h, 0.26 * w, 0.66 * h, '#1a1a1a', 800)]}, conf='med', fix={'s': 0.699, 'w': 7.44}, note=CUT))
S.append(sign('B29-03', A + '140,270,285,330', 'channel', '중앙빌딩 (gold relief letters on the stone parapet over the lobby) + address line', '중안빌딩',
    lambda w, h: {'bg': None, 'items': [T('중안빌딩', 0.02 * w, 0.0, 0.96 * w, 0.72 * h, '#a8905a', 700), T('도곡동 9-11 번지', 0.2 * w, 0.78 * h, 0.6 * w, 0.2 * h, '#a8905a', 500)]}, conf='med', note='generic building name'))
S.append(sign('B29-04', A + '330,225,375,340', 'blade', '도곡와인구락부 vertical white blade (black X-flower logo)', '도곡와인클럽',
    lambda w, h: {'bg': '#f2f2f6', 'items': [*Petals(0.5 * w, 0.3 * h, 0.3 * w, 4, '#1a1a1a', rot=45, width=0.5)] + [T(c, 0.3 * w, 0.52 * h + i * 0.07 * h, 0.4 * w, 0.065 * h, '#3a3a3a', 600) for i, c in enumerate('도곡와인클럽')]}, lit='internal', conf='med', fix={'out': 0.3}))
S.append(sign('B29-05', A + '515,340,592,445', 'blade', '이가네 square projecting box (navy, red lion-head roundel, white text)', '이가내',
    lambda w, h: {'bg': '#2a2a8a', 'items': [Circ(0.5 * w, 0.4 * h, 0.3 * w, '#d8202a'), Circ(0.5 * w, 0.4 * h, 0.2 * w, '#f2f2f2')] + Petals(0.5 * w, 0.4 * h, 0.18 * w, 8, '#d8202a', width=0.35) + [Circ(0.5 * w, 0.4 * h, 0.08 * w, '#d8202a'), T('이가내 양꼬치', 0.1 * w, 0.78 * h, 0.8 * w, 0.14 * h, '#f2f2f2', 600)]}, lit='internal', conf='med', fix={'out': 0.35}))
S.append(sign('B29-06', A + '515,475,570,550', 'blade', '도곡와인구락부 round projecting sign (white disc, navy rim, X-flower logo)', '도곡와인클럽',
    lambda w, h: {'bg': '#f2f2f6', 'radius': 0.5 * w, 'items': [*Petals(0.5 * w, 0.42 * h, 0.22 * w, 4, '#1a1a1a', rot=45, width=0.5), T('도곡와인클럽', 0.15 * w, 0.68 * h, 0.7 * w, 0.12 * h, '#2a2a6a', 600)]}, lit='internal', conf='med', fix={'out': 0.3}))
S.append(sign('B29-07', A + '985,475,1360,575', 'window', 'black X-and-circle pattern window film (2F, white ground)', 'X pattern film',
    lambda w, h: {'bg': '#f4f4f4', 'items': [Circ((i + 0.5) * w / 14, 0.5 * h, min(0.34 * h, 0.48 * w / 14), '#1a1a1a') for i in range(14)]}, conf='low', fix={'skip': True}, note='HELD: beyond the footprint face end'))
write('B29', S)
