import {useCallback,useEffect,useRef,useState} from 'react'
import type {Attachment,ChatSession,ChatMessage,RuntimeSessionView,VeniceModel,PublicSettings,PermissionMode} from '../types'
import {api} from '../api'
import {newSessionId} from '../clientId'
import {onLive} from '../liveEvents'

export type Mode=ChatSession['mode']
// The runtime uses the saved session preference, capped by the model's usable input.
const AUTO_COMPACT_TOKENS=500_000
const levels=['none','minimal','low','medium','high','xhigh','max']
function effortFor(models:VeniceModel[],id:string,preferred?:string){
 const spec=models.find(m=>m.id===id)?.model_spec
 const caps=spec?.capabilities
 const options=caps?.supportsReasoningEffort&&Array.isArray(caps.reasoningEffortOptions)
   ?caps.reasoningEffortOptions.filter(v=>typeof v==='string'&&/^[a-z0-9_-]{1,24}$/i.test(v)):[]
 const fallback=[caps?.defaultReasoningEffort,options[0]].find(v=>v&&options.includes(v))||''
 if(options.every(v=>levels.includes(v)))options.sort((a,b)=>levels.indexOf(a)-levels.indexOf(b))
 return {options,value:preferred&&options.includes(preferred)?preferred:fallback,fallback}
}
export type Draft={text:string;files:Attachment[]}
export const blank=():Draft=>({text:'',files:[]})
export const titleOf=(m:Mode)=>m==='agent'?'에이전트 대화':'일반 대화'
export const modelName=(id:string,list:VeniceModel[])=>list.find(x=>x.id===id)?.model_spec?.name||
 (id==='deepseek-v4-1-flash-1214-unrestricted'?'DeepSeek V4.1 Flash 1214 Unrestricted':id)
const active=(s?:RuntimeSessionView)=>s?.status==='running'||s?.status==='queued'||!!s?.waitingFor
const errorText=(e:unknown)=>e instanceof Error?e.message:'요청을 처리할 수 없습니다.'
const prepend=(rows:ChatSession[],s:ChatSession)=>[s,...rows.filter(x=>x.id!==s.id)]

