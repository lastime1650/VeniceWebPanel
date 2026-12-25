import type { Footprint, BuildingFace } from './buildingFaces';
import type { TitleMatch } from './naruteoBuildingFix';
import { onbitTrim, ONBIT_GLSL } from './resolvedEstatesOnbit';
import { streetFace, streetTrim, STREET_GLSL } from './resolvedEstatesStreet';
import { baileySquareTrim, BAILEY_SQUARE_GLSL } from './resolvedEstatesBailey';

type Box=(u:number,y:number,offset:number,width:number,height:number,depth:number,color:number)=>void;

// 외곽의 순서대로 필요한 면만 지정한다. 창·발코니의 반복 및 새로 가린 부분은 inferred.
// 공사 가설물과 도로 시설은 건물에 붙이지 않는다. 특히 12번 방음벽, 16번 문주는 별도 설비다.
type Witness = { label?:number; walls:Record<number,number[]> };
const bailey:Record<number,Witness>={
  114:{label:35,walls:{40:[35],41:[5],42:[3],43:[0]}},
  115:{label:0,walls:{40:[0],42:[4,6],43:[1]}},
  116:{walls:{44:[23],41:[22]}},
};
const perla:Record<number,Witness>={
  103:{walls:{50:[1,3,10],51:[5]}},
  104:{walls:{51:[12],52:[5,7],53:[9],55:[14]}},
  105:{label:14,walls:{53:[0],51:[1],52:[3],54:[14]}},
  106:{walls:{52:[10]}},
  201:{label:14,walls:{56:[14],55:[13],50:[4,6,15],57:[16],58:[17]}},
  202:{walls:{58:[0,2],59:[3]}},
  203:{walls:{58:[0],51:[15],60:[17],52:[18]}},
  204:{label:14,walls:{59:[0],50:[7,9],56:[14],58:[15],61:[16]}},
  301:{walls:{59:[10],50:[11,13],58:[16,17],57:[18]}},
  302:{label:18,walls:{57:[19],52:[20,0],58:[2],56:[18],50:[14,16]}},
  304:{walls:{58:[6],50:[8,12,14],60:[10,11]}},
};
const onbit:Record<number,Witness>={
  201:{walls:{49:[0]}},
  202:{walls:{78:[3,9,11,13]}},
  203:{walls:{46:[0,2]}},
  204:{label:0,walls:{46:[1],79:[0]}},
  205:{label:2,walls:{77:[2],46:[1],78:[3,5,7,9]}},
  206:{label:4,walls:{77:[4],49:[3]}},
};

export function witnessFace(plan:Footprint,title:TitleMatch):number|undefined {
  const {site,dong}=title;
  const extra=streetFace(plan,title);
  if (extra!==undefined) return extra;
  if(site==='올림픽파크포레온 작은도서관-5' && !dong) {
    plan.front=plan.corner=null;
    for (const f of plan.faces) f.paint=f.nx<-.9 ? -62 : f.length>40 ? -63 : -39;
    return -1;
  }
  if(site==='고덕 온빛채 경로당,피트니스' && !dong) {
    plan.front=plan.corner=null;
    for(const [i,f] of plan.faces.entries())f.paint=i===0 && f.nz>.97 && f.length>20 ? -48 : -39;
    return -1;
  }
  if(site==='원베일리 스퀘어' && !dong) {
    plan.front=plan.corner=null;
    // 측면이나 반대편에 주 출입구를 복제하지 않는다.
    for (const [i,f] of plan.faces.entries()) f.paint=i===7 && f.nz>.92 && Math.abs(f.length-93)<.25 ? -45
      : i===6 || i===20 || i===18 || i===19 ? -47 : -39;
    return -1;
  }
  const row=site==='래미안 원베일리'?bailey[dong]:site==='래미안 원페를라'?perla[dong]:site==='고덕 온빛채'?onbit[dong]:undefined;
  if(!row) return;
  for(const [kind,walls] of Object.entries(row.walls))
    for(const i of walls) if (plan.faces[i]?.length>=3.6) plan.faces[i].paint=-Number(kind);
  return !title.inferredNumber && row.label!==undefined && plan.faces[row.label]?.paint!==undefined ? row.label : -1;
}

