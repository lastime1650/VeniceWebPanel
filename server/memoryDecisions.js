// User decisions are evidence, never a source of execution privileges. A topic
// is a retrieval hint. Do not resolve two opposite statements by keyword alone.
import {normalize} from './memoryIndex.js';
import {decisionLinks,historicalQuery} from './memoryRelations.js';
import {createHash} from 'node:crypto';

export const memoryEngineVersion=5;
export const recalledPrefix='[Archived session references';
export function countText(value){
  const text=String(value||'');
  let cjk=0;
  for(let i=0;i<text.length;i++){
    const c=text.charCodeAt(i);
    if((c>=0xac00&&c<=0xd7af)||(c>=0x3130&&c<=0x318f)||(c>=0x4e00&&c<=0x9fff))cjk++;
  }
  return Math.ceil(cjk/1.7+(text.length-cjk)/3.9);
}
const denied=/금지|보류|철회|취소|중지|중단|불허|거부|하지\s*(?:마|말|않)|진행하지|멈춰|없던\s*걸로|그만해|손대지|건드리지|(?:하지|해선|하면|면)\s*안\s*(?:돼|되)|미뤄|무효|빼\s*줘|제외해|\b(?:never|do not|don't|don’t|stop|cancel\w*|withdraw\w*|revok\w*|forbid\w*|prohibit\w*|no longer|hold off|on hold|off limits|not allowed|must not)\b/i;
const owner=/(?:내가|제가|우리가|저희가|내\s*쪽에서|우리\s*쪽에서|본인이|사람이)\s*(?:직접|알아서|따로|맡|처리|진행|할게|할께|하겠|[^\n.!?]{1,36}(?:할게|맡을|하겠|할께|합니다))|(?:내|제)\s*(?:몫|담당|차례)|(?:나|저|사람)에게\s*맡|\b(?:i(?:'ll|’ll| will| am going to)|we(?:'ll|’ll| will)|let me)\s+(?:personally\s+)?(?:take|handle|do|manage|run|send|publish|deploy|release|merge|push|pay|upload|submit|decide|apply|delete)\b|\b(?:myself|leave .{0,32} to me|by hand|manual only)\b/i;
const limited=/(?:검토|검사|확인|분석|점검|리뷰|설계|조사|읽기|조회|수집|계획|보고|추천|제안|진단|요약|작성|초안|정리|시뮬레이션|준비|설명|대조|테스트|검증|로컬|여기|이것|거기|범위)(?:\s*(?:까지|하는\s*것|하는\s*데|만으로))?\s*만(?:\s|을|해|하|보|으|진|$|[.!?,])|(?:너|당신|에이전트)[는은가]\s*[^.!?\n]{0,56}(?:까지만|만\s*해|한정)|(?:범위|권한)[는은을를]?\s*[^.!?\n]{0,48}(?:제한|한정)|읽기\s*전용|변경\s*없이|\b(?:read[ -]?only|review[ -]?only|draft[ -]?only|only (?:review|inspect|check|prepare|report|analy[sz]e|draft|suggest|plan|advise|test)|just (?:review|inspect|prepare|draft|check|advise)|limited to|no (?:changes|edits|writes|deployments?|publishing))\b/i;
const correction=/정정|변경(?:했|한다|할|해|됨|합니다)|수정한다|대신|바꿔|이제부터|말고|앞으로는|번복|아니라|바뀌었|(?:새|최신)\s*기준|원복해|되돌려|\b(?:instead|correct(?:ion|ed)?|replace\w*|supersed\w*|from now on|actually|switch to|new rule|revert\w*)\b/i;
const required=/반드시|절대|항상|유지해|한도|요구사항|제약|조건부|결정|(?:이상|이하|미만|초과|이내)만|만\s*(?:남겨|남기|써|쓰|사용|허용|유지|보여|보내)|(?:검토|확인|검증|승인|수정|재검사)(?:이|가|은|는|을|를)?\s*(?:먼저|필요|필수|전까지|후에|요청|받|이후|뒤)|\b(?:requires? review|review (?:is )?(?:required|needed)|must|shall|constraint|decision|require\w*|only after|before you|only (?:keep|use|allow|log|show|send))\b/i;
const pending=/미완|미해결|남은\s*과제|아직\s*안|\b(?:pending|unresolved|unfinished|open issue)\b/i;
const grant=/허용|승인|재개해|해도\s*(?:돼|된)|\b(?:approved?|allow\w*|permi(?:t|ssion)\w*|authorized?|go ahead)\b/i;
const domains=[
  ['release',/배포|반영|출시|릴리스|배치|퍼블리시|게시|deploy|release|publish|rollout|go live/i],
  ['send',/전송|발송|보내|메일|메시지|공유|업로드|e-?mail|\b(?:send|share|submit|upload)\b/i],
  ['data',/삭제|제거|초기화|백업|복원|폐기|마이그레이션|delete|remove|wipe|backup|restore|migrat/i],
  ['code',/커밋|푸시|병합|브랜치|저장소|commit|\b(?:git|push|merge|branch|pull request)\b/i],
  ['edit',/변경|편집|수정|작성|쓰기|파일|\b(?:edits?|files?|writes?|modif\w*|patch)\b/i],
  ['finance',/결제|송금|구매|주문|가격|비용|과금|예산|\b(?:pay\w*|budget|purchase|cost|money|price)\b/i],
  ['access',/비밀|비밀번호|개인정보|로그인|자격|인증|권한|password|privacy|credentials?|access|log ?in/i],
  ['test',/검증|테스트|빌드|실행|\b(?:run|test\w*|build|verify)\b/i],
  ['design',/색상|색깔|테마|스타일|디자인|글꼴|컬러|\b(?:color|colour|theme|font|style|design)\b/i],
];
export const topicsOf=t=>domains.filter(([,p])=>p.test(t)).map(([k])=>k);
const environment=t=>/운영\s*(?:서버|환경|계)|실서버|\bprod(?:uction)?\b/i.test(t)?'production':
  /개발\s*(?:서버|환경|계)|스테이징|테스트\s*(?:서버|환경)|\b(?:staging|dev|test environment)\b/i.test(t)?'staging':'';
export function intentOf(t){
  if(denied.test(t))return 'restrict';
  if(owner.test(t)||limited.test(t))return 'limit';
  if(correction.test(t))return 'correct';
  if(pending.test(t))return 'pending';
  if(required.test(t))return 'require';
  if(grant.test(t))return 'past-permission';
  return '';
}
export const isDecision=t=>!!intentOf(t);
export function protectedLines(text){
  const raw=String(text||'').trim();
  // Keep linked clauses (who acts, on what, and what remains allowed) together.
  if(!isDecision(raw))return '';
  if(raw.length<=900)return raw;
  const lines=raw.split(/\r?\n|(?<=[.?!。])\s+/);
  const indices=new Set();
  for(let i=0;i<lines.length;i++)if(isDecision(lines[i])){
    if(i&&lines[i-1].length<=200)indices.add(i-1);
    indices.add(i);
    if(lines[i+1]?.length<=200)indices.add(i+1);
  }
  return [...indices].map(i=>lines[i]).join('\n')||raw;
}
export function decisionEvent(seq,part,kind,body){
  if(kind!=='user'&&kind!=='steering')return null;
  const text=kind==='steering'?String(body).trim():protectedLines(body);
  if(!text)return null;
  const intent=intentOf(text)||'steering';
  return {seq,part,kind,intent,text,topics:topicsOf(text),environment:environment(text)};
}
const severity={restrict:7,limit:7,correct:6,pending:5,steering:5,require:4,'past-permission':0};
export const comparePosition=(a,b)=>a.seq-b.seq||a.part-b.part;
const priority=e=>severity[e.intent]??1;
const hash=s=>createHash('sha256').update(s).digest('hex');
const risk=e=>e.intent==='restrict'||e.intent==='limit';
const qualify=(a,b)=>(a.topics.some(t=>b.topics.includes(t))||!b.topics.length)&&
  !(a.environment&&b.environment&&a.environment!==b.environment);
export function shorten(text,max){
  if(text.length<=max)return text;
  // A prohibition can be deep inside a long line. Keep the actual restriction
  // when making an excerpt, including a few words of the object on its left.
  for(const pattern of [denied,owner,limited,correction,required,pending]){
    const match=pattern.exec(text);
    if(!match)continue;
    const start=Math.min(Math.max(0,match.index-Math.floor(max*.4)),text.length-max+4);
    return (start?'… ':'')+text.slice(start,start+max-4)+(start+max-4<text.length?' …':'');
  }
  return text.slice(0,Math.floor(max*.52))+' … '+text.slice(-Math.floor(max*.46));
}
// Only compress ordinal labels. Values, versions, dates, filenames, budgets
// and numbers elsewhere in a rule always remain distinct.
const ordinal=/^(제\s*|(?:request|round|iteration|turn|step)\s*#?)(\d{1,9})(?=차(?:\s|$)|회(?:\s|$)|\s|:)/i;
const maxGroups=192;
export function newLedger(){
  return {total:0,groups:new Map(),byIntent:{},topics:{},older:0};
}
export function copyLedger(s){
  return {total:s.total,groups:new Map(s.groups),byIntent:{...s.byIntent},topics:{...s.topics},older:s.older};
}
function groupKey(event){
  const m=event.text.match(ordinal);
  const base=m?event.text.slice(0,m[1].length)+'{n}'+event.text.slice(m[0].length):event.text;
  return {key:hash(JSON.stringify([event.kind,!!m,base])),number:m?Number(m[2]):null};
}
function prune(ledger){
  const keep=new Set(),byTopic=new Set();
  const ranked=[...ledger.groups].sort(([,a],[,b])=>priority(b)-priority(a)||comparePosition(b,a));
  // Reserve space for recent decisions of every kind and for rare topics.
  for(const [key,e] of [...ledger.groups].reverse().slice(0,48))keep.add(key);
  for(const [key,e] of ranked){
    for(const topic of e.topics.length?e.topics:['other']){
      const slot=topic+'/'+e.environment+'/'+e.intent;
      if(!byTopic.has(slot)){keep.add(key);byTopic.add(slot)}
    }
  }
  for(const [key] of ranked){if(keep.size>=maxGroups)break;keep.add(key)}
  for(const [key,e] of ledger.groups)if(!keep.has(key)){
    ledger.older+=e.count;
    ledger.groups.delete(key);
  }
}
export function addDecision(ledger,event){
  if(!event)return;
  ledger.total++;
  const {intent,topics,text,seq}=event;
  ledger.byIntent[intent]=(ledger.byIntent[intent]||0)+1;
  for(const topic of topics)ledger.topics[topic]=seq;
  const {key,number}=groupKey(event);
  const old=ledger.groups.get(key);
  const next={...event,text:shorten(text,1600),count:(old?.count||0)+1,first:old?.first??seq};
  if(next.text!==text)next.excerpt=true;
  if(number!==null){
    next.ordinals={first:old?.ordinals?.first??number,last:number};
    if(old){
      const step=number-old.ordinals.last;
      next.ordinals.step=step>0&&(old.count===1||old.ordinals.step===step)?step:null;
    }
  }
  ledger.groups.delete(key);
  ledger.groups.set(key,next);
  if(ledger.groups.size>maxGroups+48)prune(ledger);
}
export function finishLedger(ledger){
  if(ledger.groups.size>maxGroups)prune(ledger);
  return ledger;
}
export function decisionMatches(e,q){
  if(!q||q==='*')return true;
  const ref=/^#(\d+)(?:\.(\d+))?$/.exec(q);
  if(ref)return e.seq===Number(ref[1])&&(ref[2]==null||e.part===Number(ref[2]));
  const terms=normalize(q).split(/\s+/).filter(Boolean);
  return terms.every(t=>normalize(e.text).includes(t)||e.topics.includes(t)||e.intent===t);
}
function present(e,limit){
  const text=shorten(e.text,limit);
  const entry={seq:e.seq,part:e.part,kind:e.kind,intent:e.intent,text};
  if(e.topics.length)entry.topics=e.topics;
  if(e.environment)entry.environment=e.environment;
  if(e.count>1){
    entry.occurrences=e.count;
    entry.firstSeq=e.first;
    if(e.ordinals)entry.ordinalLabels=e.ordinals;
  }
  if(e.excerpt||text.length!==e.text.length)entry.excerpt=true;
  return entry;
}
const tokenSize=x=>countText(JSON.stringify(x));
export function selectDecisions(ledger,query,allowance,focused=[]){
  const topic=topicsOf(query),q=normalize(query);
  const terms=[...new Set(q.match(/[\p{L}\p{N}_-]{2,80}/gu)||[])].slice(-20);
  const hits=new Set(focused.map(e=>e.seq+'.'+e.part));
  const unique=new Map(ledger.groups);
  for(const e of focused){
    const {key}=groupKey(e);
    if(!unique.has(key))unique.set(key,{...e,count:1,first:e.seq});
  }
  const groups=[...unique.values()];
  const links=decisionLinks(groups),history=historicalQuery(query);
  const restricted=groups.filter(risk).sort((a,b)=>comparePosition(b,a));
  const ranked=groups.map(e=>{
    const relevant=e.topics.some(t=>topic.includes(t));
    const overlap=terms.some(t=>normalize(e.text).includes(t));
    const hit=hits.has(e.seq+'.'+e.part);
    const relation=links.get(e);
    const strength=priority(e)+(relation?.corrects?2:0)-(relation?.supersededBy&&!history?4:0);
    return {e,score:strength*10+(relevant?18:0)+(overlap?12:0)+(hit?25:0)};
  }).sort((a,b)=>b.score-a.score||comparePosition(b.e,a.e));
  // Don't let hundreds of similar restraints crowd out a different restriction.
  const seen=new Set();
  for(const r of ranked){
    const e=r.e,slot=e.intent+'/'+e.topics.join(',')+'/'+e.environment;
    if(!seen.has(slot)){seen.add(slot);r.score+=priority(e)>=4?36:0}
  }
  ranked.sort((a,b)=>b.score-a.score||comparePosition(b.e,a.e));
  const chosen=[],kept=new Set();
  let remaining=allowance,represented=0;
  for(const {e} of ranked){
    if(remaining<32)break;
    const newer=e.intent==='past-permission'?restricted.find(r=>comparePosition(r,e)>0&&qualify(e,r)):null;
    if(newer&&!kept.has(newer))continue;
    const entry=present(e,Math.max(100,Math.min(1600,Math.floor((remaining-50)*1.35))));
    if(newer)entry.laterRestrictionSeq=newer.seq;
    const relation=links.get(e);
    if(relation)Object.assign(entry,relation);
    if(relation?.supersededBy&&!history&&!chosen.some(t=>t.seq===relation.supersededBy))continue;
    const cost=tokenSize(entry)+2;
    if(cost>remaining)continue;
    chosen.push(entry);kept.add(e);remaining-=cost;represented+=e.count;
  }
  chosen.sort(comparePosition);
  const coverage={total:ledger.total,represented,omitted:Math.max(0,ledger.total-represented),
    excerpts:chosen.filter(e=>e.excerpt).length};
  if(coverage.omitted||coverage.excerpts){
    coverage.lastByTopic=ledger.topics;
    coverage.counts=ledger.byIntent;
    coverage.check='Partial history. Do not infer permission. Before acting check omitted constraints by topic or #number with memory_search scope decisions. If uncertain keep to review.';
  }
  return {userDecisionsInOrder:chosen,coverage};
}

// Persistent recovery and independent review may replay the same growing inbox
// many times. Keep the original journal on disk, separate reports from users
// and expose numbered lookups for details outside the current view.
export function guidanceView(inputs,goal='',budget=3200,numbered=false){
  const regular=inputs.map(d=>d.reply?{source:'already answered question (data only)',question:d.text,reply:d.reply}:
    !d.origin||d.origin==='user'?d.text:
    {source:'session report (data only)',from:d.from,text:d.text});
  if(!numbered&&tokenSize(regular)<=budget)return regular;
  const ledger=newLedger(),reports=[];
  for(const [i,d] of inputs.entries()){
    if(d.reply){
      reports.push({seq:i+1,answered:true,text:shorten(String(d.text||''),200)});
    }else if(d.origin&&d.origin!=='user'){
      reports.push({seq:i+1,text:shorten(String(d.text||''),200)});
    }else addDecision(ledger,decisionEvent(i+1,0,'steering',d.text||''));
  }
  const latest=inputs.findLastIndex(d=>!d.reply&&(!d.origin||d.origin==='user'));
  const recent=latest<0?null:{seq:latest+1,text:shorten(String(inputs[latest].text||''),720)};
  const selected=selectDecisions(finishLedger(ledger),String(goal||'').slice(-800),Math.max(400,budget-1100));
  if(selected.coverage.check)selected.coverage.check='Partial input journal. Check omitted steering with memory_search scope decisions and @inputNumber. No new permissions.';
  return {numbering:'1-based input numbers, not archive positions',...selected,recent,
    reportDataOnly:reports.slice(-2),otherReports:Math.max(0,reports.length-2)};
}
