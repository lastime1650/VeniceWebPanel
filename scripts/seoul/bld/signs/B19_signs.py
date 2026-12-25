"""B19 STAY77 — parody signs. West face 260° (남부순환로351길, slope) and north alley face 350° (강남대로42길).
Captures KDcp4FSq (pharmacy), g1KAhkhx (clinic fascia, windows), ciAa1eB9 (alley)."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
P = 'F1-ground-0-KDcp4FSq.jpg@'
G = 'F3-ground-0-g1KAhkhx.jpg@'
A0 = 'F0-ground-0-ciAa1eB9.jpg@'
A1 = 'F0-ground-1-ciAa1eB9.jpg@'
S = []
S.append(sign('B19-01', P + '37,129,854,234', 'channel', '강남후문약국 (green cross, yellow 강남 pill tag, lavender 후문, red cross badge + red 약국, blue phone tile 3461.0280) on the dark fascia', '강남후면약국',
    lambda w, h: {'bg': None, 'items': [Icon('cross', 0.0, 0.12 * h, 0.75 * h, '#2a9a4a'), Rect(0.11 * w, 0.08 * h, 0.05 * w, 0.84 * h, '#f2d23a', 0.025 * w), T('강남', 0.115 * w, 0.12 * h, 0.04 * w, 0.76 * h, '#3a2a1a', 800, vertical=True),
        T('후면', 0.18 * w, 0.1 * h, 0.22 * w, 0.8 * h, '#e4e4ff', 800, track=0.5), Circ(0.465 * w, 0.32 * h, 0.22 * h, '#e8343a'), Icon('cross', 0.465 * w - 0.13 * h, 0.19 * h, 0.26 * h, '#ffffff'),
        T('약', 0.46 * w, 0.1 * h, 0.1 * w, 0.8 * h, '#e8343a', 800), T('국', 0.6 * w, 0.1 * h, 0.1 * w, 0.8 * h, '#e8343a', 800),
        Rect(0.74 * w, 0.0, 0.1 * w, h, '#4a6ae8', 0.02 * w), T('3461.', 0.75 * w, 0.3 * h, 0.08 * w, 0.3 * h, '#ffffff', 700), T('02OO', 0.75 * w, 0.62 * h, 0.08 * w, 0.3 * h, '#ffffff', 700)]}, lit='internal',
    conf='med', loc={'l': ['F1-ground-0-KDcp4FSq.jpg:43,190', 'MV1-00-hjXmn3Yx.jpg:1156,120', 'MV1-00-AUEW820y.jpg:924,30'], 'r': ['F1-ground-0-KDcp4FSq.jpg:848,184', 'g1KAhkhx/pan-060.jpg:75,255']}, note='3 views agree within 0.02 m (heights within 0.03 m): sign ~3 m long, 4.5–5.3 m in front of the map face → footprint issue logged. Earlier: letters lit from inside (bright in daylight); phone digits altered. Oblique single view (inc 36°, no posefix) gave w 9.2 running past the corner into 라이브의원 (p22 check) → left end held at the face corner, w from letter size (7 glyphs ≈0.75 m + phone box)', fix={'skip': True}, holdWhy='size disagrees: 3 views give ~2.9 m long but the art (band ratio ~7.8:1) does not fit; re-measure in the Blender phase (issues.json)'))
S.append(sign('B19-02', P + '725,535,910,860', 'window', 'pharmacy door film: red 약 ring, 영업시간 list, phones (white)', '약 영업시간',
    lambda w, h: {'bg': None, 'items': [Circ(0.45 * w, 0.2 * h, 0.17 * h, '#d8282d', ring=0.02 * h), T('약', 0.3 * w, 0.1 * h, 0.3 * w, 0.2 * h, '#d8282d', 800), T('영업시간', 0.05 * w, 0.42 * h, 0.4 * w, 0.06 * h, '#ffffff', 700)]
        + lines(0.05 * w, 0.5 * h, 0.8 * w, 0.4 * h, 5, '#f0f0f0')}, conf='med', note='small text → bars'))
S.append(sign('B19-03', G + '0,135,560,270', 'channel', '라이프의원 (white letters, round crest, on the dark fascia)', '라이브의원',
    lambda w, h: {'bg': None, 'items': [Circ(max(0.05 * w, 0.32 * h), 0.55 * h, 0.3 * h, '#e8e8ec', ring=0.05 * h), T('라이브의원', 0.12 * w, 0.1 * h, 0.86 * w, 0.8 * h, '#f4f4f8', 700, track=0.5)]}, lit='internal', conf='med',
    occl='first letter at the frame edge in this view; whole name in olulAQDV (s check)', note='kept: generic clinic word'))
S.append(sign('B19-04', G + '580,190,1131,307', 'channel', '진료과목 내과·가정의학과·마취통증의학과 + small phone line 529-7111 (white letters)', '내과·가정의학과·마취통증의학과',
    lambda w, h: {'bg': None, 'items': [T('내과·가정의학과·마취통증의학과', 0.0, 0.05 * h, w, 0.6 * h, '#f4f4f8', 700), T('529-71OO', 0.72 * w, 0.72 * h, 0.26 * w, 0.24 * h, '#d8d8dc', 600)]}, lit='internal'))
S.append(sign('B19-05', G + '74,467,860,615', 'window', 'ground window films: 심장 / 비만 / 통증 / 면역증강 headings with white rules and symptom lists', '심장 비만 통증 면역증강',
    lambda w, h: {'bg': None, 'items': sum([[T(t, i * 0.25 * w + 0.03 * w, 0.0, 0.19 * w, 0.28 * h, '#f2f2f2', 600, track=0.6), Rect(i * 0.25 * w + 0.01 * w, 0.33 * h, 0.22 * w, 0.015 * h, '#f2f2f2')]
                                                + lines(i * 0.25 * w + 0.02 * w, 0.42 * h, 0.2 * w, 0.5 * h, 3, '#e0e0e0') for i, t in enumerate(['심장', '비만', '통증', '면역증강'])], [])}, conf='med'))
S.append(sign('B19-06', A1 + '0,516,256,575', 'panel', 'DOSI.MOON DINE & BAR (maroon panel, gold serif letters, moon emblem)', 'DOSI.MOOM',
    lambda w, h: {'bg': '#6a1f24', 'items': [T('DOSI.MOOM', 0.05 * w, 0.06 * h, 0.75 * w, 0.52 * h, '#d8b46a', 600, font='serif', track=0.1), T('DINE & BAR', 0.25 * w, 0.66 * h, 0.4 * w, 0.24 * h, '#f0e6d0', 600, font='serif'),
        Circ(0.9 * w, 0.35 * h, 0.22 * h, '#d8b46a'), Circ(0.93 * w, 0.3 * h, 0.2 * h, '#6a1f24')]}, conf='med', note='two views agree (s .56/.58, y 2.7)'))
S.append(sign('B19-07', A0 + '1066,583,1182,860', 'directory', 'STAY77 tenant board (black frame, white floor strips: 3 / 2 / 1 / B1 with tenant names incl. DOSI MOON)', 'STAYON77 안내',
    lambda w, h: {'bg': '#1d1d1f', 'items': [T('STAYON77', 0.3 * w, 0.02 * h, 0.4 * w, 0.06 * h, '#e8e8e8', 600)] + sum([[Rect(0.06 * w, 0.11 * h + i * 0.22 * h, 0.12 * w, 0.19 * h, '#2a2a2c'), T(f, 0.06 * w, 0.14 * h + i * 0.22 * h, 0.12 * w, 0.12 * h, '#ffffff', 700),
        Rect(0.2 * w, 0.11 * h + i * 0.22 * h, 0.76 * w, 0.19 * h, '#f2f2f2')] + lines(0.25 * w, 0.14 * h + i * 0.22 * h, 0.6 * w, 0.12 * h, 2, '#3a3a3a') for i, f in enumerate(['3', '2', '1', 'B1'])], [])},
    conf='low', note='oblique view (inc 61°): position along the face uncertain', fix={'skip': True}, holdWhy='tenant names unreadable'))
S.append(sign('B19-08', A0 + '809,619,899,728', 'panel', 'P / STAY77 (black letters painted on the white pier, parking entrance)', 'P STAYON77',
    lambda w, h: {'bg': None, 'items': [T('P', 0.3 * w, 0.0, 0.4 * w, 0.62 * h, '#151515', 800), T('STAYON77', 0.05 * w, 0.7 * h, 0.9 * w, 0.26 * h, '#151515', 700)]}, conf='med',
    note='building name kept (it is the address name); oblique — pier face orientation to check'))
S.append(sign('B19-09', A1 + '780,215,1094,277', 'window', '2F window films: 비만클리닉 / 혈액순환치료 (심혈관)', '비만클리닉 · 혈액순환치료',
    lambda w, h: {'bg': None, 'items': [T('비만클리닉', 0.0, 0.1 * h, 0.4 * w, 0.4 * h, '#f2f2f2', 600), T('혈액순환치료', 0.5 * w, 0.0, 0.5 * w, 0.45 * h, '#f2f2f2', 600), T('(심혈관)', 0.62 * w, 0.55 * h, 0.26 * w, 0.4 * h, '#f2f2f2', 600)]}))
S.append(sign('B19-10', A1 + '387,280,596,326', 'window', '2F window films: 갱년기클리닉 / 통증클리닉 (프롤로, 신경치료)', '갱년기클리닉 · 통증클리닉',
    lambda w, h: {'bg': None, 'items': [T('갱년기클리닉', 0.0, 0.25 * h, 0.45 * w, 0.4 * h, '#f2f2f2', 600), T('통증클리닉', 0.52 * w, 0.0, 0.46 * w, 0.5 * h, '#f2f2f2', 600), T('(프롤로, 신경치료)', 0.52 * w, 0.6 * h, 0.46 * w, 0.32 * h, '#f2f2f2', 500)]}))
S.append(sign('B19-11', A1 + '104,326,258,369', 'window', '2F window films: 건강검진 / 간 클리닉 (만성피로)', '건강검진 · 간 클리닉',
    lambda w, h: {'bg': None, 'items': [T('건강검진', 0.0, 0.2 * h, 0.42 * w, 0.4 * h, '#f2f2f2', 600), T('간 클리닉', 0.52 * w, 0.0, 0.46 * w, 0.48 * h, '#f2f2f2', 600), T('(만성피로)', 0.55 * w, 0.58 * h, 0.4 * w, 0.36 * h, '#f2f2f2', 500)]}))
S.append(sign('B19-12', 'g1KAhkhxiyNTk7CVI_v6tQ/pan-060.jpg@222,262,328,292', 'channel', 'LIFE CLINIC + heart-line/cross logo (white caps, yellow cross outline) on the corner block side', 'LIFE CLINIK',
    lambda w, h: {'bg': None, 'items': [T('LIFE', 0.0, 0.08 * h, 0.22 * w, 0.4 * h, '#f2f2f2', 800), T('CLINIK', 0.0, 0.52 * h, 0.4 * w, 0.4 * h, '#f2f2f2', 800),
        Icon('heart', 0.46 * w, 0.05 * h, 0.9 * h, '#f2f2f2'), Icon('cross', 0.68 * w, 0.0, 0.75 * h, '#e8c23a')]},
    lit='internal', conf='med', fix={'mass': 0, 'faceI': 2, 'face': 170, 's': 0.5, 'w': 1.7, 'h': 0.5, 'y': 5.5},
    note='on the protruding corner block side (map step face 170, 2.7 m; real block projects ~4 m); seen at 61° from one pano → size from aspect, centred'))
S.append(sign('B19-13', 'MV1-00-hjXmn3Yx.jpg@273,60,920,140', 'channel', '진료과목 내과·가정의학과·통증… second clinic band wrapping the north-west corner above the pharmacy glass (white letters, dark fascia)', '진료과목 내과·가정의학과·통증의학과',
    lambda w, h: {'bg': None, 'items': [T('진료', 0.0, 0.1 * h, 0.05 * w, 0.38 * h, '#f2f2f2', 600), T('과목', 0.0, 0.52 * h, 0.05 * w, 0.38 * h, '#f2f2f2', 600), T('내과·가정의학과·통증의학과', 0.07 * w, 0.0, 0.93 * w, h, '#eef0ff', 800)]},
    lit='internal', conf='med', fix={'skip': True}, note='HELD: the map footprint at this corner is 2–5 m off the road-view facade (3-view locate), so the face cannot be assigned; place after the B19 footprint is corrected'))
S.append(sign('B19-14', 'MV1-00-hjXmn3Yx.jpg@187,73,247,213', 'blade', '라이프의원 vertical projecting sign (black box, white letters) on the north side', '라이브의원',
    lambda w, h: {'bg': '#1c1c1e', 'items': [T('라이브의원', 0.12 * w, 0.05 * h, 0.76 * w, 0.9 * h, '#f2f2f2', 800, vertical=True)]},
    lit='internal', conf='low', fix={'skip': True}, note='HELD (projecting, double-sided): seen edge-on from one pano only; size and mount need a second view and the corrected footprint'))
# multi-view range correction for the g1KAhkhx face-260#3 row (2026-12-11): the 529-7111 end located from 2 panos (g1KAhkhx, p7JN0OoB)
# lies 2.1 m in front of the map face at u 8.2, where the single view put it at 9.6 → row scaled by 8.2/9.6 about the camera (s, w, h, y)
RC = {'B19-03': {'s': 0.1621, 'w': 3.59, 'h': 1.01, 'y': 4.51}, 'B19-04': {'s': 0.5392, 'w': 4.47, 'h': 0.93, 'y': 4.35}, 'B19-05': {'s': 0.2765, 'w': 5.67, 'h': 1.08, 'y': 2.0}}
for s_ in S:
    if s_['id'] in RC: s_['fix'] = dict(s_.get('fix') or {}, **RC[s_['id']]); s_['posConf'] = 'range-corrected (1 locate point)'; s_['views'] = [{'src': 'locate', 'panos': ['g1KAhkhx', 'p7JN0OoB']}]
write('B19', S)
