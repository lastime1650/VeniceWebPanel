# hdroads 공용: 선 스타일표 (정밀도로지도 B2 Type/Kind → 그릴 모양), 표본 뽑기
#  모양·치수 = 노면표시 설치·관리 매뉴얼 / 도로교통법 시행규칙 별표6, 길이·간격 일부는 양재 항공 맞춤값(도로 세션 j1)으로 확인
import math
import numpy as np

WORK = 'C:/VeniceWeb/data/seoul/hdroads-work'
GROUND = 'C:/VeniceWeb/public/seoul-ground'

# 치수 = dims.json (코드별 치수표, 근거 포함) — 생성기는 이 표만 읽음
import json, os
DIMS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'dims.json'), encoding='utf8'))

# 색: Type 첫 자리 1 노랑, 2 흰, 3 파랑
COLORS = {'1': 'y', '2': 'w', '3': 'b'}


def dash_of(kind, pattern, speed):
    """점선 [칠, 빔] (m) 또는 None(실선) — dims.json dash 표"""
    if pattern == '1':
        return None
    d = DIMS['dash'].get(kind) or DIMS['dash']['default']
    fast = speed is not None and speed > d.get('speed_split', 1e9)
    return tuple(d['fast'] if fast else d['slow'])


def style_of(t, kind, speed=None, solid_side=None):
    """(색, 겹, 무늬, 폭, 점선) 또는 None(안 그림).
    겹선 실선+점선(Type x24): solid_side = 'L' 기록 진행 방향 왼쪽이 실선 / 'R' 오른쪽 / None 판정 못 함(두 선 다 실선으로 — 넘지 못함 쪽 안전, 목록으로 감사 세션 확인)"""
    if not t or len(t) != 3 or t[0] not in COLORS or kind in ('599', '999', ''):
        return None
    col, dbl, pat = COLORS[t[0]], t[1] == '2', t[2]
    width = (DIMS['width'].get(kind) or DIMS['width']['default'])['w']
    if pat == '1':
        d1 = d2 = None
    elif pat == '2':
        d1 = d2 = dash_of(kind, '2', speed)
    elif pat == '4':           # 겹선 실선+점선: d1 = 왼쪽(+옆), d2 = 오른쪽 선
        dd = dash_of(kind, '2', speed)
        d1, d2 = (None, dd) if solid_side == 'L' else (dd, None) if solid_side == 'R' else (None, None)
    else:                      # 3 등 드문 무늬: 점선으로
        d1 = d2 = dash_of(kind, '2', speed)
    gap = (DIMS['double_gap'].get(col) or DIMS['double_gap']['default'])['half']
    return dict(c=col, dbl=dbl, w=width, d1=d1, d2=d2, kind=kind, type=t, gap=gap)


def style_key(st):
    return (st['c'], st['dbl'], st['w'], st['d1'], st['d2'], st.get('gap', 0.15))


def cumlen(xy):
    return np.r_[0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]


def resample(xy, step):
    d = cumlen(xy)
    if d[-1] < 1e-6:
        return xy[:1].copy(), d[:1]
    n = max(1, int(math.ceil(d[-1] / step)))
    t = np.linspace(0, d[-1], n + 1)
    return np.c_[np.interp(t, d, xy[:, 0]), np.interp(t, d, xy[:, 1])], t
