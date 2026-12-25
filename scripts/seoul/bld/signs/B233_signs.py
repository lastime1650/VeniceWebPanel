"""B233 (강남대로 face 232°: 행복빌딩 left part + CHASIM hair-salon front right). Both panos stand ~4 m above the
footprint pool (sunken rear) → signs use the capture pano ground (A 55.25, B 55.54). The ground floor is mostly hidden
behind the subway-entrance glass canopy. Not recorded: standing posters, 상담 window prints, the 약 sign (next building)."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
A = 'F0-ground-0-YMe6bOJ8.jpg@'
B = 'F0-ground-0-yFZUfg9X.jpg@'
GA = lambda y, **k: dict({'y': round(y - 4.02, 2), 'ground': 55.25}, **k)
GB = lambda y, **k: dict({'y': round(y - 4.31, 2), 'ground': 55.54}, **k)
S = []
S.append(sign('B233-01', A + '320,30,575,80', 'channel', '경진이엔 (silver letters + crest logo) + KYUNGJIN TRADING CO.,LTD. 8F', '경신이엔',
    lambda w, h: {'bg': None, 'items': [*Crest(max(0.07 * w, 0.36 * h), 0.4 * h, 0.34 * h, '#d8d8d8', '#d8d8d8'), T('경신이엔', 0.16 * w, 0.0, 0.82 * w, 0.62 * h, '#d8d8d8', 800), T('KYUNGSIN TRADING CO.,LTD. 8F', 0.2 * w, 0.7 * h, 0.78 * w, 0.24 * h, '#e0e0e0', 600)]},
    conf='med', fix=GA(11.23)))
S.append(sign('B233-02', A + '70,120,320,170', 'box', '카람 법률사무소 (green/white letters) + 이혼전문 변호사 line + 13층 (window band)', '카란 법률사무소',
    lambda w, h: {'bg': '#e8ece8', 'items': [T('카란', 0.02 * w, 0.0, 0.26 * w, 0.66 * h, '#2aa0a0', 900), T('법률사무소', 0.3 * w, 0.06 * h, 0.68 * w, 0.56 * h, '#3a3a3a', 800), Rect(0.0, 0.7 * h, w, 0.3 * h, '#3a3a3a'),
        T('이혼전문 변호사 박하늘 T.02-594-23OO 13층', 0.03 * w, 0.73 * h, 0.94 * w, 0.24 * h, '#f0f0f0', 500)]}, lit='internal', conf='med', fix=GA(10.31), note='personal name changed'))
S.append(sign('B233-03', A + '70,190,320,250', 'box', '법률사무소 유리 (white + yellow letters, blue circle logo) + 변호사 서유리 T.521-8277 6층', '법률사무소 하람',
    lambda w, h: {'bg': '#2a2e36', 'items': [Circ(0.07 * w, 0.36 * h, 0.3 * h, '#4a7ad8'), T('법률사무소', 0.16 * w, 0.06 * h, 0.5 * w, 0.56 * h, '#f2f2f2', 800), T('하람', 0.68 * w, 0.0, 0.3 * w, 0.66 * h, '#f2d020', 900),
        T('이혼전문변호사 정다온 T.521-82OO 6층', 0.03 * w, 0.74 * h, 0.94 * w, 0.22 * h, '#e0e0e0', 500)]}, lit='internal', conf='med', fix=GA(9.46), note='personal name changed'))
S.append(sign('B233-04', A + '320,190,575,245', 'box', 'SAYU 법무법인 사유 (white caps on dark box) + T.6956-4662 9F', 'SAYA 법무법인 사야',
    lambda w, h: {'bg': '#2a2e36', 'items': [T('SAYA', 0.04 * w, 0.04 * h, 0.5 * w, 0.56 * h, '#f2f2f2', 800, track=0.15), T('법무법인 사야', 0.04 * w, 0.64 * h, 0.5 * w, 0.3 * h, '#f2f2f2', 700),
        T('T.6956-46OO', 0.64 * w, 0.1 * h, 0.34 * w, 0.26 * h, '#c0c0c0', 500), T('9F', 0.86 * w, 0.52 * h, 0.12 * w, 0.32 * h, '#c0c0c0', 600)]}, lit='internal', conf='high', fix=GA(9.48)))
S.append(sign('B233-05', A + '65,255,555,325', 'box', '매일피트니스 (lime box, dark letters) + 010 7759 2384 | MAEIL FITNESS & HEALTH CARE 양재역점 | 헬스 FreePT 1:1 PT', '마일피트니스',
    lambda w, h: {'bg': '#c8dc40', 'items': [T('마일피트니스', 0.04 * w, 0.04 * h, 0.62 * w, 0.6 * h, '#1a2a1a', 900), T('010 7759 23OO  |  MAIL FITNESS & HEALTH CARE  양재역점', 0.04 * w, 0.74 * h, 0.84 * w, 0.2 * h, '#1a2a1a', 500),
        T('헬스', 0.88 * w, 0.04 * h, 0.1 * w, 0.18 * h, '#1a2a1a', 700), T('FreePT', 0.84 * w, 0.26 * h, 0.14 * w, 0.18 * h, '#1a2a1a', 700), T('1:1 PT', 0.84 * w, 0.48 * h, 0.14 * w, 0.18 * h, '#1a2a1a', 700)]},
    lit='internal', conf='high', fix=GA(8.65)))
S.append(sign('B233-06', B + '305,355,540,405', 'channel', '행 복 빌 딩 (gold relief letters on the grey stone wall over the entrance)', '행 복 빌 딩',
    lambda w, h: {'bg': None, 'items': [T(c, i * w / 4 + 0.03 * w, 0.05 * h, w / 4 - 0.06 * w, 0.9 * h, '#b89a5a', 700) for i, c in enumerate('행복빌딩')]}, conf='high', fix=GB(7.96), note='generic building name kept'))
S.append(sign('B233-07', A + '710,240,985,285', 'channel', 'CHASIM (pink-silver serif caps on the glass curtain wall) + small phone plate', 'CHASEM',
    lambda w, h: {'bg': None, 'items': [T('CHASEM', 0, 0.05 * h, w, 0.9 * h, '#e8d0d0', 500, font='serif', track=0.12)]}, lit='internal', conf='high', fix=GA(9.02)))
S.append(sign('B233-08', A + '625,250,670,275', 'panel', 'HAIR HEAD SPA small black plate (white caps)', 'HAIR HEAD SPA',
    lambda w, h: {'bg': '#1a1a1a', 'items': [T('HAIR', 0.1 * w, 0.06 * h, 0.8 * w, 0.4 * h, '#f0f0f0', 700), T('HEAD SPA', 0.1 * w, 0.52 * h, 0.8 * w, 0.4 * h, '#f0f0f0', 700)]}, conf='med', fix=GA(9.14), note='generic words'))
write('B233', S)
