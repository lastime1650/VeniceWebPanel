"""Select title matches from the original building:flats tags omitted by rapid/osm.
Use the fingerprints of the decoded rows *after* both preceding corrections.
Do not promote a shared plinth, an unseparated core or a road to an apartment.
"""
import runpy, re, hashlib, copy
lib=runpy.run_path('scripts/seoul/residence/flats-spatial.py')
globals().update({k:v for k,v in lib.items() if not k.startswith('_')})
rows,tr,tiles=live()
data=load('flats-align')
probes=load('flats-spatial')
prior={r['pk']:r for r in load('locator-decisions')['records']}
t={r['pk']:r for r in load('locator-scan')['records']}
chosen={}
owners=set()
parts={}
support=[]
rejects={}
novel=[]
fallback=[]
short=lambda d:json.dumps(d,ensure_ascii=False,separators=(',',':'))
def group(key):
    meta=tiles[key]
    return parts.setdefault(key,dict(digest=meta['digest'],n=meta['n'],old=[],add=[]))
def key(r):return r['key'],r['i']
def get(k,i):
    return next(r for r in rows if key(r)==(k,i))
def geo(r):
    m=tiles[r['key']]
    return polys(r['rings'],[m['x'],m['z']],20)
def lock(r,new):
    assert key(r)not in owners and not r.get('title')
    owners.add(key(r))
    group(r['key'])['old'].append([r['i'],round(r['h']*10,4),r['base']*10,r['name'],r['year'],r['flags'],r['s'],r['rings'],new])
def evidence(v,k,i,action,reason,kind,dong,site,fit,limits=None):
    pk=v['pk']
    assert prior[pk]['action']=='held' and pk not in chosen
    r=copy.deepcopy(prior[pk])
    r.update(key=k,index=i,action=action,reason=reason,afterKind=kind,siteDisplay=site,dong=dong,applied=action in ['updated','added'],limits=limits or [])
    z=probes[v['osm']]
    r['evidence']['independentOSM']={n:v[n] for n in ('osm','filename','hh','floors','osmHeight','approved','osmArea','center','osmSite','areaError')}
    r['evidence']['independentOSM'].update(z)
    r['evidence']['correspondence']=fit
    chosen[pk]=r
    return r
def number(v):
    r=str(v.get('number')or'')
    m=re.fullmatch(r'(?:아파트\(?)?(\d+)(?:동\)?)?',r)
    return int(m[1]) if m else 0
def bld(v):return v['site'] or t[v['pk']].get('building','')
def attrs(v,kind=1):
    n=number(v)
    return [bld(v),n,int(v['approved'][:4]),v['floors'],v['height'],kind]
def add(site,n,y,f,h,kind,p,source,title=None):
    p=sh.set_precision(p,.05)
    assert p.geom_type=='Polygon' and not p.interiors and p.is_valid
    x,z=pair(p)
    k=f'{math.floor(x/1000)}_{math.floor(z/1000)}'
    a=group(k);i=a['n']+len(a['add'])
    assert not clear(p),(site,n,clear(p))
    hits=[(key(rows[j]),round(ar,3))for j,ar,*_ in query(tr,p)if ar>.0001 and key(rows[j])not in retired]
    assert not hits,(site,n,hits)
    for k0,p0 in novel:assert p.intersection(p0).area<.0001,(site,n,k0)
    novel.append((site+' '+str(n),p))
    coords=[round(u,2)for point in p.exterior.coords[:-1]for u in point]
    a['add'].append([site,n,y,f,h,kind,coords,source=='OSM'])
    q=dict(key=k,index=i,x=x,z=z,source=source,area=round(p.area,3),building=site,number=n,
         height=h,levels=f,kind=kind,hdArea=0,overlapArea=0,imagery=images(p))
    if title is None:support.append(q)
    else:
        reason='원 OSM 세대수·준공연도·지상층·높이와 대장 일치. '+(
          '지형도의 지상 외곽을 적용했다.' if source=='NGII' else '공동 외곽과 개별 주동을 구분해 OSM 개별 외곽을 적용했다.')
        e=evidence(title,k,i,'added',reason,kind,n,site,q,['외곽은 대지 또는 연면적이 아니다. 상부 돌출부·후퇴부 형상은 추정이다.'])
        e.update(location=[x,z])
    return p
def pick(site,n):
    hits=[v for v in data if v['site']==site and (n is None or number(v)==n)]
    assert len(hits)==1,(site,n)
    return hits[0]
