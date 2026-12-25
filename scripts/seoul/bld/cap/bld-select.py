import json, math, glob, os
BID=os.environ['BID']
J=json.load(open('refs/roadview/yangjae/bld/'+BID+'/los.json'))
rows=J['rows']
T=[]
for n in glob.glob('public/seoul-trees/*.json'):
  if n.endswith('index.json'): continue
  t=json.load(open(n))['t']
  for i in range(0,len(t),3): T.append((t[i],t[i+1]))
F=json.load(open('public/replica/yangjae.forest.json',encoding='utf-8'))
for o in F['objects']:
  for t in o.get('trees',[]): T.append((t[0],t[1]))
fm={f['name']:f for f in J['faces']}
def mid(f):
  e=f['edges'][len(f['edges'])//2];return ((e[0][0]+e[1][0])/2,(e[0][1]+e[1][1])/2)
def trees_on(r,f):
  mx,mz=mid(f);c=0;dx,dz=mx-r['x'],mz-r['z'];L=math.hypot(dx,dz)
  for (x,z) in T:
    t=((x-r['x'])*dx+(z-r['z'])*dz)/(L*L)
    if 0.05<t<0.95 and abs((x-r['x'])*dz-(z-r['z'])*dx)/L<3.0: c+=1
  return c
for r in rows: r['trees']=trees_on(r,fm[r['face']]); r['vis']=round((r['v3']+r['v12']+r['v24'])/3,2)
sel={}
for f in J['faces']:
  if f['len']<5 and not f['name'].startswith('ARC'): continue
  R=[r for r in rows if r['face']==f['name'] and r['vis']>=0.4 and r['d']<=110]
  def score(r,want): return r['vis']*2 - abs(r['inc']-want)/45 - r['trees']*0.15 - max(0,r['d']-60)/60
  good=[r for r in R if r['vis']>=0.6] or R
  perp=sorted(good,key=lambda r:r['inc']+max(0,r['d']-50)/4+r['trees']*5)[:1]
  used={r['id'] for r in perp};obl=[]
  for side in ((-1,1) if f['len']>=10 or f['name'].startswith('ARC') else ()):
    o=sorted([r for r in R if r['side']==side and 30<=r['inc']<=75 and r['id'] not in used],key=lambda r:-score(r,50))[:1];obl+=o;used|={r['id'] for r in o}
  sel[f['name']]=[('perp',r) for r in perp]+[('obl'+('L' if r['side']<0 else 'R'),r) for r in obl]
ids={}
for fn,lst in sel.items():
  print(fn, fm[fn]['len'])
  for k,r in lst:
    print('  %-5s %s d %5.1f inc %3d vis g/m/t %.2f/%.2f/%.2f trees %d date %s'%(k,r['id'],r['d'],r['inc'],r['v3'],r['v12'],r['v24'],r['trees'],r['date']))
    ids.setdefault(r['id'],[]).append((fn,k))
print(len(ids),'panos')
json.dump({'select':{fn:[[k,r] for k,r in lst] for fn,lst in sel.items()},'panos':ids},open('refs/roadview/yangjae/bld/'+BID+'/plan.json','w'),indent=1)
