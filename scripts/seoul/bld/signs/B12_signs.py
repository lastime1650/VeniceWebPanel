"""B12 연우빌딩 (beige stone + red-brick base, 강남대로 face 232°) — parody signs. base = the raised forecourt level of the capture
pano (56.9; footprint pool 54.68 is the street below). Corner floor stack: grey floor plates (6F/5F/4F/치과) on the corner column
+ coloured name plates on the 강남대로 face. The grey plates sit on the corner return (rays miss) → HELD. B12's face 52° is hidden
behind B15 (메디컬빌딩), whose signs the F2 shots show (recorded with B15)."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
U = 'F0-upper-0-tZhSbABA.jpg@'
G = 'F0-ground-0-tZhSbABA.jpg@'
S = []
S.append(sign('B12-01', U + '478,435,580,470', 'channel', '연우빌딩 (dark grey letters on the stone, top floor)', '연유빌딩',
    lambda w, h: {'bg': None, 'items': [T('연유빌딩', 0, 0.05 * h, w, 0.9 * h, '#4a4a4a', 700, font='serif')]}, conf='med', note='oblique 47°'))
S.append(sign('B12-02', U + '505,580,610,612', 'panel', '6F yellow plate: 형사전문 · 가사전문 (law office)', '형사전문 · 가사전문',
    lambda w, h: {'bg': '#f0c820', 'items': [T('형사전문 · 가사전문', 0.05 * w, 0.15 * h, 0.75 * w, 0.7 * h, '#2a2a2a', 800), T('법률', 0.83 * w, 0.3 * h, 0.14 * w, 0.4 * h, '#2a2a2a', 600)]}, conf='med'))
S.append(sign('B12-03', U + '500,645,605,675', 'panel', '5F yellow plate: 우진한의원 578-7533', '유진한의원 578-75OO',
    lambda w, h: {'bg': '#f0c820', 'items': [T('유진한의원  578-75OO', 0.05 * w, 0.2 * h, 0.9 * w, 0.6 * h, '#2a2a2a', 700)]}, conf='med'))
S.append(sign('B12-04', U + '488,717,600,745', 'panel', '4F blue plate: 보인당 566-3241 (white text, red dot)', '보신당 566-32OO',
    lambda w, h: {'bg': '#2a4ab0', 'items': [T('보신당', 0.04 * w, 0.12 * h, 0.4 * w, 0.76 * h, '#ffffff', 800), Circ(0.47 * w, 0.5 * h, 0.12 * h, '#e03a3a'), T('566-32OO', 0.52 * w, 0.15 * h, 0.45 * w, 0.7 * h, '#ffffff', 800)]}, conf='med'))
S.append(sign('B12-05', G + '237,132,485,195', 'panel', '닥터홍바른치과의원 (yellow plate, dark letters, blue/green cross logo)', '닥터서바른치과의원',
    lambda w, h: {'bg': '#f0c820', 'items': [Rect(0.03 * w, 0.2 * h, 0.08 * w, 0.6 * h, '#3a8ab0'), T('닥터서바른치과의원', 0.14 * w, 0.12 * h, 0.83 * w, 0.76 * h, '#2a2a2a', 800)]}, conf='high'))
S.append(sign('B12-06', G + '540,35,610,195', 'window', 'window film 치과 (big light-blue vertical letters on the 2F glass)', '치과',
    lambda w, h: {'bg': None, 'items': [T('치', 0.05 * w, 0.02 * h, 0.9 * w, 0.45 * h, '#9ad0e0', 900), T('과', 0.05 * w, 0.52 * h, 0.9 * w, 0.45 * h, '#9ad0e0', 900)]}, conf='high'))
S.append(sign('B12-07', G + '965,0,1230,165', 'window', 'window film: 임플란트 / 치아미백 / 라미네이트 (light-blue letters on 2F glass)', '임플란트 치아미백 라미네이트',
    lambda w, h: {'bg': None, 'items': [T('교정 · 충치', 0.02 * w, 0.02 * h, 0.66 * w, 0.2 * h, '#9ad0e0', 700), T('임플란트', 0.02 * w, 0.34 * h, 0.66 * w, 0.26 * h, '#9ad0e0', 800), T('치아미백', 0.02 * w, 0.68 * h, 0.66 * w, 0.26 * h, '#9ad0e0', 800),
        T('라', 0.74 * w, 0.02 * h, 0.22 * w, 0.22 * h, '#9ad0e0', 800), T('미', 0.74 * w, 0.26 * h, 0.22 * w, 0.22 * h, '#9ad0e0', 800), T('네', 0.74 * w, 0.5 * h, 0.22 * w, 0.22 * h, '#9ad0e0', 800), T('이', 0.74 * w, 0.74 * h, 0.22 * w, 0.22 * h, '#9ad0e0', 800)]},
    conf='med', occl='top line cut by the frame (parody words)'))
S.append(sign('B12-08', G + '560,420,865,445', 'banner', 'ROSTRA COFFEE (white caps on the dark awning valance)', 'ROSTRO COFFEE',
    lambda w, h: {'bg': '#3a3c40', 'items': [T('ROSTRO COFFEE', 0.2 * w, 0.1 * h, 0.6 * w, 0.8 * h, '#f2f2f2', 700)]}, conf='high', note='printed on the awning valance (awning ~0.8 m deep)'))
S.append(sign('B12-09', G + '975,412,1225,437', 'banner', '로스트라 커피 (white letters on the second awning valance)', '로스트로 커피',
    lambda w, h: {'bg': '#3a3c40', 'items': [T('로스트로 커피', 0.25 * w, 0.1 * h, 0.5 * w, 0.8 * h, '#f2f2f2', 700)]}, conf='high'))
S.append(sign('B12-10', G + '100,140,235,205', 'channel', '치과 (big yellow letters on the dark-grey corner plate)', '치과',
    lambda w, h: {'bg': '#4a4c50', 'items': [T('치 과', 0.05 * w, 0.08 * h, 0.9 * w, 0.84 * h, '#f0c820', 900)]}, conf='med', fix={'skip': True},
    note='HELD: on the corner column return with the 6F/5F/4F grey plates (법률사무소 6F, 우진한의원 5F, 寶仁堂 4F) — rays miss the face; place with the corner column'))
write('B12', S)
