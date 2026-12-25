import type { BuildingFace, Footprint } from './buildingFaces';
import type { TitleMatch } from './naruteoBuildingFix';
import { rampLegend } from './resolvedEstatesStreet';
import { bridge, type DeckBox, type Ground } from './resolvedEstatesBridge';

// 정정된 도형의 입면 인덱스만 사용한다. 내부 경계·가려진 벽의 창 배치와 색은 같은 건물에서 연장한 추정이다.
const assigned:Record<string,[number,number]> = {
  '올림픽파크포레온 양재대로84길 기단':[3,81],
  '올림픽파크포레온 경로당-2':[2,82],
  '올림픽파크포레온 명일로 남측 기단':[3,83],
  '강동중앙도서관':[2,84],
  '올림픽파크포레온 종합체육시설-2':[4,85],
  '올림픽파크포레온 명일로 북측 부속동':[2,87],
  '올림픽파크포레온 명일로 북측 기단':[3,88],
};
export function deckFace(plan:Footprint,title:TitleMatch):boolean {
  if(title.dong)return false;
  const hit=assigned[title.site];
  if(!hit)return false;
  const [front,code]=hit;
  plan.front=plan.corner=null;
  plan.faces.forEach((f,i)=>{
    if(i===front)f.paint=-code;
    else if(code===84 && f.length>7)f.paint=-84;
    else if(code===85 && f.length>20)f.paint=-85;
    else if(code===87 && i===1)f.paint=-87;
    else f.paint=-39;
  });
  return true;
}

