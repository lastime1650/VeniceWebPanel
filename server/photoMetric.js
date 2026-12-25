// First 512 bytes are signed symmetric CLIP codes. Last 192 bytes, for
// images only, are a full-frame 8x8 RGB signature. Normalize after quantization.
export function similarity(a,b){
 if(!a||!b||a.length<512||b.length<512)return -1;
 let ab=0,aa=0,bb=0;
 for(let i=0;i<512;i++){
   const x=a[i]<<24>>24,y=b[i]<<24>>24;
   ab+=x*y;aa+=x*x;bb+=y*y;
 }
 const cosine=ab/Math.sqrt(aa*bb||1);
 if(a.length!==704||b.length!==704)return cosine;
 let diff=0;
 for(let i=512;i<704;i++)diff+=Math.abs(a[i]-b[i]);
 const appearance=Math.exp(-diff/(192*28));
 return .88*cosine+.12*appearance;
}
// Verify alignment on shortlisted images, independent of the CLIP semantics.
// Pool the query onto several inner frames to tolerate borders and recropping.
export function alignedScore(a,b,semantic){
 if(a?.length!==704||b?.length!==704||semantic<.5)return semantic;
 let least=Infinity;
 const distance=(outer,inner,scale,offsetX,offsetY)=>{
   let residual=0;
   for(let y=0;y<8;y++)for(let x=0;x<8;x++){
     const fx=(x-3.5)*scale+3.5+offsetX,fy=(y-3.5)*scale+3.5+offsetY;
     const left=Math.min(6,Math.max(0,Math.floor(fx))),top=Math.min(6,Math.max(0,Math.floor(fy)));
     const dx=Math.max(0,Math.min(1,fx-left)),dy=Math.max(0,Math.min(1,fy-top));
     const base=512+(top*8+left)*3;
     for(let c=0;c<3;c++){
       const i=base+c;
       const v=(1-dy)*((1-dx)*outer[i]+dx*outer[i+3])+dy*((1-dx)*outer[i+24]+dx*outer[i+27]);
       residual+=Math.abs(inner[512+(y*8+x)*3+c]-v);
     }
   }
   least=Math.min(least,residual/192);
 };
 distance(a,b,1,0,0);
 for(const s of [.92,.8,.66]){
   distance(a,b,s,0,0);
   for(const dx of [-.5,0,.5])for(const dy of [-.5,0,.5])distance(b,a,s,dx,dy);
 }
 // Increase confidence only for a close spatial match.
 return semantic+(1-semantic)*Math.exp(-Math.pow(least/16,2));
}
const sql=`WITH RECURSIVE active(id) AS (
 SELECT ? UNION SELECT s.parent FROM segments s JOIN active a ON a.id=s.id WHERE s.parent IS NOT NULL
) SELECT v.n,v.code FROM photo_clip_v2 v JOIN parts p ON v.n=p.n JOIN active a ON a.id=p.segment
 WHERE p.kind='photo'`;
export function scanPhotos(db,q,{head,uploadsOnly}){
 const best=[];
 const stmt=db.prepare(sql+(uploadsOnly?" AND v.origin='upload'":''));
 for(const row of stmt.iterate(head)){
   const score=similarity(q,row.code);
   if(best.length===48&&score<=best.at(-1).score)continue;
   let i=best.length;
   while(i>0&&score>best[i-1].score)i--;
   best.splice(i,0,{n:row.n,score,code:row.code});
   if(best.length>48)best.pop();
 }
 if(q.length===704){
   for(const hit of best)hit.score=alignedScore(q,hit.code,hit.score);
   best.sort((a,b)=>b.score-a.score);
 }
 return {ids:best.map(h=>h.n),scores:best.map(h=>h.score),method:'clip-exact'};
}
