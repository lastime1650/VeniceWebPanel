// Local centimetre polylines clipped from NGII B2 Kind 501. Source IDs and survey
// dates stay in refs/district-detail/median-index.json. Recreate with medians.py.
import lines from './guideMedians.json';
import approachData from './guideApproaches.json';

// Projected from the signed approach and HD carriageway. Restrict each entry
// to the corresponding registered address. Surveyed poles take priority.
// Geometry checks, directions and photo references in district-detail/approach.py.
const approaches:Record<string,number[]>=approachData;
export function reviewedApproach(id:string,x:number,z:number){
  const p=approaches[id];
  if(!p||Math.hypot(p[0]-x,p[1]-z)>.15)return;
  return {px:p[2],pz:p[3],fx:p[4],fz:p[5],limit:p[6],width:p[7]};
}
const medians:Record<string,number[][]>=lines;

const site='WR(서울특별시 은평구)-';
export const hospitalGuide=site+'[응암로]-하-25';
// The archived installation views for this corridor show tubular supports,
// not lattice trusses. Photo age varies. Only reproduce a route number when
// the printed destination and direction agree with the current record.
type Fitting={ratio:number;cap?:string;right?:boolean;left?:string[];ahead?:string[];turn?:string[];twin?:boolean;straightLabels?:[string,string]};
const localFittings: Record<string,Fitting>={
  [hospitalGuide]:{ratio:.95},
  // The two 2006 registrations share an address and repeat the eastbound
  // destinations. Installation photos 190e1d6d6ee33ef10d and e19b532921b86467aa
  // distinguish the directions. Keep the registered board envelope for both.
  'WR(서울특별시 동대문구)-[약령시로]-상-2':{ratio:0,cap:'제기사거리',left:['C51'],ahead:['N6'],turn:['C51','N6'],straightLabels:['청량리역','동대문경찰서']},
  'WR(서울특별시 동대문구)-[약령시로]-하-12':{ratio:0,cap:'제기사거리',right:true,ahead:['N6'],turn:['C51'],straightLabels:['신설동역','안암오거리']},
  [site+'[은평로]-상-15']:{ratio:.66},
  [site+'[은평로]-하-20']:{ratio:.71},
  [site+'[은평로]-상-26']:{ratio:1,twin:true},
  [site+'[서오릉로]-하-43']:{ratio:.63,cap:'역촌역',left:['N1'],ahead:['C20'],turn:['C20','C21']},
  [site+'[서오릉로]-상-37']:{ratio:.63,cap:'역촌역',right:true,left:['C21','C20'],ahead:['C21'],turn:['N1']},
  [site+'[서오릉로]-상-31']:{ratio:.64,cap:'역촌사거리',left:['C21'],ahead:['C21','C20']},
  [site+'[서오릉로]-상-32']:{ratio:.64,cap:'역촌사거리',right:true,ahead:['N1','C20'],turn:['C21']},
  [site+'[진흥로]-상-24']:{ratio:.64,left:['N1','C21'],ahead:['C50','C20'],turn:['C21']},
  [site+'[진흥로]-하-24']:{ratio:.64,left:['C21'],turn:['C21','N1']},
};
export const guideFitting=(id:string):Fitting|undefined=>localFittings[id];

// Distance along the actual arm to a longitudinal dividing line, in metres.
// Ignore cross streets, transverse chevrons and lines on the other side of the pole.
export function divider(id:string,x:number,z:number,fx:number,fz:number){
  const paths=medians[id];
  if(!paths)return;
  let distance=Infinity,part=-1;
  for(let n=0;n<paths.length;n++){
    const p=paths[n];
    for(let i=2;i<p.length;i+=2){
      const ax=p[i-2]*.01-x,az=p[i-1]*.01-z;
      const dx=(p[i]-p[i-2])*.01,dz=(p[i+1]-p[i-1])*.01;
      const along=fx*dx+fz*dz;
      if(!along||Math.abs(along)<.86*Math.hypot(dx,dz))continue;
      const t=-(ax*fx+az*fz)/along;
      if(t<0||t>1)continue;
      const d=(ax+dx*t)*fz-(az+dz*t)*fx;
      if(d>0&&d<distance){distance=d;part=n}
    }
  }
  return part<0?undefined:{distance,part};
}

// Measured in panel widths, independent of camera zoom. Installation photo
// 7a53c2e5d7c25b72db and the supplied July 2025 view both put the tube tip
// directly above the far panel edge. The 2018 side views only constrain the
// bracket proportions. Their older destination text is deliberately separate.
export function guideSpan(id:string,pw:number,off:number,width:number,one:boolean,
  px:number,pz:number,fx:number,fz:number,fixArm:number){
  const half=pw/2;
  const hit=fixArm>0?undefined:divider(id,px,pz,fx,fz);
  const nominal=one?off+width/2:off;
  const surveyed=hit&&hit.distance<=nominal+5?hit:undefined;
  const limit=surveyed?surveyed.distance:nominal;
  const ratio=guideFitting(id)?.ratio??0;
  const manual=fixArm>0;
  // Unmeasured supports occupy the curb-side part of the approach. A one-way
  // centreline lies between two lanes in the same direction, not at a median.
  const target=ratio?ratio*pw:half+Math.min(2.25,Math.max(.85,.19*(one?width:off)));
  const tip=manual?.25:ratio?0:.09;
  const arm=manual?fixArm+half-.25:Math.min(target+half+tip,Math.max(half+tip,limit-.36));
  // Measured installations retain their exact pre-existing face and end offsets.
  const centre=arm-half-tip;
  const reach=centre+half;
  return {off,width,one,arm,centre,manual,ratio,limit,part:surveyed?.part??-1,
    clearance:limit-Math.max(arm,reach),toe:centre-half};
}
