// Limited, deterministic checks on data supplied for one Ultra turn. A repair
// requires a closed input and a unique interpretation of the requested output.
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const simpleId = /^[\w-]{1,80}$/;
const uniq = a => [...new Set(a)];
function lexical(ids) {
  // Mixed numeric widths can mean either natural or lexical order.
  const digits = ids.filter(s => /\d/.test(s));
  return !digits.length || (digits.every(s => /^\D*\d+$/.test(s)) &&
    new Set(digits.map(s => s.match(/\d+$/)[0].length)).size === 1);
}

function sets(user, value, issues) {
  if (!/중복|duplicate/i.test(user) || !/집합|명부|비교|대조|compare|sets?\b/i.test(user)) return;
  const [q,...lines] = user.trim().split(/\r?\n/).filter(s => s.trim());
  if (lines.length !== 2 || !/오름차순|ascending/i.test(q) ||
      /제외|무시|빼고|필터|내림차순|대소문자|except|exclude|ignore|filter|descending/i.test(q)) return;
  const lists = lines.map(l=>l.trim().match(/^([A-Za-z]\w{0,30})\s*[:：]\s*([\w,\s-]+)$/));
  if (!lists.every(Boolean) || lists[0][1] === lists[1][1]) return;
  const labels=lists.map(m=>m[1]);
  const [a,b]=lists.map(m=>m[2].trim().split(/[,\s]+/));
  if (![...a,...b].every(id=>simpleId.test(id))) return;
  const A=new Set(a), B=new Set(b);
  function duplicates(ids) {
    const seen=new Set(), repeated=new Set();
    for (const id of ids) {
      if(seen.has(id)) repeated.add(id);
      seen.add(id);
    }
    return [...repeated];
  }
  const expected=new Map([
    ['only'+labels[0],[...A].filter(x=>!B.has(x))],
    ['only'+labels[1],[...B].filter(x=>!A.has(x))],
    ['both',[...A].filter(x=>B.has(x))],
    ['dup'+labels[0],duplicates(a)],
    ['dup'+labels[1],duplicates(b)]
  ]);
  if (![...expected.keys()].every(k=>q.includes(k))) return;
  if (Object.keys(value).length!==expected.size || [...expected.keys()].some(k=>!Array.isArray(value[k]))) {
    issues.push('명부의 전용·공통·중복 ID 배열이 불완전합니다.');
    return;
  }
  if (!lexical([...A,...B])) return;
  let changed=false;
  for (const [k,ids] of expected) {
    ids.sort();
    if (!same(value[k],ids)) { value[k]=ids; changed=true; }
  }
  return changed;
}

