"""B13 (金井 building: 남부순환로 north face 351° with SUBWAY / LIST, 남부순환로350길 face 238° with the 金井 canopy) — parody signs.
Shots: 7nqDv-_N (face 351), vrd8sIua (face 238), NkbJXdPn (350길 side, oblique)."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
N0 = 'F4-ground-0-7nqDv-_N.jpg@'
N1 = 'F4-ground-1-7nqDv-_N.jpg@'
W0 = 'F0-ground-0-vrd8sIua.jpg@'
U1 = 'F1-upper-1-NkbJXdPn.jpg@'
G1 = 'F1-ground-0-NkbJXdPn.jpg@'
S = []
S.append(sign('B13-01', N0 + '376,200,640,296', 'channel', 'SUBWAY (yellow SUB + white WAY with arrows) on the green-painted shopfront', 'SUBWEY',
    lambda w, h: {'bg': None, 'items': [T('SUB', 0.0, 0.1 * h, 0.42 * w, 0.8 * h, '#f5c81e', 900, italic=0.12), T('WEY', 0.42 * w, 0.1 * h, 0.48 * w, 0.8 * h, '#ffffff', 900, italic=0.12),
        Poly([[0.9 * w, 0.15 * h], [1.0 * w, 0.02 * h], [0.97 * w, 0.3 * h]], '#ffffff')]}, lit='internal', conf='high',
    note='shopfront surround painted bright green (#2fb54a) — a facade paint zone for the building model, not part of the sign'))
S.append(sign('B13-02', N0 + '460,0,780,60', 'panel', '서울준 재활의학과 (blue band with round crest, white letters, 3F) — top cut', '서울춘 재활의학과',
    lambda w, h: {'bg': '#2a4fa8', 'items': [*Crest(max(0.06 * w, 0.4 * h), 0.5 * h, 0.35 * h, '#ffffff', '#ffffff'), T('서울춘', 0.13 * w, 0.12 * h, 0.28 * w, 0.76 * h, '#ffffff', 800), T('재활의학과', 0.44 * w, 0.12 * h, 0.52 * w, 0.76 * h, '#ffffff', 800)]},
    conf='med', occl='top of the band cut by the frame'))
S.append(sign('B13-03', N1 + '10,130,370,240', 'channel', 'LIST (white/silver spaced caps on the dark grey portal)', 'LYST',
    lambda w, h: {'bg': None, 'items': [T('L Y S T', 0, 0.05 * h, w, 0.9 * h, '#f2f2f2', 600, font='serif', track=0.3)]}, conf='high', sides='#9a9a9a',
    note='dark grey portal frame (#58585c) is facade cladding of the shop'))
S.append(sign('B13-04', N0 + '956,344,1060,360', 'channel', '리스트 양재직영점 (small white letters on the portal, left of the window)', '리스타 양재직영점',
    lambda w, h: {'bg': None, 'items': [T('리스타 양재직영점', 0, 0.05 * h, w, 0.9 * h, '#eeeeee', 500)]}, conf='med'))
S.append(sign('B13-05', N1 + '960,320,1100,360', 'channel', '金井 (gold letters on the entrance fascia, 남부순환로 side)', '金泉',
    lambda w, h: {'bg': None, 'items': [T('金 泉', 0, 0.05 * h, w, 0.9 * h, '#c9a24a', 700, font='serif')]}, conf='med', note='building name; second character changed (井→泉)'))
S.append(sign('B13-06', W0 + '724,371,827,410', 'channel', '金井 (gold letters on the dark granite entrance canopy, 350길 side)', '金泉',
    lambda w, h: {'bg': None, 'items': [T('金 泉', 0, 0.05 * h, w, 0.9 * h, '#c9a24a', 700, font='serif')]}, conf='high'))
S.append(sign('B13-07', U1 + '180,484,400,630', 'blade', 'SEJUNG LLC (blue box sign on top of the curved glass entrance canopy, white caps)', 'SEJANG LLC',
    lambda w, h: {'bg': '#1f4f9a', 'items': [T('SEJANG LLC', 0.05 * w, 0.2 * h, 0.9 * w, 0.6 * h, '#ffffff', 700)]}, conf='low', fix={'skip': True},
    note='HELD: sits on the glass canopy roof at an angle; one oblique view (62°) — needs a second view and the canopy geometry'))
S.append(sign('B13-08', G1 + '880,60,1400,580', 'directory', '타임스페이스 TIMESPACE 지하 2층 board (green header, white room buttons) + yellow 현위치 임대 banner', '타임스페이즈 TIMESPAZE',
    lambda w, h: {'bg': '#f2f2ee', 'items': [Rect(0, 0, w, 0.22 * h, '#2e6b52'), T('타임스페이즈 TIMESPAZE', 0.05 * w, 0.03 * h, 0.7 * w, 0.14 * h, '#ffffff', 700), T('지하 2층', 0.76 * w, 0.04 * h, 0.2 * w, 0.13 * h, '#f5d84a', 800)]
        + lines(0.08 * w, 0.26 * h, 0.84 * w, 0.22 * h, 3, '#2e6b52', readable=True, words=['세미나 · 미팅룸 · 파티룸', '스튜디오 · 공간대여', '예약 문의 02-57O-OOOO'])
        + [Rect(0, 0.52 * h, w, 0.48 * h, '#f5e05a'), T('현위치 임대', 0.05 * w, 0.58 * h, 0.6 * w, 0.2 * h, '#d8302a', 800), T('(지하1층, 52평)', 0.05 * w, 0.82 * h, 0.5 * w, 0.13 * h, '#2a2a2a', 600)]},
    conf='low', fix={'skip': True}, note='HELD: board faces the camera but the ray meets the 149° face at 64° (w 16 m nonsense) → it stands on a part the footprint lacks; needs a second view'))
write('B13', S)
