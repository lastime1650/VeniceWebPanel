"""B239 IB Tower (beige stone, 남부순환로350길 face 151°) — parody signs. The 통영항 수산민족 seafood shop (02-577-3633, murals,
window films) is on the neighbouring low building in front (osm@-6970,…); the PARKING / SEHAN RF SYSTEM plates in the F0 shots
belong to the 세한RF building opposite (rays miss B239)."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
A = 'F7-ground-0-LN695sRE.jpg@'
S = []
S.append(sign('B239-01', A + '820,367,1189,454', 'channel', 'IB Tower (gold serif letters on a dark bronze fascia over the parking entrance)', 'IV Tower',
    lambda w, h: {'bg': '#2a2826', 'items': [T('IV Tower', 0.06 * w, 0.12 * h, 0.88 * w, 0.76 * h, '#c8aa6a', 800, font='serif')]}, conf='high', sides='#8a7040', note='letters on a dark fascia box (box + letters)'))
S.append(sign('B239-02', A + '496,575,655,725', 'panel', '노래방 (gold-olive letters on a dark red panel beside the entrance)', '노래빵',
    lambda w, h: {'bg': '#7a1a1a', 'items': [T('노래빵', 0.06 * w, 0.12 * h, 0.88 * w, 0.32 * h, '#c8b060', 800, font='serif')]}, conf='med', note='panel at street level, lower part blank'))
write('B239', S)
