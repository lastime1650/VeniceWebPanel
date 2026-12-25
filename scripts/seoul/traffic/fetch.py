"""Public tables only. Reproduce the portal's download limit check. No media/feeds."""
from pathlib import Path
import requests,hashlib
root=Path('refs/traffic/work');root.mkdir(parents=True,exist_ok=True)
origin='https://www.data.go.kr'
s=requests.Session()
for ident,page in [('FILE_000000003688288','15144351/fileData'),('FILE_000000007788430','15028200/standard')]:
    name=root/(page[:8]+('.md' if page.startswith('15028200') else '.csv'))
    if name.exists():continue
    source=origin+'/data/'+page+'.do'
    s.get(source,timeout=24).raise_for_status()
    p=dict(atchFileId=ident,fileDetailSn='1')
    headers={'Referer':source,'X-Requested-With':'XMLHttpRequest'}
    res=s.post(origin+'/cmm/cmm/check-limit.json',data=p,headers=headers,timeout=20)
    res.raise_for_status()
    if res.json().get('needCaptcha')!=False:raise SystemExit('Portal requests manual validation')
    r=s.get(origin+'/cmm/cmm/fileDownload.do',params=p,headers={'Referer':source},timeout=50)
    r.raise_for_status()
    print(r.status_code,r.headers.get('Content-Type'),len(r.content),r.headers.get('Content-Disposition','')[:127])
    if b'html' in r.content[:300] or not r.headers.get('Content-Disposition'):continue
    name.write_bytes(r.content)
    print(name,hashlib.sha256(r.content).hexdigest(),r.content[:6])
# Follow std-download-manager.js, keep projection and traffic inventory attributes locally.
import math,json
from collections import Counter
for ident in ['15028200','15013094']:
    dest=root/(ident+'-seoul.json')
    if dest.exists():continue
    h=s.get(origin+'/download/columList.json',params={'pk':ident,'ext':'JSON'},timeout=20).json()
    total=h['totalCount'];rows=[];found=Counter()
    params={'publicDataPk':ident,'totalCount':total,'perPage':10000,**{k:h['tableVO'][k] for k in ['colNmList','svcTableNm']}}
    for page in range(1,math.ceil(total/10000)+1):
        r=s.get(origin+'/download/standard.json',params={**params,'page':page},timeout=45)
        r.raise_for_status()
        rr=r.json()
        print(ident,page,len(rr))
        for row in rr:
            a={j['columNm']:row.get(j['columCode']) or '' for j in h['columList']}
            try:lon,lat=float(a['경도']),float(a['위도'])
            except ValueError:continue
            if not (126.75<lon<127.2 and 37.41<lat<37.72):continue
            if not any(str(a[k]).startswith('서울') for k in ('소재지지번주소','소재지도로명주소','관리기관명','제공기관명')) and a.get('시도명')!='서울특별시':continue
            found[a.get('설치목적구분',a.get('단속구분'))]+=1
            rows.append({k:v for k,v in a.items() if k in ['경도','위도','시군구명','단속구분','단속구간위치구분','카메라대수','설치목적구분','데이터기준일자','설치장소','설치연도','관리기관명','도로노선방향']})
    print(total,len(rows),found)
    if rows:dest.write_text(json.dumps(dict(total=total,rows=rows),ensure_ascii=False),'utf8')
