// Local stations follow the GIS carriageway, Z grows out towards the street.
// Lateral measurements come from the HD kerb survey, lengths from photographs
// and the paired building corners. Photo dates and fits in bailey-study.py.
import type { PointXZ } from './estateCourtPlan';
export function frontage(x:number,z:number,dx:number,dz:number) {
  const l=Math.hypot(dx,dz),c=dx/l,s=dz/l;
  const point=(u:number,v:number):PointXZ=>[x+u*c-v*s,z+u*s+v*c];
  const local=(a:number,b:number):PointXZ=>[(a-x)*c+(b-z)*s,(b-z)*c-(a-x)*s];
  return {x,z,angle:Math.atan2(-s,c),point,local};
}
export type FrameXZ=ReturnType<typeof frontage>;
export const east=frontage(-10113.6116,-376.79196,-20.62,-57.82);
export const south=frontage(-10178.1685,-238.70715,87.05,-32.7);
export const winter=[13.79,-7.35] as const;
export const stop=[24.89,-7.12] as const;
export const rails=[
  {site:east,a:-49.05,b:67.34,d:-4.38},
  {site:south,a:-54.27,b:8.38,d:-2.49}
];
export const housings=[
  {site:east,u:-8.82,d:-8.18,w:1.52,h:1.28,l:.9},
  {site:east,u:-7.12,d:-8.18,w:1.59,h:1.41,l:.92},
  {site:east,u:-22.34,d:-8.07,w:.79,h:1.27,l:.66},
  {site:south,u:-35.52,d:-6.81,w:1.68,h:1.32,l:1.04},
  {site:south,u:-33.64,d:-6.81,w:1.76,h:1.22,l:1.06},
  {site:south,u:-24.79,d:-6.87,w:1.87,h:1.37,l:.95}
];
function solid(site:FrameXZ,a:number,b:number,c:number,d:number,name:string){
  const pt=site.point;
  return {a,b,c,d,name,pts:[...pt(a,c),...pt(b,c),...pt(b,d),...pt(a,d)]};
}
function solids(site:FrameXZ){
  const r=rails.find(t=>t.site===site)!;
  const rs=[solid(site,r.a,r.b,r.d-.049,r.d+.049,'보행자 난간')];
  for(const t of housings){
    if(t.site!==site)continue;
    rs.push(solid(site,t.u-t.w*.5-.09,t.u+t.w*.5+.09,t.d-t.l*.5-.09,t.d+t.l*.5+.09,'가로 설비함'));
  }
  if(site===south){
    const [u,d]=winter;
    rs.push(solid(site,u-1.86,u+1.86,d-.93,d-.866,'정류장 방풍실'),
      solid(site,u-1.86,u-1.80,d-.90,d+.91,'정류장 방풍실'),
      solid(site,u+1.80,u+1.86,d-.90,d+.91,'정류장 방풍실'),
      solid(site,u-1.86,u-.63,d+.85,d+.92,'정류장 방풍실'),
      solid(site,u+.63,u+1.86,d+.85,d+.92,'정류장 방풍실'));
  }
  return rs;
}
const alongEast=solids(east),alongSouth=solids(south);
export function nearBailey(x:number,z:number){
  return x> -10265&&x< -10070&&z> -466&&z< -192;
}
export function baileyConflict(x:number,z:number,r:number,tree:boolean){
  const site=z< -300?east:south;
  const objects=site===east?alongEast:alongSouth;
  const [u,d]=site.local(x,z);
  if(tree){
    // Existing tree survey includes trunks on the reconstructed bike paths.
    // Planted beds have independent roots and use the hard obstacles only.
    if(site===east&&u> -49.12-r&&u<67.41+r&&d> -9.38-r&&d< -3.58+r)return objects[0];
    if(site===south&&u> -62.8-r&&u<51.22+r&&d> -15.52-r&&d< -1.64+r)return objects[0];
  }
  for(const o of objects)if(u>o.a-r&&u<o.b+r&&d>o.c-r&&d<o.d+r)return o;
}
export function baileyWalk(x:number,z:number){
  const [u,d]=south.local(x,z);
  return u>= -63.41&&u<=54.08&&d> -15.65&&d<= -9.34;
}
// This stop moved east of the B1 signs. The 2026 shelter has an opaque rear
// information board and glass roof. Use the same bus mesh and clearance logic
// as all other shelters. Leave the data alone if a future tile has the shelter.
export function baileyStop(rows:Record<string,number[][]>|null){
  if(!rows?.busPole)return rows;
  const i=rows.busPole.findIndex(([x,z])=>Math.hypot(x+10171.29,z+242.19)<.025);
  if(i<0)return rows;
  const [a,b]=south.point(...stop);
  if(rows.busShelter?.some(([x,z])=>Math.hypot(x-a,z-b)<13))return rows;
  return {...rows,busPole:rows.busPole.filter((_,j)=>i!==j),
    busShelter:[...(rows.busShelter??[]),[a,b,south.angle*180/Math.PI]]};
}
