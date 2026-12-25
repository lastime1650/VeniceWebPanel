import type { BuildingFace } from './buildingFaces';

type Box=(u:number,y:number,offset:number,width:number,height:number,depth:number,color:number)=>void;
const iron=0x36393f, ink=0x232832, stone=0x9f9b9c, metal=0xbebec0, light=0xd1d2d4;

// 고덕동 729. 거리뷰 42의 방위 104, 149, 194, 239에서 본 주차장 상부만 재현.
// 기둥 간격과 지하 쪽 가려진 끝은 inferred. 램프 경사나 지하 개구부를 지형에 만들지 않는다.
// 기준 u,d(m)는 NGII B0010000000SKMF4T 건물 남면. 이 면에서만 1회 호출한다.
function parkingCover(base:number,box:Box) {
  const grade=base+.409, start=-1.34, end=18.84, front=11.025, far=17.585;
  const width=far-front, mid=(front+far)*.5;
  // 132.4㎡ 등록면적, 42번의 단차 있는 지붕. 노출된 철골과 반투명 판의 색을 구분한다.
  const bays=[start,2.35,6.15,8.92,13.81,end];
  for(const d of [front,far]){
    for(let j=0;j<bays.length;j++){
      const u=bays[j], high=j>=3, h=high?3.943:3.443;
      const lip=j===bays.length-1;
      const w=lip?.546:.165;
      box(u,grade+h*.5-.238,d,w,h+.476,w,lip?stone:iron);
      if(lip && d===front)box(u,grade+h+.098,mid,.589,.419,width+.526,stone);
      if(j===bays.length-1)continue;
      const right=bays[j+1], L=right-u, x=(u+right)*.5;
      box(x,grade+h-.223,d,L,.345,.053,iron);
      for(const dy of [-.397,-.032])box(x,grade+h+dy,d,L,.038,.214,ink);
      if (d===front) {
        for (const side of [-1,1]){
          const joint=x+side*L*.314;
          box(joint,grade+h-.216,d-.035,.154,.321,.021,ink);
          for(let k=0;k<4;k++)box(joint,grade+h-.096-k*.079,d-.053,.026,.028,.029,stone);
        }
        for(let i=0;i<4;i++){
          const w=L*.25;
          box(u+i*w,grade+h+.01,mid,.074,.135,width+.22,iron);
          box(u+(i+.5)*w,grade+h+.104,mid,w-.009,.057,width+.208,i%2===0?0x5b616a:0x686c73);
        }
        box(u,grade+h-.179,mid,.157,.37,width,iron);
        box(x,grade+h+.007,mid,L,.141,.091,iron);
      }
    }
    const length=end-start;
    box((end+start)*.5,grade+1.424,d,length,.072,.079,iron);
    box((end+start)*.5,grade+.243,d,length,.084,.082,iron);
    for(let k=1;k<132;k++)box(start+length*k/132,grade+.831,d,.022,1.183,.029,iron);
  }
  box(8.92,grade+3.743,mid,.248,.516,width+.238,iron);
  // 인도 쪽 낮은 석재 환기부. 폭과 깊이는 104·194도 모서리의 지면 교선.
  const x=5.643;
  box(x,grade+.794,10.226,13.03,2.13,1.568,stone);
  box(x,grade+1.906,10.226,13.092,.094,1.632,0xbab4b0);
  for(const [u,w] of [[.462,1.092],[8.73,6.459]]){
    box(u,grade+1.031,9.428,w,1.421,.068,ink);
    for(let i=0;i<20;i++)box(u,grade+.366+i*.07,9.383,w-.046,.044,.062,0x575960);
    const n=w<2?1:6;
    for(let i=0;i<=n;i++)box(u+(w-.049)*(i/n-.5),grade+1.03,9.352,.048,1.436,.067,iron);
  }
  for(let i=0;i<=11;i++)box(-.832+i*1.186,grade+.975,9.435,.012,1.831,.022,0x807c7c);
}

