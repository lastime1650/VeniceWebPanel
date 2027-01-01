import {Marked} from 'marked'
import DOMPurify from 'dompurify'
import {webURL,type Sources} from './sources'

const esc=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const cite=/^(?:\^([ \t]*[1-9]\d*(?:[ \t]*,[ \t]*[1-9]\d*)*[ \t]*)\^(?!\d)|\[\^([1-9]\d*)\^?\](?![\[(])|【([1-9]\d*)】)/
export function createFormatter(sources:Sources){
 const parser=new Marked({
   gfm:true,breaks:true,
   renderer:{
     html({text}){return esc(text)},
     image({href,text}){
       const url=webURL(href)
       return url?'<a href="'+esc(url.href)+'">'+esc(text||'이미지 열기')+'</a>':esc(text||'')
     },
     checkbox({checked}){return checked?'☑ ':'☐ '}
   }
 }).use({extensions:[{
   name:'reference',level:'inline',
   start(src){return src.search(/\^[ \t]*[1-9]|【[1-9]|\[\^?[1-9]/)},
   tokenizer(src){
     if(this.lexer.state.inLink)return
     const m=cite.exec(src)
     if(m&&(m[1]||m[0].includes('^]')||sources.slots.length))return {type:'reference',raw:m[0],text:m[1]||m[2]||m[3]}
     const num=/^\[([1-9]\d*)\](?![\[(])/.exec(src)
     if(num&&sources.slots[+num[1]-1])return {type:'reference',raw:num[0],text:num[1]}
   },
   renderer(token){
     const linked=new Set(String(token.text).split(',').map(n=>sources.slots[Number(n)-1]))
     let links=''
     for(const source of linked)if(source){
       links+='<a href="'+esc(source.href)+'" title="'+esc(source.title)+'" aria-label="출처 '+source.index+'">'+source.index+'</a>'
     }
     return links?'<sup>'+links+'</sup>':''
   }
 },{
   name:'equation',level:'inline',
   start(src){return src.search(/\$|\\[[(]/)},
   tokenizer(src){
     const m=/^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\((.+?)\\\)|\$(?![\s$])([^$\n]+?)\$(?!\d))/.exec(src)
     if(!m||m[4]&&/^\d[\d,. ]*(?:USD|KRW|원|달러)?$/i.test(m[4]))return
     return {type:'equation',raw:m[0],text:m[1]||m[2]||m[3]||m[4],block:!!(m[1]||m[2])}
   },
   renderer(t){
     return '<span data-equation="'+esc(String(t.text))+'" data-block="'+(t.block?'yes':'no')+'"></span>'
   }
 }]})
 return (text:string)=>DOMPurify.sanitize(parser.parse(text,{async:false}),{
   ALLOWED_TAGS:['p','code','pre','i','em','b','strong','s','del','blockquote','hr','br','h1','h2','h3','h4','h5','h6','ul','ol','li','table','thead','tbody','th','td','tr','a','sup','span'],
   ALLOWED_ATTR:['href','title','start','aria-label','align','data-equation','data-block'],ALLOWED_URI_REGEXP:/^https?:\/\//i
 })
}
