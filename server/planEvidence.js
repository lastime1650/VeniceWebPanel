// Persist only file identities and observed line numbers. A historical range
// cannot establish a fresh read, a search, a test result or edit permission.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DATA_DIR, writeJsonSync, removeJsonFile} from './config.js';
import {fileKey} from './workspaceWrites.js';
import {readWorkspaceFile} from './workspace.js';

const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const bookPath=id=>path.join(DATA_DIR,'plan-ranges',fingerprint(id)+'.json');
export function forgetPlanRanges(id){removeJsonFile(bookPath(id))}

function merge(spans){
  const result=[];
  for(const [a,b] of spans.sort((x,y)=>x[0]-y[0])){
    if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<1||b<a)throw Error('Invalid observed range');
    const tail=result.at(-1);
    if(tail&&tail[1]+1>=a)tail[1]=Math.max(tail[1],b);
    else result.push([a,b]);
  }
  return result;
}

export function rangeBook(sessionId,root,signal){
  const file=bookPath(sessionId),scope=f=>fingerprint([fileKey(root),f.key]);
  const load=()=>{
    try{
      const saved=JSON.parse(fs.readFileSync(file,'utf8'));
      if(saved.version===1)return new Map(saved.entries);
    }catch{/* Missing or damaged index. Ordinary investigation still works. */}
    return new Map();
  };
  const prior=load(),pending=new Map(),current=new Map();
  return {
    remember(f,sha,start,end){
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<1||end<start||!sha)return;
      const key=scope(f),last=current.get(key);
      const spans=last?.sha===sha?last.spans:[];
      const item={sha,spans:merge([...spans,[start,end]])};
      current.set(key,item);
      pending.set(key,item);
    },
    flush(){
      if(!pending.size)return;
      try{
        const saved=load();
        for(const [key,item] of pending){
          const last=saved.get(key);
          const spans=last?.sha===item.sha?merge([...last.spans,...item.spans]):item.spans;
          saved.set(key,{sha:item.sha,spans});
        }
        writeJsonSync(file,{version:1,entries:[...saved]},{mode:0o600});
        pending.clear();
      }catch{/* A failed cache write must not change the investigation result. */}
    },
    async recover(f,sha){
      const key=scope(f),old=prior.get(key);
      if(!sha||old?.sha!==sha||!Array.isArray(old.spans))return;
      // Never widen a previous observation over an unread gap. Subtract
      // ranges delivered in this run before reopening through the normal reader.
      const now=current.get(key),parts=[];
      for(const [a,b] of merge([...old.spans])){
        let start=a;
        const read=async end=>{
          while(start<=end){
            const x=await readWorkspaceFile(f.root,f.path,start,end,signal);
            if(x.binary||x.sha256!==sha||x.startLine!==start||x.endLine<start||x.endLine>end)
              throw Error('Previous source version is unavailable');
            parts.push(x.numbered);
            start=x.endLine+1;
          }
        };
        for(const [l,r] of now?.sha===sha?now.spans:[]){
          if(l>b)break;
          if(r<start)continue;
          await read(l-1);
          start=r+1;
        }
        await read(b);
      }
      return parts.join('\n…\n');
    }
  };
}

