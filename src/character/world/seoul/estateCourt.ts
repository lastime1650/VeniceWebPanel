// Residential street architecture. The local x-axis runs along each frontage,
// y is the project datum and positive local z points towards the viewer.
// No image from a site survey is shipped. Granite uses the existing CC0 pack.
import * as THREE from 'three';
import { corner28, gate95 } from './estateCorners';
import { retaining } from './miseongPlan';
import { placeCourt } from './courtModels';
import { shopLine } from './jangseungPlan';
import { jangseungShop, jangseungApron } from './jangseungCourt';
import { ricenzCanopy, ricenzPaving } from './ricenzCourt';
import { estateFrontage } from './estateFrontage';
import { Forecourt, Surface, type Height, type P, type Layer } from './estateCourtKit';
import { gateBearing, gatePoint, screens, walkStrip, foreonBearing, foreonPt, metroBearing, metroPt, metroFlare, metroLip, type PointXZ } from './estateCourtPlan';


const stone=0x373336,limestone=0xe5ded0,bronze=0x9f8973,steel=0x899099;
function gate(g:THREE.Group,H:Height) {
  const s=new Surface(...gatePoint(0,0),gateBearing);
  const b=s.box.bind(s),v=s.panel.bind(s);
  const y=(u:number,d:number)=>H(...gatePoint(u,d));
  const h=y(12,0)+.12;
  const p=(u:number,d:number,a:number):P=>s.point(u,y(u,d)+a,d);
  // Pedestrian aprons meet the road-side strips at exactly d=2, with the
  // 16 cm step only along the flanks of the vehicle access.
  function slab(a:number,e:number,start:number,end:number,dy:number,c:number,layer:Layer){
    const n=Math.ceil((end-start)/1.72);
    for(let i=0;i<n;i++){
      const f=start+(end-start)*i/n,t=start+(end-start)*(i+1)/n;
      s.face(layer,c,p(a,t,dy),p(e,t,dy),p(e,f,dy),p(a,f,dy),.985-.008*(i%3));
    }
  }
  function edge(u:number,start:number,end:number,direction:number){
    for(let j=start;j<end;j+=1.5){
      const f=Math.min(end,j+1.5);
      if(direction>0)s.face('paving',0x9a938c,p(u,f,.06),p(u,j,.06),p(u,j,.26),p(u,f,.26));
      else s.face('paving',0x9a938c,p(u,j,.06),p(u,f,.06),p(u,f,.26),p(u,j,.26));
    }
  }
  for(const [a,e]of [[-.23,9.25],[17.3,22.87]]){
    slab(a,e,-10.4,2,.26,0xb5b1ac,'paving');
    slab(a+.19,a+.33,-10.4,2,.273,0x817b72,'paint');
    slab(e-.33,e-.19,-10.4,2,.273,0x817b72,'paint');
    edge(a,-10.4,2,-1);edge(e,-10.4,2,1);
  }
  slab(9.25,17.3,-17.45,2,.10,0x4c4b4c,'stone');
  slab(9.25,17.3,-17.45,-6.3,.115,0x2d2d30,'stone');
  for(const u of [9.43,16.97])slab(u,u+.10,-17.45,2,.128,0xcac6b8,'paint');
  // The west limestone wing, bronze reveals, oxide-black granite cap and
  // east gatehouse. The two centre supports flare at the lintel.
  b('stone',stone,-5.67,h+3.22,-.12,.65,7.12,7.18);
  b('stone',stone,27.78,h+3.12,-.14,.79,7.0,7.32);
  b('paving',limestone,-2.68,h+2.94,-1.66,5.42,6.38,3.84);
  for(const u of [-5.21,-3.51,-1.8,-.06])b('metal',0x8b8079,u,h+3.1,.269,.044,6.19,.044);
  for(const i of [1.02,2.15,3.28,4.41,5.54])b('paint',0xb9b2aa,-2.68,h+i,.266,5.34,.026,.026);
  // A small return is visible from the eastern camera behind the pedestrian opening.
  b('stone',stone,25,h+2.98,-1.63,4.99,6.59,4.08);
  b('paving',limestone,25,h+5.11,.44,4.84,1.84,.17);
  b('stone',stone,11.06,h+6.375,-1.68,33.61,.648,4.18);
  b('metal',0x584f49,11.06,h+6.714,-1.68,33.69,.061,4.25);
  b('metal',bronze,11.12,h+5.996,-1.62,33.23,.154,4.18);
  for(let i=0;i<12;i++){
    const d=.27-i*.342;
    b('paint',i%3?0xb7a18a:0xc4b4a1,11.03,h+5.841,d,33.16,.16,.292);
    b('metal',0x776858,11.03,h+5.75,d+.118,33.17,.07,.049);
  }
  for(const u of [8.99,17.12]){
    b('paint',0xc2ad97,u-.25,h+2.73,-1.91,.52,6.13,4.0,0,-.49);
    for(const side of [-1,1])b('metal',bronze,u-.25+side*.273,h+2.74,-1.91,.046,6.12,4.04,0,-.49);
    for(const j of [0,1,2])b('metal',0xa6947b,u-.25+(j-1)*.136,h+2.73,.111,.025,6.13,.052,0,-.49);
  }
  b('paving',limestone,13.05,h+5.41,-2.32,8.01,.54,1.4);
  b('metal',0xaeb1ad,13.03,h+4.94,-2.41,8.07,.34,.5);
  v('sign',0x5c615c,11.04,h+4.92,-2.137,.68,.26,0,5);
  v('sign',0x5c615c,14.95,h+4.92,-2.137,.92,.26,0,6);
  // Glazed booth. Its local front is forward of the two centre piers.
  b('stone',0x423e3d,25.14,h+.61,1.41,4.78,1.64,2.85);
  b('tint',0x364d57,25.13,h+2.62,1.52,4.67,2.57,2.51);
  b('metal',0x56534f,25.14,h+3.97,1.42,4.89,.171,2.99);
  for(const u of [22.76,23.97,25.21,26.45,27.54])b('metal',0x9c958c,u,h+2.39,2.8,.065,3.09,.117);
  for(const i of [1.21,1.41,2.58,3.86])b('metal',0x918b84,25.11,h+i,2.789,4.86,.084,.08);
  for(const d of [.46,1.53,2.65])b('metal',0x918b84,22.73,h+2.44,d,.09,2.96,.07);
  for(let j=0;j<17;j++)b('metal',0x677369,25.11,h+1.61+j*.054,2.782,4.66,.017,.017);
  const markY=h+3.33;
  v('sign',0x252222,-2.58,markY+.24,.304,1.37,.441,0,0);
  v('sign',0x252222,-2.58,markY-.24,.304,1.84,.461,0,1);
  // The GATE inscription and vertical accents sit on the *front* return.
  b('stone',0x302e30,27.06,h+3.13,3.17,1.963,6.99,.78);
  v('sign',0xeae9e6,27.06,h+6.19,3.577,1.74,.327,0,2);
  for(const [i,c]of [0x008cb5,0xe8e9de,0x0077ae].entries())
    b('metal',c,26.84+i*.22,h+3.774,3.596,.2,.831,.062,0,-.04);
  v('sign',0xf6f5f1,27.06,h+3.033,3.584,1.31,.304,0,3);
  v('sign',0xfcf9e7,27.06,h+2.656,3.584,.872,.305,0,4);
  // Narrow roof over the ramp recedes between the two wings. There is no
  // information about the underground plan. Stop at the shadowed return.
  const glass=0x354146;
  for(const u of [9.29,17.1]){
    b('stone',0x6e685f,u,h+.04,-10.09,.28,1.16,14.64);
    b('tint',glass,u,h+1.83,-10.18,.17,3.31,14.64);
  }
  for(let i=0;i<10;i++){
    const d=-3.49-1.47*i,high=h+4.01-i*.10;
    for(const u of [9.29,17.10])b('metal',0x282c2c,u,(h+high)/2,d,.185,high-h,.164);
    b('metal',0x8b8a83,13.19,high,d,8.17,.16,.23);
    b('tint',0x465055,13.19,high+.109,d,7.97,.1,1.48);
  }
  for(const u of [9.32,10.75,13.19,15.57,17.08]){
    const t=s.point(u,h,-10.14);
    s.axis(t[0],t[2],gateBearing+Math.PI/2);
    s.box('metal',0xc3beb3,0,h+3.71,0,14.46,u===9.32||u===17.08?.46:.19,.197,-.995);
    s.axis(...gatePoint(0,0),gateBearing);
  }
  b('paint',0x171b1c,13.14,h+1.23,-17.34,7.85,3.85,.14);
  b('metal',0xa69776,13.2,h+3.19,-3.68,2.35,.16,.11);
  // Two-way security island, detector pylons and striped barrier arms.
  b('paving',0xa7a49f,13.254,h+.07,-.602,.91,.25,4.72);
  for(let i=0;i<2;i++){
    const sign=i?1:-1;
    const post=13.25+sign*.28,d=i?-.86:.85;
    b('paint',0xd4d2cd,post,h+.789,d,.35,1.36,.45);
    b('tint',0x292d31,post,h+1.22,d+.24,.26,.39,.022);
    b('paint',0xe3dcd4,post+sign*1.62,h+.974,d,3.28,.106,.087);
    for(let n=0;n<8;n++)b('paint',0x853a32,post+sign*(.23+n*.41),h+.975,d+.049,.203,.088,.02);
    const q=post-sign*.02;
    b('paint',0xafaead,q,h+1.146,d-.85,.147,2.01,.197);
    b('metal',0x88847c,q,h+2.142,d-.85,.406,.216,.57);
    b('tint',0x222329,q,h+2.15,d-.545,.32,.138,.03);
  }
  for(const u of [.94,2.76,4.58,6.4,8.22,18.39,20.4,21.99]){
    const low=y(u,.87)+.26;
    b('metal',0x34373b,u,low+.408,.87,.109,.816,.11);
    b('paint',0xe1cd95,u,low+.654,.87,.117,.079,.119);
    b('metal',0x575756,u,low+.042,.87,.196,.088,.194);
  }
  s.finish(g,'estate-perla-gate');
}