export function onbitTrim(f:BuildingFace,base:number,h:number,fh:number,box:Box):boolean {
  const k=-(f.paint??0),L=f.length;
  if(k===48){
    if(Math.abs(f.x-4920.55)<.05 && f.nz>.97 && Math.abs(L-20.711)<.04)parkingCover(base,box);
    const sill=h-4.072, head=h-2.395;
    box(L*.5,base+h-.029,.069,L,.084,.163,metal);
    for(const u of [3.718,8.831,17.86]) {
      const w=3.486;
      for(let i=0;i<=4;i++)box(u+w*(i*.25-.5),base+(sill+head)*.5,.029,.095,head-sill,.111,metal);
      for(const dy of [0,.568,1.052,1.677])box(u,base+sill+dy,.036,w,.085,.117,metal);
      box(u,base+sill-.056,.052,w+.171,.069,.121,iron);
    }
    for(const u of [4.04,13.61,18.28])box(u,base+h-1.756,.082,.155,.171,.194,0xab6446);
    return true;
  }
  if(k===77 || k===79) {
    if(k===79)return true;
    for(let row=0;row<Math.floor(h/6.41);row++)
      box(L*.5,base+h-.196-row*6.41,.026,L-.285,.024,.068,iron);
    return true;
  }
  if(k===49 || k===78) {
    const back=k===78, count=Math.max(1,Math.round(L/(back?5.48:3.16))), cw=L/count;
    for(let j=0;j<count;j++){
      const u=(j+.5)*cw;
      for(let i=1;i*fh<h-2.4;i++){
        const y=base+i*fh;
        if(!back){
          box(u,y+.991,.103,.615*cw,.054,.229,iron);
          for(const sign of [-1,1])box(u+sign*.298*cw,y+.706,.111,.04,.599,.081,metal);
        }else box(u,y+1.223,.049,1.818,.067,.122,light);
      }
    }
    return true;
  }
  return false;
}

