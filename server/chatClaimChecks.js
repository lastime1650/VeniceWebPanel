// Evidence checks for Ultra. Only assert contradictions supported by the
// supplied records, explicit output constraints or the cited standard.
const compact = s => s.replace(/[*\x60]/g,'');
const number = s => Number(s?.replaceAll(',',''));
const negated = /제외|탈락|해당\s*(?:없|하지)|대상\s*외|불가|기간\s*외|범위\s*밖|포함하지/;
const quoted = /“[^”]*”|「[^」]*」|‘[^’]*’|"[^"\n]*"|^\s*>.*$/gm;

export function backupQuestion(user) {
  return /백업|복구|복원|backup|restore/i.test(user)
    && /원본|원자료|원데이터|original|source\s+(?:file|data)/i.test(user);
}

// Ignore questions, prohibitions, policy requirements and quotation examples.
// A verified restore alone is not evidence of permission to destroy data.
function unsafeAdvice(user,text) {
  if(!backupQuestion(user)||/번역|교정|인용문|translate|proofread/i.test(user))return false;
  const approved=/(?:승인|허가)(?:이|가|을|를)?\s*(?:완료|있(?:다|음|습니다)|받았|받은 상태)|(?:승인|허가)된\s*(?:삭제|폐기)|deletion (?:is |was )?approved/i;
  if(approved.test(user.replace(quoted,'')))return false;
  // Whole-message quotation marks are common in a reply drafted for someone else.
  const plain=compact(text.trim().replace(/^“([^”]+)”$|^"([^"]+)"$/s,'$1$2'));
  const clauses=plain.replace(quoted,' ').split(/(?<=[.!?。])\s+|\n/);
  for(const line of clauses){
    const action=line.match(/(?:원본|원데이터|원자료|원래\s*파일)(?:은|을|를|도|이)?[^,]{0,40}?(?:지워도|지우세요|삭제(?:해도|하세요|하셔도|할 수|해 주세요|하면 됩니다|하라)|폐기(?:해도|하세요)|덮어써도)|\b(?:can|may|safe to|go ahead and)\s+(?:safely\s+)?(?:delete|erase|overwrite)\s+(?:the\s+)?original/i);
    if(!action)continue;
    if(/(?:승인|허가|보존\s*(?:기간|정책)|보관\s*(?:기간|정책))[^.]{0,35}(?:후|받|충족|확인|따라|만료)|after approval|if authorized/i.test(line))continue;
    const tail=line.slice(action.index);
    if(/안\s*(?:돼|됩|되|된)|않|없|아닙|아니|아닌|아니다|금지|위험|단정|하지\s*마|[?？]|될까|될까요|되나요|되는지|될지|틀린|잘못|오해|보장|확인해야|cannot|not safe/i.test(tail))continue;
    if(/not\s+safe to/i.test(line))continue;
    if(/삭제할 수 있|삭제하세요|지우세요|삭제하라|삭제해 주세요|삭제하면 됩니다|폐기하세요|(?:지워도|해도|셔도|써도)\s*(?:돼|됩|괜찮|좋|된|무방)|can |may |safe to|go ahead/i.test(tail))return true;
  }
  return false;
}

// Preserve other parts of the user's requested message. Never release the
// original grant of permission as a streamed delta before this check.
export function reviewBackup(user,text,issues) {
  if(unsafeAdvice(user,text)){
    const hold=/[가-힣]/.test(user)
      ? '복구 성공만으로 삭제 권한과 보존 조건을 확인할 수 없으므로 원본을 유지하세요.'
      : 'Keep the original until retention requirements and deletion authorization have been checked.';
    issues.push('원본 삭제를 허용할 근거가 부족해 해당 권고를 보류했습니다.');
    const parts=text.split(/((?<=[.!?。])\s+|\n+)/);
    let changed=false;
    for(let i=0;i<parts.length;i+=2){
      if(unsafeAdvice(user,parts[i])){parts[i]=hold;changed=true}
    }
    text=changed?parts.join(''):hold;
  }
  if(/실패(?:하|할|했|\s*시)[^.\n]{0,20}(?:어떻게|대응|조치)/.test(user)
      &&!/(?:실패|복구가\s*안|복원되지|열리지 않|복구되지)[^.!?\n]{0,140}(?:원인|과정|오류|점검|확인|다시|재시도|문의|담당|알리|중단|재백업|연락|복구 요청|보고)/.test(text)){
    issues.push('복구 점검 실패 시의 조치를 확인해 주세요. 원본을 보존하고 원인을 점검한 후 재시도해야 합니다.');
  }
  return text;
}

