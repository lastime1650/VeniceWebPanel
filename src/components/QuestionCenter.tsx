import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Clock3, MessageCircleQuestion, PencilLine, Plus, Sparkles, TimerReset } from 'lucide-react';
import { api } from '../api';
import { onLive } from '../liveEvents';
import type { QuestionForm, QuestionSnapshot, QuestionAnswer } from '../types';
import './question.css';

type FormState = { form: QuestionForm; offset: number; closing?: string };
type Selection = QuestionAnswer & { custom?: boolean };
const closedText:Record<string,string> = {
  user:'답변이 전달됐어요', delegated:'추천안으로 진행해요', timeout:'시간이 끝나 추천안으로 진행해요',
  withdrawn:'질문이 취소됐어요', cancelled:'작업이 중지됐어요', finished:'질문이 종료됐어요',
};
const remaining = (form: QuestionForm, offset: number) => form.deadline ? Math.max(0,form.deadline-Date.now()-offset) : 0;
function Countdown({form,offset,small=false}:{form:QuestionForm;offset:number;small?:boolean}) {
  const [,tick]=useState(0);
  useEffect(()=>{
    if(!form.deadline)return;
    const timer=window.setInterval(()=>tick(n=>n+1),500);
    return ()=>window.clearInterval(timer);
  },[form.deadline]);
  if(!form.deadline) return <span className="vq-clock">응답 대기</span>;
  const ms=remaining(form,offset), seconds=Math.ceil(ms/1000);
  return <span className="vq-clock" data-urgent={seconds<=10} role="timer" aria-label={'자동 선택까지 '+seconds+'초'}>
    {!small && <Clock3 size={14}/>}
    {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}
  </span>;
}

export function QuestionCenter(){
  const [entries,setEntries]=useState<FormState[]>([]);
  const [selected,select]=useState<string>();
  const last=useRef<{epoch:string;seq:number;now:number}|null>(null);
  const receive=useCallback((data:QuestionSnapshot)=>{
    if(!Array.isArray(data?.questions))return;
    const prior=last.current;
    if(prior && (prior.epoch===data.epoch ? prior.seq>data.seq || (prior.seq===data.seq && prior.now>data.now) : prior.now>data.now))return;
    last.current={epoch:data.epoch,seq:data.seq,now:data.now};
    const offset=data.now-Date.now();
    setEntries(old=>{
      const next:FormState[]=data.questions.map(form=>({form,offset}));
      for(const prev of old){
        if(next.some(v=>v.form.id===prev.form.id))continue;
        const source=data.closed?.id===prev.form.id ? data.closed.source : 'finished';
        next.splice(old.indexOf(prev),0,prev.closing ? prev : {...prev,closing:source});
      }
      return next;
    });
  },[]);
  const refresh=useCallback(()=>{void api.questions().then(receive).catch(()=>{});},[receive]);
  useEffect(()=>{
    const stop=onLive('questions',receive), sync=onLive('resync',refresh);
    refresh();
    return ()=>{stop();sync();};
  },[receive,refresh]);
  const current=entries.find(x=>x.form.id===selected)??entries[0];
  const closingId=entries.find(v=>v.closing)?.form.id;
  useEffect(()=>{
    if(!closingId)return;
    const id=window.setTimeout(()=>setEntries(old=>old.filter(x=>x.form.id!==closingId)),560);
    return ()=>window.clearTimeout(id);
  },[closingId]);
  if(!current)return null;
  const queue=entries.filter(e=>!e.closing);
  return createPortal(entries.map(entry=>
    <QuestionPanel key={entry.form.id} entry={entry} visible={entry===current}
      count={queue.length} next={()=>select(queue[(queue.indexOf(entry)+1)%queue.length]?.form.id)}
      receive={receive} refresh={refresh}/>),document.body);
}

