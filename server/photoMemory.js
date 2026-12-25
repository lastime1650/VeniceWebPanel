import {digest,normalize,expression} from './memoryIndex.js';
import {inflateRawSync} from 'node:zlib';
import {fuse,modelPresent} from './memorySemantic.js';
import {sourceURL} from './photoReferences.js';
import {imageVectors} from './visualEmbedding.js';
import {similarity,alignedScore} from './photoMetric.js';

// The normalized preview lives inside the original message. Store only
// searchable labels and content digests in FTS, never image bytes in E5.
export function validPhoto(p){
 if(!p||!['upload','commons','web','openverse','nasa','nature'].includes(p.origin)||typeof p.base64!=='string'||p.base64.length>65536||
    !/^\/9j\/[a-zA-Z0-9+/]+=*$/.test(p.base64)||typeof p.caption!=='string'||typeof p.title!=='string'||
    p.caption.length>240||p.title.length>180||typeof p.subject!=='string'||p.subject.length>160)return false;
 if(p.origin!=='upload'&&(!sourceURL(p.source,p.origin)||typeof p.creator!=='string'||p.creator.length>180||
    typeof p.license!=='string'||!p.license||p.license.length>100))return false;
 return digest(Buffer.from(p.base64,'base64'))===p.id;
}
export const originals=m=>m?.role==='assistant'&&Array.isArray(m.photos)
 ?m.photos.slice(0,3).filter(p=>!p.recalled&&validPhoto(p)):[];
export const describe=p=>[p.subject,p.caption,p.title].filter(Boolean).join(' · ').slice(0,640);

