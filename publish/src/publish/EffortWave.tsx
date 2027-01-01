import {memo,useLayoutEffect,useRef} from 'react'
import {reduced} from './motion'

export const tones={
 none:    {a:'#91a4ba',b:'#e4edff',c:'#9bb5c8',power:0},
 minimal: {a:'#43b3ff',b:'#b5eeff',c:'#64a5ff',power:.18},
 low:     {a:'#0cc7b8',b:'#8affd9',c:'#38c2fd',power:.34},
 medium:  {a:'#2766fe',b:'#77ecff',c:'#4384ff',power:.49},
 high:    {a:'#5764ff',b:'#b5bcff',c:'#cb6cff',power:.68},
 xhigh:   {a:'#af4bff',b:'#ffb2ed',c:'#ff4896',power:.84},
 max:     {a:'#ff3d75',b:'#ffe1a3',c:'#ff902b',power:1}
}
export type Tone=typeof tones.high
export function getTone(name:string,index:number,last:number){
 if(Object.hasOwn(tones,name))return tones[name as keyof typeof tones]
 return [tones.low,tones.medium,tones.high,tones.max][Math.round(3*Math.max(0,index)/Math.max(1,last))]
}

// A single bounded drawing surface. No React updates, timers or work when closed.
export const EffortWave=memo(function EffortWave({tone,open,persist}:{tone:Tone;open:boolean;persist:boolean}){
 const canvas=useRef<HTMLCanvasElement>(null)
 const target=useRef({tone,persist})
 const wake=useRef<()=>void>(()=>{})
 useLayoutEffect(()=>{target.current={tone,persist};wake.current()},[tone,persist])
 useLayoutEffect(()=>{
   if(!open)return
   const node=canvas.current!
   const ctx=node.getContext('2d')
   if(!ctx)return
   const w=300,h=70,scale=Math.min(devicePixelRatio||1,2)
   node.width=w*scale;node.height=h*scale;ctx.scale(scale,scale)
   const {sin,cos,PI}=Math
   let power=target.current.tone.power,phase=.45,impulse=0,frame=0,last=0
   let palette:Tone|undefined,gradient:CanvasGradient
   function draw(now:number){
     frame=0
     if(document.hidden||!ctx)return
     const {tone:t,persist:on}=target.current
     const still=reduced.matches
     const dt=last?Math.min(.05,(now-last)/1000):0
     if(!still&&last&&dt<.021){frame=requestAnimationFrame(draw);return}
     last=now
     if(t!==palette){
       gradient=ctx.createLinearGradient(0,0,w,0)
       gradient.addColorStop(0,t.a+'00');gradient.addColorStop(.13,t.a)
       gradient.addColorStop(.5,t.b);gradient.addColorStop(.87,t.c);gradient.addColorStop(1,t.c+'00')
       palette=t
     }
     power=still?t.power:power+(t.power-power)*(1-Math.exp(-dt*13))
     impulse=still?0:impulse*Math.exp(-dt*6)
     phase+=dt*(.58+power*1.62+(on ? .28 : 0))
     ctx.clearRect(0,0,w,h)
     ctx.globalCompositeOperation='lighter'
     ctx.strokeStyle=gradient;ctx.fillStyle=gradient
     const layers=power<.06?3:Math.round(8+power*10)
     const amp=.9+power*21+impulse*6
     const wave=(u:number,f:number)=>{
       const env=sin(PI*u)**1.7
       const x=u*PI*(3.4+power*2.5)
       return 35+env*amp*(.74*sin(x-phase*1.6+f*2.3)+.29*cos(x*1.56+phase+f*3.7)+f*.42)
     }
     // Dense fine strands form one ribbon. A single broad translucent stroke adds depth.
     for(let k=-1;k<layers;k++){
       const f=k<0?0:k/(layers-1)-.5
       ctx.globalAlpha=k<0 ? .068 : k===0||k===layers-1 ? .54 : .105
       ctx.lineWidth=k<0?5: k===0?1.2:.68
       ctx.beginPath()
       for(let x=0;x<=w;x+=2)ctx.lineTo(x,wave(x/w,f))
       ctx.stroke()
     }
     if(power>.09){
       const count=Math.floor(6+power*21)
       for(let i=0;i<count;i++){
         const u=(i*.618+phase*(.018+.004*(i%4)))%1
         const y=wave(u,.32*cos(i*5))+sin(i*8.7+phase*.6)*12
         ctx.globalAlpha=(.46+.31*sin(phase*2+i*7))*sin(PI*u)
         ctx.beginPath();ctx.arc(u*w,y,i%4===0?1.18:.61,0,2*PI);ctx.fill()
       }
     }
     if(!still&&(t.power>0||power>.01||impulse>.015))frame=requestAnimationFrame(draw)
   }
   const resume=()=>{cancelAnimationFrame(frame);last=0;draw(performance.now())}
   wake.current=()=>{impulse=1;resume()}
   reduced.addEventListener('change',resume)
   document.addEventListener('visibilitychange',resume)
   resume()
   return()=>{wake.current=()=>{};cancelAnimationFrame(frame);reduced.removeEventListener('change',resume);document.removeEventListener('visibilitychange',resume)}
 },[open])
 return <canvas aria-hidden="true" className="effort-wave" ref={canvas}/>
})
