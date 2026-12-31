import fs from 'node:fs';
import {randomUUID} from 'node:crypto';

// Commit point is the atomic replacement of the small job file. Bytes after
// its offset (a crash during append) are ignored and replaced on the next save.
const indexes=new WeakMap();
const suffix=/^[a-f0-9-]{36}$/;
const minimum=128;

export function changedEvidence(state,id){
  const index=indexes.get(state);
  if(index?.byId.has(Number(id)))index.dirty.add(Number(id));
}

export function prepareJournal(file,data,flush){
  const state=data.state;
  const {evidence,assertions,...rest}=state;
  if(!Array.isArray(evidence)||evidence.length<minimum)return {payload:data};
  let index=indexes.get(state);
  if(!index || index.file!==file || evidence!==index.rows || evidence.length<index.count){
    index={file,rows:evidence,name:randomUUID(),count:0,bytes:0,byId:new Map(),dirty:new Set()};
    indexes.set(state,index);
  }
  const {name,bytes,count}=index;
  const dest=file+'.'+name+'.ndjson';
  let end=bytes;
  if(count<evidence.length || index.dirty.size || flush){
    const fd=fs.openSync(dest,bytes?'r+':'a+',0o600);
    try{
      const size=fs.fstatSync(fd).size;
      if(size<bytes)throw Error('Incomplete persistent evidence journal');
      if(size>bytes)fs.ftruncateSync(fd,bytes);
      let batch='';
      const write=()=>{
        if(!batch)return;
        const buffer=Buffer.from(batch);
        let off=0;
        while(off<buffer.length){
          const n=fs.writeSync(fd,buffer,off,buffer.length-off,end);
          if(!n)throw Error('Could not write persistent evidence');
          off+=n;end+=n;
        }
        batch='';
      };
      const append=i=>{
        const row=evidence[i];
        batch+=JSON.stringify([i,row,assertions?.[row.id]??null])+'\n';
        if(batch.length>=65536)write();
      };
      for(const id of index.dirty)append(index.byId.get(id));
      for(let i=count;i<evidence.length;i++)append(i);
      write();
      if(flush)fs.fsyncSync(fd);
    }finally{fs.closeSync(fd)}
  }
  const journal={name,bytes:end,count:evidence.length};
  return {
    payload:{...data,version:2,state:rest,journal},
    commit(){
      for(let i=count;i<evidence.length;i++)index.byId.set(evidence[i].id,i);
      index.count=evidence.length;
      index.bytes=end;
      index.dirty.clear();
    },
  };
}

export function restoreJournal(file,data){
  const {name,bytes,count}=data.journal||{};
  if(!suffix.test(name)||!Number.isSafeInteger(bytes)||bytes<1||!Number.isSafeInteger(count)||count<1)
    throw Error('Invalid persistent evidence index');
  const fd=fs.openSync(file+'.'+name+'.ndjson','r');
  const evidence=[],assertions={},byId=new Map();
  try{
    if(fs.fstatSync(fd).size<bytes)throw Error('Truncated persistent evidence');
    const buffer=Buffer.alloc(128*1024);
    let tail=Buffer.alloc(0),pos=0;
    while(pos<bytes){
      const n=fs.readSync(fd,buffer,0,Math.min(buffer.length,bytes-pos),pos);
      if(!n)throw Error('Interrupted evidence read');
      pos+=n;
      const block=Buffer.concat([tail,buffer.subarray(0,n)]);
      let start=0;
      for(let end=block.indexOf(10);end>=0;end=block.indexOf(10,start)){
        const [i,row,proof]=JSON.parse(block.toString('utf8',start,end));
        if(!Number.isSafeInteger(i)||i<0||i>evidence.length||!Number.isSafeInteger(row?.id)||
          (i<evidence.length && evidence[i].id!==row.id))throw Error('Invalid evidence sequence');
        evidence[i]=row;
        byId.set(row.id,i);
        if(proof!=null)assertions[row.id]=proof;
        else delete assertions[row.id];
        start=end+1;
      }
      tail=block.subarray(start);
    }
    if(tail.length||evidence.length!==count||byId.size!==count)throw Error('Incomplete evidence history');
  }finally{fs.closeSync(fd)}
  Object.assign(data.state,{evidence,assertions});
  indexes.set(data.state,{file,rows:evidence,name,count,bytes,byId,dirty:new Set()});
  delete data.journal;
  data.version=1;
}
