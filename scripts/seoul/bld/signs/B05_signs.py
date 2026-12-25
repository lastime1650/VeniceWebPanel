"""B05 (HOWSOL / BEER FACTORY building, 남부순환로350길) — parody signs, face 49° from wo9je1hT.
PENTA TOWER gold letters seen from 0eBragHS are on the neighbouring building (ray misses B05) → left for that building."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
F = 'F2-ground-0-wo9je1hT.jpg@'
S = []
S.append(sign('B05-01', F + '60,140,730,290', 'window', 'I-GROW / HOWSOL 교육센터학원 / slogan / 02-472-5002 (white film letters on the 2F glass)', 'HOWSUL 교육센터학원',
    lambda w, h: {'bg': None, 'items': [Circ(0.06 * w, 0.12 * h, 0.07 * h, '#e8e8ea', ring=0.015 * h), T('I-GRAW', 0.09 * w, 0.04 * h, 0.12 * w, 0.16 * h, '#e8e8ea', 700, align='l'),
        T('HOWSUL', 0.03 * w, 0.26 * h, 0.36 * w, 0.36 * h, '#ececee', 800), T('교육센터학원', 0.42 * w, 0.26 * h, 0.5 * w, 0.36 * h, '#ececee', 800),
        T("'즐거운 배움' '행복한 성장'", 0.03 * w, 0.7 * h, 0.34 * w, 0.13 * h, '#d8d8da', 600, align='l'), T('02-472-50OO', 0.66 * w, 0.66 * h, 0.27 * w, 0.18 * h, '#ececee', 800)]}))
S.append(sign('B05-02', F + '20,390,735,450', 'panel', 'EUROPEAN PREMIUM PUB  BEER FACTORY  T.2057-5582 양재역점 (dark fascia, white small caps, gold serif BEER FACTORY)', 'BEER FACTOREE',
    lambda w, h: {'bg': '#23221f', 'items': [T('EUROPEAN PREMIUM PUB', 0.02 * w, 0.32 * h, 0.27 * w, 0.4 * h, '#e8e8e8', 600), T('BEER FACTOREE', 0.33 * w, 0.12 * h, 0.4 * w, 0.76 * h, '#c9a75a', 700, font='serif', track=0.05),
        T('T.2057-55OO 양재역점', 0.75 * w, 0.32 * h, 0.23 * w, 0.4 * h, '#e8e8e8', 600)]}))
S.append(sign('B05-03', F + '865,405,970,440', 'channel', '용연빌딩 (white letters on black granite)', '용현빌딩', lambda w, h: {'bg': None, 'items': [T('용현빌딩', 0, 0.1 * h, w, 0.8 * h, '#f2f2f2', 600, track=0.3)]}))
S.append(sign('B05-04', F + '270,505,390,565', 'window', 'Carlsberg-style beer logo panel in the pub window (navy, white script)', '', None, conf='low', note='beer brand promo panel: left out (advertising, not the shop sign)', fix={'skip': True}, holdWhy='unreadable'))
write('B05', S)
