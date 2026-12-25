"""B02 양재한신휴플러스 — parody signs, face 231° (강남대로) podium. Captures ByFXAT8l (upper), WtibKX5i (ground).
base 57.42 = sidewalk on this face (the 15 m podium top then sits just above the 3F sign band, as seen)."""
import sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
U = 'F0-upper-1-ByFXAT8l.jpg@'
G = 'F0-ground-1-WtibKX5i.jpg@'
S = []


def chan(parts, logo=None, tag=None, font='gothic-xb', wt=400, italic=0, stroke=None, logo_items=None):
    """channel letters on the wall: parts = [(text, colour)], optional logo (circle colour) left, tag = (text, bg, fg) right"""
    def f(w, h):
        it, x0 = [], 0.0
        if logo: it.append(Circ(0.5 * h, 0.5 * h, 0.4 * h, logo)); x0 = 1.05 * h
        if logo_items: it += logo_items(h); x0 = 1.05 * h
        x1 = w - (0.24 * w if tag else 0)
        n = sum(len(t) for t, _ in parts); x = x0
        for t, c in parts:
            ww = (x1 - x0) * len(t) / n
            if t == '♛':   # crown mark
                it.append(Poly([(x + 0.1 * ww, 0.75 * h), (x + 0.1 * ww, 0.3 * h), (x + 0.3 * ww, 0.5 * h), (x + 0.5 * ww, 0.15 * h), (x + 0.7 * ww, 0.5 * h), (x + 0.9 * ww, 0.3 * h), (x + 0.9 * ww, 0.75 * h)], c))
            else: it.append(T(t, x, 0.1 * h, ww, 0.8 * h, c, wt, font=font, italic=italic, **({'stroke': {'w': stroke[0] * h, 'c': stroke[1]}} if stroke else {})))
            x += ww
        if tag: it += [Rect(x1 + 0.02 * w, 0.45 * h, 0.21 * w, 0.4 * h, tag[1]), T(tag[0], x1 + 0.03 * w, 0.48 * h, 0.19 * w, 0.34 * h, tag[2], 700)]
        return {'bg': None, 'items': it}
    return f


S.append(sign('B02-01', U + '124,400,373,433', 'channel', '쉬유네일&테푸스 양재점 (dark letters, gold crown, green 양재점 tag) — first words unclear', '수유네일 테푸스', chan([('수유네일', '#3a2f2a'), ('♛', '#c9a24a'), ('테푸스', '#3a2f2a')], tag=('양재점', '#3f8f5a', '#ffffff'), font='heavy', italic=0.18), conf='med'))
S.append(sign('B02-02', U + '479,404,655,437', 'channel', '양재 예스치과의원 (orange egg logo, dark 양재, orange 예스치과, dark 의원, phone tag)', '양재 예쓰치과의원', chan([('양재', '#3a3a3a'), ('예쓰치과', '#e5781e'), ('의원', '#3a3a3a')], logo_items=lambda h: [Ell(0.5 * h, 0.52 * h, 0.44 * h, 0.34 * h, '#f0a020', rot=-20), Ell(0.55 * h, 0.55 * h, 0.2 * h, 0.16 * h, '#fff4d8', rot=-20)], stroke=(0.03, '#f4f0e8'))))
S.append(sign('B02-03', U + '796,423,986,458', 'channel', '류혜민 공증인사무소 (black + red 공증인, yellow phone tag 02)579-9900)', '김도윤 공증인사무소', chan([('김도윤', '#1a1a1a'), ('공증인', '#d42a2a'), ('사무소', '#1a1a1a')], tag=('02)579-99OO', '#f5d020', '#1a1a1a'), stroke=(0.03, '#f0f0f0'))))
S.append(sign('B02-04', U + '91,566,274,599', 'channel', '담연 법무사 (dark letters, diamond logo) — left part under the map card', '담원 법무사', chan([('◆', '#8a6a3a'), ('담원 법무사', '#3a2f2a')], italic=0.15), conf='med', occl='Naver map card covers the lower left'))
S.append(sign('B02-05', U + '398,574,539,607', 'channel', '렌트카 1588-8985 (dark letters, yellow number tag)', '렌트카 1588-89OO', chan([('렌트카', '#2a2a2a')], tag=('1588-89OO', '#f5c400', '#1a1a1a'), italic=0.15)))
S.append(sign('B02-06', U + '560,593,700,613', 'panel', 'WEVAPE 575-2784 (black panel white logo + yellow tag)', 'WEVOPE',
    lambda w, h: {'bg': '#1a1a1a', 'items': [T('WEVOPE', 0.04 * w, 0.12 * h, 0.5 * w, 0.76 * h, '#ffffff', 800), Rect(0.58 * w, 0.1 * h, 0.12 * w, 0.8 * h, '#f5d020'), T('575-27OO', 0.72 * w, 0.2 * h, 0.26 * w, 0.6 * h, '#ffffff', 600)]}))
