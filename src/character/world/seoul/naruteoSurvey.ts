// 나루터로4길. Projection of the HD kerb tangent through the panorama origin.
// See refs/street-review/naruteo-plan.md. s points NE, u points to the right.
const X=-9022.84721619048,Z=-855.53315280012;
const beta=-50.3401730246*Math.PI/180;
export const dx=Math.cos(beta),dz=Math.sin(beta);
export const naruteoPoint=(s:number,u:number):[number,number]=>[X+s*dx-u*dz,Z+s*dz+u*dx];
export const naruteoFrame=(x:number,z:number):[number,number]=>[(x-X)*dx+(z-Z)*dz,(z-Z)*dx-(x-X)*dz];
export function naruteoCell(x:number,z:number,n:number){
  return x<-8991&&x+n>-9056&&z<-824&&z+n>-898;
}
// Only the obsolete municipal crossing under the current median posts.
// Exclude its derived bollards and tactile paving together with the white bars.
export function formerNaruteoZebra(x:number,z:number){
  if(x<-9028||x>-9018||z<-868||z>-857)return false;
  const [s,u]=naruteoFrame(x,z);
  return s>4.55&&s<5&&u> -8.7&&u<.72;
}
// Two short school-zone crossings on the estate side, retaining the surveyed bar sizes.
export function naruteoYellow(x:number,z:number){
  const [s,u]=naruteoFrame(x,z);
  return (s>12.85&&s<21.24&&u< -11.25&&u> -12.1)||
    (s> -28.12&&s< -20.85&&u< -10.46&&u> -10.92);
}
// July 2026 roadview shows this row behind the red path, clear of the handrail.
// Match exact municipal records only. Preserve species and chainage.
const east=[[ -9024.3,-851.8],[-9020.1,-856.6],[-9015.6,-862.6],[-9010.9,-867.8],[-9006.3,-873.5],[-9001.8,-879.5]];
export function naruteoTree(x:number,z:number){
  if(x<-9025||x>-8999||z<-881||z>-851)return;
  if(!east.some(([a,b])=>Math.hypot(a-x,b-z)<.055))return;
  const [s]=naruteoFrame(x,z);
  return naruteoPoint(s,3.24);
}
export const naruteoPlanted=east.map(([x,z])=>naruteoTree(x,z)!);
export function naruteoCrown(x:number,z:number){
  if(x<-9025||x>-8995||z<-881||z>-842)return;
  if(naruteoPlanted.some(([a,b])=>Math.hypot(a-x,b-z)<.13))return {h:7.65,cw:2.57};
}
