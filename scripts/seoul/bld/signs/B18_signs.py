"""B18 양재SK허브프리모 — parody signs. Back face (67°, 강남대로42길): captures hnZL3c5A / 091RS-FP.
Main faces 209° / 246° (남부순환로·강남대로 corner): aimed captures (aim.json S209/S246) — added after capture."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
U3 = 'F0-upper-3-hnZL3c5A.jpg@'
S = []


def gop(w, h):
    # green fascia, raised white heavy letters lower right, small plate left, fresh cartoon emblem (two heads, raised arms)
    ex, ey, es = 0.63 * w, 0.05 * h, 0.42 * h
    emb = [Poly([[ex, ey + es], [ex + 0.05 * w, ey + 0.2 * es], [ex + 0.2 * w, ey + 0.2 * es], [ex + 0.25 * w, ey + es]], '#c8463c'),
           Circ(ex + 0.07 * w, ey + 0.45 * es, 0.22 * es, '#e9b48e'), Circ(ex + 0.18 * w, ey + 0.45 * es, 0.22 * es, '#e9b48e'),
           Rect(ex + 0.11 * w, ey - 0.05 * es, 0.03 * w, 0.5 * es, '#e9b48e', 0.01)]
    return {'bg': '#2e6e60', 'items': emb + [T('곱창왕김형재', 0.36 * w, 0.48 * h, 0.62 * w, 0.42 * h, '#f4f4f0', 900, stroke={'w': 0.015, 'c': '#bfc4c0'}),
                                           Rect(0.05 * w, 0.52 * h, 0.17 * w, 0.12 * h, '#f2f2ee'), T('한우곱창전문점', 0.055 * w, 0.53 * h, 0.16 * w, 0.1 * h, '#3a3a3a', 600)]}


S.append(sign('B18-01', U3 + '756,568,1118,664', 'panel', '곱창왕김형제 (green fascia, raised white letters, cartoon emblem, 한우곱창전문점 plate)', '곱창왕김형재', gop,
              note='letters are raised (shadowed) but thin: drawn flat on the panel; downlights above'))
S.append(sign('B18-02', U3 + '655,365,723,516', 'window', '강남성모 안과 / 양재SK허브프리모 2층 (white letters on dark window film)', '강남성무 안과',
              lambda w, h: {'bg': '#2b2d30', 'items': [T('강남성무', 0.05 * w, 0.03 * h, 0.9 * w, 0.16 * h, '#f2f2f2', 700), T('안과', 0.05 * w, 0.22 * h, 0.9 * w, 0.3 * h, '#f2f2f2', 800),
                                                       Rect(0, 0.56 * h, w, 0.01 * h, '#8a8a8a'), T('양재허브프리무', 0.05 * w, 0.6 * h, 0.9 * w, 0.1 * h, '#e0e0e0', 700), T('2층', 0.15 * w, 0.74 * h, 0.7 * w, 0.2 * h, '#f2f2f2', 800)]}))
S.append(sign('B18-03', U3 + '897,43,1094,71', 'window', '세무사 정○태 (white letters on upper glass)', '세무사 한지호',
              lambda w, h: {'bg': None, 'items': [T('세무사 한지호', 0, 0.05 * h, w, 0.9 * h, '#f0f2f4', 500, track=0.3)]}, conf='med', note='middle letter unclear → parody name'))
S.append(sign('B18-04', U3 + '664,184,725,221', 'window', '…치과 (white glass letters, left part hidden by the near building)', '', None, conf='low', occl='left letters hidden', fix={'skip': True}, holdWhy='name hidden'))
# ── main face 209° (podium mass 1, 남부순환로 side) from aimed zooms yCWldpYj; corner 동민치과 from Qqa2KK0p
A1 = 'S209-01-yCWldpYj.jpg@'
A2 = 'S209-11-yCWldpYj.jpg@'
S.append(sign('B18-05', A1 + '500,230,620,258', 'channel', 'GODO ART (white letters on the 5F glass)', 'GODA ART',
    lambda w, h: {'bg': None, 'items': [T('GODA ART', 0, 0.1 * h, w, 0.8 * h, '#f4f4f4', 800)]}))
S.append(sign('B18-06', A1 + '715,195,1030,262', 'box', '하종당한의원 (white lightbox, blue 하종당, dark 한의원; middle hidden by a pine trunk)', '하중당한의원',
    lambda w, h: {'bg': '#f2f2ee', 'items': [T('하중당', 0.04 * w, 0.15 * h, 0.5 * w, 0.7 * h, '#3a7ac0', 800), T('한의원', 0.56 * w, 0.15 * h, 0.4 * w, 0.7 * h, '#4a4a4a', 800)]}, lit='internal', conf='med', occl='pine trunk in front'))
S.append(sign('B18-07', A1 + '1055,180,1340,215', 'channel', '엘치과의원 (beige round logo, dark gold letters)', '엘리치과의원',
    lambda w, h: {'bg': None, 'items': [Circ(0.5 * h, 0.5 * h, 0.45 * h, '#d8c49a')] + Figure(0.5 * h, 0.15 * h, 0.7 * h, '#8a6a3a') + [Circ(0.5 * h, 0.5 * h, 0.45 * h, '#8a6a3a', ring=0.05 * h), T('엘리치과의원', 1.1 * h, 0.1 * h, w - 1.2 * h, 0.8 * h, '#5a4a2a', 800)]}))
S.append(sign('B18-08', A1 + '400,345,1345,442', 'panel', 'long white band: 대입시명문 (blue) 고도미술학원 (red) SINCE 1982 (green SINCE, red 1982)', '대입시명문 고도미슬학원 SINCE 1982',
    lambda w, h: {'bg': '#f4f4f0', 'items': [T('대입시명문', 0.02 * w, 0.4 * h, 0.24 * w, 0.5 * h, '#3a6ac8', 800), T('고도미슬학원', 0.31 * w, 0.18 * h, 0.35 * w, 0.62 * h, '#d0405a', 800),
        T('SINCE', 0.7 * w, 0.08 * h, 0.15 * w, 0.5 * h, '#3a9a6a', 800), T('1982', 0.86 * w, 0.08 * h, 0.12 * w, 0.5 * h, '#d0405a', 800)]}, conf='med', note='band is tilted in view; height from the box'))
S.append(sign('B18-09', A1 + '375,625,820,700', 'panel', '…박피부과의원 3F (orange panel, dark letters) — left part behind leaves', '', None, conf='low', occl='leaves; name incomplete', fix={'skip': True}, holdWhy='name hidden'))
S.append(sign('B18-10', A2 + '333,207,600,305', 'box', 'beige lightbox "장어·?·?게" (dark letters, small red tag) — wording not sure', '', None, conf='low', occl='letters unclear at this range', fix={'skip': True}, holdWhy='partly unreadable'))
S.append(sign('B18-11', A2 + '620,277,858,363', 'channel', '강남성모안과의원 2F (white letters, yellow 안과, yellow 2F disc)', '강남성무안과의원',
    lambda w, h: {'bg': None, 'items': [T('강남성무', 0, 0.1 * h, 0.4 * w, 0.8 * h, '#f4f4f4', 800), T('안과', 0.4 * w, 0.1 * h, 0.2 * w, 0.8 * h, '#f5c400', 800), T('의원', 0.6 * w, 0.1 * h, 0.2 * w, 0.8 * h, '#f4f4f4', 800),
        Circ(0.9 * w, 0.5 * h, 0.4 * h, '#f5c400'), T('2F', 0.9 * w - 0.3 * h, 0.25 * h, 0.6 * h, 0.5 * h, '#1a1a1a', 800)]}, fix={'h': 0.85, 'y': 20.7}, note='box h 2.07 is perspective slant; letters ~0.85 m'))
S.append(sign('B18-12', A2 + '871,330,1002,388', 'channel', '하늘 통증… (white 하늘, red 통증; rest behind the tree)', '', None, conf='low', occl='street tree', fix={'skip': True}, holdWhy='rest behind a tree'))
S.append(sign('B18-13', A2 + '304,371,698,494', 'box', 'm 연세문상영의원 (orange lightbox, white m logo, dark letters, small tag)', '연세윤재성의원',
    lambda w, h: {'bg': '#f08a2a', 'items': [T('m', 0.02 * w, 0.05 * h, 0.14 * w, 0.9 * h, '#ffffff', 900, font='serif'), T('연세윤재성의원', 0.2 * w, 0.2 * h, 0.66 * w, 0.62 * h, '#3a2a1a', 800)]}, lit='internal', fix={'h': 1.1, 'y': 16.9}))
S.append(sign('B18-14', 'S246-01-Qqa2KK0p.jpg@983,277,1272,356', 'channel', '동민치과 (grey raised letters on the corner canopy)', '동빈치과',
    lambda w, h: {'bg': None, 'items': [T('동빈치과', 0, 0.05 * h, w, 0.9 * h, '#d8dade', 800, stroke={'w': 0.01, 'c': '#8a8c90'})]}, note='on the rounded corner; s past the short facet'))
write('B18', S)
