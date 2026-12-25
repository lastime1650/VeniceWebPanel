"""Adjudicate 401 register keys. Keep observed, approved and inferred values separate."""
from collections import Counter,defaultdict
from pathlib import Path
import json,re,math,sys,runpy
base=Path('refs/residence')
def read(name):return json.loads((base/(name+'.json')).read_bytes())
def get(name):return read('city/refine-'+name)
def num(k):
    m=re.fullmatch(r'(?:제)?0*(\d{1,4})(?:동)?',str(k or '').replace(' ',''))
    return int(m[1]) if m else 0
def norm(v):
    s=re.sub(r'아파트|주상복합|공동주택|apt|[\s,·()\[\].-]','',str(v or '').lower()).replace('view','뷰').replace('이편한세상','e편한세상').replace('에스케이','sk')
    return re.sub(r'(\d)bl$','',s).replace('디에이치','dh')
def same(a,b):
    x,y=norm(a),norm(b)
    return bool(x)and (x==y or (x,y) in [
        ('청량리역한양수자인그라시엘','청량리역한양수자인192'),('휘경해모로프레스티지','해모로프레스티지'),
        ('회기역하트리움','하트리움'),('dh반포라클라스','디에치라클라스'),('디아크리온강남','더아크리온강남'),
        ('강동리엔파크14단지','리엔파크'),('베르디움stay1','호반베르디움스테이원'),('호림리슈리안','리슈리안')])
def labeltag(v):
    m=re.search(r'(?:^|[\s(])0*(\d{1,4})동?(?:$|[)\s,])',str(v or ''))
    return int(m[1]) if m else 0
def oldVal(m):
    return dict(name=m['name'],label=m['label'],floors=m['floors'],height=m['height'],kind=m['kind'],year=m['year'],flags=m['flags'])
def summarize(a):
    m=a['matches']
    return dict(kind=a['kind'],id=a['id'],area=a['area'],center=a['center'],address=a['address'],
       number=a['source'].get('an') or a['source'].get('dong') or a['source'].get('t',{}).get('name'),
       levels=a['source'].get('fl') or a['source'].get('t',{}).get('building:levels'),
       runtime=[[x['key'],x['index'],x['coverage'],x['reverse']]for x in m if x['square']>1])
dis=read('reconcile-disposition')
keys={q['pk']:q for q in dis['rows'] if q['category'] in dis['pending'] and q['category']!='noCoordinate'}
city={q['pk']:q for q in read('reconcile-city')['records']}
T=get('titles')['byPk'];F=get('links');extra=get('footprints')
tiles=get('live')['tiles']
raw={(k,r['index']):r for k,s in tiles.items()for r in s['rows']}
# Two adjoining legal dongs are assigned to the same occupied address in the
# 1:5000 layer. Verify five other buildings before resolving this exception.
dbf=get('dbf')['addresses']
shared=[q for q in city.values()if q['parcel']=='1159010700111610000'and q['approved']=='20210629']
cross={q['number']:dbf[g['id']]for q in shared for g in q['sourceNGII']if g['id']in dbf}
assert len(cross)>=5 and all(x['roadCode']=='4157154'and x['mainNo']==39 and x['subNo']==0 for x in cross.values())
oldChurch=[s for s in (json.loads(x)for x in Path('refs/rapid/register/1147010300.ndjson').open('rb'))if s['bun']=='0103'and s['ji']=='0023']
assert not oldChurch
claimed={(q['key'],q['index']):q['pk'] for q in dis['rows']if q['pk']not in keys and q.get('key')and q['category']not in ('noCoordinate','noMatchingTower')}
assert len(keys)==401 and set(keys)==set(T)==set(F)
new={r['pk']:r for r in extra['additions']if r['pk']in keys and r['pk']!='10081100273430'}
assert len(new)==4
def select(v,f):
    p=v['pk']
    names=[a for a in f['anchors'] if a['kind']=='ngii']
    if not v['sourceNGII'] and len(v['gis'])==1 or p in ('1000000000000002866707','10261100260382','10131100319715'):
        return next(a for a in f['anchors']if a['kind']=='vw'),None
    if not names:return f['anchors'][0],None
    if p=='10131100319149':return next(a for a in names if a['id']=='B0010000000RB9ZYK'),None
    if p in new:return next(a for a in names if a['id']=='B0010000000RS2816'),None
    if v['existingTitle']:
        for a in names:
            if any([m['key'],m['index']] in v['existingTitle']for m in a['matches']):return a,None
    # Ignore separate shelters and small site facilities. An area-only ranking
    # among two full-size blocks with the same number is deliberately avoided.
    possible=[a for a in names if a['source']['fl']>=3 and a['source']['bj']==v['bj'] and same(v['site'],a['source'].get('nm'))]
    if len(possible)<=1:return (possible or names)[0],None
    certain=[a for a in possible if a['address']in('otherRecords','numberMatches') and a['source']['fl']==v['floors'] and abs(a['area']/(v['area']or 1)-1)<.14]
    if len(certain)==1:return certain[0],None
    return possible[0],'동일 단지·명칭의 본동 후보가 여러 개여서 대장 높이를 한 곳에 배정할 수 없음'