const dark=0x343d43, black=0x262d31, metal=0x788082, trim=0x5c666b;
const slab=0xa8a8a6, pearl=0xdbdad5, granite=0x858489, basalt=0x565659;
function blade(box:DeckBox,u:number,y:number,w:number,H:number,d:number) {
  for(const i of [-1,1])box(u+i*(w/2-.08),y+H/2,d,.164,H,.33,basalt);
  box(u,y+H-.104,d,w,.21,.34,basalt);
}
function library(f:BuildingFace,box:DeckBox,base:number,top:number,G:Ground|undefined) {
  const L=f.length,mid=L/2;
  const frontage=L>34.7 && L<35 && f.nx>.94;
  const grade=(u:number,d:number)=>G?.(f.x+u*f.ux+d*f.nx,f.z+u*f.uz+d*f.nz)??base+2.13;
  // 북측 보행 출입구가 물러난 짧은 면은 포장과 반대편 교대 사이에 있다.
  if (L>7.51 && L<7.59 && f.nx>.94) {
    box(mid,top-9.314,.087,L-.08,.118,.197,basalt);
    box(mid,top-10.688,.107,L-.013,.094,.245,basalt);
    for (const s of [-1,1])box(mid+s*(mid-.361),top-12.938,.105,.642,4.428,.226,slab);
    return;
  }
  const pitch=1.193;
  // 강동중앙도서관 연속 가로 핀과 두 층 높이의 수직 창. 서류상 층수와 개별 핀 수는 다르다.
  for(let i=0;i<8;i++){
    const y=top-.368-i*pitch;
    if(frontage && (i===2 || i===3)) {
      box(9.88,y,.204,19.75,.591,.451,granite);
      box((L+23.01)*.5,y,.204,L-23.01,.591,.451,granite);
    }else box(mid,y,.204,L-.012,.591,.451,granite);
    const count=Math.ceil(L/2.3);
    for(let j=1;j<count;j++) {
      const u=L*j/count;
      if(frontage && (i===2 || i===3) && u>19.56 && u<23.44)continue;
      box(u,y-.592,.04,.046,.625,.115,dark);
      box(u,y,.432,.012,.57,.016,trim);
    }
  }
  if(!frontage)return;
  const u=31.5,h=grade(u,.04)+.179;
  // 셔터 앞 4.4m는 6번 촬영의 경사 측면, 차단기 및 외부 포장 접점이다.
  const limit=4.4,center=grade(u,2.44),w=6.17;
  // 높이 제한 중앙 표기는 뒤쪽 벽의 활자층으로 남겨, 전면판이 덮지 않게 한다.
  const signY=top-10.607;
  for(const s of [-1,1]) {
    const m=u+s*2.163;
    box(m,signY,.045,2.073,.573,.112,0x171e21);
    box(u+s*1.136,signY,.054,.055,.577,.163,black);
    rampLegend(box,s>0?'OUT':'IN',m-.082,signY,.129,.171,0xdedfd9);
    if(s<0) {
      box(m+.216,signY,.132,.023,.222,.042,0x87c453);
      for(const q of [-1,1])box(m+.216+.042*q,signY+.06,.133,.126,.023,.043,0x85c456,0,-q*.74);
    } else {
      const cx=m+.302;
      for(let i=0;i<12;i++) {
        const a=i*Math.PI/6;
        box(cx+.093*Math.cos(a),signY+.093*Math.sin(a),.137,.061,.024,.031,0xd95562,0,a+Math.PI/2);
      }
      box(cx,signY,.137,.128,.028,.039,pearl);
    }
  }
  box(u,signY-.299,.119,w+.211,.058,.251,trim);
  box(u,signY+.313,.119,w+.211,.071,.246,black);
  rampLegend(box,'P',u,signY+.152,.038,.125,0xd1ad5f);
  for(const side of [-1,1]){
    const end=u+side*(w/2+.101);
    const face=side===1?L-.103:end;
    const H=h+4.18;
    for(let j=0;j<8;j++) {
      const D=limit/8,d=(j+.5)*D,low=grade(face,d)-.183;
      const high=H-2.244*(j+.5)/8;
      box(face,(high+low)/2,d,.246,high-low,D+.012,slab);
    }
    const k=Math.atan2(2.244,limit);
    box(face,H-1.113,limit/2,.247,.115,Math.hypot(2.244,limit),pearl,k);
    box(u+side*(w/2-.095),h+1.591,.079,.27,3.19,.174,slab);
    box(u+side*.115,center+1.843,2.43,.076,.766,.08,0x9e3b34);
    box(u+side*.116,center+1.31,2.476,.073,.442,.211,0x646569);
    box(u+side*.112,center+.955,2.43,.175,1.665,.286,lightGrey);
    const y=center+1.154+side*.175;
    box(u+side*1.425,y,2.424,2.55,.091,.116,pearl);
    for(let i=0;i<7;i++)box(u+side*(.372+i*.356),y,2.494,.134,.079,.021,0x943c37);
  }
  box(u,center+.225,2.41,.56,.45,2.39,0xe7a721);
  box(u,center+.768,2.428,.397,1.01,.473,0x686b6a);
  // 6번 239/284/329, 105번 239/284. 분절은 판석 옹벽에만 있고, 식재 흙은 연속한다.
  // 관목 식재 기준 y=-2.46-.552*d (벽의 법선 깊이). 석재 꼭대기와 불과 2cm 이격.
  const bank=-2.46, slope=.552, cap=-4.56;
  for(const [a,b] of [[.021,28.234],[34.844,41.104]]) {
    const mid=(a+b)/2,span=b-a;
    const low=Math.min(grade(a,3.964),grade(b,3.964))-.34;
    box(mid,(low+cap)/2,3.963,span,cap-low,.654,0xadb0b1);
    box(mid,cap+.021,3.986,span,.073,.731,0xc0c0bb);
    for(let j=1;cap-j*.494>low;j++)
      box(mid,cap-j*.494,4.291,span,.011,.009,0x76787a);
    const cuts=Math.ceil(span/1.42);
    for(let j=1;j<cuts;j++)box(a+j*span/cuts,(low+cap)*.5,4.293,.009,cap-low,.009,granite);
    const circ=Math.hypot(1,slope),thick=.46;
    box(mid,bank-slope*1.926-thick*circ/2,1.926,span,thick,3.824*circ,0x776348,Math.atan(slope));
    // 흙과 옹벽 사이 보이는 양 측면, 일부 가려진 부분은 반대쪽의 같은 재료를 연장.
    const x=a>.1?b-.095:a+.095;
    for(let j=0;j<26;j++) {
      const D=4.334/26,d=(j+.5)*D,y=bank-slope*d;
      box(x,(low+y)/2,d,.188,y-low,D+.002,slab);
    }
    box(x,bank-slope*1.94+.015,1.94,.207,.101,3.987*circ,pearl,Math.atan(slope));
  }
  // 환기창은 105번 우측 끝의 막힌 부분을 비워 둔다.
  const widths=[1.96,1.07,2.53,2.45,1.98,2.91,2.37,2.32,1.64];
  let x=3.912;
  for(const w of widths){
    box(x-.146,bank+.737,.123,.292,1.621,.218,slab);
    box(x+w*.5,bank+.729,.042,w,1.268,.155,0x14191d);
    for(let j=0;j<13;j++)box(x+w*.5,bank+.175+.094*j,.144,w,.037,.142,0x292e30);
    x+=w+.292;
  }
  box(x-.146,bank+.737,.123,.292,1.621,.218,slab);
  box(x+(28.157-x)*.5,bank+.732,.116,28.157-x,1.64,.246,slab);
  box(2.032,bank+.705,.114,3.909,1.631,.269,slab);
  box(38.,bank+.622,.091,6.28,1.32,.21,slab);
  box(38.,bank-1.974,.073,6.252,3.97,.112,basalt);
  box(mid,top-9.181,.168,L-.021,.264,.354,slab);
}
const lightGrey=0xbfc5c7;
const indoorWest:[number,number][]=[[-74.4,-68.3],[-54.8,-49],[-35.5,-28],[-13.4,-3.6],[.3,8],[11.7,23.6]];
function fullDeck(f:BuildingFace,box:DeckBox,base:number,top:number,G:Ground|undefined,code:number) {
  const west=code===81,south=code===83;
  const width=f.length, u0=west?87:south?78:-8.255;
  const gap=west?44.26:-22.82,half=west?2.33:2.06;
  const bays=Math.max(1,Math.round(width/(west?1.126:1.277)));
  const height=top-base, sill=base+.067, head=top-2.289;
  const grade=(u:number,d:number)=>G?.(f.x+u*f.ux+d*f.nx,f.z+u*f.uz+d*f.nz)??base+.157;
  const openings=west?indoorWest:south?[[-41.,-34.6],[-27.53,-6.19]]:[[28.8,40.8]];
  const glass=(s:number)=>openings.every(([a,b])=>s<a || s>b);
  const graniteWall=west?0xa8a8a8:0x7a7981;
  for(let j=0;j<4;j++){
    const [depth,h,drop,c]=[[.297,.164,.064,dark],[.214,1.176,.806,graniteWall],
      [.326,.366,1.561,basalt],[.257,.107,1.83,dark]][j];
    box(width/2,top-drop,depth/2-.024,width-.017,h,depth,c);
  }
  // 옆 건물 실측 외곽과의 수 cm 틈은 기단 깊이 전체의 신축줄눈으로 닫는다. 동 외곽을 당기지 않는다.
  for(const side of west?[1]:south?[1]:[-1,1]) {
    const u=side===1?width:0;
    box(u,top-height*.5,-1.193,.332,height-.017,2.396,basalt);
    box(u,top-height*.5,.052,.099,height-.024,.142,dark);
  }
  // 경로당 번호부와 나란한 얇은 검은 루버, 커튼월 좌판·문틀과 하부의 출입 유리
  for(let i=0;i<6;i++)box(width/2,top-1.951-i*.062,.096,width-.029,.03,.21,trim,.21);
  for(let j=0;j<=bays;j++){
    const u=j*width/bays;
    if(!glass(u-u0))continue;
    box(u,(head+sill)*.5,.041,.062,head-sill,.122,black);
    box(u,head+.273,.105,.074,.591,.236,black);
    if(j!==bays && glass(u+width/bays*.5-u0)) {
      for(const h of [.71,1.364])
        box(u+width/bays*.5,head-h,.042,width/bays,.055,.113,dark);
    }
  }
  for(const [a,b] of openings){
    const x=Math.max(.156,a+u0), end=Math.min(width-.154,b+u0), w=end-x;
    if(w<.4)continue;
    const y=head+.117;
    for(const i of [x,end])box(i,(base+y)*.5,.251,.404,y-base,.551,basalt);
    box((x+end)/2,y,.254,w,.373,.578,granite);
    if(south && a===-27.53){
      for(const i of [-21.4,-13.5])box(u0+i,(base+y)*.5,.283,.599,y-base,.618,basalt);
      continue;
    }
    const inner=Math.min(2.32,w*.578);
    blade(box,x+w*.579,base,inner+.278,y-base-.131,.17);
    for(const side of [-1,1])box(x+w*.579+side*.123,y-1.753,.209,.054,.641,.07,metal);
    // 지면이 경사인 곳의 문턱은 기단 하부에 매립해 양쪽 끝이 보도에서 뜨지 않게 한다.
    for(let j=0;j<3;j++){
      const pos=.235+.327*j,low=Math.min(base,grade(x+w/2,pos)-.098),high=grade(x+w/2,.12)+.361-.107*j;
      box(x+w*.56,(high+low)*.5,pos,Math.min(w-.18,3.351+.184*j),high-low,.37,granite);
    }
  }
  const count=Math.ceil(width/1.57);
  for(let i=0;i<count;i++) {
    const u=(i+.5)*width/count, s=u-u0;
    // 6번 경로당과 24번 인도교는 개방부이므로 연속 난간을 두르지 않는다.
    if((west && s>-39 && s<-25.57) || ((west||south) && Math.abs(s-gap)<half+.47))continue;
    const w=width/count;
    box(u,top+.054,-.159,w+.01,.099,.121,metal);
    box(u,top+1.11,-.144,w+.012,.031,.052,glassEdge);
    box(u-w*.5,top+.571,-.138,.026,1.094,.049,glassEdge);
    box(u+w*.5,top+.571,-.138,.021,1.092,.043,lightGrey);
    box(u,top+.239,-.144,w,.018,.036,0x91a2a6);
  }
  if(west) {
    box(u0-32.175,top-.074,-1.309,13.3,.182,2.617,granite);
    for(const [s,w] of [[-52,1.873],[-31.7,2.5],[-70.8,1.982]])box(u0+s,head-1.052,.129,w,.31,.254,0x896650);
  }else if(!south) {
    // 107번 석재 화단 앞의 긴 목재 벤치
    for(let j=0;j<13;j++){
      const w=1.5,u=21.85+(j+.5)*w+u0,y=grade(u,3.53);
      box(u,y+.164,3.53,w-.007,.791,.674,slab);
      box(u,y+.548,3.539,w-.012,.066,.645,dark);
      for(let k=0;k<6;k++)box(u,y+.613,3.291+.101*k,w-.016,.074,.094,k%2?0x744f43:0x654336);
      box(u,y+.261,3.034,w-.01,1.047,.371,granite);
      box(u,y+.809,3.034,w-.01,.071,.408,slab);
    }
  }
  if((west||south) && height>3.79)bridge(f,box,top,G,west);
}
const glassEdge=0x8daaad;
export function deckTrim(f:BuildingFace,base:number,height:number,box:DeckBox,G?:Ground) {
  const code=-(f.paint??0),top=base+height,L=f.length;
  if(code===81 || code===83 || code===88)fullDeck(f,box,base,top,G,code);
  else if(code===84)library(f,box,base,top,G);
  else if(code===82 || code===87){
    const n=Math.round(L/1.26);
    for(let i=1;i<n;i++){
      const u=i*L/n;
      box(u,top-3.26,.059,.052,3.579,.148,dark);
      box(u,base+1.551,.061,.054,3.044,.146,black);
    }
    for(const j of [1.439,2.633,3.838,5.023])box(L/2,top-j,.061,L-.893,.061,.142,dark);
    for(const side of [.27,L-.27])box(side,top-2.784,.142,.539,5.56,.331,pearl);
    box(L/2,top-.442,.153,L,.87,.343,pearl);
    box(L/2,top-5.579,.13,L,1.097,.318,pearl);
  } else if(code===85) {
    const front=f.nx<-.9,n=front?26:Math.max(1,Math.round(L/2.9));
    const h=front?Math.min(15.14,height-2):Math.min(19.01,height-1);
    for(let i=0;i<=n;i++){
      const u=i*L/n;
      if(front && (u<5.28 || u>L-4.22))continue;
      box(u,top-1.22-h/2,.122,front?.206:1.183,h,.279,front?pearl:basalt);
      box(u,top-1.22-h/2,.273,.064,h,.063,trim);
    }
    box(L/2,top-.51,.159,L,1.04,.348,pearl);
    if(front)box(L/2,top-h-1.395,.17,L,.361,.39,pearl);
  } else if(code!==86)return false;
  return true;
}

