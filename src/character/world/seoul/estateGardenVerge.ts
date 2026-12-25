/** Measured road margins. Profile widths, inferred species, and source IDs
 * are documented in garden-verge.py. The exposed bed follows the same
 * triangular ground as the sidewalks. The rear slope returns to this surface.
 */
import * as THREE from 'three';
import { gardenMaterials,Patch,Rods,tripod,type H,type V } from './estateGardenKit';
import { streetJoin,streetPlants } from './estateGardenVergeData';
import { gardenStone } from './estateGardenWall';
import { formAsset,type FieldTree } from './treeModels';
import type {Understory} from './estateGardenPlants';
import { stripSupport } from './groveFringe';
type Blocked=(x:number,z:number,pad:number)=>boolean;
let painted:THREE.MeshStandardMaterial|undefined;
export function gardenVergeIn(x0:number,z0:number){return !!streetPlants[x0+','+z0];}

export function gardenVergeWalk(x0:number,z0:number,walks:number[]){
  const edits=streetJoin[x0+','+z0];
  if(!edits)return walks;
  const out:number[]=[];
  for(let i=0;i<walks.length;i+=6){
    const face=walks.slice(i,i+6);
    out.push(...(edits[face.map(v=>Math.round(v*10)).join(',')]??face));
  }
  return out;
}

