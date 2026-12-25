/**
 * Reuse the footprint accepted by the map. The low skirt, taller leaders
 * and sun-facing edge all fit the original 0.5 D radius and H envelope.
 * Colour variations are appearance estimates, not species observations.
 */
import type {Understory} from './estateGardenPlants';
import type {Color} from 'three';
export type Growth={angle:number;wide:number;depth:number;tiltX:number;tiltZ:number;high:number;red:number;green:number;blue:number};
export function shadePatch(x:number,z:number){
  // World coordinates stay continuous across the 200 m ownership lines.
  return .52*Math.sin(.463*x+.214*z)+.296*Math.cos(.724*z-.351*x)+.184*Math.sin(1.17*x-.82*z);
}
export function crownFamily(t:Understory){
  const aspect=t.h/t.d;
  if(t.source&&t.form===5)return aspect<.328?1:aspect>.458?2:0;
  if(t.form===9||aspect<.38)return 1;
  if(aspect>.80)return 2;
  const tone=shadePatch(t.x,t.z);
  return tone<-.42?1:tone>.46&&t.form!==8?2:0;
}
export function growing(t:Understory,shape:number):Growth{
  const patch=shadePatch(t.x,t.z);
  const small=Math.sin(4.97*t.x+2.89*t.z+t.ry);
  const salt=Math.cos(12.11*t.z-5.69*t.x-2.68*t.ry);
  const summer=Math.cos(t.x*.113+t.z*.094);
  const dry=.56*patch+.21*summer+.23*salt;
  const lit=.061*small+.072*summer+(t.source===4?.078:t.source===2?.037:0);
  const pale=t.form===8||t.form===9;
  const base=pale?(t.form===9?.899:1.248):1.079;
  const red=base+lit+.248*dry+.076*small+(shape===1?.097:0);
  const green=base+lit+.086*dry+.067*salt+(shape===2?.039:0);
  const blue=(pale?.815:.959)+lit-.218*dry+.045*salt+(shape===2?.058:0);
  // Make consecutive crowns lean together, with a different local bearing.
  // The tilt is a vertical shear only; roots and radial limits never move.
  const angle=t.ry+1.21*patch+.65*salt;
  const tilt=.076+.031*small+.021*salt;
  const wide=.982+.018*salt;
  const depth=shape===2?.907+.082*small:shape===1?.944+.054*small:.918+.076*small;
  return {angle,wide,depth,tiltX:tilt*Math.sin(angle),tiltZ:tilt*Math.cos(angle),
    high:1-.5*tilt,red,green,blue};
}
export function leafTint(tint:Color,q:Growth,leaf:boolean){
  return tint.setRGB(q.red*(leaf?1.094:1),q.green*(leaf?1.075:1),q.blue*(leaf?1.073:1));
}
export function soilColours(pos:number[],colors:number[],lawn:boolean){
  for(let i=0;i<pos.length;i+=3){
    const x=pos[i],z=pos[i+2];
    const light=shadePatch(x,z);
    const wet=Math.cos(.93*x+.678*z)+.42*Math.sin(2.1*x-.78*z);
    const variation=Math.sin(3.29*x+1.8*z);
    const k=(lawn?.85:.905)+.164*light+.062*variation-.079*wet;
    colors[i]*=k*(lawn?.96+.094*light:1.04+.037*light);
    colors[i+1]*=k*(lawn?1.077-.043*light:.967+.041*wet);
    colors[i+2]*=k*(lawn?.865-.071*light:.907+.083*wet);
  }
}
