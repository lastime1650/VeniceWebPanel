import * as THREE from 'three';
import { skylineTile, rapidDebug, RAPID_KINDS } from './rapidBuildings';
import { applySurvey } from './residenceSurvey';
import { FrontageIndex, planApartment } from './buildingFaces';
import { envelopePeriod, estatePalette, residenceHint, residenceIndex, apartmentRhythm, HOME_FACE, type ResidenceHint } from './residencePlan';
import { courtTerrain } from './estateCourtPlan';
import { infrastructureOn } from './seoulInfrastructure';
import { SeoulGround } from './ground';
import type { SeoulLandmarks } from './seoulLandmarks';

type Tile=NonNullable<Awaited<ReturnType<typeof skylineTile>>>;
type Cell={key:string,i:number,j:number,mesh:THREE.Mesh,count:number,owner?:()=>boolean};
type Target={key:string,a:number,b:number,d:number};
type Active=ReadonlyMap<string,{group:THREE.Group|null}>;
const roof=['#858481','#5b8a73','#9a9893','#c8c7c2','#56585b','#94594a','#587290','#45474a'].map(c=>new THREE.Color(c));
const wall=['#bab6ae','#dcdad3','#cfc5b8','#b79380','#bab5ae','#97a6ad','#a5abae','#cbbda9','#b89480','#adb3b3'].map(c=>new THREE.Color(c));

const emptyStreets=new FrontageIndex([],0,0,0);
function distanceMaterial() {
  const mat=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,fog:false});
  mat.name='city-distance';
  mat.onBeforeCompile=sh=>{
    const varying='varying vec3 vCity; varying vec2 vCourses; varying vec4 vEstate;\n';
    sh.vertexShader='attribute vec4 aEstate;\n'+varying+sh.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      vCity=position;
      vCourses=uv;
      vEstate=aEstate;
      // Leave the distant hill backdrop the last few depth values.
      float dCity=distance(cameraPosition,position);
      gl_Position.z=min(gl_Position.z,gl_Position.w*(.999967+min(1.,dCity/3000.)*.000018));`);
    sh.fragmentShader=varying+sh.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float d=distance(vCity,cameraPosition);
      vec3 col=diffuseColor.rgb;
      vec3 n=normalize(cross(dFdx(vCity),dFdy(vCity)));
      vec2 width=max(fwidth(vCourses),vec2(.01));
      // Blend the sub-pixel window pattern to its area, never to a blank facade.
      vec2 pane=1.-smoothstep(vec2(.365,.30)-width*.47,vec2(.365,.30)+width*.47,abs(fract(vCourses)-.5));
      float glass=mix(pane.x*pane.y,.438,smoothstep(.54,1.12,max(width.x,width.y)));
      if (abs(n.y)<.5) {
        float lighting=.62+.22*abs(n.x)+.13*dot(n,normalize(vec3(-.35,.44,.8)));
        vec3 windows=vec3(.115,.155,.193)*(.91+.22*abs(n.z));
        float era=floor(vEstate.x+.5),role=floor(vEstate.y+.5);
        if(era>.5){
          float u=vEstate.w/255.;
          float style=mod(floor(vEstate.z+.5),8.);
          float face=floor((vEstate.z+.5)/8.);
          bool warm=mod(style,2.)>.5;
          bool living=role<.5;
          bool flank=role>3.5;
          bool gallery=role>1.5&&role<2.5;
          bool core=role>2.5&&role<3.5;
          float modern=step(2.5,era);
          vec3 stone=warm?vec3(.32,.286,.263):vec3(.212,.248,.282);
          vec3 white=warm?vec3(.765,.732,.677):vec3(.726,.751,.763);
          float accent=flank?smoothstep(.805,.87,era>3.5?1.-u:u):
            core?.9:(1.-smoothstep(.035,.148,min(u,1.-u)))*modern*.57;
          float base=1.-smoothstep(.4,1.27+step(3.5,era),vCourses.y);
          if(face==2.){white=vec3(.46,.245,.154);stone=vec3(.281,.147,.101);}
          if(face==3.||face==17.)stone=vec3(.185,.15,.163);
          if(face==5.||face==8.)stone=vec3(.105,.176,.247);
          if(face==9.||face==15.||face==27.)stone=vec3(.247,.239,.242);
          if(face==21.)white=mix(vec3(.544,.349,.194),stone,.41);
          if(face==22.||face==23.)stone=vec3(.121,.155,.167);
          if(face==24.)stone=vec3(.171,.263,.439);
          if(face==26.)white=vec3(.232,.231,.215);
          if(face==29.)white=vec3(.16,.14,.148);
          if(face>=30.){
            white=face==30.?vec3(.597,.558,.526):vec3(.791,.802,.809);
            stone=face==30.?vec3(.252,.206,.184):vec3(.153,.17,.193);
            accent=1.-smoothstep(.411,.536,fract(vCourses.x*.2));
          }
          if(face==11.)stone=vec3(.494,.158,.12);
          if(face==12.||face==4.){
            stone=face==12.?vec3(.925,.53,.058):vec3(.628,.238,.109);
            accent=max(accent,1.-smoothstep(.11,.25,u));
          }
          col=mix(white,stone,max(accent,base))*(.94+.06*smoothstep(0.,8.,vCourses.y));
          vec2 halfSize=living?vec2(.397,.276+.074*modern):
            gallery?vec2(.443,.274):(core?vec2(.19,.277):vec2(.318,.243));
          vec2 offset=vec2(.5, (living&&modern>.5)?.537:.586);
          vec2 parts=1.-smoothstep(halfSize-width*.49,halfSize+width*.49,abs(fract(vCourses)-offset));
          float average=4.*halfSize.x*halfSize.y;
          glass=flank?0.:mix(parts.x*parts.y,average,smoothstep(.46,1.07,max(width.x,width.y)));
          // Average shadowed head, metal rails and pale curtain patches collapse
          // into one glazing colour as soon as the bay is smaller than a pixel.
          windows=mix(vec3(.101,.148,.173),vec3(.188,.22,.244),abs(n.z));
          windows*=.85+.12*modern+.04*mod(style,3.);
          if(face==1.||face==13.||face==19.)windows*=vec3(.84,1.29,1.18);
          if(face==6.||gallery&&era<1.5)windows*=.45;
          if(face==21.||face==23.)windows*=.74;
          if(face==30.)windows*=vec3(.89,1.33,1.09);
          if(face==31.)windows*=vec3(.7,.81,.97);
        }
        col*=lighting;
        col=mix(col,windows,glass*.85);
      } else {
        col*=.72;
      }
      float haze=1.-exp(-max(0.,d-235.)*.00050);
      diffuseColor.rgb=mix(col,vec3(.37,.413,.459),haze);
    `);
  };
  mat.customProgramCacheKey=()=> 'seoul-skyline-residence-v3';
  return mat;
}