// Back of the Arisu-ro sidewalk. Individual acrylic panels, front and back
// flanges, slots, weathered plinth and timber absorbers follow the survey.
// The distance and the number of visible courses set an approximate height.
type Block=(x:number,z:number,r:number)=>boolean;
function onbit(g:THREE.Group,x0:number,z0:number,size:number,H:Height,blocked:Block){
  const owns=(x:number,z:number)=>x>=x0&&x<x0+size&&z>=z0&&z<z0+size;
  const s=new Surface(0,0,0);
  const b=s.box.bind(s);
  const interpolate=(a:PointXZ,e:PointXZ,t:number):PointXZ=>[a[0]+t*(e[0]-a[0]),a[1]+t*(e[1]-a[1])];
  // Draw each ribbon on the same 5 m support plane used by the HD road.
  for(let i=1;i<walkStrip.length;i++){
    const {left:a,right:c}=walkStrip[i-1],{left:e,right:d}=walkStrip[i];
    if(!owns((a[0]+e[0]+c[0]+d[0])/4,(a[1]+e[1]+c[1]+d[1])/4))continue;
    const count=Math.ceil(Math.max(Math.hypot(a[0]-e[0],a[1]-e[1]),Math.hypot(c[0]-d[0],c[1]-d[1]))/1.2);
    const p=(u:number,t:number,dy=.26):P=>{
      const [x,z]=interpolate(interpolate(a,e,u),interpolate(c,d,u),t);
      return [x,H(x,z)+dy,z];
    };
    for(let j=0;j<count;j++){
      const u=j/count,v=(j+1)/count;
      const band=(lo:number,hi:number,k:Layer,col:number,dy=.26)=>
        s.face(k,col,p(u,lo,dy),p(v,lo,dy),p(v,hi,dy),p(u,hi,dy),1,-1,i/7);
      band(0,.034,'stone',0xc2c1bb);
      band(.034,.425,'paving',0xbf5963);
      band(.425,.449,'stone',0x989996);
      band(.449,.935,'paving',(j+i)%4?0xb7b6b0:0xb0afaa);
      band(.935,1,'paving',0x898782);
      s.face('stone',0xa6a49d,p(u,0,.047),p(v,0,.047),p(v,0),p(u,0));
      s.face('paving',0x89877d,p(v,1,-.07),p(u,1,-.07),p(u,1),p(v,1));
    }
  }
  s.finish(g,'estate-onbit-walk',true);
  for(let i=1;i<screens.length;i++){
    const [ax,az]=screens[i-1],[bx,bz]=screens[i];
    const x=(ax+bx)/2,z=(az+bz)/2;
    if(!owns(x,z))continue;
    const w=Math.hypot(bx-ax,bz-az);
    if(blocked(x,z,.29)||blocked(ax,az,.29)||blocked(bx,bz,.29))continue;
    const ya=H(ax,az),yb=H(bx,bz),rise=yb-ya,h=(ya+yb)*.5;
    const high=12.85,base=2.76;
    s.axis(x,z,Math.atan2(az-bz,bx-ax));
    b('paving',i%3===0?0x989287:0xaba496,0,h+.197,0,w+.022,1.047,.393,rise,0,i*.279);
    b('stone',0xa8a499,0,h+.727,0,w+.032,.127,.421,rise,0,i/3);
    b('wood',0x44342c,0,h+1.756,0,w+.02,1.947,.159,rise);
    const count=Math.round(w/.132);
    for(let q=0;q<count;q++){
      const k=(q+.5)/count-.5;
      b('wood',(q+i)%5===0?0x775647:0x684b3d,k*w,h+1.743+k*rise,.093,.060,1.925,.073);
    }
    if(i%10===4){
      // A pair of narrow rhombi on the lower absorber are visible in 12/43.
      for(const f of [.371,.275])for(const a of [-1,1])for(const k of [-1,1]){
        const u=a*f*.5;
        b('metal',0xb4a88e,u,h+1.783+k*f*.5,.14,f,.039,.023,-a*k*f);
      }
    }
    s.panel('screen',0xa9c9d7,0,h+(high+base)*.5,0,w,high-base,rise);
    function post(u:number,y:number){
      b('metal',0x9ca7b2,u,y+(high+.86)*.5,0,.119,high-.62,.327);
      for(const sign of [-1,1])b('metal',0xc7d0db,u,y+(high+.86)*.5,sign*.159,.232,high-.62,.048);
      b('metal',0x747e82,u,y+.814,0,.305,.075,.356);
      b('metal',0xc4c9c8,u,y+high+.147,0,.257,.07,.372);
    }
    post(-w*.5,ya);
    if(i===screens.length-1) post(w*.5,yb);
    for(let k=0;k<=10;k++){
      const y=h+base+(high-base)*k/10;
      b('metal',k%3?0x8e9599:steel,0,y,.009,w,.075,.094,rise);
      b('paint',0xd5d8d7,0,y+.049,.051,w,.026,.033,rise);
    }
  }
  s.finish(g,'estate-onbit');
}
// Kerbs and traffic lights at the approach are provided by estateApproach.
function eastEight(g:THREE.Group,H:Height){
  const s=new Forecourt(foreonPt,foreonBearing,H);
  const b=s.box.bind(s),v=s.panel.bind(s);
  const y=(u:number,d:number)=>s.height(u,d);
  const h=y(-19,-26)+.1,top=h+7.58;
  s.strip('stone',0x525458,-26.7,-16.8,-58.55,-26,.10);
  s.strip('stone',0x2c2c2f,-26.7,-16.8,-58.55,-51.18,.115);
  for(const [a,e] of [[-28.12,-26.7],[-16.8,-14.09]]){
    s.strip('paving',0xb6b4ae,a,e,-38,-26,.26);
    s.curb(a,-38,-26,-1);s.curb(e,-38,-26,1);
  }
  for(const u of [-18.81,-18.59])s.strip('paint',0xd3b35d,u,u+.115,-42.8,-26,.123);
  s.strip('paint',0xdedcd5,-23.21,-23.096,-44.3,-26,.123);
  s.strip('paint',0xbdbbb3,-26.65,-19.03,-28.3,-28.01,.123);
  for(const u of [-24.96,-21.04]){
    s.strip('paint',0xd6d7d1,u-.112,u+.112,-33.8,-30.04,.121);
    const a=u< -23?-1:1;
    s.strip('paint',0xd8d6d1,u-.09,u+.09,-30.15,-29.19,.125,a*.752);
    s.strip('paint',0xd8d6d1,u-.09,u+.09,-31.2,-30.01,.123,a*.82);
  }
  // Portal clad in large, pale rough-cut courses. A copper-colour soffit
  // wraps around the blue-green glazed booth at the northern pier.
  const light=0xd7d1c6,shadow=0x8e8376,frame=0x69584a;
  for(const [a,e] of [[-29.5,-28.14],[-9.51,-6.84]]){
    const m=(a+e)*.5;
    b('paving',light,m,top-4.57,-28.13,e-a,8.93,4.25);
    for(let i=0;i<10;i++)b('paint',0x9d9589,m,top-i*.76-.08,-25.983,e-a,.022,.047);
    for(const d of [-29.26,-27.92,-26.58])b('metal',0xa59d90,m,top-4.4,d,.036,8.71,.033);
  }
  b('paving',light,-18.19,top-.49,-28.12,22.76,.99,4.37);
  b('metal',0x857e74,-18.19,top+.048,-28.11,22.816,.085,4.435);
  for(let i=0;i<15;i++){
    const u=-29.37+1.49*i;
    b('paint',0xa0988e,u,top-.478,-25.913,.019,.952,.03);
  }
  for(let i=0;i<14;i++){
    b('metal',i%3?0x876749:0x977456,-18.86,top-1.048,-26.107-i*.30,18.69,.132,.286);
  }
  for(const u of [-27.7,-25.1,-22.3,-19.5,-16.6,-14.3])
    b('paint',0xe6ddce,u,top-1.121,-27.6,.244,.029,.248);
  v('sign',0x40362f,-25.81,top-.586,-25.871,3.93,.859,0,7);
  v('sign',0x504337,-21.98,top-.733,-25.870,3.41,.404,0,8);
  const low=y(-12.05,-26.07)+.22;
  const roof=top-1.07,height=roof-low;
  b('stone',0x737171,-11.72,low+.193,-28.25,4.72,.684,4.19);
  b('tint',0x2f5963,-11.73,low+height*.5,-28.35,4.54,height,4.058);
  for(let i=0;i<=5;i++){
    const u=-14.046+.924*i;
    b('metal',frame,u,low+height*.5,-26.264,.072,height,.186);
    b('metal',0xbaab92,u,low+height*.5,-26.155,.028,height,.047);
    const d=-26.26-.806*i;
    b('metal',frame,-14.067,low+height*.5,d,.107,height,.053);
  }
  for(const a of [.48,1.736,4.021]){
    b('metal',0x8e8576,-11.74,low+a,-26.225,4.716,.067,.196);
    b('metal',0x736e65,-14.073,low+a,-28.23,.126,.08,4.09);
  }
  // The entrance emblem has a raised brass edge and an open centre.
  // Model the curved strokes on spacers in front of the tinted screen.
  const stroke=(a:PointXZ,c:PointXZ,e:PointXZ,r:number)=>{
    const at=(i:number,v:number,z:number)=>{
      const t=i/8,w=1-t;
      const x=w*w*a[0]+2*t*w*c[0]+t*t*e[0],y=w*w*a[1]+2*t*w*c[1]+t*t*e[1];
      const dx=w*(c[0]-a[0])+t*(e[0]-c[0]),dy=w*(c[1]-a[1])+t*(e[1]-c[1]),l=Math.hypot(dx,dy);
      return s.point(-11.63+x-dy*v/l,low+3.967+y+dx*v/l,z);
    };
    for(let i=0;i<8;i++){
      const front=-25.986,back=-26.133;
      const l=at(i,-r,front),m=at(i+1,-r,front),n=at(i+1,r,front),p=at(i,r,front);
      s.face('metal',0xe0bc82,l,m,n,p);
      s.face('metal',0xab8151,l,at(i,-r,back),at(i+1,-r,back),m);
      s.face('metal',0xb38954,p,n,at(i+1,r,back),at(i,r,back));
    }
  };
  for(const dir of [-1,1]){
    const r=dir*.603;
    stroke([0,1.015],[r,.817],[r,.427],.061);
    stroke([r,.427],[r,0],[r,-.349],.063);
    stroke([r,-.349],[r,-.765],[0,-1.004],.06);
  }
  stroke([.018,-.935],[.018,-.283],[.018,.356],.092);
  stroke([.018,.356],[.035,.704],[.437,.823],.089);
  stroke([.018,-.305],[.055,.039],[.572,.145],.078);
  for(const [u,offset]of [[-27.41,.27],[-15.4,-.61]]){
    const a=y(u,-27.72)+.24;
    b('metal',0x35363a,u,a+2.594,-27.72,.089,5.28,.095);
    b('metal',0x534e48,u,a+5.23,-27.72,.37,.102,.196);
    b('metal',0x595550,u+offset*.5,a+3.2,-27.72,Math.abs(offset),.071,.105);
    b('paint',0x454340,u,a+.044,-27.72,.26,.092,.26);
  }
  const centre=-20.87,d=-51.71,f=y(centre,d)+.14;
  b('paving',0x958b7a,centre,f+4.72,d-1.62,12.39,1.12,4.3);
  b('metal',0x393534,centre,f+3.928,d-1.62,11.89,.731,4.3);
  for(const u of [-26.72,-15.04]){
    b('paving',0x857c70,u,f+2.229,d-3.03,.58,5.93,7.32);
    b('stone',0x333234,u+(u>centre?-.272:.272),f+1.52,d-3.08,.204,4.12,6.84);
  }
  b('paint',0x101012,centre,f+1.83,-58.5,11.35,4.34,.17);
  b('paint',0x333338,centre,f+3.61,-56.16,11.45,.19,5.07);
  for(const u of [-25.72,-23.45,-21.18,-18.91,-16.64])b('paint',0xb1a995,u,f+3.52,-54.43,.716,.11,.11);
  v('sign',0xd9d2c8,centre,f+4.77,d+.57,1.444,.79,0,10);
  for(const [i,u]of [-24.3,-21.02,-17.89].entries()){
    v('sign',0xe8e7e3,u,f+3.95,d+.603,1.041,.37,0,i<2?6:5);
    const p=u+1.097;
    b('metal',0x747d78,p,f+.584,d+.541,.199,1.477,.385);
    b('paint',0xe7e6df,u,f+1.008,d+.823,2.351,.09,.075);
    for(let k=-2;k<=2;k++)b('paint',0xb84139,u+k*.463,f+1.007,d+.867,.137,.086,.035);
  }
  s.finish(g,'estate-foreon-eight');
}

