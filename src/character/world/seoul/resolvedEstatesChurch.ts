/** Front, side entrance and tower at the 2026 church beside Cheonjangsan-ro 6-gil.
 * Points 109, 110 and 142–144. Roof volume is above the registered 28.4 m body.
 * The tower returns, hidden rear and exact tread pitch are inferred. */
import type {BuildingFace} from './buildingFaces';
import type {DeckBox} from './resolvedEstatesBridge';

const ash=0x96999b, cap=0xc7c8c2, frame=0x252a2d, stone=0xa8aaa4;
export function imunChurchTrim(f:BuildingFace,base:number,H:number,B:DeckBox,ground?:(x:number,z:number)=>number) {
  const L=f.length;
  if(f.paint===-137){
    // North entrance faces the raised crossing. Steps follow the footpath rather than
    // cutting a flat platform across the sloping frontage.
    const G=(u:number,d:number)=>ground?.(f.x+u*f.ux+d*f.nx,f.z+u*f.uz+d*f.nz)??base+1.30;
    const plaza=Math.max(G(7.6,1.56),G(15.9,1.56))+.71;
    function bed(a:number,b:number,d0:number,d1:number,surface:number){
      const bedrock=Math.min(G(a,d0),G(a,d1),G(b,d0),G(b,d1))-.14;
      B((a+b)/2,(bedrock+surface)/2,(d0+d1)/2,b-a,surface-bedrock,d1-d0,stone);
    }
    function steps(a:number,b:number) {
      const surface=G((a+b)/2,1.56)+.26;
      for(let i=0;i<3;i++) {
        const top=surface+(plaza-surface)*(i+1)/3;
        bed(a,b,1.243-i*.312,1.56-i*.312,top);
        B((a+b)/2,top-.024,1.534-i*.312,b-a+.013,.045,.089,cap);
      }
      for(const u of [a+.107,b-.107]){
        for(const d of [.37,1.428])B(u,plaza+.28,d,.048,1.105,.048,ash);
        B(u,plaza+.732,.893,.062,.061,1.39,0xb0b1aa,.273);
      }
    }
    bed(0,L+2.35,-.113,.619,plaza);
    bed(.01,5.2,.619,1.56,plaza);
    bed(10,L,.619,1.56,plaza);
    steps(5.2,10);
    steps(L,L+2.35);
    // East flight from the plinth, with a short landing against the side glazing.
    const count=23,run=.295,rise=.163;
    for(let i=0;i<count;i++) {
      const d=-.241-i*run,y=plaza+i*rise;
      B(L+1.153,y-.092,d,2.154,.191,run+.013,stone);
      B(L+1.153,y+.002,d+run*.411,2.155,.026,.062,cap);
      for(const u of [L+.106,L+2.202])if(i%2===0)B(u,y+.49,d,.044,1.012,.044,ash);
    }
    const pitch=Math.atan2(rise,run);
    for(const u of [L+.118,L+2.203]){
      const y=plaza+rise*11;
      B(u,y-.168,-3.486,.162,.314,7.75,stone,pitch);
      for(const h of [.186,.527,.997])B(u,y+h,-3.486,.043,.056,7.67,h>.9?cap:ash,pitch);
    }
    B(L+1.157,plaza+22*rise-.119,-7.723,2.339,.237,1.847,cap);
    B(L+2.212,plaza+22*rise+.475,-7.727,.057,1.159,1.848,0x608078);
    // Tall glass stair and three-bay entrance.
    for(const x of [1.06,2.082,3.112,4.15])B(x,base+14.365,.071,.075,24.303,.153,frame);
    for(let i=0;i<20;i++)B(2.607,base+2.221+1.223*i,.082,3.152,.061,.153,frame);
    for(const x of [5.697,6.813,7.929,9.046,10.162,11.278,12.394,13.511])B(x,base+3.906,.067,.061,3.188,.14,frame);
    for(const x of [10.267,10.089])B(x,base+3.45,.214,.041,.795,.067,ash);
    for(const y of [5.76,15.23,19.64,23.46,26.26])B(8.412,base+y,.093,3.67,.117,.202,frame);
    // Narrow west projection, open at the roof. Its side returns are visible in the
    // oblique views. The painted cross is a pair of raised strips on the front.
    const y=base+H;
    B(2.632,y+1.963,-3.152,5.235,4.019,6.343,0xc3c4bf);
    B(.433,y+3.081,-3.16,.891,6.22,6.42,0x51545a);
    B(4.978,y+2.949,-3.101,.513,6.14,6.302,0x797b7c);
    B(2.625,y+5.923,-3.162,5.392,.621,6.594,0x5d6063);
    B(2.708,y+4.421,.146,.206,3.582,.206,0xecebe4);
    B(2.708,y+4.972,.154,2.298,.206,.218,0xecebe4);
    return true;
  }
  if(f.paint===-138) {
    // West. The observed single parking opening, yellow pier and dark metal drip edge.
    B(16.601,base+5.763,.487,8.962,.342,1.052,0x323337);
    B(16.601,base+5.541,.482,8.777,.127,.973,ash);
    B(14.945,base+3.204,.116,.638,3.219,.276,0xe8b742);
    B(14.945,base+1.721,.137,.648,.315,.309,frame);
    for(const u of [12.34,20.82])B(u,base+3.19,.132,.213,3.331,.309,stone);
    for(const u of [21.112,23.331,25.561]) {
      for(const s of [-1,1])B(u+s*.879,base+1.783,.438,.048,.642,.048,ash);
      B(u,base+2.078,.438,1.81,.052,.054,ash);
    }
    B(L-6.942,base+H*.499,.059,.096,H*.994,.128,0x979da2);
    return true;
  }
  if(f.paint===-139){
    B(L*.5,base+H-.113,.084,L-.031,.169,.183,cap);
    if(L>13.3&&L<13.5){
      for(let j=0;j<8;j++)B(.113+1.472*j,base+6.002,.078,.069,7.52,.129,frame);
      for(let i=0;i<4;i++)B(5.26,base+2.545+i*1.715,.077,10.416,.059,.131,frame);
    }
    return true;
  }
  return false;
}

