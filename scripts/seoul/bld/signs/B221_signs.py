"""B221 한솔로이젠트 (residential tower; 2-storey commercial podium on 남부순환로 face 349°, corner face 62°).
All shop signs seen only from across 남부순환로 (26–33 m) → conf med/low. Pano ground for 8exUSUhi is 2.5 m above the
footprint pool (pool min is the sunken side) → signs use the capture pano's ground. Not recorded: the DAISO B1 pylon
(free-standing street object), the 한솔로이젠트 planter-wall letters (site wall, street layer), bus-shelter items,
temporary posters. F0 shots look at the red-brick 어린이집 in front (another building)."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import Greek, T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
A = 'F5-ground-2-8exUSUhi.jpg@'
B = 'F5-ground-1-8exUSUhi.jpg@'
C = 'F4-ground-1-oz0UzW2N.jpg@'
GA = lambda y, **k: dict({'y': round(y - 2.49, 2), 'ground': 49.98}, **k)
GC = lambda y, **k: dict({'y': round(y - 1.12, 2), 'ground': 48.61}, **k)
S = []
S.append(sign('B221-01', A + '210,45,495,85', 'box', '세무회계 이문 (white-on-navy channel letters with a blue square logo, 3F band)', '세무회계 이운',
    lambda w, h: {'bg': None, 'items': [Rect(0.0, 0.15 * h, 0.08 * w, 0.7 * h, '#3a5ab0'), T('세무회계 이운', 0.1 * w, 0.05 * h, 0.9 * w, 0.9 * h, '#1e2a6a', 800)]}, lit='internal', conf='med', fix=GA(10.73)))
S.append(sign('B221-02', A + '530,40,800,85', 'box', '청온세무회계 (navy letters, blue square logo) + 세무사 이○○ small line', '청원세무회계',
    lambda w, h: {'bg': None, 'items': [Rect(0.0, 0.1 * h, 0.1 * w, 0.75 * h, '#3a5ab0'), T('청원세무회계', 0.12 * w, 0.05 * h, 0.88 * w, 0.8 * h, '#1e2a6a', 800)]}, lit='internal', conf='med', fix=GA(10.67)))
S.append(sign('B221-03', A + '935,30,1080,75', 'channel', '…운전면허 (dark brush letters, right end of the 3F band)', '운전면허',
    lambda w, h: {'bg': None, 'items': [T('운전면허', 0, 0.05 * h, w, 0.9 * h, '#2a2a2a', 900, font='serif')]}, conf='low', fix=GA(10.74, skip=True), occl='left part hidden by a pole; generic word', holdWhy='name cut (…운전면허)'))
S.append(sign('B221-04', A + '575,110,800,295', 'window', '으뜸50안경 orange window panels (2F): logo + 으뜸50안경 / 02 529 / 0311 / 2층 / 양재역점', '으뜸빛안경',
    lambda w, h: {'bg': '#e8704a', 'items': [Circ(0.08 * w, 0.17 * h, 0.06 * w, '#f4f4f4'), T('으뜸빛안경', 0.15 * w, 0.05 * h, 0.8 * w, 0.24 * h, '#ffffff', 800), Rect(0.0, 0.36 * h, w, 0.02 * h, '#f4e0d0'),
        T('02 529', 0.03 * w, 0.42 * h, 0.44 * w, 0.2 * h, '#ffffff', 700), T('03OO', 0.53 * w, 0.42 * h, 0.44 * w, 0.2 * h, '#ffffff', 700), T('2층', 0.08 * w, 0.73 * h, 0.3 * w, 0.2 * h, '#ffffff', 700),
        T('양재역점', 0.53 * w, 0.73 * h, 0.44 * w, 0.2 * h, '#ffffff', 700)]}, conf='med', fix=GA(7.82), note='window film over 2 bays; draw on the glass'))
S.append(sign('B221-05', A + '230,215,500,250', 'window', 'three dark window plates with white letters (2F), unreadable at range', '(text lines)',
    lambda w, h: {'bg': None, 'items': sum([[Rect(i * w / 3 + 0.01 * w, 0, w / 3 - 0.02 * w, h, '#2a3040')] + lines(i * w / 3 + 0.04 * w, 0.2 * h, w / 3 - 0.08 * w, 0.6 * h, 1, '#f0f0f0') for i in range(3)], [])},
    conf='med', fix=GA(8.47)))
S.append(sign('B221-06', A + '230,255,500,298', 'window', 'white window plates: 세무회계 이문 / 정문규 세무사 010.9101.5086 / 황정민 세무사 010.5150.8431', '세무사 window plates',
    lambda w, h: {'bg': None, 'items': [Rect(0.01 * w, 0, 0.3 * w, h, '#f4f4f6'), T('세무회계 이운', 0.04 * w, 0.3 * h, 0.24 * w, 0.4 * h, '#1e2a6a', 700),
        Rect(0.34 * w, 0, 0.31 * w, h, '#f4f4f6'), T('김태윤 세무사', 0.36 * w, 0.08 * h, 0.27 * w, 0.4 * h, '#1e2a6a', 700), T('010.91OO.50OO', 0.38 * w, 0.56 * h, 0.23 * w, 0.32 * h, '#1e2a6a', 500),
        Rect(0.68 * w, 0, 0.31 * w, h, '#f4f4f6'), T('오세린 세무사', 0.7 * w, 0.08 * h, 0.27 * w, 0.4 * h, '#1e2a6a', 700), T('010.51OO.84OO', 0.72 * w, 0.56 * h, 0.23 * w, 0.32 * h, '#1e2a6a', 500)]},
    conf='med', fix=GA(7.81), note='personal names and phone digits changed'))
S.append(sign('B221-07', A + '268,325,560,385', 'panel', '한솔로이젠트 (gold relief letters + crest on the beige stone fascia over the residents\' entrance)', '한솔로이엔트',
    lambda w, h: {'bg': None, 'items': [Shield(0.06 * w - 0.25 * h, 0.18 * h, 0.5 * h, 0.66 * h, '#8a6a3a'), Shield(0.06 * w - 0.15 * h, 0.28 * h, 0.3 * h, 0.4 * h, '#b8955a'), T('한솔로이엔트', 0.14 * w, 0.12 * h, 0.84 * w, 0.76 * h, '#8a6a3a', 700)]}, conf='med', fix=GA(6.62), note='raised brass letters'))
S.append(sign('B221-08', A + '568,305,805,390', 'box', 'Gong cha 貢茶 (white box, dark serif letters, red seal) + red awning band below', 'Gang cha',
    lambda w, h: {'bg': '#f6f2ee', 'items': [T('Gang cha', 0.04 * w, 0.12 * h, 0.72 * w, 0.62 * h, '#3a2a2a', 600, font='serif'), Rect(0.79 * w, 0.25 * h, 0.16 * w, 0.4 * h, '#c8202a'), Rect(0.0, 0.85 * h, w, 0.15 * h, '#c8202a')]},
    lit='internal', conf='med', fix=GA(6.54)))
S.append(sign('B221-09', A + '808,305,1145,390', 'box', '부대옥 (cream box, dark letters, black square logo, red dot) + 양재역점 phone line', '부대각',
    lambda w, h: {'bg': '#f2ead8', 'items': [Rect(0.2 * w, 0.25 * h, 0.1 * w, 0.42 * h, '#2a2020'), T('부대각', 0.34 * w, 0.15 * h, 0.42 * w, 0.6 * h, '#2a2020', 800), Circ(0.8 * w, 0.62 * h, 0.08 * h, '#c8302a'),
        T('양재역점 02-6952-03OO', 0.34 * w, 0.8 * h, 0.4 * w, 0.12 * h, '#5a5050', 500)]}, lit='internal', conf='med', fix=GA(6.53)))
S.append(sign('B221-10', B + '480,375,675,420', 'channel', 'SHESMISS (white serif caps on the dark grey fascia)', 'SHESMIS',
    lambda w, h: {'bg': None, 'items': [T('SHESMIS', 0, 0.05 * h, w, 0.9 * h, '#f4f4f4', 500, font='serif', track=0.05)]}, lit='internal', conf='med', fix=GA(6.16)))
S.append(sign('B221-11', C + '1085,320,1230,355', 'channel', 'MAYBOM (light grey serif caps on the white corner wall)', 'MAYBLOM',
    lambda w, h: {'bg': None, 'items': [T('MAYBLOM', 0, 0.05 * h, w, 0.9 * h, '#c8c8c8', 500, font='serif')]}, conf='med', fix={'y': 3.9, 'ground': 48.61},
    note='two far views (F5 3.3 m, F4 4.5 m above their own pano ground) → y = mean'))
S.append(sign('B221-12', C + '690,30,910,190', 'window', '2F skin-care window film: logo panel + 얼굴윤곽 관리전문 + 1:1 맞춤 피부관리 전문점 + 02)544.0275', '피부관리 window film',
    lambda w, h: {'bg': None, 'items': [Rect(0.0, 0.2 * h, 0.3 * w, 0.5 * h, '#2a4a4a'), Greek(0.04 * w, 0.4 * h, 0.22 * w, 0.12 * h, '#d8e8e8', seed=3), Rect(0.32 * w, 0.15 * h, 0.34 * w, 0.55 * h, '#a8d8d0'),
        T('얼굴라인', 0.36 * w, 0.2 * h, 0.26 * w, 0.2 * h, '#1a3a3a', 800), T('관리 전문', 0.36 * w, 0.44 * h, 0.26 * w, 0.2 * h, '#1a3a3a', 800), Rect(0.68 * w, 0.0, 0.32 * w, 0.5 * h, '#1a2a2a'),
        T('1:1 맞춤 피부관리', 0.7 * w, 0.06 * h, 0.28 * w, 0.16 * h, '#d8e8e8', 600), T('전문점', 0.76 * w, 0.28 * h, 0.16 * w, 0.14 * h, '#d8e8e8', 600), T('02)544.02OO', 0.0, 0.82 * h, 0.3 * w, 0.14 * h, '#f0f0f0', 600)]},
    conf='med', fix=GC(7.9), note='window film on the 62° corner face, 55° view'))
S.append(sign('B221-13', C + '1020,35,1110,190', 'window', '2F window film: 두피관리 / 얼굴축소 / 바디관리 / 02)544.0275 (white letters on dark glass)', '두피·얼굴·바디관리',
    lambda w, h: {'bg': None, 'items': [T('두피관리', 0.05 * w, 0.02 * h, 0.8 * w, 0.14 * h, '#e8e8e8', 600), T('얼굴축소', 0.05 * w, 0.2 * h, 0.8 * w, 0.14 * h, '#e8e8e8', 600),
        T('바디관리', 0.05 * w, 0.5 * h, 0.8 * w, 0.14 * h, '#e8e8e8', 600), T('02)544.02OO', 0.05 * w, 0.76 * h, 0.85 * w, 0.14 * h, '#e8e8e8', 600)]}, conf='med', fix=GC(7.8)))
write('B221', S)
