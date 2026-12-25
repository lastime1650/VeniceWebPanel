/** 이문로35길 신축과 천장산로6길 기존 주택.
 *  번호 방향이 확인되지 않는 주동은 거리뷰에 드러난 창·색 띠·혼합 기단만 지정한다.
 *  나머지 주거동과 가린 면은 공용 주택 모델을 유지한다. */
import type {Footprint,BuildingFace} from './buildingFaces';
import type {TitleMatch} from './naruteoBuildingFix';
import type {DeckBox} from './resolvedEstatesBridge';
import {imunChurchTrim, IMUN_CHURCH_GLSL} from './resolvedEstatesChurch';

const observed:Record<number,Record<number,number[]>>={
  // 1번 104°·149°, 109번 동측. 북측 동군은 녹회색과 브론즈색, 남측은 진회색·백색이다.
  102:{135:[17]},
  103:{135:[11]},
  105:{120:[2,3,5,7,10,11,12,14,26,28],121:[31,33,35],122:[19,21,23],135:[15,0]},
  104:{120:[9,11,13,22],121:[31,33],122:[18,24,26,29],135:[0,14]},
  // 145~149번 도로측. 보이는 양면 번호는 135 코드 지정과 아래의 길이 대조를 모두 거친다.
  106:{135:[17]},
  107:{135:[7,11]},
  202:{120:[2,4,6,10],125:[13,15,18,20,22],135:[0,17]},
  203:{120:[2,4,6,12,14],125:[9,16],135:[0,7]},
  204:{120:[1],125:[0],135:[11],136:[2]},
  205:{120:[12,14,16,20,22,24],125:[23,26],135:[11]},
  206:{120:[0,14,16],125:[12],135:[1]},
  207:{136:[8,10,12,16]},
  208:{135:[19]},
  209:{123:[1,40,42,44,45],124:[13,14,33,34,36,38]},
  210:{123:[5,9,11,35,37],125:[20,22,24,26,28,30,32]},
  201:{120:[11,15,16,17,36,38,40,42],125:[44,46,49,51]},
};
const annexes:Record<string,number>={
  '이문아이파크자이 IM594':126,
  '이문아이파크자이 1단지 상가':127,
  '이문아이파크자이 2단지 근린생활시설':128,
  '이문아이파크자이 커뮤니티센터':129,
  '이문아이파크자이 108동 기단':129,
};
export function imunFace(plan:Footprint,title:TitleMatch) {
  const {dong,site}=title;
  if(site==='래미안 라그란데' && (dong===127 || dong===128)) {
    // 109번 000·329도에서 확인되는 127·128동의 삼분할 창과 실외기 루버.
    const side=dong===127?[20,21,23,27]:[15,17,19];
    for(const j of side){
      plan.faces[j].paint=-134;
      if(plan.front?.face===j)plan.front=null;
      if(plan.corner?.face===j)plan.corner=null;
    }
    return true;
  }
  if(site==='이문아이파크자이'){
    const walls=observed[dong];
    if(!walls)return false;
    for(const [c,ii]of Object.entries(walls))for(const j of ii) {
      const f=plan.faces[j];
      if(f&&f.length>2.2)f.paint=-Number(c);
    }
    return true;
  }
  if(site==='이문동교회'){
    plan.front=plan.corner=null;
    plan.faces.forEach((f,j)=>{f.paint=j===0?-137:j===5?-138:-139;});
    return true;
  }
  if(dong)return false;
  const mark=annexes[site],red=site==='천장산로6길 적벽돌 공동주택',marble=site==='천장산로6길 석재 주택';
  if(!mark&&!red&&!marble)return false;
  plan.front=plan.corner=null;
  plan.faces.forEach((f,i)=>{
    if(red||marble)f.paint=-(red?(i===2?130:131):(i===2?132:133));
    else f.paint=f.length>=3.08 && (f.clear||mark===126)?-mark:-39;
  });
  return true;
}

