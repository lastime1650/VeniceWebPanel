import * as THREE from 'three';
import { frame, pane, plaster, xyz, type Face, type Ground, type Point, type Site, type SurveyMesh } from './surfaces';
import { name102, number102 } from './inscription';

// Verified end directions per surveyed ring. The ridge follows its own long
// axis, not a compass-locked rectangle. Positions of the upper housings between
// the two gable ends are estimates, separated in the review notes.
const ends:Record<number,number>={101:7,102:29,103:5,104:19,105:33};
const cores:Record<number,number[]>={101:[.50],102:[.22,.73],103:[.48],104:[.47],105:[.24,.76]};
const white=0xeaecea, edge=0x707978, slate=0x596560;

// Crop the two roof planes to the actual perimeter, including the staggered
// balconies. The ordinary rapid flat roof stays inside as the sealed slab.
function pitched(b:Site,m:SurveyMesh,tower:number) {
  const walls=b.foot.faces,f=walls[ends[tower]],y=b.top;
  const across=(x:number,z:number)=>(x-f.x)*f.ux+(z-f.z)*f.uz;
  const inward=(x:number,z:number)=>-(x-f.x)*f.nx-(z-f.z)*f.nz;
  const mid=f.length/2;
  const length=Math.max(...walls.map(w=>inward(w.x,w.z)));
  const rise=(u:number)=>Math.max(.12,1.46-.206*Math.abs(u-mid));
  const ring:THREE.Vector2[]=[];
  for(const w of walls) {
    const a=new THREE.Vector2(w.x,w.z), c=new THREE.Vector2(w.x+w.ux*w.length,w.z+w.uz*w.length);
    const u=across(a.x,a.y)-mid,v=across(c.x,c.y)-mid;
    ring.push(a);
    const strip=(s:THREE.Vector2,t:THREE.Vector2)=>{
      const y0=y+rise(across(s.x,s.y)),y1=y+rise(across(t.x,t.y));
      m.layers[plaster].quad([s.x,y-.04,s.y],[s.x,y0,s.y],[t.x,y1,t.y],[t.x,y-.04,t.y],white);
      const lip=(p:THREE.Vector2,h:number):Point=>[p.x+w.nx*.082,h,p.y+w.nz*.082];
      m.layers[frame].quad(lip(s,y0-.13),lip(s,y0+.03),lip(t,y1+.03),lip(t,y1-.13),edge);
      m.layers[frame].quad([s.x,y0,s.y],lip(s,y0+.03),lip(t,y1+.03),[t.x,y1,t.y],edge);
    };
    if(u*v<0&&Math.min(Math.abs(u),Math.abs(v))>.001) {
      const hit=a.clone().lerp(c,u/(u-v));
      ring.push(hit);strip(a,hit);strip(hit,c);
    } else strip(a,c);
  }
  for(const side of [-1,1]) {
    const half=ring.filter(p=>side*(across(p.x,p.y)-mid)>=-.001);
    const point=(i:number):Point=>[half[i].x,y+rise(across(half[i].x,half[i].y)),half[i].y];
    for(const [i,j,k] of THREE.ShapeUtils.triangulateShape(half,[])){
      const a=point(i),c=point(j),d=point(k);
      if((c[0]-a[0])*(d[2]-a[2])>(c[2]-a[2])*(d[0]-a[0]))m.layers[frame].tri(a,d,c,slate);
      else m.layers[frame].tri(a,c,d,slate);
    }
  }
  // The photograph shows taller stair/elevator overruns with a pale gable
  // front, a narrow grey ridge trim and a dark opening on the flank.
  for(const t of cores[tower]) {
    const u=mid-.12,half=3.37,end=-length*t+2.38,start=end-4.76;
    const shoulder=y+4.36,ridge=shoulder+1.05;
    m.box(f,plaster,white,u-half+.34,u+half-.34,y+.31,shoulder-.53,start+.19,end-.19);
    m.box(f,plaster,0xe2e5e3,u-half,u+half,shoulder-1.94,shoulder,start,end);
    m.box(f,frame,edge,u-half-.045,u+half+.045,shoulder-2.02,shoulder-1.942,start-.05,end+.05);
    const gable=(d:number,left:boolean)=>{
      const a=xyz(f,u-half,shoulder,d),c=xyz(f,u,ridge,d),e=xyz(f,u+half,shoulder,d);
      if(left)m.layers[plaster].tri(a,c,e,white);else m.layers[plaster].tri(e,c,a,white);
    };
    gable(end,true);gable(start,false);
    for(const dir of [-1,1]) {
      const slope=(v:number,d:number):Point=>xyz(f,u+dir*v,ridge-(v/half)*1.05,d);
      const a=slope(0,start-.15),c=slope(half+.23,start-.15),e=slope(half+.23,end+.15),h=slope(0,end+.15);
      if(dir>0)m.layers[frame].quad(a,c,e,h,slate);else m.layers[frame].quad(h,e,c,a,slate);
    }
    if(tower===102||tower===105) {
      m.box(f,frame,edge,u-half+.87,u-half+1.60,shoulder-1.41,shoulder-.56,end-.012,end+.046);
      m.box(f,pane,0x445457,u-half+.95,u-half+1.52,shoulder-1.33,shoulder-.64,end+.047,end+.069);
    }
  }
}