function metrob(g:THREE.Group,H:Height){
  const s=new Forecourt(metroPt,metroBearing,H);
  const b=s.box.bind(s);
  // The 101 / 102 connector owns the entrance piers, lettering, ceiling
  // and interior. Keep the underground portion closed at the shadow wall.
  s.strip('stone',0x26272b,.34,8.953,-5.42,.182,.10);
  s.strip('stone',0x514f50,.34,8.953,.182,metroLip,.109);
  s.strip('metal',0x67686c,.46,8.77,.12,.34,.121);
  for(let i=0;i<71;i++){
    const a=.474+i*.116;
    s.strip('paint',0x29292b,a,a+.054,.135,.324,.129);
  }
  const gold=0xf3ba1e,ink=0xf4f4ee;
  s.strip('paint',gold,4.53,4.668,.35,5.27,.124);
  s.strip('paint',ink,1.03,4.25,.4,.548,.125);
  s.strip('paint',ink,1.01,1.147,.4,4.61,.127);
  // Top view from the street reads left to right looking north (positive s).
  // Drawing letters on the slab preserves their orientation for overhead views.
  function marking(u:number,d:number,width:number,long:number,slot:number,c:number) {
    const a=u-long/2,e=u+long/2,r=d-width/2,t=d+width/2;
    s.face('sign',c,s.ground(a,r,.285),s.ground(a,t,.285),
      s.ground(e,t,.285),s.ground(e,r,.285),1,slot);
  }
  function drum(u:number,d:number,r:number,t:number,base:number,h:number,c:number){
    const y=s.height(u,d,.105)+base;
    const p=(i:number,r:number,y:number)=>s.point(u+r*Math.cos(i*Math.PI/10),y,d+r*Math.sin(i*Math.PI/10));
    for(let i=0;i<20;i++)s.face('paint',c,p(i,r,y),p(i,t,y+h),p(i+1,t,y+h),p(i+1,r,y));
    if(t>.012)b('paint',c,u,y+h-.01,d,t*1.42,.02,t*1.42);
  }
  // 113 and 114. The southern marker is a taper, the northern a drum.
  b('paint',0x7e3e31,.72,s.height(.72,.17,.143),.17,.39,.09,.39);
  drum(.72,.17,.17,.10,.08,.29,0xbc4327);
  drum(.72,.17,.10,.065,.37,.135,0xf4efea);
  drum(.72,.17,.065,.032,.505,.158,0xc74a29);
  drum(8.635,.173,.249,.246,0,.38,0xbb302a);
  drum(8.635,.173,.25,.254,.38,.109,ink);
  drum(8.635,.173,.248,.235,.489,.167,0xb4392b);
  drum(8.635,.173,.237,.01,.656,.027,0xc7473c);
  // The yellow boundary and wording are visible on both sides. Two
  // approaches fan out to a continuous kerb on Wangsan-ro 28-gil.
  for(const side of [-1,1]){
    const u=side<0?.34:8.953,start=side<0?-10.55:19.49;
    const along=(v:number)=>u+side*metroFlare(v);
    const centre=(u+start)/2;
    const at=(v:number,h:number)=>s.ground(along(v),v,h);
    for(let j=0;j<22;j++){
      const r=.17+(metroLip-.17)*j/22,t=.17+(metroLip-.17)*(j+1)/22;
      const front=(d:number,shift:number,h=.267)=>s.ground(along(d)+shift*side,d,h);
      const end=(d:number)=>s.ground(start,d,.267);
      const left=(d:number)=>side<0?end(d):front(d,0);
      const right=(d:number)=>side<0?front(d,0):end(d);
      s.face('paving',0xb0aaa0,left(t),right(t),right(r),left(r),1,-1,(j%5)*.18);
      const a=side<0?t:r,e=side<0?r:t;
      s.face('stone',0xb6b7b8,at(a,.061),at(e,.061),at(e,.267),at(a,.267));
      s.face('paint',0xaaa9a6,front(e,0,.273),front(e,.175,.273),front(a,.175,.273),front(a,0,.273));
      if(metroFlare(t)>.008 && metroFlare(r)>.002){
        const q=(d:number,dx:number)=>s.ground(u+side*dx,d,.109);
        s.face('stone',0x514f50,q(e,-.045),q(e,metroFlare(e)),q(a,metroFlare(a)),q(a,-.045));
      }
    }
    // The two emergency bays are a random ash-grey modular sett pattern.
    // The staggered joints break at the diagonal and stop at the apron kerb.
    const front=along(metroLip);
    const x0=Math.min(front,start),x1=Math.max(front,start);
    for(let k=0;k<11;k++){
      const a=x0+(x1-x0)*k/11,e=x0+(x1-x0)*(k+1)/11;
      const p=(x:number,h:number)=>s.ground(x,metroLip,h);
      s.face('stone',0xb7b7b5,p(a,.083),p(e,.083),p(e,.267),p(a,.267));
      s.strip('stone',0xaeaead,a,e,metroLip-.171,metroLip,.272);
    }
    const a=centre-4.86,e=centre+4.86;
    const colours=[0x999b9d,0x909398,0xaaadaf,0x7e8185,0xb0b1b2,0x999b9b,0x8e9091];
    for(let i=0;i<25;i++){
      const left=.414+i*.201;
      for(let j=0;j<27;j++){
        const offset=a-.141+j*.38-.19*(i%2),p=Math.max(offset,a-.116),q=Math.min(e+.1,offset+.375);
        if(q-p<.035)continue;
        const d=left+.197;
        if((p-along(d))*side<.21||(q-along(d))*side<.21)continue;
        const color=colours[Math.floor(70*Math.abs(Math.sin(36.24*i+j*5.124+.755*side)))%colours.length];
        s.strip('stone',color,p,q,left,d,.275);
      }
    }
    // Recessed covers, edge band and cross-pins seen in camera 113.
    for(const [du,v]of [[-2.77,4.872],[1.18,4.247]]){
      const u=centre+du;
      s.strip('metal',0x64605f,u-.342,u+.342,v-.302,v+.302,.278);
      s.strip('stone',0xa5a4a3,u-.322,u+.322,v-.286,v+.286,.279);
      for(const i of [-1,1])for(const j of [-1,1]){
        const w=u+i*.316;
        s.strip('metal',0x464142,w-.023,w+.023,v+.15*j-.032,v+.15*j+.031,.281);
      }
    }
    for(let k=0;k<14;k++){
      const x=a+k*.657;
      s.strip('paint',gold,x,x+.294,.58,1.17,.282,.31);
      s.strip('paint',gold,x+.22,x+.5,4.58,5.26,.283,.45);
    }
    for(const x of [a+.17,e-.66])for(let j=0;j<6;j++)
      s.strip('paint',gold,x,x+.477,1.17+j*.575,1.473+j*.575,.282,.215);
    marking(centre+.622,2.86,2.9,1.04,12,ink);
    marking(centre-.57,2.86,2.18,1.075,13,ink);
    // Fire engine stencil with cab, wheels, deck and ladder bars.
    const pc=(u:number,d:number,du:number,dv:number,c=gold)=>{
      const p=centre-2.85+u,q=2.86+d;
      s.strip('paint',c,p-du*.5,p+du*.5,q-dv*.5,q+dv*.5,.286);
    };
    pc(-.12,-.86,.731,.703);
    pc(-.12,.426,.731,1.677);
    pc(.303,.426,.072,1.676);
    for(let i=0;i<6;i++)pc(.37,-.336+i*.299,.08,.074);
    for(const d of [-.919,.56,.948]){
      for(let i=0;i<12;i++){
        const p=(t:number,r:number)=>s.ground(centre-3.238+Math.cos(t)*r,2.86+d+Math.sin(t)*r,.291);
        const t=i*Math.PI/6,u=t+Math.PI/6;
        s.face('paint',gold,p(t,.21),p(t,.067),p(u,.067),p(u,.21));
      }
    }
    marking(centre+2.90,2.86,1.81,1.86,10,ink);
    for(let i=0;i<42;i++){
      const v=(f:number,r:number)=>s.ground(centre+2.9+r*Math.sin(f),2.86+r*Math.cos(f),.292);
      const r=i*Math.PI/21,t=(i+1)*Math.PI/21;
      s.face('paint',gold,v(r,1.113),v(t,1.113),v(t,.973),v(r,.973));
    }
    s.strip('paint',gold,centre+3.576,centre+3.727,2.081,3.63,.299,-1.48);
    for(let i=0;i<46;i++){
      const x=a+.05+((i*3.379)%9.42),d=5.41+((i*1.143)%1.795);
      if((x-along(d))*side<.55)continue;
      s.strip('paint',i%3===0?0x707271:0xe3e2da,x,x+.22,d,d+.19,.277);
    }
  }
  for(let i=0;i<11;i++){
    const a=-.04+i*.868;
    s.strip('paint',ink,a,a+.426,5.361,metroLip-.25,.126);
  }
  s.finish(g,'estate-metrobl');
}
function miseong(g:THREE.Group,H:Height,blocked:Block){
  for(const {axis,L,stone} of retaining){
    const s=new Forecourt(axis.point,axis.angle,H);
    const N=Math.ceil(L/1.93),width=L/N;
    for(let j=0;j<N;j++){
      const a=j*width,b=a+width,u=a+width/2;
      if([a,u,b].some(t=>blocked(...axis.point(t,0),.23)))continue;
      const f=s.height(a,0),l=s.height(b,0),rise=l-f,y=(f+l)/2;
      const h=stone?2.36:3.23;
      s.box(stone?'rubble':'stone',stone?0x9c9284:0xb9b5aa,u,y+h*.5-.22,0,width+.006,h+.44,.33,rise);
      s.box('stone',0x918b80,u,y+h+.018,0,width-.004,.117,.38,rise);
      const colour=stone?0x5c9041:0x484544,cap=stone?1.38:1.14;
      for(const t of (j===0?[a,b]:[b])){
        const Y=s.height(t,0)+h+cap/2;
        s.box('metal',colour,t,Y,0,.069,cap,.064);
        s.box('metal',colour,t,Y+cap/2,0,.087,.068,.08);
      }
      if(stone){
        for(let i=1;i<12;i++){
          const x=a+i*width/12;
          s.box('metal',0x739359,x,s.height(x,0)+h+.709,0,.009,1.161,.012);
        }
        for(let i=0;i<7;i++)s.box('metal',colour,u,y+h+.157+i*.19,-.008,width,i===6?.027:.01,.014,rise);
      }else{
        for(let i=0;i<5;i++)s.box('metal',colour,u,y+h+.187+.205*i,0,width,.169,.057,rise);
      }
    }
    s.finish(g,stone?'miseong-fence':'miseong-retaining');
  }
}

