import type { Survey } from './estateApproach';
import { schoolRoads } from './estateApproachSurfaceData';

// Each camera frame is in Seoul local metres. Reuse measured pavement,
// contours and crossings when extant. No random street furniture.
type Axis=[number,number,number,number];
interface Work { id:number;at:Axis;reach:number;draw:(r:Survey)=>void; }
const white=0xe0ded6,yellow=0xe9ae30,red=0xb95b4d;
function hump(r:Survey,a:number,b:number,l:number,h:number,n:number){
  r.box(a,b,l,h,0xcf962e,.109);
  const width=(h-l)/n;
  for(let i=0;i<n;i++){
    const line=(s:number)=>l+i*width+.05*width+.37*width*(s-a)/(b-a);
    r.patch(a,b,line,s=>line(s)+.50*width,white);
  }
}
function wangsan(r:Survey){
  // 113 looking north and 114 looking south. Garage apron, zebra and
  // hatched fire lanes are surveyed separately in estateCourt.
  hump(r,14.68,18.26,9.33,14.44,5);
  hump(r,-24.61,-20.57,9.3,14.42,5);
  r.box(11.3,34.79,9.08,9.22,yellow);
  r.box(-32.27,-2.01,9.07,9.21,yellow);
  r.mark(26.5,11.71,3.4,1.49,'30');
  r.mark(-18.44,11.81,2.26,3.55,'진입금지',true);
  r.mark(-14.51,11.81,3.54,1.45,'↑',true);
  for(const f of [-1,1]){
    r.patch(-14.77,-13.29,u=>11.74+(u+14)*f,u=>11.90+(u+14)*f,white);
  }
}
function asphalt(r:Survey){
  for(const [a,b,m,n,u,v]of schoolRoads[r.n]){
    r.patch(a,b,s=>m+(n-m)*(s-a)/(b-a),s=>u+(v-u)*(s-a)/(b-a),red,.109);
  }
}
function yellowCross(r:Survey,a:number,b:number,left:number,right:number,count:number,measuredWidth?:number){
  const spacing=(right-left)/count,half=measuredWidth===undefined?spacing*.265:measuredWidth/2;
  for(let i=0;i<count;i++){
    const center=left+spacing*(i+.485);
    r.box(a,b,center-half,center+half,yellow);
  }
}
function daechi(r:Survey){
  // 45. At the bend under the school wall. Two separate reflectors are
  // visible from 000, 284 and 329. Their widths and yaw are inferred.
  asphalt(r);
  r.mirror(1.51,-8.29,-.56);r.mirror(2.39,-7.98,.13);
  r.metalRail(4.39,31.45,s=>-7.89+.038*s,'yellow');
  r.lamp(7.17,2.45,-1);
  r.schoolShield(7.17,2.45);
  r.lamp(18.7,-7.53,1);
  r.skew(.30,-2.68);
  yellowCross(r,1.49,4.66,-6.4,1.12,8);
  r.skew();
  const left=(s:number)=>-7.02+.034*s;
  const centre=(s:number)=>-2.68+.016*s;
  r.stripe(6.12,32,left,.117);
  r.stripe(7.42,32,()=>1.12,.12);
  r.stripe(5.7,32,centre,.129);
  for(let i=0;i<12;i++)r.bollard(7.84+1.76*i,centre(7.84+1.76*i),true);
  r.box(6.71,7.11,-6.53,-2.57);
  r.mark(12.85,-4.67,3.43,1.43,'↑',true);
  r.mark(20.17,-4.59,3.87,1.48,'30',true);
  for(const d of [-5.6,-4.21,-2.92]){
    for(let j=0;j<6;j++){
      const w=.32*(j+1)/6;
      r.box(5.74+.11*j,5.86+.11*j,d-w,d+w);
    }
  }
}
function daechiSouth(r:Survey){
  yellowCross(r,9.32,12.51,-3.71,5.98,10);
  r.stripe(4.2,28.95,()=>-3.73,.128);
  r.stripe(14.52,29,()=>.19,.134);
  r.box(14.14,14.51,.33,5.94);
  r.mark(19.33,-1.63,3.44,1.32,'↑');
  r.metalRail(1.1,9.36,s=>Math.min(-4.48,-6.26+.41*s));
  r.metalRail(13.7,26.96,()=>-4.52);
  r.metalRail(14.51,27,()=>6.81,'plain');
  for(const u of [12.45,14.04,15.87,17.58])r.bollard(u,7.22);
}
function daechiWest(r:Survey){
  yellowCross(r,13.53,16.64,-8.42,-1.1,8);
  r.metalRail(4.14,12.08,s=>Math.max(.39,5.86-s*.48)+Math.max(0,6.3-s)*.21);
  r.metalRail(14.9,23.5,()=>-9.76);
  r.lamp(13.01,-9.25,1,8.26,true);
  r.stripe(12.76,23.6,()=>-8.38,.13);
}
function deungchon(r:Survey){
  // 48. West retaining wall and actual pinwheel rail, east brick walls
  // and entrance posts owned by the estate landscaping.
  const left=(s:number)=>-3.946-.001*s;
  r.stripe(-32,31.82,left,.12);
  r.stripe(-32,31.82,()=>1.716,.12);
  r.metalRail(-31.92,31.52,s=>-4.65-.001*s,'circle');
  hump(r,-4.26,-.76,-3.76,1.55,5);
}
function myeongil(r:Survey){
  // The low hill in frames 194 and 284 has two separate speed cushions,
  // one on each branch of the T. The adjoining wall is not a traffic lane.
  hump(r,-10.33,-6.45,-2.03,2.36,5);
  r.mark(-3.41,-.87,2.26,1.19,'20',true);
  r.dash(-21.46,16.4,s=>-1.98+Math.min(0,s*.036),3.5,2.27,yellow);
}
function myeongilSouth(r:Survey){
  hump(r,7.21,11.43,-2.1,4.16,6);
  r.stripe(6.98,20.3,s=>4.54-.016*s,.123);
}
function achasan(r:Survey){
  const center=(s:number)=>.47-.01*s;
  for(const [a,b]of [[-30.6,-15.3],[-11.15,2.01],[6.08,21.23]])r.stripe(a,b,center,.16);
  hump(r,-15.3,-11.15,-2.44,3.77,6);
  hump(r,2.01,6.08,-2.67,3.46,6);
  r.stripe(-29.7,19.5,s=>-2.79-s*.012,.128,white);
  for(let s=-28.81;s<20;s+=5.79)r.box(s,s+.127,-4.16-s*.012,-2.8-s*.012);
  for(const [a,b]of [[-29.6,-20.61],[-8.88,-3.84],[9.12,15.4]])r.stripe(a,b,s=>3.57-s*.01,.132);
  r.mark(12.52,-1.12,3.42,1.35,'30',true);
  r.metalRail(-29.43,20.69,s=>4.37-s*.011);
}
function chungang(r:Survey){
  const c=(u:number)=>1.78-u*.108;
  for(const off of [-3.28,0,3.27])r.stripe(5.08,27.41,u=>c(u)+off,.13);
  r.patch(5.24,5.62,u=>c(u)-3.18,c,white);
  for(const u of [5.64,22.42])r.patch(u,u+1.46,c,u=>c(u)+3.15,red,.109);
  r.mark(8.18,c(8.18)+1.55,3.13,2.38,'○30');
  r.mark(7.69,c(7.69)-1.72,3.46,1.19,'↑',true);
  r.mark(12.53,c(12.53)+1.57,2.8,2.43,'어린이');
  r.mark(16.12,c(16.12)+1.56,2.81,2.56,'보호구역');
}
function siheung(r:Survey){
  hump(r,-11.57,-8.09,-2.76,3.32,6);
  r.mark(-15.35,.08,2.92,1.77,'○30',true);
  r.box(-20.05,-19.67,-2.47,3.22);
  r.stripe(-17.75,-5.42,()=>3.67,.14);
  r.stripe(7.28,25.95,s=>3.51-.015*s,.14);
  r.dash(-14.11,23.4,()=>-3.05,4.1,3.43,yellow);
}
function haedeung(r:Survey){
  // At this one junction the Seoul A004 inventory is white. Current 54
  // north and reverse views show the same stripes are safety yellow.
  r.skew(-.03976,-.73111);
  yellowCross(r,6.0664,10.0514,-5.3203,3.8859,8,.45);
  r.skew();
  hump(r,15.37,18.72,-4.07,4.17,8);
  r.stripe(10.19,15.32,s=>-.6+.03*s,.146);
  r.stripe(18.78,26.73,s=>-.6+.03*s,.146);
  r.box(11.88,12.22,-4.07,-.29);
}
function cheonho(r:Survey){
  r.stripe(-31,32,s=>1.59+s*.014,.12,white);
  for(let s=-29.95;s<32;s+=5.95)r.box(s,s+.115,1.6+s*.014,3.42+s*.014);
}
function shindaebang(r:Survey){
  hump(r,-9.78,-6.55,-1.06,1.64,3);
  const left=(s:number)=>-1.71+Math.abs(s)*.061;
  r.dash(-24.53,-10.66,left,4,2.18,yellow);
  r.dash(-5.76,24.19,left,4,2.18,yellow);
  r.stripe(-22.7,25.3,s=>left(s)+3.41,.115,white);
  for(let s=-21.37;s<26;s+=5.77)r.box(s,s+.11,left(s)+3.4,left(s)+4.71);
}
function gomurae(r:Survey){
  const n=(s:number)=>s< -5?-2.05-.185*(s+5): -1.42+s*.147;
  const p=(s:number)=>s< -5?2.52-.202*(s+5): 2.63+s*.168;
  for(const line of [n,p]){
    r.stripe(-22.09,-5,line,.118);r.stripe(-5,5.68,line,.118);
    r.stripe(9.1,21.36,line,.118);
  }
  hump(r,5.81,8.96,-.11,3.51,4);
  r.mark(-8.64,.98,2.9,2.06,'○30',true);
  r.mark(-12.39,1.62,2.74,2.41,'보호',true);
  r.mark(-15.89,2.18,2.67,2.52,'어린이',true);
}
function samseon(r:Survey){
  asphalt(r);
  const c=(s:number)=>s<0?.48+s*.105:.48-.174*s;
  for(const a of [-2.68,2.68]){
    r.stripe(-26.22,0,s=>c(s)+a*.87,.136);
    r.stripe(0,4,s=>c(s)+a*(.87+s*.0325),.136);
    r.stripe(4,21.23,s=>c(s)+a,.136);
  }
  r.mark(6.46,c(6.46),2.98,2.17,'○30');
  r.mark(10.94,c(10.94),2.97,2.63,'어린이');
  r.mark(15.25,c(15.25),2.89,2.82,'보호구역');
}
function sungin(r:Survey){
  hump(r,6.86,9.46,1.72,6.16,5);
  r.stripe(5.79,22.12,s=>-.55-.01*s,.133);
}
function sagajeong(r:Survey){
  hump(r,-8.72,-5.15,-1.42,4.21,6);
  r.stripe(-25.52,7.82,s=>4.77-.023*s,.132,white);
  for(const u of [-19.4,-13.59,-7.69,-1.78,4.16])r.box(u,u+.11,4.82-.023*u,6.32-.023*u);
  r.mark(4.3,3.01,1.37,1.91,'CCTV',true,yellow);
  r.mark(2.67,3.01,1.34,1.94,'녹화중',true,yellow);
  for(const u of [1.68,5.23])r.box(u,u+.12,1.67,4.32,yellow);
  for(const d of [1.67,4.22])r.box(1.68,5.35,d,d+.11,yellow);
}
function pungnap(r:Survey){
  // NGII N3L_B0020000 segments 482478 and 482479. Do not continue the
  // south fence across the 9.5 m opening in front of the parking lane.
  function wall(start:number,end:number,axis:(s:number)=>number){
    const count=Math.round((end-start)/3.75),step=(end-start)/count;
    const stone=0xa39986,cap=0xb5ab95,rail=0x204540;
    for(let j=0;j<=count;j++){
      const s=start+j*step,d=axis(s),p=r.model(s,d,.08);if(!p)continue;
      p.box(0,.73,0,.34,1.46,.34,stone);
      p.box(0,1.463,0,.41,.097,.40,cap);
      for(let k=0;k<8;k++)p.box(0,.139+k*.156,0,.353,.022,.35,0x746f64);
      if(j===count)continue;
      const span=step/3;
      for(let k=0;k<3;k++){
        const u=span*(k+.5),v=axis(s+u)-d;
        const dy=r.H(...r.xy(s+u,v+d))+.08-p.ground;
        p.box(u,.18+dy,v,span+.009,.58,.205,stone);
        p.box(u,.465+dy,v,span+.018,.079,.238,cap);
        for(let l=0;l<3;l++)p.box(u,.115+l*.12+dy,v,span,.013,.21,0x81796a);
        for(const h of [.651,1.238])p.box(u,h+dy,v,span+.013,.046,.05,rail);
        for(let n=0;n<7;n++){
          const x=k*span+(n+.5)*span/7;
          p.box(x,.957+dy,v,.026,.928,.031,rail);
          p.box(x,1.356+dy,v,.048,.063,.048,rail);
        }
      }
    }
  }
  // Set the lower course behind the 300 mm HD edge stone.
  wall(-31.82,45.28,u=>-4.20+u*.003);
  wall(-41.82,18.63,u=>2.73+.003*u);
  r.stripe(-31.12,36.6,u=>-3.39+.0021*u,.115);
  r.stripe(-40.64,18.43,u=>1.86+.0023*u,.117);
  r.mark(-12.72,-.72,2.6,1.07,'↑',true);
}
function parkNorth(r:Survey){
  // 118, across the small park. Park-side pavement follows the surveyed
  // HD kerb and w1456053201. Continue the gutter through the gentle bend.
  const border=(s:number)=>s< -32?1.6:s< -4?.14-(s+4)*.054:s<4?.56+s*.107:s<25?.6+s*.094:3+(s-25)*.182;
  r.stripe(-45.4,40.26,s=>border(s)-.47,.13);
  r.stripe(-44.44,39.74,s=>border(s)+1.44,.282,0xe2b338,.274);
  r.stripe(-14.43,33.45,s=>-7.33+.047*s,.133,white);
  for(let u=-13.21;u<30;u+=5.72)r.box(u,u+.12,-9.14+u*.047,-7.31+u*.047);
  r.patch(-19.36,-17.96,()=>-9.3,()=>.29,red,.109);
  r.zebra(-23.46,-19.65,()=>-9.03,()=>.42);
  r.lamp(-17.41,1.49,-1);
  r.lamp(22.91,3.46,-1);
}
function parkSouth(r:Survey){
  // Ground control from opposing 112/194° and 119/000°.
  const edge=(s:number)=>1.17-.13*s;
  r.stripe(-27.28,14.74,s=>edge(s)+1.56,.275,0xe1b036,.274);
  r.stripe(-26.17,14.75,s=>edge(s)-.49,.133);
  const mid=(s:number)=>edge(s)-3.54;
  r.stripe(-28.09,-13.41,mid,.13);r.stripe(-10.23,15.68,mid,.13);
  r.mark(-15.61,mid(-15.61)-1.54,2.86,1.06,'◇',true);
  hump(r,-13.33,-10.24,-5.49,2.12,7);
  r.box(10.29,10.66,-3.68,-.63);
  r.mark(4.85,-1.82,4.41,1.42,'↑→');
  r.zebra(15.65,19.13,()=>-9.52,()=>-1.09);
  r.lamp(20.54,1.4,-1,8.29,true);
  r.lamp(-7.82,3.08,-1);
}
function godeok(r:Survey){
  // Surveyed crossing 7734: same ten slots, safety yellow in both reverse
  // views. The splitter is hatched only on the northbound shielded side.
  r.skew(.03229,2.5213);yellowCross(r,-21.6079,-15.4729,-3.205,8.2816,10,.45);r.skew();
  const west=(s:number)=>-3.31-.014*s;
  r.stripe(-15.07,22.23,west,.128);
  r.stripe(-15.11,14.32,()=>1.07,.135);
  r.stripe(-15.11,7.21,()=>1.42,.135);
  r.stripe(7.21,16.1,s=>1.42+.31*(s-7.21),.142);
  for(let j=0;j<6;j++)r.box(7.27+j*1.36,7.41+j*1.36,1.17,1.38+j*.416,yellow);
  r.patch(3.23,21.83,s=>west(s)+.11,()=>.99,red,.109);
  for(let j=0;j<7;j++){
    const v=1.85+j*.974;
    r.patch(-1.51,1.85,u=>v+(u+1.51)*.082,u=>v+.496+(u+1.51)*.082,yellow);
  }
  r.metalRail(-14.68,20.48,s=>west(s)-.94);
}
function samyang(r:Survey){
  r.stripe(-16.73,23.27,u=>2.17+.025*u,.125,white);
  for(let s=-16.49;s<22;s+=5.72)r.box(s,s+.12,2.24+.025*s,4.04+.025*s);
}
function yangcheon(r:Survey){
  asphalt(r);
  r.mark(-5.14,-.63,3.07,2.46,'보호구역',true);
  r.mark(-1.25,-.92,2.94,2.41,'어린이',true);
  r.mark(2.06,-2.14,2.8,2.03,'○30',true);
  yellowCross(r,3.16,6.61,.54,4.75,5);
  r.zebra(12.11,14.96,()=>-5.03,()=>2.02);
  hump(r,16.02,19.15,-4.37,2.12,6);
  for(const u of [-4.19,-1.04])outline(r,9.115,u,2.91,1.92);
  r.mark(9.115,-4.19,2.42,1.49,'기점',true);
  r.mark(9.115,-1.04,2.42,1.49,'종점');
  r.stripe(-29.31,-13.1,s=>.61-.122*s,.131);
  r.stripe(19.31,26.61,()=>-1.03,.13);
}
function ttukseom(r:Survey){
  hump(r,1.04,4.7,-3,.45,4);
  r.dash(-31.55,-2.34,()=>-2.95,3.22,2.36,yellow);
  r.dash(7.04,27.13,()=>-2.93,3.47,2.35,yellow);
  r.stripe(-29.43,23.26,s=>.39+.005*s,.115,white);
  for(let s=-28.41;s<23.41;s+=5.93)r.box(s,s+.128,.39+s*.005,2.46+s*.005);
  r.mark(-8.33,-1.27,3.15,1.31,'↑',true);
  r.mark(-4.65,-1.23,2.71,2.15,'일방통행',true);
}
function siheungSchool(r:Survey){
  const left=(s:number)=>-1.42+.00348*s*s;
  const c=(s:number)=>left(s)+3.65;
  r.stripe(-23.2,24.41,c,.131);
  for(let s=-22.7;s<25;s+=4.21)r.patch(s,s+1.31,u=>left(u)+.31,u=>c(u)-.08,red,.109);
  r.dash(-24.3,21.67,s=>c(s)+4.03,3.15,2.03,yellow);
  r.metalRail(-17.58,24.33,s=>c(s)+4.98);
}
function gongneung(r:Survey){
  const left=(s:number)=>-2.81+.067*Math.abs(s)+.0029*s*s;
  const right=(s:number)=>4.54+.058*Math.abs(s)+.003*s*s;
  const center=(s:number)=>(left(s)+right(s))*.5;
  for(const f of [-1,1])r.stripe(-29.4,27.7,s=>center(s)+f*.198,.139);
  r.stripe(-29.4,27.7,u=>left(u)+.51,.149);
  r.stripe(-29.4,27.7,u=>right(u)-.55,.139);
  r.patch(-20.5,20.4,s=>left(s)-2.11,s=>left(s)-.46,0x358879,.269);
  r.patch(-21.36,21.08,s=>right(s)+.41,s=>right(s)+2.26,0x358879,.269);
}
function yakryeong(r:Survey){
  r.stripe(-26.59,22.54,s=>1.91-s*.0027,.114,white);
  for(let s=-25.61;s<22;s+=5.17)r.box(s,s+.113,1.96-s*.0027,3.84-s*.0027);
}
function manyang(r:Survey){
  hump(r,3.43,7.12,-5.37,2.93,8);
  r.stripe(7.26,31.43,()=>-1.36,.134);
  r.mark(13.37,-3.67,3.21,1.32,'◇',true);
  r.stripe(-22.61,-4.7,()=>-1.36,.134);
  r.metalRail(-19.28,26.51,()=>-6.48,'yellow');
  r.metalRail(-14.81,29,()=>3.83,'yellow');
}
function jeongneung(r:Survey){
  // 86. Existing HD surfaces resume at the north end of the short
  // approach. Frame 239 faces the one-way entry prohibition from behind.
  const left=(s:number)=>s<0?-1.79+.077*s:-1.79+.021*s+.046*Math.max(0,s-8)**2;
  const right=(s:number)=>s<0?2.51+.011*s*s:2.51+.014*s+.048*Math.max(0,s-7)**2;
  r.stripe(-8.83,15.38,left,.139);
  r.stripe(-7.21,2.25,right,.137);
  r.dash(2.56,9.54,right,1.76,.93,yellow);
  r.stripe(10.67,14.19,right,.124);
  r.metalRail(1.13,14.81,s=>left(s)-.87,'plain');
  r.mark(-5.56,.12,3.05,3.07,'진입금지');
}
function tongil(r:Survey){
  // The right edge in the forward facing 060 view is the left edge in
  // 239. The OSM centre varies by >5 metres here. Use HD/NGII instead.
  r.dash(-18.74,19.41,s=>2.44+.02*s,3.88,1.32,yellow);
}
function banpo(r:Survey){
  // 84. School access, two different approaches at a skewed Y.
  asphalt(r);
  hump(r,-18.42,-14.86,-4.67,.52,5);
  r.stripe(-24.73,-8.49,()=>.39,.123);
  r.stripe(-23.65,-12.54,()=>-4.54,.127);
  r.stripe(-.55,14.48,s=>-4.65+.021*s,.124);
  r.metalRail(-21.62,-8.78,()=>1.52);
  r.patch(-21.44,-8.99,()=>1.18,()=>2.39,0x358879,.269);
}
function banpoWest(r:Survey){
  hump(r,12.46,16.24,.18,5.94,6);
  r.stripe(4.28,23.81,s=>6.36-.021*s,.125);
  r.stripe(15.44,25.6,()=>-1.15,.12);
  for(const d of [-.39,1.35,3.15]){
    for(let i=0;i<6;i++){
      const w=(6-i)*.057;
      r.box(5.18+i*.11,5.293+i*.11,d-w,d+w);
    }
  }
}
function dokseodang(r:Survey){
  // 1457 and 1473 are the two side crossings. The camera faces an
  // additional broad crosswalk over Dokseodang-ro 59-gil in 060.
  r.skew(-.17,1.26);
  r.zebra(2.59,5.96,()=>-3.11,()=>6.29);
  r.skew();
  r.stripe(-12.82,1.98,()=>.75,.14);
  r.stripe(-9.53,1.85,s=>-3.05-.022*s,.132);
  r.box(-12.87,-12.51,-2.83,.82);
  r.mark(-7.52,-1.04,4.84,1.65,'↑→',true);
  r.mark(-6.8,2.54,4.36,1.55,'↑→');
}
function baekje(r:Survey){
  // A blank garage apron on the left of the one-way lane remains
  // outside the HD kerb, so do not colour that private part of the yard.
  const edge=(s:number)=>1.21-.074*s;
  r.dash(2.41,25.11,edge,1.93,1.04,yellow);
  r.stripe(3.23,28.25,s=>edge(s)+3.58,.117,white);
  for(let s=3.23;s<26;s+=5.65)r.box(s,s+.117,edge(s)+3.58,edge(s)+4.96);
  r.mark(5.38,edge(5.38)+1.69,2.96,2.26,'일방통행');
  r.mark(9.41,edge(9.41)+1.63,3.64,1.41,'↑');
}
function outline(r:Survey,s:number,d:number,length:number,width:number){
  const a=s-length*.5,b=s+length*.5,n=d-width*.5,t=d+width*.5;
  for(const v of [a,b-.12])r.box(v,v+.12,n,t,yellow);
  for(const v of [n,t-.12])r.box(a+.12,b-.12,v,v+.12,yellow);
}
function bogwang(r:Survey){
  // The road slopes downhill into the sun. Both yellow surrounds are
  // legible in 284. The partly covered lettering was not transcribed.
  r.stripe(-12.64,-2.65,()=>.54,.144);
  r.stripe(-11.94,-3.67,()=>3.56,.135);
  r.stripe(-9.97,-2.61,()=>-1.92,.13);
  outline(r,-8.31,1.96,2.75,2.12);
  outline(r,-8.28,-.74,2.75,1.97);
  r.stripe(6.08,19.91,s=>-1.79-.046*s,.133);
  r.stripe(8.37,23.7,s=>4.05-.07*s,.133);
  r.mark(11.12,2.12,3.43,1.15,'↑');
}
function naksan(r:Survey){
  // 92. The two directional paint guides are on the surface. Restrict
  // them to the bend visible in both 060 & 194 before the HD through lanes.
  r.zebra(-5.71,-3.17,()=>-3.89,()=>5.11);
  const pink=(s:number)=>-.97-.292*s+.026*Math.max(0,1.6-s)**2;
  const blue=(s:number)=>1.39-.041*s+.066*Math.max(0,3.34-s)**2;
  r.stripe(-1.99,5.67,pink,.322,0xd797a7);
  r.stripe(-2.73,6.47,blue,.327,0x739dc9);
  r.mark(8.94,-4.02,3.9,1.24,'↑');
  r.mark(8.35,-6.82,3.41,1.27,'↑→',true);
  const top=(s:number)=>-.24-.21*s;
  const bottom=(s:number)=>-.13+.003*s;
  r.stripe(1.13,6.53,top,.131);
  r.stripe(1.13,6.53,bottom,.131);
  for(let i=0;i<5;i++)r.patch(1.86+1.03*i,1.995+1.03*i,top,bottom,yellow);
  r.stripe(3.76,12.84,s=>-3.84-.51*s,.13);
}
function bonghwa(r:Survey){
  // Crossing 11082: 2 x 10 bars, staggered in HD and on camera. Replace
  // only those twenty white shapes. Preserve the existing stop and arrows.
  r.skew(.00209,3.42393);
  yellowCross(r,-5.9703,-3.1803,-2.3018,9.1846,10,.45);
  r.skew(.00738,2.90081);
  yellowCross(r,-2.7212,.0288,-2.8339,8.6706,10,.45);
  r.skew();
  for(let i=0;i<6;i++)r.box(3.42+.903*i,3.914+.903*i,-6.25,-4.24,yellow);
  r.patch(11.97,32.17,s=>.11-.079*s,s=>2.95-.079*s,red,.109);
  r.patch(-31.04,-19.41,s=>3.58+.088*s,s=>6.4+.088*s,red,.109);
}
function eastImun(r:Survey){
  // An unmarked, newly surfaced road in the 22 September 2026 views.
  // Preserve 15869 at the commercial entrance and the old Imun-ro links.
  const north=r.line(1),median=r.line(2),south=r.line(3);
  r.skew(.17,4.15);
  r.zebra(61.43,65.85,u=>north(u)+.48,u=>south(u)-.38);
  r.skew(.25,-1.68);
  for(const [a,b]of [[92.86,96.76],[97.13,101.09]]){
    r.zebra(a,b,()=>-7.31,()=>4.36);
  }
  r.skew();
  r.dash(101.93,116.31,r.line(3,-2.31),4.55,3.27,white);
  r.patch(101.29,116.12,r.line(2,-.13),r.line(2,.01),yellow);
  r.stripe(101.43,115.9,r.line(2,2.06),.153);
  for(let j=0;j<9;j++){
    const start=101.57+j*1.56;
    r.skew(.31,median(start)+1.05);
    r.patch(start,start+.157,r.line(2,.037),r.line(2,1.99),yellow);
    r.skew();
  }
  r.stripe(105.1,115.07,r.line(1,.53),.121);
  r.metalRail(97.64,106.37,r.line(3,.63));
  r.metalRail(154.2,192.25,r.line(1,-.57));
  r.patch(133.12,289.6,r.line(3,.27),r.line(3,2.12),red,.269);
  r.patch(169.8,279.22,r.line(1,-2.07),r.line(1,-.31),red,.269);
  // The 122 south footway railing is modelled with the separate garden.
  r.concreteEdge(202.36,284.23,r.line(2,3.69),true);
  r.concreteEdge(202.36,284.23,r.line(2,-3.52),false);
  for(const u of [177.74,211.73,244.56,276.78])r.lamp(u,south(u)+2.36,-1);
}
function riverfront(r:Survey){
  // 26, Dongil-ro 139-gil. Hatch and number only the observed parking
  // strips. No parked vehicles or temporary curb signs are baked in.
  const west=-49.73,east=47.28;
  r.stripe(west,east,()=>4.66,.137,white);
  for(let u=-46.37;u<east;u+=5.86)r.box(u,u+.124,4.71,6.68);
  hump(r,-6.43,-2.83,-3.37,4.49,7);
  hump(r,-29.87,-26.46,-3.53,4.49,7);
  hump(r,34.39,37.86,-3.41,4.49,7);
  r.mark(-11.48,.71,3.62,1.47,'30',true);
  r.mark(19.38,1.72,3.44,1.44,'30');
  r.mark(4.32,1.18,3.11,1.56,'↑←');
  r.mark(21.34,-2.06,3.52,1.35,'↑←',true);
  r.dash(-43.71,-8.21,()=>-3.62,3.87,2.17,yellow);
  r.dash(12.49,40.27,()=>-3.71,3.84,2.08,yellow);
}
function churchSteps(r:Survey){
  // Only bridge the 0.17..0.52 m gaps between the two granite stair
  // landings and the former HD margin. The stairs have their own mesh.
  for(const [a,b]of [[5.2,10],[14.65,17]])r.threshold(a,b,-2.57,-1.55,true);
}
function maebong(r:Survey){
  // The skipped spaces between the anti-skid bands are the original
  // grey pavement. Leave the school lettering on its continuous strip.
  const left=r.line(1,.36),right=r.line(3,-.44),mid=r.line(2);
  for(const [a,b]of [[-19.71,-17.36],[-16.53,-13.78],[-12.91,-10.04],[-9.13,-6.21],[-5.27,-2.26],
     [-1.25,1.99],[3.06,6.17],[7.22,10.28],[11.26,14.36],[15.37,18.39],[19.41,22.55],[23.62,25.12]]){
    r.patch(a,b,left,a>1&&b<10?mid:right,red,.109);
  }
  r.patch(1.99,7.22,mid,right,red,.109);
  r.stripe(-19.9,25.21,mid,.14);
  r.stripe(-19.9,25.21,right,.121);
  r.dash(-18.45,24.18,left,3.35,2.14,yellow);
  r.mark(5.71,.31,1.84,2.31,'어린이');
  r.mark(3.53,.37,1.82,2.57,'보호구역');
  r.metalRail(-20.87,26.54,r.line(3,.48),'school');
  r.speedLimit(27.39,4.85);
  r.lamp(.86,3.88,-1);
}
function northImun(r:Survey){
  // 145, June. The eleven bars cross a private entrance, not the road.
  r.apron(-15.78,-5.88,6.69,10.17,11);
  r.box(-11.08,-10.94,10.41,22.74,yellow);
  r.box(-15.77,-11.18,11.21,11.59);
  r.box(-10.76,-6.04,11.21,11.59);
  for(const [s,d]of [[-4.79,8.67],[-4.99,10.07],[-16.74,8.12],[-17.06,9.93]])r.bollard(s,d);
}
function eastCourt(r:Survey){
  // 146, no lane markings. A continuous shallow channel borders the
  // low old houses. The opposite graded verge has its own fence.
  r.stripe(-7.21,44.03,()=>1.47,.33,0x969591,.116);
  r.stripe(-7.21,44.03,()=>1.29,.023,0x4a4a45,.116);
  const east=(s:number)=>-2.71+.011*s;
  r.stripe(-5.53,41.18,east,.337,0x979691,.116);
  r.stripe(-5.53,41.18,s=>east(s)+.186,.025,0x464740,.116);
  for(const [s,d]of [[6.5,1.47],[17.89,east(17.89)]]){
    r.box(s-.327,s+.327,d-.147,d+.147,0x434343,.118);
    for(let k=0;k<11;k++)r.box(s-.308+k*.058,s-.287+k*.058,d-.119,d+.119,0x76746b,.12);
  }
}
function southImun(r:Survey){
  // 149, September. The path and the lamp are on opposite sides of
  // the road. Only the southern end of the centre line is hidden.
  const left=r.line(1,.28),right=r.line(3,-.42),mid=r.line(2);
  for(const [a,b]of [[-53.1,10.02],[13.47,39.29]]){
    r.stripe(a,b,mid,.139);
    r.stripe(a,b,left,.132);
    r.stripe(a,b,right,.132);
  }
  r.zebra(10.09,13.38,()=>-1.14,()=>4.26);
  r.box(7.68,8.07,1.48,3.73);
  r.box(13.66,14.04,-.82,1.26);
  for(const d of [1.91,3.14])r.patch(8.79,9.84,s=>d-.431*(9.85-s),s=>d+.431*(9.85-s),white);
  r.lamp(5.46,4.91,-1);
}
function woosung(r:Survey){
  // Woosung 12, July 2026. Parallel bays at the tower and perpendicular
  // ones at the retaining wall. Leave the occupied sorting area unpainted.
  const left=(s:number)=>7.24+.021*(s-17),right=(s:number)=>12.34+.0135*(s-17);
  r.stripe(12.64,54.93,left,.123,white);
  r.stripe(11.53,55.35,right,.123,white);
  for(let i=0;i<8;i++){
    const s=12.64+6.04*i;
    r.patch(s,s+.12,x=>left(x)-2.21,x=>left(x)-.06,white);
  }
  for(let i=0;i<19;i++){
    const s=11.53+2.428*i;
    r.patch(s,s+.12,x=>right(x)+.06,x=>right(x)+4.96,white);
  }
  for(const u of [24.06,36.72])r.patch(u,u+.123,s=>left(s)+.089,s=>right(s)-.089,yellow);
  r.stripe(24.06,36.72,s=>left(s)+.118,.111);
  r.stripe(24.06,36.72,s=>right(s)-.118,.111);
  r.mark(30.37,9.94,1.66,2.53,'소방차전용',true,yellow);
  r.parkingWall([[-30.36,-26.39],[-17.66,-10.81],[-5.59,4],[-1.5,9.1],[1.23,12.11],
    [2.78,13.83],[6.65,16.45],[8.75,17.82],[23.82,18.02],[42.79,18.28],[58.92,18.51]],5.61);
}
function sindonga(r:Survey){
  r.parkingWall([[-34.66,6.06],[-18.11,6.55],[-15.79,6.61],[14.90,7.57],[14.43,21.8]],1.54,true);
  r.parkingWall([[-34.18,-10.02],[-34.66,6.06]],.67,true);
  // Winter shadows and February snow conceal the bottom of parts
  // of the paint. Align both rows to the parallel F004 retaining walls.
  const low=(s:number)=>-4.11+.031*s,high=(s:number)=>1.96+.031*s;
  r.stripe(-33.16,11.84,low,.122,white);
  r.stripe(-33.16,11.84,high,.122,white);
  for(let i=0;i<=18;i++){
    const s=-33.16+2.50*i;
    r.patch(s,s+.113,x=>low(x)-4.71,x=>low(x)-.061,white);
    r.patch(s,s+.113,x=>high(x)+.061,x=>high(x)+4.72,white);
  }
}
export const districtWorks:Work[]=[
  {id:150,at:[-17953.866433,1289.326012,.51581821,-.85669807],reach:76,draw:woosung},
  {id:152,at:[-15227.004044,-476.341735,.65907085,-.75208085],reach:46,draw:sindonga},
  {id:93,at:[-8561.7113,-5988.2898,.88296,-.469447],reach:36,draw:maebong},
  {id:145,at:[-4452.554071,-10875.771148,1,0],reach:68,draw:northImun},
  {id:146,at:[-4413.713953,-10780.41213,.02,1],reach:85,draw:eastCourt},
  {id:149,at:[-4675.509416,-10577.564127,-.375,.927],reach:71,draw:southImun},
  {id:26,at:[-3472.516698,-11127.150079,.987627,-.156824],reach:61,draw:riverfront},
  {id:143,at:[-4941.15,-10771.15,.9795,.2014],reach:21,draw:churchSteps},
  {id:120,at:[-4761.40277326,-10727.7678486,.872,.489],reach:301,draw:eastImun},
  {id:83,at:[-15055.9238,-10433.3203,.947681,-.319219],reach:28,draw:tongil},
  {id:84,at:[-9396.7385,1577.1722,.355218,.934784],reach:28,draw:banpo},
  {id:841,at:[-9396.7385,1577.1722,-.24018,.970728],reach:28,draw:banpoWest},
  {id:85,at:[-7195.6396,-5841.6355,.631495,-.77538],reach:23,draw:dokseodang},
  {id:87,at:[-877.3998,-132.5561,.410781,.911734],reach:34,draw:baekje},
  {id:90,at:[-10036.6025,-2418.3529,.920843,.389934],reach:28,draw:bogwang},
  {id:92,at:[-8825.8383,-8638.8702,1,0],reach:19,draw:naksan},
  {id:94,at:[-2775.5406,-10989.9056,.962087,-.272741],reach:38,draw:bonghwa},
  {id:86,at:[-7745.9276,-11221.3702,.773957,-.633238],reach:49,draw:jeongneung},
  {id:71,at:[3339.5083,-5501.3993,.057021,-.998373],reach:27,draw:godeok},
  {id:72,at:[-8605.497,-15801.9092,.999688,.024992],reach:27,draw:samyang},
  {id:73,at:[-22010.0711,-6120.3594,.387878,.921711],reach:35,draw:yangcheon},
  {id:74,at:[-13725.0449,1179.3712,.993361,-.115042],reach:17,draw:asphalt},
  {id:75,at:[-3816.2844,-3382.8346,.939735,.341904],reach:36,draw:ttukseom},
  {id:77,at:[-19193.8005,5642.2595,.966384,.257102],reach:31,draw:siheungSchool},
  {id:78,at:[-2984.4012,-13846.994,.992154,-.125019],reach:36,draw:gongneung},
  {id:80,at:[-6034.3395,-9084.9036,.774981,-.631985],reach:32,draw:yakryeong},
  {id:81,at:[-15250.0449,-475.9105,.659071,-.752081],reach:36,draw:manyang},
  {id:118,at:[-5071.426,-10855.525,.039968,-.999201],reach:49,draw:parkNorth},
  {id:119,at:[-5074.7466,-10766.9774,.039968,-.999201],reach:34,draw:parkSouth},
  {id:62,at:[209.9557,-2679.1085,.877857,.478922],reach:51,draw:pungnap},
  {id:46,at:[2800.0298,-3403.4345,.945022,.327008],reach:26,draw:myeongil},
  {id:461,at:[2800.0298,-3403.4345,-.300892,.953658],reach:25,draw:myeongilSouth},
  {id:50,at:[-1059.3249,-4273.862,.71209,.702088],reach:36,draw:achasan},
  {id:51,at:[-22108.6198,99.008,-.410863,.911697],reach:30,draw:chungang},
  {id:52,at:[-19027.8072,2931.0735,.092969,-.995669],reach:30,draw:siheung},
  {id:54,at:[-6510.939,-16968.1663,-.744089,-.66808],reach:32,draw:haedeung},
  {id:55,at:[-4417.4673,-6939.2262,.818903,.573932],reach:37,draw:cheonho},
  {id:56,at:[-17919.5744,1290.8962,-.562747,.826629],reach:32,draw:shindaebang},
  {id:59,at:[-9282.6468,79.8344,.496139,-.868243],reach:30,draw:gomurae},
  {id:61,at:[-9047.2481,-9405.3802,.249121,-.968472],reach:31,draw:samseon},
  {id:67,at:[-8257.031,-8197.0054,.962275,.272078],reach:26,draw:sungin},
  {id:68,at:[-8298.1673,-6416.2775,1,0],reach:42,draw:asphalt},
  {id:69,at:[-2924.6926,-8361.5948,.750654,-.660695],reach:31,draw:sagajeong},
  {id:45,at:[-4918.2822,747.2923,.671777,-.740754],reach:37,draw:daechi},
  {id:451,at:[-4918.2822,747.2923,.506976,.861960],reach:34,draw:daechiSouth},
  {id:452,at:[-4918.2822,747.2923,-.859690,.510816],reach:32,draw:daechiWest},
  {id:48,at:[-22245.8761,-4193.8175,.064993,-.997886],reach:37,draw:deungchon},
  {id:113,at:[-6723.04,-8249.2,.04661593,-.99891289],reach:37,draw:wangsan},
];
