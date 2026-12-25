// A local text index shared by project records and session excerpts. Never send
// either store to an embedding provider. Bind every MATCH expression as data.
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import fs from 'node:fs';

export const digest=value=>createHash('sha256').update(value).digest('hex');
export const normalize=value=>String(value??'').normalize('NFKC').toLowerCase().trim();
const terms=text=>normalize(text).match(/[\p{L}\p{N}]+/gu)||[];
const endings=/(?:으로부터|에대해서|에서는|으로는|에게서|에서|까지|부터|처럼|뿐만|이라도|으로|에게|하고|은|는|을|를|과|와|이|가|의|도|만|에|로|랑)$/u;
function stem(t){
  if(!/^[가-힣]{3,}$/.test(t))return t;
  const base=t.replace(endings,'');
  return base.length>=2?base:t;
}
// Domain aliases are deliberately narrow. They do not infer a decision or its polarity.
const concepts=[
  ['배포','deploy','deployment','release','출시'],['빌드','build','컴파일','compile'],
  ['테스트','시험','test','tests','testing'],['백업','backup','백업본'],['복구','복원','restore','recovery'],
  ['로그인','login','signin'],['인증','auth','authentication'],['결제','payment','payments'],
  ['색상','색깔','color','colour'],['지연','latency','지연시간'],['보안','security'],
  ['접근성','accessibility','a11y'],['작업폴더','워크스페이스','workspace'],['데이터베이스','database','db'],
  ['사용자','유저','user'],['에러','오류','error'],['문서','docs','documentation'],
  ['규칙','규정','정책','policy','rules'],['금지','불허','forbid','forbidden','prohibit'],
  ['성능','performance'],['메모리','기억','memory'],['검색','search','retrieval'],
];
const aliases=new Map(concepts.flatMap((group,i)=>group.map(w=>[w,'concept'+i])));
const stop=new Set('and the with for this what that about how please you are was is do of to 에서 대해 계속 진행 진행해 그대로 작업 주세요 알려줘 확인 다시 적용 해줘'.split(' '));
function bigrams(word,out){
  for(let i=1;i<word.length&&out.size<512;i++)out.add('g'+word.slice(i-1,i+1));
}
export function features(text){
  const words=terms(text),bag=new Set();
  for(const word of words){
    const base=stem(word);
    if(base!==word)bag.add(base);
    if(aliases.has(base))bag.add(aliases.get(base));
    if(/^[가-힣]+$/.test(base))bigrams(base,bag);
  }
  for(const match of normalize(text).matchAll(/[가-힣]+(?:[ \t]+[가-힣]+)+/g))bigrams(match[0].replace(/\s/g,''),bag);
  return [...bag].join(' ');
}
export function expression(query){
  const words=terms(query).filter(t=>t.length>1&&!stop.has(t)&&!stop.has(stem(t)));
  const tokens=new Set(),extra=new Set();
  for(const w of [...words.slice(0,10),...words.slice(-8)]){
    const word=w.slice(0,72),base=stem(word);
    tokens.add('"'+word+'"');
    tokens.add('"'+base+'"*');
    if(aliases.has(base))tokens.add('"'+aliases.get(base)+'"');
    const grams=new Set();
    if(/^[가-힣]{2,24}$/.test(base)){
      bigrams(base,grams);
      extra.add('('+[...grams].map(g=>'"'+g+'"').join(' AND ')+')');
    }
  }
  return [...tokens,...extra].join(' OR ');
}
export const indexSchema='CREATE VIRTUAL TABLE idx USING fts5(title,tags,body,features, tokenize="unicode61 remove_diacritics 0")';
export function indexRow(stmt,id,title,tags,body){
  stmt.run(id,title,tags,body,features([title,tags,body].join(' ')));
}
export function rejectLinks(file,dir=false){
  const st=fs.lstatSync(file,{throwIfNoEntry:false});
  if(st&&(st.isSymbolicLink()||(dir?!st.isDirectory():!st.isFile()||st.nlink!==1)))throw Error('메모리 저장소 링크 또는 잘못된 경로를 사용할 수 없습니다.');
  return st;
}
export function connect(file,readOnly=false){
  if(file!==':memory:'){
    for(const suffix of ['','-journal','-wal','-shm'])rejectLinks(file+suffix);
  }
  const db=new DatabaseSync(file,{readOnly,enableDoubleQuotedStringLiterals:false,allowExtension:false});
  try{
    db.exec('PRAGMA busy_timeout=3000; PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY;');
    if(!readOnly)db.exec('PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;');
    return db;
  }catch(e){db.close();throw e}
}
export function transaction(db,fn,read=false){
  db.exec(read?'BEGIN':'BEGIN IMMEDIATE');
  try{
    const result=fn();
    db.exec('COMMIT');
    return result;
  }catch(e){try{db.exec('ROLLBACK')}catch{}throw e}
}
