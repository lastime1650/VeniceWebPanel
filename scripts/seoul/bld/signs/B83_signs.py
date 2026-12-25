"""B83 DORCO building (glass tower, 강남대로 face 249°) — parody signs. Angels Garden cafe and FOR REST seen from 6uzO6Yji belong to the
low buildings behind (osm@-7149,1796 and the cafe south of it), not B83 → recorded with those buildings."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
S = []
S.append(sign('B83-01', 'F0-ground-0-aufuH3sQ.jpg@455,182,642,239', 'channel', 'DORCO (white/silver caps over the entrance canopy)', 'DORKO',
    lambda w, h: {'bg': None, 'items': [T('DORKO', 0, 0.05 * h, w, 0.9 * h, '#f0f0f0', 800, track=0.05)]}, conf='high', sides='#9a9a9a', note='oblique (50°)'))
S.append(sign('B83-02', 'F0-ground-2-aufuH3sQ.jpg@437,380,512,573', 'channel', '도루코 P ↓ 2.3M (white letters on the dark grey parking-entrance column)', '도르코 P 2.3M',
    lambda w, h: {'bg': None, 'items': [T('도르코', 0.1 * w, 0.0, 0.8 * w, 0.12 * h, '#eeeeee', 700), T('P', 0.15 * w, 0.14 * h, 0.7 * w, 0.4 * h, '#eeeeee', 800),
        T('↓', 0.3 * w, 0.6 * h, 0.4 * w, 0.18 * h, '#eeeeee', 700), T('2.3M', 0.1 * w, 0.82 * h, 0.8 * w, 0.14 * h, '#eeeeee', 700)]}, conf='high', note='clearance 2.3 m kept (safety info)'))
write('B83', S)
