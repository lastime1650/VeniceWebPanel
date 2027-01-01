import {memo,useMemo,useState} from 'react'
import {useFollow} from './motion'
import {usePlayback,useReplyClock} from './playback'
import {Brain,ChevronRight,Check,LoaderCircle,AlertCircle,Terminal,FileText,ListChecks,Globe,ArrowUpRight,ChevronDown} from 'lucide-react'
import {sourcesFor,type Sources} from './sources'
import {createFormatter} from './format'
import './answer.css'
import {api} from '../api'
import {buildTimeline,type TimelineBlock} from '../components/messageTimeline'
import type {ChatMessage,ToolEventItem,ChatSession} from '../types'
import type {Studio} from './useStudio'
import {Mark} from './Venice'

const Reason=memo(function Reason({text,live}:{text:string;live:boolean}){
 const ref=usePlayback(useReplyClock(),text,live,true)
 return <div className="detail" ref={ref}/>
})
const Answer=memo(function Answer({text,live,sources,streaming,clock}:{text:string;live:boolean;sources:Sources;streaming:boolean;clock:ReturnType<typeof useReplyClock>}){
 const shown=streaming?text.replace(/(?<![\d^])\^[ \t]*(?:[1-9][\d, \t]*)?$/,''):text
 const format=useMemo(()=>createFormatter(sources),[sources])
 const html=useMemo(()=>format(shown),[shown,format])
 const ref=usePlayback(clock,html,live)
 return <div ref={ref} className="prose" onClick={e=>{
   const a=(e.target as Element).closest('a');if(a?.href){e.preventDefault();window.open(a.href,'_blank','noopener,noreferrer')}
 }}/>
})

function SourcesFooter({sources}:{sources:Sources}){
 const [all,expand]=useState(false)
 const rows=sources.items
 if(!rows.length)return null
 return <footer className="source-list" aria-label="웹 출처">
   <div className="source-label"><Globe/>웹 출처 <span>{rows.length}</span>
    {rows.length>2&&<button onClick={()=>expand(!all)} aria-expanded={all}>{all?'접기':'모두 보기'}<ChevronDown/></button>}
   </div>
   <div className="source-grid">
     {rows.slice(0,all?undefined:2).map(c=><a href={c.href} key={c.href} title={c.title+' · '+c.domain} target="_blank" rel="noopener noreferrer">
       <span>{c.index}</span><div><b>{c.title}</b>{c.title!==c.domain&&<small>{c.domain}</small>}</div><ArrowUpRight/>
     </a>)}
   </div>
 </footer>
}
type Plan=ChatSession['plan']
function Activity({parts,plan,ms,live}:{parts:TimelineBlock[];plan:Plan;ms?:number;live:boolean}){
 const [open,setOpen]=useState(false)
 const tools=parts.flatMap(p=>p.kind==='tools'?p.tools:[])
 const reasoning=parts.some(p=>p.kind==='reasoning')
 const pending=tools.some(t=>t.status==='approval'&&t.approvalId)
 const running=tools.some(t=>t.status==='running')
 const label=[reasoning?'추론'+(ms?' '+Math.max(1,Math.round(ms/1000))+'초':''):'',tools.length?'도구 '+tools.length+'회':'',plan?.steps?.length?'작업 계획':''].filter(Boolean).join(' · ')
 if(!label)return null
 return <details className={'activity'+(pending?' waiting':'')} onToggle={e=>setOpen(e.currentTarget.open)}>
   <summary><ChevronRight className="chev"/>{pending?<AlertCircle/>:running?<LoaderCircle className="spin"/>:<Brain/>}
    {pending?'승인 대기 · 실행 내용 확인':label}<span>{open?'가리기':'보기'}</span>
   </summary>
   {open&&<div className="activity-inner">
     {parts.map((p,i)=>{
       if(p.kind==='reasoning')return <section className="reason" key={p.key}><b>추론</b><Reason text={p.text} live={live&&i===parts.length-1}/></section>
       if(p.kind==='tools')return p.tools.map(t=><Tool key={t.id} item={t}/>)
       return null
     })}
     {plan?.steps?.length?<section className="plan">
       <b><ListChecks/>작업 계획 · {plan.steps.filter(x=>x.status==='done').length}/{plan.steps.length}</b>
       {plan.steps.map((step,i)=><div key={i}>{step.status==='done'?'✓':step.status==='in_progress'?'◉':'○'} {step.title}</div>)}
     </section>:null}
   </div>}
 </details>
}

