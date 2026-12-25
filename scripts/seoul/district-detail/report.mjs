import fs from 'node:fs';
import assert from 'node:assert/strict';
import {station} from './station.mjs';
const root='refs/district-detail/';
const read=k=>JSON.parse(fs.readFileSync(root+k+'.json','utf8'));
const dist=process.argv[2]==='dist';
const tags=dist?['before','final','dist']:['before','final'];
const ids=['hospital','streets','seooreung','yeokchon','junction','tongil','jinheung','guide-69','guide-429','guide-64','guide-213','approach-02','approach-7','approach-10','approach-16'];
const approaches=Object.values(read('approaches'));
const med=a=>{const b=[...a].sort((x,y)=>x-y);return +((b[b.length>>1]+b[(b.length-1)>>1])*.5).toFixed(3)};
const high=a=>[...a].sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1];
const summary={},scenes=[],boundaries=read('boundaries-final'),signs=read('signs-final');
const err=[];
const check=(test,...name)=>{if(!test)err.push(name)};
function observed(site){
 const n=site.target.near.filter(t=>t[1]!=null);
 const groups=key=>n.filter(t=>t[0]===key).map(t=>t[1]);
 const plants=key=>groups('district-green/'+key).reduce((a,g)=>a+g.shrubs,0);
 const wires=n.filter(t=>t[0].startsWith('district-utility/')).map(([name,t])=>({name,posts:t.posts,lines:t.spans})).sort((a,b)=>a.name.localeCompare(b.name));
 return {corner:groups('district-corner/seooreung').flat().length,
  hospitalTrees:groups('district-green/hospital-tree').reduce((a,b)=>a+b,0),ngii:groups('bonseobu-survey').flat().sort((a,b)=>a-b),wires,
  pines:groups('district-green/pine').reduce((a,b)=>a+b,0),island:plants('bonseobu'),hedge:plants('seoreung')};
}
const notes={
  'approach-02':'영중로 · 등록 주소 부근의 골목에서 영등포로터리 접근로로 정정했습니다. 안내 방향과 차도 폭으로 추정한 지주입니다.',
  'approach-7':'세검정로9길 · 보도 경계가 없는 일방통행로에서 지주의 기초와 벽 사이 여유를 확인했습니다. 정확한 설치 위치는 미확인입니다.',
  'approach-10':'을지로 · 대림상가 앞의 설치 사진과 대조했습니다. 인접 골목에서 동쪽으로 향하는 간선도로로 옮겼습니다.',
  'approach-16':'오패산로 · 판면과 보도 쪽 건물 사이의 평면 간격을 대조했습니다. 전후 사진은 마지막 건물 간섭 보정 전과 후입니다.',
  hospital:'응암로·은평로 교차로입니다. 지주 위치, 판면 크기와 48초 신호 주기는 유지했습니다.',
  streets:'제보 사진의 카메라 위치는 추정값입니다. 상가 간판의 미확인 문구와 가려진 출입구는 추정해 기입하지 않았습니다.',
  seooreung:'최원호병원 앞 기존 66번 자료의 위치와 수평 방위입니다. 눈높이 2.55 m는 추정값이며 세로 화각은 80°입니다.',
  yeokchon:'설치 사진과 등록 문구가 일치하는 방향의 노선번호와 역촌역 명판, 관형 지지대를 대조했습니다.',
  junction:'서오릉로 양쪽 진입 방향입니다. 동일한 주소에 등록된 두 안내표지의 지주 위치는 현장 측량이 필요합니다.',
  tongil:'은평로에서 통일로로 접근하는 예고표지입니다. 설치 사진을 근거로 두 가로관과 수직 보강대를 적용했습니다.',
  jinheung:'진흥로의 전후 접근 방향입니다. 옛 설치 사진과 현재 등록 내용의 차이가 있어 방향과 목적지가 일치한 노선만 보강했습니다.'
};
for(const stage of tags){
 const stats=[],warnings=new Set(),district={};
 let pages=0,unready=0,footError=0,mismatch=0,detached=0;
 for(const id of ids){
  const a=read(stage+'/'+id),origin=read('before/'+id);
  assert.deepEqual(a.poses,origin.poses);assert.equal(a.views.length,origin.views.length);
  pages+=a.errors.length;check(!a.gate.pending,id,'program');
  a.warnings.forEach(t=>warnings.add(t));
  if(stage!=='before'){
   const hit=observed(a);district[id]=hit;
   if(id==='hospital'){
    check(hit.pines===5&&hit.island>0&&hit.ngii.length>=10,id,'district',hit);
    const g=a.target.guides.find(t=>t.id.endsWith('[응암로]-하-25'));
    check(g&&Math.abs(g.span.arm-6.1625)<.0001&&Math.abs(g.offset+4.0375)<.0001,id,'guide',g);
    check(a.views[0].marks.eungamSequence===1,id,'sequence plate');
   }
   if(id==='seooreung')check(hit.corner===3&&hit.hospitalTrees===5&&hit.ngii.includes(132579)&&hit.hedge>0&&hit.wires.some(t=>t.posts===4),id,'new block',hit);
   if(id.startsWith('approach-')){
    const r=approaches[Number(id.slice(9))-1];
    const g=a.target.guides.find(t=>t.id===r.id);
    check(g&&Math.hypot(g.position[0]-r.px,g.position[2]-r.pz)<.002&&Math.abs(g.span.arm-r.arm)<.002,id,'projected guide',g?.id);
   }
   if(stage==='dist'){
    const dev=read('final/'+id);
    check(JSON.stringify(observed(dev))===JSON.stringify(hit),id,'different groups');
    for(const g of a.target.guides){
     const v=dev.target.guides.find(t=>t.id===g.id);
     check(v&&Math.abs(v.offset-g.offset)<.0001&&Math.abs(v.w-g.w)<.0001,id,'different guide',g.id);
    }
   }
  }
  for(const [j,t]of a.views.entries()){
   const key=id+'-'+j;
   const png=fs.readFileSync(root+stage+'/'+key+'.png');
   const w=id==='seooreung'?1400:1280,h=id==='seooreung'?860:760;
   check(png.byteLength>16000&&png.readUInt32BE(16)===w&&png.readUInt32BE(20)===h,key,'image');
   if(t.camera.some((v,k)=>Math.abs(v-origin.views[j].camera[k])>.00001))mismatch++;
   const m=t.marks;
   unready+=t.photo.unready;footError=Math.max(footError,m.footError||0);
   detached+=(m.unattached||0)+(m.noBase||0)+(m.invalid||0);
   check(t.ms>0&&t.calls>0&&t.heap>0&&!m.missing&&t.photo.groups>0,key,'metrics');
   check((m.plate||0)+(m.eungamSequence||0)===(m.plates||0),key,'plate count');
   stats.push(t);
   if(stage==='before'){
    const label=a.labels[j][1];
    scenes.push({key,id,label:label.replace(/^.*?\[(.+?)\]-(.*)$/,'$1 · $2'),url:station(a.poses[j],t.camera[7]),
     note:notes[id]||'서울 다른 지역의 안내표지 회귀 검수입니다. '+label});
   }
  }
 }
 const values=k=>stats.map(t=>t[k]);
 const warn=[...warnings].filter(w=>!w.startsWith('THREE.WebGLProgram: Program Info Log:'));
 summary[stage]={views:stats.length,ms:med(values('ms')),p95:high(values('ms')),calls:med(values('calls')),heap:med(values('heap')),
  pageErrors:pages,mismatch,unready,footError,detached,shaderLogs:warnings.size-warn.length,warn,district};
 check(stats.length===44&&!pages&&!mismatch&&!unready&&!detached&&footError<.001,stage,'checks');
 check(!warn.some(t=>t.startsWith('Seoul traffic')||t.includes('traffic photo')),stage,'model warning');
 console.log(stage,JSON.stringify({...summary[stage],district:undefined,warn:warn.map(s=>s.slice(0,95))}).slice(0,508));
}
const walks={};
for(const tag of tags.slice(1)){
 const w=read('walk-'+tag);
 walks[tag]={points:w.points,trapped:w.trapped?.length,interior:w.interior,contacts:w.contacts.length,blocked:w.blocked.length,poseError:w.poseError};
 check(w.interior>600&&!w.trapped.length&&!w.errors.length&&!w.contacts.length&&!w.blocked.length&&w.poseError<.001,tag,'walking');
}
const coverage=read('clearance');
const checked=coverage.records.filter(t=>t.after?.[0]===0);
check(coverage.all.total===572&&checked.length===0&&coverage.all.after===0,'building overlap');
check(signs.records.length===572&&approaches.length===21&&!boundaries.summary.new_arm.over&&!boundaries.summary.new_face.over,'sign inventory');
const out={summary,scenes,walks,issues:err,building:coverage.all,boundary:boundaries.summary,skipped:signs.trace};
fs.writeFileSync(root+(dist?'verification':'dev')+'.json',JSON.stringify(out,null,2));
if(err.length){console.log(err.slice(0,6));process.exitCode=1}
else if(dist){
 const html=fs.readFileSync('scripts/seoul/district-detail/viewer.html','utf8').replace('__DATA__',()=>JSON.stringify({scenes}).replaceAll('<','\\u003c'));
 fs.writeFileSync(root+'index.html',html);
}
