// Small architectural vignette, drawn entirely in SVG. No requests or animation on idle.
import {memo} from 'react'

export function Mark(){
  return <svg viewBox="0 0 40 40" width="31" height="31" aria-hidden="true">
    <path fill="currentColor" d="M1 8h9l9.6 20L30 8h9L24 36h-8z"/><circle cx="20" cy="12" r="5.6" fill="var(--sun)"/>
  </svg>
}

function Facade({x,y,w,n=3,h=101}:{x:number;y:number;w:number;n?:number;h?:number}){
 const dx=w/(n+1)
 return <g transform={'translate('+x+' '+y+')'}>
    <path d={'M0 '+(h-y)+'V0h'+w+'v'+(h-y)+'M-1 0l3 -3h'+(w-4)+'l3 3M0 3h'+w}/>
    {Array.from({length:n},(_,i)=><g key={i} transform={'translate('+((i+1)*dx)+' 0)'}>
       <path strokeWidth="1.55" d="M0 8v3m0 5v3"/>
       {y<76&&<path d="M-1.4 28v-4q1.4-3 2.8 0v4"/>}
    </g>)}
 </g>
}
function Dome({x,y,scale=1}:{x:number;y:number;scale?:number}){
 return <g transform={'translate('+x+' '+y+') scale('+scale+')'}>
  <path d="M-24 5q1-23 18-30h12Q22-18 24 5ZM-14 5q1-21 11-29M0-25V5M14 5Q13-16 3-24M-6-25v-3h12v3M-4-28v-6l4-5 4 5v6M0-39v-5M-2-42h4M0-33v4"/>
  <path d="M-26 5h52l-2 3h-48ZM-22 8v15h44V8M-23 21h46"/>
  {[-17,-9,0,9,17].map(i=><path key={i} d={'M'+(i-1.6)+' 18v-5q1.6-4 3.2 0v5z'}/>)}
 </g>
}
export const Venice=memo(function Venice({agent}:{agent:boolean}){
 return <svg className="lagoon" viewBox="0 0 372 150" fill="none" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
   <circle cx={agent?222:210} cy="63" r="42" fill="var(--sun)"/>
   <g stroke="currentColor" strokeWidth="1.35" fill="var(--bg)">
    <path fill="none" d="M62 56q6-3 10 2 1-5 8-6m3-16q5-1 8 3 2-5 8-5m166-2q6-1 10 4 2-6 8-7m4 14q4 0 7 4 3-5 7-5"/>
    <g strokeWidth="1.1"><Facade x={38} y={86} w={15} n={2}/><Facade x={53} y={79} w={21}/><Facade x={74} y={83} w={23}/><Facade x={95} y={72} w={18} n={2}/><Facade x={113} y={67} w={26} n={4}/></g>
    <g transform="translate(139 0)">
      <path d="M-8 100V54H8v46M-9 54V41h18v13zM-10 41v-3h20v3zM-7 38v-6H7v6M-8 32L0 7l8 25ZM0 7V2"/>
      <path strokeWidth=".95" d="M-5 58v39m4-39v39m4-39v39M-5 51v-5q1-3 2 0v5m2 0v-5q1-3 2 0v5m2 0v-5q1-3 2 0v5M0 9l3 22"/>
      <path d="M10 79h11V65l3-5 3 5v14h7v21H8V79Z"/>
    </g>
    <Dome x={244} y={73} scale={.63}/>
    <Dome x={206} y={62} scale={1.02}/>
    <path d="M169 100V83l14-11 9 6 14-12 13 10 12-5 11 12h19v17Z"/>
    <path d="M188 100V81l18-15 18 15v19M190 81h32m-30 3h28M201 99V89q5-9 10 0v10M194 86v13m23-13v13M173 87h12m41 0h13"/>
    <circle cx="206" cy="76" r="2.5"/>
    <path d="M177 99v-7q2-4 4 0v7m49 0v-7q2-4 4 0v7m10-14 5-4 10 4m-13 3v8m6-8v8M161 100V89l10-9 13 6"/>
    <g strokeWidth="1.1"><Facade x={258} y={77} w={22}/><Facade x={281} y={82} w={18}/><Facade x={299} y={84} w={28} n={4}/><Facade x={327} y={90} w={14} n={2}/></g>
    <path d="M22 102h77m6 0h141m8 0h98M5 102h10m343 0h7"/>
    <path d="M31 103v-6q36-34 81 0v6H99Q70 76 43 103zM32 100q36-32 79 0"/>
    <path strokeWidth="1" d="M16 107h19m7 0h24m5-3h12m16 4h29m7-1h24m13 0h9m51 0h18m13 0h32m11 0h8m11 0h25m-322 8h12m11-2h31m8 4h19m11-5h8m14 6h17m121-6h18m17 5h25M68 123h22m9-1h20m4 5h23m108-4h18m7 4h15m-137 6h13m6-3h32m6 3h18m-72 6h32m-6 4h8m9-4h17"/>
    <g className="gondola" fill="currentColor" strokeWidth=".9">
      <path d="M154 111q16 12 58 8 19-2 28-12l3-5-1 8-4 1q-6 11-23 13h-35q-19-2-26-13Z"/>
      <circle cx="177" cy="96" r="2.35"/>
      <path d="M174 100q3-2 5 0l3 7-3 6 2 6h-2l-3-8-3 7h-2l4-11-2-4-4 2-1-1Z"/>
      <path strokeWidth="1.5" d="m163 98 29 28m-17-27 4 5-4 4"/>
    </g>
    <path strokeWidth=".9" d="M153 126h13m45 1h33m-53-16h26m-15-4h12M91 107h4m148 9h16"/>
   </g>
 </svg>
})
