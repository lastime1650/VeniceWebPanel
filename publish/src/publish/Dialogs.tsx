import {useEffect,useRef,useState} from 'react'
import {Check,ChevronDown,MessageCircle,Search,SquareTerminal,X} from 'lucide-react'
import {modelName,type Studio} from './useStudio'
import type {ChatSession,PermissionMode} from '../types'

const permissions={
 'ask':['Ask','파일 수정과 명령 실행 전에 승인을 요청합니다.'],
 'auto-edits':['Auto','파일 편집은 자동으로 처리하고, 삭제와 PowerShell 실행 등은 승인을 요청합니다.'],
 'full-auto':['Full','삭제와 명령 실행을 포함한 도구 사용을 자동 승인합니다. 작업 검증은 유지됩니다.']
}
function Preferences({s}:{s:Studio}){
 const config=s.settings!
 const [token,setToken]=useState('')
 const [chat,setChat]=useState(config.defaultChatModel)
 const [agent,setAgent]=useState(config.defaultAgentModel)
 const [pickedPermission,setPermission]=useState<PermissionMode>()
 const permission=pickedPermission??config.permissionMode??'ask'
 const [persist,toggle]=useState(s.persist)
 const [err,warn]=useState('')
 const [busy,setBusy]=useState(false)
 const [theme,setTheme]=useState(localStorage.getItem('pub.theme')||'light')
 const opts=Array.from(new Set([chat,agent,...s.models.map(x=>x.id)]))
 const [limit,setLimit]=useState(String(config.planCheckTokens??6144))
 async function save(){
   if(Number(limit)>0&&Number(limit)<1500){warn('플랜 검증 토큰 한도는 0 또는 1,500~50,000 사이로 설정하세요.');return}
   setBusy(true)
   try{
     const patch:Record<string,unknown>={defaultChatModel:chat,defaultAgentModel:agent,planCheckTokens:Number(limit)}
     if(token.trim())patch.apiKey=token.trim()
     if(pickedPermission&&pickedPermission!==config.permissionMode)patch.permissionMode=pickedPermission
     await s.settingsChanged(patch,persist)
     localStorage.setItem('pub.theme',theme);document.documentElement.dataset.theme=theme
   }catch(e){warn((e as Error).message)}finally{setBusy(false)}
 }
 const modelOptions=opts.map(id=><option value={id} key={id}>{modelName(id,s.models)}</option>)
 return <form onSubmit={e=>{e.preventDefault();void save()}}>
   <label className="field">Venice API 키
     <input type="password" autoComplete="off" placeholder={config.apiKeyConfigured?config.apiKeyMasked||'연결됨':'API 키를 입력하세요'} value={token} onChange={e=>setToken(e.target.value)}/>
   </label>
   <p className="hint">{config.apiKeyConfigured?'키를 변경할 때만 새 값을 입력하세요.':'이 서버 전용 설정에 저장됩니다. 메시지를 보내려면 키가 필요합니다.'}</p>
   <label className="row">화면 테마<select value={theme} onChange={e=>setTheme(e.target.value)}><option value="light">라이트</option><option value="dark">다크</option><option value="system">시스템</option></select></label>
   <label className="row">일반 대화 모델<select value={chat} onChange={e=>setChat(e.target.value)}>{modelOptions}</select></label>
   <label className="row">에이전트 모델<select value={agent} onChange={e=>setAgent(e.target.value)}>{modelOptions}</select></label>
   <div className="row consent">도구 승인
     <div className="modes" role="group" aria-label="도구 승인" aria-describedby="permission-info">
       {(Object.keys(permissions) as PermissionMode[]).map(v=><button key={v} type="button" disabled={busy} aria-pressed={permission===v}
          onClick={()=>setPermission(v)}>{permissions[v][0]}</button>)}
     </div>
   </div>
   <p className="hint" id="permission-info">{permissions[permission][1]} 저장 후 이 서버의 다음 요청부터 적용됩니다.</p>
   <label className="row">새 에이전트 대화에 퍼지스턴트 사용<input type="checkbox" role="switch" checked={persist} onChange={e=>toggle(e.target.checked)}/></label>
   <details className="advanced">
    <summary>에이전트 설정<ChevronDown/></summary>
    <label className="row">플랜 검증 토큰 한도<input type="number" min="0" max="50000" step="1" required value={limit} onChange={e=>setLimit(e.target.value)}/></label>
    <p className="hint">1,500~50,000 · 0은 모델의 한도만 적용합니다.</p>
    <p className="hint">작업 폴더<br/>{config.workspacePath}</p>
   </details>
   {err&&<p className="warning" role="alert">{err}</p>}
   <div className="decisions"><button className="primary" type="submit" disabled={busy}>{busy?'저장 중…':'저장'}</button></div>
 </form>
}