const dark=0x24282c,trim=0x51585b,steel=0xb0b5b4,stone=0xb6b3ad;
// 140·141번 이문로30길. IM594의 세 상가면과 1단지 상가의 단차를
// 구분한다. H는 가장 낮은 기초부터의 값이며 단지 내 지표가 6m까지 다르다.
function imunMall(f:BuildingFace,base:number,H:number,B:DeckBox,office:boolean){
  const L=f.length;
  const bend=office&&Math.abs(L-29.606)<.025;
  const south=office&&Math.abs(L-44.026)<.025;
  const north=office&&Math.abs(L-29.365)<.025;
  if(office&&!bend&&!south&&!north)return false;
  const low=office?1.09:L>36.53&&L<36.60?5.43:Math.abs(L-19.024)<.025?4.48:
    Math.abs(L-9.917)<.025?3.97:Math.abs(L-38.614)<.025?3.51:2.79;
  const darkSill=base+low;
  const day=office?4.59:(H-low)/3;
  const bays=Math.max(1,Math.round(L/4.82)),w=L/bays;
  const cap=darkSill+day*3;
  const terra=0xa85c41,bronze=0x573e35;
  // The recessed opening under the soffit is optically dark, not an invented through passage.
  for(let i=0;i<bays;i++){
    const x=(i+.5)*w;
    const gap=bend&&i===1;
    const rust=bend||north&&x<14.7||south&&x>L-15||!office&&Math.abs(L-19.024)<.025;
    const tint=rust?terra:stone;
    if(!gap)B(i*w+.111,(cap+base)/2,.083,.216,cap-base,.18,tint);
    for(let j=0;j<3;j++){
      const y=darkSill+day*j;
      B(x,y+day*.974,.069,w-.063,.169,.181,tint);
      if(gap){
        if(j===1){
          B(x+w*.45,y+.956,.168,w-.083,.064,.068,steel);
          for(let a=.214;a<w-.17;a+=.19)B((i+.45)*w+a,y+.447,.14,.027,1.002,.038,steel);
        }
        continue;
      }
      if(!(bend&&i===0&&j>0)){
        for(const q of [-1,0,1])B(x+q*w*.248,y+day*.424,.071,.053,day*.733,.148,0x34363a);
        B(x,y+day*.573,.081,w-.205,.056,.172,trim);
      }
      B(x,y+day*.769,.162,w-.105,.089,.348,office?bronze:trim);
      if(j===0){
        for(const s of [-1,1])B(x+s*.109,y+1.287,.163,.034,.662,.062,steel);
        // Blue and yellow awnings in 141. Promotional cloths and contact details omitted.
        const cloth=bend&&(i===3||i===4)||north&&i===0;
        if(cloth){
          const c=i===4?0x20426b:0xe5ae29;
          B(x,y+day*.709,.587,w-.089,.064,1.197,c,.314);
          B(x,y+day*.709-.259,1.148,w-.086,.201,.046,c);
          for(const a of [-1,1])B(x+a*w*.43,y+day*.709-.377,.562,.037,.048,1.181,trim,-.375);
        }else{
          B(x,y+day*.743,.243,w-.157,.091,.524,dark);
        }
      }
    }
  }
  if(bend||south){
    const w=bend?L:13.75,u=bend?L/2:L-w/2;
    B(u,cap+.083,.599,w,.246,1.396,dark);
    B(u,cap+.206,1.263,w,.507,.147,trim);
    B(u,cap-.087,1.106,w,.039,.074,0xb58a46);
    if(bend){
      B(1.11,base+H*.344,.172,.687,H*.681,.383,terra);
      for(const t of [.878,1.173,1.435])B(t,base+H*.345,.366,.103,H*.681,.157,bronze);
      B(0.69*w/bays,cap-4.615,.133,1.36*w/bays,.073,.206,0xd4a550);
    }
  }else if(office){
    B(L/2,cap+.138,.142,L-.053,.397,.331,dark);
  }else{
    B(L/2,cap-.145,.106,L-.037,.238,.238,trim);
    if(Math.abs(L-9.917)<.025||Math.abs(L-19.024)<.025){
      const k=Math.abs(L-9.917)<.025?L:Math.min(11,L);
      for(let j=0;j<9;j++)B(k/2,cap-2.174+j*.193,.185,k,.081,.294,trim,.155);
      for(let j=.073;j<k;j+=1.795)B(j,cap-1.41,.295,.065,1.836,.148,steel);
    }
  }
  return true;
}

