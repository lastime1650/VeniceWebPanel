"""B94 Hilton Garden Inn 서울강남 (강남대로 face 70°) — parody signs. base = 강남대로 sidewalk (capture panos 59.05–59.49; the
footprint pool 56.04 comes from the lower street behind)."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
C = 'F2-ground-0-ae1BOaMs.jpg@'
S = []
S.append(sign('B94-01', 'F2-ground-1-SrCB6SAE.jpg@455,42,1080,142', 'channel', 'Hilton Garden Inn (white serif letters + red square with white four-petal emblem) on the dark porte-cochère fascia', 'Hilten Gardin Inn',
    lambda w, h: {'bg': None, 'items': [Rect(0.0, 0.05 * h, 0.11 * w, 0.9 * h, '#c8202a'), *Petals(0.055 * w, 0.5 * h, 0.38 * h, 4, '#ffffff', rot=45, width=0.55),
        T('Hilten Gardin Inn', 0.13 * w, 0.08 * h, 0.87 * w, 0.84 * h, '#f2f2f2', 700, font='serif')]}, lit='internal', conf='high'))
S.append(sign('B94-02', C + '605,275,785,330', 'channel', 'Cafe 253 (red neon script "Cafe" + white "253") behind/on the curtain wall above the cafe', 'Cafe 235',
    lambda w, h: {'bg': None, 'items': [T('Cafe', 0, 0.05 * h, 0.5 * w, 0.9 * h, '#e8303a', 700, font='script'), T('235', 0.52 * w, 0.05 * h, 0.46 * w, 0.9 * h, '#f2f2f2', 600)]},
    lit='neon', conf='med', note='neon letters may hang inside the glass (curtain wall) — Blender: put 5 cm behind the glazing'))
S.append(sign('B94-03', C + '152,398,405,450', 'panel', 'CAFE 253 (white serif caps on a dark grey plate over the cafe door)', 'CAFE 235',
    lambda w, h: {'bg': '#4a4c50', 'items': [T('CAFE 235', 0.08 * w, 0.1 * h, 0.84 * w, 0.8 * h, '#f2f2f2', 700, font='serif')]}, conf='high'))
write('B94', S, base=59.3)
