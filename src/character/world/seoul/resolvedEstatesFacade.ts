import type { Footprint, BuildingFace } from './buildingFaces';
import type { TitleMatch } from './naruteoBuildingFix';
import { deckFace, deckTrim, DECK_GLSL } from './resolvedEstatesDeck';
import { witnessFace, witnessTrim, WITNESS_GLSL } from './resolvedEstatesWitness';

import { imunFace, imunTrim, IMUN_GLSL } from './resolvedEstatesImunFacade';
import { lagGates, lagGate3 } from './resolvedEstatesGates';

type Box=(u:number,y:number,offset:number,width:number,height:number,depth:number,color:number,tilt?:number,roll?:number,yaw?:number)=>void;

// 번호가 보인 면만 명시한다. 인덱스는 원본 해시가 맞는 외곽에서만 유효하다.
// 나머지 장변 중 관측된 면, 또는 같은 입면을 연장한 면은 번호가 없는 창호를 사용한다.
type Tower = { end:number; paint:number; side:number[]; window:number; number?:boolean };
const foreon:Record<number,Tower> = {
  101:{end:11,paint:25,side:[2,8],window:29},
  102:{end:3,paint:26,side:[0],window:29},
  111:{end:19,paint:25,side:[12,16,18],window:30},
  121:{end:15,paint:25,side:[1,3,5,10,12,14,16,18,20,22],window:30},
  201:{end:2,paint:26,side:[3],window:29},
  208:{end:14,paint:25,side:[15,17,19],window:30},
  202:{end:9,paint:25,side:[8,20,21,23],window:29},
  203:{end:20,paint:25,side:[8,19,21,23],window:29,number:false},
  205:{end:8,paint:25,side:[7,9,11,13],window:29},
  210:{end:2,paint:25,side:[3],window:31},
  301:{end:-1,paint:25,side:[4,8],window:32},
  320:{end:0,paint:27,side:[1,3],window:33},
  321:{end:2,paint:28,side:[1,3],window:33,number:false},
  401:{end:24,paint:34,side:[1,5],window:29,number:false},
  419:{end:20,paint:25,side:[19],window:30},
  420:{end:-1,paint:25,side:[1,3,5,7,9,27],window:29,number:false},
};

export function resolveEstateFace(plan:Footprint,title:TitleMatch,fallback:number):number {
  if(imunFace(plan,title)){
    if(title.site==='이문아이파크자이'&&!title.inferredNumber)
      return title.dong===105 ? 15 : plan.faces.findIndex(f=>f.paint===-135);
    return -1;
  }
  if(deckFace(plan,title))return -1;
  const extra=witnessFace(plan,title);
  if (extra!==undefined) return extra;
  const {site,dong} = title;
  if (dong === 0 && (site.startsWith('래미안 라그란데 근린생활시설-') ||
      /^올림픽파크포레온 (스테이션[59]|플라자|센터)$/.test(site))) {
    plan.front = plan.corner = null;
    for (const f of plan.faces) {
      // 외곽을 분할한 건물끼리 만나는 면에는 유리·문·글자를 만들지 않는다.
      const street = site.endsWith('스테이션9') ? f.nx>.90 : site.includes('(2단지)') ? f.nz<-.75 : f.clear;
      const narrow=site.includes('-G(') && f.nz<-.84 && f.length>2.5 && f.length<2.84;
      f.paint = narrow ? -86 : !street || f.length<3.25 ? -39 : site.endsWith('스테이션9') ? -35
        : site.includes('-G(') ? -36 : site.includes('-F(') ? -37 : -38;
    }
    return -1;
  }
  const tower:Tower|undefined = site==='올림픽파크포레온' ? foreon[dong]
    : site==='래미안 라그란데' && dong===101
      ? {end:20,paint:22,side:[9,11,13,15,17,19],window:24}
    : site==='래미안 라그란데' && dong===206
      ? {end:0,paint:23,side:[1,3,5,7,9,11,13],window:24}
    : site==='래미안 라그란데' && (dong===203 || dong===205)
      ? {end:33,paint:dong===203?22:23,side:[4,8,12,22,24,26,28,30],window:24}
      : undefined;
  if (!tower) return fallback;
  // 주차장 환기면과 폐쇄 측벽에 근처 가게의 상호·입구를 잘못 투영하지 않는다.
  if(plan.front?.face===tower.end)plan.front=null;
  if(plan.corner?.face===tower.end)plan.corner=null;
  for (const index of tower.side) {
    const f=plan.faces[index];
    if (f && f.length>=3.8) f.paint=-tower.window;
  }
  const end=plan.faces[tower.end];
  if (!end || end.length<8) return -1;
  end.paint=-tower.paint;
  // 1번 흰 측벽의 짧은 검은 리턴과 106번 회색 수직띠는 창문이 없는 면이다.
  if(site==='래미안 라그란데' && dong===203)
    for(const j of [0,1,2,3])plan.faces[j].paint=-39;
  if(site==='올림픽파크포레온' && dong===201)
    for(const j of [0,7,14])plan.faces[j].paint=-26;
  return tower.number===false || title.inferredNumber ? -1 : tower.end;
}

