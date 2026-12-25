// Residential envelope. Source measurements and inferred parameters enter through
// aHome only. No image data from the reference panoramas is sampled by WebGL.
export const HOME_FUNCTIONS = `
uniform sampler2D uGranite;
varying vec4 vHome;
// Quantise the household key before hashing. A long elevation is often
// split into triangles at several doorways. Interpolation noise in a seed
// must not change a curtain or window replacement from pixel to pixel.
float hUnit(float u, float v, float seed) {
  uvec3 q=uvec3(max(vec3(0.),vec3(u,v+16.,floor(seed*4096.+.5))));
  uint k=q.x*1597334677u ^ q.y*3812015801u ^ q.z*2798796415u;
  k^=k>>16u;k*=2246822519u;k^=k>>13u;
  return float(k&65535u)/65536.;
}
float hLine(float dist,float halfWidth,float footprint) {
  float f=max(footprint*.69,.0007);
  return (1.-smoothstep(halfWidth-f,halfWidth+f,abs(dist)))*min(1.,halfWidth*1.9/f);
}
vec3 hStone(vec2 wall, vec3 value, float swatch) {
  // Poly Haven granite_tile_03 measures three by two pieces per repeat.
  vec2 uv=wall/vec2(2.64,1.16)+vec2(swatch*.333333,0.);
  vec3 granite=textureGrad(uGranite,uv,vec2(fwW.x/2.64,0.),vec2(0.,fwW.y/1.16)).rgb;
  float g=dot(granite,vec3(2.55,5.68,1.46));
  float piece=fHash(vec3(floor(uv*vec2(3.,2.)),swatch));
  // Retain aggregate in the slab and a recessed, caulked joint. Fade
  // fine grain and chamfers at subpixel sizes. Dimensions are independent
  // of the span of the facade and of the current screen resolution.
  vec2 joint=(.5-abs(fract(uv*vec2(3.,2.))-.5))*vec2(.88,.58);
  float gap=max(hLine(joint.x,.006,fwW.x),hLine(joint.y,.006,fwW.y));
  float bevel=hLine(joint.y-.013,.004,fwW.y);
  float grit=hUnit(floor(abs(wall.x)*157.),floor(abs(wall.y)*157.),swatch*.117);
  float finish=1.+(grit-.5)*.38*(1.-smoothstep(.003,.013,max(fwW.x,fwW.y)));
  vec3 vein=mix(vec3(g),granite*vec3(7.89,9.48,11.51),.39);
  return value*(.912+.157*piece)*mix(vec3(1.),clamp(vein,vec3(.21),vec3(2.14)),.72)*
      finish*(1.-.63*gap+.17*bevel);
}
vec3 hAccent(float index) {
  if(index<.5)return vec3(.139,.17,.195);
  if(index<1.5)return vec3(.217,.191,.168);
  if(index<2.5)return vec3(.112,.172,.188);
  if(index<3.5)return vec3(.286,.267,.235);
  if(index<4.5)return vec3(.156,.172,.196);
  if(index<5.5)return vec3(.245,.209,.185);
  if(index<6.5)return vec3(.207,.218,.223);
  return vec3(.145,.154,.167);
}
// Fixed horizontal louvers in the service bay and at the top of glazed entries.
vec3 hScreen(float y, float w, vec3 tint) {
  float slat=fract(y/.076);
  float edge=1.-smoothstep(.026,.068,w);
  return tint*mix(.65,.32+.66*smoothstep(.19,.91,slat)+.31*fBand(slat,.74,.93),edge);
}
`;

