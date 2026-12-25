import type * as THREE from 'three';
import { Forecourt, type Height } from './estateCourtKit';
import { edge28, bend28, turn28, lip28, fences, apron95, magok, magokLeft, magokRight, park28, well28 } from './estateCornersPlan';

const metal=0x43403f,aluminium=0x999997,ivory=0xdddeda;
type Block=(x:number,z:number,r:number)=>boolean;

export function corner28(g:THREE.Group,H:Height,blocked:Block){
  const p=new Forecourt(park28.point,park28.angle,H);
  // Three paving columns on the west leg continue along the return.
  // The other 14 start exactly at the horizontal HD road edge. Reuse
  // the same knots on each course to avoid cracks on this steep bend.
  const cut=(turn28+4.14)/(10.68+4.14);
  for(let i=1;i<edge28.length;i++){
    const [a,b,c]=edge28[i-1],[e,f,h]=edge28[i],north=a<=bend28;
    const N=Math.ceil((a-e)/.76),M=north?17:3;
    for(let j=0;j<N;j++)for(let k=0;k<M;k++){
      const pt=(q:number,t:number)=>{
        const w=(j+q)/N,col=k+t;
        const v=north?(col<=3?cut*col/3:cut+(1-cut)*(col-3)/14):col/3;
        const x=(1-v)*(b+(f-b)*w)+v*(north?10.68:c+(h-c)*w);
        return p.ground(x,a+w*(e-a)-lip28(x),.268);
      };
      const r=pt(0,0),s=pt(0,1),t=pt(1,1),u=pt(1,0);
      p.face('pavers',0x959495,r,s,t,u,1,-1,.221*k,.271*j);
      const skirt=(a:typeof r,b:typeof r)=>{
        p.face('stone',0xb4b0ab,a,[a[0],a[1]-.38,a[2]],[b[0],b[1]-.38,b[2]],b);
      };
      if(k===M-1)skirt(s,t);
      if(a===bend28&&!j&&k>=3)skirt(r,s);
      if(k===0)skirt(u,r);
      if(i===edge28.length-1&&j===N-1)skirt(t,u);
    }
  }
  for(let i=0;i<7;i++)for(let k=0;k<2;k++){
    const u=4.43+i*.81;
    p.strip('paint',0xd6af46,u,u+.29,-15.67+k*.75,-14.91+k*.75,.281);
  }
  p.finish(g,'asterium-entrance',true,true);
  // Independent vertical staves, cross bracing, cap and the top rail follow the grade.
  for(const [i,t]of fences.entries()){
    const s=new Forecourt(t.frame.point,t.frame.angle,H),N=Math.max(1,Math.round(t.b/2.03));
    const w=t.b/N;
    for(let j=0;j<N;j++){
      const a=j*w,b=a+w,u=(a+b)/2;
      if(blocked(...t.frame.point(u,0),.17))continue;
      const y=s.height(a,0),rise=s.height(b,0)-y,mid=y+rise*.5;
      for(const x of j?[b]:[a,b]){
        s.box('metal',metal,x,s.height(x,0)+.873,0,.059,1.415,.061);
        s.box('metal',0x504b48,x,s.height(x,0)+1.58,0,.088,.04,.088);
      }
      for(const h of [.369,1.514])s.box('metal',metal,u,mid+h,0,w,.037,.046,rise);
      const count=Math.max(3,Math.round(w/.125));
      for(let k=1;k<count;k++){
        const x=a+w*k/count;
        s.box('metal',metal,x,s.height(x,0)+.94,0,.016,1.151,.012);
      }
      for(const t of [-1,1]){
        s.tube('metal',metal,s.ground(u,0,1.021),s.ground(u+t*w/2,0,1.498),.012,5);
      }
      if(i===5&&j===0){
        s.box('paint',0xeeece5,u,mid+1.01,.05,1.51,.585,.025);
        s.panel('access',0x9a2937,u,mid+1.02,.068,1.31,.239,0,5);
      }
    }
    s.finish(g,'asterium-fence');
  }
  const m=new Forecourt(well28.point,well28.angle,H);
  const y=m.height(0,-.78,.12);
  // Seat the plinth into the low corner of the slope, keep the louvre head level.
  const base=Math.min(...[-1.23,1.23].flatMap(u=>[-1.67,.02].map(d=>m.height(u,d,-.06))));
  const top=y+1.228;
  m.box('metal',0x2b3031,0,(top+base)/2,-.826,2.445,top-base,1.68);
  for(let i=0;i<11;i++)m.box('metal',0x464748,0,y+.218+i*.085,.066,2.392,.044,.118,0,0);
  for(const u of [-1.14,0,1.14])m.box('metal',metal,u,y+.686,.08,.06,1.24,.1);
  m.box('metal',0x676767,0,y+1.247,-.78,2.568,.123,1.93);
  m.finish(g,'asterium-grille');
  const [x,z]=park28.point(-2.31,-9.34),h=H(x,z);
  const m1=new Forecourt(park28.point,park28.angle,H);
  m1.box('metal',0xb34728,-2.31,h+1.58,-9.34,.076,3.33,.078);
  // A shallow traffic mirror with an orange rolled rim.
  for(const [d,r,c]of [[-9.334,.425,0xbc4937],[-9.279,.38,0x98a6b1]]){
    m1.tube('metal',c,[-2.31+park28.x,h+2.93,d+park28.z],[-2.31+park28.x,h+2.93,d+park28.z+.051],r,24);
    for(let j=0;j<24;j++){
      const t=j*Math.PI/12,pt=(t:number,R:number)=>m1.point(-2.31+Math.cos(t)*R,h+2.93+Math.sin(t)*R,d+.051);
      m1.face('metal',c,pt(t,r),pt(t+Math.PI/12,r),pt(t+Math.PI/12,.012),pt(t,.012));
    }
  }
  const roof=m1.height(1.425,-14.465,2.81);
  for(const u of [-.47,3.32])for(const d of [-15.71,-13.22]){
    const foot=m1.height(u,d,-.055);
    m1.box('metal',metal,u,(foot+roof)/2,d,.118,roof-foot,.118);
  }
  m1.box('metal',0x575552,1.425,roof,-14.465,4.14,.21,2.85);
  for(let j=0;j<6;j++)m1.box('metal',metal,1.425,m1.height(1.425,-13.24,.36+j*.177),-13.24,3.67,.144,.074);
  m1.box('metal',metal,8.4,m1.height(8.4,-10.46,.675),-10.46,.119,.86,.119);
  m1.box('paint',ivory,8.4,m1.height(8.4,-10.46,.89),-10.46,.123,.094,.123);
  m1.finish(g,'asterium-mirror');
}