export const ONBIT_GLSL = `
          if(ec==48.) {
            float ledge=top-1.517;
            vec2 tile=vec2(lu/1.24,(ledge-y)/.317);
            float seam=max(fBand(fract(tile.x),.992,1.005),fBand(fract(tile.y),.982,1.015));
            float tone=fHash(vec3(floor(tile),.67));
            over=mix(vec3(.225,.047,.034),vec3(.492,.164,.084),tone*tone*.743)
                *(.857+.254*grain-.311*seam*lineFade);
            if(y>ledge || lu<.814 || lu>L-.765)over=slabTile*.954;
            float winC=lu<6.275?3.718:lu<13.35?8.831:17.86;
            vec2 q=vec2(lu-winC,y-top+4.072);
            float slot=fRect(q,vec2(-1.856,-.091),vec2(1.856,1.742));
            over=mix(over,frame,slot);
            if(abs(q.x)<1.745 && q.y>0. && q.y<1.677) {
              float px=fract(q.x/.8715);
              float mid=fBand(q.y,.571,1.048);
              float solid=max(fBand(abs(px-.5),.429,.507),
                max(fBand(abs(q.y-.568),-.02,.045),fBand(abs(q.y-1.052),-.02,.045)));
              solid=max(solid,mid*(1.-fRect(vec2(px,q.y),vec2(.146,.689),vec2(.854,.922))));
              over=mix(vec3(.021,.022,.034),pearl*.82,solid);
              metalM=solid; glassM=(1.-solid)*.708;
              rP=vec2(q.x+1.745,q.y);rS=vec3(3.49,1.677,4.69);rK=-1.;reveal=.392;
            }
          } else if(ec==77.) {
            // 205동과 206동의 교차하는 짙은 패널 띠. 검은 면을 실내 유리로 분류하지 않는다.
            bool tall=vNum==206.;
            float drop=top-y;
            float split=mod(floor(drop/6.41),2.)<.5?.34:.663;
            float rib=fBand(abs(x-split),-.001,.036);
            float panel=fBand(x,.031,.969)*fBand(drop,.198,tall?18.974:32.08)*(1.-rib);
            plateHeight=tall?35.54:33.68;plateCenter=tall?.377:.61;plateW=3.154;plateH=1.584;
            float flag=fBand(abs(y-plateHeight),-.05,1.489)*fBand(abs(x-plateCenter),-.013,.323);
            vec2 joint=abs(fract(vec2(x*11.,drop/1.574))-.5);
            float edge=max(fBand(joint.x,.484,.514),fBand(joint.y,.491,.517));
            over=pearl;
            if(y<(tall?16.7:11.6))over=mix(smoke,pearl,rib);
            over=mix(over,vec3(.012,.017,.038)+vec3(.107,.138,.175)*edge*lineFade,panel*(1.-flag));
            metalM=panel*(1.-flag)*.586;
            if(tall && y>20.2 && y<27.69) {
              vec2 petal=vec2(lu-L*.5,y-24.66);
              float r=length(petal);
              float theta=atan(petal.y,petal.x+.00001)+r*.281;
              float lobe=abs(fract(theta*1.90986)-.5);
              float span=.421*sqrt(max(0.,1.-pow(abs(r-1.778)/.934,2.)));
              float mark=fBand(r,.844,2.712)*fBand(lobe,-.001,span);
              over=mix(over,mix(vec3(.261,.154,.119),vec3(.318,.375,.073),
                        step(.5,fract(theta*.95493))),mark);
            }
            if(tall && y>16.85 && y<22.186){
              fBox=vec2(L*.829,3.118);
              float ko=fText(vec2((lu-.5*L)/fBox.x,(y-20.476)/fBox.y)+.5,123.);
              fBox=vec2(L*.93,1.553);
              float en=fText(vec2((lu-.5*L)/fBox.x,(y-18.374)/fBox.y)+.5,124.);
              float typeInk=max(ko,en);
              over=mix(over,vec3(.027,.028,.031),typeInk);
              overM=max(overM,typeInk);
            }
          } else if(ec==79.) {
            float seam=fBand(fract(y/2.96),.967,1.)*lineFade;
            over=mix(slabTile*.89,smoke,step(.6,fract(x*1.191)))* (1.-seam*.46);
            if(vNum<.5)over=warm*(.816-.253*fBand(fract(y/.196),.935,.996)*lineFade);
            float plate=abs(lu-(L-.563));
            if(vNum>.5 && plate<.527 && y>13.95 && y<17.24) {
              over=vec3(.049,.067,.093);
              float cell=floor((17.039-y)/.927);
              if(cell>=0. && cell<3.) {
                float id=mod(floor(vNum/pow(10.,2.-cell)+.001),10.);
                fBox=vec2(.683,.823);
                vec2 q=vec2((lu-L+.563)/.683,(y-16.575+.927*cell)/.823)+.5;
                float glyph=fDigits(q,id,1.);
                over=mix(over,pearl,glyph);overM=max(overM,glyph);
              }
            }
          } else {
            bool back=ec==78.;
            nb=max(1.,floor(L/(back?5.48:3.16)+.5));cw=L/nb;
            bx=lu/cw;bi=floor(bx);fx=fract(bx);
            bool block=mod(floor(fi/3.)+bi,3.)==1.;
            float field=fBand(fy,.1,.928);
            float rule=max(fBand(fy,-.01,.104),fBand(abs(fx-.5),.419,.522)*float(block));
            over=mix(smoke,pearl,rule);
            float shade=fBand(fx,.484,.996)*field;
            if(!back) {
              vec2 joint=abs(fract(vec2(lu/.925,y/1.634))-.5);
              float edge=max(fBand(joint.x,.484,.514),fBand(joint.y,.491,.517));
              over=mix(over,vec3(.015,.023,.041)+.132*edge*lineFade,shade*(1.-rule));
              metalM=shade*(1.-rule)*.43;
            } else if(L<8.)over=slabTile*1.47;
            float cell=back?.5:.266;
            float halfW=back?.873:.671;
            float low=back?.403:.158, high=back?.698:.879;
            float paneX=(fx-cell)*cw;
            float join=fBand(abs(paneX),-.013,.039);
            float outer=fRect(vec2(paneX,fy),vec2(-halfW-.057,low-.014),vec2(halfW+.057,high+.017));
            float pane=fRect(vec2(paneX,fy),vec2(-halfW,low),vec2(halfW,high));
            over=mix(over,back?pearl:frame,outer);
            glassM=pane*(1.-join);
            rP=vec2((fx-cell)*cw+halfW,fy*fh);rS=vec3(cw,fh,3.973);rK=back?-1.:0.;
          }
`;