// July 2026, Maple internal garden, 108 and the adjacent warm pilasters on 107.
// The dark frames sit behind the stone column grid. The hidden bay sequence
// and irregular spandrels above the trees are graded estimates.
export const MAPLE_GARDEN = `
        bool ochre=vTxt.x< -90.5;
        bool corner=vTxt.x< -89.5&&!ochre;
        bool narrow=mod(bi+1.,3.)<.5;
        float capStone=1.-smoothstep(fh*6.91,fh*7.01,y);
        float openBase=1.-smoothstep(3.96,4.07,y);
        vec3 tile=ochre?vec3(.457,.389,.331):vec3(.346,.341,.338);
        float warm=ochre?max(fBand(fx,.00,.11),fBand(fx,.89,1.)):0.;
        vec3 pier=mix(tile,vec3(.63,.441,.236),warm);
        float low=fy<.775 && fi<1.5 ? 1. : 0.;
        vec3 ivory=vec3(.76,.786,.805);
        if(ochre && mod(bi,3.)<1.)ivory=vec3(.595,.608,.619);
        col=mix(ivory,hStone(W,pier,2.),capStone);
        vec2 wp=vec2(fx,fy);
        float sill=narrow?.279:.181;
        float margin=narrow?.233:(corner?.172:.125);
        float opening=fRect(wp,vec2(margin,sill),vec2(1.-margin,.903));
        float center=1.-fBand(abs(fx-(narrow?.53:.431))*cw,.031,10.);
        float upper=1.-fBand(abs(fy-.785)*fh,.027,10.);
        vec2 sides=min(wp-vec2(margin,sill),vec2(1.-margin,.903)-wp)*vec2(cw,fh);
        float jamb=min(sides.x,sides.y);
        float sash=max(center,upper*.81);
        col*=1.-.15*fBand(fy,.952,.99)-.102*fBand(fx,.006,.024);
        overM=fBand(jamb,-.079,50.);
        over=vec3(.074,.084,.096);
        glassM=opening*(1.-sash);
        reveal=.68+.32*smoothstep(.05,.21,jamb);
        rP=vec2(fx*cw,storey);rS=vec3(cw,fh,4.6);rK=0.;
        if(openBase>.01){
          float bay=fBand(fx,.086,.914)*fBand(y,.15,3.549);
          float rail=fBand(y,2.629,2.748);
          float column=1.-fBand(abs(fx-.48)*cw,.061,10.);
          float open=bay*(1.-max(column,rail));
          vec3 lintel=mix(pier,vec3(.045,.051,.056),bay);
          col=mix(col,hStone(W,lintel,5.),openBase);
          overM*=1.-openBase;
          glassM=mix(glassM,open*.85,openBase);
          reveal=mix(reveal,.335,openBase);
          rP=vec2(fx*cw,y);rS=vec3(cw,3.6,6.3);rK=2.;
        }
        plinthOn=0.;
`;
export const HOME_SETUP = `
    float era=mod(floor(vHome.x+.5),8.);
    float faceSet=mod(floor((vHome.x+.5)/8.),32.);
    float lettering=floor((vHome.x+.5)/256.);
    float zone=floor((vHome.y+.5)/8.);
    float swatch=mod(floor(vHome.y+.5),8.);
    bool surveyed=vTxt.x< -1.5;
    bool home=!storefront && !surveyed && era>.5 && (st==1. || st==2. || st==5.);
    bool modern=era>2.5;
    float entryU=vHome.z*.01;
    float rise=vHome.w*.01-2.;
    vec3 accent=hAccent(swatch);
    vec2 glassShift=vec2(0.);
    float depthM=0.;
    float revealGlass=1.;
    // The same apartment can have several generations of replacement sashes.
    // Key the choice to the household, not to the viewing direction or time.
    float faceKey=floor(u0*20.+.5);
    float infill=hUnit(2.*faceKey+floor(.5*bi),floor(y/fh),seed);
    vec2 through=vec2(0.);
    vec4 hAperture=vec4(0.);
    float sideTrack=0.;
    if(home){
      vec3 eyeV=normalize((vec4(vViewPosition,0.)*viewMatrix).xyz);
      vec3 faceN=normalize((vec4(vNormal,0.)*viewMatrix).xyz);
      vec3 across=vec3(-faceN.z,0.,faceN.x);
      through=clamp(-vec2(dot(eyeV,across),eyeV.y)/max(.24,dot(eyeV,faceN)),vec2(-3.),vec2(3.));
    }
    bool extended=faceSet==1. || faceSet==19. || faceSet==23. || faceSet==28. || faceSet==21.&&zone==0.;
    bool openGallery=zone==2. && (faceSet==6. || (faceSet==0.&&era<1.5&&mod(swatch,3.)<1.5));

`;

