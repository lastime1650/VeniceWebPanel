import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import {Check,ChevronDown,LoaderCircle,ShieldAlert,ShieldCheck,ShieldQuestion} from 'lucide-react'
import type {PermissionMode} from '../types'
import type {Studio} from './useStudio'

const modes={
  'ask':{name:'승인 요청',alias:'Ask',icon:ShieldQuestion,detail:'파일 수정과 명령 실행 전에 묻습니다.'},
  'auto-edits':{name:'나 대신 승인',alias:'Auto',icon:ShieldCheck,detail:'편집은 자동, 삭제·명령 실행은 직접 승인'},
  'full-auto':{name:'전체 권한',alias:'Full',icon:ShieldAlert,detail:'삭제와 명령 실행도 자동 승인합니다.'}
}
const keys=Object.keys(modes) as PermissionMode[]

export function ApprovalPicker({s,disabled}:{s:Studio;disabled:boolean}){
 const id=useId()
 const button=useRef<HTMLButtonElement>(null)
 const pop=useRef<HTMLDivElement>(null)
 const byKey=useRef(false)
 const [open,setOpen]=useState(false)
 const [help,setHelp]=useState(false)
 const [error,setError]=useState('')
 const mode=s.settings?.permissionMode||'ask'
 const {icon:Icon,name,alias}=modes[mode]
 function close(){
   const el=pop.current
   if(el?.matches(':popover-open'))el.hidePopover()
 }
 useEffect(()=>{
   const el=pop.current!
   const toggle=()=>{
     const shown=el.matches(':popover-open')
     setOpen(shown)
     if(!shown){setHelp(false);setError('')}
   }
   const before=(e:Event)=>{
     if((e as ToggleEvent).newState==='open')el.style.visibility='hidden'
   }
   el.addEventListener('beforetoggle',before)
   el.addEventListener('toggle',toggle)
   return()=>{el.removeEventListener('toggle',toggle);el.removeEventListener('beforetoggle',before)}
 },[])
 useEffect(()=>{if(s.dialog||s.saving)close()},[s.dialog,s.saving])
 useLayoutEffect(()=>{
   if(!open)return
   const el=pop.current!,anchor=button.current!
   const viewport=window.visualViewport
   const place=()=>{
     const r=anchor.getBoundingClientRect()
     const x=viewport?.offsetLeft||0,y=viewport?.offsetTop||0
     const w=viewport?.width||innerWidth,h=viewport?.height||innerHeight
     const above=r.top-y-20,below=y+h-r.bottom-20
     el.style.width=Math.min(346,w-20)+'px'
     const up=above>=el.scrollHeight||above>=below
     el.dataset.side=up?'above':'below'
     el.style.maxHeight=Math.max(80,up?above:below)+'px'
     const left=Math.max(x+10,Math.min(r.left-9,x+w-el.offsetWidth-10))
     el.style.left=left+'px'
     el.style.top=(up?Math.max(y+8,r.top-el.offsetHeight-9):r.bottom+9)+'px'
     el.style.setProperty('--origin',(r.left+r.width/2-left)+'px')
     el.style.visibility='visible'
   }
   place()
   if(byKey.current){
     byKey.current=false
     el.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus({preventScroll:true})
   }
   const resize=new ResizeObserver(place)
   resize.observe(anchor)
   resize.observe(el)
   viewport?.addEventListener('resize',place)
   viewport?.addEventListener('scroll',place)
   window.addEventListener('resize',place)
   return()=>{
     resize.disconnect()
     viewport?.removeEventListener('resize',place)
     viewport?.removeEventListener('scroll',place)
     window.removeEventListener('resize',place)
   }
 },[open,help,error])
 async function choose(next:PermissionMode){
   setError('')
   try{
     if(await s.changePermission(next)){
       close()
       requestAnimationFrame(()=>button.current?.focus({preventScroll:true}))
     }
   }catch{
     const text='승인 모드를 저장하지 못했습니다. 다시 시도해 주세요.'
     if(pop.current?.matches(':popover-open'))setError(text)
     else s.tell(text)
   }
 }
 return <>
   <button type="button" ref={button} className="icon approval-trigger" data-permission={mode}
     title={'도구 승인 · '+name+' ('+alias+')'} aria-label={'도구 승인 · '+name} aria-expanded={open}
     aria-controls={id} aria-haspopup="dialog" popoverTarget={id} onClick={e=>{byKey.current=e.detail===0}}
     disabled={disabled||!s.settings}>
      {s.changingPermission?<LoaderCircle className="spin"/>:<Icon key={mode}/>}
   </button>
   <div ref={pop} id={id} popover="auto" role="dialog" aria-label="도구 승인" className="approval-pop"
     onBlur={e=>{if(e.relatedTarget&&e.relatedTarget!==button.current&&!e.currentTarget.contains(e.relatedTarget))close()}}>
     <div className="approval-top">
       <strong>도구 승인</strong>
       <button type="button" aria-expanded={help} aria-controls={id+'-help'} onClick={()=>setHelp(!help)}>자세히 알아보기<ChevronDown/></button>
     </div>
     <p id={id+'-help'} hidden={!help}>이 서버의 모든 대화에 다음 요청부터 적용됩니다. 진행 중인 작업은 기존 권한을 유지합니다. 전체 권한에서도 작업 검증은 계속됩니다.</p>
     <div role="menu" aria-label="승인 방식" onKeyDown={e=>{
        if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
        e.preventDefault()
        const items=[...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')]
        const at=items.indexOf(document.activeElement as HTMLButtonElement)
        const index=e.key==='Home'?0:e.key==='End'?items.length-1:(at+(e.key==='ArrowDown'?1:-1)+items.length)%items.length
        items[index].focus()
     }}>
       {keys.map(k=>{
          const item=modes[k],selected=mode===k
          return <button type="button" key={k} data-permission={k} role="menuitemradio" aria-checked={selected}
             aria-label={item.name} aria-describedby={id+k} onClick={()=>void choose(k)} disabled={s.changingPermission}>
             <span className="approval-glyph"><item.icon/></span>
             <span className="approval-copy"><strong>{item.name}<small>{item.alias}</small></strong><span id={id+k}>{item.detail}</span></span>
             {selected&&<Check className="selected-check" strokeWidth={2.5}/>}
          </button>
       })}
     </div>
     {error&&<p className="warning" role="alert">{error}</p>}
   </div>
 </>
}
