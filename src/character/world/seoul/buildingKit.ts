// 한 칸의 모든 디테일을 하나의 InstancedMesh로 그린다. 색상, 간판 UV, 거리만 인스턴스마다 다르다.
import * as THREE from 'three';
import { APARTMENT, atFace, inside, shopBays, slotBay, type BuildingFace, type Footprint, type Front, type FrontageIndex } from './buildingFaces';
import { FACADE, type FacadeChoice, type AtlasItem } from './facade';
import { BAM, MAPLE, mapleBays, mapleServiceFace } from './apartmentSurvey';
import { lowFrames, hasPiloti } from './residenceSection';
import { residentialEntrances, residentialFrames, type HomeKit } from './residenceTrim';
import { resolveEstateTrim } from './resolvedEstatesFacade';

type Site = {
  pts: number[]; fc: FacadeChoice; plan: Footprint; base: number; top: number;
  flat: boolean; levels: number; year: number;
};
type Blocked = (x: number, z: number, pad: number) => boolean;
type Range = { start: number; end: number; x: number; z: number; y: number; radius: number; dist: number };
const dark = 0x313940, steel = 0x7e888d, light = 0xd4d5cf, concrete = 0xb3b2ab, glass = 0x416375;
const matrix = new THREE.Matrix4();
const clamp = THREE.MathUtils.clamp;
const cache = new Map<number, THREE.Color>();
const swatch = (c: number) => {
  let v = cache.get(c);
  if (!v) { v = new THREE.Color(c); cache.set(c, v); }
  return v;
};

// +X는 보는 사람의 오른쪽, +Z는 바깥. 간판은 정면 하나만, 돌출 간판은 서로 떨어진 양면에 바르게 인쇄한다.
function finish(tex?: THREE.Texture) {
  const mat = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: 0.66, metalness: 0.14, map: tex ?? null});
    mat.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aPanel; varying float vPanel; varying vec2 vKit;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          float id = abs(aPanel)-1.-(aPanel < -100. ? 100. : 0.);
          vPanel = 0.; vKit = uv;
          bool front = normal.z > 0.9;
          bool blade = aPanel < 0. && normal.z < -0.9;
          if ((front && aPanel == 90.) || (normal.y > .9 && aPanel > 90.)) vPanel = aPanel;
          #ifdef USE_MAP
          if (id >= 0. && id < 64. && (front || blade)) {
            vPanel = 1.;
            vec2 uv0 = uv;
            if (aPanel < 0. && aPanel > -100.) uv0 = vec2(uv.y, 1.-uv.x);
            vMapUv = (vec2(mod(id,4.),15.-floor(id/4.)) + mix(vec2(0.006,0.025),vec2(.994,.975),uv0)) / vec2(4.,16.);
          }
          #endif`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPanel; varying vec2 vKit;')
        .replace('#include <map_fragment>', `vec3 ink = vec3(0.);
          #ifdef USE_MAP
            if(vPanel == 1.) ink = texture2D(map, vMapUv).rgb;
          #endif
        `)
        .replace('#include <color_fragment>', '#include <color_fragment>\n if (vPanel == 1.) diffuseColor.rgb = ink;\n' + `
          if (vPanel == 90. || vPanel == 92.) {
            vec2 q = vPanel == 90. ? (vKit - vec2(.352,.5))*vec2(1.62,1.) : (vKit - .5)*vec2(1.19,1.);
            float r = length(q);
            float grate = .23 + .42 * smoothstep(.33,.45,abs(fract(r*20.)-.5));
            if(r<.413) diffuseColor.rgb *= r<.076 ? vec3(.42) : vec3(grate)*.48;
            if(vPanel == 90. && vKit.x>.69 && vKit.x<.91 && vKit.y>.65 && vKit.y<.73) diffuseColor.rgb *= vec3(.1,.32,.49);
          }
        `)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += ink * .10;');
    };
    mat.customProgramCacheKey = () => 'seoulBuildingTrim3';
  return mat;
}