// Applied before either the gable or the glazed bays. The end-wall label path
// survives. The base continues around corners with the same datum and finish.
export const HOME_BODY = `
      if(home){
        old=era<2.5;
        bool warm=mod(swatch,2.)>.5;
        vec3 white=warm ? vec3(.824,.801,.754) : vec3(.797,.817,.816);
        float stripe=0.;
        if(endWall){
          float width=min(L*.15,1.86);
          stripe=era>3.5?fBand(lu,.17,.17+width*1.25):fBand(lu,L-width-.35,L-.35);
          if(era<1.5)stripe=max(stripe,.62*fBand(y,top*.22,top*.24));
          if(era>2.5)stripe=max(stripe,.5*fBand(lu,.27,.47));
        }else if(!blank){
          if(zone==3.)stripe=.93;
          else if(era>2.5 && nb>3.5)stripe=.65*(1.-step(1.,min(bi,nb-bi-1.)));
          else if(era<1.5)stripe=.32*fBand(storey,0.,.38);
        }
        // Mineral paint and joint strips. Painted gables retain the actual
        // visible extent. Do not place a generic accent through lettering.
        if(faceSet>0.)stripe=0.;
        if(faceSet==0. && !endWall && !blank && zone<1.5){
          float pairPost=1.-smoothstep(.094,.172,abs(fract(.5*bx)*2.-1.)*cw);
          float spine=1.-smoothstep(.04,.13,min(fx,1.-fx)*cw);
          if(mod(swatch,3.)>1.5)stripe=max(stripe,.51*pairPost);
          else if(!old)stripe=max(stripe,.25*spine);
          if(!old && mod(swatch,2.)>.5)stripe=max(stripe,.41*fBand(storey,.12,.32));
        }
        vec3 wall=mix(white,mix(white,accent,modern?.87:.57),stripe);
        float posX=lu/L;
        if(faceSet==3. || faceSet==17. || faceSet==14.)wall=vec3(.866,.892,.91);
        if(faceSet==6.)wall=vec3(.85,.844,.807);
        if(faceSet==8. || faceSet==5. || faceSet==18.){
          vec3 back=faceSet==8.?vec3(.215,.298,.416):vec3(.214,.25,.286);
          float bar=fBand(posX,.113,.297);
          if(faceSet==5.)bar=1.-step(1.,mod(bi,6.));
          if(faceSet==18.)bar=fBand(posX,.017,.11);
          wall=mix(vec3(.814,.83,.86),back,bar);
        }
        if(faceSet==1.||faceSet==19.){
          float post=min(mod(lu,cw*2.),cw*2.-mod(lu,cw*2.));
          float wide=1.-smoothstep(.15,.275,post);
          wall=mix(vec3(.637,.688,.704),vec3(.913,.926,.921),wide);
        }
        if(faceSet==4.||faceSet==12.||faceSet==20.){
          float bar=faceSet==4.?fBand(posX,.015,.118):fBand(posX,.674,.991);
          vec3 hue=faceSet==4.?vec3(.773,.257,.103):vec3(.969,.589,.042);
          wall=mix(faceSet==4.?vec3(.196,.233,.263):vec3(.661,.678,.672),hue,faceSet==20.?0.:bar);
        }
        if(faceSet==13.)wall=mix(vec3(.814,.866,.887),vec3(.19,.228,.252),fBand(posX,.10,.284));
        if(faceSet==9.||faceSet==15.){
          wall=mix(vec3(.863,.848,.807),vec3(.527,.556,.575),fBand(posX,.15,.26));
          if(faceSet==9.)wall*=1.-.12*fBand(fract(posX*17.),.04,.135)*fine;
        }
        if(faceSet==7.||faceSet==11.){
          float warmBand=mod(bi,4.);
          vec3 red=faceSet==11.?vec3(.681,.318,.24):vec3(.696,.462,.443);
          vec3 mark=mod(warmBand,2.)<1.?vec3(.153,.179,.218):red;
          wall=mix(vec3(.823,.835,.819),mark,step(1.5,warmBand)*fBand(fx,.06,.94));
          if(faceSet==11.&&endWall)wall=mix(white,red,fBand(y,top*.24,top*.33));
        }
        if(faceSet==21.){
          float broad=fBand(fx,.035,.24);
          if(zone==0.)broad=fBand(posX,.38,.49);
          wall=mix(vec3(.127,.147,.174),vec3(.593,.372,.204),max(broad,fBand(posX,.0,.11)));
        }
        if(faceSet==22.){
          float strip=mod(bi,5.);
          wall=mix(vec3(.833,.847,.859),vec3(.121,.185,.214),1.-step(1.,strip));
          if(strip<.5 && (fi==5.||fi==11.))wall=mix(wall,vec3(.747,.353,.188),.81);
        }
        if(faceSet==23.)wall=mix(vec3(.265,.297,.328),vec3(.812,.817,.827),1.-step(.5,mod(bi,6.)));
        if(faceSet==24.)wall=mix(vec3(.852,.849,.831),vec3(.211,.412,.68),step(4.,mod(bi,6.)));
        if(faceSet==25.){
          float groove=.5+.5*cos(lu*31.416);
          float closeRibs=1.-smoothstep(.036,.146,fwW.x);
          wall=vec3(.739,.742,.743)*(.93+closeRibs*(.219*groove-.119));
          wall*=.921+.079*step(.058,fy);
        }
        if(faceSet==26.){
          float stack=mod(fi,6.);
          float returnBand=max(1.-smoothstep(.56,.71,edge),1.-step(.5,stack));
          wall=mix(vec3(.321,.32,.296),vec3(.089,.092,.096),returnBand);
          if(mod(bi,4.)==2.)wall=mix(wall,vec3(.104,.171,.22),.78);
          wall*=.966+.034*fBand(fract(y/.335),.13,.96);
        }
        if(faceSet==27.){
          float cover=fBand(y,0.,min(top*.431,18.4));
          wall=mix(vec3(.833,.821,.801),vec3(.332,.362,.391),cover);
          wall*=1.-.088*fBand(fract(posX*14.),.025,.101)*fine;
        }
        if(faceSet==28.)wall=vec3(.625,.591,.563);
        if(faceSet==29.){
          wall=hStone(W,vec3(.155,.143,.146),swatch);
          // Ricenz 241 and 242. The masonry ends below the low number.
          if(top>64.){
            float accentBand=step(.671,posX);
            wall=mix(vec3(.761,.674,.541),vec3(.434,.217,.156),accentBand);
          }
        }
        if(faceSet>=30.){
          // Full-height dark stacks are interrupted by narrower, pale jambs.
          float pad=mod(bi,5.);
          bool ash=faceSet==31.;
          float light=ash?step(1.5,pad):step(2.5,pad);
          if(zone==3.)light=0.;
          vec3 umber=ash?vec3(.174,.19,.214):vec3(.247,.199,.18);
          vec3 returnWall=ash?vec3(.816,.829,.835):vec3(.625,.593,.56);
          wall=mix(umber,returnWall,light);
          wall=mix(wall,ash?vec3(.781,.796,.814):vec3(.768,.746,.692),fBand(fx,.0,.064));
          float revealPanel=fBand(storey,.029,.197)*fBand(fx,.074,.93);
          wall*=1.-.143*revealPanel;
        }
        if(faceSet==10.||faceSet==16.){
          float band=fBand(posX,.16,.435);
          if(faceSet==16.)band=max(band,fBand(y,top*.682,top*.758));
          wall=mix(vec3(.865,.868,.827),vec3(.64,.523,.391),band);
        }
        col=mix(wall,photo*wall*1.22,old?.36:.24);
        col*=1.-.08*(1.-smoothstep(0.,.14,edge));
        if(faceSet==2.){
          // This building is routed to the measured 1.5 m brick material.
          vec3 clay=mix(vec3(.602,.32,.189),photo*1.21,.731);
          float post=.0;
          if(!endWall){
            post=fBand(posX,.42,.551);
            clay=mix(clay,vec3(.285,.303,.343),post);
          }
          col=clay;
        }
        float band=modern ? (era>3.5?2.:1.) : 1.;
        if(faceSet==3.||faceSet==5.||faceSet==7.||faceSet==15.||faceSet==17.)band=2.;
        if(faceSet==12.||faceSet==20.||faceSet==21.||faceSet==26.)band=3.;
        if(faceSet==25.||faceSet==27.)band=.48;
        if(faceSet==29.)band=top>64.?3.08:.18;
        if(faceSet>=30.)band=2.;
        if(faceSet==2.)band=.26;
        float graniteHeight=min(top*.36,fh*band);
        float pad=1.-smoothstep(graniteHeight-.06,graniteHeight+.014,y);
        if(pad>.001){
          vec3 baseTint=modern?mix(accent,vec3(.35,.341,.32),.23):mix(white,accent,.59);
          if(faceSet==3.||faceSet==17.)baseTint=vec3(.153,.128,.147);
          if(faceSet==5.||faceSet==8.)baseTint=vec3(.122,.179,.258);
          if(faceSet==7.||faceSet==9.||faceSet==15.)baseTint=vec3(.218,.212,.215);
          if(faceSet==12.||faceSet==20.||faceSet==21.||faceSet==26.)baseTint=vec3(.139,.152,.17);
          if(faceSet==29.)baseTint=vec3(.071,.069,.068);
          if(faceSet==10.||faceSet==16.)baseTint=vec3(.519,.411,.291);
          if(faceSet>=30.)baseTint=faceSet==30.?vec3(.219,.224,.222):vec3(.254,.246,.257);
          col=mix(col,hStone(W,baseTint,swatch),pad);
          col*=1.-.27*fBand(y,graniteHeight-.12,graniteHeight-.055);
          col*=1.-.23*(1.-smoothstep(.0,.36,y));
        }
        // Cut-stone expansion joints, rain marks at sill ends and light
        // splash at the foot of the wall share a continuous metric coordinate.
        if(faceSet!=2.){
          float joint=fBand(fract((y+.035)/fh*2.),.013,.026)*fine;
          float skirt=1.-smoothstep(.27,.86,y);
          float rain=(1.-smoothstep(.072,.275,min(fx,1.-fx)*cw))*fBand(storey,.093,.79);
          col*=1.-.119*joint-.077*rain-.143*skirt;
        }
        plinthOn=0.;
      }
`;

