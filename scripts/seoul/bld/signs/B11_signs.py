"""B11 하늘빌딩 — parody signs. West face 262° (남부순환로351길) from gEoNmws_, south face 169° (남부순환로) from qHKM--3C.
base 55.73 = 남부순환로 sidewalk (lowest side); the west sidewalk is ~1.8 m higher."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
W = 'F0-ground-0-gEoNmws_.jpg@'
S0 = 'F5-ground-0-qHKM--3C.jpg@'
S1 = 'F5-ground-1-qHKM--3C.jpg@'
S = []
S.append(sign('B11-01', W + '473,74,1229,172', 'window', '2F window films: 필러 / 보톡스 / 라미슈 (navy letters on pale blue panels)', '필러 보톡스 라미수',
    lambda w, h: {'bg': None, 'items': [Rect(0.0, 0.05 * h, 0.3 * w, 0.9 * h, '#bcd8e8'), T('필러', 0.04 * w, 0.12 * h, 0.22 * w, 0.76 * h, '#1d2a5a', 400, font='heavy'),
        Rect(0.33 * w, 0.05 * h, 0.3 * w, 0.9 * h, '#bcd8e8'), T('보톡스', 0.36 * w, 0.12 * h, 0.24 * w, 0.76 * h, '#1d2a5a', 400, font='heavy'),
        Rect(0.66 * w, 0.05 * h, 0.33 * w, 0.9 * h, '#d8e8f2'), T('라미수', 0.7 * w, 0.12 * h, 0.25 * w, 0.76 * h, '#3a4a7a', 400, font='heavy')]}, note='generic cosmetic-treatment words kept; 라미슈→라미수'))
S.append(sign('B11-02', W + '467,280,772,391', 'panel', '유나이티드 병원 / 척추 관절 통증 재활 7~12층 (navy panel, white letters, blue boxed keywords, yellow floors)', '유나이티트 병원',
    lambda w, h: {'bg': '#1d2a6a', 'items': [Poly([(0.03 * w, 0.14 * h), (0.045 * w, 0.14 * h), (0.045 * w, 0.36 * h), (0.075 * w, 0.36 * h), (0.075 * w, 0.14 * h), (0.09 * w, 0.14 * h), (0.09 * w, 0.44 * h), (0.03 * w, 0.44 * h)], '#4ab0e0'), Circ(0.06 * w, 0.1 * h, 0.03 * h, '#f5c400'), Circ(0.085 * w, 0.08 * h, 0.03 * h, '#4ab0e0'),
        T('유나이티트 병원', 0.1 * w, 0.06 * h, 0.85 * w, 0.42 * h, '#ffffff', 400, font='dohyeon')]
        + sum([[Rect(0.03 * w + i * 0.19 * w, 0.56 * h, 0.17 * w, 0.36 * h, '#e8eef8'), T(t, 0.04 * w + i * 0.19 * w, 0.6 * h, 0.15 * w, 0.28 * h, '#1d2a6a', 800)] for i, t in enumerate(['척추', '관절', '통증', '재활'])], [])
        + [T('7~12층', 0.8 * w, 0.62 * h, 0.17 * w, 0.26 * h, '#f5c400', 700)]}))
S.append(sign('B11-03', W + '777,285,916,399', 'panel', '위드유 의원·한의원 6F (black panel, small round logo, white letters)', '위드어스 의원·한의원',
    lambda w, h: {'bg': '#1a1a1a', 'items': [Rect(0.4 * w, 0.05 * h, 0.1 * w, 0.18 * h, '#8ac87a', r=0.04 * h), Rect(0.5 * w, 0.05 * h, 0.1 * w, 0.18 * h, '#e8a0b0', r=0.04 * h), T('위드어스', 0.2 * w, 0.27 * h, 0.6 * w, 0.18 * h, '#ffffff', 700), T('의원·한의원', 0.08 * w, 0.48 * h, 0.84 * w, 0.2 * h, '#ffffff', 800)]
        + lines(0.1 * w, 0.74 * h, 0.6 * w, 0.08 * h, 1, '#bbbbbb') + [T('6F', 0.76 * w, 0.8 * h, 0.2 * w, 0.16 * h, '#ffffff', 800)]}))
S.append(sign('B11-04', W + '916,285,1055,399', 'panel', '약 / 메디칼 하늘약국 (light blue panel, big white 약, navy name)', '약 메디컬 하날약국',
    lambda w, h: {'bg': '#8fc8f0', 'items': [T('약', 0.25 * w, 0.04 * h, 0.5 * w, 0.62 * h, '#ffffff', 900), T('메디컬 하날약국', 0.04 * w, 0.72 * h, 0.92 * w, 0.2 * h, '#1d3a8a', 700)]}))
S.append(sign('B11-05', W + '1057,285,1278,399', 'panel', '오클라호마 자연주의치과의원 (green panel, round tooth logo, white letters, yellow 치과)', '오클라호마 자연주위치과',
    lambda w, h: {'bg': '#2e7a4a', 'items': [Circ(0.22 * w, 0.27 * h, 0.12 * h, '#ffffff'), Icon('tooth', 0.22 * w - 0.08 * h, 0.19 * h, 0.16 * h, '#2e7a4a'), T('오클라호마', 0.32 * w, 0.14 * h, 0.4 * w, 0.26 * h, '#ffffff', 700),
        T('자연주위', 0.04 * w, 0.5 * h, 0.5 * w, 0.4 * h, '#ffffff', 800), T('치과', 0.56 * w, 0.5 * h, 0.28 * w, 0.4 * h, '#f5d84a', 800), T('의원', 0.86 * w, 0.52 * h, 0.1 * w, 0.36 * h, '#ffffff', 600, vertical=True)]}))
S.append(sign('B11-06', W + '787,409,1047,506', 'panel', '오라클피부과 (purple panel, yellow "acle", 야간진료 553-4700 5F)', '오라큘피부과',
    lambda w, h: {'bg': '#3a2a6a', 'items': [T("O'acle", 0.02 * w, 0.04 * h, 0.22 * w, 0.36 * h, '#f5c400', 700, font='serif'), T('야간진료 553-47OO', 0.3 * w, 0.06 * h, 0.5 * w, 0.3 * h, '#ffffff', 700),
        Rect(0.86 * w, 0.06 * h, 0.1 * w, 0.3 * h, '#f5c400'), T('5F', 0.87 * w, 0.08 * h, 0.08 * w, 0.26 * h, '#3a2a6a', 800), T('오라큘피부과', 0.02 * w, 0.44 * h, 0.96 * w, 0.52 * h, '#f5c400', 900)]}))
S.append(sign('B11-07', W + '391,442,860,578', 'box', 'PC CAFE B1: huge red PC letters on yellow, "Game in us 게임이너스" rainbow box, CAFE B1 (black)', 'Game in os PC',
    lambda w, h: {'bg': '#f5d23a', 'items': [Rect(0.0, 0.45 * h, 0.33 * w, 0.4 * h, '#1a1a1a'), T('Game in os', 0.02 * w, 0.46 * h, 0.2 * w, 0.16 * h, '#ffffff', 700),
        T('게임이너즈', 0.02 * w, 0.62 * h, 0.29 * w, 0.22 * h, '#f2a02a', 400, font='round', stroke={'w': 0.015 * h, 'c': '#a03a1a'}), T('PC', 0.34 * w, 0.0, 0.4 * w, h, '#d8202a', 400, font='heavy', stroke={'w': 0.03 * h, 'c': '#ffffff'}), Rect(0.78 * w, 0.3 * h, 0.2 * w, 0.6 * h, '#1a1a1a'),
        T('CAFE', 0.8 * w, 0.34 * h, 0.16 * w, 0.24 * h, '#ffffff', 800), T('B1', 0.84 * w, 0.62 * h, 0.1 * w, 0.24 * h, '#ffffff', 800)]}, lit='internal', conf='med', occl='parking-shelter roof cuts the lower part'))
S.append(sign('B11-08', W + '910,473,1284,590', 'panel', 'NAMUGRIM (white fascia, small dark spaced caps) — west side', 'NAMUGREEM',
    lambda w, h: {'bg': '#f4f4f2', 'items': [T('NAMUGREEM', 0.3 * w, 0.38 * h, 0.4 * w, 0.2 * h, '#2a2a2a', 600, track=0.15)]}))
S.append(sign('B11-09', S1 + '285,111,470,313', 'panel', 'NAMUGRIM (white fascia, small dark caps) — south side, grey awning below', 'NAMUGREEM',
    lambda w, h: {'bg': '#f4f4f2', 'items': [T('NAMUGREEM', 0.15 * w, 0.48 * h, 0.7 * w, 0.12 * h, '#2a2a2a', 600, track=0.15)]}))
S.append(sign('B11-10', S1 + '470,64,737,301', 'panel', '휴대폰 할인매장 (yellow fascia, red 할인, small red tag)', '휴대폰 할인매점',
    lambda w, h: {'bg': '#f6d21c', 'items': [T('휴대폰', 0.2 * w, 0.08 * h, 0.6 * w, 0.32 * h, '#d8202a', 400, font='heavy'), T('할인', 0.04 * w, 0.48 * h, 0.44 * w, 0.42 * h, '#d8202a', 400, font='heavy'), T('매점', 0.5 * w, 0.48 * h, 0.44 * w, 0.42 * h, '#d8202a', 400, font='heavy')]},
    loc={'l': ['F5-ground-1-qHKM--3C.jpg:470,180', 'MV5-00-MtM9Cr0A.jpg:516,335'], 'r': ['F5-ground-1-qHKM--3C.jpg:737,180', 'MV5-00-MtM9Cr0A.jpg:896,335']}))
S.append(sign('B11-11', S1 + '506,344,719,406', 'banner', '신뢰를 판매합니다 (red banner, white letters)', '신뢰를 팝니다',
    lambda w, h: {'bg': '#d8202a', 'items': [T('신뢰를 팝니다', 0.04 * w, 0.18 * h, 0.92 * w, 0.64 * h, '#ffffff', 400, font='heavy', track=0.08)]}, note='slogan slightly altered'))
S.append(sign('B11-12', S0 + '391,15,981,199', 'box', '메디칼 하늘약국 (white lightbox, blue star-person logo, navy 메디칼 + light-blue 하늘약국)', '메디컬 하날약국',
    lambda w, h: {'bg': '#f6f6f4', 'items': [Icon('star', 0.04 * w, 0.24 * h, 0.5 * h, '#3a8ad0'), Circ(0.04 * w + 0.25 * h, 0.16 * h, 0.08 * h, '#3a8ad0'), T('메디컬', 0.17 * w, 0.24 * h, 0.27 * w, 0.48 * h, '#2a3a9a', 400, font='heavy'), T('하날약국', 0.46 * w, 0.16 * h, 0.99 * w - (0.46 * w), 0.62 * h, '#3a9ad8', 400, font='round', stroke={'w': 0.02 * h, 'c': '#2a6aa8'})]}, lit='internal',
    loc={'l': ['F5-ground-0-qHKM--3C.jpg:391,107', 'MV5-10-sc088L-n.jpg:150,240', 'MV5-10-MtM9Cr0A.jpg:700,360'], 'r': ['F5-ground-0-qHKM--3C.jpg:981,107', 'MV5-10-sc088L-n.jpg:830,240']}))
S.append(sign('B11-13', S0 + '399,211,1002,283', 'canopy', 'blue awning band "Personalized Platform Pharmacy" (white small text, right)', 'Personal Platform Pharmacy',
    lambda w, h: {'bg': '#2a6ad0', 'items': [T('Personal Platform Pharmacy', 0.62 * w, 0.2 * h, 0.36 * w, 0.3 * h, '#ffffff', 500)]}, tilt=20))
S.append(sign('B11-14', S0 + '317,307,374,369', 'panel', '약 (red square plate on the pier)', '약', lambda w, h: {'bg': '#d8202a', 'items': [T('약', 0.12 * w, 0.12 * h, 0.76 * w, 0.76 * h, '#ffffff', 900)]}))
S.append(sign('B11-15', S0 + '485,393,934,553', 'window', 'pharmacy glass: red cross (left) and red 약 + Pharmacy | 藥 (right)', '약 Pharmacy',
    lambda w, h: {'bg': None, 'items': [Icon('cross', 0.06 * w, 0.0, 0.42 * h, '#e02030'), T('약', 0.6 * w, 0.0, 0.2 * w, 0.62 * h, '#e02030', 900), T('Pharmacy | 藥', 0.52 * w, 0.66 * h, 0.36 * w, 0.24 * h, '#e02030', 700)]}))
S.append(sign('B11-16', S0 + '1002,344,1047,565', 'panel', '컴플란트치과 3F (black vertical panel, orange letters)', '컴플랜트치과',
    lambda w, h: {'bg': '#1a1a1a', 'items': [T('컴플랜트치과', 0.1 * w, 0.04 * h, 0.8 * w, 0.78 * h, '#f08a3a', 400, vertical=True, font='dohyeon'), T('3F', 0.15 * w, 0.85 * h, 0.7 * w, 0.12 * h, '#ffffff', 700)]}, conf='med'))
S.append(sign('B11-17', S0 + '956,526,1002,664', 'panel', '약 Pharmacy vertical white panel (red 약 square)', '약', lambda w, h: {'bg': '#f6f6f4', 'items': [Rect(0.15 * w, 0.06 * h, 0.7 * w, 0.3 * h, '#d8202a'), T('약', 0.2 * w, 0.09 * h, 0.6 * w, 0.24 * h, '#ffffff', 900)] + lines(0.2 * w, 0.45 * h, 0.6 * w, 0.2 * h, 2, '#d8202a')}, conf='med'))
S.append(sign('B11-18', S0 + '1036,178,1256,313', 'box', 'orange fascia "HOLL…" (grey letters, rest hidden by a CCTV pole)', '', None, conf='low', fix={'skip': True}, occl='CCTV camera + pole; name incomplete', note='HELD: unreadable'))
S.append(sign('B11-19', 'F0-ground-0-Zc6FZ4Z0.jpg@0,387,578,473', 'channel', '하늘빌딩 주차장 (navy raised letters on the grey stone parking-entrance block)', '하늘빌당 주차장',
    lambda w, h: {'bg': None, 'items': [T('하늘빌당 주차장', 0, 0.05 * h, w, 0.9 * h, '#24336e', 800, track=0.25)]}, conf='med', fix={'skip': True},
    note='HELD: 2-view locate puts the letters 2.15 m in front of face 262 on the parking-entrance block, which the building model lacks'))
S.append(sign('B11-20', 'F0-ground-0-Zc6FZ4Z0.jpg@860,277,1020,313', 'window', '2F window films 의원 / 본관 (navy letters on pale blue, second row under 보톡스/라미슈)', '의원 본관',
    lambda w, h: {'bg': None, 'items': [Rect(0.0, 0.05 * h, 0.46 * w, 0.9 * h, '#bcd8e8'), T('의원', 0.08 * w, 0.12 * h, 0.3 * w, 0.76 * h, '#1d2a5a', 700),
        Rect(0.52 * w, 0.05 * h, 0.46 * w, 0.9 * h, '#bcd8e8'), T('본관', 0.6 * w, 0.12 * h, 0.3 * w, 0.76 * h, '#1d2a5a', 700)]}, conf='med', note='oblique (inc 45°)'))
write('B11', S)
