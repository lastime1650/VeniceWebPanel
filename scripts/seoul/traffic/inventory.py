"""Keep source IDs and corner cases out of public. EPSG 5186 -> WGS84 -> map."""
from ground import *
import math,collections as c,shapefile,pyproj,csv,openpyxl
from collections import Counter
assets=Path('data/seoul/src/seoul-open')
KX=111320*math.cos(math.radians(37.5025))
def ll(lon,lat):return (lon-127.115)*KX,(37.5025-lat)*110574
def shp(pattern):
    s=shapefile.Reader(str(next(assets.rglob(pattern))),encoding='cp949',encodingErrors='replace')
    xy=np.array([i.points[0] if i.points else [0,0] for i in s.iterShapes()])
    tx=pyproj.Transformer.from_crs(5186,4326,always_xy=True)
    x,z=ll(*tx.transform(*xy.T))
    for i,r in enumerate(s.iterRecords()):
        yield round(x[i],3),round(z[i],3),r
def polices():
    ss=[];stats={}
    for x,z,r in shp('A064_P.shp'):
        ss.append([x,z,r.MRK_NUM.strip(),r.RMK.strip(),r.VIEW_CDE,r.DRN_CDE,r.A062_MGRNU,r.MRK_MET_CD,r.A064_KND_C])
    save(work/'a064.json',ss)
    for k,i in [('codes',2),('remarks',3),('visible',4),('drn',5),('install',7),('size',8)]:
        a=Counter(s[i] for s in ss)
        stats[k]=dict(a.most_common(200))
        print(k,a.most_common(17))
    for k in ['224','221','218','219','326','322','132','324','428','303','331','329']:
        a=Counter(s[3]for s in ss if s[2]==k)
        print(k,a.most_common(5))
    save(ref/'a064-counts.json',stats)
    audio=[[x,z,r.VIEW_CDE,r.A062_MGRNU] for x,z,r in shp('A073*.shp')]
    save(work/'a073.json',audio)
    print('audio',len(audio),Counter(k[2] for k in audio))
    for f in assets.glob('*스마트폴*.xlsx'):
        d=openpyxl.load_workbook(f,read_only=True,data_only=True).active
        poles=[r[:10] for r in list(d.values)[2:] if r[2] and r[7] and r[8]]
        print('smart',len(poles),Counter(r[2] for r in poles).most_common(12),[r[4]for r in poles[:3]])
        save(work/'smart.json',[[*ll(float(r[8]),float(r[7])),str(r[2]),str(r[4])]for r in poles if str(r[7]).replace('.','',1).isdigit() and str(r[8]).replace('.','',1).isdigit()])
if __name__=='__main__':polices()
