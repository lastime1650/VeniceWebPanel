import { podiumRing, retailGap } from './jangseungRing';
import { frontage } from './estateFrontagePlan';

export const shopLine=frontage(-15439.42,-304.91,89.81,-3.12);
const retail={pts:podiumRing,name:'힐스테이트 장승배기역 상가'};
export function retailBlock(x:number,z:number,r:number,trees:boolean){
  if(x< -15474||x> -15344||z< -354||z> -294)return;
  const pts=retail.pts;
  let inside=false;
  for(let i=0,j=pts.length-2;i<pts.length;j=i,i+=2){
    const a=pts[i],b=pts[i+1],dx=pts[j]-a,dz=pts[j+1]-b;
    if((b>z)!==(pts[j+1]>z)&&x<a+dx*(z-b)/dz)inside=!inside;
    if(r>0){
      const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz)));
      if((a+dx*t-x)**2+(b+dz*t-z)**2<=r*r)return retail;
    }
  }
  if(inside)return retail;
  if(trees){
    const [u,d]=shopLine.local(x,z);
    if(u>retailGap[0]&&u<retailGap[1]&&d>=-6&&d<=1.6)return retail;
    // South pavement is clear from the rounded corner to the far shops in
    // all three horizontal shots. Preserve the crowns across Sangdo-ro.
    if(u> -12.3&&u<87.2&&d>-.31&&d<9.6)return retail;
  }
}
export function retailWalk(x:number,z:number){
  const [u,d]=shopLine.local(x,z);
  return u>=0&&u<=89.85&&d<=retailApron(u)&&
    d>=(u>retailGap[0]&&u<retailGap[1]?-5.84:0);
}
export const retailApron=(u:number)=>u<55?3.12:2.04;
