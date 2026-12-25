import json, math
# nearby buildings: shared replica list (blds.json: id, pts flat ring, h) → [{ring, h}]
NB='C:/Users/Administrator/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/side-session-notes/local_f9ccbd29-d236-4030-8afc-e0992819d8b7/bld-tools/blds.json'
import os
BID=os.environ['BID'];KEY=[float(v) for v in os.environ['KEY'].split(',')];HT=float(os.environ['HT'])
B=[dict(ring=[[o['pts'][i],o['pts'][i+1]] for i in range(0,len(o['pts']),2)],h=o.get('h') or 10,id=o['id']) for o in json.load(open(NB,encoding='utf-8'))]
for o in B:
  if o['ring'][0]!=o['ring'][-1]: o['ring'].append(o['ring'][0])
def inside(r,x,z):
  c=False;j=len(r)-1
  for i in range(len(r)):
    xi,zi=r[i];xj,zj=r[j]
    if (zi>z)!=(zj>z) and x<(xj-xi)*(z-zi)/(zj-zi)+xi: c=not c
    j=i
  return c
b06=next((b for b in B if b['id']==BID), None) or [b for b in B if inside(b['ring'],KEY[0],KEY[1])][0];R=b06['ring'][:-1] if b06['ring'][0]==b06['ring'][-1] else b06['ring']
others=[b for b in B if b is not b06]
P=json.load(open('C:/VeniceWeb/refs/roadview/yangjae/bld/'+BID+'/panos-known.json',encoding='utf-8'))
# faces: edges; group the arc (short edges between (-7143.9,2110.5) and (-7123.3,2094)) as CYL
n=len(R);edges=[]
for i in range(n):
  a,b=R[i],R[(i+1)%n];L=math.hypot(b[0]-a[0],b[1]-a[1])
  if L<0.5: continue
  nx,nz=-(b[1]-a[1])/L,(b[0]-a[0])/L;mx,mz=(a[0]+b[0])/2,(a[1]+b[1])/2
  if inside(R,mx+nx*0.5,mz+nz*0.5): nx,nz=-nx,-nz
  edges.append(dict(a=a,b=b,L=L,n=(nx,nz)))
def bear(nx,nz): return (math.degrees(math.atan2(nx,-nz))+360)%360
faces=[];run=[]
def flush():
  global run
  if len(run)>=2: faces.append(dict(name=f"ARC{sum(1 for f in faces if f['name'].startswith('ARC'))+1}",edges=run))
  elif run: faces.append(dict(name=f"F{len(faces)+1}-{round(bear(*run[0]['n'])):03d}",edges=run))
  run=[]
for e in edges:
  if e['L']<4.5: run.append(e); continue
  flush(); faces.append(dict(name=f"F{len(faces)+1}-{round(bear(*e['n'])):03d}",edges=[e]))
flush()
for f in faces: f['len']=sum(e['L'] for e in f['edges'])
def segx(p,q,a,b):
  d1=(q[0]-p[0],q[1]-p[1]);d2=(b[0]-a[0],b[1]-a[1]);den=d1[0]*d2[1]-d1[1]*d2[0]
  if abs(den)<1e-9: return None
  t=((a[0]-p[0])*d2[1]-(a[1]-p[1])*d2[0])/den;u=((a[0]-p[0])*d1[1]-(a[1]-p[1])*d1[0])/den
  return t if 0<t<1 and 0<=u<=1 else None
bb=[(min(x for x,_ in o['ring']),max(x for x,_ in o['ring']),min(z for _,z in o['ring']),max(z for _,z in o['ring'])) for o in others]
def visible(cam,pt,th):
  for o,(x0,x1,z0,z1) in zip(others,bb):
    if max(cam[0],pt[0])<x0 or min(cam[0],pt[0])>x1 or max(cam[1],pt[1])<z0 or min(cam[1],pt[1])>z1: continue
    r=o['ring'];h=o['h'] or 10
    for i in range(len(r)-1):
      t=segx(cam,pt,r[i],r[i+1])
      if t is not None and h>=2.5+(th-2.5)*t: return False
  for i in range(n):   # self
    t=segx(cam,pt,R[i],R[(i+1)%n])
    if t is not None and t<0.97: return False
  return True
# ground-level panos only: drop tunnel panos (alt > 4 m below the max of panos within 20 m)
for q in P:
  near=[o['alt'] for o in P if o.get('alt') is not None and math.hypot(o['x']-q['x'],o['z']-q['z'])<20]
  q['under']=q.get('alt') is not None and near and q['alt']<max(near)-4
def dist_ring(x,z): 
  d=1e9
  for i in range(n):
    a,b=R[i],R[(i+1)%n];ex,ez=b[0]-a[0],b[1]-a[1];t=max(0,min(1,((x-a[0])*ex+(z-a[1])*ez)/(ex*ex+ez*ez)));d=min(d,math.hypot(x-a[0]-ex*t,z-a[1]-ez*t))
  return d
cands=[q for q in P if not q['under'] and dist_ring(q['x'],q['z'])<=120]
rows=[]
for q in cands:
  cam=(q['x'],q['z'])
  for f in faces:
    vis={3:0,round(HT*0.5,1):0,round(HT*0.9,1):0};tot=0;inc=[];
    for e in f['edges']:
      k=max(1,int(e['L']/2))
      for s in range(k):
        u=(s+0.5)/k;pt=(e['a'][0]+(e['b'][0]-e['a'][0])*u+e['n'][0]*0.3,e['a'][1]+(e['b'][1]-e['a'][1])*u+e['n'][1]*0.3)
        vx,vz=cam[0]-pt[0],cam[1]-pt[1];dl=math.hypot(vx,vz);cosi=(vx*e['n'][0]+vz*e['n'][1])/dl
        tot+=1
        if cosi<=0.05: continue
        for th in vis:
          if visible(cam,pt,th): vis[th]+=1
        inc.append(math.degrees(math.acos(min(1,cosi))))
    if tot and max(vis.values())>0:
      e=f['edges'][len(f['edges'])//2];mx=(e['a'][0]+e['b'][0])/2;mz=(e['a'][1]+e['b'][1])/2
      side=math.copysign(1,(cam[0]-mx)*(-e['n'][1])+(cam[1]-mz)*(e['n'][0]))
      rows.append(dict(id=q['id'],x=q['x'],z=q['z'],date=q.get('date'),face=f['name'],d=round(math.hypot(cam[0]-mx,cam[1]-mz),1),inc=round(sum(inc)/len(inc)) if inc else None,side=int(side),v3=round(vis[3]/tot,2),v12=round(list(vis.values())[1]/tot,2),v24=round(list(vis.values())[2]/tot,2)))
json.dump(dict(faces=[dict(name=f['name'],len=round(f['len'],1),edges=[[e['a'],e['b'],[round(e['n'][0],3),round(e['n'][1],3)]] for e in f['edges']]) for f in faces],rows=rows),open('C:/VeniceWeb/refs/roadview/yangjae/bld/'+BID+'/los.json','w'),indent=1)
print('faces',[(f['name'],round(f['len'],1)) for f in faces]);print('cands',len(cands),'rows',len(rows))
for f in faces:
  r=[x for x in rows if x['face']==f['name']]
  print(f['name'],'panos seeing',len(r),'best v24',max([x['v24'] for x in r],default=0),'best v3',max([x['v3'] for x in r],default=0))
