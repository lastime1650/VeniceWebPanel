"""Flag signs whose parody name is the real name (the user's rule: every business name slightly altered;
only public/transit/government signage keeps real text). Compares the shop-name tokens of `real` and `parodyText`
and the text items drawn in the design, ignoring phone numbers, digits and generic words.
  python scripts/seoul/bld/signs/verbatim.py [B…]"""
import json, re, sys, glob, os
R = 'refs/roadview/yangjae/signs/'
GENERIC = set('''약 약국 안경 콘택트 사진관 노래방 노래연습장 골프연습장 세무회계 법무법인 법률사무소 공인중개사 부동산 피트니스 헬스 한의원 치과 의원 내과 소아과 피부과 정형외과 이비인후과 안과
 병원 클리닉 미용실 헤어 네일 카페 커피 COFFEE CAFE 상가 빌딩 타워 센터 주차장 입구 출구 B1 B2 1F 2F 3F 4F 5F 6F 7F 8F 9F 층 점 본점 지점 양재점 양재역점 양재역 도곡점 서초 강남 강남양재역점 직영
 매장 본사 전문점 PT FreePT 1:1 HAIR HEAD SPA GOLF HEALTH CHIC AFFORDABLE DESIGN YOUR LIFE FITNESS 영업시간 상담 예약 문의 연중무휴 주차 가능 평일 토요일 점심시간 소금구이 양념구이 포장판매 고기류 돼지갈비 생등심 소갈비 풍천장어
 메뉴 SALE OPEN 24 Hours 로또 1등 P IN OUT
 logo emblem relief plates plate panel film window graphics graphic strip disc photo food menu brush circle text lines mark roundel star gold R'''.split())
PUBLIC = re.compile(r'국민연금|제한높이|장애인 주차|공영|PUBLIC|국회의원|역|출구|서초구|구청|보건소|민원|경찰|소방|우체국|주민센터|도시철도|지하철|Line|Exit|STATION|버스')


def toks(s):
    s = re.sub(r'[\d\-\.\)\(:/+]+[O0-9]*', ' ', s or '')           # phones, digits
    return [t for t in re.split(r'[\s·,|&\'"!?~\[\]{}<>“”‘’「」…·•\-]+', s) if len(t) >= 2 and t not in GENERIC]


# Reviewed exceptions: the flagged token is a generic word (trade, treatment, menu, place, slogan-free description), not a name.
EXCEPT = {
 'B02-10': 'generic word 공증 (notary)', 'B02-13': 'name altered O→Q LENS (LENS generic)', 'B06-08': 'generic 남성커트 (men\'s cut)',
 'B11-07': 'generic PC (PC cafe); name altered 게임이너즈', 'B11-10': 'generic 휴대폰 할인매점', 'B11-15': 'generic 약 / Pharmacy / 藥', 'B11-20': 'generic 의원 / 본관',
 'B218-02': 'generic 등록번호 line (name altered 양재솔…, owner anonymised)', 'B218-16': 'altered OLIVE YUNG', 'B218-17': 'altered OLIVE YUNG', 'B218-20': 'description word (rooster relief, no text)',
 'B05-01': 'generic 교육센터학원; name altered HOWSUL', 'B08-02': 'generic Coffee', 'B09-01': 'generic 필라테스 & PT; name altered 숨in숨', 'B09-04': 'generic PT 필라테스',
 'B10-04': 'generic treatment words 이명·난청', 'B114-07': 'slogan altered (우리가 찾던…); 바삭하고 담백한 generic', 'B12-02': 'generic 형사전문 · 가사전문', 'B12-07': 'generic dental treatment words',
 'B13-02': 'generic 재활의학과; name altered 서울춘', 'B19-04': 'generic 진료과목 list', 'B19-09': 'generic clinic words', 'B19-10': 'generic clinic words', 'B19-11': 'generic clinic words',
 'B217-01': 'description (emblem, no text)', 'B217-04': 'place word GANGNAM; name altered D&Q', 'B221-06': 'description; names replaced (김태윤/오세린)', 'B221-12': 'description; generic treatment words',
 'B222-02': 'description (logo, no text)', 'B234-08': 'generic 세계맥주; name altered 비어랑', 'B24-02': 'description (window graphics)', 'B24-08': 'description (strip)',
 'B27-03': 'generic menu 국내산 생등뼈', 'B27-05': 'generic treatment words', 'B28-03': 'generic 2인실', 'B28-04': 'generic 신축원룸텔 (new studio rooms)', 'B328-06': 'description (emblem, no text)',
 'B35-05': 'generic 공증', 'B35-06': 'altered DA BU', 'B40-07': 'place words 서초 양재점', 'B94-02': 'generic Cafe; number altered 235', 'B114-10': 'description (logo)', 'B114-12': 'description (photo panel drawn as shapes)',
 'B218-18': 'description (emblem)', 'B02-05': 'generic 렌트카 (car rental) + altered phone', 'B02-08': 'generic 전자담배; brand altered WEVOPE', 'B02-09': 'generic 공증; person replaced (김도윤)', 'B243-04': 'generic 별관 소금구이 (annex, salt grill)', 'B36-04': 'altered GX52',
}


