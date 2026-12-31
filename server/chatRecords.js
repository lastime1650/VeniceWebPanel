// Conservative reconciliation of ID/count/sum reports against a single plain
// table. No eval, fuzzy column selection, inferred missing values or execution
// of model output. Unsupported queries are left to the model.
const keyPattern=/^(?:ids?|identifiers|번호|목록|아이디)$/i;
const countPattern=/^(?:count|건수|개수|수량)$/i;
const sumPattern=/^(?:sum|total|합계|총액)$/i;
const identity=/^(?:[가-힣\w]*?(?:id|번호|코드)|key|sku)$/i;
const numeric=/^(?:금액|가격|수량|점수|값|비용|매출|amount|score|value|price|quantity|cost)$/i;
const integer=s=>/^-?\d+$/.test(s)&&Number.isSafeInteger(+s);
const symbols=['>=','<=','!=','==','>','<','=','이상','이하','미만','초과'];
const ops={
  '>=':(a,b)=>a>=b, '<=':(a,b)=>a<=b, '>':(a,b)=>a>b, '<':(a,b)=>a<b,
  '=':(a,b)=>a===b, '==':(a,b)=>a===b, '!=':(a,b)=>a!==b,
};
function condition(expression,columns) {
  // Parse a complete, bounded Boolean expression. Never accept a matched prefix.
  if(!expression||expression.length>400)return;
  let rest=expression.trim(),depth=0;
  const take=pattern=>{
    const m=rest.match(pattern);
    if(!m)return '';
    rest=rest.slice(m[0].length).trimStart();
    return m[0];
  };
  function atom(){
    if(take(/^\(/)){
      if(++depth>5)throw Error();
      const inside=or();
      if(!take(/^\)/))throw Error();
      depth--;
      return inside;
    }
    const name=columns.filter(c=>rest.startsWith(c)).sort((a,b)=>b.length-a.length)[0];
    if(!name)throw Error();
    const index=columns.indexOf(name);
    rest=rest.slice(name.length).trimStart();
    const particle=take(/^(?:이|가|은|는)(?=\s)/);
    let op=take(/^(?:>=|<=|!=|==|[=<>])/);
    const literal=take(/^[\w가-힣.-]+?(?=\s|이고|이며|이거나|또는|그리고|\)|$)/);
    if(!literal)throw Error();
    if(!op){
      if(!particle)throw Error();
      const suffix=take(/^(?:이상|이하|미만|초과)/);
      op=suffix?({이상:'>=',이하:'<=',미만:'<',초과:'>'})[suffix]:'=';
    }
    if(!symbols.includes(op))throw Error();
    if(op.includes('<')||op.includes('>')){
      if(!integer(literal))throw Error();
      return row=>{if(!integer(row[index]))throw Error();return ops[op](Number(row[index]),Number(literal))};
    }
    return row=>ops[op](row[index],literal);
  }
  function and(){
    const parts=[atom()];
    while(take(/^(?:이고|이며|그리고|및|and\b|&&)/i))parts.push(atom());
    return row=>parts.every(p=>p(row));
  }
  function or(){
    const parts=[and()];
    while(take(/^(?:이거나|또는|혹은|or\b|\|\|)/i))parts.push(and());
    return row=>parts.some(p=>p(row));
  }
  const test=or();
  if(!rest)return test;
}