export function gardenVerge(g:THREE.Group,x0:number,z0:number,H:H,beds:Understory[],
    trees:Record<string,FieldTree[]>,posts:Rods,ties:Rods,blocked:Blocked){
  const rows=streetPlants[x0+','+z0];
  if(!rows)return 0;
  const turf=new Patch(),fill=new Patch(),pavers=new Patch(),edge=new Patch(),rock=new Patch();
  const rails=new Rods(),caps=new Rods();
  rock.rockAngle=pavers.rockAngle=turf.rockAngle=fill.rockAngle=edge.rockAngle=0;
  const sides=new Map<string,[V,V]>(),joints=new Set<string>();
  const id=(a:V)=>Math.round(a[0]*1000)+','+Math.round(a[2]*1000);
  const side=(a:V,b:V)=>{
    const k=id(a),l=id(b),token=k<l?k+'/'+l:l+'/'+k;
    if(!sides.delete(token))sides.set(token,[a,b]);
  };
  const first=beds.length;
  let sections=0,treesAdded=0,railM=0;
  for(const row of rows){
    const [n,s,x,z,u,v,p,q,c,d,height,cw]=row;
    const high=n===39||n===41;
    const narrow=n===40||n===96;
    if(row.length===6){
      const pt=(t:number,h:number):V=>{
        const a=x+(u-x)*t,b=z+(v-z)*t;
        return [a,H(a,b)+h,b];
      };
      if([0,.5,1].some(t=>{const [a,,b]=pt(t,0);return blocked(a,b,.09);}))continue;
      const grid=n===146;
      const end=n===26?1.29:grid?1.076:1.19;
      for(const t of [0,1]){
        const key=id(pt(t,0));if(joints.has(key))continue;
        joints.add(key);
        rails.add(pt(t,-.083),pt(t,end),.039);
        rails.add(pt(t,.22),pt(t,.336),.058);
        caps.add(pt(t,end-.032),pt(t,end+.013),.046);
        if(n===122)caps.add(pt(t,end-.146),pt(t,end-.128),.042);
      }
      for(const h of (n===26?[.37,1.133,1.204]:n===149?[.31,1.13]:[.425,.65,.866,1.067]))
        rails.add(pt(0,h),pt(1,h),h>1?.024:grid?.009:.016);
      const length=Math.hypot(u-x,v-z);
      if(n!==122){
        const bars=Math.ceil(length/(grid?.111:n===149?.125:.127));
        const lo=n===26?.357:grid?.201:.293;
        if(grid)rails.add(pt(0,lo),pt(1,lo),.014);
        for(let j=0;j<bars;j++){
          const t=(j+.5)/bars;
          rails.add(pt(t,lo),pt(t,grid?1.067:1.145),grid?.008:.012);
        }
      }
      railM+=length;
      continue;
    }
    const riseAt=(r:number)=>{
      if(n===146){
        if(r<=.31)return .231;
        const t=(r-.31)/.69;
        return .231-t*.164+t*(1-t)*.553;
      }
      const crown=n===122?.474:n===26?.635:n===28?.136:n===142?.365:n===149?.206:.047;
      const apron=n===122||n===26||n===96||n===149||n===142||n===147?.247:.063;
      return apron+(.05-apron)*r+4*r*(1-r)*crown;
    };
    const at=(t:number,r:number):V=>{
      const e=x+(u-x)*t,f=z+(v-z)*t;
      const a=e+r*(c+(p-c)*t-e),b=f+r*(d+(q-d)*t-f);
      const y=H(a,b);
      if(high){
        const bank=H(e,f)+(n===39?1.938:2.045)-r*.185;
        return [a,bank+(y+.041-bank)*Math.max(0,r-.61)/.39,b];
      }
      return [a,y+riseAt(r),b];
    };
    const [X,,Z]=at(.5,.5);
    if(blocked(X,Z,.18))continue;
    const links=[0,.125,.31,.5,.61,.82,1];
    const profile:[V,V][]=[];
    for(let j=1;j<links.length;j++){
      const start=links[j-1],end=links[j];
      const A=at(0,start),B=at(1,start),C=at(1,end),D=at(0,end);
      const m=n===146&&end<=.31?pavers:n===28||n===147||narrow?fill:turf;
      m.tint=m===pavers?[1.22,1.26,1.33]:j===1?[.66,.65,.59]:j===links.length-1?[.74,.81,.64]:[1,.973,.915];
      m.quad(A,B,C,D);
      if(m!==pavers){
        if(!profile.length)profile.push([A,B]);
        profile.push([D,C]);
      }
      side(A,D);side(B,C);
    }
    side(at(0,0),at(1,0));side(at(0,1),at(1,1));
    sections++;
    const width=Math.hypot((p+c-u-x)*.5,(q+d-v-z)*.5);
    // The irregular upright slab and ornamental stones are visible from
    // both survey bearings. Avoid guessing inscriptions behind the foliage.
    if(n===142){
      for(const [station,r,a,b,h]of [[30.18,.372,2.18,.67,1.38],[26.85,.274,.738,.47,.72],
        [24.92,.22,.544,.376,.491],[20.1,.36,.85,.59,.86],[16.23,.325,.74,.43,.61],
        [12.84,.27,.475,.369,.482],[8.6,.394,.681,.527,.8]]){
        const length=Math.hypot(u-x,v-z);
        const t=(station-s)/length+.5;
        if(t<0||t>=1)continue;
        const [ax,ay,az]=at(t,r),tx=(u-x)/length,tz=(v-z)/length;
        if(blocked(ax,az,.4))continue;
        const ring=(f:number,j:number):V=>{
          const phase=2*Math.PI*j/11;
          const radial=1+.094*Math.cos(station+4*phase)+.086*Math.sin(3*phase);
          const rx=Math.cos(phase)*a*radial*(1-.32*f*f)+f*a*.09;
          const rz=Math.sin(phase)*b*(.963+.107*Math.sin(5*phase))*(1-.44*f*f);
          return [ax+rx*tx-rz*tz,ay-.36+f*(h+.36)+.065*f*Math.sin(3*phase+.34),az+rx*tz+rz*tx];
        };
        rock.tint=[1.12,1.074,.95];
        for(let j=0;j<11;j++){
          for(const [low,hi]of [[0,.44],[.44,.855],[.855,1]]){
            rock.quad(ring(low,j),ring(low,j+1),ring(hi,j+1),ring(hi,j));
          }
          rock.tri(ring(1,j),ring(1,j+1),[ax,ay+h+.067,az]);
        }
      }
    }
    const support=stripSupport(profile);
    const plant=(t:number,r:number,diam:number,h:number,form:number)=>{
      const [a,b,e]=at(t,r);
      if(blocked(a,e,diam*.5))return;
      // The bank is a piecewise planar surface. Anchor new leaves to
      // those triangles, including at the convex crest and over a kerb.
      const soil=support(a,e);
      const y=Number.isFinite(soil)?soil-.036:b-.066;
      beds.push({x:a,z:e,y,d:diam,h,form,ry:s*4.82+r*7.17,support});
    };
    // Staggered masses follow the curb and slope. Keep the narrow frontage
    // clear at each tree well. Sparse winter planting is visible at site 28.
    if(n===146){
      plant(.53,.464,.824,.589+.13*Math.cos(s),8);
      if(!height)plant(.33,.72,.891,.69+.17*Math.sin(1.44*s),6);
    }else if(n===147){
      if(!height&&Math.sin(s*2.72)>.19)plant(.43,.42,.947,1.08+.15*Math.sin(.73*s),6);
    }else if(n===142){
      if(Math.abs(s-30.18)>2.54)plant(.31,.756,1.05,.87+.18*Math.cos(2.13*s),6);
      if(Math.abs(s-30.18)>2.55&&Math.abs(s-24.92)>.38)
        plant(.57,.125,.665,.486+.13*Math.sin(1.91*s),8);
    }else if(n===28){
      if(!height&&Math.sin(s*1.64)>.04)plant(.42,.28,.866,.43+.15*Math.sin(s),6);
    }else if(narrow){
      if(!height){
        plant(.31,.49,.665,.59+.089*Math.sin(1.34*s),6);
        plant(.78,.54,.611,.58+.075*Math.cos(1.31*s),8);
      }
    }else{
      const rise=.14*Math.sin(1.29*s);
      plant(.48,Math.min(.32,.704/width),.936,(high?.65:.56)+rise,n===122?8:6);
      if(!height&&Math.cos(.93*s)>-.57)plant(.31,.365,1.033,.858+.23*Math.cos(.55*s),6);
      if(!high&&Math.cos(1.87*s)>-.047)plant(.68,.711,1.27,1.084+.225*Math.sin(s),8);
    }
    if(!height||blocked(X,Z,Math.min(.88,cw*.35)))continue;
    const y=at(.5,.5)[1],ry=s*1.744;
    const pine=n===28||[122,147,149].includes(n)&&Math.sin(s*1.873)>.07;
    const kind=pine?'pine':high?'zelkovaM':n===40?'chestnut':Math.cos(s*1.57)>.44?'ginkgo':'zelkova';
    const key=formAsset(kind,X,Z);
    (trees[key]??=[]).push({x:X,y:y-.155,z:Z,h:height+.155,cw,ry});
    treesAdded++;
    if(!high&&n!==96){
      // Sample the bank separately under each stake. A constant lift at
      // the trunk leaves the two downhill feet hanging above the mulch.
      const dx=.5*(p+c-u-x),dz=.5*(q+d-v-z);
      const grade=(a:number,b:number)=>H(a,b)+riseAt(.5+((a-X)*dx+(b-Z)*dz)/(width*width))-.026;
      tripod(posts,ties,grade,X,Z,height,Math.min(cw,width*.92),ry);
    }
  }
  for(const [a,b]of sides.values()){
    const down=(p:V):V=>[p[0],Math.min(p[1]-.014,H(p[0],p[2])-.109),p[2]];
    edge.quad(a,b,down(b),down(a));
  }
  const m=gardenMaterials();
  turf.put(g,'estate-verge-turf',m.grass);
  fill.put(g,'estate-verge-soil',m.soil);
  pavers.put(g,'estate-verge-block',m.grey);
  rock.put(g,'estate-verge-rock',gardenStone(),true);
  edge.put(g,'estate-verge-rim',m.kerb);
  painted??=new THREE.MeshStandardMaterial({color:0x343837,roughness:.62,metalness:.58});
  rails.put(g,'estate-verge-guard',painted);
  caps.put(g,'estate-verge-cap',m.steel);
  g.userData.estateVerge={shrubs:beds.length-first,trees:treesAdded,sections,railM};
  return treesAdded;
}
