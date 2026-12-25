// Regenerate after the dev and production checks. No web server is needed to read the report.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {views} from './tier4-views.mjs';
const base='refs/tier4/';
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
const old=['original-signs','original-deck','original-detail','original-more','original-alt','baseline'].flatMap(getRun),now=getRun('final'),prod=getRun('dist');
const names={
  signs:'종로5가역 · 3·4번 출구 표지',deck:'월곡역 · 고가도로 상판',
  gangnam:'강남역 일대',exit2:'강남역 1번 출구',side:'강남역 · 유리 캐노피',paving:'강남대로 · 점형과 선형 점자블록',
  drain:'강남대로 · 빗물받이와 맨홀',paint:'강남대로 · 정지선과 차선',
  exit1:'종로3가역 14번 출구',steps:'종로3가역 · 계단과 난간',exit3:'동대입구역 6번 출구',exit4:'명동역 1번 출구',
  exit5:'서대문역 4번 출구',exit6:'녹사평역 2번 출구',junghwa:'중화역 일대',exit7:'중화역 4번 출구',road:'중화역 · 횡단보도',
  lotte:'롯데월드타워',exit8:'잠실역 10번 출구',exit9:'언주역 2번 출구',city:'서울시청',open:'시청역 5번 출구',
  post:'시청 일대 · 우체통',bench:'시청 일대 · 벤치',bin:'시청 일대 · 쓰레기통',gwang:'광화문',yeouido:'여의도',
  transfer:'여의도역 1번 출구',hannam:'한남대로',nam1:'남산1호터널 · 진입로',bore1:'남산1호터널 · 조명과 차선',
  nam2:'남산2호터널 · 양방향 입구',nam3:'남산3호터널 · 차로 신호',sound:'간선도로 · 투명 방음벽',power:'한전 지상 전력함',
  b18:'양재역 · SK허브프리모',ramp:'양재지하차도 · 진입로',bore:'양재지하차도 · 내부',return:'강남역 1번 출구 · 재방문'

};
for(const r of [now,prod])assert.equal(r.length,views.reduce((n,q)=>n+q[3].length,0));
const match=(a,b)=>JSON.stringify(a.pose)===JSON.stringify(b.pose);
const rows=now.map((s,i)=>{
  const b=old.find(t=>match(t,s)),p=prod[i];
  assert(b && match(s,p),s.pose[0]);
  const key=s.pose[0];
  for(const shot of [b,s,p]){
    assert(shot.camera.every((x,j)=>Math.abs(x-s.camera[j])<.001),key+' camera');
    assert(shot.chunks>=25 && shot.fps>0);
  }
  assert(names[key] && !b.infra.status && s.infra.status && p.infra.status);
  assert.deepEqual(s.infra.status,p.infra.status,key+' infrastructure');
  const [,x,,z]=s.pose;
  const at=(37.5025-z/110574).toFixed(7)+','+(127.115+x/(111320*Math.cos(37.5025*Math.PI/180))).toFixed(7);
  return {key,at,name:names[key],camera:s.camera,samples:[b,s,p].map(({src,fps,calls,triangles,infra})=>
    ({src,fps,calls,triangles,...infra.status,bars:infra.counts['hd-tactile-guidance']??0}))};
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
    pick.selectedIndex=i;document.querySelectorAll('[data-pose]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.pose===r.key)));
    if(location.hash!=='#'+r.key)location.hash=r.key;
    el('old').src=el('beforeImg').href=a.src;el('new').src=el('afterImg').href=b.src;
    el('old').alt=r.name+' 변경 전';el('new').alt=r.name+' 변경 후';
    el('coords').textContent='X  '+r.camera[0].toFixed(2)+'     Y  '+r.camera[1].toFixed(2)+'     Z  '+r.camera[2].toFixed(2)+' m';
    el('scene').textContent=r.name;
    el('explore').href='http://localhost:'+(j===2?3847:5173)+'/maplab/?light=replica&photoreal=1&weather=overcast&flare=0&at='+r.at;
    el('facts').innerHTML=[['렌더링 FPS',fps(a.fps),fps(b.fps)],['드로 콜',fmt(a.calls),fmt(b.calls)],['삼각형',fmt(a.triangles),fmt(b.triangles)],['출입구 표지 / 계단','0 / 0',fmt(b.signs)+' / '+fmt(b.models)]]
      .map(([label,v1,v2])=>'<div><small>'+label+'</small>'+v1+' <span>→</span> <b>'+v2+'</b></div>').join('');
    el('stats').textContent=rows.length+'개 시점의 FPS 중앙값은 변경 전 '+fps(summaries[0].median)+', 변경 후 '+fps(sum.median)+'입니다. 변경 후 최저치는 '+sum.lowest+'에서 '+fps(sum.minimum)+' FPS였습니다. 같은 시점끼리 비교한 드로 콜 변화의 중앙값은 '+(sum.extraCalls>=0?'+':'')+sum.extraCalls+'회입니다.';
    el('summary').textContent=fmt(assets.files)+'개 배포 파일 일치  ·  거리 시설물 GLB '+assets.glbPairs+'쌍 일치  ·  페이지 및 콘솔 오류 0건';
    el('memory').textContent='이 장면의 '+b.cells+'개 청크에는 터널 입구 '+b.portals+'곳, 지하차도 입구 '+b.under+'곳, 방음벽 '+b.screens+'구간, 거리 시설물 '+b.fixtures+'개, 선형 점자블록 '+b.bars+'구간을 불러왔습니다. 화면 밖의 인접 구역도 포함합니다.';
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
  const hash=()=>view(ids.includes(location.hash.slice(1))?ids.indexOf(location.hash.slice(1)):ids.indexOf('exit2'));
  window.onhashchange=hash;hash();
}
const html=`<!doctype html><html lang="ko"><head><meta charset="utf-8">
<title>서울 지하철과 거리 시설물 · 변경 전후 비교</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1150px;padding:2rem 3vw 5rem;background:#11171d;color:#ebf1f6;font:15px/1.65 "Malgun Gothic",sans-serif;font-variant-numeric:tabular-nums;word-break:keep-all}
h1,h2,p{margin:0}h1{letter-spacing:-.055em;font-size:clamp(24px,4vw,36px)}h2{font-size:20px;letter-spacing:-.04em}small,#coords{font:13px/1.7 Consolas,monospace;white-space:pre;color:#9eb1c2}article{margin-top:26px;border-top:1px solid #33414b;padding-top:18px}p{color:#b5c2cd;margin-top:8px}a,header small,b{color:#7fe1ca}a{text-underline-offset:4px}
nav,header,.row,#facts{display:flex;align-items:center;gap:10px;flex-wrap:wrap}header,.row,#facts{justify-content:space-between}nav{margin:16px 0}button[data-pose]{font-size:14px;padding:6px 9px}button[data-pose][aria-pressed=true]{background:#184442;color:#a0f8e4;border-color:#589792}
button,select{font:inherit;cursor:pointer;background:#1e2a34;color:inherit;border:1px solid #384b59;border-radius:6px;padding:6px 11px}button:hover,select:hover,button:focus-visible{color:#98fce2;border-color:#70acaa}
#pick{flex:1;min-width:195px}#mode{margin-left:auto}#stage{margin:10px 0 0;--pos:28%;position:relative;aspect-ratio:1280/760;cursor:ew-resize;overflow:hidden;touch-action:pan-y;user-select:none;isolation:isolate;background:#24303a}
#stage img{position:absolute;width:100%;inset:0;pointer-events:none}#old{clip-path:inset(0 calc(100% - var(--pos)) 0 0)}#line{pointer-events:none;position:absolute;left:var(--pos);height:100%;width:2px;background:#fff;box-shadow:0 0 8px #0008}
#line:before{content:"↔";position:absolute;top:50%;transform:translate(-50%,-50%);background:#fff;color:#111;border-radius:100%;width:36px;height:36px;line-height:36px;font-size:23px;text-align:center;box-shadow:0 2px 10px #0004}
.tools{display:flex;gap:10px;align-items:center;margin:10px 0}input{width:0;flex:1;accent-color:#7fe1ca}#facts{padding:14px 0;border-bottom:1px solid #33414b;margin-bottom:12px}#facts small{display:block}#facts span{padding:0 .35em;color:#8c9cac}#facts div{font-size:16px}
table{width:100%;border-collapse:collapse;white-space:nowrap}th,td{padding:7px;border-bottom:1px solid #2b3841;text-align:right;font-size:14px}th{color:#adc1ca}th:first-child,td:first-child{text-align:left}td button{padding:1px 5px;background:transparent;border-color:transparent}.selected{background:#173532}.overflow{overflow:auto}
@media(max-width:670px){body{padding:1rem 12px 4rem}#facts div{width:48%;font-size:13px}nav,.tools{gap:5px}button,select{padding:6px;font-size:13px}header p{font-size:13px}#mode{margin-left:0}}
</style></head><body><header id="top"><div><small>SEOUL  /  TIER 4    2026.12.13</small><h1>서울 지하철과 거리 시설물</h1></div><p>1~9호선 · 8대 거점 · ${rows.length}개 시점</p></header>
<nav><button id="prev" aria-label="이전 시점">←</button><select id="pick" aria-label="촬영 시점"></select><button id="next" aria-label="다음 시점">→</button><select aria-label="변경 후 환경" id="mode"><option value="2">변경 후 · 배포본</option><option value="1">변경 후 · 개발 서버</option></select></nav>
<nav><button data-pose="exit2">강남역</button><button data-pose="steps">계단</button><button data-pose="signs">출구 표지</button><button data-pose="nam1">남산터널</button><button data-pose="ramp">양재지하차도</button><button data-pose="sound">방음벽</button><button data-pose="paving">점자블록</button><button data-pose="drain">빗물받이</button><button data-pose="paint">정지선</button><button data-pose="post">우체통</button><button data-pose="bench">벤치</button><button data-pose="bin">쓰레기통</button><button data-pose="power">전력함</button></nav>
<div class="row"><h2 id="scene"></h2><small id="coords"></small></div>
<div id="stage"><img id="new" draggable="false" alt="변경 후"><img id="old" draggable="false" alt="변경 전"><div id="line"></div></div>
<div class="tools"><button id="allOld">변경 전</button><input type="range" id="split" aria-label="변경 전 영역 비율" min="0" max="100" value="28"><button id="allNew">변경 후</button><button id="half">반씩 보기</button></div>
<div class="row"><p>사진을 드래그하면 왼쪽은 변경 전, 오른쪽은 변경 후 화면으로 보입니다.</p><a id="beforeImg" target="_blank">변경 전 원본</a><a id="afterImg" target="_blank">변경 후 원본</a><a id="explore" target="_blank" rel="noopener">이 주변을 3D로 열기 ↗</a></div>
<div id="facts"></div>
<p id="stats"></p>
<article><h2>검증 범위</h2><p id="summary"></p>
<p>서울 지하철 1~9호선 출입구 1,570곳 중 1,463곳에 계단이나 에스컬레이터를 배치했습니다. 건물·도로 등과 간격이 부족한 107곳은 번호 표지만 두고, 표지 자리도 확보하기 어려운 후보 93곳은 제외했습니다. 각 출입구의 위치는 원본 지도 좌표에서 중앙값 0.78m, 최대 11.98m 이동했습니다. 시설별 폭과 방향, 재질 자료가 없을 때는 주변 지형과 표준형을 따랐습니다.</p>
<p>Edge WebGL2 · 1280 × 760 · AMD Radeon Graphics · 흐린 날 · 신호 주기 9초 지점. 변경 전과 개발 서버, 배포본에서 카메라 좌표와 시선 목표를 맞췄습니다. 기존 화면은 변경 전 촬영분과 Tier 4를 끄고 같은 좌표에서 재촬영한 장면으로 구성했습니다.</p>
<p>실사 모드는 30 FPS 설정을 유지합니다. 각 시점에서 실제로 그린 22프레임 사이의 시간으로 측정해 일부 값이 30을 조금 넘을 수 있습니다.</p>
<p id="memory"></p></article>
<article><h2>데이터와 모델의 범위</h2><p>서울시 지하철역 연계 지하도 공간정보, 서울교통공사의 <a href="https://data.seoul.go.kr/dataList/OA-22449/F/1/datasetView.do">캐노피</a>와 <a href="https://data.seoul.go.kr/dataList/OA-22486/F/1/datasetView.do">에스컬레이터</a>, <a href="https://data.seoul.go.kr/dataList/OA-22443/F/1/datasetView.do">9호선 자료</a>를 지도상의 역명과 출구번호에 대조했습니다. 907곳에 지붕을, 419곳에 에스컬레이터를 표현했습니다.</p>
<p>터널 44개의 진입부 132곳과 양재지하차도 양쪽 입구, 방음벽 58개 선형의 315개 구간을 반영했습니다. 터널 내부는 입구에 이어지는 구간만 모델링했고, 차로 신호는 통행 방향을 고정 표시합니다. 시설물은 벤치 2,366개, 쓰레기통 226개, 우체통 38개, 지상 전력함 1개입니다. 배수 시설과 타이어 자국은 도로 형상에 맞춰 생성했습니다.</p>
<p>서울시 열린데이터광장 · 서울교통공사 · 국토지리정보원 · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors, ODbL</a> · WRI &amp; Meta, Maxar imagery, CC BY 4.0</p></article>
<article><h2>시점별 측정값</h2><p>시점 이름을 누르면 해당 화면으로 이동합니다. 마지막 두 열은 배포본 기준입니다.</p>
<div class="overflow"><table><thead><tr><th>시점</th><th>기존 FPS</th><th>개발 FPS</th><th>배포 FPS</th><th>드로 콜</th><th>삼각형</th></tr></thead><tbody id="grid"></tbody></table></div></article>
<nav><a href="coverage.json">시설물 집계</a> · <a href="placement.json">배치 검사</a> · <a href="dist/checks.json">시점별 검사</a> · <a href="pixel-check.json">개발·배포 이미지 차이</a> · <a href="comparison.json">비교 데이터</a> · <a href="dist/qa.json">배포본 측정 기록</a> · <a href="assets.json">파일 대조 결과</a></nav><script>(${viewer.toString()})(${JSON.stringify(data)});</script></body></html>`;
fs.writeFileSync(base+'index.html',html);
