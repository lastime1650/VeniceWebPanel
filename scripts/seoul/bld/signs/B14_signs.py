"""B14 (beige tower, 남부순환로350길 corner) — parody signs. The 2F sign band wraps the corner (새롬이야기 on one side, 세정회계법인 on the other);
single oblique views disagree on face and height (y 8.0 vs 12.9 for a band tagged 2F) → designs ready, placement HELD for multi-view."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
S = []
S.append(sign('B14-01', 'signs/B13/cap/F1-upper-1-NkbJXdPn.jpg@750,220,1180,340', 'channel', '새롬이야기 2F (navy-blue letters on the beige band, small 2F)', '새봄이야기 2F',
    lambda w, h: {'bg': None, 'items': [T('새봄이야기', 0, 0.1 * h, 0.82 * w, 0.8 * h, '#25407e', 800), T('2F', 0.86 * w, 0.1 * h, 0.14 * w, 0.4 * h, '#25407e', 700)]},
    conf='med', fix={'skip': True}, note='HELD: corner band; views disagree (face 228 y 8.0 / face 319 y 12.9) while the tag says 2F'))
S.append(sign('B14-02', 'F3-upper-1-vrd8sIua.jpg@876,652,1104,728', 'panel', '세정회계법인 (blue panel band round the corner, white letters)', '세종회계법인',
    lambda w, h: {'bg': '#1f4f9a', 'items': [T('세종회계법인', 0.05 * w, 0.15 * h, 0.9 * w, 0.7 * h, '#ffffff', 800)]}, conf='med', fix={'skip': True},
    note='HELD with B14-01 (same corner band)'))
write('B14', S)
