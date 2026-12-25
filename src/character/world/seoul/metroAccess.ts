import {Frame, Kit, canvas, text, type H, type Exit} from './infrastructureKit';
import {pavementHeight} from './landscapeDetails';
import type {Opening} from './groundOpenings';

function badge(c:CanvasRenderingContext2D,x:number,y:number,r:number,n:number,colors:string[]){
  c.fillStyle=colors[n];c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill();
  text(c,String(n),x,y+r*.06,r*1.54,r*1.58);
}
function board(o:Exit,colors:string[],pole:boolean){
  const c=canvas(pole?448:1344,pole?640:232,'#132337');
  const accent=colors[o.lines[0]],name=o.station.endsWith('역')?o.station:o.station+'역';
  if(pole){
    c.fillStyle=accent;c.fillRect(0,0,448,21);
    const r=o.lines.length>3?39:54;
    o.lines.forEach((n,i)=>badge(c,224+(i-(o.lines.length-1)*.5)*(r*2+12),98,r,n,colors));
    text(c,name,224,222,85,410);
    text(c,'지하철   SUBWAY',224,307,34,420,'#c7d9ec');
    c.fillStyle='#ffd035';c.fillRect(18,359,412,262);
    text(c,o.ref,224,478,199,368,'#141b25');
    text(c,'출입구    EXIT',224,582,31,365,'#141b25');
  }else{
    c.fillStyle=accent;c.fillRect(0,0,1344,22);
    const width=o.lines.length*135;
    o.lines.forEach((n,i)=>badge(c,87+i*135,126,59,n,colors));
    text(c,name,(width+1080)/2,127,119,972-width);
    c.fillStyle='#ffcf31';c.fillRect(1096,36,229,182);
    text(c,o.ref,1210,130,151,207,'#131c2a');
  }
  return c.canvas;
}
export function footprint(o:Exit,pad=0):Opening{
  return {x:o.x+Math.cos(o.a)*o.length*.5,z:o.z+Math.sin(o.a)*o.length*.5,a:o.a,
    width:(o.w||.85)+2*pad,length:(o.length||.32)+2*pad};
}
export function buildMetro(kit:Kit,o:Exit,H:H,walk:number,colors:string[],holes:Opening[]){
  const y=pavementHeight(H,o.x,o.z)+walk;
  const f=new Frame(kit,o.x,y,o.z,o.a);
  const w=o.w,L=o.length,r=w*.5,inner=r-.22,facade=0x233444,metal=0xb6c0c7,granite=0xe2e0d8;
  const roof=o.roof!=='미설치'&&o.roof!=='미확인';
  const postU=w?r-.17:0;
  // Double faced polycarbonate light box on a separate stainless post.
  f.box('steel',0x68727a,.14,postU,-.46,.19,.2,3.02);
  f.box('steel',0x48515a,.14,postU,-.12,.29,.32,.32);
  f.box('flat',facade,.14,postU,2.24,.22,.92,1.32);
  const panel=board(o,colors,true);
  f.label(panel,.022,postU,2.27,.87,1.26,'exit-number');
  const [rx,,rz]=f.p(.262,postU,0);
  new Frame(kit,rx,y,rz,o.a+Math.PI).label(panel,0,0,2.27,.87,1.26,'exit-back');
  if(!w)return;
  const start=.43,end=L-.31,run=end-start;
  const n=Math.max(10,Math.round(run/.305)),tread=run/n,drop=n*.17;
  // A subway entrance can sit below an elevated road. Limit the cut to the local pavement.
  let ceiling=y;
  for(const s of [start,(start+end)/2,end])for(const u of [-inner,0,inner]){
    const [x,,z]=f.p(s,u,0);
    ceiling=Math.max(ceiling,pavementHeight(H,x,z));
  }
  holes.push({...f.rect((start+end)/2,run+.08,inner*2+.065),ceiling:ceiling+.45});
  // Continuous side walls and a closed shaft below the pavement.
  const h=-drop-.63;
  for(const sg of [-1,1]){
    const u=sg*(r-.11);
    f.box('stone',granite,L/2,u,h,L,.23,.83-h);
    f.box('steel',metal,L/2,u,.83,L,.245,.06);
    f.box('steel',0x777f84,L/2,u,.93,L,.046,.055);
    for(let i=0;i<=4;i++)f.box('steel',metal,.14+(L-.28)*i/4,u,.87,.045,.05,.09);
  }
  f.box('stone',0xaaa8a2,L-.14,0,h,.3,w-.39,.86-h);
  f.box('flat',0x252a30,start-.07,0,h,.14,w-.4,-h-.015);
  f.box('flat',0x101720,L/2,0,h,L,w-.4,.12);
  // Extend the landing down into the sloped ground, including transitions at the curb.
  f.box('pave',0xdbd8d0,.146,0,-1.3,.568,w-.012,1.335);
  const cols=Math.max(1,Math.floor((w-.5)/.3));
  for(let i=0;i<cols;i++){
    const u=.3*(i-(cols-1)/2);
    f.box('flat',0xeebb32,.143,u,.035,.294,.295,.019);
    for(let j=0;j<5;j++)for(let k=0;k<5;k++)
      f.box('flat',0xffce45,.143+.052*(j-2),u+.052*(k-2),.054,.021,.021,.005);
  }
  const count=o.es.length;
  const escalatorWidth=Math.min(1.34,(inner*2-.04)/Math.max(count,1));
  const stairWidth=inner*2-count*escalatorWidth;
  for(let i=0;i<n;i++){
    const s=start+(i+.5)*tread,y0=-i*.17;
    f.box('flat',i>n*.68?0x404548:count?0x5d686f:0xa9a69e,s,0,y0-.20,tread+.001,inner*2,.20);
    f.box('steel',0xcdcfcf,s-.5*tread+.024,0,y0,.043,inner*2-.015,.009);
    if(count)for(let j=0;j<count;j++){
      const u=-inner+escalatorWidth*(j+.5);
      f.box('flat',0xffc644,s-tread/2+.032,u,y0+.009,.026,escalatorWidth-.25,.007);
      for(const sign of [-1,1])f.box('flat',0xe2bd52,s,u+sign*(escalatorWidth/2-.144),y0+.007,tread,.023,.006);
    }
  }
  const rail=(u:number,moving:boolean)=>{
    const mid=start+run/2;
    if(moving){
      f.box('steel',metal,mid,u,-drop/2-.13,run,.22,.39,-drop);
      f.box('pane',0x94bdca,mid,u,-drop/2+.18,run,.065,.79,-drop);
      f.box('flat',0x171f23,mid,u,-drop/2+.98,run,.123,.082,-drop);
      f.box('steel',0x747e86,.38,u,.025,.55,.18,.79);
      f.box('flat',0x182126,.38,u,.811,.57,.18,.1);
      f.box('lamp',0x62e597,.096,u,.55,.025,.088,.044);
    }else{
      f.box('steel',metal,mid,u,-drop/2+.87,run,.06,.063,-drop);
      for(let k=0;k<=6;k++)f.box('steel',metal,start+run*k/6,u,-drop*k/6-.13,.041,.041,1.02);
    }
  };
  if(count){
    for(let i=0;i<=count;i++)rail(-inner+escalatorWidth*i+(i===0?.1:i===count?-.1:0),true);
    if(stairWidth>.58)rail(inner-.095,false);
  }else{
    for(const side of [-1,1])rail(side*(inner-.096),false);
    if(w>=4.3)rail(0,false);
  }
  if(!roof)return;
  const old=o.roof==='구형',rise=old?.37:.16;
  const span=L-.47,bays=Math.max(3,Math.round(span/1.58));
  // Separate glass panes, longitudinal beams, transverse rafters and soffit strips.
  for(const sg of [-1,1]){
    const u=sg*(r-.096);
    f.box('steel',facade,L/2+.13,u,2.91,L-.04,.18,.235);
    f.box('lamp',0xfff3ce,L/2,u*.82,2.993,L-.8,.048,.04);
    for(let i=0;i<=bays;i++){
      const s=.37+span*i/bays;
      f.box('steel',i%2?0x56636a:metal,s,u,.888,.105,.11,2.13);
      if(i!==bays)f.box('glass',0x92c1ce,s+span/bays*.5,u,.91,span/bays-.09,.023,1.98);
    }
  }
  for(let j=0;j<(old?8:4);j++){
    const N=old?8:4,u0=(j/N-.5)*(w+.28),u1=((j+1)/N-.5)*(w+.28);
    const top=(u:number)=>3.14+rise*(1-(u/(r+.14))**2);
    const panel=(s:number,t:number,y:number,steel:boolean)=>{
      kit.face(steel?'steel':'pane',steel?0x81919c:0x8cb8c4,
        f.p(s,u0,top(u0)+y),f.p(t,u0,top(u0)+y),f.p(t,u1,top(u1)+y),f.p(s,u1,top(u1)+y));
    };
    panel(.28,L+.1,0,false);
    for(let i=0;i<=bays;i++){const s=.36+i*span/bays;panel(s-.045,s+.045,.022,true);}
    f.box('steel',0x62717a,L/2+.17,u0,top(u0)-.026,L-.1,.062,.072);
  }
  f.box('flat',facade,.39,0,2.588,.18,w+.20,.588);
  const signWidth=Math.min(3.95,w-.8);
  f.label(board(o,colors,false),.29,-.22,2.611,signWidth,.536,'metro-name');
}
