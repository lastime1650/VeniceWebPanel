import {useEffect,useRef,useState,type CSSProperties} from 'react'
import {EffortWave,getTone} from './EffortWave'
import {ChevronDown,ChevronRight,Infinity as InfinityIcon,RotateCcw} from 'lucide-react'
import {modelName,type Studio} from './useStudio'

const title=(s:string)=>s==='max'?'최고':s==='xhigh'?'XHigh':s.charAt(0).toUpperCase()+s.slice(1)
export function EffortPicker({s}:{s:Studio}){
 const {value,options,fallback}=s.effort
 const [open,toggle]=useState(false)
 const [preview,change]=useState('')
 const root=useRef<HTMLDivElement>(null)
 const trigger=useRef<HTMLButtonElement>(null)
 const drag=useRef(false)
 const level=preview||value
 const last=options.length-1
 const index=options.indexOf(level)
 const model=modelName(s.model,s.models)
 const disabled=s.running||s.saving
 useEffect(()=>{
   if(!open)return
   const click=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))toggle(false)}
   const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){toggle(false);trigger.current?.focus()}}
   document.addEventListener('pointerdown',click)
   document.addEventListener('keydown',escape)
   return()=>{document.removeEventListener('pointerdown',click);document.removeEventListener('keydown',escape)}
 },[open])
 useEffect(()=>{if(disabled||s.dialog)toggle(false)},[disabled,s.dialog])
 async function choose(v:string){
   drag.current=false
   if(!v||v===value){change('');return}
   change(v)
   try{await s.chooseEffort(v)}catch(e){s.fail(e)}finally{change('')}
 }
 const agent=s.mode==='agent'
 const adjustable=!!value&&last>0
 const label=s.persistent?'Persistant':adjustable?title(level):'기본'
 const tone=getTone(level,index,last)
 const palette={'--lo':tone.a,'--hi':tone.b,'--end':tone.c,'--pos':(adjustable?index/last*100:0)+'%'} as CSSProperties
 if(!adjustable&&!agent)return null
 return <div ref={root} className="think" style={palette} data-level={level} data-active={open} onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))toggle(false)}}>
  <button ref={trigger} className="think-trigger" data-persistent={s.persistent} aria-label={'추론 설정 '+label} title={agent?'추론 강도 및 퍼지스턴트':'추론 강도'} aria-expanded={open}
    disabled={disabled} onClick={()=>toggle(!open)}><i aria-hidden="true"/><span key={label}>{label}</span><ChevronDown/></button>
  <div hidden={!open} inert={!open} className="think-body" role="group" aria-label="추론 설정">
   <button className="think-model" title={model} onClick={()=>{toggle(false);s.setDialog('model')}}>
    <strong key={label+level}>{label}{s.persistent&&adjustable&&<small> · {title(level)}</small>}</strong>
    <span><span>{model.replace(/\s+1214 Unrestricted$/i,'')}</span><ChevronRight/></span>
   </button>
   {adjustable&&<button className="think-reset" aria-label="기본 추론 강도 복원" title={'기본값 '+title(fallback)}
     disabled={s.writingEffort} onClick={()=>void choose(fallback)}><RotateCcw/></button>}
   {adjustable&&<EffortWave tone={tone} open={open} persist={s.persistent}/>}
   <div className="think-adjust">
    {adjustable?<div className="think-range">
     <div className="track" aria-hidden="true"><div className="fill"/>
       {options.map((o,i)=><i key={o} data-past={i<index} style={{left:i/last*100+'%'}}/>)}
       <span className="knob"><i key={level}/></span>
     </div>
     <input type="range" min={0} max={last} step={1} value={index} disabled={s.writingEffort}
       aria-label="추론 강도 조절" aria-valuetext={title(level)}
       onPointerDown={e=>{drag.current=true;e.currentTarget.setPointerCapture(e.pointerId)}}
       onChange={e=>{const v=options[Number(e.currentTarget.value)];if(drag.current)change(v);else void choose(v)}}
       onPointerUp={e=>void choose(options[Number(e.currentTarget.value)])}
       onPointerCancel={()=>{drag.current=false;change('')}}/>
    </div>:<span className="no-range">퍼지스턴트 모드</span>}
    {agent&&<button className="think-persist" aria-label="퍼지스턴트 모드" title="퍼지스턴트 모드"
      aria-pressed={s.persistent} disabled={s.writingEffort} onClick={()=>void s.togglePersistent()}><InfinityIcon/></button>}
   </div>
  </div>
 </div>
}
