"""B01 = 양재역 station structures (elevator tower, exit 12 canopy). Their signs are public transit signage (station name plates
3호선·신분당선 양재(서초구청) 342 D08 Yangjae 良才 ヤンジェ, elevator pictogram, exit-number canopy bands). Recorded, NOT parodied
(official signage, real text kept), and HELD: the plates sit on the elevator tower / exit canopies, which the B01 footprint
doesn't model (ray hits a far face at 15.8 m, plate width 4.7 m vs ~2 m real) → hand over to the station-exit models."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
S = []
plate = lambda w, h: {'bg': '#3a3c40', 'radius': 0.5 * h, 'items': [T('3호선·신분당선', 0.06 * w, 0.18 * h, 0.22 * w, 0.2 * h, '#ffffff', 600), Circ(0.1 * w, 0.66 * h, 0.2 * h, '#ef7c1c'), T('342', 0.06 * w, 0.56 * h, 0.08 * w, 0.2 * h, '#ffffff', 700),
    Circ(0.2 * w, 0.66 * h, 0.2 * h, '#d4003b'), T('D08', 0.16 * w, 0.56 * h, 0.08 * w, 0.2 * h, '#ffffff', 700), T('양 재', 0.3 * w, 0.08 * h, 0.26 * w, 0.56 * h, '#ffffff', 800), T('(서초구청)', 0.57 * w, 0.24 * h, 0.22 * w, 0.3 * h, '#ffffff', 600),
    T('Yangjae  良才  ヤンジェ', 0.3 * w, 0.64 * h, 0.6 * w, 0.24 * h, '#ffffff', 600)]}
S.append(sign('B01-01', 'F2-ground-1-wX01u65C.jpg@420,123,893,276', 'panel', 'station name plate on the granite elevator tower (dark rounded plate, white text, 342 orange / D08 red line badges)', '3호선·신분당선 양재(서초구청)', plate,
    conf='high', fix={'skip': True}, note='public transit signage: real text kept; HELD for the station-exit models'))
S.append(sign('B01-02', 'F2-upper-1-wX01u65C.jpg@548,402,727,581', 'panel', 'elevator pictogram plate (dark rounded square, white ↑↓ and figures) above the name plate', '엘리베이터',
    lambda w, h: {'bg': '#3a3c40', 'radius': 0.12 * w, 'items': [T('↑↓', 0.25 * w, 0.08 * h, 0.5 * w, 0.3 * h, '#ffffff', 800), Icon('heart', 0.3 * w, 0.45 * h, 0.4 * w, '#ffffff')]}, conf='med', fix={'skip': True}, note='pictogram simplified; HELD as B01-01'))
write('B01', S)