export class BuildingBatch {
  private last = new THREE.Vector3(Infinity,Infinity,Infinity);
  private mask: Uint8Array;
  constructor(readonly mesh: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>,
    private ranges: Range[], private data: Float32Array) {
    this.mask = new Uint8Array(ranges.length);
  }
  update(p: THREE.Vector3) {
    if (this.last.distanceToSquared(p) < 9) return;
    this.last.copy(p);
    let dirty = false;
    for (let i=0; i<this.ranges.length; i++) {
      const r = this.ranges[i], max = r.dist + r.radius + this.mask[i]*6;
      const on = +((p.x-r.x)**2+(p.y-r.y)**2+(p.z-r.z)**2 < max*max);
      if (on !== this.mask[i]) { dirty=true; this.mask[i]=on; }
    }
    if (!dirty) return;
    const m = this.mesh, panel = m.geometry.getAttribute('aPanel') as THREE.InstancedBufferAttribute;
    const col = m.instanceColor!, mat = m.instanceMatrix, d = this.data;
    let n = 0;
    for (let i=0; i<this.ranges.length; i++) {
      if (!this.mask[i]) continue;
      const r = this.ranges[i];
      for (let k=r.start; k<r.end; k+=20) {
        for (let j=0;j<16;j++) mat.array[n*16+j] = d[k+j];
        col.setXYZ(n,d[k+16],d[k+17],d[k+18]); panel.setX(n,d[k+19]); n++;
      }
    }
    m.count = n; m.visible = n>0;
    if (n) for (const a of [mat,col,panel]) { a.clearUpdateRanges(); a.addUpdateRange(0,n*a.itemSize); a.needsUpdate=true; }
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose(); this.mesh.geometry.dispose(); this.mesh.material.dispose();
    // 텍스처는 칸 외벽과 공유. dropGroup의 own에서 한 번만 반납.
  }
}

function isLounge(f:BuildingFace) {
  return f.paint!==undefined && f.paint<=-81 && f.paint>=-88;
}