// 2·25번의 교차 방위로 확인한 F동 1층과 옥상 가림벽. 대장의 단층 높이는 그대로 두고
// 국부적으로 높아진 옥상 두겁과 초록 차양 뒤 난간만 올린다. 뒤면은 연장하지 않는다.
function lagFrontF(base:number,H:number,L:number,B:Box) {
  const trim=0xa9a59f, shell=0xcac7c0, edge=0x2a2b2c;
  const brace=base+H, head=base+3.68;
  for(const [a,b,n] of [[.16,4.96,3],[5.19,10.08,3],[10.38,15.17,4],[15.54,27.90,8],[28.25,L-.14,3]]) {
    const span=b-a,pitch=span/n,mid=(a+b)/2;
    for(let j=0;j<=n;j++){
      const x=a+j*pitch;
      B(x,base+1.972,.057,.084,3.597,.142,0x252933);
      if(j===n)continue;
      B(x+.5*pitch,base+.298,.092,pitch,.083,.212,trim);
      B(x+.5*pitch,base+2.671,.083,pitch,.064,.113,edge);
      if(j===1)for(const u of [x-.099,x+.099]){
        B(u,base+1.563,.18,.038,.612,.051,shell);
        for(const v of [1.277,1.784]) B(u,base+v,.124,.042,.053,.133,edge);
      }
    }
    B(mid,head-.023,.084,span,.099,.198,edge);
    if(a<10.2||a>15.5&&a<27.95){
      const green=a>15.5, c=green?0x26674d:a>5?0x34659b:0xc69c3a;
      B(mid,head-.204,.525,span,.091,1.163,c,.354);
      B(mid,head-.468,1.051,span,.155,.091,c);
      for(const d of [-1,1])B(mid+d*(span/2-.091),head-.264,.438,.061,.072,.873,edge,.359);
      if(green) for(let i=0;i<48;i++){
        const x=a+(i+.5)*span/48;
        B(x,head-.163,.543,.058,.042,1.126,0x92ab8b,.354);
        B(x,head-.469,1.103,.058,.134,.037,0x8ea885);
      }
    }
  }
  // 눈높이에서 보이는 가림벽의 흑색 타일과 단차, 난간, 얇은 베이지색 돌 프레임.
  B(7.72,brace+.477,-.109,15.413,1.052,.319,0x363738);
  B(7.72,brace+1.437,-.117,15.477,.899,.353,shell);
  B(7.72,brace+1.91,-.101,15.505,.064,.389,trim);
  for(let i=1;i<18;i++)B(i*15.423/18,brace+.937,.057,.016,1.834,.019,0x66635f);
  B(7.727,brace+.489,.059,15.386,.023,.026,edge);
  for(const x of [.144,5.075,10.232,15.382])B(x,base+(H+1.887)*.5,.127,.242,H+1.863,.304,shell);
  B(21.819,brace+.198,-.106,12.731,.438,.251,0x3a3b36);
  B(21.819,brace+.436,-.076,12.771,.062,.386,edge);
  B(21.819,brace+1.127,-.16,12.721,.052,.061,edge);
  for(let j=0;j<=61;j++)B(15.527+j*.207,brace+.789,-.16,.021,.686,.031,edge);
  B((28.09+L)*.5,brace+.782,-.085,L-28.09,1.647,.312,shell);
  for(const x of [28.091,L-.125])B(x,base+(H+1.591)*.5,.136,.266,H+1.603,.321,shell);
  for(let j=0;j<14;j++)B(28.315+j*.23,brace+.052,.052,.083,1.308,.081,edge);
}

// 320·321동은 같은 판매시설 위에 선다. 각각의 지붕 평균 DEM(-.336,-1.102)과 높이 83.25m에서
// 경계부 상가의 공통 파라펫 표고 20.64m를 빼고 상부 20개 층의 띠를 맞춘다.
const podium = 21.2;
const commercialPitch = (code:number,h:number) =>
  code===36 ? h/2 : code===37 ? h : code===38 ? h/(h>15 ? 4 : h>11 ? 2 : h>8 ? 3 : 1) : podium/4;

/** 각 면의 고정 간격은 GLSL과 공유한다. 128m 밖에도 그대로 남는 창틀, 난간, 수평 줄눈 위에
 *  가까운 곳에서만 돌출부를 겹친다. 상가 사인은 관측된 색 띠만 사용한다. */
