"""B36 SEOHEE TOWER — parody signs. Face 120° entrance (SKu61XCp), face 300° 강남대로37길 side (4MA675Qs).
The 치킨… / Cheese… shop seen from pIXjW_9h belongs to the low building in front (osm@-7265,1977), not B36."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
E = 'F2-ground-0-SKu61XCp.jpg@'
W = 'F7-ground-0-4MA675Qs.jpg@'
S = []
S.append(sign('B36-01', E + '1000,288,1333,339', 'channel', 'SEOHEE TOWER (white italic caps over the entrance canopy)', 'SEOHWI TOWER',
    lambda w, h: {'bg': None, 'items': [T('SEOHWI TOWER', 0, 0.05 * h, w, 0.9 * h, '#f2f2f2', 800, italic=0.15)]}, conf='high', sides='#8a8a8a'))
S.append(sign('B36-02', W + '560,410,1009,452', 'channel', '양재퍼스트정형외과의원 (white 양재퍼스트 + gold 정형외과 + white 의원 on the black fascia)', '양재퍼스터정형외과의원',
    lambda w, h: {'bg': None, 'items': [T('양재퍼스터', 0, 0.08 * h, 0.44 * w, 0.84 * h, '#d8dcf0', 800), T('정형외과', 0.45 * w, 0.08 * h, 0.4 * w, 0.84 * h, '#d8a83a', 800), T('의원', 0.86 * w, 0.08 * h, 0.14 * w, 0.84 * h, '#d8dcf0', 800)]},
    conf='high', occl='right end behind a pine'))
S.append(sign('B36-03', W + '694,519,945,560', 'window', 'window headings 정 통 신 경 (white, short gold bar above each) under the band', '정 통 신 경',
    lambda w, h: {'bg': None, 'items': sum([[Rect(i * 0.25 * w + 0.03 * w, 0.0, 0.14 * w, 0.06 * h, '#d8a83a'), T(t, i * 0.25 * w + 0.02 * w, 0.14 * h, 0.16 * w, 0.4 * h, '#f2f2f2', 800)] for i, t in enumerate('정통신경')], [])
        + lines(0.0, 0.62 * h, 0.95 * w, 0.3 * h, 2, '#e0e0e0')}, conf='med', occl='lower part behind shrubs'))
S.append(sign('B36-04', W + '440,355,533,435', 'box', 'GS25-style convenience store panel B1F (white box, purple script + blue GS25)', 'GX52 B1F',
    lambda w, h: {'bg': '#f4f4f8', 'items': [T('나도', 0.04 * w, 0.15 * h, 0.3 * w, 0.7 * h, '#5a3a8a', 800, font='serif'), T('GX52', 0.4 * w, 0.25 * h, 0.55 * w, 0.5 * h, '#3a8ad0', 900)]}, lit='internal', conf='med',
    note='convenience-store brand altered (GS25→GX52)'))
write('B36', S)