export function imunTrim(f:BuildingFace,base:number,H:number,B:DeckBox,ground?:(x:number,z:number)=>number){
  const k=-(f.paint??0),L=f.length,m=L*.5;
  if(k>=137&&k<=139)return imunChurchTrim(f,base,H,B,ground);
  if(k===135) {
    const bronze=L>11.06||(L>10.15&&L<10.28);
    const seam=L>10.42&&L<10.64?33.1:L>11.?23.4:L<9.93||L>10.29?20.25:18.47;
    B(m,base+seam-.073,.092,L-.059,.131,.22,trim);
    for(const x of [.085,L-.085])B(x,base+(H+seam)*.5,.069,.126,H-seam,.179,bronze?0x815d49:0xa6abaf);
    return true;
  }
  if(k===136&&L>18.){
    B(m,base+15.98,.09,L-.069,.286,.206,trim);
    B(m,base+17.61,.091,L-.067,.143,.195,steel);
    return true;
  }
  if(k===136){
    for(let x=.434;x<L-.025;x+=.938)B(x,base+(H+18.64)/2,.098,.131,H-18.64,.241,0xcdd0cf);
    B(m,base+18.551,.107,L-.013,.141,.26,steel);
    return true;
  }
  if(k===134){
    // 주동 사이 측벽과 3.85 / 6.51 / 8.02m 세 모듈. 가까이에서만 보이는 돌출 깊이는 추정.
    if(L>9.25)return true;
    const h=(H-.69)/12,vent=L<4.25 || L>7.1;
    const bay=vent?(L<4.25?[[.616,.31]]:[[.271,.163],[.615,.313]]):[[.19,.348],[.64,.196]];
    B(m,base+4*h-.156,.083,L-.055,.139,.216,trim);
    B(m,base+4*h-.061,.088,L-.048,.069,.23,0x9c9a96);
    if(L<=7.1){
      B(m,base+3.76,.099,L-.051,.21,.236,0xb9b6ae);
      B(m,base+3.94,.118,L-.044,.105,.312,0xddd9d3);
      for(const r of [-1,1])B(m+L*.349*r,base+1.946,.088,.23,3.845,.188,0xc6c6c2);
    }
    for(let i=L>7.1?1:2;i<12;i++){
      const y=base+i*h;
      if(vent) {
        const x=.575;
        for(let j=0;j<12;j++)B(x,y+.481+j*.151,.058,.995,.059,.142,0x363a3d,.259);
      }
      for(const [u,v]of bay){
        const x=u*L,w=v*L;
        B(x,y+h*.131,.096,w+.09,.087,.203,trim);
        B(x,y+h*.858,.052,w+.104,.071,.127,dark);
        B(x+(w>1.9?-.18:0),y+h*.493,.074,.048,h*.714,.162,dark);
        B(x,y+h*.412,.055,w,.051,.128,0x363c43);
      }
    }
    return true;
  }
  if(k>=130&&k<=133) {
    const red=k<=131,front=k===130||k===132;
    const floors=red?2:3,h=(H-.27)/floors;
    if(front){
      // 엇갈린 창틀과 도로를 마주 보는 외창. 무광 금속 지붕 끝과 창대.
      const n=red?7:4,w=L/n;
      for(let i=0;i<n;i++){
        const x=(i+.5)*w;
        for(let j=0;j<floors;j++){
          const a=base+j*h;
          const clear=red?w- .091:w*.628, border=red&&j===0?0xb6c1bb:dark;
          const bottom=a+(red?.169:.274)*h, top=a+(red?.876:.798)*h;
          B(x,bottom,.157,clear+.109,.122,.327,j===0?stone:trim);
          B(x,top,.133,clear+.064,.068,.274,trim);
          for(const sign of [-1,1])B(x+sign*clear*.493,(top+bottom)/2,.127,.061,top-bottom,.234,border);
          B(x,(top+bottom)/2,.118,.045,top-bottom,.217,border);
          B(x,bottom+(top-bottom)*.69,.136,clear,.056,.081,border);
        }
      }
      if(red) {
        for(const x of [m-2.93,m+3.17])B(x,base+H*.459,.226,.067,H*.922,.093,0x75473f);
        B(m,base+H*.5-.032,.197,L-.21,.163,.422,0x604236);
      }else {
        B(m,base+.779,.052,L-.128,.132,.213,0x83827d);
        for(const x of [m-w,m+w])B(x,base+H*.535,.057,.214,H*.857,.137,stone);
      }
    }
    B(m,base+H-.119,.174,L+.179,.239,.369,red?dark:0x5b5956);
    if(front) {
      B(m,base+H+.041,.221,L+.31,.119,.581,0x3b3b3a,.153);
      for(let i=0;i<L/.281;i++)B(.08+i*.281,base+H+.109,.213,.035,.048,.594,0x62605b,.153);
    }
    return true;
  }
  if(k===127)return imunMall(f,base,H,B,false);
  if(k===128||k===129){
    if(k===128){
      const west=Math.abs(L-16.26)<.055,market=Math.abs(L-8.322)<.043;
      const corner=Math.abs(L-31.823)<.027,arcade=Math.abs(L-29.331)<.022;
      const n=west?5:market?2:Math.max(1,Math.round(L/4.72)),p=L/n;
      B(m,base+H-.023,.052,L-.012,.135,.178,steel);
      for(let i=0;i<n;i++) {
        const x=(i+.5)*p;
        if(market&&i===0)continue;
        B(x-p*.49,base+2.4,.104,.157,4.796,.248,0x9d9c98);
        B(x,base+3.689,.088,p-.136,.075,.215,trim);
        for(const f of [-1,0,1])B(x+p*.25*f,base+2.041,.056,.068,3.282,.137,dark);
        B(x,base+2.718,.074,p-.122,.081,.164,trim);
        for(const r of [-1,1])B(x+.121*r,base+1.346,.152,.031,.59,.056,steel);
        if(west||(corner&&i<4)||(arcade&&i>4)) {
          const col=west?0x387d54:corner&&i<2?0xce5827:corner?0x615560:0x265088;
          B(x,base+3.464,.566,p-.047,.079,1.167,col,.339);
          B(x,base+3.172,1.104,p-.046,.238,.04,col);
          for(const a of [-1,1])B(x+a*p*.433,base+3.028,.513,.041,.052,1.175,trim,-.371);
        }
      }
      if(west||market||corner){
        B(m,base+H+.555,-.112,L-.132,.067,.073,trim);
        for(let x=.125;x<L;x+=.149)B(x,base+H+.304,-.112,.034,.588,.046,dark);
      }
      if(west||market)for(const x of [.17,L-.181]) B(x,base+(H+.26)/2,.13,.12,H-.26,.113,0xd4d6d5);
      return true;
    }
    const count=1,h=H;
    const bays=Math.max(1,Math.round(L/4.82)),w=L/bays;
    for(let i=0;i<bays;i++){
      const x=(i+.5)*w;
      B(i*w+.117,base+H*.497,.107,.231,H*.994,.272,trim);
      for(let j=0;j<count;j++){
        const y=base+j*h;
        for(let q=-1;q<=1;q++)B(x+q*w*.243,y+h*.424,.081,.056,h*.719,.109,0x393f44);
        B(x,y+h*.575,.094,w-.235,.065,.126,trim);
        B(x,y+h*.918,.175,w-.108,.119,.375,steel);
        if(j===0){
          B(x,y+h*.809,.401,w-.198,.137,.804,0x494f52);
          for(const s of [-1,1])B(x+s*.098,y+1.408,.167,.035,.689,.068,steel);
        }
      }
    }
    return true;
  }
  if(k>=120&&k<=126){
    const count=Math.max(1,Math.round(L/(k===121?1.835:2.76)));
    const podium=k===126&&imunMall(f,base,H,B,true);
    if(L>=4.81) for(let i=0;i<=count;i++){
      const x=.085+(L-.17)*i/count;
      const start=podium?16.55:H*.0725;
      B(x,base+(H*.9695+start)*.5,.064,.149,H*.9695-start,.166,k===124?0x755d51:k===125?0x383f48:0xc3c4c6);
    }
    return true;
  }
  return false;
}