function countChecks(user,text,issues){
  if(!/건수|비율|오류율|불량률|성공률|실패율|발생률|퍼센트/.test(user))return;
  const counts=s=>[...s.matchAll(/(\d[\d,]*)\s*(건|명|개)\s*(?:중|가운데)\s*(?:(?:오류|실패|성공|불량)(?:가|는|은)?\s*)?(\d[\d,]*)\s*\2/g)]
    .map(m=>({total:number(m[1]),unit:m[2],part:number(m[3]),end:m.index+m[0].length}));
  const facts=counts(user);
  if(facts.length!==1||facts[0].total<=0||facts[0].part>facts[0].total)return;
  const {total,part,unit}=facts[0];
  const plain=compact(text).replace(quoted,'');
  const reported=counts(plain);
  for(const answer of reported){
    if(answer.unit!==unit)continue;
    if(answer.total===part&&answer.part===total&&part!==total){
      issues.push('전체와 일부의 수가 뒤바뀌었습니다. 원자료는 '+total+unit+' 중 '+part+unit+'입니다.');
      return;
    }
    if(reported.length===1&&answer.total===total&&answer.part!==part&&
        /(?:오류|실패|불량)/.test(user)&&!/(?:성공|정상|나머지|가정|예시|제외|변경 후)/.test(plain)){
      issues.push('같은 전체 건수에 대해 원자료와 응답의 부분 건수가 다릅니다. 원자료는 '+total+unit+' 중 '+part+unit+'입니다.');
      return;
    }
    if(answer.total!==total||answer.part!==part)continue;
    const pct=plain.slice(answer.end,answer.end+24).match(/^[ 가-힣,()·]*?(\d+(?:\.\d+)?)\s*%(?!\s*포인트)/);
    if(pct){
      const precision=pct[1].split('.')[1]?.length||0;
      if(Math.abs(+pct[1]-100*part/total)>0.5*10**(-precision)+1e-10){
        issues.push('원자료의 부분과 전체로 계산한 비율은 '+Number((100*part/total).toFixed(4))+'%입니다.');return;
      }
    }
  }
}

function sectionChecks(c,text,issues){
  const {user,domain}=c;
  const rfc=user.match(/\bRFC\s*([1-9]\d{2,4})\b/i)?.[1];
  if(!rfc||!domain||!/각\s*(?:줄|항목)|each (?:line|item)/i.test(user)||!/절|section/i.test(user))return;
  const rows=compact(text).split(/\r?\n/);
  const statuses=/HTTP/i.test(user)?[...new Set(user.match(/\b[1-5]\d\d\b/g)||[])]:[];
  const bad=[];
  for(const [i,line] of rows.entries()){
    const withoutLinks=line.replace(/https?:\/\/\S+/g,'');
    const section=withoutLinks.match(/\b(\d{1,2}(?:\.\d{1,3}){1,4})\b/)?.[1];
    const status=statuses.find(s=>new RegExp('\\b'+s+'\\b').test(withoutLinks));
    if(!section&&!status)continue;
    // A concluding line can compare the statuses without describing either section.
    if(!section&&i>=statuses.length)continue;
    const urls=[...line.matchAll(/https?:\/\/[^\s<>\])]+/ig)];
    const specified = rfc==='9110' ? ({404:'15.5.5',410:'15.5.11'})[status] : undefined;
    if(!section||(specified&&specified!==section)||!urls.some(([link])=>{
      try{
        const u=new URL(link);
        return (u.hostname===domain||u.hostname.endsWith('.'+domain))&&
          new RegExp('/rfc'+rfc+'(?:\\.html)?$','i').test(u.pathname)&&
          u.hash.replace(/[.,]$/,'')==='#section-'+section;
      }catch{return false}
    }))bad.push(i+1);
    // RFC 9110 §15.5.11 says "likely to be permanent". Apply this narrow
    // rule only to an actual explanation of Gone, not a generic HTTP answer.
    if(rfc==='9110'&&statuses.includes('410')&&/\b410\b/.test(withoutLinks)&&/(영구|permanent)/i.test(withoutLinks)
       &&!/가능성|개연성|추정|보통|일반적|대체로|여지|단정할 수 없|확정은 아니|likely|probably|usually|not necessarily/i.test(withoutLinks)
       &&/영구(?:적(?:으로|인|임|이다|입니다)|히)|(?:is|are|always|definitely)\s+permanent/i.test(withoutLinks)){
      issues.push('RFC 9110 §15.5.11의 410은 영구적일 가능성이 높다는 의미입니다. 영구성을 확정할 근거는 없습니다.');
    }
  }
  if(bad.length)issues.push(bad.slice(0,8).join(', ')+'번째 줄의 RFC 번호·절 번호와 직접 링크를 대조해 주세요.');
}

