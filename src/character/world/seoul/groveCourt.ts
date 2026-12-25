/**
 * Inferred ground layer within a measured planter. Root positions and the
 * surveyed stone perimeter never change. The plan is generated once per
 * planter, before cutting at a chunk boundary or checking visible objects.
 */
import {courtSoilAt,type Soil} from './estateCourtSoil';
import {shadePatch} from './groveGrowth';

type Point={x:number;z:number;r:number;h:number;form:number;angle:number};
type P=readonly [number,number];
const cache=new WeakMap<Soil,Point[]>();
function stream(id:string){
  let n=7141329;
  for(const c of id)n=(Math.imul(n,16777619)^c.charCodeAt(0))|0;
  return ()=>((n=Math.imul(n,1664525)+1013904223|0)>>>0)/4294967296;
}
function distance(x:number,z:number,border:P[]){
  let inside=false,min=Infinity;
  for(let i=0,j=border.length-1;i<border.length;j=i++){
    const [a,b]=border[i],[c,d]=border[j],dx=c-a,dz=d-b;
    if((b>z)!==(d>z)&&x<a+dx*(z-b)/dz)inside=!inside;
    const l=dx*dx+dz*dz;
    if(l<1e-9)continue;
    const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/l));
    min=Math.min(min,(x-a-t*dx)**2+(z-b-t*dz)**2);
  }
  return inside?Math.sqrt(min):0;
}

export function groveCourt(s:Soil,cuts:number[]){
  const remembered=cache.get(s);
  if(remembered)return remembered;
  const {point,fill,roots}=s;
  const start=cuts[0],end=cuts[cuts.length-1];
  const L:P[]=[],R:P[]=[];
  let area=0;
  const stations=cuts.map(u=>{
    const [a,b]=courtSoilAt(s,u);
    L.push(point(u,a));R.push(point(u,b));
    return [u,b-a];
  });
  const border=L.concat(R.reverse());
  for(let i=1;i<stations.length;i++){
    const [a,b]=stations[i-1],[c,d]=stations[i];
    area+=(b+d)*(c-a)*.5;
  }
  const trees=roots.map(([u,v])=>point(u,v));
  const all:Point[]=[];
  const rand=stream(s.id);
  const pocket=fill==='pocket',open=fill==='lawn',dense=fill==='shrub';
  // Three strata share one collision plan. Form -1 is a patch of blades.
  function plant(u:number,v:number,r:number,h:number,form:number){
    if(u<start+.19||u>end-.19)return;
    const [x,z]=point(u,v);
    for(const [a,b]of trees)r=Math.min(r,Math.hypot(x-a,z-b)-.245);
    if(r<(form<0?.175:.207))return;
    const spacing=form<0?.714:pocket?.536:open?.586:dense?.481:.468;
    for(const q of all)if((q.x-x)**2+(q.z-z)**2<((r+q.r)*spacing)**2)return;
    // Distance to the actual chords used for tessellation, including the
    // rounded end and the taper. The rim occupies the first 8.7 cm.
    r=Math.min(r,distance(x,z,border)-.115);
    if(r<(form<0?.175:.207))return;
    h=form<0?Math.min(h,(r-.086)/.686):Math.min(h,r*2.19);
    all.push({x,z,r,h,form,angle:rand()*Math.PI*2});
  }
  // The street-facing side reads as a low, continuous drift at views 23
  // and 127. Give each group one broad centre and shorter shoulders rather
  // than repeating a small high crown at fixed intervals. Leave the deeper
  // lawn visible, particularly on the open grass beds.
  const phase=rand()*6.2832;
  for(let u=start+.515;u<end-.32;){
    const [a,b]=courtSoilAt(s,u),w=b-a;
    const wave=Math.sin(phase+.44*u)+.58*Math.sin(.96*u-2*phase);
    const r=Math.min(w*.5-.116,pocket?.263+rand()*.09:.586+rand()*.158+.056*wave);
    const v=a+Math.min(w*.5,r+.146+rand()*.066+(wave+1.58)*.053);
    const gap=open&&wave<-.647;
    if(!gap){
      const h=pocket?.255+.063*rand():.403+wave*.077+rand()*.115;
      plant(u,v,r,h,5);
      if(w>1.52&&wave>-.645){
        const span=.341+.153*rand();
        plant(u+.39,v+.616+rand()*.244,span,h*(.61+rand()*.244),5);
      }
    }
    u+=(pocket?.417:.716)*(.833+rand()*.358);
  }
  // Plant islands follow the available depth. A broad lawn has room for
  // loose groups and open turf, a narrow pit has a small fan at the base.
  const n=Math.ceil(area*(pocket?1.76:open?.27:dense?.78:.53));
  for(let i=0;i<n;i++){
    const u=start+.275+rand()*(end-start-.55);
    const [a,b]=courtSoilAt(s,u);
    const depth=.197+rand()*.725,v=a+(b-a)*depth;
    const [x,z]=point(u,v);
    const patch=shadePatch(x,z);
    if(open&&depth>.32&&patch<-.17)continue;
    const tall=!pocket&&!dense&&depth>.43&&patch>.009;
    const r=pocket?.194+rand()*.127:tall?.747+rand()*.318:.487+rand()*.284;
    const height=pocket?.167+rand()*.148:tall?.718+rand()*.512:.402+rand()*.246+patch*.147;
    const type=tall?6:patch>.331?7:5;
    const phase=rand()*6.2832;
    const count=pocket?2:open?4:7;
    for(let j=0;j<count;j++){
      const side=phase+2.39996*j;
      const reach=j===0?0:r*(.81+.227*j);
      const scale=j===0?1:.976-.046*j+rand()*.167;
      plant(u+reach*Math.cos(side),v+reach*Math.sin(side)*.885,r*scale,
        height*(.24+.76*scale)*(1-.039*j),type);
    }
  }
  // Keep ornamental grass low against stone. No extension past the surface.
  const blades=Math.ceil(area*(open?.91:pocket?4.4:1.33));
  for(let j=0;j<blades;j++){
    const u=start+rand()*(end-start),[a,b]=courtSoilAt(s,u);
    const f=j%3===0?.10+rand()*.14:rand();
    const width=.193+rand()*.151;
    plant(u,a+(b-a)*f,width,.156+rand()*.291,-1);
  }
  cache.set(s,all);
  return all;
}

/** Fade the plant's contact shade radially over the same surveyed surface.
 * This affects turf and soil vertices only, including across ownership cuts. */
export function gardenShade(plan:Point[],x:number,z:number){
  let occlusion=0;
  for(const p of plan){
    if(p.form<0||Math.abs(p.x-x)>1.71)continue;
    const d2=(x-p.x)**2+(z-p.z)**2,spread=p.r*1.54;
    if(d2>=spread*spread)continue;
    const coverage=1-d2/(spread*spread);
    occlusion=Math.max(occlusion,coverage*coverage*(.354+Math.min(.137,p.h*.15)));
  }
  return 1-occlusion;
}
