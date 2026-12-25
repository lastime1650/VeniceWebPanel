/** 래미안 라그란데 GATE 2·3·4. 109·117번 정면과 1·2번의 좌·우 각도, OSM layer=1 지붕.
 *  문주 안쪽의 반쯤 가려진 슬래브·조인트 간격은 바깥쪽 부재로부터 추정했다.
 *  램프는 실제 경사 조명과 어두워지는 상부 개구로 국한한다. 공통 지형을 절개하지 않는다. */
import type {BuildingFace} from './buildingFaces';
import type {DeckBox,Ground} from './resolvedEstatesBridge';
import {lagGateRoofs, lagPoint} from './resolvedEstatesGatesData';
import {rampLegend} from './resolvedEstatesStreet';

const granite=0xc1bcaf, rim=0xaba596, seam=0x878177, shadow=0x27282a;
const black=0x14171b, alu=0x626365, zinc=0x9b9c9e, porcelain=0xd9d8d4;
type Frame={draw:DeckBox;grade:Ground;w:number;depth:number;};

// Local +x is screen-right on approach. +z points inside each gate.
// All axes have the orthogonal handedness of BuildingKit's wall frame.
function frame(face:BuildingFace,box:DeckBox,h:Ground,i:number):Frame {
  const p=lagGateRoofs[i], first=i<2?2:0, next=2-first;
  const x=p[first], z=p[first+1];
  const dx=p[next]-x, dz=p[next+1]-z, w=Math.hypot(dx,dz);
  const a=dx/w,b=dz/w;
  const ox=(x-face.x)*a+(z-face.z)*b, oz=(x-face.x)*b-(z-face.z)*a;
  const yaw=Math.atan2(face.nx*a+face.nz*b,face.ux*a+face.uz*b);
  const draw:DeckBox=(u,y,d,l,H,t,rgb,tilt,roll)=>box(ox+u,y,oz+d,l,H,t,rgb,tilt,roll,yaw);
  const grade:Ground=(u,d)=>h(x+a*u+b*d,z+b*u-a*d);
  return {draw,grade,w,depth:Math.hypot(p[6]-p[0],p[7]-p[1])};
}
function floorAt({grade}:Frame,x:number,d:number,w:number,z:number){
  return Math.min(grade(x-w/2,d-z/2),grade(x+w/2,d-z/2),grade(x-w/2,d+z/2),grade(x+w/2,d+z/2))-.097;
}
function leadingArch(f:Frame,gate:number) {
  const {draw:B,grade:G,w,depth:D}=f;
  const is4=gate===4, is3=gate===3, top=G(w*.5,.66)+(is3?6.87:is4?8.91:9.10), under=top-1.263;
  const pier=is3?.78:is4?1.02:1.067;
  B(w/2,top-.614,D/2,w,1.228,D,granite);
  // 돌 모서리의 턱과 굵은 두겁 아래 수평 줄눈. 외각 기둥은 노면 구배에 개별로 맞춘다.
  B(w/2,top-.173,-.044,w,.346,.145,0xcac5b9);
  B(w/2,top-.389,-.018,w-.148,.052,.091,seam);
  B(w/2,under+.056,-.036,w-.166,.097,.107,rim);
  B(w/2,top+.006,D*.5,w+.02,.041,D-.01,rim);
  const count=Math.round(w/1.05),pitch=w/count;
  for(let i=1;i<count;i++)B(pitch*i,top-.756,-.006,.014,.785,.023,seam);
  for(const s of [-1,1]){
    const x=s<0?pier/2:w-pier/2, inside=x-s*pier/2;
    const lo=floorAt(f,x,D/2,pier,D);
    B(x,(lo+under)/2,D/2,pier,under-lo+.092,D,granite);
    B(x+s*.32,(lo+under+.86)/2,-.059,.18,under-lo+.92,.117,rim);
    B(x+s*.207,(lo+under)/2,-.018,.026,under-lo,.057,seam);
    B(inside,(lo+under)/2,D-.072,.041,under-lo+.129,.161,shadow);
    for(let y=under-.635;y>lo+.193;y-=.661){
      B(x-s*.106,y,-.012,pier-.228,.016,.021,seam);
      B(inside,y,D*.5,.019,.016,D-.139,seam);
    }
    for(let t=1.07;t<D-.146;t+=1.08)B(inside,(under+lo)/2,t,.024,under-lo,.013,seam);
    if(s>0 && !is3){
      // 차량용 통행 안내판의 분리된 짙은 함체. 읽을 수 없는 글자는 추가하지 않는다.
      const v=G(x,.1)+1.739;
      B(inside-s*.041,v,D*.583,.162,1.557,Math.min(D-1,2.248),0x252328);
      B(inside-s*.059,v+.559,D*.583,.174,.214,Math.min(D-1.07,2.22),0x753939);
      B(inside-s*.063,v-.093,D*.452,.178,.415,.512,0x787778);
      B(inside-s*.065,v-.177,D*.692,.178,.242,.334,0xb8bdbd);
    }
  }
  // 117번 000도에서 하부 알루미늄 루버와 간헐적인 매입 조명이 뚜렷하다.
  B(w/2,under+.006,D/2,w-2*pier,.147,D-.143,black);
  const slats=Math.round((w-2*pier)/.19);
  for(let i=0;i<slats;i++){
    const x=pier+(w-2*pier)*(i+.5)/slats;
    B(x,under-.142,D/2,.078,.183,D-.326,i%3===0?0x424346:0x323337);
    if(i%23===3){
      B(x,under-.167,.42,.375,.133,.204,0x535458);
      B(x,under-.243,.42,.274,.039,.139,0xc2bfaf);
    }
  }
  rampLegend(B,'LA GRANDE',is3?2.59:2.83,top-.788,-.074,is3?.417:.388,black,1);
  rampLegend(B,is3?'GATE 3':is4?'GATE 4':'GATE 2',w-(is3?1.77:2.73),top-.785,-.069,is3?.267:.326,black,1);
  return under-.224;
}
function rampInterior(f:Frame,gate:number) {
  const {draw:B,grade:G,w,depth:D}=f;
  // Trapezoidal light falloff under both covers. The slabs follow the DEM in
  // both directions. The dark tunnel beyond the last observed lamp is inferred.
  const is4=gate===4, shade=is4?[0x5c5c5c,0x565657,0x444448,0x343537,0x2b2c2e,0x28292c,0x222223,0x212122]
    : [0x454648,0x343437,0x29292d,0x202125,0x15171b,0x101115,0x0e0e11,0x0a0b0c];
  const bay=D/8,a=w*.25,b=w*.75;
  for(let j=0;j<8;j++)for(const u of [a,b]){
    const z=bay*(j+.5);
    const tilt=Math.atan2(G(u,z-bay/2)-G(u,z+bay/2),bay);
    const roll=Math.atan2(G(u+w/4,z)-G(u-w/4,z),w*.5);
    B(u,G(u,z)+.071,z,w*.501+.022,.14,bay+.023,shade[j],tilt,roll);
  }
  // Glossy black return under the concrete girder. The rear wall stands
  // inside the measured roof, well behind the through lanes on either side.
  const lo=floorAt(f,w/2,D-.18,w,.35), y=G(w/2,D-.17)+3.67;
  B(w/2,(lo+y)/2,D-.157,w-.18,y-lo,.28,0x07090c);
  B(w/2,y-.446,D-.37,w-.23,.959,.177,is4?0x393b3e:0x353536);
  for(const s of [-1,1]){
    const x=s<0?.23:w-.23;
    for(let i=0;i<8;i++){
      const z=bay*(i+.5),floor=floorAt(f,x,z,.322,bay);
      const v=G(x,z)+(is4?1.31:1.77);
      B(x,(v+floor)/2,z,.286,v-floor,bay+.004,i<3?0x373b40:0x252629);
      B(x,v+.039,z,.31,.084,bay,alu);
      // Wall-mounted lamps follow the visible descending profile at point 117.
      const y=G(x,z)+1.517-i*.123;
      B(x-s*.176,y,z,.106,.229,.32,0x41444a);
      B(x-s*.237,y+.031,z,.046,.127,.203,i<6?0xd5d9d5:0x797873);
    }
  }
}
function northRamp(f:Frame) {
  const {draw:B,grade:G,w,depth:D}=f;
  const top=G(w/2,0)+4.38, clear=top-1.183;
  B(w/2,top-.286,.32,w,.621,.764,granite);
  B(w/2,top-.122,-.082,w,.144,.142,rim);
  B(w/2,top-.882,.31,w-1.032,.593,.229,0x25252a);
  for(const s of [-1,1]){
    const x=s<0?.315:w-.315,b=floorAt(f,x,.312,.627,.723);
    B(x,(top+b-.541)/2,.32,.627,top-b-.541,.767,granite);
    B(x+s*.193,(top+b-.196)/2,-.097,.033,top-b-.196,.093,seam);
    B(x-s*.289,(top+b-.63)/2,.36,.087,top-b-.63,.78,shadow);
    for(let y=top-.575;y>b+.16;y-=.591)B(x,y,-.088,.583,.017,.016,seam);
    const m=s<0?.281:w-.281;
    for(let j=1;j<20;j++){
      const d=.41+j*(D-.66)/20;
      const low=G(m,d)+1.61;
      B(m,(low+clear)/2,d,.182,clear-low+.737,.123,j%3?alu:shadow);
      B(m-s*.183,low-.672,d,.072,1.48,.117,0x57585c);
    }
    B(m,top-.569,D*.5,.388,.672,D,shadow);
  }
  const pane=(w-1.26)/17;
  for(let j=1;j<17;j++)B(.628+j*pane,top-.371,-.083,.016,.367,.019,seam);
  B(w/2,top-.265,D*.5+.158,w-.216,.486,D-.511,0x858584);
  for(let j=0;j<9;j++)B(w/2,top-.643,1.264+j*1.991,w-.603,.271,.213,0x3a3b3e);
  for(const x of [w*.231,w*.788]){
    const out=x<w*.5;
    rampLegend(B,out?'OUT':'IN',x,top-.865,.159,.226,porcelain,1);
    B(x+(out?-.498:.408),top-.865,.137,.274,.239,.053,out?0x99756c:0x809890);
    B(x+(out?-.498:.408),top-.865,.102,.183,.039,.025,porcelain);
  }
  rampLegend(B,'P',w*.494,top-.86,.162,.294,porcelain,1);
  rampInterior(f,2);
}

