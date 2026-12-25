import {Frame,Kit,canvas,text,type H} from './infrastructureKit';
import {pavementHeight} from './landscapeDetails';
import type {Opening} from './groundOpenings';

export type Fixture=Opening & {kind:'post'|'power'|'bin'|'bench';id:number;back:boolean};
export const fixtureNames={post:'우체통',power:'한전 지상 전력함',bin:'가로 쓰레기통',bench:'벤치'};
const dark=0x394347,silver=0xb9bdbb;
function bench(f:Frame,o:Fixture){
  const plank=[0xb07952,0xa46d43,0xb68156,0xb2744c,0x996139];
  for(const u of [-.66,.66]){
    for(const s of [-.15,.15])f.box('steel',dark,s,u,-.22,.066,.065,.604);
    f.box('steel',dark,0,u,.35,.49,.078,.06);
    f.box('steel',dark,0,u,.018,.48,.084,.044);
    if(o.back)f.box('steel',dark,.245,u,.34,.053,.061,.53);
  }
  for(let i=0;i<5;i++)f.box('wood',plank[(i+o.id)%5],(i-2)*.103-.029,0,.407,.091,o.width,.044);
  if(o.back)for(let i=0;i<3;i++)f.box('wood',plank[(i+o.id)%5],.188,0,.548+i*.107,.061,o.width,.092);
}
function power(f:Frame){
  f.box('stone',0xabab9e,0,0,-.32,.69,1.31,.46);
  f.box('steel',dark,0,0,.14,.632,1.21,.115);
  f.box('flat',0xb2bbb3,0,0,.24,.613,1.208,1.13);
  f.box('steel',0xe1e3dd,0,0,1.37,.666,1.255,.058);
  for(const u of [-.294,.294]){
    f.box('flat',0xdfdfd6,-.318,u,.289,.036,.567,1.045);
    for(const y of [.324,1.083])for(let j=0;j<6;j++)
      f.box('steel',0x636e6a,-.34,u,y+.034*j,.015,.401,.014);
    f.box('steel',dark,-.349,u*.32,.663,.03,.037,.151);
  }
  const c=canvas(256,152,'#efeee8');
  text(c,'한국전력공사',128,42,34,231,'#23548c');
  c.fillStyle='#f0bf2a';c.fillRect(8,76,240,68);
  text(c,'⚡ 고압주의',128,111,39,227,'#282524');
  f.label(c.canvas,-.341,.304,.809,.239,.14,'utility');
}
function post(f:Frame){
  const red=0xd12925;
  f.box('stone',0x9a948a,0,0,-.28,.45,.5,.362);
  f.box('steel',0x812722,0,0,.08,.4,.46,.46);
  f.box('flat',red,0,0,.451,.444,.546,.881);
  f.box('flat',red,0,0,1.329,.469,.575,.05);
  f.box('steel',0x87191b,-.23,0,1.177,.095,.538,.049);
  f.box('flat',0x180e11,-.226,0,1.06,.016,.433,.1);
  f.box('steel',silver,-.236,0,1.054,.041,.448,.016);
  const c=canvas(384,352,'#c82720');
  c.strokeStyle='white';c.lineWidth=8;c.beginPath();c.rect(101,34,182,103);
  c.moveTo(102,36);c.lineTo(192,98);c.lineTo(282,36);c.stroke();
  text(c,'우 체 통',192,215,78,330);text(c,'KOREA POST',192,303,38,344);
  f.label(c.canvas,-.225,0,.58,.386,.354,'post');
}
function bin(f:Frame){
  f.box('steel',dark,0,0,-.18,.382,.416,.255);
  f.box('flat',0x577371,0,0,.07,.408,.439,.632);
  for(const side of [-1,1]){
    f.box('steel',silver,0,side*.204,.676,.407,.036,.227);
    f.box('steel',dark,side*.199,0,.683,.027,.399,.05);
    f.box('flat',0xe4e5df,side*.206,0,.421,.012,.29,.14);
    for(let i=0;i<5;i++)f.box('steel',0x40524e,side*.207,(i-2)*.065,.114,.016,.017,.228);
  }
  f.box('flat',0x182021,0,0,.696,.377,.367,.008);
  f.box('steel',silver,0,0,.902,.436,.45,.044);
  f.box('flat',0x268074,0,0,.874,.422,.438,.041);
}
export function addFixture(kit:Kit,o:Fixture,H:H,lift:number){
  const f=new Frame(kit,o.x,pavementHeight(H,o.x,o.z)+lift,o.z,o.a);
  switch(o.kind){
    case 'power':return power(f);
    case 'post':return post(f);
    case 'bin':return bin(f);
    case 'bench':return bench(f,o);
  }
}
