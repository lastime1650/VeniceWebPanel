// One-to-one localization checks. Do not translate, rewrite the answer, or
// treat a missing dictionary hit in unrestricted prose as evidence of error.
const assignment = /^([a-zA-Z_][\w.-]*[ \t]*=)(.*)$/;
const placeholder = /\{\{[^{}\r\n]{1,100}\}\}|\$?\{[\w.:-]+\}|%(?:\d+\$)?[dsif]\b/g;
const tokens = s => (s.match(placeholder)||[]).sort();
const content = s => s.replace(placeholder,' ').replace(/[’‘]/g,"'").replace(/\s+/g,' ').toLowerCase().trim();

function entries(s,format) {
  if(format==='json'){
    let obj;
    try {obj=JSON.parse(s)}catch{return}
    if(!obj||Array.isArray(obj)||typeof obj!=='object')return;
    const pairs=Object.entries(obj);
    if(pairs.every(([,v])=>typeof v==='string'))return pairs;
    return;
  }
  if(format==='text')return [['',s]];
  if(format==='rows')return s.split(/\r?\n/).filter(x=>x.trim()).map((line,i)=>[String(i+1),line]);
  const result=[];
  for(const line of s.split(/\r?\n/)){
    if(!line.trim())continue;
    const m=line.match(assignment);
    if(!m)return;
    result.push([m[1],m[2]]);
  }
  return result;
}

