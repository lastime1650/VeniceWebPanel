import * as THREE from 'three';
import { pbrMaterial } from '../../render/realism';
import { applyCut } from './cuts';
import { tagPort, tagMod, portOf } from '../../../rendering/materials/portTags';
import { MAT_PH, PH_EARTH, rockChunk, litterMask } from './surfaceMaterials';   // ?mat=ph 땅 셰이더 (materials 세션 2차, 오케스트레이터 승인 2026-12-14)

const noise=`
float landHash(vec2 v){
  vec3 p=fract(v.xyx*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);
}
float landNoise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(landHash(i),landHash(i+vec2(1.,0.)),f.x),
    mix(landHash(i+vec2(0.,1.)),landHash(i+vec2(1.)),f.x),f.y);
}
`;

function waterMaterial(time:{value:number}){
  const m=new THREE.MeshPhysicalMaterial({color:0xffffff,ior:1.333,roughness:.145,metalness:0,
    side:THREE.DoubleSide,envMapIntensity:1.12,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  m.onBeforeCompile=sh=>{
    sh.uniforms.uRiverTime=time;
    sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute float aShore; varying vec3 vRiver;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvRiver=vec3(position.xz,aShore);');
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
      uniform float uRiverTime; varying vec3 vRiver;
      ${noise}
    `).replace('#include <color_fragment>',`#include <color_fragment>
      vec2 pRiver=vRiver.xy; float tRiver=uRiverTime;
      float edge=smoothstep(0.,10.,vRiver.z);
      float ripple=landNoise(pRiver*.18+vec2(.022,.018)*tRiver);
      diffuseColor.rgb=mix(vec3(.082,.149,.115),vec3(.014,.081,.093),edge)*(.78+.28*ripple);
    `).replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      vec2 slopeRiver=vec2(0.);
      float rayDist=length(vViewPosition);
      float bend=(landNoise(pRiver*.53-vec2(.08,.017)*tRiver)-.5)*1.6;
      for(int w=0;w<7;w++){
        float j=float(w);
        float k=1.18*exp2(j*.865);
        vec2 dir=vec2(cos(.32+j*2.36),sin(.32+j*2.36));
        float phi=k*dot(pRiver,dir)-tRiver*sqrt(9.81*k)+bend*(1.+.45*j);
        float atten=1.-smoothstep(1.1,4.6,rayDist*k/740.);
        slopeRiver+=dir*cos(phi)*(.038+.007*j)*atten;
      }
      vec3 waterNormal=normalize(vec3(slopeRiver.x,1.,slopeRiver.y));
      normal=normalize(mat3(viewMatrix)*waterNormal);
    `).replace('#include <opaque_fragment>',`
      float ndv=clamp(dot(normal,normalize(vViewPosition)),0.,1.);
      float fres=.0204+.9796*pow(1.-ndv,5.);
      vec3 refl=reflect(-normalize(vViewPosition),normal);
      float sky=clamp((refl*mat3(viewMatrix)).y*2.7,0.,1.);
      vec3 tint=mix(vec3(.081,.151,.166),vec3(.38,.475,.55),sky);
      outgoingLight=mix(outgoingLight,tint,.54*fres);
      #include <opaque_fragment>
    `);
  };
  m.customProgramCacheKey=()=> 'landRiver3';
  tagPort(m,'river',{time});
  return m;
}

// Natural cover is mapped in metres. Rotate the second sample and change the footprint
// with distance, so a repeated tile cannot form a visible road-aligned grid on a slope.
export function makeLandscapeMaterials(){
  const rock=new THREE.TextureLoader().load('/textures/pbr/rock_boulder_dry/diff.jpg');
  rock.wrapS=rock.wrapT=THREE.RepeatWrapping;rock.colorSpace=THREE.SRGBColorSpace;
  const soil=pbrMaterial('soil',3,{normalScale:.74});
  const paver=pbrMaterial('squarePavers',2.4);
  const earth=pbrMaterial('grass',3.35,{normalScale:.56});
  // Only the lawn albedo and its normal are shared. Grass AO / roughness
  // would otherwise affect asphalt and slabs too, and exceed 16 samplers.
  earth.roughnessMap=null;earth.aoMap=null;earth.roughness=.91;
  earth.side=THREE.DoubleSide;earth.vertexColors=true;
  const litter=MAT_PH?pbrMaterial('forestLitter',3):null;   // ?mat=ph: 숲 바닥 낙엽 (KTX2 만 — 바꿔 끼운 뒤에도 따라가게 getter 로 넘김)
  earth.onBeforeCompile=((prev)=>((sh,r)=>{
    prev.call(earth,sh,r);
    sh.uniforms.landSoil={value:soil.map};sh.uniforms.landRock={value:rock};
    sh.uniforms.landConcrete={value:bank.map};
    sh.uniforms.landPaving={value:paver.map};
    sh.uniforms.landPavingNormal={value:paver.normalMap};
    if(litter)sh.uniforms.landLitter={get value(){return litter.map;}};
    sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute vec4 aSurvey; varying vec4 vSurvey; varying vec3 vLand; varying vec2 vSurface;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvLand=position;vSurface=color.rg;vSurvey=aSurvey;');
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
      varying vec4 vSurvey;varying vec3 vLand; varying vec2 vSurface;uniform sampler2D landPaving,landPavingNormal, landSoil,landRock,landCover,landConcrete;
      uniform vec2 landOrigin;
      ${noise}
    `+(MAT_PH?'uniform sampler2D landLitter,landRockMask;\nuniform float landTrees;\n':'')).replace('#include <color_fragment>','').replace('#include <map_fragment>',MAT_PH?PH_EARTH:`
      vec2 p=vLand.xz;
      vec4 site=texture2D(landCover,(p-landOrigin)/200.);
      vec3 cover=site.rgb;
      if(cover.r>.44)discard;
      float patches=landNoise(p*.086)+.46*landNoise(p*.34)+.2*landNoise(p*1.4);
      vec2 coarse=mat2(.8,-.6,.6,.8)*p;
      vec3 nGround=normalize(cross(dFdx(vLand),dFdy(vLand)));
      float steep=1.-abs(nGround.y);
      float upland=smoothstep(75.,195.,vLand.y);
      float forest=max(vSurvey.g,max(cover.b,upland*.9));
      float dirt=clamp(smoothstep(.89,1.38,patches+forest*.26)*.75+forest*.18,0.,1.);
      float stone=smoothstep(.12,.47,steep+.13*(patches-.7)+upland*.10);
      stone=max(stone,smoothstep(405.,690.,vLand.y)*(1.-vSurface.x*.94));
      vec3 lawn=mix(texture2D(map,p/3.35).rgb,texture2D(map,coarse/5.26).rgb,.28+.42*landNoise(p*.24));
      vec3 earthColor=texture2D(landSoil,coarse/3.83).rgb;
      vec3 ledge=texture2D(landRock,(p+vLand.y*vec2(.34,.65))/4.26).rgb;
      float value=dot(lawn,vec3(.27,.58,.15));
      vec3 turf=mix(lawn*vec3(.35,.67,.28),vec3(.25,.46,.158)*value,forest);
      turf=mix(turf,mix(turf*vec3(.59,.75,1.21),vec3(.098,.226,.101)*value,.22),vSurvey.r*(1.-vSurvey.g));
      vec3 base=mix(turf,earthColor*vec3(.34,.29,.22),dirt);
      vec3 natural=mix(base,ledge*vec3(.38,.40,.42),stone)*(.69+.43*landNoise(p*.035)+.21*landNoise(p*.47));
      vec3 urban=texture2D(landConcrete,p/3.5).rgb*vec3(.275,.262,.241);
      urban=mix(urban,vec3(.99,1.,1.01)*dot(urban,vec3(.25,.62,.13)),.75);
      float plaza=max(0.,site.a-cover.g-cover.r);
      vec2 slab=abs(fract(p*vec2(1.25,2.5))-.5);
      vec2 aa=max(fwidth(p)*vec2(1.25,2.5),vec2(.004));
      vec2 line=smoothstep(vec2(.486)-aa,vec2(.49)+aa,slab);
      urban=mix(urban,urban*vec3(1.69,1.66,1.59)*(1.-.21*max(line.x,line.y))*(.93+landNoise(p*.28)*.14),plaza);
      // Registered patches and roads. Sample all finishes in map metres so
      // both the grain and the larger variations run through chunk seams.
      vec2 coord=p/2.4;
      vec3 paving=texture2D(landPaving,coord).rgb;
      float slate=dot(paving,vec3(.28,.54,.18));
      vec3 court=(.044+slate*.71)*vec3(1.035,1.01,.983);
      float seams=landNoise(p*.035)*.13+landNoise(p*.25)*.08;
      float road=smoothstep(.55,.88,vSurvey.b);
      vec3 driveway=texture2D(landConcrete,coarse/4.35).rgb*vec3(.245,.25,.261);
      driveway=mix(driveway,vec3(.30,.34,.36)*dot(driveway,vec3(1.1,1.4,.8)),.79);
      vec3 built=mix(court,driveway,road)*(.88+seams);
      urban=mix(urban,built,smoothstep(.035,.24,vSurvey.b)*(1.-plaza*.93));
      float green=max(smoothstep(.13,.87,max(cover.g,vSurvey.r)),upland*(1.-smoothstep(.1,.3,vSurvey.b)));
      diffuseColor.rgb=mix(urban,natural,green);
      diffuseColor.rgb*=1.-.79*clamp(vSurvey.a,0.,1.);
      float canopy=vSurface.x*smoothstep(42.,180.,distance(vLand,cameraPosition))*green;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.018,.048,.014)*(.52+.75*landNoise(p*.27)),canopy*.83);
    `);
    // The generated PBR normal is grass. Ease it out on pavement.
    sh.fragmentShader=sh.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      #ifdef USE_NORMALMAP_TANGENTSPACE
        vec3 dryNormal=texture2D(landPavingNormal,vLand.xz/2.4).xyz*2.-1.;
        dryNormal.xy*=.39;
        normal=normalize(mix(normal,normalize(tbn*dryNormal),smoothstep(.05,.29,vSurvey.b)));
      #endif
    `);
  }))(earth.onBeforeCompile);
  if(MAT_PH)earth.onBeforeCompile=((prev)=>((sh,r)=>{prev.call(earth,sh,r);
    // 굽힌 하늘 가림(seoul-cover a, city-review/cover.py)은 간접광에만 (INV-2) — 끈 판은 예전처럼 알베도에 곱함
    sh.fragmentShader=sh.fragmentShader.replace('#include <aomap_fragment>','#include <aomap_fragment>\n  reflectedLight.indirectDiffuse*=1.-.79*clamp(vSurvey.a,0.,1.);');
  }))(earth.onBeforeCompile);
  earth.customProgramCacheKey=()=> MAT_PH?'landEarth5ph':'landEarth5';
  const time={value:0},water=waterMaterial(time);
  const bank=pbrMaterial('concrete',2.8,{normalScale:.63});
  bank.side=THREE.DoubleSide;bank.vertexColors=true;
  const iron=new THREE.MeshStandardMaterial({roughness:.66,metalness:.46,vertexColors:true,side:THREE.DoubleSide});
  const cycle=pbrMaterial('asphalt',3.2,{normalScale:.5});
  cycle.side=THREE.DoubleSide;cycle.vertexColors=true;
  cycle.onBeforeCompile=((prev)=>((sh,r)=>{
    prev.call(cycle,sh,r);
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+noise)
      .replace('#include <map_fragment>',`#include <map_fragment>
        float a=.79+.24*landHash(floor(vMapUv*106.))+.14*landNoise(vMapUv*4.);
        diffuseColor.rgb=(.54+diffuseColor.rgb*1.55)*a;
      `);
  }))(cycle.onBeforeCompile);
  cycle.customProgramCacheKey=()=> 'landCycle3';
  tagPort(cycle,'cycle');
  tagPort(earth,'earth',{soil:soil.map,rock,concrete:bank.map,paving:paver.map,pavingNormal:paver.normalMap});
  return {time,water,bank,earth,soil,rock,iron,cycle,paver};
}

