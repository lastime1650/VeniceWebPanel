"""NGII playground points are C0385324 (PDD008). Retain surveyed outlines,
equipment tags and the distinction between located and inferred extents."""
from collections import Counter
from importlib import import_module
from pathlib import Path
import gzip,json,math,re
import shapely as sh,numpy as np
src=import_module('boundary-source')
from spatial import source,local,read
from atomic_write import atomic_write_bytes,atomic_write_text
root=src.root
cache=root/'play-source.json.gz'
def load():
    return src.read(cache)
def geometry(e):
    if e['type']=='node':return sh.Point(*local(e['lon'],e['lat']))
    if e['type']=='relation':return src.src.shape(e,'play')
    points=src.src.coords(e['geometry'])
    if len(points)<2:return None
    return sh.Polygon(points).buffer(0) if len(points)>3 and points[0]==points[-1] else sh.LineString(points)

def collect():
    sites=src.sites()
    plots=sh.STRtree([p for _,_,p,_ in sites])
    seen=set()
    fields=[];items=[];forbid=[];named=0
    def estate(p):
        return list(map(int,plots.query(p,predicate='within')))
    for d,p in source('C0380000'):
        if d.get('DIVI')!='PDD008' or d['SCLS']!='C0385324':
            if d['DIVI'] in ('PDD007','PDD009','PDD004'):forbid.append([p.x,p.y])
            continue
        name=d.get('NAME','')
        if re.search('학교|어린이집|유치원|학원|어린이공원|유아원|도시공원|유아숲|근린공원|복지관',name):continue
        homes=estate(p)
        if not homes and not re.search('아파트|주공|APT|apt|래미안|푸르지오|아이파크|힐스테이트|주택|타운|빌리지|임대|현대빌|신도시|단지|자이|캐슬|하이츠|건영|파크빌|더샵|e편한세상',name):continue
        fields.append([d['UFID'],name,round(p.x,4),round(p.y,4),homes])
        if not homes:named+=1
    osm=[]
    for f in sorted(src.src.osm.glob('*.ndjson')):
        for raw in f.open('rb'):
            if b'playground' not in raw:continue
            e=json.loads(raw);t=e.get('tags',{})
            if t.get('indoor')=='yes' or t.get('location')=='underground':continue
            key=e['type'][0]+str(e['id'])
            if key in seen:continue
            seen.add(key)
            g=geometry(e)
            if g is None or g.is_empty or g.length>700:continue
            if t.get('leisure')=='playground':
                p=g.representative_point()
                osm.append([key,t.get('name',''),g.wkb_hex,estate(p),t.get('surface','')])
            elif 'playground' in t:
                p=g.centroid
                items.append([key,t['playground'],round(p.x,3),round(p.y,3),t.get('material','')])
    center=sh.Point(-3902.872,-5958.645)
    extra=[]
    for code in ['B002','F004']:
        for lines,idx,db in src.records(code):
            hits=np.nonzero(sh.distance(lines,center)<=46)[0]
            for i in hits:
                r=idx[i]
                extra.append([db['UFID'][r].decode().strip(),db['SCLS'][r].decode().strip(),sh.get_coordinates(lines[i]).round(3).tolist()])
    stats=dict(fields=len(fields),outside=named,osm=len(osm),housing=sum(bool(p[3])for p in osm),items=len(items),
               types=dict(Counter(r[1]for r in items)),songjeong=len(extra))
    out=dict(summary=stats,ngii=fields,osm=osm,items=items,forbid=forbid,songjeong=extra)
    atomic_write_bytes(cache,gzip.compress(json.dumps(out,ensure_ascii=False,separators=(',',':')).encode(),compresslevel=3,mtime=0))
    print(stats)
if __name__=='__main__':collect()
