"""B15 메디칼빌딩 (granite + blue glass, 강남대로 corner) — parody signs. Face 320° (side lane): 스시썸 shop + 메디칼빌딩 plate.
The 양재치킨 orange cube sign, TERRA hexagon and 생맥주&치킨 panel stand in FRONT of the corner pier (rays land off the face,
s < 0) → HELD until a second view fixes their depth. The upper corner stack (법무사무소, 공증, 스시썸 …, 6 bands) is only seen
from below at 60°+ → queued for a frontal capture."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
A = 'F3-ground-1-9-hJqhAX.jpg@'
C = 'F3-ground-1-wcI3tJVj.jpg@'
HOLD = 'HELD: stands in front of the corner pier (ray lands off the face) — needs a 2nd view for depth'
S = []
S.append(sign('B15-01', A + '395,445,640,530', 'channel', '스시썸 + sushi-bowl icon (white letters on the dark timber fascia)', '스시쌈',
    lambda w, h: {'bg': None, 'items': [T('스시쌈', 0, 0.05 * h, 0.72 * w, 0.9 * h, '#f4f4f4', 800), Ell(0.86 * w, 0.5 * h, 0.12 * w, 0.42 * h, '#f4f4f4', a0=0, a1=180), Ell(0.86 * w, 0.5 * h, 0.12 * w, 0.08 * h, '#3a3a3a'), Ell(0.85 * w, 0.42 * h, 0.09 * w, 0.14 * h, '#e8a090', rot=-15), Ell(0.85 * w, 0.42 * h, 0.05 * w, 0.06 * h, '#f4f4f4', rot=-15), Arc(0.86 * w, 0.22 * h, 0.16 * h, 0.05 * h, 160, 380, '#f4f4f4'), Arc(0.92 * w, 0.12 * h, 0.1 * h, 0.04 * h, 180, 400, '#f4f4f4')]}, lit='internal', conf='high', fix={'s': 0.409, 'posConf': 'multi-view'}, views=[{'src': 'locate', 'panos': ['9-hJqhAX', 'pmTbuu_5']}],
    note='left edge located from 2 views (u 4.96 m, heights agree ±0.06 m); the real wall is ~0.9 m behind the footprint face'))
S.append(sign('B15-02', A + '528,552,705,575', 'channel', '스시 / 스시미 / 사케 579-0770 (small white letters under the name)', '스시 / 사시미 / 사케 579-07OO',
    lambda w, h: {'bg': None, 'items': [T('스시 / 사시미 / 사케  579-07OO', 0, 0.05 * h, w, 0.9 * h, '#f0f0f0', 600)]}, conf='med', fix={'s': 0.459}, note='shifted with B15-01 (same fascia)'))
S.append(sign('B15-03', A + '1015,365,1310,465', 'panel', '메디칼빌딩 (blue letters on a grey-white plate over the side entrance)', '메디컬빌딩',
    lambda w, h: {'bg': '#d8dce0', 'items': [T('메디컬빌딩', 0.04 * w, 0.1 * h, 0.92 * w, 0.8 * h, '#2a4ab0', 800)]}, conf='high', note='hangs under the entrance soffit'))
S.append(sign('B15-04', C + '905,400,1140,740', 'box', '양재치킨 corner cube (orange box, white/pink script + chef-chicken mascot, T. 579-42…)', '양재치킨',
    lambda w, h: {'bg': '#f06a2a', 'items': [Circ(0.18 * w, 0.22 * h, 0.12 * h, '#f2f2f2'), T('양재', 0.05 * w, 0.32 * h, 0.4 * w, 0.22 * h, '#f2e8f0', 800, font='serif'), T('치킨', 0.42 * w, 0.22 * h, 0.55 * w, 0.32 * h, '#f2e8f0', 900, font='serif'),
        T('T. 579-42OO', 0.05 * w, 0.88 * h, 0.4 * w, 0.08 * h, '#ffffff', 600)]}, lit='internal', conf='med', fix={'skip': True}, note=HOLD + '; cube has a second face with the same design'))
S.append(sign('B15-05', C + '628,605,745,705', 'panel', 'TERRA beer hexagon sign (black/white/orange)', 'TEPRA',
    lambda w, h: {'bg': None, 'items': [Poly([(0.0, 0.2 * h), (w, 0.2 * h), (0.5 * w, h)], '#2a2a2a'), T('TEPRA', 0.1 * w, 0.24 * h, 0.8 * w, 0.3 * h, '#f2f2f2', 900)]}, conf='med', fix={'skip': True}, note=HOLD))
S.append(sign('B15-06', C + '940,625,1100,860', 'panel', '생맥주&치킨 / 맥주 white vertical panel (dark letters)', '생맥주&치킨',
    lambda w, h: {'bg': '#f2f2f2', 'items': [T('생맥주&치킨', 0.05 * w, 0.04 * h, 0.9 * w, 0.12 * h, '#2a2a2a', 700), T('맥', 0.2 * w, 0.25 * h, 0.5 * w, 0.35 * h, '#1a1a1a', 900), T('주', 0.2 * w, 0.62 * h, 0.5 * w, 0.35 * h, '#1a1a1a', 900)]},
    conf='low', fix={'skip': True}, note=HOLD + '; bottom out of frame'))
B = 'signs/B12/cap/F2-ground-0-pmTbuu_5.jpg@'
S.append(sign('B15-07', B + '64,168,661,279', 'channel', '(메)디컬빌딩 (gold 3D letters, one per diamond-cut granite panel, over the side entrance)', '메디칼빌딩',
    lambda w, h: {'bg': None, 'items': [T(t, i * 0.2 * w + 0.03 * w, 0.05 * h, 0.14 * w, 0.9 * h, '#c8a850', 800) for i, t in enumerate('메디칼빌딩')]},
    conf='med', sides='#8a7030', note='first glyph out of frame; seen from B12 capture pmTbuu_5'))
S.append(sign('B15-08', B + '811,100,900,246', 'blade', 'Kloud-style beer oval (cream oval, gold band) projecting by the 스시썸 fascia', 'Kroud',
    lambda w, h: {'bg': '#efe8d8', 'radius': 0.5 * w, 'items': [Rect(0.0, 0.35 * h, w, 0.3 * h, '#c8a050'), T('Kroud', 0.1 * w, 0.38 * h, 0.8 * w, 0.24 * h, '#3a2a20', 800, font='serif')]},
    conf='med', note='projecting oval, double-sided; bracket offset ~0.15 m'))
write('B15', S)
