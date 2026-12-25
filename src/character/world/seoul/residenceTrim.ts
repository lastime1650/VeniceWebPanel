import { atFace, type BuildingFace } from './buildingFaces';
import { doorWidth, HOME_FACE, portalHeight, type SurfaceHeight } from './residencePlan';
type Box = (u:number,y:number,d:number,w:number,h:number,depth:number,color:number,tilt?:number)=>void;
type Clear = (u:number,depth:number,width:number)=>boolean;
export type HomeKit = {
  box:Box; clear:Clear; ground:SurfaceHeight; mark:(s:string)=>void;
  part:(centre:number,dist:number,height:number)=>void;
};
const shades=[0x657480,0x81766b,0x60797c,0x958f86,0x707984,0x886f61,0x828a8b,0x656b72];
const gun=0x363f43,trim=0x838b8a,steel=0x9da5a5,light=0xd4d3ce;

/** The shader supplies the panes and lit interior. These are the independent
 * structural pieces in front of them, dimensioned in the same wall coordinates. */
export function residentialEntrances(f:BuildingFace, base:number, fh:number, apt:boolean, kit:HomeKit) {
  const p=f.residence;
  if(!p?.entries.length)return;
  const {box,clear,ground,part,mark}=kit;
  const modern=p.period>=3, casing=modern?shades[p.palette]:0x979387;
  for (const e of p.entries){
    const u=e.u, y=base+e.rise;
    const w=doorWidth(f.length,u,apt,modern), h=portalHeight(fh,apt);
    if(!clear(u,.14,w))continue;
    const jamb=apt?.26:.12, side=w*.5-jamb, dg=Math.min(.87,side);
    const high=h-(apt?.26:.14);
    const depth=apt?.25:.14;
    for(const s of [-1,1]){
      const x=u+s*(w-jamb)*.5;
      const pt=atFace(f,x,.21), low=Math.min(y,ground(pt.x,pt.z))-.095;
      box(x,(low+y+h)*.5,depth*.48,jamb,y+h-low,depth,casing);
      box(u+s*side,y+high*.5,depth*.25,.048,high,.061,gun);
      box(u+s*(side+.029),y+high*.5,depth*.73,.028,high,.021,steel);
      if(side-dg>.09)box(u+s*dg,y+high*.5,.053,.063,high,.09,gun);
      const pull=u+s*Math.min(.14,dg*.27);
      box(pull,y+1.143,.135,.025,.588,.03,light);
      for(const dy of [.903,1.383])box(pull,y+dy,.077,.034,.031,.124,steel);
      if(apt) for(let q=.53;q<high;q+=.57)box(x,y+q,depth*.992,jamb*.98,.013,.016,gun);
      // Shoe plate, inner stop and rubber seals inside the clear width.
      box(x,y+.206,depth+.009,jamb-.015,.359,.031,0x727574);
      box(u+s*(side-.033),y+high*.5,.071,.016,high-.012,.051,0x1e282b);
      box(u+s*.033,y+1.16,.082,.008,1.923,.014,0x1e2325);
      box(u+s*dg*.5,y+.224,.035,dg-.089,.089,.062,0x757b7b);
      if(apt&&side-dg>.195)box(u+s*(dg+side)*.5,y+.138,.086,side-dg-.085,.055,.087,0x565f61);
    }
    box(u,y+high*.5,.05,.056,high,.086,gun);
    box(u,y+Math.min(2.184,high-.126),.054,side*2,.059,.109,gun);
    box(u,y+.137,.048,side*2,.059,.09,steel);
    box(u,y+high+.016,.064,side*2,.052,.126,gun);
    // Threshold and drip edge always meet the ground without a suspended stair.
    const run=apt?1.04:.61;
    let fit=clear(u,.42,w)&&clear(u,run,w);
    let min=y;
    if(fit)for(const side0 of [-.46,0,.46]){
      const pt=atFace(f,u+side0*w,run),yg=ground(pt.x,pt.z);
      if(Math.abs(yg-y)>.22)fit=false;
      min=Math.min(min,yg);
    }
    if(fit){
      box(u,(min+y+.056)*.5,run*.48,w-.03,y-min+.188,run,0x797c79);
      box(u,y+.114,run*.243,w-.06,.09,run*.52,0xaaaba5);
      const aw=apt && modern?Math.min(1.23,run+.15):run*.88;
      if(clear(u,aw,w)){
        box(u,y+h-.03,aw*.5,w,.135,aw+.07,casing);
        box(u,y+h-.113,aw*.48,w-.06,.036,aw-.03,gun);
        box(u,y+h-.03,aw+.04,w,.116,.024,steel);
        box(u,y+h-.133,aw*.74,w*.72,.018,.063,light);
        box(u,y+h+.031,aw+.047,w+.013,.021,.046,0xb4b5b4);
        const seams=Math.ceil(w/.81);
        for(let j=1;j<seams;j++)box(u+(j/seams-.5)*w,y+h-.134,aw*.452,.012,.012,aw*.802,0x1c2125);
        if(apt)for(const s of [-1,1]){
          box(u+s*(w*.5-.14),y+h-.215,aw*.25,.071,.12,.56*aw,gun);
        }
      }
    }
    // The entry hardware is deliberately text-free.
    if(apt){
      box(u+side+jamb*.51,y+1.25,depth+.026,.165,.282,.068,gun);
      box(u+side+jamb*.51,y+1.297,depth+.062,.115,.09,.013,0x97adaa);
    }
    if(high>2.3){
      box(u,y+2.245,.083,1.81*dg,.073,.093,0x8d9592);
      box(u,y+2.245,.132,.142,.039,.023,0x212d34);
    }
    mark('portalHardware');
    mark(e.source<3?'mappedDoors':e.source<5?'pathDoors':'inferredDoors');
    part(y+h*.5,68,h);
  }
}