export function estateCourts(g:THREE.Group,x0:number,z0:number,size:number,H:Height,blocked:Block){
  if(x0<= -18236&&x0+size> -18236&&z0<= -11171&&z0+size> -11171)corner28(g,H,blocked);
  if(x0<= -26266&&x0+size> -26266&&z0<= -6259&&z0+size> -6259)gate95(g,H);
  if(x0<= -17421&&x0+size> -17421&&z0<=3274&&z0+size>3274)miseong(g,H,blocked);
  if(x0<= -15413&&x0+size> -15413&&z0<= -313&&z0+size> -313){
    if(!placeCourt(g,'jangseung',H(...shopLine.point(26,.2))))jangseungShop(g,H);
    jangseungApron(g,H);
  }
  if(x0<= -2209&&x0+size> -2209&&z0<= -1181&&z0+size> -1181)ricenzPaving(g,H,blocked);
  if(x0<= -2193&&x0+size> -2193&&z0<= -1213&&z0+size> -1213)ricenzCanopy(g,H,blocked);
  if(x0< -10070&&x0+size> -10265&&z0< -192&&z0+size> -466)estateFrontage(g,x0,z0,size,H,blocked);
  if(x0<=2210&&x0+size>2210&&z0<= -2250&&z0+size> -2250){
    if(![[-28.82,-27],[-10,-27],[-15,-50],[-26,-50]].some(([u,d])=>blocked(...foreonPt(u,d),.73)))eastEight(g,H);
  }
  if(x0<= -6723&&x0+size> -6723&&z0<= -8254&&z0+size> -8254){
    if(![.79,8.6].some(u=>blocked(...metroPt(u,-2.7),.53)))metrob(g,H);
  }
  if(x0< -11138 && x0+size>= -11138 && z0<1366&&z0+size>=1366){
    if(![[-2,0],[9,0],[17.1,0],[25,1],[13.2,1]].some(([u,d])=>blocked(...gatePoint(u,d),1.1)))gate(g,H);
  }
  if(x0<5059&&x0+size>4892&&z0< -6608&&z0+size> -6778)onbit(g,x0,z0,size,H,blocked);
}
