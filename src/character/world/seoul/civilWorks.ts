import {Frame,Kit,canvas,text,type H,type V} from './infrastructureKit';
import {pavementHeight} from './landscapeDetails';
import type {Opening} from './groundOpenings';
import {portalMarks} from './portalMarks';
import {railScreen} from './railCells';

export type Portal={name:string;x:number;z:number;a:number;width:number;lanes:number;base:number;depth:number;shared:boolean;entry:boolean};
export type Underpass={name:string;x:number;z:number;a:number;y:number;depth:number;w:number;clearance:number};
export type Wall={id:number;p:[number,number][];h:number;clear:boolean};
export type Civil={portals:Portal[];walls:Wall[];under:Underpass[]};
const graphite=0x283035;
function plate(f:Frame,name:string,height:number,w:number,h:number){
  const c=canvas(1024,176,'#193d45');
  c.strokeStyle='#e9ede3';c.lineWidth=5;c.strokeRect(9,9,1006,158);
  text(c,name,512,94,118,933,'#fafaf7');
  f.box('steel',graphite,-.245,0,height-.034,.15,w+.09,h+.068);
  f.label(c.canvas,-.334,0,height,w,h,'portal-name');
}
function lane(f:Frame,u:number,h:number,go:boolean){
  const c=canvas(128,128,'#131719');
  if(go){
    c.strokeStyle='#4af399';c.lineWidth=15;c.lineJoin='miter';
    c.beginPath();c.moveTo(64,16);c.lineTo(64,102);c.stroke();
    c.beginPath();c.moveTo(22,58);c.lineTo(64,101);c.lineTo(106,58);c.stroke();
  }else{
    c.fillStyle='#e84941';c.beginPath();c.arc(64,64,53,0,2*Math.PI);c.fill();
    c.fillStyle='#fff';c.fillRect(24,55,80,18);
  }
  f.box('flat',0x1c2125,-.24,u,h-.05,.16,.79,.79);
  f.label(c.canvas,-.335,u,h,.69,.69,'lane-control');
}
export function yangjae(kit:Kit,o:Underpass,H:H){
  // The existing replica provides the U walls, median, carriageways and surveyed lamps.
  const y=o.y,f=new Frame(kit,o.x,y,o.z,o.a),ch=o.clearance;
  const top=Math.max(ch+.95,Math.min(ch+1.75,H(o.x,o.z)-y+.05));
  f.box('stone',0xe6e4df,-.04,0,ch,.28,2*o.w-.15,top-ch);
  f.box('steel',0x858b88,-.065,0,top-.06,.35,2*o.w,.09);
  plate(f,o.name,ch+.17,4.58,.63);
  for(const u of [-5.48,-2.37,2.37,5.48])lane(f,u,ch+.13,u>0);
  // Reflected bands at the portal threshold. The original physical lights still own the interior.
  for(const side of [-1,1]){
    f.box('steel',0x768081,-.255,side*(o.w-.19),.04,.16,.16,ch-.03);
    for(let j=0;j<6;j++)f.box('lamp',j%2?0xf7d764:0xfff9df,-.35,side*(o.w-.19),.33+j*.64,.033,.143,.14);
  }
}
export function portalOpening(o:Portal):Opening{
  // The ground above the tunnel stays intact. Only cut surfaces crossing its clear height.
  const mid=(o.depth-13)/2;
  return {x:o.x+mid*Math.cos(o.a),z:o.z+mid*Math.sin(o.a),a:o.a,length:o.depth+13,width:o.width+.17,ceiling:o.base+5.11};
}
export function portal(kit:Kit,o:Portal,H:H,holes:Opening[]){
  const f=new Frame(kit,o.x,o.base,o.z,o.a),r=o.width/2;
  const cap=4.95,top=cap+2.23;
  holes.push(portalOpening(o));
  const terrain=(s:number,u:number)=>{
    const [x,,z]=f.p(s,u,0);
    return pavementHeight(H,x,z)-o.base;
  };
  const edge=(o.width-1.46)/2;
  // Same 5 m terrain triangles, +10 cm asphalt and +15 mm paint as the HD field.
  // The former extra metre extended over live markings outside the -13 m cut.
  const apron=r+.13,n=Math.ceil(apron*4),step=2*apron/n;
  const seam=Array.from({length:n+1},(_,k)=>terrain(-13,k*step-apron)+.10);
  const p=(s:number,u:number,h=0):V=>{
    const a=Math.max(0,Math.min(n,(u+apron)/step)),k=Math.min(n-1,Math.floor(a));
    const y=seam[k]+(a-k)*(seam[k+1]-seam[k]);
    return f.p(s,u,h+y*Math.max(0,Math.min(1,-s/13)));
  };
  const strip=(s:number,t:number,u:number,v:number,w:number,c:number)=>{
    kit.face('lane',c,p(s,u-w,.015),p(s,u+w,.015),p(t,v+w,.015),p(t,v-w,.015));
  };
  for(let s=-13;s<0;s++)for(let k=0;k<n;k++){
    const a=k*step-apron,b=a+step;
    kit.face('tarmac',0xffffff,p(s,a),p(s,b),p(s+1,b),p(s+1,a));
  }
  // Ambient occlusion increases gradually under the roof, without a material swap.
  for(let s=0;s<o.depth;){
    const t=s<20?Math.min(o.depth,s+1):o.depth;
    const value=Math.round(255-55*Math.sin(Math.min(1,s/20)*Math.PI/2));
    kit.face('tarmac',value*0x010101,p(s,-apron),p(s,apron),p(t,apron),p(t,-apron));
    s=t;
  }
  const marks=portalMarks[Math.round(o.x*100)+','+Math.round(o.z*100)]??[];
  for(let i=0;i<=o.lanes;i++){
    const center=edge*(2*i/o.lanes-1),pair=marks.filter(m=>m[0]===i);
    // Missing HD sections retain the portal plan, starting inside the wall return.
    if(!pair.length)pair.push([i,center,0,o.shared&&i===o.lanes/2?'y':'w',.15,5,0]);
    for(const [,u,slope,color,width,gap,offset] of pair){
      const v=center+offset,c=color==='y'?0xe0ae2c:color==='b'?0x7e8fa0:color==='B'?0x4a76ab:0xd9d9d4;
      // Hermite blend keeps the measured tangent and width at the seam, then
      // aligns with the straight bore. The two halves of a double line stay separate.
      const shift=(s:number)=>{
        const a=1+s/13;
        return u+(v-u)*a*a*(3-2*a)+13*slope*a*(1-a)*(1-a);
      };
      for(let s=-13+gap;s<0;s+=.5){
        const t=Math.min(0,s+.5);
        strip(s,t,shift(s),shift(t),width/2,c);
      }
      strip(0,o.depth,v,v,width/2,c);
    }
  }
  f.box('flat',0x14181a,o.depth-.15,0,0,.28,o.width,cap+.2);
  f.box('flat',0x222a2b,o.depth/2,0,cap,o.depth,o.width,.27);
  // The nameplate and lane signs are offset from the lintel, with a physical backing.
  f.box('stone',0xd8d8d0,.43,0,cap,1.22,o.width+3.09,top-cap);
  f.box('stone',0xbdbeb9,.37,0,top-.04,1.4,o.width+3.48,.24);
  f.box('steel',graphite,-.186,0,cap+.98,.04,o.width+2.56,.047);
  plate(f,o.name,cap+1.165,Math.min(6.25,r*1.25),.805);
  for(let i=0;i<o.lanes;i++)lane(f,edge*((2*i+1)/o.lanes-1),cap+.14,o.entry&&(!o.shared||i>=o.lanes/2));
  for(const sg of [-1,1]){
    f.box('stone',0xdcdbd7,.45,sg*(r+.725),-1.25,1.25,1.57,cap+1.26);
    f.box('flat',0x434a49,1,sg*(r-.04),.05,2.22,.24,cap-.06);
    // Splayed retaining walls connect to the existing ground without replacing the road field.
    for(let k=-13;k<0;k++){
      const u=sg*(r+.33);
      const h=(s:number)=>Math.max(terrain(s,u)+.18,.31+(s+13)*.15);
      const a=h(k),b=h(k+1);
      f.box('stone',0xbdbdb5,k+.5,u,(a+b)/2-5.9,1.004,.67,5.9,b-a);
      f.box('stone',0xe1dfd8,k+.5,u,(a+b)/2,1.01,.74,.1,b-a);
    }
    f.box('stone',0x949693,o.depth/2,sg*(r+.08),-.1,o.depth,.21,cap+.15);
    f.box('flat',0x696d6b,o.depth/2,sg*(r-.36),-.14,o.depth,.74,.32);
    f.box('flat',0xab9569,o.depth/2,sg*(r-.042),1.21,o.depth,.043,.19);
    for(let i=0;i<9;i++)f.box('flat',i%2?0x242a28:0xe8ab37,-.209,sg*(r+.29),.23+.29*i,.067,.41,.289);
    for(let i=1;i<o.depth-2;i+=4){
      f.box('steel',0x424848,i,sg*(r-.42),4.19,2.2,.47,.16);
      f.box('lamp',i<21?0xffcc80:0xfff3d6,i,sg*(r-.42),4.144,1.89,.412,.07);
      f.box('lamp',0xe3af58,i,sg*(r-.598),.21,.23,.072,.074);
    }
    // Chamfered upper corners.
    kit.face('stone',0xb5b4aa,f.p(0,sg*r,cap-.86),f.p(o.depth,sg*r,cap-.86),f.p(o.depth,sg*(r-.96),cap),f.p(0,sg*(r-.96),cap));
  }
  // A low apron behind the head wall covers the terrain opening until it meets the hillside.
  for(let k=0;k<26;k+=2)for(let j=0;j<6;j++){
    const topAt=(s:number,v:number)=>{
      const u=(r+.95)*(v/3-1);
      return f.p(s,u,Math.max(cap+.13,Math.min(top,terrain(s,u)+.04)));
    };
    kit.face('stone',0x9c9d91,topAt(k,j),topAt(k+2,j),topAt(k+2,j+1),topAt(k,j+1));
  }
}
export function noiseScreen(kit:Kit,o:Wall,H:H){
  const elevation=(x:number,z:number,h:number)=>Math.max(h,railScreen[o.id+','+Math.round(x*100)+','+Math.round(z*100)]??h);
  for(let i=1;i<o.p.length;i++){
    const [x,z]=o.p[i-1],[a,b]=o.p[i],len=Math.hypot(a-x,b-z);
    if(len<.05)continue;
    const y0=pavementHeight(H,x,z),y1=pavementHeight(H,a,b);
    const base=elevation(x,z,y0)+.08,rise=elevation(a,b,y1)+.08-base;
    const f=new Frame(kit,x,base,z,Math.atan2(b-z,a-x));
    if(base-y0>.36||base+rise-y1>.36){
      for(const u of [-.176,.176])kit.face('stone',0xbbbcb2,
        f.p(0,u,y0-base-.08),f.p(len,u,y1-base-.08),f.p(len,u,rise-.37),f.p(0,u,-.37));
    }
    f.box('stone',0xc4c4ba,len/2,0,rise/2-.4,len,.38,.95,rise);
    f.box('steel',0x6c7e82,0,0,.5,.117,.205,o.h-.47);
    f.box('steel',0x95a7ae,len/2,0,rise/2+o.h,len,.185,.09,rise);
    const n=Math.ceil((o.h-.55)/1.06),h=(o.h-.55)/n;
    for(let j=0;j<n;j++){
      const y=.55+j*h+rise/2;
      f.box('steel',0x73828b,len/2,0,y,len,.12,.057,rise);
      if(o.clear)kit.face('pane',0xbad4d5,f.p(0,0,.55+j*h),f.p(len,0,.55+j*h+rise),
        f.p(len,0,.55+(j+1)*h+rise),f.p(0,0,.55+(j+1)*h));
      else f.box('flat',0x95a6aa,len/2,0,y+.054,len,.09,h-.054,rise);
    }
  }
}