export function resolveEstateTrim(f:BuildingFace,base:number,height:number,fh:number,box:Box,ground?:(x:number,z:number)=>number):boolean {
  const code=-(f.paint ?? 0), L=f.length, mid=L/2;
  if (code>=120 && code<=139)return imunTrim(f,base,height,box,ground);
  if (code>=81 && code<=88) return deckTrim(f,base,height,box,ground);
  if (code>=40) return witnessTrim(f,base,height,fh,box);
  if (code<22 || code>39) return false;
  if(code===36 && L>9.01 && L<9.16)lagGates(f,box,ground);
  const east=code===27 || code===28;
  const flank=code===33;
  const slate=0x44494e, silver=0xbfc3c4, stone=0x999a9b;
  if(code===37 && L>31.60 && L<31.85){
    lagFrontF(base,height,L,box);
    return true;
  }
  if (east || code>=35 && code!==39) {
    const h=east?20.64-base:height, pitch=east||code===35?h/4:commercialPitch(code,h);
    const bays=Math.max(1,Math.round(L/(east||code===35?7:4.6))),w=L/bays;
    for (let k=0;k<bays;k++) {
      const x=k*w;
      box(x+.135,base+h/2,.073,.24,h-.04,.18,stone);
      for (let j=1;j<4;j++) box(x+j*w/4,base+pitch*.42,.053,.054,pitch*.78,.13,slate);
      box(x+w*.5,base+pitch*.59,.069,w-.29,.072,.155,slate);
    }
    for (let i=1;i*pitch<h+.01;i++)
      box(mid,base+i*pitch-.127,.102,L-.08,.21,.239,code===36?stone:silver);
    // 5번 동쪽 상가 중앙 개구부와 2번 가로변 녹색 차양. 개구부 폭과 돌출량은 추정.
    if (code===36 && L>28.9 && L<29.8) {
      const dark=0x242834;
      // 이문로35길 365 표기 아래 유리문, 파란색 캐노피, 2층의 얇은 손스침과 어두운 돌
      for(const u of [1.94,7.12,12.42,17.75,23.43]){
        box(u,base+pitch*.927,.267,3.51,.093,.582,u<10?0x345e7c:slate);
        box(u,base+pitch*.885,.487,3.5,.167,.154,u<10?0x234361:dark);
      }
      for(let i=0;i<5;i++){
        const x=2.52+i*w;
        box(x,base+pitch+1.01,.15,w-.216,.064,.079,dark);
        for(let j=0;j<28;j++)box(x+(j-13.5)*(w-.29)/28,base+pitch+.721,.145,.021,.566,.027,slate);
      }
      // 은행 셔터의 파란 유리문과 손잡이. 나머지 유리도 문짝과 상인방을 분리한다.
      for(const m of [1.981,6.87,10.344,23.63]){
        box(m,base+1.574,.118,.065,2.425,.12,0x1d2126);
        box(m,base+2.695,.136,2.184,.098,.123,0x171e25);
        for(const side of [-1,1]) {
          box(m+side*.918,base+1.514,.101,.069,2.47,.138,0x141b23);
          box(m+side*.127,base+1.625,.222,.039,.655,.051,silver);
          for(const q of [-1,1])box(m+side*.127,base+1.625+q*.282,.119,.038,.038,.227,slate);
        }
      }
      // 검은 전면 돌띠와 은색 세로 방충망. 실제 가게의 글자는 현장에서 판독한 숫자만 쓴다.
      for(const u of [10.212,15.273])box(u,base+h*.52,.152,.251,h*.944,.203,0x353638);
      for(let j=0;j<34;j++)box(11.408+j*.115,base+pitch*1.41,.149,.036,pitch*.59,.073,0x787d7e);
      for(const u of [10.403,15.476])box(u,base+pitch*1.771,.13,4.635,.18,.271,0x353437);
      box(1.965,base+pitch*.931,.563,3.541,.059,.071,0x367dae);
      box(.464,base+1.688,.128,.773,2.249,.068,0xc1c9cc);
      for(const y of [1.395,1.872,2.48])box(.464,base+y,.169,.748,.086,.027,0x366584);
    } else if(code===36 && L<12.) {
      const corner=L>9.21;
      const m=w*.5, r=w*1.5;
      box(mid,base+pitch*.886,.132,L-.184,.086,.313,slate);
      box(mid,base+pitch*1.883,.154,L-.184,.156,.342,0xb0532a);
      for(const x0 of [m,r]) {
        const rgb=corner?(x0===m?0x57267e:0x74212b):x0===m?0x3d3730:0x252422;
        box(x0,base+pitch*.807,.176,w-.256,.876,.267,rgb);
        box(x0,base+pitch*.924,.239,w-.244,.066,.272,0x776e64);
        box(x0,base+pitch*1.799,.151,w-.163,.603,.218,corner && x0===r?0xb8b5aa:0xb85631);
        box(x0,base+pitch*.659,.357,w-.459,.095,.746,!corner && x0===r?0xcb8f30:0x313236);
        for(const sign of [-1,1]) {
          box(x0+sign*.816,base+1.404,.128,.076,2.427,.17,0x1a1c1b);
          box(x0+sign*.097,base+1.346,.172,.03,.622,.061,0xb6bbb9);
        }
      }
      // 상표 모사와 가짜 상호를 피하고 현장 띠와 차양의 형태와 색을 맞춘다.
      if(!corner){
        for(const y of [.718,.896])box(m,base+pitch*y,.318,w-.396,.067,.027,0xad9169);
        box(r,base+pitch*.643,.695,w-.49,.149,.081,0xc69839);
      }else{
        for(const s of [-1,1])box(m+s*1.367,base+pitch*.806,.325,1.355,.216,.054,0x99be42);
        for(const y of [.713,.912])box(r,base+pitch*y,.321,w-.336,.074,.03,0xc69839);
      }
    } else if (code===35 && L>45) {
      const u=L*.62;
      for (const side of [-1,1]) box(u+side*2.45,base+1.995,.185,.32,3.99,.387,stone);
      box(u,base+4.12,.44,5.33,.26,.91,silver);
      box(u,base+3.98,.878,5.28,.09,.112,slate);
      for(const side of [-1,1])box(u+.09*side,base+1.13,.112,.033,.57,.053,silver);
    } else if (code===37 && L>20) {
      const u=.70*L, aw=.23*L;
      box(u,base+3.08,.31,aw,.104,.65,0x266048);
      box(u,base+2.946,.60,aw,.21,.078,0x25533f);
      for(const side of [-1,1]) box(u+side*(aw/2-.079),base+2.97,.28,.054,.071,.53,slate);
    }
    if (!east) return true;
  }
  if (code===39) return true;
  const origin=east?20.64-base:flank?podium:0;
  const pitch=east||flank?(height-origin)/20:fh;
  if (pitch<=0) return true;
  if(code===23 && Math.abs(f.x+4884.35)<.04 && Math.abs(f.z+10752.95)<.04){
    // 25번에서 보이는 206동 기단의 긴 유리 사이 벽기둥. 기단 아래는 녹지에 가려진다.
    const cap=10.937;
    box(mid,base+cap-.115,.034,L-.07,.218,.176,0x202429);
    for(let j=0;j<=5;j++){
      const u=.192+(L-.384)*j/5;
      box(u,base+cap*.49,.114,.289,cap*.979,.319,0x363638);
      box(u+.135,base+cap*.487,.247,.028,cap*.963,.059,0x494848);
      if(j===5)continue;
      const bay=(L-.384)/5;
      for(let i=1;i<7;i++)box(u+bay*.5,base+cap*.133*i,.028,bay-.227,.038,.073,0x343639);
    }
    box(L*.672,base+(height+cap)*.5,.016,.045,height-cap-.087,.046,0x62666b);
    return true;
  }
  if(code===24 && Math.abs(f.x+4879.35)<.036 && Math.abs(f.z+10741.15)<.036){
    // 206동 오목한 측면의 세대별 돌출 발코니. 바깥벽 끝과의 폭은 추정치다.
    for(let j=4;j<18;j++){
      const y=base+j*fh, u=4.29;
      box(u,y+.036,.518,1.876,.219,1.076,0xbdc0be);
      box(u,y+1.198,1.027,1.861,.059,.071,0x9b9e9d);
      for(const s of [-1,1]){
        box(u+s*.901,y+1.203,.53,.052,.055,1.039,silver);
        box(u+s*.901,y+.678,1.024,.043,1.091,.055,slate);
        for(let i=0;i<5;i++)box(u+s*.901,y+.675,.091+.179*i,.023,1.037,.028,slate);
      }
      for(let i=1;i<12;i++) box(u-.9+.15*i,y+.673,1.027,.028,1.031,.025,slate);
    }
    return true;
  }
  if(code===22 && Math.abs(f.x+4932.5)<.035 && Math.abs(f.z+10806.65)<.035) {
    // 101동 뒤쪽의 짙은 기단과 낮은 포털, 전면 회색 패널. 203동 루버와 구분한다.
    lagGate3(f,box,ground);
    const edge=8.195;
    box(mid,base+edge-.034,.036,L-.071,.104,.119,0x4d4946);
    for(const u of [.246,.811])box(L*u,base+(edge+height)/2,.014,.041,height-edge-.081,.051,0x696a70);
    box(L*.473,base+3.561,.074,2.87,.183,.16,0xa39d95);
    for(const u of [L*.473-1.239,L*.473+1.239])box(u,base+1.792,.08,.291,3.535,.193,0xaba59d);
    return true;
  }
  if (code===22 || code===23) {
    const cap=code===22?9.873:4.89;
    for(const x of [.32,.69])box(x*L,base+(height+cap)*.5,.012,.043,height-cap-.08,.039,stone);
    box(mid,base+cap-.329,.076,L-.047,.642,.215,0x414042);
    box(mid,base+cap+.041,.132,L-.035,.083,.272,slate);
    if(code===22) {
      // 1번 좌측의 암회색 금속 프레임, 양측 배수관과 돌출된 두 개의 벽등.
      for(const u of [.158,L-.158]){
        box(u,base+4.67,.109,.238,9.109,.248,stone);
        box(u+.123,base+4.817,.192,.027,8.144,.046,0x64615d);
      }
      for(const u of [.311,.409]){
        box(L*u,base+6.39,.141,.178,.18,.309,0x7c7c77);
        box(L*u,base+6.377,.307,.147,.151,.03,0x626766);
      }
      for(const s of [-1,1])box(1.165+s*.152,base+1.291,.18,.088,1.088,.153,0x394249);
    }
    for(const y of code===22?[3.953,7.581]:[2.7]){
      for(const u of [.318,.691]){
        for(let j=-5;j<=5;j++)box(u*L,base+y+j*.084,.049,L*.319,.043,.11,0x292d31);
        for(const s of [-1,1])box(u*L+s*L*.161,base+y,.057,.063,.987,.132,0x38393b);
      }
    }
  } else if (code===26) {
    for(let i=1;i<6;i++) box(i*L/6,base+height*.5,.08,.132,height-.04,.183,slate);
  } else if (code===25 || east || code===34) {
    for(let i=1;origin+i*pitch<height;i++)
      box(mid,base+origin+i*pitch+.012,.023,L-.042,.068,.071,silver);
  } else {
    const n=Math.max(1,Math.round(L/3.2)), w=L/n, cap=Math.min(10,Math.floor((height-origin)/pitch));
    const rail=code===24 ? 0xe1dfd9 : 0x9ca5aa;
    for(let j=0;j<n;j++) {
      if (code===31 && (j<2 || j>=n-5)) continue;
      const u=(j+.5)*w;
      for(let i=1;i<cap;i++) {
        const y=base+origin+i*pitch;
        box(u,y+pitch*.16,.091,w*.834,.093,.212,stone);
        box(u,y+pitch*.413,.171,w*.811,.044,.059,rail);
        for(const s of [-1,1]) box(u+s*.393*w,y+pitch*.292,.16,.039,pitch*.24,.046,rail);
      }
    }
  }
  return true;
}