def decision(v):
    pk=v['pk'];t=T[pk];f=F[pk];disp=keys[pk]
    a,uncertain=select(v,f)
    src=a['source'];isNG=a['kind']=='ngii';isGIS=a['kind']=='vw'
    date=int(v['approved'][:4]);dong=num(v['number'])
    e=dict(bj=v['bj'],parcel=v['parcel'],address=t['newPlatPlc'],date=v['approved'],purpose=t['etcPurps'],households=t['hhldCnt'],
           legalArea=v['area'],legalHeight=v['height'],legalFloors=v['floors'],siblings=f['siblings'],
           selected=a['id'],dbf=a['dbf'],addressCheck=a['address'],center=a['center'],air=a['air'],nearestView=a['camera'],
           anchors=[summarize(q)for q in f['anchors']],inEstate=a['inEstate'],
           osm=[dict(id=o['id'],tags=o['t'],part=o.get('part'),paired=[o['coverage'],o['reverse']])for o in a['osm'] if o['square']>=3],
           gis=[dict(id=g['id'],pnu=g['pnu'],date=g['ymd'],name=g['nm'],use=g['use'],paired=[g['coverage'],g['reverse']])for g in a['gis'] if g['square']>=3])
    r=dict(pk=pk,gu=disp['gu'],site=v['site'],number=v['number'],category=disp['category'],key=None,index=None,action='held',reason='',evidence=e,limits=[])
    def stop(reason,action='held'):
        r['reason']=reason;r['action']=action
        return r
    if pk in new:
        q=new[pk]
        r.update(key=q['key'],index=q['index'],chunk=q['chunk'],after=dict(name=q['site'],label=q['dong'] or None,height=q['height'],floors=q['floors'],kind=q['kind'],year=q['year']))
        e['center']=q['center']
        if q['dong']:
            e['combined']=['2_0',1473]
            e['oldHeight']=54.8
            r['limits'].append('상가와 각 주동의 공유선 위치는 수치지도·OSM·항공·대장 면적에서 추정. OSM의 18층은 대장 17층과 다름')
            return stop('한 건물로 합쳐진 115·116·117동을 대장별로 분리하고 별도 상가동의 저층 지붕을 복원','added')
        r['limits'].append('아파트 외 업무·근린생활시설이 함께 있어 주상복합의 내부 구획·상가 경계는 미확정')
        return stop('현 디코더에서 외곽이 비어 있고 같은 지번 GIS·승인일·명칭·높이와 OSM w1466120834의 층·연도·외곽이 대응','added')
    if not a['matches']:return stop('선택한 원도형에 현존 모델이 없으며 독립적인 신규 외곽 근거도 부족')
    m=a['matches'][0]
    if v['existingTitle']:
        m=next((q for b in f['anchors']for q in b['matches']if [q['key'],q['index']]in v['existingTitle']),m)
    key,i=m['key'],m['index']
    u=raw[key,i]
    r.update(key=key,index=i,chunk=u['owner'],before=oldVal(m))
    e['matched']=[m['coverage'],m['reverse']];e['pairedArea']=m['area'];e['gapMeters']=m['distance'];e['center']=m['center']
    e['prior']=m['prior'];e['digest']=tiles[key]['digest']
    if v['existingTitle'] or m['prior'] or m['title']:
        if v['existingTitle'] and [key,i]in v['existingTitle']:
            eq=(m['floors']==v['floors']and abs(m['height']-v['height'])<=.051 and m['year']==date)
            return stop('이전 작업이 같은 대장 번호를 적용한 행으로 중복 교정 제외','present' if eq else 'held')
        return stop('다른 정정의 확정 행 또는 제목이 있어 덮어쓰지 않음')
    if (key,i)in claimed:
        e['priorKey']=claimed[key,i]
        return stop('다른 원장 고유번호가 주장한 건물 행이므로 중복 적용 보류')
    if uncertain:return stop(uncertain)
    if m['base'] or m['flags']&(1024|2048):return stop('독립된 지상 주동이 아닌 부재 또는 잔여 외곽')
    if not t['hhldCnt']:return stop('대장에서 실제 세대수 확인 불가')
    if v['site']=='고덕 풍경채 어바니티':
        return stop('대장 한 건과 공용부를 포함한 한 수치지도 외곽에 여러 주동 지붕이 대응. 주동마다 같은 높이를 배정하지 않음')
    # Distinct upper floors over a shared podium cannot safely take one title.
    if isGIS:
        if not (src['pnu']==v['parcel'] and src['ymd'].replace('-','')==v['approved'] and same(src['nm'],v['site'])
             and src['fl']==v['floors'] and abs(src['h']-v['height'])<.08 and same(m['name'],v['site'])):
            return stop('건물 GIS와 대장의 위치·명칭·승인일·층수·높이 중 하나가 불일치')
        if m['floors']==v['floors']and abs(m['height']-v['height'])<=.051 and m['year']==date:
            return stop('현행 지번·명칭·승인일·층수와 기존 모델이 일치. 대형 GIS 외곽 또는 부속 면적을 중복 추가하지 않음','present')
        if min(e['matched'])<.84:
            return stop('한 필지에 여러 주동 또는 업무·상가가 있어 GIS 합산 면적과 개별 외곽이 다름')
    elif isNG:
        isBorder=(v['parcel']=='1159010700111610000' and v['approved']=='20210629'and
           src['bj']=='1159010600'and a['dbf']['roadCode']=='4157154'and a['dbf']['mainNo']==39 and
           a['dbf']['subNo']==0 and num(src.get('an'))==dong==m['label']and
           src['fl']==v['floors'] and any(q[0]=='w888809615'and q[2]>.99 for q in a['inEstate'])and
           any(labeltag(q['t'].get('name'))==dong and q['t'].get('building:levels')==str(v['floors'])and min(q['reverse'],q['coverage'])>.40 for q in a['osm']))
        if isBorder:
            e['adjacentAddress']=cross
            r['limits'].append('단지 경계 양쪽의 법정동 코드 차이. 동일 도로 코드·39번지인 5개 다른 동과 OSM 개별 동·단지 경계 확인')
        if src['bj']!=v['bj']and not isBorder or not same(v['site'],src.get('nm')):
            return stop('법정동 또는 단지명 대응 불명')
        if min(e['matched'])<.978 or m['distance']>.53:
            return stop('해당 수치지도 외곽과 단일 현행 건물의 상호 대응 부족')
        if a['address']=='differentNumber':
            return stop('수치지도 도로명 건물번호와 대장이 다름')
        if a['dbf'] and a['dbf']['bj']!=v['bj'] and not isBorder:return stop('DBF 법정동 코드 불일치')
        if dong and (num(src.get('an'))not in (0,dong) or m['label']not in(None,0,dong)):
            return stop('수치지도 동번호와 OSM·대장 동번호가 달라 기존 다른 동을 보호')
        if len(set(re.findall(r'(\d+)동',src.get('an')or'')))>1:
            return stop('수치지도에 둘 이상의 동번호가 포함된 합산 외곽')
    else:return stop('OSM 단독 후보의 개별 대장 대응 위치를 재확인할 수 없음')
    block=dong and (num(src.get('an'))==dong or re.search(r'(^|\s)'+str(dong)+r'동(?:$|,)',src.get('an')or''))
    address=a['address'] in ('numberMatches','otherRecords')
    name=same(m['name'],v['site'])or same(m['name'],src.get('nm'))
    aligned=[z for z in a['osm'] if not z.get('part')and z['coverage']>.10 and z['t'].get('building')in('apartments','residential','commercial','yes')]
    osm=[]
    for z in aligned:
        tag=z['t']
        sn=labeltag(tag.get('name'))or num(tag.get('ref'))
        levels=[int(j)for j in re.findall(r'\d+',str(tag.get('building:levels')or''))]
        strong=sn==dong and dong or not sn and z['coverage']>.41 and z['reverse']>.31
        if strong and v['floors']in levels:osm.append(z['id'])
    e['supportingLevels']=list(dict.fromkeys(osm))
    area=abs(a['area']/v['area']-1) if v['area']else None
    e['relativeAreaError']=round(area,5) if area is not None else None
    complete=bool(isNG and address and block and len(f['sameNumber'])==1)
    direct=bool(isNG and address and name and (src['fl']==v['floors'] or osm))
    spatial=bool(isNG and name and block and m['label']==dong)
    exact=bool(isGIS and osm and name)
    # Where the DBF lacks a house number, a single approving parcel, other
    # registered wings, the same named estate and explicit dong are required.
    districtMatch=bool(isNG and block and name and f['siblings']>=3 and src['fl']==v['floors'] and
          area is not None and area<.25 and any(same(v['site'],d[1])and d[2]>.985 for d in a['inEstate']))
    if not (complete or direct or spatial or exact or districtMatch or (address and osm and dong) or
            (isNG and address and src['fl']==v['floors'] and area is not None and area<.105 and src['k']=='BDK003')):
        return stop('대장·도로명·동명·현재 외곽·층수의 독립 식별 근거가 부족')
    if any(z['coverage']>.35 and str(z.get('ymd')or'').replace('-','')[:8]>v['approved'] and z.get('pnu')!=v['parcel'] for z in a['gis']):
        return stop('같은 위치에 더 최근 승인된 다른 지번 건물이 존재')
    if any(z['coverage']>.35 and z['t'].get('building')in('church','hotel','university','school','industrial')for z in a['osm']):
        return stop('OSM 개별 건물의 단독 비주거 용도가 상충')
    if isNG and src['k']not in ('BDK003','BDK004'):return stop('수치지도 형식상 주거 본동 확인 불가')
    if isNG and src['k']=='BDK004' and not (block or src['an']==v['building']):return stop('부속 또는 복합시설 외곽의 주동번호가 불명')
    # Separate a trusted identity from the stricter decision to set height.
    # A tower over a wider base may cover only part of the permitted area.
    # Change its own height when an independent OSM wing covers the same roof.
    wing=bool(isNG and complete and name and osm and area is not None and .4<a['area']/v['area']<.72 and
       any(r['id'] in osm and r['coverage']>.60 and r['reverse']>.31 for r in aligned))
    if wing:r['limits'].append('주동 지붕이 전체 건축면적보다 작아 같은 층수의 OSM 개별 동을 확인한 지붕만 보정')
    if area is not None and area>.28 and not (wing or isNG and complete and m['floors']==v['floors'] and name and osm and area<.5):
        return stop('대장 건축면적과 외곽의 큰 차이. 저층 기단·공유 시설을 개별 주동으로 올리지 않음')
    if area is None and not (name and block and address and src['fl']==v['floors'] or osm and address):
        return stop('대장상 면적이 0이며 동일 외곽의 개별 근거가 부족')
    if any(labeltag(z['t'].get('name'))not in (0,dong)and z['coverage']>.30 and dong and z['t'].get('building')=='apartments'for z in aligned):
        if disp['category']=='sourcePositionConflict' or not osm:
            return stop('OSM에서 대응 위치에 다른 동번호가 놓이며 개별동 매칭 충돌')
    mixed=bool(re.search('판매시설|근린|업무시설|오피스텔|상가',t['etcPurps']or''))
    if mixed and m['kind']!=1 and not (m['year'] and m['year']<date-3 and area is not None and area<.12 and address):
        return stop('상업·업무와 주거가 혼재해 기존 비주거부를 임의로 주동 처리하지 않음')
    if m['kind']==8 and v['site']!='스위트드림아파트':return stop('종교시설 원형 보호')
    oldSite=(pk=='10161100235108' and src['id']=='B0010000000R8JDJQ'and m['name']=='능력교회 하늘어린이집'and
      src['fl']==7 and src['nm']=='스위트드림아파트'and address and t['hhldCnt']==48 and min(e['matched'])>.998 and not oldChurch)
    if oldSite:
        e['obsoleteParcel']={'pnu':'1147010300101030023','titleCount':0,'newParcel':v['parcel']}
        r['limits'].append('옛 지번의 1992년 시설·2011년 어린이집 대장은 현행 파일에서 소멸. 신월동 1074의 새 주거동과 혼합용도 확인')
    if not name and not (address and m['year']<date-2 and (block or area is not None and area<.12 or
         osm and any(q['id']in osm and min(q['coverage'],q['reverse'])>.68 for q in aligned))and (src['fl']==v['floors'] or osm)):
        return stop('기존 건물명과 현행 대장이 달라 소멸 지번 대조 필요')
    if not name and any(g['nm']==m['name']and g['coverage']>.53 and str(g['ymd']or'')[:4]>=str(date-1) for g in a['gis']):
        return stop('같은 대지의 현행 원명칭과 근접 승인연도 우선')
    if not name and mixed and m['kind'] not in (1,2,3,8):return stop('이전 명칭과 복합 용도 유효성 미확정')
    if area is not None and area>.17 and not (complete or exact or osm or spatial or name and src['fl']==v['floors']and address):
        return stop('외곽과 대장 건축면적 차이가 커 보강 근거 필요')
    if not v['height']:r['limits'].append('대장 높이 0으로 종전 추정 높이 및 출처 보존')
    if not v['area']:r['limits'].append('대장 건축면적 공란. 동번호·주소·층 대응으로만 구분')
    if mixed:r['limits'].append('혼합 용도의 지상 주거동으로 저층 상가 형상은 별도 확인 필요')
    if disp['category']=='sourcePositionConflict':r['limits'].append('다른 시기의 좌표·합산 도형을 적용하지 않고 개별 동명이 대응하는 위치 유지')
    if src.get('k')=='BDK004':r['limits'].append('BDK004의 명시된 동명과 대장에 한정')
    setFloor=m['floors']!=v['floors']
    legal=v['height']
    quality=bool(legal and 2.35<=legal/v['floors']<=4.35)
    if legal and not quality:r['limits'].append('층당 대장 높이가 2.35~4.35m 구간 밖이어서 원래 높이 유지')
    if isGIS and not exact:return stop('GIS 외곽으로만 기존 높이와 지상층수를 덮어쓰지 않음')
    if setFloor:
        conflict=any(num(z['t'].get('building:levels')) not in (0,v['floors']) and z['coverage']>.36 and labeltag(z['t'].get('name')) in (0,dong) for z in aligned)
        corroborated=bool(osm and (exact or address or spatial))
        identity=bool(complete and area is not None and area<=.155 and not mixed and (m['label']==dong or f['siblings']>1))
        if conflict and not osm or not (corroborated or identity or src.get('fl')==v['floors'] and address):
            return stop('층수가 다르고 등록한 개별 층수를 채택할 위치 근거가 부족하거나 다른 자료와 충돌')
        if not quality and not (not legal and osm):
            return stop('층수와 대장 높이 중 하나가 불명확해 현행 지붕 유지')
    if legal and quality and setFloor and not name and not osm and not complete and not oldSite:
        return stop('구형 건물명과 층수의 동시 변경 근거 부족')
    if not legal and setFloor:r['limits'].append('층수는 대장·OSM이 일치하며 표고를 새로 추정하지 않음')
    if isNG and v['floors']!=src['fl']:r['limits'].append('수치지도 층수와 다름. 주동 식별 후 건축물대장 지상층을 채택')
    if not mixed and m['kind']!=1 and not (address or osm or spatial or districtMatch):return stop('용도 변경 근거 부족')
    kind=1 if not mixed or oldSite or (m['kind']==9 and m['year']==1931 and src.get('id')=='B0010000000R76SFN' and t['hhldCnt']==614)else m['kind']
    addNumber=dong if kind==1 and dong and not m['label'] and (block or osm)else 0
    newName=(src.get('nm')or v['site'])if not name else m['name']
    # A correct 0.1m quantisation of the same register does not need a replacement.
    verified=quality and (not m['flags']&8 or abs(m['height']-legal)>.051)
    dest=dict(name=newName,label=addNumber or m['label'],floors=v['floors'],height=legal if verified else m['height'],
        kind=kind,year=date,flags=(m['flags']&~(16|32|64))|8 if verified else m['flags'])
    if dest==r['before']:return stop('등록값과 대응하거나 보류된 높이 이외 추가 변경 없음','present')
    r['after']=dest
    r['changes']=[k for k in dest if dest[k]!=r['before'][k]]
    reason='같은 지번·승인·명칭 GIS와 개별 OSM 높이·층수 일치' if isGIS else (
        '법정동·단지·동번호와 도로명 건물번호, 수치지도·기존 외곽 일치' if complete else
        '대장과 건물명·동번호·외곽 및 현장 주소 또는 층 근거 대응')
    if osm:reason+=' · OSM 지상층 일치'
    if not name:reason+=' · 옛 필지의 이전 명칭 교체'
    return stop(reason,'updated')
result=[decision(city[pk])for pk in keys]
initial='--initial' in sys.argv
if not initial:
    assert result==get('first')['records']
    runpy.run_path(str(Path(__file__).with_name('refine-households.py')))['apply'](result,extra,T,F)
assert len(result)==len({q['pk'] for q in result})==401
where=Counter((q['key'],q['index'])for q in result if q['action']in('updated','added'))
assert not any(c>1 for c in where.values()),[k for k,c in where.items() if c>1]
counts=Counter(q['action']for q in result)
stats=dict(counts=counts,byCategory={k:Counter(q['action']for q in result if q['category']==k)for k in sorted({q['category']for q in result})},
          changes=Counter(f for q in result for f in q.get('changes',[])),held=Counter(q['reason']for q in result if q['action']=='held'))
print(counts,stats['changes'])
for key,c in stats['byCategory'].items():print(key,c)
(base/('city/refine-first.json' if initial else 'city/refine-decisions.json')).write_text(json.dumps(dict(stats=stats,records=result),ensure_ascii=False,separators=(',',':'))+'\n','utf8')
