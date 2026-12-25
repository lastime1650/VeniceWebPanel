"""Download the three openly licensed Seoul Metro source tables via the public file forms."""
from pathlib import Path
import requests
folder=Path('data/seoul/tier4-work')
folder.mkdir(exist_ok=True,parents=True)
for key,seq,ext in [('22449','1','csv'),('22486','2','xlsx'),('22443','2','csv')]:
    name='OA-'+key
    dest=folder/(name+'.'+ext)
    url=f'https://data.seoul.go.kr/dataList/{name}/F/1/datasetView.do'
    if dest.exists():continue
    fields={'infId':name,'seq':seq,'seqNo':'','infSeq':'2'}
    target='https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false'
    for m in ['POST','GET']:
        try:
            r=requests.request(m,target,headers={'Referer':url},timeout=20,**({'data':fields} if m=='POST' else {'params':fields}))
            print(name,m,r.status_code,len(r.content),r.headers.get('content-type'))
            if r.ok and len(r.content)>1024 and 'html' not in r.headers.get('content-type','') and (ext!='xlsx' or r.content[:2]==b'PK'):
                dest.write_bytes(r.content);break
        except requests.RequestException as e:print(str(e)[:145])