def freshOSM(v):
    assert v['approved'] and v['height'] and v['hh'] and abs(v['osmHeight']-v['height'])<=.56
    return sh.set_precision(sh.Polygon(v['ring']),.05)
def facts(r):return {k:r.get(k)for k in ('key','i','name','kind','year','fl','h','dong','x','z')}
# The 2024 and 2025 permits and the 2026 NGII footprints replace the
# telephone-exchange dormitory and a former court annex. Check the cadastral
# IDs in the legacy GIS, the register of standing titles and the intersection.
source=Path('data/seoul/rapid')
area={v['id'][-4:]:sh.set_precision(polys(v['r']),.05)
 for k in ['osm','ngii'] for v in map(json.loads,(source/k/'-3_-4.ndjson').open('rb'))
 if v['id'].endswith(('BQNC','BQG5','BQF4','BQUJ','BQWL','BQVK','BQXM','BQRG')) or v['id'] in ['w1436896184','w1436896185','w1479249864','w1479249865']}
reg=list(map(json.loads,Path('refs/rapid/register/1121510500.ndjson').open('rb')))
retired=set()
for i,ji in [(2175,'0022'),(2182,'0063'),(2190,'0063'),(2200,'0063')]:
    r=get('-3_-4',i);p=geo(r)
    assert r['year']<=1999 and not any(u['bun']=='0680' and u['ji']==ji for u in reg)
    gis=next(g for g in spatial(p,'vw') if g['match']>.985 and g['pnu']=='112151050010680'+ji)
    touch=max(p.intersection(q).area for k,q in area.items() if k.startswith('BQ'))
    assert touch>4
    retired.add(key(r));lock(r,None)
    support.append(dict(retired=facts(r),gis=gis,directOverlap=round(touch,3)))
# North: 101-103 are labelled together on a 15,036 m² survey ring. A
# 48-storey extrusion of this whole ring would cover shops and public offices.
north=[]
for n in [101,102,103,104,105,106,0]:
    v=pick('롯데캐슬 이스트폴' if n else '어울채',n or 101)
    p=freshOSM(v)
    assert probes[v['osm']]['aerial']['centre']
    assert v['address'].startswith('서울특별시 광진구') and v['parcel'] in ['1121510500108700000','1121510500108720000']
    sig=probes[v['osm']]['survey'][0];survey=area[sig['id'][-4:]]
    if n and n<=103:
        assert sig['an']=='101동,102동,103동' and sig['fl']==v['floors']==48 and sig['match']>.4
        north.append(add(*attrs(v),p,'OSM',v))
    else:
        assert sig['match']>.8 and abs(survey.area/v['registeredArea']-1)<.09
        add(*attrs(v),survey,'NGII',v)
# Related towers & retail are auxiliary shapes, never additional register hits.
def ancillary(selector,p,k,reason):
    entries=[r for r in reg if r['bun']=='0870' and selector in (r.get('bldNm','')+r.get('dongNm',''))]
    assert len(entries)==1
    r=entries[0]
    assert r['useAprDay']=='20250123'
    supportArea=r['archArea']
    assert .69<p.area/supportArea<1.18,(selector,p.area,supportArea)
    site='이스트폴 '+selector if selector.startswith('타워') else selector
    add(site,0,2025,r['grndFlrCnt'],r['heit'],k,p,reason)
    support[-1].update(titleArea=supportArea)
