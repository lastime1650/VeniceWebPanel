// Search widely, fetch narrowly. A result's landing page may be any public
// publisher. Never make server requests to a URL taken from that page.
import {imageVectors,textVector} from './visualEmbedding.js';
import {similarity} from './photoMetric.js';

const clean=(t,n=150)=>String(t||'').replace(/<[^>]*>/g,' ').replace(/[\u0000-\u001f\u007f\u202a-\u202e<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
const unsuitable=/\b(?:ai.generated|midjourney|illustration|wallpaper|clipart|drawing|rendering|mockup|scale model|artist.s (?:concept|impression)|logo|collage|poster|diagram)\b|생성형|일러스트|합성사진|도식도/i;
const entities=s=>s.replace(/&quot;|&#34;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&amp;/gi,'&');
const short=(signal,ms)=>AbortSignal.any([signal,AbortSignal.timeout(ms)]);
const link=(base,params)=>base+'?'+new URLSearchParams(params);
export function landing(raw,origin){
 if(typeof raw!=='string'||raw.length>1700)return '';
 try{
  const u=new URL(raw);
  if(!['https:','http:'].includes(u.protocol)||u.port||u.username||u.password||
     !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)||/\.(?:localhost|internal|test|local|lan|home|arpa|invalid)$/i.test(u.hostname))return '';
  if(origin==='nasa'&&(u.origin!=='https://images.nasa.gov'||!u.pathname.startsWith('/details/')))return '';
  if(origin==='nature'&&(u.origin!=='https://www.inaturalist.org'||!/^\/photos\/[0-9]+$/.test(u.pathname)))return '';
  if(!['web','openverse','nasa','nature'].includes(origin))return '';
  return u.href;
 }catch{return ''}
}
export function webImages(html,subject){
 const list=[],known=new Set();
 for(const m of html.matchAll(/\sm="(\{[^"]{10,16000}\})"/gi)){
  try{
   const item=JSON.parse(entities(m[1])),title=clean(item.t),source=landing(item.purl,'web');
   if(!source||!title||unsuitable.test(title)||known.has(source)||!landing(item.murl,'web'))continue;
   const url=new URL(item.turl);
   if(url.protocol!=='https:'||url.port||url.username||url.password||
      !/^tse?\d+\.mm\.bing\.net$/.test(url.hostname)||url.pathname!=='/th')continue;
   const id=url.searchParams.get('id');
   if(!/^OIP\.[A-Za-z0-9_-]{8,160}$/.test(id))continue;
   // Fetch only the indexed preview. Arbitrary landing pages are links,
   // not server-side fetch targets, including on redirects.
   known.add(source);
   list.push({url:link(url.origin+'/th',{id,pid:'15.1'}),meta:{origin:'web',subject,title,source,creator:'',license:'이용 조건 미확인'}});
   if(list.length===12)break;
  }catch{}
 }
 return list;
}
export function openImages(data,subject){
 const hits=[];
 for(const item of data.results||[]){
   const id=item.id,source=landing(item.foreign_landing_url,'openverse');
   if(!source||item.mature||!/^([0-9a-f]{8}-[0-9a-f-]{27})$/i.test(id)||item.provider==='wikimedia')continue;
   const title=clean(item.title),creator=clean(item.creator);
   if(!title||unsuitable.test(title)||!['by','by-sa','pdm','cc0'].includes(item.license)||item.license.startsWith('by')&&!creator)continue;
   const license=clean(({by:'CC BY','by-sa':'CC BY-SA',pdm:'Public Domain Mark',cc0:'CC0'})[item.license]+' '+(item.license_version||''),60);
   const f=String(item.url||'').match(/^https:\/\/live\.staticflickr\.com\/(\d+)\/(\d+)_([0-9a-f]+)(?:_\w)?\.jpg$/i);
   const url=f&&item.provider==='flickr'?'https://live.staticflickr.com/'+f[1]+'/'+f[2]+'_'+f[3]+'_z.jpg':'https://api.openverse.org/v1/images/'+id+'/thumb/';
   hits.push({url,meta:{origin:'openverse',subject,title,source,creator,license}});
 }
 return hits;
}
export function nasaImages(data,subject){
 const hits=[];
 for(const item of data.collection?.items||[]){
  const p=item.data?.[0],id=p?.nasa_id,title=clean(p?.title),credit=clean(p?.secondary_creator);
  if(!p||p.media_type!=='image'||!title||!/^[\w-]{2,100}$/.test(id)||unsuitable.test(title+' '+clean(p.description,240)))continue;
  if(!/^NASA\b/i.test(credit)||/copyright|©|third.party/i.test(credit+' '+p.description))continue;
  const prefix='https://images-assets.nasa.gov/image/'+id+'/'+id;
  const asset=item.links?.find(x=>x.rel==='preview'&&x.render==='image'&&x.href===prefix+'~thumb.jpg');
  if(!asset)continue;
  hits.push({url:asset.href,meta:{origin:'nasa',subject,title,source:'https://images.nasa.gov/details/'+id,creator:credit,license:'NASA 미디어 이용 지침 확인'}});
 }
 return hits;
}
export function natureImages(data,subject){
 const hits=[];
 for(const o of data.results||[]){
   if(o.quality_grade!=='research'||!o.taxon?.name||o.geoprivacy==='private')continue;
   for(const p of o.photos||[]){
    if(!Number.isSafeInteger(p.id)||p.hidden||p.flags?.length||!['cc0','cc-by','cc-by-sa'].includes(p.license_code)||!p.attribution)continue;
    if(!new RegExp('^https://(?:inaturalist-open-data\\.s3\\.amazonaws\\.com|static\\.inaturalist\\.org)/photos/'+p.id+'/square\\.(?:jpeg|jpg|png)$','i').test(p.url))continue;
    hits.push({url:p.url.replace('/square.','/medium.'),meta:{origin:'nature',subject,title:clean(o.taxon.name),creator:clean(p.attribution),license:p.license_code.toUpperCase().replace('CC-','CC '),source:'https://www.inaturalist.org/photos/'+p.id}});
    break;
   }
 }
 return hits;
}
const space=/우주|은하|태양|혜성|화성|토성|지구|행성|성운|로켓|달 표면|달 착륙|\b(?:nasa|mars|galaxy|moon|sun|earth|jupiter|saturn|nebula|space|apollo|orion|rocket|hubble|cosmos|comet|solar|planet|asteroid)\b/i;
const life=/동물|고양이|강아지|호랑이|기린|펭귄|야생|꽃|곰|식물|공작|나비|물고기|판다|사자|새끼|나무|강치|독수리|고래|조류|\b(?:animal|wildlife|cat|dog|bear|tiger|giraffe|lion|panda|eagle|fox|bird|plant|flower|tree|whale|shark|penguin|butterfly|orchid|fish|species)\b/i;
export function extraSearch(subject,term,signal,read){
 const json=async(url,ms=3100)=>JSON.parse((await read(url,short(signal,ms),false)).toString('utf8'));
 const jobs=[];
 if(space.test(subject+' '+term))jobs.push(json(link('https://images-api.nasa.gov/search',{q:term,media_type:'image',page_size:24})).then(j=>nasaImages(j,subject)));
 if(life.test(subject+' '+term))jobs.push((async()=>{
    const taxa=await json(link('https://api.inaturalist.org/v1/taxa/autocomplete',{q:term,per_page:5}));
    const tax=taxa.results?.find(x=>[x.name,x.matched_term,x.preferred_common_name].some(t=>t?.toLowerCase()===term.toLowerCase()));
    if(!Number.isSafeInteger(tax?.id))return [];
    return natureImages(await json(link('https://api.inaturalist.org/v1/observations',{taxon_id:tax.id,quality_grade:'research',photos:true,photo_license:'cc0,cc-by,cc-by-sa',per_page:4})),subject);
 })());
 jobs.push(json(link('https://api.openverse.org/v1/images/',{q:term,page_size:10,license:'by,by-sa,cc0,pdm',mature:'false'})).then(j=>openImages(j,subject)));
 return jobs;
}
export async function broadSearch(subject,signal,read){
 const html=await read(link('https://www.bing.com/images/search',{q:subject,form:'HDRSC2'}),short(signal,3800),'html');
 return webImages(html.toString('utf8'),subject);
}
export async function orderPhotos(photos,subject,limit,signal){
 if(!photos.length)return [];
 const [vectors,query]=await Promise.all([imageVectors(photos,{signal}),textVector(subject)]);
 const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[\s_-]/g,'');
 const scores=photos.map((p,i)=>{
   const sim=similarity(query,vectors[i]);
   const base=sim>=0?sim:.23;
   const exact=norm(p.title).includes(norm(subject));
   return {p,i,sim,score:base+(p.lead ? .032 : 0)+(exact ? .015 : 0)+(['nature','nasa'].includes(p.origin) ? .021 : p.origin==='web' ? 0 : .009)-i*.0015};
 }).sort((a,b)=>b.score-a.score);
 const best=[];
 for(const row of scores){
   if(row.sim>=0&&row.sim<.14&&!row.p.lead)continue;
   if(best.some(r=>r.p.id===row.p.id||r.p.source===row.p.source||similarity(vectors[r.i],vectors[row.i])>.925))continue;
   best.push(row);
   if(best.length>=limit)break;
 }
 return best.map(x=>x.p);
}
