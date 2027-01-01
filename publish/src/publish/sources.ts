import type {ChatMessage,ToolEventItem} from '../types'

export type Source={href:string;title:string;domain:string;index:number}
export type Sources={items:Source[];slots:(Source|undefined)[]}

export function webURL(input:unknown){
 if(typeof input!=='string'||!/^https?:\/\//i.test(input))return
 try{
   const url=new URL(input)
   if(!url.username&&!url.password&&url.hostname)return url
 }catch{/* The source may have been clipped in a live snapshot. */}
}
const parsed=new WeakMap<ToolEventItem,{url:string;title?:string}[]>()
function toolSources(t:ToolEventItem){
 const known=parsed.get(t)
 if(known)return known
 const list:{url:string;title?:string}[]=[]
 const output=t.output||''
 if(t.name==='web_search'){
   function collect(v:unknown,depth=0){
     if(!v||depth>6)return
     if(typeof v==='string'){if(webURL(v))list.push({url:v});return}
     if(Array.isArray(v)){v.forEach(item=>collect(item,depth+1));return}
     if(typeof v!=='object')return
     const r=v as Record<string,unknown>
     const url=r.url||r.link||r.href
     const title=r.title||r.name
     if(typeof url==='string')list.push({url,title:typeof title==='string'?title:undefined})
     for(const key of ['results','data','web','webPages','value','organic','sources','links','citations','web_search_citations'])collect(r[key],depth+1)
   }
   try{collect(JSON.parse(output))}catch{
     // Search output can be clipped. Only use complete JSON string fields.
     for(const hit of output.matchAll(/"(?:url|link)"\s*:\s*("(?:[^"\\]|\\.)*")/g)){
       try{collect(JSON.parse(hit[1]))}catch{/* incomplete entry */}
     }
   }
 }else if(t.name==='web_scrape')list.push({url:t.args?.url})
 else if(t.name==='browser_open'||t.name==='browser_read'){
   const hit=/^(?:Opened |URL: )(https?:\/\/\S+)\r?\nTitle: ([^\r\n]*)/.exec(output)
   if(hit)list.push({url:hit[1],title:hit[2]})
 }else if(t.name==='deep_research'){
   for(const hit of output.matchAll(/\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)/g))list.push({url:hit[2],title:hit[1]})
 }
 parsed.set(t,list)
 return list
}

export function sourcesFor(m:Pick<ChatMessage,'citations'|'tools'>):Sources{
 const items:Source[]=[], seen=new Map<string,Source>()
 function add(raw:unknown,label?:string){
   const url=webURL(raw)
   if(!url)return
   const domain=url.hostname.replace(/^www\./,'')
   const title=typeof label==='string'?label.trim().replace(/\s+/g,' '):''
   const duplicate=seen.get(url.href)
   if(duplicate){
     if(duplicate.title===domain&&title)duplicate.title=title
     return duplicate
   }
   const source={href:url.href,title:title||domain,domain,index:items.length+1}
   items.push(source)
   seen.set(url.href,source)
   return source
 }
 // Keep API numbering separate from the de-duplicated footer. A tool URL
 // cannot be assumed to be the target of an unbound provider citation.
 const slots=(m.citations||[]).map(c=>add(typeof c==='string'?c:c?.url,c?.title))
 for(const tool of m.tools||[]){
   if(tool.status!=='done'||tool.meta?.noEvidence)continue
   for(const c of toolSources(tool))add(c.url,c.title)
 }
 return {items,slots}
}