export const IMUN_GLSL=`
  float ipOpening=0.,ipBars=0.;
  vec3 ipGlass=vec3(.064,.088,.101);
  bool ipPlaza=ec==126.&&(abs(L-29.606)<.025||abs(L-44.026)<.025||abs(L-29.365)<.025);
  if(ec==127. || (ipPlaza&&y<16.61)){
    // IM594 ground plane and three tiers follow the 141 street corner. The first mall
    // is on steeper terrain at point 140. Figures refer to the building's lowest bed.
    float ipBase=ipPlaza?1.09:abs(L-36.564)<.031?5.43:abs(L-19.024)<.025?4.48:abs(L-9.917)<.025?3.97:abs(L-38.614)<.025?3.51:2.79;
    float ipStep=ipPlaza?4.59:(top-ipBase)/3.;
    float ipTier=(y-ipBase)/ipStep;
    fy=fract(ipTier);fi=floor(ipTier);
    nb=max(1.,floor(L/4.82+.5));cw=L/nb;bi=floor(lu/cw);fx=fract(lu/cw);
    bool ipFront=ipPlaza&&abs(L-29.606)<.025;
    bool ipRust=ipFront||(ipPlaza&&(L<29.5?lu<14.7:lu>L-15.))||(!ipPlaza&&abs(L-19.024)<.025);
    vec3 ipClay=vec3(.451,.162,.081)*(.851+.183*grain-.345*stoneJoint*lineFade);
    over=ipRust?ipClay:slabTile;
    if(ipTier<0.)over=basalt;
    if(ipTier>=0.&&ipTier<3.){
      ipOpening=fRect(vec2(fx,fy),vec2(.038,.029),vec2(.966,.769));
      ipBars=max(fBand(abs(fract(fx*4.)-.5),.464,.512),fBand(abs(fy-.573)*ipStep,-.028,.037));
      ipGlass=vec3(.051,.073,.081)*(.537+.402*grain+.24*fHash(vec3(bi,fi,seed)));
      vec3 ipStrip=vec3(.043,.044,.051);
      if(ipFront){
        if(fi<1.)ipStrip=bi==3.?vec3(.906,.566,.029):bi==4.?vec3(.048,.239,.481):ipStrip;
        else if(fi<2.&&bi==5.)ipStrip=vec3(.403,.042,.032);
        if(lu>1.45*cw&&lu<2.45*cw){over=vec3(.022,.015,.011);ipOpening=0.;}
        if(lu<=1.45*cw&&fi>0.){
          over=fi>1.?vec3(.036,.154,.322):vec3(.246,.057,.072);
          ipOpening=0.;
          if(fi>1.){
            fBox=vec2(5.361,1.699);
            over=mix(over,vec3(.938,.639,.164),fText((vec2(lu,y)-vec2(4.133,12.876))/fBox+.5,105.));
          }
        }
      }
      if(!(ipFront&&lu<2.45*cw))over=mix(over,ipStrip,fBand(fy,.776,.934)*fBand(fx,.011,.988));
    }
  } else if(ec<=126.){
    bool ipPale=ec==120.||ec==123.;
    bool ipNarrow=ec==121.;
    bool ipBronze=ec==124.;
    bool ipDark=ec==125.;
    bool ipOffice=ec==126.;
    float ipH=ipOffice?3.:2.95;
    float ipPitch=top/max(1.,floor(top/ipH+.22));
    float ipFloor=floor(y/ipPitch);
    fy=fract(y/ipPitch);
    nb=max(1.,floor(L/(ipNarrow?1.835:2.76)+.5));
    cw=L/nb; bi=floor(lu/cw); fx=fract(lu/cw);
    vec3 ipShell=ipPale?pearl:ipBronze?vec3(.324,.225,.183):ipDark?vec3(.086,.103,.124):vec3(.147,.166,.196);
    over=ipShell*(.821+.228*grain-.295*lineFade*stoneJoint);
    bool ipCover=top-y<1.135;
    if(ipNarrow){
      float belt=max(fBand(abs(y-top*.392),-.1,1.289),fBand(abs(y-top*.727),-.1,1.293));
      float blade=fBand(x,.097,.819)*(1.-belt);
      over=mix(over,pearl,blade);
    }
    // 209동 42번 면의 13.4196m 길이와 층수를 함께 확인한다.
    bool ipName=ec==123. && abs(L-13.4196)<.016 && top>105.89 && top<107.97;
    if(ipFloor<1. || ipCover){
      over=ipCover?ipShell:basalt;
    }else{
      vec2 lo=vec2(ipNarrow?.333:.094,ipNarrow?.348:.15);
      vec2 hi=vec2(ipNarrow?.708:.907,ipNarrow?.773:.868);
      float recess=fRect(vec2(fx,fy),lo-.043,hi+.043);
      over=mix(over,vec3(.028,.032,.036),recess);
      ipOpening=fRect(vec2(fx,fy),lo,hi);
      ipBars=ipNarrow?0.:max(fBand(abs(fx-.5)*cw,-.008,.034),fBand(abs(fy-.406)*ipPitch,-.012,.035));
      ipBars=max(ipBars,ipOpening*fBand(fy,.159,.374)*fBand(abs(fract(lu/.128)-.5),.437,.518)*lineFade);
      ipGlass*=.693+.478*fHash(vec3(ipFloor,bi,seed));
      if(ec==123.&&top-y<3.23){
        over=basalt;
        ipOpening=0.;
      }
    }
    if(ipName && top-y<3.27){
      over=vec3(.108,.125,.157)*(.819+.215*grain-.235*stoneJoint*lineFade);
      ipOpening=0.;
      fBox=vec2(9.17,2.982);
      float plaque=fText(vec2((lu-6.59)/fBox.x,(y-top+1.643)/fBox.y)+.5,100.);
      over=mix(over,pearl,plaque);
    }
  } else if(ec<=129.) {
    float ipPitch=top;
    fy=fract(y/ipPitch);
    nb=max(1.,floor(L/4.82+.5));cw=L/nb;fx=fract(lu/cw);
    over=mix(basalt*.76,slabTile*1.21,fBand(abs(fx-.5),.444,.514));
    ipOpening=fRect(vec2(fx,fy),vec2(.054,.067),vec2(.953,.782));
    ipBars=max(fBand(abs(fract(fx*4.)-.5),.463,.517),fBand(abs(fy-.575)*ipPitch,-.038,.044));
    over=mix(over,basalt*1.21,fBand(fy,.816,.931));
    ipGlass=vec3(.057,.089,.112)*(.66+.438*grain);
    // 121번 060/104와 122번 000/329의 단층 상가. 임시 현수막과 지도 라벨은 제외.
    if(ec==128.) {
      bool ipWest=abs(L-16.26)<.055;
      bool ipMarket=abs(L-8.322)<.043;
      bool ipCorner=abs(L-31.823)<.027;
      bool ipArcade=abs(L-29.331)<.022;
      nb=ipWest?5.:ipMarket?2.:max(1.,floor(L/4.72+.5));
      cw=L/nb;bi=floor(lu/cw);fx=fract(lu/cw);
      over=slabTile*1.353;
      float ipCheck=mod(floor(lu/1.47)+floor(y/.675),2.);
      if(ipCorner&&x>.24&&x<.598&&y>4.01)over*=mix(.427,1.,ipCheck);
      ipOpening=fRect(vec2(fx,y),vec2(.039,.394),vec2(.959,3.684));
      if(ipMarket&&x<.50)ipOpening=0.;
      ipBars=max(fBand(abs(fract(fx*4.)-.5),.462,.536),fBand(abs(y-2.72),-.018,.053));
      float ipSign=fBand(y,3.69,4.57);
      if(ipWest||ipMarket||ipCorner||ipArcade){
        vec3 ipSignColor=ipWest||ipMarket?vec3(.037,.126,.077):ipCorner?(bi<2.?vec3(.542,.087,.029):bi<4.?vec3(.136,.122,.172):vec3(.201,.221,.224)):vec3(.038,.078,.143);
        over=mix(over,ipSignColor,fBand(fx,.022,.981)*ipSign);
        if(ipWest||ipMarket){
          fBox=vec2(ipWest?8.41:6.83,.868);
          over=mix(over,pearl,fText(vec2((lu-.5*L)/fBox.x,(y-4.14)/fBox.y)+.5,102.));
        }
      }
      ipGlass=vec3(.035,.066,.072)*(1.-.541*fBand(y,2.81,3.69));
      if(ipMarket&&y<2.811){
        vec2 qF=vec2(lu,y)*vec2(.984,.917);
        float ipFruit=fRect(vec2(x,y),vec2(.524,.41),vec2(.982,2.845));
        float fruitSeed=fHash(vec3(floor(qF),seed));
        vec3 fruit=mix(vec3(.388,.043,.018),vec3(.873,.327,.026),fruitSeed);
        ipGlass=mix(ipGlass,fruit*(1.094-.826*length(fract(qF)-.49)),ipFruit);
      }
    }
  } else if(ec<=133.) {
    bool ipBrick=ec<132.;
    bool ipFront=ec==130.||ec==132.;
    float ipPitch=(top-.27)/(ipBrick?2.:3.);
    fi=floor(y/ipPitch);fy=fract(y/ipPitch);
    nb=ipFront?(ipBrick?7.:4.):max(1.,floor(L/3.29+.5));cw=L/nb;fx=fract(lu/cw);
    if(ipBrick){
      float bricks=y/.081;
      vec2 joint=vec2(lu/.249+.5*mod(floor(bricks),2.),bricks);
      float grout=max(step(.928,fract(joint.x)),step(.876,fract(joint.y)));
      vec3 fired=mix(vec3(.119,.046,.033),vec3(.358,.139,.082),fHash(vec3(floor(joint),seed)));
      over=mix(fired,slabTile*.837,grout*lineFade)*(.701+.49*grain);
      if(y<.595)over=slabTile*.89;
    }else{
      over=slabTile*vec3(1.312,1.297,1.32);
      if(y<.626)over=basalt*1.421;
    }
    vec2 lo=ipFront?(ipBrick?vec2(.034,.169):vec2(.186,.274)):vec2(.202,.363);
    vec2 hi=ipFront?(ipBrick?vec2(.966,.876):vec2(.814,.798)):vec2(.827,.754);
    vec3 ipFrame=ipBrick&&fi<.5?vec3(.453,.481,.459):vec3(.025,.031,.033);
    over=mix(over,ipFrame,fRect(vec2(fx,fy),lo-.031,hi+.031));
    ipOpening=fRect(vec2(fx,fy),lo,hi);
    ipBars=max(fBand(abs(fx-.5)*cw,-.015,.042),fBand(abs(fy-mix(lo.y,hi.y,.69))*ipPitch,-.015,.033));
    ipGlass=ipBrick?vec3(.094,.13,.154):vec3(.04,.059,.062);
    if(top-y<.291)over=basalt*.443;
  } else if(ec==134.) {
    // 라그란데 서측 문주 양옆. 같은 높이의 두 동에만 배정하며 번호 없는 벽은 유지한다.
    float lgPitch=(top-.69)/12.;
    float lgSawn=fBand(fract(y/.308),.923,1.)*lineFade;
    fi=floor(y/lgPitch);fy=fract(y/lgPitch);
    bool lgGrille=L<4.25||L>7.1;
    float lgStone=fBand(y,-2.,4.*lgPitch-.115);
    vec3 lgShell=lgGrille?mix(pearl,smoke*1.2,lgStone):mix(smoke*1.14,pearl,lgStone);
    over=mix(lgShell,slabTile*1.261,fBand(x,.824,1.04))*(1.-.193*stoneJoint*lineFade-.052*lgSawn);
    if(L>9.25) over=pearl*(.917-.12*lgSawn-.067*stoneJoint*lineFade);
    else if(fi<12.&&fi>=(L>7.1?1.:2.)){
      bool lgSmall=lgGrille?L>7.1&&x<.414:x>.423;
      float midBay=lgGrille?(lgSmall?.271:.616):(lgSmall?.64:.19);
      float spanBay=lgGrille?(lgSmall?.163:L>7.1?.313:.31):(lgSmall?.196:.348);
      cw=L*spanBay;
      fx=(x-midBay)/spanBay+.5;
      vec2 pBay=vec2(fx,fy);
      float lgRecess=fRect(pBay,vec2(-.022,.118),vec2(1.022,.876));
      over=mix(over,vec3(.032,.028,.029),lgRecess);
      ipOpening=fRect(pBay,vec2(.017,.157),vec2(.983,.837));
      ipBars=max(fBand(abs((fx-.5)*cw+(cw>1.9?.18:0.)),-.013,.026),fBand(abs(fy-.412)*lgPitch,-.008,.032));
      ipGlass=vec3(.064,.104,.128)*(.632+.689*fHash(vec3(fi,midBay,seed)));
      reveal=.74*ipOpening;
      rP=pBay*vec2(cw,lgPitch);rS=vec3(cw,lgPitch,3.12);rK=0.;
      if(lgGrille){
        float lgVent=fBand(lu,.078,1.074)*fBand(fy,.164,.817);
        float lgSlat=fBand(fract((y-.481)/.151),.112,.506);
        over=mix(over,vec3(.018,.021,.027)*(1.+.817*lgSlat*lineFade),lgVent);
      }
    }else if(L<=7.1&&y<3.75) {
      over=mix(slabTile,vec3(.021,.025,.028),fBand(x,.088,.975));
    }
  } else if(ec==135.) {
    // Primary labels use the tile's number. The second wall on five towers is
    // only enabled on an observed, enumerated index (and a matching wall span).
    bool ipBack=vNum<.5;
    float ipId=ipBack?(L<5.?202.:L<9.75?203.:L<10.281?105.:L<11.?104.:107.):floor(vNum+.5);
    bool ipClay=ipId==103. || (ipId==105.&&ipBack) || (ipId==107.&&!ipBack);
    bool ipWhite=(ipId==104.&&ipBack) || (ipId==105.&&!ipBack) || ipId==204. || ipId==206. || ipId==208.;
    bool ipGrey=ipId==202.&&!ipBack || ipId==107.&&ipBack;
    float ipLevel=ipId==102.?38.99:ipId==103.?37.52:ipId==104.?(ipBack?33.2:34.4):ipId==105.?(ipBack?31.23:31.15):
      ipId==106.?34.55:ipId==107.?(ipBack?35.57:43.77):ipId==202.?(ipBack?31.15:31.62):
      ipId==203.?(ipBack?33.14:32.04):ipId==204.?30.98:ipId==205.?28.1:ipId==206.?30.34:32.15;
    float ipBase=ipId==102.?33.1:ipId==103.?23.4:ipId==104.?20.25:ipId==105.?18.47:
      ipId==107.?(ipBack?22.55:23.03):ipId==106.?20.27:ipId==204.?19.31:ipId==206.?14.53:15.06;
    vec3 ipPanel=ipClay?vec3(.399,.217,.152):ipWhite?vec3(.756,.773,.793):
        ipGrey?vec3(.469,.436,.408):ipId>=202.?vec3(.074,.092,.137):vec3(.235,.263,.292);
    float ipJoint=fBand(fract(y/.479),.96,1.022);
    over=ipPanel*(.887+.124*grain-.356*lineFade*ipJoint-.081*micro*stoneJoint);
    if(y<ipBase){
      float slots=fBand(fract(lu/.926),.943,1.)*fBand(y,1.21*mod(floor(lu/.926),4.),ipBase-2.23*mod(floor(lu/.926)+1.,3.));
      over=ipId==102.?basalt*1.018:slabTile*(ipId==105.&&!ipBack?.695:1.085);
      if(ipClay||ipBack)over=mix(over,basalt*.455,slots*lineFade);
    }
    float ipCentre=ipId==102.?.341:ipId==103.?.412:ipId==104.?(ipBack?.46:.433):(ipBack?.458:.38);
    if(ipId>105.)ipCentre=ipId==106.?.392:ipId==107.?(ipBack?.596:.449):ipId==202.?(ipBack?.561:.528):
      ipId==203.?(ipBack?.399:.537):ipId==205.?.303:ipId==208.?.586:.5;
    float ipGlyph=ipId==102.?1.112:1.376;
    vec2 ij=vec2((lu-ipCentre*L)/(1.84*ipGlyph),(y-ipLevel)/ipGlyph)+.5;
    fBox=vec2(ipGlyph*.613,ipGlyph);
    float ipRaw=fDigits(ij,ipId,3.);
    float ipShadow=fDigits(ij+vec2(.012,.033),ipId,3.);
    over=mix(over,vec3(.015,.021,.026),ipShadow*.877);
    over=mix(over,ipWhite?vec3(.021,.023,.029):vec3(.953,.949,.916),ipRaw);
    overM=max(overM,ipRaw);
  } else if(ec==136.) {
    // 207동 소형 환기창과 백색 절곡판, 120·121번에서 본 남측면.
    if(L>18.){
      // 204동 접근면의 적갈색·백색 패널을 가운데 환기 줄눈과 구분한다.
      float ipSlot=fBand(x,.45,.509);
      over=mix(vec3(.651,.664,.686),vec3(.388,.227,.174),step(.51,x));
      if(y<17.7)over=y<15.93?slabTile*1.332:basalt;
      over=mix(over,vec3(.156,.172,.19),ipSlot);
      over=mix(over,vec3(.008,.009,.014),ipSlot*fBand(fract(y/2.952),.398,.592));
    }else{
    float ipRib=fract(lu/.938);
    over=pearl*(.692+.276*smoothstep(.03,.84,ipRib)-.351*lineFade*fBand(ipRib,.865,.978));
    if(y<18.64){
      over=slabTile*1.07;
      if(L>4.98&&L<5.11) {
        float ipVent=fBand(x,.332,.655)*fBand(fract(y/2.963),.415,.566);
        over=mix(over,basalt*.227,ipVent);
      }
    }
    }
  } else if(ec>=137.) {
    ${IMUN_CHURCH_GLSL}
  }
  over=mix(over,mix(ipGlass,vec3(.193,.201,.218),ipBars),ipOpening);
  glassM=ipOpening*(1.-ipBars)*.614;
  metalM=ipBars*ipOpening;
`;
