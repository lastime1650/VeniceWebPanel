// Ground, fixtures and the public walk adjoining the One Bailey towers.
// Dismount lane markings, white shelter and the rail are observations at
// stations 13,14,123-126. The separate bus roof uses the municipal asset.
import type * as THREE from 'three';
import { east, south, winter, rails, housings, type FrameXZ } from './estateFrontagePlan';
import { Forecourt, type Height, type Layer, type P } from './estateCourtKit';

type Test=(x:number,z:number,pad:number)=>boolean;
const charcoal=0x373639,alloy=0x747574,white=0xf1eee5,granite=0xaaa9a2;
function band(s:Forecourt,k:Layer,c:number,a:number,b:number,l:number,r:number,y:number,origin=0){
  const n=Math.ceil((b-a)/1.32),m=Math.ceil((r-l)/1.68);
  for(let i=0;i<n;i++)for(let j=0;j<m;j++){
    const a1=a+(b-a)*i/n,a2=a+(b-a)*(i+1)/n;
    const d=l+(r-l)*j/m,e=l+(r-l)*(j+1)/m;
    const p=(u:number,v:number)=>s.ground(u,v,y);
    const size=k==='stone'?1.93:2.28;
    s.face(k,c,p(a1,e),p(a2,e),p(a2,d),p(a1,d),1,-1,(a1-origin)/size,-e/size);
  }
}
function cycleMark(s:Forecourt,at:number,v:number,sign:number){
  function stroke(a:number,b:number,x:number,z:number,w=.035){
    const l=Math.hypot(x-a,z-b),i=(z-b)*w*.5/l,j=(a-x)*w*.5/l;
    const p=(u:number,d:number,h:number)=>s.ground(at+sign*(u+i*h),v+sign*(d+j*h),.278);
    s.face('paint',0xd8d2c5,p(a,b,-1),p(x,z,-1),p(x,z,1),p(a,b,1));
  }
  for(const u of [-.405,.405])for(let j=0;j<20;j++){
    const a=j*Math.PI/10,b=(j+1)*Math.PI/10;
    stroke(u+.254*Math.cos(a),.084+.254*Math.sin(a),u+.254*Math.cos(b),.084+.254*Math.sin(b),.046);
  }
  for(const [u,d,x,z] of [[-.405,.084,-.15,-.235],[-.405,.084,-.06,.082],
    [-.06,.082,-.18,-.323],[-.06,.082,.234,-.25],[-.15,-.229,.234,-.25],
    [.405,.084,.178,-.386],[.308,-.39,.178,-.386],[-.279,-.325,-.111,-.325]])stroke(u,d,x,z,.051);
}
function path(s:Forecourt,a:number,b:number,d:number,site:FrameXZ){
  const start=d-.19,end=d-(site===east?2.6:2.84);
  band(s,'cycle',0x833f3b,a,b,end,start,.271);
  for(const [v,t]of [[start,start+.088],[end-.093,end]]){
    band(s,'stone',0xb9b5ac,a,b,v,t,.274);
  }
  const count=Math.ceil((b-a)/5.38);
  for(let j=0;j<count;j++){
    const u=a+(b-a)*j/count;
    band(s,'cycle',0x703734,u,u+.024,end,start,.275);
  }
  for(const u of site===east?[-46.7,-8.32,34.64]:[-34.68,5.93]){
    cycleMark(s,u,.5*(start+end),1);
  }
  // Two steel runners and a bent tube. Short straight sections follow grade.
  const n=Math.round((b-a)/1.98),step=(b-a)/n;
  for(let j=0;j<=n;j++){
    const u=a+step*j;
    const pos=(x:number,y:number)=>s.ground(x,d,y+.263);
    s.tube('metal',charcoal,pos(u,-.018),pos(u,.877),.046,8);
    s.tube('metal',alloy,pos(u,.004),pos(u,.068),.074,8,.058);
    s.tube('metal',charcoal,pos(u,.855),pos(u,.89),.059,8,.026);
    if(j===n)continue;
    const e=u+step;
    s.tube('metal',charcoal,pos(u,.624),pos(e,.624),.022,7);
    s.tube('metal',charcoal,pos(u+.118,.946),pos(e-.118,.946),.024,8);
    for(const sign of [1,-1]){
      const v=sign===1?u:e;
      for(let k=0;k<4;k++){
        const q=(i:number)=>{
          const a=i*Math.PI/8;
          return pos(v+sign*(.118-.113*Math.cos(a)),.833+.113*Math.sin(a));
        };
        s.tube('metal',charcoal,q(k),q(k+1),.024,7);
      }
    }
  }
}
function cabinets(s:Forecourt,site:FrameXZ,blocked:Test){
  for(const h of housings){
    if(h.site!==site||blocked(...site.point(h.u,h.d),Math.hypot(h.w,h.l)*.5))continue;
    const {u,d,w,h:ht,l}=h;
    const base=s.height(u,d,.26),front=d+l*.5;
    const sided=u< -20&&site===east;
    const c=sided?0x797878:0xcac9c3;
    s.box('stone',0x9c9891,u,base+.047,d,w+.15,.154,l+.157);
    s.box('metal',alloy,u,base+.154,d,w+.019,.08,l+.034);
    s.box('metal',c,u,base+.18+ht*.5,d,w,ht,l);
    s.box('metal',0xd6d4cd,u,base+.18+ht,d,w+.058,.053,l+.052);
    const n=Math.round(w/.77);
    for(let i=0;i<n;i++){
      const p=u-w*.5+(i+.5)*w/n;
      s.box('metal',alloy,p,base+.205+ht*.5,front+.005,w/n-.033,ht-.113,.021);
      s.box('metal',c,p,base+.205+ht*.5,front+.014,w/n-.047,ht-.134,.023);
      for(let j=0;j<6;j++)
        s.panel('paint',0x666864,p,base+.297+.024*j,front+.026,w/n*.57,.009);
      s.box('metal',0x4c4d47,p+w/n*.337,base+.195+ht*.51,front+.037,.021,.133,.042);
      if(i===0)s.panel('paint',0xaaa993,p-.07,base+.18+ht*.793,front+.028,w/n*.22,.057);
    }
  }
}
function square(s:Forecourt){
  // Terminate the stone walkway at the measured wall plane. The long block
  // has a real break in its outer section at 29.54 m, no fictitious steps.
  for(const [l,r,c] of [[-15.62,-14.3,0xafa9a1],[-14.3,-14.1,0x7c7873],
    [-14.1,-10.38,0xc6c0b3],[-10.38,-10.03,0x827f7c],[-10.03,-9.53,0xb7b6b3]]) {
    band(s,'pavers',c,-63.42,54.09,l,r,.274,-4.76);
  }
  // Smooth edge of the apron meets the existing surveyed sidewalk.
  for(let j=0;j<119;j++){
    const a=-63.42+117.51*j/119,b=-63.42+117.51*(j+1)/119;
    const p=(x:number,v:number)=>s.ground(x,v,v>=-9.35?.262:.274);
    s.face('pavers',0xb7b6b3,p(a,-9.34),p(b,-9.34),p(b,-9.53),p(a,-9.53),1,-1,a/2.28,9.34/2.28);
  }
  for(const u of [-63.42,54.09]){
    const a=u<0?-15.62:-9.72,b=u<0?-9.72:-15.62;
    s.face('stone',granite,s.ground(u,a,-.02),s.ground(u,b,-.02),s.ground(u,b,.274),s.ground(u,a,.274));
  }
}