class Batch {
  points:number[]=[];
  palette:number[]=[];
  estate:number[]=[];
  period=0;
  role:number=0;
  swatch=0;
  uv:number[]=[];
  faces:number[]=[];
  count=0;
  constructor(readonly i:number,readonly j:number,readonly owner? :()=>boolean){}
  vertex(x:number,y:number,z:number,u:number,v:number,c:THREE.Color,shade:number) {
    this.points.push(x,y,z);this.uv.push(u,v);
    this.estate.push(this.period,this.role,this.swatch,u>0?255:0);
    this.palette.push(Math.min(255,c.r*shade*255),Math.min(255,c.g*shade*255),Math.min(255,c.b*shade*255));
  }
  add(t:Tile,id:number,h:number,hint?:ResidenceHint) {
    const kind=t.small[id*8],floor=t.small[id*8+2];
    const c=wall[kind]??wall[0],top=h+t.h[id]*.1;
    const rc=roof[t.small[id*8+4]]??roof[0];
    const start=t.minH[id]*.1,low=h+(start>.5?start:-6);
    const levels=floor||Math.max(1,Math.round((t.h[id]*.1-start)/(kind===1?2.95:3.45)));
    const height=Math.max(2.1,(top-h-start)/levels);
    const home=kind===1||RAPID_KINDS[kind]==='residential'&&top-h-start>18;
    const loops:THREE.Vector2[][]=[];
    for(let r=t.ringStart[id];r<t.ringStart[id+1];r++){
      const poly:THREE.Vector2[]=[];
      for(let v=t.vertStart[r];v<t.vertStart[r+1];v++)
        poly.push(new THREE.Vector2(t.ox+t.verts[2*v]*.05,t.oz+t.verts[2*v+1]*.05));
      if(poly.length>1&&poly[0].equals(poly[poly.length-1]))poly.pop();
      if(poly.length<3){if(!loops.length)return;continue;}
      loops.push(poly);
      const ring=home&&loops.length===1?poly.flatMap(v=>[v.x,v.y]):null;
      const outline=ring?emptyStreets.plan(ring,[],false):null;
      let extent=0;
      if(outline){
        const label=planApartment(outline,top-h-start);
        applySurvey(ring!,outline,label);
        extent=Math.max(...outline.faces.map(f=>f.bayRun??f.length));
        this.period=envelopePeriod(t.titles?.has(id)&&t.year[id]?undefined:hint,t.year[id],levels);
        this.swatch=estatePalette(outline.faces[0],hint);
      }
      for(let j=0;j<poly.length;j++){
        const a=poly[j],b=poly[(j+1)%poly.length],n=this.points.length/3;
        const rhythm=outline?apartmentRhythm(outline.faces[j],this.period,hint?.[4]??0,levels,extent):null;
        this.role=rhythm?.role??HOME_FACE.SERVICE;
        this.swatch=this.swatch%8+8*(outline?.faces[j].survey?.finish??0);
        const bays=rhythm?.bays??Math.max(1,Math.round(a.distanceTo(b)/(home?3.1:3.42)));
        this.vertex(a.x,top,a.y,0,levels,c,.98);
        this.vertex(b.x,top,b.y,bays,levels,c,.98);
        this.vertex(a.x,low,a.y,0,(low-h-start)/height,c,.48);
        this.vertex(b.x,low,b.y,bays,(low-h-start)/height,c,.48);
        this.faces.push(n,n+1,n+2,n+2,n+1,n+3);
      }
    }
    this.period=0;this.swatch=0;this.role=0;
    const first=this.points.length/3;
    const triangles=THREE.ShapeUtils.triangulateShape(loops[0],loops.slice(1));
    for(const ring of loops)for(const p of ring)this.vertex(p.x,top,p.y,0,0,rc,1);
    for(const tri of triangles)for(const v of tri)this.faces.push(first+v);
    this.count++;
  }
  mesh(mat:THREE.Material):Cell {
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(this.points,3));
    geo.setAttribute('color',new THREE.Uint8BufferAttribute(this.palette,3,true));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(this.uv,2));
    geo.setAttribute('aEstate',new THREE.Uint8BufferAttribute(this.estate,4));
    geo.setIndex(this.faces);
    geo.computeBoundingSphere();
    const mesh=new THREE.Mesh(geo,mat);
    mesh.name='city-skyline';mesh.visible=false;
    return {key:this.i+','+this.j,i:this.i,j:this.j,mesh,count:this.count,owner:this.owner};
  }
}