// Piecewise construction in metres. Numeric values match residenceTrim.ts.
export const HOME_BAYS = `
        bool corridor=zone==2.;
        bool stairwell=zone==3.;
        bool living=!rear;
        bool utility=rear && !corridor && !stairwell && nb>=2. && mod(bi,3.)<.5;
        bool recess=modern && living && nb>=4. && mod(bi,5.)>3.5 && faceSet==0.;
        float left=rear?.34:(bi<.5 || mod(bi,2.)<.5?.20:.09);
        float right=rear?.34:(bi>nb-1.5 || mod(bi,2.)>.5?.20:.09);
        float sill=rear?fh*.34:(old?fh*.315:fh*.15);
        float head=fh-(rear?.40:.245);
        if(corridor){left=.12;right=.12;sill=fh*.37;head=fh-.28;}
        if(stairwell){left=cw*.28;right=left;sill=.62;head=fh-.33;}
        if(utility){left=min(.68,cw*.27);right=left;sill=fh*.425;head=fh-.47;}
        if(recess){left=.21;right=.45;sill=fh*.22;}
        if(extended){
          left=mod(bi,2.)<.5?.183:.057;
          right=mod(bi,2.)>.5?.183:.057;
          sill=.235;head=fh-.205;
        }
        if(faceSet==2. || faceSet==17. || faceSet==3. || faceSet==5. || faceSet==7.
            || faceSet==8. || faceSet==12. || faceSet==20. || faceSet==29.){
          utility=false;
          float inset=faceSet==2.?.229:faceSet==12.?.274:.184;
          left=cw*inset;right=left;
          if(stairwell){left=cw*.19;right=left;}
          sill=fh*(faceSet==2.?.411:.327);
          head=fh-(faceSet==2.?.424:.397);
          if(mod(bi,3.)>1.5 && !stairwell && faceSet!=2.)sill=fh*.468;
        }
        if(faceSet==4.||faceSet==13.||faceSet==18.)sill=fh*.194;
        if(faceSet==10.&&living)sill=fh*.137;
        if(faceSet==22.||faceSet==26.){
          utility=false;
          bool column=faceSet==26.?mod(bi,4.)==2.:mod(bi,5.)<.5;
          float setback=column?.196:faceSet==26.?.296:.224;
          left=right=cw*setback;
          sill=column?.428:fh*(faceSet==26.?.486:.451);
          head=fh-(column?.312:.428);
        }
        if(faceSet>=30.){
          utility=false;
          bool secondary=rear&&mod(bi,4.)!=1.;
          left=right=cw*(secondary?.269:faceSet==30.?.144:.126);
          sill=secondary?fh*.433:fi<2.?.519:faceSet==30.?.402:.337;
          head=fh-(secondary?.505:.266);
        }
        if(openGallery){left=bi<.5?.093:0.;right=bi>nb-1.5?.093:0.;sill=1.087;head=fh-.19;}
        vec2 p=vec2(fx*cw,storey);
        vec2 lo=vec2(left,sill),hi=vec2(cw-right,head);
        vec2 margins=min(p-lo,hi-p);
        float jamb=min(margins.x,margins.y);
        float win=fRect(p,lo,hi)*(1.-tiny)*step(0.,fi);
        float width=hi.x-lo.x;
        float center=.5*(lo.x+hi.x);
        hAperture=vec4(lo,hi);
        float sep=rear?0.:(era<1.5?.18:.256)*width;
        if(extended)sep=(mod(bi,2.)<.5?.249:.169)*width;
        float sash=abs(abs(p.x-center)-sep);
        if(corridor)sash=abs(abs(p.x-center)-width*.247);
        if(extended && mod(bi,2.)<.5)sash=min(sash,abs(p.x-center));
        if(extended && infill>.725)sash=min(sash,abs(p.x-center+.319*width));
        sideTrack=sash;
        float join=1.-fBand(sash,.031,50.);
        float transom=rear || old?0.:fBand(storey,.976,1.046);
        if(stairwell)transom=fBand(storey,fh*.56,fh*.56+.07);
        if(extended)transom=fBand(storey,1.036,1.106);
        float frame=max(max(join,transom),1.-fBand(jamb,.072,30.))*win;
        float seal=max(1.-fBand(jamb,.094,30.),1.-fBand(sash,.045,30.))*win;
        overM=max(frame,seal);
        vec3 profile=old?vec3(.595,.602,.591):era>3.5?vec3(.144,.166,.187):vec3(.417,.449,.46);
        if(faceSet==3.||faceSet==5.||faceSet==8.||faceSet==14.||faceSet==17.)profile=vec3(.741,.772,.789);
        if(extended)profile=mix(vec3(.335,.348,.365),vec3(.819,.817,.799),infill);
        if(faceSet==21.||faceSet==23.||faceSet==26.)profile=vec3(.206,.215,.224);
        if(faceSet==28.)profile=vec3(.797,.781,.725);
        if(faceSet>=30.)profile=vec3(.118,.141,.163);
        // A two-track aluminium/PVC section with a dark rubber seal, a
        // narrow highlight on the folded lip and a recessed meeting stile.
        float metalShade=1.-.39*hLine(jamb-.043,.005,fwW.x+fwW.y*.47)
                           -.43*hLine(sash,.006,fwW.x)+.24*hLine(sash-.023,.005,fwW.x);
        if(old && faceSet==0.)profile=mix(profile,vec3(.226,.242,.238),.68*step(.82,infill));
        over=mix(vec3(.014,.023,.027),profile*metalShade,frame);
        metalM=frame*.4;
        glassM=win*(1.-overM);
        float underHead=1.-smoothstep(.08,.4,hi.y-p.y);
        float bySash=1.-smoothstep(.04,.14,sash);
        reveal=(1.-.43*underHead-.11*bySash)*(.6+.4*smoothstep(.022,.22,jamb));
        if(!rear && !old)reveal*=mix(.69,1.,smoothstep(.98,1.066,storey));
        if(stairwell || corridor){
          float shadow=1.-smoothstep(.0,.73,hi.y-p.y);
          reveal*=.83-.22*shadow;
        }
        // A metal handrail is in front of the glazing. Close views also have
        // the independent top rail, two posts and small stand-off brackets.
        if(living && !recess && (era<3.5||extended) && sill<1.083){
          float bar=abs(fract((p.x-left)*7.4)-.5);
          float bars=(1.-fBand(bar,.057,1.))*fine;
          float rail=max(fBand(storey,1.104,1.149),
              max(.84*bars,fBand(storey,sill+.024,sill+.063))*fBand(storey,sill,1.12));
          rail*=win;
          over=mix(over,vec3(.20,.213,.217)+.28*fBand(storey,1.134,1.149),rail);
          overM=max(overM,rail); glassM*=1.-rail;metalM=max(metalM,.54*rail);
        }
        if(utility || recess){
          float w=min(cw*.26,recess?.38:.54);
          float vent=fRect(p,vec2(cw-w-.039,.29),vec2(cw-.049,head));
          col=mix(col,hScreen(storey,fwW.y,vec3(.31,.337,.34)),vent);
          metalM=max(metalM,vent*.52);
        }
        float slab=fBand(storey,.021,.18);
        col*=1.-.24*fBand(storey,fh-.18,fh)-.086*slab;
        col*=1.-.23*(1.-smoothstep(0.,.125,abs(jamb)))*fine;
        float pair=rear||recess?0.:mod(bi,2.);
        rP=vec2((pair+fx)*cw,storey);
        rS=vec3(cw*(rear||recess?1.:2.),fh,rear?3.45:5.2);
        rK=0.;
        depthM=rear?.096:.135;
        revealGlass=stairwell||corridor?.52:1.;
        if(extended){
          reveal*=.95-.26*fBand(storey,.18,1.025);
          revealGlass=.76;
        }
        if(faceSet==28.){
          float dx=abs(fract(lu*7.29)-.5);
          float bars=(1.-smoothstep(.048,.077,dx))*fBand(storey,sill,fi==0.?head:1.14);
          float rail=max(fBand(storey,1.065,1.138),fBand(storey,2.003,2.048)*(1.-step(1.,fi)));
          float guard=win*max(rail,bars*fine);
          over=mix(over,vec3(.707,.71,.683),guard);
          overM=max(overM,guard);glassM*=1.-guard;metalM=max(metalM,guard*.407);
        }
        if(openGallery){
          // Look under the next slab at a continuous walk, rather than
          // dividing its shadow into a vertical stack of apparent windows.
          float beam=fBand(storey,.049,1.049);
          float lip=fBand(storey,1.01,1.087);
          float rail=max(fBand(storey,1.12,1.165),fBand(storey,1.239,1.28));
          float post=hLine(abs(p.x-center),.017,fwW.x)*fBand(storey,1.,1.28);
          float inside=lu+through.x*1.37;
          float elev=storey+through.y*1.37;
          float t=fract(inside/cw);
          float glass=fBand(t,.146,.567)*fBand(elev,.846,fh-.403);
          float gasket=max(hLine((t-.362)*cw,.027,fwW.x),hLine(elev-1.881,.028,fwW.y));
          float entry=fBand(t,.654,.921)*fBand(elev,.073,min(fh-.21,2.103))*step(.5,mod(floor(inside/cw),2.));
          float shadow=.78-.39*smoothstep(1.032,fh-.12,elev);
          float innerUnit=hUnit(faceKey*2.+floor(inside/cw+1.),fi,seed*.731);
          float ceiling=smoothstep(fh-.117,fh-.03,elev);
          float walk=1.-smoothstep(.022,.156,elev);
          vec3 finish=mix(vec3(.301,.258,.217),vec3(.129,.127,.119),smoothstep(.6,2.1,storey));
          vec3 panel=mix(vec3(.028,.046,.05),vec3(.16,.235,.249),innerUnit);
          float blind=step(.74,innerUnit)*fBand(t,.155,.351);
          panel=mix(panel,vec3(.357,.345,.294),blind*.86);
          vec3 pane=mix(panel,vec3(.38,.415,.423),gasket);
          vec3 passage=mix(finish,pane,glass);
          passage=mix(passage,vec3(.094,.112,.12),entry);
          passage=mix(passage,vec3(.174,.173,.156),walk);
          passage=mix(passage,vec3(.264,.252,.243),ceiling);
          passage*=shadow*(.69+.29*smoothstep(.0,.45,edge));
          float tint=faceSet==6.?smoothstep(.59,.735,y/top):0.;
          float inlay=1.-smoothstep(.27,.29,abs(lu/L-.5));
          vec3 parapet=mix(col,vec3(.88,.879,.857),.62);
          parapet=mix(parapet,mix(vec3(.296,.384,.401),vec3(.048,.207,.351),step(.845,y/top)),tint*inlay);
          col=mix(col,parapet,beam);
          float opening=fBand(lu,.098,L-.098)*fBand(storey,1.087,fh-.189)*step(.0,fi);
          col=mix(col,passage,opening);
          col*=1.-.18*fBand(storey,.162,.219)-.17*fBand(storey,fh-.19,fh-.126);
          col=mix(col,vec3(.68,.72,.713),lip);
          over=vec3(.253,.286,.29);
          overM=max(rail,post)*opening;
          metalM=overM;glassM=0.;revealGlass=0.;rK=-1.;
        }
        if((faceSet==12.||faceSet==20.) && fi>=0. && fi<3.){
          float panes=fBand(fx,.092,.908)*fBand(storey,.34,fh-.47);
          float frame=max(fBand(fx,.486,.514),fBand(storey,fh*.77,fh*.77+.071));
          over=vec3(.125,.134,.149);
          overM=frame*panes;
          glassM=panes*(1.-frame);
          metalM=overM*.64;
          reveal=.78;
          revealGlass=.0;rK=2.;rP=vec2(fx*cw,storey);rS=vec3(cw,fh,5.);
        }
        if((faceSet==17.||(faceSet==29.&&top<=64.)) && fi==0.){
          float gate=fBand(lu,.42,L-.42)*fBand(fx,.085,.915)*fBand(storey,-1.,fh-.463);
          col=hStone(W,vec3(.114,.103,.126),swatch);
          col*=1.-.4*fBand(storey,fh-.55,fh-.46);
          glassM=0.;overM=0.;metalM=0.;openM=gate;revealGlass=.0;
          rP=vec2(fx*cw,storey);
          rS=vec3(cw,fh,8.7);rK=3.;
          reveal=.43+.33*(1.-smoothstep(.05,fh-.59,storey));
        }
`;

