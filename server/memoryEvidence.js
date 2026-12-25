// Bounded local query reformulation. Never use an answer, a model-generated
// instruction or a different conversation as a query expansion.
import {normalize} from './memoryIndex.js';
import {expandQuery,passageWindow,rankEvidence,canonical} from './memoryRanking.js';

const polite=/^(?:그거|그건|우리가|내가|정확히|혹시|다시|좀|뭐|무슨|어떤|어떻게|뭐야|있나|했던|what|were|will|please|which|this|was|the|are|our|for|can|would|could|did|should|have|does|that|with|you|from|where|when|whose|how|why|who|and)$/iu;
const tail=/(?:이었더라|하더라|하던가|했더라|이었지|는지요|인가요|하나요|이었다|할까요|에서의|으로는|에서는|에게서|부터|에게|까지|에서|으로|하면|하는|해야|해줘|했지|했어|하지|할까|일까|었지|었어|을|를|이|가|은|는|의|에|로|와|과|도|만)$/u;
const question=/[?？]|언제|얼마|어디|어느|누가|누구|어떻|어땠|어떤|며칠|무슨|뭐|몇|기억|알려|했지|였지|더라|되나|하나|해도|어때|\b(?:who|what|where|which|when|how|remember|recall)\b/i;
// Match the type of evidence requested, without supplying a value.
const forms=[
 [/무슨\s*요일|요일|day of (?:the )?week/i,/요일|매주|주말|\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/i,'요일'],
 [/몇\s*시|시각|시간대|what time/i,/(?:\d{1,2}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*시|\d+:\d+|오[전후]|자정|정오|\b[ap]m\b/i,'시간'],
 [/며칠|몇\s*(?:달|주|년|분|초|개월)|얼마나|언제까지|기한|기간|how long/i,/기간|시한|기한|만료|보존|유지|까지|(?:\d+|한|두|세|일)\s*(?:일|개월|시|년|주|초|분)|이내|며칠|사흘|나흘|닷새|\b(?:hours?|days?|weeks?|months?|years?|deadline)\b/i,'기간'],
 [/누구|누가|어느 쪽|담당자|\bwho(?:se|m)?\b/i,/맡|담당|담당자|소유|책임|부담|관리자|팀|고객|직원|본인|\b(?:owner|by|assigned|responsible)\b/i,'담당'],
 [/어디|장소|위치|\bwhere\b/i,/위치|보관|장소|지점|[가-힣](?:실|관|소|장|점|역|층|쪽|편|칸|면|함|점|상|구|대|고|집|홀|안|길|관)(?:에|의|으로|로|은| |$)|위에|아래|왼|오른|안쪽|데스크|\b(?:at|in|on|near|behind|under|inside)\b/i,'위치'],
 [/몇\s*(?:번|회|명|개|사람|장|대|권|건)|수량|how many/i,/(?:\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(?:명|회|번|개|사람|알|장|대|권|건)|수량|인원|횟수|한도/i,'수량'],
 [/가격|얼마|요금|돈|비용|how much|price/i,/금액|가격|요금|비용|원|무료|지원|부담|달러|[₩$]/i,'비용'],
 [/형식|확장자|포맷|format|extension/i,/형식|포맷|확장자|\b[A-Z0-9]{2,6}\b/,'파일 형식'],
];
export function variants(query){
 const q=normalize(query);
 if(q.length<4||q.length>320||/^(?:[#@]|mem_)|^[\w-]*\d[\w-]*$/i.test(q)||/https?:\/\/|```/.test(q))return null;
 const parts=q.match(/[\p{L}\p{N}_.-]+/gu)||[];
 if(parts.length<2)return null;
 const tokens=[...new Set(parts.filter(w=>!polite.test(w)).map(w=>/^[가-힣]{3,}$/.test(w)?w.replace(tail,''):w)
    .filter(w=>w.length>=2&&!polite.test(w)))].slice(0,12);
 if(!tokens.length)return null;
 const types=forms.filter(([pattern])=>pattern.test(q));
 const focus=tokens.join(' ');
 const aliases=expandQuery(q);
 const hints=/[가-힣]/.test(q)?types.map(x=>x[2]):[];
 const alternate=[...new Set([...(aliases?aliases.split(' '):[]),...hints,...tokens])].slice(0,14).join(' ');
 return {focus,alternate,types,tokens,question:question.test(q)||parts.length>=4};
}
function suspicious(query,plan,initial,options,scores){
 if(!initial.length)return true;
 if(options.exact(initial[0]))return false;
 const text=normalize(options.body(initial[0]));
 if(options.archive&&plan.question&&!options.statement(initial[0]))return true;
 const overlap=plan.tokens.filter(w=>text.includes(w)).length;
 if(text.includes(normalize(query))||overlap>=Math.max(2,Math.ceil(plan.tokens.length*.7)))return false;
 const best=scores&&[...scores].sort((a,b)=>b-a);
 return plan.question||!overlap||!best||best[0]-(best[1]||0)<.014;
}
// Retry once. Lexical matches and retrieved passages compete in the same
// scoring pass. Do not give a retrieval bonus for appearing in several pools.
export async function reconsider(query,plan,initial,pool,words,baseScores,options,score){
 if(!suspicious(query,plan,initial,options,baseScores))return null;
 const {key,body,exact,limit,archive}=options;
 const {lexical=[],candidates=[]}=await options.retry(plan,!!baseScores);
 const unique=items=>[...new Map(items.map(x=>[key(x),x])).values()];
 const lexicalPool=unique([...words,...lexical]);
 // Restrict offline fallback to text hits. An unavailable embedder cannot
 // promote a statement just because its value has the expected unit.
 if(!baseScores){
   const items=rankEvidence(query,lexicalPool,lexicalPool,null,options);
   return {items,semantic:false,retried:true};
 }
 const hints=new Map(),hint=x=>{
   if(!archive)return null;
   if(!hints.has(x))hints.set(x,options.statement(x));
   return hints.get(x);
 };
 const families=new Map();
 const filtered=unique([...candidates,...pool]).filter(x=>{
   if(/\d/.test(query)||exact(x))return true;
   const name=canonical(body(x)),count=families.get(name)||0;
   families.set(name,count+1);return count<2;
 });
 const docs=unique([...lexicalPool,...initial.slice(0,24),...filtered]).slice(0,400);
 const text=docs.map(m=>passageWindow(body(m),query));
 if(!text.length)return null;
 const whole=await score(query,text);
 if(!whole)return null;
 const focused=plan.focus===normalize(query)?whole:await score(plan.focus,text);
 const title=m=>archive?hint(m)?.head||'':options.title(m);
 const types=plan.types;
 const components=docs.map((m,i)=>{
   const sig=hint(m);
   const s=whole[i],f=focused?.[i]??s;
   const boost=types.some(([,re])=>re.test(text[i])) ? .017 : 0;
   const role=!archive ? 0 : sig?.head ? .029 : sig ? .025 : m.kind==='user'||m.kind==='steering' ? -.006 : -.012;
   const heading=normalize(title(m));
   const anchor=plan.tokens.some(t=>heading.includes(t)) ? .009 : 0;
   const value=archive?sig?.value:options.content(m);
   return {i,raw:s,base:.76*s+.24*f,bonus:boost+role+anchor,heading,value};
 });
 const selected=components.filter(x=>x.heading&&x.value)
   .sort((a,b)=>(b.base+b.bonus)-(a.base+a.bonus)).slice(0,56);
 const split=selected.length?await score(query,selected.flatMap(x=>[passageWindow(x.value,query,520),x.heading])):null;
 if(split)for(const [j,x] of selected.entries())x.base=.61*x.base+.26*split[2*j]+.13*split[2*j+1];
 const adjusted=components.map(x=>x.base+x.bonus);
 // Relevance gates operate on the original model similarity. Role and
 // expected units reorder matches but never manufacture semantic support.
 // Compare declarative sources to each other. A high volume of near-identical
 // procedural requests otherwise shifts the median above the facts.
 const factual=archive?components.filter(x=>hint(docs[x.i])).map(x=>x.raw):[];
 const reference=factual.length>=12?factual:undefined;
 const result=rankEvidence(query,docs,lexicalPool,whole,{...options,title,adjusted,reference,limit});
 return {items:result,semantic:true,retried:true};
}