function label(m:SurveyMesh,f:Face,data:number[],mid:number,y:number,w:number,h:number,color:number) {
  const p=(i:number)=>xyz(f,mid+(.5-data[i]/10000)*w,y+(data[i+1]/10000-.5)*h,.112);
  for(let i=0;i<data.length;i+=6) m.layers[plaster].tri(p(i),p(i+2),p(i+4),color);
}

function end102(b:Site,m:SurveyMesh,H:Ground) {
  const f=b.foot.faces[29],w=f.length;
  const p=xyz(f,w*.5,0,.06),sill=Math.max(b.base+.28,H(p[0],p[2])+.28);
  const pitch=b.fc.fac[1];
  // 2024 official photo. At the line of '102' the face spans ~x615..905.
  // A 36 px dark stripe separates the paired openings from the blank end.
  // Leave ground-level access to the existing terrain-aware entrance plan.
  const y=b.top-.72-pitch*(b.levels-1);
  const low=Math.max(sill,y);
  m.box(f,plaster,white,.003,w-.003,low,b.top+.016,-.032,.065);
  m.box(f,plaster,0x445c66,w*.533,w*.671,low+.002,b.top+.018,.02,.083);
  for(let n=1;n<b.levels;n++) {
    const deck=y+(n-1)*pitch;
    m.box(f,frame,0xbcc6c4,.013,w-.013,deck+.024,deck+.056,.062,.088);
    for(const x of n===b.levels-1?[.779]:[.779,.926]) {
      const u=w*x,cy=deck+pitch*.54;
      m.box(f,frame,0xb9c0bd,u-.446,u+.446,cy-.61,cy+.61,.056,.111);
      m.box(f,pane,0x6a7e83,u-.4,u+.4,cy-.56,cy+.56,.109,.121);
      m.box(f,frame,white,u-.021,u+.021,cy-.57,cy+.57,.119,.137);
      m.box(f,frame,0xb4b8b6,u-.475,u+.475,cy-.656,cy-.615,.052,.18);
    }
  }
  label(m,f,name102,w*.29,b.top-3.22,2.52,1.34,0x45494b);
  label(m,f,number102,w*.29,b.top-9.48,1.76,1.82,0x24282c);
  f.clear=false;
}

export function kumho(b:Site,m:SurveyMesh,H:Ground) {
  const tower=b.rp!.dong!;
  pitched(b,m,tower);
  if(tower===102)end102(b,m,H);
}