// A numeric ID can be restored only when one and only one source token
// corresponds to it. Never synthesize missing rows or change their amounts.
function pairs(user,value,issues) {
  const [q,...lines]=user.trim().split(/\r?\n/).filter(s=>s.trim());
  if (!/\[\s*(?:ID|코드|번호)\s*,/i.test(q) || !/(?:ID|코드|번호)\s*(?:오름차순|내림차순|ascending|descending)/i.test(q)
      || /접두|제거|변환|숫자만|strip|convert/i.test(q) || lines.length<2) return;
  const ids=lines.map(l=>l.trim().match(/^([A-Za-z][\w-]*\d+)\s+/)?.[1]);
  if (!ids.every(Boolean) || new Set(ids).size!==ids.length) return;
  const known=new Set(ids), suffix=new Map();
  for (const id of ids) {
    const k=Number(id.match(/\d+$/)[0]);
    suffix.set(k,suffix.has(k)?null:id);
  }
  const fixed=[];
  for (const row of value) {
    if (!Array.isArray(row)||row.length!==2) {
      issues.push('ID와 값으로 구성된 두 원소의 쌍이 필요합니다.');return;
    }
    const [key,v]=row;
    const id=known.has(key)?key:Number.isSafeInteger(key)?suffix.get(key):null;
    if (!id) { issues.push('원본과 일대일로 대응하지 않는 ID가 있습니다.');return; }
    if (/정수\s*(?:또는|혹은)\s*null/i.test(q) && v!==null && !Number.isSafeInteger(v)) {
      issues.push('ID별 값은 정수 또는 null이어야 합니다.');return;
    }
    fixed.push([id,v]);
  }
  if (uniq(fixed.map(r=>r[0])).length!==fixed.length) {
    issues.push('동일한 원본 ID가 두 번 이상 포함됐습니다.');return;
  }
  if(!lexical(ids))return;
  fixed.sort(([a],[b])=>a<b?-1:a>b?1:0);
  if(/내림차순|descending/i.test(q))fixed.reverse();
  if (!same(fixed,value)) return fixed;
}

// Missing denominators. Prove indeterminacy with two feasible completions
// rather than assuming every derived quantity must be unknown.
function rates(user,value,issues) {
  if (!/월/.test(user)||!/미기록|미상|누락|알 수 없|모름/.test(user)||!/율|비율/.test(user)
      || /추정해|가정하|평균|가중|보간|대체하|최소|최대|상한|하한/.test(user)) return;
  const monthly=[...user.matchAll(/(\d{1,2})월\s+(?:총\s*([\d,]+)건\s*중\s*)?([가-힣]+)\s*([\d,]+)건(?:\s*\(([^)]{1,40})\))?/g)];
  if(monthly.length<2||monthly.length>12||uniq(monthly.map(m=>m[3])).length!==1)return;
  const n=s=>Number(s?.replaceAll(',',''));
  const rows=monthly.map(m=>({month:+m[1],total:n(m[2]),part:n(m[4]),note:m[5]}));
  const missing=rows.filter(r=>!Number.isFinite(r.total));
  if(missing.length!==1||!/(?:총|전체|분모).*(?:미기록|누락|미상|모름)/.test(missing[0].note||''))return;
  const gap=missing[0];
  if(rows.some((r,i)=>r.month<1||r.month>12||(i&&r.month!==rows[i-1].month+1)||
    !Number.isSafeInteger(r.part)||(r!==gap&&(!Number.isSafeInteger(r.total)||r.total<=0||r.part>r.total))))return;
  // An independently supplied overall total could determine the missing value.
  if(/(?:전체|합산|합계|기간|총건수)[^.,)\n]{0,16}\d[\d,]*\s*건/.test(user))return;
  const nullRequested=/알 수 없으면\s*null|미상.{0,6}null|모르면\s*null/i.test(user);
  const unknown=[];
  const totals=[Math.max(1,gap.part),Math.max(1,gap.part)+1];
  for (const r of rows) if(r!==gap&&r.part>0) {
    const boundary=Math.floor(gap.part*r.total/r.part);
    if(!Number.isSafeInteger(boundary+1))return;
    if(boundary>=gap.part)totals.push(boundary,boundary+1);
  }
  const scenarios=totals.filter(t=>t>0).map(t=>rows.map(r=>r.part/(r===gap?t:r.total)));
  if(rows.some(r=>r.part>0)&&/전체|합산/.test(user)){
    for(const k of Object.keys(value)) if(/^(combined|overall|overallRate|전체율|전체비율)$/i.test(k))unknown.push(k);
  }
  if(/전월|내내|연속|매월/.test(user)&&/하락|감소/.test(user)){
    const outcomes=new Set(scenarios.map(rs=>rs.every((p,i)=>!i||p<rs[i-1])));
    if(outcomes.size>1)for(const k of Object.keys(value))if(/^(declining|decreasing|연속하락)$/i.test(k))unknown.push(k);
  }
  const months='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
  if(gap.part>0)for(const k of Object.keys(value))if(k.toLowerCase()===months[gap.month-1]||k===gap.month+'월')unknown.push(k);
  const bad=unknown.filter(k=>value[k]!==null&&user.includes(k));
  if(!bad.length)return;
  if(!nullRequested||bad.some(k=>!['boolean','number'].includes(typeof value[k]))) {
    issues.push(gap.month+'월 분모가 없어 확정할 수 없는 값 · '+bad.join(', '));return;
  }
  for(const k of bad)value[k]=null;
  return true;
}

