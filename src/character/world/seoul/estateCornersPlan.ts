// NE slopes around Galhyeon-ro 7ga-gil and the south entrance to Magok 17.
// Distances to the visible edges are from camera bearings, then constrained
// to the road reservation and retained tower corners. See corner-check.py.
import { frontage } from './estateFrontagePlan';
export const park28=frontage(-18235.51469,-11163.21932,1,0);
export const magok=frontage(-26268.71606,-6247.98387,1,.143);
export const fence28=[[-6.03,19.7],[-5.81,11.62],[-5.48,.29],[-4.02,-5.92],[-2.18,-9.34],[.82,-10.79],[3.78,-12.43]] as const;
export const well28=frontage(...park28.point(-6.45,-3.32),.216,-.976);
function bar(frame:typeof magok,a:number,b:number,d:number,e:number,name:string){
  return {frame,a,b,d,e,name,pts:[...frame.point(a,d),...frame.point(b,d),...frame.point(b,e),...frame.point(a,e)]};
}
export const fences=fence28.slice(1).map(([u,d],i)=>{
  const [p,q]=fence28[i];
  return bar(frontage(...park28.point(p,q),u-p,d-q),0,Math.hypot(u-p,d-q),-.05,.05,'아스테리움 보행 울타리');
});
export const magokLeft=-6.87,magokRight=15.32;
// The west return follows the HD footway, then the edge of the HD road.
export const apron95=[[-6.11,-6.67643],[-2.86947,-6.61656],[-2.30090,-6.17257],[-2.291,-5.67958],[-1.30249,-6.39616],[-.74249,-6.57726],
  [11.96001,-6.33296],[15.26925,-6.50313]] as const;
export function trim95(ax:number,az:number,bx:number,bz:number){
  // Retain neighbouring curbs. Only the existing three HD edges across
  // the entrance and the short return have been superseded.
  const anchors=[[-26271.30,-6253.34],[-26269.10,-6254.50],[-26268.52,-6254.60],
    [-26255.98,-6252.56],[-26252.68,-6252.26]];
  const point=(x:number,z:number)=>anchors.findIndex(([u,v])=>Math.abs(x-u)+Math.abs(z-v)<.004);
  const a=point(ax,az),b=point(bx,bz);
  if(a>=0&&b>=0&&Math.abs(a-b)===1)return false;
}
export const vents=bar(well28,-1.26,1.26,-1.72,.08,'아스테리움 환기구');
export const s28=[
  ...fences,vents,bar(park28,-.47,3.32,-15.71,-13.22,'아스테리움 차폐시설'),
  bar(park28,-2.49,-2.17,-9.46,-9.17,'진입 반사경'),
  bar(park28,8.29,8.51,-10.57,-10.35,'차량 진입 방지봉')
];
export const s95=[
  bar(magok,magokLeft-.56,magokLeft+.56,-12.45,-11.03,'17단지 서측 문주'),
  bar(magok,magokRight-.54,magokRight+.54,-12.45,-11.03,'17단지 동측 문주'),
  bar(magok,-.64,11.34,-18.13,-16.87,'17단지 주차장 진입부')
];
export function cornerBlock(x:number,z:number,r:number,tree:boolean){
  const is28=x> -18262&&x< -18211&&z> -11197&&z< -11133;
  if(!is28&&!(x> -26296&&x< -26232&&z> -6278&&z< -6248))return;
  const list=is28?s28:s95;
  for(const q of list){
    const [u,d]=q.frame.local(x,z);
    if(u>=q.a-r&&u<=q.b+r&&d>=q.d-r&&d<=q.e+r)return q;
  }
  if(tree){
    const [u,d]=(is28?park28:magok).local(x,z);
    if(is28?u>3.75&&u<10.17&&d< -5&&d> -24:u> -7.69&&u<16.42&&d< -5&&d> -19.1)return list[0];
  }
}
// At the bend, the kerb turns from the last column to the first row.
// The horizontal HD edge slopes 4 cm south to north over 45.86 m.
export const bend28=-4.8607,turn28=-1.6253;
export const edge28=[
  [19.68,-5.9,-2.8453-.56*(19.68-7.9993)/16.02],
  [7.9993,-5.57,-2.8453],[4.1793,-5.47,-2.5853],
  [-3.9807,-4.337,-2.5053],[bend28,-4.14,turn28],
  [-7.59,-2.956,10.68],[-9.44,-2.09,10.68],[-12.63,4.08,10.68],[-23.45,4.08,10.68],
] as const;
export const lip28=(u:number)=>Math.max(0,u-turn28)*.04/45.86;
// Only retire the precise old floating kerb segments covered by the new footway.
// The adjoining end of each long straight belongs to the original HD street.
export function trim28(ax:number,az:number,bx:number,bz:number):[number,number,number,number]|false|undefined{
  const [a,b]=park28.local(ax,az),[c,d]=park28.local(bx,bz);
  const pair=(x:number,z:number,u:number,v:number)=>Math.abs(a-x)+Math.abs(b-z)+Math.abs(c-u)+Math.abs(d-v)<.01;
  for(const [x,z,u,v]of [[-2.8453,7.9993,-2.5853,4.1793],[-2.5853,4.1793,-2.5053,-3.9807],
                       [-2.5053,-3.9807,turn28,bend28]]){
    if(pair(x,z,u,v)||pair(u,v,x,z))return false;
  }
  const south=park28.point(edge28[0][2],edge28[0][0]),east=park28.point(10.68,bend28-lip28(10.68));
  if(pair(-2.8453,7.9993,-3.4053,24.0193))return [...south,bx,bz];
  if(pair(-3.4053,24.0193,-2.8453,7.9993))return [ax,az,...south];
  if(pair(turn28,bend28,44.2347,-4.9007))return [...east,bx,bz];
  if(pair(44.2347,-4.9007,turn28,bend28))return [ax,az,...east];
}
export function cornerLevel(x:number,z:number){
  if(x> -18244&&x< -18221&&z> -11189&&z< -11140){
    const [u,raw]=park28.local(x,z),d=raw+lip28(u);
    for(let i=1;i<edge28.length;i++){
      const [a,b,c]=edge28[i-1],[e,f,h]=edge28[i];
      if(d> a||d<e)continue;
      const t=(d-a)/(e-a);
      const right=a<=bend28?10.68:c+t*(h-c);
      if(u>=b+t*(f-b)&&u<=right)return .26;
    }
  }
  if(x> -26285&&x< -26243&&z> -6272&&z< -6250){
    const [u,d]=magok.local(x,z);
    if(d>=-17.34&&d<=-7.06&&u> -6.11&&u<15.26925)return .1;
    if(d> -7.06)for(let i=1;i<apron95.length;i++){
      const [a,h]=apron95[i-1],[b,k]=apron95[i];
      if(u>=a&&u<=b&&d<=h+(k-h)*(u-a)/(b-a))return .1;
    }
  }
}