// Only codes assigned to the 2026 church use this branch.
export const IMUN_CHURCH_GLSL=`
    vec2 chPoint=vec2(lu,y);
    float chBars=0.;
    float chGlass=0.;
    float chText=0.;
    float chCore=0.;
    over=slabTile*1.475;
    if(ec==137.){
      // Narrow full-height stair window and mullioned panels. The temporary cloth sign is omitted.
      chCore=fBand(lu,-.11,1.074);
      float chStairs=fRect(chPoint,vec2(1.06,2.219),vec2(4.15,26.47));
      float chEntry=fRect(chPoint,vec2(5.697,2.241),vec2(13.509,5.541));
      float chTall=fRect(chPoint,vec2(6.785,7.952),vec2(10.216,18.515));
      float chLetter=fBand(lu,6.843,10.144)*max(fBand(y,20.075,21.663),fBand(y,23.071,24.757));
      float chPunch=fBand(lu,11.74,12.833)*fBand(y,12.26,25.81)*fBand(fract((y-12.236)/3.738),.07,.58);
      chGlass=max(chStairs,max(chEntry,max(chTall,max(chLetter,chPunch))));
      vec2 chPitch=chStairs>.5?vec2(1.032,1.224):chEntry>.5?vec2(1.116,2.562):vec2(1.117,1.31);
      vec2 chStart=chStairs>.5?vec2(1.06,2.221):chEntry>.5?vec2(5.697,2.235):vec2(6.789,7.913);
      vec2 chGrid=abs(fract((chPoint-chStart)/chPitch)-.5);
      chBars=max(fBand(chGrid.x,.455,.532),fBand(chGrid.y,.458,.532));
      if(chPunch>.5)chBars=0.;
      ipGlass=mix(vec3(.019,.029,.032),vec3(.057,.113,.119),chStairs+.48*chTall);
      float chFlight=fract((y+mod(floor(y/3.66),2.)*2.05*(lu-2.05)-lu)/3.66);
      ipGlass+=chStairs*vec3(.078,.088,.075)*fBand(chFlight,.121,.243);
      fBox=vec2(4.895,1.125);
      chText=fText((chPoint-vec2(9.711,6.589))/fBox+.5,101.);
    }else if(ec==138.){
      float chBack=L-lu;
      chCore=fBand(chBack,-.731,6.934);
      bool chGate=chBack>6.927 && chBack<15.509;
      if(chGate&&y<5.04&&y>1.486){
        float chPost=fBand(lu,14.61,15.267);
        float chReveal=fBand(y,1.486,1.79)+fBand(y,4.761,5.044);
        over=mix(vec3(.012,.017,.019),slabTile*.659,chReveal);
        over=mix(over,vec3(.795,.482,.097),chPost);
      }else if(chBack<6.89&&y>18.546&&y<25.997){
        float chPos=(25.996-y)/1.49;
        float chRow=clamp(floor(chPos),0.,4.);
        fBox=vec2(6.865,1.79);
        vec2 chUV=vec2((4.5-chRow+(lu-23.98)/1.373)/5.,.5+(.5-fract(chPos))*.807);
        float chVisible=fBand(lu,23.306,24.655);
        chText=fText(chUV,101.)*chVisible;
      }else if(chBack>7.242){
        float chTop=fBand(y,15.069,27.567);
        vec2 chCell=fract(vec2((lu-.337)/3.417,(y-.377)/3.667));
        chGlass=chTop*fRect(chCell,vec2(.263,.17),vec2(.634,.649));
        chGlass=max(chGlass,fBand(y,8.834,11.401)*fBand(fract(lu/1.326),.11,.557)*fBand(lu,10.382,20.372));
        chGlass=max(chGlass,fBand(y,6.774,7.718)*fBand(fract(lu/3.62),.12,.296));
        chBars=fBand(chCell.y,.411,.448);
      }
    }else if(L>13.28&&L<13.55){
      // East landing. A second observed text line runs across the high east wall.
      float chLower=fBand(y,2.23,9.538)*fBand(lu,.101,10.461);
      float chStripe=fRect(chPoint,vec2(.67,9.169),vec2(2.145,16.889));
      float chSmall=fBand(y,12.31,14.878)*fBand(fract(lu/1.12),.36,.77)*fBand(lu,4.94,12.1);
      float chUpper=fBand(y,15.824,26.393)*fRect(fract(chPoint/vec2(3.819,3.93)),vec2(.229,.252),vec2(.679,.688));
      chGlass=max(max(chLower,chStripe),max(chSmall,chUpper));
      chBars=max(fBand(fract((lu-.113)/1.472),.951,1.),fBand(fract((y-.781)/1.715),.946,1.));
      fBox=vec2(6.084,1.468);
      chText=fText((chPoint-vec2(5.316,27.407))/fBox+.5,101.);
    }else if(L>7.){
      vec2 chBay=fract((chPoint-.591)/vec2(3.711,3.997));
      chGlass=fRect(chBay,vec2(.173,.195),vec2(.794,.638))*fBand(y,1.24,top-1.14);
      chBars=fBand(abs(chBay.x-.448),-.009,.024);
    }
    over=mix(over,slabTile*vec3(.475,.531,.596),chCore);
    over=mix(over,mix(vec3(.024,.025,.026),vec3(.738,.576,.343),chCore),chText);
    ipOpening=chGlass;
    ipBars=chBars;
`;
