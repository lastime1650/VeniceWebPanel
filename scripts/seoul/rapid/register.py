# 건축물대장 표제부 (register-fetch.py 로 받은 것) → 브이월드 바닥에 층수·높이·용도·사용승인일·구조·지붕 채우기
#  같은 필지(PNU) 안에서만 맞춤:
#   1) 이미 대장과 이어진 바닥(층수 있음): 같은 층수 + 건축면적 비 0.5–2 인 대장 동과 짝 → 높이가 비었으면 대장 높이(heit)
#   2) 이어지지 않은 바닥(층수·용도·승인일 없음): 남은 대장 동 중 건축면적 비 0.6–1.67 로 가장 가까운 것
#      (필지에 남은 바닥·주건축물이 하나씩뿐이면 0.4–2.5 까지)
#  대장 높이는 A16 과 같은 출처(같은 대장)라 같은 표시(F_H_A16 / F_H_FL)를 씀. 바꾼 것은 v['reg'] 에 적음.
import os, json, math
DIR = 'C:/VeniceWeb/refs/rapid/register'
_dong = {}

def _load(code):
    if code in _dong: return _dong[code]
    P = {}
    f = os.path.join(DIR, code + '.ndjson')
    if os.path.exists(f):
        for line in open(f, encoding='utf8'):
            r = json.loads(line)
            pnu = code + ('2' if r.get('platGbCd') == '1' else '1') + (r.get('bun') or '0000') + (r.get('ji') or '0000')
            P.setdefault(pnu, []).append(r)
    _dong[code] = P
    return P

def _area(r):
    a = r.get('archArea') or 0
    if a <= 0 and (r.get('totArea') or 0) > 0 and (r.get('grndFlrCnt') or 0) > 0: a = r['totArea'] / r['grndFlrCnt']
    return a

def _ok_h(r):
    h, fl = r.get('heit') or 0, r.get('grndFlrCnt') or 0
    return 2 <= h <= 600 and (fl == 0 or 2.2 <= h / fl <= 8)

def _ymd(s):
    s = (s or '').strip()
    return f'{s[:4]}-{s[4:6]}-{s[6:8]}' if len(s) == 8 and s.isdigit() and s[:4] > '1900' else None

def enrich(vw, area_of, stats):
    groups = {}
    for v in vw:
        if v.get('_reg') or not v.get('pnu') or not str(v['pnu']).startswith('11'): continue
        v['_reg'] = True
        groups.setdefault(v['pnu'], []).append(v)
    for pnu, vs in groups.items():
        regs = [r for r in _load(pnu[:10]).get(pnu, []) if (r.get('grndFlrCnt') or 0) > 0 or (r.get('heit') or 0) > 0]
        if not regs: continue
        used = set()
        A = {id(v): area_of(v) for v in vs}
        # 1) 이어진 바닥
        for v in sorted([v for v in vs if (v.get('fl') or 0) > 0], key=lambda v: -A[id(v)]):
            best = None
            for k, r in enumerate(regs):
                if k in used or (r.get('grndFlrCnt') or 0) != v['fl']: continue
                ra = _area(r); a = A[id(v)]
                if ra <= 0 or a <= 0: continue
                q = abs(math.log(ra / a))
                if q < math.log(2) and (best is None or q < best[1]): best = (k, q)
            if best:
                used.add(best[0]); r = regs[best[0]]
                if not (v.get('h') or 0) and _ok_h(r):
                    v['h'] = float(r['heit']); v['reg'] = 'h'; stats['regH'] = stats.get('regH', 0) + 1
        # 2) 이어지지 않은 바닥
        un = [v for v in vs if not ((v.get('fl') or 0) > 0 or v.get('use') or v.get('ymd'))]
        free = [k for k in range(len(regs)) if k not in used]
        lone = len(un) == 1 and len([k for k in free if regs[k].get('mainAtchGbCd') == '0']) == 1
        for v in sorted(un, key=lambda v: -A[id(v)]):
            a = A[id(v)]; best = None
            for k in free:
                if k in used: continue
                r = regs[k]; ra = _area(r)
                if ra <= 0 or a <= 0: continue
                q = abs(math.log(ra / a))
                lim = math.log(2.5) if (lone and r.get('mainAtchGbCd') == '0') else math.log(1.67)
                if q < lim and (best is None or q < best[1]): best = (k, q)
            if not best: continue
            used.add(best[0]); r = regs[best[0]]
            v['fl'] = int(r.get('grndFlrCnt') or 0); v['ug'] = int(r.get('ugrndFlrCnt') or 0)
            if _ok_h(r): v['h'] = float(r['heit'])
            v['use'] = r.get('mainPurpsCdNm') or v.get('use'); v['ymd'] = _ymd(r.get('useAprDay')) or v.get('ymd'); v['st'] = r.get('strctCdNm') or v.get('st')
            if not v.get('nm') and (r.get('bldNm') or '').strip(): v['nm'] = r['bldNm'].strip()
            if not v.get('dong') and (r.get('dongNm') or '').strip(): v['dong'] = r['dongNm'].strip()
            v['reg'] = 'link'; stats['regLink'] = stats.get('regLink', 0) + 1
    return stats
