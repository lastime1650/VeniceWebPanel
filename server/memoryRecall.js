import {vectorNeighbors,passage} from './memoryVectors.js';
import {listMemories,denseRecords,memoryDatabasePath,memoryPrior,memoryView,historicalMemories} from './memoryStore.js';
import {normalize} from './memoryIndex.js';
import {expandQuery} from './memoryRanking.js';
import {variants} from './memoryEvidence.js';
import {fuse,modelPresent} from './memorySemantic.js';

export function canRank(q){
  return modelPresent()&&typeof q==='string'&&q.trim().length>=2&&!/^(?:#\d+(?:\.\d+)?$|mem_[\w-]+|@memory\s*$)/.test(q);
}
// Full text and local vector candidates cover old facts. The recent window
// also works before the background index finishes, or on read-only projects.
export async function recallMemories(options,limit=15){
  const {workspace,query:q}=options;
  const query=String(q||'').trim();
  if(options.asOf)return {items:historicalMemories(options,limit),semantic:false,asOf:options.asOf};
  // When the lexical page is saturated, reserve a small ranked prefix.
  // Exclude that same prefix from every lexical page to avoid gaps and duplicates.
  if(options.preserveAll&&workspace&&canRank(query)&&variants(query)?.question){
    const first=listMemories({...options,query,offset:0,limit});
    if(first.length>=limit&&first[0]?.id!==query){
      const ranked=await recallMemories({...options,preserveAll:false,offset:0},Math.min(limit,10));
      const prefix=ranked.items,offset=Math.max(0,Math.trunc(Number(options.offset)||0));
      const items=prefix.slice(offset,offset+limit);
      if(items.length<limit)items.push(...listMemories({...options,query,offset:Math.max(0,offset-prefix.length),
        limit:limit-items.length,omitIds:prefix.map(m=>m.id)}));
      return {items,semantic:ranked.semantic};
    }
  }
  const dense=workspace&&canRank(query)&&!Number(options.offset);
  const lexical=listMemories({...options,query,limit:query?Math.max(48,limit):limit});
  if(lexical[0]?.id===query)return {items:memoryView(options,lexical,limit),semantic:false};
  if(!workspace||!query||Number(options.offset)||(options.preserveAll&&lexical.length>=limit))
    return {items:lexical.slice(0,limit),semantic:false};
  const candidates=dense?listMemories({...options,query:'',limit:256}):[];
  if(candidates.length===256){
    const {category,pinnedOnly,unpinned}=options;
    const ns=await vectorNeighbors(memoryDatabasePath(workspace),query,{category,pinnedOnly,unpinned});
    candidates.unshift(...denseRecords(options,ns));
  }
  const expanded=expandQuery(query,[...lexical,...candidates]);
  const extras=expanded?listMemories({...options,query:expanded,limit:32}):[];
  const normalized=normalize(query);
  const prior=memoryPrior(workspace,options.profile);
  const words=[...new Map([...lexical,...extras].map(m=>[m.id,m])).values()];
  const answer=await fuse(query,words,candidates,{
    key:m=>m.id,body:passage,title:m=>m.title,content:m=>m.content,prior,dense,
    retry:dense?async({focus,alternate},semantic)=>{
      const more=listMemories({...options,query:alternate,limit:32});
      const {category,pinnedOnly,unpinned}=options;
      const ns=semantic&&candidates.length>=256&&focus!==normalized
        ?await vectorNeighbors(memoryDatabasePath(workspace),focus,{category,pinnedOnly,unpinned}):[];
      return {lexical:more,candidates:denseRecords(options,ns)};
    }:undefined,
    exact:m=>normalize(m.title)===normalized||m.id===query,limit:Math.max(limit,24),
  });
  answer.items=memoryView(options,answer.items,limit);
  return answer;
}
