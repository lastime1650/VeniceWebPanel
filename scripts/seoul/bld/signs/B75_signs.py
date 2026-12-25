"""B75 (beige tiled office tower, 강남대로 face 69°) — parody signs. base = 강남대로 sidewalk (capture panos ~59.8; footprint pool 57.75 is
the lane behind). The SC band is longer than either frame: left end from ZiQvBi_Q, right end from 7bnsWmCL, joined on the face
(the 'c' of chartered located from both views: u 8.88 m, 0.66 m out)."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
S = []
S.append(sign('B75-01', ['F7-ground-1-ZiQvBi_Q.jpg@703,240,1400,375', 'F7-ground-0-7bnsWmCL.jpg@0,205,572,382'], 'box',
    'Standard Chartered SC제일은행 band (deep blue-violet box, white lowercase wordmark, blue/green S ribbon logo; Korean name at the right end)', 'standard charterd SC제이은행',
    lambda w, h: {'bg': '#3a3aa8', 'items': [Poly([(0.02 * w, 0.62 * h), (0.045 * w, 0.2 * h), (0.06 * w, 0.2 * h), (0.035 * w, 0.62 * h)], '#3aa0e8'), Poly([(0.035 * w, 0.8 * h), (0.06 * w, 0.38 * h), (0.075 * w, 0.38 * h), (0.05 * w, 0.8 * h)], '#4ac860'),
        T('standard charterd', 0.09 * w, 0.18 * h, 0.6 * w, 0.62 * h, '#f2f2f8', 500), T('SC제이은행', 0.76 * w, 0.25 * h, 0.2 * w, 0.5 * h, '#f2f2f8', 600)]},
    lit='internal', conf='high', fix={'s': 0.4549, 'w': 9.5, 'h': 1.18}, views=[{'src': 'two-frame join', 'panos': ['ZiQvBi_Q', '7bnsWmCL']}],
    note='bank brand altered (Chartered→charterd, 제일→제이); joined from two frames'))
write('B75', S)
