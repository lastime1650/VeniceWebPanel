"""B67 신방빌딩 (glass office, 남부순환로 face 170° + 347길 side face 260°) — parody signs: THE CAFE (더카페 신방) on the purple fascia,
신방빌딩 name plate over the side entrance, parking plates. 정통일식 新수사 sits on the purple canopy over the parking bay (out from
the face) → HELD for the canopy model."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
A = 'F0-ground-1-KXYOoq70.jpg@'
B = 'F1-ground-1-w0z9hjsa.jpg@'
S = []
S.append(sign('B67-01', A + '773,100,1370,215', 'box', 'THE CAFE 더 카페 SheenBang (white THE + orange CAFE caps, small white/orange Korean, on a slate-blue box above the purple fascia)', 'THE CAFÉ 더 카페 ShinBang',
    lambda w, h: {'bg': '#4a4e72', 'items': [T('THE', 0.08 * w, 0.2 * h, 0.2 * w, 0.65 * h, '#f2f2f2', 900), T('CAFÉ', 0.32 * w, 0.08 * h, 0.32 * w, 0.82 * h, '#f08a2a', 900),
        T('더 카페', 0.72 * w, 0.12 * h, 0.2 * w, 0.32 * h, '#f2f2f2', 600), T('ShinBang', 0.71 * w, 0.5 * h, 0.22 * w, 0.26 * h, '#f2f2f2', 600)]}, lit='internal', conf='high'))
S.append(sign('B67-02', B + '930,470,1175,505', 'channel', '신방빌딩 (gold letters on a light-grey plate over the side entrance)', '신빙빌딩',
    lambda w, h: {'bg': '#c8c8c0', 'items': [T('신 빙 빌 딩', 0.06 * w, 0.08 * h, 0.88 * w, 0.84 * h, '#b8902a', 800)]}, conf='high', note='building name altered by one stroke'))
S.append(sign('B67-03', B + '1100,350,1180,410', 'channel', 'THE CAFE (small white letters on the dark side panel)', 'THE CAFÉ',
    lambda w, h: {'bg': None, 'items': [T('THE', 0.0, 0.05 * h, 0.4 * w, 0.4 * h, '#f2f2f2', 800), T('CAFÉ', 0.0, 0.5 * h, w, 0.45 * h, '#f2f2f2', 800)]}, conf='med', note='letters set at a slant (rotated ~20°)'))
S.append(sign('B67-04', B + '810,565,870,615', 'panel', '장애인 전용 주차구역 plate (blue, white P + wheelchair)', '장애인 전용 주차구역',
    lambda w, h: {'bg': '#2a4ab0', 'items': [T('장애인 전용 주차구역', 0.05 * w, 0.04 * h, 0.9 * w, 0.18 * h, '#ffffff', 600), T('P', 0.1 * w, 0.3 * h, 0.35 * w, 0.6 * h, '#ffffff', 900), Circ(0.72 * w, 0.68 * h, 0.17 * h, '#ffffff', ring=0.035 * h), Circ(0.7 * w, 0.3 * h, 0.05 * h, '#ffffff'), Rect(0.68 * w, 0.38 * h, 0.04 * w, 0.24 * h, '#ffffff'), Rect(0.68 * w, 0.58 * h, 0.14 * w, 0.04 * h, '#ffffff')]},
    conf='med', note='public notice, text kept'))
S.append(sign('B67-05', B + '820,30,1110,95', 'channel', '정통일식 新 수사 (cream letters, red circle with 新) on the purple canopy edge', '정통일식 新 수시',
    lambda w, h: {'bg': None, 'items': [T('정통일식', 0.0, 0.15 * h, 0.4 * w, 0.75 * h, '#f2e8d8', 800), Circ(0.5 * w, 0.5 * h, 0.48 * h, '#c8202a'), T('新', 0.44 * w, 0.15 * h, 0.12 * w, 0.7 * h, '#f2f2f2', 900),
        T('수시', 0.62 * w, 0.0, 0.38 * w, h, '#f2e8d8', 800, font='serif')]}, conf='med', fix={'skip': True}, note='HELD: on the canopy fascia over the parking bay (~4 m out from the face); right part out of frame'))
write('B67', S)
