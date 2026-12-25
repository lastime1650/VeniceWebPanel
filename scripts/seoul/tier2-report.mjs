// Regenerate after the dev and production checks. No web server is needed to read the report.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const base='refs/tier2/';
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
const old=['original-alt','original','baseline'].flatMap(getRun),now=getRun('final'),prod=getRun('dist');
const names={
  lake:'석촌호수 · 롯데월드타워',lotte:'잠실 · 저층부',lantern:'롯데월드타워 · 첨탑',mall:'롯데월드몰',
  city:'서울광장 · 시청과 도서관',library:'서울도서관 · 시계와 현관',wave:'서울시청 · 유리 외벽',
  gwang:'광화문 · 월대와 홍예',gate:'광화문 · 처마',sung:'숭례문',namsan:'남산 · N서울타워',ntop:'N서울타워 · 전망대',
  yeouido:'여의도 · 파크원과 IFC',parc:'파크원 · 타워 1과 2',ifc:'서울국제금융센터',gold:'63빌딩',assembly:'국회의사당',dome:'국회의사당 · 돔',
  coex:'삼성동 · 코엑스 일대',trade:'트레이드타워',gangnam:'강남역 · 업무 지구',ddp:'동대문디자인플라자',plaza:'DDP · 광장',
  olympic:'올림픽대교',cables:'올림픽대교 · 상판 시점',seongsu:'성수대교',banpo:'반포대교와 잠수교',
  hangang:'한강대교',dongho:'동호대교',yanghwa:'양화대교',wonhyo:'원효대교',mapo:'마포대교',
  junghwa:'중화역',hannam:'한남대로',b18:'양재역 · B18',return:'석촌호수 · 복귀'
};
for(const r of [now,prod])assert.equal(r.length,36);
const match=(a,b)=>JSON.stringify(a.pose)===JSON.stringify(b.pose);
const rows=now.map((s,i)=>{
  const b=old.find(t=>match(t,s)),p=prod[i];
  assert(b && match(s,p),s.pose[0]);
  const key=s.pose[0];
  for(const shot of [b,s,p]){
    assert(shot.camera.every((x,j)=>Math.abs(x-s.camera[j])<.001),key+' camera');
    assert(shot.chunks>=25 && shot.fps>0);
  }
  assert(names[key] && !b.models.length);
  return {key,name:names[key],camera:s.camera,samples:[b,s,p].map(({src,fps,calls,triangles,models})=>
    ({src,fps,calls,triangles,models}))};
});
const median=values=>{const a=values.slice().sort((u,v)=>u-v);return (a[17]+a[18])/2};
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
    el('facts').innerHTML=[['렌더링 FPS',fps(a.fps),fps(b.fps)],['드로 콜',fmt(a.calls),fmt(b.calls)],['삼각형',fmt(a.triangles),fmt(b.triangles)],['상세 / 원거리 모델','0 / 0',b.models.filter(m=>m.lod===0).length+' / '+b.models.filter(m=>m.lod===1).length]]
      .map(([label,v1,v2])=>'<div><small>'+label+'</small>'+v1+' <span>→</span> <b>'+v2+'</b></div>').join('');
    el('stats').textContent='36개 시점의 FPS 중앙값은 변경 전 '+fps(summaries[0].median)+', 변경 후 '+fps(sum.median)+'입니다. 변경 후 최저치는 '+sum.lowest+'에서 '+fps(sum.minimum)+' FPS였습니다. 같은 시점끼리 비교한 드로 콜 변화의 중앙값은 '+(sum.extraCalls>=0?'+':'')+sum.extraCalls+'회입니다.';
    el('summary').textContent=fmt(assets.files)+'개 배포 파일 일치  ·  거리 시설물 GLB '+assets.glbPairs+'쌍 일치  ·  페이지 및 콘솔 오류 0건';
    el('memory').textContent='배포본에서 석촌호수로 복귀하기까지 모델 '+life.created+'개를 불러오고 '+life.disposed+'개를 해제했습니다. 마지막에 남은 '+(life.created-life.disposed)+'개는 해당 위치에 표시하는 모델 수와 일치했습니다. 한 번의 순회로 장시간 사용 중 메모리 누수 여부를 판단할 수는 없습니다.';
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
  const hash=()=>view(ids.includes(location.hash.slice(1))?ids.indexOf(location.hash.slice(1)):4);
  window.onhashchange=hash;hash();
}
const html=`<!doctype html><html lang="ko"><head><meta charset="utf-8">
<title>서울 랜드마크와 한강 교량 · 변경 전후 비교</title><meta name="viewport" content="width=device-width, initial-scale=1">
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
</style></head><body><header id="top"><div><small>SEOUL  /  TIER 2    2026.12.13</small><h1>서울 랜드마크와 한강 교량</h1></div><p>건축 모델 21개 · 교량 8곳 · 36개 시점</p></header>
<nav><button id="prev" aria-label="이전 시점">←</button><select id="pick" aria-label="촬영 시점"></select><button id="next" aria-label="다음 시점">→</button><select aria-label="변경 후 환경" id="mode"><option value="2">변경 후 · 배포본</option><option value="1">변경 후 · 개발 서버</option></select></nav>
<nav><button data-pose="lake">잠실</button><button data-pose="city">서울광장</button><button data-pose="gwang">광화문</button><button data-pose="sung">숭례문</button><button data-pose="namsan">남산</button><button data-pose="yeouido">여의도</button><button data-pose="coex">삼성동</button><button data-pose="ddp">DDP</button><button data-pose="olympic">올림픽대교</button><button data-pose="seongsu">성수대교</button><button data-pose="b18">양재역</button></nav>
<div class="row"><h2 id="scene"></h2><small id="coords"></small></div>
<div id="stage"><img id="new" draggable="false" alt="변경 후"><img id="old" draggable="false" alt="변경 전"><div id="line"></div></div>
<div class="tools"><button id="allOld">변경 전</button><input type="range" id="split" aria-label="변경 전 영역 비율" min="0" max="100" value="50"><button id="allNew">변경 후</button><button id="half">반씩 보기</button></div>
<div class="row"><p>사진을 좌우로 드래그하면 왼쪽은 변경 전, 오른쪽은 변경 후 화면으로 보입니다.</p><a id="beforeImg" target="_blank">변경 전 원본</a><a id="afterImg" target="_blank">변경 후 원본</a></div>
<div id="facts"></div>
<p id="stats"></p><p>모델 수에는 화면 밖에서 대기하는 새 건물과 교량도 포함됩니다. 측정값은 해당 시점에서의 관찰 기록입니다.</p>
<article><h2>검증 범위</h2><p id="summary"></p>
<p>기존 건물 윤곽 25개에 모델 21개를 대응시켰습니다. 교량 8곳은 정밀 도로의 높이와 폭을 따라 주요 경간에 상부 구조를 더했습니다. 지붕과 창문, 재료, 교량의 세부 형상은 지도의 건물 윤곽과 공개 자료를 바탕으로 근사했습니다. 현장 실측과 사진 텍스처는 사용하지 않았습니다.</p>
<p>Edge WebGL2 · 1280 × 760 · AMD Radeon Graphics · 흐린 날 · 최고 품질 고정 · 신호 주기 9초 지점. 원본 촬영과 새 모델을 끈 재촬영 중 카메라·시선 목표가 일치하는 사진을 사용했습니다. 개발 서버와 배포본에서 양재역, 서울시청, 중화역, 잠실, 강남역, 여의도, 한남대로, 광화문을 포함해 순회했습니다.</p>
<p>실사 모드는 30 FPS 설정을 유지합니다. 각 시점에서 실제로 그린 22프레임 사이의 시간으로 측정해 일부 값이 30을 조금 넘을 수 있습니다.</p>
<p id="memory"></p></article>
<article><h2>형상 참고 자료</h2>
<p>롯데월드타워의 상층부와 시청의 굽은 외벽은 <a href="https://www.kpf.com/project/lotte-world-tower">KPF 설계 소개</a>와 <a href="https://english.seoul.go.kr/city-hall/overview-city-hall/4-tong-tong-tour/">서울시 청사 안내</a>를 참고했습니다. 광화문 홍예와 양화대교의 아치는 <a href="https://royal.khs.go.kr/user/board/R101020000_view_storyBoard.ajax?id=20231025073503888740&amp;siteCode=ROYAL">궁능유적본부의 광화문 설명</a>과 <a href="https://news.seoul.go.kr/citybuild/archives/207437">서울시 양화대교 개통 자료</a>를 참고했습니다.</p></article>
<article><h2>시점별 측정값</h2><p>시점 이름을 누르면 해당 화면으로 이동합니다. 마지막 두 열은 배포본 기준입니다.</p>
<div class="overflow"><table><thead><tr><th>시점</th><th>기존 FPS</th><th>개발 FPS</th><th>배포 FPS</th><th>드로 콜</th><th>삼각형</th></tr></thead><tbody id="grid"></tbody></table></div></article>
<nav><a href="models.json">GLB 검사 결과</a> · <a href="comparison.json">비교 데이터</a> · <a href="dist/qa.json">배포본 측정 기록</a> · <a href="assets.json">파일 대조 결과</a></nav><script>(${viewer.toString()})(${JSON.stringify(data)});</script></body></html>`;
fs.writeFileSync(base+'index.html',html);
