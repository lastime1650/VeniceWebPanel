"""Check independent correction views and the city street panel without
modifying the comparison baselines. Use saved projections, not file order."""
from pathlib import Path
from statistics import median
import math, json, sys, hashlib
from PIL import Image, ImageChops, ImageStat
root=Path('refs/residence')
city=root/'city'
def load(f):return json.loads(f.read_bytes())
def dump(f,r):
    tmp=f.with_suffix('.tmp')
    tmp.write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    tmp.replace(f)
def sample(path):
    with Image.open(path) as source:
        size=source.size
        v=source.convert('RGB').resize((384,228),Image.Resampling.BOX).crop((0,0,384,219))
        st=ImageStat.Stat(v.convert('L'))
        assert 6<st.mean[0]<248 and st.stddev[0]>5,(path,st.mean,st.stddev)
        return size,v
def diff(a,b):
    q=ImageChops.difference(a,b)
    gray=q.convert('L')
    return dict(avg=round(ImageStat.Stat(gray).mean[0],3),
        pct=round(100*sum(gray.histogram()[9:])/(gray.width*gray.height),2))
def check(folder,before,tag,expected):
    def shots(path):
        report=load(path/'qa.json')
        for name in ('missing','errors','consoleErrors'):assert not report[name],(name,report[name])
        rows={r['pose'][0]:r for r in report['shots']}
        assert len(rows)==len(expected)==len(report['shots'])
        assert set(rows)==set(expected)
        return rows
    sources=[before,folder/tag]+([folder/'final']if tag=='dist'else [])
    allshots=[shots(f) for f in sources]
    assert list(allshots[0])==list(allshots[1]),'Changed capture order between builds'
    if tag=='dist':assert list(allshots[2])==list(allshots[1])
    rows=[];samples=0;levelErr=0;delta=0
    for k,gu in expected.items():
        frames=[r[k]for r in allshots]
        photo=[]
        for i,f in enumerate(frames):
            assert f['pose']==frames[0]['pose'],k
            assert f['rebuild']['projection']==frames[0]['rebuild']['projection'],k
            delta=max(delta,math.dist(f['camera'],frames[0]['camera']))
            assert delta<.001,k
            file=sources[i]/(k+'.jpg')
            assert file.stat().st_size>12000,file
            size,pix=sample(file)
            assert size==((1400,860)if k.startswith('rv-')else (1280,760)),(size,k)
            photo.append(pix)
        s=frames[1]
        assert s['chunks']>=25,(k,s['chunks'])
        issue=s['residence']['levels']
        samples+=issue['seen']
        levelErr=max(levelErr,issue['max'])
        assert not issue['issues'],(k,issue)
        flags={a:b for a,b in s['counts'].items()if a in (
            'apartmentFrames','domesticSashes','sashTracks','portalHardware','openWalks','surveyedStairScreen')}
        survey=[n for n in s['residence']['names'] if 'observed-' in n]
        rows.append(dict(id=k,gu=gu,geometry=flags,planting=survey,fps=s['fps'],
            pixels=diff(*photo[:2]),development=diff(*photo[1:])if tag=='dist'else None))
    fps=[r['fps'] for r in rows]
    coverage={}
    for attr in sorted(set(k for r in rows for k in r['geometry'])):
        has=[r for r in rows if r['geometry'].get(attr,0)>0]
        districts=sorted(set(r['gu']for r in has if r['gu']))
        coverage[attr]=dict(frames=len(has),districts=districts)
    if folder==root:
        assert coverage['surveyedStairScreen']['frames']>0
        assert any(r['id'].startswith('rv-p053-')and r['geometry'].get('surveyedStairScreen') for r in rows)
    else:
        for n in (51,53):
            assert any(r['id'].startswith('rv-grove'+str(n)+'-')and 'estate-observed-turf-'+str(n) in r['planting']for r in rows),n
    stats=dict(tag=tag,views=len(rows),levelSamples=samples,maxErrorM=levelErr,cameraMax=delta,
        minFps=min(fps),medianFps=median(fps),maxFps=max(fps),geometry=coverage,
        order=hashlib.sha256('/'.join(allshots[1]).encode()).hexdigest(),
        maxDevDifference=max((r['development']['avg'] for r in rows),default=0) if tag=='dist'else None)
    print('views',stats['views'],'fps',stats['minFps'],stats['medianFps'],stats['maxFps'],
          'samples',samples,'camera',delta,'dev',stats['maxDevDifference'])
    print({k:(a['frames'],len(a['districts'])) for k,a in coverage.items()})
    return dict(stats=stats,rows=rows)
tag=sys.argv[1]
assert tag in ('final','dist')
extra={p[0]:s['gu']for s in load(city/'scenes.json') for p in s['poses']}
assert len(extra)==42
dump(city/tag/'checks.json',check(city,city/'baseline',tag,extra))
if '--scenes' not in sys.argv:
    panel={k:s.get('gu') for n in [70,71,72] for s in load(root/'baseline'/f'batch-{n}.json')['plan']['sites'] for k in s['poses']}
    assert len(panel)==170
    dump(city/tag/'panel.json',check(root,city/('previous' if tag=='dist' else 'previous-dev'),tag,panel))
