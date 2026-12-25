"""Local, read-only diagnostic underlay. Earth imagery is never loaded by the game."""
from pathlib import Path
import math, json
import pyproj
import shapely as sh

base=Path('refs/residence')
reports=base/'city'
air=Path('refs/satellite/rapid/13')
read=lambda f:json.loads(f.read_text(encoding='utf8'))
rings=read(base/'court-soil.json')['rings']
source=read(reports/'grove-measure.json')
pilot=read(reports/'grove-pilot.json')
domains=sh.STRtree([sh.Polygon(r['outline']) for r in rings])
to_grid=pyproj.Transformer.from_crs(4326,5179,always_xy=True)
mx=111320*math.cos(math.radians(37.5025))
def coords(x,z):
    e,n=to_grid.transform(127.115+x/mx,37.5025-z/110574)
    return (e-90112,-n+1192896)
def location(x,z):
    return tuple(round(a,3)for a in coords(x,z))
def circle(x,z,r):
    # Preserve the 1:1 local ground scale by projecting the perimeter points,
    # including the small local EPSG:5179 grid convergence.
    return [location(x+r*math.cos(i*math.pi/8),z+r*math.sin(i*math.pi/8)) for i in range(16)]
frames=[]
for k,row in enumerate(rings):
    name=row['id']
    this={'name':name,'outline':[location(x,z)for x,z in row['outline']],
          'prior':[],'guarded':[],'trees':[location(*p[:2])for p in row['roots']]}
    for s,result in (('before',source['prior']),('first',pilot['guarded']),('after',source['guarded'])):
        r=result['perBed'][name]
        this[s]=[r['count'],round(100*r.get('fraction',0),1)]
    xs,ys=zip(*this['outline'])
    dx=max(xs)-min(xs);dy=max(ys)-min(ys)
    w=max(17,dx+5.6,(dy+5.6)*1.58)
    h=w/1.58
    left=(max(xs)+min(xs)-w)/2;top=(max(ys)+min(ys)-h)/2
    this['box']=[left,top,w,h]
    this['air']=[]
    for i in range(math.floor(left/128),math.floor((left+w)/128)+1):
        for j in range(math.floor(top/128),math.floor((top+h)/128)+1):
            tile=f'{i}_{-j-1}.png'
            if (air/tile).exists():this['air'].append([128*i,128*j,tile])
    assert this['air'],name
    frames.append(this)
for s in ('prior','guarded'):
    for t in read(reports/f'grove-{s}.json')['beds']:
        i=domains.nearest(sh.Point(t['x'],t['z']))
        frames[i][s].append(circle(t['x'],t['z'],.5*t['d']))
for f in frames:
    assert len(f['prior'])==f['before'][0]
    assert len(f['guarded'])==f['after'][0]
html="""<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>단지 조경 · 항공 대조</title>
<style>
body{margin:22px auto;max-width:1460px;padding:0 4vw;font:16px/1.55 system-ui;color:#ddede7;background:#111d22}
h1{font-size:1.7rem;margin:0}p{margin:6px 0 16px;color:#c2d1ce}
label,select,a{margin-right:18px;color:#d9f2e3}select{padding:6px;background:#213239}
main{display:grid;grid-template-columns:1fr 1fr;gap:13px}h2{font-size:1.04rem;margin:21px 0 7px}
svg{background:#27383c;width:100%}path{stroke-linejoin:round}small{color:#aac7c1}
@media(max-width:780px){main{grid-template-columns:1fr}}
</style>
<h1>서울 단지 화단 24곳</h1>
<p>항공과 등록 경계를 대조하는 평면도입니다. 저목 원은 보수적인 설계 반경입니다. 잎이 실제로 덮는 면적과 차이가 있습니다.</p>
<select aria-label="화단" id="site"></select>
<label><input id="ground" type="checkbox" checked>보관 항공</label>
<label><input id="shrubs" type="checkbox" checked>추정 저목</label>
<label><input id="trees" type="checkbox" checked>기존 수간</label>
<main id="view"></main>
<p id="metrics"></p>
<small>민트 선은 측량 단면에서 복원한 경계, 노란 점은 보존한 나무 중심입니다. 스마트서울맵 보관 항공과 촬영 시점이 다르며 공사 중인 단지, 수관 가림과 지붕의 기울어짐이 보입니다. 회색 영역은 항공 자료가 없는 구간입니다. 투영 기준은 EPSG:5179입니다.</small>
<p><a href="grove-review.md">근거와 한계</a><a href="grove-measure.json">이격 집계</a><a href="grove-contact.json">지면 접점</a></p>
<script>
const all=DATA_PLACEHOLDER;
const pick=id=>document.getElementById(id), site=pick('site');
site.innerHTML=all.map((r,i)=>'<option value="'+i+'">'+r.name+'</option>').join('');
site.value=all.findIndex(r=>r.name==='ricenz-slope');
const draw=()=>{
 const r=all[site.value], [x,y,w,h]=r.box;
 const path=a=>'M'+a.map(p=>p.join(',')).join('L')+'Z';
 pick('view').innerHTML=['prior','guarded'].map((k,j)=>{
  const title=j?'수정 후 · 시설물 검사 포함':'수정 전 · 원래 식재안';
  let svg='<svg viewBox="'+r.box.join(' ')+'">';
  if(pick('ground').checked)for(const [a,b,url]of r.air)
   svg+='<image x="'+a+'" y="'+b+'" width="128" height="128" href="../../satellite/rapid/13/'+url+'"/>';
  if(pick('shrubs').checked) for(const p of r[k])
   svg+='<path d="'+path(p)+'" fill="'+(j?'#78eb58':'#ffb44e')+'" fill-opacity=".56" stroke="#152819" stroke-width=".035"/>';
  svg+='<path fill="none" stroke="#58ffe4" d="'+path(r.outline)+'" stroke-width=".102"/>';
  if(pick('trees').checked)for(const [a,b]of r.trees)
    svg+='<circle cx="'+a+'" cy="'+b+'" r=".21" fill="#ffdf33" stroke="#201b13" stroke-width=".079"/>';
  const size=w<25?2:5;
  svg+='<path stroke="white" stroke-width=".14" d="M'+(x+.7)+','+(y+h-.69)+'h'+size+'"/>';
  svg+='<text x="'+(x+.7)+'" y="'+(y+h-.98)+'" font-size="'+(w*.021)+'" fill="white">'+size+'m</text></svg>';
  const result=j?r.after:r.before;
  return '<section><h2>'+title+'　'+result[0]+'주 · '+result[1]+'%</h2>'+svg+'</section>';
 }).join('');
 pick('metrics').textContent='화단 내부의 저목 외접원 합집합 비율　'+r.before[1]+'% → 중간 검수 '+r.first[1]+'% → 최종 '+r.after[1]+'%';
};
document.querySelectorAll('input,select').forEach(el=>el.onchange=draw); draw();
</script></html>"""
f=reports/'grove-overlay.html'
temp=f.with_suffix('.html.tmp')
temp.write_text(html.replace('DATA_PLACEHOLDER',json.dumps(frames,separators=(',',':'))),encoding='utf8')
temp.replace(f)
print('Local aerial overlays:',len(frames),'planters and',sum(len(q['guarded'])for q in frames),'estimated shrubs')