// Keep the paving joints and normal map aligned. Modulate only tone and fine aggregate.
export function varyPavers(m:THREE.MeshStandardMaterial){
  const prev=m.onBeforeCompile,key=m.customProgramCacheKey();
  m.onBeforeCompile=(sh,r)=>{
    prev.call(m,sh,r);
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\n'+noise)
      .replace('#include <roughnessmap_fragment>',`
        float drift=landNoise(vWXZ*.09)*.15+landNoise(vWXZ*.43)*.093;
        diffuseColor.rgb*=.866+drift+landNoise(vWXZ*3.8)*.034;
        #include <roughnessmap_fragment>
      `);
  };
  m.customProgramCacheKey=()=>key+'|landPaver3';
  tagMod(m,'varyPavers');
  return m;
}

// One 200 m grid carries ground, grass and rock. A polygon mask cuts the waterline
// independently of DEM spacing, including islands. One pixel is about 39 cm.
export function mappedGround(g:THREE.Group,template:THREE.MeshStandardMaterial,
    originX:number,originZ:number,areas:[string,number[][]][],survey=false,crowns?:{x:number;z:number;r:number}[]){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=512;
  const ctx=canvas.getContext('2d')!;
  ctx.setTransform(2.56,0,0,2.56,-originX*2.56,-originZ*2.56);
  for (const [kind,tint] of [['park','#00ff00'],['forest','#00ffff'],['plaza','#000000'],['water','#ff0000']]){
    // ?mat=ph: a forest polygon is lawn except where the data crowns close into canopy (litterMask below) — materials session 2026-12-15
    const underCrowns=MAT_PH&&kind==='forest';
    ctx.fillStyle=underCrowns?'#00ff00':tint;
    for(const [k,rings] of areas){
      if (k!==kind)continue;
      ctx.beginPath();
      for(const ring of rings){
        ctx.moveTo(ring[0],ring[1]);
        for(let i=2;i<ring.length;i+=2)ctx.lineTo(ring[i],ring[i+1]);
        ctx.closePath();
      }
      ctx.fill('evenodd');
    }
  }
  if(MAT_PH&&crowns?.length)litterMask(ctx,areas.filter(a=>a[0]==='forest'),crowns,originX,originZ);
  const rockTex=MAT_PH?rockChunk(originX,originZ):null;   // ?mat=ph: rock only where OSM maps it (public/seoul-rock)
  const tex=new THREE.CanvasTexture(canvas);
  tex.flipY=false;tex.generateMipmaps=false;tex.minFilter=THREE.LinearFilter;
  const m=template.clone();
  m.onBeforeCompile=(sh,r)=>{
    template.onBeforeCompile(sh,r);
    if (!survey) sh.vertexShader=sh.vertexShader.replace('vSurvey=aSurvey;','vSurvey=vec4(0.);');
    sh.uniforms.landCover={value:tex};
    sh.uniforms.landOrigin={value:new THREE.Vector2(originX,originZ)};
    // ?mat=ph: 이 칸에 그려진 나무 묶음(treeModels userData.fieldTrees)이 있을 때만 숲 바닥 낙엽 (없으면 잔디, refs/materials/PLAN.md)
    if(rockTex)sh.uniforms.landRockMask={value:rockTex};
    if(MAT_PH){let seen=false;sh.uniforms.landTrees={get value(){if(!seen)seen=g.children.some(c=>(c.userData.fieldTrees as unknown[]|undefined)?.length);return seen?1:0;}};}
  };
  m.customProgramCacheKey=()=> survey ? 'cityCover3' : 'landMask5';
  tagPort(m,'earth',{...(portOf(template)?.args??{}),cover:tex,origin:[originX,originZ],survey});
  const extra=g.userData.extra??={mats:[],tex:[]};
  extra.mats.push(m);extra.tex.push(tex);if(rockTex)extra.tex.push(rockTex);
  return applyCut(m);
}
