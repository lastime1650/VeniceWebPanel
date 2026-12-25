"""Street-view appearance corrections for B002/F004, cited in boundary-review.md.
No bridges across unmapped gaps. Displace centre lines only into the planted lot
if a nominally zero-width GIS edge overlaps the HD curb.
"""
from importlib import import_module
from collections import defaultdict
import json,gzip,math,sys,struct
import shapely as sh,numpy as np
from pathlib import Path
b=import_module('boundary-bake')
pack=import_module('boundary-pack')
from spatial import local
from atomic_write import atomic_write_text
root=b.root
forms={
  28:('1339099', .53,24,1.08,.16,36),
  39:('1450584',-.29,25,2.0,.22,29),
  41:('1678812', .00,26,2.10,.22,29),
  71:('0696685', .43,15,1.12,.18,27),
  72:('0722361', .63,16,1.08,.16,37),
  74:('1671185',-.57,23,4.,.22,38),
  80:('0504124', .46,17,1.28,.20,26),
  81:('1288513', .00,18,2.40,.22,47),
  83:('1371752',-.62,19,2.15,.20,41),
  84:('0748881', .24,20,1.17,.18,32),
  86:('0521435', .46,21, .83,.19,44),
  87:('1440415',-.64,22,1.50,.21,40)
}
def polygon(g):
    return sh.Polygon(np.asarray(g[0]).reshape(-1,2),[np.asarray(q).reshape(-1,2)for q in g[1:]])
def split(g):
    pts=[(round(x*100),round(z*100))for x,z in g.coords]
    for a,c in zip(pts,pts[1:]):
        if a!=c:
            for i,j,p,q in pack.sections(a,c):
                yield i,j,[*p,*q]
