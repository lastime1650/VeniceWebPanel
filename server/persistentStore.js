// One journal per active session. The server alone owns the execution cursor.
// A model never supplies an ID, a resume command or a serialized tool invocation.
import {prepareJournal,restoreJournal} from './persistentJournal.js';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { DATA_DIR, whenUnlocked } from './config.js';

const folder = path.join(DATA_DIR, 'persistent');
const filename = id => path.join(folder, createHash('sha256').update(id).digest('hex') + '.json');

// Persistent runs have no time/token/cost limits by default (0 = unlimited).
export const DEFAULT_PERSISTENT_LIMITS = Object.freeze({ minutes: 0, tokens: 0 });

export function pendingJobs() {
  if (!fs.existsSync(folder)) return [];
  const records = [];
  for (const file of fs.readdirSync(folder)) {
    if (!/^[a-f0-9]{64}\.json$/.test(file)) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
      if(data.version===2)restoreJournal(path.join(folder,file),data);
      if (data.version === 1 && data.userId && data.assistantId && data.config?.model &&
          filename(data.sessionId) === path.join(folder, file)) records.push(data);
    } catch (e) {
      console.warn('[persistent] unreadable checkpoint', file, e.message);
    }
  }
  return records;
}

const lateDrops = new Map(); // file -> timer of a delete that is still refused
/**
 * Never throws: it runs inside Stop and abort listeners, where an exception would end the server or leave the
 * run going. A file that stays locked is deleted later, unless a new run of the session has written it again.
 */
export function dropJob(id) {
  const file = filename(id);
  clearTimeout(lateDrops.get(file));
  lateDrops.delete(file);
  const attempt = (left) => {
    try {
      whenUnlocked(() => fs.rmSync(file,{force:true}));
      if(fs.existsSync(folder)){
        const prefix=path.basename(file)+'.';
        for(const name of fs.readdirSync(folder)){
          if(name.startsWith(prefix)&&/^[a-f0-9-]{36}\.ndjson$/.test(name.slice(prefix.length)))
            whenUnlocked(()=>fs.rmSync(path.join(folder,name),{force:true}));
        }
      }
      lateDrops.delete(file);
    } catch (err) {
      if (err.code === 'ENOENT') return void lateDrops.delete(file);
      if (left <= 0) {
        lateDrops.delete(file);
        return console.error('[persistent] could not delete a finished checkpoint:', err.message);
      }
      const timer = setTimeout(() => attempt(left - 1), 2000);
      timer.unref();
      lateDrops.set(file, timer);
    }
  };
  attempt(30);
}