export function useStudio(){
 const [rows,setRows]=useState<ChatSession[]>([])
 const [selected,select]=useState(sessionStorage.getItem('pub.current')||'')
 const [initialMode,setMode]=useState<Mode>(sessionStorage.getItem('pub.mode')==='agent'?'agent':'chat')
 const [settings,setSettings]=useState<PublicSettings>()
 const [changingPermission,setChangingPermission]=useState(false)
 const permissionLock=useRef(false)
 const [models,setModels]=useState<VeniceModel[]>([])
 const fetching=useRef<Promise<VeniceModel[]>|null>(null)
 const [statuses,setStatuses]=useState<Record<string,RuntimeSessionView>>({})
 const [pending,setPending]=useState<Record<string,Draft>>({})
 const [drafts,setDrafts]=useState<Record<string,Draft>>({})
 const [overrides,setOverrides]=useState<Record<string,string>>({})
 const [draftEffort,setDraftEffort]=useState<Record<string,string>>({})
 const [writingEffort,setWritingEffort]=useState(false)
 const [persist,setPersist]=useState(localStorage.getItem('pub.persistent')==='true')
 const [draftPersist,setDraftPersist]=useState<boolean>()
 const live=useRef(new Map<string,string>())
 const [notice,tell]=useState('')
 const [saving,setSaving]=useState(false)
 const [compressing,setCompressing]=useState(false)
 const [connected,setConnected]=useState<boolean>()
 const [dialog,setDialog]=useState<'settings'|'search'|'model'|'archive'|'delete'|'rename'|null>(null)
 const requests=useRef(new Map<string,number>())
 const lock=useRef(false)
 const current=rows.find(r=>r.id===selected)
 const mode=current?.mode||initialMode
 const persistent=mode==='agent'&&(current?current.persistentMode===true:draftPersist??persist)
 const key=current?.id||'new-'+mode
 const model=current?.model||overrides[key]||(mode==='chat'?settings?.defaultChatModel:settings?.defaultAgentModel)||''
 const preference=mode+':'+model
 const preferred=current?current.reasoningEffort:draftEffort[preference]
 const effort=effortFor(models,model,preferred)
 const draft=drafts[key]||blank()
 const running=active(statuses[selected])||!!pending[selected]
 const writeDraft=useCallback((dest:string,change:(d:Draft)=>Draft)=>{
   setDrafts(ds=>({...ds,[dest]:change(ds[dest]||blank())}))
 },[])
 const update=(change:(d:Draft)=>Draft)=>writeDraft(key,change)
 const fail=useCallback((e:unknown)=>tell(errorText(e)),[])
 useEffect(()=>{if(!notice)return;const t=setTimeout(()=>tell(''),4800);return()=>clearTimeout(t)},[notice])
 useEffect(()=>{sessionStorage.setItem('pub.current',selected);sessionStorage.setItem('pub.mode',mode)},[selected,mode])
 const endPending=(id:string)=>setPending(old=>{if(!old[id])return old;const next={...old};delete next[id];return next})
 const invalidate=(id:string)=>{const k=(requests.current.get(id)||0)+1;requests.current.set(id,k);return k}
 const reload=useCallback(async(id:string)=>{
    const version=invalidate(id)
    const s=await api.getSession(id)
    if(s&&requests.current.get(id)===version){
      setRows(all=>prepend(all,s))
      if(s.messages.at(-1)?.role==='assistant')endPending(id)
    }
 },[])
 useEffect(()=>{
    const sync=()=>api.getSessions().then(list=>setRows(old=>{
      const byId=new Map(old.map(x=>[x.id,x]))
      return list.filter(x=>!x.parentId).map(x=>{
        const local=byId.get(x.id)
        return local&&(local.rev||0)>(x.rev||0)?local:x
      })
    })).catch(fail)
    api.getSettings().then(setSettings).catch(fail)
    sync()
    const subs=[
      onLive('connected',setConnected),onLive('resync',sync),
      onLive('state',data=>setStatuses(Object.fromEntries(data.sessions.map((s:RuntimeSessionView)=>[s.id,s])))),
      onLive('status',(s:RuntimeSessionView)=>{
        setStatuses(old=>({...old,[s.id]:s}))
        if(s.status==='deleted'){invalidate(s.id);setRows(old=>old.filter(x=>x.id!==s.id));return}
        if(!active(s)&&s.status!=='idle'){endPending(s.id);if(!s.parentId)void reload(s.id).catch(fail)}
      }),
      onLive('session_saved',({sessionId})=>void reload(sessionId).catch(fail)),
      onLive('snapshot',({sessionId,userMessage,message,plan,final})=>{
        if(!sessionId||!message)return
        live.current.set(sessionId,message.id)
        invalidate(sessionId)
        endPending(sessionId)
        setRows(all=>all.map(row=>{
          if(row.id!==sessionId)return row
          const messages=row.messages.slice()
          for(const m of [userMessage,message] as ChatMessage[]){
            if(!m)continue
            const i=messages.findIndex(prev=>prev.id===m.id)
            if(i===-1)messages.push(m)
            else messages[i]={...messages[i],...m}
          }
          return {...row,messages,plan:plan===undefined?row.plan:plan}
        }))
        if(final)void reload(sessionId).catch(fail)
      })
    ]
    return()=>subs.forEach(off=>off())
 },[fail,reload])
 useEffect(()=>{
   if(!settings?.apiKeyConfigured)return
   let live=true
   const request=api.getModels('text').then(all=>all.filter(m=>!m.model_spec?.offline))
   fetching.current=request
   request.then(all=>{if(live)setModels(all)}).catch(()=>{}).finally(()=>{if(fetching.current===request)fetching.current=null})
   return()=>{live=false}
 },[settings?.apiKeyConfigured,settings?.apiKeyMasked])
 // The server shares approval policy across tabs. Only trust its own response.
 useEffect(()=>{
   const syncPermission=(e:StorageEvent)=>{
     if(e.key!=='pub.permissionChanged'||permissionLock.current)return
     api.getSettings().then(fresh=>{
       if(!permissionLock.current)setSettings(old=>old?{...old,permissionMode:fresh.permissionMode}:old)
     }).catch(fail)
   }
   window.addEventListener('storage',syncPermission)
   return()=>window.removeEventListener('storage',syncPermission)
 },[fail])
 useEffect(()=>{
   if(!selected||!running)return
   const timer=setInterval(async()=>{
     try{
       const state=(await api.getRuntimeState()).sessions.find(x=>x.id===selected)
       if(state)setStatuses(old=>({...old,[selected]:state}))
       if(!active(state)||!connected){await reload(selected);if(!active(state))endPending(selected)}
     }catch{/* reconnect stream will refresh saved turns */}
   },connected?12000:2200)
   return()=>clearInterval(timer)
 },[selected,running,connected,reload])
 function open(row:ChatSession){live.current.delete(row.id);tell('');setMode(row.mode);select(row.id);setDialog(null);void reload(row.id).catch(fail)}
 function create(next:Mode){
   if(!current&&mode===next&&next==='agent')setDraftPersist(undefined)
   if(!current&&mode===next)setDraftEffort(d=>({...d,[preference]:''}))
   tell('');select('');setMode(next);setDialog(null)
 }
 async function togglePersistent(){
   if(mode!=='agent'||writingEffort||running||saving)return
   if(!current){setDraftPersist(!persistent);return}
   setWritingEffort(true)
   try{
     const {session}=await api.saveSession({...current,persistentMode:!persistent})
     invalidate(current.id)
     setRows(rows=>prepend(rows,session))
   }catch(e){fail(e)}finally{setWritingEffort(false)}
 }
 async function chooseEffort(value:string){
   if(writingEffort||!effort.options.includes(value))return
   if(!current){setDraftEffort(old=>({...old,[preference]:value}));return}
   setWritingEffort(true)
   try{
     const {rev}=await api.saveSessionPrefs(current.id,{reasoningEffort:value})
     invalidate(current.id)
     setRows(old=>old.map(r=>r.id===current.id?{...r,reasoningEffort:value,rev:Math.max(rev||0,r.rev||0)}:r))
   }finally{setWritingEffort(false)}
 }
 async function chooseModel(value:string){
   if(running||writingEffort)return
   try{
     if(current){const res=await api.saveSession({...current,model:value});setRows(a=>prepend(a,res.session))}
     else setOverrides(old=>({...old,[key]:value}))
     setDialog(null)
   }catch(e){fail(e)}
 }
 async function send(approve=false){
   if(!settings||lock.current||permissionLock.current||compressing||running||writingEffort)return
   if(!settings.apiKeyConfigured){setDialog('settings');return}
   const text=approve?'계획을 승인합니다. 계속 진행해 주세요.':draft.text.trim()
   const files=approve?[]:draft.files
   if(!text&&!files.length)return
   const id=current?.id||newSessionId(),now=new Date().toISOString()
   lock.current=true;setSaving(true)
   try{
     const isPersistent=persistent
     const available=models.length?models:await fetching.current?.catch(()=>[])||[]
     const spec=available.find(x=>x.id===model)?.model_spec
     const reasoningEffort=effortFor(available,model,preferred).value||undefined
     if(preferred&&!spec)throw Error('모델의 추론 설정을 확인할 수 없습니다. 모델 목록을 다시 불러오세요.')
     if(mode==='agent'){
       const permissions=(await api.getSettings()).permissionMode
       if(permissions!==settings.permissionMode){
         setSettings(old=>old?{...old,permissionMode:permissions}:old)
         tell('다른 화면에서 승인 모드가 변경됐습니다. 방패 버튼에서 확인한 뒤 다시 전송하세요.')
         return
       }
     }
     if(!current){
       const {session}=await api.saveSession({id,title:(text||files[0].name).replace(/\s+/g,' ').slice(0,55),
        mode,model,reasoningEffort,workspacePath:settings.workspacePath,workspacePaths:[settings.workspacePath],persistentMode:isPersistent,
        autoCompactTokens:AUTO_COMPACT_TOKENS,messages:[],createdAt:now,updatedAt:now})
       setRows(all=>prepend(all,session));select(id)
     }else if(current.autoCompactTokens!==AUTO_COMPACT_TOKENS){
       // Migrate older conversations between turns via the dedicated preferences endpoint.
       const {rev}=await api.saveSessionPrefs(id,{autoCompactTokens:AUTO_COMPACT_TOKENS})
       setRows(rows=>rows.map(row=>row.id===id?{...row,autoCompactTokens:AUTO_COMPACT_TOKENS,rev:Math.max(row.rev||0,rev||0)}:row))
     }
     setPending(old=>({...old,[id]:{text,files}}))
     await api.runtimeEnqueue(id,{text,attachments:files.map(a=>a.extractedText?{...a,dataUrl:undefined}:a),
       ...(approve?{approvePlan:{createdAt:current?.plan?.createdAt,updatedAt:current?.plan?.updatedAt}}:{}),
       config:{model,reasoningEffort,permissionMode:settings.permissionMode,persistentMode:isPersistent,toolLoading:'adaptive',
         workspacePath:settings.workspacePath,workspacePaths:[settings.workspacePath],
         modelCapabilities:{...spec?.capabilities,availableContextTokens:spec?.availableContextTokens,maxCompletionTokens:spec?.maxCompletionTokens},
         systemPrompt:mode==='agent'?settings.agentSystemPrompt:settings.chatSystemPrompt,
         veniceParameters:{include_venice_system_prompt:settings.includeVeniceSystemPrompt,enable_web_search:settings.defaultWebSearch,
           enable_web_citations:!!settings.defaultWebSearch&&settings.defaultWebSearch!=='off'}}})
     if(!approve)writeDraft(key,blank)
     if(!current&&mode==='agent')setDraftPersist(undefined)
     if(!current)setDraftEffort(old=>({...old,[preference]:''}))
   }catch(e){
     endPending(id)
     if(!current)writeDraft(id,()=>draft)
     fail(e)
   }finally{lock.current=false;setSaving(false)}
 }
 function notifyPermission(){
   try{localStorage.setItem('pub.permissionChanged',String(Date.now()))}catch{/* per-turn check still applies */}
 }
 async function changePermission(value:PermissionMode){
   if(!settings||permissionLock.current||lock.current)return false
   if(value===settings.permissionMode)return true
   permissionLock.current=true
   setChangingPermission(true)
   try{
     const saved=await api.saveSettings({permissionMode:value})
     if(saved.permissionMode!==value)throw Error('승인 모드를 저장하지 못했습니다.')
     setSettings(saved)
     notifyPermission()
     return true
   }finally{
     permissionLock.current=false
     setChangingPermission(false)
   }
 }
 async function settingsChanged(patch:Record<string,unknown>,flag:boolean){
   const saved=await api.saveSettings(patch)
   if(patch.permissionMode)notifyPermission()
   setOverrides(old=>Object.fromEntries(Object.entries(old).filter(([k])=>k==='new-chat'?saved.defaultChatModel===settings?.defaultChatModel:saved.defaultAgentModel===settings?.defaultAgentModel)))
   if(flag!==persist)setDraftPersist(undefined)
   setSettings(saved);setPersist(flag);localStorage.setItem('pub.persistent',String(flag))
   setDialog(null);tell('설정을 저장했습니다.')
 }
 async function restoreArchive(){
   if(!current?.archive||running||compressing)return
   setDialog(null);setCompressing(true)
   try{
    const {session}=await api.changeArchive(current,'restore')
    setRows(all=>prepend(all,session))
    tell('이전 대화를 복원했습니다.')
   }catch(e){fail(e)}finally{setCompressing(false)}
 }
 async function manage(id:string,title?:string){
   if(active(statuses[id])||pending[id]){tell('실행이 끝난 뒤 변경할 수 있습니다.');return}
   try{
     if(title){
       await api.renameSession(id,title)
       setRows(all=>all.map(r=>r.id===id?{...r,title}:r))
     }else{
       await api.deleteSession(id);invalidate(id)
       setRows(all=>all.filter(r=>r.id!==id))
       if(id===selected)create(mode)
     }
     setDialog(null)
   }catch(e){fail(e)}
 }
 return {rows:rows.filter(s=>!s.parentId).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),selected,current,mode,model,models,settings,dialog,setDialog,
   draft,key,update,running,pending:pending[selected],saving,compressing,persist,connected,notice,tell,fail,open,create,send,
   persistent,togglePersistent,liveId:live.current.get(selected),
   effort,chooseEffort,writingEffort,chooseModel,changePermission,changingPermission,settingsChanged,restoreArchive,manage,statuses,active,stop:()=>api.runtimeStop(selected).catch(fail)}
}
export type Studio=ReturnType<typeof useStudio>
