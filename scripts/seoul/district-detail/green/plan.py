"""Local, pixel-free view of the field survey and of the proposed planting."""
import shapely as sh


def write_plan(out, road, walk, cross, pads, beds, path, run, report):
    region = sh.box(-17077,-10890,-16940,-10798)
    def line(points):
        return 'M'+' '.join(f'{a+17000:.2f},{b+10800:.2f}' for a,b in points)

    def draw(poly, key):
        paths = []
        for p in sh.get_parts(region.intersection(poly).simplify(.04)):
            if isinstance(p,sh.Polygon):
                paths.extend(line(loop.coords)+'Z' for loop in [p.exterior,*p.interiors])
        return f'<path class="{key}" fill-rule="evenodd" d="{"".join(paths)}"/>'

    def circle(x,z,r,key,text=''):
        return f'<circle class="{key}" cx="{x+17000:.2f}" cy="{z+10800:.2f}" r="{r:.2f}"><title>{text}</title></circle>'

    layers=[draw(road,'road'),draw(walk,'walk'),draw(sh.union_all([q for _,_,q in cross]),'cross'),
            draw(pads,'pad'),draw(sh.union_all(beds),'bed'),
            f'<path d="{line(path.coords)}" class="path"/>']
    for a,b,d,h in run['samples']:
        layers.append(circle(a,b,d*.5,'shrub'))
    for j,t in enumerate(report['street']):
        a,b = t['original']
        x,z = t['placed']
        r = t['span']/2
        label = f"은행 {j+1} · 높이 {t['height']}m · 폭 {t['span']}m · 이동 {t['moved']}m"
        layers.append(circle(x,z,r,'crown ginkgo',label))
        if t['moved']:
            layers.append(f'<path class="old" d="{line([(a,b),(x,z)])}"/>')
            layers.append(circle(a,b,.32,'old',f'기존 {a}, {b}'))
        layers.append(circle(x,z,.31,'stem',label))
    for j,t in enumerate(run['trunk']):
        a,b,h,d=run['pines'][j]
        label=f'소나무형 {j+1} · 높이 {h}m · 폭 {d}m'
        layers.append(circle(t['x'],t['z'],d/2,'crown pine',label))
        layers.append(circle(t['x'],t['z'],.3,'stem',label))
    for row in report['canopy']:
        layers.append(circle(row['x'],row['z'],row['r'],'canopy',f"기존 수관 자료 · 높이 {row['h']}m"))
    html = """<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>본서부병원앞 식생 대조</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1300px;background:#fbfcf8;font:16px/1.55 system-ui;color:#163638;padding:2vw}
h1{font-size:clamp(21px,3vw,35px);margin:0}header,form{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px}header{justify-content:space-between}
a{color:#20634f}button{border:1px solid #9aaca8;background:white;font:inherit;cursor:pointer;border-radius:5px;padding:.24em .68em}
button[aria-pressed=true]{background:#123731;color:white}input{accent-color:#184c41}label{cursor:pointer}
form{margin:14px 0}.road{fill:#a9bac1}.walk{fill:#fff}.cross{fill:#eef5fb}.pad{fill:#efb732}.bed{fill:#a6ce78;stroke:#395834;stroke-width:.1}
svg{display:block;width:100%;max-height:74vh;background:#e4e5df;border:1px solid #ccd5cf}
.shrub{fill:#438a36;fill-opacity:.58}.pine{fill:#006554;stroke:#006554}.ginkgo{fill:#5a9e20;stroke:#427324}
.crown{fill-opacity:.24;stroke-width:.15}.stem{fill:#143f27}.canopy{fill:none;stroke:#7849b6;stroke-width:.18;stroke-dasharray:.5 .3}.old{stroke:#ab3526;stroke-width:.18;fill:#f16d38}
.path{fill:none;stroke:#2364ac;stroke-width:.18;stroke-dasharray:.58 .33}.off{display:none}
text{font:1.72px system-ui;font-weight:600;fill:#31454a;pointer-events:none}
footer{font-size:.89em;color:#385953}b{font-variant-numeric:tabular-nums}p{margin:.55em 0}
</style>
<header><h1>본서부병원앞 · 식생 대조</h1><a href="audit.json">검사 결과 원문</a></header>
<p>응암로에서 남쪽을 보는 사진과 비교할 때는 북쪽이 위인 이 지도의 좌우가 뒤바뀝니다.</p>
<form>
<button type="button" id="all" aria-pressed="true">사거리 전체</button>
<button type="button" id="near" aria-pressed="false">교통섬 확대</button>
<label><input type="checkbox" value="crown" checked>은행·소나무 수관</label>
<label style="color:#9b3524"><input type="checkbox" value="old" checked>가로수 원좌표</label>
<label style="color:#673e98"><input type="checkbox" value="canopy">기존 수관 자료</label>
<label><input type="checkbox" value="shrub" checked>관목</label>
</form>
<svg viewBox="-77 -90 137 92" id="map" role="img" aria-label="HD 도로와 가로수 보정 위치 및 교통섬 식재 구역">
<g>""" + ''.join(layers) + """</g>
<text x="-14" y="-78" transform="rotate(5 -14 -78)">응암로</text>
<text x="-71" y="-20" transform="rotate(-15 -71 -20)">은평로</text>
<text x="-1" y="-33" transform="rotate(-12 -1 -33)">은평로</text>
<text x="4" y="-11" transform="rotate(-38 4 -11)">응암로</text>
<g transform="translate(-18 -37)"><text x="0" y="-1">5m</text><path d="M0 0h5" stroke="#183b3d" stroke-width=".22"/></g>
</svg>
<footer><p>황색은 점자블록 검토 범위, 파란 점선은 화단 사이의 통로 검사선입니다. 나무에 마우스를 올리면 수고와 수관 폭의 추정치를 볼 수 있습니다.</p>
<p>서울시 가로수 18건과 사진에서 추정한 소나무형 5그루, 화단 3곳을 표시했습니다. 관목 원은 잎이 차지할 범위입니다. 현장 개체 수와 다를 수 있습니다.</p></footer>
<script>
for(const el of document.querySelectorAll('input'))el.onchange=()=>document.querySelectorAll('.'+el.value).forEach(v=>v.classList.toggle('off',!el.checked));
for(const el of document.querySelectorAll('button'))el.onclick=()=>{
 document.querySelector('#map').setAttribute('viewBox',el.id==='near'?'-22 -41 46 38':'-77 -90 137 92');
 for(const b of document.querySelectorAll('button'))b.setAttribute('aria-pressed',b===el);
};
</script></html>"""
    tmp=out/'plan.html.tmp'
    tmp.write_text(html,encoding='utf8')
    tmp.replace(out/'plan.html')
