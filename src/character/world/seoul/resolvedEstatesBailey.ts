/** 원베일리 스퀘어. 14·125·126번의 2026-01-02 상가면을 실측 외곽에 재투영했다.
 * 창살의 반복, 가린 포털 안쪽의 글레이징과 중정의 윤곽은 inferred.
 * 7번 면의 시작은 (-10156,-263.7), u 방향은 서남쪽이다. */
type Box=(u:number,y:number,offset:number,width:number,height:number,depth:number,color:number)=>void;
const black=0x21252a, grey=0x525964, silver=0xb0b5b8, limestone=0xdadbd8;
const longDoors=[3.06,6.92,10.35,13.18,17.96,22.22,35.04,39.43,43.98,49.67,51.79,57.93,62.78,66.75,69.82,73.23,76.78];
const shortDoors=[2.94,6.82,11.16,15.96,19.61,22.66];

export function baileySquareTrim(k:number,L:number,base:number,H:number,B:Box){
  const main=k===45;
  const side=k===47&&Math.abs(L-24.573)<.026;
  if(!main&&!side)return false;
  const portal=28.55;
  const count=Math.round(L/1.23),w=L/count,bottom=main?0:1.25;
  const topStore=main?5.14:5.85;
  const pitch=(H-topStore)/4;
  // Thin steel transoms and the broad silver cover bands are at distinct depths.
  for(let i=0;i<=count;i++){
    const u=.059+i*(L-.118)/count;
    const delta=main?Math.abs(u-portal):99;
    const pillar=main&&u>60.61&&u<75.31&&i%3===1;
    const mask=delta>3.709&&delta<5.181;
    const start=delta<3.751?base+5.11:base+bottom;
    const heavy=i%3===0;
    if(!mask)B(u,(base+H+start)*.5,.047,pillar?.427:heavy?.104:.052,base+H-start-.03,pillar?.397:heavy?.144:.107,pillar?grey:heavy?black:0x3c4145);
    if((i%2===1||!main)&&delta>5.3&&(!main||u<60.72||u>77.2)){
      B(u,base+topStore+pitch*2.5,.134,.169,pitch*3-.116,.287,limestone);
    }
    if(delta<5.17||i===count)continue;
    B(u+w*.5,base+topStore-1.84,.063,w-.025,.065,.166,black);
    if(!main||u<61.)B(u+w*.5,base+topStore+pitch*.484,.047,w-.015,.066,.13,silver);
  }
  for(let i=0;i<=4;i++) {
    const y=base+topStore+pitch*i;
    if(main&&i<2){
      B(11.693,y+.016,.094,23.386,.185,.231,grey);
      B((33.71+L)/2,y+.016,.094,L-33.71,.185,.231,grey);
    }else B(L/2,y-.092,.102,L-.015,.201,.252,i%2===1?limestone:silver);
  }
  // Actual door stations along the two measured planes. Tops follow the grade
  // of the public walk. Never extend a sign or handle across the portal.
  for(const u of main?longDoors:shortDoors){
    const sill=main?Math.max(.572,1.813-.0611*u):2.89-.044*u;
    const end=topStore-1.51;
    const level=base+(sill+end)/2;
    const dark=main&&(u<11.98 || u>61.07);
    B(u,base+end,.094,1.622,.086,.211,dark?black:grey);
    for(const du of [-.75,0,.75])B(u+du,level,.099,.052,end-sill,.161,dark?black:grey);
    for(const du of [-.11,.11]){
      const y=base+sill+1.046;
      B(u+du,y,.221,.031,.687,.037,silver);
      for(const s of [-1,1])B(u+du,y+s*.266,.162,.033,.029,.142,silver);
    }
  }
  // Narrow folded channel signs rather than a second wall in front of the panes.
  function rails(l:number,r:number,z:number,h:number,c:number){
    for(const s of [-1,1])B((l+r)/2,base+z+s*h/2,.134,r-l,.042,.211,c);
    for(const u of [l,r])B(u,base+z,.113,.036,h,.227,c);
  }
  if(side){
    rails(12.17,22.92,7.972,1.23,grey);
    rails(9.43,13.78,5.05,.614,black);
    B(5.98,base+5.087,.111,4.52,.193,.243,0x6d915a);
    return true;
  }
  rails(12.64,17.82,3.33,1.09,0xe3dfd7);
  rails(17.84,23.307,4.314,.745,black);
  rails(34.01,42.799,4.353,1.064,silver);
  rails(43.11,49.69,4.194,.776,black);
  rails(49.913,53.782,4.18,.872,black);
  rails(60.08,64.79,4.117,.646,0xd79b41);
  rails(71.58,74.88,4.216,.842,black);
  rails(75.21,91.61,4.219,.855,black);
  for(const u of [60.93,71.67,75.039])B(u,base+H*.5,.186,.486,H-.077,.403,u<61?limestone:grey);
  // Green cross at the observed pharmacy glazing.
  B(50.74,base+2.067,.182,.204,.841,.189,0x69d23d);
  B(50.74,base+2.067,.182,.837,.196,.191,0x69d23d);
  // 14번의 외곽 프레임과 내부 양측 실리콘 줄눈. 출입구 폭은 7.512m.
  for(const sign of [-1,1]){
    const u=portal+sign*3.756;
    B(u+sign*.689,base+8.068,.331,1.378,16.136,.711,limestone);
    B(u+sign*.038,base+2.546,.347,.101,5.092,.699,black);
    for(let i=1;i<8;i++)B(u+sign*.689,base+2.02*i,.692,1.371,.014,.026,0x8c9292);
    for(const side of [-1,1])B(u+sign*.69+side*.449,base+10.462,.694,.018,11.253,.029,silver);
    for(let i=0;i<3;i++)B(u+sign*.009,base+2.549,.107+i*.201,.053,5.082,.044,grey);
  }
  B(portal,base+16.451,.357,10.307,.689,.766,limestone);
  B(portal,base+5.135,.334,7.523,.128,.664,black);
  B(portal,base+5.024,.33,7.518,.091,.666,grey);
  for(let i=0;i<6;i++)B(portal,base+4.967,.049+i*.116,7.511,.051,.049,black);
  return true;
}

