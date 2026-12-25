import * as THREE from 'three';
import { makeLandscapeMaterials, mappedGround } from './landscapeMaterials';
import { openingShader, openingUniforms } from './groundOpenings';
import { groundIndex } from './ground';
import { tagPort, tagMod } from '../../../rendering/materials/portTags';

let base='/seoul-landscape/';
/** 미리보기 채널 (terrain-river, 2026-12-14): ?groundv=<이름> → /seoul-landscape-<이름>/ (ground.ts 와 같은 규칙). 그 폴더에 index.json 이 없으면 기본 /seoul-landscape/ */
const baseReady=(async()=>{try{const v=new URLSearchParams(location.search).get('groundv');if(v&&/^[a-z0-9-]{1,24}$/.test(v)){const p=`/seoul-landscape-${v}/`;const r=await fetch(p+'index.json');if(r.ok&&(r.headers.get('content-type')||'').includes('json'))base=p;}}catch{/* 주소 없음 (워커 등) */}})();
type Tile={ height:Int16Array; distance:Int8Array };
type Zone={ pending:Promise<void>; tiles:Map<number,Tile>; stamp:number };
async function binary(name:string) {
  await baseReady;
  const r=await fetch(base+name+'.bin');
  if(!r.ok)throw Error(name+' '+r.status);
  const b=await r.arrayBuffer(),u=new Uint8Array(b,0,2);
  if(u[0]!==31||u[1]!==139)return b;
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

// Height and mapped canopy cover are both sampled in the Seoul metric grid. A fixed grid
// around Yangjae cannot follow cameras outside that district, especially high on Bukhansan.
class Relief {
  private heights:Int16Array;
  private cover:Uint8Array;
  private lastX=Infinity;
  private lastZ=Infinity;
  private mesh:THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>;
  constructor(group:THREE.Group,buffer:ArrayBuffer){
    if(buffer.byteLength!==1100*1250*4)throw Error('Seoul relief size');
    this.heights=new Int16Array(buffer);this.cover=new Uint8Array(buffer);
    const material=new THREE.MeshBasicMaterial({vertexColors:true,fog:false,side:THREE.DoubleSide});
    material.onBeforeCompile=sh=>{
      sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vRelief;')
        .replace('#include <project_vertex>',`
          vRelief=position;
          vec3 delta=position-cameraPosition;
          float dist=length(delta);
          vec4 mvPosition=viewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*mvPosition;
          // Keep normal depth where an elevated camera can see the near face of a ridge.
          // Reserve the last part of the depth range for peaks beyond the camera far plane.
          gl_Position.z=min(gl_Position.z,gl_Position.w*(.999986+min(1.,dist/15700.)*.000012));
        `);
      sh.fragmentShader=sh.fragmentShader.replace('#include <common>',`#include <common>
        varying vec3 vRelief;
        float mottled(vec2 v){vec3 p=fract(v.xyx*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
      `).replace('#include <color_fragment>',`#include <color_fragment>
        float dist=distance(vRelief,cameraPosition);
        vec3 norm=normalize(cross(dFdx(vRelief),dFdy(vRelief)));
        float slope=abs(norm.y);
        float f=mottled(floor(vRelief.xz*.17))+mottled(floor(vRelief.xz*.43))-1.;
        float hill=smoothstep(25.,105.,vRelief.y);
        vec3 col=diffuseColor.rgb;
        float crag=max(smoothstep(440.,710.,vRelief.y),1.-smoothstep(.52,.83,slope));
        col=mix(col,vec3(.185,.18,.172),hill*crag*.90);
        col*=mix(.66,1.16,abs(dot(norm,normalize(vec3(-.47,.82,.33)))));
        col*=1.+(.12+.21*hill)*f;
        float haze=1.-exp(-max(0.,dist-310.)*.000193);
        diffuseColor.rgb=mix(col,vec3(.34,.415,.492),haze);
      `);
      openingShader(sh,true);
    };
    material.customProgramCacheKey=()=> 'seoulRelief4';
    tagPort(material,'relief');tagMod(material,'opening',openingUniforms());
    const geo=new THREE.BufferGeometry(),n=501;
    const faces=[];
    for(let j=0;j<n-1;j++)for(let i=0;i<n-1;i++){
      const a=j*n+i;faces.push(a,a+n,a+1,a+1,a+n,a+n+1);
    }
    geo.setIndex(faces);
    for(const a of ['position','color'])geo.setAttribute(a,new THREE.BufferAttribute(new Float32Array(n*n*3),3).setUsage(THREE.DynamicDrawUsage));
    this.mesh=new THREE.Mesh(geo,material);
    this.mesh.name='land-relief';this.mesh.frustumCulled=false;this.mesh.renderOrder=-80;
    this.mesh.visible=false;group.add(this.mesh);
  }
  private index(x:number,z:number){
    return Math.max(0,Math.min(1099,Math.floor((x+32000)/40)))+1100*Math.max(0,Math.min(1249,Math.floor((z+30000)/40)));
  }
  density(x:number,z:number){return this.cover[this.index(x,z)*4+2]/255;}
  elevation(x:number,z:number){return this.heights[this.index(x,z)*2]*.1;}
  update(x:number,z:number){
    const cx=Math.round(x/200)*200,cz=Math.round(z/200)*200;
    if(cx===this.lastX&&cz===this.lastZ)return;
    this.lastX=cx;this.lastZ=cz;
    const extent=this.elevation(x,z)>=95?1250:585;
    const p=this.mesh.geometry.getAttribute('position'),c=this.mesh.geometry.getAttribute('color');
    for(let j=0,k=0;j<=500;j++)for(let i=0;i<=500;i++,k++){
      const a=cx+(i-250)*40+20,b=cz+(j-250)*40+20;
      const d=Math.max(Math.abs(a-cx),Math.abs(b-cz));
      const t=this.index(a,b),h=this.heights[2*t]*.1,f=this.cover[4*t+2]/255,y=this.cover[4*t+3];
      const forest=Math.min(1,f*1.08),m=1-forest,water=y===255;
      const top=water?0:Math.min(15,y*.25)*forest;
      p.setXYZ(k,a,h+top-1-Math.max(0,1-d/extent)*(h>75?79:24),b);
      if(water)c.setXYZ(k,.058,.142,.154);
      else c.setXYZ(k,.197*m+.042*forest,.185*m+.095*forest,.164*m+.032*forest);
    }
    p.needsUpdate=true;c.needsUpdate=true;
    this.mesh.visible=true;
  }
  dispose(){this.mesh.removeFromParent();this.mesh.geometry.dispose();this.mesh.material.dispose();}
}


// Extend only the mountain DEM beyond the object streaming window. The inner rim has
// identical 5 m vertices to the active ground, so oblique views cannot see its back face.
type GroundSource={ensure:(x:number,z:number,u:number,v:number)=>Promise<unknown>;at:(x:number,z:number)=>number};
function mountainRim(cx:number,cz:number,radius:number,source:GroundSource,relief:Relief,
                     material:THREE.MeshStandardMaterial){
  const g=new THREE.Group(),range=1200,step=5,n=range*2/step+1;
  g.name='land-ridge';
  const pos=new Float32Array(n*n*3),canopy=new Float32Array(n*n*3);
  const triangles:number[]=[],inner=radius*200+100;
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const u=i*step-range,v=j*step-range,x=cx+u,z=cz+v,k=j*n+i;
    const d=Math.max(Math.abs(u),Math.abs(v));
    if(d<inner)continue;
    const h=source.at(x,z);
    const fade=Math.max(0,(d-920)/(range-920));
    pos[3*k]=x;pos[3*k+1]=h-.02-Math.min(.28,(d-inner)*.015)-fade*fade*82;
    pos[3*k+2]=z;canopy[3*k]=relief.density(x,z);
    if(i===n-1||j===n-1||Math.max(Math.abs(u+step/2),Math.abs(v+step/2))<inner)continue;
    triangles.push(k,k+n,k+1,k+1,k+n,k+n+1);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.BufferAttribute(canopy,3));
  geo.setIndex(triangles);geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,mappedGround(g,material,cx,cz,[]));
  mesh.frustumCulled=false;
  g.add(mesh);
  return {g,dispose(){
    g.removeFromParent();geo.dispose();mesh.material.dispose();
    for (const t of g.userData.extra.tex)t.dispose();
  }};
}

