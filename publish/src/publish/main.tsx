import {useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ChevronDown,Ellipsis,Menu,MessageCircle,PanelLeft,PenLine,Search,Settings2,SquarePen,SquareTerminal,Trash2,X} from 'lucide-react'
import {QuestionCenter} from '../components/QuestionCenter'
import {Composer} from './Composer'
import {Thread} from './Thread'
import {Dialogs} from './Dialogs'
import {Mark,Venice} from './Venice'
import {modelName,titleOf,useStudio,type Mode} from './useStudio'
import type {ChatSession} from '../types'
import './style.css'
import './effort.css'
import './approval.css'
import './motion.css'

document.documentElement.dataset.theme=localStorage.getItem('pub.theme')||'light'
const compact=matchMedia('(max-width: 760px)')
function App(){
 const s=useStudio()
 const [mobile,setMobile]=useState(compact.matches)
 const [nav,setNav]=useState(!compact.matches&&localStorage.getItem('pub.hide')!=='yes')
 const [menu,showMenu]=useState('')
 const [target,choose]=useState<ChatSession>()
 const landing=!s.current?.messages.length&&!s.pending&&!s.running&&!s.current?.archive
 const agent=s.mode==='agent'
 const name=modelName(s.model,s.models)
 const toggleNav=(open:boolean)=>{
   setNav(open)
   if(!mobile)localStorage.setItem('pub.hide',open?'no':'yes')
 }
 function create(mode:Mode){
   s.create(mode)
   if(mobile)setNav(false)
   requestAnimationFrame(()=>document.querySelector('textarea')?.focus())
 }
 useEffect(()=>{
   const resize=()=>{setMobile(compact.matches);setNav(!compact.matches&&localStorage.getItem('pub.hide')!=='yes')}
   compact.addEventListener('change',resize)
   return()=>compact.removeEventListener('change',resize)
 },[])
 useEffect(()=>{
   const click=(e:MouseEvent)=>{if(!(e.target as Element).closest('.more,.options'))showMenu('')}
   const key=(e:KeyboardEvent)=>{
    if(document.querySelector('dialog[open]'))return
    if(e.key==='Escape'){showMenu('');if(mobile)setNav(false)}
    if(e.metaKey||e.ctrlKey){
     if(e.key.toLowerCase()==='k'){e.preventDefault();s.setDialog('search')}
     if(e.shiftKey&&e.key.toLowerCase()==='o'){e.preventDefault();create(s.mode)}
    }
   }
   document.addEventListener('click',click);document.addEventListener('keydown',key)
   return()=>{document.removeEventListener('click',click);document.removeEventListener('keydown',key)}
 })
 useEffect(()=>{if(s.dialog&&mobile)setNav(false)},[s.dialog,mobile])
 useEffect(()=>{document.title=(s.current?.title||titleOf(s.mode))+' · VeniceWeb'},[s.current?.title,s.mode])
 return <div className={'app'+(nav?' navopen':'')}>
  {mobile&&nav&&<button className="shade" aria-label="메뉴 닫기" onClick={()=>toggleNav(false)}/>}
  <aside inert={!nav} aria-label="대화 목록">
   <div className="brand"><Mark/><b>VeniceWeb</b><span className="flex"/><button className="icon" title="사이드바 닫기" aria-label="사이드바 닫기" onClick={()=>toggleNav(false)}>{mobile?<X/>:<PanelLeft/>}</button></div>
   <div className="side-actions">
    <button className="new" onClick={()=>create(s.mode)}><SquarePen/>새 대화<span className="flex"/><kbd>Ctrl ⇧ O</kbd></button>
    <button onClick={()=>s.setDialog('search')}><Search/>대화 검색<span className="flex"/><kbd>Ctrl K</kbd></button>
   </div>
   <div className="section">최근 대화</div>
   <nav>
    {!s.rows.length&&<div className="no-history">아직 대화가 없습니다.</div>}
    {s.rows.map(row=><div className={'history'+(s.selected===row.id?' selected':'')} key={row.id}>
      <button className="entry" title={row.title} onClick={()=>{s.open(row);if(mobile)setNav(false)}}>
       {row.mode==='agent'?<SquareTerminal/>:<MessageCircle/>}<span>{row.title}</span>{s.active(s.statuses[row.id])&&<i/>}
      </button>
      <button className="more" aria-label={row.title+' 메뉴'} aria-expanded={menu===row.id} onClick={()=>{choose(row);showMenu(menu===row.id?'':row.id)}}><Ellipsis/></button>
      {menu===row.id&&<div className="options">
       <button onClick={()=>{s.setDialog('rename');showMenu('')}}><PenLine/>이름 변경</button>
       <button className="bad" onClick={()=>{s.setDialog('delete');showMenu('')}}><Trash2/>삭제</button>
      </div>}
     </div>)}
   </nav>
   <div className="side-foot"><button onClick={()=>s.setDialog('settings')}><Settings2/>설정</button></div>
  </aside>
  <main inert={mobile&&nav}>
   <header>
    {!nav&&<button className="icon reveal" aria-label="사이드바 열기" title="사이드바 열기" onClick={()=>toggleNav(true)}>{mobile?<Menu/>:<PanelLeft/>}</button>}
    <div className="modes" role="group" aria-label="대화 모드">
      {(['chat','agent'] as Mode[]).map(m=><button key={m} aria-label={titleOf(m)} aria-pressed={m===s.mode} onClick={()=>{if(s.mode!==m)create(m)}}>
        {m==='chat'?<MessageCircle/>:<SquareTerminal/>}
        <span>{m==='chat'?'일반':'에이전트'}<span className="long"> 대화</span></span>
      </button>)}
    </div>
    <span className="flex"/>
    <button className="model" title={name} aria-label={'모델 선택 '+name} disabled={s.running||!s.settings} onClick={()=>s.setDialog('model')}>
      <span>{name.replace(mobile?/\s+Flash 1214 Unrestricted$/i:/\s+1214 Unrestricted$/i,'')||'모델 선택'}</span><ChevronDown/>
    </button>
   </header>
   {(s.notice||s.connected===false)&&<div className="toast" role="status">{s.notice||'서버에 다시 연결하는 중입니다…'}</div>}
   <div className={'stage'+(landing?' landing':'')}>
    {landing?<div className="welcome"><Venice agent={agent}/><h1 key={s.mode}>{agent?'어떤 작업을 시작할까요?':'무엇을 도와드릴까요?'}</h1></div>:<Thread key={s.key} s={s}/>}
    <Composer s={s} landing={landing}/>
   </div>
  </main>
  {s.dialog&&<Dialogs key={s.dialog} s={s} target={target}/>}
  <QuestionCenter/>
 </div>
}
createRoot(document.getElementById('root')!).render(<App/>)
