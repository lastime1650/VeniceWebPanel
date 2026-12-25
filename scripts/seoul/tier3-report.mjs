// Regenerate after the dev and production checks. No web server is needed to read the report.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {views} from './tier3-views.mjs';
const base='refs/tier3/';
const read=file=>JSON.parse(fs.readFileSync(base+file,'utf8'));
const assets=read('assets.json');
assert(!assets.missing.length && !assets.differ.length && !assets.streetErrors.length && assets.bundles.length);
function getRun(key){
  const r=read(key+'/qa.json');
  for (const k of ['errors','consoleErrors','missing'])assert.equal(r[k].length,0,key+' / '+k);
  return r.shots.map(s=>{
    const src=key+'/'+s.pose[0]+'.jpg';
    assert(fs.statSync(base+src).size>1000);
    assert.equal(s.life.created-s.life.disposed,s.batches);
    assert.equal(s.signal,'function');
    return {...s,src};
  });
}
const old=['baseline','original-alt'].flatMap(getRun),now=getRun('final'),prod=getRun('dist');
const names={
  han:'여의도 한강공원 · 한강 전경',shore:'여의도 · 수변 호안',bike:'여의도 · 자전거도로',
  seok:'석촌호수 · 동호',lake:'석촌호수 · 물가',plane:'잠실 · 양버즘나무',
  cheong:'청계천 · 상공',stream:'청계천 · 호안 계단',yang:'양재천 · 수변',path:'양재천 · 산책로',tan:'탄천 · 교량',bank:'탄천 · 제방',
  nam:'남산 · N서울타워',woods:'남산 · 숲',buk:'북한산 · 능선',rock:'북한산 · 암반',gwan:'관악산',um:'우면산',
  olympic:'올림픽대교',dongho:'동호대교',city:'서울시청',grove:'서울광장 · 가로수',gwang:'광화문',
  junghwa:'중화역',grate:'중화역 · 외벽과 겹친 은행나무 제거',gangnam:'강남역',zelkova:'강남역 · 느티나무 보호판',hannam:'한남대로',sign:'한남대로 · 표지판 시야',
  lotte:'롯데월드타워',yeouido:'여의도 · 파크원과 IFC',b18:'양재역 · SK허브프리모',return:'여의도 한강공원 · 재방문',
};
for(const r of [now,prod])assert.equal(r.length,33);
const match=(a,b)=>JSON.stringify(a.pose)===JSON.stringify(b.pose);
const rows=now.map((s,i)=>{
  const b=old.find(t=>match(t,s)),p=prod[i];
  assert(b && match(s,p),s.pose[0]);
  const key=s.pose[0];
  for(const shot of [b,s,p]){
    assert(shot.camera.every((x,j)=>Math.abs(x-s.camera[j])<.001),key+' camera');
    assert(shot.chunks>=25 && shot.fps>0);
  }
  assert(names[key] && !b.land.status && s.land.status && p.land.status);
  const [,x,z]=views.find(site=>site[3].some(item=>item[0]===key));
  const at=(37.5025-z/110574).toFixed(7)+','+(127.115+x/(111320*Math.cos(37.5025*Math.PI/180))).toFixed(7);
  return {key,at,name:names[key],camera:s.camera,samples:[b,s,p].map(({src,fps,calls,triangles,land})=>
    ({src,fps,calls,triangles,trees:land.trees,grates:land.zones.reduce((a,z)=>a+(z.grates??0),0),beds:land.zones.reduce((a,z)=>a+(z.beds??0),0),b1:land.zones.reduce((a,z)=>a+(z.b1??0),0)}))};
});
const median=values=>{const a=values.slice().sort((u,v)=>u-v);return a[Math.floor(a.length/2)]};
const summaries=[0,1,2].map(j=>{
  const sample=rows.map(r=>r.samples[j]),fps=sample.map(s=>s.fps);
  return {median:median(fps),lowest:rows[fps.indexOf(Math.min(...fps))].name,minimum:Math.min(...fps),
    extraCalls:median(sample.map((s,i)=>s.calls-rows[i].samples[0].calls))};
});
const life=prod.at(-1).iconLife;
const data={summaries,rows,life,assets};
fs.writeFileSync(base+'comparison.json',JSON.stringify(data,null,2));
console.log(summaries,life);
function viewer({rows,summaries,life,assets}){
  const el=id=>document.getElementById(id);
  const fmt=n=>n.toLocaleString('ko-KR'), fps=x=>x.toFixed(2);
  const pick=el('pick'), stage=el('stage'), mode=el('mode');
  const ids=rows.map(r=>r.key);
  rows.forEach((r,i)=>pick.add(new Option(String(i+1).padStart(2,'0')+'  '+r.name,r.key)));
  const set=n=>{el('split').value=n;stage.style.setProperty('--pos',n+'%')};
  el('split').oninput=e=>set(e.target.value);
  el('allOld').onclick=()=>set(100);
  el('half').onclick=()=>set(50);
  el('allNew').onclick=()=>set(0);
  let held=false;
  function drag(e){
    const rect=stage.getBoundingClientRect();
    set(Math.min(100,Math.max(0,Math.round(100*(e.clientX-rect.left)/rect.width))));
  }
  stage.onpointerdown=e=>{stage.setPointerCapture(e.pointerId);held=true;drag(e)};
  stage.onpointermove=e=>{if(held)drag(e)};
  stage.onlostpointercapture=stage.onpointercancel=stage.onpointerup=()=>held=false;
  function view(index){
    const i=(index+rows.length)%rows.length, r=rows[i];
    const j=+mode.value, [a]=r.samples,b=r.samples[j], sum=summaries[j];
    pick.selectedIndex=i;
    if(location.hash!=='#'+r.key)location.hash=r.key;
    el('old').src=el('beforeImg').href=a.src;el('new').src=el('afterImg').href=b.src;
    el('old').alt=r.name+' 변경 전';el('new').alt=r.name+' 변경 후';
    el('coords').textContent='X  '+r.camera[0].toFixed(2)+'     Y  '+r.camera[1].toFixed(2)+'     Z  '+r.camera[2].toFixed(2)+' m';
    el('scene').textContent=r.name;
    el('explore').href='http://localhost:'+(j===2?3847:5173)+'/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&at='+r.at;
    el('facts').innerHTML=[['렌더링 FPS',fps(a.fps),fps(b.fps)],['드로 콜',fmt(a.calls),fmt(b.calls)],['삼각형',fmt(a.triangles),fmt(b.triangles)],['보호판 / 화단','0 / 0',fmt(b.grates)+' / '+fmt(b.beds)]]
      .map(([label,v1,v2])=>'<div><small>'+label+'</small>'+v1+' <span>→</span> <b>'+v2+'</b></div>').join('');
    el('stats').textContent='33개 시점의 FPS 중앙값은 변경 전 '+fps(summaries[0].median)+', 변경 후 '+fps(sum.median)+'입니다. 변경 후 최저치는 '+sum.lowest+'에서 '+fps(sum.minimum)+' FPS였습니다. 같은 시점끼리 비교한 드로 콜 변화의 중앙값은 '+(sum.extraCalls>=0?'+':'')+sum.extraCalls+'회입니다.';
    el('summary').textContent=fmt(assets.files)+'개 배포 파일 일치  ·  거리 시설물 GLB '+assets.glbPairs+'쌍 일치  ·  페이지 및 콘솔 오류 0건';
    el('memory').textContent='이 시점 주변에 불러온 가로수 중 수종 정보가 있는 나무는 '+fmt(b.trees)+'그루입니다. 표지판 지주나 표지판 앞 시야와 겹친 후보 '+fmt(b.b1)+'그루는 배치에서 제외했습니다. 보호판과 화단 수는 불러온 구역 전체의 합계입니다.';
    document.querySelectorAll('tbody tr').forEach((tr,k)=>tr.classList.toggle('selected',i===k));
  }
  rows.forEach((r,i)=>{
    const tr=el('grid').insertRow();
    const btn=document.createElement('button');btn.textContent=r.name;
    btn.onclick=()=>{view(i);pick.focus();el('top').scrollIntoView()};
    tr.insertCell().appendChild(btn);
    for(const s of r.samples)tr.insertCell().textContent=fps(s.fps);
    tr.insertCell().textContent=fmt(r.samples[2].calls);
    tr.insertCell().textContent=fmt(r.samples[2].triangles);
  });
  pick.onchange=mode.onchange=()=>view(pick.selectedIndex);
  el('prev').onclick=()=>view(pick.selectedIndex-1);
  el('next').onclick=()=>view(pick.selectedIndex+1);
  document.querySelectorAll('[data-pose]').forEach(b=>b.onclick=()=>view(ids.indexOf(b.dataset.pose)));
  const hash=()=>view(ids.includes(location.hash.slice(1))?ids.indexOf(location.hash.slice(1)):ids.indexOf('stream'));
  window.onhashchange=hash;hash();
}
const html=`<!doctype html><html lang="ko"><head><meta charset="utf-8">
<title>서울 수변과 녹지 · 변경 전후 비교</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1150px;padding:2rem 3vw 5rem;background:#11171d;color:#ebf1f6;font:15px/1.65 "Malgun Gothic",sans-serif;font-variant-numeric:tabular-nums;word-break:keep-all}
h1,h2,p{margin:0}h1{letter-spacing:-.055em;font-size:clamp(24px,4vw,36px)}h2{font-size:20px;letter-spacing:-.04em}small,#coords{font:13px/1.7 Consolas,monospace;white-space:pre;color:#9eb1c2}article{margin-top:26px;border-top:1px solid #33414b;padding-top:18px}p{color:#b5c2cd;margin-top:8px}a,header small,b{color:#7fe1ca}a{text-underline-offset:4px}
nav,header,.row,#facts{display:flex;align-items:center;gap:10px;flex-wrap:wrap}header,.row,#facts{justify-content:space-between}nav{margin:16px 0}
button,select{font:inherit;cursor:pointer;background:#1e2a34;color:inherit;border:1px solid #384b59;border-radius:6px;padding:6px 11px}button:hover,select:hover,button:focus-visible{color:#98fce2;border-color:#70acaa}
#pick{flex:1;min-width:195px}#mode{margin-left:auto}#stage{margin:10px 0 0;--pos:50%;position:relative;aspect-ratio:1280/760;cursor:ew-resize;overflow:hidden;touch-action:pan-y;user-select:none;isolation:isolate;background:#24303a}
#stage img{position:absolute;width:100%;inset:0;pointer-events:none}#old{clip-path:inset(0 calc(100% - var(--pos)) 0 0)}#line{pointer-events:none;position:absolute;left:var(--pos);height:100%;width:2px;background:#fff;box-shadow:0 0 8px #0008}
#line:before{content:"↔";position:absolute;top:50%;transform:translate(-50%,-50%);background:#fff;color:#111;border-radius:100%;width:36px;height:36px;line-height:36px;font-size:23px;text-align:center;box-shadow:0 2px 10px #0004}
.tools{display:flex;gap:10px;align-items:center;margin:10px 0}input{width:0;flex:1;accent-color:#7fe1ca}#facts{padding:14px 0;border-bottom:1px solid #33414b;margin-bottom:12px}#facts small{display:block}#facts span{padding:0 .35em;color:#8c9cac}#facts div{font-size:16px}
table{width:100%;border-collapse:collapse;white-space:nowrap}th,td{padding:7px;border-bottom:1px solid #2b3841;text-align:right;font-size:14px}th{color:#adc1ca}th:first-child,td:first-child{text-align:left}td button{padding:1px 5px;background:transparent;border-color:transparent}.selected{background:#173532}.overflow{overflow:auto}
@media(max-width:670px){body{padding:1rem 12px 4rem}#facts div{width:48%;font-size:13px}nav,.tools{gap:5px}button,select{padding:6px;font-size:13px}header p{font-size:13px}#mode{margin-left:0}}
</style></head><body><header id="top"><div><small>SEOUL  /  TIER 3    2026.12.13</small><h1>서울 수변과 녹지</h1></div><p>수변 5곳 · 산 4곳 · 33개 시점</p></header>
<nav><button id="prev" aria-label="이전 시점">←</button><select id="pick" aria-label="촬영 시점"></select><button id="next" aria-label="다음 시점">→</button><select aria-label="변경 후 환경" id="mode"><option value="2">변경 후 · 배포본</option><option value="1">변경 후 · 개발 서버</option></select></nav>
<nav><button data-pose="han">한강</button><button data-pose="bike">자전거도로</button><button data-pose="seok">석촌호수</button><button data-pose="stream">청계천</button><button data-pose="yang">양재천</button><button data-pose="tan">탄천</button><button data-pose="nam">남산</button><button data-pose="buk">북한산</button><button data-pose="zelkova">가로수</button><button data-pose="olympic">올림픽대교</button><button data-pose="b18">양재역</button></nav>
<div class="row"><h2 id="scene"></h2><small id="coords"></small></div>
<div id="stage"><img id="new" draggable="false" alt="변경 후"><img id="old" draggable="false" alt="변경 전"><div id="line"></div></div>
<div class="tools"><button id="allOld">변경 전</button><input type="range" id="split" aria-label="변경 전 영역 비율" min="0" max="100" value="50"><button id="allNew">변경 후</button><button id="half">반씩 보기</button></div>
<div class="row"><p>사진을 드래그하면 왼쪽은 변경 전, 오른쪽은 변경 후 화면으로 보입니다.</p><a id="beforeImg" target="_blank">변경 전 원본</a><a id="afterImg" target="_blank">변경 후 원본</a><a id="explore" target="_blank" rel="noopener">이 주변을 3D로 열기 ↗</a></div>
<div id="facts"></div>
<p id="stats"></p>
<article><h2>검증 범위</h2><p id="summary"></p>
<p>수면은 5m 간격의 지형 자료에서 높이를 추정합니다. 물결과 시선 각도에 따라 달라지는 반사는 환경광과 하늘을 이용합니다. 호안 단면과 숲속 나무 배치는 지형, 수변 윤곽, 수관 밀도로 생성합니다.</p>
<p>Edge WebGL2 · 1280 × 760 · AMD Radeon Graphics · 흐린 날 · 신호 주기 9초 지점. 변경 전과 개발 서버, 배포본에서 카메라 좌표와 시선 목표를 맞췄습니다. 가로수 근접 촬영 두 곳의 변경 전 화면은 Tier 3을 끄고 재촬영했습니다.</p>
<p>실사 모드는 30 FPS 설정을 유지합니다. 각 시점에서 실제로 그린 22프레임 사이의 시간으로 측정해 일부 값이 30을 조금 넘을 수 있습니다.</p>
<p id="memory"></p></article>
<article><h2>가로수와 표지판</h2><p>서울시 가로수 위치정보 575개 타일에서 287,635건을 집계했습니다. 은행나무 99,049건, 양버즘나무 43,679건, 느티나무 40,126건, 왕벚나무 1,416건입니다. 벚나무류로만 기재된 31,550건은 별도로 분류했습니다.</p>
<p>정밀도로지도 시설물 571개 타일에서 B1 표지판 92,255건을 읽었습니다. 원자료 좌표에서 지주 또는 정면 18m 이내의 검사 범위와 겹친 가로수 후보는 29,686건이며 이 중 331건은 표지판과 가로수가 서로 다른 1km 타일에 있습니다. 도로, 건물, 정류장 등의 보정 전 수치이므로 실제 화면에서 제외한 수와 다릅니다. 나뭇잎과 모든 접근 방향의 가림 여부는 이 검사로 확인할 수 없습니다.</p>
<p>서울시 열린데이터광장 OA-23040 · 국토지리정보원 · © OpenStreetMap contributors · WRI &amp; Meta, Maxar imagery, CC BY 4.0</p></article>
<article><h2>시점별 측정값</h2><p>시점 이름을 누르면 해당 화면으로 이동합니다. 마지막 두 열은 배포본 기준입니다.</p>
<div class="overflow"><table><thead><tr><th>시점</th><th>기존 FPS</th><th>개발 FPS</th><th>배포 FPS</th><th>드로 콜</th><th>삼각형</th></tr></thead><tbody id="grid"></tbody></table></div></article>
<nav><a href="species.json">수종 집계</a> · <a href="dist/checks.json">시점별 식생·수변 검사</a> · <a href="sight.json">표지판 원자료 대조</a> · <a href="comparison.json">비교 데이터</a> · <a href="dist/qa.json">배포본 측정 기록</a> · <a href="assets.json">파일 대조 결과</a></nav><script>(${viewer.toString()})(${JSON.stringify(data)});</script></body></html>`;
fs.writeFileSync(base+'index.html',html);