export class BuildingKit {
  private data: number[] = [];
  private ranges: Range[] = [];
  private stats: Record<string,number> = {};
  constructor(private index: FrontageIndex, private blocked: Blocked, private ground: (x:number,z:number)=>number, private items: AtlasItem[]) {}
  private mark(k:string) { this.stats[k] = (this.stats[k] ?? 0)+1; }
  private range(start:number, f: BuildingFace, y:number, dist:number, height=0) {
    if (this.data.length===start) return;
    const p = atFace(f,f.length*.5,0);
    this.ranges.push({start,end:this.data.length,...p,y,radius:Math.hypot(f.length,height)*.5,dist});
  }
  private box(f:BuildingFace,u:number,y:number,d:number,w:number,h:number,depth:number,color:number,slot=0,tilt=0,roll=0) {
    const x=f.x+u*f.ux+d*f.nx, z=f.z+u*f.uz+d*f.nz;
    const c=Math.cos(tilt),s=Math.sin(tilt);
    // Roll in the wall plane first. Positive roll climbs along the face's u.
    if(roll){
      const a=Math.cos(roll),b=Math.sin(roll);
      matrix.set((-f.ux*a-f.nx*s*b)*w,(-f.ux*b+f.nx*s*a)*h,f.nx*depth*c,x,
        -w*b*c,h*a*c,-depth*s,y,(-f.uz*a-f.nz*s*b)*w,(-f.uz*b+f.nz*s*a)*h,f.nz*depth*c,z,0,0,0,1);
    } else matrix.set(-f.ux*w, f.nx*h*s, f.nx*depth*c, x,
      0,h*c,-depth*s,y, -f.uz*w,f.nz*h*s,f.nz*depth*c,z, 0,0,0,1);
    const rgb=swatch(color);
    this.data.push(...matrix.elements,rgb.r,rgb.g,rgb.b,slot);
  }
  private clear(f:BuildingFace,u:number,depth:number,width:number) {
    const n=Math.max(1,Math.ceil(width/1.1));
    for(let i=0;i<=n;i++) {
      const p=atFace(f,u+width*(i/n-.5),depth);
      if(this.index.occupied(p.x,p.z)||this.blocked(p.x,p.z,.50))return false;
    }
    return true;
  }
  private shop(b:Site,front:Front) {
    const f=b.plan.faces[front.face], n=shopBays(f.length), cw=f.length/n;
    const sgh=shopHeight(b.fc.fac,b.top-b.base);
    const y=b.base, seed=b.fc.fac[3], frame=seed<.32?0x4c5050:seed<.66?0x262d33:0x897862;
    const start=this.data.length, sh=sgh*.22, sy=y+sgh*.83, gTop=y+sgh*.69;
    for(let i=0;i<n;i++) {
      const u=cw*(i+.5), span=Math.min(cw-.12,8.5);
      if(!this.clear(f,u,.23,span))continue;
      const p=atFace(f,u,.11), bottom=Math.max(y+.04,this.ground(p.x,p.z));
      if(gTop-bottom<1.95)continue;
      const foot=Math.min(y,bottom-.15,this.ground(p.x,p.z)-.2);
      const post=(a:number,w:number)=>this.box(f,a,(foot+gTop)*.5,.05,w,gTop-foot,.125,frame);
      for(const s of [-1,1])post(u+s*cw*.466,.095);
      post(u,.065);
      this.box(f,u,gTop,.07,.94*cw,.11,.16,frame);
      this.box(f,u,y+.42,.07,.94*cw,.10,.16,steel);
      let k=-1;
      for(let j=0;j<front.count;j++) if(slotBay(n,front.count,j)===i) k=front.first+j;
      // 등록 가게가 없으면 매장 유리와 섀시만 둔다.
      if(k<0)continue;
      this.mark('shops');
      // 1.05 m 문짝, 스테인리스 손잡이, 상인방
      const door=u+Math.min(1.1,cw*.41);
      post(door,.075);
      this.box(f,(u+door)*.5,Math.min(gTop-.1,bottom+2.14),.075,door-u,.08,.1,frame);
      this.box(f,door-.14,bottom+1.18,.109,.035,.56,.064,light);
      const w=Math.min(span*.96,sh*5.35);
      this.box(f,u,sy,.07,w+.10,sh+.09,.18,frame);
      this.box(f,u,sy,.165,w,sh,.053,steel,k+1);
      // 유지 보수용 출입 공간 확보. 경사지에서 보행 높이가 부족하면 돌출부를 만들지 않는다.
      if(sgh*.7+y-bottom<2.51 || !this.clear(f,u,1.04,span))continue;
      if (cw>3.6 && sgh>3.8) {
        const item=this.items[k];
        const vertical=item?.type==='sign'?item.blade:undefined;
        const edge=u-cw*.42,cy=sy+.16,ph=vertical==null?.41:1.29,pw=vertical==null?.93:.62;
        const blade:BuildingFace={...f,...atFace(f,edge,.61),ux:f.nx,uz:f.nz,nx:-f.ux,nz:-f.uz};
        for(const s of [-1,1])this.box(f,edge,cy+s*ph*.34,.15,.044,.052,.32,dark);
        this.box(blade,0,cy,0,pw+.06,ph+.08,.145,frame);
        this.box(blade,0,cy,0,pw,ph,.159,steel,vertical==null?-101-k:-vertical-1);
        this.mark('blades');
      }
    }
    this.range(start,f,sy,86);
  }
  private upper(b:Site,f:BuildingFace,isShop:boolean) {
    const [style,fh,bw,seed]=b.fc.fac, height=b.top-b.base, n=Math.max(1,Math.round(f.length/bw));
    // Measured spans have piers and footings checked against obstacle and
    // pavement polygons independently of clear space along the host wall.
    const gate4=f.paint===-36 && f.length>9.01 && f.length<9.16 &&
      f.x> -4880 && f.x< -4710 && f.z> -10823 && f.z< -10620;
    const gate3=f.paint===-22 && Math.abs(f.x+4932.5)<.06 && Math.abs(f.z+10806.65)<.06 && Math.abs(f.length-10.535)<.024;
    const span=gate3||f.paint===-137||f.paint===-81||f.paint===-83||f.paint===-84||f.paint===-88||gate4;
    if((!span && ((!f.clear&&!f.residence?.entries.length)||n>96)) || height<2.9 || f.length<3.2)return;
    if(f.residence){
      let offset=this.data.length;
      const kit:HomeKit={
        ground:this.ground,
        mark:k=>this.mark(k),
        box:(u,y,d,w,h,z,c,tilt=0)=>this.box(f,u,y,d,w,h,z,c,0,tilt),
        clear:(u,d,w)=>this.clear(f,u,d,w),
        part:(y,dist,h)=>{this.range(offset,f,y,dist,h);offset=this.data.length;},
      };
      if(!isShop)residentialEntrances(f,b.base,fh,style===FACADE.APT,kit);
      if(!f.clear)return;
      if(style===FACADE.VILLA||style===FACADE.HOUSE){
        const villa=style===FACADE.VILLA;
        lowFrames(f,b.base,height,fh,villa,isShop,villa&&hasPiloti(seed,f.residence.period,height),kit);
      }
      if(style===FACADE.APT){
        if(f.length>=3.2&&this.clear(f,f.length*.5,.22,f.length-.25)){
          residentialFrames(f,b.base,height,fh,isShop,kit);
        }
        return;
      }
    }
    if(height<3 || f.length<4)return;
    const cw=f.length/n, mid=f.length/2, start=this.data.length, base=b.base;
    const primary=f===b.plan.faces[b.plan.primary];
    if(!span&&!this.clear(f,mid,.22,f.length-.25))return;
    if(resolveEstateTrim(f,base,height,fh,(u,y,d,w,h,z,c,tilt,roll,yaw)=>{
      // On a skew span, u,d are specified in the rotated coordinates.
      const sn=yaw?Math.sin(yaw):0,cs=yaw?Math.cos(yaw):1;
      const g=yaw?{...f,ux:f.ux*cs+f.nx*sn,uz:f.uz*cs+f.nz*sn,
        nx:f.nx*cs-f.ux*sn,nz:f.nz*cs-f.uz*sn}:f;
      this.box(g,u,y,d,w,h,z,c,0,tilt,roll);
    },this.ground)){
      this.range(start,f,base+height*.5,(f.paint===-74||f.paint===-48||f.paint===-137||isLounge(f)||gate4||gate3)?360:128,height);
      return;
    }
    if(f.paint!==undefined && f.paint<=-120 && f.paint>=-139)return;
    if(style===FACADE.OFFICE) {
      const stone=(seed*11)%1<.35, color=stone?concrete:seed>.42?0x6e797e:0x44515b;
      const lo=base+5,hi=b.top-.72;
      if(hi>lo) {
        for(let i=1;i<n;i++) this.box(f,i*cw,(hi+lo)/2,.058,stone?.21:i%4?.071:.14,hi-lo,.14,color);
        for(let i=2;i*fh<height-.6;i++) this.box(f,mid,base+i*fh+.04,.084,f.length-.06,.103,.197,steel);
        this.box(f,mid,hi,.1,f.length,.24,.22,color);
      }
      if(!isShop) {
        for(let i=1;i<n;i++) this.box(f,i*cw,base+2.44,.07,.11,4.88,.168,dark);
        if(primary && this.clear(f,mid,1.12,Math.min(7,f.length-.5))) {
          this.box(f,mid,base+3.65,.6,Math.min(7,f.length-.5),.14,1.24,dark);
          for(const s of [-1,1])this.box(f,mid+s*1.35,base+1.86,.135,.21,3.72,.29,steel);
        }
      }
      this.mark('offices');
    } else if(style===FACADE.APT && height>5.5) {
      if(f.paint !== undefined) {
        if(f.paint<=MAPLE.GLASS_END) {
          if (f.paint===MAPLE.RETURN) {
            if(!mapleServiceFace(f))return;
            // 139. In-plane centres from two calibrated bearings, in metres
            // from the first vertex. Reveal depth and upper repeats inferred.
            const jamb=0x646561,seal=0x302f2b,glazing=0x393f42;
            const win=(u:number,y:number,w:number,h:number)=>{
              this.box(f,u,y,.032,w+.17,h+.15,.063,seal);
              this.box(f,u,y,.068,w-.083,h-.05,.014,glazing);
              for(const side of [-1,1]){
                this.box(f,u+side*w/2,y,.104,.063,h+.056,.185,jamb);
                this.box(f,u,y+side*h/2,.112,w+.17,.051,.208,jamb);
              }
              this.box(f,u,y-h*.20,.091,w,.032,.045,0x858681);
              this.box(f,u,y-h*.5-.045,.136,w+.21,.064,.221,0x92938e);
            };
            // The two lower openings appear in both level views. The wider
            // recessed stack only reappears above the blank second storey.
            const top=Math.min(6.73*fh,height-.15);
            for(const [a,z,c] of [[.008,8.53,0x97999b],[8.53,11.87,0x797d80],
              [11.87,13.91,0x6b6f72],[13.91,f.length-.008,0x85888b]]){
              this.box(f,(a+z)/2,base+top/2,.009,z-a,top,.021,c);
              const divisions=Math.max(1,Math.round((z-a)/1.23));
              for(let j=1;j<divisions;j++)
                this.box(f,a+(z-a)*j/divisions,base+top/2,.023,.011,top,.009,0x575b5e);
            }
            win(12.948,base+2.58,1.21,1.42);
            for(let i=0;i<26;i++){
              const h=base+4.48+i*fh;
              if(h+.85>b.top)break;
              win(9.78,h,1.064,1.40);
              if(i>0 && i<6)win(12.948,h,1.45,1.55);
              if(i>6)continue;
              for(let j=0;j<3;j++)this.box(f,f.length/2,base+(i+j/3)*fh,.023,f.length-.026,.014,.009,0x585c60);
            }
            for(const u of [8.53,11.87,13.91])
              this.box(f,u,base+top*.5,.083,.167,top,.17,0x777b7d);
            this.range(start,f,(base+b.top)/2,138,height);
            this.mark('mapleService');
            return;
          }
          const end=f.paint===MAPLE.GLASS_END || f.paint===MAPLE.PALE_END;
          const dark=f.paint===MAPLE.GLASS_END;
          const bottom=base+(end&&!dark?6.75:1.94)*fh, high=b.top-.52;
          const edge=f.paint===MAPLE.GLASS_CORNER;
          if(f.paint<=MAPLE.WALK_FRONT){
            const bays=mapleBays(f.paint,n),step=f.length/bays;
            const post=f.paint===MAPLE.WALK_GOLD?0xc19659:0x92908e;
            for(let j=0;j<=bays;j++){
              const u=Math.max(.103,Math.min(f.length-.103,j*step));
              this.box(f,u,base+1.89,.15,.22,4.09,.342,post);
              this.box(f,u,base+height*.46,.062,.122,height*.912,.163,post);
              if(j===bays)break;
              this.box(f,u+step*.48,base+1.80,.054,.092,3.51,.113,0x5b6266);
            }
            this.box(f,mid,base+3.88,.169,f.length-.05,.33,.391,post);
            for(let j=2;j*fh<height-.62;j++)
              this.box(f,mid,base+fh*j-.055,.067,f.length-.066,.125,.154,j<7?0x82807b:0xcacbca);
            this.mark('mapleFrames');
            this.range(start,f,(base+b.top)/2,128,height);
            return;
          }
          const yard=f.paint===MAPLE.COURT||f.paint<=MAPLE.COURT_CORNER;
          const color=dark?0x53636b:yard?0x79777a:0xd8dbdc;
          if(high<=bottom) return;
          const count=end?Math.round(f.length/(dark?1.34:1.04)):mapleBays(f.paint,n);
          for(let j=1;j<count;j++){
            if(!dark && end && j>count*.32 && j<count*.65)continue;
            const d=yard?.018:end?(dark?.035:.051):.098;
            const w=yard?.038:end?(dark?.058:.17):.164;
            const tint=edge&&j<=4?0x607482:color;
            this.box(f,j*f.length/count,(bottom+high)*.5,d,w,high-bottom,2*d+.013,tint);
          }
          if(f.paint!==MAPLE.PALE_END && !yard)for(let j=2;j*fh<height-.8;j++)
            this.box(f,mid,base+j*fh,.042,f.length-.02,dark?.068:.133,.105,edge?0x76828b:color);
          if(edge||f.paint===MAPLE.COURT_CORNER||f.paint===MAPLE.COURT_CENTER){
            for(let j=0;j<=count;j++){
              const u=(j+.02)*f.length/(count+.04);
              this.box(f,u,base+1.9,.134,.31,3.8,.292,0x989695);
            }
            this.box(f,mid,base+3.91,.135,f.length-.025,.27,.303,0x969593);
          }
          this.range(start,f,(base+b.top)/2,138,height);
          this.mark('mapleFrames');
          return;
        }
        // 밤고개로 세 면의 가로 띠와 창틀. 위치는 facade.ts의 실측 면과 같은 좌표로 쓴다.
        const west=f.paint===BAM.WEST || f.paint===BAM.PARTIAL, north=f.paint===BAM.NORTH;
        const floors=Math.floor(height/fh);
        for(let floor=2;floor<floors;floor++) {
          const y=base+floor*fh;
          if (f.paint===BAM.LH_WEST || f.paint===BAM.LH_SOUTH) {
            if(f.paint===BAM.LH_SOUTH)
              this.box(f,mid,y+.28*fh,.039,f.length-.025,.06*fh,.102,0xd2d3cf);
            continue;
          }
          this.box(f,mid,y+.082*fh,.026,f.length-.02,.162*fh,.079,0xe7e8e5);
          if(f.paint===BAM.CORNER)continue;
          if(west) {
            this.box(f,.187*f.length,y+.391*fh,.037,.185*f.length,.066,.102,0x4e5253);
            continue;
          }
          for(let i=0;i<8;i++) {
            const mirror=north && i>=4;
            const bay=north?f.length/10:f.length/8;
            const first=mirror?i-4:i;
            const loc=(first+.321)*bay;
            const center=mirror?loc:f.length-loc;
            for(const s of [-1,1]) this.box(f,center+s*.246*bay,y+.57*fh,.03,.074,.74*fh,.094,0x535154);
          }
        }
        this.range(start,f,(base+b.top)/2,126,height);
        this.mark('surveyedFacades');
        return;
      }
      if (f.apartment === APARTMENT.END || f.apartment === APARTMENT.RETURN) return;
      // 판상형의 발코니 돌출은 수치지도에 포함된다. 경계에서 창턱 깊이만 추가한다.
      const rear = f.apartment === APARTMENT.REAR;
      const old = bw < 3.5, skin = old ? 0xd7d2c6 : 0xdce0de;
      const startFloor = isShop ? Math.ceil(4.5/fh) : 0;
      const floors = Math.min(90,Math.floor((height+.002)/fh));
      const bottom = base + startFloor*fh, cap = base + floors*fh;
      if (cap <= bottom || !this.clear(f,mid,.32,f.length-.10)) return;
      // 격벽의 모서리와 깊은 쪽 면. 코어나 필로티를 무작위로 추가하지 않는다.
      for (let i=0;i<=n;i++) {
        const end = i===0 || i===n;
        const width = rear ? .28 : (end || i%2===0 ? .34 : .13);
        const u = end ? (i===0 ? .5*width : f.length-.5*width) : i*cw;
        const d = rear ? .115 : width > .25 ? .252 : .157;
        this.box(f,u,(bottom+cap)/2,d*.5-.012,width,cap-bottom,d,skin);
      }
      const sill = rear ? fh*.34 : old ? fh*.315 : fh*.15;
      const depth = rear ? .155 : .285;
      for(let i=startFloor; i<floors; i++) {
        const y = base+i*fh;
        // 슬래브, 하부 물끊기와 창턱을 분리해 하단에 실제 투영 깊이를 준다.
        this.box(f,mid,y+.098,.5*depth-.01,f.length-.024,.167,depth,skin);
        this.box(f,mid,y+.034,depth-.018,f.length-.03,.038,.034,0x747c7d);
        if(!rear) this.box(f,mid,y+sill-.027,.083,f.length-.08,.071,.19,0xb3bab9);
      }
      this.mark('apartmentFrames');
      // 작은 창호 단면만 가까이 그린다. 원거리의 스크린 급변을 줄이도록 셰이더와 좌표가 일치한다.
      this.range(start,f,(bottom+cap)*.5,145,cap-bottom);
      const detail=this.data.length, head=fh-(rear?.40:.245);
      if (head>sill+.38) for (let i=startFloor; i<floors; i++) {
        const y = base+i*fh;
        for(let j=0; j<n; j++) {
          const left = rear ? .34 : j%2===0 ? .2 : .09;
          const right = rear ? .34 : j===n-1 || j%2===1 ? .2 : .09;
          const w=cw-left-right, u=j*cw+left+w*.5;
          if(w<1.12)continue;
          if(!rear && !old)this.box(f,u,y+1.013,.034,w,.063,.081,0xa6abaa);
          const half=rear ? 0 : .256*w;
          this.box(f,u-half,y+(sill+head)*.5,.039,.049,head-sill,.093,0xb0b5b4);
          if(!rear)this.box(f,u+half,y+(sill+head)*.5,.039,.049,head-sill,.093,0xb0b5b4);
        }
      }
      this.range(detail,f,(bottom+cap)*.5,46,cap-bottom);
      return;
    } else if(style===FACADE.SHOP||style===FACADE.HOUSE||style===FACADE.VILLA) {
      const shop=style===FACADE.SHOP, villa=style===FACADE.VILLA;
      const first=shop?4.2:fh, floors=Math.min(8, Math.floor((height-first+.15)/fh));
      const trim=b.year && b.year<1998?0x70635c:0xd5d7d5;
      const entryCuts=(u:number,r:number,y:number)=>f.residence?.entries.some(e=>
        Math.abs(e.u-u)<r+1.01 && y<e.rise+2.66);
      if(!isShop && villa && (f.residence?hasPiloti(seed,f.residence.period,height):(seed*5)%1<.75)) {
        for(let i=1;i<n;i++)if(!entryCuts(i*cw,.2,0))this.box(f,i*cw,base+fh*.46,.102,.39,.92*fh,.253,concrete);
        let start=.04;
        const beam=(to:number)=>{
          if(to-start>.04)this.box(f,(start+to)*.5,base+fh*.9,.102,to-start,.19,.27,concrete);
        };
        for(const e of f.residence?.entries??[])if(e.rise+2.63>fh*.9){
          beam(e.u-.935);start=e.u+.935;
        }
        beam(f.length-.04);
        this.mark('pilotis');
      }
      if(primary && !isShop && !shop && !f.residence && f.length>=5 && (!villa || (seed*5)%1>=.75)) {
        // 3단 현관 계단을 차도·승차대·이웃집과 겹치지 않는 평탄한 곳에만 둔다.
        const u=(Math.floor((seed*3%1)*n)+.5)*cw, p=atFace(f,u,.8), y=this.ground(p.x,p.z);
        if(Math.abs(y-base)<.3 && this.clear(f,u,.94,1.38) && this.clear(f,u,.53,1.38)){
          for(let i=0;i<3;i++) this.box(f,u,y-.12+i*.075,.465-i*.15,1.33,.52+i*.15,.96-i*.3,concrete);
          this.box(f,u,y+1.42,.036,1.12,2.08,.10,dark);
          this.box(f,u,y+1.68,.098,.85,1.18,.041,glass);
          this.box(f,u+.38,y+1.31,.139,.04,.36,.07,light);
          this.box(f,u,y+2.49,.44,1.6,.12,.92,steel);
          this.mark('stairs');
        }
      }
      for(let i=0;i<floors;i++) {
        const y=base+first+i*fh;
        if(shop) {
          this.box(f,mid,y+.055,.058,f.length-.05,.14,.148,steel);
          if(f.length>7)for(let j=1;j<n;j++)this.box(f,j*cw,y+.5*fh,.036,.115,fh,.1,steel);
        } else if(!f.residence&&(villa || primary)) {
          for(let j=0;j<n;j++)if(!entryCuts((j+.5)*cw,.33*cw,y+.28*fh-base-.06))
            this.box(f,(j+.5)*cw,y+.28*fh,.043,.66*cw,.105,.138,trim);
        }
        if((villa||shop) && (primary || f.length>7) && (seed*43+i*.71)%1<.65) {
          const j=Math.floor((seed*137+i*.37)%1*n),u=(j+.47)*cw;
          if(cw>2 && !entryCuts(u,.49,y+.16*fh-.32-base) && this.clear(f,u,.44,.98)) {
            this.box(f,u,y+.16*fh,.177,.84,.51,.39,light,90);
            this.box(f,u,y+.16*fh-.282,.201,.91,.062,.45,steel);
            this.mark('ac');
          }
        }
      }
    }
    this.range(start,f,(base+b.top)/2,style===FACADE.OFFICE?136:67,height);
  }
  private roof(b:Site) {
    const {plan,top:y,levels}=b, [type,,,seed]=b.fc.fac;
    if(!b.flat || plan.area<46 || levels<2 || !plan.faces.length || plan.faces.length>120)return;
    if(plan.faces.some(f=>isLounge(f)||f.paint!==undefined&&f.paint>=-38&&f.paint<=-35))return;
    const office=type===FACADE.OFFICE, apt=type===FACADE.APT;
    const f=plan.faces.reduce((a,c)=>a.length>c.length?a:c);
    if(f.length<3)return;
    const start=this.data.length;
    const cap=office?.88:apt?.71:.47;
    for(const a of plan.faces) {
      if(a.length<.42)continue;
      // 난간은 윤곽 안쪽. 틈이 좁은 꺾임에서는 생략.
      const p=atFace(a,a.length*.5,-.12);
      if(!inside(b.pts,p.x,p.z))continue;
      this.box(a,a.length*.5,y+cap*.5-.03,-.091,a.length-.03,cap+.06,.164,office?steel:concrete);
      this.box(a,a.length*.5,y+cap,-.095,a.length,.075,.187,office?dark:light);
    }
    this.mark('parapets');
    // 긴 변을 기준축으로 돌려 2차원 내부 여유 공간을 구한다. 오목한 홈까지 검사.
    const rim=plan.faces.map(q=>({u:(q.x-f.x)*f.ux+(q.z-f.z)*f.uz,d:(q.x-f.x)*f.nx+(q.z-f.z)*f.nz}));
    const us=rim.map(p=>p.u), ds=rim.map(p=>p.d);
    const u0=Math.min(...us),u1=Math.max(...us),d0=Math.min(...ds),d1=Math.max(...ds);
    const U=u1-u0,D=d1-d0, area=plan.area;
    const taken:Rect[]=[];
    const place=(w:number,h:number,side=0)=>{
      if(U<w+1 || D<h+1)return null;
      for(const [a,c] of (side ? outerSpots : centerSpots)){
        const u=u0+U*a,d=d0+D*c,r={u,d,w:w*.5+.42,h:h*.5+.42};
        if(taken.some(o=>Math.abs(o.u-u)<o.w+r.w && Math.abs(o.d-d)<o.h+r.h))continue;
        const p=atFace(f,u,d);
        if(!inside(b.pts,p.x,p.z)||!fits(rim,r))continue;
        taken.push(r);return {u,d};
      }
      return null;
    };
    // 외부에서 안 보이는 옥탑·기계실은 inferred. 항공사진에 없는 H 표식과 패널은 만들지 않는다.
    const machine=office || apt || levels>=4 || (seed<.65 && area>85);
    if(machine){
      const w=office?clamp(U*.39,4,15):apt?4.2:3.1, h=office?clamp(D*.34,3.6,10):3;
      const p=place(w,h);
      if(p) {
        const {u,d}=p, ht=office?3.6:apt?3:2.17;
        this.box(f,u,y+ht/2,d,w,ht,h,office?steel:concrete);
        this.box(f,u,y+ht,d,w+.23,.17,h+.23,office?dark:light);
        this.box(f,u,y+.97,d+h/2,w*.27,1.94,.075,dark);
        if(office||apt)for(let i=0;i<4;i++)this.box(f,u,y+ht-.34-i*.17,d,w+.09,.068,h+.09,dark);
        this.mark('penthouses');
      }
    }
    if(office||type===FACADE.SHOP){
      const count=Math.min(5,1+Math.floor(area/460)+Math.floor(levels/16));
      for(let i=0;i<count;i++) {
        const p=place(2.6,2.2,1);if(!p)break;
        this.box(f,p.u,y+.14,p.d,2.54,.28,2.16,dark);
        this.box(f,p.u,y+.87,p.d,2.44,1.34,2.05,steel);
        for(let j=0;j<3;j++)this.box(f,p.u,y+.53+j*.25,p.d,2.49,.085,2.09,dark);
        this.box(f,p.u,y+1.57,p.d,2.6,.15,2.2,light,92);
        this.mark('coolers');
      }
    }
    this.range(start,{...f,...atFace(f,u0,(d0+d1)/2),length:U},y,office||apt?190:126,D);
  }
  add(b:Site) {
    if(b.top-b.base<2.6 || !b.plan.faces.length)return;
    if(b.plan.faces.some(({paint})=>paint!==undefined && paint<=-126 && paint>=-139)){
      // Surveyed podiums and houses have their own wall and roof treatment.
      for(const f of b.plan.faces)this.upper(b,f,false);
      return;
    }
    if((b.fc.fac[0]===FACADE.GENERIC || b.fc.fac[0]===FACADE.SCHOOL) && !b.plan.faces.some(f=>f.paint===-62 || f.paint===-48 || isLounge(f))){
      if(b.plan.front)this.shop(b,b.plan.front);
      this.roof(b);
      return;
    }
    if(b.plan.front)this.shop(b,b.plan.front);
    if(b.plan.corner?.count)this.shop(b,b.plan.corner);
    for(const [i,f] of b.plan.faces.entries())this.upper(b,f,b.plan.front?.face===i || b.plan.corner?.face===i);
    this.roof(b);
  }
  build(tex?:THREE.Texture) {
    if(!this.data.length)return;
    const n=this.data.length/20, geo=new THREE.BoxGeometry();
    geo.setAttribute('aPanel',new THREE.InstancedBufferAttribute(new Float32Array(n),1).setUsage(THREE.DynamicDrawUsage));
    const m=new THREE.InstancedMesh(geo,finish(tex),n);
    m.name='seoul-building-details';
    m.userData.tier1=this.stats;
    m.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(n*3),3).setUsage(THREE.DynamicDrawUsage);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.count=0;m.visible=false;m.receiveShadow=true;
    // 범위 재배열 시에도 전체 칸 경계가 유효하다.
    const bounds=new THREE.Box3();
    for(const r of this.ranges)bounds.union(new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(r.x,r.y,r.z),new THREE.Vector3().setScalar(2*r.radius+16)));
    m.boundingSphere=bounds.getBoundingSphere(new THREE.Sphere());
    return new BuildingBatch(m,this.ranges,new Float32Array(this.data));
  }
}

