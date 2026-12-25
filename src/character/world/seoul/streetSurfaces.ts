import * as THREE from 'three';
import {applyCut} from './cuts';

// Leave the original metal lid at its measured size. A wider UV rectangle carries
// the narrow rim, the contact shadow and the softer irregular patch of asphalt.
export function surround(src:HTMLCanvasElement){
  const c=document.createElement('canvas');
  c.width=src.width+56;c.height=src.height+56;
  const ctx=c.getContext('2d')!;
  for(const [blur,alpha] of [[16,.55],[6,.86],[2,.92]]){
    ctx.shadowBlur=blur;ctx.shadowColor='rgba(25,20,14,'+alpha+')';
    ctx.drawImage(src,28,28);
  }
  return c;
}

const cached:THREE.MeshStandardMaterial[]=[];
export function paving(bars:boolean){
  const i=Number(bars);
  if(cached[i])return cached[i];
  // 300 mm modules. U is aligned with the pedestrian approach.
  const c=document.createElement('canvas');c.width=c.height=192;
  const g=c.getContext('2d')!;
  g.fillStyle='#b18932';g.fillRect(0,0,192,192);
  g.fillStyle='#e7b732';g.fillRect(2,2,188,188);
  g.shadowColor='#946819';g.shadowBlur=3;g.shadowOffsetY=2;
  for(let j=0;j<(bars?4:6);j++){
    const y=bars?24+j*48:16+j*32;
    for(let k=0;k<(bars?1:6);k++){
      const x=16+k*32;
      const grad=bars?g.createLinearGradient(0,y-9,0,y+9):g.createRadialGradient(x-3,y-3,1,x,y,9);
      grad.addColorStop(0,'#fff097');grad.addColorStop(.63,'#f4c340');grad.addColorStop(1,'#bf8e21');
      g.fillStyle=grad;g.beginPath();
      if(bars)g.roundRect(8,y-9,176,18,6);else g.arc(x,y,8.7,0,Math.PI*2);
      g.fill();
    }
  }
  const map=new THREE.CanvasTexture(c);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=8;
  // Keep height-driven dots and bars in the base layer. The polymer coating uses the scan normal.
  const mat=applyCut(new THREE.MeshPhysicalMaterial({map,roughness:.79,bumpMap:map,bumpScale:.0035,
    clearcoat:.16,clearcoatRoughness:.55,
    polygonOffset:true,polygonOffsetFactor:-6,polygonOffsetUnits:-6}));
  mat.userData.shared=true;
  return cached[i]=mat;
}
