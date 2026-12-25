import * as THREE from 'three';
import {paved} from './landscapeDetails';
import type {StreetField} from './streetField';
import {materials,Kit,type Exit,type H} from './infrastructureKit';
import {buildMetro,footprint} from './metroAccess';
import {portal, yangjae, noiseScreen, type Civil} from './civilWorks';
import {addFixture, fixtureNames, type Fixture} from './streetObjects';
import {setOpenings,releaseOpenings,registerPortals,inPortal,type Opening} from './groundOpenings';
import {hitOpenBlocker,type OpenFacBlocker} from './hdFacilities';

type Solid={pts:number[];name:string;box:Opening};
type Cell={holes:Opening[];count:number;signs:number;portals:number;under:number;screens:number;fixtures:number};
type Inventory={colors:string[];exits:Exit[];fixtures:Fixture[]}&Civil;
function inside(r:Opening,x:number,z:number,margin:number){
  const a=x-r.x,b=z-r.z,dx=Math.cos(r.a),dz=Math.sin(r.a);
  return Math.abs(a*dx+b*dz)<r.length/2+margin && Math.abs(b*dx-a*dz)<r.width/2+margin;
}
function outline(box:Opening,name:string):Solid{
  const {x,z,a,length,width}=box;
  const dx=Math.cos(a),dz=Math.sin(a),pts=[];
  for(const [s,u] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
    pts.push(x+(s*length*dx-u*width*dz)/2,z+(s*length*dz+u*width*dx)/2);
  }
  return {box,pts,name};
}
export {infrastructureOn} from './groundOpenings';
export class SeoulInfrastructure {
  private mats=materials();
  private data?:Inventory;
  private entries=new Map<string,Exit[]>();
  private fixtures=new Map<string,Fixture[]>();
  private footprints=new Map<string,Solid[]>();
  private cells=new Map<string,Cell>();
  private ox=0;private oz=0;
  private dirty=true;
  private failed=0;
  busy=true;
  readonly ready:Promise<void>;
  constructor(private terrain:boolean){
    this.ready=fetch('/seoul-infrastructure/index.json').then(async r=>{
      if(!r.ok)throw Error('Seoul infrastructure '+r.status);
      const data:Inventory=await r.json();
      this.data=data;
      if(this.terrain)registerPortals(this,data.portals);
      for(const o of [...data.exits,...data.fixtures]){
        const i=Math.floor(o.x/200),j=Math.floor(o.z/200),k=i+','+j;
        let shape:Solid;
        if('kind' in o){
          if(!this.fixtures.has(k))this.fixtures.set(k,[]);
          this.fixtures.get(k)!.push(o);
          shape=outline(o,fixtureNames[o.kind]);
        }else{
          if(!this.entries.has(k))this.entries.set(k,[]);
          this.entries.get(k)!.push(o);
          shape=outline(footprint(o),o.station.replace(/역$/,'')+'역 '+o.ref+'번 출구');
        }
        for(let a=i-1;a<=i+1;a++)for(let b=j-1;b<=j+1;b++){
          if(Math.abs(shape.box.x-a*200-100)>117||Math.abs(shape.box.z-b*200-100)>117)continue;
          const key=a+','+b;
          if(!this.footprints.has(key))this.footprints.set(key,[]);
          this.footprints.get(key)!.push(shape);
        }
      }
    }).catch(e=>{this.failed++;console.warn(e);}).finally(()=>{this.busy=false;});
  }
  floorAt(x:number,z:number,g:number){
    const v=inPortal(x,z);
    if(!v||g>=v.o.base+5.11)return;
    return v.o.base+Math.max(0,-v.s/13)*(g+.10-v.o.base);
  }
  solidAt(x:number,z:number,pad=0){
    return this.footprints.get(Math.floor(x/200)+','+Math.floor(z/200))?.find(o=>inside(o.box,x,z,pad));
  }
  nearby(x:number,z:number,r:number){
    const out=new Set<Solid>();
    for(let i=Math.floor((x-r)/200);i<=Math.floor((x+r)/200);i++)
      for(let j=Math.floor((z-r)/200);j<=Math.floor((z+r)/200);j++)
        for(const s of this.footprints.get(i+','+j)??[])if(inside(s.box,x,z,r))out.add(s);
    return out;
  }
  update(x:number,z:number){
    const a=Math.floor(x/200),b=Math.floor(z/200);
    if(a!==this.ox||b!==this.oz){this.ox=a;this.oz=b;this.dirty=true;}
    if(this.dirty)this.refresh();
  }
  private refresh(){
    const active=[...this.cells.values()].flatMap(c=>c.holes);
    setOpenings(this,this.ox*200,this.oz*200,active);
    this.dirty=false;
  }
  build(key:string,g:THREE.Group,H:H,field:StreetField|null|undefined,blockers:OpenFacBlocker[]){
    if(!this.data)return;
    const holes:Opening[]=[];
    const kit=new Kit(g,this.mats,'metro');
    let count=0,signs=0;
    for(const o of this.entries.get(key)??[]){
      if(hitOpenBlocker(blockers,o.x,o.z,.25))continue;
      buildMetro(kit,o,H,paved(field,o.x,o.z)?.26:.01,this.data.colors,holes);
      signs++;if(o.w)count++;
    }
    kit.finish();
    const here=(x:number,z:number)=>(Math.floor(x/200)+','+Math.floor(z/200))===key;
    let portals=0,under=0,screens=0;
    const tunnels=new Kit(g,this.mats,'tunnel');
    if(this.terrain)for(const o of this.data.portals)if(here(o.x,o.z)){
      portal(tunnels,o,H,holes);portals++;
    }
    for(const o of this.data.under)if(here(o.x,o.z)){yangjae(tunnels,o,H);under++;}
    tunnels.finish();
    const screen=new Kit(g,this.mats,'acoustic');
    for(const o of this.data.walls)if(here(...o.p[Math.floor(o.p.length/2)])){
      noiseScreen(screen,o,H);screens++;
    }
    screen.finish();
    const street=new Kit(g,this.mats,'street');
    let fixtures=0;
    for(const o of this.fixtures.get(key)??[]){
      if(hitOpenBlocker(blockers,o.x,o.z,.25))continue;
      addFixture(street,o,H,paved(field,o.x,o.z)?.26:.008);fixtures++;
    }
    street.finish();
    this.cells.set(key,{holes,count,signs,portals,under,screens,fixtures});
    if(holes.length)this.refresh();
  }
  drop(key:string){
    const c=this.cells.get(key);
    this.cells.delete(key);
    if(c?.holes.length)this.refresh();
  }
  status(){
    const a=[...this.cells.values()];
    return {failures:this.failed,cells:a.length,models:a.reduce((s,c)=>s+c.count,0),
      portals:a.reduce((s,c)=>s+c.portals,0),under:a.reduce((s,c)=>s+c.under,0),
      screens:a.reduce((s,c)=>s+c.screens,0),fixtures:a.reduce((s,c)=>s+c.fixtures,0),
      holes:a.reduce((s,c)=>s+c.holes.length,0),signs:a.reduce((s,c)=>s+c.signs,0)};
  }
  dispose(){
    releaseOpenings(this);this.cells.clear();
    for(const m of Object.values(this.mats))m.dispose();
  }
}