function southRamp(f:Frame,under:number) {
  const {draw:B,grade:G,w,depth:D}=f;
  const top=under-.083, pitch=D/6;
  // 흰 두 줄 기둥, 가로보와 소프트화이트 지붕 아래의 짙은 중앙 루버.
  for(const direction of [-1,1]){
    const x=direction<0?.183:w-.183;
    B(x,top-.127,D/2,.316,.328,D,porcelain);
    B(x,top+.045,D/2,.387,.04,D,alu);
    for(let j=0;j<=6;j++){
      const d=.19+j*(D-.38)/6, lo=floorAt(f,x,d,.37,.38);
      B(x,(lo+top)/2,d,.338,top-lo,.377,porcelain);
      B(x+direction*.167,(lo+top)/2,d,.033,top-lo,.141,zinc);
      B(x,top-.312,d,.42,.248,.567,porcelain);
      B(x,G(x,d)+.385,d,.369,.655,.39,alu);
    }
    B(x,top-1.011,D*.49,.143,.108,D*.96,porcelain);
    for(let j=0;j<6;j++)B(x,top-.733,pitch*(j+.5),.078,.686,.078,zinc);
  }
  for(let j=0;j<6;j++){
    const k=(j+.5)*pitch;
    for(const s of [-1,1]) {
      B(w/2+s*w*.298,top-.078,k,w*.371,.071,pitch-.046,j%2?0xced4d1:0xd7dbd4);
      B(w/2+s*w*.298,top-.141,k,w*.371,.066,.06,0xadaead);
      B(w/2+s*w*.112,top-.137,k,.107,.135,pitch-.028,zinc);
    }
    B(w*.5,top-.145,k,w*.213,.085,pitch-.02,0x757576);
    B(w*.5,top-.199,k,w*.124,.04,.11,0xc3c3bc);
    B(w/2,top-.181,k-pitch*.5+.034,w-.413,.213,.14,porcelain);
  }
  const rear=D-.62, v=G(w*.5,rear)+3.1;
  B(w/2,(v+top)/2,rear,w*.297,top-v,.32,rim);
  for(let i=0;i<39;i++){
    const u=.31+i*(w-.62)/38;
    if(Math.abs(u-w/2)<w*.149)continue;
    B(u,(top+v)/2,rear,.063,top-v,.12,i%3?alu:0x2a2b2d);
  }
  B(w/2,v+.304,rear-.197,w-.516,.62,.093,zinc);
  B(w/2,v+.306,rear-.254,w-.998,.352,.033,0x42454a);
  // 117번 194도에 보이는 뒷면의 작은 방형 판넬. 흐린 글씨는 생략한다.
  B(w*.5,v+2.21,rear-.227,.712,.819,.168,0x4b665f);
  B(w*.5,v+1.621,rear-.238,1.291,.215,.124,shadow);
  rampInterior(f,4);
}
function barriers(f:Frame,h:Ground){
  const {draw:B}=f;
  const [ax,az,bx,bz]=lagGateRoofs[0], a=(ax-bx)/f.w, b=(az-bz)/f.w;
  const coord=(u:number,d:number)=>{
    const [x,z]=lagPoint(u,d), y=h(x,z);
    return [(x-bx)*a+(z-bz)*b,y,(x-bx)*b-(z-bz)*a];
  };
  // 2번 104도와 117번 194도의 흰 받침 위치를 교차한다.
  for(const [u,d] of [[-33.50,17.70],[-40.81,18.37],[-43.92,18.68],[-45.20,18.80]]){
    const [x,y,z]=coord(u,d);
    B(x,y+.162,z,.519,.195,1.382,0xc1bfb6);
    B(x,y+.655,z,.36,1.112,.49,porcelain);
    B(x,y+1.228,z,.39,.07,.512,zinc);
    B(x,y+.892,z-.242,.289,.391,.029,0x424649);
    if(u< -43.5){
      B(x,y+.926,z-.372,.461,1.327,.291,black);
      B(x,y+.967,z-.527,.36,1.07,.038,shadow);
      for(const v of [.586,.701,.951,1.292])B(x,y+v,z-.566,.225,.043,.031,0x989e96);
    } else {
      // 회전축과 흰 차단봉의 반사 띠. 출입용 설비의 전면 외관만 재현한다.
      const yawSlope=u< -40?-1:1,L=u< -40?2.933:3.367;
      B(x,y+1.104,z-.31,.187,.195,.192,shadow);
      B(x+yawSlope*L*.5,y+1.114,z-.31,L,.091,.078,porcelain);
      for(let j=0;j<4;j++)B(x+yawSlope*L*(.169+j*.222),y+1.114,z-.31,L*.126,.099,.089,0xbd423c);
    }
  }
}
// 109번 남쪽 차로에서 보이는 3번은 별도 램프가 아닌 건물 사이의 열린 통로다.
export function lagGate3(face:BuildingFace,box:DeckBox,ground:Ground|undefined) {
  if(!ground)return;
  const f=frame(face,box,ground,4),{draw:B,w,depth:D}=f;
  const top=leadingArch(f,3);
  const x=w-1.231,lo=floorAt(f,x,D*.51,.89,D*.933);
  // 우측의 어두운 석재 기둥과 오목한 검정 패널. 작은 활자는 판독되지 않아 생략.
  B(x,(lo+top)/2,D*.51,.908,top-lo+.026,D*.933,0x393534);
  B(x,top-1.827,.032,.733,2.29,.074,0x252528);
  B(x,top-1.243,-.007,.139,.627,.032,0x758482);
  for(const y of [1.67,1.81,2.54]) B(x,top-y,-.011,y===2.54?.239:.471,.052,.029,0x918e88);
  for(let y=lo+.619;y<top-.075;y+=.621)B(x-.456,y,D*.51,.022,.02,D*.932,0x242427);
  B(w-1.749,(lo+top)/2,D*.54,.123,top-lo+.072,D*.913,granite);
}
export function lagGates(face:BuildingFace,box:DeckBox,ground:Ground|undefined) {
  // 단지 근린생활시설 G동 중 문주와 맞닿은 한 면의 타일 해시·좌표가 맞을 때만 전개한다.
  if(!ground || Math.abs(face.x+4790.10)>.035 || Math.abs(face.z+10722.45)>.035)return;
  const south=frame(face,box,ground,0),north=frame(face,box,ground,2);
  const under=leadingArch(south,4);
  southRamp(frame(face,box,ground,1),under);
  barriers(south,ground);
  leadingArch(north,2);
  northRamp(frame(face,box,ground,3));
}
