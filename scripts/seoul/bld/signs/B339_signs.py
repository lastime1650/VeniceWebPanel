"""B339 (4F brick corner building, 남부순환로350길; GS25 at ground floor). Only the GS25 fascia is on this building:
the 석암生 소금구이 board, 양재닭집 board and the 노래방 signs seen in these captures sit on neighbours (rays miss B339).
GS25 band: both views see it at 57–69° on different faces of a chamfered corner, and a 2-view locate does not
converge (out −3…+1.5 m) → placed from the more frontal YVymLQkX view on face 240, posConf low."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
B = 'F10-ground-0-YVymLQkX.jpg@'
S = []
S.append(sign('B339-01', B + '497,525,925,588', 'channel', 'GS25 fascia on the dark grey band: sky-blue bracket stripes, "Lifestyle Platform" white letters, white GS + sky-blue 25 letters', 'GX25 Lifestyle Plaza',
    lambda w, h: {'bg': None, 'items': [Rect(0.0, 0.0, 0.45 * w, 0.18 * h, '#5ac0e0'), Rect(0.0, 0.0, 0.03 * w, 0.95 * h, '#5ac0e0'), T('Lifestyle Plaza', 0.05 * w, 0.3 * h, 0.4 * w, 0.4 * h, '#f0f0f0', 600),
        T('GX', 0.5 * w, 0.0, 0.1 * w, 0.95 * h, '#f4f4f4', 900), T('25', 0.6 * w, 0.0, 0.08 * w, 0.95 * h, '#5ac0e0', 900), Rect(0.74 * w, 0.0, 0.26 * w, 0.18 * h, '#5ac0e0'), Rect(0.97 * w, 0.0, 0.03 * w, 0.8 * h, '#5ac0e0')]},
    lit='internal', conf='med', fix={'posConf': 'low'}, note='convenience-store brand altered; corner wrap uncertain (see docstring)'))
write('B339', S)