// The same SBLD record belongs to the same 200 m cell at either distance.
// Transfer only when the detailed group has actually been mounted.
export class CitySkyline {
  private mat=distanceMaterial();
  private ground=new SeoulGround(); // do not evict detailed terrain or bridge samples
  private index?:Awaited<ReturnType<typeof rapidDebug.loadIndex>>;
  private resident=new Map<string,Cell[]>();
  private pending=new Set<string>();
  private wanted=new Set<string>();
  private queue:Target[]=[];
  private disposed=false;
  private failures=0;
  private ci=NaN;
  private cj=NaN;
  private shown=0;
  private suppressed=0;
  private cells=0;
  private created=0;
  private freed=0;
  private range:number;
  constructor(private parent:THREE.Group,radius:number,private icons?:SeoulLandmarks) {
    this.range=radius>1?2350:1320;
    void rapidDebug.loadIndex().then(idx=>{this.index=idx;if(!idx)this.failures++;});
  }
  get busy(){return this.index===undefined||!!this.pending.size||!!this.queue.length;}
  status(){return {range:this.range,tiles:this.resident.size,failures:this.failures,shown:this.shown,
    nearHidden:this.suppressed,cells:this.cells,created:this.created,freed:this.freed};}
  private release(list:Cell[]) {
    for(const c of list){c.mesh.removeFromParent();c.mesh.geometry.dispose();this.freed++;}
  }
  private plan(ci:number,cj:number) {
    this.ci=ci;this.cj=cj;
    const x=ci*200+100,z=cj*200+100,r=this.range;
    this.wanted.clear();this.queue=[];
    for(let a=Math.floor((x-r)/1000);a<=Math.floor((x+r)/1000);a++)
      for(let b=Math.floor((z-r)/1000);b<=Math.floor((z+r)/1000);b++){
        const key=a+'_'+b;
        const d=Math.hypot(Math.max(0,Math.abs(x-a*1000-500)-500),Math.max(0,Math.abs(z-b*1000-500)-500));
        if(!this.index?.[key]||d>r)continue;
        this.wanted.add(key);
        if(!this.resident.has(key)&&!this.pending.has(key))this.queue.push({key,a,b,d});
      }
    this.queue.sort((a,b)=>a.d-b.d);
    for(const [k,list] of this.resident)if(!this.wanted.has(k)){this.release(list);this.resident.delete(k);}
  }
  private async load({key,a,b}:Target) {
    this.pending.add(key);
    try {
      const x=1000*a,z=1000*b;
      const [t,hints]=await Promise.all([skylineTile(key),residenceIndex(),this.ground.ensure(x,z,x+999.99,z+999.99),this.icons?.ready]);
      if(this.disposed||!this.wanted.has(key))return;
      if(!t)throw Error(key);
      const batches=new Map<number,Batch>();
      const digest=this.index?.[key]?.[2]??'',correct=infrastructureOn();
      for(let k=0;k<t.n;k++){
        if(!Number.isFinite(t.cx[k])||t.h[k]<55||t.h[k]<=t.minH[k])continue;
        const i=Math.floor(t.cx[k]/200),j=Math.floor(t.cz[k]/200);
        const base=this.ground.sample(t.cx[k],t.cz[k]);
        if(base==null)continue;
        const u=t.ringStart[k],v=t.vertStart[u];
        const owner=this.icons?.skylineOwner(i,j,t.ox*20+t.verts[v*2],t.oz*20+t.verts[v*2+1],2*(t.vertStart[u+1]-v));
        // Separate the taller silhouettes for the outer band.
        const part=owner?-k-1:((j-b*5)*5+i-a*5)*2+(t.h[k]>=255?1:0);
        let batch=batches.get(part);
        if(!batch){batch=new Batch(i,j,owner);batches.set(part,batch);}
        const hint=residenceHint(hints,key,digest,k,t.cx[k],t.cz[k]);
        batch.add(t,k,correct?courtTerrain(t.cx[k],t.cz[k],base):base,hint);
      }
      const cells:Cell[]=[];
      for(const [part,batch] of batches)if(batch.count){
        const cell=batch.mesh(this.mat);
        cell.mesh.userData.tall=part<0||part%2===1;
        this.parent.add(cell.mesh);cells.push(cell);this.created++;
      }
      this.resident.set(key,cells);
    } catch {this.failures++;}
    finally {this.pending.delete(key);}
  }
  update(i:number,j:number,active:Active) {
    if(!this.index||this.disposed)return;
    if(i!==this.ci||j!==this.cj)this.plan(i,j);
    if(this.queue.length&&this.pending.size<2)void this.load(this.queue.shift()!);
    let shown=0,hidden=0,cells=0;
    for(const list of this.resident.values())for(const c of list){
      const d=(c.i-i)**2+(c.j-j)**2;
      const near=!!active.get(c.key)?.group;
      const range=c.mesh.userData.tall?this.range:Math.min(1450,this.range);
      c.mesh.visible=!near&&!c.owner?.()&&d*40000<=range*range;
      if(c.mesh.visible){shown+=c.count;cells++;}
      if(near)hidden+=c.count;
    }
    this.shown=shown;this.suppressed=hidden;this.cells=cells;
  }
  dispose(){
    this.disposed=true;this.wanted.clear();this.queue=[];
    for(const list of this.resident.values())this.release(list);
    this.resident.clear();this.mat.dispose();
  }
}
