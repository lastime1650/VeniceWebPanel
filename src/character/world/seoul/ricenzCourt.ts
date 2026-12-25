// Jamsil Ricenz. The short side facing station 23 carries the corner number.
// Preserve the surveyed building collision polygon and distant silhouette.
import type * as THREE from 'three';
import { Forecourt, Surface, type Height, type P } from './estateCourtKit';
import { placeCourt } from './courtModels';
import { cabin, bridge, deckRun, deckWidth, ricenzWalk, promenade, stoneRuns, courtRails } from './ricenzPlan';
import type { PointXZ } from './estateCourtPlan';
const graphite=0x292929,aluminium=0x777777,lime=0xc1b6a7,brass=0xc69747;
const pts:PointXZ[]=[[-2198.5,-1186.75],[-2195.45,-1184.65],[-2198.15,-1180.8],[-2201.2,-1182.85]];
export function ricenzCabin(g:THREE.Group,H:Height){
  const s=new Forecourt(cabin.point,cabin.angle,H);
  const y0=H(...cabin.point(1.841,2.36))+.26, top=y0+3;
  // Drain under the threshold and a staggered checker apron on the plaza.
  const tones=[0xb6b3a9,0xd7d5cd,0x7b7770,0xa5a196,0x555450];
  for(let j=0;j<10;j++)for(let i=0;i<5;i++){
    const a=-2.375+.475*i,d=-.105+j*.478;
    const shade=tones[(i+j)%2===0?1:((i*31+j*7)%3)+2];
    s.strip('stone',shade,a,a+.47,d,d+.473,.274);
  }
  s.strip('stone',0xafa899,-.01,3.77,-2.08,.024,.269);
  s.strip('metal',0x565552,-.13,-.024,2.74,4.64,.282);
  for(let j=0;j<28;j++)s.strip('paint',0x212526,-.116,-.038,2.76+j*.067,2.796+j*.067,.286);
  s.finish(g,'ricenz-apron',true,true);
  if(placeCourt(g,'ricenz',H(-2198.50,-1186.75)))return;
  const block=new Surface(0,0,0);
  const roof=(j:number,h:number):P=>[pts[j][0],h,pts[j][1]];
  block.face('paving',0x888582,roof(0,top),roof(3,top),roof(2,top),roof(1,top));
  for(let k=0;k<4;k++){
    const [x,z]=pts[(k+1)%4],[a,b]=pts[k],L=Math.hypot(a-x,b-z);
    block.axis(x,z,Math.atan2(z-b,a-x));
    const box=block.box.bind(block),v=block.panel.bind(block);
    const lower=Math.min(H(x,z),H(a,b),y0)-.18;
    const sill=y0+.917,head=y0+1.955;
    const u=k===3?3.08:k===1?1.67:L*.5;
    const width=k===2?.985:k===3?1.92:1.77;
    const left=u-width*.5,right=u+width*.5;
    box('paint',0x6e675d,L/2,(top+lower)/2,-.189,L,top-lower,.13);
    for(const [l,r,c]of [[lower,y0+.436,0x918a7e],[y0+.436,sill,0xbcb29f],[sill,head,lime],[head,y0+2.48,0xccc4b4],[y0+2.48,top-.118,lime]]){
      const spans=l===sill||k===2&&l<head?[[0,left],[right,L]]:[[0,L]];
      for(const [p,q]of spans){
        const n=Math.max(1,Math.round((q-p)/1.16));
        for(let i=0;i<n;i++){
          const t=(q-p)/n;
          box('stone',c,p+(i+.5)*t,(l+r)*.5,-.051,t-.006,r-l-.008,.131);
        }
      }
    }
    box('metal',0x443f3d,L*.5,top-.071,-.034,L+.043,.153,.211);
    box('stone',0xaca69b,L*.5,top-.126,-.011,L+.042,.036,.219);
    const low=k===2?y0+.04:sill;
    const h=head-low;
    v('tint',k===0?0x3b4644:0x293536,u,low+h*.5,-.082,width-.014,h-.018);
    for(const j of [left,u,right])box('metal',graphite,j,low+h*.5,-.032,.048,h,.12);
    for(const y of [low,head])box('metal',graphite,u,y,-.035,width,.04,.143);
    if(k===2){
      box('metal',graphite,u,head+.164,.409,width+.64,.092,1.09);
      for(const j of [left-.14,right+.14])box('metal',aluminium,j,y0+1.085,.738,.055,2.156,.061);
      box('metal',aluminium,u-.09,y0+1.03,.042,.028,.28,.046);
    }else{
      box('stone',0xcfccc5,u,low-.037,.024,width+.073,.061,.198);
      for(const j of [left+.064,right-.064])v('metal',aluminium,j,low+h*.5,-.024,.015,h-.048);
    }
    if(k===0||k===3){
      const j=k===0?L-.65:.66;
      box('metal',graphite,j,top+.035,-.092,1.29,.071,.204);
      v('sign',brass,j,top+.225,.031,1.192,.346,0,16);
    }
  }
  // Low notice board seen obliquely beyond the west entrance.
  const [a,b]=cabin.point(-.48,5.52),Y=H(a,b)+.28;
  block.axis(a,b,cabin.angle-Math.PI*.5);
  block.box('metal',graphite,0,Y+.75,0,1.56,1.5,.17);
  block.panel('sign',0xece7df,0,Y+1.31,.093,.774,.106,0,17);
  for(const q of [-1,1]){
    block.box('metal',aluminium,q*.641,Y+.69,.093,.025,.91,.023);
    block.box('metal',aluminium,0,Y+.69+q*.451,.093,1.306,.024,.023);
  }
  block.finish(g,'ricenz-5');
}

