"""Match surveyed surface access nodes and station links with public facility records."""
from spatial import *
from collections import Counter,defaultdict
from scipy.spatial import cKDTree
from marker_spacing import separate
from shapely.ops import nearest_points
import csv,openpyxl,re
data=read(dest/'inventory.json')
city=seoul()
def clean(s):return re.sub(r'\(.*?\)|\s|[·ㆍ.]','',str(s)).removesuffix('역')
def ref(s):return str(s).strip().replace('번','').replace(' ','').replace('출구','')
def rows(p):return list(csv.reader(open(p,encoding='cp949',errors='replace')))
canopy={}
for row in rows(work/'OA-22449.csv')[1:]:
    if not row[1]:continue
    try:w=float(row[5])
    except ValueError:w=0
    canopy[(clean(row[2]),ref(row[3]))]=(int(row[1]),w,row[7])
equipment=defaultdict(list)
sheet=openpyxl.load_workbook(work/'OA-22486.xlsx',read_only=True,data_only=True).active
for _,_,n,name,_,_,where,levels,way in sheet.iter_rows(min_row=3,values_only=True,max_col=9):
    m=re.search(r'(\d+(?:-\d+)?)\s*번\s*(?:출입구|출구)',str(where))
    if not m or not re.search(r'(^|[-~→])(?:1F|F1|지상|G|지면)',str(levels).replace(' ','')):continue
    equipment[(clean(name),m[1])].append(1 if '상' in str(way) else -1)
for row in rows(work/'OA-22443.csv')[1:]:
    if '지상' in (row[6],row[9]) and '출' in row[5]:
        equipment[(clean(row[2]),ref(row[5]))].append(1 if '상' in row[4] else -1)
def parse(wkt):
    return np.array([local(float(x),float(y)) for x,y in re.findall(r'([\d.]+) ([\d.]+)',wkt)])
nodes={};links=defaultdict(list)
for r in rows(next((root/'seoul-open').glob('*연계*.csv')))[1:]:
    if r[0]=='NODE' and r[1]:nodes[r[2]]=(parse(r[1])[0],clean(r[15]),r[16]=='1' or r[17]=='1')
    if r[0]=='LINK':
        a=parse(r[4])
        if len(a)>=2:
            links[r[7]].append(a[1]-a[0]);links[r[8]].append(a[-2]-a[-1])
keys=list(nodes);nodeTree=cKDTree([nodes[k][0] for k in keys])
routes=defaultdict(set);colors={}
for _,t,stops in data['route']:
    m=re.match(r'(?:수도권 전철|서울 지하철) (\d)호선',t.get('name',''))
    if not m:continue
    k=int(m[1]);colors[k]=t['colour']
    for stop in stops:routes[stop].add(k)
centers=defaultdict(list)
for i,x,z,t in data['station']:
    if i in routes and t.get('name'):centers[clean(t['name'])].append((np.array([x,z]),routes[i]))
stairs={}
for _,line,t in data['stair']:
    for p,q in [(line[0],line[1]),(line[-1],line[-2])]:
        if p[2] not in stairs or t.get('highway')=='steps':
            stairs[p[2]]=(np.subtract(q[:2],p[:2]),t.get('conveying') not in (None,'no'),t.get('covered'))
rep=read('public/replica/yangjae.json')
existing=[np.array([o['x'],o['z']]) for o in rep['objects'] if o['kind']=='subwayExit']
stats=Counter()
def lookup(key,x,z,t):
    if not city.covers(Point(x,z)):return
    stats['seoul']+=1
    p=np.array([x,z]);num=ref(t.get('ref',''))
    if not re.fullmatch(r'\d+(-\d+)?',num) or t.get('elevator')=='yes' or t.get('highway')=='elevator':return
    nearby=[(np.linalg.norm(p-c),s,c,line) for s,group in centers.items() for c,line in group if np.linalg.norm(p-c)<420]
    if not nearby:return
    dn,ids=nodeTree.query(p,k=10)
    matches=[(di,keys[j]) for di,j in zip(dn,ids) if di<40 and not nodes[keys[j]][2]]
    desc=clean(t.get('description:ko',t.get('description','')))
    name=re.split(r'역?\d+(?:-\d+)?번?출',desc)[0]
    best=min(nearby,key=lambda a:a[0]-(250 if name and clean(name)==a[1] else 0)-(150 if any(nodes[k][1]==a[1] for di,k in matches[:2]) else 0))
    dist,station,center,lines=best
    if name and '출' in desc and clean(name)!=station and station not in name and name not in station and dist>118:return
    if station=='양재' and (num not in ('8','9') or min(np.linalg.norm(p-v) for v in existing)<18):return
    if station=='양재' and any(o.get('kind')=='subwayExit' and str(o.get('ref'))==num for o in rep['objects']):return
    if min(np.linalg.norm(p-v) for v in existing)<13:return
    lines=sorted(set(i for c,tags in centers[station] if np.linalg.norm(c-p)<420 for i in tags))
    catalog=canopy.get((station,num));n,w,roof=catalog or (next(iter(best[-1])),0,'미확인')
    order=[n]+[k for k in lines if k!=n]
    es=equipment.get((station,num),[])
    match=next((k for di,k in matches if nodes[k][1]==station and di<=27),None)
    facing=center-p
    if match and len(links[match])==1:
        facing=links[match][0]
    if key in stairs:
        facing,moving,covered=stairs[key]
        if moving and not es:es=[0]
        if not catalog and covered=='yes':roof='기타'
    if np.linalg.norm(facing)<.01:facing=center-p
    return dict(id=key,station=station,ref=num,lines=order,roof=roof,sourceWidth=w,es=es[:2],source=[x,z],node=match),p,facing
