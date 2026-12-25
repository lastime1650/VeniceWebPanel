"""Offline, source-bound joins. Public output holds only map IDs, sign codes and derived placements."""
from inventory import *
import sys,hashlib,re
from scipy.spatial import cKDTree
sys.path.insert(0,'scripts/seoul/infrastructure')
from spatial import source
districts=[(r['NAME'],g) for r,g in source('G0100000') if r['BJCD'].startswith('11')]
assert len(districts)==25
names,geo=zip(*districts)
guTree=sh.STRtree(geo)
sh.prepare(geo)
district={n:Counter() for n in [*names,'서울 경계 밖']}
def count(x,z,what):
    p=guTree.query(sh.Point(x,z),predicate='intersects')
    n=names[p[0]] if len(p) else '서울 경계 밖'
    district[n][what]+=1
    return len(p)>0
def tile(x,z):return f'{math.floor(x/1000)}_{math.floor(z/1000)}'
tiles=c.defaultdict(lambda:dict(signs={},audio=[],smart={},security={},cameras=[],posts=[]))
summary={}
oo=c.defaultdict(list);hd=c.defaultdict(list)
for file in sorted(op.glob('*.json')):
    for kind,arr in read(file).items():
        if kind in ('lamp','smartPole','cctv','secLamp','brtShelter','busShelter','taxiShelter','bikeDock','shade'):
            oo[kind].extend(arr)
for file in sorted((rd/'fac').glob('*.json')):
    for v in read(file)['items']:hd[v['t']].append(v)
summary['ngii']={k:dict(Counter(r['type'] for r in v))for k,v in hd.items()}
summary['open']=read(op.parent/'index.json')['counts']
summary['models']=sorted(p.stem for p in Path('public/seoul-street/models').glob('*.glb'))
summary['guideRecords']=dict(Counter(r['knd'] for r in read(Path('public/road-signs/seoul-guide.json'))['signs']))
print('HD',[(k,len(v)) for k,v in hd.items()])
# Only exact words and attested numeric fields. Never use an example's speed/time/distance.
phrases={
'ㅏ자형교차로':'104','ㅓ자형교차로':'105','T자형교차로':'102','Y자형교차로':'103',
'우측차로없어짐':'119','좌측차로없어짐':'120','도로폭이좁아짐':'118','중앙분리대시작':'123',
'중앙분리대끝남':'124','철길건널목':'110','노면고르지못함':'128','신호기':'125','터널':'138',
'우좌로이중굽은도로':'113','좌우로이중굽은도로':'114','자동차전용도로':'301','주차장':'319',
'위험':'140','우회도로':'316','P턴':'316','차로엄수':'412','안개지역':'410','100m앞부터':'401','여기부터500m':'402',
'자전거횡단':'325','차높이제한3.5m':'221-3.5','차높이3.5m':'221-3.5','자동차통행금지':'202','차량정체':'141',
'진입금지':'211','직진금지':'212','우회전금지':'213','좌회전금지':'214','유턴금지':'216',
'앞지르기금지':'217','정차주차금지':'218','주정차금지':'218','주차금지':'219',
'양보':'228','서행':'226','천천히':'226','일시정지':'227','정지':'227','보행자보행금지':'230',
'자전거통행금지':'210','통행금지':'201','과속방지턱':'129','방지턱':'129','자전거전용도로':'302',
'자전거전용':'302','회전교차로':'304','직진':'305','우회전':'306','좌회전':'307',
'직진및우회전':'308','직진및좌회전':'309','좌우회전':'310','유턴':'311',
'양측방통행':'312','우측면통행':'313','좌측면통행':'314','보행자전용도로':'321',
'자전거횡단도':'325','자전거횡단보도':'325','비보호':'329','비보호좌회전':'329',
'버스전용차로':'330','자전거전용차로':'318','노인보호':'323',
'견인지역':'428','구간시작200m':'417','구간내400m':'418','구간끝600m':'419',
'해제':'427','속도를줄이시오':'415','시내전역':'403','적신호시':'407',
'자전거및보행자겸용도로':'303','자전거및보행자겸용':'303','자전거보행자겸용도로':'303',
'자전거보행자겸용':'303','좌로굽은도로':'112','우로굽은도로':'111','미끄러운도로':'126','우합류도로':'107','좌합류도로':'108'}
# Numeric and text-bearing plates are not selected by number alone.
fixedAux={'420','421','427','428'}
fixedOther={'404':'일요일공휴일제외','405':'08:00~20:00','406':'1시간이내차댈수있음','408':'앞에우선도로',
 '409':'안전속도30','410':'안개지역','412':'차로엄수','413':'건너가지마시오','414':'승용차에한함','416':'터널길이258m',
 '422':'전방50m','423':'3.5t','424':'3.5m','425':'100m','401':'100m앞부터','402':'여기부터500m','403':'시내전역','407':'적신호시','415':'속도를줄이시오','417':'구간시작200m','418':'구간내400m','419':'구간끝600m'}
