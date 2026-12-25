// Await a provider (or other adapter) even when it ignores AbortSignal. A late
// resolution cannot re-enter the caller. Always remove the abort listener.
export function untilAborted(task,signal) {
  if(!signal)return Promise.resolve(task);
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason || new DOMException('Stopped','AbortError'));
    if(signal.aborted)abort();
    else signal.addEventListener('abort',abort,{once:true});
    Promise.resolve(task).then(
      value=>{signal.removeEventListener('abort',abort);resolve(value)},
      error=>{signal.removeEventListener('abort',abort);reject(error)}
    );
  });
}

export function idleLimit() {
  const configured=Number(process.env.VENICE_MODEL_IDLE_MS);
  return Number.isFinite(configured)&&configured>=250 ? Math.min(900000,configured) : 120000;
}

// Only model outputs renew this deadline. HTTP/SSE pings are not progress.
export function modelWatch(parent) {
  const ac=new AbortController();
  const signal=parent?AbortSignal.any([parent,ac.signal]):ac.signal;
  const limit=idleLimit();
  const error=Object.assign(new Error('Venice 모델에서 '+(limit/1000)+'초 동안 새 응답이 없어 요청을 종료했습니다.'),
    {code:'VENICE_STREAM_STALLED',timeoutMs:limit});
  let timer;
  function reset(ms=limit) {
    clearTimeout(timer);
    timer=setTimeout(()=>ac.abort(error),ms);
  }
  reset();
  return {signal,reset,limit,error,close:()=>clearTimeout(timer)};
}