/** Full-height members form the real silhouette. Fine repetitive infill remains
 * in the metric material, including where a nearby piece fades from range. */
export function residentialFrames(f:BuildingFace,base:number,height:number,fh:number,shop:boolean,kit:HomeKit) {
  const p=f.residence;
  if(!p)return;
  const {box,clear,mark,part}=kit;
  const {role,period,palette,bays:n,entries,finish}=p;
  const extended=[1,19,23,28].includes(finish)||finish===21&&role===HOME_FACE.LIVING;
  const brick=finish===2, pilot=finish===17||finish===29;
  const arcade=finish===12||finish===20;
  const punched=brick||pilot||arcade||[3,5,7,8,22,26,30,31].includes(finish);
  const mid=f.length*.5, cw=f.length/n, old=period<3;
  const color=finish>=30?0x565559:finish===5||finish===8?0x495e79:finish===3||pilot?0x544b50:arcade?0x434a55:shades[palette];
  const skin=brick?0xb18769:finish===30?0xc9c2b9:finish>0?0xe2e4e3:palette%2?0xdad5cb:0xd9dedf;
  const bandCount=[3,5,7,15,17,30,31].includes(finish)?2:arcade||finish===21||finish===26?3:brick?.26:
    finish===25||finish===27?.48:period===4?2:1;
  const service=role!==HOME_FACE.LIVING;
  const stair=role===HOME_FACE.STAIR, gallery=role===HOME_FACE.GALLERY;
  const open=gallery&&(finish===6||finish===0&&period===1&&palette%3<1.5);
  const startFloor=shop?Math.ceil(4.5/fh):0;
  const floors=Math.min(90,Math.floor((height+.002)/fh));
  const top=base+floors*fh;
  if(floors<=startFloor || !clear(mid,.33,f.length-.10))return;
  if(role===HOME_FACE.FLANK){
    if(f.length<4.25 || height<10)return;
    const lo=base+(shop?4.5:0), band=base+Math.min(.36*height,fh*bandCount);
    if(band>lo+.1 && entries.every(e=>e.rise+portalHeight(fh,true)+.23<band-base))
      box(mid,band-.035,.051,f.length-.04,.08,.13,color);
    box(mid,top-.11,.071,f.length-.08,.144,.164,skin);
    if(finish===25){
      const count=Math.round(f.length/.20);
      for(let i=0;i<count;i++)box((i+.5)*f.length/count,(top+lo)*.5,.018,.038,top-lo,.054,0xc8cccf);
      for(let i=1;i<floors;i++)box(mid,lo+i*fh,.054,f.length-.069,.063,.073,0xe1dfd9);
    }
    if((!old || finish===9) && !brick && f.length>5.2){
      box(.175,(top+lo)*.5,.042,.096,top-lo,.106,skin);
      box(.264,(top+lo)*.5,.034,.034,top-lo,.081,color);
    }
    part((top+lo)*.5,127,top-lo);
    return;
  }
  const lo=base+startFloor*fh;
  const threshold=(u:number,r:number,q:number)=>entries.some(e=>
    q+1.e-3<e.rise+portalHeight(fh,true)+.1 && Math.abs(e.u-u)<doorWidth(f.length,e.u,true,!old)*.5+r);
  for(let j=0;j<=n;j++){
    const end=j===0||j===n;
    // Only the end returns reach the underside of the slab.
    if(open&&!end)continue;
    const w=open?.172:stair?.21:gallery?.136:punched?.116:service?.263:(end||j%2===0?.329:.127);
    const u=end?(j===0?w*.5:f.length-w*.5):j*cw;
    const depth=open?.59:extended?.398:stair?.28:service?.147:w>.21?.26:.13;
    let from=lo;
    if(pilot && !shop){
      // Distinct piers, a shadow line and a downstand beam on the open first floor.
      if(!threshold(u,.36,0))box(u,base+fh*.45,.168,.52,fh*.94,.51,0x4d4349);
      if(j<n)box((j+.5)*cw,base+fh-.246,.181,cw,.486,.492,0x463e44);
      from+=fh;
    }
    if((brick||punched) && !end){
      if(brick && j===Math.floor(n*.5)){
        box(u,(top+from)*.5,.093,.328,top-from,.229,0xc3cbd2);
      }
      continue;
    }
    for(const entry of entries)if(Math.abs(entry.u-u)<doorWidth(f.length,entry.u,true,!old)*.5+w*.5)
      from=Math.max(from,base+entry.rise+portalHeight(fh,true)+.06);
    if(top>from){
      const tone=finish===0 && (stair||period===4&&end&&n>=4) ? color:skin;
      box(u,(top+from)*.5,depth*.5-.009,w,top-from,depth,tone);
      if(!old && end)box(u,(top+from)*.5,depth-.005,.033,top-from,.037,color);
    }
  }
  if(finish===26){
    for(const u of [.244,f.length-.244])box(u,(top+lo)*.5,.152,.473,top-lo,.348,0x515358);
    for(let i=startFloor;i<floors;i+=6){
      if(!threshold(mid,mid,i*fh+.125))box(mid,base+i*fh+.47,.157,f.length-.012,.824,.395,0x494d50);
    }
    mark('punchedPanelBays');
  }
  const slab=open?.535:extended?.425:gallery?.315:service?.163:.281;
  for(let i=startFloor;i<floors;i++){
    const y=base+i*fh;
    // Local cuts let a raised entrance pass through the first course on slopes.
    let x=.02;
    const span=(u:number)=>{
      if(u-x>.04){
        const tone=brick?0x986948:i<bandCount?color:skin;
        box((u+x)*.5,y+.1,slab*.5-.012,u-x,.163,slab,tone);
        box((u+x)*.5,y+.05,slab-.012,u-x,.038,.033,0x707879);
      }
      x=u;
    };
    for(const e of entries)if(i*fh+.04<e.rise+portalHeight(fh,true)+.09){
      const half=doorWidth(f.length,e.u,true,!old)*.5;
      span(e.u-half);x=e.u+half;
    }
    span(f.length-.02);
    if(!service && !punched && !entries.some(e=>i*fh<e.rise+portalHeight(fh,true))){
      const sill=extended?.235:fh*([4,13,18].includes(finish)?.194:finish===10?.137:old?.315:.15);
      box(mid,y+sill-.026,.086,f.length-.055,.069,.198,0xb3b9b8);
    }
    if(gallery&&i>0&&!threshold(mid,mid,i*fh+fh*.37-.10)){
      if(open){
        const accent=finish===6 && (i+.5)/floors>.59;
        const infill=accent?((i+.5)/floors>.836?0x4583aa:0x889fa2):0xdddcd7;
        const panel=accent?Math.min(f.length*.54,9.7):f.length-.04;
        box(mid,y+.592,.445,panel,.91,.152,infill);
        if(accent)for(const s of [-1,1]){
          const width=(f.length-.04-panel)*.5;
          if(width>.01)box(mid+s*(panel+width)*.5,y+.592,.445,width,.91,.152,0xdddcd7);
        }
        box(mid,y+.154,.487,f.length-.047,.021,.088,0x969587);
        box(mid,y+1.047,.454,f.length-.04,.081,.203,0xb4b6b3);
        for(const h of [1.142,1.26])box(mid,y+h,.464,f.length-.04,.039,.043,0x787c80);
      }else box(mid,y+fh*.37-.048,.12,f.length-.04,.088,.267,0xbfc2c0);
    }
  }
  box(mid,top+.02,.081,f.length-.047,.13,.194,skin);
  // Active only on a surveyed, digest-checked facade. In the 149, 194
  // and 153° upward views of Sanggye 314, the stair glazing falls to the
  // left of the broad solid pier. The visible span is ~149–161° on edge 20.
  // The back of this return and the plinth behind the parked cars are inferred.
  if(open && finish===6 && n===4 && Math.abs(f.x+4982.1)<.11 && Math.abs(f.z+16617.2)<.11
      && Math.abs(f.length-13.06)<.018 && !shop){
    const a=2.11,b=8.05,c=6.63,w=1.62;
    if(clear((a+b)*.5,.78,b-a) && !threshold((a+b)*.5,(b-a)*.5,0)){
      const baseEdge=Math.min(lo,kit.ground(atFace(f,c,.72).x,atFace(f,c,.72).z))-.095;
      const column=(start:number,end:number,d:number,color:number)=>{
        box((start+end)*.5,(baseEdge+top)*.5,d*.5-.003,end-start,top-baseEdge,d,color);
      };
      column(a,c-w*.5,.757,0xe1deda);
      column(c+w*.5,b,.719,0xdfdfda);
      column(c-w*.5,c+w*.5,.602,0x424a4b);
      for(let j=1;j<=15;j++){
        const x=a+(c-w*.5-a)*j/16;
        box(x,(lo+top)*.5,.757,.019,top-lo,.017,0xc1c0bc);
      }
      for(let i=0;i<floors;i++){
        const h=lo+i*fh,s=h+fh*.218,t=h+fh*.72;
        box(c,(h+s)*.5,.645,w,s-h,.175,0xd6d6d3);
        box(c,(h+fh+t)*.5,.645,w,h+fh-t,.175,0xd6d6d3);
        for(const side of [-1,1]){
          box(c+side*(w*.5-.037),(s+t)*.5,.664,.071,t-s,.13,0xacb0ae);
          box(c+side*w*.24,(s+t)*.5,.609,w*.46,t-s-.077,.04,i%4?0x707d81:0x919897);
        }
        box(c,(s+t)*.5,.637,.05,t-s,.064,0xa5aeae);
        box(c,s+.023,.699,w+.054,.069,.173,0xc7cbc9,.042);
        box((a+b)*.5,h+.051,.756,b-a,.031,.034,0xaeaead);
      }
      box((a+b)*.5,top-.041,.39,b-a+.045,.112,.811,0xc5c5bf);
      mark('surveyedStairScreen');
    }
  }
  mark('apartmentFrames');
  if(gallery)mark('gallerySides');
  if(stair)mark('stairFaces');
  part((lo+top)*.5,143,top-lo);
  const sash=finish>=30?0x404b53:[21,23,26].includes(finish)?0x6a757d:finish===28?0xe5e2da:extended?0xc4cbcd:[3,5,8,14,17].includes(finish)?0xdfe1e4:period===4?0x626c74:old?0xd0cfc9:0xa6abad;
  for(let i=startFloor;i<floors;i++) {
    const y=base+i*fh;
    for(let j=0;j<n;j++){
      if(pilot && i===0)continue;
      if(open){
        if(i && !threshold((j+.5)*cw,.049,i*fh+1.01)){
          box((j+.5)*cw,y+1.156,.464,.038,.238,.043,steel);
          box((j+.5)*cw,y+fh-.258,.084,cw-.108,.094,.16,0x69645d);
          if(j&&i<5)box(j*cw,y+.599,.524,.012,.815,.017,0x9b9d99);
          mark('openWalks');
        }
        continue;
      }
      if(arcade && i<3){
        const x=(j+.5)*cw;
        if(!threshold(x,cw*.5,i*fh+.24)){
          box(x,y+(fh-.12)*.5,.051,.067,fh-.81,.123,0x485057);
          box(x,y+fh*.77+.035,.055,cw*.816,.07,.128,0x485057);
        }
        continue;
      }
      const utility=service&&!gallery&&!stair&&!punched&&n>=2&&j%3===0;
      const deep=!old&&!service&&n>=4&&j%5===4&&finish===0;
      let left=stair?cw*.28:gallery?.12:utility?Math.min(.68,cw*.27):service?.34:deep?.21:j%2===0?.20:.09;
      let right=service?left:deep?.45:j===n-1||j%2?.2:.09;
      let sill=stair?.62:gallery?fh*.37:utility?fh*.425:service?fh*.34:deep?fh*.22:fh*(old?.315:.15);
      let head=fh-(stair?.33:gallery?.28:utility?.47:service?.40:.245);
      if(extended){
        left=j%2?.057:.183;right=j%2?.183:.057;sill=.235;head=fh-.205;
      }
      if(punched){
        left=right=cw*(stair?.19:brick?.229:finish===12?.274:.184);
        sill=fh*(brick?.411:!stair&&j%3===2?.468:.327);head=fh-(brick?.424:.397);
      }
      if(finish===22||finish===26){
        const column=finish===26?j%4===2:j%5===0;
        left=right=cw*(column?.196:finish===26?.296:.224);
        sill=column?.428:fh*(finish===26?.486:.451);
        head=fh-(column?.312:.428);
      }
      if(finish>=30){
        const secondary=service&&j%4!==1;
        left=right=cw*(secondary?.269:finish===30?.144:.126);
        sill=secondary?fh*.433:i<2?.519:finish===30?.402:.337;
        head=fh-(secondary?.505:.266);
      }
      if([4,13,18].includes(finish))sill=fh*.194;
      if(finish===10&&!service)sill=fh*.137;
      const w=cw-left-right,u=j*cw+left+w*.5;
      if(w<.72||head<sill+.45||threshold(u,w*.5,i*fh+sill))continue;
      const sep=gallery?.247*w:service?0:extended?(j%2?.169:.249)*w:(period===1?.18:.256)*w;
      box(u-sep,y+(sill+head)*.5,.044,.058,head-sill,.105,sash);
      if(sep>.01)box(u+sep,y+(sill+head)*.5,.044,.058,head-sill,.105,sash);
      if(extended && j%2===0)box(u,y+(sill+head)*.5,.044,.058,head-sill,.105,sash);
      if(extended)box(u,y+1.071,.046,w,.07,.102,sash);
      else if(!service&&!old&&sill<.98&&head>1.05)box(u,y+1.012,.046,w,.065,.102,sash);
      if(punched){
        box(u,y+sill-.048,.084,w+.178,.093,.181,0xb8bdbd);
        box(u,y+head+.029,.05,w+.128,.066,.136,0xc9cdd0);
        for(const s of [-1,1])box(u+s*(w*.5+.032),y+(sill+head)*.5,.046,.067,head-sill,.103,sash);
        mark('windowReveals');
      }
      // Back track, side seals and the lower weather strip occupy different
      // planes. The same section continues in the shader beyond the near kit.
      if(i<4){
        const bottom=y+sill, tall=head-sill;
        if(!punched){
          box(u,bottom+tall-.032,.053,w,.064,.141,sash);
          for(const s of [-1,1])box(u+s*(w*.5-.033),bottom+tall*.5,.036,.064,tall-.028,.095,sash);
        }
        box(u,bottom+.045,.059,w-.031,.045,.125,sash);
        box(u,bottom+.066,.074,w-.087,.011,.076,0x40474c);
        box(u-sep+.036,bottom+tall*.5,.060,.014,tall-.138,.098,0x394247);
        if(sep>.01)box(u+sep-.036,bottom+tall*.5,.060,.014,tall-.138,.098,0x394247);
        mark('sashTracks');
      }
      if(stair && fh*.56>=sill && fh*.56+.07<=head)box(u,y+fh*.56+.035,.05,w,.07,.112,sash);
      if((utility || deep)&&i<5)box((j+1)*cw-.053,y+(head+.29)*.5,.047,.051,head-.29,.112,trim);
      if(finish===28&&i<=2){
        const stop=i?1.14:head,count=Math.ceil(w*7.29);
        for(let k=0;k<count;k++)box(u-w*.5+(k+.5)*w/count,y+(sill+stop)*.5,.206,.025,stop-sill,.027,0xe1dfd8);
        if(!i)box(u,y+2.026,.208,w,.048,.054,0xe1dfd8);
        mark('sashGrilles');
      }
      if(!service&&!deep && (period<4||extended) && i<6 && sill<1.083){
        box(u,y+1.126,.208,w+.031,.043,.047,steel);
        for(const s of [-1,1]){
          box(u+s*(w*.5-.026),y+(1.12+sill)*.5,.201,.034,1.13-sill,.035,trim);
          box(u+s*(w*.5-.026),y+sill+.046,.156,.035,.06,.153,trim);
        }
        mark('balconyRails');
      }
    }
  }
  part((lo+top)*.5,43,top-lo);
}