S.append(sign('B02-07', U + '779,578,1054,612', 'channel', '이해와 공감 심리상담센터 (pink flower logo, red letters, phone tag)', '이해와 공감 마음상담센터', chan([('이해와 공감 마음상담센터', '#c8323a')], logo_items=lambda h: [Circ(0.5 * h + 0.2 * h * math.cos(a), 0.5 * h + 0.2 * h * math.sin(a), 0.16 * h, '#e86aa0') for a in [i * 1.2566 for i in range(5)]] + [Circ(0.5 * h, 0.5 * h, 0.12 * h, '#f2d040')], font='round', stroke=(0.035, '#f4f0ec'))))
S.append(sign('B02-08', U + '518,628,705,798', 'window', 'WEVAPE 전자담배 window panels (yellow-green tiles with black logo/letters, 2F)', 'WEVOPE 전자담배',
    lambda w, h: {'bg': None, 'items': [Rect(0.02 * w, 0.02 * h, 0.46 * w, 0.22 * h, '#b8c49a'), T('WEVOPE', 0.06 * w, 0.06 * h, 0.38 * w, 0.14 * h, '#6a6a6a', 700),
        Rect(0.02 * w, 0.27 * h, 0.46 * w, 0.22 * h, '#dfe86a'), T('WEVOPE', 0.06 * w, 0.31 * h, 0.38 * w, 0.14 * h, '#1a1a1a', 800),
        Rect(0.52 * w, 0.27 * h, 0.46 * w, 0.22 * h, '#dfe86a'), T('전자담배', 0.55 * w, 0.29 * h, 0.4 * w, 0.18 * h, '#1a1a1a', 800),
        Rect(0.52 * w, 0.02 * h, 0.46 * w, 0.22 * h, '#b8c49a'), T('전자담배', 0.55 * w, 0.04 * h, 0.4 * w, 0.18 * h, '#6a6a6a', 800),
        Rect(0.02 * w, 0.76 * h, 0.46 * w, 0.22 * h, '#dfe86a')] + lines(0.08 * w, 0.8 * h, 0.3 * w, 0.14 * h, 3, '#3a3a3a')}))
