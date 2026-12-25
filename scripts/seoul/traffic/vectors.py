"""Exact title matching. Never strip 의2 or substitute another speed."""
from ground import *
import requests,time,re,hashlib
dest=work/'svg';dest.mkdir(exist_ok=True)
local=Path('refs/roadsign/commons-svg/kr-safety')
index={r['title']:r['code'] for r in read(local/'index.json')}
s=requests.Session()
s.headers['User-Agent']='VeniceWeb-traffic/1.0 (Korea map reference, local study)'
if not (work/'hashes.json').exists():
    r=s.get('https://commons.wikimedia.org/w/api.php',params=dict(action='query',generator='allimages',gaiprefix='KR road sign ',gailimit=500,prop='imageinfo',iiprop='url|extmetadata|sha1',iiextmetadatafilter='LicenseShortName',format='json'),timeout=20)
    r.raise_for_status()
    save(work/'hashes.json',r.json())
items={};blocked=False
def priority(k):
    name=k['title'][18:-4]
    order=['329','328','327','309','331','302','129','323','325','322','326']
    return -1 if (local/(name+'.svg')).exists() and hashlib.sha1((local/(name+'.svg')).read_bytes()).hexdigest()==k['imageinfo'][0]['sha1'] else order.index(name) if name in order else 100
for k in sorted(read(work/'hashes.json')['query']['pages'].values(),key=priority):
    title=k['title']
    inf=k['imageinfo'][0]
    lic=inf['extmetadata']['LicenseShortName']['value']
    if lic not in ('South Korea-Gov','Public domain'):continue
    m=re.fullmatch(r'File:KR road sign (\d{3}(?:의\d|-\d+)?)( \(newer\))?\.svg',title)
    if not m:continue
    code=m[1]
    if code in ('132','133','303','321','324') and not m[2]:continue
    file=dest/(code+'.svg')
    same=local/(code+'.svg')
    if same.exists() and hashlib.sha1(same.read_bytes()).hexdigest()==inf['sha1']:
        file.write_bytes(same.read_bytes())
    if not file.exists() and title in index:
        original=local/(index[title]+'.svg')
        if original.exists():file.write_bytes(original.read_bytes())
    if not file.exists():
        if blocked:continue
        for attempt in range(3):
            r=s.get(inf['url'].split('?')[0],timeout=25)
            if r.status_code!=429:break
            time.sleep(max(45,int(r.headers.get('Retry-After','60'))))
        print(code,r.status_code)
        if r.status_code==429:
            print('wait',r.headers.get('Retry-After'))
            blocked=True
            continue
        time.sleep(18)
        if not r.ok or b'<svg' not in r.content:continue
        file.write_bytes(r.content)
    if hashlib.sha1(file.read_bytes()).hexdigest()!=inf['sha1']:print('variant',code);continue
    items[code]=dict(url=inf['descriptionurl'],license=lic,sha256=hashlib.sha256(file.read_bytes()).hexdigest())
    save(work/'vector-source.json',items)
for k in read(local/'index.json'):
    code=k['code']
    if not (code[0]=='4' and k['lic'] in ('South Korea-Gov','Public domain')):continue
    b=(local/(code+'.svg')).read_bytes()
    (dest/(code+'.svg')).write_bytes(b)
    items[code]=dict(url=k['url'],license=k['lic'],sha256=hashlib.sha256(b).hexdigest())
save(work/'vector-source.json',items)
print('sources',len(items))
