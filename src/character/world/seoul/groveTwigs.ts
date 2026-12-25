/** Leaf planes mounted on asymmetric, multi-stem shrubs. Broad cards use
 * the existing two-clump atlas, the detail level uses the six measured
 * leaf masks in plant-models/shrub_04/leaves.json (Poly Haven, CC0). */
import * as THREE from 'three';

const leafRects=[
  [.5303,.6162,.6104,.9229],[.1318,.6807,.2236,.8994],[.1387,.3291,.2607,.583],
  [.2363,.0850,.3271,.3584],[.5518,.1201,.6357,.3145],[.3760,.0732,.4785,.2998]
];
export function groveTwigs(shape:number,near:boolean){
  const low=shape===1,lofty=shape===2;
  const pos:number[]=[],uv:number[]=[],indices:number[]=[],tone:number[]=[];
  let seed=2197+shape*682;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  function leaf(x:number,y:number,z:number,angle:number,w:number,reach:number,dy:number,rect:number[],
    hue:number,twist:number,flare:number,wood=false){
    const n=pos.length/3,c=Math.cos(angle),s=Math.sin(angle);
    for(const t of [0,1])for(const sign of [-1,1]){
      const a=sign*w*(1+(flare-1)*t);
      const u=x+c*reach*t-s*a,v=z+s*reach*t+c*a;
      const limit=Math.min(1,.495/Math.max(.0001,Math.hypot(u,v)));
      const h=Math.min(.998,y+dy*t+twist*t*sign);
      pos.push(u*limit,h,v*limit);
      uv.push(rect[sign<0?0:2],rect[t===0?1:3]);
      const shade=hue*(wood?.57:near?.47+.53*t:.35+.65*t)*(.875+.124*sign*t);
      if(wood)tone.push(.50*shade,.37*shade,.26*shade);
      else if(near)tone.push(.476*shade,.919*shade,.378*shade);
      else tone.push(.744*shade,.847*shade,.632*shade);
    }
    indices.push(n,n+2,n+1,n+1,n+2,n+3);
  }
  // Unequal lobes and bent leaders give several high points. The outer
  // branches start close to grade, so a hedge stays filled under the crown.
  const lobes=lofty?5:low?8:6;
  for(let m=0;m<lobes;m++){
    const phase=2.39996*m+shape*.37;
    const w=.886+.146*random();
    const family=.76+.378*random();
    const spread=m===0?.32:m===1?.58:1;
    const r=(.327+.108*random())*spread;
    const leader=(m<2?1:lofty?.928:low?.946:.967)*w;
    const stems=m<(lofty?4:low?2:5)?4:3;
    for(let j=0;j<stems;j++){
      const spin=phase+.31*(j-1.5)+.22*(random()-.5);
      const c=Math.cos(spin),s=Math.sin(spin);
      const rad=j===0?r*.76:r*(.91+.13*random());
      const skew=j===2?.146:j===3?-.11:.025;
      const h=Math.min(.992,(m===0&&j===0?.985:leader*(j===2?.812:1))+.081*(random()-.5));
      const color=family*(.89+.238*random());
      // Keep the random progression identical in the branch and leaf assets.
      const width=lofty?.151+.064*random():.174+.073*random();
      const twist=.039+.041*random();
      const offset=(m+j)%2===0?.50:0;
      if(near){
        const x=c*.065,z=s*.065;
        leaf(x,-.108,z,spin,.009,rad-.065,h*.791,[.819,.118,.855,.716],color,0,.38,true);
        for(let k=0;k<9;k++){
          const t=k/9;
          const angle=spin+k*2.39996+j*.85;
          const edge=.042+.038*Math.cos(k*3.71+phase);
          const span=.019+.009*Math.sin(phase+1.314*k);
          const X=rad*(.63+.37*t)*c+edge*Math.cos(angle);
          const Z=rad*(.63+.37*t)*s+edge*Math.sin(angle);
          const drop=k%3===0?-.058:.045+.05*Math.sin(1.71*k);
          leaf(X,h*(.53+.492*t),Z,angle,span,.071+.034*Math.sin(k*.82),
            drop,leafRects[(k+m+2*j)%6],color*(.669+.478*t),.021*Math.sin(j*11+k),.846);
        }
      }else{
        // The lower segment includes the source twigs, the folded side
        // segment is cropped to the leafy area to keep it off the path.
        const base=j===0?.031:.092;
        leaf(c*base,-.137,s*base,spin+skew,width,rad-base,h+.137,
          [offset+.005,.008,offset+.495,.992],color,twist,1.024);
        if(j===1||j===2){
          const len=.416+.022*Math.cos(phase*3.71);
          leaf(c*.122,.008,s*.122,spin-skew,width*.88,len-.122,
            Math.max(.225,h*(low?.528:.594)),[offset+.012,.223,offset+.488,.923],
            color*.913,-.059,.92);
        }
      }
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(tone,3));
  if(near){
    // Each pair spans a single blade. At its far edge the blade contracts
    // onto its own midrib. The full-size twig layer remains underneath.
    const spine=new Float32Array(pos.length);
    for(let i=0;i<pos.length;i+=6)for(let k=0;k<3;k++){
      spine[i+k]=spine[i+3+k]=(pos[i+k]+pos[i+3+k])*.5;
    }
    geo.setAttribute('groveSpine',new THREE.BufferAttribute(spine,3));
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.userData.shared=true;
  return geo;
}
