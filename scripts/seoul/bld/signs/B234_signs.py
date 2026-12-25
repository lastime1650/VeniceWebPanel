"""B234 (8F commercial on 강남대로, face 230°). Two panos (GJ4o6edz, SVrUm5Dg) disagree by a constant +0.05 s (0.7 m)
and 0.2 m height on the same signs → each sign gets the mean (pano A: s+0.028, y−0.1; pano B: s−0.028, y+0.1).
Not recorded: lotto yellow banners and A-boards, the LED window display (changing content), standing posters, parking pylon."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from sgn import T, Rect, Circ, Icon, Poly, lines, sign, write
from sgn import Ell, Arc, Shield, Petals, Crest, Face, Figure
A = 'F0-ground-0-GJ4o6edz.jpg@'
B = 'F0-ground-0-SVrUm5Dg.jpg@'
fa = lambda s, y, **k: dict({'s': round(s + 0.028, 4), 'y': round(y - 0.1, 2)}, **k)
fb = lambda s, y, **k: dict({'s': round(s - 0.028, 4), 'y': round(y + 0.1, 2)}, **k)
TWO = [{'src': 'both panos, mean of the two', 'panos': ['GJ4o6edz', 'SVrUm5Dg']}]
S = []
S.append(sign('B234-01', A + '0,160,480,280', 'channel', '싱글골프스쿨 (white + green letters, green golfer roundel) + SINGLE GOLF SCHOOL + 578-8036 B2', '싱글골프클럽',
    lambda w, h: {'bg': None, 'items': [Circ(0.07 * w, 0.32 * h, 0.3 * h, '#2aa060')] + Figure(0.065 * w, 0.08 * h, 0.46 * h, '#f2f2f2', 'golf') + [Rect(0, 0, 0, 0, '#00000000'), T('싱글', 0.16 * w, 0.06 * h, 0.22 * w, 0.56 * h, '#f2f2f2', 900), T('골프', 0.39 * w, 0.06 * h, 0.24 * w, 0.56 * h, '#3ac86a', 900),
        T('클럽', 0.64 * w, 0.06 * h, 0.22 * w, 0.56 * h, '#f2f2f2', 900), T('SINGLE GOLF CLUB', 0.36 * w, 0.72 * h, 0.3 * w, 0.12 * h, '#e0e0e0', 600), T('578-80OO  B2', 0.7 * w, 0.82 * h, 0.2 * w, 0.14 * h, '#d0d0d0', 600)]},
    lit='internal', conf='high', fix=fa(0.1623, 4.81), views=TWO))
S.append(sign('B234-02', A + '645,230,985,320', 'channel', 'BC 법무법인 한바다 (white letters, blue BC tile) + 02-529-3111 6F', '법무법인 한나래',
    lambda w, h: {'bg': None, 'items': [Rect(0.0, 0.1 * h, 0.1 * w, 0.48 * h, '#2a5ac8'), T('BC', 0.01 * w, 0.18 * h, 0.08 * w, 0.32 * h, '#ffffff', 900), T('법무법인 한나래', 0.13 * w, 0.06 * h, 0.85 * w, 0.62 * h, '#f2f2f2', 800),
        T('02-529-31OO 6F', 0.68 * w, 0.78 * h, 0.3 * w, 0.18 * h, '#d0d0d8', 600)]}, lit='internal', conf='high', fix=fa(0.5951, 4.78)))
S.append(sign('B234-03', A + '770,0,1030,75', 'channel', '법무법인 산음 (white + yellow letters) + www.sanm-law.co.kr + 02-573-4864 (top band, right half)', '법무법인 산들',
    lambda w, h: {'bg': None, 'items': [T('법무법인', 0.0, 0.05 * h, 0.55 * w, 0.62 * h, '#f2f2f2', 800), T('산들', 0.58 * w, 0.0, 0.4 * w, 0.72 * h, '#f2d040', 900), T('02-573-48OO', 0.55 * w, 0.78 * h, 0.4 * w, 0.2 * h, '#d0d0d0', 500)]},
    lit='internal', conf='med', fix=fa(0.6716, 7.37), occl='top cut by the frame'))
S.append(sign('B234-04', B + '610,15,790,60', 'channel', 'SANM logo (blue/white caps) left of the 법무법인 letters', 'SANDL',
    lambda w, h: {'bg': None, 'items': [T('SANDL', 0, 0.05 * h, w, 0.9 * h, '#3a7ad8', 900)]}, lit='internal', conf='med', fix=fb(0.4896, 7.27)))
S.append(sign('B234-05', B + '140,20,560,80', 'channel', '아이필 안경 2F (white glasses icon + white letters) + T.573-114x', '아이핏 안경 2F',
    lambda w, h: {'bg': None, 'items': [Circ(0.065 * w, 0.45 * h, 0.3 * h, '#e8e8e8', ring=0.07 * h), Circ(0.175 * w, 0.45 * h, 0.3 * h, '#e8e8e8', ring=0.07 * h), Rect(0.1 * w, 0.4 * h, 0.04 * w, 0.06 * h, '#e8e8e8'), T('아이핏 안경 2F', 0.28 * w, 0.06 * h, 0.7 * w, 0.66 * h, '#e8e8e8', 700),
        T('T.573-11OO', 0.6 * w, 0.8 * h, 0.2 * w, 0.18 * h, '#c0c0c0', 500)]}, lit='internal', conf='med', fix=fb(0.2101, 7.18)))
S.append(sign('B234-06', B + '75,355,240,425', 'box', '서초 강남 직업소개소 (white letters on a dark box) + T.010-578-8024', '서초 강남 일자리소개소',
    lambda w, h: {'bg': '#4a4e56', 'items': [T('서초 강남', 0.06 * w, 0.06 * h, 0.88 * w, 0.34 * h, '#f2f2f2', 800), T('일자리소개소', 0.06 * w, 0.44 * h, 0.88 * w, 0.34 * h, '#f2f2f2', 800), T('T.010-578-80OO', 0.06 * w, 0.82 * h, 0.5 * w, 0.14 * h, '#f2c020', 600)]},
    lit='internal', conf='med', fix=fb(0.0598, 3.6), note='generic name'))
S.append(sign('B234-07', A + '40,305,110,400', 'box', 'P parking box (white P on dark)', 'P',
    lambda w, h: {'bg': '#4a4e56', 'items': [T('P', 0.1 * w, 0.1 * h, 0.8 * w, 0.8 * h, '#f2f2f2', 900)]}, lit='internal', conf='high', fix=fa(0.0535, 3.75), views=TWO))
S.append(sign('B234-08', A + '120,310,280,400', 'box', '세계맥주 (cream letters on dark) + 비어링 red plate + B1', '세계맥주 비어랑',
    lambda w, h: {'bg': '#4a4e56', 'items': [T('세계맥주', 0.06 * w, 0.06 * h, 0.88 * w, 0.52 * h, '#e8dcc0', 900), Rect(0.1 * w, 0.66 * h, 0.5 * w, 0.26 * h, '#c83a3a'), T('비어랑', 0.14 * w, 0.68 * h, 0.42 * w, 0.22 * h, '#ffffff', 700),
        T('B1', 0.72 * w, 0.66 * h, 0.2 * w, 0.28 * h, '#c83a3a', 800)]}, lit='internal', conf='high', fix=fa(0.1294, 3.78), views=TWO))
S.append(sign('B234-09', A + '290,335,775,410', 'box', '싸다김밥 (dark box, teal pills, white/orange letters, round mascot) + 김밥·우동전문점 + phone pill', '싸고김밥',
    lambda w, h: {'bg': '#3a4048', 'items': [Rect(0.06 * w, 0.32 * h, 0.2 * w, 0.32 * h, '#3ac0b0'), T('김밥·우동전문점', 0.07 * w, 0.36 * h, 0.18 * w, 0.24 * h, '#1a2a2a', 600), Circ(0.35 * w, 0.48 * h, 0.42 * h, '#f2a030')] + Face(0.35 * w, 0.5 * h, 0.3 * h, '#f8e0c0', '#3a2a1a') + [Rect(0, 0, 0, 0, '#00000000'),
        T('싸고김밥', 0.41 * w, 0.12 * h, 0.3 * w, 0.76 * h, '#f4f4f4', 900), Rect(0.74 * w, 0.32 * h, 0.2 * w, 0.32 * h, '#3ac0b0'), T('1661-00OO', 0.75 * w, 0.36 * h, 0.18 * w, 0.24 * h, '#1a2a2a', 600)]},
    lit='internal', conf='high', fix=fa(0.3683, 3.79)))
S.append(sign('B234-10', A + '780,350,885,420', 'box', '로또명당 (white letters on dark) + 뮤직마트 yellow line', '로또명가 뮤직마트',
    lambda w, h: {'bg': '#4a4e56', 'items': [T('로또명가', 0.06 * w, 0.08 * h, 0.88 * w, 0.5 * h, '#f2f2f2', 900), T('뮤직마트', 0.2 * w, 0.68 * h, 0.6 * w, 0.24 * h, '#f2c020', 700)]}, lit='internal', conf='high', fix=fa(0.6028, 3.78)))
S.append(sign('B234-11', B + '965,345,1145,415', 'box', '노래연습장 (white letters on dark) + B1 + 휴노래방 red plate', '노래연습장 쉼노래방',
    lambda w, h: {'bg': '#4a4e56', 'items': [T('노래연습장', 0.04 * w, 0.06 * h, 0.92 * w, 0.52 * h, '#f2f2f2', 900), T('B1', 0.04 * w, 0.66 * h, 0.12 * w, 0.28 * h, '#c83a3a', 800), Rect(0.4 * w, 0.64 * h, 0.56 * w, 0.32 * h, '#c83a3a'),
        T('쉼노래방', 0.44 * w, 0.66 * h, 0.48 * w, 0.28 * h, '#ffffff', 700)]}, lit='internal', conf='high', fix=fb(0.754, 3.64), views=TWO, note='generic words'))
S.append(sign('B234-12', B + '1150,345,1335,415', 'box', '골프연습장 (white letters on dark) + 싱글골프스쿨 red plate + 578-8036 yellow plate', '골프연습장',
    lambda w, h: {'bg': '#4a4e56', 'items': [T('골프연습장', 0.04 * w, 0.06 * h, 0.92 * w, 0.52 * h, '#f2f2f2', 900), Rect(0.02 * w, 0.66 * h, 0.44 * w, 0.28 * h, '#c83a3a'), T('싱글골프클럽', 0.04 * w, 0.68 * h, 0.4 * w, 0.24 * h, '#ffffff', 600),
        Rect(0.5 * w, 0.66 * h, 0.48 * w, 0.28 * h, '#f2c020'), T('578-80OO', 0.52 * w, 0.68 * h, 0.44 * w, 0.24 * h, '#2a2a2a', 800)]}, lit='internal', conf='high', fix=fb(0.8885, 3.63)))
S.append(sign('B234-13', A + '795,480,875,510', 'panel', '로또명당 small yellow plate over the lotto shop door', '로또명가',
    lambda w, h: {'bg': '#f2d020', 'items': [T('로또명가', 0.06 * w, 0.1 * h, 0.88 * w, 0.8 * h, '#1a1a1a', 900)]}, conf='med', fix=fa(0.6043, 2.89)))
write('B234', S)