def run(dry):
    sources=b.read(b.src.source)['items']
    targets={r[0]for r in forms.values()}
    linework={row[0][-7:]:(row[0],sh.from_wkb(row[5]))for row in sources if row[0][-7:]in targets}
    gates=[sh.from_wkb(q[5])for q in sources if q[1]in ('B0024127','osm/gate')]
    old=[sh.from_wkb(q[5])for q in sources if q[1].startswith('F003')]
    general=b.fixedMask(gates,old)
    guards=[polygon(r['floor'])for r in b.read(root/'play-active.json.gz')]
    guards+=[polygon(r['access'])for r in b.read(root/'play-active.json.gz')if r['access']]
    play=sh.STRtree(guards)
    records=b.read(b.shapes)['rows']
    captures={n:r for r in b.read(root.parent/'roadview/residence/captures.json').values() for n in r['points']}
    clips=defaultdict(list);remove=defaultdict(list)
    result={};hedges=[]
    for n,(suffix,offset,form,height,width,extent)in forms.items():
        p=captures[n]
        pos=sh.Point(*local(p['lon'],p['lat']))
        uid,source=linework[suffix]
        actual=source.intersection(pos.buffer(extent))
        if n==28:
            # Northern gate: the western fence stops where the path curves
            # around the convex corner mirror. Do not close the entry across
            # the plaza, nor continue over the uncertain transverse return.
            actual=actual.intersection(sh.box(pos.x-14,pos.y-2.14,pos.x-3.9,pos.y+extent))
        g=actual.offset_curve(offset,join_style='mitre') if offset else actual
        tile=(int(pos.x//1000),int(pos.y//1000))
        t,r=b.tilemask(tile,general)
        hit=t.query(g,predicate='dwithin',distance=11)
        # The measured HD surface is authoritative wherever a generalised
        # road centreline with an inferred half-width disagrees with it.
        # All actual street polygons, paths, entrances and facilities remain.
        centre={71:'w1473753408',72:'w415111919',80:'w379568741',
                83:'w463339508',86:'w416461519'}.get(n)
        if centre:
            ref=next(h for _,_,h,name in b.geo.features(g.buffer(6).bounds)if name==centre)
            for k in hit:
                geom=t.geometries[k]
                if geom.geom_type=='LineString' and geom.equals(ref):
                    r[k]=-.95
        plants=set()
        for i in range(tile[0]-1,tile[0]+2):
            for j in range(tile[1]-1,tile[1]+2):
                f=b.garden/b.ver/(str(i)+'_'+str(j)+'.bin')
                if not f.exists():continue
                data=gzip.decompress(f.read_bytes())
                _,_,_,e,c,*_=struct.unpack_from('<4siiIIIII',data)
                pnt=np.frombuffer(data,'u1',c*8,32+8*e).reshape(-1,8)
                xy=pnt[:,:4].copy().view('<u2')*.1+[i*1000,j*1000]
                for v in xy[pnt[:,6]>=5]:plants.add(tuple(v.round(1)))
        replaceable=[]
        for k in hit:
            h=t.geometries[k]
            if h.geom_type!='Point' or r[k]<.52 or h.distance(g)>r[k]+width+.044:continue
            if (h.x,h.y)in plants:
                replaceable.append((h,r[k]));r[k]=-.95
        near=hit[sh.distance(t.geometries[hit],g)<r[hit]+width+.044]
        mask=sh.union_all(sh.buffer(t.geometries[near],r[near]+width+.044,quad_segs=8))
        other=play.query(g,predicate='dwithin',distance=width+.25)
        if len(other):mask=mask.union(sh.union_all(sh.buffer(play.geometries[other],width+.25)))
        parts=[sh.set_precision(q,.01)for q in b.lineparts(g.difference(mask)) if q.length>.91]
        orig=[sh.LineString(np.asarray(xy).reshape(-1,2))for _,_,_,_,key,xy in records if key==uid]
        if dry:
            print(n,uid[12:16],round(g.length),round(sum(q.length for q in parts)),round(mask.distance(pos),1),
                  'closest',round(min([q.distance(pos)for q in parts]or[0]),2),'old',round(sum(h.intersection(pos.buffer(extent)).length for h in orig)))
            close=sorted([(round(t.geometries[i].distance(pos),1),t.geometries[i].geom_type,round(r[i],2),round(t.geometries[i].distance(g),2))for i in near])
            print(close[:4])
            continue
        for part in parts:
            assert np.min(sh.distance(t.geometries[hit],part)-r[hit]-width)>.008
            for i,j,points in split(part):
                clips[f'{200*i},{200*j}'].append([*points,form,round(height*20),n])
        for pnt,pad in replaceable:
            if any(pnt.distance(q)<pad+width+.08 for q in parts):hedges.append([pnt.x,pnt.y])
        nr=0
        for _,baseForm,ht,_,label,xy in records:
            if label!=uid:continue
            line=sh.LineString(np.asarray(xy).reshape(-1,2))
            for i,j,points in split(line):
                single=sh.LineString(np.array(points).reshape(-1,2)*.01)
                if single.distance(pos)>extent:continue
                remove[f'{i*200},{j*200}'].append(','.join(str(a)for a in points))
                nr+=1
                # Preserve the portions of long original rows outside the
                # reviewed street. No straight line is drawn across a gate.
                for rest in b.lineparts(single.difference(pos.buffer(extent))):
                    if rest.length<.03:continue
                    for a,c,pts in split(rest):
                        clips[f'{a*200},{c*200}'].append([*pts,baseForm,round(ht*20),0])
        result[n]=dict(uid=uid,offset=offset,form=form,height=height,panorama=p['id'],
            measured=round(actual.length,3),length=round(sum(q.length for q in parts),3),
            before=round(sum(q.intersection(pos.buffer(extent)).length for q in orig),3),
            nearest=round(min([q.distance(pos)for q in parts]or[0]),3),
            replacedRows=nr,actualCurbInsteadOfEstimatedWidth=centre)
    if dry:return
    atomic_write_text(root/'boundary-verge.json',json.dumps(result,indent=2))
    text='// Local surveyed street profiles from boundary-verge.py. Coordinates in centimetres.\n'
    text+='export const vergeEdges:Record<string,number[][]>='+json.dumps(clips,separators=(',',':'))+';\n'
    text+='export const vergeOld:Record<string,string[]>='+json.dumps(remove,separators=(',',':'))+';\n'
    text+='export const vergeShrubs:number[][]='+json.dumps(hedges)+';\n'
    atomic_write_text(Path('src/character/world/seoul/estateBoundaryVergeData.ts'),text)
    print({k:(v['before'],v['length'],v['nearest'])for k,v in result.items()},'shrubs',len(hedges))
if __name__=='__main__':run('--dry' in sys.argv)