def fit(o,p,facing):
    x,z=p;road,deck,walk,blockers=site(x,z,23)
    q=Point(p);a=math.atan2(facing[1],facing[0])
    w0=o['sourceWidth'];width=max(2.6,min(5.5,w0 if w0>1 else 3.75 if o['es'] else 3.25))
    if road.distance(q)<17:
        b=tangent(road,q)
        if b is not None:
            if np.dot(unit(b),facing)<0:b+=math.pi
            if o['id'] not in stairs or abs(np.dot(unit(a),unit(b)))>.76:a=b
    origins=[p]
    if o['node']:
        v=nodes[o['node']][0]
        if np.linalg.norm(v-p)<13:origins.append(v)
    if not walk.is_empty:
        inset=walk.buffer(-1.49,quad_segs=2)
        if not inset.is_empty and inset.distance(q)<5.6:
            origins.append(np.array(nearest_points(inset,q)[0].coords[0]))
    # Use the surveyed point whenever possible. Prefer the public node or a correction
    # onto the adjacent mapped pavement to a stairwell crossing a building or carriageway.
    options=[];markers=[]
    for start in origins:
        b=tangent(road,Point(start))
        if b is not None and np.dot(unit(b),facing)<0:b+=math.pi
        angles=[a]+([b] if b is not None and abs(np.dot(unit(a),unit(b)))<.98 else [])
        for angle0 in angles:
            for direction in (1,-1):
                ang=angle0 if direction==1 else angle0+math.pi
                d=unit(ang);s=unit(ang+math.pi/2)
                for delta in (0,-.78,.78,-1.5,1.5):
                    origin=start+s*delta
                    diff=np.linalg.norm(origin-p)
                    if diff>12:continue
                    pt=Point(origin)
                    if road.distance(pt)<.5 or len(blockers.query(pt,predicate='dwithin',distance=.45)):continue
                    side=float(np.dot(origin-p,s))
                    penalty=diff*.67+(3.6 if direction<0 else 0)+(.8 if angle0!=a else 0)
                    if delta==0 or not markers:markers.append((penalty,origin,ang))
                    for w,L in [(width,10.2 if o['es'] else 8.9),(min(width,3.55),7.8),(min(width,2.72),6.6)]:
                        front=origin-d*.26;end=origin+d*(L+.14);off=s*(w*.5+.12)
                        shape=Polygon([front-off,end-off,end+off,front+off])
                        if shape.intersects(road) or len(blockers.query(shape,predicate='intersects')):continue
                        if arch and any(shape.intersects(sh) for sh in arch.get((o['station']),[])):continue
                        score=penalty+(width-w)*.8+(10.2-L)*.38
                        if not walk.is_empty and not walk.covers(pt):score+=1
                        options.append((score,origin,ang,w,L,shape));break
                    if options and options[-1][0]<.65:break
                if options and options[-1][0]<.65:break
            if options and options[-1][0]<.65:break
        if options and options[-1][0]<.65:break
    if options:
        _,pt,ang,w,L,geom=min(options,key=lambda q:q[0]);arch[o['station']].append(geom)
    elif markers:
        _,pt,ang=min(markers,key=lambda q:q[0]);w=L=0
    else:return
    o.update(x=round(pt[0],2),z=round(pt[1],2),a=round(ang,5),w=w,length=L)
    return o
arch=defaultdict(list);exits=[]
groups={}
for item in data['exit']:
    r=lookup(*item)
    if not r:continue
    o,p,v=r
    unique=(o['station'],o['ref'])
    if unique not in groups or o['id'] in stairs:groups[unique]=r
print('matches',len(groups),'lines',colors,flush=True)
for o,p,v in sorted(groups.values(),key=lambda r:(r[1][0]//1000,r[1][1]//1000)):
    if fit(o,p,v):exits.append(o)
    else:stats['excluded']+=1
separate(exits)
write(dest/'stations.json',dict(colors=colors,exits=exits))
stats.update(dict(matches=len(groups),total=len(exits),models=sum(o['w']>0 for o in exits),links=sum(bool(o['node']) for o in exits),shelter=sum(o['w']>0 and o['roof'] not in ['미확인','미설치'] for o in exits),es=sum(o['w']>0 and bool(o['es']) for o in exits)))
print(stats);write(dest/'metro-summary.json',dict(stats))
