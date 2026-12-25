// Public photo lookup is distinct from generation. Only a short subject can
// leave for public indexes. Never fetch a user-supplied or model-supplied URL.
import {broadSearch,extraSearch,landing,orderPhotos} from './publicSources.js';
import {clipAvailable} from './visualEmbedding.js';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {digest,normalize} from './memoryIndex.js';

const photos=/사진|이미지|실물|실사|외관|생김새|어떻게\s*생겼|모습|풍경|전경|비주얼|\b(?:photo(?:graph)?s?|pictures?|images?|appearance|look like)\b/i;
const negative=/보여\s*주지\s*마|첨부하지\s*마|찾지\s*마|표시하지\s*마|생략해|사진\s*(?:은|을|이)?\s*(?:빼|없이|제외|금지|말고|넣지|필요\s*없)|(?:이미지|검색|웹|인터넷|네트워크|외부)\s*(?:를|을|은|에)?\s*(?:없이|말고|금지|하지|쓰지|제외|찾지|연결하지)|텍스트(?:로)?만|글로만|(?:no|without|skip|avoid|don't|do not)\s+(?:any\s+)?(?:use\s+|include\s+|show\s+|search\s+)?(?:web|online|photos?|images?|pictures?)|text.only/i;
const privateText=/https?:|www\.|[@\\/<>{}`=\n\r]|[A-Za-z]:\\|\b(?:api|token|secret|password|bearer|session|localhost|private|internal|confidential|my|our)\b|비공개|사내|내부|우리|직원|전화|연락처|개인|비밀|암호|내\s|내가|고객|주소|주민|연락|계정|키값|기밀|보안|\b(?:key|auth|sensitive|phone|address|email|customer)\b|(?:\d[().\s+-]*){7}|[0-9]{6,}|(?:\d{1,3}\.){3}\d|\w{24,}/i;
const prior=/이전|전에|예전|저번|지난|작년|그때|아까|아까의|앞서|방금|다시|기억|올렸|올린|보여줬|보여\s*준|첨부했|첨부한|보냈|보낸|보내준|그\s*(?:사진|이미지|때)|\b(?:previous|last|again|earlier|remember|uploaded|that photo|sent)\b/i;
const task=/코드|엔진|프롬프트|스크립트|스키마|파이프라인|분석기|알고리즘|구현|개발|디버그|고도화|렌더링|수정|편집|생성해|그려|만들어|보정|배포|프로젝트|파일|경로|폴더|명령어|저장해|삭제|수집해|다운로드|사진첩|\b(?:generate|draw|create|edit|build|implement|write|code|debug|path|file|render)\b/i;
const topical=/건축물|건물|명소|[가-힣]{2,}(?:탑|산|궁|성당|폭포|공원|대교)|피라미드|고양이|강아지|반려견|관광지|여행지|랜드마크|문화재|궁궐|박물관|미술관|동물|품종|조류|야생화|식물|꽃|해변|폭포|국립공원|유적|사찰|랜드마크|자동차|여행|도시|유명한|타워|대성당|\b(?:landmarks?|wildlife|architecture|sights|breeds?|monuments?|tourist|attractions?|animals?|flowers?|mountains?|museum|palace|tower|beach|waterfall|species)\b/i;
export function photoIntent(input){
 const t=String(input||'').normalize('NFKC').trim();
 if(!t||negative.test(t))return null;
 const explicit=photos.test(t);
 if(/(?:\[\[PHOTO:|<image|data:image|\b(?:sk|pk|ghp|glpat)[-_][\w-]{5,})/i.test(t))return null;
 const recall=prior.test(t)&&explicit&&!/(?:새로운|새로|다른)\s*(?:사진|이미지)/.test(t);
 if(!recall&&(t.length>150||privateText.test(t)||task.test(t)||(!explicit&&!topical.test(t))))return null;
 if(!explicit&&!/보여|알려|소개|추천|비교|설명|어떤|유명|볼거리|특징|궁금|뭐|무엇|\b(?:describe|show|compare|explain|recommend|what|tell|visit)\b/i.test(t))return null;
 // With "이전 에펠탑 사진에서 하늘은 무슨 색이었어?", search for
 // the tower. The question about the sky belongs to the vision model.
 const key=recall?t.replace(/(?:사진|이미지)(?:에서|에는|에|으로|은|의|속|을|를)?\s*(?:속|안에|중|어떤|뭐|무슨|어디|어떻|.*(?:색|뭐였|있었|보였|누구)).*$/,' ')
   .replace(/(?:저번에?|작년에?|그때|(?:이|그)?\s*대화에서|첨부했(?:던|었어)?|보내준|보냈던|보낸|내가|네가|우리가|우리\s+|봤던|봤었|보여줬던|받았던|기억해[가-힣]*|(?:^|\s)본(?=\s)|\b(?:my|i|sent|you|that|where|was|remember|there|in)\b)/gi,' '):t;
 const q=key.replace(/(?:실제|실물|실사|대표적인|유명한|관련된|관련|참고|예시|실제의|아까|이전(?:에|의)?|지난번(?:에)?|요청한|저번에?|지난주에?|지난달에?|예전(?:에)?|앞서|방금|과거에|다시|예전에|보여\s*준|올렸던|올린|첨부한|검색해서|찾아서|나한테|알기 쉽게|고화질|위키미디어|자료|함께|같이|포함해서|곁들여|자세히|어떻게\s*생겼[가-힣]*)/g,' ')
   .replace(/(?:사진|이미지|모습|생김새|전경|외관|풍경)(?:자료|들)?(?:까지|으로|에서|이랑|과|와|을|를|도|만|의|랑|이|에)?/g,' ')
   .replace(/(?:설명|비교|추천|소개|보여|알려|찾아|검색|보고\s*싶|부탁|보자|보여줘|특징|어떤가|뭐야|무엇|궁금|어떤|어때|어땠|같이|넣어|포함|해\s*줘|주세요|해줘|해봐|볼까|해줄래|보여주|해주)[가-힣]*/g,' ')
   .replace(/\b(?:show|see|me|a|an|the|real|illustrate|please|and|with|or|find|of|photos?|photographs?|images?|pictures?|tell|about|what|is|does|it|look like|describe|compare|earlier|again|previous|last|uploaded|that|like|give|from)\b/gi,' ')
   .replace(/([가-힣a-zA-Z0-9]{2,}?)(?:에\s*대해|으로|에서|의|은|는|을|를|과|와|도|이랑|에|좀)(?=\s|[.!?,]|$)/g,'$1')
   .replace(/(?:^|\s)(?:에|의|이|또|하나|좀|줘|주세요|들|이야|해|그|전에|있어|해줘|를|와|한번|지난번에)(?=\s|$)/gu,' ').replace(/[^\p{L}\p{N} -]+/gu,' ').replace(/\s+/g,' ').trim();
 if(recall)return {recall:true,explicit:true,subject:q.slice(0,90)};
 if(/^(?:여행|명소|건물|여행지|도시|관광지|명소들|외관|전경|photo|city|some|more|pictures?)$/i.test(q)||/^(?:이|저|해당)\s*(?:사진|이미지)/.test(t))return null;
 if(q.length<2||q.length>64||q.split(' ').length>8||/^(?:이거|이것|어떤|좀|해|해줘|그|이|줘|부탁해|어디|어제|가지|오늘|이런|방금|새로운|new|some)$/i.test(q))return null;
 return {explicit,recall:false,subject:q};
}

const agent='VeniceWeb-PhotoReferences/2.0 (local interactive reference viewer)';
const wikiHosts=new Set(['ko.wikipedia.org','en.wikipedia.org','commons.wikimedia.org']);
const assets=new Set(['upload.wikimedia.org','thumb.wikimedia.org']);
export function sourceURL(raw,origin='commons'){
 if(origin!=='commons')return landing(raw,origin);
 try{
  const u=new URL(raw);
  return u.origin==='https://commons.wikimedia.org'&&!u.username&&!u.password&&u.pathname.startsWith('/wiki/File:')?u.href:'';
 }catch{return ''}
}
function assetURL(raw){
 const u=new URL(raw);
 if(!assets.has(u.hostname)||u.protocol!=='https:'||u.port||u.username||u.password||
    !/^\/wikipedia\/commons\/(?:thumb\/)?[a-f0-9]\/[a-f0-9]{2}\/.+\.(?:jpe?g|png|webp)$/i.test(u.pathname))throw Error('Invalid photo host');
 return u;
}
async function bytes(url,signal,kind){
 const html=kind==='html',image=kind===true;
 const r=await fetch(url,{headers:{'User-Agent':agent,Accept:image?'image/jpeg,image/webp,image/png':html?'text/html':'application/json'},redirect:'error',signal});
 const size=image?2500000:html?2100000:1500000;
 const mime=(r.headers.get('content-type')||'').split(';')[0];
 if(!r.ok||!r.body||Number(r.headers.get('content-length'))>size||
    !(image?/^image\/(?:jpeg|png|webp)$/.test(mime):html?mime==='text/html':mime==='application/json')){
   await r.body?.cancel().catch(()=>{});throw Error('Invalid reference response');
 }
 const pieces=[];let n=0;
 for await(const chunk of r.body){n+=chunk.length;if(n>size)throw Error('Reference size limit');pieces.push(chunk)}
 return Buffer.concat(pieces);
}
async function wiki(host,params,signal){
 if(!wikiHosts.has(host))throw Error('Unexpected wiki host');
 const u=new URL('https://'+host+'/w/api.php');
 u.search=new URLSearchParams({format:'json',formatversion:'2',action:'query',...params});
 const data=JSON.parse((await bytes(u,signal,false)).toString('utf8'));
 if(data.error)throw Error('Wikimedia unavailable');
 return data.query?.pages?.filter(p=>!p.missing&&!p.invalid)||[];
}
const safeName=t=>/\.(?:jpg|jpeg|webp|png)$/i.test(t)&&!/(?:logo|map of|flag of|diagram|icon|emblem|seal of|montage|collage|locator|illustration|drawing|painting|generated|rendering|cartoon|midjourney|\.svg|지도|일러스트|그림|로고)/i.test(t);
const clean=(t,n)=>String(t||'').replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|amp|quot|#\d+);/gi,' ').replace(/[\u0000-\u001f\u007f\u202a-\u202e<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
const meta={prop:'imageinfo',iiprop:'url|mime|size|extmetadata',iiurlwidth:600,
 iiextmetadatafilter:'LicenseShortName|Artist|ImageDescription|Attribution|Credit|LicenseUrl|ObjectName'};
function parseImage(page,subject,lead){
 const info=page.imageinfo?.[0],m=info?.extmetadata;
 const license=clean(m?.LicenseShortName?.value,60),source=sourceURL(info?.descriptionurl);
 const creator=clean(m?.Attribution?.value||m?.Artist?.value,160);
 if(!source||!safeName(page.title)||!/^image\/(?:jpeg|png|webp)$/.test(info.mime)||Math.min(info.width,info.height)<190||
  !/^(?:public domain|cc0(?: 1\.0)?|CC BY(?:-SA)? [1-4]\.\d)$/i.test(license)||(!creator&&/^cc by/i.test(license)))return null;
 const title=clean(page.title.replace(/^File:/,'').replace(/\.[^.]+$/,'').replaceAll('_',' '),155);
 const detail=clean(m.ImageDescription?.value,220);
 if(/(?:ai.generated|artificial intelligence|stable diffusion|midjourney|generated using|illustration|3d render|photomontage)/i.test(title+' '+detail))return null;
 try{return {url:assetURL(info.thumburl||info.url),meta:{origin:'commons',title,subject,creator,license,source,lead}}}catch{return null}
}
async function findImages(subject,signal,translated){
 const host=/[가-힣]/.test(subject)?'ko.wikipedia.org':'en.wikipedia.org';
 const article={prop:'pageimages|langlinks|images',lllang:'en',piprop:'name',imlimit:28,redirects:1};
 let pages=await wiki(host,{...article,titles:subject},signal).catch(()=>[]);
 const exact=!!pages[0]?.pageimage;
 translated(pages[0]?.langlinks?.[0]?.title||subject);
 if(!exact)pages=await wiki(host,{...article,generator:'search',gsrsearch:subject,gsrlimit:4,gsrnamespace:0},signal).catch(()=>[]);
 pages.sort((a,b)=>(a.index||0)-(b.index||0));
 const names=[...new Set([...pages.map(p=>p.pageimage),...pages.flatMap(p=>(p.images||[]).map(x=>x.title.replace(/^[^:]+:/,'')))].filter(x=>x&&safeName(x)).map(x=>x.replaceAll('_',' ')))].slice(0,9);
 const lead=exact?pages[0]?.pageimage?.replaceAll('_',' '):'';
 let hits=[];
 if(names.length){
   const info=await wiki('commons.wikimedia.org',{...meta,titles:names.map(x=>'File:'+x).join('|')},signal).catch(()=>[]);
   hits=info.map(p=>parseImage(p,subject,!!lead&&p.title==='File:'+lead)).filter(Boolean);
   const cues=normalize(subject+' '+(pages[0]?.langlinks?.[0]?.title||'')+' '+(lead||'').replace(/[._-]/g,' ')).split(/\s+/).filter(x=>x.length>1&&!['jpg','jpeg','wiki','wikimedia','commons','cropped','of','the'].includes(x));
   const score=x=>Number(x.meta.lead)*100+cues.filter(t=>normalize(x.meta.title).includes(t)).length;
   hits.sort((a,b)=>score(b)-score(a));
 }
 if(!hits.length){
   const term=pages[0]?.langlinks?.[0]?.title||subject;
   const source=await wiki('commons.wikimedia.org',{...meta,generator:'search',gsrsearch:term+' filetype:bitmap',gsrlimit:6,gsrnamespace:6},signal);
   hits=source.sort((a,b)=>a.index-b.index).map(p=>parseImage(p,subject,false)).filter(Boolean);
 }
 return hits;
}
export async function previews(list,signal){
 if(!list.length||signal.aborted)return [];
 const inputs=list.slice(0,4).map(v=>v?.length<=7500000?v.toString('base64'):'');
 return new Promise(resolve=>{
  const child=spawn(process.env.VENICE_MEMORY_PYTHON||'python',['-I',path.join(import.meta.dirname,'photoPreview.py')],{
    windowsHide:true,stdio:['pipe','pipe','ignore'],env:Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(?:path|systemroot|windir|temp|tmp|userprofile|localappdata|appdata|home|programfiles|programdata)$/i.test(k)))});
  let output='',done=false;
  const end=(rows=[])=>{
   if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);resolve(rows);
  };
  const abort=()=>{child.kill();end()};
  const timer=setTimeout(abort,6500);
  signal.addEventListener('abort',abort,{once:true});
  child.once('error',()=>end());child.stdin.on('error',()=>end());
  child.stdout.on('data',v=>{output+=v;if(output.length>300000)abort()});
  child.on('close',()=>{
   try{end(JSON.parse(output).map(p=>p&&({...p,id:digest(Buffer.from(p.base64,'base64'))})))}catch{end()}
  });
  child.stdin.end(JSON.stringify(inputs));
 });
}
export async function publicPhotos(subject,limit,signal,vision=true,diagnostics){
 const deadline=AbortSignal.any([signal,AbortSignal.timeout(10500)]);
 const sources=[],seen=new Set();
 const fetchGroup=async(job,count)=>{
   try{
     const hits=await job;
     const picks=hits.filter(x=>{
       if(seen.has(x.meta.source))return false;
       seen.add(x.meta.source);return true;
     }).slice(0,count);
     const rows=await Promise.all(picks.map(async h=>{
       const bounded=AbortSignal.any([deadline,AbortSignal.timeout(3300)]);
       const data=await bytes(h.url,bounded,true).catch(()=>null);
       return data?{data,meta:h.meta}:null;
     }));
     return rows.filter(Boolean);
   }catch{return []}
 };
 const open=vision||clipAvailable();
 const extra=term=>{
   if(!open||deadline.aborted)return;
   for(const job of extraSearch(subject,term,deadline,bytes))sources.push(fetchGroup(job,2));
 };
 const wiki=fetchGroup(findImages(subject,deadline,term=>{
   if(/[가-힣]/.test(subject))extra(term);
 }).then(hits=>hits.filter(x=>open||x.meta.lead)),open?3:1);
 if(open){
   sources.push(fetchGroup(broadSearch(subject,deadline,bytes),4));
   if(!/[가-힣]/.test(subject))extra(subject);
 }
 const groups=[await wiki,...await Promise.all(sources)];
 const available=[];
 for(let i=0;i<4;i++)for(const g of groups)if(g[i])available.push(g[i]);
 const photos=[],ids=new Set();
 for(let i=0;i<available.length&&!signal.aborted;i+=4){
   const batch=available.slice(i,i+4);
   const images=await previews(batch.map(v=>v.data),signal);
   for(const [j,p] of images.entries()){
     if(!p||Math.min(p.width,p.height)<120||ids.has(p.id))continue;
     ids.add(p.id);photos.push({...p,...batch[j].meta});
   }
 }
 if(diagnostics)diagnostics(photos.map(({origin,source,title})=>({origin,source,title})));
 return orderPhotos(photos,subject,limit,signal);
}
