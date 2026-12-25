"""Static source-and-bearing viewer. Link only the local reference files."""
import json,math
from pathlib import Path
import pyproj
from shapely.geometry import MultiPoint

base=Path('refs/residence/city')
read=lambda k:json.loads((base/f'grove-{k}.json').read_text('utf8'))
report=read('survey-check')
shapes=read('survey')
K=111320*math.cos(math.radians(37.5025))
align=pyproj.Transformer.from_crs(4326,5179,always_xy=True)
def pixel(x,z):
    e,n=align.transform(127.115+x/K,37.5025-z/110574)
    return ((e-90112)/128%1*256,(1-(n-1192896)/128%1)*256)
text=['''<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>두 수간의 항공·거리뷰 대조</title>
<style>
body{font:16px/1.55 system-ui;margin:28px auto;padding:0 4vw;max-width:1380px;color:#deebea;background:#142025}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,410px),1fr));gap:14px}
h1,h2{margin:18px 0 4px}p{margin:5px 0 10px}svg{width:100%;background:#0a171d}
img{max-width:100%}figure{margin:0}a{color:#92cfff}
aside{display:flex;gap:18px;position:sticky;top:0;padding:10px;background:#243438;z-index:2}
#mute:checked~section g{display:none}
</style>
<h1>서울 단지 조경 · 수간 정합</h1>
<p>노란색은 거리뷰에서 읽은 수간이고 민트색은 현재 위치를 재투영한 선입니다. 이전 위치는 분홍색입니다. 고층 주동의 지붕과 짙은 그림자로 가려진 곳이 있어 항공만으로 개별 나무의 깊이와 높이를 확정할 수 없습니다.</p>
<input type="checkbox" id="mute"><label for="mute">표시를 숨기고 원자료 보기</label>　<a href="grove-review.md">작업 기록</a>
''']
names={'51':'중앙로6길 청구 101동 벽체 뒤','53':'동일로217길 서측 동 앞 초지'}
for key,status in report.items():
    text.append('<section><h2>'+key+' · '+names[key]+'</h2>')
    text.append(f'<p>추정 중심 이동 {status["shift"]:.3f}m · 확인된 초지 {status["visibleStrip"]:.2f}㎡ · 도로 여유 {status["clearance"]["HDroad"]:.2f}m</p><main>')
    f='../../satellite/rapid/13/'+status['satellite']
    assert (base/f).exists()
    original=status['source'];corrected=status['final']
    cx,cy=pixel(corrected['x'],corrected['z'])
    x0,y0=pixel(original['x'],original['z'])
    outline=list(MultiPoint(shapes[key]['vertices']).convex_hull.exterior.coords)
    points=' '.join('%.3f,%.3f'%pixel(x,z)for x,z in outline)
    X=max(0,min(160,cx-48));Y=max(0,min(196,cy-30))
    text.append(f'''<figure><svg viewBox="{X} {Y} 96 60">
<image width="256" height="256" href="{f}"/>
<g fill="none"><polygon points="{points}" stroke="#7cff74" fill="#48fe89" fill-opacity=".16" stroke-width=".28"/>
<circle cx="{x0}" cy="{y0}" r=".84" stroke="#ff4988" stroke-width=".4"/>
<circle cx="{cx}" cy="{cy}" r="{corrected['d']}" stroke="#41ffe6" stroke-width=".29"/>
<circle cx="{cx}" cy="{cy}" r=".44" fill="#41ffe6"/></g></svg>
<figcaption><a href="{f}">스마트서울맵 13단계</a> · L3 1m 격자에서 확인된 초지 범위</figcaption></figure>''')
    for side,m in status['photos'].items():
        ref='../../roadview/residence/'+m['image']
        assert (base/ref).exists()
        text.append(f'''<figure><svg viewBox="0 0 1400 860">
<image href="{ref}" width="1400" height="860"/><g opacity=".88">
<path d="M{m['observed']} 260v330" stroke="#ffe24e" stroke-width="8"/>
<path d="M{m['previous']} 310v310" stroke="#ff4988" stroke-width="3" stroke-dasharray="11 8"/>
<path d="M{m['current']} 235v380" stroke="#30ffe2" stroke-width="3"/></g></svg>
<figcaption><a href="{ref}">{side}°</a> · 판독 {m['observed']}px · 추정 {m['current']}px · 차이 {m['pxDelta']:+.2f}px</figcaption></figure>''')
    text.append('</main></section>')
text.append('<p>사진마다 다른 깊이로 삼각측량한 결과가 아닙니다. 각 장소에서 같은 카메라를 회전한 화면을 사용했습니다. 좌표는 L3 추정 중심까지의 수평 거리를 보존한 값입니다. <a href="grove-survey-check.json">지형·시설물 이격 전체 수치</a></p></html>')
target=base/'grove-survey.html'
tmp=target.with_suffix('.tmp')
tmp.write_text('\n'.join(text),'utf8');tmp.replace(target)
print('Verified two local aerial tiles and five bearing views')