export function ricenzPaving(g:THREE.Group,H:Height,blocked:(x:number,z:number,r:number)=>boolean){
  const s=new Forecourt(ricenzWalk.point,ricenzWalk.angle,H);
  for(let i=1;i<promenade.length;i++){
    const [a,l,f]=promenade[i-1],[b,r,t]=promenade[i];
    const n=Math.ceil((b-a)/.97);
    for(let j=0;j<n;j++){
      const p=(k:number,v:number,h:number)=>{
        const m=(j+k)/n,lo=l+(r-l)*m,breakAt=f+(t-f)*m;
        return s.ground(a+(b-a)*m,v<0?lo+(breakAt-lo)*(v+1):breakAt+v,h);
      };
      for(const [low,hi]of [[-1,-.5],[-.5,0]])
        s.face('pavers',0x928e8c,p(0,hi,.268),p(1,hi,.268),p(1,low,.268),p(0,low,.268),1,-1,(a+(b-a)*j/n)/2.28,hi===0?.18:1.01);
      s.face('cycle',0x963e34,p(0,1.55,.268),p(1,1.55,.268),p(1,0,.268),p(0,0,.268),1,-1,.24*j,.1);
      for(const d of [0,1.46])
        s.face('stone',0xccc4b7,p(0,d+.09,.275),p(1,d+.09,.275),p(1,d,.275),p(0,d,.275));
      // A few cooler granite replacement pavers interrupt the beige paving.
      if(j%2===0)for(const d of [-.88,-.34]){
        const q=d+.083,k=(j*i%3)*.21;
        s.face('pavers',(j+i)%3===0?0xd4d0ca:0x85858a,p(k,q,.272),p(k+.28,q,.272),p(k+.28,d,.272),p(k,d,.272));
      }
    }
  }
  // Widening between the cycle lane and the glazed light well. The rail
  // and louver are visible from 127. Distances behind them are estimated.
  s.strip('pavers',0x98948f,12.18,33.28,-5.01,-2.16,.265);
  s.finish(g,'ricenz-promenade',true,true);
  for(const [index,q]of courtRails.entries()){
    const {a,b,d,e}=q,u=(a+b)*.5,v=(d+e)*.5;
    if(blocked(...ricenzWalk.point(u,v),.21))continue;
    const y=s.height(u,v);
    if(index===3){
      s.box('stone',0x56514f,u,y+2.379,v,b-a,5.174,e-d);
      s.box('metal',0x35343a,u,y+4.91,v,b-a+.103,.19,e-d+.14);
      s.box('metal',0x292b30,u,y+3.29,e+.027,1.931,1.36,.172);
      for(let j=0;j<14;j++)s.box('metal',0xa5a29d,u,y+2.74+j*.083,e+.135,1.846,.029,.063);
      s.box('metal',0x36383d,u,y+1.39,e+.013,1.51,2.35,.099);
      continue;
    }
    const across=index===0,n=across?6:2;
    s.box('stone',0x5b564e,u,y+.231,v,b-a+.023,.441,e-d+.023);
    s.box('metal',0x433934,u,y+1.52,v,b-a,.076,e-d);
    for(let j=0;j<=n;j++){
      const x=across?a+(b-a)*j/n:u,z=across?v:d+(e-d)*j/n;
      s.box('metal',0x303237,x,y+.954,z,.054,1.107,.052);
      if(j===n)continue;
      const w=across?(b-a)/n:(e-d)/n;
      const l=across?x+w/2:x,t=across?z:z+w/2;
      s.box('tint',0x78939b,l,y+.971,t,across?w-.056:.024,1.009,across?.024:w-.056);
    }
  }
  s.finish(g,'ricenz-241');
  for(const {axis,L} of stoneRuns){
    const wall=new Forecourt(axis.point,axis.angle,H),N=Math.ceil(L/1.5);
    for(let j=0;j<N;j++){
      const a=L*j/N,b=L*(j+1)/N;
      if(blocked(...axis.point((a+b)/2,0),.24))continue;
      const y=wall.height(a,0),rise=wall.height(b,0)-y;
      for(const [h,height,w,c]of [[.644,1.63,.309,0x414346],[1.335,.093,.357,0xaaa295],[1.51,.28,.339,0x5a5b5b],[1.68,.072,.37,0x908c87]])
        wall.box('stone',c,(a+b)/2,y+rise/2+h,0,b-a-.005,height,w,rise);
    }
    wall.finish(g,'ricenz-stonework');
  }
}