ancillary('타워 A',area['BQF4'],5,'NGII')
ancillary('타워 B',area['BQG5'],5,'NGII')
ancillary('광진구청',area['6184'],22,'OSM')
# 6185 is the separately mapped public health centre. Leave its space free.
solid=sh.union_all([*north,area['6184'],area['6185']])
plinth=area['BQNC'].difference(solid.buffer(.095,join_style='mitre'))
p=max(sh.get_parts(plinth),key=lambda a:a.area)
ancillary('판매시설(북측)',p,4,'NGII-컷')
# South retail outline alone is not equal to all of the lower-storey footprint.
# Keep it low, exclude the other confirmed tower and community facility rings.
s=next(r for r in reg if r['bun']=='0870' and '판매시설(남측)' in r['dongNm'])
assert s['grndFlrCnt']==1 and s['heit']==8 and s['useAprDay']=='20250123'
add('이스트폴 남측 판매시설',0,2025,1,8,4,area['BQRG'],'NGII')
support[-1].update(titleArea=s['archArea'])
# Single building with exact street number. Gildong B is next to the
# geolocated A on the same road. Distinguish by 270 and 297 apartments.
for site in ['에피소드 신촌 캠퍼스','길동생활A','길동생활B']:
    v=pick(site,None)
    assert abs(v['areaError'])<.14 and probes[v['osm']]['aerial']['centre']
    if site=='길동생활B':
        a=pick('길동생활A',None)
        assert 38<math.dist(a['center'],v['center'])<49
        assert v['address'].split()[2:4]==['양재대로','1501'] and v['hh']==270
        assert a['address'].split()[2:4]==['양재대로','1499'] and a['hh']==297
    else:assert v['osm'] in prior[v['pk']]['evidence']['osmAddress']
    add(*attrs(v),freshOSM(v),'OSM',v)
    chosen[v['pk']]['reason']='세대수·층수·준공연도·높이와 독립 건물 외곽, 보관 항공을 확인했다. '+('옆 A동의 확인된 주소와 연속된 대장 주소를 대조했다.' if site=='길동생활B' else 'OSM 도로명 본번과 대장이 같다.')
# An absent SBLD tile is not an absent building. Compare the local fallback
# packed OSM responses byte-for-byte at runtime. Do not inject a new tile or
# replace its other buildings. 602/603 have identical area and household tags
# on the OSM side; NGII's building number resolves the ambiguity.
oldfallback=load('hangdong-original')
for v in data:
    if '항동' not in v['address'] or not v['site'].startswith(('항동 제일풍경','우남퍼스트빌')):continue
    u=probes[v['osm']]['survey'][0]
    if u.get('an')!=str(number(v))+'동':continue
    assert u['match']>.81 and u['fl']==v['floors'] and u['bj']==v['bj']
    p=freshOSM(v);x,z=pair(p)
    chunk=f'{math.floor(x/200)},{math.floor(z/200)}'
    rec=[]
    for k,l in oldfallback.items():
        for i,b in enumerate(l):
            if b[3]=='apartments' and b[4]==str(number(v)) and b[6]==v['floors'] and polys([b[0]]).intersection(p).area>p.area*.99:
                rec.append((k,i,b))
    assert len(rec)==1
    chunk,i,b=rec[0]
    site,n,y,fl,h,kind=attrs(v)
    fallback.append([chunk,i,b[0],b[1],fl,str(n),site,h,y])
    old=dict(height=b[1],kind=1,year=0,floors=fl,name=b[4],number=n,x=x,z=z)
    a=evidence(v,'osm:'+chunk,i,'updated','1km 건물 타일이 없는 외곽의 기본 지도에 이미 있었다. 같은 외곽과 동번호를 확인한 후 대장의 높이와 연도를 적용했다.',
               kind,n,site,dict(ngii=u['id'],previous=old),['현행 기본 지도의 외곽을 유지했다. 항공에 가려진 부분이 있다.'])
    a.update(fallback=old,location=[x,z])
assert len(fallback)==6
# Retain shared uses, existing retail shells and aliases. No conversion from
# a distant same-name point. Each choice below must pass the overlap, exact
# source survey ID, registered district and number checks as well as matching
# four OSM attributes. Very low coverage or several numbered towers under a
# single ring are left for independent floor-by-floor reconstruction.
single=('광진스위트엠','주함해븐타워','가온하임','에테르노 청담','더 메종 건대','세진빌딩','스마트트라움',
        '블루버드 숭인','리시본 하우스','명남스카이뷰','아이유하임','에스아이팰리스강동센텀','맹그로브 신촌','마곡루나플라체')
blocks=('양원 금호어울','중랑숲 시티프','신내역 프라디','노원센트럴','홍제 센트럴','백련산해모로',
        '신마곡벽산블루','공덕 SK','베르디움 ST','고척아이파크','송파 레이크파크 호반써밋Ⅱ',
        '센트럴파크','등촌제이스카이','강동리버스트4','푸르내')
