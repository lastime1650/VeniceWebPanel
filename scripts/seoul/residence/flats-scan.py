"""Revisit unresolved parcels with original OSM building:flats (dropped from rapid/osm).
Local disk only. A candidate is not automatically accepted."""
from pathlib import Path
import json, re, math, collections, sys
import shapely as sh
root=Path('refs/residence/city')
def load(n):return json.loads((root/(n+'.json')).read_bytes())
def save(n,d): (root/(n+'.json')).write_text(json.dumps(d,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')
def strip(s):return re.sub('[^가-힣A-Za-z0-9]+','',s).lower().replace("아파트","").replace("아이파크","ipark").replace("뷰","view").replace('에스케이','sk')
def polygon(row):
    p=sh.Polygon([((g['lon']-127.115)*111320*math.cos(math.radians(37.5025)), (37.5025-g['lat'])*110574) for g in row['geometry']])
    return p if p.is_valid else p.buffer(0)
def ring(p):return [[round(a,4),round(b,4)]for a,b in list(p.exterior.coords)[:-1]]
def num(s):
    try:return float(s)
    except:return None
def main():
    titles=load('locator-scan')
    pending={r['pk']:r for r in load('locator-decisions')['records'] if r['action']=='held'}
    src={r['pk']:r for r in titles['records'] if r['pk'] in pending}
    zones={};towers={}
    for file in sorted(Path('data/seoul/region/osm-tiles').glob("*.ndjson")):
        for raw in file.open('rb'):
            if b'"building:flats"' not in raw and b'"landuse":"residential"' not in raw: continue
            r=json.loads(raw)
            if r['type']!='way' or len(r.get('geometry',[]))<4:continue
            k='w'+str(r['id']);tags=r.get('tags',{})
            if k in towers or k in zones: continue
            p=polygon(r)
            if p.is_empty or p.geom_type!='Polygon': continue
            if tags.get('landuse')=='residential' and tags.get('name'):
                zones[k]=(p,tags,file.name)
            if num(tags.get('building:flats')) and tags.get('building')=='apartments':
                towers[k]=(p,tags,file.name)
    tree=sh.STRtree([a for a,b,c in zones.values()])
    ids=list(zones)
    options=collections.defaultdict(list)
    for uid,(p,t,f) in towers.items():
        if not t.get('height') or not num(t['height']) or not num(t.get('building:levels')):continue
        site=[ids[i]for i in tree.query(p.centroid) if zones[ids[i]][0].covers(p.centroid)]
        for pk,r in src.items():
            if not r['hh'] or float(r['hh'])!=num(t['building:flats']):continue
            if r['floors']!=num(t['building:levels']):continue
            if r['approved'][:4] != str(t.get('start_date'))[:4]:continue
            if r['height'] and abs(r['height']-num(t['height']))>.56:continue
            addr=t.get('addr:street') and r['address'] and t['addr:street'] in r['address']
            name=bool(strip(r['site'])and any(strip(r['site'])==strip(zones[j][1]['name']) for j in site))
            same=[j for j in site if j in pending[pk]['evidence'].get('osmEstate',[])]
            if not(name or addr or same) and (not r['area'] or abs(p.area/r['area']-1)>.18):continue
            options[pk].append(dict(osm=uid,number=t.get('ref'),hh=t['building:flats'],site=[zones[j][1]['name']for j in site],
                inside=same,realname=name,address=bool(addr),year=t['start_date'],floors=t['building:levels'],height=t['height'],
                filename=f,ring=ring(p),area=round(p.area,2),areaError=round(p.area/r['area']-1,4) if r['area'] else None,
                center=[round(x,2) for x in p.centroid.coords[0]],estateIds=site))
    output=[]
    for pk,op in options.items():
        record={k:src[pk].get(k)for k in ['pk','gu','site','number','approved','area','height','floors','hh','address','parcel','bj']}
        output.append(dict(**record,options=op))
    save('flats-remaining',output)
    print('OSM with apartment count',len(towers),'matches',len(output))
    print(collections.Counter(q['site']for q in output if any(k['inside'] or k['realname'] or k['address']for k in q['options'])))
if __name__=='__main__':main()
