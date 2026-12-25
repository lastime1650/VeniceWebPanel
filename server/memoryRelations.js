// All relations are derived from the visible branch / workspace. Source rows
// are immutable here. Co-occurrence is not evidence for causation.
import {normalize,digest} from './memoryIndex.js';
export const historicalQuery=q=>/예전|이전|과거|연혁|변천|언제|당시|원래|변경 이력|왜|이유|원인|history|historical|previous|as of|why|because|timeline/i.test(q);
const prefix=/^(?:(?:이전|기존|변경|정정|새로운|신규|과거|최신|구버전|교체|업데이트|수정|old|previous|new|updated|corrected|current|former|latest|revision|correction)\s*(?:[:：\-·]\s*|\s+))+/i;
const revised=/(?:정정|바꿔|대체|폐기하고|대신|수정한다|변경(?:한다|해|했|되|됨)|새로운 기준|업데이트|앞으로는|replace[sd]?|supersed\w*|instead|correction|corrected|from now on)/i;
const env=t=>/운영\s*(서버|환경|계)|실서버|프로덕션|\bprod(?:uction)?\b/i.test(t)?'production':
  /개발\s*(서버|환경|계)|스테이징|테스트\s*(서버|환경)|\b(?:staging|dev|test environment)\b/i.test(t)?'staging':'';
const label=(m,name)=>normalize((m.tags||[]).find(t=>normalize(t).startsWith(name+':'))?.slice(name.length+1));
const stable=s=>normalize(s).replace(/\s+/g,' ').trim().slice(0,180);
const titleKey=t=>stable(t).replace(prefix,'').replace(/\s*[[(](?:이전|최신|구버전|정정|수정|현행|old|new|previous|updated|current)[\])]\s*$/i,'').trim();
const reference=/^(cause|because|depends|requires|related|replaces|supersedes|원인|대체|관련|의존):(.{1,95})$/i;
export function describeFact(m){
  const key=label(m,'key')||titleKey(m.title);
  const environment=env(m.title+' '+m.content);
  const scope=[label(m,'scope'),label(m,'entity'),environment,m.category].join('|');
  const links=[];
  for(const t of m.tags||[]){
    const match=normalize(t).match(reference);
    if(!match)continue;
    const type=/cause|because|원인/.test(match[1])?'cites-cause':/depends|requires|의존/.test(match[1])?'requires':
      /replaces|supersedes|대체/.test(match[1])?'replaces':'related';
    links.push({type,id:match[2].trim()});
  }
  return {key:digest(JSON.stringify([scope,key])),scope,links,explicit:revised.test(m.title+' '+m.content)};
}
export function asOfMillis(v){
  if(v==null||v==='')return null;
  if(typeof v!=='string'||!/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d))?$/.test(v))
    throw Error('시점은 YYYY-MM-DD 또는 시간대가 있는 ISO 날짜여야 합니다.');
  const t=Date.parse(v.length===10?v+'T23:59:59.999Z':v);
  if(!Number.isFinite(t)||new Date(Date.parse(v.slice(0,10))).toISOString().slice(0,10)!==v.slice(0,10))
    throw Error('유효한 조회 날짜가 필요합니다.');
  return t;
}
const restriction=/금지|보류|철회|취소|불허|중단|승인\s*필요|까지만|하지\s*(?:마|말)|\b(?:never|cannot|do not|must not|stop|forbidden|on hold|read.only|only after)\b/i;
function trusted(a,b){
  // Resolving a factual correction must never make an older veto disappear.
  if(restriction.test(a.content)&&!restriction.test(b.content))return false;
  if(/정정하지|바꾸지|변경하지|대체하지|do not (?:replace|change)/i.test(b.content))return false;
  return b.source==='user'||(!a.pinned&&a.source!=='user');
}
function stateOf(m,at){
  for(const [key,flag] of [['until','expired'],['expires','expired'],['since','future']]){
    const date=label(m,key);
    if(!/^\d{4}-\d\d-\d\d$/.test(date))continue;
    const t=Date.parse(date);
    if(flag==='expired'?at>=t+86400000:at<t)return flag;
  }
}
export function integrateFacts(list,query='',at=Date.now()){
  const out=new Map(),index=new Map(),byId=new Map(list.map(m=>[m.id,m]));
  for(const m of list){
    const facet=describeFact(m),status=stateOf(m,at);
    const row={id:m.id,revision:m.revision,links:[],status:status||'current'};
    out.set(m.id,row);
    if(!index.has(facet.key))index.set(facet.key,[]);
    index.get(facet.key).push({m,facet,row});
  }
  function link(a,type,b){
    if(!b||b.id===a.id||a.links.some(e=>e.type===type&&e.id===b.id))return;
    if(a.links.length<8)a.links.push({type,id:b.id,revision:b.revision,at:b.updatedAt});
  }
  const time=m=>Date.parse(m.updatedAt)||0;
  for(const bucket of index.values()){
    if(bucket.length<2)continue;
    const ordered=bucket.filter(e=>e.row.status==='current').sort((a,b)=>time(b.m)-time(a.m));
    if(!ordered.length)continue;
    const latest=ordered[0];
    for(const e of ordered.slice(1)){
      const {m,row}=e;
      if(stableContent(m)===stableContent(latest.m)){
        const leader=m.pinned&&!latest.m.pinned||m.source==='user'&&latest.m.source!=='user'&&!latest.m.pinned;
        link(leader?latest.row:row,'same-content',leader?m:latest.m);
        continue;
      }
      if(latest.facet.explicit&&time(latest.m)>time(m)&&trusted(m,latest.m)){
        row.status='superseded';link(row,'superseded-by',latest.m);link(latest.row,'revises',m);
      }else{
        row.status=latest.row.status='review';
        link(row,'possible-conflict',latest.m);link(latest.row,'possible-conflict',m);
      }
    }
  }
  for(const m of list){
    const row=out.get(m.id),f=describeFact(m);
    for(const {type,id} of f.links){
      const other=byId.get(id);
      if(!other)continue;
      const old=out.get(id);
      if(type==='replaces'){
        if(f.scope===describeFact(other).scope&&time(m)>time(other)&&trusted(other,m)&&row.status==='current'){
          old.status='superseded';link(old,'superseded-by',m);link(row,'revises',other);
        }else{link(row,'unverified-replacement',other);link(old,'check-replacement',m)}
      }else{
        link(row,type,other);link(old,type==='cites-cause'?'cited-by':'related',m);
      }
    }
  }
  return out;
}
const stableContent=m=>normalize(m.content).replace(/\s+/g,' ');
export function relationNote(row){
  if(!row||row.status==='current'&&!row.links.length)return '';
  return ' '+JSON.stringify({status:row.status,links:row.links});
}