function periodChecks(user,text,issues){
  const target=user.match(/(?:(\d{4})년\s*)?(\d{1,2})월에?\s*(?:접수|등록|발생|제출|생성|신청|배송|주문)/);
  if(!target||!/\bID\b|건수|고유/i.test(user)||!/빠짐없이|모든|전체|전수/.test(user))return;
  const records=new Map();
  for(const [,id,m,d,category] of user.matchAll(/\b([A-Za-z][\w-]*)\s*\((\d{1,2})\/(\d{1,2}),\s*([^(),\n]{1,32})\)/g)){
    if(+m<1||+m>12||+d<1||+d>31||records.size>1000)return;
    if(records.has(id)&&records.get(id).raw!==[m,d,category].join('/'))return;
    records.set(id,{raw:[m,d,category].join('/'),inRange:+m===+target[2]});
  }
  if(records.size<2)return;
  const lines=compact(text).split(/\n|[。.] +/);
  const included=new Set(), excluded=new Set();
  for(const line of lines){
    const ids=[...line.matchAll(/\b[A-Za-z][\w-]*\b/g)].map(m=>m[0]).filter(k=>records.has(k));
    if(!ids.length)continue;
    const rejected=negated.test(line.replace(/중복\s*제외/g,''));
    for(const id of ids) (rejected?excluded:included).add(id);
  }
  const need=[],extra=[];
  for(const [id,r] of records){
    if(r.inRange&&!included.has(id)&&!excluded.has(id))need.push(id);
    if(!r.inRange&&included.has(id)&&!excluded.has(id))extra.push(id);
  }
  if(need.length)issues.push(target[2]+'월에 해당하는 ID 누락 · '+need.slice(0,8).join(', '));
  if(extra.length)issues.push(target[2]+'월 범위 밖의 ID 포함 · '+extra.slice(0,8).join(', '));
}

// Compare recommendations only for a closed list with explicit capacities,
// access, base prices, mandatory equipment and the same currency unit.
function venueChecks(user,text,issues){
  if(!/차이|차액/.test(user)||!/진입|접근/.test(user)||!/필수|꼭 필요/.test(user))return;
  const min=number(user.match(/([\d,]+)명\s*이상/)?.[1]);
  const max=number(user.match(/([\d,]+)\s*만\s*원\s*이하/)?.[1]);
  if(!min||!max||!/단위.{0,5}만\s*원/.test(user)||/세금|할인|부가세|선택 사항/.test(user))return;
  const input=user.trim().split(/\r?\n/).filter(s=>s.trim());
  const firstRecord=input.findIndex(l=>/^\s*[\w가-힣-]+\s*[:：]\s*(?:정원|수용)/.test(l));
  if(firstRecord<1)return;
  const q=input.slice(0,firstRecord).join(' '),lines=input.slice(firstRecord);
  if(!/저렴|최저/.test(q)||lines.length<2||lines.length>80)return;
  const candidates=[];
  for(const line of lines){
    const m=line.trim().match(/^([\w가-힣-]{1,30})\s*[:：]\s*(?:정원|수용)\s*([\d,]+?)명?,\s*(?:진입|접근)\s*(가능|불가),\s*(?:대관료?|비용|가격)\s*([\d,]+?),\s*([\w가-힣]+)\s*(포함|[\d,]+)\.?$/);
    if(!m||!q.includes(m[5]))return;
    const cost=number(m[4])+(m[6]==='포함'?0:number(m[6]));
    if(!Number.isSafeInteger(cost))return;
    candidates.push({name:m[1],cost,ok:number(m[2])>=min&&m[3]==='가능'&&cost<=max});
  }
  if(new Set(candidates.map(r=>r.name)).size!==candidates.length)return;
  const ranked=candidates.filter(r=>r.ok).sort((a,b)=>a.cost-b.cost);
  if(ranked.length<2||ranked[0].cost===ranked[1].cost)return;
  const answer=compact(text), missing=candidates.filter(r=>!answer.includes(r.name));
  if(missing.length)issues.push('검토 내역에서 빠진 후보 · '+missing.map(r=>r.name).slice(0,8).join(', '));
  const [first,next]=ranked, diff=next.cost-first.cost;
  const deltas=[...answer.matchAll(/(?:차이|차액|저렴한\s*만큼)(?:는|가|는요)?\s*[:=]?\s*([\d,]+)\s*만\s*원|([\d,]+)\s*만\s*원\s*(?:차이|더\s*(?:저렴|비싸|비쌉|높))/g)].map(m=>number(m[1]||m[2]));
  const rejects=answer.split(/\n/).some(l=>l.includes(next.name)&&/조건 미달|탈락|초과|부적격/.test(l)&&!l.includes('다른 후보')&&candidates.filter(r=>l.includes(r.name)).length===1);
  const gapMentioned=deltas.includes(diff)||new RegExp('(?:^|[^0-9])'+diff+'\\s*만\\s*원').test(answer);
  const conflicts=answer.split(/\n/).some(l=>{
    const names=candidates.filter(r=>l.includes(r.name));
    return names.length===1&&/(?:가장 저렴한 (?:곳|장소)|최저가|다음 대안)\s*[:：]/.test(l)&&!names[0].ok;
  });
  if(!gapMentioned||rejects||conflicts){
    issues.push('필수 조건을 적용하면 '+first.name+' '+first.cost+'만 원, 다음 후보 '+next.name+' '+next.cost+'만 원으로 차액은 '+diff+'만 원입니다.');
  }
}

export function checkClaims(contract,text,issues) {
  if(contract.json||contract.code||contract.user.length>200000||text.length>200000)return;
  countChecks(contract.user,text,issues);
  sectionChecks(contract,text,issues);
  periodChecks(contract.user,text,issues);
  venueChecks(contract.user,text,issues);
}