function tableOf(prompt,attachments) {
  if(attachments.length>1)return;
  const file=attachments[0]?.extractedText;
  if(attachments.length&&!file)return;
  const lines=(file||prompt).trim().split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
  if(lines.length<2||lines.length>100001)return;
  const instructions=file?prompt:lines.shift();
  const first=lines[0];
  const sep=['|','\t',',','/'].find(s=>first.includes(s))||' ';
  const split=s=>s.split(sep===' '?/\s+/:sep).map(x=>x.trim());
  const possible=split(first);
  let cols;
  if(identity.test(possible[0])&&possible.length>=2)cols=split(lines.shift());
  else {
    const label=instructions.match(/(?:^|\s)([\w가-힣]+(?:[|/,\t][\w가-힣]+){1,15})(?=\s|[.。]|이다|입니다|$)/);
    if(label)cols=label[1].replace(/(?:이다|입니다)$/,'').split(/[|/,\t]/);
  }
  if(!cols||cols.length<2||cols.length>16||!identity.test(cols[0])||new Set(cols).size!==cols.length)return;
  const rows=lines.map(split);
  if(!rows.length||rows.some(r=>r.length!==cols.length||r.some(v=>!v||/["']/.test(v))))return;
  return {instructions,cols,rows};
}

// A repair requires a fully resolved filter, unambiguous aggregation and order,
// and an explicit request for the entire matching set. Otherwise only flag
// verifiable inconsistencies. Never replace arbitrary free-form answers.
function aggregate(table,needsSum) {
  const {instructions:q,cols,rows}=table;
  if(q.length>2000||/제외|단[, ]|빼고|상위|하위|반올림|가중|환산|평균|별로|차감|할인|그룹|추가|필터|한정|홀수|짝수|무시|예외|일부|배수|최초|샘플|except|limit\b|group by|top\s*\d|exclude|ignore|average|only if|unless|skip|omit|sample/i.test(q))return;
  const expected=q.match(/(?:총|전체)\s*(\d+)\s*행|\b(\d+)\s+rows in total\b/i);
  if(expected&&Number(expected[1]||expected[2])!==rows.length)return;
  const amounts=cols.map((name,i)=>numeric.test(name)?i:-1).filter(i=>i>0);
  if(needsSum&&amounts.length!==1)return;
  const lastWins=/(?:마지막|최종)\s*(?:행|기록|값)(?:으로|만)[^.\n]{0,24}(?:대체|사용|인정|적용|유지)|last (?:row|record) wins/i.test(q);
  const byId=new Map(rows.map(row=>[row[0],row]));
  if(byId.size!==rows.length&&!lastWins)return;
  const ascending=/(?:번호|id|코드|키|sku)(?:의|를|로| 기준)?\s*오름차순|(?:id|sku) ascending/i.test(q);
  const descending=/(?:번호|id|코드|키|sku)(?:의|를|로| 기준)?\s*내림차순|(?:id|sku) descending/i.test(q);
  if(ascending&&descending||!ascending&&!descending&&!/(?:원래|입력|원본|등장)\s*순서|input order/i.test(q))return;
  if(lastWins&&!ascending&&!descending)return;
  const clauses=q.split(/[.。\n]/).map(x=>x.trim()).filter(Boolean);
  const filters=[];
  for (const s of clauses) {
    const match=s.match(/^(?:최종\s+)?(.+?)(?:인|인\s+것|인\s+행|인\s+항목|인\s+데이터|인\s+기록)(?:만|을\s*모두|을\s*전부)(?=\s|$)/)
      ||s.match(/^(?:select all |all )?(?:rows |records )?where\s+(.+?)(?:;|$)/i);
    if(match) filters.push(match[1]);
    // Only accept metadata, duplicate policy and output instructions outside
    // the predicate. A separate restriction could change the answer.
    const rest=s.slice(match?.[0].length||0).trim();
    if(!rest)continue;
    if(/[<>=]|이상|이하|미만|초과|이거나|이고|또는|일 때|경우|중에서|\b(?:and|or|where|if)\b/i.test(rest))return;
    if(rest.includes(cols.join('|'))||rest.includes(cols.join('/'))||rest.includes(cols.join(',')))continue;
    if(/^(?:총|전체)\s*\d+\s*행(?:이다|입니다)?$|^\d+ rows in total$/i.test(rest))continue;
    if(lastWins&&/(?:마지막|최종)\s*(?:행|기록|값)|last (?:row|record) wins/i.test(rest))continue;
    if(/한\s*번만|중복\s*없이|\bdistinct\b|\bunique\b/i.test(rest))continue;
    if(!/^(?:골라|찾아|추출|선택|모아|구해|반환|뽑아|정렬|표시|계산|출력)/.test(rest)&&
      !/오름차순|내림차순|입력 순서|원래 순서|json|코드\s*펜스|\bids\b|input order|ascending|descending/i.test(rest))return;
  }
  if(filters.length!==1)return;
  const match=condition(filters[0],cols);
  if(!match)return;
  const selected=[...byId.values()].filter(match);
  let total=0;
  if(needsSum){
    for(const row of selected){
      const v=row[amounts[0]];
      if(!integer(v)||!Number.isSafeInteger(total+=Number(v)))return;
    }
  }
  const ids=selected.map(row=>row[0]);
  if(ascending||descending){
    if(!ids.every(s=>/^[A-Za-z0-9_-]+$/.test(s)))return;
    const prefixes=new Set(ids.map(s=>s.replace(/\d+$/,'')));
    if(prefixes.size>1&&ids.some(s=>/\d/.test(s)))return;
    if(ids.some(s=>/\d/.test(s))&&new Set(ids.map(s=>s.length)).size>1)return;
    ids.sort();
    if(descending)ids.reverse();
  }
  return {ids,total};
}

export function reconcileRecords(user,attachments,value,issues) {
  const keys=Object.keys(value);
  const idKey=keys.find(k=>keyPattern.test(k)&&Array.isArray(value[k]));
  if(!idKey)return false;
  const count=keys.find(k=>countPattern.test(k));
  const sum=keys.find(k=>sumPattern.test(k));
  if(!count&&!sum)return false;
  const ids=value[idKey];
  const table=tableOf(user,attachments);
  if(table&&ids.every(s=>typeof s==='string')&&keys.length===1+Number(!!count)+Number(!!sum)
      &&keys.every(k=>user.includes(k)) && (!count||typeof value[count]==='number') && (!sum||typeof value[sum]==='number')){
    let result;
    try {result=aggregate(table,!!sum)}catch { /* unsupported expression or non-numeric operands */ }
    if(result){
      const changed=JSON.stringify(ids)!==JSON.stringify(result.ids)||
        (count&&value[count]!==result.ids.length)||(sum&&value[sum]!==result.total);
      if(changed){
        value[idKey]=result.ids;
        if(count)value[count]=result.ids.length;
        if(sum)value[sum]=result.total;
      }
      return !!changed;
    }
  }
  if(count&&Number.isInteger(value[count])&&value[count]!==ids.length)issues.push('목록 길이와 건수가 다릅니다.');
  if(/중복\s*(?:없이|없는|제거)|한 번만|unique|distinct/i.test(user)&&ids.length!==new Set(ids).size)issues.push('고유 목록에 중복된 ID가 있습니다.');
  if(table&&ids.every(x=>typeof x==='string')){
    const original=new Map(table.rows.map(row=>[row[0],row]));
    if(ids.some(id=>!original.has(id)))issues.push('원본에 없는 ID가 포함되었습니다.');
    const cols=table.cols.flatMap((c,i)=>i>0&&numeric.test(c)?[i]:[]);
    if(sum&&cols.length===1&&original.size===table.rows.length&&/합계|합산|총합|\bsum\b/i.test(user)){
      const amounts=ids.map(id=>original.get(id)?.[cols[0]]);
      if(amounts.every(integer)&&amounts.reduce((n,v)=>n+Number(v),0)!==value[sum])issues.push('선택한 행의 합계와 응답 수치가 다릅니다.');
    }
  }
  return false;
}
