// Checks for explicitly constrained Korean writing. No text substitutions.
// Leave open-ended or metaphorical requests to the author.
const isFiction=/이야기|소설|동화|단편/;
const indirect=/예시|비평|번역|각색|요약|은유|암시|간접|선택|또는|거나|쓰지\s*않아도|언급하지|드러내지|숨긴|숨기|생략|패러디/;
const rediscovery=/(?:잃어\s*버린|분실한|잃었던|잃어버렸던|잃은)\s+([가-힣]{1,15})[을를]\s*(?:다시\s*)?(?:발견(?:하는|한다|한|하게)|(?:찾아내|되찾|찾)(?:는|게|는다))/;
function priorLoss(item,text){
  // Common unrelated actions (losing one's way, seeking shelter, weather
  // recurring) cannot establish that the recovered object was once missing.
  const relevant=text
    .replace(/(?:길|정신|방향|균형|용기|희망|말|이성|의식|힘|기억)(?:을|를)\s*잃[가-힣]*/g,s=>s.startsWith(item)?s:'')
    .replace(/(?:비를 피할 곳|쉼터|피난처|그늘|화장실|역|길)(?:을|를)\s*찾[가-힣]*/g,s=>s.startsWith(item)?s:'');
  if(/잃|분실|유실|사라|잊|놓쳤|놓친|흘리|흘린|흘렸|두고\s*(?:온|왔)|없어|없던|못\s*찾|행방|자취|온데간데|감쪽같|돌아[오온왔]|찾|되돌|헤매|헤맸|뒤지|뒤진|뒤졌|얼마\s*만|(?:년|달|일|주|시간)\s*만에|떠난|포기|그리워|애타|수소문|보이지\s*않|못\s*보|기다리|기다린|놓고\s*(?:온|왔)|간직할\s*수\s*없|볼\s*수\s*없|수년째|오랜만|재회/.test(relevant))return true;
  return relevant.split(/[.!?。\n]/).some(s=>s.includes(item)&&/다시|재발견|되살아/.test(s));
}

// Only enforce a literal set of numbered phrases when the author explicitly
// asks for each exactly once. Parsing uncertainty must not create a warning.
function requiredPhrases(user){
  const specs=user.match(/(\d{1,2}\s*[행줄]에\s+[^.!?。\n]{1,150}?)[을를]\s+그대로\s+(?:한|1)\s*번씩\s*(?:넣|포함|쓰|사용)/);
  if(!specs)return [];
  const entries=specs[1].split(/\s*,\s*/).map(s=>s.match(/^(\d{1,2})\s*[행줄]에\s+["'“‘]?([가-힣a-zA-Z0-9 ]{1,40})["'”’]?$/));
  if(entries.length<2||entries.some(m=>!m||!+m[1]))return [];
  const phrases=entries.map(([,n,s])=>[+n,s.trim()]);
  if(phrases.some(([,p],i)=>!p||phrases.some(([,other],j)=>i!==j&&other.includes(p))))return [];
  return phrases;
}

export function checkStory(user,text,issues){
  if(user.length>3000||text.length>6000||!/[가-힣]/.test(text)||
     !isFiction.test(user)||/비평|검토|번역|요약|예시로|다음\s*(?:글|이야기)을?\s*읽/.test(user))return;
  const event=!indirect.test(user)&&user.match(rediscovery);
  if(event&&text.includes(event[1])&&!priorLoss(event[1],text))
    issues.push('이야기에서 '+event[1]+'의 분실과 재발견을 잇는 단서를 확인하세요.');

  if(!/(?:정확히|매\s*줄|각\s*줄|줄마다|첫\s*글자)/.test(user)||/예시|무시|선택|자유|생략|권장|제약\s*없이/.test(user))return;
  const rows=text.split(/\r?\n/);
  const head=user.match(/(?:각\s*)?줄의?\s*첫\s*글자[를는]?\s*(?:차례로|순서대로)?\s*(?:읽으면|이어\s*붙이면)?\s*["'“‘]([가-힣A-Za-z]{2,40})["'”’](?:이어야|여야|이\s*되|가\s*되|로\s*시작)/);
  if(head&&rows.map(s=>s.trimStart()[0]||'').join('')!==head[1])
    issues.push('각 줄 첫 글자가 요청한 순서와 다릅니다.');
  const length=user.match(/공백(?:과\s*|[·,]\s*)(?:마침표|문장부호)(?:를)?\s*포함(?:해|하여)?\s*각(?:\s*줄(?:은|이)?)?\s*(\d{1,4})자\s*이상\s*(\d{1,4})자\s*이하/);
  if(length&&+length[1]<=+length[2]){
    const bad=[];
    rows.forEach((s,i)=>{
      // Skip cases where code point, grapheme and UTF-16 counts can differ.
      if(/[\p{M}\u200d\uD800-\uDFFF]/u.test(s)||s.length!==[...s].length||s!==s.normalize('NFC'))return;
      if(s.length<+length[1]||s.length>+length[2])bad.push((i+1)+'행 '+s.length+'자');
    });
    if(bad.length)issues.push('글자 수 제한 · '+bad.slice(0,5).join(', '));
  }
  if(/(?:매|각)\s*줄\s*끝은\s*마침표(?:이며|이고|로|다)/.test(user)&&rows.some(s=>!/[.。]$/.test(s.trimEnd())))
    issues.push('마침표로 끝나지 않은 줄이 있습니다.');
  for(const [n,phrase] of requiredPhrases(user)){
    if(!rows[n-1]?.includes(phrase)||text.split(phrase).length!==2)
      issues.push(n+'행 지정 구절의 위치·횟수 확인 · '+phrase);
  }
  const forbidden=user.match(/([가-힣]{1,20}(?:\s*,\s*[가-힣]{1,20}?){1,10})(?:이?라는)\s*단어는\s*쓰지\s*(?:않|마|말)/);
  if(forbidden){
    const words=text.match(/[가-힣]+/g)||[];
    for(const term of forbidden[1].split(/\s*,\s*/)){
      if(words.some(w=>w.startsWith(term)&&/^(?:은|는|이|가|을|를|과|와|의|도|처럼|보다|에서|으로|에|만)?$/.test(w.slice(term.length))))
        issues.push('사용 금지 단어 · '+term);
    }
  }
}