function shelter(s:Forecourt,blocked:Test) {
  const [u,d]=winter;
  if(blocked(...south.point(u,d),2.08))return;
  const y=s.height(u,d,.261),top=y+2.112,ridge=top+.417;
  const H=(a:number,b:number)=>s.height(u+a,d+b,.258);
  const post=(a:number,b:number)=>{
    const base=H(a,b)-.018;
    s.box('metal',white,u+a,(base+top)*.5,d+b,.047,top-base,.047);
    s.box('metal',alloy,u+a,base+.043,d+b,.069,.084,.069);
  };
  for(const sign of [1,-1]){
    const a=1.83*sign,b=.885*sign;
    for(const z of [-.885,0,.885])post(a,z);
    const p=(z:number,h:number):P=>s.point(u+a,h,d+z);
    s.face('screen',0xc8d8e4,p(-.88,y+.051),p(.88,y+.051),p(.88,top),p(-.88,top));
    for(const dy of [.056,.989,2.098])s.box('metal',white,u+a,y+dy,d,.045,.036,1.77);
    for(const k of [-.61,.61])post(k,b);
    for(const [start,end] of sign===1?[[-1.83,-.61],[.61,1.83]]:[[-1.83,1.83]]){
      const w=end-start,c=u+(start+end)*.5;
      s.panel('screen',0xc2d8e6,c,y+1.068,d+b,w,2.06);
      for(const h of [.056,.989])s.box('metal',white,c,y+h,d+b,w,.032,.045);
      const pieces=sign<0?6:2;
      for(let i=0;i<pieces;i++){
        const x=u+start+w*(i+.5)/pieces;
        if(i%2===0)s.box('metal',white,x,y+1.076,d+b,.019,2.07,.028);
        // Small white visibility decals at the height visible through both walls.
        const v=y+1.37+.18*Math.sin(2.46*i+1.3*c);
        s.panel('paint',0xe8eeed,x+.17,v,d+b+.009,.064,.021);
        s.panel('paint',0xe8eeed,x+.17,v,d+b+.009,.021,.064);
      }
    }
    s.box('metal',white,u,top,d+b,3.72,.057,.069);
    const r=(a:number,z:number,h:number)=>s.point(u+a,h,d+z);
    s.face('clear',0xa6b2c7,r(-1.86,b,top),r(1.86,b,top),r(1.86,0,ridge),r(-1.86,0,ridge));
    for(const a of [-1.83,-.61,.61,1.83]){
      s.tube('metal',white,r(a,b,top),r(a,0,ridge),.023,6);
    }
    if(sign===1)s.tube('metal',white,r(-1.83,0,ridge),r(1.83,0,ridge),.032,7);
  }
  const p=(x:number,z:number)=>s.point(u+x,top+.013,d+z);
  s.face('sign',white,p(-.91,.868),p(.91,.868),s.point(u+.91,top+.271,d+.344),s.point(u-.91,top+.271,d+.344),1,15);
}
export function estateFrontage(g:THREE.Group,x:number,z:number,size:number,H:Height,blocked:Test) {
  for(const {site,a,b,d}of rails){
    if(site.x<x||site.x>=x+size||site.z<z||site.z>=z+size)continue;
    const s=new Forecourt(site.point,site.angle,H);
    const name=site===east?'bailey-east':'bailey-square';
    if(site===south){
      square(s);
      s.finish(g,name+'-walk',true);
      shelter(s,blocked);
    }
    cabinets(s,site,blocked);
    path(s,a,b,d,site);
    s.finish(g,name);
  }
}
