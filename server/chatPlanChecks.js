// Closed, size-bounded schedule checks. Each reader declines ambiguous or
// unsupported inputs. Abstaining is never a positive certification of an answer.
const unique=a=>new Set(a).size===a.length;
const add=a=>a.reduce((x,y)=>x+y,0);
function outages({q,lines,has,verify}){
  if(!has('down','peak','windows','outages')||!/끝은 미포함|끝 제외/.test(q)||!/경계.*합친/.test(q))return;
  const spec=lines.find(x=>/장애\s*\[\[/.test(x))?.match(/(\[\[[\d, \[\]]+\]\])$/)?.[1];
  const count=q.match(/장애\s*(\d+)개/);
  if(!spec||!count)return;
  let intervals;
  try{intervals=JSON.parse(spec)}catch{return}
  const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isSafeInteger)&&p[0]>=0&&p[0]<p[1];
  if(intervals.length!==+count[1]||intervals.length>150||!intervals.every(valid))return;
  const excluded=[...q.matchAll(/(\d+)\s*~\s*(\d+)분/g)].map(([,l,r])=>[+l,+r]);
  if(!excluded.every(valid)||excluded.length>20||excluded.length&&!/유지보수.*제외/.test(q))return;
  const edges=[...new Set([...intervals,...excluded].flat())].sort((a,b)=>a-b);
  const spans=[];
  for(let i=1;i<edges.length;i++){
    const a=edges[i-1],b=edges[i],covers=([start,end])=>start<=a&&end>=b;
    if(!excluded.some(covers))spans.push({a,b,n:intervals.filter(covers).length});
  }
  const peak=Math.max(0,...spans.map(s=>s.n));
  function union(min){
    const out=[];
    for(const {a,b,n} of spans)if(n>=min){
      if(out.at(-1)?.[1]===a)out.at(-1)[1]=b;else out.push([a,b]);
    }
    return out;
  }
  if(!peak)return;
  verify('peak',peak);verify('windows',union(peak));verify('outages',union(1));
  verify('down',add(union(1).map(([a,b])=>b-a)));
  if(/두 개 이상 동시/.test(q))verify('multi',add(union(2).map(([a,b])=>b-a)));
}

function meeting({q,v,has,verify,fail}){
  if(!has('utc')||!/시작.*UTC|UTC.*시작/.test(q)||!Array.isArray(v.utc)||!v.utc.length)return;
  const day=q.match(/(\d{1,2})월\s*(\d{1,2})일 UTC/),duration=q.match(/(\d{1,3})분 회의/);
  if(!day||!duration||!/고정/.test(q)||!/MM-DD HH:MM/.test(q))return;
  if(!v.utc.every(s=>typeof s==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)))return fail('UTC 시각이 HH:MM 형식과 다릅니다.');
  if(!unique(v.utc)||/오름차순/.test(q)&&v.utc.some((s,i)=>i&&s<v.utc[i-1]))return fail('UTC 시작 시각에 중복 또는 정렬 오류가 있습니다.');
  const date=Date.UTC(2000,+day[1]-1,+day[2]);
  for(const [,k,which,zone] of q.matchAll(/([a-z]\w*)\(가장 (늦은|이른) 회의(?:의)?\s+([가-힣]+)\s*시작·끝/g)){
    const z=q.match(new RegExp(zone+'\\(UTC([+-]\\d{1,2})\\)'));
    if(!z)continue;
    const [h,m]=(which==='이른'?v.utc[0]:v.utc.at(-1)).split(':').map(Number);
    const times=[0,+duration[1]].map(d=>new Date(date+((h+Number(z[1]))*60+m+d)*60000).toISOString().slice(5,16).replace('T',' '));
    if(!times.some(t=>/^0[23]-(?:29|01)/.test(t)))verify(k,times);
  }
}

function critical({q,lines,has,verify}){
  if(!has('paths','minutes')||!/선행/.test(q)||!/동시 실행 제한 없음/.test(q)||!/시작 0분/.test(q))return;
  const src=lines.filter(s=>/^[A-Z]\(\d+,/.test(s));
  if(src.length!==1)return;
  if(!/^[A-Z]\([1-9]\d{0,4},(?:[A-Z]+|-)\)(?:\s+[A-Z]\([1-9]\d{0,4},(?:[A-Z]+|-)\))*$/.test(src[0]))return;
  const nodes=[...src[0].matchAll(/([A-Z])\((\d+),([A-Z]+|-)\)/g)].map(([,k,n,deps])=>({k,n:+n,p:deps==='-'?[]:[...deps]}));
  if(nodes.length>12||!unique(nodes.map(t=>t.k))||nodes.some(t=>!unique(t.p)))return;
  function solve(changed,inc=0){
    const done=new Map();
    for(let i=0;i<nodes.length;i++)for(const {k,n,p} of nodes){
      if(done.has(k)||!p.every(x=>done.has(x)))continue;
      const start=Math.max(0,...p.map(x=>done.get(x).end)),end=start+n+(k===changed?inc:0);
      const paths=p.length?p.filter(x=>done.get(x).end===start).flatMap(x=>done.get(x).paths.map(s=>s+k)):[k];
      done.set(k,{start,end,paths});
    }
    if(done.size!==nodes.length)return;
    const minutes=Math.max(...[...done.values()].map(t=>t.end));
    const paths=[...done.values()].filter(t=>t.end===minutes).flatMap(t=>t.paths).sort();
    const slack={};
    for(const [k,{end}] of [...done].reverse()){
      const latest=nodes.filter(t=>t.p.includes(k)).map(t=>done.get(t.k).start+slack[t.k]);
      slack[k]=Math.min(minutes,...latest)-end;
    }
    return {minutes,paths,slack};
  }
  const base=solve();
  if(!base)return;
  verify('minutes',base.minutes);
  if(/문자를 붙인.*사전순/.test(q))verify('paths',base.paths);
  if(/전체 완료.*늦어지지/.test(q))verify('slack',base.slack);
  const delta=q.match(/([A-Z]) 소요 시간만 (\d{1,5})분 늘릴/);
  if(delta&&nodes.some(t=>t.k===delta[1]))verify('revised',solve(delta[1],+delta[2]).minutes);
}
export function checkSchedules(ctx){outages(ctx);meeting(ctx);critical(ctx)}

function portfolio({q,lines,has,verify}){
  if(!has('feasible','best','winners')||!/점수 합계.*최대/.test(q)||!/알파벳순.*사전순/.test(q))return;
  const m=q.match(/(\d{1,2})개 과제 중 정확히 (\d{1,2})개를 [^.]*\.\s*([^.\n]{1,300})\.\s*feasible\(/);
  if(!m||+m[1]>14||+m[2]>+m[1])return;
  const items=lines.map(s=>s.match(/^([A-Z]) (\d{1,6}) (\d{1,6}) ([A-Z])$/)).filter(Boolean);
  if(items.length!==+m[1]||!unique(items.map(t=>t[1]))||!lines.includes('과제 비용 점수 분야'))return;
  const rules=[];
  for(const clause of m[3].split(/,\s*/)){
    let c;
    if(c=clause.match(/^비용 합계 (\d+) 이하$/))rules.push((s,cost)=>cost<=+c[1]);
    else if(c=clause.match(/^([A-Z](?:·[A-Z])+)\s*각각 (\d+)개 이상$/))rules.push((s,cost,groups)=>c[1].split('·').every(g=>groups.filter(t=>t===g).length>=+c[2]));
    else if(c=clause.match(/^([A-Z]) 선택 시 ([A-Z]) 필수$/))rules.push(s=>!s.includes(c[1])||s.includes(c[2]));
    else if(c=clause.match(/^([A-Z])[와과] ([A-Z])(?:는|은)? 동시 금지$/))rules.push(s=>!(s.includes(c[1])&&s.includes(c[2])));
    else if(c=clause.match(/^(?:([A-Z])[을를] 고르면 )?([A-Z]) 또는 ([A-Z]) 중 최소 하나(?:는)? (?:필요|반드시 포함)(?:한다)?$/))rules.push(s=>c[1]&&!s.includes(c[1])||s.includes(c[2])||s.includes(c[3]));
    else return;
  }
  let feasible=0,best=-1,winners=[];
  function pick(i,s,cost,score,g){
    if(s.length===+m[2]){
      if(!rules.every(fn=>fn(s,cost,g)))return;
      feasible++;
      if(score>best){best=score;winners=[]}
      if(score===best)winners.push([...s].sort().join(''));
      return;
    }
    for(let j=i;j<=items.length-(+m[2]-s.length);j++){
      const [,id,c,p,group]=items[j];pick(j+1,s+id,cost+Number(c),score+Number(p),[...g,group]);
    }
  }
  pick(0,'',0,0,[]);
  if(feasible){verify('feasible',feasible);verify('best',best);verify('winners',winners.sort())}
}

function seating({q,has,verify}){
  if(!has('first','last','possible','count')||!/좌석 번호/.test(q)||!/사전순/.test(q))return;
  const m=q.match(/([A-Z])~([A-Z])\s+[^.]+한 줄에 한 명씩 앉힌다\.\s*왼쪽부터 1~(\d+)번이다\.\s*(.+?)\s*가능한 모든 배치/);
  if(!m||+m[3]>8||m[2].charCodeAt(0)-m[1].charCodeAt(0)+1!==+m[3])return;
  const letters=Array.from({length:+m[3]},(_,i)=>String.fromCharCode(m[1].charCodeAt(0)+i));
  const rules=[];
  for(const clause of m[4].split(/[,.]\s*/).filter(Boolean)){
    const parts=clause.replace(/이다$|다$/,'').match(/^([A-Z])[은는와과]\s*(?:([A-Z])(?:보다|[은는와과])?\s*)?(.+)$/);
    if(!parts||!letters.includes(parts[1])||parts[2]&&!letters.includes(parts[2]))return;
    const [,a,b,condition]=parts;
    if(!b&&condition.startsWith('양 끝에 없고 ')){
      const other=condition.match(/없고 ([A-Z])[와과] 이웃하지 않는$/)?.[1];
      if(!other||!letters.includes(other))return;
      rules.push(p=>p[a]!==1&&p[a]!==letters.length&&Math.abs(p[a]-p[other])>1);
      continue;
    }
    if(!b)return;
    const comparisons={'왼쪽':d=>d<0,'오른쪽':d=>d>0,'두 칸 오른쪽':d=>d===2,'두 칸 왼쪽':d=>d===-2,
      '최소 두 칸 오른쪽':d=>d>=2,'최소 두 칸 왼쪽':d=>d<=-2,'이웃':d=>Math.abs(d)===1};
    if(!Object.hasOwn(comparisons,condition))return;
    rules.push(p=>comparisons[condition](p[a]-p[b]));
  }
  if(!rules.length)return;
  const possible=Object.fromEntries(letters.map(k=>[k,new Set()]));
  const positions={};
  let count=0,first,last;
  function arrange(s){
    if(s.length<letters.length){
      for(const k of letters)if(!s.includes(k)){positions[k]=s.length+1;arrange(s+k)}
      return;
    }
    if(!rules.every(test=>test(positions)))return;
    count++;first??=s;last=s;
    for(const k of letters)possible[k].add(positions[k]);
  }
  arrange('');
  if(!count)return;
  verify('count',count);verify('first',first);verify('last',last);
  if(/오름차순/.test(q))verify('possible',Object.fromEntries(letters.map(k=>[k,[...possible[k]].sort((a,b)=>a-b)])));
}

function routes({q,lines,has,verify}){
  if(!has('routes','fastest','total')||!/양방향/.test(q)||!/재방문은? 금지/.test(q)||!/문자.*사전순/.test(q))return;
  const ends=q.match(/([A-Z])부터 ([A-Z])까지 이동/);
  const max=q.match(/출발·도착을 합쳐 최대 (\d+)개 지점만 지난다\.\s*([^.]+)\.\s*total\(/);
  if(!ends||!max||+max[1]>10)return;
  const must=max[2].match(/^([A-Z])[을를] 반드시 방문하고 ([A-Z]) 또는 ([A-Z]) 중 최소 한 곳도 지난다$/);
  const edgeRows=lines.filter(r=>/^[A-Z]{2}\d+/.test(r));
  if(!must||edgeRows.length!==1)return;
  const adj=new Map();
  for(const token of edgeRows[0].split(/\s+/)){
    const m=token.match(/^([A-Z])([A-Z])([1-9]\d{0,4})$/);
    if(!m||m[1]===m[2])return;
    for(const [a,b] of [[m[1],m[2]],[m[2],m[1]]]){
      if(!adj.has(a))adj.set(a,new Map());
      if(adj.get(a).has(b))return;
      adj.get(a).set(b,+m[3]);
    }
  }
  if(adj.size>14||!adj.has(ends[1]))return;
  let total=0,fastest=Infinity,second=Infinity,paths=[],budget=50000;
  function walk(s,time){
    if(--budget<0)return;
    const u=s.at(-1);
    if(u===ends[2]){
      if(!s.includes(must[1])||!(s.includes(must[2])||s.includes(must[3])))return;
      total++;
      if(time<fastest){second=fastest;fastest=time;paths=[]}
      if(time===fastest)paths.push(s);else second=Math.min(second,time);
      return;
    }
    if(s.length>=+max[1])return;
    for(const [k,n] of adj.get(u))if(!s.includes(k)&&budget>0)walk(s+k,time+n);
  }
  walk(ends[1],0);
  if(!total||budget<=0)return;
  verify('total',total);verify('fastest',fastest);verify('routes',paths.sort());
  if(/엄격히 큰/.test(q))verify('second',second);
}
export function checkSelections(ctx){portfolio(ctx);seating(ctx);routes(ctx)}