def clean(r):return re.sub(r'[\s·ㆍᆞ(),/]+','',r or '')
def speed(r):
    m=re.fullmatch(r'(?:제한속도|최고속도(?:제한)?|속도제한)?(?:_?s)?(20|30|40|50|60|70|80|90|100|110)(?:kmh?|㎞h?|LED)?',r,re.I)
    return '224-'+m[1] if m else ''
def official(code,r):
    if not re.fullmatch(r'[1234][0-9]{2}(?:의2)?',code):return ''
    if code=='224':return speed(r)
    if code=='221' and r in ('차높이제한3.5m','차높이3.5m','3.5m','3.5'):return '221-3.5'
    if code=='225' and r in ['30','50','최저속도30','최저속도50']:return '225-'+r[-2:]
    if code.startswith('4') and code not in fixedAux:
        return code if r and fixedOther.get(code)==r else ''
    if code in ('220','221','222','223','225','315'):return ''
    if code in ('417','418','419') and r!=fixedOther[code]:return ''
    if code=='428' and r and r not in ['견인지역','견인구역','견인','견인차량']:return ''
    return code
def fromTG(s):
    k,r=s[2],clean(s[3])
    if k.startswith('220-'):return speed(r)
    return official(k,r)
def category(s):
    t=s['type']
    return {'3':'2','2':'3'}.get(t,t) if s.get('schema')=='old' else t
def infer(s):
    sub=(s.get('sub') or '').strip();r=clean(s.get('rem'));cat=category(s)
    named=speed(r) or phrases.get(r,'')
    if r in ('횡단보도','어린이보호') and cat in ['1','3']:
        named={'횡단보도':('132','322'),'어린이보호':('133','324')}[r][cat=='3']
    if sub and sub!='0' and not sub.endswith('99'):
        code=official(sub,r)
        if named and code and named!=code and not (r in ['횡단보도','어린이보호'] and sub in ('132','133','322','324')):return '','conflict'
        return (code,'B1') if code else ('','value')
    if named and (cat in ('1','2','3','4')) and cat!=named[0]:return '','class-mismatch'
    if named:return named,'remark'
    return '','unread' if r else 'blank'

