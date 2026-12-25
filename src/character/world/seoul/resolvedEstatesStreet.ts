import type { Footprint, BuildingFace } from './buildingFaces';
import type { TitleMatch } from './naruteoBuildingFix';

type Box=(u:number,y:number,offset:number,width:number,height:number,depth:number,color:number,tilt?:number)=>void;
type Observation={ label?:number; walls:Record<number,number[]> };

// 거리뷰에서 읽을 수 있는 숫자만 한 면에 넣는다. 임시 가림막·광고·도로 위 차량은 제외한다.
const sites:Record<string,Record<number,Observation>>={
  '서울대벤처타운역 푸르지오':{
    307:{label:10,walls:{64:[10],41:[11,15],42:[17,19,23,25,27]}},
  },
  'e편한세상 답십리 아르테포레':{
    103:{walls:{65:[17,21],50:[0,2,18,20]}},
  },
  '영등포자이 디그니티':{
    102:{label:21,walls:{67:[21],42:[22,25,27]}},
    103:{label:23,walls:{66:[23],42:[30,32,33,35]}},
    104:{label:18,walls:{67:[18],42:[2,4,9,11,13]}},
  },
  '서울숲아이파크리버포레':{
    102:{walls:{68:[0,1],41:[6],43:[8]}},
    103:{walls:{68:[13,22,24,26],41:[33]}},
  },
  '인시그니아 반포':{
    101:{walls:{69:[8,13,16],42:[10,12]}},
    102:{walls:{69:[3,8,10,12],42:[16]}},
  },
  '힐스테이트 서울숲리버':{
    102:{walls:{70:[37]}},
    114:{label:2,walls:{70:[2],42:[0,1]}},
    115:{label:13,walls:{70:[13],42:[8,17]}},
  },
  '서울은평뉴타운 디에트르 더 퍼스트':{
    1402:{label:3,walls:{71:[3],58:[2]}},
    1403:{label:3,walls:{71:[3],58:[0]}},
    1408:{label:16,walls:{71:[16],58:[15]}},
  },
  '힐스테이트 청량리 메트로블':{
    101:{label:23,walls:{72:[23],73:[21],74:[20]}},
    102:{label:2,walls:{72:[2],73:[4,5]}},
  },
  '잠실래미안아이파크':{
    102:{label:2,walls:{80:[2],41:[0]}},
    103:{walls:{42:[9],43:[8]}},
    104:{label:2,walls:{80:[2],41:[0],42:[5]}},
    105:{walls:{69:[18,12],42:[14]}},
  },
  '반포르엘2차':{
    201:{walls:{79:[6],80:[9],41:[8],42:[7]}},
    203:{walls:{68:[17],41:[15]}},
  },
  '힐스테이트 남산':{
    101:{walls:{76:[1]}},
    102:{walls:{75:[3],76:[2]}},
  },
};

export function streetFace(plan:Footprint,title:TitleMatch):number|undefined {
  const row=sites[title.site]?.[title.dong];
  if (!row) return;
  if(title.site==='힐스테이트 청량리 메트로블'){
    // 113·114번 왕산로28길에서는 두 동의 저층 유리와 모서리까지 보인다.
    // 유리 안쪽의 단기 임대 광고와 인접 도로의 점포명을 전면 상호로 그리지 않는다.
    plan.front=plan.corner=null;
    const corner=title.dong===101?22:3;
    if(plan.faces[corner]?.length>2.4)plan.faces[corner].paint=-72;
  }
  for(const [kind,indices] of Object.entries(row.walls))
    for(const i of indices) if(plan.faces[i]?.length>=3.6) plan.faces[i].paint=-Number(kind);
  return !title.inferredNumber && row.label!==undefined && plan.faces[row.label]?.paint!==undefined ? row.label : -1;
}

const silver=0xa0a5a9, white=0xdadada, lead=0x474950, deep=0x23242a, masonry=0xa8a398;

