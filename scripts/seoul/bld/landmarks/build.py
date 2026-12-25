"""From workspace root run survey.mjs then this script. No runtime Python dependency."""
from civic import *
import sys,subprocess
catalog=json.loads(Path('refs/tier2/survey.json').read_text('utf8'))
meta=[];report={}
def emit(key,name,x,z,anchors,fn):
    cells=[];source=[]
    for ax,az in anchors:
        r=min(catalog,key=lambda a:(a['x']-ax)**2+(a['z']-az)**2)
        if hypot(r['x']-ax,r['z']-az)>.12:raise ValueError((key,'footprint changed, recheck survey'))
        f=r['f']
        cells.append([r['i'],r['j'],round(f[0]*20),round(f[1]*20),len(f)])
        source.append(r)
    f=[(a-x,b-z) for a,b in zip(source[0]['f'][::2],source[0]['f'][1::2])] if source else []
    f=list(Polygon(f).simplify(.4).exterior.coords)[:-1] if f else []
    levels=[];passages=[]
    for low in [False,True]:
        m=Model(low);fn(m,f)
        levels.append(m.export(key))
        if not low:
            u,v=cos(m.angle),sin(m.angle)
            for poly in m.profiles:
                passages.append([round(t,3) for a,b in poly for t in (x+u*a-v*b,z+v*a+u*b)])
    assert levels[1]['tris']<levels[0]['tris'],(key,levels)
    report[key]=levels
    meta.append(dict(key=key,name=name,x=x,z=z,source=cells,piers=passages,version=[s['hash'] for s in levels]))
    print(key,levels[0]['tris'],levels[1]['tris'],levels[0]['size'],flush=True)
def at(key,name,x,z,fn):emit(key,name,x,z,[(x,z)],fn)
def plain(fn):return lambda m,f:fn(m)
if '--bridges' not in sys.argv:
    emit('lotte','롯데월드타워',-1090.2,-1110.4,[(-1124.95,-1142.28)],plain(lotte))
    at('mall','롯데월드몰',-955.45,-1242,mall)
    at('city','서울특별시청',-12066.97,-7096.58,plain(hall))
    emit('library','서울도서관',-12107,-7053,[(-12107.72,-7063.4),(-12128.7,-7075.75)],plain(library))
    emit('gwang','광화문',-12202.4,-8131.5,[(-12192.87,-8131.97),(-12202.67,-8119.3),(-12224.07,-8131.57),(-12172.17,-8132.92)],plain(gate))
    emit('sung','숭례문',-12332,-6355,[(-12333.95,-6356)],lambda m,f:gate(m,False))
    emit('namsan','N서울타워',-11195.2,-5397.9,[(-11197.55,-5392.3)],plain(namsan))
    at('gold','63빌딩',-15434.6,-1917.15,plain(gold))
    at('goldbase','63스퀘어',-15478.65,-1890.43,lambda m,f:podium(m,f,17))
    at('parc1','파크원 타워1',-16584.45,-2671.35,lambda m,f:parc(m,333))
    at('parc2','파크원 타워2',-16525.1,-2717.25,lambda m,f:parc(m,256))
    at('one','One IFC',-16683.25,-2597.77,lambda m,f:ifc(m,f,185))
    at('two','Two IFC',-16788.85,-2510.12,lambda m,f:ifc(m,f,176))
    at('three','Three IFC',-16697.35,-2490.6,lambda m,f:ifc(m,f,284))
    at('assembly','국회의사당',-17737.53,-3250.55,plain(assembly))
    at('coex','코엑스',-4926.73,-1034.92,coex)
    at('trade','트레이드타워',-4763.55,-866.47,plain(trade))
    at('asem','아셈타워',-4874.55,-1163.9,lambda m,f:teheran(m,f,176))
    at('samsung','삼성전자 서초사옥',-7779.32,648.83,lambda m,f:teheran(m,f,199.3))
    at('tower','강남역 업무동',-7627.55,599.7,lambda m,f:teheran(m,f,143.3))
    at('ddp','동대문디자인플라자',-9302.4,-7140.55,plain(ddp))
    part='buildings'
else:
    from bridges import generate,axes,specs
    generate(emit)
    for item in meta:
        key=item['key']
        _,c,L,off,drift,hw,_=specs[key]
        item['axis']=[axes[key][2],off+c*drift,drift,hw,L]
    part='bridges'
Path('refs/tier2/'+part+'.json').write_text(json.dumps(report,indent=2),encoding='utf8')
encoded=json.dumps(meta,ensure_ascii=False,separators=(',',':'))
if part=='bridges':
    # Prepare the water mask before publishing the manifest. Requires the local Seoul API.
    subprocess.run(['node',str(Path(__file__).with_name('river.mjs')),'--stdin'],input=encoded.encode('utf8'),check=True)
else:
    (ROOT/(part+'.json')).write_text(encoded,encoding='utf8')
print(part,len(meta),'total bytes',sum(s['size'] for l in report.values() for s in l))