export function Dialogs({s,target}:{s:Studio;target?:ChatSession}){
 const ref=useRef<HTMLDialogElement>(null)
 const [query,search]=useState('')
 const d=s.dialog!
 const title={settings:'설정',model:'모델 선택',search:'대화 검색',archive:'이전 대화 복원',delete:'대화 삭제',rename:'대화 이름 변경'}[d]
 const close=()=>s.setDialog(null)
 const conf=s.settings
 const models=Array.from(new Set([s.model,...s.models.filter(x=>s.mode!=='agent'||x.model_spec?.capabilities?.supportsFunctionCalling!==false).map(x=>x.id)])).filter(Boolean)
 const matches=(str:string)=>str.toLowerCase().includes(query.trim().toLowerCase())
 const list=d==='search'?s.rows.filter(x=>matches(x.title)||x.messages.some(m=>matches(m.content))):[]
 useEffect(()=>{
   const el=ref.current!
   el.showModal()
   if(matchMedia('(pointer:fine)').matches)el.querySelector('input')?.focus()
   return()=>el.close()
 },[])
 return <dialog ref={ref} aria-label={title} onCancel={close} onClick={e=>{if(e.currentTarget===e.target)close()}}>
  <div className="panel">
    <div className="paneltop"><h2>{title}</h2><button className="icon" onClick={close} aria-label="닫기"><X/></button></div>
    {d==='settings'&&(conf?<Preferences s={s}/>:<p>서버 설정을 불러오는 중입니다.</p>)}
    {d==='model'&&s.mode==='agent'&&conf&&<button className="permission-link" onClick={()=>s.setDialog('settings')}>
      도구 승인 · {permissions[conf.permissionMode||'ask'][0]}<ChevronDown/>
    </button>}
    {(d==='search'||d==='model')&&<>
      <label className="search"><Search/><input type="search" placeholder={title} value={query} onChange={e=>search(e.target.value)}/></label>
      <div className="choices">
        {d==='search'?list.length?list.map(r=><button key={r.id} onClick={()=>s.open(r)}>{r.mode==='chat'?<MessageCircle/>:<SquareTerminal/>}<span>{r.title}</span></button>):<p className="hint">표시할 대화가 없습니다.</p>:
        models.filter(m=>matches(m+' '+modelName(m,s.models))).map(m=><button key={m} onClick={()=>s.chooseModel(m)} title={m}><span>{modelName(m,s.models)}</span>{s.model===m&&<Check/>}</button>)}
      </div>
      {d==='model'&&!conf?.apiKeyConfigured&&<button className="textlink" onClick={()=>s.setDialog('settings')}>API 키 연결 후 다른 모델 불러오기</button>}
    </>}
    {d==='archive'&&<>
     <p>보관된 메시지를 이 대화에 다시 불러올까요?</p>
     <div className="decisions"><button onClick={close}>취소</button><button className="primary" disabled={s.running||s.compressing} onClick={s.restoreArchive}>복원</button></div>
    </>}
    {d==='delete'&&target&&<>
      <p>‘{target.title}’ 대화를 삭제할까요? 삭제한 대화는 복구할 수 없습니다.</p>
      <div className="decisions"><button onClick={close}>취소</button><button className="danger" onClick={()=>s.manage(target.id)}>삭제</button></div>
    </>}
    {d==='rename'&&target&&<form onSubmit={e=>{e.preventDefault();const v=String(new FormData(e.currentTarget).get('title')).trim();if(v)void s.manage(target.id,v)}}>
     <input aria-label="대화 이름" name="title" maxLength={100} defaultValue={target.title} required/>
     <div className="decisions"><button className="primary">변경</button></div>
    </form>}
  </div>
 </dialog>
}
