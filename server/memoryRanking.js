// Retrieval evidence only. Neither a vocabulary match nor a high score can
// override a user decision. Use ordinary words so old FTS5 indexes still work.
import {normalize} from './memoryIndex.js';

// Bilingual operations and common technical concepts. Expansion is a separate
// candidate path: retain the original names, punctuation and ID queries.
const groups=[
 ['인증','인증서','certificate','tls','ssl','certification','인증 기관','공개키','인증 기관 서명'],
 ['로그인','접속','log in','signin','sign in','login','계정','account'],
 ['잠금','잠기','차단','기회','lockout','locked','틀리','실패'],
 ['비밀번호','암호','password','passphrase','패스워드'],
 ['개인정보','개인 정보','privacy','personal data','민감','신상','개인 식별'],
 ['보안','보호','보안성','security','secure','기밀','비밀'],
 ['권한','허가','접근 제어','access control','permission','authorization'],
 ['서버','호스트','server','host'],['네트워크','망 연결','network','통신망'],
 ['동기화','sync','synchronize','동기화하다'],['알림','공지','notification','notify','alert'],
 ['지연','지체','느리','느려','latency','응답 시간','응답시간','걸리는 시간'],
 ['성능','속도','처리량','performance','throughput','병목'],
 ['내보내기','추출','export'],['가져오기','불러오기','import'],
 ['실행','구동','run','execute','실행하기'],['빌드','컴파일','build','compile','실행 파일','바이너리','패키징'],
 ['윈도우','윈도','windows','win32','win64'],['리눅스','linux','ubuntu','우분투'],
 ['배포','출시','deploy','deployment','release','롤아웃','버전 올리','반영','게시'],
 ['스테이징','staging','사전 환경','시험 환경','검증 환경','테스트 환경'],
 ['운영','실서버','실서비스','production','프로덕션'],
 ['환경','환경설정','environment','설정값','설정','configuration','config'],
 ['버전','판본','version','revision','릴리스'],
 ['순서','순차','절차','단계','procedure','sequence','과정'],
 ['복원','복구','되살','되돌리','살리','restore','recover','recovery','롤백','rollback'],
 ['백업','사본','복사','backup','back up','여분','복제본'],
 ['데이터베이스','database','db','테이블','관계형 데이터','관계형','sql'],
 ['기록','로그','log','history','이력','내역'],['보존','보관','retention','유지 기간','남아','남겨','보유 기간'],
 ['기간','기한','만료','유효','지속','언제까지','갱신','expiry','duration','expire'],
 ['삭제','지우','없애','제거','delete','remove','purge'],
 ['검색','조회','찾는','찾기','search','retrieval','색인','인덱스'],
 ['문서','자료','서류','document','documentation','docs','매뉴얼'],
 ['경로','폴더','디렉터리','folder','path','directory','위치'],
 ['캐시','cache','임시 저장','저장값','로컬 사본','예전 값','이전 값','캐싱'],
 ['무효화','초기화','비우','폐기','invalidate','invalidation','만료 처리','삭제'],
 ['오류','버그','문제','bug','failure','error','exception','에러'],
 ['병합','merge','통합','합칠','합치','합쳐','합병'],['브랜치','분기','분기점','branch','pull request','git'],
 ['검토','검수','리뷰','점검','review','audit','checker'],
 ['승인','허용','approve','approval','allowed','허락'],
 ['결제','지불','돈을 내','돈을 낼','납입','대금','payment','pay','청구'],
 ['비용','요금','금액','가격','과금','예산','budget','price','cost','billing'],
 ['모바일','스마트폰','휴대폰','핸드폰','mobile','휴대전화'],
 ['색상','색깔','빛깔','컬러','color','colour','색채'],
 ['글꼴','서체','폰트','font','타이포그래피'],['화면','인터페이스','화면 구성','screen','interface','ui'],
 ['접근성','accessibility','a11y','마우스 없이','보조 기술','스크린 리더'],
 ['키보드','자판','keyboard','단축키','키 입력'],
 ['번역','다국어','외국어','현지화','localization','translation','translate','i18n','언어별'],
 ['서명','날인','도장','서명란','전자서명','signature','signatory'],
 ['문서','서류','종이','인쇄물','계약서','paperwork'],
 ['문서화','지침서','가이드','안내서','guide','handbook'],
 ['음성','발음','읽어주','낭독','음성합성','음성 인식','tts','speech','pronunciation'],
 ['발화','말하','발음','낭독','utterance'],
 ['오타','교정','오류','잘못','틀리게','typo','misspell','incorrect'],
 ['청구서','계산서','세금계산서','invoice'],['계약','협약','계약서','contract','agreement'],
 ['갱신','만료','연장','유효기간','renew','expiration'],
 ['일정','일시','시간표','스케줄','schedule','calendar'],
 ['주소','링크','url','link','하이퍼링크'],['음악','악곡','노래','song','music'],
 ['메모리','기억','memory','회상','기억력'],['설정','옵션','option','settings','구성'],
 ['테스트','시험','검증','test','tests','validation','testing'],
 ['데이터','자료','data'],['문제','장애','이슈','incident','issue','outage'],
];
const index=groups.map(words=>[words,new RegExp(words.map(t=>/^[a-z]/.test(t)?'\\b'+t+'(?:s|ed|ing)?\\b':t).join('|'),'iu')]);
const concepts=t=>index.flatMap(([,re],i)=>re.test(t)?[i]:[]);
export function expandQuery(query,covered=[]){
  const titles=covered.map(m=>m.title||'').join('\n');
  const q=normalize(query).slice(-850);
  if(q.length<2||q.length>220||/^([@#]|mem_)|^[\w-]*\d[\w-]*$/i.test(q))return '';
  const ids=concepts(q).slice(0,5);
  const out=new Set();
  for(const i of ids){
    if(titles&&index[i][1].test(titles))continue;
    for(const word of index[i][0].slice(0,3))if(!q.includes(word)&&!word.includes(' '))out.add(word);
  }
  return [...out].slice(0,8).join(' ');
}
const words=s=>normalize(s).match(/[\p{L}\p{N}_.-]{2,70}/gu)||[];
const suffix=/(?:으로부터|에서는|에서도|부터|은|는|와|의|에|을|를|가|이|에서|으로|까지|하고|로|하기|인가요|이라면|했지|했던)$/u;
const fillers=new Set('어떻게 알려 공지 알려줘 내용 여기 대해 이전 말한 정한 부탁 언제 어떻게 계속 다시 진행해 이번 어때 경우 하면 전에 해서 해야 대한 우리 관련 해줘 알려주세요 the for and why how what did should can when with'.split(' '));
function stems(q){
  return [...new Set(words(q).map(w=>/^[가-힣]{3,}$/.test(w)?w.replace(suffix,''):w)
    .filter(w=>w.length>=2&&!fillers.has(w)))].slice(-18);
}
// Model-facing excerpts and the reranker should include a hit deep in a long
// record. The complete stored string is always retrieved by its ID.
export function passageWindow(raw,query,limit=860){
  if(!query||raw.length<=limit)return raw;
  const list=stems(query),context=normalize(raw);
  const head=Math.floor(limit*.19);
  let best=0,at=0;
  for(let start=0;start<context.length;start+=180){
    const window=context.slice(start,start+300);
    let score=0;
    for(const t of list)if(window.includes(t))score+=t.length+(/\d/.test(t)?10:0);
    if(score>best){best=score;at=start}
  }
  if(!at)return raw.slice(0,limit-5)+' […]';
  const start=Math.min(raw.length-limit+head+8,Math.max(head,at-35));
  return raw.slice(0,head)+' […] '+raw.slice(start,start+limit-head-9)+' […]';
}
export const canonical=t=>normalize(t).replace(/\d+/g,'#').replace(/\s+/g,' ');
export function rankEvidence(query,items,lexical,scores,{key,body,exact,limit,prior=()=>0,title=()=>'',adjusted,reference}){
  const q=normalize(query).slice(-950),intents=concepts(q),tokens=stems(q);
  const alias=intents.filter(i=>index[i][0].includes(q));
  const literal=/\d/.test(q),lex=new Map(lexical.map((m,i)=>[key(m),i]));
  const docs=items.map(m=>normalize(body(m)));
  const freq=tokens.map(t=>docs.reduce((n,d)=>n+Number(d.includes(t)),0));
  const byScore=scores?[...(reference||scores)].sort((a,b)=>a-b):[];
  const mid=byScore[Math.floor(byScore.length/2)]||0;
  const ranked=[];
  for(let i=0;i<items.length;i++){
    const item=items[i],text=docs[i],heading=normalize(title(item)),pos=lex.get(key(item));
    const neural=scores?.[i]||0;
    const hard=exact(item);
    let evidence=0,strong=0;
    for(let j=0;j<tokens.length;j++){
      const t=tokens[j];
      if(!text.includes(t))continue;
      const rare=Math.min(1,Math.log((docs.length+1)/freq[j])/3);
      evidence+=(heading.includes(t)?1.55:1)*(.3+rare);
      if(/\d/.test(t)&&t.length>=3)strong+=2.2;
    }
    let matches=0;
    for(const id of intents){
      const p=index[id][1];
      if(p.test(text)){matches++;evidence+=p.test(heading)?1.15:.73}
    }
    const grounded=pos!=null||strong>0||matches>=2||evidence>=1.6||
      (matches>=1&&intents.some(id=>index[id][1].test(heading)));
    if(!hard&&!grounded&&(!scores||neural<=.77||(neural<=mid+(adjusted?.length ? .008 : .018)&&neural<=.87)))continue;
    const related=hard||grounded||neural>mid+.03;
    // For full questions a high lexical rank can also describe a distractor.
    // Literal identifiers, exact concept names and explicit feedback stay strong.
    const soft=scores&&tokens.length>1&&!literal;
    const lexicalScore=(pos==null?0:(soft ? .002 : .024)/(1+pos*.18))+(alias.some(i=>index[i][1].test(heading)) ? .145 : 0);
    const lexicalWeight=soft ? (adjusted ? .008 : .003) : .017;
    const signal=Math.min(.12,lexicalWeight*evidence)+Math.min(.08,.035*strong);
    const weight=related?Math.min(.038,Math.max(-.06,prior(item))):0;
    const score=(hard?5:0)+(adjusted?.[i]??neural)+lexicalScore+signal+weight;
    ranked.push({item,score,hard,family:literal||hard?key(item):canonical(text),pos});
  }
  ranked.sort((a,b)=>b.score-a.score||(a.pos??Infinity)-(b.pos??Infinity));
  const kept=new Set(),result=[],extra=[];
  for(const row of ranked){
    if(!row.hard&&kept.has(row.family)){extra.push(row.item);continue}
    kept.add(row.family);result.push(row.item);
  }
  return result.concat(extra).slice(0,limit);
}