export function ricenzCanopy(g:THREE.Group,H:Height,blocked:(x:number,z:number,r:number)=>boolean){
  const pt=bridge.point,L=deckRun,D=deckWidth;
  for(let i=0;i<=10;i++)if(blocked(...pt(i*L/10,D*.5),1.62))return;
  const s=new Forecourt(pt,bridge.angle,H);
  // Photos show the balcony level through the foliage and alternating metal
  // struts below one continuous fascia. Keep the deck open, it is not a box.
  const y0=H(...pt(0,1.52)),y1=H(...pt(L,1.52));
  const rise=Math.max(-.51,Math.min(.51,y1-y0));
  const y=(u:number,h:number)=>y0+rise*u/L+h;
  const p=(u:number,d:number,h:number)=>s.point(u,y(u,h),d);
  const rail=(u:number,v:number,d:number,r:number,h:number,l:number,w:number,c=graphite)=>
    s.tube('metal',c,p(u,d,h),p(v,r,l),w,7);
  const slab=(h:number,l:number,depth:number,c:number,d=D*.5)=>
    s.box('metal',c,L*.5,y(L/2,h),d,L,l,depth,rise);
  slab(2.89,.231,D,0xa69580);slab(3.021,.041,D+.072,0x5e5a51);
  slab(5.348,.209,D+.135,0xdfd2ba);slab(5.51,.132,D+.16,0x504d45);
  slab(5.611,.074,D+.18,0x716858);
  for(let i=0;i<=8;i++){
    const u=.15+(L-.3)*i/8;
    for(const d of [.094,D-.094]){
      s.box('metal',graphite,u,y(u,4.14),d,.093,2.25,.083);
      if(i%2===0){
        const base=s.height(u,d,-.036),h=y(u,2.793)-base;
        s.box('metal',0x3b3b34,u,base+h/2,d,.17,h,.174);
      }
    }
    s.box('metal',0x48433a,u,y(u,5.184),D*.5,.089,.157,D-.06);
    if(i===8)continue;
    const v=.15+(L-.3)*(i+1)/8;
    for(const d of [.093,D-.093]){
      const a=i%2?5.227:3.035,b=i%2?3.035:5.227;
      rail(u,v,d,d,a,b,.05,0xa89d83);
      s.face('clear',0x759295,p(u,d,3.075),p(v,d,3.075),p(v,d,5.23),p(u,d,5.23));
    }
  }
  for(let i=0;i<4;i++)rail(.018,.018,.06,D-.065,3.24+.252*i,3.24+.252*i,.023,0xa69f91);
  for(let i=0;i<=12;i++)rail(.018,.018,.06+i*(D-.12)/12,.06+i*(D-.12)/12,3.066,4.013,.019,aluminium);
  for(const d of [0,D])for(const h of [3.115,4.026,5.068])rail(.052,L-.052,d,d,h,h,.025,0x52514e);
  s.finish(g,'ricenz-glass-walk');
}
