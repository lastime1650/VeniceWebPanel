"""Municipal installation records already linked by MOLIT. Local reference only."""
from ground import *
from urllib.parse import urlparse
import requests,hashlib,time
from PIL import Image
import io
folder=work/'guide-ref';folder.mkdir(exist_ok=True)
known={s['id'] for s in read(Path('public/road-signs/seoul-guide.json'))['signs']}
catalog={p['DRCBRD_SN']:p for p in read(Path('refs/roadsign/data/drcbrd-seoul.json')) if p['DRCBRD_SN']in known}
assert len(catalog)==len(known)
summary=[]
for k,p in sorted(catalog.items()):
    src=p['PIC_INFO'].strip()
    if urlparse(src).hostname!='www.korearoadsign.go.kr' or not src:continue
    summary.append(dict(id=k,name=hashlib.sha256(src.encode()).hexdigest()[:18]+'.jpg',source=src,format=p['DRCBRD_SE'],support=p['HOLDING_TYPE']))
save(work/'guide-list.json',summary)
s=requests.Session()
s.headers['User-Agent']='VeniceWeb-traffic/1.0 (public road record verification)'
seen=set()
for i,r in enumerate(summary):
    if r['name'] in seen:continue
    seen.add(r['name'])
    target=folder/r['name']
    if target.exists():continue
    try:
        response=s.get(r['source'],timeout=9)
        if response.status_code in [403,429]:print('Stop',response.status_code);break
        response.raise_for_status()
        if not response.headers.get('Content-Type','').startswith('image/'):continue
        image=Image.open(io.BytesIO(response.content));image.verify()
        target.write_bytes(response.content)
        if i%30==0:print(i,target.name)
    except Exception as e:print(i,str(e)[:49])
    finally:time.sleep(.74)
print('local',len(list(folder.glob('*.jpg'))),'records',len(summary))
