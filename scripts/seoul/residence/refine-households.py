"""Six accepted correspondences and one missing footprint from raw OSM tags.
Keep the first (pre-flats) evidence reproducible. Do not promote proximity alone.
"""
import json,math
from pathlib import Path
import pyproj
base=Path('refs/residence')
def read(name):return json.loads((base/(name+'.json')).read_bytes())
def titlelist(bj):
    return [json.loads(z) for z in Path('refs/rapid/register/'+bj+'.ndjson').open('rb')]
def apply(records,extra,titles,links):
    raw=read('city/refine-flats')
    assert not raw['stats']['conflict']
    flats={r['pk']:r for r in raw['records']}
    byKey={r['pk']:r for r in records}
    assert byKey.keys()==flats.keys()
    for q in records:
        f=flats[q['pk']]
        assert f['households']==q['evidence']['households'] and f['action']==q['action']
        q['evidence']['flatsCheck']=dict(before=f['action'],paired=[v['id']for v in f['matches']if v['paired']],
                 equal=[v['id']for v in f['matches']if v['equal'] and v['paired']])
    frame=titlelist('1165010800')
    parcel=[x for x in frame if x.get('bun')=='1467'and x.get('ji')=='0010']
    assert len(parcel)==3 and all(x['bldNm']=='더 프레임 서초'and x['useAprDay']=='20230817' for x in parcel)
    assert {x['dongNm']for x in parcel}=={'A동','B동','근린생활시설 및 주차장'}
    sillim=titlelist('1162010200')
    assert not any(t['bun']=='0406'and t['ji']=='0006' for t in sillim)
    assert [str(x['mgmBldrgstPk'])for x in sillim if '신림로 185' in (x['newPlatPlc']or'')]==['10221100284108']
    # These are signed property and footprint pairs, not a nearest-count join.
    for pk,key,i,tag,n,way,hh,old,date,lim in [
        ('1000000000000002252154','-10_2',364,'B0010000000RR8J4P','A동','w1444101652',41,1999,2023,'현행 1467-10 대장에는 A·B동과 별도 근린생활시설 및 주차장만 존재. 옛 휠라 사옥이 남긴 명칭·연도·용도를 교체'),
        ('1000000000000002252196','-10_2',357,'B0010000000RR8J5Q','B동','w1444101651',45,1999,2023,'동일 대지의 사무실 GIS는 1999년 자료. 이름의 B동은 대장과 수치지도 별칭·OSM 이름을 사용'),
        ('1000000000000001171318','-19_-9',821,'B0010000000RANB8J','401동','w1115682511',132,0,2023,'건축면적 160.6㎡는 개별 동 외곽과 상충해 채택하지 않음. 23층, 132세대, OSM 76m와 현행 동번호·기존 외곽 일치'),
        ('10241100303518','-4_1',211,'B0010000000RQYFQW','806동','w1182270134',306,0,2021,'수치지도 층수 32층과 대장 26층이 다름. 영동대로 22의 806동·306세대·26층·85m가 대응하는 주동만 반영하고 인접 805·807동 유지'),
        ('10221100284108','-16_3',2730,'B0010000000RF3HFH','','w1454998946',43,1994,2021,'수치지도 부번 1이 대장에 없음. 신림로 185와 185-1 중 현행 대장은 185 한 곳. 구지번 406-6의 위험물 시설 대장 소멸, 신지번 1744 공동주택'),
        ('10131100305834','-17_-12',1262,'B0010000000RB00R5','102동','w1466499001',20,2020,2020,'같은 세대수만으로 채택하지 않음. 기존 102동 14층 45m, 20세대 대장과 해당 지번의 GIS 및 층수·동번호가 일치')]:
        q=byKey[pk];e=q['evidence'];f=flats[pk];t=titles[pk];b=q['before']
        assert f['action']=='held' and (q['key'],q['index'])==(key,i)
        assert e['selected']==tag and t['hhldCnt']==hh and b['year']==old and e['date'].startswith(str(date))
        assert min(e['matched'])>.996 and e['gapMeters']<.05 and not e['prior']
        assert e['dbf']['bj']==e['bj'] and e['dbf']['alias']==n and e['dbf']['mainNo']==links[pk]['street'][1]
        hit=next(z for z in f['matches']if z['id']==way and z['equal'])
        overlap=next(a[1:]for a in hit['paired']if a[0]==tag)
        assert min(overlap)>.675 and max(overlap)>.815
        z=hit['tags']
        assert z['building']=='apartments' and z['building:levels']==str(t['grndFlrCnt']) and z['start_date']==str(date)
        assert abs(float(z['height'])-t['heit'])<=.5 and z['building:flats']==str(hh)
        if n and n!='102동':assert z['name'].removesuffix('동')==n.removesuffix('동')
        if key=='-4_1':assert z['addr:street']=='영동대로' and z['addr:housenumber']=='22'
        if key=='-17_-12':
            assert b['label']==102 and b['floors']==14 and b['height']==45 and any(g['pnu']==e['parcel']for g in e['gis'])
        q['limits'].append(lim)
        e['flatsCheck']['accepted']=hit
        e['supportingLevels']=[way]
        if key=='-17_-12':
            q.update(action='present',reason='복수 건물 중 도로명·동번호와 20세대·14층 대조 결과 현행 행이 일치')
            continue
        name=(q['site']+' '+n)if key=='-10_2'else b['name']
        a=dict(name=name,label=b['label'],kind=1,year=date,floors=t['grndFlrCnt'],height=t['heit'],flags=(b['flags']&~112)|8)
        q.update(action='updated',reason=f'원본 OSM {way} {hh}세대·층·연도·높이와 대장·수치지도 개별 동 위치 일치',
                 after=a,changes=[k for k,v in b.items()if v!=a[k]])
    pk='10081100273430';q=byKey[pk];f=flats[pk];e=q['evidence'];t=titles[pk]
    row=next(x for x in extra['additions']if x['pk']==pk);s=extra['sangbong']
    hit=next(x for x in f['matches']if x['equal']and x['id']==s['osm'])
    assert q['action']=='held' and not hit['paired']and 30<hit['distance']<31
    assert hit['tags']['building:levels']=='16' and hit['tags']['building:flats']=='127'and hit['tags']['start_date']=='2022'
    same=[p for p in titlelist(e['bj']) if p['bldNm']==q['site']]
    other=next(p for p in same if p['newPlatPlc']=='서울특별시 중랑구 망우로36길 23 (상봉동)')
    assert other['hhldCnt']==15 and other['grndFlrCnt']==13 and other['ji']=='0073'
    keep=next(x for x in f['matches']if x['id']=='w1477874109')
    assert keep['tags']['building:levels']=='13'and keep['tags']['building:flats']=='15'and e['dbf']['mainNo']==23
    x,z=row['center']
    K=111320*math.cos(math.radians(37.5025))
    trf=pyproj.Transformer.from_crs(4326,5179,always_xy=True)
    eu,nu=trf.transform(127.115+x/K,37.5025-z/110574);a,b=(eu-90112)*2,(nu-1192896)*2
    tile=str(int(a//256))+'_'+str(int(b//256));assert (Path('refs/satellite/rapid/13')/(tile+'.png')).exists()
    usable={r['n']for r in read('evidence')['rows']if r['admissible']}
    cameras=[]
    for path in sorted(Path('refs/roadview/residence').glob('*/meta.json')):
        shot=json.loads(path.read_bytes())
        for num in shot['points']:
            if num in usable:cameras.append((num,(shot['lon']-127.115)*K,(37.5025-shot['lat'])*110574))
    dist,num,ang=min((math.hypot(x-u,z-v),n,math.degrees(math.atan2(x-u,v-z))%360)for n,u,v in cameras)
    e['otherSite']=dict(key=q['key'],index=q['index'],source=e['selected'],address=other['newPlatPlc'],pk=other['mgmBldrgstPk'],osm=keep)
    for k in ('matched','pairedArea','gapMeters','prior'):e.pop(k,None)
    e['flatsCheck']['accepted']=hit
    e['anchors'].append(dict(kind='ngii',id=s['ngii'],area=s['surveyArea'],center=row['center'],address='numberMatches',number=None,levels=16,runtime=[]))
    e.update(selected=s['ngii'],dbf=s['dbf'],addressCheck='numberMatches',center=row['center'],gis=[],inEstate=[],
             air=dict(file=tile,x=round(a%256,1),y=round(256-b%256,1),present=True),nearestView=dict(n=num,distance=round(dist,1),bearing=round(ang,1)),
             osm=[dict(id=s['osm'],tags=hit['tags'],part=False,paired=[round(s['intersection']/s[k],5)for k in ('surveyArea','osmArea')])])
    q.pop('before')
    q.update(action='added',key=row['key'],index=row['index'],chunk=row['chunk'],after=dict(name=row['site'],label=None,height=row['height'],floors=16,kind=1,year=2022),
       reason='원본 127세대로 망우로 236의 별칭·16층 수치지도와 대장 확인. 종전 동명 후보는 망우로36길 23의 15세대 13층 별동으로 보존')
    q['limits'].append('OSM 높이 61m 대신 대장 50.8m 적용. 수치지도 도형에 인접 건물 교차부를 반영하고 복합 저층부 내부 경계는 미확정')