// 상부 연결부의 실제 영문과 하부 출입 표기만 얇은 금속 글자로 분리한다.
// 35번 284°의 글자 높이·자간은 정면 기둥 사이 실측 폭과 비례, 서체와 부착 깊이는 추정.
function cutLetters(box:Box,word:string,y:number,d:number,u:number,h:number,pitch:number,rgb:number) {
  const strokes:Record<string,number[][]>={
    H:[[0,0,0,1],[0,.5,1,.5],[1,0,1,1]],
    I:[[.5,0,.5,1],[.14,0,.86,0],[.14,1,.86,1]],
    L:[[0,1,0,0],[0,0,1,0]],
    S:[[.99,.954,.142,.954],[.14,1,.058,.525],[.04,.528,.948,.471],[.95,.486,.872,.039],[.879,.038,0,.051]],
    T:[[0,1,1,1],[.5,1,.5,0]],
    A:[[0,0,.5,1],[.5,1,1,0],[.21,.39,.805,.39]],
    E:[[0,0,0,1],[0,1,1,1],[0,.5,.847,.5],[0,0,1,0]],
    P:[[0,0,0,1],[0,1,.796,1],[.796,1,.96,.855],[.96,.855,.96,.606],[.96,.606,.811,.474],[.811,.474,0,.474]],
    O:[[.108,.96,.892,.96],[.108,.04,.892,.04],[.1,.94,.1,.06],[.9,.94,.9,.06]],
    U:[[.04,1,.04,.16],[.96,1,.96,.16],[.04,.16,.206,.04],[.96,.16,.794,.04],[.182,.04,.818,.04]],
    N:[[0,0,0,1],[0,1,1,0],[1,0,1,1]],
    '2':[[0,1,1,1],[1,1,1,.51],[1,.51,0,.51],[0,.51,0,0],[0,0,1,0]],
    '4':[[.765,.004,.765,1],[.765,1,.064,.277],[.064,.277,1,.277]],
    ' ':[],
    G:[[1,.977,.196,.977],[.196,.977,.035,.809],[.035,.809,.035,.19],[.035,.19,.187,.025],[.187,.025,.96,.025],[.96,.025,.96,.432],[.96,.432,.575,.432]],
    R:[[0,0,0,1],[0,1,.794,1],[.794,1,.949,.851],[.949,.851,.949,.635],[.949,.635,.797,.49],[.797,.49,0,.49],[.519,.49,1,0]],
    D:[[0,0,0,1],[0,1,.716,1],[.716,1,.957,.792],[.957,.792,.957,.204],[.957,.204,.716,0],[.716,0,0,0]],
    '.':[[.48,.024,.52,.098]],
    '3':[[0,1,1,1],[1,1,1,0],[0,.493,1,.493],[0,0,1,0]],
    m:[[0,0,0,.551],[0,.55,1,.55],[.5,0,.5,.55],[1,0,1,.55]],
  };
  for(let i=0;i<word.length;i++)for(const [x0,y0,x1,y1]of strokes[word[i]]){
    const w=pitch*.696,z=d+pitch*(i+.5-word.length*.5)+w*((x0+x1)/2-.5);
    const a=Math.atan2(-h*(y1-y0),w*(x1-x0)),len=Math.hypot(w*(x1-x0),h*(y1-y0));
    box(u,y+(y0+y1-.999)*.5*h,z,.069,.116*h,len+.043*h,rgb,a);
  }
}
export function rampLegend(draw:(x:number,y:number,d:number,w:number,h:number,depth:number,c:number,tilt?:number,roll?:number)=>void,
    word:'OUT'|'IN'|'P'|'LA GRANDE'|'GATE 2'|'GATE 3'|'GATE 4',u:number,y:number,d:number,h:number,color:number,along= -1) {
  // +1 when u increases from left to right in the survey frame.
  cutLetters((v,k,r,w,H,D,c,t=0)=>draw(along*r,k,v,D,H,w,c,0,-along*t),word,y,u*along,d,h,h*.878,color);
}
function metrobLink(base:number,box:Box) {
  // 35번 284°, 273° 상향. 평면은 101동 20번째 면의 u와 바깥쪽 d를 사용한다.
  // 반대편 면까지 9.19~9.22m. 밝은 면 바로 아래 주차장 입구가 노출되며 내부는 보이지 않는다.
  const span=9.255,mid=4.60;
  for(const y of [5.84,9.36]) {
    box(5.42,base+y,mid,2.64,.284,span,lead);
    box(6.716,base+y+.163,mid,.167,.341,span,deep);
    for(let j=0;j<8;j++) {
      const d=.542+j*1.155;
      box(6.687,base+y+.783,d,.094,.864,1.142,j%3===0?0x56606a:0x454f57);
      box(6.748,base+y+.776,d-.573,.055,.986,.048,silver);
    }
    for(const u of [6.74,4.12]){
      box(u,base+y+1.234,mid,.063,.065,span,silver);
      for(let j=1;j<65;j++)box(u,base+y+1.545,j*.142,.017,.586,.022,lead);
      box(u,base+y+1.866,mid,.049,.047,span,lead);
    }
    for(const d of [2.26,4.61,6.94])box(5.37,base+y-.164,d,.514,.053,.42,silver);
  }
  // 출입구 바깥 직사각형과 보이는 측벽. 지하 통로를 가상으로 뚫지 않는다.
  for(const d of [.689,8.632])box(6.86,base+2.27,d,.769,4.54,.627,deep);
  box(6.86,base+4.761,4.66,.85,1.288,8.564,deep);
  box(6.385,base+4.53,4.66,1.835,.873,7.93,lead);
  for(const d of [2.42,4.64,6.86])box(7.294,base+4.744,d,.044,.805,.044,lead);
  cutLetters(box,'HILLSTATE',base+9.925,5.164,6.811,.572,.458,0xc2a87e);
  cutLetters(box,'OUT',base+4.76,2.913,7.317,.222,.18,0xd1d4d6);
  cutLetters(box,'IN',base+4.76,6.232,7.317,.222,.18,0xd1d4d6);
  cutLetters(box,'2.3m',base+4.76,4.66,7.317,.252,.16,0xd1d4d6);
  for(const s of [-1,1]){
    box(7.319,base+4.76+s*.184,4.66,.051,.019,.702,0xbac2c4);
    for(const edge of [-1,1])box(7.319,base+4.76+s*.221,4.66+.04*edge,.051,.022,.114,0xbac2c4,-s*edge*.707);
  }
  // 입구의 안쪽 리턴과 천장: 실측 동 사이에서만 어둡게 꺾고 도로쪽 진입면을 가리지 않는다.
  for(const side of [-1,1]){
    const d=4.66+side*3.708;
    box(4.216,base+2.203,d,4.694,4.078,.118,0x1d2227);
    for(let i=0;i<4;i++){
      const u=2.321+i*1.143;
      box(u,base+1.421,d-side*.079,.081,2.315,.04,0x41464c);
      box(u,base+.61,d-side*.093,.11,.225,.065,0xb8bfb8);
    }
    box(4.267,base+1.816,d-side*.075,4.392,.091,.045,0x454947);
  }
  box(2.135,base+2.202,4.66,.116,4.244,7.434,0x0c1016);
  // 지하 진입부를 따라 낮아지는 반사판·옆선. 평면이 확인되는 깊이 내에서만 보인다.
  for(const sign of [-1,1])for(let j=0;j<6;j++){
    const u=2.682+j*.573,d=4.66+sign*3.554;
    box(u,base+.514+j*.059,d,.586,.118,.157,j%2?0x99988f:0x23242a);
    box(u,base+1.633+j*.059,d,.541,.042,.051,0x51545a);
    if(j%2===0)box(u,base+2.122+j*.05,d,.232,.175,.081,0xb9bbb4);
  }
  box(4.49,base+4.062,4.66,4.772,.126,7.492,0x202226);
  for(let j=0;j<6;j++){
    const u=2.611+j*.697;
    box(u,base+.178,4.66,.721,.284,7.534,j<2?0x191c20:j<4?0x262929:0x353638);
  }
  for(let j=0;j<4;j++){
    const u=2.937+j*.96;
    box(u,base+3.955,4.66,.105,.119,7.26,0x353b43);
    const n=j===3?36:19;
    for(let i=0;i<n;i++){
      if(j===3 && i>=15&&i<21)continue;
      box(u+.058,base+3.915,1.178+6.943*(i+.5)/n,.064,.04,.059,j===3?0xd2d1bb:0x7a7d78);
    }
  }
}

