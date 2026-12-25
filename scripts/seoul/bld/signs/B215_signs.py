"""B215 NPS 국민연금 building (grey granite + glass podium, 강남대로 face 50°) — parody signs. Podium tenants: McDonald's (north end,
glass box), A TWOSOME PLACE, CU; NPS logo on the podium fascia. Most views are oblique (33–61°): heights of slanted boxes are
corrected to the letter height (bbox includes the perspective slant) and confidence kept low/med."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
G0 = 'F2-ground-0-8OYKz3Vx.jpg@'
S = []
S.append(sign('B215-01', G0 + '395,0,650,85', 'channel', 'McDonald\'s wordmark (white letters + yellow arches) along the top of the glass box', 'McDanold\'s',
    lambda w, h: {'bg': None, 'items': [T('M', 0.0, 0.05 * h, 0.1 * w, 0.9 * h, '#f2c010', 900), T('McDanold\'s', 0.12 * w, 0.1 * h, 0.86 * w, 0.8 * h, '#f2f2f2', 800)]},
    lit='internal', conf='low', fix={'h': 0.9, 'skip': True}, note='HELD: top cut by the frame, 61° oblique — needs a frontal view'))
S.append(sign('B215-02', G0 + '625,355,660,400', 'channel', 'yellow arches M above the entrance (glass fascia)', 'M',
    lambda w, h: {'bg': None, 'items': [T('M', 0.0, 0.0, w, h, '#f2c010', 900)]}, lit='internal', conf='med', note='generic arch letter; brand altered in B215-01'))
S.append(sign('B215-03', 'F2-ground-1-8OYKz3Vx.jpg@380,320,660,345', 'channel', 'A TWOSOME PLACE (white caps on the dark podium fascia, faded in shot)', 'A TWOSUM PLACE',
    lambda w, h: {'bg': None, 'items': [T('A TWOSUM PLACE', 0, 0.05 * h, w, 0.9 * h, '#e8e8e8', 600, track=0.25)]}, lit='internal', conf='low', fix={'skip': True}, holdWhy='faded, only A TWO… legible'))
S.append(sign('B215-04', 'F2-upper-0-eDnTlea8.jpg@805,665,885,745', 'channel', 'NPS 국민연금 (white letters + green/red swoosh) on the podium fascia corner', 'NPC 국민연금',
    lambda w, h: {'bg': None, 'items': [T('NPC', 0.0, 0.05 * h, 0.35 * w, 0.7 * h, '#f2f2f2', 900, italic=0.1), T('국민연금', 0.38 * w, 0.1 * h, 0.62 * w, 0.6 * h, '#f2f2f2', 800), Rect(0.0, 0.8 * h, 0.5 * w, 0.12 * h, '#3ab050'), Rect(0.5 * w, 0.8 * h, 0.2 * w, 0.12 * h, '#e04040')]},
    conf='med', fix={'h': 0.9, 'w': 3.6}, note='public pension agency — acronym altered; size from a 57° view (slant removed)'))
S.append(sign('B215-05', 'F2-upper-0-eDnTlea8.jpg@1105,600,1400,715', 'box', 'CU "Nice to CU" (lime-green band, white CU, purple/green tag) on the podium fascia', 'Nice to CV',
    lambda w, h: {'bg': '#9ad02a', 'items': [Rect(0.0, 0.0, 0.3 * w, h, '#5a2a8a'), T('Nice to', 0.02 * w, 0.2 * h, 0.12 * w, 0.6 * h, '#c8f080', 600), T('CV', 0.15 * w, 0.05 * h, 0.14 * w, 0.9 * h, '#ffffff', 900)]},
    lit='internal', conf='med', fix={'h': 0.9}, occl='band continues out of frame to the right', note='convenience-store brand altered (CU→CV)'))
S.append(sign('B215-06', 'F2-ground-2-8OYKz3Vx.jpg@112,75,218,105', 'window', '"Happy to CU" small grey wordmark on the frosted glass', 'Happy to CV',
    lambda w, h: {'bg': None, 'items': [T('Happy to', 0.0, 0.15 * h, 0.5 * w, 0.7 * h, '#7a7e88', 600), T('CV', 0.55 * w, 0.0, 0.45 * w, h, '#7a7e88', 900)]}, conf='med'))
S.append(sign('B215-07', 'F2-ground-2-8OYKz3Vx.jpg@432,120,520,145', 'window', '"Lovely to CU" small grey wordmark on the glass', 'Lovely to CV',
    lambda w, h: {'bg': None, 'items': [T('Lovely to', 0.0, 0.15 * h, 0.55 * w, 0.7 * h, '#7a7e88', 600), T('CV', 0.6 * w, 0.0, 0.4 * w, h, '#7a7e88', 900)]}, conf='med'))
write('B215', S)
