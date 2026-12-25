"""Overlay raw OSM registration matches with the actual post-correction walls."""
from pathlib import Path
from collections import Counter
import json, math, sys
import shapely as sh
import numpy as np
base=Path('refs/residence/city')
def load(n):return json.loads((base/(n+'.json')).read_bytes())
def store(n,obj):(base/(n+'.json')).write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')
def pair(p):return [round(x,3)for x in p.centroid.coords[0]]
def polys(rings,shift=0,div=1):
    v=[np.array(t).reshape(-1,2)/div+shift for t in rings]
    return sh.Polygon(v[0],v[1:]).buffer(0)
def live():
    near=load('flats-nearby')
    nums=near['groups']
    parts=[polys(r['rings'],[nums[r['key']]['x'],nums[r['key']]['z']],20) for r in near['rows']]
    return near['rows'],sh.STRtree(parts),nums
def query(tr,p,threshold=.0005):
    result=[]
    for i in tr.query(p,predicate='intersects'):
        q=tr.geometries[i]
        area=p.intersection(q).area
        if area>threshold:result.append((int(i),area,area/p.area,area/q.area))
    return sorted(result,key=lambda a:-a[1])
def details():
    active,tr,summary=live()
    result=[]
    for row in load('flats-remaining'):
        for op in row['options']:
            q=sh.set_precision(sh.Polygon(op['ring']),.05)
            hits=query(tr,q)
            usable=[]
            for i,area,part,cover in hits:
                a=active[i]
                usable.append({**{k:a[k]for k in ['key','i','name','dong','kind','fl','h','year','base']},'title':a.get('title'),
                    'area':round(area,3),'cover':round(cover,4),'part':round(part,4)})
            result.append({**{k:v for k,v in row.items()if k!='options'},**{k:v for k,v in op.items()if k not in ['floors','height','hh','address','number','site','area']},
                'osmSite':op['site'],'osmNumber':op['number'],'strong':bool(op['inside']or op['address']or op['realname']),'osmArea':op['area'],'registeredArea':row['area'],
                'osmHeight':float(op['height']),'actual':usable})
    store('flats-align',result)
    print('correspondences',len(result),'single',sum(len(r['actual'])==1 for r in result))
if __name__=='__main__':details()
