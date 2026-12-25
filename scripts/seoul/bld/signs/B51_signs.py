"""B51 서초구청 / 서초구의회 (Seocho-gu office, beige tile) — public institution signs (names kept, like B06's public facility sign),
plus the 신한은행 서초구청지점 branch signs (bank brand altered). The 무인민원발급창구 kiosks are freestanding (street objects)."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
U = 'F7-upper-3-mhNzP0oY.jpg@'
S = []
S.append(sign('B51-01', U + '555,360,730,385', 'channel', '서초구청 + district emblem (dark grey letters on the parapet band, top of the tower)', '서초구청',
    lambda w, h: {'bg': None, 'items': [Rect(0.0, 0.25 * h, 0.12 * w, 0.6 * h, '#3a3c40'), T('서 초 구 청', 0.16 * w, 0.05 * h, 0.84 * w, 0.9 * h, '#3a3c40', 800)]},
    conf='med', note='public institution name kept; 46 m at 51° — size uncertain (w/h from one oblique view)'))
S.append(sign('B51-02', U + '840,360,1035,385', 'channel', '서초구의회 + emblem (dark grey letters on the parapet band)', '서초구의회',
    lambda w, h: {'bg': None, 'items': [*Petals(max(0.06 * w, 0.42 * h), 0.5 * h, 0.4 * h, 6, '#3a3c40', rot=-90, width=0.8), Circ(max(0.06 * w, 0.42 * h), 0.5 * h, 0.12 * h, '#5a5c60'), T('서 초 구 의 회', 0.14 * w, 0.05 * h, 0.86 * w, 0.9 * h, '#3a3c40', 800)]},
    conf='med', note='public institution name kept; size uncertain as B51-01'))
S.append(sign('B51-03', 'F7-ground-1-cVzsGak6.jpg@345,215,545,275', 'channel', 'OK 민원센터 (cream letters on the navy entrance canopy fascia)', 'OK 민원센터',
    lambda w, h: {'bg': None, 'items': [T('OK', 0.0, 0.05 * h, 0.26 * w, 0.9 * h, '#efe8d0', 900), T('민원센터', 0.3 * w, 0.05 * h, 0.7 * w, 0.9 * h, '#efe8d0', 800)]},
    conf='med', note='public service name kept; sits on the canopy front (~2 m out from the wall) so the wall-plane height/size are high — place on the canopy fascia'))
S.append(sign('B51-04', 'F0-ground-1-38ATS1wH.jpg@437,227,652,305', 'box', '신한은행 (blue light box, white S-emblem circle + white letters)', '신환은행',
    lambda w, h: {'bg': '#2a5ad0', 'border': {'w': 0.03, 'c': '#e8e8e8'}, 'items': [Circ(0.15 * w, 0.48 * h, 0.32 * h, '#ffffff'), T('S', 0.1 * w, 0.22 * h, 0.1 * w, 0.52 * h, '#2a5ad0', 900, font='serif'),
        T('신환은행', 0.3 * w, 0.18 * h, 0.64 * w, 0.6 * h, '#ffffff', 800)]}, lit='internal', conf='high', note='bank brand altered'))
S.append(sign('B51-05', 'F0-ground-1-38ATS1wH.jpg@532,316,645,377', 'panel', '신한은행 서초구청지점 (navy plate, white emblem + letters) over the ATM door', '신환은행 서초구청지점',
    lambda w, h: {'bg': '#1e3a8a', 'items': [Circ(0.12 * w, 0.32 * h, 0.2 * h, '#ffffff'), Arc(0.12 * w, 0.25 * h, 0.09 * h, 0.04 * h, 90, 330, '#1d2a6e'), Arc(0.12 * w, 0.39 * h, 0.09 * h, 0.04 * h, 270, 510, '#1d2a6e'), T('신환은행', 0.26 * w, 0.12 * h, 0.7 * w, 0.4 * h, '#ffffff', 800), T('서초구청지점', 0.26 * w, 0.6 * h, 0.66 * w, 0.28 * h, '#e8e8f8', 600)]}, conf='high'))
write('B51', S)
