// A derived, branch-scoped index of user-authored statements. Persist only
// source pointers and ranking hints. No new instructions or workspace writes.
import {normalize,digest} from './memoryIndex.js';
import {historicalQuery} from './memoryRelations.js';

const nonFact=/[?？]\s*$|(?:해|아|어|여)\s*줘(?:요)?[.!…]*$|(?:주세요|줄래|줄까요|해라|해봐|해보자|알려줘|하시겠어요)[.!…]*$|^\s*(?:please|could you|can you|how do|what is|why is|where is|which|would you)\b/i;
const prefix=/^(?:정정|수정|기존|변경|이전|업데이트|최신|correction|update|previous|old)\s*[:：·-]?\s+/i;
const revised=/^(?:정정|수정|변경|업데이트|correction|corrected|update)\b|^(?:정정|수정|변경)(?:\s|[:：·])|(?:로|으로)\s*(?:정정|변경|수정)(?:했|한|함|해|한다)|(?:기존|앞서).{0,24}(?:대신|취소)|\b(?:supersedes|instead of|changed to)\b/i;
const veto=/금지|보류|철회|취소|불가|불허|제한|하지\s*(?:마|말|않)|안\s*(?:돼|되|함)|중단|필요|만\s*(?:허용|가능)|\b(?:deny|never|only|must not|forbidden|do not|cancel|stop|restricted|revoked|prohibited)\b/i;
const informative=/(?:이야|했어|있어|했지|였어|하기로|할게|예정|결정|지정|대상|인가|기준|담당|정책|원칙|규칙|선호|동의|요청|기억해|입니다|합니다|됐다|이다|한다|됩니다|해요|거야)|(?:은|는|이|가)\s+\S|(?:\d+\s*(?:일|분|시|시간|주|원|개월|회|년|명|까지|개))|\b(?:is|are|was|were|use|will|prefer|always|starts?|ends?|have|has|my|we|our|must|agreed|remember)\b/i;
export function statement(row){
 if(!row||!['user','steering'].includes(row.kind))return null;
 const t=String(row.text||'').trim();
 if(t.length<5||t.length>1260||nonFact.test(t)||/^(?:```|<|[{\[]|https?:\/\/)/i.test(t))return null;
 const correction=revised.test(t),negative=veto.test(t);
 // Keep both halves of a key/value assertion. Do not use bare timestamps,
 // quoted assistant/tool output, or a shared first word as a replacement key.
 const m=/^([^:：·=|\n]{2,90}?)\s*(?:\s[·|]\s|[:：=]\s+|[ \t]+[-–—][ \t]+)([^\n]{2,})$/u.exec(t.replace(prefix,''));
 const head=m?.[1]?.trim()||'';
 const salient=!!head||correction||negative;
 if(!salient&&!informative.test(t)&&!/[가-힣](?:어|야|지|해|네|대|돼|래|서|음|임)[.!。]*$/.test(t))return null;
 // A natural subject must include a named attribute. A bare project name
 // can cover many independent facts and cannot be a safe correction key.
 const subjectLine=/^([^\n:·!?]{1,60}(?:기간|기한|시간|시각|날짜|요일|위치|담당자|책임자|색상|색깔|수량|요금|비용|한도|크기|가격|장소|이름|주소|번호|온도))(?:은|는|이|가)\s+\S/u.exec(t.replace(prefix,''));
 const topic=normalize(head||subjectLine?.[1]||'').replace(/\s+/g,' ');
 const subject=topic?digest(topic):'';
 return {head,value:m?.[2]?.trim()||t,subject,correction,negative,weight:correction?4:negative?3:head?2:1};
}
export function ensureFacts(db){
 db.exec(`CREATE TABLE IF NOT EXISTS conversation_facts_v5(
   n INTEGER PRIMARY KEY REFERENCES parts(n),segment TEXT NOT NULL REFERENCES segments(id),
   subject TEXT NOT NULL,weight INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS fact_segment_v5 ON conversation_facts_v5(segment,weight DESC,n DESC);
   CREATE INDEX IF NOT EXISTS fact_subject_v5 ON conversation_facts_v5(subject,segment,n DESC) WHERE subject<>'';
   CREATE TABLE IF NOT EXISTS fact_progress_v5(segment TEXT PRIMARY KEY REFERENCES segments(id),cursor INTEGER NOT NULL);`);
}
export function indexFacts(db,segment,limit){
 const cursor=db.prepare('SELECT cursor FROM fact_progress_v5 WHERE segment=?').get(segment)?.cursor||0;
 if(cursor<0)return;
 const rows=db.prepare(`SELECT p.n,p.kind,idx.body AS text FROM parts p JOIN idx ON idx.rowid=p.n
   WHERE p.segment=? AND p.n>? AND p.kind IN ('user','steering') ORDER BY p.n LIMIT ?`).all(segment,cursor,limit);
 const insert=db.prepare('INSERT OR IGNORE INTO conversation_facts_v5(n,segment,subject,weight) VALUES(?,?,?,?)');
 for(const row of rows){
   const hint=statement(row);
   if(hint)insert.run(row.n,segment,hint.subject,hint.weight);
 }
 db.prepare('INSERT OR REPLACE INTO fact_progress_v5 VALUES(?,?)').run(segment,rows.length<limit?-1:rows.at(-1).n);
}
export function catchUpFacts(db,chain,head){
 if(!head)return;
 const pending=db.prepare(chain+`SELECT a.id FROM active a LEFT JOIN fact_progress_v5 v ON v.segment=a.id
   WHERE v.cursor IS NULL OR v.cursor>=0 LIMIT 2`).all(head);
 for(const r of pending)indexFacts(db,r.id,512);
}
const hasIndex=db=>!!db.prepare("SELECT 1 FROM sqlite_master WHERE name='conversation_facts_v5'").get();
const columns='p.seq,p.part,p.kind,idx.body AS text';
// Sample across the lifetime of the active branch. The regular dense and FTS
// paths still cover all positions. Legacy, read-only segments require no DDL.
export function statementCandidates(db,chain,head){
 const indexed=hasIndex(db);
 const segments=db.prepare(chain+'SELECT a.id,'+(indexed?'v.cursor':'NULL')+' AS cursor FROM active a '+
   (indexed?'LEFT JOIN fact_progress_v5 v ON v.segment=a.id':'')).all(head);
 const pick=indexed&&db.prepare('SELECT '+columns+` FROM conversation_facts_v5 f JOIN parts p ON p.n=f.n AND p.segment=f.segment
    JOIN idx ON idx.rowid=f.n WHERE f.segment=? AND p.kind IN ('user','steering') ORDER BY f.weight DESC,f.n DESC LIMIT ?`);
 const fallback=db.prepare('SELECT '+columns+` FROM parts p JOIN idx ON idx.rowid=p.n WHERE p.segment=?
    AND p.kind IN ('user','steering') ORDER BY p.seq DESC,p.part DESC LIMIT ?`);
 const rows=[],count=Math.min(segments.length,64),per=Math.max(4,Math.ceil(96/count));
 for(let i=0;i<count;i++){
   const seg=segments[Math.round(i*(segments.length-1)/Math.max(1,count-1))];
   if(indexed)rows.push(...pick.all(seg.id,per));
   if(seg.cursor!==-1){
     const slice=fallback.all(seg.id,Math.min(256,Math.ceil(4096/count)));
     rows.push(...slice.filter(statement).slice(0,per));
   }
 }
 return rows;
}
// Resolve an explicit revision only for a matching full heading. Ambiguity
// and restrictions stay visible. Neither operation changes the stored source.
export function consolidateStatements(db,chain,head,query,ranked,limit){
 const direct=/^#\d+(?:\.\d+)?$/.test(query.trim());
 if(direct||!ranked.length)return ranked.slice(0,limit);
 const history=historicalQuery(query);
 const indexed=hasIndex(db);
 const get=indexed&&db.prepare(chain+'SELECT '+columns+` FROM conversation_facts_v5 f JOIN active a ON a.id=f.segment
   JOIN parts p ON p.n=f.n AND p.segment=f.segment JOIN idx ON idx.rowid=f.n
   WHERE f.subject=? AND f.subject<>'' AND p.kind IN ('user','steering') ORDER BY p.seq DESC,p.part DESC LIMIT 6`);
 const seen=new Set(),out=[],bySubject=new Map(),duplicates=new Set();
 const key=m=>m.seq+'.'+m.part;
 for(const row of ranked){
   if(out.length>=limit)break;
   const info=statement(row);
   if(!info){if(!seen.has(key(row)))out.push(row);seen.add(key(row));continue}
   let chosen=row,link;
   if(info.subject){
     if(!bySubject.has(info.subject)){
       const group=[...(get?get.all(head,info.subject):[]),...ranked].filter(x=>statement(x)?.subject===info.subject);
       bySubject.set(info.subject,[...new Map(group.map(r=>[key(r),r])).values()].sort((a,b)=>b.seq-a.seq||b.part-a.part));
     }
     const group=bySubject.get(info.subject),latest=group[0];
     const distinct=group.find(x=>normalize(statement(x).value)!==normalize(statement(latest).value));
     if(distinct){
       const canUpdate=statement(latest).correction&&!group.some(x=>statement(x).negative);
       if(canUpdate&&!history)chosen=latest;
       link={type:canUpdate?'revision':'compare',source:key(chosen)===key(latest)?key(distinct):key(latest)};
       if(!canUpdate||history){
         if(!seen.has(key(chosen))){out.push({...chosen,evidence:link});seen.add(key(chosen))}
         const other=key(chosen)===key(latest)?distinct:latest;
         if(out.length<limit&&!seen.has(key(other))){out.push(other);seen.add(key(other))}
         continue;
       }
     }
   }
   const content=normalize(chosen.text);
   if(seen.has(key(chosen))||duplicates.has(content))continue;
   seen.add(key(chosen));duplicates.add(content);
   out.push(link?{...chosen,evidence:link}:chosen);
 }
 return out;
}
