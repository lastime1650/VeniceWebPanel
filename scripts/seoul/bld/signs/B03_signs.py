"""B03 대진빌딩 — parody signs on the 남부순환로350길 side (face 51°). Captures 43ka5ksZ (entrance), e9fdcEzZ (KFC corner).
The 강남대로 face is hidden by street trees in every capture (F0) → nothing recorded there yet."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
E = 'F4-ground-0-43ka5ksZ.jpg@'
K = 'F4-ground-0-e9fdcEzZ.jpg@'
S = []
S.append(sign('B03-01', E + '570,251,733,292', 'channel', '대진빌딩 (gold letters on the steel dome canopy front)', '대전빌딩',
    lambda w, h: {'bg': None, 'items': [T('대전빌딩', 0, 0.05 * h, w, 0.9 * h, '#c9a75a', 400, font='gothic-xb', track=0.2)]}, out=1.2, conf='med', note='canopy front stands ~1.2 m out (inferred from the dome)'))
floors = [('7층', '서울아산신경과', '#1d2a6e', '#e8eef8'), ('6층', '강남삼성안과', '#1d2a6e', '#e8eef8'), ('5층', '박병대비뇨기과', '#2b8a3e', '#e8eef8'), ('5층', '일상의한의원', '#1d2a6e', '#e8eef8'),
          ('4층', '서울양치과', '#ffffff', '#1d2a6e'), ('4층', '서울이비인후과', '#1d2a6e', '#e8eef8'), ('3층', '장은진산부인과', '#c22a6a', '#e8eef8'), ('2층', '해맑은약국', '#c22a2a', '#e8eef8')]
par = {'서울아산신경과': '서울아삼신경과', '강남삼성안과': '강남삼선안과', '박병대비뇨기과': '최민혁비뇨기과', '일상의한의원': '일상한의원', '서울양치과': '서울양지과', '서울이비인후과': '서울이비인후과', '장은진산부인과': '윤하린산부인과', '해맑은약국': '해맑음약국'}


def directory(w, h):
    it = [Rect(0, 0, w, h, '#232428'), T('대전빌딩', 0.05 * w, 0.01 * h, 0.5 * w, 0.075 * h, '#ffffff', 800), T('Medical Information', 0.58 * w, 0.02 * h, 0.38 * w, 0.06 * h, '#ffffff', 600, font='serif')]
    n = len(floors) + 1; top = 0.1 * h; step = (0.97 * h - top) / n
    for i, (fl, name, fg, bg) in enumerate(floors):
        y = top + i * step
        it += [Rect(0.03 * w, y + 0.06 * step, 0.18 * w, 0.88 * step, '#2f3034'), T(fl, 0.04 * w, y + 0.15 * step, 0.16 * w, 0.7 * step, '#ffffff', 700),
               Rect(0.24 * w, y + 0.06 * step, 0.72 * w, 0.88 * step, bg if fg != '#ffffff' else '#1d2a6e'), T(par[name], 0.26 * w, y + 0.14 * step, 0.68 * w, 0.62 * step, fg, 800)]
    y = top + len(floors) * step
    it += [Rect(0.03 * w, y + 0.06 * step, 0.93 * w, 0.88 * step, '#1d3aa8'), T('8층  법무사 정우석 사무소', 0.06 * w, y + 0.12 * step, 0.87 * w, 0.6 * step, '#ffffff', 700)]
    return {'bg': '#232428', 'items': it}


S.append(sign('B03-02', E + '953,277,1227,713', 'box', '대진빌딩 Medical Information tenant board (black frame, floor tags, 9 lit tenant strips)', '대전빌딩 층별 안내', directory, lit='internal', d=0.15,
              note='tenant names parodied one by one (서울아산신경과→서울아삼신경과 …); s>1: board stands on the pier just past the face end', fix={'s': 0.98}))
S.append(sign('B03-03', E + '330,412,479,607', 'panel', '서울양치과 Seoul YANG Dental Clinic (navy panel, white crest, 2057-2875, yellow 4F oval)', '서울양지과',
    lambda w, h: {'bg': '#1c2a5c', 'items': [Circ(0.5 * w, 0.2 * h, 0.13 * h, '#ffffff', ring=0.02 * h), Icon('tooth', 0.5 * w - 0.08 * h, 0.12 * h, 0.16 * h, '#ffffff'),
        T('서울양지과', 0.06 * w, 0.38 * h, 0.88 * w, 0.17 * h, '#ffffff', 800), T('Seoul YANGJI Dental Clinic', 0.1 * w, 0.56 * h, 0.8 * w, 0.05 * h, '#d0d0d0', 500),
        Rect(0.08 * w, 0.66 * h, 0.12 * w, 0.1 * h, '#d07a2a'), T('2057-28OO', 0.24 * w, 0.65 * h, 0.7 * w, 0.12 * h, '#ffffff', 800),
        Rect(0.28 * w, 0.82 * h, 0.44 * w, 0.13 * h, '#f2c21a', 0.06 * h), T('4F', 0.3 * w, 0.83 * h, 0.4 * w, 0.11 * h, '#1c2a5c', 900)]}))
S.append(sign('B03-04', E + '330,627,486,820', 'panel', '해맑은약국 2F↑ (white panel, red letters)', '해맑음약국',
    lambda w, h: {'bg': '#f6f6f4', 'items': [T('해맑음약국', 0.04 * w, 0.12 * h, 0.92 * w, 0.24 * h, '#d42a2a', 800), T('2F', 0.2 * w, 0.52 * h, 0.4 * w, 0.28 * h, '#d42a2a', 800), Poly([[0.68 * w, 0.8 * h], [0.68 * w, 0.62 * h], [0.62 * w, 0.62 * h], [0.72 * w, 0.5 * h], [0.82 * w, 0.62 * h], [0.76 * w, 0.62 * h], [0.76 * w, 0.8 * h]], '#d42a2a')]}))
S.append(sign('B03-05', E + '893,534,961,584', 'panel', '최종배 정신건강의학과 plate (white, blue name)', '한서진 정신건강의학과',
    lambda w, h: {'bg': '#f4f6f8', 'border': {'w': 0.01, 'c': '#2a5aa8'}, 'items': [T('한서진', 0.1 * w, 0.12 * h, 0.8 * w, 0.32 * h, '#1d3a8a', 800), T('정신건강의학과', 0.1 * w, 0.5 * h, 0.8 * w, 0.18 * h, '#1d3a8a', 600)] + lines(0.25 * w, 0.76 * h, 0.5 * w, 0.1 * h, 1, '#8a8a8a')}))
S.append(sign('B03-06', E + '896,612,961,662', 'panel', '포낙보청기 plate (black, white letters)', '포닉보청기',
    lambda w, h: {'bg': '#1a1a1a', 'items': [T('포닉보청기', 0.08 * w, 0.3 * h, 0.84 * w, 0.36 * h, '#ffffff', 800)] + lines(0.2 * w, 0.08 * h, 0.6 * w, 0.12 * h, 1, '#cfcfcf') + lines(0.15 * w, 0.76 * h, 0.7 * w, 0.12 * h, 1, '#cfcfcf')}))
S.append(sign('B03-07', E + '896,670,963,718', 'panel', '2F juno hair plate (white, black script)', '2F jono hair',
    lambda w, h: {'bg': '#f4f4f2', 'items': [T('2F', 0.05 * w, 0.05 * h, 0.25 * w, 0.3 * h, '#1a1a1a', 700), T('jono hair', 0.1 * w, 0.5 * h, 0.8 * w, 0.35 * h, '#1a1a1a', 500, font='serif', italic=0.2)]}))
S.append(sign('B03-08', K + '964,122,1400,610', 'panel', 'KFC storefront: red/white vertical stripes, founder portrait (black line art), KFC black letters', 'KFG',
    lambda w, h: {'bg': '#e4202a', 'items': [Rect(0.2 * w, 0, 0.17 * w, h, '#ffffff'), Rect(0.62 * w, 0, 0.17 * w, h, '#ffffff'),
        Circ(0.3 * w, 0.3 * h, 0.17 * h, '#ffffff'), Circ(0.3 * w, 0.3 * h, 0.17 * h, '#151515', ring=0.025 * h), Rect(0.2 * w, 0.12 * h, 0.2 * w, 0.05 * h, '#151515', 0.02 * h),
        Circ(0.25 * w, 0.29 * h, 0.035 * h, '#151515', ring=0.012 * h), Circ(0.35 * w, 0.29 * h, 0.035 * h, '#151515', ring=0.012 * h),
        Poly([[0.24 * w, 0.52 * h], [0.3 * w, 0.49 * h], [0.36 * w, 0.52 * h], [0.36 * w, 0.58 * h], [0.3 * w, 0.55 * h], [0.24 * w, 0.58 * h]], '#151515'),
        T('KFG', 0.12 * w, 0.66 * h, 0.38 * w, 0.18 * h, '#151515', 900, font='serif')]}, conf='med', occl='right part outside the frame',
    note='portrait replaced by a fresh simple chef face (round, hat brim, round glasses, bow tie): not the real mark'))
S.append(sign('B03-09', K + '964,621,1400,773', 'box', 'KFC lower band: red with white KFC letters, blue window frame', 'KFG',
    lambda w, h: {'bg': '#e4202a', 'items': [T('KFG', 0.35 * w, 0.2 * h, 0.5 * w, 0.6 * h, '#ffffff', 400, font='heavy', italic=0.15)]}, conf='med', occl='right end outside the frame'))
S.append(sign('B03-10', K + '691,627,798,849', 'panel', '일상의한의원 5층 board (orange sunset photo art + black lower panel, phone)', '일상한의원',
    lambda w, h: {'bg': {'grad': ['#f08a3a', '#d8582a']}, 'items': [Rect(0.3 * w, 0.06 * h, 0.4 * w, 0.4 * h, '#f6e8d8'), Circ(0.5 * w, 0.32 * h, 0.08 * h, '#d8582a'),
        Rect(0, 0.62 * h, w, 0.38 * h, '#1a1a1a'), T('일상한의원', 0.08 * w, 0.64 * h, 0.84 * w, 0.1 * h, '#ffffff', 800), T('5층', 0.3 * w, 0.76 * h, 0.4 * w, 0.08 * h, '#ffffff', 700),
        T('02.2057.11OO', 0.08 * w, 0.87 * h, 0.84 * w, 0.08 * h, '#ffffff', 700)]}, conf='med', note='photo art not copied: plain warm gradient + simple sun'))
write('B03', S)
