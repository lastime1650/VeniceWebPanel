"""Look up current apartment registers even when the footprint PNU is for a demolished parcel."""
import re,json
from pathlib import Path
from collections import defaultdict
out=Path('refs/residence')
rows=json.loads((out/'approach-retail-source.json').read_text('utf8'))['rows']
def dong(s):
 m=re.fullmatch(r'\s*(?:제\s*)?0*([1-9]\d{0,3})\s*동?\s*',s or '')
 return int(m.group(1))if m else None
def pnu(bj,r):
 return bj+('2'if r.get('platGbCd')=='1'else'1')+(r.get('bun')or'0000')+(r.get('ji')or'0000')
def key(bj,num,levels):return f'{bj}:{num}:{levels}'
def collect():
 fields='mgmBldrgstPk platPlc newPlatPlc bldNm dongNm mainAtchGbCd mainPurpsCdNm etcPurps archArea totArea heit grndFlrCnt hhldCnt useAprDay'.split()
 search=defaultdict(set)
 for r in rows:
  if r['floors']<6:continue
  for n in r['ngii']:
   if n.get('bj')and dong(n['an']):search[n['bj']].add((dong(n['an']),r['floors']))
 titles=defaultdict(list)
 for bj,items in sorted(search.items()):
  path=Path('refs/rapid/register')/(bj+'.ndjson')
  if not path.exists():continue
  with path.open(encoding='utf8')as f:
   for line in f:
    if '동'not in line:continue
    t=json.loads(line)
    if (t.get('grndFlrCnt')or 0)<6:continue
    num=dong(t.get('dongNm'));fl=t.get('grndFlrCnt')
    if (num,fl)in items:
     titles[key(bj,num,fl)].append({**{k:t.get(k)for k in fields},'pnu':pnu(bj,t)})
 (out/'approach-retail-titles.json').write_text(json.dumps(titles,ensure_ascii=False,indent=1),'utf8')
 print('district codes',len(search),'keys',len(titles),'title rows',sum(map(len,titles.values())))
if __name__=='__main__':collect()