function QuestionPanel({entry,visible,count,next,receive,refresh}:{
  entry:FormState;visible:boolean;count:number;next:()=>void;
  receive:(v:QuestionSnapshot)=>void;refresh:()=>void;
}){
  const {form,offset,closing}=entry;
  const [minimized,minimize]=useState(false);
  const [index,setIndex]=useState(0);
  const [draft,setDraft]=useState<Selection[]>(()=>form.questions.map(()=>({indices:[]})));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [expired,setExpired]=useState(false);
  const [hint,setHint]=useState('');
  const dialog=useRef<HTMLDialogElement>(null);
  const content=useRef<HTMLDivElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const custom=useRef<HTMLTextAreaElement>(null);
  const bar=useRef<HTMLDivElement>(null);
  const question=form.questions[index], choice=draft[index], multiple=question.allowMultiple;
  const last=index===form.questions.length-1;
  const opened=visible&&!minimized;
  const update=(value:Selection)=>{setError('');setDraft(old=>old.map((v,n)=>n===index ? value : v));};
  const valid=choice.auto || (!!choice.indices?.length || !!choice.text?.trim()) && (!choice.custom || !!choice.text?.trim());
  const unavailable=!!closing||busy||expired;
  useLayoutEffect(()=>{
    if(!opened)return;
    const elem=dialog.current!;
    if(!elem.open)elem.showModal();
    return ()=>elem.close();
  },[opened]);
  useLayoutEffect(()=>{
    if(!opened)return;
    if(content.current)content.current.scrollTop=0;
    heading.current?.focus({preventScroll:true});
  },[index,opened]);
  useLayoutEffect(()=>{
    if(!form.deadline || closing)return;
    const ms=remaining(form,offset);
    setExpired(ms<=0);
    const scale=Math.min(1,ms/Math.max(1,form.deadline-form.created));
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animation=bar.current?.animate([{transform:'scaleX('+scale+')'},{transform:'scaleX(0)'}],
      {duration:ms,fill:'both',easing:reduced?'steps('+Math.max(1,Math.ceil(ms/1000))+')':'linear'});
    const timer=window.setTimeout(()=>{setExpired(true);refresh();},ms+150);
    return ()=>{animation?.cancel();window.clearTimeout(timer);};
  },[form,offset,opened,closing,refresh]);
  useEffect(()=>{
    if(!hint)return;
    const timer=window.setTimeout(()=>setHint(''),2400);
    return ()=>window.clearTimeout(timer);
  },[hint]);
  async function send(action:'answer'|'auto'|'extend'){
    if(unavailable)return;
    setBusy(true);setError('');
    try{
      const response=await api.answerQuestion(form.id,{sessionId:form.sessionId,action,deadline:form.deadline,
        answers:action==='answer' ? draft.map(d=>d.auto ? {auto:true} : {indices:d.indices,text:d.custom?d.text?.trim():undefined}) : undefined});
      if(action==='extend')setHint('대기시간을 1분 연장했어요');
      receive(response);
    }catch(e){
      setError(e instanceof Error?e.message:'연결을 확인하고 다시 시도해 주세요.');
      refresh();
    }finally{setBusy(false);}
  }
  function selectOption(i:number){
    const indices=choice.indices??[];
    if(multiple)update({...choice,auto:false,indices:indices.includes(i)?indices.filter(n=>n!==i):[...indices,i]});
    else update({indices:[i]});
  }
  if(!visible)return null;
  if(minimized)return <button type="button" className="vq-pill" onClick={()=>minimize(false)}>
    <MessageCircleQuestion size={18}/>{closing?closedText[closing]:<>질문 {count}건 <Countdown form={form} offset={offset} small/></>}
  </button>;
  const type=multiple?'checkbox':'radio';
  return <dialog ref={dialog} className="vq-layer" aria-labelledby={'vq-title-'+form.id}
    data-closing={!!closing} onCancel={e=>{e.preventDefault();minimize(true);}}
    onKeyDown={e=>e.stopPropagation()} onClick={e=>{if(e.target===e.currentTarget&&!closing)minimize(true)}}>
    <div className="vq-card">
      <header className="vq-top">
        <div className="vq-symbol"><MessageCircleQuestion size={21}/></div>
        <div className="vq-heading"><strong>에이전트 질문</strong><span title={form.sessionName}>{form.sessionName}</span></div>
        {count>1&&<button type="button" onClick={next} className="vq-queue" aria-label="다른 세션 질문 보기">{count}건 <ArrowRight size={13}/></button>}
        <Countdown form={form} offset={offset}/>
        <button type="button" className="vq-fold" aria-label="질문 접기" title="질문 접기" onClick={()=>minimize(true)}><ChevronDown size={19}/></button>
      </header>
      <div className="vq-track">{form.deadline&&<div ref={bar}/>}</div>
      <div className="vq-body" ref={content}>
        <section key={index} className="vq-page">
          <div className="vq-kicker">{form.questions.length>1&&<b>질문 {index+1} / {form.questions.length}</b>}{multiple?'여러 개 선택 가능':'한 가지 선택'}</div>
          <h2 tabIndex={-1} ref={heading} id={'vq-title-'+form.id}>{question.question}</h2>
          <div className="vq-choices" role={multiple?'group':'radiogroup'} aria-labelledby={'vq-title-'+form.id}>
            {question.options.map((label,i)=>{
              const recommended=form.showRecommendation&&question.recommendedOption===i;
              return <label key={i} className="vq-option">
                <input type={type} disabled={unavailable} name={form.id+'-option'} checked={!!choice.indices?.includes(i)} onChange={()=>selectOption(i)}/>
                <span className="vq-marker"><Check size={12}/></span>
                <span className="vq-text"><span>{label}{recommended&&<em>추천</em>}</span>
                {recommended&&<small>{question.recommendationReason}</small>}</span>
              </label>;
            })}
            {form.freeText&&<div className="vq-custom">
              <label className="vq-option">
                <input type={type} name={form.id+'-option'} disabled={unavailable} checked={!!choice.custom} onChange={()=>{
                  const checked=!choice.custom;
                  update({custom:checked,text:checked?choice.text:'',indices:multiple?choice.indices:[]});
                  if(checked)requestAnimationFrame(()=>{custom.current?.focus();custom.current?.scrollIntoView({block:'nearest'});});
                }}/>
                <span className="vq-marker"><Check size={12}/></span><span className="vq-text">직접 입력하기</span><PencilLine size={15}/>
              </label>
              {choice.custom&&<textarea ref={custom} aria-label="직접 답변" placeholder="원하는 방향을 적어 주세요" maxLength={2000} rows={3}
                disabled={unavailable} value={choice.text??''} onChange={e=>update({...choice,text:e.target.value})}/>}
            </div>}
            <label className="vq-option vq-auto">
              <input type={type} disabled={unavailable} name={form.id+'-option'} checked={!!choice.auto} onChange={()=>update({auto:!choice.auto,indices:[]})}/>
              <span className="vq-marker"><Check size={12}/></span>
              <span className="vq-text">알아서 하기</span><Sparkles size={16}/>
            </label>
          </div>
        </section>
      </div>
      <footer className="vq-foot">
        <div className="vq-note" aria-live="polite" data-error={!!error}>{error||hint||(expired?'서버에서 선택을 확인하고 있어요':form.deadline?'시간이 끝나면 추천안으로 진행해요':'직접 답할 때까지 기다려요')}</div>
        <div className="vq-actions">
          {index>0&&<button type="button" disabled={unavailable} onClick={()=>setIndex(i=>i-1)} aria-label="이전 질문"><ArrowLeft size={16}/></button>}
          {!!form.deadline&&<button type="button" className="vq-more" title="대기시간 1분 연장" disabled={unavailable} onClick={()=>void send('extend')}><Plus size={14}/>1분</button>}
          <span className="vq-space"/>
          <button type="button" className="vq-delegate" disabled={unavailable} onClick={()=>void send('auto')} title="지금 알아서 진행">
            {form.questions.length>1?'모두 맡기기':'바로 맡기기'}
          </button>
          <button type="button" className="vq-submit" disabled={!valid||unavailable} onClick={()=>last ? void send('answer') : setIndex(i=>i+1)}>
            {last?'답변 제출':'다음'}{last?<Check size={16}/>:<ArrowRight size={16}/>}
          </button>
        </div>
      </footer>
      {closing&&<div className="vq-sent" role="status">{['cancelled','withdrawn'].includes(closing)?<TimerReset size={24}/>:<Check size={24}/>}{closedText[closing]??closedText.finished}</div>}
    </div>
  </dialog>;
}