export const HOME_LOBBY = `
    if(home && st!=1.){
      // Brick villas retain their photographic masonry. Flashing, reveal and
      // sill weathering have the same scale even on very small houses.
      if(y<.57 && openM<.1 && glassM<.1){
        float foot=1.-smoothstep(.44,.51,y);
        col=mix(col,hStone(W,vec3(.253,.243,.231),swatch),foot);
        plinthOn=0.;
      }
      if(glassM>.0 && hAperture.z<.001)depthM=.109;
      if(st==2. && openM>.0) {
        float band=fBand(fy,.72,.88);
        reveal*=.77-.25*band;
      }
    }
    if(home && entryU>.001){
      // On hillside blocks the entry can be midway up the nominal storey.
      // Terminate short, partly buried windows against a solid foundation
      // instead of showing room interiors rising out of the pavement.
      float capY=rise+.435;
      if(st==1. && mod(rise,fh)>fh*.48)capY=(floor(rise/fh)+1.)*fh;
      if(rise>.63 && y<capY){
        float cover=1.-smoothstep(capY-.023,capY,y);
        vec3 skirt=hStone(W,mix(accent,vec3(.217,.216,.212),.56),swatch);
        skirt*=.77+.22*smoothstep(.0,.45,y-rise);
        col=mix(col,skirt,cover);
        overM*=1.-cover;glassM*=1.-cover;openM*=1.-cover;
      }
      bool tower=st==1.;
      float gap=abs(lu-entryU), by=y-rise;
      float hw=.5*max(1.48,min(2.*min(entryU,L-entryU)-.12,tower?(modern?3.76:3.18):1.76));
      float lintel=max(2.28,min(tower?2.96:2.44,fh-(tower?.18:.30)));
      float side=hw-(tower?.26:.12);
      float high=lintel-(tower?.26:.14);
      if(gap<hw+.28 && by<lintel+.22) {
        float aperture=fBand(gap,-1.,hw+.15)*(1.-smoothstep(lintel+.07,lintel+.165,by));
        if(aperture>.0){
          vec3 dark=mix(accent,vec3(.019,.025,.033),.76);
          vec3 cladding=hStone(vec2(lu,by),modern?accent:vec3(.37,.345,.309),swatch);
          float jamb=fBand(gap,side-.045,side+.032);
          float panel=fBand(gap,-1.,side)*fBand(by,.116,high);
          float width=min(.87,side);
          float steel=max(fBand(gap,width-.042,width+.021),1.-fBand(gap,.036,80.));
          float transom=fBand(by,min(2.16,high-.15),min(2.16,high-.15)+.064);
          float cap=fBand(by,high,lintel-.025);
          vec3 hub=mix(cladding,dark,max(panel,jamb));
          hub=mix(hub,hScreen(by,fwW.y,dark*1.4),cap);
          hub=mix(hub,vec3(.31,.32,.32),max(steel,transom)*panel);
          float door=panel*(1.-max(max(steel,transom),jamb));
          float etch=door*max(fBand(by,.93,1.025),.67*fBand(by,1.046,1.061));
          hub=mix(hub,vec3(.52,.54,.535),etch);
          over=mix(over,hub,aperture);
          overM=max(overM,aperture);
          glassM=mix(glassM,door*(1.-etch),aperture);
          metalM=mix(metalM,max(steel,transom)*panel,aperture);
          openM*=1.-aperture;
          reveal=mix(reveal,.61+.26*smoothstep(.0,.31,side-gap),aperture);
          rP=vec2(lu-entryU+side,by);rS=vec3(2.*side,lintel,4.6);rK=2.;
          depthM=.22;hAperture=vec4(0.);
          plinthOn=0.;
        }
      }
    }
`;

