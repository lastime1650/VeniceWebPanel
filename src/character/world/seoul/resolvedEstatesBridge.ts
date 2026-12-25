/** 인도교, 양방향 계단 및 고정 지지부. 기준면의 +u는 도로 북쪽, +offset은 서쪽이다.
 *  노면이 경사져 있어 차도 전 구간 표고에서 이격을 검사하고 계단마다 각각의 지면에 접지한다.
 *  가림부의 받침과 보행교 횡보 간격은 추정. 영구 부재 외의 차량·안내판은 재현하지 않는다. */
import type {BuildingFace} from './buildingFaces';
export type DeckBox = (u:number,y:number,offset:number,w:number,h:number,D:number,rgb:number,tilt?:number,roll?:number,yaw?:number)=>void;
export type Ground = (x:number,z:number)=>number;

const white=0xdce0df, light=0xbdc6c7, girder=0xc8ccca, flange=0x939995;
const metal=0x363e44, rail=0x31383e, glassEdge=0x93aeb2, granite=0x858487;
function support(box:DeckBox,u:number,d:number,grade:number,y:number,w:number) {
  const low=grade-.21,high=y-.316;
  if(high<=low)return;
  const shoe=w+.26;
  box(u,grade-.014,d,shoe,.447,shoe,granite);
  box(u,grade+.22,d,shoe-.046,.05,shoe-.046,flange);
  for(const side of [-1,1])for(const axis of [-1,1])
    box(u+side*(w*.5+.052),grade+.262,d+axis*w*.41,.059,.052,.059,metal);
  // 105·108번 양쪽에서 보이는 흰 콘크리트 기둥의 둥근 모서리
  for(const t of [.39,.69,1.])box(u,(high+low)*.5,d,t*w,high-low,w*(t===1?.398:t>.45?.826:1.),white);
  box(u,y-.516,d,w+.226,.284,w+.63,light);
  box(u,y-.343,d,w+.362,.172,w+.85,white);
}
function stair(box:DeckBox,u:number,d:number,sign:number,top:number,grade:number,postGrade:number,far=false) {
  const bottom=grade+.25, width=2.17;
  const ledge=far?1.551:sign>0?.772:2.823, split=far?9.39:7.88, across=.76, end=far?15.42:13.60;
  const pitch=(top-bottom)/(end-ledge-2*across);
  const rise=(split-ledge-across)*pitch;
  const middle=top-rise;
  const bar=(s:number,y:number,t:number,z:number,q:number,w:number,h:number,D:number,c:number)=>{
    const len=Math.hypot(t-s,z-y);
    box(u+sign*(s+t)/2,(y+z)*.5,d+q,len+w,h,D,c,0,Math.atan2((z-y)*sign,t-s));
  };
  const tread=(a:number,b:number,high:number,low:number,n:number)=>{
    const run=(b-a)/n,h=(high-low)/n;
    for(let i=0;i<n;i++){
      const m=u+sign*(a+run*(i+.5)),k=high-i*h;
      box(m,k-h*.5-.025,d,run+.012,h+.062,width-.045,white);
      box(m,k-.018,d,run+.021,.046,width-.09,i%2?0xbebcb5:0xcbc9c1);
      box(m+sign*(run*.5-.02),k-h*.5-.02,d,.058,Math.max(.02,h-.017),width-.09,0x843f39);
      box(m+sign*(run*.5-.03),k+.011,d,.052,.015,width-.14,0x8c8982);
    }
    for(const side of [-1,1]){
      const q=side*(width*.5-.056);
      bar(a,high-.207,b,low-.207,q,.052,.326,.159,white);
      bar(a,high-.373,b,low-.373,q,.052,.073,.183,light);
      bar(a,high+.013,b,low+.013,q,.055,.107,.112,white);
      bar(a,high+1.121,b,low+1.121,q,.05,.087,.1,rail);
      bar(a,high+.977,b,low+.977,q,.056,.016,.027,glassEdge);
      bar(a,high+.061,b,low+.061,q,.055,.029,.049,glassEdge);
      for(let i=0;i<=5;i++){
        const t=i/5,x=u+sign*(a+(b-a)*t), y=high+(low-high)*t;
        box(x,y+.541,d+q,.088,1.186,.109,metal);
        box(x,y+.093,d+q,.145,.125,.15,flange);
        box(x,y+1.134,d+q,.126,.086,.122,rail);
      }
    }
    for(const side of [-1,1])bar(a,high-.262,b,low-.262,side*.61,.042,.118,.184,girder);
  };
  stairEnd(box,u+sign*end,d,sign,bottom,width);
  tread(ledge,split-across,top,middle,Math.max(14,Math.round(rise/.163)));
  tread(split+across,end,middle,bottom,Math.max(14,Math.round((middle-bottom)/.163)));
  const m=u+sign*split;
  support(box,m,d,postGrade,middle,.56);
  box(m,middle-.186,d,2*across+.018,.372,width,girder);
  for(const side of [-1,1]) {
    box(m,middle-.172,d+side*(width/2-.04),across*2,.344,.146,white);
    box(m,middle+1.122,d+side*(width/2-.056),across*2,.084,.096,rail);
    box(m,middle+.077,d+side*(width/2-.056),across*2,.073,.067,glassEdge);
  }
}
function stairEnd(box:DeckBox,u:number,d:number,sign:number,step:number,width:number) {
  box(u-sign*.114,step-.266,d,.31,.782,width,granite);
  box(u+sign*.07,step-.082,d,.144,.16,width,light);
}
function lift(box:DeckBox,u:number,d:number,grade:number,y:number) {
  // 도로에서 서쪽에 보이는 승강기. 불투명 인스턴스는 정면 개구부를 가리지 않도록 골조와 단부를 분리한다.
  const floor=grade+.15, ceiling=y+2.68, span=ceiling-floor;
  box(u,floor-.157,d,3.59,.677,3.09,granite);
  box(u,ceiling+.06,d,3.53,.166,3.046,metal);
  box(u,ceiling+.151,d,3.24,.088,2.92,light);
  for(const side of [-1,1]) {
    for(const dx of [-1,0,1]){
      box(u+dx*1.706,floor+span*.5,d+side*1.478,.092,span,.107,metal);
      box(u+side*1.706,floor+span*.5,d+dx*1.478,.094,span,.08,metal);
    }
    box(u+side*1.626,floor+span*.5,d,.054,span,2.87,0x60818b);
    for(const y0 of [floor+.18,floor+2.32,floor+4.18,y-.115,y+2.27,ceiling-.067]){
      box(u,y0,d+side*1.466,3.5,.08,.112,metal);
      box(u+side*1.705,y0,d,.097,.08,2.896,metal);
    }
    for(const y0 of [floor+.842,floor+3.17,y+1.511])
      box(u+side*1.512,y0,d-1.385,.263,1.046,.056,glassEdge);
    box(u+side*.836,floor+1.18,d-1.369,.196,2.36,.181,flange);
    box(u+side*.383,floor+1.07,d-1.36,.732,2.142,.104,0x999d99);
  }
  box(u,floor+2.281,d-1.371,1.841,.223,.18,metal);
  box(u,floor+span*.5,d+1.41,3.35,span,.075,0x415a60);
  box(u,floor+span*.5,d+.64,1.86,span,.071,0x8e9fa3);
}
/** 6/105의 5.3m와 24/115/116 양면의 5.8m. 임시 표지와 반대편 차량은 제외. */
function heightDisc(draw:DeckBox,u:number,y:number,d:number,eight=false,north=false) {
  // 정면을 바라볼 때 우측은 동쪽(-offset), 반대편은 부착 깊이와 글자 방향을 같이 반전한다.
  const box:DeckBox=north?(s,z,r,w,h,D,c,t)=>draw(2*u-s,z,2*d-r,w,h,D,c,-(t??0)):draw;
  const dark=0x22272c,red=0xa92d2c;
  const line=(x0:number,y0:number,x1:number,y1:number,t:number,rgb=dark)=>{
    box(u-.056,y+(y0+y1)*.5,d-(x0+x1)*.5,.025,t,
      Math.hypot(x1-x0,y1-y0)+.007,rgb,Math.atan2(y0-y1,x0-x1));
  };
  box(u+.091,y,d,.204,.553,.449,metal);
  const strips=22;
  for(let i=0;i<strips;i++){
    const z=(i+.5)/strips-.5;
    box(u-.009,y+z,d,.047,1/strips+.002,2*Math.sqrt(.259-z*z),0xe1e1da);
  }
  const n=36;
  for(let i=0;i<n;i++){
    const t=i*Math.PI*2/n,v=t+Math.PI*2/n;
    line(.492*Math.cos(t),.492*Math.sin(t),.492*Math.cos(v),.492*Math.sin(v),.083,red);
  }
  for(const sign of [-1,1]){
    line(0,sign*.421,0,sign*.238,.035);
    for(const s of [-1,1])line(.083*s,sign*.292,0,sign*.223,.032);
  }
  for(const x of [-.309,.017]){
    for(const z of [.162,.019,-.139])line(x,z,x+.169,z,.035);
    line(x+.17,.015,x+.17,-.139,.036);
  }
  line(-.308,.164,-.308,.016,.036);
  line(.185,.164,.185,.016,.036);
  if(eight)line(.017,.164,.017,-.142,.036);
  line(-.071,-.106,-.071,-.145,.042);
  for(const x of [.239,.302,.365])line(x,-.024,x,-.142,.023);
  line(.239,-.024,.365,-.024,.024);
}
export function bridge(f:BuildingFace,box:DeckBox,top:number,ground:Ground|undefined,west:boolean) {
  const d0=west?17.9:15.85;
  const u=(west?87:78)+(west?44.26:-22.82);
  // 24/239°↔108/284°, 24/194°↔108/239°의 두 독립 시차쌍. 서측 기둥은 동측보다 남쪽 7.88m.
  const angle=west?0:Math.atan(.274),sn=Math.sin(angle),cs=Math.cos(angle);
  const axis=(d:number)=>u+(west?0:.274*(d0-d-12.53));
  const anchor=axis(0);
  const girderBox:DeckBox=(a,k,d,w,h,D,rgb,tilt,roll)=>{
    box(a-u+anchor*cs,k,d-anchor*sn,w,h,D,rgb,tilt,roll,angle);
  };
  const width=west?4.66:4.12;
  const grade=(a:number,p:number)=>ground?.(f.x+a*f.ux+p*f.nx,f.z+a*f.uz+p*f.nz)??(west?-4.91:2.87);
  // 양재대로84길 5.3m, 명일로 5.8m 한계고. 상판 아래의 보, 도장, 표지 하단이 모두 한계 위에 오도록 한다.
  let road=-Infinity;
  for(let s=-width/2;s<width/2+.01;s+=.48)
    for(let j=west?-8:-10.87;j<=(west?8:6.68);j+=.5)road=Math.max(road,grade(axis(d0-j)+s,d0-j)+.1);
  const y=Math.max(west?1.28:top+.024,road+(west?5.30:5.80)+.707);
  const end=(d0+(west?24.8:25.22))/cs;
  const skin=west?.361:.217;
  girderBox(u,y-skin*.5,end*.5-.34,width,skin,end+.683,white);
  girderBox(u,y-.012,end*.5,width-.136,.054,end-.045,0xb3b3af);
  for(const side of [-1,1]){
    const a=u+side*(width*.5-.268);
    girderBox(a,y-.417,end*.5,.337,.465,end-.045,girder);
    girderBox(a,y-.61,end*.5,.412,.092,end-.021,light);
    girderBox(u+side*(width*.5-.019),y-.154,end*.5,.067,.33,end,white);
    // 계단 접합부는 손스침을 끊는다. 105번 교량은 유리 가장자리와 가는 검은 난간이 연속해 있다.
    const gaps=west?[]:(side<0?[d0-8.715,d0+15.2,d0+24.]:[d0-8.715])
      .map(m=>(m-side*(width*.5-.117)*sn)/cs);
    let a0=.057;
    for(const endpoint of [...gaps,end+1.068]){
      const a1=endpoint-1.191;
      if(!west && a1>end) break;
      if(a1>a0) {
        const x=u+side*(width*.5-.117),len=a1-a0;
        const n=Math.max(1,Math.round(len/1.54));
        for(let i=0;i<=n;i++){
          const d=a0+(a1-a0)*i/n;
          girderBox(x,y+.539,d,.075,1.102,.077,metal);
          girderBox(x,y+.131,d,.143,.195,.141,metal);
        }
        for(const [up,size,c] of [[.125,.045,metal],[.968,.023,glassEdge],[1.103,.075,rail]])
          girderBox(x,y+up,(a0+a1)*.5,size,size,len,c);
      }
      a0=endpoint+1.126;
    }
  }
  const nc=Math.round(end/(west?3.32:2.21));
  for(let i=0;i<nc;i++){
    const d=(i+.5)*end/nc;
    girderBox(u,y-.414,d,width-.748,.25,.143,light);
    if(!west)girderBox(u,y-.541,d,width-.58,.043,.225,girder);
  }
  if(!west)for(let i=0;i<10;i++)girderBox(u+(i-4.5)*.321,y-.282,end*.5,.058,.144,end-.071,light);
  const piers=west?[16.94,-11.47]:[12.53,-16.03];
  for(const a of piers) {
    const d=d0-a,m=axis(d);
    support(box,m,d,grade(m,d),y,west?.854:1.02);
    girderBox(u,y-.57,d/cs,width-.625,.213,.923,white);
    box(m+.454,(y+grade(m,d))*.5,d-.447,.078,y-grade(m,d),.081,light);
  }
  if(west){
    heightDisc(box,u-width/2-.077,y-.126,d0-3.55);
    // 105번 서쪽의 녹화 언덕과 석재 교대가 만나는 면은 난간 바깥에서만 보인다.
    const low=grade(u,end)-.32, length=4.36;
    box(u,(low+y)/2,end-.775,5.1,y-low,3.76,0x686e61);
    for(let i=0;i<6;i++){
      const x=u+(i-2.5)*.942, upper=y-.41-(i%3)*.214;
      box(x,(low+upper)/2,end-2.549,.976,upper-low,.824,i%2?0x686663:0x817f78);
      box(x,upper-.014,end-2.529,1.013,.171,.957,0x526249);
    }
    box(u,y-.136,end-.25,width+.58,.286,length,0x727c61);
    // A short set of steps closes the terrain mismatch on the eastern planted terrace.
    for(let k=0;k<5;k++)box(u,top+(y-top)*(4.5-k)/5,-.15-.313*k,width-.16,(y-top)/5+.036,.335,light);
  }else{
    // 명일로 북측의 24·115번 시선과 남측 116번 000·329도. 부착점은 차로에 따라 다르다.
    for(const side of [-1,1]){
      const north=side>0,x=side*(width*.5+.078);
      const offset=(d0+(north?7.93:1.11)-x*sn)/cs;
      heightDisc(girderBox,u+x,y-.103,offset,true,north);
    }
    // 실측 기단과 상판의 고저차는 가려진 동측 굽도리 안쪽의 짧은 접합 단으로 이어 준다.
    if(y>top+.1) {
      const count=Math.ceil((y-top)/.147);
      for(let i=0;i<count;i++){
        const h=(y-top)*(count-i)/count;
        girderBox(u,top+h*.5-.013,-.591-.312*i,width-.19,h+.036,.34,light);
      }
    }
    const foot=d0-8.715;
    for(const sign of [-1,1])stair(box,u,foot,sign,y,grade(u+sign*13.6,foot),grade(u+sign*7.88,foot));
    const westU=u-7.88, westD=d0+15.2;
    stair(box,westU,westD,-1,y,grade(westU-15.42,westD),grade(westU-9.39,westD),true);
    const d=d0+24.,x=u-17.72;
    lift(box,x,d,grade(x,d),y);
    box(u-13.823,y-.128,d,4.993,.286,2.874,girder);
    for(const side of [-1,1]) {
      box(u-13.823,y+1.094,d+side*1.376,4.999,.071,.09,rail);
      for(let i=0;i<5;i++)box(u-11.456-1.187*i,y+.545,d+side*1.376,.086,1.107,.086,metal);
    }
    support(box,u-10.07,d+.15,grade(u-10.07,d+.15),y,.847);
    girderBox(u,y+1.107,end-.031,width-.11,.087,.08,rail);
    for(let i=-1;i<=1;i++)girderBox(u+i*1.134,y+.547,end-.031,.079,1.12,.081,metal);
  }
}
