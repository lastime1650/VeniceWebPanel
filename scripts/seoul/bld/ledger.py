"""건축물대장 (국토교통부 건축HUB, 공공데이터포털) for one parcel → refs/roadview/<area>/bld/<id>/ledger.json
  python scripts/seoul/bld/ledger.py yangjae B10 11680 11800 0953 0011
Key: .secrets/datagokr.key (local only, never copied into refs/public or logs). Title (표제부) + per-floor (층별개요)."""
import json, sys, urllib.request, urllib.parse, os
area, bid, sg, bj, bun, ji = sys.argv[1:7]
KEY = open('C:/VeniceWeb/.secrets/datagokr.key').read().strip()
def get(op):
    out = []; page = 1
    while True:
        q = urllib.parse.urlencode({'sigunguCd': sg, 'bjdongCd': bj, 'platGbCd': '0', 'bun': bun, 'ji': ji, 'numOfRows': 100, 'pageNo': page, '_type': 'json'})
        url = f'https://apis.data.go.kr/1613000/BldRgstHubService/{op}?serviceKey={KEY}&{q}'
        r = json.loads(urllib.request.urlopen(url, timeout=30).read().decode('utf8'))
        body = r['response']['body']; it = body.get('items') or {}; it = it.get('item', []) if isinstance(it, dict) else []
        out += it if isinstance(it, list) else [it]
        if len(out) >= int(body.get('totalCount', 0)) or not it: return out
        page += 1
title = get('getBrTitleInfo'); floors = get('getBrFlrOulnInfo')
keep = ('bldNm', 'dongNm', 'mainPurpsCdNm', 'etcPurps', 'strctCdNm', 'roofCdNm', 'heit', 'grndFlrCnt', 'ugrndFlrCnt', 'archArea', 'totArea', 'useAprDay', 'rideUseElvtCnt', 'platArea', 'newPlatPlc')
T = [{k: t.get(k) for k in keep} for t in title]
F = sorted([{k: f.get(k) for k in ('dongNm', 'flrGbCdNm', 'flrNo', 'flrNoNm', 'mainPurpsCdNm', 'etcPurps', 'area', 'strctCdNm')} for f in floors], key=lambda f: (f['flrGbCdNm'] != '지상', f['flrNo']))
out = f'C:/VeniceWeb/refs/roadview/{area}/bld/{bid}/ledger.json'
json.dump({'source': '건축물대장 (국토교통부 건축HUB via 공공데이터포털)', 'parcel': f'{sg}-{bj}-{bun}-{ji}', 'title': T, 'floors': F}, open(out, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
for t in T: print(t)
for f in F: print(f['flrGbCdNm'], f['flrNoNm'], f['mainPurpsCdNm'], '|', f['etcPurps'], f['area'])
