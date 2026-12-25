// Inspect or resume an existing local index. Never import a workspace or replay a chat.
import path from 'node:path';
import {digest} from '../server/memoryIndex.js';
import {memoryDatabasePath,resumeMemoryGraph} from '../server/memoryStore.js';
import {indexStats,drainIndex} from '../server/memoryVectors.js';
import {modelPresent,closeEmbedder} from '../server/memorySemantic.js';
const [type,value,flag,...extra]=process.argv.slice(2);
if(!['--workspace','--session'].includes(type)||!value||(flag&&flag!=='--resume')||extra.length)
  throw Error('node scripts/index-memory.mjs (--workspace <folder> | --session <id>) [--resume]');
const session=type==='--session';
const file=session?path.join(import.meta.dirname,'../data/conversation-memory',digest(value)+'.sqlite'):memoryDatabasePath(value);
try{
  const before=indexStats(file);
  if(!before)throw Error('저장된 데이터베이스가 없습니다. 이 명령은 새 파일을 생성하지 않습니다.');
  console.log({local:modelPresent(),...before});
  if(!session&&flag==='--resume')console.log({relations:await resumeMemoryGraph(value)});
  if(flag==='--resume'&&before.ready<before.total){
    if(!modelPresent())throw Error('로컬 의미 검색을 사용할 수 없습니다.');
    const result=await drainIndex(file,session);
    console.log(result);
    if(result.ready!==result.total)throw Error('남은 항목이 있습니다. 모델과 파일 상태를 확인하세요.');
  }
}finally{closeEmbedder()}
