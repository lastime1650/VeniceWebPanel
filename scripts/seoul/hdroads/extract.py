# 정밀도로지도 54 세트 → 한 모양의 요소 목록 (지도 좌표, y = 정표고) → work/elements.pkl
#  옛 스키마(A1…C6) 와 새 2024 스키마(NT·RM·RS·SF) 를 같은 이름으로 맞춤:
#   B2 선 (Type, Kind)  ← RM1 (LineType, LineKind)
#   B3 표시 (Type, Kind) ← RM2 (MarkType, MarkKind) — 번호 체계 다름: mark 'schema' 로 구분
#   C3 방호·연석        ← RS1 (Kerb) → Type 4, SF1 → Type 'SF1'
#   A2 링크             ← NT2
#   C1/C6/B1/C4         ← SF3/SF4/SF2/SF5
# 사용: python -I extract.py [out.pkl]
import sys, os, glob, pickle, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hdshp import ROOT, sets, read_layer

WORK = 'C:/VeniceWeb/data/seoul/hdroads-work'

MAP = {  # 파일 레이어 → (정규 레이어, 필드 바꾸기)
    'A1_NODE': ('A1', {}), 'A2_LINK': ('A2', {}), 'A3_DRIVEWAYSECTION': ('A3', {}), 'A4_SUBSIDIARYSECTION': ('A4', {}),
    'B1_SAFETYSIGN': ('B1', {}), 'B2_SURFACELINEMARK': ('B2', {}), 'B3_SURFACEMARK': ('B3', {}),
    'C1_TRAFFICLIGHT': ('C1', {'postID': 'PostID'}), 'C1_TRAFFICLIGH': ('C1', {}), 'C3_VEHICLEPROTECTIONSAFETY': ('C3', {}),
    'C4_SPEEDBUMP': ('C4', {}), 'C5_HEIGHTBARRIER': ('C5', {}), 'C6_POSTPOINT': ('C6', {}),
    'NT1_NODE': ('A1', {'NodeType1': 'NodeType'}), 'NT2_LINK': ('A2', {'L_LinKID': 'L_LinkID', 'ToNodeID': 'ToNodeId'}),
    'RM1_LANELINE': ('B2', {'LineType': 'Type', 'LineKind': 'Kind', 'R_linkID': 'R_LinkID', 'L_linkID': 'L_LinkID'}),
    'RM2_ROADMARKING': ('B3N', {'MarkType': 'Type', 'MarkKind': 'Kind'}),
    'RS1_ROADBORDER': ('C3N', {'L_LinKID': 'L_LinkID'}), 'SF1_BARRIER': ('C3SF', {}),
    'SF2_TRAFFICSIGN': ('B1N', {}), 'SF3_TRAFFICLIGHT': ('C1N', {}), 'SF4_SUPPORTPOST': ('C6N', {}), 'SF5_SPEEDBUMP': ('C4N', {}),
    'RS2_ROADSTRUCTURE': ('A3N', {}), 'PW1_PATHWAY': ('PW', {}), 'RM3_PARKINGLOT': ('PK', {}),
}


def date_of(a):
    d = a.get('UpdateDate') or a.get('SurveyDate') or ''
    d = d.strip()
    if len(d) == 4 and d.startswith('2'):   # '2310' = 2023-10
        d = '20' + d + '01'
    return d[:8].ljust(8, '0')


def main(out):
    t0 = time.time()
    els = []
    for s in sets():
        grp = 'gu' if s.startswith('서울특별시_') else ('road' if s.startswith('서울특별시도') else 'special')
        for f in glob.glob(f'{ROOT}/{s}/SEC*/*/*.shp'):
            lay = os.path.basename(f)[:-4]
            if lay not in MAP:
                continue
            nl, ren = MAP[lay]
            sec = f.replace('\\', '/').split('/')[-3]
            for r in read_layer(f):
                a = {ren.get(k, k): v for k, v in r['attr'].items()}
                els.append(dict(lay=nl, set=s, grp=grp, sec=sec, kind=r['kind'], parts=[p.astype('float64') for p in r['parts']],
                                attr=a, date=date_of(a), id=a.get('ID', '')))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'wb') as fh:
        pickle.dump(els, fh, protocol=5)
    print(len(els), 'elements', round(time.time() - t0, 1), 's')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else WORK + '/elements.pkl')
