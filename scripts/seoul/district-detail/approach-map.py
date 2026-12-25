"""A north-up local review map, built from footprint rings, not photographic textures."""
from pathlib import Path
import sys,json,math
sys.path[:0]=['data/seoul/tier4-work/lib','scripts/seoul/infrastructure']
from spatial import K,read,site,buildings,near_files,box
root=Path('refs/district-detail')
review=read(root/'approaches.json')
def from_stage(stage):return {a['id']:a for a in read(root/('signs-'+stage+'.json'))['records']}
before,after=from_stage('before'),from_stage('final')
b2={a['id']:a for a in read(root/'boundaries-final.json')['records']}
lines=read('src/character/world/seoul/guideMedians.json')
signs={s['id']:s for s in read('public/road-signs/seoul-guide.json')['signs']}
def drawing(k,reviewed):
    x,z=reviewed['x'],reviewed['z']
    a=before[k]
    b=after[k]
    assert math.hypot(reviewed['px']-b['px'],reviewed['pz']-b['pz'])<.001
    def panel(t):
        def at(y):return (t['px']-t['fz']*y,t['pz']+t['fx']*y)
        return [at(0),at(t['cx']-t['w']/2),at(t['cx']+t['w']/2),at(t['cx'])]
    loc=[(x,z),*panel(a),*panel(b)]
    xx,zz=zip(*loc)
    u,v=(min(xx)+max(xx))*.5,(min(zz)+max(zz))*.5
    r=max(21,12+max(max(xx)-min(xx),max(zz)-min(zz))*.5)
    scale=280/r
    def pos(p):return ((p[0]-u)*scale+280,(p[1]-v)*scale+280)
    def pt(p):return '%.1f %.1f'%pos(p)
    def poly(g):
        if g.is_empty:return ''
        if g.geom_type=='Polygon':
            return ''.join('M'+'L'.join(pt(p) for p in a.coords)+'Z' for a in [g.exterior,*g.interiors])
        return ''.join(poly(p) for p in getattr(g,'geoms',[]))
    paths=[]
    for c,g in zip(['#9eafb7','#9eafb7','#c6e1cb'],site(u,v,r)[:3]):
        paths.append(f'<path fill="{c}" d="{poly(g)}"/>')
    area=box(u-r,v-r,u+r,v+r)
    for t in near_files(u,v,r+200):
        tree=buildings(t)
        for j in tree.query(area):
            path=poly(tree.geometries[j].buffer(0).intersection(area))
            paths.append(f'<path fill="#51646c" stroke="#e3e9e9" stroke-width="0.6" d="{path}"/>')
    for line in lines.get(k,[]):
        data='L'.join(pt((a/100,b/100)) for a,b in zip(line[::2],line[1::2]))
        paths.append(f'<path d="M{data}" stroke="#ffe050" stroke-width="2.4" fill="none"/>')
    def point(p,colour,radius):
        dx,dy=pos(p)
        paths.append(f'<circle stroke="#fff" stroke-width="2.4" cx="{dx:.1f}" cy="{dy:.1f}" r="{radius}" fill="{colour}"/>')
    def line(a,b,c,w):
        paths.append(f'<path d="M{pt(a)}L{pt(b)}" fill="none" stroke="{c}" stroke-width="{w}"/>')
    point((x,z),'#783ca2',6)
    for t,c in [(a,'#c75838'),(b,'#004fc2')]:
        p,far,near,mid=panel(t)
        line(p,far,c,3)
        line(far,near,c,8)
        point(p,c,7)
        def move(d,w):return mid[0]+d*t['fx']-w*t['fz'],mid[1]+d*t['fz']+w*t['fx']
        start=move(-7,0)
        end=move(-.74,0)
        line(start,end,c,3)
        for s in (-1,1):line(end,move(-2.22,s*.61),c,3)
    paths.append(f'<path d="M24 530h{scale*10:.1f}" stroke="#fff" stroke-width="10"/><path d="M24 530h{scale*10:.1f}" stroke="#263b43" stroke-width="4"/>')
    return ''.join(paths)
data=[]
for i,(k,r) in enumerate(review.items(),1):
    plate=b2[k].get('new',{})
    data.append(dict(r,id=k,svg=drawing(k,r),number=i,lat=signs[k]['lat'],lon=signs[k]['lon'],
      clearance=plate.get('arm'),source=plate.get('source'),nominal=round(r['limit']-r['arm'],2),
      postLat=37.5025-r['pz']/110574,postLon=127.115+r['px']/K))
html=Path(__file__).with_name('approach-map.html').read_text('utf8')
(root/'approaches.html').write_text(html.replace('__ROWS__',json.dumps(data,ensure_ascii=False,separators=(',',':'))),encoding='utf8')
print(len(data),'approaches')
