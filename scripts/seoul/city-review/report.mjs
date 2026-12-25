// Build a self-contained local index. Raw photographs stay in their source paths.
import fs from 'node:fs';
import {observations} from './observations.mjs';
import {views,references} from './views.mjs';
const root='refs/city-review/';
const load=(k,optional=false)=>optional&&!fs.existsSync(root+k+'.json')?null:JSON.parse(fs.readFileSync(root+k+'.json','utf8'));
const names={
helio:'헬리오시티 전경','helio-plan':'헬리오시티 상공','apt-apt':'리센츠 창호',apt:'리센츠와 한강','apt-plan':'리센츠 상공',
lotte:'롯데월드타워',exit8:'잠실역 출입구',gangdong:'고덕동 주거지',gwangjin:'건대입구 일대',sound:'경원선 방음벽',
junghwa:'중화역 상가',exit7:'중화역 출입구',road:'중화역 교차로',ddm:'청량리역 일대',seongbuk:'길음동 주거지',
nowon:'노원역 일대',dobong:'창동 일대',gangbuk:'수유역 일대',eunpyeong:'연신내역 일대',sdm:'신촌 일대',mapo:'홍대입구 일대',
gangseo:'마곡 일대',yangcheon:'목동 주거지',guro:'구로역 일대',geumcheon:'가산디지털단지',gwanak:'서울대입구역 일대',dongjak:'노량진 일대',
yeouido:'여의도 업무지구',transfer:'여의도 환승 구간',hannam:'한남대로',gwang:'광화문',city:'서울시청',post:'도심 우체통',bench:'도심 벤치',
'city-plan':'시청 앞 광장',nam1:'남산1호터널',bore1:'남산1호터널 안쪽',nam3:'남산3호터널',gangnam:'강남역',exit2:'강남역 출입구',paving:'강남역 노면',
b18:'양재역 B18',ramp:'양재지하차도 진입부',bore:'양재지하차도 안쪽','b18-plan':'양재역 상공',return:'리센츠 재방문',
'res-yard':'리센츠 마당','helio-yard':'헬리오시티 마당'};
const a=load('audit'),base=load('baseline/qa');
const mode=fs.existsSync(root+'dist/checks.json')?'dist':'final';
const results=load(mode+'/checks',true),runtime=load(mode+'/qa',true);
const available=new Set(runtime?.shots.map(s=>s.pose[0]));
const shots=[];
for(const [group,,,poses] of views)for(const [id] of poses){
  const ref=references[id];
  if(!available.has(id))continue;
  const old=base.shots.find(s=>s.pose[0]===id),current=runtime.shots.find(s=>s.pose[0]===id);
  if(!old)throw Error('Baseline in progress or incomplete at '+id);
  const name=names[id]||ref?.name+' · '+Math.round(ref.pan)+'°';
  if(!observations[id]||name.includes('undefined'))throw Error('Missing review '+id);
  shots.push({id,group,name,observation:observations[id],gu:a.poses[id],ref,pose:old.pose,prior:old.fps,fps:current.fps,
    distant:current.rebuild.horizon.shown,planted:current.rebuild.canopy.reduce((n,c)=>n+c.planted,0),
    survey:current.rebuild.survey,chunk:current.chunks});
}
const plans=load('plans');
const tiles=load('cells'),present=load('plan-counts');
const assets=load('assets',true);
const intersect=load('footprints');
const data={mode,shots,a,tiles,plans,present,sparsePlans:load('sparse-plans'),overlap:intersect.samples.map(s=>[s.i,s.j,s.overlapping,s.footprint,s.share,s.sparse]),coverage:intersect.summary,assets:assets?.files,results,joins:load('joins'),road:load('network-check'),low:load('low-cover')};
const layout=fs.readFileSync('scripts/seoul/city-review/viewer.html','utf8');
const page=layout.replace('/*DATA*/null',()=>JSON.stringify(data).replaceAll('<','\\u003c'));
fs.writeFileSync(root+'index.html',page);
console.log({mode,shots:shots.length,size:page.length});