type Rect={u:number;d:number;w:number;h:number};
const outerSpots=[[.24,.25],[.76,.75],[.24,.75],[.76,.25],[.5,.23],[.5,.77],[.21,.5],[.79,.5]];
const centerSpots=[[.5,.5],[.38,.5],[.62,.5],...outerSpots];
// 중심이 내부인 직사각형의 어느 변도 지붕 외곽을 가로지르지 않아야 한다 (선분/상자 슬랩 검사).
export function fits(rim: {u:number;d:number}[],r:Rect) {
  for(let i=0,j=rim.length-1;i<rim.length;j=i++){
    const a=rim[j],b=rim[i],du=b.u-a.u,dd=b.d-a.d;
    let lo=0,hi=1;
    if(Math.abs(du)<1e-8){if(Math.abs(a.u-r.u)>r.w)continue;}
    else {const t=(r.u-a.u)/du,e=r.w/Math.abs(du);lo=Math.max(lo,t-e);hi=Math.min(hi,t+e);}
    if(lo>hi)continue;
    if(Math.abs(dd)<1e-8){if(Math.abs(a.d-r.d)>r.h)continue;}
    else {const t=(r.d-a.d)/dd,e=r.h/Math.abs(dd);lo=Math.max(lo,t-e);hi=Math.min(hi,t+e);}
    if(lo<=hi)return false;
  }
  return true;
}
export function shopHeight(fac:number[],height:number) {
  const type=fac[0];
  return Math.min(height-.03,type===3?4.2:type===4?5:type===1?4.5:fac[1]);
}
