// F004 segments 288422 and 288443 near Miseong 3-gil. Both sides of
// the driveway remain open. Local z faces into the lot on every segment.
import { frontage } from './estateFrontagePlan';
const X=-17405.8128,Z=3279.8018;
function segment(a:number,b:number,c:number,d:number,stone:boolean){
  const axis=frontage(X+a,Z+b,c-a,d-b),L=Math.hypot(c-a,d-b);
  const p=axis.point;
  return {axis,L,stone,name:stone?'미성3길 석축':'다숲 옹벽',
    pts:[...p(0,-.18),...p(L,-.18),...p(L,.18),...p(0,.18)]};
}
export const retaining=[
  segment(-28.276,-3.951,-18.299,-10.545,true),
  segment(-18.299,-10.545,-9.464,-.769,true),
  segment(-29.14,8.62,-1.93,8.185,false)
];
export function miseongWall(x:number,z:number,r:number){
  for(const s of retaining){
    const [u,d]=s.axis.local(x,z);
    if(u>=-r&&u<=s.L+r&&Math.abs(d)<=.18+r)return s;
  }
}
