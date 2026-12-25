import { Worker } from 'node:worker_threads';

let busy = 0;
const waiting = [];
function acquire(signal) {
  signal?.throwIfAborted();
  if (busy < 2) {
    busy++;
    return Promise.resolve();
  }
  if (waiting.length >= 24) throw new Error('Custom tool runner busy. Try again later.');
  return new Promise((resolve,reject) => {
    const wake = () => {
      signal?.removeEventListener('abort',cancel);
      resolve();
    };
    const cancel = () => {
      const i = waiting.indexOf(wake);
      if (i >= 0) waiting.splice(i,1);
      reject(signal.reason);
    };
    waiting.push(wake);
    signal?.addEventListener('abort',cancel,{once:true});
  });
}

export async function sandbox(code,inputs,signal) {
  await acquire(signal);
  let worker, timer, cancel;
  try {
    signal?.throwIfAborted();
    worker = new Worker(new URL('./customToolWorker.js', import.meta.url), {
      workerData:{code,inputs}, env:{}, execArgv:[],
      resourceLimits:{maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:16,stackSizeMb:4}
    });
    return await new Promise((resolve,reject) => {
      cancel = () => reject(signal.reason);
      signal?.addEventListener('abort',cancel,{once:true});
      timer = setTimeout(()=>reject(new Error('Custom tool exceeded the worker time limit.')),4500);
      worker.once('message',resolve);
      worker.once('error',reject);
      worker.once('exit',code=>reject(new Error('Tool worker exited before completing ('+code+').')));
    });
  } finally {
    clearTimeout(timer);
    if (cancel) signal?.removeEventListener('abort',cancel);
    if (worker) await worker.terminate().catch(()=>{});
    if (waiting.length) waiting.shift()();
    else busy--;
  }
}