PHONE = re.compile(r'(?<![\dO])(?:0\d{1,2}|1\d{3})?[\s\-\.\)]*[\dO]{3,4}[\s\-\.]*[\dO]{4}(?![\dO])')


def phones(s):
    """phone-like numbers as digit strings ('O' kept: an O placeholder means the digit was altered)"""
    return [re.sub(r'[^\dO]', '', m.group(0)) for m in PHONE.finditer(s or '')]


def same_number(a, b):
    """True when the placed number repeats the real one: same tail digits, no O placeholder (area codes may be absent on either side)"""
    n = min(len(a), len(b), 8)
    if n < 7: return False
    diff = sum(1 for x, y in zip(a[-n:], b[-n:]) if x != y)
    return diff < 4 or a.startswith('010')   # fewer than 4 of the last digits changed, or a personal 010 number still drawn


def phone_check(sg):
    real = phones(sg.get('real') or '')
    placed = [ph for it in (sg.get('design') or {}).get('items', []) if it.get('t') == 'text' for ph in phones(it.get('s'))]
    rep = [ph for ph in placed if any(same_number(ph, r) for r in real)]
    unver = [ph for ph in placed if not real and not ph.endswith('OOOO')]
    rep += [ph for ph in placed if ph.startswith('010') and ph not in rep]
    return placed, rep, unver


INV = {x['id']: x for x in json.load(open(R + 'inventory.json', encoding='utf8'))['signs']} if os.path.exists(R + 'inventory.json') else {}


def main(bids):
    bad = []; exc = []; ph_n = 0; ph_bad = []; ph_unv = []
    for p in sorted(glob.glob(R + '*/signs.json')):
        bid = os.path.basename(os.path.dirname(p))
        if bids and bid not in bids: continue
        for sg in json.load(open(p, encoding='utf8'))['signs']:
            if (sg.get('fix') or {}).get('skip'): continue
            real = sg.get('real') or ''
            if sg.get('public') or PUBLIC.search(sg.get('parodyText') or ''): continue   # public signage keeps real text
            rt = set(toks(real))
            pl, rep, unv = phone_check(INV.get(sg['id'], sg)); ph_n += len(pl)   # final art (after collect.py)
            if rep and not sg.get('skip'): ph_bad.append((sg['id'], rep))
            if unv and not sg.get('skip'): ph_unv.append((sg['id'], unv))
            items = [it for it in (sg.get('design') or {}).get('items', []) if it.get('t') == 'text' and it.get('s')]
            big = max(items, key=lambda it: it['w'] * it['h'] * min(1, len(it['s']) / 2), default=None)   # the name lettering
            why = []
            pt = set(toks(sg.get('parodyText')))
            if pt and pt <= rt: why.append('parody name = real')
            if big:
                bt = set(toks(big['s']))
                if bt and bt <= rt: why.append('main lettering = real: ' + big['s'])
            if why:
                if sg['id'] in EXCEPT: exc.append((sg['id'], EXCEPT[sg['id']]))
                else: bad.append((bid, sg['id'], '; '.join(why), sg.get('parodyText'), real[:60]))
    for b in bad: print(*b, sep=' | ')
    if '--exceptions' in sys.argv:
        for e in exc: print('EXCEPTION', *e, sep=' | ')
    for x in ph_bad: print('PHONE = real', *x, sep=' | ')
    for x in ph_unv: print('PHONE unverified (real number not recorded)', *x, sep=' | ')
    print(ph_n, 'placed phone numbers;', len(ph_bad), 'repeat the real number;', len(ph_unv), 'signs with unverified numbers')
    print(len(bad), 'unexplained flags;', len(exc), 'reviewed generic-word exceptions')


if __name__ == '__main__': main({a for a in sys.argv[1:] if not a.startswith('--')})
