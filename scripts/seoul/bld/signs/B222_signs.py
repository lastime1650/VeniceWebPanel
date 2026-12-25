"""B222 (glass office tower, 남부순환로 side). Only shop signage: PASCUCCI café in the recessed corner entrance (face 351/80).
The curved '진입…' canopy is a free-standing parking-ramp shelter (street object, not facade) → not recorded here.
Tower faces carry no signs in any capture."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
A = 'F6-ground-1-63nffin5.jpg@'
REC = 'recessed glass wall of the corner entrance: rays hit the footprint corner, centred on face 351 instead'
S = []
S.append(sign('B222-01', A + '1037,258,1317,321', 'channel', 'PASCUCCI (thin cream/white caps) on the black wall of the recessed café front', 'PASCUCHI',
    lambda w, h: {'bg': None, 'items': [T('PASCUCHI', 0, 0.05 * h, w, 0.9 * h, '#e8e0d0', 400, track=0.2)]}, lit='internal', conf='med',
    fix={'face': 351, 'faceI': 7, 's': 0.5, 'posConf': 'low'}, note=REC))
S.append(sign('B222-02', A + '1173,414,1217,473', 'channel', 'round yellow-gold coffee-cup logo disc on the black wall', 'cup logo disc',
    lambda w, h: {'bg': None, 'items': [Circ(0.5 * w, 0.5 * h, 0.48 * min(w, h), '#e8b840'), Poly([(0.3 * w, 0.36 * h), (0.62 * w, 0.36 * h), (0.58 * w, 0.66 * h), (0.34 * w, 0.66 * h)], '#3a2a1a'), Circ(0.66 * w, 0.48 * h, 0.08 * min(w, h), '#3a2a1a', ring=0.04 * min(w, h)), Rect(0.26 * w, 0.68 * h, 0.44 * w, 0.05 * h, '#3a2a1a')]}, lit='internal', conf='med',
    fix={'face': 351, 'faceI': 7, 's': 0.62, 'y': 2.97, 'posConf': 'low'}, note=REC))
write('B222', S)