const white=0xd5d5d3, shale=0x4c4847, bronze=0x71605b, alloy=0x90959b, graphite=0x3c4044;
export function witnessTrim(f:BuildingFace,base:number,height:number,fh:number,box:Box) {
  const k=-(f.paint ?? 0), L=f.length, mid=L*.5;
  if((k===48 || k===49 || k>=77 && k<=79))return onbitTrim(f,base,height,fh,box);
  if(k>=64)return streetTrim(f,base,height,fh,box);
  if(k<40 || k>63)return false;
  if(k===62 || k===63) {
    const lip=height-8.73;
    const n=k===62?13:Math.round(L/1.62);
    for(let col=1;col<n;col++) {
      const delta=k===62 && col/n>.47 ? 1.118 : 0;
      box(L*col/n,base+lip+4.34-delta*.5,.074,.058,8.63-delta,.158,graphite);
    }
    for(let i=0;i<=6;i++)
      box(mid,base+lip+.059+(8.60*i/6),.069,L-.032,.085,.15,graphite);
    box(mid,base+lip-.195,.193,L-.033,.347,.414,graphite);
    if(k===62) {
      for(const frac of [.073,.422,.721])box(frac*L,base+lip*.5,.15,.354,lip,.328,shale);
      for(const frac of [.528,.583,.639,.682,.771,.839,.903])box(frac*L,base+lip*.5,.065,.058,lip-.29,.143,graphite);
    }
    return true;
  }
  if (k===45 || k===47) {
    if(baileySquareTrim(k,L,base,height,box))return true;
    const n=Math.max(1,Math.round(L/1.23));
    for(let i=1;i<n;i++) {
      const w=i%3===0?.117:.056;
      box(i*L/n,base+height/2,.039,w,height-.08,.105,i%3===0?alloy:graphite);
    }
    for(let j=1;j<=5;j++)
      box(mid,base+5+(j-1)*(height-5)/4-.114,.132,L-.04,.195,.282,alloy);
    return true;
  }
  if (k===40 || k===56) {
    const to=k===40?Math.min(51.6,height):height;
    const from=k===40?19.4:15.;
    box(mid,base+from,.092,L-.077,.178,.203,graphite);
    if(k===40) {
      box(mid,base+to,.154,L-.057,.27,.34,alloy);
      for(let j=1;from+j*fh*2<to;j++) {
        const y=base+from+j*fh*2;
        for(const sign of [-1,1]) {
          const u=mid+sign*(mid-.56);
          box(u,y,.36,1.09,.165,.73,shale);
          box(u,y+1.06,.676,1.08,.042,.049,alloy);
          for (const side of [-1,1])box(u+side*.502,y+.55,.672,.034,1.01,.036,alloy);
        }
      }
    }
    return true;
  }
  if(k===57 || k===59 || k===60) {
    const n=k===57?8:k===59?3:2;
    for(let i=0;i<=n;i++)
      box(.097+i*(L-.194)/n,base+height*.5,k===57?.108:.04,k===57?.162:.18,height-.05,k===57?.24:.1,k===60?alloy:white);
    return true;
  }
  if (k===54) {
    const u=L*.27;
    for(const sign of [-1,1])box(u+sign*3.271,base+3.774,.296,.78,7.548,.62,white);
    box(u,base+7.91,.297,7.327,.73,.622,white);
    box(u,base+3.088,.161,5.73,.104,.347,graphite);
    for(const sign of [-1,1])box(u+sign*.642,base+1.55,.077,.071,3.1,.17,graphite);
  }
  const n=Math.max(1,Math.round(L/(k===46?3.64:3.18))),w=L/n;
  const glazed=k===41 || k===44 || k===58 || k===61;
  if(glazed)for(let j=0;j<=n;j++)
    box(.055+j*(L-.11)/n,base+height*.5,.057,.104,height-.02,.139,alloy);
  for(let row=1;row*fh<height-.3;row++) {
    const y=base+row*fh;
    if (glazed || k===46)box(mid,y,.063,L-.055,.11,.151,k===46?white:graphite);
    if (k===53 || k===55) {
      if(row*fh>height-2.9)continue;
      for(let i=-3;i<=3;i++)box(.86*L,y+fh*.5+i*.148,.059,.198*L,.065,.141,graphite);
      continue;
    }
    if(k===54 && row<=2)continue;
    const project=(k===51 || k===52 || k===54) && row*fh<height-1.6;
    if (!project && row>6)continue;
    for(let j=0;j<n;j++){
      const u=(j+.5)*w;
      const alternating=k===52 && L>14;
      const balcony=project && (k===51 ? (j===1 || j===n-2) : alternating ? (j===n-1 || j===0) : k===52 ? j===n-1 : j===0);
      if(!balcony && row>6)continue;
      const depth=balcony?.67:.16, width=w*(balcony?.716:.802);
      const at=alternating && balcony?u+(row%2===0?-.105:.105)*w:u;
      box(at,y+.124*fh,depth*.483,width,balcony?.18:.083,depth,balcony?k===52?bronze:white:alloy);
      if(balcony) {
        box(at,y+1.43,depth-.035,width,.041,.044,graphite);
        for(const sign of [-1,1]){
          const post=at+sign*(width*.5-.036);
          box(post,y+.916,depth-.035,.036,1.03,.04,graphite);
          box(post,y+1.43,depth*.5,.035,.04,depth,graphite);
        }
      }
    }
  }
  return true;
}

