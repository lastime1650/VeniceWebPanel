"""B35 (dark granite corner building, 강남대로 × 강남대로37길) — parody signs. Corner tower face 24° carries a stack of channel signs
(세무법인, gold script, 한의원 5F, 공증 4F); 강남대로 face 69° has KKANBU CHICKEN + 세무법인 window panel."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
K = 'F5-ground-0-hO4KfPww.jpg@'
C = 'F0-upper-0-XzbMblO3.jpg@'
S = []
S.append(sign('B35-01', K + '277,307,696,355', 'channel', 'KKANBU CHICKEN (white caps on the dark band over the shop)', 'KKANBO CHICKEN',
    lambda w, h: {'bg': None, 'items': [T('KKANBO CHICKEN', 0, 0.05 * h, w, 0.9 * h, '#f2f2f2', 800)]}, lit='internal', conf='high'))
S.append(sign('B35-02', K + '820,42,1057,279', 'window', '세무법인 혜움 양재점 02-6956-7424 + service list (white letters on navy window panel, H logo)', '세무법인 혜윰 양재점',
    lambda w, h: {'bg': '#1e2a4e', 'items': [Rect(0.06 * w, 0.06 * h, 0.08 * w, 0.12 * h, '#f2f2f2'), T('일상처럼 편리한 세무서비스,', 0.06 * w, 0.22 * h, 0.88 * w, 0.08 * h, '#d8d8e8', 600),
        T('세무법인 혜윰 양재점', 0.06 * w, 0.33 * h, 0.88 * w, 0.13 * h, '#ffffff', 800), T('02-6956-74OO', 0.06 * w, 0.49 * h, 0.88 * w, 0.14 * h, '#ffffff', 900)]
        + lines(0.06 * w, 0.68 * h, 0.85 * w, 0.28 * h, 3, '#c8c8d8', readable=True, words=['법인개인 | 기장대행 | 신고대행', '경정청구 | 법인컨설팅', '양도 | 상속 | 증여'])}, conf='high'))
S.append(sign('B35-03', C + '737,566,874,622', 'channel', 'top of the corner stack: 세무법인 혜움 (white H logo + white/grey letters) and a gold brush-script line', '세무법인 혜윰',
    lambda w, h: {'bg': None, 'items': [Rect(0.02 * w, 0.02 * h, 0.12 * w, 0.4 * h, '#f2f2f2'), T('세무법인 혜윰', 0.18 * w, 0.02 * h, 0.8 * w, 0.4 * h, '#e8e8f0', 800),
        T('한빛가람', 0.2 * w, 0.55 * h, 0.55 * w, 0.4 * h, '#d8c890', 700, font='serif')]}, conf='med', occl='script line unreadable (parody text), cable across'))
S.append(sign('B35-04', C + '739,639,874,673', 'channel', '경희로운 한의원 5F (white letters on the corner fins)', '경희로온 한의원 5F',
    lambda w, h: {'bg': None, 'items': [T('경희로온 한의원', 0, 0.05 * h, 0.85 * w, 0.9 * h, '#eef0ff', 800), T('5F', 0.87 * w, 0.2 * h, 0.13 * w, 0.7 * h, '#eef0ff', 700)]}, lit='internal', conf='high'))
S.append(sign('B35-05', C + '737,684,874,722', 'channel', '공증 4F (big white letters on the corner fins)', '공증 4F',
    lambda w, h: {'bg': None, 'items': [T('공 증', 0, 0.05 * h, 0.62 * w, 0.9 * h, '#f2f2f2', 800), T('4F', 0.72 * w, 0.2 * h, 0.25 * w, 0.75 * h, '#f2f2f2', 800)]}, conf='high', note='generic word kept'))
S.append(sign('B35-06', 'F1-ground-0-6pbjSpuR.jpg@237,522,293,662', 'channel', 'DA / BO (white stacked caps on the granite, side entrance)', 'DA BU',
    lambda w, h: {'bg': None, 'items': [T('DA', 0, 0.02 * h, w, 0.46 * h, '#eeeeee', 500), T('BU', 0, 0.52 * h, w, 0.46 * h, '#eeeeee', 500)]}, conf='med'))
write('B35', S)
