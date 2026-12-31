// Only normalize unambiguous prose in a buffered Ultra answer. No generation or I/O.
const circled='①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const isOrdered=xs=>xs.length>0&&xs.every((x,i)=>x===circled[i]);
export function paragraphRule(user,numberOf) {
  if(!/문단|단락|\bparagraph/i.test(user)||user.length>60000)return;
  if(/예시.{0,12}(?:문단|단락)|(?:문단|단락).{0,9}(?:무시|필요 없|아니라|쓰지|금지)/.test(user))return;
  const each=/(?:각각|각\s*(?:항목|번호|질문|주제)(?:당|마다|별로)?)\s*(?:한|1)\s*(?:개\s*)?(?:문단|단락)|one paragraph (?:per|for each) (?:item|question|topic)/i.test(user);
  if(each){
    const labels=user.match(/[①-⑳]/g)||[];
    if(labels.length>=2&&isOrdered(labels))return {count:labels.length,each:true,
      joinLabels:!/(?:하위|세부)\s*(?:번호|항목별)|소제목|번호를?\s*(?:유지|보존)|인용문|그대로\s*(?:옮|인용)/.test(user)};
    const n=user.match(/(\d{1,2}|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(?:개(?:의)?\s*)?(?:항목|질문|주제)/);
    if(n&&numberOf(n[1]))return {count:numberOf(n[1]),each:true};
    return;
  }
  const m=user.match(/(정확히\s*|총\s*)?(\d{1,2}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(?:개\s*)?(?:문단|단락)\s*(이내|이하|만|으로|로|씩|이상|정도)?/)
    ||user.match(/\b(exactly|at most)\s+(\d{1,2}|one|two|three|four|five)\s+paragraphs?\b/i);
  if(!m||(!m[1]&&!m[3])||/씩|이상|정도/.test(m[3]||'')||/(?:마다|각|각각|부터|~|-)\s*$/.test(user.slice(0,m.index)))return;
  const n=numberOf(m[2]);
  if(n)return {count:n,max:/이내|이하|at most/i.test(m[0]),each:false};
}

// Only join full prose sentences under the same explicit parent. Other
// structures, references to numbered children and missing groups stay intact.
function mergeLabelledBlocks(blocks,count){
  if(blocks.length<=count||blocks.length>80)return;
  const groups=[];
  for(const block of blocks){
    const m=block.match(/^([①-⑳])(?:-([1-9]\d?))?[ \t]+([^\r\n]+[.!?。])$/);
    if(!m||/[①-⑳|\x60]|^(?:[>#~*+-]|\d+[.)]\s)/.test(m[3]))return;
    const [,label,sub,sentence]=m;
    const idx=circled.indexOf(label);
    if(idx===groups.length)groups.push({label,numbered:!!sub,parts:[]});
    if(idx!==groups.length-1)return;
    const group=groups[idx];
    if(group.numbered!==!!sub||(sub&&Number(sub)!==group.parts.length+1))return;
    group.parts.push(sentence);
  }
  if(groups.length!==count||groups.some(g=>g.numbered&&g.parts.length<2))return;
  return groups.map(g=>g.label+' '+g.parts.join(' ')).join('\n\n');
}

export function paragraphs(rule,text,issues) {
  if(!rule||!text||text.length>150000)return text;
  const lines=text.trim().split(/\r?\n/);
  const marks=lines.flatMap((s,i)=>{
    const m=s.match(/^\s*(?:\*\*)?(?:([①-⑳])|(\d{1,2})[.)]\s)/);
    return m?[{i,number:m[1]?circled.indexOf(m[1])+1:Number(m[2])}]:[];
  });
  const blocks=text.trim().split(/\r?\n[ \t]*\r?\n(?:[ \t]*\r?\n)*/);
  if(rule.joinLabels){
    const joined=mergeLabelledBlocks(blocks,rule.count);
    if(joined)return joined;
  }
  if(rule.each&&marks.length&&marks[0].i===0&&marks.every((m,j)=>m.number===j+1)){
    if(marks.length!==rule.count){
      issues.push('항목별 한 단락 요청 · '+rule.count+'개 중 '+marks.length+'개 번호 확인');
      return text;
    }
    // Don't flatten a table, nested list, code sample, quote, or math block.
    if(!lines.some(s=>/^(?:\s*(?:[#>|~]|```|\$\$)|\s{2,}[-*+]\s)|\|\s*$/.test(s))){
      return marks.map(({i},j)=>lines.slice(i,marks[j+1]?.i??lines.length)
        .map(s=>s.trim().replace(/^[-*+]\s+/,'')).filter(Boolean).join(' ')).join('\n\n');
    }
  }
  if(blocks.length>rule.count||(!rule.max&&blocks.length!==rule.count))
    issues.push('요청 '+rule.count+'단락'+(rule.max?' 이내':'')+' · 응답 '+blocks.length+'단락');
  return text;
}

// Only flag likely grammatical insertions. Keep ordinary Hanja, names,
// quoted sources, links and code out of this check.
export function checkKoreanProse(user,text,issues){
  if(user.length>50000||text.length>100000||!/한국어(?:로|만|\s+(?:문장|설명|답변|안내|공지|이야기))/.test(user)
      ||/중국어|한중|중문|간체|번체|한자|병기|번역|원문\s*그대로|다국어|교정하지/.test(user))return;
  const prose=text.replace(/\x60{3}[^]*?\x60{3}|\x60[^\x60\n]*\x60|https?:\/\/\S+|“[^”\n]*”|‘[^’\n]*’|"[^"\n]*"|'[^'\n]*'|「[^」\n]*」|《[^》\n]*》|\([^()\n]*\)|^[ \t]*>.*/gm,' ');
  for(const m of prose.matchAll(/([가-힣])\s*([\u3400-\u9fff]{3,24})\s*(?=[가-힣])/gu)){
    const phrase=m[2];
    if(user.includes(phrase)||!/(?:这[个些种样里]|那[个些种样里]|我们|他们|应该|因为|对于|并且|可以说|如果说|实际上|因此应|需要注意|意味着)/.test(phrase))continue;
    issues.push('한국어 본문 중 다른 언어가 섞인 구절을 확인하세요 · '+phrase);
    return;
  }
}

// HTTP Semantics, status code registry in RFC 9110 §18.3.
// https://www.rfc-editor.org/rfc/rfc9110.html#section-18.3
// Keep the unused entries. Some classes have gaps and codes defined elsewhere.
const statusSections=new Map();
for(const [group,codes] of [
  [2,[100,101]],
  [3,[200,201,202,203,204,205,206]],
  [4,[300,301,302,303,304,305,306,307,308]],
  [5,[400,401,402,403,404,405,406,407,408,409,410,411,412,413,414,415,416,417,418,421,422,426]],
  [6,[500,501,502,503,504,505]]
])codes.forEach((code,i)=>statusSections.set(String(code),'15.'+group+'.'+(i+1)));

// Check the label and fragment against the primary section, not just each
// other. Only handle unambiguous, single-status citations requested by name.
export function checkStatusSections(user,text,issues){
  if(user.length>30000||text.length>100000||!/\bRFC\s*9110\b/i.test(user)||
     !/(?:절|섹션|§|\bsection)/i.test(user)||!/(?:URL|링크|주소|link)/i.test(user)||
     /반례|오답|그대로|번역|틀린\s*예|오류\s*예|incorrect example|verbatim|translate/i.test(user)||
     /\bRFC\s*(?!9110\b)\d{3,5}/i.test(user))return;
  const asked=new Set(user.match(/\b[1-5]\d{2}\b/g));
  if(!asked.size)return;
  const wrong=[];
  for(const line of text.split(/\r?\n/)){
    const code=line.match(/^\s*(?:[-*|]\s+)?(?:\*{1,2}|\x60)?(?:HTTP\s+)?([1-5]\d{2})\b/i)?.[1];
    const expected=statusSections.get(code);
    if(!expected||!asked.has(code))continue;
    const links=[...line.matchAll(/https?:\/\/(?:www\.)?rfc-editor\.org\/rfc\/rfc9110\.html#section-(15\.\d+\.\d+)(?![\w-]|\.\d)/ig)];
    if(links.length!==1)continue;
    const intro=line.slice(0,links[0].index);
    if((intro.match(/\b[1-5]\d{2}\b/g)||[]).length!==1)continue;
    const labels=[...intro.matchAll(/(?:§|Section\s*|제\s*)\s*(15\.\d+\.\d+)(?![\d]|\.\d)/ig)];
    if(labels.length!==1)continue;
    if(links[0][1]!==expected||labels[0][1]!==expected)wrong.push(code+' → §'+expected);
  }
  if(wrong.length)issues.push('RFC 9110 상태 코드의 절 번호와 링크를 확인하세요 · '+[...new Set(wrong)].join(', '));
}

// Only citation-shaped markers at a sentence boundary with an actual source list.
// Exclude source code, TeX, literal URLs, footnotes and exponent notation.
export function repairCitations(text,sources,validLink,issues){
  if(!sources.length||!text.includes('^')||text.length>150000)return text;
  let fence='',math=false;
  return text.split('\n').map(line=>{
    const marker=line.trimStart().match(/^(`{3,}|~{3,})/)?.[1]?.[0];
    if(marker){if(!fence)fence=marker;else if(marker===fence)fence='';return line}
    if(fence||/^(?: {4}|\t)/.test(line))return line;
    if(line.includes('$$')){if(line.split('$$').length%2===0)math=!math;return line}
    if(math)return line;
    return line.replace(/`+[^`\n]*`+|https?:\/\/[^\s]+|\$[^$\n]*\$|([.!?。])([ \t]*)\^([1-9]\d{0,3}(?:[ \t]*,[ \t]*[1-9]\d{0,3})*)(?![ \t]*\^)(?=[ \t]*(?:$|\r?$|[(（\[]|[가-힣A-Za-z]))/g,
      (token,punct,space,numbers,offset)=>{
        if(!numbers||/\d$/.test(line.slice(0,offset))&&punct==='.')return token;
        if(numbers.split(',').every(n=>validLink(sources[Number(n)-1])))return token.trimEnd()+'^';
        issues.push('인용 번호의 출처를 확인해 주세요.');
        return token;
      });
  }).join('\n');
}

// When a draft explicitly mixes units, identify its source only for a unique exact
// cross-match between two absolute changes in the supplied pair of periods.
export function auditChange(user){
  if(user.length>30000||!/감사|검토|검증|판정|잘못/.test(user)||!/근거|설명|단위/.test(user)||
     /요약만|수치만|이내|글자|번역|각색/.test(user))return;
  const sections=user.match(/원자료\s*[:：][ \t]*([^\n]{1,2000})\n(?:발표\s*)?초안\s*[:：][ \t]*([^\n]{1,2000})/);
  if(!sections)return;
  const periods=sections[1].match(/(?:지난|전)\s*(달|주|분기|월|년|해)\s+([^.]+)\.\s*이번\s*\1\s+([^.]+)\./);
  if(!periods)return;
  const scan=s=>s.split(/,\s+(?=[가-힣])/).map(w=>w.trim().match(/^([가-힣 ]{1,20}?)\s+(\d{1,3}(?:,\d{3})+|\d{1,9})(건|명|회|개)$/));
  const before=scan(periods[2]),after=scan(periods[3]);
  if(before.length!==after.length||before.some((a,i)=>!a||!after[i]||a[1]!==after[i][1]||a[3]!==after[i][3]))return;
  const changes=before.map((a,i)=>{
    const start=Number(a[2].replaceAll(',','')),end=Number(after[i][2].replaceAll(',',''));
    return {label:a[1],unit:a[3],start,end,delta:end-start};
  });
  if(new Set(changes.map(t=>t.label)).size!==changes.length)return;
  const hits=[];
  for(const m of sections[2].matchAll(/([①-⑳])\s*([가-힣 ]{1,20}?)(?:이|가|은|는)\s*(\d{1,9})(건|명|회|개)\s*(증가|감소)/g)){
    const target=changes.find(t=>t.label===m[2]&&t.unit===m[4]);
    const amount=Number(m[3])*(m[5]==='증가'?1:-1);
    const other=changes.filter(t=>t.delta===amount);
    if(target&&amount!==0&&target.delta!==amount&&other.length===1&&other[0].unit!==m[4])
      hits.push({mark:m[1],target,other:other[0],direction:m[5]});
  }
  if(hits.length===1)return hits[0];
}

export function explainChange(rule,text){
  if(!rule||text.length>60000||/```/.test(text))return text;
  const {mark,target,other,direction}=rule;
  const lines=text.split('\n'),index=lines.findIndex(s=>s.includes(mark));
  if(index<0||lines.filter(s=>s.includes(mark)).length!==1)return text;
  const line=lines[index],plain=line.replace(/[,*_ ]/g,'');
  const expected=Math.abs(target.delta)+target.unit,from=Math.abs(other.delta)+other.unit;
  // A suffix of a different quantity (e.g. 6 in 206) is not the change.
  const hasAmount=(s,v)=>new RegExp('(?<![\\d.])'+v).test(s);
  if(!line.includes(target.label)||!hasAmount(plain,expected)||!/(?:거짓|틀림|잘못|오류|부정확)/.test(line)||
    !/[.!?。][ \t\r]*$/.test(line)||line.includes('|')||line.includes('`')||line.match(/[①-⑳]/g)?.length!==1||
    hasAmount(text.replace(/[,*_ ]/g,''),from)||target.label.includes(other.label))return text;
  const mismatch=Math.abs(other.delta)+target.unit;
  // Replace a positive attribution with the right unit instead of appending a
  // duplicate. A quoted, disputed, negative or unrelated figure is not editable.
  const attributed=new RegExp('(^|\\s)'+mismatch+'[은는] (?='+other.label+'(?: 건수의|의)? '+direction+'분(?:\\([^()\\n]*\\))?이다\\.)');
  // For a full restatement, require the exact endpoints, metric and direction
  // in an affirmative, unquoted sentence before changing the unit in place.
  const start=other.start+other.unit,end=other.end+other.unit;
  const verb=direction==='증가'?'늘어난':'줄어든';
  const values='(?:[이가] '+start+'에서 '+end+'(?:으)?로 '+verb+' 수치(?:다|이다|입니다)| '+start+'→'+end+' '+direction+'분)';
  const restated=new RegExp('(^|[.!?。][ \\t]+)'+mismatch+'(?:[은는]| '+direction+'[은는]) (?='+other.label+values+'\\.(?:[ \\t]*(?:$|정정)))');
  const scoped=/["'“”‘’「」『』]/.test(line)?null:restated.test(line)?restated:attributed.test(line)?attributed:null;
  if(scoped){
    const topic=other.unit==='회'||other.unit==='개'?'는':'은';
    lines[index]=line.replace(scoped,(_,gap)=>gap+from+topic+' ');
  }else if(line.includes(other.label)&&(line.includes(direction+'분')||plain.includes(start)&&plain.includes(end)))return text;
  else lines[index]+=' '+other.label+' '+direction+'분은 '+from+'이다.';
  return lines.join('\n');
}

// For explicitly half-open incident intervals, a sum of the individual lengths
// double-counts overlap. Only rewrite a displayed equality that we can reproduce.
export function incidentMinutes(q,text) {
  if(q.length>12000||text.length>16000||!/실제 (?:오류|장애) 구간 합계/.test(q)||
     /단순 합|중복 포함|각각 합|서비스별|시간대|UTC|KST|점검 제외|영업시간/.test(q))return text;
  const range=q.match(/(?:오류|장애)[는가]\s+([^.\n]{1,750}직전)\s*발생/);
  if(!range)return text;
  const matches=range[1].split(/,\s*/).map(s=>s.match(/^([01]\d|2[0-3]):([0-5]\d)부터\s+(다음\s*날\s*)?([01]\d|2[0-3]):([0-5]\d)\s*직전$/));
  if(matches.length<2||matches.length>20||matches.some(m=>!m))return text;
  let day=0,previous=-1,end=0,total=0;
  const lengths=[];
  for(const [,h,m,next,eh,em] of matches){
    const start=day+(+h)*60+(+m);
    if(next)day+=1440;
    const stop=day+(+eh)*60+(+em);
    if(start<previous||stop<=start||stop-start>=1440||day>1440)return text;
    lengths.push(stop-start);
    total+=Math.max(0,stop-Math.max(end,start));
    previous=start;end=Math.max(stop,end);
  }
  const sum=lengths.reduce((x,y)=>x+y,0);
  if(sum===total)return text;
  return text.replace(/(실제 (?:오류|장애) 구간 합계(?:는|:)?\s*)((?:\d{1,4}\s*\+\s*)+\d{1,4})\s*=\s*(\d{1,5})분(?=[.。]\s*(?:\n|$))/g,
    (term,label,expression,result)=>expression.replace(/\s/g,'')===lengths.join('+')&&+result===sum
      ?label+'중복 '+(sum-total)+'분을 제외한 '+total+'분':term);
}