// A restricted, deterministic key for chat corrections. Never supersede by
// topic alone. In particular a new grant cannot silently clear a restriction.
function decisionKey(e){
  const line=stable(e.text).replace(prefix,'').replace(/^(?:이제부터|앞으로는|앞으로)\s*/,'');
  const m=/^([^.!?\n:=]{2,52}?)(?:\s*[:=]\s*|(?:은|는|을|를)\s+|\s+(?:is|was|shall be|must be|should be|to)\s+)(.{1,120})$/i.exec(line);
  if(!m)return '';
  const key=m[1].trim().replace(/^.*(?:대신|말고)\s+/,'');
  if(!key||/^(나는|저|내|너|우리|이것|그것|이거|그거|it|this|that|you|i|we|the)$/i.test(key))return '';
  return (e.environment||env(e.text))+'|'+key;
}
export function decisionLinks(events){
  const sorted=events.slice().sort((a,b)=>a.seq-b.seq||a.part-b.part);
  const last=new Map(),out=new Map(),known=new Map();
  const mark=(e,k,v)=>{if(!out.has(e))out.set(e,{});out.get(e)[k]=v};
  for(const e of sorted){
    const key=decisionKey(e),old=key&&last.get(key);
    if(old&&old.text!==e.text){
      const protectedOld=['restrict','limit'].includes(old.intent);
      if(!protectedOld&&(e.intent==='correct'||revised.test(e.text))){
        mark(old,'supersededBy',e.seq);mark(e,'corrects',old.seq);
      }else if(old.intent!=='past-permission'&&old.intent!=='steering'){
        mark(old,'checkAgainst',e.seq);mark(e,'checkAgainst',old.seq);
      }
    }
    if(key)last.set(key,e);
    const ref=/(?:때문에|원인은?|이유는?|근거는?|due to|because of|caused by|depends on)\s*#(\d+)|#(\d+)(?:번)?(?:의\s*[^.?!\n]{0,45})?\s*(?:때문에|사유로|에 따라|이 원인)/i.exec(e.text);
    const seq=Number(ref?.[1]||ref?.[2]);
    if(seq<e.seq&&known.has(seq))mark(e,'citesReasonSeq',seq);
    known.set(e.seq,e);
  }
  return out;
}
