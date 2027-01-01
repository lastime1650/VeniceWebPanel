import {useLayoutEffect,useMemo,useRef} from 'react'
import {reduced} from './motion'

// Incoming snapshots contain the entire reply. Queue rendered characters, not
// Markdown source or network packets. No future text is mounted in the viewport.
const RATE=144
const START_MS=210
const FADE_MS=370
const segmenter=new Intl.Segmenter('ko',{granularity:'grapheme'})
type Stroke={from:number;to:number;at:number}
type Run={node:Node;end:number;offsets?:number[]}

function math(root:HTMLElement){
 if(root.querySelector('[data-equation]:empty'))void import('./equations')
   .then(m=>{if(root.isConnected)m.typeset(root)})
   .catch(()=>root.querySelectorAll<HTMLElement>('[data-equation]:empty').forEach(el=>{el.textContent=el.dataset.equation||''}))
}

// Template elements are never inserted until the clock reaches their contents.
// Identical ASCII and precomposed Korean need no extra grapheme index.
function parse(html:string,plain:boolean){
 const template=document.createElement('template')
 if(plain)template.content.append(document.createTextNode(html))
 else template.innerHTML=html
 const runs:Run[]=[]
 let length=0
 function visit(node:Node){
   if(node.nodeType===Node.TEXT_NODE){
     const text=node.nodeValue||''
     if(!text)return
     const offsets=/[^\x20-\x7e\t\n가-힣]/u.test(text)?Array.from(segmenter.segment(text),s=>s.index):undefined
     length+=offsets?.length??text.length
     runs.push({node,end:length,offsets})
   }else if(node.nodeType===Node.ELEMENT_NODE&&!node.hasChildNodes()){
     runs.push({node,end:++length})
   }else node.childNodes.forEach(visit)
 }
 visit(template.content)
 return {runs,length,fragment:template.content}
}

class Block{
 page:ReturnType<typeof parse>|null=null
 parents=new WeakMap<Node,Node>()
 cursor=0
 nextRun=0
 trail:Stroke[]=[]
 active=new Set<Animation>()
 constructor(readonly el:HTMLElement){}
 get remaining(){return (this.page?.length||0)-this.cursor}
 clear(){
   for(const a of this.active)a.cancel()
   this.active.clear()
   this.parents=new WeakMap()
   this.page=null
   this.nextRun=this.cursor=0
 }
 replace(html:string,plain:boolean){
   const old=this.cursor
   this.clear()
   this.page=parse(html,plain)
   this.parents.set(this.page.fragment,this.el)
   this.el.replaceChildren()
   const end=Math.min(old,this.page.length)
   // Carry the advancing edge across a reparse instead of restarting old fades.
   const now=performance.now()
   this.trail=this.trail.filter(t=>t.at+FADE_MS>now&&t.from<end)
   for(const t of this.trail){
     this.write(t.from)
     this.write(Math.min(t.to,end),t.at)
   }
   this.write(end)
   if(html.includes('data-equation'))math(this.el)
 }
 parent(node:Node):Node{
   let mounted=this.parents.get(node)
   if(!mounted){
     mounted=node.cloneNode(false)
     this.parent(node.parentNode!).appendChild(mounted)
     this.parents.set(node,mounted)
   }
   return mounted
 }
 animate(el:HTMLElement,at:number,unwrap:boolean){
   if(reduced.matches||!el.animate||performance.now()-at>=FADE_MS){
     if(unwrap)el.replaceWith(el.textContent||'')
     return
   }
   // The soft edge travels across the actual glyphs, from NW to SE.
   const a=el.animate([
     {maskPosition:'100% 100%',opacity:0},
     {maskPosition:'57% 57%',opacity:.83,offset:.43},
     {maskPosition:'0% 0%',opacity:1}
   ],{duration:FADE_MS,delay:Math.min(0,at-performance.now()),easing:'linear',fill:'backwards'})
   this.active.add(a)
   a.onfinish=()=>{
     this.active.delete(a)
     if(!el.isConnected)return
     if(unwrap){
       const prev=el.previousSibling
       if(prev?.nodeType===Node.TEXT_NODE){
         ;(prev as Text).appendData(el.textContent||'')
         el.remove()
       }else el.replaceWith(el.textContent||'')
     }else el.classList.remove('ink-in')
   }
 }
 write(to:number,at?:number){
   if(!this.page)return
   while(this.cursor<to){
     const {node,end,offsets}=this.page.runs[this.nextRun]
     const start=this.page.runs[this.nextRun-1]?.end||0
     const stop=Math.min(to,end)
     const parent=this.parent(node.parentNode!)
     if(node.nodeType===Node.TEXT_NODE){
       const text=node.nodeValue||''
       const offset=(i:number)=>offsets?offsets[i-start]??text.length:i-start
       const part=text.slice(offset(this.cursor),offset(stop))
       if(at!==undefined&&part.trim()&&!reduced.matches){
         const span=document.createElement('span')
         span.className='ink-in'
         span.textContent=part
         parent.appendChild(span)
         this.animate(span,at,true)
       }else parent.appendChild(document.createTextNode(part))
     }else{
       const el=parent.appendChild(node.cloneNode(false)) as HTMLElement
       if(at!==undefined&&!reduced.matches){el.classList.add('ink-in');this.animate(el,at,false)}
       if(el.hasAttribute('data-equation'))math(this.el)
     }
     if(stop===end)this.nextRun++
     this.cursor=stop
   }
 }
 take(amount:number,time:number){
   const count=Math.min(amount,this.remaining)
   if(!count)return 0
   this.trail=this.trail.filter(t=>t.at+FADE_MS>time)
   this.trail.push({from:this.cursor,to:this.cursor+count,at:time})
   this.write(this.cursor+count,time)
   return count
 }
}