/** 현재 관측한 면에 한정한다. facade.ts의 공통 좌표, 재질, 방 및 동번호 함수를 사용한다. */
export const WITNESS_GLSL = `
        vec3 warm=vec3(.248,.19,.17)*(.871+.164*grain);
        vec3 frame=vec3(.04,.041,.044);
        float course=1.-.115*stoneJoint*lineFade;
        float plateCenter=.5, plateHeight=-1., plateW=3.48, plateH=1.99;
        if (ec==48. || ec==49. || (ec>=77. && ec<=79.)) {
          ${ONBIT_GLSL}
        } else if (ec>=64.) {
          ${STREET_GLSL}
        } else if (ec==62. || ec==63.) {
          bool mainWall=ec==62.;
          float lip=top-8.73;
          nb=mainWall?13.:floor(L/1.62+.5);
          cw=L/nb; bx=lu/cw; bi=floor(bx); fx=fract(bx);
          vec2 q=vec2(fx,(y-lip)/8.73);
          float ribs=max(fBand(abs(fx-.5),.471,.517),fBand(abs(fract(q.y*6.)-.5),.472,.515));
          over=frame;
          if(y>lip) {
            float edge=max(fBand(min(lu,L-lu),-.03,.09),fBand(top-y,-.02,.108));
            // 24·107·108. 중성색 실내 대신 옅은 단층 유리와 짙은 청색 반사 유리를 구분한다.
            float coverage=1.-max(ribs,edge);
            float tint=smoothstep(.09,.81,q.y)*.39+.736;
            vec3 tintGlass=mainWall ? vec3(.023,.128,.354) : vec3(.017,.059,.113);
            over=mix(over,tintGlass*tint*(.877+.24*fHash(vec3(bi,9.3,seed))),coverage);
            glassM=coverage*.399;
            metalM=ribs;
            rK=-1.;shopM=0.;depthM=.107;
            reveal=.804; fy=q.y;
            if(mainWall && y>top-1.21) {
              // 24번 104°, 유리 상단에 부착된 영문 주표기와 더 작은 한글 부표기.
              fBox=vec2(5.476,1.026);
              float english=fText(vec2((lu-.781*L)/fBox.x,(y-top+.615)/fBox.y)+.5,120.);
              fBox=vec2(1.38,.512);
              float korean=fText(vec2((lu-.537*L)/fBox.x,(y-top+.739)/fBox.y)+.5,121.);
              float line=max(english,korean);
              over=mix(over,vec3(.91,.922,.911),line);
              glassM*=1.-line;metalM*=1.-line;overM=max(overM,line);
            }
          } else {
            float col=max(max(fBand(abs(x-.073),-.01,.014),fBand(abs(x-.422),-.01,.014)),
              fBand(abs(x-.721),-.01,.014));
            over=mix(vec3(.022,.029,.035),basalt,col);
            bool windowPanel=mainWall?x>.49:true;
            if(windowPanel) {
              glassM=fBand(y,.15,lip-.46)*fBand(fx,.036,.962)*(1.-col);
              reveal=.49;
            } else if(x>.086 && x<.399 && y<lip-.43) {
              openM=.154;reveal=.36;rK=3.;rP=vec2((x-.086)*L,y);rS=vec3(.313*L,lip-.43,8.42);
            }
          }
        } else if (ec==45. || ec==47.) {
          ${BAILEY_SQUARE_GLSL}
        } else if (ec==40. || ec==56.) {
          // 원베일리의 짙은 석재 측벽, 원페를라 201의 세로 코어
          bool bay=ec==40.;
          float rim=bay?fBand(x,.858,1.04):fBand(x,.016,.153);
          float panelLine=fBand(fy,.0,.024);
          over=bay?(y<19.4?basalt*.72:y<51.6?basalt*.59:slabTile*.79)
             :(y<15.?slabTile*.58:basalt*.64);
          over*=1.-.29*panelLine*lineFade;
          over=mix(over,bay?smoke:smoke*.56,rim);
          if(bay) {
            float edge=step(.406,abs(x-.5))*fBand(y,20.,51.6);
            glassM=edge*fBand(fy,.21,.835);
            float cap=fBand(y,51.5,52.7);
            over=mix(over,vec3(.322,.434,.457),cap);
            metalM=cap;
            if(vNum==114. && y>62.){
              fBox=vec2(20.02,3.706);
              float logo=fText(vec2((y-74.28)/fBox.x,(.812*L-lu)/fBox.y)+.5,122.);
              over=mix(over,pearl,logo);overM=max(overM,logo);
            }
            if(y<4.4) {
              glassM=fBand(fy,.083,.952)*step(y,3.1)*fBand(fract(lu/1.46),.048,.952);
              rP=vec2(fract(lu/3.7)*3.7,y);rS=vec3(3.7,3.13,5.29);rK=1.;
            }
          } else glassM=rim*fBand(fy,.44,.714);
          plateCenter=bay?(vNum==114.?.39:.37):vNum==204.?.405:vNum==302.?.617:.49;
          plateHeight=bay?34.:vNum==204.?22.45:vNum==302.?25.99:24.1;
          plateW=bay?3.66:vNum==204.?3.176:3.39; plateH=bay?1.84:1.78;
        } else if (ec==57.) {
          float rib=fBand(abs(fract(x*8.)-.5),.414,.519);
          over=mix(smoke*.381,pearl,rib);
          metalM=rib*.41;
        } else if (ec==59. || ec==60.) {
          // 격자 안의 루버는 유리가 아니다. 하부 석재는 진한 줄눈으로 분절한다.
          float cols=ec==60.?2.:3.;
          float panel=fRect(vec2(fract(x*cols),fy),vec2(.082,.133),vec2(.918,.872));
          float louver=fBand(fract(y/.116),.56,1.)*lineFade;
          over=mix(y<12.5?basalt:ec==59.?pearl:smoke, y<12.5?slabTile*.89:smoke*(.651+.22*louver),panel);
          over*=course; metalM=panel*.24;
        } else {
          bool onbitWall=ec==46., brown=ec==52. || ec==53., glassWall=ec==41. || ec==58. || ec==61.;
          bool perla=ec>=50.;
          bool darkWall=ec==44. || ec==54. || glassWall;
          nb=max(1.,floor(L/(onbitWall?3.64:3.18)+.5));
          cw=L/nb;bx=lu/cw;bi=floor(bx);fx=fract(bx);
          bool shaft=(ec==51. && abs(x-.5)<.075) || (ec==44. && x>.747) || ec==43.;
          bool corner=ec==54. && bi==0.;
          bool splitWall=ec==52. && L>14.;
          bool balcony=ec==51.?(bi==1.||bi==nb-2.):splitWall?(bi==nb-1. || bi==0.):ec==52.?bi==nb-1.:corner;
          vec2 q=vec2(fx,fy);
          vec3 outerPanel=brown?warm:darkWall?smoke:pearl;
          if(splitWall && (x<.632 || y>top-10.1))outerPanel=pearl;
          if (perla && y<12.44)outerPanel=basalt;
          if (shaft)outerPanel=basalt*.673;
          if (ec==44.) {
            outerPanel=x<.192?smoke:x<.709?pearl:x<.87?warm:basalt;
            if(y<9.65)outerPanel=slabTile*.85;
          }
          over=outerPanel*course;
          if (onbitWall)over=mix(over,smoke,step(.834,fy)*step(top-9.28,y));
          if (glassWall) {
            float grid=max(fBand(abs(fx-.5),.464,.519),fBand(abs(fy-.5),.469,.519));
            over=mix(over,vec3(.333,.352,.376),grid);
            glassM=grid*.11;
            metalM=grid;
          }
          bool vent=ec==55. || (ec==53. && x>.74);
          if (vent) {
            float grille=fBand(fy,.084,.93)*fBand(x,.759,.966);
            over=mix(over,frame*(.94+.91*fBand(fract(y/.148),.07,.478)*lineFade),grille);
            metalM=grille*.76;
          } else if(ec==54. && y<8.28 && abs(lu-L*.27)<3.663) {
            float dx=abs(lu-L*.27);
            float jamb=max(step(2.882,dx),step(7.545,y));
            over=mix(basalt*.497,pearl,jamb);
            glassM=fBand(dx,.689,2.82)*fBand(y,.094,2.985);
            rP=vec2(mod(lu,2.17),y);rS=vec3(2.17,3.15,6.);rK=1.;reveal=.53;
            plateHeight=2.723;plateCenter=.27;plateW=.87;plateH=.47;
          } else {
            float edge=shaft?.276:ec==53.?.231:onbitWall?.121:.105;
            float low=shaft?.397:ec==53.?.356:balcony?.132:.165;
            vec2 lo=vec2(edge,low), hi=vec2(1.-edge,shaft?.659:.86);
            float aperture=fRect(q,lo,hi);
            float revealShadow=fRect(q,lo-.028,hi+.029);
            over=mix(over,frame,revealShadow);
            float post=fBand(abs(fx-(bi==0.?.631:.348))*cw,-.019,.048);
            if (onbitWall)post=max(post,fBand(abs(fx-.692)*cw,-.019,.038));
            float rail=balcony?fBand(abs(fy*fh-1.43),-.014,.025):0.;
            float shift=splitWall && balcony ? (mod(fi,2.)<1.?-.105:.105) : 0.;
            float sill=fBand(fy,.092,.15)*fBand(fx-shift,.131,.871);
            over=mix(over,ec==52.?warm:pearl,sill*(balcony?1.:.29));
            over=mix(over,vec3(.275,.303,.325),rail*aperture);
            metalM=max(metalM,max(post,rail)*aperture);
            glassM=max(glassM,aperture*(1.-max(post,rail)));
            rP=q*vec2(cw,fh);rS=vec3(cw,fh,4.25);rK=shaft?-1.:0.;
            reveal=(darkWall?.859:1.)*mix(.452,1.,fRect(q,lo+.026,hi-.026));
          }
        }
        // 거리뷰 104의 153° 상향, 102의 093° 상향에서만 확인된 204동 북측 푸른 유리.
        if(ec==61. && x>.274 && y>11.8){
          float grill=max(fBand(abs(fract(lu/1.48)-.5),.483,.514),fBand(abs(fract(y/1.777)-.5),.488,.512));
          over=mix(vec3(.045,.085,.135),frame,grill);
          glassM=.796*(1.-grill);metalM=grill;
          reveal=.46;
          fBox=vec2(15.62,3.69);
          float logo=fText(vec2((y-top+9.72)/fBox.x,(L*.659-lu)/fBox.y)+.5,125.);
          over=mix(over,pearl,logo);glassM*=1.-logo;metalM*=1.-logo;
          overM=max(overM,logo);
        }
        if(plateHeight>0. && vNum>.5) {
          float digits=vNum>999.5?4.:3.;
          fBox=vec2(plateW/digits,plateH);
          vec2 glyph=vec2((lu-plateCenter*L)/plateW,(y-plateHeight)/plateH)+.5;
          float shadow=fDigits(glyph+vec2(.014,.023),floor(vNum+.5),digits);
          float letters=fDigits(glyph,floor(vNum+.5),digits);
          over=mix(over,frame,shadow);
          bool lightFace=ec==77. || ec==70. || ec==72. || (ec==71. && vNum!=1408.);
          over=mix(over,lightFace?vec3(.025,.029,.036):vec3(.886,.903,.913),letters);
          overM=max(overM,letters);
        }
`;