export function streetTrim(f:BuildingFace,base:number,h:number,fh:number,box:Box) {
  const code=-(f.paint??0), L=f.length, mid=L*.5;
  if(code===80) {
    // 올림픽로의 청록색 모서리 유리와 격층 발코니, 반포르엘의 연속한 금속 기둥.
    const terrace=L<7, count=terrace?4:6;
    for(let j=0;j<=count;j++){
      const x=.052+(L-.104)*j/count;
      box(x,base+h*.5,.058,.07,h,.142,terrace?lead:silver);
    }
    for(let j=1;fh*j<h-.117;j++){
      const y=base+j*fh;
      box(mid,y,.079,L-.064,.131,.193,lead);
      if(!terrace || j%2!==0 || j*fh>h-1.52)continue;
      const u=L*.789, w=L*.282;
      box(u,y+.117,.338,w,.217,.721,lead);
      for(const s of [-1,1]){
        box(u+s*(w/2-.017),y+.765,.677,.042,1.09,.039,silver);
        box(u+s*(w/2-.017),y+1.31,.384,.043,.039,.606,lead);
      }
      box(u,y+1.31,.685,w,.043,.054,lead);
    }
    return true;
  }
  if(code<64 || code>76)return false;
  if(code===74){
    if (Math.abs(L-7.508)<.04 && f.nz<-.99 && Math.abs(f.x+6730.55)<.05) metrobLink(base,box);
    return true;
  }
  if (code===64 || code===65 || code===66 || code===67 || code===70 || code===71) {
    const toe=code===64?15.8:code===66 || code===67?20:code===70?14.5:code===71?6.75:8.1;
    if(h<=toe)return true;
    box(mid,base+toe,.067,L-.058,.101,.162,masonry);
    if(code===65 || code===67 || code===64) {
      const n=code===65?6:code===67?10:13;
      const w=code===67 && L>12 ? L*.674:L;
      for(let i=1;i<n;i++)box(i*w/n,base+(toe+h)*.5,.042,.059,h-toe-.058,.105,code===64?0x547272:silver);
    }
    if(code===66)box(L*.42,base+(toe+h)*.5,.084,.133,h-toe-.06,.195,white);
    return true;
  }
  if(code===72 || code===73) {
    const rise=18.472, n=Math.max(1,Math.round(L/1.61));
    const service=code===73 && L>10.72 && L<11.28;
    const north=service && L<11.;
    if(code===72||service){
      const start=code===72 || north?.057:L-1.631, end=code===72 || !north?L-.057:2.869;
      const bays=code===72?n:north?2:1,w=(end-start)/bays;
      // 113번 우측 1층 유리의 손잡이와 분할된 상인방, 114번 남쪽 꺾이는 유리면.
      for(let i=0;i<=bays;i++){
        const x=start+w*i;
        box(x,base+2.152,.079,.061,3.842,.175,0x222629);
        if(i===bays)continue;
        box(x+w/2,base+.301,.082,w,.075,.163,0x27292c);
        box(x+w/2,base+2.907,.074,w,.074,.154,0x222327);
        if(service && i===0){
          box(x+.159,base+1.446,.184,.038,.716,.061,0x9fa6a4);
          for(const y of [1.158,1.764])box(x+.159,base+y,.097,.03,.051,.158,lead);
        }
      }
    }
    if(service) {
      // 35·113번. 출입구를 바라볼 때 좌측의 짙은 서비스 출입문 셋과 우측 작은 사무 창.
      for(const x of north?[L-1.03,L-4.53]:[1.27,6.85,8.17]) {
        const w=north?1.26:.945, o=north?1.02:.07, height=north?1.11:2.27;
        for(const s of [-1,1])box(x+s*(w*.5+.023),base+o+height*.5,.029,.059,height,.095,0x191c21);
        box(x,base+o+height+.031,.042,w+.126,.071,.144,0x202329);
        if(north)box(x,base+o,.053,w+.127,.068,.161,lead);
        else {
          box(x,base+o+1.963,.049,.235,.064,.047,silver);
          box(x-.327,base+o+.996,.044,.035,.163,.071,silver);
        }
      }
      const x=north?L-3.17:2.482;
      for(const s of [-1,1]){
        box(x+s*.084,base+1.834,.075,.05,3.56,.088,0x303337);
        box(x+s*.084,base+1.967,.124,.112,.122,.098,0x997732);
      }
      for(const y of [3.61,3.68])box(north?mid+1.419:mid-.837,base+y,.063,L-(north?3.016:1.922),.029,.068,0x363635);
      for(const u of north?[5.114,5.108+1.93]:[3.072,5.882]){
        box(u,base+2.007,.058,.358,.435,.09,0xaaa7a2);
        box(u,base+2.123,.113,.276,.051,.043,0x53595a);
      }
      // 세대용 가스관과 수평 접합부, 관리실쪽 빗물받이.
      box(x+.185,base+1.749,.125,.179,.368,.137,0x73716a);
      box(x+.185,base+1.81,.21,.137,.101,.048,0x30343b);
      if(north){
        for(let i=0;i<4;i++)box(5.15+i*.397,base+3.063,.061,.153,.148,.161,0x383839);
        box(x+.294,base+1.193,.111,.23,.164,.139,0x303438);
      }
      for(const y of [5.154,8.541]){
        for(let i=0;i<21;i++)box(north?L-2.291:1.39,base+y+i*.113,.053,north?1.556:2.263,.048,.123,0x313539);
      }
    }
    for(let i=1;i<n;i++) {
      const x=L*i/n;
      if(service && (north?x>L-3.5:x<2.4)) continue;
      box(x,base+8.8,.062,.065,9.48,.15,lead);
    }
    for(const y of [4.31,7.67,11.16,14.52,16.21]){
      // 북쪽 패널의 글자 도형은 뒤 벽에 있어 맨 위 1층 띠만 비운다.
      const gap=north && y===4.31?3.843:0.;
      box(mid-gap*.5,base+y,.136,L-.045-gap,.42,.307,masonry);
      box(mid,base+y-.233,.176,L-.045,.061,.082,lead);
    }
    if(code===73){
      const width=service?L-(north?3.5:2.4):L;
      const off=service&&!north?2.4:0;
      for(let i=0;i<n*5;i++)box(off+(i+.5)*width/(5*n),base+11.75,.183,.023,.836,.033,lead);
      box(off+width*.5,base+12.168,.182,width,.035,.057,lead);
    }
    for(let y=rise;y<h;y+=fh)box(mid,base+y,.055,L-.06,.084,.127,white);
    return true;
  }
  if(code===69) {
    box(mid,base+5.341,.213,L-.042,.46,.458,lead);
    box(mid,base+5.061,.292,L-.042,.1,.602,masonry);
    for(const s of [-1,1])box(mid+s*(mid-.621),base+2.52,.182,.872,5.04,.388,deep);
  }
  const n=Math.max(1,Math.round(L/(code>=75?3.76:3.16))),w=L/n;
  const count=Math.min(22,Math.floor(h/fh));
  for(let j=0;j<n;j++){
    const x=(j+.5)*w;
    if(code>=75)box(j*w+.105,base+h*.5,.086,.206,h-.047,.198,white);
    for(let i=2;i<count;i++){
      const balcony=code===68?(j===Math.floor(n*.48)+i%2):(code>=75 && (j+i*2)%6===2);
      if(!balcony)continue;
      const y=base+i*fh, depth=code===68?.81:.282;
      box(x,y+.173,depth*.489,w*.871,.287,depth,code===68?masonry:white);
      for(const sign of [-1,1])box(x+sign*w*.411,y+.71,depth-.042,.052,1.033,.044,silver);
      box(x,y+1.236,depth-.042,w*.863,.052,.053,lead);
    }
  }
  if(code===75){
    box(.81*L,base+3.94,.355,6.97,.338,.729,lead);
    box(.81*L,base+1.9,.176,.339,3.8,.371,0x816860);
    for(const s of [-1,1])box(.81*L+s*3.378,base+1.90,.16,.23,3.80,.36,lead);
  }
  return true;
}

