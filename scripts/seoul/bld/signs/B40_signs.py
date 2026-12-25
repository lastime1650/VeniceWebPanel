"""B40 (SPORTIMES building, 강남대로 arcade face 48°) — parody signs. base = 강남대로 sidewalk (capture panos 55.2–55.3; the
footprint pool is 5 m higher, from the plaza behind). Pharmacy 약 panels and the 힐스테이트 sales office sit behind the arcade
columns (rays miss the mass face) → recorded, placed with the recessed shopfront when the model has it."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
A = 'F2-ground-0-k6WcxrTp.jpg@'
B = 'F2-ground-2-3RzCbIhJ.jpg@'
C = 'F2-ground-2-k6WcxrTp.jpg@'
U = 'F2-upper-0-k6WcxrTp.jpg@'
S = []
S.append(sign('B40-01', A + '566,130,896,190', 'channel', 'The Coffee Bean (dark script letters + purple round bean emblem) on the curved canopy fascia', 'The Coffee Bien',
    lambda w, h: {'bg': None, 'items': [Circ(max(0.05 * w, 0.42 * h), 0.5 * h, 0.4 * h, '#5a2a6a'), Ell(max(0.05 * w, 0.42 * h), 0.5 * h, 0.16 * h, 0.26 * h, '#e8d8f0', rot=25), Arc(max(0.05 * w, 0.42 * h) + 0.2 * h, 0.5 * h, 0.22 * h, 0.05 * h, 150, 210, '#5a2a6a'), T('The Coffee Bien', 0.12 * w, 0.05 * h, 0.86 * w, 0.9 * h, '#3a2a30', 700, font='script')]},
    lit='halo', conf='high'))
S.append(sign('B40-02', B + '320,270,790,320', 'channel', '정관장 | DONGINBI 1899 (red square logo, white letters) on the arcade fascia', '정곤장 | DONGINVI',
    lambda w, h: {'bg': None, 'items': [Rect(0.0, 0.05 * h, 0.08 * w, 0.9 * h, '#c8202a'), T('정곤장', 0.1 * w, 0.05 * h, 0.3 * w, 0.9 * h, '#f2f2f2', 800), Rect(0.43 * w, 0.15 * h, 0.006 * w, 0.7 * h, '#f2f2f2'),
        T('DONGINVI', 0.47 * w, 0.1 * h, 0.45 * w, 0.6 * h, '#f2f2f2', 700), T('1899', 0.6 * w, 0.72 * h, 0.1 * w, 0.22 * h, '#8a6a3a', 600)]}, conf='med', inset=2.0))
S.append(sign('B40-03', B + '960,280,1170,310', 'panel', '문의 1551-0925 (dark plate, white digits) — sales office', '문의 1551-09OO',
    lambda w, h: {'bg': '#2a2a2e', 'items': [T('문의 1551-09OO', 0.05 * w, 0.1 * h, 0.9 * w, 0.8 * h, '#ffffff', 800)]}, conf='med', inset=2.0))
S.append(sign('B40-04', C + '200,240,330,280', 'channel', '…웅 약국 (red letters on the arcade fascia, left part behind a column)', '…용 약국',
    lambda w, h: {'bg': None, 'items': [T('용 약국', 0, 0.05 * h, w, 0.9 * h, '#d8202a', 800)]}, conf='low', inset=2.0, occl='left part behind a column', fix={'skip': True}, holdWhy='name cut (…옹 약국)'))
S.append(sign('B40-05', B + '30,420,170,600', 'window', '약 PHARMACY (big red 약 on white glass panels, red frame)', '약 PHARMACY',
    lambda w, h: {'bg': '#f6f6f6', 'border': {'w': 0.04, 'c': '#c8202a'}, 'items': [T('약', 0.15 * w, 0.08 * h, 0.7 * w, 0.62 * h, '#c8202a', 900), T('PHARMACY', 0.15 * w, 0.76 * h, 0.7 * w, 0.14 * h, '#c8202a', 700)]},
    conf='med', fix={'skip': True}, note='HELD: behind the arcade columns; ray misses the mass face → place on the recessed shopfront of the model'))
S.append(sign('B40-06', U + '900,230,1180,360', 'channel', 'rooftop parapet logo: pink circle S + SPORTIMES (blue caps) high on the curved facade', 'SPORTIMEZ',
    lambda w, h: {'bg': None, 'items': [Circ(0.12 * w, 0.5 * h, 0.4 * h, '#e04a7a'), T('S', 0.06 * w, 0.2 * h, 0.12 * w, 0.6 * h, '#ffffff', 900), T('SPORTIMEZ', 0.25 * w, 0.25 * h, 0.73 * w, 0.5 * h, '#3a5aa8', 800)]},
    lit='internal', conf='med', note='measured w 10.4 h 7.3 at 51° on a curved face — size implausible; needs a frontal view (kept: emblem centred, w from the letter count)',
    fix={'w': 6.0, 'h': 1.6}))
S.append(sign('B40-07', U + '1110,750,1400,820', 'channel', '서초 양재… (blue letters + yellow last glyph on the band above the arcade, right part cut)', '서초 양재점',
    lambda w, h: {'bg': None, 'items': [Circ(max(0.05 * w, 0.37 * h), 0.5 * h, 0.35 * h, '#2a5ab0'), T('서초 양재', 0.12 * w, 0.05 * h, 0.64 * w, 0.9 * h, '#2a4ab0', 800), T('점', 0.8 * w, 0.05 * h, 0.18 * w, 0.9 * h, '#e8c030', 800)]}, conf='low', occl='right part out of frame', fix={'skip': True}, holdWhy='name cut (서초 양재…)'))
write('B40', S, base=55.25)