export function gate95(g:THREE.Group,H:Height){
  const s=new Forecourt(magok.point,magok.angle,H),v=s.panel.bind(s);
  const L=magokLeft,R=magokRight,a=(L+R)/2,d=-11.68;
  // At this gate the HD road ends at a former construction site. Keep the
  // surveyed road and footway and seat the apron on their common edge.
  // The screened parking recess stops short of the foundation of 1710.
  for(let i=1;i<apron95.length;i++){
    const [a,h]=apron95[i-1],[b,k]=apron95[i];
    const M=Math.ceil((b-a)/1.15);
    for(let j=0;j<M;j++){
      const point=(t:number,row:number)=>{
        const f=(j+t)/M,x=a+(b-a)*f;
        return s.ground(x,row? -7.06-(row-1)*1.026:h+(k-h)*f,.107);
      };
      for(let r=0;r<=10;r++)s.face('pavers',0x656c75,point(0,r),point(1,r),point(1,r+1),point(0,r+1),1,-1,.211*j,.124*r);
    }
  }
  for(let j=0;j<15;j++){
    const x=-1.14+1.044*j,z=-6.17+Math.min(12,x)*.019;
    s.strip('paint',0xe6e3db,x,x+.468,z,z+3.72,.118);
  }
  for(const u of [.64,5.16,5.45,10.38])s.strip('paint',ivory,u,u+.096,-16.79,-7.42,.119);
  for(let j=0;j<36;j++){
    const u=-5.94+j*.56;
    s.strip('paint',j%2?0xe3ad36:0x363635,u,u+.56,-7.48,-7.1,.124,.118);
  }
  for(const [u,sg]of [[2.76,1],[8.13,-1]]){
    s.strip('paint',ivory,u-.077,u+.077,-12.44,-9.11,.128);
    for(let k=0;k<8;k++){
      const h=.46-.05*k,z=-10.8+sg*(1.707-.11*k);
      s.strip('paint',ivory,u-h,u+h,z-.068,z+.068,.129);
    }
  }
  // The HD ground has a -3 depth bias. At an oblique angle it hid the
  // first half of the crosswalk. Match that bias without raising the paint.
  s.finish(g,'magok17-apron',true,true);
  const y=s.height(a,d),dark=0x3b3a3b;
  for(const [u,sign] of [[L,1],[R,-1]]){
    const foot=s.height(u,d,-.38),rise=y+6.73-foot;
    s.box('stone',0xa3a1a2,u+sign*.264,foot+rise/2,d,1.035,rise,1.368,0,sign*.54);
    s.box('metal',dark,u-sign*.217,foot+rise/2,d+.69,.221,rise,.062,0,sign*.54);
    for(const h of [1.669,3.303,4.927])s.box('metal',0x918b84,u+sign*h*.077,foot+h,d+.686,.944,.013,.018);
  }
  s.box('stone',0xb4b5b5,a,y+6.057,d,R-L-.12,1.42,1.394);
  s.box('metal',0x232428,a,y+6.918,d,R-L+.24,.529,1.5);
  s.box('metal',dark,a,y+5.366,d,R-L-.72,.079,1.452);
  v('access',0xf6f7f4,L+2.41,y+6.92,d+.774,4.335,.397,0,0);
  const u=5.35,p=-17.48,h=s.height(u,p);
  s.box('metal',0x393838,u,h+2.08,p,12.05,4.9,1.3);
  s.box('paint',0x202125,u,h+1.771,p+.658,10.51,3.49,.063);
  for(const side of [-1,1])s.box('stone',0xbab2a8,u+side*5.012,h+1.793,p+.757,.439,3.91,.62);
  s.box('stone',0xc7bfb1,u,h+3.72,p+.767,10.53,.434,.67);
  s.box('metal',0x393736,u,h+3.311,p+.767,9.64,.403,.143);
  for(const [j,t] of [[1,-3.4],[2,3.4],[3,0]])v('access',ivory,u+t,h+3.316,p+.853,j===3?.182:.433,.194,0,j);
  for(const t of [-4.705,-.185,4.697]){
    s.box('metal',0x494745,u+t,h+.55,p+.831,.171,1.31,.23);
    s.box('paint',0xb9bcb6,u+t,h+1.02,p+.952,.177,.186,.011);
  }
  for(const t of [-2.39,2.24]){
    s.box('metal',0x475f86,u+t,h+.719,p+.971,4.53,.201,.088);
    for(let j=0;j<8;j++)s.box('paint',ivory,u+t-1.89+j*.536,h+.793,p+1.021,.341,.039,.009);
  }
  s.finish(g,'magok17-portal');
}
