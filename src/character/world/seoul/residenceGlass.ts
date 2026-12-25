// A roof field assembled from the local map, including courtyards. The
// shaded material is still lit by Three's current sky and directional lights.
// The field replaces the share of the sky hidden by a real facing facade.
export const SKY_FUNCTIONS = `
uniform vec4 uRoofExtent;
uniform sampler2D uRoofs;
uniform int uRoofSteps;
vec4 roofSample(vec3 p) {
  vec2 t=(p.xz-uRoofExtent.xz)*uRoofExtent.w;
  if(min(t.x,t.y)<0. || max(t.x,t.y)>1.)return vec4(0.);
  return textureLod(uRoofs,t,0.)*255.;
}
float roofShade(vec3 p, float dist){
  vec4 cell=roofSample(p);
  float delta=cell.x+cell.y+uRoofExtent.y-128.-p.y;
  return step(.5,cell.x)*smoothstep(-.1,1.65,delta/dist)*(cell.z<64.?.54:1.);
}
float localSky(vec3 p,vec3 normal){
  vec3 side=vec3(normal.z,0.,-normal.x);
  float nearView=roofShade(p+normal*4.,4.);
  float across=roofShade(p+normal*15.,15.);
  float farView=roofShade(p+normal*34.,34.);
  float left=roofShade(p+normal*9.+side*11.,14.2);
  float right=roofShade(p+normal*9.-side*11.,14.2);
  return .38*max(.85*nearView,max(across,.82*farView))+.13*(left+right)+.11*nearView;
}
vec4 reflectedStreet(vec3 pos,vec3 normal,vec3 reflected,float quality){
  vec3 origin=pos+normal*1.08;
  float distanceAlong=1.1;
  float falloff=0.;
  vec4 block=vec4(0.);
  vec3 p=origin;
  for(int i=0;i<uRoofSteps;i++){
    p=origin+reflected*distanceAlong;
    block=roofSample(p);
    float base=block.y+uRoofExtent.y-128.;
    float delta=base+block.x-p.y;
    if(block.x>.5 && delta>0. && (block.z>63. || p.y>=base)){
      falloff=smoothstep(0.,1.4+distanceAlong*.018,delta);
      break;
    }
    distanceAlong+=1.25+float(i)*.812;
  }
  if(falloff<=.001)return vec4(0.);
  float y=p.y-(block.y+uRoofExtent.y-128.);
  vec3 colour;
  float type=floor((block.z+.5)/64.);
  if(type<.5){
    float pores=fHash(floor(p*3.7));
    colour=mix(vec3(.013,.023,.017),vec3(.081,.114,.059),pores);
    falloff*=.62+.35*pores;
  }else{
    // Estimate the contact with the front of the intercepted grid cell.
    // Sub-texel relief is intentionally softer than the foreground window.
    float angle=mod(floor(block.z+.5),64.)*.0490873852;
    vec2 tangent=vec2(cos(angle),sin(angle));
    vec2 other=vec2(tangent.y,-tangent.x);
    if(abs(dot(reflected.xz,tangent))>abs(dot(reflected.xz,other)))tangent=other;
    float units=max(1.,block.w);
    float z=clamp(y/max(block.x,.1),0.,1.);
    float iy=fract(z*units);
    float ix=fract(dot(p.xz,tangent)/(type==2.?2.01:3.43));
    float pane=smoothstep(.038,.16,min(ix,1.-ix))*smoothstep(.11,.24,iy)*(1.-smoothstep(.81,.934,iy));
    pane=mix(.61,pane,quality*(1.-smoothstep(36.,79.,distanceAlong)));
    vec3 opaque=type==1.?vec3(.514,.501,.477):type==2.?vec3(.312,.342,.363):vec3(.297,.277,.262);
    vec3 windowTone=type==1.?vec3(.132,.172,.191):vec3(.079,.117,.126);
    colour=mix(opaque,windowTone,pane)*mix(.53,1.08,z);
  }
  return vec4(colour,falloff*(1.-smoothstep(58.,79.,distanceAlong)));
}
`;
export const SKY_RESPONSE = `
    if(uRoofExtent.w>0. && dist<216.){
      vec3 worldView=(vec4(vViewPosition,0.)*viewMatrix).xyz;
      vec3 worldNormal=normalize((vec4(vNormal,0.)*viewMatrix).xyz);
      vec3 samplePoint=cameraPosition-worldView;
      float nearScene=1.-smoothstep(123.,216.,dist);
      neighbourAO=localSky(samplePoint,worldNormal)*nearScene;
      if(glassM>.035 && openM<.5){
        vec3 V=normalize(worldView);
        float normalView=max(0.,dot(V,worldNormal));
        float grazing=pow(1.-normalView,4.);
        vec3 R=reflect(-V,worldNormal);
        float fine=1.-smoothstep(.032,.104,fwW.x+.25*fwW.y);
        vec4 facing=reflectedStreet(samplePoint,worldNormal,R,fine);
        float seen=facing.w*nearScene;
        float exterior=smoothstep(-.18,.68,R.y);
        // The indoor curtains and blinds are viewed through low-emissivity
        // glass. The reflection is added after the room, never over a frame.
        bool homePane=st==1.||st==2.||st==5.;
        if(homePane || surveyed){
          float coated=st==1.?mix(.15,.34,modern||surveyed?1.:.36):.115;
          vec3 pane=mix(vec3(.64,.792,.883),vec3(.72,.863,.876),fract(seed*18.76));
          float ir=home?mix(.394,.943,gh2):mix(.66,.86,gh2);
          glass*=mix(vec3(1.),pane,coated+.39)*ir;
          roomEmit*=.68;
          vec3 sky=mix(vec3(.077,.107,.131),vec3(.218,.339,.458),exterior);
          if(home){
            // Shared sky, measured obstruction and replacement coatings per unit.
            float tint=modern?.84:step(.713,infill)*.61;
            float cool=clamp(tint*.67+swatch*.04,0.,1.);
            sky*=mix(vec3(.968,1.,.962),vec3(.606,.965,1.218),cool);
            coated=mix(coated,coated*1.54,tint);
            float leaf=step(.36,fx)*step(fx,.64);
            glass*=mix(vec3(.955,.994,.98),vec3(.816,.957,1.),leaf*tint);
          }
          glass=mix(glass,sky,(1.-seen)*nearScene*(coated*.69+.24*grazing));
        }
        float coated=st==4.?.36:st==9.?.19:.27;
        float response=seen*mix(coated,.77,grazing);
        glass=mix(glass,facing.rgb*vec3(.78,.91,.992),response);
        roomEmit*=1.-response;
        reflectedBlock=seen*glassM;
      }
    }
`;