function Tool({item}:{item:ToolEventItem}){
 const [working,wait]=useState(false),[error,warn]=useState('')
 const approval=item.status==='approval'&&!!item.approvalId
 const fault=['error','rejected'].includes(item.status)
 async function choose(decision:'approve'|'reject'){
   wait(true);warn('')
   try{const r=await api.approveTool(item.approvalId!,decision);if(!r.ok)warn('요청이 만료되었거나 이미 처리되었습니다.')}
   catch{warn('결정을 전송하지 못했습니다. 다시 시도해 주세요.')}finally{wait(false)}
 }
 return <div className={'tool'+(approval?' approval':'')}>
   <details key={approval?'ask':'info'} open={approval||undefined}>
    <summary><ChevronRight className="chev"/><Terminal/>{item.name}
      {fault?<AlertCircle className="bad"/>:item.status==='running'?<LoaderCircle className="spin"/>:approval?<strong>승인 대기</strong>:<Check/>}
    </summary>
    <div className="detail">
      {Object.keys(item.args||{}).length>0&&<pre>{JSON.stringify(item.args,null,2)}</pre>}
      {item.diff&&<pre>{item.diff}</pre>}{item.output&&<pre>{item.output}</pre>}
    </div>
   </details>
   {approval&&<div className="decisions"><button disabled={working} onClick={()=>choose('reject')}>거절</button><button className="primary" disabled={working} onClick={()=>choose('approve')}>이번 실행 승인</button>{error}</div>}
 </div>
}
const Message=memo(function Message({m,live,streaming,plan}:{m:ChatMessage;live:boolean;streaming:boolean;plan:Plan}){
 const clock=useReplyClock()
 const sources=useMemo(()=>sourcesFor(m),[m.citations,m.tools])
 const refs=useMemo(()=>sourcesFor({citations:m.citations}),[m.citations])
 const parts=useMemo(()=>{
   const blocks:TimelineBlock[]=[]
   if(m.role==='user')return blocks
   const timeline=buildTimeline(m)
   if(timeline)return timeline
   if(m.reasoning)blocks.push({kind:'reasoning',key:'r',text:m.reasoning})
   if(m.tools?.length)blocks.push({kind:'tools',key:'tools',tools:m.tools})
   if(m.content)blocks.push({kind:'text',key:'text',text:m.content})
   return blocks
 },[m])
 if(m.role==='user')return <article className="mine">
  {m.attachments?.map(a=><div className="tag" key={a.id}><FileText/>{a.name}</div>)}
  {m.content&&<div className="bubble" dir="auto">{m.content}</div>}
 </article>
 const state=m.outcome&&({failed:'응답 오류',stopped:'응답 중지',paused:'일시 정지',pending:'추가 확인 필요',unverified:'검증 보류',truncated:'응답이 중간에 끝났습니다.'} as Record<string,string>)[m.outcome]
 return <article className="theirs" data-live={live||undefined}>
  <div className="author"><Mark/>VeniceWeb</div>
  <Activity parts={parts} plan={plan} ms={m.thinkingMs} live={live&&streaming}/>
  {parts.map(p=>{
    if(p.kind==='text')return <Answer text={p.text} live={live} streaming={streaming} sources={refs} clock={clock} key={p.key}/>
    if(p.kind==='inputs')return p.inputs.map(d=><div className="bubble" key={d.id}>{d.text}</div>)
    return null
  })}
  {!streaming&&<SourcesFooter sources={sources}/>}
  {state&&<div className="warning">{state}{m.error?.message?' · '+m.error.message:''}</div>}
 </article>
})
export function Thread({s}:{s:Studio}){
 const curr=s.current,plan=curr?.plan
 const scroll=useFollow(curr?.messages,s.running)
 return <div className="timeline" ref={scroll}>
   <div className="stream">
    {curr?.archive&&<button className="archive-note" disabled={s.running||s.compressing} onClick={()=>s.setDialog('archive')}>이전 대화 복원</button>}
    {curr?.messages.map((m,i)=><Message m={m} key={m.id} live={m.id===s.liveId}
      streaming={s.running&&m.id===s.liveId} plan={i===curr.messages.length-1?plan:undefined}/>)}
    {s.pending&&<div className="mine"><div className="bubble">{s.pending.text||s.pending.files[0]?.name}</div></div>}
    {plan?.readyForApproval&&!s.running&&<button className="primary" onClick={()=>s.send(true)}>계획 승인 후 계속</button>}
    {s.running&&<div role="status" className="progress"><i/><span>{s.statuses[s.selected]?.waitingFor==='approval'?'도구 승인 대기 중':s.mode==='chat'?'답변 작성 중':'작업 중'}</span></div>}
   </div>
 </div>
}