export const BAILEY_SQUARE_GLSL=`
          bool bMain=ec==45.;
          bool bSide=!bMain&&abs(L-24.573)<.026;
          float bCrown=bMain?5.14:bSide?5.85:5.;
          bool bShop=y<bCrown;
          float sy=bShop?bCrown:(top-bCrown)/4.;
          fi=bShop?0.:floor((y-bCrown)/sy)+1.;
          fy=fract((y-(bShop?0.:bCrown))/sy);
          nb=max(1.,floor(L/1.23+.5));cw=L/nb;
          bx=lu/cw;bi=floor(bx);fx=fract(bx);
          float bCross=max(fBand(abs(fx-.5),.472,.511),fBand(abs(fract(fy*4.)-.5),.479,.514));
          float bBeam=fBand(fy,.945,1.02);
          float bRibbon=fBand(fy,.752,.942);
          over=mix(frame,vec3(.373,.41,.439),bBeam);
          metalM=max(bBeam,bCross);shopM=bShop?1.:0.;
          reveal=.839;depthM=.132;
          rP=vec2(fract(bx/4.)*4.*cw,fy*sy);rS=vec3(4.*cw,sy,7.2);rK=bShop?1.:2.;
          glassM=(1.-metalM)*(1.-bRibbon*(bShop?1.:.27));
          if(bMain||bSide){
            float bU=abs(lu-28.55);
            float bD=0.;
            vec3 bTone=pearl;
            vec2 bCenter=vec2(0.);
            float bGlyph=-1.;
            if(bMain) {
              // The store at the west end has full black glazing. No franchise
              // logotype or telephone numbers are copied from the photograph.
              if(lu>75.06&&y<5.13){over=vec3(.009,.012,.017);glassM*=.354;reveal=.271;}
              if(lu>12.64&&lu<23.31&&y<4.865){
                over=vec3(.031,.032,.111);glassM*=.59;
                if(lu<17.82&&y>2.78&&y<3.88){
                  bCenter=vec2(15.23,3.33);fBox=vec2(3.704,.876);bGlyph=106.;
                }
              }else if(lu>49.91&&lu<53.78&&y>3.744&&y<4.616){
                bCenter=vec2(51.58,4.18);fBox=vec2(2.29,.689);bGlyph=109.;bTone=vec3(.563,.899,.289);
              }else if(lu>44.36&&lu<50.31&&y>9.61&&y<10.864){
                bCenter=vec2(47.335,10.237);fBox=vec2(3.981,1.085);bGlyph=108.;over=vec3(.045,.171,.324);
              }else if(lu>34.02&&lu<42.8&&y>3.824&&y<4.871){
                over=pearl;glassM=0.;metalM=.219;
              }else if(lu>54.08&&lu<60.83&&y<3.509){
                over=vec3(.212,.367,.531);glassM*=.288;
              }
              if(lu>60.21&&lu<65.03&&y>3.91&&y<4.31){over=vec3(.706,.276,.044);glassM=0.;}
              if(bU<3.756&&y<4.964) {
                // The actual sightline terminates at a daylit inner court. Trace
                // the lobby analytically in the measured local frame, keeping
                // the surveyed footprint intact. No opening in the rear wall.
                float bSill=.479+.008*(lu-28.55);
                float bY=clamp(y-bSill,.001,4.48);
                vec3 bRay=(-vViewPosition)*mat3(viewMatrix);
                vec2 bSlope=vec2(dot(bRay.xz,vec2(-.93612,.351654)),bRay.y)/max(.001,-dot(bRay.xz,vec2(.351654,.93612)));
                vec2 bLim=vec2(bSlope.x<0.?24.794:32.306,bSlope.y<0.?0.:4.485);
                vec2 bTrace=abs(bLim-vec2(lu,bY))/max(abs(bSlope),vec2(.00001));
                float bDepth=min(14.2,min(bTrace.x,bTrace.y));
                vec2 bHit=vec2(lu-24.794,bY)+bDepth*bSlope;
                float bLight=.259+.479*exp(-bDepth*.53)+.382*exp((bDepth-14.2)*.286);
                vec3 bRoom=vec3(.028,.035,.041);
                if(bDepth>=14.19){
                  vec2 bCourtyard=fract(bHit/vec2(1.385,2.793));
                  bRoom=mix(vec3(.412,.383,.362),vec3(.071,.147,.163),fRect(bCourtyard,vec2(.13,.227),vec2(.882,.794)));
                  bRoom=mix(bRoom,vec3(.138,.134,.112),fBand(bHit.y,-.1,.288));
                  float bTree=length((bHit-vec2(2.06,1.47))*vec2(.581,.681))+.155*(chip-.5);
                  bRoom=mix(bRoom,vec3(.084,.141,.055)*(.697+grain*.419),1.-smoothstep(.826,1.027,bTree));
                }else if(bTrace.x<bTrace.y){
                  float bPost=fBand(fract(bDepth/1.343),.943,.999);
                  float bBase=fBand(bHit.y,-.02,.225);
                  bRoom=mix(vec3(.077,.113,.124),vec3(.026,.029,.031),max(bPost,bBase));
                }else if(bSlope.y<0.){
                  vec2 bJoint=abs(fract(vec2(bHit.x,bDepth)/vec2(.824,.51))-.5);
                  bRoom=vec3(.213,.217,.224)*(.787+.28*grain-.219*fBand(max(bJoint.x,bJoint.y),.477,.505));
                }else{
                  bRoom=vec3(.055,.059,.067)*(.778+.349*fBand(fract(bDepth/.165),.141,.816));
                }
                over=bRoom*bLight;overM=1.;glassM=0.;metalM=0.;shopM=0.;rK=-1.;
              }
            }else if(lu>12.17&&lu<22.92&&y>7.358&&y<8.587){
              bCenter=vec2(17.545,7.97);fBox=vec2(7.185,1.086);bGlyph=107.;
              bTone=vec3(.473,.767,.902);over=vec3(.018,.043,.093);
            }
            if(bGlyph>0.){
              bD=fText((vec2(lu,y)-bCenter)/fBox+.5,bGlyph);
              over=mix(over,bTone,bD);glassM=0.;metalM=.072;overM=1.;
            }
          }
`;
