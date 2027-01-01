import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowUp,Mic,Paperclip,Square,X,FileText,LoaderCircle,Check} from 'lucide-react'
import {api} from '../api'
import type {Studio} from './useStudio'
import {EffortPicker} from './EffortPicker'
import {ApprovalPicker} from './ApprovalPicker'

export function Composer({s,landing}:{s:Studio;landing:boolean}){
 const file=useRef<HTMLInputElement>(null),text=useRef<HTMLTextAreaElement>(null)
 const recorder=useRef<MediaRecorder|null>(null),mounted=useRef(true)
 const [voice,setVoice]=useState<'off'|'opening'|'recording'|'transcribing'>('off')
 const [uploading,upload]=useState(false)
 const [over,drag]=useState(false)
 const off=voice!=='off'||uploading||s.compressing||s.saving||s.writingEffort||s.changingPermission
 const ready=!!(s.draft.text.trim()||s.draft.files.length)
 useEffect(()=>{
  mounted.current=true
  return()=>{mounted.current=false;cancelRecord()}
 },[])
 useLayoutEffect(()=>{
   const el=text.current!
   el.style.height='0px';el.style.height=el.scrollHeight+'px'
 },[s.draft.text])
 useEffect(()=>{if(matchMedia('(pointer:fine)').matches)text.current?.focus()},[s.key])
 async function attach(files:File[]){
   if(!files.length||off)return
   upload(true)
   try{
     for(const f of files){
       try{const a=await api.uploadFile(f);s.update(old=>({...old,files:[...old.files,a]}))}
       catch(e){s.fail(e)}
     }
   }finally{upload(false);text.current?.focus()}
 }
 function cancelRecord(){
   const rec=recorder.current
   if(rec){
     rec.onstop=null
     if(rec.state!=='inactive')rec.stop()
     rec.stream.getTracks().forEach(t=>t.stop())
   }
   recorder.current=null
   if(mounted.current)setVoice('off')
 }
 async function record(){
   if(voice==='recording'){recorder.current?.stop();return}
   if(!s.settings?.apiKeyConfigured){s.setDialog('settings');return}
   if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){s.tell('이 환경에서는 음성 입력을 사용할 수 없습니다.');return}
   setVoice('opening')
   let stream:MediaStream|undefined
   try{
     stream=await navigator.mediaDevices.getUserMedia({audio:true})
     if(!mounted.current){stream.getTracks().forEach(t=>t.stop());return}
     const rec=new MediaRecorder(stream)
     const audio:Blob[]=[]
     recorder.current=rec
     rec.ondataavailable=e=>{if(e.data.size)audio.push(e.data)}
     rec.onerror=()=>{cancelRecord();s.tell('녹음을 완료하지 못했습니다.')}
     rec.onstop=async()=>{
       rec.stream.getTracks().forEach(t=>t.stop())
       recorder.current=null;setVoice('transcribing')
       try{
         const type=rec.mimeType.split(';')[0]||'audio/webm'
         const blob=new File(audio,'voice.'+(type.includes('mp4')?'mp4':type.includes('ogg')?'ogg':'webm'),{type})
         const result=await api.transcribeAudio(blob,{model:s.settings?.defaultAsrModel})
         const transcript=String(result.text||result.transcript||result.data?.text||'').trim()
         if(!transcript)throw Error('인식된 음성이 없습니다.')
         s.update(prev=>({...prev,text:[prev.text,transcript].filter(Boolean).join(' ')}))
         text.current?.focus()
       }catch(e){s.fail(e)}finally{setVoice('off')}
     }
     rec.start();setVoice('recording')
   }catch{stream?.getTracks().forEach(t=>t.stop());setVoice('off');s.tell('브라우저에서 마이크 접근을 허용해 주세요.')}
 }
 function send(){
   if(off||s.running||!ready)return
   void s.send()
 }
 return <div className={'dock'+(landing?' start':'')}>
  <div className={'composer'+(over?' drag':'')} onDragOver={e=>{e.preventDefault();drag(true)}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))drag(false)}} onDrop={e=>{e.preventDefault();drag(false);void attach([...e.dataTransfer.files])}}>
   <input type="file" hidden multiple ref={file} onChange={e=>{void attach([...(e.currentTarget.files||[])]);e.target.value=''}}/>
   {s.draft.files.length>0&&<div className="files">{s.draft.files.map(a=><div key={a.id} className="tag"><FileText/><span>{a.name}</span><button aria-label={a.name+' 제거'} onClick={()=>s.update(d=>({...d,files:d.files.filter(f=>f.id!==a.id)}))}><X/></button></div>)}</div>}
   <textarea aria-label="메시지" placeholder={s.mode==='chat'?'무엇이든 물어보세요':'에이전트에게 작업을 요청하세요'} rows={1} ref={text} value={s.draft.text} disabled={s.saving}
      onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();void attach([...e.clipboardData.files])}}}
      onChange={e=>{const value=e.target.value;s.update(d=>({...d,text:value}))}}
      onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229&&!matchMedia('(pointer:coarse)').matches){e.preventDefault();send()}}}/>
   <div className="actions">
     <button className="icon" aria-label="파일 첨부" title="파일 첨부" disabled={off} onClick={()=>file.current?.click()}>{uploading?<LoaderCircle className="spin"/>:<Paperclip/>}</button>
     <ApprovalPicker s={s} key={s.key} disabled={off}/>
     <span className="flex"/>
     {voice==='recording'&&<><button aria-label="녹음 취소" className="icon" onClick={cancelRecord}><X/></button><small className="rec">녹음 중</small></>}
     {voice==='transcribing'&&<small>음성 변환 중</small>}
     <button className="icon" title={voice==='recording'?'녹음 완료':'음성 입력'} aria-label={voice==='recording'?'녹음 완료':'음성 입력'} disabled={off&&voice!=='recording'} onClick={record}>
       {voice==='recording'?<Check/>:voice==='off'?<Mic/>:<LoaderCircle className="spin"/>}
     </button>
     {voice==='off'&&<EffortPicker key={s.key+':'+s.model} s={s}/>}
     {s.running?<button className="submit" title="응답 중지" aria-label="응답 중지" onClick={s.stop}><Square size={14} fill="currentColor"/></button>:
      <button className="submit" title="메시지 전송" aria-label="메시지 전송" disabled={!ready||off||!s.settings} onClick={send}><ArrowUp strokeWidth={2.35} size={21}/></button>}
   </div>
  </div>
 </div>
}