// 공동 재료의 방, 블라인드, 반사광, 창호 마스킹과 동번호 글리프를 그대로 이용한다.
// 실측 건축물 높이와 입면의 보이는 유리 띠 수가 다를 수 있다.
export const RESOLVED_ESTATE_GLSL = `
      float ec=floor(-vTxt.x+.5);
      bool lag=ec<24., east=ec==27. || ec==28., flank=ec==33.;
      float entrance=ec==27.?top-62.274:ec==28.?top-61.508:21.2;
      bool shopFace=(ec>=35. && ec<=38.) || (east && y<entrance);
      float x=lu/L;
      float lineFade=1.-smoothstep(.018,.18,max(fwW.x,fwW.y));
      float micro=1.-smoothstep(.006,.055,max(fwW.x,fwW.y));
      float stoneJoint=max(fBand(abs(fract(lu/1.24)-.5),.490,.505),
                           fBand(abs(fract(y/.62)-.5),.481,.505));
      float tileVar=fHash(vec3(floor(vec2(lu/1.24,y/.62)),seed));
      float grain=dot(photo,vec3(.30,.59,.11));
      float chip=fHash(vec3(floor(vec2(lu,y)*116.),seed));
      vec3 slabTile=vec3(.41,.404,.396) * (.81+.16*grain+.105*tileVar-.32*stoneJoint*lineFade + (chip-.5)*.18*micro);
      vec3 basalt=slabTile*vec3(.284,.316,.35);
      vec3 pearl=vec3(.797,.796,.762)*(.854+.18*grain);
      vec3 smoke=vec3(.205,.213,.238)*(.825+.23*grain);
      float bottom=(east || flank)?entrance:0.;
      float pitch=bottom>0.?(top-bottom)/20.:fh;
      fi=floor((y-bottom)/pitch);
      fy=fract((y-bottom)/pitch);
      overM=.96;
      #if defined(ESTATE_IMUN)
        ${IMUN_GLSL}
      #elif defined(ESTATE_DECK)
        ${DECK_GLSL}
      #elif defined(ESTATE_WITNESS)
        ${WITNESS_GLSL}
      #else
      if (shopFace) {
        bool station=east || ec==35.;
        float strips=ec==36.?2.:ec==37.?1.:top>15.?4.:top>11.?2.:top>8.?3.:1.;
        float sy=station?(east?entrance:top)/4.:top/strips;
        fi=floor(y/sy); fy=fract(y/sy);
        nb=max(1.,floor(L/(station?7.:4.6)+.5));
        cw=L/nb; bx=lu/cw; bi=floor(bx); fx=fract(bx);
        vec2 q=vec2(fx,fy);
        bool lobby=ec==35. && L>45. && abs(lu-L*.62)<2.33 && y<4.;
        float jamb=fi<.5?.043:station?.137:.063;
        float sill=fi<.5?.028:station?.29:.122;
        float opening=fRect(q,vec2(jamb,sill),vec2(1.-jamb,.79));
        float vert=fBand(abs(fract(fx*4.)-.5),.472,.51);
        float transom=fBand(abs(fy-.59)*sy,-.02,.047);
        float bars=max(vert,transom);
        bool gRetail=ec==36. && L>28.9 && L<29.8;
        float darkStore=gRetail?fBand(x,.314,.538):0.;
        vec3 fascia=ec==36. && L<12. && fi>.5 ? vec3(.672,.159,.045)
          : ec==36. && L<12. ? (L<9.21?vec3(.028,.022,.014):bi<.5 ?
                mix(vec3(.118,.024,.202),vec3(.316,.504,.035),fBand(fy,.804,.868)*fBand(abs(fx-.5),.153,.473))
               :mix(vec3(.233,.034,.054),vec3(.615,.35,.031),fBand(fy,.794,.813)))
          : ec==37. && x>.585 && x<.815 ? vec3(.031,.15,.092) : basalt;
        over=mix(slabTile*1.13,basalt,1.-step(.5,fi));
        over=mix(over,basalt*.486,darkStore);
        float fasciaRow=fBand(fy,.796,ec==36.?.986:.943);
        over=mix(over,fascia,fasciaRow);
        if(gRetail && y>sy && x>.389 && x<.509) {
          float vent=fBand(fract(lu/.092),.458,.97)*lineFade;
          over=mix(over,vec3(.093,.104,.115)*(1.+vent*.467),fBand(fy,.151,.781));
          opening=0.;
        }
        float recess=fRect(q,vec2(jamb-.023,sill-.02),vec2(1.-jamb+.023,.806));
        over=mix(over,vec3(.044,.052,.06),recess);
        if (lobby) {
          opening=fBand(y,.025,3.96);
          bars=max(fBand(abs(fract((lu-L*.62)/1.13)-.5),.46,.52),fBand(abs(y-2.93),-.02,.044));
          over=vec3(.096,.11,.126);
        }
        metalM=bars*opening;
        over=mix(over,vec3(.078,.086,.095),metalM);
        glassM=opening*(1.-bars);
        shopM=glassM*.59; reveal=lobby?.76:fi<.5?.57:.691;
        rP=q*vec2(cw,sy); rS=vec3(cw,sy,6.2); rK=fi<.5?1.:2.;
        if(ec==36. || ec==37.) {
          // 유리의 상부는 외부, 하부는 낮은 실내를 비춘다. 차양 그림자는 해당 창 구간 안에서만 보인다.
          float part=fract(fx*4.);
          float vignette=1.-.44*smoothstep(.34,.493,abs(part-.5));
          float trans=fHash(vec3(floor(lu*1.21),fi,seed));
          float curtain=step(.77,trans)*fBand(fy,.192,.759)*step(.5,fi);
          vec3 bluish=mix(vec3(.012,.023,.033),vec3(.043,.093,.121),
                        (.138+.671*fy+.119*trans)*vignette);
          bluish*=1.-.49*smoothstep(.645,.784,fy);
          bluish=mix(bluish,vec3(.087,.073,.071)*(.72+.451*lineFade*fBand(fract(y/.087),.43,.921)),curtain);
          if(ec==36. && L<12. && fi>.5)bluish=mix(bluish,vec3(.24,.079,.036),step(.425,fx)*.659);
          over=mix(over,bluish,glassM);
          shopM=0.;
          glassM*=.421*(1.-.694*curtain);
          depthM=.154;reveal=.621;
          rK=fi<.5?1.:2.;
          if(ec==37. && L>31.6 && L<31.85) {
            bool yellow=lu<5.064, wash=lu>=5.064 && lu<10.232;
            bool market=lu>=15.384 && lu<28.092;
            bool eastern=lu>=28.092;
            float a=yellow?.16:wash?5.19:market?15.54:eastern?28.25:10.38;
            float b=yellow?4.96:wash?10.08:market?27.90:eastern?L-.14:15.17;
            float baysF=market?8.:yellow||wash||eastern?3.:4.;
            float fw=(b-a)/baysF,fxF=fract((lu-a)/fw);
            float frameF=fBand(abs(fxF-.5)*fw,fw*.5-.043,fw*.5+.011);
            float barF=max(frameF,fBand(abs(y-2.671),-.02,.04));
            float paneF=fBand(lu,a,b)*fBand(y,.323,3.574)*(1.-barF);
            vec3 tintF=mix(vec3(.018,.028,.033),vec3(.053,.072,.079),.28+.56*fy);
            if(!yellow && !wash && !market && !eastern && y>1.229)tintF=slabTile*1.194;
            over=mix(basalt*.53,tintF,paneF);
            glassM=paneF*.638;metalM=barF;
            rP=vec2(fxF*fw,y);rS=vec3(fw,3.697,6.41);rK=1.;
            if(y>3.61){
              over=yellow?vec3(.679,.454,.083):market?vec3(.009,.044,.028):basalt*.42;
              if(eastern)over=basalt*(.274+.284*lineFade*fBand(fract(lu/.23),.35,.91));
              if(yellow || wash || market){
                fBox=market?vec2(4.829,.767):yellow?vec2(2.736,.727):vec2(1.456,.679);
                float uName=market?20.22:yellow?1.74:7.061;
                float ink=fText(vec2((lu-uName)/fBox.x,(y-4.233)/fBox.y)+.5,market?102.:yellow?103.:104.);
                over=mix(over,wash?vec3(.543,.087,.048):pearl,ink);
                if(wash)over=mix(over,vec3(.031,.156,.475),fBand(lu,7.979,9.35)*fBand(y,4.163,4.36));
              }
              metalM=0.;glassM=0.;
            }
          }
          if(gRetail) {
            float tint=fBand(lu,.298,10.884)*fBand(y,.271,1.921)*fBand(fx,.049,.957)*(1.-bars);
            vec3 bluePrint=mix(vec3(.014,.129,.383),vec3(.007,.045,.09),smoothstep(.596,1.877,y));
            over=mix(over,bluePrint,tint);
            glassM*=1.-.89*tint;
            float band=fBand(abs(lu-2.022),-.05,1.751)*fBand(fy,.702,.848)*step(y,sy);
            fBox=vec2(1.126,.675);
            float verified=fText(vec2((lu-2.022)/fBox.x,(y-.761*sy)/fBox.y)+.5,127.);
            over=mix(over,vec3(.014,.023,.036),band);
            over=mix(over,pearl,verified);
            overM=max(overM,verified);glassM*=1.-max(band,verified);
            float highlight=fBand(lu,.918,3.213)*fBand(y,1.752,1.94)*fBand(abs(fract(lu/.792)-.5),.14,.34);
            over=mix(over,slabTile*1.382,highlight);
            if(fi>.5 && lu>11.7 && lu<15.45){
              float line=fBand(fract(lu/.104),.02,.46)*lineFade;
              over=mix(over,vec3(.251,.297,.342)*(.74+.48*line),fBand(fy,.127,.65));
              glassM=0.;
            }
          }
        }
      } else if (ec==39. || (flank && y<bottom)) {
        over=mix(basalt,slabTile,smoothstep(.35,.37,y));
        if(ec==39. && L<3.4 && top>45.)over=basalt*(.536+.185*lineFade);
      } else if (lag || ec==25. || ec==26. || east || ec==34.) {
        float sawn=fBand(fract(y/.445),.906,1.)*(.374+.626*lineFade);
        float horiz=fBand(fy,.0,.19);
        if (lag && vNum==206.) {
          over=mix(pearl,smoke*1.937,fBand(x,.672,1.06))*(1.-.263*sawn-.077*stoneJoint*lineFade);
          if(y<10.937){
            float col=fract((lu-.192)/((L-.384)/5.));
            float panel=fBand(col,.116,.885)*fBand(y,.367,10.71);
            over=mix(basalt*.421,slabTile*.678,panel);
            glassM=panel*.138;
          }
        } else if (lag && vNum==101.) {
          float central=fBand(x,.246,.811);
          over=mix(vec3(.232,.258,.302),pearl,central)*(1.-.164*stoneJoint*lineFade-.12*sawn);
          if(y<8.195) {
            over=slabTile*vec3(.249,.238,.23);
            float access=fBand(x,.363,.58)*fBand(y,.03,3.51);
            glassM=access*.496;
            over=mix(over,vec3(.022,.026,.031),access);
            over=mix(over,vec3(.175,.163,.142),fBand(abs(x-.473),-.016,.006)*access);
          } else {
            // 110번에서 128동에 절반쯤 가려지는 101동 측면의 흰 영문 세로 표기.
            fBox=vec2(13.17,1.91);
            float mark=fText(vec2((y-40.12)/fBox.x,(.121*L-lu)/fBox.y)+.5,125.);
            over=mix(over,vec3(.866,.865,.827),mark);
            overM=max(overM,mark);
          }
        } else if (lag) {
          float stripe=fBand(x,.689,1.02);
          over=mix(pearl,ec==23.?smoke:slabTile*1.26,stripe);
          over*=1.-.385*sawn-.087*stoneJoint*lineFade;
          float cap=ec==22.?9.873:4.89;
          if(ec==23. && y>=cap && y<9.14)over=basalt*(.537+.193*fBand(y,8.93,9.14));
          if(y<cap){
            float slot=max(fBand(x,.158,.478),fBand(x,.531,.851));
            float rows=ec==22.?max(fBand(y,3.467,4.44),fBand(y,7.094,8.067)):fBand(y,2.214,3.186);
            float vent=slot*rows;
            float louver=fBand(fract(y/.084),.1,.56);
            vec2 grid=abs(fract(vec2(lu/1.052,y/.783))-.5);
            float revealGap=max(fBand(grid.x,.49,.515),fBand(grid.y,.488,.515));
            vec3 cutStone=slabTile*(1.06+.13*tileVar-.27*revealGap*lineFade);
            over=mix(mix(basalt,cutStone,step(.47,y)),vec3(.014,.017,.020)*mix(1.61,1.+louver,lineFade),vent);
            over=mix(over,basalt*.395,smoothstep(cap-.68,cap-.61,y));
            metalM=vent;
          }
        } else if (ec==26.) {
          bool slim=vNum==201.;
          float flute=fBand(abs(fract(6.*x)-.5),slim?.435:.356,.51);
          over=mix(slabTile*(slim?.69:1.29),smoke,flute);
          float central=slim?fBand(x,.142,.208):fBand(x,.421,.57);
          over=mix(over,basalt,central);
          glassM=central*fBand(fy,.32,.73)*.637;
        } else {
          bool deep=vNum==121. || vNum==210. || vNum==208.;
          vec3 plain=vNum==419.?vec3(.125,.132,.178):deep ? vec3(.792,.785,.776) : east ? vec3(.57,.58,.613) : vNum==111. ? vec3(.575,.546,.617) : vec3(.683,.675,.685);
          vec3 band=vNum==419.?vec3(.211,.219,.258):deep ? vec3(.158,.178,.21) : vNum==111.?plain*.85:smoke*1.33;
          over=mix(plain,band,horiz)*(.858+.219*grain-.138*sawn-.138*stoneJoint*lineFade);
          if (ec==34.) {
            over=mix(over,mix(smoke,pearl,horiz),fBand(x,.737,1.03));
          }
          if (!east && y<(ec==34.?7.6:vNum==208.?3.95:deep?11.9:8.77)) {
            over=mix(slabTile*(ec==34.?.623:1.1),basalt,fBand(fy,.012,.083));
          }
        }
        if (vNum>.5) {
          float number=floor(vNum+.5);
          float h=lag?1.65:ec==26.?2.56:2.22;
          float w=lag?2.94:ec==26.?4.32:3.88;
          float nc=lag?(number==101.?.582:number==206.?.231:ec==22.?.281:.322):number==201.?.389:number==208.?.36:ec==26.?.77:.5;
          float cy=lag?(number==101.?18.74:number==206.?21.84:ec==22.?18.1:19.7):number==101.?24.1:number==111.?24.6:
             number==121.?31.8:number==102.?37.2:number==202.?40.5:
             number==201.?42.1:number==208.?33.81:number==210.?38.3:number==320.?52.6:number==419.?39.5:35.9;
          vec2 glyph=vec2((lu-nc*L)/w,(y-min(top-1.65,cy))/h)+.5;
          fBox=vec2(w/3.,h);
          float outline=fDigits(glyph+vec2(.012,.027),number,3.);
          float ink=fDigits(glyph,number,3.);
          bool dark=lag || number==101. || number==202. || number==205. || number==121. || number==210. || number==208.;
          over=mix(over,vec3(.027,.035,.042),outline*.899);
          over=mix(over,dark ? vec3(.017,.022,.026) : vec3(.923,.927,.919),ink);
          overM=max(overM,ink);
        }
      } else if(ec==29. && L>18.53 && L<18.69 || ec==30. && L>28.36 && L<30.81) {
        // 201동 실버 수직재와 208동 백색 가로재. 같은 폭의 유사면은 현장 면의 간격과 색을 연장한다.
        bool tall=ec==29.;
        nb=tall?7.:max(1.,floor(L/3.37+.5));cw=L/nb;bx=lu/cw;bi=floor(bx);fx=fract(bx);
        float rib=tall?fBand(abs(fx-.5),.437,.52):fBand(fy,.0,.238);
        float opening=fRect(vec2(fx,fy),vec2(.109,.079),vec2(.892,.792));
        if(!tall)opening=fRect(vec2(fx,fy),vec2(.044,.266),vec2(.956,.922));
        float mullion=fBand(abs(fx-.5),-.015,.019);
        over=mix(tall?basalt*.692:vec3(.075,.106,.134),tall?slabTile*1.63:pearl,rib);
        over=mix(over,vec3(.036,.076,.096),opening);
        glassM=opening*(1.-mullion)*.614;
        metalM=max(mullion*opening,rib*.337);
        reveal=.707;rP=vec2(fx*cw,fy*pitch);rS=vec3(cw,pitch,3.91);rK=0.;
        if(tall && y<4.44) {
          glassM=0.;
          over=y>4.01?slabTile:vec3(.012,.017,.024);
          openM=fBand(x,.315,.649)*step(y,3.98)*.347;
        }
      } else {
        nb=max(1.,floor(L/3.2+.5)); cw=L/nb;
        bx=lu/cw; bi=floor(bx); fx=fract(bx);
        bool wings=ec==31. && (bi<2. || bi>=nb-5.);
        bool stair=!wings && (ec==31. || ec==33.) && abs(bi+.5-nb*.5)<1.25;
        bool darkBay=ec==32. || stair || (ec==30. && mod(bi,4.)<1.);
        vec2 q=vec2(fx,fy);
        over=mix(pearl,darkBay?smoke:slabTile*1.35, fBand(fx,.063,.937));
        if (wings) {
          over=mix(smoke,pearl,fBand(fy,.008,.186));
        } else if (fi<1.) {
          over=mix(slabTile,basalt,fBand(fx,.081,.919)*fBand(fy,.04,.913));
        } else {
          vec2 lo=stair?vec2(.295,.383):vec2(.098,.178);
          vec2 hi=stair?vec2(.705,.778):vec2(.902,.874);
          float opening=fRect(q,lo,hi);
          float recess=fRect(q,lo-.031,hi+.031);
          over=mix(over,vec3(.068,.076,.082),recess);
          float mullion=max(fBand(abs(fx-.5)*cw,-.01,.041),fBand(abs(fy-.421)*pitch,-.01,.037));
          if (!stair) mullion=max(mullion,fBand(abs(abs(fx-.5)-.208)*cw,-.01,.024));
          float rails=stair?0.:max(fBand(abs(fy-.413)*pitch,-.022,.029),
             fBand(fy,.178,.413)*fBand(abs(fract((fx-.5)*cw/.126)-.5),.431,.504)*lineFade);
          metalM=opening*max(rails,mullion);
          over=mix(over,mix(vec3(.207,.202,.199),vec3(.71,.729,.743),rails),metalM);
          glassM=opening*(1.-max(rails,mullion));
          rP=q*vec2(cw,pitch); rS=vec3(cw,pitch,3.88); rK=stair?-1.:0.;
          reveal=(stair?.63:.923)*mix(.48,1.,fRect(q,lo+.021,hi-.027));
        }
      }
      #endif
`;