candidates=[]
for v in data:
    pk=v['pk'];d=prior[pk];n=number(v)
    if not v['actual'] or pk in chosen or d['action']!='held':continue
    singleCase=v['site'].startswith(single)
    if not singleCase and not v['site'].startswith(blocks):continue
    hit=v['actual'][0]
    if hit.get('title')or hit['base'] or (hit['dong'] and str(hit['dong'])!=str(n)):continue
    tests=probes[v['osm']]['survey']
    if not tests:continue
    w=tests[0]
    if w['bj']!=v['bj']or w['id']!=d['evidence'].get('ngii'):continue
    if not(singleCase or (n and re.findall(r'([0-9]+)동',w.get('an') or '')==[str(n)])):continue
    if v['site'].startswith('스마트트라움') and v['hh']!=120:continue
    if hit['part']<.525 or hit['cover']<.465 or abs(w['match']-hit['part'])>.03:continue
    if v['registeredArea']and abs(w.get('a',0)/v['registeredArea']-1)>.31:continue
    if not v['registeredArea'] and (not v['strong'] or w['fl']!=v['floors']):continue
    if w.get('fl')!=v['floors'] and not(v['strong']or (hit['part']>.72 and w.get('an'))):continue
    if singleCase and not (w.get('nm')or w.get('an')):continue
    row=get(hit['key'],hit['i'])
    x,z=pair(geo(row))
    if math.dist((x,z),v['center'])>15:continue
    if not v['height'] or not 2.35<=v['height']/v['floors']<=5.5:continue
    if row['year']>int(v['approved'][:4]):continue
    # Where a single survey ring and the actual model diverge (e.g. a later
    # local cut), leave the already corrected geometry in charge.
    ng=next(r for r in map(json.loads,(source/'ngii'/(w['tile']+'.ndjson')).open('rb'))if r['id']==w['id'])
    g=polys(ng['r'])
    if g.symmetric_difference(geo(row)).area/g.area>.018:continue
    candidates.append((v,row,w))
counts=[Counter(item for item in g) for g in ([v['pk']for v,r,w in candidates],[key(r)for v,r,w in candidates],[v['osm']for v,r,w in candidates])]
for v,r,w in candidates:
    if counts[0][v['pk']]!=1 or counts[1][key(r)]!=1 or counts[2][v['osm']]!=1:continue
    year=int(v['approved'][:4]);h=v['height'];fl=v['floors']
    mixed=any(x in t[v['pk']]['use'] for x in ['오피스텔','근린','근생','상가','업무'])
    # Confirmed residential upper floors can no longer be rendered as an
    # earlier small church, detached house, villa or old unidentified plot.
    kind=1 if r['kind'] in [0,1,2,3,8] or not mixed else r['kind']
    if v['site'].startswith('세진빌딩') and kind==1:kind=6
    site=bld(v);n=number(v)
    if w.get('an')!=str(n)+'동'and not str(v.get('number') or '').isnumeric():n=0
    action='updated'
    if r['fl']==fl and r['kind']==kind and r['year']==year and abs(r['h']-h)<=.05 and str(r['dong']or 0)==str(n):
        action='present'
    else:lock(r,[site,n,year,fl,h,kind])
    e=evidence(v,r['key'],r['i'],action,
      '외곽이 수치지도와 일치하고, 원 OSM 세대수·연도·층수·높이를 대장과 교차 확인했다.'+(' 동번호를 별도로 확인했다.' if n else ' 동번호를 추정해 붙이지 않는다.'),
      kind,n,site,dict(ngii=w,prior=facts(r)),['상가·오피스텔이 섞인 저층부는 층별 실측 구분이 남았다.']if mixed else [])
    e.update(location=pair(geo(r)))
stats=dict(actions=Counter(v['action']for v in chosen.values()),supplemental=len(support),affectedTiles=len(parts),boundary=len(fallback))
store('flats-decisions',dict(stats=stats,records=list(chosen.values()),support=support))
print(stats)
print([(v['site'],v['number'])for v in chosen.values()if v['action']=='updated'and 'fallback'not in v])
doc="""// Generated by flats-emit.py. Five-centimetre building grid. Heights in metres.
type Change=[site:string,dong:number,year:number,levels:number,h:number,kind:number];
type Existing=[number,number,number,string,number,number,number[],number[][],Change|null];
type Extra=[...Change,number[],boolean];
type Patch={digest:string,n:number,old:Existing[],add:Extra[]};
type Boundary=[string,number,number[],number,number,string,string,number,number];
"""
doc+='export const parcelUpdates:Record<string,Patch>='+short(parts)+';\n'
doc+='export const fallbackFlats:Boundary[]='+short(fallback)+';\n'
target=Path('src/character/world/seoul/registryFlatsData.ts')
if '--write' in sys.argv:target.write_text(doc,encoding='utf-8')
elif '--dry' not in sys.argv:assert target.read_text(encoding='utf-8')==doc