export class SeoulLandscape {
  readonly mats=makeLandscapeMaterials();
  private zones=new Map<number,Zone>();
  private relief?:Relief;
  private index?:Set<string>;
  private ready:Promise<void>;
  private active=0;
  private failed=0;
  private clock=0;
  private frame=0;
  private disposed=false;
  /** 새 땅 (ground index.json 에 baseHash 가 있음 = dtm2 v3 이후) — bed() 가 공개 땅을 씀 */
  private newGround=false;
  constructor(private group:THREE.Group,private terrain:boolean,private source:GroundSource,private radius:number){
    if(terrain)groundIndex().then((ix)=>{this.newGround=!!(ix as {baseHash?:string}|null)?.baseHash;}).catch(()=>{});
    this.active++;
    this.ready=Promise.all([
      baseReady.then(()=>fetch(base+'index.json')).then(r=>r.json()).then(names=>{this.index=new Set(names);}),
      terrain?binary('relief').then(b=>{if(!this.disposed)this.relief=new Relief(group,b);}):null
    ]).then(()=>{}).catch(e=>{this.failed++;console.warn(e);}).finally(()=>this.active--);
  }
  get busy(){return this.active>0;}
  status(){return {zones:this.zones.size,failures:this.failed,relief:!!this.relief,time:this.clock};}
  async ensure(x0:number,z0:number,x1:number,z1:number){
    await this.ready;
    if(this.disposed||!this.index)return;
    const tasks=[];
    for(let i=Math.floor((x0-10)/4000);i<=Math.floor((x1+10)/4000);i++)
      for(let j=Math.floor((z0-10)/4000);j<=Math.floor((z1+10)/4000);j++){
        const name=i+'_'+j,key=i+j*1024;
        if(!this.index.has(name))continue;
        let zone=this.zones.get(key);
        if(!zone){
          this.active++;
          const tiles=new Map<number,Tile>();
          const pending=binary(name).then(buf=>{
            const view=new DataView(buf),n=view.getUint32(4,true);
            if(view.getUint32(0,true)!==0x33305753||buf.byteLength!==8+n*120004)throw Error(name+' river format');
            for(let p=8;p<buf.byteLength;p+=120004){
              const a=view.getInt16(p,true),b=view.getInt16(p+2,true);
              tiles.set(a+1024*b,{height:new Int16Array(buf,p+4,40000),distance:new Int8Array(buf,p+80004,40000)});
            }
          }).catch(e=>{this.failed++;console.warn(e);}).finally(()=>this.active--);
          zone={pending,tiles,stamp:this.frame};this.zones.set(key,zone);
        }
        zone.stamp=this.frame;tasks.push(zone.pending);
      }
    await Promise.all(tasks);
  }
  private tile(x:number,z:number){
    const i=Math.floor(x/1000),j=Math.floor(z/1000);
    return this.zones.get((i>>2)+1024*(j>>2))?.tiles.get(i+1024*j);
  }
  distance(x:number,z:number){
    const a=Math.round(x/5),b=Math.round(z/5);
    const tile=this.tile(a*5,b*5);
    return tile?tile.distance[a-200*Math.floor(a/200)+200*(b-200*Math.floor(b/200))]*2.5:-1e3;
  }
  private level(a:number,b:number){
    const tile=this.tile(a*5,b*5);
    if(!tile)return NaN;
    const i=a-200*Math.floor(a/200)+200*(b-200*Math.floor(b/200));
    return tile.distance[i]<-15?NaN:tile.height[i]*.05;
  }
  water(x:number,z:number){
    if(!this.terrain)return 0;
    const a=Math.floor(x/5),b=Math.floor(z/5),u=x/5-a,v=z/5-b;
    return (1-v)*((1-u)*this.level(a,b)+u*this.level(a+1,b))+v*((1-u)*this.level(a,b+1)+u*this.level(a+1,b+1));
  }
  bed(x:number,z:number){
    if(!this.terrain||this.distance(x,z)<0)return undefined;
    // 물길 칸 바닥 = 공개 땅 — 새 땅(index.json 에 baseHash, dtm2 v3) 일 때만. 새 땅에는 물길이 이미 들어 있고, 옛 '수면 − 1.4' 는 땅 그물보다 최대 3 m 낮아 판이 뚫림.
    //  v2 땅(baseHash 없음, 강 안 높이 격자에 다리 상판 반사) 은 옛 규칙 그대로 (terrain-river 2026-12-14)
    if(this.newGround){const g=this.source.at(x,z);if(Number.isFinite(g))return g;}
    const v=this.water(x,z);
    return Number.isFinite(v)?v-1.4:undefined;
  }
  density(x:number,z:number){return this.relief?.density(x,z)??0;}
  private ridge?:ReturnType<typeof mountainRim>;
  private requested='';
  private updateRim(x:number,z:number){
    if(!this.relief)return;
    const cx=Math.floor(x/200)*200+100,cz=Math.floor(z/200)*200+100;
    const key=cx+','+cz;
    if(this.requested===key)return;
    this.requested=key;
    this.ridge?.dispose();this.ridge=undefined;
    if(this.relief.elevation(x,z)<95)return;
    this.active++;
    this.source.ensure(cx-1205,cz-1205,cx+1205,cz+1205).then(()=>{
      if(this.disposed||key!==this.requested||!this.relief)return;
      this.ridge=mountainRim(cx,cz,this.radius,this.source,this.relief,this.mats.earth);
      this.group.add(this.ridge.g);
    }).catch(e=>{this.failed++;console.warn(e);}).finally(()=>this.active--);
  }
  update(dt:number,x:number,z:number){
    this.frame++;
    this.clock+=Math.min(.1,dt);this.mats.time.value=this.clock;
    this.relief?.update(x,z);
    this.updateRim(x,z);
    if(this.zones.size>12)for(const [key,q] of this.zones){
      const j=Math.round(key/1024),i=key-j*1024;
      if(this.frame-q.stamp>25 && Math.max(Math.abs(i-Math.floor(x/4000)),Math.abs(j-Math.floor(z/4000)))>1)
        this.zones.delete(key);
    }
  }
  dispose(){
    this.disposed=true;
    this.ridge?.dispose();this.relief?.dispose();this.zones.clear();
    for(const m of Object.values(this.mats))if(m instanceof THREE.Material)m.dispose();
    this.mats.rock.dispose();
  }
}