// Write before an operation can take effect and again after its outcome is known.
// Saving synchronously also orders a concurrent Stop/steering event against a tool.
export function openJob({sessionId, userId, assistantId, restored, onStatus}) {
  const data = restored ?? {
    version: 1, sessionId, userId, assistantId, started: Date.now(),
    inputs: [], state: { strategies: [], evidence: [] },
  };
  let closed = false;
  let wake;
  let view;
  let accepting = true;
  let activeRequest;
  // The loop has noticed the waiting messages and reads them next: too late to take one back
  let noticed = false;
  const attachments = new Map();
  const pending = () => data.inputs.slice(data.state.consumed || 0);
  const checkOpen = () => {
    if (closed || !accepting) throw new Error('해당 실행이 끝났습니다. 새 메시지로 보내 주세요.');
  };
  function wakeInput(immediate) {
    wake?.();
    if (immediate && activeRequest) {
      noticed = true;
      activeRequest.abort();
    }
    onStatus?.();
  }
  const job = {
    data,
    restored: Boolean(restored),
    get view() { return view; },
    get accepting() { return accepting && !closed; },
    seal() { accepting = false; },
    get waitingInputs() {
      return pending().map(({id,origin,text,at,immediate,attachmentNames})=>({id,origin:origin||'user',at,immediate,
        preview:text.slice(0,120),files:attachmentNames?.length}));
    },
    // Only the current generation owns this signal. A new request never inherits
    // its cancellation. Running edits keep the original turn's stop signal.
    request(parent) {
      const local = new AbortController();
      activeRequest = local;
      if (pending().some(d=>d.immediate)) {
        noticed = true;
        local.abort();
      }
      return {
        signal:AbortSignal.any([parent,local.signal]),
        get interrupted(){ return local.signal.aborted && !parent.aborted; },
        close(){ if(activeRequest===local)activeRequest=undefined; },
      };
    },
    enqueue({text,origin='user',from,immediate=false,files}) {
      checkOpen();
      const value=String(text??'').trim();
      if(!value&&!files?.length)throw new Error('메시지를 입력해 주세요.');
      if(value.length>64000)throw new Error('중간 메시지는 64,000자 이하로 입력해 주세요.');
      if(pending().length>=40)throw new Error('대기 중인 메시지가 많습니다. 잠시 뒤 다시 시도하세요.');
      const item={id:randomUUID(),text:value,at:Date.now(),origin,from,immediate:!!immediate};
      if(files?.length){
        item.attachmentNames=files.map(f=>String(f.name||'attachment').slice(0,180));
        attachments.set(item.id,files);
      }
      data.inputs.push(item);
      try{job.save()}catch(err){
        data.inputs.pop();attachments.delete(item.id);throw err;
      }
      wakeInput(item.immediate);
      return item.id;
    },
    deliver(id) {
      checkOpen();
      const item=pending().find(d=>d.id===id);
      if(!item)throw new Error('이미 반영됐거나 대기열에 없는 메시지입니다.');
      const prev=item.immediate;
      item.immediate=true;
      try{job.save()}catch(err){item.immediate=prev;throw err}
      wakeInput(true);
    },
    take(){
      const items=pending().map(d=>({...d,files:attachments.get(d.id)}));
      for(const item of items)attachments.delete(item.id);
      data.state.consumed=data.inputs.length;
      noticed=false;
      onStatus?.();
      return items;
    },
    /**
     * Take back what no model request has read: one message of the user by id (nothing when it is already on its
     * way), or without an id everything that is left, for a turn that was stopped or is over.
     */
    withdraw(id) {
      const out = id === undefined ? pending()
        : closed || !accepting || noticed ? [] : pending().filter((d) => d.id === id && (d.origin || 'user') === 'user');
      if (!out.length) return out;
      // In place: the running loop holds this array
      const before = data.inputs.splice(0, Infinity, ...data.inputs.filter((d) => !out.includes(d)));
      try {
        job.save();
      } catch (err) {
        data.inputs.splice(0, Infinity, ...before);
        throw err;
      }
      const items = out.map((d) => ({ ...d, files: attachments.get(d.id) }));
      for (const item of items) attachments.delete(item.id);
      onStatus?.();
      return items;
    },
    save(forceFlush = false) {
      if (closed || !sessionId || !data.config) return;
      fs.mkdirSync(folder, { recursive: true });
      const file = filename(sessionId);
      const temp = file + '.' + randomUUID() + '.tmp';
      try {
        const journal=prepareJournal(file,data,forceFlush);
        fs.writeFileSync(temp, JSON.stringify(journal.payload), { flag: 'wx', mode: 0o600, flush: forceFlush });
        whenUnlocked(() => fs.renameSync(temp, file));
        journal.commit?.();
        clearTimeout(lateDrops.get(file)); // this file belongs to the current run again
        lateDrops.delete(file);
      } finally {
        try { fs.rmSync(temp, { force: true }); } catch {}
      }
    },
    status(stage, details = {}) {
      if (closed) return;
      view = { ...view, id: assistantId, started: data.started, stage, wakeAt: undefined, ...details };
      onStatus?.();
    },
    steer(text, id) {
      if (closed || !view || id !== assistantId) throw new Error('이 실행은 이미 종료되었거나 변경되었습니다.');
      if (view.stage === 'approval' || data.state.rejected || data.state.plan?.readyForApproval) {
        throw new Error('승인 요청을 먼저 확인해 주세요. 입력한 지시는 그대로 유지됩니다.');
      }
      const value = String(text ?? '').trim();
      if (!value || value.length > 8000) throw new Error('중간 지시는 1~8,000자로 입력해 주세요.');
      if (data.inputs.length - (data.state.consumed || 0) >= 20) throw new Error('이전 지시가 반영된 뒤 다시 보내 주세요.');
      return job.enqueue({text:value});
    },
    // Asked by the loop before it goes on: true makes it drop what it was doing and read the messages
    get pending() {
      const waiting = data.inputs.length > (data.state.consumed || 0);
      if (waiting) noticed = true;
      return waiting;
    },
    sleep(ms, signal) {
      if (signal.aborted || job.pending || closed) return Promise.resolve();
      return new Promise(resolve => {
        const done = () => {
          clearTimeout(timer);
          signal.removeEventListener('abort', done);
          wake = null;
          resolve();
        };
        const timer = setTimeout(done, Math.max(0, Math.min(ms, 2_000_000_000)));
        wake = done;
        signal.addEventListener('abort', done, { once: true });
      });
    },
    close() {
      if (closed) return;
      closed = true;
      wake?.();
      view = undefined;
      if (sessionId) dropJob(sessionId);
      onStatus?.();
    },
  };
  return job;
}
