"""B10 송암5빌딩 — parody signs. Face 67° (남부순환로351길 side) from close panos olulAQDV / HZV-jO5W."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
A = 'F7-ground-0-olulAQDV.jpg@'
B = 'F7-ground-1-HZV-jO5W.jpg@'
S = []
S.append(sign('B10-01', A + '258,261,1096,440', 'box', '양재미소약국 (sky-blue lightbox: pill icon, 정문 대로변 양재역 앞(본 건물), 후문 건물 안으로 들어 오세요, red 약 circle)', '양재미수약국',
    lambda w, h: {'bg': '#3cc0e6', 'items': [Icon('pill', 0.03 * w, 0.2 * h, 0.06 * w, '#2a64c8'), Icon('cross', 0.02 * w, 0.18 * h, 0.025 * w, '#e03a3a'),
        T('양재미수', 0.1 * w, 0.18 * h, 0.27 * w, 0.36 * h, '#1c2236', 800, align='l'), T('약', 0.37 * w, 0.18 * h, 0.06 * w, 0.36 * h, '#e03a3a', 800), T('국', 0.43 * w, 0.18 * h, 0.06 * w, 0.36 * h, '#1c2236', 800),
        T('병·의원 처방조제전문', 0.33 * w, 0.06 * h, 0.14 * w, 0.08 * h, '#1c2236', 600),
        Icon('arrow-l', 0.05 * w, 0.62 * h, 0.05 * w, '#1c2236'), T('정문 대로변 양재역 앞 (본 건물)', 0.11 * w, 0.6 * h, 0.42 * w, 0.2 * h, '#1c2236', 700, align='l'),
        T('후문', 0.6 * w, 0.12 * h, 0.1 * w, 0.26 * h, '#1c2236', 800), T('건물 안으로', 0.58 * w, 0.43 * h, 0.17 * w, 0.2 * h, '#1c2236', 700), T('들어 오세요', 0.58 * w, 0.68 * h, 0.17 * w, 0.2 * h, '#1c2236', 700),
        Circ(0.875 * w, 0.42 * h, 0.36 * h, '#e8343a'), Circ(0.875 * w, 0.42 * h, 0.3 * h, '#ffffff'), T('약', 0.875 * w - 0.25 * h, 0.17 * h, 0.5 * h, 0.5 * h, '#e8343a', 900)]}, lit='internal', d=0.15))
S.append(sign('B10-02', A + '273,449,430,516', 'panel', '← 약 (yellow panel, red arrow, red 약 circle)', '← 약',
    lambda w, h: {'bg': '#ffd400', 'items': [Icon('arrow-l', 0.04 * w, 0.06 * h, min(0.5 * w, 0.88 * h), '#d8262c'), Circ(0.76 * w, 0.5 * h, 0.4 * h, '#d8262c'), T('약', 0.76 * w - 0.28 * h, 0.22 * h, 0.56 * h, 0.56 * h, '#ffffff', 900)]}))
S.append(sign('B10-03', A + '1116,334,1361,596', 'panel', '양재성모 안과 (black panel, logo plate, yellow/white letters, 4F 접수·진료 B1 수술센터, T.02-…)', '양재성무 안과',
    lambda w, h: {'bg': '#1d1d1f', 'items': [Rect(0.3 * w, 0.04 * h, 0.4 * w, 0.14 * h, '#d0d0cc', 0.02), Rect(0.36 * w, 0.07 * h, 0.28 * w, 0.08 * h, '#1d1d1f'),
        T('양재', 0.08 * w, 0.22 * h, 0.4 * w, 0.17 * h, '#f5c400', 800), T('성무', 0.5 * w, 0.22 * h, 0.42 * w, 0.17 * h, '#ffffff', 800), T('안과', 0.06 * w, 0.4 * h, 0.88 * w, 0.32 * h, '#f5c400', 900),
        Poly([[0.06 * w, 0.76 * h], [0.12 * w, 0.82 * h], [0.06 * w, 0.88 * h]], '#f5c400'), T('4F 접수·진료  B1 수술센터', 0.18 * w, 0.75 * h, 0.76 * w, 0.08 * h, '#ffffff', 600),
        T('T.02-3463-75OO', 0.18 * w, 0.86 * h, 0.76 * w, 0.1 * h, '#ffffff', 800)]}, note='phone digits altered'))
S.append(sign('B10-04', A + '270,0,903,160', 'window', '2F window film: navy, ear-wave icon, 이명·난청 (white)', '이명·난청',
    lambda w, h: {'bg': '#25366b', 'items': [Circ(0.12 * w, 0.5 * h, 0.32 * h, '#ffffff', ring=0.05 * h), Poly([[0.02 * w, 0.52 * h], [0.06 * w, 0.52 * h], [0.08 * w, 0.3 * h], [0.1 * w, 0.72 * h], [0.12 * w, 0.52 * h], [0.2 * w, 0.52 * h], [0.2 * w, 0.56 * h], [0.02 * w, 0.56 * h]], '#ffffff'),
        T('이명·난청', 0.25 * w, 0.12 * h, 0.7 * w, 0.76 * h, '#ffffff', 800)]}, conf='med', occl='top edge above the frame; generic medical words kept'))
S.append(sign('B10-05', B + '725,0,1400,184', 'window', '2F window film: grey-white with huge navy 이비인후과 (cut by frame)', '이비인후과',
    lambda w, h: {'bg': '#e6e8ee', 'items': [T('이비인후과', 0.0, 0.0, w, h, '#2a3a78', 900)]}, conf='med', occl='only part in frame: extent from two views'))
S.append(sign('B10-06', B + '221,289,719,440', 'box', '양재성모안과의원 (black lightbox, gold border, ← logo, 4층 접수·진료 B1 수술센터 02-…)', '양재성무안과의원',
    lambda w, h: {'bg': '#1d1d1f', 'border': {'w': 0.07, 'c': '#e5b81e'}, 'items': [Circ(0.06 * w, 0.42 * h, 0.17 * h, '#ffffff'), Icon('arrow-l', 0.04 * w, 0.32 * h, 0.2 * h, '#1d1d1f'),
        Rect(0.11 * w, 0.24 * h, 0.08 * w, 0.34 * h, '#c8c8c4', 0.02),
        T('양재성무', 0.21 * w, 0.14 * h, 0.36 * w, 0.48 * h, '#f5c400', 800), T('안과', 0.58 * w, 0.14 * h, 0.22 * w, 0.48 * h, '#ffffff', 900), T('의원', 0.82 * w, 0.18 * h, 0.08 * w, 0.4 * h, '#ffffff', 700, vertical=True),
        T('4층 접수·진료   B1 수술센터   02-3463-75OO', 0.2 * w, 0.68 * h, 0.7 * w, 0.18 * h, '#ffffff', 600)]}, lit='internal', d=0.2, conf='med'))
S.append(sign('B10-07', B + '347,440,531,848', 'panel', '양재성모 안과 (tall black entrance board, yellow letters, directions, phone)', '양재성무 안과',
    lambda w, h: {'bg': '#1d1d1f', 'border': {'w': 0.04, 'c': '#3a3a3a'}, 'items': [T('양재성무', 0.1 * w, 0.04 * h, 0.8 * w, 0.12 * h, '#f5c400', 800), T('안과', 0.08 * w, 0.17 * h, 0.84 * w, 0.24 * h, '#f5c400', 900),
        T('4F 접수·진료  B1 수술센터', 0.08 * w, 0.48 * h, 0.84 * w, 0.06 * h, '#ffffff', 600), Rect(0.06 * w, 0.58 * h, 0.88 * w, 0.2 * h, '#2a2a2c')] + lines(0.12 * w, 0.61 * h, 0.76 * w, 0.14 * h, 2, '#f5c400')
        + [T('T.02-3463-75OO', 0.1 * w, 0.84 * h, 0.8 * w, 0.1 * h, '#ffffff', 800)]}, conf='med'))
S.append(sign('B10-08', B + '725,221,1400,393', 'box', 'CU fascia: purple band, green speech bubble "Nice to", white CU letters (cut by frame on the right)', 'Nice to CV',
    lambda w, h: {'bg': '#5b3aa6', 'items': [Rect(0.02 * w, 0.24 * h, 0.22 * w, 0.42 * h, '#9ed12b', 0.2 * h), T('Nice to', 0.04 * w, 0.28 * h, 0.18 * w, 0.32 * h, '#3b2a7a', 800),
        T('CV', 0.27 * w, 0.06 * h, 0.22 * w, 0.84 * h, '#ffffff', 900), Rect(0.55 * w, 0.24 * h, 0.45 * w, 0.42 * h, '#9ed12b', 0.2 * h)]}, lit='internal', d=0.2, conf='med', occl='right end outside the frame'))
write('B10', S)
