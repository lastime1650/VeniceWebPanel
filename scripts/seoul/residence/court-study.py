"""Local plan sheets. Red Naver cameras, orange GIS buildings and blue HD ground.
Source coordinates only, not the visual finishes chosen for the models.
"""
from residence_sources import *
from spatial import terrain,near_files,K,local
from PIL import Image,ImageDraw,ImageFont
def nearby(x,z,w):
    imgroot=Path('data/seoul/region/osm-tiles')
    seen=set()
    for i in range(math.floor((x-w)/4000)-1,math.floor((x+w)/4000)+2):
        for j in range(math.floor((z-w)/4000)-1,math.floor((z+w)/4000)+2):
            f=imgroot/f'{i}_{j}.ndjson'
            if not f.exists():continue
            for row in f.open(encoding='utf8'):
                r=json.loads(row)
                if r['id']in seen:continue
                seen.add(r['id'])
                tags=r.get('tags',{})
                if r['type']=='node':pts=[local(r['lon'],r['lat'])]
                elif r.get('geometry'):pts=[local(o['lon'],o['lat'])for o in r['geometry']if o]
                else:continue
                if pts and any(abs(a-x)<w and abs(b-z)<w for a,b in pts):
                    yield r['type'][0]+str(r['id']),tags,[[round(a,2),round(b,2)]for a,b in pts]
def collect(name,x,z,w):
    data=[]
    for code,t,points in nearby(x,z,w):
        keep=['name','highway','barrier','building','entrance','natural','landuse','amenity','crossing','service','tunnel','access','bridge','wall','footway','man_made','railway','leisure','building:part']
        t={a:b for a,b in t.items()if a in keep}
        if t:data.append([code,t,points])
    geo=[]
    for k in near_files(x,z,w+50):
        tree,cls=terrain(k)
        for j in tree.query(sh.box(x-w,z-w,x+w,z+w)):
            for g in sh.get_parts(tree.geometries[j]):
                if g.geom_type=='Polygon':geo.append((k,int(j),int(cls[j]),np.round(sh.get_coordinates(g.exterior),2).tolist()))
    pts=[]
    for record in load('refs/roadview/residence/captures.json').values():
        a,b=local(record['lon'],record['lat'])
        if abs(a-x)<w and abs(b-z)<w:pts.append([record['points'][0],round(a,3),round(b,3)])
    meta=load(cache/'current.json')
    sites=[]
    for k in near_files(x,z,w+150):
        if k not in meta['keys']:continue
        t=load(cache/meta['source']/(k+'.json'))
        titled=set(r[0]for r in t['corrected'])
        for i,k0,yr,fl,h,d,n,mh,cx,cz,ring in t['rows']:
            if i in titled or mh>=.5 or abs(cx-x)>w+110 or abs(cz-z)>w+110 or len(ring)<6:continue
            shape=sh.Polygon(np.reshape(ring,(-1,2))*.05+t['origin'])
            if shape.intersects(sh.box(x-w,z-w,x+w,z+w)):
                sites.append([n,d,k,i,fl,np.round(sh.get_coordinates(shape),2).tolist()])
        for i,n,d,k0,fl,rings in t['corrected']:
            shape=sh.Polygon(np.reshape(rings[0],(-1,2))*.05+t['origin'])
            if shape.intersects(sh.box(x-w,z-w,x+w,z+w)):
                sites.append([n,d,k,i,fl,np.round(sh.get_coordinates(shape),2).tolist()])
    save(root/(name+'-plan.json'),dict(osm=data,hd=geo,views=pts,sites=sites))
    return data,geo,pts,sites
def sheet(name,x,z,w,extra=None):
    data,geo,pts,sites=collect(name,x,z,w)
    W=1200
    img=Image.new('RGB',(W,W),'#f2f6ed')
    d=ImageDraw.Draw(img)
    font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',14)
    def p(a,b):return ((a-x+w)*W/(2*w),(b-z+w)*W/(2*w))
    def line(seq):return [p(*r)for r in seq]
    for k,ix,cls,g in geo:d.polygon(line(g),fill=['#bacfda','#bbb4d6','#e6e1c8'][cls],outline='#95a8b0')
    for n,id,k,i,fl,ring in sites:
        d.polygon(line(ring),fill='#e4b37c',outline='#653d34')
        a,b=np.mean(np.array(ring),axis=0)
        d.text(p(a,b),str(id),'#462516',font,anchor='mm')
    for ident,t,g in data:
        if 'building'in t and len(g)>2:d.line(line(g),'#966b43',1)
        if t.get('landuse')=='residential' and len(g)>1:d.line(line(g),'#5baf75',3)
        if 'highway'in t and len(g)>1:d.line(line(g),'#3f95bc' if t['highway'] in ('footway','path') else '#245d84',2)
        if 'barrier'in t:
            if len(g)>1:d.line(line(g),'#c7338b',3)
            else:d.ellipse([tuple(np.subtract(p(*g[0]),[4,4])),tuple(np.add(p(*g[0]),[4,4]))],'#c7338b')
    grid=10 if w<100 else 20
    for r in range(math.ceil(-w/grid)*grid,math.ceil(w/grid)*grid,grid):
        a,b=p(x+r,z+r)
        d.line([(a,0),(a,W)],'#bac2b9');d.line([(0,b),(W,b)],'#bac2b9')
        for pos in [43,W-30]:
            d.text((a+3,pos),str(x+r),'#384b3a',font);d.text((pos,b+3),str(z+r),'#384b3a',font)
    for n,a,b in pts:
        u,v=p(a,b);d.ellipse((u-6,v-6,u+6,v+6),'#ef442c');d.text((u+6,v+2),str(n),'#a50a12',font)
    if extra:
        for path in extra:d.line(line(path),'#561398',4)
    img.resize((870,870)).save(root/(name+'-plan.png'))
if __name__=='__main__':
    sheet('perla',-11125,1375,66)
    sheet('onbit',4960,-6700,133)
    sheet('gate8',2200,-2252,82)
    sheet('metro',-6738,-8264,53)
    sheet('bailey',-10140,-320,135)
    sheet('ricenz',-2199,-1193,84)
    sheet('maple',-8972,-976,93)
    sheet('helio',-696,567,130)
