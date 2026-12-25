// Ricenz. The cabin uses the four SBLD vertices. The canopy uses the
// cross-bearings of stations 23, 127, 128 and is a reconstruction of 2010.
import { frontage } from './estateFrontagePlan';
export const cabin=frontage(-2198.50,-1186.75,3.05,2.10);
export const bridge=frontage(-2195.29,-1202.65,.163,-.9866);
export const ricenzWalk=frontage(-2198.68,-1193.127,-10.27,11.62);
// U follows the paving from station 23 to 127. The brick and red strips
// share this polyline with their walk surface and tree exclusion.
export const promenade=[
  [2.16,-2.64,1.12],[6,-2.71,.98],[12,-2.69,.90],
  [18,-2.82,.71],[24,-2.61,.63],[32.86,-2.32,1.03]
] as const;
export const lowWall=[[-13.74,18.45],[-7.52,13.99],[-2.24,11.76],[6.11,11.04],[16.46,11.86]] as const;
export const stoneRuns=lowWall.slice(1).map(([u,d],i)=>{
  const [a,b]=ricenzWalk.point(lowWall[i][0],lowWall[i][1]),[x,z]=ricenzWalk.point(u,d);
  const axis=frontage(a,b,x-a,z-b),L=Math.hypot(x-a,z-b),p=axis.point;
  return {axis,L,name:'리센츠 화단 석벽',pts:[...p(0,-.182),...p(L,-.182),...p(L,.182),...p(0,.182)]};
});
function onPromenade(x:number,z:number,r=0){
  const [u,d]=ricenzWalk.local(x,z);
  if(u<2.16-r||u>32.86+r)return false;
  for(let i=1;i<promenade.length;i++){
    const [a,p,c]=promenade[i-1],[b,q,e]=promenade[i];
    if(u>b+r)continue;
    const t=Math.max(0,Math.min(1,(u-a)/(b-a)));
    if(d>=p+(q-p)*t-r&&d<=c+(e-c)*t+1.55+r)return true;
  }
  return false;
}
export const deckRun=20.85, deckWidth=3.04;
const rect=(a:number,b:number,d:number,e:number,name:string)=>({
  a,b,d,e,name,pts:[...bridge.point(a,d),...bridge.point(b,d),...bridge.point(b,e),...bridge.point(a,e)]
});
const canopy=rect(0,deckRun,0,deckWidth,'리센츠 보행 차양');
const courtyard=rect(-1,deckRun+1,-.05,deckWidth+.45,'리센츠 보행 차양');
export const courtRails=[[14.54,22.43,-4.81,-4.69],[14.54,14.66,-7.47,-4.69],[22.31,22.43,-7.47,-4.69],[22.71,25.61,-7.04,-4.57]].map(([a,b,d,e])=>({
  a,b,d,e,name:'241동 유리 난간과 환기구',pts:[...ricenzWalk.point(a,d),...ricenzWalk.point(b,d),...ricenzWalk.point(b,e),...ricenzWalk.point(a,e)]
}));
export function ricenzBlock(x:number,z:number,r:number,tree:boolean){
  if(x< -2225||x> -2160||z< -1246||z> -1160)return;
  for(const run of stoneRuns){
    const [a,b]=run.axis.local(x,z);
    if(a>=-r&&a<=run.L+r&&Math.abs(b)<.182+r)return run;
  }
  const [s,t]=ricenzWalk.local(x,z);
  for(const q of courtRails)if(s>=q.a-r&&s<=q.b+r&&t>=q.d-r&&t<=q.e+r)return q;
  if(tree&&s>12.1-r&&s<34+r&&t> -6-r&&t<1+r)return courtRails[0];
  if(tree&&onPromenade(x,z,r))return courtyard;
  const [u,v]=bridge.local(x,z);
  const obj=tree?courtyard:canopy;
  if(u>obj.a-r&&u<obj.b+r&&v>obj.d-r&&v<obj.e+r)return obj;
}
export function ricenzLevel(x:number,z:number){
  if(onPromenade(x,z))return .26;
  const [s,t]=ricenzWalk.local(x,z);
  if(s>=12.18&&s<=33.28&&t> -5.01&&t<.73)return .26;
  if(x< -2210||x> -2181||z< -1205||z> -1168)return;
  const [u,v]=cabin.local(x,z);
  if(u>=-2.37&&u<=0&&v>-.12&&v<4.68)return .26;
  if(u>=-.35&&u<3.82&&v>-2.08&&v<=0)return .26;
}
export function isRicenzCabin(p:readonly number[],h:number,mh:number,fl:number|null|undefined){
  if(p.length!==8||Math.abs(p[0]+2195.45)>.01||h!==3||mh!==0||fl!==1)return false;
  return [-2195.45,-1184.65,-2198.15,-1180.8,-2201.20,-1182.85,-2198.50,-1186.75].every((x,i)=>Math.abs(p[i]-x)<.012);
}