/** Use the same metric panels from the closest trim to the shader-only middle distance. */
export const DECK_GLSL = `
        float below=top-y;
        vec3 glazing=vec3(.021,.052,.069);
        float rib=0., pane=0., ink=0.;
        over=slabTile;
        rK=-1.;depthM=.148;
        if(ec==81. || ec==83. || ec==88.) {
          bool first=ec==81., south=ec==83.;
          float t=lu-(first?87.:south?78.:-8.255);
          nb=max(1.,floor(L/(first?1.126:1.277)+.5));
          cw=L/nb;bx=lu/cw;bi=floor(bx);fx=fract(bx);
          float entranceBand=first ?
            max(max(max(fBand(t,-74.4,-68.3),fBand(t,-54.8,-49.)),max(fBand(t,-35.5,-28.),fBand(t,-13.4,-3.6))),
              max(fBand(t,.3,8.),fBand(t,11.7,23.6))) :
            south?max(fBand(t,-41.,-34.6),fBand(t,-27.53,-6.19)):fBand(t,28.8,40.8);
          over=mix(basalt*1.21,first?slabTile:slabTile*.683,step(below,1.37));
          if(below>1.863 && below<2.288){
            over=vec3(.072,.081,.086)*(.87+.44*fBand(fract(below/.062),.21,.634)*lineFade);
            metalM=.72;
          }
          if (below>=2.288) {
            if(entranceBand>.51) {
              bool deepGate=south && t>-27.54 && t<-6.18;
              bool door=first && (t<-16. || t>1.);
              float seam=fBand(abs(fract(t/.914)-.5),.45,.512);
              over=basalt*(.781-.42*seam);
              if(deepGate){
                over=mix(vec3(.009,.013,.017),vec3(.031,.041,.059),fBand(t,-19.86,-15.09));
                openM=.127; rK=3.; reveal=.39;
                rP=vec2(t+27.55,y);rS=vec3(21.34,3.63,12.2);
              } else if(door){
                float r=abs(fract((t+.514)/6.38)-.5)*6.38;
                over=mix(over,vec3(.009,.013,.016),fBand(r,.014,1.173));
                pane=fBand(r,.075,1.073)*.425;
              } else over*=.82-.271*smoothstep(.52,3.01,y);
            } else {
              over=vec3(.016,.023,.027);
              pane=step(.143,y);
              rib=max(fBand(abs(fx-.5),.468,.508),max(fBand(abs(below-2.999),-.02,.034),fBand(abs(below-3.653),-.02,.038)));
              float frost=step(t,24.1)*step(below,3.638);
              float panel=fHash(vec3(floor((lu+1.29)/(cw*4.)),seed,9.1));
              float tint=frost*(.43+.489*panel);
              glazing=mix(vec3(.027,.056,.067),vec3(.211,.338,.343),tint);
              glazing=mix(glazing,vec3(.224,.347,.362),step(24.1,t)*step(.89,panel));
              reveal=.61;
            }
          }
        }else if(ec==82. || ec==87.) {
          nb=max(1.,floor(L/1.26+.5));
          fx=fract(lu*nb/L);
          over=pearl*.924;
          if(below<5.02 && below>.884 && min(lu,L-lu)>.545){
            over=vec3(.021,.027,.034);
            pane=step(1.431,below);
            rib=max(fBand(abs(fx-.5),.473,.52),fBand(abs(fract((below-1.427)/1.198)-.5),.474,.523));
            float blind=fBand(x,.077,.246)*step(below,3.68);
            glazing=mix(vec3(.027,.094,.139)*(.668+1.24*(1.-smoothstep(1.48,5.07,below))),vec3(.27,.328,.341),blind);
            glazing*=1.-blind*.18*fBand(fract(below/.057),.48,.91)*lineFade;
            if(ec==82.) {
              fBox=vec2(7.021,.831);
              ink=fText(vec2((lu-.584*L)/fBox.x,(1.158-below)/fBox.y)+.5,126.);
            }
          }else if(below>6.13){
            over=vec3(.019,.026,.032);
            pane=1.;rib=fBand(abs(fx-.5),.475,.527);
          }
        }else if(ec==84.) {
          bool driveway=L>34.7 && L<35.;
          float b=fract((below-.076)/1.193);
          if(L>7.51 && L<7.59) {
            over=slabTile*.716;
            if (below<9.4) {
              pane=fBand(b,.496,.989);
              rib=fBand(abs(fract(lu/1.9)-.5),.48,.507);
            } else if (below<10.68) {
              fBox=vec2(4.52,.956);
              float label=fText(vec2((lu-L*.499)/fBox.x,(10.031-below)/fBox.y)+.5,116.);
              over=mix(over,vec3(.019,.022,.018),label);
            } else if(lu>.696 && lu<L-.696) {
              over=vec3(.009,.013,.014);
              openM=.342;reveal=.338;rK=3.;
              rP=vec2(lu-.696,y-1.63);rS=vec3(L-1.392,3.075,7.21);
            }
          } else if(below<9.622) {
            pane=fBand(b,.496,.989);
            rib=fBand(abs(fract(lu/2.3)-.5),.482,.51);
            if(driveway && lu>19.75 && lu<23.01 && below>2.45 && below<4.76) {
              pane=1.;rib=fBand(abs(fract((lu-19.75)/1.08)-.5),.48,.512);
            }
            over=slabTile*.751;
            float glassRoll=fHash(vec3(floor(lu/1.27),floor(below/2.386),seed));
            float outer=fBand(b,.465,.617);
            glazing=mix(vec3(.023,.06,.082),vec3(.074,.194,.251),.31+glassRoll*.361+outer*.199);
            glazing*=1.-.22*smoothstep(.792,.965,b);
            if(driveway && lu>19.75 && lu<23.01 && below>2.45 && below<4.76)
               glazing=vec3(.052,.116,.205)*(.854+glassRoll*.325);
          }else {
            float vent=step(lu,28.071)*fBand(below,9.647,11.666);
            over=mix(slabTile*.822,vec3(.014,.017,.019)*(1.+.82*step(.48,fract(y/.104))),vent);
            if(driveway && lu>28.298 && below>10.291 && below<10.926) {
              over=vec3(.008,.012,.016);
              fBox=vec2(1.393,.362);
              ink=fText(vec2((lu-31.5)/fBox.x,(10.697-below)/fBox.y)+.5,117.);
            }else if(driveway && lu>28.413 && below>10.915) {
              float dep=abs(lu-31.5);
              over=vec3(.004,.005,.006);
              float stripe=max(fBand(abs(dep-2.945),-.027,.066),fBand(abs(below-10.883),-.035,.054));
              over=mix(over,vec3(.132,.136,.131),stripe);
              // 보이는 두 줄 벽등은 경사로 바깥에서만 이어지고 지하 도로는 추정하지 않는다.
              for(int j=0;j<8;j++){
                float b2=pow(.743,float(j));
                vec2 bulb=vec2((dep-2.637*b2)/(.048*b2+.009),(below-13.621+1.415*b2)/(.129*b2+.014));
                float lamp=1.-smoothstep(.35,1.4,dot(bulb,bulb));
                over=mix(over,pearl,lamp);
              }
              openM=.075;reveal=.18;rK=3.;rP=vec2(lu-28.413,y-2.50);rS=vec3(6.172,3.28,10.);
            }
          }
        }else if(ec==85.) {
          bool mainRoof=L>49.5;
          nb=mainRoof?26.:max(1.,floor(L/2.9+.5));
          cw=L/nb;fx=fract(lu/cw);
          over=mainRoof?pearl*.941:basalt*1.67;
          float ascent=mainRoof?15.14:19.01;
          if(!mainRoof || (lu>5.28 && lu<L-4.22)) {
            pane=fBand(below,1.263,ascent+1.22);
            rib=max(fBand(abs(fx-.5),mainRoof?.441:.295,.509),fBand(abs(fract(below/3.59)-.5),.481,.512));
            glazing=vec3(.078,.142,.166)*(.55+.49*smoothstep(0.,top,y));
          }
          if(below>16.722 && mainRoof) {
            over=slabTile*.767;
            pane=fBand(fx,.261,.842)*step(16.87,below);
            rib=fBand(abs(below-18.06),-.029,.041);
          }
        }else {
          // 이문로35길 라그란데 203동 옆 작은 2층 꺾임부. 주택 출입구, 간판 모두 관측되지 않았다.
          fx=fract(lu*4./L);
          over=slabTile*1.26;
          pane=max(fBand(y,.118,top*.396),fBand(y,top*.58,top*.847));
          rib=max(fBand(abs(fx-.5),.454,.517),fBand(abs(y-top*.303),-.025,.057));
        }
        over=mix(over,glazing,pane*(1.-rib));
        metalM=max(metalM,rib*pane);
        glassM=pane*(1.-rib)*(ec==84.?.391:ec==81. || ec==83. || ec==88.?.383:.511);
        over=mix(over,vec3(.941,.941,.926),ink);
        overM=max(overM,ink);
        glassM*=1.-ink;
`;
