// Local correction of the existing rapid shell, never an approval or a GLB
// replacement. See districts/bonseobu/records.json for title and NGII linkage.
import type { Group } from 'three';
import { kumho } from '../../districts/bonseobu/kumho';
import { commercial } from '../../districts/bonseobu/commercial';
import { choiwonho } from '../../districts/bonseobu/choiwonho';
import { SurveyMesh, type Candidate, type Ground, type Site } from '../../districts/bonseobu/surfaces';

type RecordEntry = {
  id:number; kind:string; levels:number; h:number; year:number;
  tower?:number; faces?:number[]; tone?:number; pitch?:number;
  review?:boolean;
};
// Hash the entire directed 5cm host ring, including point order. Reordering
// vertices invalidates face indices, so neither a bounding box nor a road name
// is sufficient to bind a frontage. No loading, file lookup or per-frame work.
const surveyed = new Map<number,RecordEntry>([
  [0x3e6e435f,{id:132579,kind:'hospital',levels:8,h:36.7,year:2011}],
  [0x3df49c9b,{id:5597,kind:'retail',levels:4,h:12.4,year:1970,faces:[0,6],tone:0xd1cac0,pitch:3.85}],
  [0xf4121fb6,{id:5504,kind:'retail',levels:4,h:12.4,year:1980,faces:[2,3],tone:0xc5c3b8,pitch:3.78}],
  [0x61a73f29,{id:132748,kind:'hospital',levels:7,h:21.7,year:1971,faces:[2],tone:0xe0dddc,pitch:3.53}],
  [0xccd0e78b,{id:132745,kind:'retail',levels:2,h:6.2,year:1976,faces:[5],tone:0xe4e1d6,pitch:3.42}],
  [0x342a5471,{id:132746,kind:'retail',levels:7,h:29.9,year:1994,faces:[35],tone:0xd9d6cd,pitch:4.48}],
  [0x9e83b1f2,{id:131287,kind:'apartments',levels:21,h:59.3,year:1998,tower:101}],
  [0x2ee494d5,{id:132083,kind:'apartments',levels:21,h:59.3,year:1998,tower:102}],
  [0xd8abde65,{id:132084,kind:'apartments',levels:21,h:59.3,year:1998,tower:103}],
  [0xab31909c,{id:132017,kind:'apartments',levels:17,h:59.3,year:1998,tower:104}],
  [0xfbc86af4,{id:132007,kind:'apartments',levels:17,h:59.3,year:1998,tower:105}],
  // Occluded in the supplied street view. Inspect separately, no automatic promotion.
  [0x34eb8561,{id:132740,kind:'retail',levels:5,h:14.7,year:1987,faces:[0],review:true}],
  [0x805f1c18,{id:130780,kind:'retail',levels:4,h:12.4,year:1971,faces:[6,7],review:true}],
]);

export function prepareBonseobu(plan:Candidate[]) {
  const picked=new Map<number[],{b:Site;entry:RecordEntry}>();
  let mode:string|null|undefined;
  for(const b of plan) {
    const {pts,fc,foot,rp}=b;
    const north=pts[0]===-16886.8&&pts[1]===-11329.15;
    if(!north&&(pts[0]<-17075||pts[0]>-16930||pts[1]<-10892||pts[1]>-10640)) continue;
    if(!fc||!foot||!rp||rp.manualWall||rp.title||rp.roof||rp.courtyard||b.minH!==0||foot.faces.length*2!==pts.length)continue;
    let hash=2166136261;
    for(const value of pts)hash=Math.imul(hash^Math.round(value*20),16777619);
    const entry=surveyed.get(hash>>>0);
    if(!entry||entry.kind!==b.kind||entry.year!==rp.year||entry.h!==b.h||entry.levels!==b.levels||entry.tower!==rp.dong)continue;
    if(foot.faces.some(f=>f.survey||f.paint!==undefined)) continue;
    if(mode===undefined)mode=typeof location==='undefined'?null:new URLSearchParams(location.search).get('bonseobu');
    if(mode==='0'||entry.review&&mode!=='1')continue;
    if(!entry.review) {
      fc.mat='wallPlaster';
      fc.tint.setHex(entry.tone??0xecefed);
      if(entry.faces) {
        // The original storefront program keeps its recessed rooms. Match the
        // remaining window rows to the total storey count above its 4.20m base.
        fc.fac[0]=3;
        fc.fac[1]=(b.h-4.20-.37)/(entry.levels-1);
        fc.fac[2]=entry.pitch!;
        b.slot=-1;
        for(const n of entry.faces) {
          const f=foot.faces[n];
          if(!f.clear)continue;
          f.score=Math.max(3.1,f.score);
          for(const shop of [foot.front,foot.corner]) if(shop?.face===n) {
            shop.first=-1;shop.count=0;shop.word=-2;
          }
        }
      }
    }
    picked.set(pts,{b:b as Site,entry});
  }
  if(!picked.size)return;
  function finish(g:Group,H:Ground) {
    const m=new SurveyMesh();
    const ids:number[]=[];
    for(const {b,entry} of picked.values()) {
      ids.push(entry.id);
      if(entry.id===132579)choiwonho(b,m,H);
      else if(entry.tower)kumho(b,m,H);
      else commercial(b,m,H,entry.id,entry.faces!,!!entry.review);
    }
    m.append(g,ids,mode==='1');
  }
  // Do not let the inferred generic flat-roof machinery cover the recorded
  // ridge profiles. Preserve all host buildings outside the measured rings.
  return Object.assign(finish,{hasRoof:(pts:number[])=>picked.has(pts)&&picked.get(pts)!.entry.id!==132579});
}