S.append(sign('B02-09', U + '767,711,1044,802', 'window', '공증 window films: 02)579-9900 / 공증 / 변호사 류혜민 / 유언 금전 이혼 번역 (white films, dark letters, 2F)', '공증 · 변호사 김도윤',
    lambda w, h: {'bg': None, 'items': [Rect(0, 0, 0.47 * w, 0.42 * h, '#f0f0f0'), T('02)579-99OO', 0.02 * w, 0.06 * h, 0.43 * w, 0.3 * h, '#c82a2a', 700),
        Rect(0, 0.48 * h, 0.47 * w, 0.5 * h, '#f0f0f0'), T('공증', 0.06 * w, 0.52 * h, 0.35 * w, 0.42 * h, '#1a1a1a', 800),
        Rect(0.5 * w, 0.48 * h, 0.24 * w, 0.5 * h, '#dfe8f2'), T('변호사', 0.52 * w, 0.52 * h, 0.2 * w, 0.18 * h, '#1a2a5a', 700), T('김도윤', 0.52 * w, 0.74 * h, 0.2 * w, 0.2 * h, '#1a2a5a', 800),
        Rect(0.76 * w, 0.48 * h, 0.24 * w, 0.5 * h, '#dfe8f2'), T('유언 금전', 0.78 * w, 0.52 * h, 0.2 * w, 0.18 * h, '#1a2a5a', 700), T('이혼 번역', 0.78 * w, 0.74 * h, 0.2 * w, 0.18 * h, '#1a2a5a', 700)]}))
S.append(sign('B02-10', 'F0-ground-1-WtibKX5i.jpg@10,170,97,228', 'window', '공증 (white film, dark red letters, 2F left)', '공증',
    lambda w, h: {'bg': '#e4eef0', 'items': [T('공증', 0.1 * w, 0.15 * h, 0.8 * w, 0.7 * h, '#4a1a1a', 400, font='myeongjo-xb')]}))
S.append(sign('B02-11', G + '267,297,524,389', 'box', '서울김밥 (yellow lightbox, round emblem, 프리미엄 김밥) — lower edge behind the subway canopy', '서웅김밥',
    lambda w, h: {'bg': '#f6d21c', 'items': [T('프리미엄 김밥', 0.04 * w, 0.28 * h, 0.22 * w, 0.18 * h, '#1a1a1a', 700), Rect(0.04 * w, 0.52 * h, 0.22 * w, 0.06 * h, '#1a1a1a'),
        Circ(0.36 * w, 0.3 * h, 0.16 * h, '#1a1a1a', ring=0.04 * h), T('서웅김밥', 0.3 * w, 0.24 * h, 0.66 * w, 0.66 * h, '#1a1a1a', 400, font='round', italic=0.1)]}, lit='internal', d=0.2, occl='bottom 20% behind canopy'))
S.append(sign('B02-12', G + '524,268,840,388', 'box', '다온약국 (orange lightbox, green cross, white 다온 + green 약 + white 국, green clover logo)', '다운약국',
    lambda w, h: {'bg': '#f26a2a', 'items': [Icon('cross', 0.05 * w, 0.22 * h, 0.5 * h, '#3cbf9a'), Rect(0.19 * w, 0.2 * h, 0.05 * w, 0.6 * h, '#f7e6d6', 0.02),
        T('다운', 0.27 * w, 0.18 * h, 0.27 * w, 0.62 * h, '#ffffff', 400, font='round'), T('약', 0.54 * w, 0.18 * h, 0.13 * w, 0.62 * h, '#3cbf9a', 400, font='round'), T('국', 0.67 * w, 0.18 * h, 0.13 * w, 0.62 * h, '#ffffff', 400, font='round')] +
        [Circ(0.88 * w + 0.1 * h * dx, 0.42 * h + 0.1 * h * dy, 0.1 * h, '#3cbf9a') for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]]}, lit='internal', d=0.2))
S.append(sign('B02-13', G + '840,252,1208,372', 'panel', 'O LENS (white marble fascia, silver letters, 오렌즈 양재역점 small)', 'Q LENS',
    lambda w, h: {'bg': '#e9e8e5', 'items': [T('Q LENS', 0.22 * w, 0.2 * h, 0.56 * w, 0.42 * h, '#8f9296', 300, font='condensed', track=0.2), T('큐렌즈 양재역점', 0.6 * w, 0.72 * h, 0.3 * w, 0.12 * h, '#5a5a5a', 500)]}, note='marble texture not drawn (flat)'))
write('B02', S, base=57.42)
