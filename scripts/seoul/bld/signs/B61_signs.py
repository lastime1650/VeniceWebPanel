"""B61 LENID (르니드, new residential tower, 강남대로37길) — parody signs. Parking entrance face 231° carries OUT / P 제한높이 2.3m / IN
channel letters and a blue P plate. The LENID granite cube by 강남대로 is a freestanding monolith (street object, HELD).
The pink 입주 축하 banners (2026-07) are temporary → not recorded as signs."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
P = 'F8-ground-0-iSAhStkE.jpg@'
S = []
S.append(sign('B61-01', P + '362,500,425,535', 'channel', 'OUT (red circle-minus + red caps) left of the parking opening', 'OUT',
    lambda w, h: {'bg': None, 'items': [Circ(0.15 * w, 0.5 * h, 0.42 * h, '#d8202a'), Rect(0.08 * w, 0.44 * h, 0.14 * w, 0.12 * h, '#ffffff'), T('OUT', 0.32 * w, 0.05 * h, 0.66 * w, 0.9 * h, '#d8202a', 800)]}, lit='internal', conf='high'))
S.append(sign('B61-02', P + '510,440,600,540', 'channel', 'P + 제한높이 2.3m (white letters on the granite above the opening)', 'P 제한높이 2.3m',
    lambda w, h: {'bg': None, 'items': [T('P', 0.3 * w, 0.0, 0.4 * w, 0.68 * h, '#f2f2f2', 800), T('제한높이 2.3m', 0.0, 0.76 * h, w, 0.22 * h, '#f2f2f2', 700)]}, conf='high', note='clearance kept (safety info)'))
S.append(sign('B61-03', P + '765,485,855,535', 'channel', 'IN (white caps + green circle with white chevron)', 'IN',
    lambda w, h: {'bg': None, 'items': [T('IN', 0.0, 0.05 * h, 0.5 * w, 0.9 * h, '#f2f2f2', 800), Circ(0.75 * w, 0.5 * h, 0.45 * h, '#2ab04a'), T('∨', 0.62 * w, 0.1 * h, 0.26 * w, 0.8 * h, '#ffffff', 900)]}, lit='internal', conf='high'))
S.append(sign('B61-04', P + '1145,655,1258,765', 'panel', 'blue P plate (white border) on the granite right of the opening', 'P',
    lambda w, h: {'bg': '#1f5ab4', 'border': {'w': 0.06, 'c': '#ffffff'}, 'items': [T('P', 0.2 * w, 0.1 * h, 0.6 * w, 0.8 * h, '#ffffff', 800)]}, conf='high', note='standard parking plate'))
S.append(sign('B61-05', P + '1148,795,1285,860', 'panel', '장애인 주차장 안내표지판 (purple plate, white text) below the P plate', '장애인 주차장 안내표지판',
    lambda w, h: {'bg': '#4a3a8a', 'items': [T('장애인 주차장 안내표지판', 0.05 * w, 0.06 * h, 0.9 * w, 0.3 * h, '#ffffff', 700), T('Disabled Parking Lot', 0.15 * w, 0.4 * h, 0.7 * w, 0.18 * h, '#ffffff', 500)]},
    conf='med', occl='lower part out of frame', note='public notice, text kept'))
S.append(sign('B61-06', P + '335,610,485,700', 'panel', '주차장 이용안내 (navy/white fee board inside the entrance recess)', '주차장 이용안내',
    lambda w, h: {'bg': '#1e2a5e', 'items': [T('P 주차장 이용안내', 0.04 * w, 0.05 * h, 0.6 * w, 0.18 * h, '#ffffff', 700), Rect(0.04 * w, 0.3 * h, 0.92 * w, 0.3 * h, '#f2f2f2')] + lines(0.04 * w, 0.66 * h, 0.9 * w, 0.3 * h, 3, '#d8d8e8')},
    conf='low', fix={'skip': True}, note='HELD: on the side wall inside the parking recess, not on the facade plane'))
write('B61', S)