// One shared clock for every text block in a reply. Neither a network burst,
// the final SSE event nor a suspended browser can create catch-up credit.
class ReplyClock{
 blocks=new Set<Block>()
 frame=0
 credit=0
 previous=0
 started=false
 finish=0
 host:HTMLElement|null=null
 enqueue(block:Block){
   this.blocks.add(block)
   if(!block.remaining||this.frame)return
   this.host=block.el.closest('.theirs')
   this.host?.setAttribute('data-playing','')
   clearTimeout(this.finish)
   this.credit=0
   this.previous=performance.now()+(this.started?95:START_MS)
   this.started=true
   this.frame=requestAnimationFrame(this.step)
 }
 step=(time:number)=>{
   this.frame=0
   if(time>=this.previous){
     this.credit+=Math.min(48,time-this.previous)*RATE/1000
     this.previous=time
     if(this.credit>=3){
       let count=Math.min(7,Math.floor(this.credit))
       this.credit-=count
       for(const block of this.blocks){
         count-=block.take(count,time)
         if(!count)break
       }
     }
   }
   for(const block of this.blocks)if(block.remaining){
     this.frame=requestAnimationFrame(this.step)
     return
   }
   this.finish=window.setTimeout(()=>this.host?.removeAttribute('data-playing'),reduced.matches?0:FADE_MS)
 }
 dispose(){
   cancelAnimationFrame(this.frame)
   this.frame=0
   clearTimeout(this.finish)
   this.host?.removeAttribute('data-playing')
   for(const b of this.blocks)b.clear()
   this.blocks.clear()
 }
}
export function useReplyClock(){
 const clock=useMemo(()=>new ReplyClock(),[])
 useLayoutEffect(()=>()=>clock.dispose(),[clock])
 return clock
}
export function usePlayback(clock:ReplyClock,html:string,live:boolean,plain=false){
 const ref=useRef<HTMLDivElement>(null)
 const current=useRef<Block|null>(null)
 useLayoutEffect(()=>{
   const root=ref.current!
   if(!live&&!current.current){
     if(plain)root.textContent=html
     else{root.innerHTML=html;if(html.includes('data-equation'))math(root)}
     return
   }
   const block=current.current??=new Block(root)
   block.replace(html,plain)
   clock.enqueue(block)
 },[clock,html,live,plain])
 useLayoutEffect(()=>()=>{
   const b=current.current
   if(b){clock.blocks.delete(b);b.clear();current.current=null}
 },[clock])
 return ref
}
