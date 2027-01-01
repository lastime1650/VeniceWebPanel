import katex from 'katex'
import 'katex/dist/katex.min.css'

export function typeset(root:HTMLElement){
 for(const el of root.querySelectorAll<HTMLElement>('[data-equation]')){
   if(el.childNodes.length)continue
   const formula=el.dataset.equation||''
   try{
     katex.render(formula,el,{displayMode:el.dataset.block==='yes',trust:false,maxExpand:400,maxSize:16,throwOnError:true,strict:'ignore'})
   }catch{el.textContent=formula}
 }
}