export const STREET_GLSL=`
        if(ec==80.) {
          bool terrace=vNum>.5;
          nb=terrace?4.:6.;cw=L/nb;bx=lu/cw;bi=floor(bx);fx=fract(bx);
          float rib=fBand(abs(fx-.5),.46,.508);
          float joint=max(fBand(abs(fy-.5),.462,.515),rib);
          over=frame;
          if(!terrace) {
            float pane=fBand(x,.179,.431);
            over=mix(warm*(1.-.22*stoneJoint*lineFade),frame,pane);
            over=mix(over,pearl,fBand(x,.096,.17));
            metalM=joint*pane;
            glassM=pane*(1.-joint);
          } else {
            float stair=fBand(fx,.047,.947)*fBand(fy,.764,.96);
            over=mix(frame,smoke*.487,stair);
            glassM=(1.-joint)*(1.-stair*.665);
            metalM=joint;
            plateCenter=vNum==104.?.659:.309;
            plateHeight=vNum==104.?28.874:28.755;
            plateW=3.049;plateH=1.523;
            float nameplate=fBand(abs(lu-plateCenter*L),-.04,plateW*.5)*fBand(abs(y-plateHeight),-.03,.691);
            over=mix(over,frame,nameplate);
            glassM*=1.-nameplate;metalM*=1.-nameplate;
          }
          rP=vec2(fx*cw,fy*fh);rS=vec3(cw,fh,4.1);rK=terrace?0.:-1.;
          reveal=terrace?.672:.303;
        } else if (ec==64. || ec==65. || ec==66. || ec==67. || ec==70. || ec==71.) {
          float toe=ec==64.?15.8:ec==66. || ec==67.?20.:ec==70.?14.5:ec==71.?6.75:8.1;
          float ribCount=ec==65.?6.:ec==67.?10.:13.;
          float ribWidth=ec==67. && L>12.?.674:1.;
          float rib=fBand(abs(fract(x*ribCount/ribWidth)-.5),.44,.522)*step(x,ribWidth);
          float panelSeam=fBand(fract(y/.936),.958,1.)*lineFade;
          over=pearl;
          if(y<toe) {
            over=ec==64.?mix(basalt,slabTile*.574,fBand(fract(lu/1.87),.1,.52)):
              ec==71.?basalt*1.29:slabTile*1.38;
          } else if(ec==64.) {
            over=mix(vec3(.104,.209,.225),vec3(.157,.236,.252),rib)*course;
          } else if(ec==65.) {
            over=mix(pearl,smoke,rib*.57);
            glassM=fBand(x,.161,.227)*fBand(fy,.161,.872);
          } else if(ec==67.) {
            over=mix(pearl,smoke,rib*.648);
          } else if(ec==66.) {
            over*=1.-.114*fBand(abs(x-.42),-.003,.014);
          } else if(ec==70.) {
            over=mix(vec3(.038,.042,.087),pearl,step(.219,x)*step(.5,vNum));
          } else if(ec==71.) {
            over=vNum==1408.?vec3(.079,.056,.067):mix(vec3(.163,.118,.118),pearl,step(.251,x));
          }
          over*=1.-.285*panelSeam;
          if(ec==64.) {
            plateCenter=.5;plateHeight=20.46;plateW=2.84;plateH=1.36;
          } else if(ec==70.) {
            plateCenter=vNum==114.?.47:.604;plateHeight=vNum==114.?25.8:19.7;plateW=3.12;plateH=1.73;
          } else if(ec==71.) {
            plateCenter=vNum==1408.?.30:.564;plateHeight=vNum==1408.?17.4:12.1;plateW=3.84;plateH=1.541;
          } else if(ec==66. || ec==67.) {
            float u=vNum==103.?.744:vNum==104.?.862:.53;
            float center=vNum==103.?24.18:24.85;
            float id=floor(vNum+.5);
            // 양산로의 세로쓰기. 숫자 자체는 수직으로 세우고 행만 아래로 진행한다.
            float cell=floor((center+2.226-y)/1.484);
            if(cell>=0. && cell<3.) {
              float digit=mod(floor(id/pow(10.,2.-cell)+.001),10.);
              fBox=vec2(1.087,1.361);
              vec2 glyph=vec2((lu-L*u)/1.087,(y-(center+(1.-cell)*1.484))/1.361)+.5;
              float letter=fDigits(glyph,digit,1.);
              over=mix(over,vec3(.024,.031,.049),letter);
              overM=max(overM,letter);
            }
          }
        } else if (ec>=72. && ec<=74. && y<18.55) {
          nb=max(1.,floor(L/1.61+.5));
          cw=L/nb; bx=lu/cw; bi=floor(bx); fx=fract(bx);
          float lip=ec==72.?16.22:15.72;
          over=basalt*.735;
          bool service=ec==73. && L>10.72 && L<11.28;
          bool admin=service && L<11.;
          if(y<4.13) {
            float steelDoor=fBand(fx,.198,.826)*fBand(y,.164,2.69);
            if(service) {
              float range=admin?min(abs(lu-L+1.03),abs(lu-L+4.53)):
                        min(abs(lu-1.27),min(abs(lu-6.85),abs(lu-8.17)));
              float join= fBand(abs(fract(lu/.936)-.5),.491,.503)*lineFade;
              over=basalt*.351*(1.-.321*join);
              if(admin) {
                steelDoor=fBand(range,-.08,.63)*fBand(y,1.02,2.13);
                over=mix(over,vec3(.013,.031,.041),steelDoor);
                glassM=steelDoor*.319;
                steelDoor=0.;
              } else steelDoor=fBand(range,-.08,.472)*fBand(y,.07,2.34);
              if(!admin && y>2.41) {
                fBox=vec2(.89,.369);
                float tag=fText(vec2((lu-1.27)/fBox.x,(y-2.819)/fBox.y)+.5,119.);
                over=mix(over,pearl,tag);
              }
            }
            over=mix(over,smoke*.43,steelDoor);
            metalM=steelDoor;
            bool outerGlass=ec==72. || (service && (admin?lu<2.869:lu>L-1.631));
            if(outerGlass) {
              float startX=ec==72.||admin?.057:L-1.631, endX=ec==72.||!admin?L-.057:2.869;
              float stairBays=ec==72.?nb:admin?2.:1.;
              float cwStore=(endX-startX)/stairBays;
              float storeU=fract((lu-startX)/cwStore);
              float pane=fBand(storeU,.021,.979)*fBand(y,.35,4.09)*(1.-fBand(abs(y-2.907),-.005,.041));
              over=mix(vec3(.023,.027,.032),vec3(.039,.068,.065),pane);
              glassM=.796*pane;shopM=.454*pane;metalM=(1.-pane)*.686;
              rP=vec2(storeU*cwStore,y);rS=vec3(cwStore,4.09,6.57);rK=2.;
              reveal=.577+.263*fBand(storeU,.097,.909);
            }
          } else if(admin && lu>L-3.88 && y<4.94) {
            over=slabTile*1.43;
            fBox=vec2(3.615,.769);
            vec2 namePos=vec2((lu-L+1.94)/fBox.x,(y-4.464)/fBox.y)+.5;
            over=mix(over,basalt,fText(namePos+vec2(.006,.043),118.)*.758);
            over=mix(over,vec3(.013,.012,.017),fText(namePos,118.));
          } else if(y>lip) {
            over=slabTile*1.27;
            if(ec==72.){
              plateCenter=vNum==101.?.21:.892;plateHeight=17.456;plateW=3.148;plateH=1.558;
            }
          } else {
            fi=floor((y-4.23)/3.49); fy=fract((y-4.23)/3.49);
            float brim=fBand(fy,.0,.197);
            float gap=fBand(fx,.049,.957);
            float slats=fBand(fract(y/.118),.51,1.)*lineFade;
            over=mix(frame,slabTile*1.27,brim);
            bool endBay=service?(admin?lu>L-3.42:lu<2.411):ec==73. && (bi==0. || bi==nb-1.);
            if(endBay && fy>.2)over=frame*(1.+slats);
            if(!endBay){
              float pane=gap*fBand(fy,.221,.944);
              float tint=.715+.161*fy+.143*fHash(vec3(bi,fi,seed));
              over=mix(over,vec3(.041,.097,.142)*tint,pane);
              glassM=.697*pane;
            }
            reveal=y>11.16?.492:.708;
            depthM=.129;rP=vec2(fx*cw,fy*3.49);rS=vec3(cw,3.49,5.19);rK=2.;shopM=.13*glassM;
          }
        } else {
          bool namsan=ec==75. || ec==76.;
          float bayP=namsan?3.76:3.16;
          nb=max(1.,floor(L/bayP+.5));cw=L/nb;bx=lu/cw;bi=floor(bx);fx=fract(bx);
          bool levelEntry=ec==75. && abs(lu-.81*L)<3.384 && y<4.;
          bool undercroft=ec==69. && y<5.32;
          bool terrace=ec==68.?bi==floor(nb*.48)+mod(fi,2.):(namsan && mod(bi+fi*2.,6.)==2.);
          vec2 q=vec2(fx,fy);
          if(levelEntry){
            float post=fBand(abs(lu-.81*L),-.04,.18);
            over=warm;
            openM=1.-post;
            rP=vec2(mod(lu-.81*L,3.384),y);rS=vec3(3.384,4.,8.91);rK=3.;
          } else if(undercroft) {
            float gate=fBand(lu,.996,min(L*.367,L-1.07))*fBand(y,.04,4.949);
            over=basalt*.571;
            float slot=fBand(fx,.16,.65)*fBand(y,1.719,4.842);
            over=mix(over,frame*(.75+fBand(fract(y/.108),.5,1.)*lineFade),slot);
            openM=gate;rK=3.;rP=vec2(lu,y);rS=vec3(L,5.32,5.35);
          } else {
            bool insig=ec==69.;
            over=ec==68. && L>30.?mix(slabTile*.93,warm,fBand(x,.23,.76)):
               namsan?(y<6.75?slabTile*.644:pearl):insig && y<14.2?smoke:pearl;
            if(insig)over*=1.-.16*fBand(fract(y/.134),.901,.995)*lineFade;
            if(ec>=72. && ec<=74.)over=mix(pearl,smoke,fBand(fx,.117,.887));
            vec2 lo=namsan?vec2(.068,.106):vec2(.151,.162);
            vec2 hi=namsan?vec2(.932,.912):vec2(.849,.835);
            float windowM=fRect(q,lo,hi);
            float recess=fRect(q,lo-.027,hi+.023);
            over=mix(over,frame,recess);
            float vertical=fBand(abs(fx-(namsan?.724:.47))*cw,-.015,.049);
            float bar=namsan?fBand(abs(fy-.485)*fh,-.015,.038):0.;
            if(namsan && fy>.485)bar=max(bar,fBand(abs(fy-.67)*fh,-.015,.027));
            float rim=max(vertical,bar);
            if(terrace && fi>1.) {
              float hand=fBand(abs(fy*fh-1.22),-.015,.045);
              over=mix(over,vec3(.476,.517,.523),hand);
              rim=max(rim,hand);
              reveal=.517;
            }
            glassM=windowM*(1.-rim);
            metalM=windowM*rim;
            rP=q*vec2(cw,fh);rS=vec3(cw,fh,4.1);rK=0.;
          }
        }
`;
