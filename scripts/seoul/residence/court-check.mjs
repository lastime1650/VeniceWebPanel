// Exercise actual court geometry, indices and DEM. Rasterization and shading
// are checked separately in Edge. This worker does not access any remote URL.
import './runtime.mjs';
import * as THREE from 'three';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir='../../../src/character/world/seoul/';
globalThis.fetch=async url=>{
  const p=path.resolve('public',String(url).split('?')[0].replace(/^\//,''));
  assert(p.startsWith(path.resolve('public')+path.sep));
  return fs.existsSync(p)?new Response(fs.readFileSync(p)):new Response(null,{status:404});
};
const {ricenzCabin}=await import(dir+'ricenzCourt.ts');
const {isRicenzCabin}=await import(dir+'ricenzPlan.ts');
const {rapidChunk}=await import(dir+'rapidBuildings.ts');
const {shopLine}=await import(dir+'jangseungPlan.ts');
const {estateCourts}=await import(dir+'estateCourt.ts');
const {courtTerrain,courtLevel,courtBlock,foreonPt,metroPt,gatePoint,screens,walkStrip}=await import(dir+'estateCourtPlan.ts');
const {south,east,winter,baileyStop}=await import(dir+'estateFrontagePlan.ts');
const {SeoulGround}=await import(dir+'ground.ts');
const {planeH}=await import(dir+'hdRoads.ts');
const {hitOpenBlocker,openFacBlockersIn}=await import(dir+'hdFacilities.ts');
THREE.TextureLoader.prototype.load=()=>new THREE.Texture();
const ctx={save(){},restore(){},fillText(){},translate(){},scale(){},measureText(){return{width:120}}};
globalThis.document={createElement:()=>({getContext:()=>ctx})};
const ground=new SeoulGround();
const H=(x,z)=>{
  const h=ground.sample(x,z);assert(Number.isFinite(h),[x,z,h].join('/'));
  return courtTerrain(x,z,h);
};
const surface=(x,z)=>planeH(H,x,z);
const summary={groups:{},blockers:0,degenerate:0,conflicts:0,examples:[],underlay:{},bounds:[],distance:[],cells:[]};
const round=n=>Math.round(n*1000)/1000;
for(const [name,x,z,range] of [['asterium',-18236,-11171,44],['magok',-26266,-6259,55],['miseong',-17421,3274,42],['ricenz',-2199,-1193,57],['jangseung',-15415,-315,85],['perla',-11136,1366,51],['onbit',4978,-6680,124],['foreon',2208,-2251,47],['metrobl',-6723,-8253,42],['bailey',-10160,-329,153]]){
  await ground.ensure(x-range-180,z-range-180,x+range+180,z+range+180);
  const fixed=await openFacBlockersIn(x-range,z-range,x+range,z+range);
  summary.blockers+=fixed.length;
  const blocked=(x,z,r)=>!!hitOpenBlocker(fixed,x,z,r);
  const g=new THREE.Group();
  for(let i=Math.floor((x-range)/200);i<=Math.floor((x+range)/200);i++)
    for(let j=Math.floor((z-range)/200);j<=Math.floor((z+range)/200);j++){
      const count=g.children.length;
      estateCourts(g,i*200,j*200,200,surface,blocked);
      if(g.children.length>count)summary.cells.push([i,j,g.children.length-count]);
    }
  if(name==='ricenz'){
    const rows=await rapidChunk(-11,-6);
    assert.equal(rows.filter(([p,h,b,,,,fl])=>isRicenzCabin(p,h,b,fl)).length,1);
    ricenzCabin(g,surface);
    assert(g.children.some(m=>m.name==='ricenz-glass-walk-metal'));
  }
  if(name==='asterium'){
    const {park28,cornerLevel}=await import(dir+'estateCornersPlan.ts');
    const {trimApproachKerb}=await import(dir+'estateApproach.ts');
    const old=[[44.2347,-4.9007],[-1.6253,-4.8607],[-2.5053,-3.9807],
      [-2.5853,4.1793],[-2.8453,7.9993],[-3.4053,24.0193]];
    const rows=old.map(([x,z])=>park28.point(x,z).map(Math.fround));
    let samples=0;
    for(let i=1;i<rows.length;i++){
      const trim=trimApproachKerb(...rows[i-1],...rows[i]);
      const reverse=trimApproachKerb(...rows[i],...rows[i-1]);
      if(i>1&&i<rows.length-1){
        assert.equal(trim,false);assert.equal(reverse,false);
      }else{
        assert(trim&&reverse);
        assert.deepEqual(trim,[...reverse.slice(2),...reverse.slice(0,2)]);
      }
      const [a,b]=old[i-1],[e,d]=old[i];
      const angle=Math.atan2(d-b,e-a),s=Math.sin(angle)*.004,t=-Math.cos(angle)*.004;
      for(let j=1;j<=400;j++){
        const u=a+(e-a)*j/401,v=b+(d-b)*j/401;
        if(v>19.67||u>10.676)continue;
        assert.equal(cornerLevel(...park28.point(u-s,v-t)),.26);
        assert.equal(cornerLevel(...park28.point(u+s,v+t)),undefined);
        samples++;
      }
    }
    // Count open top edges using actual quantised geometry, including the
    // shared corner. The short tie at the south boundary is left open.
    const edges=new Map();
    const add=(a,b)=>{
      const k=[a.join('/'),b.join('/')].sort().join(':');
      edges.set(k,(edges.get(k)??0)+1);
    };
    for(const m of g.children.filter(m=>m.name.startsWith('asterium-entrance-'))){
      const p=m.geometry.attributes.position;
      for(let i=0;i<p.count;i+=4){
        const point=k=>[p.getX(i+k),p.getY(i+k),p.getZ(i+k)];
        if(m.name.endsWith('-stone'))add(point(0),point(3));
        if(m.name.endsWith('-pavers'))for(let j=0;j<4;j++)add(point(j),point((j+1)%4));
      }
    }
    const open=[...edges].filter(([,n])=>n!==2);
    assert.equal(open.length,3,JSON.stringify(open.slice(0,5)));
    for(const [k,n] of open){
      assert.equal(n,1);
      for(const p of k.split(':'))assert(Math.abs(+p.split('/')[2]-(park28.z+19.68))<.001);
    }
    summary.corner28={samples,edges:edges.size,openAtBoundary:open.length,internalCracks:0};
  }
  if(name==='jangseung'){
    for(let u=37.5;u<45;u+=.1)for(let d=-5.4;d<2;d+=.1){
      assert(!courtBlock(...shopLine.point(u,d),.41));
      assert.equal(courtLevel(...shopLine.point(u,d)),.26);
    }
    for(const u of [1,20,36,46.5,55,78])assert(courtBlock(...shopLine.point(u,-1.05)));
  }
  assert(g.children.length,name);
  const stat=summary.groups[name]={triangles:0,meshes:g.children.length,vertices:0};
  const bb=new THREE.Box3();
  let footings=0;
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  for(const m of g.children){
    const pos=m.geometry.attributes.position,idx=m.geometry.index;
    assert.equal(m.geometry.attributes.uv.count,pos.count);
    for(const attr of Object.values(m.geometry.attributes))assert(attr.array.every(Number.isFinite),name);
    stat.triangles+=idx.count/3;stat.vertices+=pos.count;
    for(let k=0;k<idx.count;k+=3){
      a.fromBufferAttribute(pos,idx.getX(k));
      b.fromBufferAttribute(pos,idx.getX(k+1));
      c.fromBufferAttribute(pos,idx.getX(k+2));
      if(b.sub(a).cross(c.sub(a)).lengthSq()<1.e-10)summary.degenerate++;
    }
    for(let v=0;v<pos.count;v++){
      a.fromBufferAttribute(pos,v);bb.expandByPoint(a);
      const above=a.y-surface(a.x,a.z);
      if(above>2.85||above<-.3)continue;
      footings++;
      if(blocked(a.x,a.z,.05)){
        // The new sidewalk at the location of the existing street furniture
        // is a support surface. Record it separately from walls and columns.
        if(m.userData.footway){
          const kind=fixed.find(q=>hitOpenBlocker([q],a.x,a.z,.05))?.kind;
          const info=summary.underlay[kind]??={vertices:0,max:0};
          info.vertices++;info.max=Math.max(info.max,round(above));
          assert(above<.278);continue;
        }
        summary.conflicts++;
        if(summary.examples.length<10)summary.examples.push([name,m.name,...a.toArray().map(round)]);
      }
    }
    m.geometry.dispose();
  }
  summary.bounds.push([name,...bb.min.toArray().map(round),...bb.max.toArray().map(round),footings]);
  if(name==='bailey'){
    const source=JSON.parse(fs.readFileSync('public/seoul-open-fac/tiles/-11_-1.json'));
    const updated=baileyStop(source);
    assert.equal(updated.busPole.length,source.busPole.length-1);
    assert.equal(updated.busShelter.length,source.busShelter.length+1);
    assert.equal(baileyStop(updated),updated);
    const entry=updated.busShelter.at(-1);
    assert(blocked(...entry.slice(0,2),.05));
    const shelter=g.children.filter(m=>m.name==='bailey-square-screen');
    assert(shelter.length===1);
    const [u,d]=winter;
    for(const k of [-1.83,1.83])assert(courtBlock(...south.point(u+k,d)));
    assert(!courtBlock(...south.point(u,d+.81)));
    for(const [site,lo,hi,y,walk]of [[east,-49.05,67.34,-4.38,-5.6],[south,-54.27,8.38,-2.49,-3.7]]){
      for(let i=lo+.001;i<hi;i+=.25){
        assert(courtBlock(...site.point(i,y)));
        assert(!courtBlock(...site.point(i,walk)));
      }
    }
  }
  if(name==='onbit'){
    let step=0;
    for(let i=1;i<screens.length;i++){
      const a=screens[i-1],b=screens[i];
      const d=Math.hypot(a[0]-b[0],a[1]-b[1]);
      const dh=surface(...a)-surface(...b);
      step=Math.max(step,Math.abs(dh));
      assert(courtBlock((a[0]+b[0])/2,(a[1]+b[1])/2));
      summary.distance.push([round(d),round(dh)]);
    }
    stat.maxPlinthDelta=round(step);stat.bays=screens.length-1;
    stat.walkOuter=walkStrip.at(-1);
  }
}
const paths=[];
for(const [site,fn,lo,hi,lane,step] of [
  ['perla',gatePoint,-17.2,2,[11.13,15.43],.1],['foreon',foreonPt,-57,-26,[-24.41,-20.21,-17.39],.1],
  ['metrobl',metroPt,-5.25,7.59,[2.7,6.39],.1],['perlaWalk',gatePoint,-10.24,2,[4.9,19.15],.26],
  ['metroWalk',metroPt,.19,7.59,[-10.21,-4.19,12.92,14.25],.26],
  ['squareWalk',south.point,-15.56,-9.38,[-54,-35,-22,1,14,24,38,51],.26],
  ['foreonWalk',foreonPt,-37.9,-26,[-27.27,-15.12],.26]
]){
  let nr=0,hits=0,slope=0,levelMiss=0;
  for(const u of lane){
    let prev;
    const [x0,z0]=fn(u-3,lo-2),[x1,z1]=fn(u+3,hi+2);
    await ground.ensure(Math.min(x0,x1)-5,Math.min(z0,z1)-5,Math.max(x0,x1)+5,Math.max(z0,z1)+5);
    for(let d=lo;d<hi;d+=.20){
      const [x,z]=fn(u,d);
      const h=surface(x,z);
      if(prev!=null)slope=Math.max(slope,Math.abs(h-prev)/.2);
      prev=h;
      if(courtBlock(x,z))hits++;
      if(courtLevel(x,z)!==step)levelMiss++;
      nr++;
    }
  }
  paths.push({site,nr,hits,levelMiss,grade:round(slope)});
}
summary.paths=paths;
fs.writeFileSync('refs/residence/court-geometry.json',JSON.stringify(summary,null,1));
console.log(summary.groups,summary.cells,summary.degenerate,summary.conflicts,summary.examples.slice(0,3),summary.paths);
assert.equal(summary.degenerate,0);
assert.equal(summary.conflicts,0);
assert(!paths.some(a=>a.hits||a.levelMiss));
