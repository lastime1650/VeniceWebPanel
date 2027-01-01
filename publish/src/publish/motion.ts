import {useLayoutEffect,useRef} from 'react'

export const reduced=matchMedia('(prefers-reduced-motion: reduce)')


// Follow new lines smoothly. A reader who scrolls back owns the viewport.
export function useFollow(changes:unknown,active:boolean){
 const ref=useRef<HTMLDivElement>(null)
 const follow=useRef(true),first=useRef(true)
 const frame=useRef(0)
 const target=useRef(-1)
 const advance=useRef(()=>{})
 useLayoutEffect(()=>{
   const el=ref.current!
   const stop=()=>{cancelAnimationFrame(frame.current);frame.current=0}
   const manual=(e:Event)=>{stop();follow.current=!(e.target as Element)?.closest('summary')&&el.scrollHeight-el.scrollTop-el.clientHeight<50}
   const wheel=(e:WheelEvent)=>{stop();if(e.deltaY<0)follow.current=false}
   const scroll=()=>{
     if(Math.abs(el.scrollTop-target.current)<.5)return
     stop()
     target.current=-1
     follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<12
   }
   el.addEventListener('wheel',wheel,{passive:true})
   el.addEventListener('touchstart',manual,{passive:true})
   el.addEventListener('pointerdown',manual,{passive:true})
   el.addEventListener('scroll',scroll,{passive:true})
   const observer=new ResizeObserver(()=>advance.current())
   if(el.firstElementChild)observer.observe(el.firstElementChild)
   return()=>{observer.disconnect();stop();el.removeEventListener('wheel',wheel);el.removeEventListener('touchstart',manual);el.removeEventListener('pointerdown',manual);el.removeEventListener('scroll',scroll)}
 },[])
 advance.current=()=>{
   const el=ref.current!
   if(!follow.current)return
   if(first.current||reduced.matches||document.hidden){
     first.current=false;el.scrollTop=el.scrollHeight;target.current=el.scrollTop;return
   }
   if(frame.current||el.scrollHeight-el.clientHeight-el.scrollTop<1)return
   let last=performance.now()
   target.current=el.scrollTop
   const step=(time:number)=>{
     const gap=el.scrollHeight-el.clientHeight-el.scrollTop
     if(Math.abs(el.scrollTop-target.current)>.5&&gap>=12){
       follow.current=false;frame.current=0;target.current=-1;return
     }
     if(gap<2||reduced.matches||!follow.current){
       if(follow.current){el.scrollTop=el.scrollHeight;target.current=el.scrollTop}
       frame.current=0;return
     }
     el.scrollTop+=Math.min(gap,Math.max(1,gap*(1-Math.exp(-Math.max(1,time-last)/49))))
     target.current=el.scrollTop
     last=time
     frame.current=requestAnimationFrame(step)
   }
   frame.current=requestAnimationFrame(step)
 }
 useLayoutEffect(()=>advance.current(),[changes,active])
 return ref
}