// Curtains and blinds lie behind the frames, so they shift behind the reveals
// when walking past a wall. Each unit retains the same arrangement every frame.
export const HOME_GLASS = `
    if(rK==0. && (st==1. || st==2. || st==5.)){
      // A closed balcony has a second window on the inner room line.
      // Its uprights, sill and fabrics shift together, behind the outer rail.
      bool balcony=home && st==1. && zone==0. && (extended||era<3.5);
      float innerDepth=balcony?.82:.205;
      vec2 ray=vec2(fx,fy)+(glassShift+through*innerDepth*near)/vec2(cw,fh);
      float c=fract(gh2*131.912);
      float f=fract(gh2*62.537);
      float fineM=1.-smoothstep(.028,.114,fwW.x+fwW.y*.25);
      float household=home && st==1. && zone==0.?infill:gh2;
      float fraction=household*.79+.21*c;
      vec3 linen=mix(vec3(.28,.29,.272),vec3(.689,.648,.555),f);
      // Coarse folds survive at medium range. A translucent second layer
      // and a weighted bottom bar leave the foreground seals visible.
      float edgeX=clamp(ray.x,-.2,1.2);
      float gather=clamp(.064+(fraction-.32)*.89,.061,.524);
      float edge=1.-smoothstep(gather-.016,gather+.012,min(edgeX,1.-edgeX*(.91+.16*f)));
      float valance=smoothstep(.682,.713,ray.y);
      float fold=ray.x*cw*(26.+c*8.)+sin(ray.x*17.+c*39.+ray.y);
      float shade=.78+fineM*(.135*cos(fold)+.072*cos(fold*1.86+.56));
      float occlusion=.0;
      if(household>.29 && household<.718){
        occlusion=mix(.42,.85,c)*max(edge,valance*.33);
        linen*=shade*(1.-.42*smoothstep(.79,.98,ray.y));
      } else if(household>.718 && household<.927){
        float hem=.164+.553*c;
        float blind=smoothstep(hem-.012,hem+.006,ray.y);
        float yM=ray.y*fh;
        float roller=.624+.233*cos(yM*47.+f*.3);
        float hemBar=hLine(yM-hem*fh,.012,fwW.y);
        linen*=mix(.68,roller,fineM)*(1.-.73*hemBar);
        occlusion=max(blind*.82,hemBar);
      }
      vec3 backing=mix(glass,linen,occlusion*revealGlass);
      roomEmit*=1.-occlusion;
      if(balcony){
        float x=fract(ray.x);
        float stile=max(hLine((x-.483)*cw,.037,fwW.x),hLine((x-.937)*cw,.029,fwW.x));
        float track=hLine(ray.y*fh-.249,.055,fwW.y);
        float bay=max(stile,track)*near;
        float storage=(1.-smoothstep(.109,.131,x))*step(.65,f)*near;
        backing=mix(backing,vec3(.31,.314,.292),.7*max(bay,storage));
        roomEmit*=1.-max(bay,storage);
      }
      if(home){
        // Diffuse insect mesh on selected sliding leaves, never on a door.
        float veil=step(.735,f)*step(.487,fx)*(1.-smoothstep(.38,.47,fx-.5));
        float channel=hLine(sideTrack-.067,.009,fwW.x);
        backing=mix(backing,vec3(.078,.113,.115),.42*veil);
        backing*=1.-.3*channel*near;
        float film=1.-smoothstep(.99,1.128,fy*fh);
        if(fi<2. && zone!=2.)backing=mix(backing,vec3(.39,.424,.407),film*step(.56,f)*.52);
      }
      glass=backing*mix(vec3(.899,.955,.983),vec3(1.023,.975,.916),f);
      if(extended || faceSet==4. || faceSet==13. || faceSet==18. || faceSet>=30.){
        vec3 dye=mix(vec3(.045,.171,.239),vec3(.151,.416,.46),infill);
        if(faceSet==19.)dye*=vec3(.93,1.18,.93);
        if(faceSet==21.||faceSet==23.)dye=mix(vec3(.038,.061,.074),vec3(.118,.209,.235),infill);
        if(faceSet==28.)dye=vec3(.037,.084,.085);
        if(faceSet==30.)dye=mix(vec3(.063,.177,.206),vec3(.129,.419,.386),infill);
        if(faceSet==31.)dye=mix(vec3(.019,.051,.092),vec3(.104,.221,.311),infill);
        float amount=(extended?.32:.26)+.19*step(.665,gh2);
        glass=mix(glass,dye,amount);
        roomEmit*=.59;
      }else if(st==1. && home){
        float replacement=step(.64,infill);
        vec3 coat=mix(vec3(.079,.141,.153),vec3(.112,.223,.314),mod(swatch,2.));
        glass=mix(glass,coat,.097+.25*replacement);
      }
    }
`;