def signs():
    police=read(work/'a064.json')
    faces=set(read(work/'atlas.json')['cells']) if (work/'atlas.json').exists() else {p.stem for p in (work/'svg').glob('*')}|fixedAux|set(fixedOther)|{'224-'+str(s) for s in range(20,100,10)}
    st=Counter();codes=Counter();missing=Counter();checks=Counter();examples=[];evidence=[]
    at=np.array([s[:2] for s in police]);tree=cKDTree(at)
    tc=[fromTG(r) for r in police]
    claims={};pending=[]
    ids=Counter(s['id'] for s in hd['B1'])
    for s in hd['B1']:
        x,z=s['x'],s['z'];code,reason=infer(s);cat=category(s)
        count(x,z,'B1')
        if s.get('sub') is None:checks['noSub']+=1
        if not clean(s.get('rem')) and not s.get('sub'):checks['noSubNoWords']+=1
        if ids[s['id']]>1:reason='duplicate-id';code=''
        # A unique A064 meaning in the same sign family within 1.5 m, and unique use of a row.
        # An unknown speed or an ambiguous one-way arrow can only use its own number family.
        matches=[]
        sub=s.get('sub','')
        for j in tree.query_ball_point([x,z],1.5):
            cs=tc[j]
            if not cs or not cat or cs[0]!=cat:continue
            if sub and not sub.endswith('99') and sub!='0' and sub!=cs.split('-')[0]:continue
            if clean(s.get('rem'))=='일방통행' and cs not in ('326','327','328'):continue
            matches.append((math.dist((x,z),at[j]),j))
        chosen=None
        if matches and len({tc[j] for d,j in matches})==1:
            d,j=min(matches)
            if code:
                checks['same' if code==tc[j] else 'different']+=1
                if code==tc[j]:claims[j]=-1
                elif d<.75 and code.startswith('224-') and tc[j].startswith('224-'):
                    code='';reason='speed-conflict'
            elif reason in ('blank','value') or (reason=='unread' and (not clean(s.get('rem')).strip('?�') or clean(s.get('rem'))=='일방통행')):
                if j not in claims or claims[j]>d:claims[j]=d
                chosen=(j,d)
        pending.append((s,code,reason,chosen))
    for s,code,reason,chosen in pending:
        x,z=s['x'],s['z'];key=tile(x,z)
        if chosen:
            j,d=chosen
            if claims[j]==d:code,reason=tc[j],'A064';claims[j]=-1
        if code and code not in faces:missing[code]+=1;code,reason='','missing-art'
        if code:
            tiles[key]['signs'][s['id']]=code
            codes[code]+=1
            count(x,z,'face')
            if reason=='A064':count(x,z,'joined')
        st[reason]+=1
        evidence.append([s['id'],code,reason,chosen[0] if chosen and reason=='A064' else None,round(chosen[1],3) if chosen and reason=='A064' else None])
    assert sum(st.values())==len(hd['B1']) and len({r[3]for r in evidence if r[2]=='A064'})==st['A064']
    summary['signs']=dict(rows=len(evidence),typeCounts=st,checks=checks,approved=sum(codes.values()),codes=codes,missing=missing,A064=len(police))
    save(ref/'decisions.json',evidence)
    print('signs',st,checks,sum(codes.values()),'missing',missing.most_common(8))
def standalone():
    # A064 001 is a free-standing post. Multi-plate supports require order and height evidence.
    rows=read(work/'a064.json')
    faces=read(work/'atlas.json')['cells']
    ids=Counter(r[6]for r in rows)
    supports=cKDTree([[r['x'],r['z']]for t in ('B1','C6','C1') for r in hd[t]]+
                      [r[:2] for t in ('smartPole','lamp','secLamp','cctv') for r in oo[t]]+
                      [r[:2] for t in tiles.values()for r in t['cameras']])
    signs=cKDTree([r[:2]for r in rows])
    by=c.defaultdict(list);st=Counter();accepted=[]
    for i,r in enumerate(rows):
        x,z,k,words,display,angle,post,mount,size=r
        if display!='002'or mount!='001':continue
        st['total']+=1
        code=fromTG(r)
        if not code or code.startswith('4') or code not in faces:st['unresolved']+=1;continue
        if not post or ids[post]!=1 or signs.query([x,z],2)[0][1]<2.5 or supports.query([x,z])[0]<3:
            st['cluster']+=1;continue
        if not count(x,z,'soloSource'):st['outside']+=1;continue
        by[tile(x,z)].append((i,x,z,code,angle))
    for key,points in sorted(by.items()):
        if key not in ix['tiles']:st['noRoad']+=len(points);continue
        g=ground(key)
        for i,x,z,code,angle in points:
            if not inside(g,2,x,z) or inside(g,0,x,z) or inside(g,1,x,z) or not len(g[0].geometries):
                st['noWalk']+=1;continue
            pt=sh.Point(x,z)
            u,v=sh.shortest_line(pt,g[0].geometries[g[0].nearest(pt)]).coords[-1]
            d=math.hypot(u-x,v-z)
            if not .28<=d<=3.1:st['edge']+=1;continue
            # Require a recorded, non-default facing and a parallel carriageway.
            # Cardinal 0 and 180 are mass placeholders in this export.
            if not angle.isdecimal() or int(angle)in (0,180) or int(angle)>=360:
                st['noAngle']+=1;continue
            b=math.radians(int(angle))
            if abs((u-x)*math.sin(b)-(v-z)*math.cos(b))>.27*d:
                st['direction']+=1;continue
            row=[x,z,int(angle),code]
            tiles[key]['posts'].append(row);accepted.append([i,*row])
            st['candidates']+=1;count(x,z,'solo')
    summary['standalone']=st;save(ref/'posts.json',accepted)
    print('separate posts',st)