export function translationRule(user,json) {
  if(user.length>100000||!/(?:영어|영문|영역해|\benglish\b)/i.test(user))return;
  // Parse multi-line instructions before a contiguous localization block.
  const block=user.match(json?/\n[ \t]*\{(?=\s*")/:/\n(?=[a-zA-Z_][\w.-]*[ \t]*=)/);
  const split=block?.index??(user.includes('\n')?user.indexOf('\n'):user.search(/[:：](?=\s*["“‘']?[가-힣])/));
  if(split<0)return;
  const instruction=user.slice(0,split).trim();
  if(!/(?:영어|영문)(?:로|으로|\s*번역)|\b(?:into|to|in) (?:\w+ )?english\b/i.test(instruction)
    || !/번역|옮[겨기]|바꿔|바꾸|변환|현지화|translate|locali[sz]e/i.test(instruction)
    || /요약|번역하지|번역을?\s*(?:검토|평가|비교)|의미만|예시|용어집|summari[sz]e|do not translate|glossary/i.test(instruction))return;
  const body=user.slice(split+1).trim();
  if(!/[가-힣]/.test(body))return;
  const keys=/키|keys?\b|등호/i.test(instruction);
  const preserve=/유지|그대로|보존|바꾸지|변경하지|\b(?:keep|preserve|retain|unchanged)\b/i.test(instruction);
  const format=json?'json':assignment.test(body.split('\n',1)[0])?'lines':body.includes('\n')?'rows':'text';
  if(format==='rows'&&!/한\s*줄씩|줄마다|각\s*줄|줄바꿈.{0,8}(?:유지|보존)|line by line|each line/i.test(instruction))return;
  if(format==='text'&&body.length>500||['json','lines'].includes(format)&&(!keys||!preserve))return;
  const rows=entries(body,format);
  if(!rows?.length||rows.length>1000||new Set(rows.map(([k])=>k)).size!==rows.length)return;
  const limit=instruction.match(/(?:각\s*줄|한\s*줄|줄마다|줄당)[^.\n\d]{0,24}(\d{1,4})\s*자\s*(?:이하|이내)/);
  return {format,rows,
    order:/순서|order/i.test(instruction)&&!/순서.{0,8}(?:무관|자유|바꿔|변경해)|any order/i.test(instruction),
    variables:preserve&&/변수|플레이스홀더|중괄호|placeholder|variable|token/i.test(instruction),
    limit:['lines','rows'].includes(format)&&limit&&!/제외|빼고/.test(instruction)?Number(limit[1]):0,
    utc:/UTC.{0,12}(?:유지|그대로|보존)|(?:keep|preserve) UTC/i.test(instruction),
    noFree:/무료[^.]{0,25}(?:추가하지|넣지|금지)|(?:no|avoid|do not add) ['"]?free\b/i.test(instruction)
  };
}

// Require evidence of a specific loss in the corresponding field. A modifier
// on a different field or inside a variable is not evidence for this field.
function stateIssues(ko,en,miss) {
  const temporary=/임시\s*저장|임시로\s*저장|가저장/.test(ko);
  const permanent=/영구(?:히|적(?:으로)?)?\s*저장/.test(ko);
  if(temporary===permanent||/저장(?:하|되)?지\s*(?:않|마|말)|저장\s*(?:취소|안 함)/.test(ko))return;
  const draft=/\b(?:drafts?|unsent|unfinished|unpublished|pending|provisional(?:ly)?|temporary|temporarily|temp|in[- ]progress|interim|tentative(?:ly)?|short[- ]term|for (?:now|the time being)|not yet (?:sent|submitted|published)|before (?:submission|publication)|to finish|to resume)\b/;
  const durable=/\b(?:permanent(?:ly)?|indefinitely|for good|forever)\b/;
  const saved=/\b(?:saved?|stored?|kept|bookmarked|saves?|storage|bookmarks?)\b/;
  const parts=en.split(/[.!?;]+/);
  const clause=parts.find(s=>saved.test(s)||/\bdrafts?\b/.test(s))||en;
  const unqualified=/^(?:(?:hi|hello)[, ]*)?(?:, *)?(?:you have |you've got |there (?:are|is) )?(?:\d+ )?(?:items?|documents?|posts?|files?|notes?|messages?|emails?)$/;
  if(temporary&&!draft.test(clause)&&
    (durable.test(clause)||unqualified.test(clause.trim())||saved.test(clause)&&!/\b(?:until|expires?|for \d+|later|cache[ds]?)\b/.test(clause)))
    miss('임시 저장 상태');
  if(permanent&&draft.test(en)&&!durable.test(en))miss('영구 저장 상태');
}

const restricted=[
  [/업로드(?:만|에만)/,/\b(?:uploads?|uploading)\b/,'업로드'],
  [/다운로드(?:만|에만)/,/\b(?:downloads?|downloading)\b/,'다운로드'],
  [/로그인(?:만|에만)/,/\b(?:log[ -]?ins?|log(?:ging)? in|sign[ -]?ins?|sign(?:ing)? in)\b/,'로그인'],
];
function actionIssues(ko,en,miss) {
  if(/(?:파일|폴더|문서)(?:의)?\s*이름을?\s*(?:먼저\s*)?(?:바꾸|변경)/.test(ko)
    &&!/\b(?:renam\w*|name[ds]?|filenames?|naming)\b/.test(en))miss('이름 변경');
  if(/덮어쓰지\s*(?:마|말|않)|덮어쓰기\s*금지/.test(ko)){
    const clause=en.split(/[.!?;]+/).find(s=>/\b(?:overwrit\w*|replac\w*|writ\w* over)\b/.test(s));
    if(clause?!/\b(?:not|no|never|avoid|without|prevent|instead of|rather than|before|skip)\b|n't\b/.test(clause)
      : !/\b(?:keep|preserve|intact|unchanged|leave|lose|protect|safe|clobber|destructive)\b/.test(en))
      miss('덮어쓰기 금지');
  }
  if(/자동(?:으로)?\s*(?:(?:요금|비용)(?:이|을)?\s*)?(?:결제|청구|과금)(?:가|이)?(?:되|하)?지\s*않/.test(ko)){
    const billing=en.split(/[.!?;]+/).filter(s=>/\b(?:charg\w*|bill(?:s|ing|ed)?|payments?|debit\w*|renew\w*)\b/.test(s));
    const manual=/\b(?:manual(?:ly)?|only (?:if|when|with)|opt[- ]in|unless|requires? (?:your )?(?:approval|consent|confirmation))\b/.test(en);
    if(!manual&&!billing.some(s=>/\b(?:not|no|never|without|zero)\b|n't\b/.test(s)))miss('자동 과금 부정');
    else if(!manual&&!/\b(?:auto\w*|by default|on its own|unless|without (?:your )?(?:approval|consent|permission))\b/.test(en))
      miss('과금의 자동 여부');
  }
  for(const [source,action,label] of restricted){
    if(!source.test(ko)||!/중단|일시\s*정지|중지/.test(ko))continue;
    const scope=en.replace(/\b(?:only|just) (?:for )?\d+ (?:min\w*|sec\w*|hours?|days?)\b/g,'');
    if(!action.test(en)||!/\b(?:only|just|solely|alone|exclusively|limited to|except|unaffected|everything else|other .{0,16}(?:available|normal|continue)|nothing else)\b/.test(scope))
      miss(label+'만 해당하는 범위');
  }
}

const durationUnits={초:1,분:60,시간:3600,일:86400};
function durationIssue(ko,en,miss) {
  const durations=[...ko.matchAll(/(\d+)\s*(초|분|시간|일)\s*(?:동안|간)/g)];
  if(durations.length!==1||/\d+\s*(?:시간|분)\s*\d+|\d\.\d|[~–-]\s*\d/.test(ko))return;
  const [,n,unit]=durations[0];
  const found=[...en.matchAll(/\b(\d+(?:\.\d+)?)[ -]*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|[smhd])\b/g)];
  if(!found.length&&!/\b(?:secs?|seconds?|mins?|minutes?|hrs?|hours?|days?|until|through|to|half|quarter|briefly)\b|\d[:h]\d.*\d[:h]\d/.test(en))
    miss('지속 시간 '+n+unit);
  if(found.length!==1||/\b(?:half|quarter)\b/.test(en))return; // Leave mixed units to the reader.
  const [,value,name]=found[0];
  const seconds={s:1,m:60,h:3600,d:86400}[name[0]];
  if(Number(n)*durationUnits[unit]!==Number(value)*seconds)miss('지속 시간 '+n+unit);
}

function utcIssue(ko,en,miss){
  const times=[...ko.matchAll(/\b(\d{1,2}):(\d{2})\s*utc/g)];
  if(!times.length)return;
  if(!/\butc\b/.test(en)){miss('UTC 표기');return}
  if(times.length!==1||/\d+:\d+.*\d+:\d+/.test(ko)||/오전|오후/.test(ko))return;
  const target=[...en.matchAll(/\b(\d{1,2}):(\d{2})\s*([ap]\.?m\.?)?(?:\s*utc)?/g)];
  const minutes=([,h,m,meridiem])=>
    60*(meridiem?Number(h)%12+(meridiem[0]==='p'?12:0):Number(h))+Number(m);
  const expected=minutes(times[0]);
  if(target.length===1&&target[0][0].includes('utc')){
    if(minutes(target[0])!==expected)miss('UTC 시각');
    return;
  }
  // A trailing zone may apply to both endpoints. Only compare an unambiguous
  // range with the original start and duration, allowing a midnight crossing.
  if(target.length!==2||!ko.includes(times[0][0]+'부터'))return;
  const [start,end]=target;
  const join=en.slice(start.index+start[0].length,end.index).trim();
  if(!/^(?:to|until|through|[-–—])$/.test(join)||!!start[3]!==!!end[3])return;
  const duration=ko.match(/(\d+)\s*(분|시간)\s*(?:동안|간)/);
  if(!duration||/\d+\s*시간\s*\d+|\d\.\d/.test(ko))return;
  const span=Number(duration[1])*durationUnits[duration[2]]/60;
  if(minutes(start)!==expected)miss('UTC 시작 시각');
  if(span<1440&&(minutes(end)-minutes(start)+1440)%1440!==span)miss('UTC 구간 길이');
}

export function checkTranslation(rule,text,issues) {
  const target=entries(text,rule.format);
  if(!target){
    if(rule.format!=='json'||!issues.length)issues.push('번역 결과의 키와 값 형식을 확인하세요.');
    return;
  }
  const byKey=new Map(target);
  if(rule.format==='rows'&&target.length!==rule.rows.length){
    issues.push('번역 대상 '+rule.rows.length+'줄 · 결과 '+target.length+'줄');
    return;
  }
  if(byKey.size!==target.length||target.length!==rule.rows.length||rule.rows.some(([k])=>!byKey.has(k)))
    issues.push('번역 키 누락·추가 또는 중복이 있습니다.');
  else if(rule.order&&target.some(([k],i)=>k!==rule.rows[i][0]))issues.push('번역 키 순서가 다릅니다.');
  const warnings=[];
  for(const [key,source] of rule.rows){
    const value=byKey.get(key);
    if(value===undefined)continue;
    const missing=[];
    const miss=x=>missing.push(x);
    if(rule.limit&&[...(rule.format==='lines'?key:''),...value].length>rule.limit)miss(rule.limit+'자 제한');
    if(rule.variables&&JSON.stringify(tokens(source))!==JSON.stringify(tokens(value)))miss('변수의 이름·괄호·횟수');
    const ko=content(source),en=content(value);
    if(/[가-힣]/.test(ko)){
      if(!en||ko===en)miss('미번역 또는 빈 값');
      else if(ko.length<=500&&en.length<=1000){
        if(rule.utc)utcIssue(ko,en,miss);
        if(rule.noFree&&!/무료|무상/.test(ko)&&/\b(?:free (?:trial|of charge)|at no cost|no[- ]cost|trial (?:is|for) free)\b/.test(en))miss('무료 의미 추가');
        stateIssues(ko,en,miss);
        actionIssues(ko,en,miss);
        durationIssue(ko,en,miss);
      }
    }
    if(missing.length)warnings.push((key?key.replace(/ *= *$/,'').slice(0,64)+' · ':'')+missing.join(', '));
  }
  if(warnings.length)issues.push('번역 대조 필요 · '+warnings.slice(0,5).join(' / ')+(warnings.length>5?' 외 '+(warnings.length-5)+'건':''));
}
