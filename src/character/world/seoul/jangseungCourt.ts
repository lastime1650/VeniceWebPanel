// 97, Sangdo-ro, 2026-07-24. B1 faces the road below the two-storey datum.
// The service elevation behind the towers and the shop interiors are inferred.
import * as THREE from 'three';
import { Forecourt, Surface, courtMaterial, type Height } from './estateCourtKit';
import { shopLine, retailApron } from './jangseungPlan';
import { podiumRing as ring, retailGap } from './jangseungRing';
import { frontage } from './estateFrontagePlan';

const chalk=0xcacaca,trim=0xa7a39e,grey=0x777474,rail=0x414147,ink=0x24272a;
const heads=[0,5.25,10.5],upstand=.99;
function cover(g:THREE.Group,y:number){
  const pts:THREE.Vector2[]=[];
  for(let i=0;i<ring.length;i+=2)pts.push(new THREE.Vector2(ring[i],ring[i+1]));
  const pos=[],uv=[],col=[];
  for(const t of THREE.ShapeUtils.triangulateShape(pts,[])){
    const [a,b,c]=t.map(i=>pts[i]);
    const cross=(b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y);
    for(const p of (cross<0?[a,b,c]:[a,c,b])){
      pos.push(p.x,y,p.y);uv.push((p.x+15439)/2.8,(p.y+305)/2.8);
      col.push(.64,.64,.64);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
  geo.setIndex(Array.from({length:pos.length/3},(_,i)=>i));geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,courtMaterial('paving'));
  mesh.name='jangseung-roof-paving';mesh.receiveShadow=mesh.castShadow=true;g.add(mesh);
}
export function jangseungShop(g:THREE.Group,H:Height){
  const s=new Surface(0,0,0),box=s.box.bind(s),v=s.panel.bind(s);
  const base=H(...shopLine.point(26,.2))+.26,top=base+5.25+10.5;
  cover(g,top);
  for(let i=0;i<ring.length;i+=2){
    const j=(i+2)%ring.length;
    const x=ring[i],z=ring[i+1],dx=ring[j]-x,dz=ring[j+1]-z;
    const L=Math.hypot(dx,dz),q=frontage(x,z,dx,dz);
    s.axis(x,z,q.angle);
    const high=i===0||i===8||i>=32;
    const far=i>8&&i<32;
    const n=Math.max(1,Math.round(L/(high?4.07:5.4)));
    const w=L/n;
    if(far||!high){
      // Flush rear closure next to the actual tower outline. No new doorway
      // or projecting mass is introduced through the narrow party wall joint.
      const h=H(x,z)-1.02;
      v('stone',i===4?0x59595b:0xb8b5ae,L/2,(h+top)/2,0,L,top-h);
      if(L>.38)box('stone',trim,L/2,top+upstand/2,-.086,L,upstand,.172);
      if(i===4){
        box('metal',ink,L/2,base+3.07,.06,L-.15,5.8,.106);
        for(let j=0;j<5;j++){
          const u=(j+.5)*L/5;
          v('tint',0x354048,u,base+1.83,.145,L/5-.1,3.37);
          box('metal',rail,u,base+3.63,.163,L/5-.02,.11,.17);
          box('metal',grey,u+L/10-.08,base+1.86,.166,.049,3.63,.088);
        }
      }
      continue;
    }
    for(let k=0;k<n;k++){
      const u=w*(k+.5),y=H(...q.point(u,0))+.264,skirt=Math.min(y-.64,base-.61);
      // Recessed display windows, metal drip flashings and a separate column grid.
      box('paint',0x685f55,u,(top+skirt)/2,-.66,w,top-skirt,.1);
      for(const p of [u-w/2,u+w/2]){
        if(k>0&&p<u)continue;
        box('stone',chalk,p,(skirt+top)/2,-.085,.42,top-skirt,.39);
        box('metal',trim,p,top+.18,-.017,.47,.93,.14);
        box('stone',grey,p,y+.18,-.06,.44,.39,.39);
      }
      const U=i===0?u:i===8?u+retailGap[1]:-5;
      const clear=w-.405;
      for(const [f,h] of heads.entries()){
        const lo=f===0?y+.07:base+h+(f===1?.25:.55);
        const head=base+h+(f===2?2.53:3.535);
        const lower=f?base+h-.02:skirt;
        const high=base+h+5.25+(f===2?upstand:0);
        box('stone',trim,u,(lower+lo)*.5,-.29,clear,lo-lower,.52);
        box('stone',f===2?chalk:0xbcb9b7,u,(high+head)*.5,-.272,clear,high-head,.49);
        const height=head-lo,mid=(head+lo)*.5;
        const panes=f===2?2:f===1?3:4;
        for(let j=0;j<panes;j++){
          const a=u-clear/2+(j+.5)*clear/panes;
          const doorway=!f&&k%3===1&&(j===1||j===2);
          const tone=[0x3b4651,0x38404c,0x505760,0x525d66][(j+k*3+f*2)%4];
          // Display cases set inside the glass, with opaque blinds in selected bays.
          v('tint',tone,a,mid,-.347,clear/panes-.021,height);
          if(!f&&k%2===0){
            for(const b of [.42,1.17,1.86])box('metal',0x9c9481,a,lo+b,-.265,clear/panes-.055,.022,.141);
          }
          if((f===1||f===2)&&(j+2*k+f)%5===0)
            v('paint',0xb1aeac,a,head-.18,-.261,clear/panes-.04,.34);
          v('clear',0x879ab1,a,mid,-.134,clear/panes-.013,height);
          box('metal',rail,a-clear/(2*panes),mid,-.137,.053,height,.089);
          if(doorway)box('metal',0xc7cdcd,a+(j===1?.34:-.34),lo+1.12,-.034,.034,.71,.047);
        }
        box('metal',rail,u+clear/2,mid,-.137,.049,height,.089);
        for(const b of [lo,head-(f?.62:.88),head])box('metal',rail,u,b,-.127,clear,.057,.08);
        box('metal',trim,u,lo-.05,-.032,clear,.093,.26);
        if(!f)box('metal',grey,u,head+.086,.181,w-.065,.135,.675);
        if(f===1&&U>20&&U<61){
          box('metal',ink,u,head+.033,.035,w-.03,1.045,.181);
          if(U>45&&U<58)v('sign',0xffffff,u,mid+.15,-.063,clear*.72,.84,0,27+Math.floor((U-45.5)/4.13));
        }
      }
      // Individual parapet caps and fasteners below the upper reveal.
      box('metal',trim,u,top+upstand+.012,-.197,w-.008,.081,.515);
      for(const a of [u-.86,u+.86])box('metal',grey,a,top-2.49,.039,.159,.114,.11);
    }
  }
  s.axis(shopLine.x,shopLine.z,shopLine.angle);
  const [a,b]=retailGap,d=b-a,mid=(a+b)/2;
  // Actual opening with columns, ceiling, recessed upper wall and fascia.
  box('stone',trim,mid,base+9.4,-2.71,d,2.89,5.74);
  box('metal',rail,mid,base+10.87,-2.71,d+.11,.191,5.86);
  box('metal',grey,mid,base+7.95,-.34,d,.151,1.46);
  v('sign',ink,mid,base+9.37,.197,5.81,.69,0,30);
  box('metal',ink,mid,base+6.88,-3.94,d,1.51,.18);
  v('sign',chalk,mid,base+6.88,-3.83,4.16,.76,0,31);
  for(const u of [a,b])box('stone',chalk,u,base+3.96,-.25,.72,8.043,.74);
  // Fit the sign bands to façade stations from the 0 and 329 degree views.
  for(const [l,r,y,h,col] of [[-6,29.17,12.57,3.41,0x543678],[-5,21.58,7.63,4.85,0x078f95]]){
    const start=Math.max(0,l);
    box('paint',col,(start+r)/2,base+y,.173,r-start,h,.131);
    for(let u=4.095;u<r;u+=4.095)box('metal',0xb9b6c1,u,base+y,.25,.067,h,.038);
  }
  for(const [u,y,width,height,mark,col]of [
    [4.54,12.48,8.18,1.92,18,0xffffff],[11.31,12.44,3.31,.85,19,0xffbc3d],
    [14.46,12.18,2.61,1.14,20,0xf9faff],[18.56,12.18,2.61,1.14,21,0xf9faff],
    [22.56,12.18,3.11,1.14,22,0xf9faff],[26.65,12.18,3.01,1.14,23,0xf9faff],
    [6.13,8.31,11.87,1.84,24,0xfce4b4],[16.96,7.91,8.31,1.07,25,0xffffff],
    [29.57,8.81,12.1,.62,26,0xffffff],[52.19,8.81,11.44,.62,26,0xffffff]
  ])v('sign',col,u,base+y,.272,width,height,0,mark);
  s.finish(g,'jangseung');
}
export function jangseungApron(g:THREE.Group,H:Height){
  const p=new Forecourt(shopLine.point,shopLine.angle,H);
  for(const [a,b]of [[0,55],[55,89.85]])p.strip('pavers',0xada69d,a,b,-.04,retailApron(a),.269);
  p.strip('stone',0xbab8b5,...retailGap,-5.83,-.035,.268);
  for(const u of retailGap)p.strip('metal',0x707174,u-.043,u+.043,.12,2.78,.274);
  p.finish(g,'jangseung-apron',true,true);
}