def accessories():
    poles={v['id']:v for v in hd['C6']}
    ped={h['post'] for h in hd['C1'] if h['type']=='11' and h.get('post') in poles}
    audio=np.array([[x,z] for x,z,view,_ in read(work/'a073.json') if str(view)=='2' and -40000<x<20000 and -35000<z<22000])
    ais=cKDTree(audio)
    hits={}
    for pid in sorted(ped):
        p=poles[pid]
        d,i=ais.query([p['x'],p['z']])
        if d<=2.0 and (i not in hits or d<hits[i][0]):hits[i]=(d,pid)
    for d,pid in hits.values():
        p=poles[pid]
        tiles[tile(p['x'],p['z'])]['audio'].append(pid)
    summary['audio']=dict(located=len(audio),matched=len(hits),pedestrianSupports=len(ped))
    sp=read(work/'smart.json');tree=cKDTree([v[:2] for v in sp]);st=Counter()
    for x,z,deg,*_ in oo['smartPole']:
        at=tree.query_ball_point([x,z],.15)
        modes=set()
        for i in at:
            spec=' '.join(sp[i][2:]).upper()
            modes.add(('C' if 'CCTV' in spec else '')+('L' if '가로등' in spec else 'S' if '보안등' in spec else ''))
        if len(modes)!=1:st['unknown']+=1;continue
        mode=modes.pop();st[mode or 'other']+=1
        if mode:tiles[tile(x,z)]['smart'][f'{round(x*100)},{round(z*100)}']=mode
        count(x,z,'smart')
    summary['smart']=st
    print('equipment',summary['audio'],st)