export function checkData(user,value,issues) {
  if (!value||typeof value!=='object'||user.length>200000)return;
  if(Array.isArray(value))return pairs(user,value,issues);
  if(sets(user,value,issues)||rates(user,value,issues))return value;
}

// ID-only output over a whitespace table. Require a uniquely identified
// numeric column, literal categorical values and fully consumed AND/OR terms.
export function checkSelection(user,text,issues) {
  if(!/(?:입력|원래|원본)\s*순서/.test(user)||!/(?:ID|코드|번호|이름)만\s*공백/i.test(user))return;
  const [q,...lines]=user.trim().split(/\r?\n/).filter(x=>x.trim());
  if(q.length>1200||lines.length<2||lines.length>10000)return;
  const rows=lines.map(l=>l.trim().split(/\s+/)), width=rows[0].length;
  if(width<3||width>8||rows.some(r=>r.length!==width||!simpleId.test(r[0]))||uniq(rows.map(r=>r[0])).length!==rows.length)return;
  const cols=rows[0].map((_,i)=>rows.map(r=>r[i])).slice(1);
  const numbers=cols.filter(col=>col.every(v=>/^-?\d+(?:\.\d+)?$/.test(v)&&Number.isFinite(+v)));
  if(numbers.length!==1)return;
  const literal=word=>{
    const options=cols.filter(col=>col.includes(word));
    return options.length===1?options[0]:null;
  };
  const clauses=q.split(/[.。\n]/).map(s=>s.trim()).filter(Boolean);
  const tests=[],veto=[];
  let field;
  for(const s of clauses){
    const exclude=s.match(/^(?:단,\s*)?([\w가-힣-]+?)(?:\s*상태)?(?:면|이면|인 경우)\s*(?:무조건\s*|항상\s*)?(?:제외(?:한다|하라)?|뺀다)$/);
    if(exclude){
      const col=literal(exclude[1]);
      if(!col)return;
      veto.push(i=>col[i]===exclude[1]); continue;
    }
    const select=s.match(/^(.+?)인\s*(?:것|행|항목)(?:을|만|만을)?\s*(?:고른다|골라라|선택한다|찾아라|추출하라)$/);
    if(!select){
      if(/(?:ID|코드|번호|이름)만\s*공백/i.test(s)&&!/(?:제외|조건|경우|이상|이하|미만|초과|중에서)/.test(s))continue;
      if(/(?:검색|자료|데이터)/.test(s)&&/(?:금지|사용해라|사용하라|사용한다|말라)$/.test(s)&&!/\d|제외/.test(s))continue;
      return;
    }
    if(tests.length)return;
    for(const branch of select[1].split(/(?:인\s*(?:것|행|항목)\s*|이거나\s*|\s+)(?:또는|혹은)\s*/)){
      const parts=[];
      for(const atom of branch.split(/(?:이고|이며|이면서| 그리고 )\s*/)){
        const m=atom.match(/^([\w가-힣]+?)(?:이|가|은|는)\s+(?:정확히\s+)?(-?\d+(?:\.\d+)?)(?:\s*(이상|이하|초과|미만))?$/);
        if(m){
          if(field&&field!==m[1])return;
          field=m[1];
          const n=+m[2];
          parts.push(i=>{
            const v=+numbers[0][i];
            return m[3]==='이상'?v>=n:m[3]==='이하'?v<=n:m[3]==='초과'?v>n:m[3]==='미만'?v<n:v===n;
          });
        }else{
          const col=literal(atom);
          if(!col)return;
          parts.push(i=>col[i]===atom);
        }
      }
      tests.push(i=>parts.every(f=>f(i)));
    }
  }
  if(!tests.length||!field)return;
  const ids=rows.filter((r,i)=>tests.some(f=>f(i))&&!veto.some(f=>f(i))).map(r=>r[0]);
  if(!ids.length)return;
  if(!/^[\w-]+(?:\s+[\w-]+)*$/.test(text)){
    issues.push('요청한 ID 목록의 형식을 확인해 주세요.');return;
  }
  return ids.join(' ');
}
