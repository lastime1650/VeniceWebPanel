// Bounded arithmetic over explicit records. Skip unknown schemas and units.
const vec=a=>Array.isArray(a)&&a.length<=2000&&a.every(Number.isSafeInteger);
const strings=a=>Array.isArray(a)&&a.every(s=>typeof s==='string');
const sum=a=>a.reduce((x,y)=>x+y,0);
const unique=a=>new Set(a).size===a.length;
const dict=o=>o&&typeof o==='object'&&!Array.isArray(o);
function records({q,lines,v,has,includes,verify,fail}){
  if(has('ids','net')&&includes('net',/순액 합계/)&&/ID\|[^|]+\|순액\|/.test(q)&&strings(v.ids)){
    const vals=new Map();
    for(const line of lines){
      if(!line.includes('|'))continue;
      const row=line.split('|');
      if(row.length!==4||!/^-?\d{1,9}$/.test(row[2]))return;
      if(vals.has(row[0])&&!/뒤의 정정이 우선|마지막.*우선/.test(q))return;
      vals.set(row[0],Number(row[2]));
    }
    if(!vals.size)return;
    if(v.ids.some(k=>!vals.has(k)))return fail('목록에 원장에 없는 ID가 있습니다.');
    const ns=v.ids.map(k=>vals.get(k));
    verify('net',sum(ns));
    if(includes('negative',/음수/))verify('negative',ns.filter(x=>x<0).length);
  }
  if(has('missing','cancelled')&&/취소/.test(q)&&strings(v.missing)&&strings(v.cancelled)){
    const rows=lines.map(s=>s.match(/^(\S+)\s+\S+\s+\d+\s+\d+\s+(납품|취소)$/)).filter(Boolean);
    if(rows.length&&unique(rows.map(r=>r[1]))&&/입력 순서/.test(q)&&/ID 품목 일 수량 상태/.test(lines.join('\n'))){
      const ids=new Set(rows.filter(r=>r[2]==='납품').map(r=>r[1]));
      verify('cancelled',rows.filter(r=>r[2]==='취소').map(r=>r[1]));
      if(v.missing.some(k=>!ids.has(k)))fail('단가 누락 목록에 납품 ID가 아닌 항목이 있습니다.');
    }
  }
  if(has('active','cancelled','other')&&/접수 번호별/.test(q)&&/번호 사전순/.test(q)&&Array.isArray(v.active)&&strings(v.cancelled)&&strings(v.other)){
    const records=lines.filter(s=>s.includes('"')).map(s=>s.match(/^([\w-]+)\s+"[^"]*"$/));
    if(records.length&&records.every(Boolean)){
      const ids=new Set(records.map(m=>m[1]));
      const out=[...v.active.map(r=>r?.[0]),...v.cancelled,...v.other];
      if(!unique(out)||out.length!==ids.size||out.some(k=>!ids.has(k)))fail('접수 번호 분류에 누락·중복 또는 원문에 없는 번호가 있습니다.');
    }
  }
  if(has('rows','inactive')&&/CSV/.test(q)&&/OFF/.test(q)&&/최초 등장순/.test(q)&&strings(v.inactive)){
    const head=lines.findIndex(s=>/^id,(?:\w+,)*state$/.test(s));
    if(head<0)return;
    const states=new Map();
    let record='';
    for(const line of lines.slice(head+1)){
      record+=line;
      if((record.match(/"/g)?.length||0)%2)continue;
      const m=record.match(/^"?\s*([\w-]+)\s*"?,.*,(ON|OFF)$/);
      if(!m){if(record.includes(','))return;record='';continue}
      if(states.has(m[1])&&!/마지막 레코드/.test(q))return;
      states.set(m[1],m[2]);record='';
    }
    if(!record&&states.size){
      verify('inactive',[...states.keys()].filter(k=>states.get(k)==='OFF'));
      if(/전체 고유/.test(q))verify('distinct',states.size);
      if(Array.isArray(v.rows)&&v.rows.map(a=>a?.[0]).join(',')!==[...states.keys()].filter(k=>states.get(k)==='ON').join(','))fail('활성 행의 ID 또는 등장 순서가 원문과 다릅니다.');
    }
  }
}
function amounts({q,lines,v,has,includes,verify,fail}){
  if(has('total','tax','ship','net')&&/세금/.test(q)&&includes('net',/세전/)&&includes('total',/결제액/)&&vec(v.net)&&vec(v.tax)&&Number.isSafeInteger(v.ship)){
    if(v.net.length!==v.tax.length)fail('세금과 품목의 수가 다릅니다.');
    verify('total',sum(v.net)+sum(v.tax)+v.ship);
    const m=q.match(/쿠폰\s*([\d,]+)원을?.{0,50}(?:전액|배분)/);
    if(m&&includes('coupon',/배분액/)&&vec(v.coupon)&&sum(v.coupon)!==Number(m[1].replaceAll(',','')))fail('쿠폰 배분 합계가 쿠폰 금액과 다릅니다.');
  }
  if(has('result','trace','capped')&&vec(v.result)&&typeof v.trace==='string'&&/상한/.test(q)&&/한 글자씩/.test(q)){
    const limits=q.match(/상한은?\s+([\d, ]+)이다/),range=q.match(/([A-Z])~([A-Z])\s*팀/);
    if(!limits||!range||!/전 팀에 1대씩/.test(q))return;
    const caps=limits[1].split(',').map(Number),keys=caps.map((_,i)=>String.fromCharCode(range[1].charCodeAt(0)+i));
    if(keys.length>26||keys.at(-1)!==range[2])return;
    const totals=caps.map(()=>1);
    for(const c of v.trace){const index=keys.indexOf(c);if(index<0)return fail('배정 기록에 등록되지 않은 팀이 있습니다.');totals[index]++}
    if(totals.some((n,i)=>n>caps[i]))fail('팀별 상한을 초과했습니다.');
    verify('result',totals);verify('capped',keys.filter((k,i)=>totals[i]===caps[i]));
  }
}
// Validate a history of partial approvals. Unrelated changes at the same
// instant coexist. A revocation removes its entire target, not its predecessors.
function latestApprovals(header,rows){
  if(!/(?:항목|필드|키)별\s*최신\s*(?:변경|승인)/.test(header)||
     !/기준\s*시각\s*이하만/.test(header)||
     /예외|제외|우선순위|우선 적용|작년|연도|내년|이듬해|다음 해|기준 변경|대신|정정/.test(header))return;
  const limits=[...header.matchAll(/기준(?:\s*시각)?은\s*(\d\d?)월\s*(\d\d?)일\s*(\d\d?):(\d\d)\s*([A-Z]{2,8})\s*이하/g)];
  if(limits.length!==1)return;
  const cutoff=limits[0];
  const offsets=new Map([['UTC',0]]);
  for(const [,zone,sign,h,m='0'] of header.matchAll(/\b([A-Z]{2,8})\s*=\s*UTC\s*([+−-])\s*(\d{1,2})(?::(\d\d))?(?![\d:]|\.\d)/g)){
    if(+h>14||+m>59||(+h===14&&+m))return;
    const offset=(sign==='+'?1:-1)*(Number(h)*60+Number(m));
    if(offsets.has(zone)&&offsets.get(zone)!==offset)return;
    offsets.set(zone,offset);
  }
  // No implicit year rollovers or machine-local DST. Refuse ambiguous dates.
  function stamp([month,day,h,m,zone]){
    if(!offsets.has(zone)||+h>23||+m>59||Math.abs(+month-Number(cutoff[1]))>5)return;
    const date=new Date(Date.UTC(2001,+month-1,+day));
    if(date.getUTCMonth()!==month-1||date.getUTCDate()!==+day)return;
    return date.getTime()/60000+Number(h)*60+Number(m)-offsets.get(zone);
  }
  const until=stamp(cutoff.slice(1));
  if(until===undefined)return;
  const withdrawn=new Set(),active=[];
  for(const row of rows.values()){
    const time=stamp(row.clock);
    if(time===undefined)return;
    if(row.kind==='철회'){
      const target=rows.get(row.target);
      if(time>until||!/철회가 지정한 승인은 처음부터 없던/.test(header)||
          target?.kind!=='승인'||stamp(target.clock)>time)return;
      withdrawn.add(row.target);
    }else if(row.kind==='승인'&&time<=until)active.push({...row,time});
  }
  const knownTie=/같은\s*시각이면\s*번호가\s*큰\s*것이\s*나중/.test(header);
  const latest=new Map();
  for(const row of active){
    if(withdrawn.has(row.id))continue;
    for(const key of row.changes.keys()){
      const prev=latest.get(key);
      if(prev&&prev.time===row.time&&!knownTie)return;
      if(!prev||row.time>prev.time||(row.time===prev.time&&row.id>prev.id))
        latest.set(key,row);
    }
  }
  return latest;
}

function provenance({q,lines,v,has,fail,nested}){
  if(![q,...lines].some(s=>/최종\s*변경\s*승인\s*번호/.test(s)))return;
  const first=lines.findIndex(s=>/^\s*\d+\s+\d+\/\d+\s+/.test(s));
  if(first<0)return;
  const header=[q,...lines.slice(0,first)].join(' ');
  const suffix=lines.slice(first).filter(s=>s.trim()&&!/^\s*\d/.test(s));
  if(suffix.some(s=>!/JSON/i.test(s)||/승인|철회|기준|제외|예외|정정|대신/.test(s)))return;
  const instructions=[header,...suffix].join(' ');
  const role=header.match(/\b([a-z]\w*)\s*(?:값)?[은는]\s*최종\s*변경\s*승인\s*번호/);
  const sourceKey=role?.[1]??'sources';
  const valueKey=nested.size===2&&nested.has(sourceKey)?[...nested.keys()].find(k=>k!==sourceKey):'values';
  if(valueKey===sourceKey||!has(valueKey,sourceKey)||!dict(v[valueKey])||!dict(v[sourceKey]))return;
  const values=v[valueKey],sources=v[sourceKey];
  const rows=new Map();
  for(const s of lines.slice(first)){
    if(!/^\s*\d/.test(s))continue;
    const row=s.trim().match(/^(\d{1,9})\s+(\d\d?)\/(\d\d?)\s+(\d\d?):(\d\d)\s+([A-Z]{2,8})\s+(승인|철회|초안)\s+(.+)$/);
    if(!row||rows.has(+row[1]))return;
    const kind=row[7],changes=new Map();
    if(kind==='승인'){
      for(const token of row[8].split(/\s+/)){
        const pair=token.match(/^(\w+)=([^\s=,;"']+)$/);
        if(!pair||changes.has(pair[1]))return;
        changes.set(pair[1],pair[2]);
      }
    }
    if(kind==='철회'&&!/^\d{1,9}$/.test(row[8]))return;
    rows.set(+row[1],{id:+row[1],clock:row.slice(2,7),kind,changes,target:kind==='철회'?+row[8]:null});
  }
  if(!rows.size)return;
  const latest=latestApprovals(header,rows);
  const keys=nested.get(sourceKey);
  const strictKeys=keys&&/(?:명시|지정|요청)한\s*키만/.test(instructions);
  if(strictKeys&&[...Object.keys(values),...Object.keys(sources)].some(k=>!keys.includes(k)))
    fail('변경 값 또는 승인 번호에 요청 범위 밖의 필드가 있습니다.');
  const numeric=/숫자는\s*JSON\s*숫자/i.test(instructions);
  const deleted=/삭제는\s*null/.test(header);
  const numericIds=/승인\s*번호\s*\(\s*정수\s*\)/.test(header)||numeric;
  for(const [k,n] of Object.entries(sources)){
    const id=!numericIds&&typeof n==='string'&&/^\d{1,9}$/.test(n)?Number(n):n;
    const winner=latest?.get(k);
    if(latest&&id!==(winner?.id??null)){
      fail(k+'의 최종 변경 승인 번호를 확인하세요. 기준 시각과 철회를 반영한 결과는 '+(winner?.id??'미기록')+'입니다.');
      continue;
    }
    if(n===null&&values[k]===null)continue;
    const entry=rows.get(id)?.changes.get(k);
    let ok=entry!==undefined&&String(values[k])===entry;
    if(entry==='삭제'&&deleted)ok=values[k]===null;
    else if(numeric&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(entry)&&Number.isFinite(+entry))ok=values[k]===Number(entry);
    else if(entry!==undefined&&typeof values[k]==='object')ok=false;
    if(!ok)fail(k+' 값과 제시한 승인 번호의 기록이 일치하지 않습니다.');
  }
}
function inventory({q,v,has,verify,fail}){
  const start=q.match(/시작 재고\s*(\d+),?\s*기존 미입고 없음/),delay=q.match(/d\s*\+\s*(\d+)일 시작에 도착/),demand=q.match(/수요는\s*([\d, ]+)이다/);
  if(!start||!delay||!demand||!has('orders','close','lost','pending')||!/이월하지 않/.test(q)||!Array.isArray(v.orders))return;
  const ns=demand[1].split(',').map(Number),lag=Number(delay[1]);
  if(ns.length>366||!vec(ns)||lag<1||!Number.isSafeInteger(lag))return;
  const arrivals=new Map(),close=[],lost=[];
  let onHand=+start[1],pending=0;
  for(const p of v.orders){
    if(!vec(p)||p.length!==2||p[0]<1||p[0]>ns.length||p[1]<=0)return fail('발주일 또는 발주량을 확인해 주세요.');
    const [d,size]=p;
    if(d+lag>ns.length)pending+=size;
    arrivals.set(d+lag,(arrivals.get(d+lag)||0)+size);
  }
  ns.forEach((n,i)=>{
    onHand+=arrivals.get(i+1)||0;
    lost.push(Math.max(0,n-onHand));onHand=Math.max(0,onHand-n);close.push(onHand);
  });
  verify('lost',lost);verify('close',close);verify('pending',pending);
}

function components({q,v,has,verify,fail}){
  if(!has('make','need','buy','left')||!/재고.*우선 사용/.test(q)||!/원재료/.test(q))return;
  const names=key=>q.match(new RegExp(key+'\\(([A-Z](?:,\\s*[A-Z])*)\\s'))?.[1].split(/,\s*/);
  const made=names('make'),raw=names('need'),units=q.match(/각각\s*([\d, ]+)개 단위/)?.[1].split(',').map(Number);
  if(!made||!raw||!units||units.length!==raw.length||!unique([...made,...raw])||!vec(v.make)||!vec(v.need)||!vec(units)||units.some(n=>n<=0))return;
  const stock=new Map([...q.matchAll(/\b([A-Z])(\d{1,6})\b/g)].map(([,k,n])=>[k,+n]));
  if(raw.some(k=>!stock.has(k)))return;
  if(v.need.length!==raw.length||v.make.length!==made.length)return fail('자재 배열 길이가 품목 수와 다릅니다.');
  const buy=raw.map((k,i)=>Math.max(0,Math.ceil((v.need[i]-stock.get(k))/units[i])));
  verify('buy',buy);verify('left',raw.map((k,i)=>stock.get(k)+buy[i]*units[i]-v.need[i]));
  const parts=new Map();
  for(const m of q.matchAll(/([A-Z])[은는]\s+((?:(?:원재료\s+)?[A-Z]\s*\d{1,5}개[· ]*)+)(?=[,가이를])/g)){
    if(parts.has(m[1]))return;
    parts.set(m[1],[...m[2].matchAll(/([A-Z])\s*(\d+)개/g)].map(([,k,n])=>[k,+n]));
  }
  if(made.every(k=>parts.has(k))&&/한 개를 새로 조립/.test(q)){
    const sums=new Map(raw.map(k=>[k,0]));
    made.forEach((k,i)=>{for(const [material,n] of parts.get(k))if(sums.has(material))sums.set(material,sums.get(material)+n*v.make[i])});
    if([...sums.values()].every(Number.isSafeInteger))verify('need',[...sums.values()]);
  }
}
function rates({q,v,has,verify,fail}){
  if(!has('period1','period2','deltaPP')||!/2기\s*-\s*1기\s*퍼센트포인트/.test(q))return;
  const a=v.period1,b=v.period2;
  if(![a,b].every(row=>Array.isArray(row)&&row.length===3&&row.every(Number.isSafeInteger)))return;
  const delta=b.map((n,i)=>n-a[i]);
  verify('deltaPP',delta);
  if(v.causal===true&&has('causal')&&/이 관찰만으로 .{1,20}(효과|인과관계)가? 입증/.test(q)&&
     !/실험|무작위|대조|비교군|통제|변수|개입|가정|정의/.test(q)){
    fail('causal 판단에 필요한 인과 근거가 단순 집계 비교에서 확인되지 않습니다.');
  }
  if(/두 난이도에서 모두 개선.*통합률은 하락/.test(q)&&/해결률|성공률/.test(q))
    verify('reversed',delta[0]>0&&delta[1]>0&&delta[2]<0);
  const weights=q.match(/쉬움\s*(\d+)%[, ]+\s*어려움\s*(\d+)%/);
  if(weights&&+weights[1]+(+weights[2])===100&&/쉬움%,어려움%,통합%/.test(q)){
    verify('standard',[a,b].map(([x,y])=>(x*weights[1]+y*weights[2])/100));
  }
  if(/별도 채널.*1기에[^.]*총수 미기록/.test(q)&&/별도 채널을 포함한 통합률 \[1기%,2기%\]/.test(q)&&/식별할 수 없는 값은 null/.test(q)){
    const main=[...q.matchAll(/2기 쉬움\s*(\d{1,8})건 중\s*(\d{1,8})건 해결,\s*어려움\s*(\d{1,8})건 중\s*(\d{1,8})건 해결/g)];
    const extra=q.match(/2기에\s*(\d{1,8})건 중\s*(\d{1,8})건 해결/);
    if(main.length===1&&extra&&/소수점 2자리까지 반올림/.test(q)){
      const [,n,x,m,y]=main[0].map(Number),total=n+m+Number(extra[1]);
      if(total>0)verify('all',[null,Math.round(10000*(x+y+Number(extra[2]))/total)/100]);
    }
  }
}
export function checkTransactions(ctx){
  records(ctx);amounts(ctx);provenance(ctx);inventory(ctx);components(ctx);rates(ctx);
}