def cameras():
    csvFile=next(assets.glob('*CCTV*.csv'))
    original=[ll(float(r[2]),float(r[1])) for r in list(csv.reader(csvFile.open(encoding='cp949')))[1:] if '.' in r[1] and '.' in r[2]]
    safe=shapefile.Reader(str(next(assets.rglob('*안심*.shp'))),encoding='cp949',encodingErrors='replace')
    pts=[ll(*item.shape.points[0]) for item in safe.iterShapeRecords() if str(item.record[6])=='302' and item.shape.points]
    enforce=cKDTree(original);patrol=cKDTree(pts)
    old=Counter()
    for x,z,*_ in oo['cctv']:
        if enforce.query([x,z])[0]<.1:old['parking']+=1
        elif patrol.query([x,z])[0]<.1:
            old['safe']+=1
            tiles[tile(x,z)]['security'][f'{round(x*100)},{round(z*100)}']=1
        else:old['unknown']+=1
    summary['existingCameras']=old
    print('existing cameras',old)
    known=cKDTree([r[:2]for kind in ('cctv','smartPole') for r in oo[kind]])
    by=c.defaultdict(list)
    st=Counter()
    for key in ['15028200','15013094']:
        data=read(work/(key+'-seoul.json'));st[key+'_source']=data['total']
        for r in data['rows']:
            if key=='15013094' and r.get('설치목적구분') not in ['교통단속','불법주정차','주정차단속']:continue
            x,z=ll(float(r['경도']),float(r['위도']))
            if not count(x,z,'cameraSource'):st['outside']+=1;continue
            st[key+'_city']+=1
            if key=='15028200' and r.get('시군구명') not in district:st['foreign']+=1;continue
            if known.query([x,z])[0]<=6:st['existing']+=1;continue
            kind='section' if r.get('단속구간위치구분') else 'enforce' if r.get('관리기관명')=='서울특별시경찰청' else 'local'
            by[tile(x,z)].append((kind,x,z))
    used=c.defaultdict(list);accepted=[]
    for key,points in sorted(by.items()):
        if key not in ix['tiles']:st['no_hd']+=len(points);continue
        g=ground(key)
        for kind,x,z in sorted(points,key=lambda v:['section','enforce','local'].index(v[0])):
            at=sh.Point(x,z);sx,sz=x,z
            if inside(g,1,x,z):st['level']+=1;continue
            if not len(g[2].geometries) or not len(g[0].geometries):st['no_walk_or_road']+=1;continue
            if not inside(g,2,x,z) or inside(g,0,x,z):
                # The reported optical coordinate can lie above asphalt. Keep the lens there,
                # find a short transverse support only where there is a mapped walk.
                if not inside(g,0,x,z):st['nonroad']+=1;continue
                w=g[2].geometries[g[2].nearest(at)]
                edge=sh.shortest_line(at,w);a,b=edge.coords[-1]
                L=math.hypot(x-a,z-b)
                if L<.01 or L>7.4:st['unsupported']+=1;continue
                sx,sz=a+(a-x)*.38/L,b+(b-z)*.38/L
                if not inside(g,2,sx,sz) or inside(g,0,sx,sz) or tile(sx,sz)!=key:st['unsafe']+=1;continue
            # No duplicate mast at the same support on a neighbouring chunk or district.
            cell=math.floor(sx/5),math.floor(sz/5)
            if known.query([sx,sz])[0]<=5 or any(math.hypot(sx-a,sz-b)<4.5 for i in range(cell[0]-1,cell[0]+2) for j in range(cell[1]-1,cell[1]+2)for a,b in used[i,j]):
                st['shared']+=1;continue
            if math.hypot(x-sx,z-sz)<.01:
                road=g[0].geometries[g[0].nearest(at)]
                a,b=sh.shortest_line(at,road).coords[-1]
                if not .05<math.hypot(a-x,b-z)<7.5:st['no_road_edge']+=1;continue
                yaw=math.atan2(a-x,b-z)
            else:yaw=math.atan2(x-sx,z-sz)
            used[cell].append((sx,sz))
            row=[round(sx,2),round(sz,2),round(math.degrees(yaw),2),round(math.hypot(x-sx,z-sz),3),kind]
            tiles[key]['cameras'].append(row)
            count(sx,sz,kind);st[kind]+=1;accepted.append([*row,round(x,2),round(z,2)])
    for k in ('lamp','secLamp','cctv'):
        for x,z,*_ in oo[k]:count(x,z,k)
    st['approved']=len(accepted)
    st['expresswayNameOnly']=len([r for r in (work/'15144351.csv').read_text('cp949').splitlines() if r.strip()])-1
    summary['cameras']=st;save(ref/'camera-placement.json',accepted)
    print('cameras',st)
if __name__=='__main__':
    signs();accessories();cameras();standalone()
    save(ref/'audit.json',dict(summary,base=ix['base'],districts=district))
    save(work/'field.json',dict(base=ix['base'],tiles=tiles))
