"""B33 세원빌딩 (dark granite tower, 강남대로37길) — parody signs."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import Greek, T, Rect, Circ, Icon, Poly, lines, sign, write
P = 'F1-ground-1-d9AWsd1Z.jpg@'
F = 'F7-ground-0-2PQUunwl.jpg@'
S = []
S.append(sign('B33-01', P + '830,363,1165,447', 'channel', '세원빌딩 (white letters on the granite parking pillar)', '세웜빌딩',
    lambda w, h: {'bg': None, 'items': [T('세웜빌딩', 0, 0.05 * h, w, 0.9 * h, '#f0f0f0', 600, track=0.3)]}, conf='high', sides='#9a9a9a', note='building name altered by one stroke'))
S.append(sign('B33-02', P + '942,237,984,279', 'channel', 'P (white letter above the building name, parking)', 'P', lambda w, h: {'bg': None, 'items': [T('P', 0, 0, w, h, '#f0f0f0', 700)]}, conf='high'))
S.append(sign('B33-03', F + '832,448,907,466', 'channel', '세원빌딩 (small white letters over the 강남대로37길 entrance)', '세웜빌딩',
    lambda w, h: {'bg': None, 'items': [T('세웜빌딩', 0, 0.05 * h, w, 0.9 * h, '#f0f0f0', 600, track=0.2)]}, conf='med', fix={'y': 2.83, 'ground': 55.5}, note='38 m view; y re-referenced to the 강남대로 sidewalk (pano 2PQUunwl ground 55.5, pool base 56.83 is the higher lane behind)'))
FL = [('17', '13'), ('16', '15'), ('15', '14'), ('12', '12'), ('11', '10'), ('9', '8'), ('7', '5'), ('3', '4'), ('B1', '1')]
NM = ['양재회계', '세무상담', '디자인랩', '법무사무소', '건축사무소', '컨설팅', '하클로', '의원', '학원', '(주)세원', '(주)도담', '스튜디오', '(주)한결', '양재무역', '연구소', '에듀', '우리은헹', '우리은헹']
S.append(sign('B33-04', F + '649,142,781,412', 'directory', 'tenant directory: 9 rows × 2 dark-grey plates (floor number + white company names) in the recess left of the curtain wall', '입주사 안내',
    lambda w, h: {'bg': '#1e2024', 'items': sum([[Rect(0.0, i * h / 9 + 0.012 * h, w, h / 9 - 0.024 * h, '#4a4e56'), Rect(0.5 * w, i * h / 9 + 0.02 * h, 0.006 * w, h / 9 - 0.04 * h, '#c8c8c8'),
        Greek(0.02 * w, i * h / 9 + 0.035 * h, 0.05 * w, 0.04 * h, '#f2f2f2', seed=4 * i), Greek(0.1 * w, i * h / 9 + 0.035 * h, 0.3 * w, 0.04 * h, '#f2f2f2', seed=4 * i + 1),
        Greek(0.53 * w, i * h / 9 + 0.035 * h, 0.05 * w, 0.04 * h, '#f2f2f2', seed=4 * i + 2), Greek(0.61 * w, i * h / 9 + 0.035 * h, 0.3 * w, 0.04 * h, '#f2f2f2', seed=4 * i + 3)] for i in range(9)], [])},
    conf='med', fix={'y': 3.89, 'ground': 55.5}, note='y re-referenced to the 강남대로 sidewalk (55.5); floor numbers and company names unreadable at 38 m → greeked, plate layout real'))
S.append(sign('B33-05', 'F2-ground-0-AaoCrOfy.jpg@391,559,838,838', 'panel', '우리은행 WOORI BANK 양재역지점 freestanding blue board (후측 계단을 이용해주세요 ↘)', '우리은헹 WOORY BANK',
    lambda w, h: {'bg': '#1f5ab4', 'items': [Circ(0.08 * w, 0.25 * h, 0.12 * h, '#ffffff'), T('우리은헹', 0.16 * w, 0.08 * h, 0.4 * w, 0.32 * h, '#ffffff', 800), T('WOORY BANK', 0.58 * w, 0.12 * h, 0.38 * w, 0.24 * h, '#ffffff', 800),
        T('양재역지점', 0.6 * w, 0.38 * h, 0.3 * w, 0.14 * h, '#ffffff', 600), Rect(0.0, 0.6 * h, w, 0.32 * h, '#123a7a'), T('후측 계단을 이용해주세요!', 0.05 * w, 0.64 * h, 0.75 * w, 0.24 * h, '#f5d84a', 800)]},
    conf='med', fix={'skip': True}, note='HELD: stands on the ground in front of the wall (bottom at −0.2 m) → street-object, not a facade sign'))
write('B33', S)