export function archiveCandidates(db,chain,head,query,ns,uploadsOnly){
 const columns=`SELECT p.n,p.segment,p.seq,idx.title AS id,idx.body AS text
   FROM parts p JOIN active a ON p.segment=a.id JOIN idx ON idx.rowid=p.n WHERE p.kind='photo'`+
   (uploadsOnly?" AND idx.tags='upload'":'');
 const recent=db.prepare(chain+columns+' ORDER BY p.seq DESC,p.part ASC LIMIT 48').all(head);
 const match=expression(query);
 const lexical=match?db.prepare(chain+columns+' AND idx MATCH ? ORDER BY bm25(idx),p.seq DESC LIMIT 32').all(head,match):[];
 const dense=ns.length?db.prepare(chain+columns+' AND p.n IN (SELECT value FROM json_each(?))').all(head,JSON.stringify(ns)):[];
 return {recent,dense,lexical};
}
export function readOriginal(db,chain,head,row,cache){
 const known=cache?.get(row.segment);
 if(known)return originals(known.messages[row.seq-known.base-1]).find(p=>p.id===row.id);
 const part=db.prepare(chain+`SELECT s.raw,s.parent,s.scope,s.meta FROM segments s JOIN active a ON a.id=s.id WHERE s.id=?`).get(head,row.segment);
 if(!part)return null;
 const meta=JSON.parse(part.meta);
 const raw=inflateRawSync(part.raw,{maxOutputLength:32*1024*1024}).toString('utf8');
 if(digest(JSON.stringify([part.scope,part.parent,raw]))!==row.segment)return null;
 const messages=JSON.parse(raw),base=meta.total-meta.size;
 if(cache){cache.clear();cache.set(row.segment,{messages,base})}
 const message=messages[row.seq-base-1];
 return originals(message).find(p=>p.id===row.id);
}
export async function selectPhotos({session,query,archived,fetchOriginal,limit,uploadsOnly,vector,scores=new Map(),byExample=false,signal}){
 const active=[];
 for(let i=session.messages.length-1;i>=0;i--){
  for(const p of originals(session.messages[i]))if(!uploadsOnly||p.origin==='upload')active.push({id:p.id,p,seq:(session.archive?.total||0)+i+1,text:describe(p)});
 }
 const all=[...active,...archived.recent,...archived.lexical,...archived.dense];
 const visual=new Map();
 if(vector){
   for(const row of archived.dense)if(scores.has(row.n))visual.set(row.id,scores.get(row.n));
   const values=await imageVectors(active.map(x=>x.p),{signal});
   active.forEach((x,i)=>{
     if(!values[i])return;
     const sim=similarity(vector,values[i]);
     visual.set(x.id,byExample?alignedScore(vector,values[i],sim):sim);
   });
 }
 const byId=new Map();
 for(const row of all){
   if(!byId.has(row.id)||byId.get(row.id).seq<row.seq)byId.set(row.id,row);
 }
 const unique=[...byId.values()];
 if(!unique.length)return [];
 const q=normalize(query);
 // A pronoun like "that picture" cannot authorize sending an unrelated
 // earlier turn as a second candidate. Keep paired images from the last turn.
 let selected=unique.filter(row=>row.seq===unique[0].seq);
 if(byExample){
   // A reference image has priority over words in the surrounding request.
   selected=unique.filter(r=>visual.get(r.id)>=.63)
      .sort((a,b)=>visual.get(b.id)-visual.get(a.id)||b.seq-a.seq);
 }else if(q.length>=2){
   const terms=q.split(/\s+/).filter(t=>t.length>1);
   const literal=x=>normalize(x.text).includes(q);
   const lexical=unique.filter(x=>terms.some(t=>normalize(x.text).includes(t))||archived.lexical.some(y=>y.id===x.id));
   const ranked=await fuse(q,lexical,unique,{key:x=>x.id,body:x=>x.text,limit:10,exact:literal,
     backgroundQuery:/[가-힣]/.test(q)?'이전 사진':'previous photo',dense:modelPresent()});
   selected=ranked.items;
   if(vector?.alternate){
     const alt=normalize(vector.alternate);
     const altHits=await fuse(alt,archived.lexical,unique,{key:x=>x.id,body:x=>x.text,limit:10,
       exact:x=>normalize(x.text).includes(alt),dense:modelPresent()});
     const rank=(r,items)=>{const i=items.indexOf(r);return i<0?0:1/(1+i*.4)};
     const multilingual=r=>rank(r,selected)+rank(r,altHits.items)*(/[가-힣]/.test(r.text) ? .55 : 1.15);
     selected=[...new Set([...selected,...altHits.items])].sort((a,b)=>multilingual(b)-multilingual(a));
   }
   if(visual.size){
     // Keep explicit, unique file references. For semantic requests combine
     // independent rank signals and the margin from the closest visual hit.
     const pixels=unique.filter(r=>visual.get(r.id)>=.205).sort((a,b)=>visual.get(b.id)-visual.get(a.id));
     if(pixels.length){
       const top=visual.get(pixels[0].id);
       const rank=new Map(selected.map((r,i)=>[r.id,i]));
       const mix=r=>{
         const position=rank.get(r.id),sim=visual.get(r.id);
         const lexical=position==null?0:1/(1+position*.38);
         const signal=sim==null?0:Math.max(0,1-(top-sim)*10)*Math.min(1,Math.max(0,(sim-.19)/.08));
         return (literal(r)?1.3:0)+lexical*.55+signal*.8;
       };
       selected=[...new Set([...selected,...pixels.slice(0,12)])].sort((a,b)=>mix(b)-mix(a));
     }
   }
 }
 const out=[];
 for(let i=0;i<Math.min(6,selected.length)&&out.length<limit;i+=limit){
   const batch=selected.slice(i,i+limit);
   const stored=batch.filter(r=>!r.p);
   const loaded=stored.length?await fetchOriginal(stored):[];
   for(const row of batch){
   const photo=row.p||loaded.find(p=>p?.id===row.id);
   if(photo&&(!uploadsOnly||photo.origin==='upload')&&validPhoto(photo))out.push({...photo,recalled:true,seq:row.seq,
     ...(visual.has(row.id)?{match:byExample?'image':'hybrid'}:{})});
   if(out.length===limit)break;
   }
 }
 return out;
}
